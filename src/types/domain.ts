/**
 * LiteSpend Core Domain Types
 * All monetary amounts use integer minor units (e.g. cents) to avoid floating-point drift.
 */

export type TransactionType = 'expense' | 'income' | 'transfer' | 'reimbursement';

export type TransactionStatus = 'posted' | 'planned';

export type AccountType =
  | 'cash'
  | 'bank'
  | 'ewallet'
  | 'credit_card'
  | 'savings_investment';

export type CategoryKind = 'expense' | 'income';

export type BudgetPeriod = 'weekly' | 'monthly';

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type ThemePreset = 'pastel' | 'minimal' | 'pink';
export type ThemeMode = 'light' | 'dark';
export type ThemeId = `${ThemePreset}-${ThemeMode}`;

export type AvatarId =
  | 'shiba'
  | 'cat'
  | 'piggy'
  | 'fox'
  | 'bear'
  | 'astronaut'
  | 'owl'
  | 'sparkle';

export interface Ledger {
  id: string;
  name: string;
  currency: string;
  icon: string;
  isDefault: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Account {
  id: string;
  ledgerId: string;
  name: string;
  type: AccountType;
  currency: string;
  /** Signed balance in minor units. For credit_card, negative means amount owed (balance used). */
  balanceMinor: number;
  /** Credit card statement closing day (1–31). Null for non-credit accounts. */
  statementDay: number | null;
  /** Credit card payment due day (1–31). Null for non-credit accounts. */
  dueDay: number | null;
  /** Credit limit in minor units (positive integer). Null for non-credit accounts. */
  creditLimitMinor: number | null;
  isPrimary: boolean;
  icon: string;
  color: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  icon: string;
  color: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Transaction {
  id: string;
  ledgerId: string;
  type: TransactionType;
  /** Positive integer in minor units of `currency`. */
  amountMinor: number;
  currency: string;
  /** Source account for expense/transfer, destination account for income/reimbursement. */
  accountId: string;
  /** Destination account for transfer only. */
  toAccountId: string | null;
  /** Destination amount in minor units of destination account currency (for cross-currency transfers). */
  toAmountMinor: number | null;
  /** FX rate applied from source currency to destination currency (1.0 if same currency). */
  exchangeRate: number;
  /** Optional transfer fee in minor units of source account currency (deducted from source). */
  feeMinor: number;
  /** Category ID (required for expense, income, reimbursement; optional for transfer). */
  categoryId: string | null;
  note: string;
  tags: string[];
  /** Local calendar date YYYY-MM-DD. */
  dateIso: string;
  status: TransactionStatus;
  /** Shared ID for transactions committed together in an AI voice batch (enables atomic undo). */
  batchId: string | null;
  recurringTemplateId: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Budget {
  id: string;
  ledgerId: string;
  categoryId: string;
  period: BudgetPeriod;
  limitMinor: number;
  carryoverEnabled: boolean;
  /** Optional maximum surplus that can roll over into the next period (null = uncapped). */
  carryoverCapMinor: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface RecurringTemplate {
  id: string;
  ledgerId: string;
  type: TransactionType;
  amountMinor: number;
  currency: string;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  note: string;
  tags: string[];
  frequency: RecurrenceFrequency;
  nextDueDateIso: string;
  autoPost: boolean;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ExchangeRate {
  baseCurrency: string;
  quoteCurrency: string;
  rate: number;
  updatedAt: number;
}

export interface SyncQueueItem {
  id: string;
  entityType: 'ledger' | 'account' | 'category' | 'transaction' | 'budget' | 'recurring_template';
  entityId: string;
  operation: 'upsert' | 'delete';
  payloadJson: string;
  createdAt: number;
  attempts: number;
  lastError: string | null;
}

/** Strict AI Parser JSON Schema (Supabase Edge Function contract) */
export interface VoiceParsedTransaction {
  type: TransactionType;
  amount: number;
  currency: string;
  merchant_or_note: string;
  category_name: string;
  account_name: string | null;
  to_account_name: string | null;
  date_iso: string;
  tags: string[];
  confidence: 'high' | 'medium' | 'low';
}

export interface VoiceParseResponse {
  original_transcript: string;
  transactions: VoiceParsedTransaction[];
  warnings: string[];
}
