/**
 * Typed SQLite Repositories with Atomic Double-Entry Posting & Sync Outbox Enqueueing.
 */

import type * as SQLite from 'expo-sqlite';
import type {
  Account,
  Budget,
  Category,
  ExchangeRate,
  Ledger,
  RecurringTemplate,
  SyncQueueItem,
  Transaction,
} from '../types/domain';
import {
  computeAccountBalanceDeltas,
  validateTransaction,
} from '../domain/accounting/ledgerEngine';
import { createId } from '../utils/id';

// --- Row mappers ---

interface LedgerRow {
  id: string;
  name: string;
  currency: string;
  icon: string;
  is_default: number;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

interface AccountRow {
  id: string;
  ledger_id: string;
  name: string;
  type: Account['type'];
  currency: string;
  balance_minor: number;
  statement_day: number | null;
  due_day: number | null;
  credit_limit_minor: number | null;
  is_primary: number;
  icon: string;
  color: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

interface CategoryRow {
  id: string;
  name: string;
  kind: Category['kind'];
  icon: string;
  color: string;
  sort_order: number;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

interface TransactionRow {
  id: string;
  ledger_id: string;
  type: Transaction['type'];
  amount_minor: number;
  currency: string;
  account_id: string;
  to_account_id: string | null;
  to_amount_minor: number | null;
  exchange_rate: number;
  fee_minor: number;
  category_id: string | null;
  note: string;
  tags_json: string;
  date_iso: string;
  status: Transaction['status'];
  batch_id: string | null;
  recurring_template_id: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

interface BudgetRow {
  id: string;
  ledger_id: string;
  category_id: string;
  period: Budget['period'];
  limit_minor: number;
  carryover_enabled: number;
  carryover_cap_minor: number | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

interface RecurringRow {
  id: string;
  ledger_id: string;
  type: RecurringTemplate['type'];
  amount_minor: number;
  currency: string;
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  note: string;
  tags_json: string;
  frequency: RecurringTemplate['frequency'];
  next_due_date_iso: string;
  auto_post: number;
  is_active: number;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

function mapLedger(r: LedgerRow): Ledger {
  return {
    id: r.id,
    name: r.name,
    currency: r.currency,
    icon: r.icon,
    isDefault: r.is_default === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  };
}

function mapAccount(r: AccountRow): Account {
  return {
    id: r.id,
    ledgerId: r.ledger_id,
    name: r.name,
    type: r.type,
    currency: r.currency,
    balanceMinor: r.balance_minor,
    statementDay: r.statement_day,
    dueDay: r.due_day,
    creditLimitMinor: r.credit_limit_minor,
    isPrimary: r.is_primary === 1,
    icon: r.icon,
    color: r.color,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  };
}

function mapCategory(r: CategoryRow): Category {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    icon: r.icon,
    color: r.color,
    sortOrder: r.sort_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  };
}

function safeParseTags(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function mapTransaction(r: TransactionRow): Transaction {
  return {
    id: r.id,
    ledgerId: r.ledger_id,
    type: r.type,
    amountMinor: r.amount_minor,
    currency: r.currency,
    accountId: r.account_id,
    toAccountId: r.to_account_id,
    toAmountMinor: r.to_amount_minor,
    exchangeRate: r.exchange_rate,
    feeMinor: r.fee_minor,
    categoryId: r.category_id,
    note: r.note,
    tags: safeParseTags(r.tags_json),
    dateIso: r.date_iso,
    status: r.status,
    batchId: r.batch_id,
    recurringTemplateId: r.recurring_template_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  };
}

function mapBudget(r: BudgetRow): Budget {
  return {
    id: r.id,
    ledgerId: r.ledger_id,
    categoryId: r.category_id,
    period: r.period,
    limitMinor: r.limit_minor,
    carryoverEnabled: r.carryover_enabled === 1,
    carryoverCapMinor: r.carryover_cap_minor,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  };
}

function mapRecurring(r: RecurringRow): RecurringTemplate {
  return {
    id: r.id,
    ledgerId: r.ledger_id,
    type: r.type,
    amountMinor: r.amount_minor,
    currency: r.currency,
    accountId: r.account_id,
    toAccountId: r.to_account_id,
    categoryId: r.category_id,
    note: r.note,
    tags: safeParseTags(r.tags_json),
    frequency: r.frequency,
    nextDueDateIso: r.next_due_date_iso,
    autoPost: r.auto_post === 1,
    isActive: r.is_active === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  };
}

// --- Sync Outbox Helper ---

async function enqueueSync(
  db: SQLite.SQLiteDatabase,
  entityType: SyncQueueItem['entityType'],
  entityId: string,
  operation: SyncQueueItem['operation'],
  payload: unknown
): Promise<void> {
  await db.runAsync(
    `INSERT INTO sync_queue (id, entity_type, entity_id, operation, payload_json, created_at, attempts, last_error)
     VALUES (?, ?, ?, ?, ?, ?, 0, NULL)`,
    [createId('sync'), entityType, entityId, operation, JSON.stringify(payload), Date.now()]
  );
}

// --- Ledgers ---

export async function listLedgers(db: SQLite.SQLiteDatabase): Promise<Ledger[]> {
  const rows = await db.getAllAsync<LedgerRow>(
    `SELECT * FROM ledgers WHERE deleted_at IS NULL ORDER BY is_default DESC, created_at ASC`
  );
  return rows.map(mapLedger);
}

export async function upsertLedger(db: SQLite.SQLiteDatabase, ledger: Ledger): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT OR REPLACE INTO ledgers (id, name, currency, icon, is_default, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ledger.id,
        ledger.name,
        ledger.currency,
        ledger.icon,
        ledger.isDefault ? 1 : 0,
        ledger.createdAt,
        ledger.updatedAt,
        ledger.deletedAt,
      ]
    );
    await enqueueSync(db, 'ledger', ledger.id, 'upsert', ledger);
  });
}

// --- Accounts ---

export async function listAccounts(db: SQLite.SQLiteDatabase, ledgerId?: string): Promise<Account[]> {
  const rows = ledgerId
    ? await db.getAllAsync<AccountRow>(
        `SELECT * FROM accounts WHERE deleted_at IS NULL AND ledger_id = ? ORDER BY is_primary DESC, created_at ASC`,
        [ledgerId]
      )
    : await db.getAllAsync<AccountRow>(
        `SELECT * FROM accounts WHERE deleted_at IS NULL ORDER BY is_primary DESC, created_at ASC`
      );
  return rows.map(mapAccount);
}

export async function upsertAccount(db: SQLite.SQLiteDatabase, account: Account): Promise<void> {
  await db.withTransactionAsync(async () => {
    if (account.isPrimary) {
      await db.runAsync(
        `UPDATE accounts SET is_primary = 0 WHERE ledger_id = ? AND id != ?`,
        [account.ledgerId, account.id]
      );
    }
    await db.runAsync(
      `INSERT OR REPLACE INTO accounts
       (id, ledger_id, name, type, currency, balance_minor, statement_day, due_day, credit_limit_minor, is_primary, icon, color, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        account.id,
        account.ledgerId,
        account.name,
        account.type,
        account.currency,
        account.balanceMinor,
        account.statementDay,
        account.dueDay,
        account.creditLimitMinor,
        account.isPrimary ? 1 : 0,
        account.icon,
        account.color,
        account.createdAt,
        account.updatedAt,
        account.deletedAt,
      ]
    );
    await enqueueSync(db, 'account', account.id, 'upsert', account);
  });
}

// --- Categories ---

export async function listCategories(db: SQLite.SQLiteDatabase): Promise<Category[]> {
  const rows = await db.getAllAsync<CategoryRow>(
    `SELECT * FROM categories WHERE deleted_at IS NULL ORDER BY kind ASC, sort_order ASC, name ASC`
  );
  return rows.map(mapCategory);
}

// --- Transactions (Atomic Double-Entry Posting & Batch Undo) ---

export async function listTransactions(
  db: SQLite.SQLiteDatabase,
  ledgerId?: string
): Promise<Transaction[]> {
  const rows = ledgerId
    ? await db.getAllAsync<TransactionRow>(
        `SELECT * FROM transactions WHERE deleted_at IS NULL AND ledger_id = ? ORDER BY date_iso DESC, created_at DESC`,
        [ledgerId]
      )
    : await db.getAllAsync<TransactionRow>(
        `SELECT * FROM transactions WHERE deleted_at IS NULL ORDER BY date_iso DESC, created_at DESC`
      );
  return rows.map(mapTransaction);
}

async function applyDeltasInTx(
  db: SQLite.SQLiteDatabase,
  tx: Transaction,
  direction: 1 | -1
): Promise<void> {
  let toCurrency: string | undefined;
  if (tx.toAccountId) {
    const dest = await db.getFirstAsync<{ currency: string }>(
      `SELECT currency FROM accounts WHERE id = ?`,
      [tx.toAccountId]
    );
    toCurrency = dest?.currency;
  }

  const deltas = computeAccountBalanceDeltas(tx, {
    direction,
    toAccountCurrency: toCurrency,
  });

  const now = Date.now();
  for (const d of deltas) {
    await db.runAsync(
      `UPDATE accounts SET balance_minor = balance_minor + ?, updated_at = ? WHERE id = ?`,
      [d.deltaMinor, now, d.accountId]
    );
  }
}

export async function createTransactionAtomic(
  db: SQLite.SQLiteDatabase,
  tx: Transaction
): Promise<void> {
  const check = validateTransaction(tx);
  if (!check.valid) {
    throw new Error(check.errors.join(' '));
  }

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO transactions
       (id, ledger_id, type, amount_minor, currency, account_id, to_account_id, to_amount_minor, exchange_rate, fee_minor, category_id, note, tags_json, date_iso, status, batch_id, recurring_template_id, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        tx.id,
        tx.ledgerId,
        tx.type,
        tx.amountMinor,
        tx.currency,
        tx.accountId,
        tx.toAccountId,
        tx.toAmountMinor,
        tx.exchangeRate,
        tx.feeMinor,
        tx.categoryId,
        tx.note,
        JSON.stringify(tx.tags),
        tx.dateIso,
        tx.status,
        tx.batchId,
        tx.recurringTemplateId,
        tx.createdAt,
        tx.updatedAt,
      ]
    );
    await applyDeltasInTx(db, tx, 1);
    await enqueueSync(db, 'transaction', tx.id, 'upsert', tx);
  });
}

export async function commitTransactionBatchAtomic(
  db: SQLite.SQLiteDatabase,
  transactions: Transaction[]
): Promise<void> {
  for (const tx of transactions) {
    const check = validateTransaction(tx);
    if (!check.valid) {
      throw new Error(`Invalid batch item "${tx.note}": ${check.errors.join(' ')}`);
    }
  }

  await db.withTransactionAsync(async () => {
    for (const tx of transactions) {
      await db.runAsync(
        `INSERT INTO transactions
         (id, ledger_id, type, amount_minor, currency, account_id, to_account_id, to_amount_minor, exchange_rate, fee_minor, category_id, note, tags_json, date_iso, status, batch_id, recurring_template_id, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        [
          tx.id,
          tx.ledgerId,
          tx.type,
          tx.amountMinor,
          tx.currency,
          tx.accountId,
          tx.toAccountId,
          tx.toAmountMinor,
          tx.exchangeRate,
          tx.feeMinor,
          tx.categoryId,
          tx.note,
          JSON.stringify(tx.tags),
          tx.dateIso,
          tx.status,
          tx.batchId,
          tx.recurringTemplateId,
          tx.createdAt,
          tx.updatedAt,
        ]
      );
      await applyDeltasInTx(db, tx, 1);
      await enqueueSync(db, 'transaction', tx.id, 'upsert', tx);
    }
  });
}

export async function undoBatchAtomic(
  db: SQLite.SQLiteDatabase,
  batchId: string
): Promise<number> {
  const rows = await db.getAllAsync<TransactionRow>(
    `SELECT * FROM transactions WHERE batch_id = ? AND deleted_at IS NULL`,
    [batchId]
  );
  if (rows.length === 0) return 0;

  const now = Date.now();
  await db.withTransactionAsync(async () => {
    for (const row of rows) {
      const tx = mapTransaction(row);
      await applyDeltasInTx(db, tx, -1);
      await db.runAsync(
        `UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?`,
        [now, now, tx.id]
      );
      await enqueueSync(db, 'transaction', tx.id, 'delete', { id: tx.id, deletedAt: now });
    }
  });
  return rows.length;
}

export async function deleteTransactionAtomic(
  db: SQLite.SQLiteDatabase,
  transactionId: string
): Promise<void> {
  const row = await db.getFirstAsync<TransactionRow>(
    `SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL`,
    [transactionId]
  );
  if (!row) return;

  const tx = mapTransaction(row);
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    await applyDeltasInTx(db, tx, -1);
    await db.runAsync(
      `UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?`,
      [now, now, tx.id]
    );
    await enqueueSync(db, 'transaction', tx.id, 'delete', { id: tx.id, deletedAt: now });
  });
}

export async function updateTransactionAtomic(
  db: SQLite.SQLiteDatabase,
  transactionId: string,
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
  const row = await db.getFirstAsync<TransactionRow>(
    `SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL`,
    [transactionId]
  );
  if (!row) return;

  const oldTx = mapTransaction(row);
  const nextTx: Transaction = {
    ...oldTx,
    ...updates,
    updatedAt: Date.now(),
  };

  const check = validateTransaction(nextTx);
  if (!check.valid) {
    throw new Error(check.errors.join(' '));
  }

  await db.withTransactionAsync(async () => {
    await applyDeltasInTx(db, oldTx, -1);
    await db.runAsync(
      `UPDATE transactions
       SET type = ?, amount_minor = ?, account_id = ?, to_account_id = ?, to_amount_minor = ?,
           exchange_rate = ?, fee_minor = ?, category_id = ?, note = ?, tags_json = ?,
           date_iso = ?, status = ?, updated_at = ?
       WHERE id = ?`,
      [
        nextTx.type,
        nextTx.amountMinor,
        nextTx.accountId,
        nextTx.toAccountId,
        nextTx.toAmountMinor,
        nextTx.exchangeRate,
        nextTx.feeMinor,
        nextTx.categoryId,
        nextTx.note,
        JSON.stringify(nextTx.tags),
        nextTx.dateIso,
        nextTx.status,
        nextTx.updatedAt,
        nextTx.id,
      ]
    );
    await applyDeltasInTx(db, nextTx, 1);
    await enqueueSync(db, 'transaction', nextTx.id, 'upsert', nextTx);
  });
}

export async function markPlannedTransactionPostedAtomic(
  db: SQLite.SQLiteDatabase,
  transactionId: string
): Promise<void> {
  const row = await db.getFirstAsync<TransactionRow>(
    `SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL AND status = 'planned'`,
    [transactionId]
  );
  if (!row) return;

  const updated: Transaction = {
    ...mapTransaction(row),
    status: 'posted',
    updatedAt: Date.now(),
  };

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE transactions SET status = 'posted', updated_at = ? WHERE id = ?`,
      [updated.updatedAt, updated.id]
    );
    await applyDeltasInTx(db, updated, 1);
    await enqueueSync(db, 'transaction', updated.id, 'upsert', updated);
  });
}

// --- Budgets ---

export async function listBudgets(db: SQLite.SQLiteDatabase, ledgerId: string): Promise<Budget[]> {
  const rows = await db.getAllAsync<BudgetRow>(
    `SELECT * FROM budgets WHERE deleted_at IS NULL AND ledger_id = ?`,
    [ledgerId]
  );
  return rows.map(mapBudget);
}

export async function upsertBudget(db: SQLite.SQLiteDatabase, budget: Budget): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT OR REPLACE INTO budgets
       (id, ledger_id, category_id, period, limit_minor, carryover_enabled, carryover_cap_minor, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        budget.id,
        budget.ledgerId,
        budget.categoryId,
        budget.period,
        budget.limitMinor,
        budget.carryoverEnabled ? 1 : 0,
        budget.carryoverCapMinor,
        budget.createdAt,
        budget.updatedAt,
        budget.deletedAt,
      ]
    );
    await enqueueSync(db, 'budget', budget.id, 'upsert', budget);
  });
}

// --- Recurring Templates ---

export async function listRecurringTemplates(
  db: SQLite.SQLiteDatabase,
  ledgerId: string
): Promise<RecurringTemplate[]> {
  const rows = await db.getAllAsync<RecurringRow>(
    `SELECT * FROM recurring_templates WHERE deleted_at IS NULL AND ledger_id = ? ORDER BY next_due_date_iso ASC`,
    [ledgerId]
  );
  return rows.map(mapRecurring);
}

export async function upsertRecurringTemplate(
  db: SQLite.SQLiteDatabase,
  tpl: RecurringTemplate
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT OR REPLACE INTO recurring_templates
       (id, ledger_id, type, amount_minor, currency, account_id, to_account_id, category_id, note, tags_json, frequency, next_due_date_iso, auto_post, is_active, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tpl.id,
        tpl.ledgerId,
        tpl.type,
        tpl.amountMinor,
        tpl.currency,
        tpl.accountId,
        tpl.toAccountId,
        tpl.categoryId,
        tpl.note,
        JSON.stringify(tpl.tags),
        tpl.frequency,
        tpl.nextDueDateIso,
        tpl.autoPost ? 1 : 0,
        tpl.isActive ? 1 : 0,
        tpl.createdAt,
        tpl.updatedAt,
        tpl.deletedAt,
      ]
    );
    await enqueueSync(db, 'recurring_template', tpl.id, 'upsert', tpl);
  });
}

// --- Exchange Rates ---

export async function listExchangeRates(db: SQLite.SQLiteDatabase): Promise<ExchangeRate[]> {
  const rows = await db.getAllAsync<{
    base_currency: string;
    quote_currency: string;
    rate: number;
    updated_at: number;
  }>(`SELECT * FROM exchange_rates`);
  return rows.map((r) => ({
    baseCurrency: r.base_currency,
    quoteCurrency: r.quote_currency,
    rate: r.rate,
    updatedAt: r.updated_at,
  }));
}

export async function upsertExchangeRate(
  db: SQLite.SQLiteDatabase,
  rate: ExchangeRate
): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO exchange_rates (base_currency, quote_currency, rate, updated_at)
     VALUES (?, ?, ?, ?)`,
    [rate.baseCurrency.toUpperCase(), rate.quoteCurrency.toUpperCase(), rate.rate, rate.updatedAt]
  );
}
