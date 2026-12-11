/**
 * NeonDB Cloud Sync Engine
 *
 * Bidirectional sync between local device storage (webStore on Web / SQLite on Native)
 * and NeonDB PostgreSQL via `/api/sync` scoped strictly to the authenticated user.
 */

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getDatabase,
  listAccounts,
  listBudgets,
  listLedgers,
  listRecurringTemplates,
  listTransactions,
  upsertAccount,
  upsertBudget,
  upsertLedger,
  upsertRecurringTemplate,
} from '../db/nativeDb';
import {
  readWebSnapshot,
  replaceWebSnapshot,
  resetWebSnapshot,
  webReadAndNormalizeSnapshot,
} from '../db/webStore';
import { getGoogleOAuthConfig, getStoredAuthSession, loadCustomApiUrl } from '../services/googleAuth';
import type {
  Account,
  Budget,
  Ledger,
  RecurringTemplate,
  Transaction,
} from '../types/domain';

const SYNC_CURSOR_KEY = '@litespend/neon_last_sync_at';
const STORAGE_KEY_ACTIVE_LEDGER = '@litespend/active_ledger_id';
const STORAGE_KEY_ONBOARDED = '@litespend/onboarded_v1';

let localMutationEpoch = 0;
let syncPushChain: Promise<NeonSyncResult> | null = null;

export function bumpLocalMutationEpoch(): number {
  localMutationEpoch += 1;
  return localMutationEpoch;
}

export function getLocalMutationEpoch(): number {
  return localMutationEpoch;
}

export interface NeonSyncResult {
  status: 'synced' | 'unauthenticated' | 'unconfigured' | 'error';
  pushedCount: number;
  cloudCount?: number;
  activeLedgerId?: string;
  hydratedFromCloud?: boolean;
  skippedStalePull?: boolean;
  message: string;
  syncedAt?: number;
}

interface CloudSyncSnapshot {
  serverTime?: number;
  ledgers?: Ledger[];
  accounts?: Account[];
  transactions?: Transaction[];
  budgets?: Budget[];
  recurringTemplates?: RecurringTemplate[];
}

function deduplicateClientAccounts<
  T extends {
    ledgers: Ledger[];
    accounts: Account[];
    transactions: Transaction[];
    budgets: Budget[];
    recurringTemplates: RecurringTemplate[];
  }
>(snap: T): T {
  const byLedger = new Map<string, Account[]>();
  for (const acc of snap.accounts) {
    if (acc.deletedAt !== null) continue;
    const list = byLedger.get(acc.ledgerId) ?? [];
    list.push(acc);
    byLedger.set(acc.ledgerId, list);
  }

  const remapIds = new Map<string, string>();
  const keptAccounts: Account[] = [];

  for (const [ledgerId, list] of byLedger.entries()) {
    if (list.length === 1) {
      keptAccounts.push({ ...list[0], isPrimary: true });
      continue;
    }
    const sorted = [...list].sort((a, b) => {
      if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
      return a.createdAt - b.createdAt;
    });
    const primary = sorted[0];
    const totalBalance = sorted.reduce((sum, a) => sum + a.balanceMinor, 0);
    for (const dup of sorted.slice(1)) {
      remapIds.set(dup.id, primary.id);
    }
    keptAccounts.push({
      ...primary,
      ledgerId,
      isPrimary: true,
      balanceMinor: totalBalance,
    });
  }

  if (remapIds.size === 0) {
    return { ...snap, accounts: keptAccounts };
  }

  return {
    ...snap,
    accounts: keptAccounts,
    transactions: snap.transactions.map((t) => ({
      ...t,
      accountId: remapIds.get(t.accountId) ?? t.accountId,
      toAccountId: t.toAccountId ? remapIds.get(t.toAccountId) ?? t.toAccountId : null,
    })),
    recurringTemplates: snap.recurringTemplates.map((r) => ({
      ...r,
      accountId: remapIds.get(r.accountId) ?? r.accountId,
      toAccountId: r.toAccountId ? remapIds.get(r.toAccountId) ?? r.toAccountId : null,
    })),
  };
}

function remapGenericDefaultLedger<
  T extends {
    ledgers: Ledger[];
    accounts: Account[];
    transactions: Transaction[];
    budgets: Budget[];
    recurringTemplates: RecurringTemplate[];
  }
>(snap: T, userId: string): T {
  const genericId = 'ledger_personal';
  const scopedId = `ledger_${userId}`;
  const hasGeneric = snap.ledgers.some((l) => l.id === genericId);
  if (!hasGeneric) return snap;

  return {
    ...snap,
    ledgers: snap.ledgers.map((l) => (l.id === genericId ? { ...l, id: scopedId } : l)),
    accounts: snap.accounts.map((a) =>
      a.ledgerId === genericId ? { ...a, ledgerId: scopedId } : a
    ),
    transactions: snap.transactions.map((t) =>
      t.ledgerId === genericId ? { ...t, ledgerId: scopedId } : t
    ),
    budgets: snap.budgets.map((b) =>
      b.ledgerId === genericId ? { ...b, ledgerId: scopedId } : b
    ),
    recurringTemplates: snap.recurringTemplates.map((r) =>
      r.ledgerId === genericId ? { ...r, ledgerId: scopedId } : r
    ),
  };
}

function pickPreferredLedgerId(ledgers: Ledger[], transactions: Transaction[]): string | undefined {
  const activeLedgers = ledgers.filter((l) => l.deletedAt === null);
  if (activeLedgers.length === 0) return undefined;

  const txCountByLedger = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.deletedAt === null) {
      txCountByLedger.set(tx.ledgerId, (txCountByLedger.get(tx.ledgerId) ?? 0) + 1);
    }
  }

  let bestLedger = activeLedgers.find((l) => l.isDefault) ?? activeLedgers[0];
  let bestCount = txCountByLedger.get(bestLedger.id) ?? 0;

  for (const ledger of activeLedgers) {
    const count = txCountByLedger.get(ledger.id) ?? 0;
    if (count > bestCount) {
      bestLedger = ledger;
      bestCount = count;
    }
  }
  return bestLedger.id;
}

async function applyCloudSnapshotToLocal(cloud: Required<Omit<CloudSyncSnapshot, 'serverTime'>>) {
  if (Platform.OS === 'web') {
    await replaceWebSnapshot(cloud);
    return;
  }

  const db = await getDatabase();
  await db.execAsync(`
    DELETE FROM transactions;
    DELETE FROM budgets;
    DELETE FROM recurring_templates;
    DELETE FROM accounts;
    DELETE FROM ledgers;
  `);

  for (const l of cloud.ledgers) {
    await upsertLedger(db, l);
  }
  for (const a of cloud.accounts) {
    await upsertAccount(db, a);
  }
  for (const b of cloud.budgets) {
    await upsertBudget(db, b);
  }
  for (const r of cloud.recurringTemplates) {
    await upsertRecurringTemplate(db, r);
  }
  for (const t of cloud.transactions) {
    await db.runAsync(
      `INSERT OR REPLACE INTO transactions (
        id, ledger_id, type, amount_minor, currency, account_id, to_account_id,
        to_amount_minor, exchange_rate, fee_minor, category_id, note, tags_json,
        date_iso, status, batch_id, recurring_template_id, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        t.id,
        t.ledgerId,
        t.type,
        t.amountMinor,
        t.currency,
        t.accountId,
        t.toAccountId,
        t.toAmountMinor,
        t.exchangeRate,
        t.feeMinor,
        t.categoryId,
        t.note,
        JSON.stringify(t.tags ?? []),
        t.dateIso,
        t.status,
        t.batchId,
        t.recurringTemplateId,
        t.createdAt,
        t.updatedAt,
        t.deletedAt,
      ]
    );
  }
}

export async function clearLocalUserData(): Promise<void> {
  await AsyncStorage.multiRemove([
    SYNC_CURSOR_KEY,
    STORAGE_KEY_ACTIVE_LEDGER,
    STORAGE_KEY_ONBOARDED,
  ]);
  if (Platform.OS === 'web') {
    await resetWebSnapshot();
    return;
  }
  const db = await getDatabase();
  await db.execAsync(`
    DELETE FROM transactions;
    DELETE FROM budgets;
    DELETE FROM recurring_templates;
    DELETE FROM accounts;
    DELETE FROM ledgers;
  `);
}

export function syncWithNeonDb(): Promise<NeonSyncResult> {
  const previous = syncPushChain ?? Promise.resolve({
    status: 'synced',
    pushedCount: 0,
    message: '',
  } as NeonSyncResult);

  const next = previous.then(executeSyncWithNeonDb, executeSyncWithNeonDb);
  syncPushChain = next;
  void next.finally(() => {
    if (syncPushChain === next) {
      syncPushChain = null;
    }
  });
  return next;
}

async function executeSyncWithNeonDb(): Promise<NeonSyncResult> {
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
  if (!session || session.mode !== 'neondb') {
    return {
      status: 'unauthenticated',
      pushedCount: 0,
      message: 'Sign in with Google or Email to sync your data to NeonDB.',
    };
  }

  try {
    let payload: {
      ledgers: Ledger[];
      accounts: Account[];
      transactions: Transaction[];
      budgets: Budget[];
      recurringTemplates: RecurringTemplate[];
    };
    let remappedLedgerId: string | undefined;
    const pushStartEpoch = localMutationEpoch;

    if (Platform.OS === 'web') {
      payload = await webReadAndNormalizeSnapshot((snap) => {
        const hadGeneric = snap.ledgers.some((l) => l.id === 'ledger_personal');
        if (hadGeneric) {
          remappedLedgerId = `ledger_${session.user.id}`;
        }
        const normalized = deduplicateClientAccounts(
          remapGenericDefaultLedger(
            {
              ledgers: snap.ledgers,
              accounts: snap.accounts,
              transactions: snap.transactions,
              budgets: snap.budgets,
              recurringTemplates: snap.recurringTemplates,
            },
            session.user.id
          )
        );
        return {
          next: normalized,
          changed: hadGeneric || normalized.accounts.length !== snap.accounts.length,
        };
      });
    } else {
      const db = await getDatabase();
      const ledgers = await listLedgers(db);
      const accounts = await listAccounts(db);
      const transactions = await listTransactions(db);
      const budgets = (await Promise.all(ledgers.map((l) => listBudgets(db, l.id)))).flat();
      const recurringTemplates = (
        await Promise.all(ledgers.map((l) => listRecurringTemplates(db, l.id)))
      ).flat();

      const rawSnap = { ledgers, accounts, transactions, budgets, recurringTemplates };
      const hadGeneric = rawSnap.ledgers.some((l) => l.id === 'ledger_personal');
      remappedLedgerId = hadGeneric ? `ledger_${session.user.id}` : undefined;
      payload = deduplicateClientAccounts(
        remapGenericDefaultLedger(rawSnap, session.user.id)
      );
    }

    if (remappedLedgerId) {
      await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_LEDGER, remappedLedgerId);
    }

    const res = await fetch(`${apiUrl.replace(/\/$/, '')}/api/sync`, {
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

    // If a local mutation occurred while the push was in flight, push the newer local state too
    if (localMutationEpoch !== pushStartEpoch) {
      const retryRes = await executeSyncWithNeonDb();
      return {
        ...retryRes,
        activeLedgerId: retryRes.activeLedgerId ?? remappedLedgerId,
      };
    }

    const syncedAt = json.serverTime ?? Date.now();
    await AsyncStorage.setItem(SYNC_CURSOR_KEY, String(syncedAt));
    return {
      status: 'synced',
      pushedCount: json.pushedCount ?? 0,
      activeLedgerId: remappedLedgerId,
      syncedAt,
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

/**
 * Authoritative cloud pull on login & app launch:
 * - If NeonDB already has records for this user, replaces local seed/default data with cloud snapshot
 *   and returns the cloud ledger containing transactions.
 * - If NeonDB is empty and `pushLocalIfCloudEmpty` is true while the device has real user-created
 *   transactions/accounts, pushes local records up once so desktop data is preserved.
 */
export async function pullAndHydrateFromNeonDb(options?: {
  pushLocalIfCloudEmpty?: boolean;
}): Promise<NeonSyncResult> {
  await loadCustomApiUrl();
  const { apiUrl } = getGoogleOAuthConfig();
  if (!apiUrl) {
    return {
      status: 'unconfigured',
      pushedCount: 0,
      message: 'NeonDB API URL is not configured.',
    };
  }

  const session = await getStoredAuthSession();
  if (!session || session.mode !== 'neondb') {
    return {
      status: 'unauthenticated',
      pushedCount: 0,
      message: 'Sign in with Google or Email to sync with NeonDB.',
    };
  }

  try {
    const pullStartEpoch = localMutationEpoch;
    const res = await fetch(`${apiUrl.replace(/\/$/, '')}/api/sync?since=0`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${session.token}`,
      },
    });
    const json = (await res.json()) as CloudSyncSnapshot & { error?: string };
    if (!res.ok) {
      throw new Error(json.error ?? `NeonDB pull failed (${res.status}).`);
    }

    if (localMutationEpoch !== pullStartEpoch) {
      return {
        status: 'synced',
        pushedCount: 0,
        skippedStalePull: true,
        message: 'Skipped stale cloud pull to preserve newer local changes.',
      };
    }

    const cloud = deduplicateClientAccounts({
      ledgers: json.ledgers ?? [],
      accounts: json.accounts ?? [],
      transactions: json.transactions ?? [],
      budgets: json.budgets ?? [],
      recurringTemplates: json.recurringTemplates ?? [],
    });

    const cloudCount =
      cloud.ledgers.length +
      cloud.accounts.length +
      cloud.transactions.length +
      cloud.budgets.length +
      cloud.recurringTemplates.length;

    if (cloudCount > 0) {
      await applyCloudSnapshotToLocal(cloud);
      const preferredLedgerId = pickPreferredLedgerId(cloud.ledgers, cloud.transactions);
      if (preferredLedgerId) {
        await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_LEDGER, preferredLedgerId);
      }
      await AsyncStorage.setItem(STORAGE_KEY_ONBOARDED, 'true');
      const syncedAt = json.serverTime ?? Date.now();
      await AsyncStorage.setItem(SYNC_CURSOR_KEY, String(syncedAt));

      return {
        status: 'synced',
        pushedCount: 0,
        cloudCount,
        activeLedgerId: preferredLedgerId,
        hydratedFromCloud: true,
        syncedAt,
        message: `Loaded ${cloud.transactions.length} transaction(s) & ${cloud.accounts.length} account(s) from NeonDB.`,
      };
    }

    // Cloud is empty: if device already has real user-created records, push them up once
    if (options?.pushLocalIfCloudEmpty) {
      let hasRealLocalData = false;
      if (Platform.OS === 'web') {
        const snap = await readWebSnapshot();
        hasRealLocalData = snap.transactions.length > 0 || snap.accounts.length > 0;
      } else {
        const db = await getDatabase();
        const txs = await listTransactions(db);
        const accs = await listAccounts(db);
        hasRealLocalData = txs.length > 0 || accs.length > 0;
      }

      if (hasRealLocalData) {
        return await syncWithNeonDb();
      }
    }

    return {
      status: 'synced',
      pushedCount: 0,
      cloudCount: 0,
      syncedAt: json.serverTime ?? Date.now(),
      message: 'Connected to NeonDB (no cloud records yet).',
    };
  } catch (err) {
    return {
      status: 'error',
      pushedCount: 0,
      message: err instanceof Error ? err.message : 'NeonDB pull failed.',
    };
  }
}
