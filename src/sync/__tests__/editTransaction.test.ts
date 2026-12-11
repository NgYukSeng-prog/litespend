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

import {
  readWebSnapshot,
  resetWebSnapshot,
  webCreateTransactions,
  webUpdateTransaction,
  webUpsertAccount,
  webUpsertLedger,
} from '../../db/webStore';
import { computeNetWorthSummary } from '../../domain/accounting/ledgerEngine';
import type { Transaction } from '../../types/domain';

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx_edit_1',
    ledgerId: 'ledger_personal',
    type: 'expense',
    amountMinor: 5_000,
    currency: 'MYR',
    accountId: 'acc_primary',
    toAccountId: null,
    toAmountMinor: null,
    exchangeRate: 1,
    feeMinor: 0,
    categoryId: 'cat_dining',
    note: 'Lunch',
    tags: [],
    dateIso: '2026-12-11',
    status: 'posted',
    batchId: null,
    recurringTemplateId: null,
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
    ...overrides,
  };
}

describe('Transaction editing & balance recalculation', () => {
  beforeEach(async () => {
    mockStorage.clear();
    await resetWebSnapshot();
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
  });

  it('editing an existing expense amount (RM50 -> RM80) updates Your Balance by -RM30', async () => {
    await webCreateTransactions([makeTx({ id: 'tx_1', amountMinor: 5_000 })]);

    let snap = await readWebSnapshot();
    expect(computeNetWorthSummary(snap.accounts).netWorthMinor).toBe(95_000); // RM950.00

    await webUpdateTransaction('tx_1', { amountMinor: 8_000, note: 'Dinner' });

    snap = await readWebSnapshot();
    expect(computeNetWorthSummary(snap.accounts).netWorthMinor).toBe(92_000); // RM920.00 (-RM30)
    expect(snap.transactions[0].note).toBe('Dinner');
  });

  it('flipping a saved transaction from expense (-RM100) to income (+RM100) updates Your Balance by +RM200', async () => {
    await webCreateTransactions([makeTx({ id: 'tx_flip', type: 'expense', amountMinor: 10_000 })]);

    let snap = await readWebSnapshot();
    expect(computeNetWorthSummary(snap.accounts).netWorthMinor).toBe(90_000); // RM900.00

    await webUpdateTransaction('tx_flip', {
      type: 'income',
      categoryId: 'cat_salary',
    });

    snap = await readWebSnapshot();
    expect(computeNetWorthSummary(snap.accounts).netWorthMinor).toBe(110_000); // RM1,100.00 (+RM200)
    expect(snap.transactions[0].type).toBe('income');
    expect(snap.transactions[0].categoryId).toBe('cat_salary');
  });

  it('editing a transaction date to a previous month persists the new date and keeps balance accurate', async () => {
    await webCreateTransactions([makeTx({ id: 'tx_date', amountMinor: 2_500, dateIso: '2026-12-11' })]);

    await webUpdateTransaction('tx_date', { dateIso: '2026-11-15' });

    const snap = await readWebSnapshot();
    expect(snap.transactions[0].dateIso).toBe('2026-11-15');
    expect(computeNetWorthSummary(snap.accounts).netWorthMinor).toBe(97_500);
  });
});
