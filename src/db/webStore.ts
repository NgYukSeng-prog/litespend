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
  const current = await readWebSnapshot();
  const next: WebDbSnapshot = {
    ledgers: cloud.ledgers ?? current.ledgers,
    accounts: cloud.accounts ?? [],
    categories: current.categories,
    transactions: cloud.transactions ?? [],
    budgets: cloud.budgets ?? [],
    recurringTemplates: cloud.recurringTemplates ?? [],
    exchangeRates: current.exchangeRates,
  };
  await writeWebSnapshot(next);
  return next;
}

export async function resetWebSnapshot(): Promise<WebDbSnapshot> {
  const fresh = createInitialSnapshot();
  await writeWebSnapshot(fresh);
  return fresh;
}

export async function webUpsertLedger(ledger: Ledger): Promise<void> {
  const snap = await readWebSnapshot();
  const idx = snap.ledgers.findIndex((l) => l.id === ledger.id);
  if (idx >= 0) snap.ledgers[idx] = ledger;
  else snap.ledgers.push(ledger);
  await writeWebSnapshot(snap);
}

export async function webUpsertAccount(account: Account): Promise<void> {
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
}

export async function webCreateTransactions(txs: Transaction[]): Promise<void> {
  for (const tx of txs) {
    const check = validateTransaction(tx);
    if (!check.valid) throw new Error(check.errors.join(' '));
  }
  const snap = await readWebSnapshot();
  for (const tx of txs) {
    snap.transactions.unshift(tx);
    const toAcc = tx.toAccountId
      ? snap.accounts.find((a) => a.id === tx.toAccountId)
      : undefined;
    const deltas = computeAccountBalanceDeltas(tx, {
      direction: 1,
      toAccountCurrency: toAcc?.currency,
    });
    snap.accounts = applyBalanceDeltasToAccounts(snap.accounts, deltas);
  }
  await writeWebSnapshot(snap);
}

export async function webUndoBatch(batchId: string): Promise<void> {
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
      snap.accounts = applyBalanceDeltasToAccounts(snap.accounts, deltas);
      tx.deletedAt = now;
      tx.updatedAt = now;
    }
  }
  await writeWebSnapshot(snap);
}

export async function webDeleteTransaction(id: string): Promise<void> {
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
  snap.accounts = applyBalanceDeltasToAccounts(snap.accounts, deltas);
  tx.deletedAt = now;
  tx.updatedAt = now;
  await writeWebSnapshot(snap);
}

export async function webMarkPlannedPosted(id: string): Promise<void> {
  const snap = await readWebSnapshot();
  const tx = snap.transactions.find(
    (t) => t.id === id && t.deletedAt === null && t.status === 'planned'
  );
  if (!tx) return;
  tx.status = 'posted';
  tx.updatedAt = Date.now();
  const toAcc = tx.toAccountId
    ? snap.accounts.find((a) => a.id === tx.toAccountId)
    : undefined;
  const deltas = computeAccountBalanceDeltas(tx, {
    direction: 1,
    toAccountCurrency: toAcc?.currency,
  });
  snap.accounts = applyBalanceDeltasToAccounts(snap.accounts, deltas);
  await writeWebSnapshot(snap);
}

export async function webUpsertBudget(budget: Budget): Promise<void> {
  const snap = await readWebSnapshot();
  const idx = snap.budgets.findIndex((b) => b.id === budget.id);
  if (idx >= 0) snap.budgets[idx] = budget;
  else snap.budgets.push(budget);
  await writeWebSnapshot(snap);
}

export async function webUpsertRecurring(tpl: RecurringTemplate): Promise<void> {
  const snap = await readWebSnapshot();
  const idx = snap.recurringTemplates.findIndex((r) => r.id === tpl.id);
  if (idx >= 0) snap.recurringTemplates[idx] = tpl;
  else snap.recurringTemplates.push(tpl);
  await writeWebSnapshot(snap);
}

export async function webUpsertExchangeRate(rate: ExchangeRate): Promise<void> {
  const snap = await readWebSnapshot();
  const idx = snap.exchangeRates.findIndex(
    (r) =>
      r.baseCurrency === rate.baseCurrency && r.quoteCurrency === rate.quoteCurrency
  );
  if (idx >= 0) snap.exchangeRates[idx] = rate;
  else snap.exchangeRates.push(rate);
  await writeWebSnapshot(snap);
}
