import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AvatarId } from '../types/domain';

export const AUTH_STORAGE_KEY = '@litespend/google_neon_session_v1';
export const CUSTOM_API_URL_KEY = '@litespend/custom_neon_api_url';
export const LOCAL_AVATAR_KEY = '@litespend/local_avatar_id';
export const LOCAL_USERS_KEY = '@litespend/local_accounts_v1';

export const DEFAULT_GOOGLE_WEB_CLIENT_ID =
  '702170802983-qcs3e2r4q0rhtsdde0e07pk76n8f6ks6.apps.googleusercontent.com';

export interface GoogleNeonUser {
  id: string;
  google_sub: string | null;
  email: string;
  name: string;
  avatar_url: string | null;
  avatar_id: AvatarId;
  is_pro?: boolean;
  voice_trial_used_count?: number;
  planTier?: 'free' | 'plus' | 'pro';
  voiceMonthlyUsedCount?: number;
  voiceMonthlyLimit?: number;
  isOwnerUnlimited?: boolean;
}

export interface AuthSession {
  token: string;
  user: GoogleNeonUser;
  mode: 'neondb' | 'local';
  signedInAt: number;
}

let cachedCustomApiUrl: string | null = null;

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
