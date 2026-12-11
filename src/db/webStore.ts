/**
 * Web Storage Fallback (AsyncStorage / localStorage)
 * Used on static web hosts (e.g. GitHub Pages) where COOP/COEP headers for expo-sqlite WASM are unavailable.
 * Uses the exact same double-entry accounting engine (`applyBalanceDeltasToAccounts`, `computeAccountBalanceDeltas`).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  Account,
  Budget,
  Category,
  ExchangeRate,
  Ledger,
  RecurringTemplate,
  Transaction,
} from '../types/domain';
import {
  applyBalanceDeltasToAccounts,
  computeAccountBalanceDeltas,
  validateTransaction,
} from '../domain/accounting/ledgerEngine';
import { ALL_DEFAULT_CATEGORIES } from './seed';

const WEB_STORE_KEY = '@litespend/web_db_v1';

let webMutationChain: Promise<unknown> = Promise.resolve();

function enqueueWebMutation<T>(task: () => Promise<T>): Promise<T> {
  const run = webMutationChain.then(task, task);
  webMutationChain = run.catch(() => {});
  return run;
}

interface WebDbSnapshot {
  ledgers: Ledger[];
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurringTemplates: RecurringTemplate[];
  exchangeRates: ExchangeRate[];
}

function createInitialSnapshot(): WebDbSnapshot {
  const now = Date.now();
  return {
    ledgers: [
      {
        id: 'ledger_personal',
        name: 'Personal',
        currency: 'USD',
        icon: 'book-open',
        isDefault: true,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    accounts: [],
    categories: ALL_DEFAULT_CATEGORIES.map((c) => ({
      ...c,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    })),
    transactions: [],
    budgets: [],
    recurringTemplates: [],
    exchangeRates: [],
  };
}

export async function readWebSnapshot(): Promise<WebDbSnapshot> {
  const raw = await AsyncStorage.getItem(WEB_STORE_KEY);
  if (!raw) {
    const init = createInitialSnapshot();
    await AsyncStorage.setItem(WEB_STORE_KEY, JSON.stringify(init));
    return init;
  }
  return JSON.parse(raw) as WebDbSnapshot;
}

async function writeWebSnapshot(snap: WebDbSnapshot): Promise<void> {
  await AsyncStorage.setItem(WEB_STORE_KEY, JSON.stringify(snap));
}

export async function replaceWebSnapshot(
  cloud: Partial<Omit<WebDbSnapshot, 'categories' | 'exchangeRates'>>
): Promise<WebDbSnapshot> {
  return enqueueWebMutation(async () => {
    const current = await readWebSnapshot();
    const next: WebDbSnapshot = {
      ledgers: cloud.ledgers ?? current.ledgers,
      accounts: cloud.accounts ?? current.accounts,
      categories: current.categories,
      transactions: cloud.transactions ?? current.transactions,
      budgets: cloud.budgets ?? current.budgets,
      recurringTemplates: cloud.recurringTemplates ?? current.recurringTemplates,
      exchangeRates: current.exchangeRates,
    };
    await writeWebSnapshot(next);
    return next;
  });
}

/**
 * Atomically reads and optionally transforms the web snapshot inside the mutation queue,
 * guaranteeing concurrent deletes/adds can never be overwritten by stale sync normalization.
 */
export async function webReadAndNormalizeSnapshot<
  T extends {
    ledgers: Ledger[];
    accounts: Account[];
    transactions: Transaction[];
    budgets: Budget[];
    recurringTemplates: RecurringTemplate[];
  }
>(normalize: (snap: WebDbSnapshot) => { next: T; changed: boolean }): Promise<T> {
  return enqueueWebMutation(async () => {
    const current = await readWebSnapshot();
    const { next, changed } = normalize(current);
    if (changed) {
      await writeWebSnapshot({
        ...current,
        ledgers: next.ledgers,
        accounts: next.accounts,
        transactions: next.transactions,
        budgets: next.budgets,
        recurringTemplates: next.recurringTemplates,
      });
    }
    return next;
  });
}

export async function resetWebSnapshot(): Promise<WebDbSnapshot> {
  return enqueueWebMutation(async () => {
    const fresh = createInitialSnapshot();
    await writeWebSnapshot(fresh);
    return fresh;
  });
}

function ensurePrimaryAccountInSnapshot(
  snap: WebDbSnapshot,
  ledgerId: string,
  currency: string,
  now: number
): Account {
  const activeLedger = snap.ledgers.find((l) => l.id === ledgerId && l.deletedAt === null);
  if (!activeLedger) {
    snap.ledgers.push({
      id: ledgerId,
      name: 'Personal',
      currency,
      icon: 'book-open',
      isDefault: snap.ledgers.filter((l) => l.deletedAt === null).length === 0,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }

  const activeAccounts = snap.accounts.filter(
    (a) => a.ledgerId === ledgerId && a.deletedAt === null
  );
  if (activeAccounts.length > 0) {
    return activeAccounts.find((a) => a.isPrimary) ?? activeAccounts[0];
  }

  const created: Account = {
    id: `acc_primary_${ledgerId}`,
    ledgerId,
    name: 'Main Balance',
    type: 'cash',
    currency,
    balanceMinor: 0,
    statementDay: null,
    dueDay: null,
    creditLimitMinor: null,
    isPrimary: true,
    icon: 'wallet',
    color: '#7CC4A8',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  snap.accounts.push(created);
  return created;
}

function applyDeltasWithTimestamp(
  accounts: Account[],
  deltas: ReturnType<typeof computeAccountBalanceDeltas>,
  now: number
): Account[] {
  if (deltas.length === 0) return accounts;
  const touchedIds = new Set(deltas.map((d) => d.accountId));
  return applyBalanceDeltasToAccounts(accounts, deltas).map((acc) =>
    touchedIds.has(acc.id) ? { ...acc, updatedAt: now } : acc
  );
}

export async function webUpsertLedger(ledger: Ledger): Promise<void> {
  return enqueueWebMutation(async () => {
    const snap = await readWebSnapshot();
    const idx = snap.ledgers.findIndex((l) => l.id === ledger.id);
    if (idx >= 0) snap.ledgers[idx] = ledger;
    else snap.ledgers.push(ledger);
    await writeWebSnapshot(snap);
  });
}

export async function webUpsertAccount(account: Account): Promise<void> {
  return enqueueWebMutation(async () => {
    const snap = await readWebSnapshot();
    if (account.isPrimary) {
      snap.accounts = snap.accounts.map((a) =>
        a.ledgerId === account.ledgerId && a.id !== account.id
          ? { ...a, isPrimary: false }
          : a
      );
    }
    const idx = snap.accounts.findIndex((a) => a.id === account.id);
    if (idx >= 0) snap.accounts[idx] = account;
    else snap.accounts.push(account);
    await writeWebSnapshot(snap);
  });
}

export async function webCreateTransactions(txs: Transaction[]): Promise<void> {
  return enqueueWebMutation(async () => {
    const snap = await readWebSnapshot();
    const now = Date.now();
    const normalizedTxs: Transaction[] = txs.map((tx) => {
      const hasMatchingAccount = snap.accounts.some(
        (a) => a.id === tx.accountId && a.deletedAt === null
      );
      let resolvedAccountId = tx.accountId;
      if (!hasMatchingAccount) {
        const primary = ensurePrimaryAccountInSnapshot(snap, tx.ledgerId, tx.currency, now);
        resolvedAccountId = primary.id;
      }
      return { ...tx, accountId: resolvedAccountId };
    });

    for (const tx of normalizedTxs) {
      const check = validateTransaction(tx);
      if (!check.valid) throw new Error(check.errors.join(' '));
    }

    for (const tx of normalizedTxs) {
      snap.transactions.unshift(tx);
      const toAcc = tx.toAccountId
        ? snap.accounts.find((a) => a.id === tx.toAccountId)
        : undefined;
      const deltas = computeAccountBalanceDeltas(tx, {
        direction: 1,
        toAccountCurrency: toAcc?.currency,
      });
      snap.accounts = applyDeltasWithTimestamp(snap.accounts, deltas, now);
    }
    await writeWebSnapshot(snap);
  });
}

export async function webUndoBatch(batchId: string): Promise<void> {
  return enqueueWebMutation(async () => {
    const snap = await readWebSnapshot();
    const now = Date.now();
    for (const tx of snap.transactions) {
      if (tx.batchId === batchId && tx.deletedAt === null) {
        const toAcc = tx.toAccountId
          ? snap.accounts.find((a) => a.id === tx.toAccountId)
          : undefined;
        const deltas = computeAccountBalanceDeltas(tx, {
          direction: -1,
          toAccountCurrency: toAcc?.currency,
        });
        snap.accounts = applyDeltasWithTimestamp(snap.accounts, deltas, now);
        tx.deletedAt = now;
        tx.updatedAt = now;
      }
    }
    await writeWebSnapshot(snap);
  });
}

export async function webDeleteTransaction(id: string): Promise<void> {
  return enqueueWebMutation(async () => {
    const snap = await readWebSnapshot();
    const now = Date.now();
    const tx = snap.transactions.find((t) => t.id === id && t.deletedAt === null);
    if (!tx) return;
    const toAcc = tx.toAccountId
      ? snap.accounts.find((a) => a.id === tx.toAccountId)
      : undefined;
    const deltas = computeAccountBalanceDeltas(tx, {
      direction: -1,
      toAccountCurrency: toAcc?.currency,
    });
    snap.accounts = applyDeltasWithTimestamp(snap.accounts, deltas, now);
    tx.deletedAt = now;
    tx.updatedAt = now;
    await writeWebSnapshot(snap);
  });
}

export async function webUpdateTransaction(
  id: string,
  updates: Partial<
    Pick<
      Transaction,
      | 'type'
      | 'amountMinor'
      | 'categoryId'
      | 'note'
      | 'tags'
      | 'dateIso'
      | 'status'
      | 'accountId'
      | 'toAccountId'
      | 'toAmountMinor'
      | 'exchangeRate'
      | 'feeMinor'
    >
  >
): Promise<void> {
  return enqueueWebMutation(async () => {
    const snap = await readWebSnapshot();
    const now = Date.now();
    const idx = snap.transactions.findIndex((t) => t.id === id && t.deletedAt === null);
    if (idx < 0) return;

    const oldTx = snap.transactions[idx];
    const nextTx: Transaction = {
      ...oldTx,
      ...updates,
      updatedAt: now,
    };

    const check = validateTransaction(nextTx);
    if (!check.valid) throw new Error(check.errors.join(' '));

    const oldToAcc = oldTx.toAccountId
      ? snap.accounts.find((a) => a.id === oldTx.toAccountId)
      : undefined;
    const reverseDeltas = computeAccountBalanceDeltas(oldTx, {
      direction: -1,
      toAccountCurrency: oldToAcc?.currency,
    });
    snap.accounts = applyDeltasWithTimestamp(snap.accounts, reverseDeltas, now);

    const newToAcc = nextTx.toAccountId
      ? snap.accounts.find((a) => a.id === nextTx.toAccountId)
      : undefined;
    const applyDeltas = computeAccountBalanceDeltas(nextTx, {
      direction: 1,
      toAccountCurrency: newToAcc?.currency,
    });
    snap.accounts = applyDeltasWithTimestamp(snap.accounts, applyDeltas, now);

    snap.transactions[idx] = nextTx;
    await writeWebSnapshot(snap);
  });
}

export async function webMarkPlannedPosted(id: string): Promise<void> {
  return enqueueWebMutation(async () => {
    const snap = await readWebSnapshot();
    const now = Date.now();
    const tx = snap.transactions.find(
      (t) => t.id === id && t.deletedAt === null && t.status === 'planned'
    );
    if (!tx) return;
    tx.status = 'posted';
    tx.updatedAt = now;
    const toAcc = tx.toAccountId
      ? snap.accounts.find((a) => a.id === tx.toAccountId)
      : undefined;
    const deltas = computeAccountBalanceDeltas(tx, {
      direction: 1,
      toAccountCurrency: toAcc?.currency,
    });
    snap.accounts = applyDeltasWithTimestamp(snap.accounts, deltas, now);
    await writeWebSnapshot(snap);
  });
}

export async function webUpsertBudget(budget: Budget): Promise<void> {
  return enqueueWebMutation(async () => {
    const snap = await readWebSnapshot();
    const idx = snap.budgets.findIndex((b) => b.id === budget.id);
    if (idx >= 0) snap.budgets[idx] = budget;
    else snap.budgets.push(budget);
    await writeWebSnapshot(snap);
  });
}

export async function webUpsertRecurring(tpl: RecurringTemplate): Promise<void> {
  return enqueueWebMutation(async () => {
    const snap = await readWebSnapshot();
    const idx = snap.recurringTemplates.findIndex((r) => r.id === tpl.id);
    if (idx >= 0) snap.recurringTemplates[idx] = tpl;
    else snap.recurringTemplates.push(tpl);
    await writeWebSnapshot(snap);
  });
}

export async function webUpsertExchangeRate(rate: ExchangeRate): Promise<void> {
  return enqueueWebMutation(async () => {
    const snap = await readWebSnapshot();
    const idx = snap.exchangeRates.findIndex(
      (r) =>
        r.baseCurrency === rate.baseCurrency && r.quoteCurrency === rate.quoteCurrency
    );
    if (idx >= 0) snap.exchangeRates[idx] = rate;
    else snap.exchangeRates.push(rate);
    await writeWebSnapshot(snap);
  });
}
