/**
 * Subscription & Entitlement Service (RevenueCat-ready + Dev Pro Toggle)
 *
 * Allows testing Free vs. Pro flows (especially the flagship AI Voice Batch Logger)
 * immediately in Settings without App Store / Play Store credentials.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY_DEV_PRO = '@litespend/dev_pro_enabled';

export interface EntitlementState {
  isPro: boolean;
  source: 'dev_toggle' | 'revenuecat' | 'free';
  planLabel: string;
}

export async function getEntitlementState(): Promise<EntitlementState> {
  try {
    const devPro = await AsyncStorage.getItem(STORAGE_KEY_DEV_PRO);
    if (devPro === 'true') {
      return {
        isPro: true,
        source: 'dev_toggle',
        planLabel: 'LiteSpend Pro (Dev Toggle)',
      };
    }
  } catch {
    // Fallback to free
  }

  // RevenueCat SDK hook point:
  // When EXPO_PUBLIC_REVENUECAT_API_KEY is configured in a native dev/prod build,
  // check Purchases.getCustomerInfo().entitlements.active['pro'] here.
  return {
    isPro: false,
    source: 'free',
    planLabel: 'LiteSpend Free',
  };
}

export async function setDevProEnabled(enabled: boolean): Promise<EntitlementState> {
  await AsyncStorage.setItem(STORAGE_KEY_DEV_PRO, enabled ? 'true' : 'false');
  return getEntitlementState();
}
