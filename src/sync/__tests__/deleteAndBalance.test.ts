import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockStorage = new Map<string, string>();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => mockStorage.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      mockStorage.set(key, value);
    }),
    removeItem: vi.fn(async (key: string) => {
      mockStorage.delete(key);
    }),
    multiRemove: vi.fn(async (keys: string[]) => {
      for (const k of keys) mockStorage.delete(k);
    }),
  },
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

vi.mock('../../db/nativeDb', () => ({
  getDatabase: vi.fn(),
  listAccounts: vi.fn(async () => []),
  listBudgets: vi.fn(async () => []),
  listLedgers: vi.fn(async () => []),
  listRecurringTemplates: vi.fn(async () => []),
  listTransactions: vi.fn(async () => []),
  upsertAccount: vi.fn(),
  upsertBudget: vi.fn(),
  upsertLedger: vi.fn(),
  upsertRecurringTemplate: vi.fn(),
}));

vi.mock('../../services/googleAuth', () => ({
  getGoogleOAuthConfig: vi.fn(() => ({
    webClientId: 'test-client',
    iosClientId: '',
    androidClientId: '',
    apiUrl: 'https://litespend.vercel.app',
  })),
  loadCustomApiUrl: vi.fn(async () => 'https://litespend.vercel.app'),
  getStoredAuthSession: vi.fn(async () => ({
    token: 'test-token',
    mode: 'neondb',
    signedInAt: 1000,
    user: {
      id: 'user_123',
      google_sub: null,
      email: 'test@example.com',
      name: 'Test User',
      avatar_url: null,
      avatar_id: 'shiba',
    },
  })),
}));

import {
  readWebSnapshot,
  resetWebSnapshot,
  webCreateTransactions,
  webDeleteTransaction,
  webUpsertAccount,
  webUpsertLedger,
} from '../../db/webStore';
import {
  bumpLocalMutationEpoch,
  pullAndHydrateFromNeonDb,
  syncWithNeonDb,
} from '../neonSyncEngine';
import { computeNetWorthSummary } from '../../domain/accounting/ledgerEngine';
import { formatMoney } from '../../domain/accounting/money';
import type { Transaction } from '../../types/domain';

function makeExpense(id: string, amountMinor: number, ledgerId = 'ledger_personal', accountId = 'acc_primary'): Transaction {
  return {
    id,
    ledgerId,
    type: 'expense',
    amountMinor,
    currency: 'MYR',
    accountId,
    toAccountId: null,
    toAmountMinor: null,
    exchangeRate: 1,
    feeMinor: 0,
    categoryId: 'cat_dining',
    note: `Item ${id}`,
    tags: [],
    dateIso: '2026-12-11',
    status: 'posted',
    batchId: null,
    recurringTemplateId: null,
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
  };
}

describe('Rapid deletion, serialized NeonDB sync, and negative balance deductions', () => {
  beforeEach(async () => {
    mockStorage.clear();
    vi.restoreAllMocks();
    await resetWebSnapshot();
  });

  it('deletes 2+ records back-to-back without wiping remaining records or corrupting balance', async () => {
    const now = Date.now();
    await webUpsertLedger({
      id: 'ledger_personal',
      name: 'Personal',
      currency: 'MYR',
      icon: 'book-open',
      isDefault: true,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    await webUpsertAccount({
      id: 'acc_primary',
      ledgerId: 'ledger_personal',
      name: 'Main Balance',
      type: 'cash',
      currency: 'MYR',
      balanceMinor: 200_000, // RM2,000.00 starting balance
      statementDay: null,
      dueDay: null,
      creditLimitMinor: null,
      isPrimary: true,
      icon: 'wallet',
      color: '#7CC4A8',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    await webCreateTransactions([
      makeExpense('tx_1', 10_000), // RM100
      makeExpense('tx_2', 25_000), // RM250
      makeExpense('tx_3', 15_000), // RM150
    ]);

    // Rapid concurrent deletion of 2 records (back-to-back without awaiting the first)
    await Promise.all([webDeleteTransaction('tx_1'), webDeleteTransaction('tx_2')]);

    const snap = await readWebSnapshot();
    const activeTxs = snap.transactions.filter((t) => t.deletedAt === null);
    expect(activeTxs).toHaveLength(1);
    expect(activeTxs[0].id).toBe('tx_3');

    const nw = computeNetWorthSummary(snap.accounts);
    // RM2,000 - RM150 = RM1,850.00
    expect(nw.netWorthMinor).toBe(185_000);
  });

  it('preserves starting balance when all transactions are deleted', async () => {
    const now = Date.now();
    await webUpsertAccount({
      id: 'acc_primary',
      ledgerId: 'ledger_personal',
      name: 'Main Balance',
      type: 'cash',
      currency: 'MYR',
      balanceMinor: 200_000, // RM2,000.00
      statementDay: null,
      dueDay: null,
      creditLimitMinor: null,
      isPrimary: true,
      icon: 'wallet',
      color: '#7CC4A8',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    await webCreateTransactions([makeExpense('tx_a', 5_000), makeExpense('tx_b', 12_000)]);
    await Promise.all([webDeleteTransaction('tx_a'), webDeleteTransaction('tx_b')]);

    const snap = await readWebSnapshot();
    expect(snap.transactions.filter((t) => t.deletedAt === null)).toHaveLength(0);
    expect(computeNetWorthSummary(snap.accounts).netWorthMinor).toBe(200_000);
  });

  it('rapid deletes + sync preserve remaining records, never push empty accounts, and block stale pulls', async () => {
    const now = Date.now();
    await webUpsertAccount({
      id: 'acc_primary',
      ledgerId: 'ledger_personal',
      name: 'Main Balance',
      type: 'cash',
      currency: 'MYR',
      balanceMinor: 100_000, // RM1,000.00
      statementDay: null,
      dueDay: null,
      creditLimitMinor: null,
      isPrimary: true,
      icon: 'wallet',
      color: '#7CC4A8',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    await webCreateTransactions([
      makeExpense('tx_1', 10_000),
      makeExpense('tx_2', 20_000),
      makeExpense('tx_3', 30_000),
    ]);

    const pushedPayloads: Array<{ accounts: unknown[]; transactions: Array<{ id: string; deletedAt: number | null }> }> = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        pushedPayloads.push(JSON.parse(String(init.body)));
        return {
          ok: true,
          json: async () => ({ ok: true, pushedCount: 5, serverTime: Date.now() }),
        } as Response;
      }
      // Simulate slow GET pull during which a local delete happens
      bumpLocalMutationEpoch();
      await webDeleteTransaction('tx_2');
      return {
        ok: true,
        json: async () => ({
          serverTime: Date.now(),
          ledgers: [],
          accounts: [],
          transactions: [],
          budgets: [],
          recurringTemplates: [],
        }),
      } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    // Delete tx_1 and trigger serialized sync + concurrent stale pull
    bumpLocalMutationEpoch();
    await webDeleteTransaction('tx_1');
    const [syncRes, pullRes] = await Promise.all([
      syncWithNeonDb(),
      pullAndHydrateFromNeonDb(),
    ]);

    expect(syncRes.status).toBe('synced');
    expect(syncRes.activeLedgerId).toBe('ledger_user_123');
    expect(pullRes.skippedStalePull).toBe(true);
    expect(pushedPayloads.length).toBeGreaterThanOrEqual(1);
    expect(pushedPayloads[0].accounts).toHaveLength(1);

    const snap = await readWebSnapshot();
    const activeTxs = snap.transactions.filter((t) => t.deletedAt === null);
    expect(activeTxs.map((t) => t.id)).toEqual(['tx_3']);
    // RM1,000 - RM300 = RM700.00
    expect(computeNetWorthSummary(snap.accounts).netWorthMinor).toBe(70_000);
  });

  it('auto-initializes an account from RM0 and deducts to -RM500.00 on expense (and +RM500.00 on income)', async () => {
    // Snapshot starts with zero accounts (e.g., empty/reset state)
    const initial = await readWebSnapshot();
    expect(initial.accounts).toHaveLength(0);

    // Log RM500 expense when starting at RM0.00 with empty accountId
    await webCreateTransactions([makeExpense('tx_exp_500', 50_000, 'ledger_personal', '')]);

    const afterExpense = await readWebSnapshot();
    expect(afterExpense.accounts).toHaveLength(1);
    const nwAfterExpense = computeNetWorthSummary(afterExpense.accounts).netWorthMinor;
    expect(nwAfterExpense).toBe(-50_000);
    expect(formatMoney(nwAfterExpense, 'MYR')).toBe('-RM500.00');

    // Reset to RM0 and log RM500 income -> RM500.00
    await resetWebSnapshot();
    await webCreateTransactions([
      {
        ...makeExpense('tx_inc_500', 50_000, 'ledger_personal', ''),
        type: 'income',
        categoryId: 'cat_salary',
      },
    ]);

    const afterIncome = await readWebSnapshot();
    const nwAfterIncome = computeNetWorthSummary(afterIncome.accounts).netWorthMinor;
    expect(nwAfterIncome).toBe(50_000);
    expect(formatMoney(nwAfterIncome, 'MYR')).toBe('RM500.00');
  });
});
