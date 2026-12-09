/**
 * Local-First Offline Cloud Sync Engine
 *
 * Pushes queued SQLite mutations (`sync_queue`) to Supabase when authenticated & online,
 * with retry tracking and graceful offline degradation.
 */

import { Platform } from 'react-native';
import { getDatabase } from '../db/nativeDb';
import { getSupabaseClient } from '../services/supabase';

export interface SyncResult {
  status: 'synced' | 'offline_or_unconfigured' | 'unauthenticated' | 'partial_error';
  pushedCount: number;
  remainingQueueCount: number;
  message: string;
}

const ENTITY_TABLE_MAP: Record<string, string> = {
  ledger: 'ledgers',
  account: 'accounts',
  category: 'categories',
  transaction: 'transactions',
  budget: 'budgets',
  recurring_template: 'recurring_templates',
};

export async function getPendingSyncCount(): Promise<number> {
  if (Platform.OS === 'web') return 0;
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM sync_queue`);
  return row?.cnt ?? 0;
}

export async function flushSyncQueue(): Promise<SyncResult> {
  const supabase = getSupabaseClient();
  const pendingBefore = await getPendingSyncCount();

  if (!supabase) {
    return {
      status: 'offline_or_unconfigured',
      pushedCount: 0,
      remainingQueueCount: pendingBefore,
      message: 'Local-first mode active. Configure EXPO_PUBLIC_SUPABASE_URL to enable cloud sync.',
    };
  }

  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) {
    return {
      status: 'unauthenticated',
      pushedCount: 0,
      remainingQueueCount: pendingBefore,
      message: 'Sign in to sync your local ledger across devices.',
    };
  }

  const db = await getDatabase();
  const items = await db.getAllAsync<{
    id: string;
    entity_type: string;
    entity_id: string;
    operation: 'upsert' | 'delete';
    payload_json: string;
    attempts: number;
  }>(`SELECT id, entity_type, entity_id, operation, payload_json, attempts FROM sync_queue ORDER BY created_at ASC LIMIT 100`);

  let pushedCount = 0;
  let hadError = false;

  for (const item of items) {
    const table = ENTITY_TABLE_MAP[item.entity_type];
    if (!table) continue;

    try {
      const payload = JSON.parse(item.payload_json) as Record<string, unknown>;
      if (item.operation === 'delete') {
        const { error } = await supabase
          .from(table)
          .update({ deleted_at: payload.deletedAt ?? Date.now(), updated_at: Date.now() })
          .eq('id', item.entity_id)
          .eq('user_id', userId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from(table)
          .upsert({ ...payload, user_id: userId }, { onConflict: 'id' });
        if (error) throw error;
      }

      await db.runAsync(`DELETE FROM sync_queue WHERE id = ?`, [item.id]);
      pushedCount++;
    } catch (err) {
      hadError = true;
      await db.runAsync(
        `UPDATE sync_queue SET attempts = attempts + 1, last_error = ? WHERE id = ?`,
        [err instanceof Error ? err.message : 'Sync error', item.id]
      );
    }
  }

  const remainingQueueCount = await getPendingSyncCount();
  return {
    status: hadError ? 'partial_error' : 'synced',
    pushedCount,
    remainingQueueCount,
    message: hadError
      ? `Synced ${pushedCount} item(s); ${remainingQueueCount} remaining to retry.`
      : `All changes synced (${pushedCount} pushed).`,
  };
}
