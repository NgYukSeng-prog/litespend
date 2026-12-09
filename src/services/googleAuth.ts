/**
 * Client Google Auth & NeonDB Session Manager
 *
 * - Supports one-user-per-Google-account login via Google OAuth 2.0 (`expo-auth-session`).
 * - Exchanges Google id_token / access_token with `/api/auth/google` (backed by NeonDB `users`).
 * - Persists the authenticated session locally in AsyncStorage.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';

WebBrowser.maybeCompleteAuthSession();

const AUTH_STORAGE_KEY = '@litespend/google_neon_session_v1';

export interface GoogleNeonUser {
  id: string;
  google_sub: string;
  email: string;
  name: string;
  avatar_url: string | null;
}

export interface AuthSession {
  token: string;
  user: GoogleNeonUser;
  signedInAt: number;
}

export function getGoogleOAuthConfig() {
  return {
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '',
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '',
    androidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '',
    apiUrl: (process.env.EXPO_PUBLIC_NEON_API_URL ?? '').replace(/\/$/, ''),
  };
}

export function isGoogleAuthConfigured(): boolean {
  const cfg = getGoogleOAuthConfig();
  return Boolean(cfg.webClientId || cfg.iosClientId || cfg.androidClientId);
}

export function isNeonApiConfigured(): boolean {
  return Boolean(getGoogleOAuthConfig().apiUrl);
}

export async function getStoredAuthSession(): Promise<AuthSession | null> {
  try {
    const raw = await AsyncStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthSession;
  } catch {
    return null;
  }
}

export async function saveAuthSession(session: AuthSession): Promise<void> {
  await AsyncStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
}

export async function clearAuthSession(): Promise<void> {
  await AsyncStorage.removeItem(AUTH_STORAGE_KEY);
}

/**
 * Complete Google sign-in using an OAuth id_token or access_token:
 * - If `EXPO_PUBLIC_NEON_API_URL` is configured, verifies with `/api/auth/google` and upserts the single user in NeonDB.
 * - Otherwise fetches Google's userinfo endpoint directly for local client-side profile binding.
 */
export async function exchangeGoogleTokenForSession(params: {
  idToken?: string;
  accessToken?: string;
}): Promise<AuthSession> {
  const { apiUrl } = getGoogleOAuthConfig();

  if (apiUrl) {
    const res = await fetch(`${apiUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id_token: params.idToken,
        access_token: params.accessToken,
      }),
    });
    const json = (await res.json()) as {
      token?: string;
      user?: GoogleNeonUser;
      error?: string;
    };
    if (!res.ok || !json.token || !json.user) {
      throw new Error(json.error ?? 'Failed to verify Google account with NeonDB backend.');
    }
    const session: AuthSession = {
      token: json.token,
      user: json.user,
      signedInAt: Date.now(),
    };
    await saveAuthSession(session);
    return session;
  }

  if (!params.accessToken) {
    throw new Error('Configure EXPO_PUBLIC_NEON_API_URL to verify Google ID tokens on NeonDB.');
  }

  const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${params.accessToken}` },
  });
  if (!infoRes.ok) {
    throw new Error('Could not fetch Google profile.');
  }
  const info = (await infoRes.json()) as {
    sub: string;
    email: string;
    name?: string;
    picture?: string;
  };
  const session: AuthSession = {
    token: `google_local_${info.sub}`,
    user: {
      id: `usr_${info.sub}`,
      google_sub: info.sub,
      email: info.email,
      name: info.name ?? info.email.split('@')[0],
      avatar_url: info.picture ?? null,
    },
    signedInAt: Date.now(),
  };
  await saveAuthSession(session);
  return session;
}
