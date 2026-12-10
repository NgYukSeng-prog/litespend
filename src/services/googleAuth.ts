/**
 * Client Account Auth & NeonDB Session Manager
 *
 * - Supports Email/Password login & registration AND single-account Google OAuth 2.0.
 * - Connects to the NeonDB `/api` backend (via EXPO_PUBLIC_NEON_API_URL or user-configured API URL in Settings/Auth).
 * - Stores user's chosen animated `avatar_id` in NeonDB and locally.
 * - Falls back cleanly to a local device account when offline or before deploying the `/api` server.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import type { AvatarId } from '../types/domain';

WebBrowser.maybeCompleteAuthSession();

const AUTH_STORAGE_KEY = '@litespend/google_neon_session_v1';
const CUSTOM_API_URL_KEY = '@litespend/custom_neon_api_url';
const LOCAL_AVATAR_KEY = '@litespend/local_avatar_id';
const LOCAL_USERS_KEY = '@litespend/local_accounts_v1';

export interface GoogleNeonUser {
  id: string;
  google_sub: string | null;
  email: string;
  name: string;
  avatar_url: string | null;
  avatar_id: AvatarId;
}

export interface AuthSession {
  token: string;
  user: GoogleNeonUser;
  mode: 'neondb' | 'local';
  signedInAt: number;
}

let cachedCustomApiUrl: string | null = null;

export const DEFAULT_GOOGLE_WEB_CLIENT_ID =
  '702170802983-qcs3e2r4q0rhtsdde0e07pk76n8f6ks6.apps.googleusercontent.com';

export function getGoogleOAuthConfig() {
  const envApi = (process.env.EXPO_PUBLIC_NEON_API_URL ?? '').replace(/\/$/, '');
  return {
    webClientId:
      process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || DEFAULT_GOOGLE_WEB_CLIENT_ID,
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '',
    androidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '',
    apiUrl: (cachedCustomApiUrl ?? envApi).replace(/\/$/, ''),
  };
}

export async function loadCustomApiUrl(): Promise<string> {
  try {
    const saved = await AsyncStorage.getItem(CUSTOM_API_URL_KEY);
    if (saved) {
      cachedCustomApiUrl = saved.replace(/\/$/, '');
      return cachedCustomApiUrl;
    }
  } catch {
    // ignore
  }
  return getGoogleOAuthConfig().apiUrl;
}

export async function setCustomApiUrl(url: string): Promise<string> {
  const cleaned = url.trim().replace(/\/$/, '');
  cachedCustomApiUrl = cleaned || null;
  if (cleaned) {
    await AsyncStorage.setItem(CUSTOM_API_URL_KEY, cleaned);
  } else {
    await AsyncStorage.removeItem(CUSTOM_API_URL_KEY);
  }
  return cleaned;
}

export function isGoogleAuthConfigured(): boolean {
  const cfg = getGoogleOAuthConfig();
  return Boolean(cfg.webClientId || cfg.iosClientId || cfg.androidClientId);
}

export function isNeonApiConfigured(): boolean {
  return Boolean(getGoogleOAuthConfig().apiUrl);
}

export async function getStoredAvatarId(): Promise<AvatarId> {
  try {
    const val = await AsyncStorage.getItem(LOCAL_AVATAR_KEY);
    if (val) return val as AvatarId;
  } catch {
    // ignore
  }
  return 'shiba';
}

export async function saveStoredAvatarId(avatarId: AvatarId): Promise<void> {
  await AsyncStorage.setItem(LOCAL_AVATAR_KEY, avatarId);
}

export async function getStoredAuthSession(): Promise<AuthSession | null> {
  try {
    await loadCustomApiUrl();
    const raw = await AsyncStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (parsed.user && !parsed.user.avatar_id) {
      parsed.user.avatar_id = await getStoredAvatarId();
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function saveAuthSession(session: AuthSession): Promise<void> {
  await AsyncStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  if (session.user.avatar_id) {
    await saveStoredAvatarId(session.user.avatar_id);
  }
}

export async function clearAuthSession(): Promise<void> {
  await AsyncStorage.removeItem(AUTH_STORAGE_KEY);
}

export async function testNeonBackendHealth(urlOverride?: string): Promise<{
  ok: boolean;
  message: string;
  tables?: string[];
}> {
  const baseUrl = (urlOverride ?? getGoogleOAuthConfig().apiUrl).replace(/\/$/, '');
  if (!baseUrl) {
    return { ok: false, message: 'Enter your NeonDB API server URL first (e.g. http://localhost:8787 or https://your-app.vercel.app).' };
  }
  try {
    const res = await fetch(`${baseUrl}/api/health`);
    const json = (await res.json()) as {
      ok?: boolean;
      database?: string;
      tableCount?: number;
      tables?: string[];
      error?: string;
    };
    if (!res.ok || !json.ok) {
      return { ok: false, message: json.error ?? `HTTP ${res.status}` };
    }
    return {
      ok: true,
      tables: json.tables,
      message: `Connected to NeonDB (${json.database ?? 'neondb'} · ${json.tableCount ?? 0} tables verified).`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Unable to reach NeonDB API server.',
    };
  }
}

/**
 * Register or sign in with Email + Password.
 * Connects to NeonDB `/api/auth/email` when API URL is configured; otherwise uses local device account storage.
 */
export async function authenticateWithEmail(params: {
  mode: 'login' | 'register';
  email: string;
  password: string;
  name?: string;
  avatarId?: AvatarId;
}): Promise<AuthSession> {
  const email = params.email.trim().toLowerCase();
  const { apiUrl } = getGoogleOAuthConfig();

  if (apiUrl) {
    const res = await fetch(`${apiUrl}/api/auth/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: params.mode,
        email,
        password: params.password,
        name: params.name,
        avatar_id: params.avatarId,
      }),
    });
    const json = (await res.json()) as {
      token?: string;
      user?: GoogleNeonUser;
      error?: string;
    };
    if (!res.ok || !json.token || !json.user) {
      throw new Error(json.error ?? 'Authentication failed.');
    }
    const session: AuthSession = {
      token: json.token,
      user: {
        ...json.user,
        avatar_id: (json.user.avatar_id || params.avatarId || 'shiba') as AvatarId,
      },
      mode: 'neondb',
      signedInAt: Date.now(),
    };
    await saveAuthSession(session);
    return session;
  }

  // Local device account fallback (works out-of-the-box on GitHub Pages & offline)
  if (!email || !email.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (params.password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const rawUsers = await AsyncStorage.getItem(LOCAL_USERS_KEY);
  const usersMap = (rawUsers ? JSON.parse(rawUsers) : {}) as Record<
    string,
    { id: string; email: string; name: string; password: string; avatar_id: AvatarId }
  >;

  if (params.mode === 'register') {
    if (usersMap[email]) {
      throw new Error('An account with this email already exists on this device. Please sign in.');
    }
    const avatarId = params.avatarId ?? (await getStoredAvatarId());
    const userRecord = {
      id: `local_${Date.now().toString(36)}`,
      email,
      name: params.name?.trim() || email.split('@')[0],
      password: params.password,
      avatar_id: avatarId,
    };
    usersMap[email] = userRecord;
    await AsyncStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(usersMap));

    const session: AuthSession = {
      token: `local_token_${userRecord.id}`,
      user: {
        id: userRecord.id,
        google_sub: null,
        email: userRecord.email,
        name: userRecord.name,
        avatar_url: null,
        avatar_id: userRecord.avatar_id,
      },
      mode: 'local',
      signedInAt: Date.now(),
    };
    await saveAuthSession(session);
    return session;
  }

  const existing = usersMap[email];
  if (!existing || existing.password !== params.password) {
    throw new Error('Invalid email or password.');
  }

  const session: AuthSession = {
    token: `local_token_${existing.id}`,
    user: {
      id: existing.id,
      google_sub: null,
      email: existing.email,
      name: existing.name,
      avatar_url: null,
      avatar_id: existing.avatar_id ?? 'shiba',
    },
    mode: 'local',
    signedInAt: Date.now(),
  };
  await saveAuthSession(session);
  return session;
}

/**
 * Update user profile name & animated avatar (syncs to NeonDB if connected).
 */
export async function updateUserProfile(params: {
  name?: string;
  avatarId: AvatarId;
}): Promise<AuthSession | null> {
  await saveStoredAvatarId(params.avatarId);
  const current = await getStoredAuthSession();
  if (!current) return null;

  const { apiUrl } = getGoogleOAuthConfig();
  if (apiUrl && current.mode === 'neondb') {
    try {
      const res = await fetch(`${apiUrl}/api/auth/profile`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${current.token}`,
        },
        body: JSON.stringify({
          name: params.name,
          avatar_id: params.avatarId,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { user?: GoogleNeonUser };
        if (json.user) {
          const next: AuthSession = { ...current, user: json.user };
          await saveAuthSession(next);
          return next;
        }
      }
    } catch {
      // Fallback to local update below
    }
  }

  const next: AuthSession = {
    ...current,
    user: {
      ...current.user,
      name: params.name?.trim() || current.user.name,
      avatar_id: params.avatarId,
    },
  };
  await saveAuthSession(next);
  return next;
}

/**
 * Complete Google sign-in using an OAuth id_token or access_token.
 */
export async function exchangeGoogleTokenForSession(params: {
  idToken?: string;
  accessToken?: string;
}): Promise<AuthSession> {
  const { apiUrl } = getGoogleOAuthConfig();
  const fallbackAvatar = await getStoredAvatarId();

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
      user: {
        ...json.user,
        avatar_id: (json.user.avatar_id || fallbackAvatar) as AvatarId,
      },
      mode: 'neondb',
      signedInAt: Date.now(),
    };
    await saveAuthSession(session);
    return session;
  }

  if (!params.accessToken) {
    throw new Error('Configure NeonDB API URL to verify Google ID tokens.');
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
      avatar_id: fallbackAvatar,
    },
    mode: 'local',
    signedInAt: Date.now(),
  };
  await saveAuthSession(session);
  return session;
}
