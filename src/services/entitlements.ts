/**
 * Subscription & Entitlement Service (RevenueCat-ready + Gated Dev Pro Toggle)
 *
 * - Dev Pro Toggle is ONLY enabled when `NODE_ENV !== 'production'` or `EXPO_PUBLIC_ENABLE_DEV_PRO === 'true'`.
 * - Free users also receive 5 AI Voice trial parses (enforced server-side in NeonDB).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { getStoredAuthSession } from './authSessionStorage';

const STORAGE_KEY_DEV_PRO = '@litespend/dev_pro_enabled';
const STORAGE_KEY_LOCAL_TRIAL_USED = '@litespend/local_voice_trial_used';
export const FREE_VOICE_TRIAL_MAX = 5;

export interface EntitlementState {
  isPro: boolean;
  planTier: 'free' | 'plus' | 'pro';
  isOwnerUnlimited: boolean;
  canViewAllTimeHistory: boolean;
  canExportCsv: boolean;
  source: 'dev_toggle' | 'revenuecat' | 'neondb_pro' | 'free';
  planLabel: string;
  devToggleAllowed: boolean;
  trialUsed: number;
  trialRemaining: number;
  monthlyUsed: number;
  monthlyLimit: number;
}

export function canViewAllTimeHistory(
  planTier: 'free' | 'plus' | 'pro',
  isOwnerUnlimited = false
): boolean {
  return isOwnerUnlimited || planTier === 'plus' || planTier === 'pro';
}

export function canExportCsv(
  planTier: 'free' | 'plus' | 'pro',
  isOwnerUnlimited = false
): boolean {
  return isOwnerUnlimited || planTier === 'pro';
}

export function isDevProToggleAllowed(): boolean {
  const isProd = process.env.NODE_ENV === 'production';
  const explicitFlag = process.env.EXPO_PUBLIC_ENABLE_DEV_PRO === 'true';
  return !isProd || explicitFlag;
}

export async function getLocalTrialUsedCount(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY_LOCAL_TRIAL_USED);
    const parsed = Number(raw ?? 0);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export async function incrementLocalTrialUsedCount(): Promise<number> {
  const next = (await getLocalTrialUsedCount()) + 1;
  await AsyncStorage.setItem(STORAGE_KEY_LOCAL_TRIAL_USED, String(next));
  return next;
}

export async function getEntitlementState(): Promise<EntitlementState> {
  const devToggleAllowed = isDevProToggleAllowed();
  const session = await getStoredAuthSession();
  const localTrialUsed = await getLocalTrialUsedCount();
  const serverTrialUsed = session?.user.voice_trial_used_count ?? 0;
  const trialUsed = Math.max(localTrialUsed, serverTrialUsed);
  const trialRemaining = Math.max(0, FREE_VOICE_TRIAL_MAX - trialUsed);
  const isOwnerUnlimited = Boolean(session?.user.isOwnerUnlimited);
  const resolvedTier: 'free' | 'plus' | 'pro' =
    session?.user.planTier ?? (session?.user.is_pro ? 'pro' : 'free');
  const monthlyLimit =
    session?.user.voiceMonthlyLimit ??
    (resolvedTier === 'pro' ? 100 : resolvedTier === 'plus' ? 50 : 5);
  const monthlyUsed =
    session?.user.voiceMonthlyUsedCount ?? (resolvedTier === 'free' ? trialUsed : 0);

  if (devToggleAllowed) {
    try {
      const devPro = await AsyncStorage.getItem(STORAGE_KEY_DEV_PRO);
      if (devPro === 'true') {
        return {
          isPro: true,
          planTier: 'pro',
          isOwnerUnlimited,
          canViewAllTimeHistory: true,
          canExportCsv: true,
          source: 'dev_toggle',
          planLabel: 'LiteSpend Pro (Dev)',
          devToggleAllowed,
          trialUsed,
          trialRemaining,
          monthlyUsed,
          monthlyLimit: 100,
        };
      }
    } catch {
      // Ignore storage error
    }
  }

  if (session?.user.is_pro || resolvedTier !== 'free' || isOwnerUnlimited) {
    const effectiveTier = isOwnerUnlimited
      ? 'pro'
      : resolvedTier === 'free'
      ? 'pro'
      : resolvedTier;
    return {
      isPro: true,
      planTier: effectiveTier,
      isOwnerUnlimited,
      canViewAllTimeHistory: canViewAllTimeHistory(effectiveTier, isOwnerUnlimited),
      canExportCsv: canExportCsv(effectiveTier, isOwnerUnlimited),
      source: 'neondb_pro',
      planLabel: effectiveTier === 'plus' ? 'LiteSpend Plus' : 'LiteSpend Pro',
      devToggleAllowed,
      trialUsed,
      trialRemaining,
      monthlyUsed,
      monthlyLimit,
    };
  }

  // RevenueCat SDK hook point:
  // When EXPO_PUBLIC_REVENUECAT_API_KEY is configured in a native dev/prod build,
  // check Purchases.getCustomerInfo().entitlements.active['pro'] here.
  return {
    isPro: false,
    planTier: 'free',
    isOwnerUnlimited: false,
    canViewAllTimeHistory: false,
    canExportCsv: false,
    source: 'free',
    planLabel: 'LiteSpend Free',
    devToggleAllowed,
    trialUsed,
    trialRemaining,
    monthlyUsed,
    monthlyLimit,
  };
}

export async function setDevProEnabled(enabled: boolean): Promise<EntitlementState> {
  if (!isDevProToggleAllowed()) {
    return getEntitlementState();
  }
  await AsyncStorage.setItem(STORAGE_KEY_DEV_PRO, enabled ? 'true' : 'false');
  return getEntitlementState();
}
