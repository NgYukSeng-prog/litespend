/**
 * True Double-Entry Bookkeeping Engine
 *
 * Enforces exact balance mutations across all 4 LiteSpend transaction types:
 * 1. expense       -> deducts amountMinor from accountId; adds to category spend
 * 2. income        -> adds amountMinor to accountId; adds to income totals
 * 3. transfer      -> deducts (amountMinor + feeMinor) from accountId;
 *                     adds toAmountMinor (or converted amount) to toAccountId;
 *                     EXCLUDED from Expense/Income chart totals
 * 4. reimbursement -> adds amountMinor to accountId;
 *                     OFFSETS (reduces) net spending in categoryId instead of inflating Income
 */

import type { Account, Transaction, TransactionType } from '../../types/domain';
import { convertMinorUnits } from './money';

export interface AccountBalanceDelta {
  accountId: string;
  deltaMinor: number;
}

export interface TransactionValidationResult {
  valid: boolean;
  errors: string[];
}

export interface LedgerSummary {
  grossExpenseMinor: number;
  reimbursementMinor: number;
  /** Net expense = grossExpenseMinor - reimbursementMinor */
  netExpenseMinor: number;
  totalIncomeMinor: number;
  /** Net cash flow = totalIncomeMinor - netExpenseMinor - transferFeesMinor */
  netCashFlowMinor: number;
  transferVolumeMinor: number;
  transferFeesMinor: number;
  categoryNetSpendMinor: Record<string, number>;
}

/**
 * Validate a transaction before posting or editing.
 */
export function validateTransaction(
  tx: Pick<
    Transaction,
    | 'type'
    | 'amountMinor'
    | 'accountId'
    | 'toAccountId'
    | 'feeMinor'
    | 'categoryId'
    | 'exchangeRate'
    | 'dateIso'
  >
): TransactionValidationResult {
  const errors: string[] = [];

  if (!Number.isInteger(tx.amountMinor) || tx.amountMinor <= 0) {
    errors.push('Amount must be a positive integer in minor units.');
  }
  if (!tx.accountId) {
    errors.push('Source/primary account is required.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tx.dateIso)) {
    errors.push('Date must be in YYYY-MM-DD format.');
  }
  if (!Number.isInteger(tx.feeMinor) || tx.feeMinor < 0) {
    errors.push('Transfer fee must be a non-negative integer.');
  }
  if (!Number.isFinite(tx.exchangeRate) || tx.exchangeRate <= 0) {
    errors.push('Exchange rate must be a positive number.');
  }

  if (tx.type === 'transfer') {
    if (!tx.toAccountId) {
      errors.push('Destination account is required for transfers.');
    } else if (tx.toAccountId === tx.accountId) {
      errors.push('Source and destination accounts must be different for transfers.');
    }
  } else {
    if (!tx.categoryId) {
      errors.push(`Category is required for ${tx.type} transactions.`);
    }
    if (tx.feeMinor > 0) {
      errors.push('Transfer fee is only valid for transfer transactions.');
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Compute exact account balance deltas for a single transaction.
 * Planned transactions do NOT mutate posted account balances until posted.
 * Pass `direction = -1` to compute the exact reversal (e.g., on delete or before edit).
 */
export function computeAccountBalanceDeltas(
  tx: Pick<
    Transaction,
    | 'type'
    | 'amountMinor'
    | 'currency'
    | 'accountId'
    | 'toAccountId'
    | 'toAmountMinor'
    | 'exchangeRate'
    | 'feeMinor'
    | 'status'
  >,
  options?: { direction?: 1 | -1; toAccountCurrency?: string }
): AccountBalanceDelta[] {
  if (tx.status !== 'posted') {
    return [];
  }

  const sign = options?.direction ?? 1;

  switch (tx.type) {
    case 'expense':
      return [{ accountId: tx.accountId, deltaMinor: -tx.amountMinor * sign }];

    case 'income':
      return [{ accountId: tx.accountId, deltaMinor: tx.amountMinor * sign }];

    case 'reimbursement':
      return [{ accountId: tx.accountId, deltaMinor: tx.amountMinor * sign }];

    case 'transfer': {
      if (!tx.toAccountId) {
        throw new Error('Transfer transaction is missing toAccountId.');
      }
      const sourceOutflow = tx.amountMinor + tx.feeMinor;
      const destInflow =
        tx.toAmountMinor != null
          ? tx.toAmountMinor
          : convertMinorUnits(
              tx.amountMinor,
              tx.currency,
              options?.toAccountCurrency ?? tx.currency,
              tx.exchangeRate
            );

      return [
        { accountId: tx.accountId, deltaMinor: -sourceOutflow * sign },
        { accountId: tx.toAccountId, deltaMinor: destInflow * sign },
      ];
    }
  }
}

/**
 * Apply a list of balance deltas immutably to a map/array of accounts.
 */
export function applyBalanceDeltasToAccounts(
  accounts: Account[],
  deltas: AccountBalanceDelta[]
): Account[] {
  if (deltas.length === 0) return accounts;

  const deltaMap = new Map<string, number>();
  for (const d of deltas) {
    deltaMap.set(d.accountId, (deltaMap.get(d.accountId) ?? 0) + d.deltaMinor);
  }

  return accounts.map((acc) => {
    const delta = deltaMap.get(acc.id);
    if (!delta) return acc;
    return { ...acc, balanceMinor: acc.balanceMinor + delta };
  });
}

/**
 * Compute accurate double-entry ledger totals for a set of posted transactions.
 * - Transfers never inflate Income or Expense totals.
 * - Reimbursements reduce net spending in their linked category instead of inflating Income.
 */
export function summarizeTransactions(
  transactions: Transaction[],
  options?: { includePlanned?: boolean }
): LedgerSummary {
  let grossExpenseMinor = 0;
  let reimbursementMinor = 0;
  let totalIncomeMinor = 0;
  let transferVolumeMinor = 0;
  let transferFeesMinor = 0;
  const categoryNetSpendMinor: Record<string, number> = {};

  for (const tx of transactions) {
    if (tx.deletedAt !== null) continue;
    if (!options?.includePlanned && tx.status !== 'posted') continue;

    switch (tx.type) {
      case 'expense': {
        grossExpenseMinor += tx.amountMinor;
        if (tx.categoryId) {
          categoryNetSpendMinor[tx.categoryId] =
            (categoryNetSpendMinor[tx.categoryId] ?? 0) + tx.amountMinor;
        }
        break;
      }
      case 'reimbursement': {
        reimbursementMinor += tx.amountMinor;
        if (tx.categoryId) {
          categoryNetSpendMinor[tx.categoryId] =
            (categoryNetSpendMinor[tx.categoryId] ?? 0) - tx.amountMinor;
        }
        break;
      }
      case 'income': {
        totalIncomeMinor += tx.amountMinor;
        break;
      }
      case 'transfer': {
        transferVolumeMinor += tx.amountMinor;
        transferFeesMinor += tx.feeMinor;
        break;
      }
    }
  }

  const netExpenseMinor = grossExpenseMinor - reimbursementMinor;
  const netCashFlowMinor = totalIncomeMinor - netExpenseMinor - transferFeesMinor;

  return {
    grossExpenseMinor,
    reimbursementMinor,
    netExpenseMinor,
    totalIncomeMinor,
    netCashFlowMinor,
    transferVolumeMinor,
    transferFeesMinor,
    categoryNetSpendMinor,
  };
}

/**
 * Compute liquid balance (cash + bank + ewallet) and total net worth (all accounts including credit cards & savings).
 */
export function computeNetWorthSummary(accounts: Account[]): {
  liquidBalanceMinor: number;
  creditCardDebtMinor: number;
  savingsMinor: number;
  netWorthMinor: number;
} {
  let liquidBalanceMinor = 0;
  let creditCardDebtMinor = 0;
  let savingsMinor = 0;

  for (const acc of accounts) {
    if (acc.deletedAt !== null) continue;
    switch (acc.type) {
      case 'cash':
      case 'bank':
      case 'ewallet':
        liquidBalanceMinor += acc.balanceMinor;
        break;
      case 'savings_investment':
        savingsMinor += acc.balanceMinor;
        break;
      case 'credit_card':
        // Credit card balanceMinor is typically <= 0 when money is owed
        if (acc.balanceMinor < 0) {
          creditCardDebtMinor += Math.abs(acc.balanceMinor);
        } else {
          // Overpaid credit card acts as positive credit
          liquidBalanceMinor += acc.balanceMinor;
        }
        break;
    }
  }

  const netWorthMinor = liquidBalanceMinor + savingsMinor - creditCardDebtMinor;
  return {
    liquidBalanceMinor,
    creditCardDebtMinor,
    savingsMinor,
    netWorthMinor,
  };
}

/**
 * Helper to determine if a transaction type increases or decreases the primary account balance.
 */
export function getPrimaryBalanceSign(type: TransactionType): 1 | -1 {
  return type === 'income' || type === 'reimbursement' ? 1 : -1;
}
