import type {
  Account,
  Budget,
  Category,
  ExchangeRate,
  Ledger,
  RecurringTemplate,
  Transaction,
} from '../types/domain';

/**
 * Web stub for nativeDb: on web, AppDataContext uses webStore (AsyncStorage)
 * so Metro never attempts to bundle expo-sqlite's wa-sqlite.wasm.
 */
export async function getDatabase(): Promise<never> {
  throw new Error('SQLite is not used on static web builds.');
}

export async function listLedgers(_db: unknown): Promise<Ledger[]> { return []; }
export async function upsertLedger(_db: unknown, _ledger: Ledger): Promise<void> {}
export async function listAccounts(_db: unknown, _ledgerId?: string): Promise<Account[]> { return []; }
export async function upsertAccount(_db: unknown, _account: Account): Promise<void> {}
export async function listCategories(_db: unknown): Promise<Category[]> { return []; }
export async function listTransactions(_db: unknown, _ledgerId?: string): Promise<Transaction[]> { return []; }
export async function createTransactionAtomic(_db: unknown, _tx: Transaction): Promise<void> {}
export async function commitTransactionBatchAtomic(_db: unknown, _txs: Transaction[]): Promise<void> {}
export async function undoBatchAtomic(_db: unknown, _batchId: string): Promise<number> { return 0; }
export async function deleteTransactionAtomic(_db: unknown, _id: string): Promise<void> {}
export async function updateTransactionAtomic(_db: unknown, _id: string, _updates: Partial<Transaction>): Promise<void> {}
export async function markPlannedTransactionPostedAtomic(_db: unknown, _id: string): Promise<void> {}
export async function listBudgets(_db: unknown, _ledgerId: string): Promise<Budget[]> { return []; }
export async function upsertBudget(_db: unknown, _budget: Budget): Promise<void> {}
export async function listRecurringTemplates(_db: unknown, _ledgerId: string): Promise<RecurringTemplate[]> { return []; }
export async function upsertRecurringTemplate(_db: unknown, _tpl: RecurringTemplate): Promise<void> {}
export async function listExchangeRates(_db: unknown): Promise<ExchangeRate[]> { return []; }
export async function upsertExchangeRate(_db: unknown, _rate: ExchangeRate): Promise<void> {}
