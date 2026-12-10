/**
 * NeonDB Cloud Sync Engine
 *
 * Syncs local data (from SQLite on iOS/Android or webStore on Web) with NeonDB PostgreSQL
 * via the authenticated `/api/sync` endpoint scoped to the user's single Google account.
 */

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getDatabase, listAccounts, listBudgets, listLedgers, listRecurringTemplates, listTransactions } from '../db/nativeDb';
import { readWebSnapshot } from '../db/webStore';
import { getGoogleOAuthConfig, getStoredAuthSession, loadCustomApiUrl } from '../services/googleAuth';

const SYNC_CURSOR_KEY = '@litespend/neon_last_sync_at';

export interface NeonSyncResult {
  status: 'synced' | 'unauthenticated' | 'unconfigured' | 'error';
  pushedCount: number;
  message: string;
}

export async function syncWithNeonDb(): Promise<NeonSyncResult> {
  await loadCustomApiUrl();
  const { apiUrl } = getGoogleOAuthConfig();
  if (!apiUrl) {
    return {
      status: 'unconfigured',
      pushedCount: 0,
      message:
        'Local-first mode active. Connect your NeonDB API URL in Account / Settings to sync across devices.',
    };
  }

  const session = await getStoredAuthSession();
  if (!session) {
    return {
      status: 'unauthenticated',
      pushedCount: 0,
      message: 'Sign in with Google to sync your data to your personal NeonDB account.',
    };
  }

  try {
    let payload: Record<string, unknown>;
    if (Platform.OS === 'web') {
      const snap = await readWebSnapshot();
      payload = {
        ledgers: snap.ledgers,
        accounts: snap.accounts,
        transactions: snap.transactions,
        budgets: snap.budgets,
        recurringTemplates: snap.recurringTemplates,
      };
    } else {
      const db = await getDatabase();
      const ledgers = await listLedgers(db);
      const accounts = await listAccounts(db);
      const transactions = await listTransactions(db);
      const budgetsAll = (
        await Promise.all(ledgers.map((l) => listBudgets(db, l.id)))
      ).flat();
      const recurringAll = (
        await Promise.all(ledgers.map((l) => listRecurringTemplates(db, l.id)))
      ).flat();

      payload = {
        ledgers,
        accounts,
        transactions,
        budgets: budgetsAll,
        recurringTemplates: recurringAll,
      };
    }

    const res = await fetch(`${apiUrl}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify(payload),
    });

    const json = (await res.json()) as {
      ok?: boolean;
      pushedCount?: number;
      serverTime?: number;
      error?: string;
    };
    if (!res.ok || !json.ok) {
      throw new Error(json.error ?? 'NeonDB sync failed.');
    }

    await AsyncStorage.setItem(SYNC_CURSOR_KEY, String(json.serverTime ?? Date.now()));
    return {
      status: 'synced',
      pushedCount: json.pushedCount ?? 0,
      message: `Synced ${json.pushedCount ?? 0} record(s) to NeonDB for ${session.user.email}.`,
    };
  } catch (err) {
    return {
      status: 'error',
      pushedCount: 0,
      message: err instanceof Error ? err.message : 'NeonDB sync error.',
    };
  }
}
