import { describe, expect, it } from 'vitest';
import type { Account, Budget, Category, RecurringTemplate, Transaction } from '../../../types/domain';
import {
  applyBalanceDeltasToAccounts,
  computeAccountBalanceDeltas,
  computeNetWorthSummary,
  summarizeTransactions,
  validateTransaction,
} from '../ledgerEngine';
import {
  computeCreditCardCycleSummary,
  getCreditCardBillingCycle,
} from '../creditCardCycle';
import { evaluateBudget } from '../budgetEngine';
import { computeCashFlowForecast } from '../forecastEngine';
import { computeAnalyticsReport } from '../analyticsEngine';
import { convertMinorUnits, formatMoney, toMinorUnits } from '../money';

const NOW = 1_760_000_000_000;

function makeAccount(overrides: Partial<Account>): Account {
  return {
    id: 'acc_1',
    ledgerId: 'ledger_personal',
    name: 'Checking',
    type: 'bank',
    currency: 'USD',
    balanceMinor: 100_000,
    statementDay: null,
    dueDay: null,
    creditLimitMinor: null,
    isPrimary: true,
    icon: 'landmark',
    color: '#3B82F6',
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx_1',
    ledgerId: 'ledger_personal',
    type: 'expense',
    amountMinor: 1_550,
    currency: 'USD',
    accountId: 'acc_ewallet',
    toAccountId: null,
    toAmountMinor: null,
    exchangeRate: 1,
    feeMinor: 0,
    categoryId: 'cat_dining',
    note: 'Lunch',
    tags: [],
    dateIso: '2026-03-10',
    status: 'posted',
    batchId: null,
    recurringTemplateId: null,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ...overrides,
  };
}

describe('Money & FX math', () => {
  it('converts major units to integer minor units without floating-point drift', () => {
    expect(toMinorUnits(15.5, 'USD')).toBe(1550);
    expect(toMinorUnits(19.99, 'USD')).toBe(1999);
    expect(toMinorUnits(1500, 'JPY')).toBe(1500);
    expect(formatMoney(1550, 'USD')).toBe('$15.50');
    expect(formatMoney(-4200, 'MYR')).toBe('-RM42.00');
  });

  it('converts cross-currency minor units accurately', () => {
    // 100.00 USD -> MYR at 4.45 = 445.00 MYR (44500 minor)
    expect(convertMinorUnits(10_000, 'USD', 'MYR', 4.45)).toBe(44_500);
    // 10.00 USD -> JPY at 150 = 1500 JPY (0 decimals)
    expect(convertMinorUnits(1_000, 'USD', 'JPY', 150)).toBe(1_500);
  });
});

describe('Double-Entry Ledger Engine', () => {
  it('validates all 4 transaction types strictly', () => {
    expect(validateTransaction(makeTx({ type: 'expense', categoryId: 'cat_dining' })).valid).toBe(true);
    expect(validateTransaction(makeTx({ type: 'expense', categoryId: null })).valid).toBe(false);
    expect(
      validateTransaction(
        makeTx({ type: 'transfer', accountId: 'acc_a', toAccountId: 'acc_a', categoryId: null })
      ).valid
    ).toBe(false);
    expect(
      validateTransaction(
        makeTx({ type: 'transfer', accountId: 'acc_a', toAccountId: 'acc_b', feeMinor: 100, categoryId: null })
      ).valid
    ).toBe(true);
  });

  it('applies double-entry deltas for expense, income, transfer with fee, and reimbursement', () => {
    const bank = makeAccount({ id: 'acc_bank', type: 'bank', balanceMinor: 100_000 });
    const ewallet = makeAccount({ id: 'acc_ewallet', type: 'ewallet', balanceMinor: 20_000 });
    const cc = makeAccount({ id: 'acc_cc', type: 'credit_card', balanceMinor: 0, creditLimitMinor: 500_000 });

    const txs: Transaction[] = [
      // Expense: $40.00 dining on CC
      makeTx({ id: 't1', type: 'expense', amountMinor: 4_000, accountId: 'acc_cc', categoryId: 'cat_dining' }),
      // Reimbursement: friend pays back $20.00 into e-wallet for Dining
      makeTx({ id: 't2', type: 'reimbursement', amountMinor: 2_000, accountId: 'acc_ewallet', categoryId: 'cat_dining' }),
      // Transfer: $100.00 from bank -> e-wallet with $1.50 fee
      makeTx({
        id: 't3',
        type: 'transfer',
        amountMinor: 10_000,
        feeMinor: 150,
        accountId: 'acc_bank',
        toAccountId: 'acc_ewallet',
        categoryId: null,
      }),
      // Income: $250.00 freelance into bank
      makeTx({ id: 't4', type: 'income', amountMinor: 25_000, accountId: 'acc_bank', categoryId: 'cat_freelance' }),
    ];

    let accounts = [bank, ewallet, cc];
    for (const tx of txs) {
      accounts = applyBalanceDeltasToAccounts(accounts, computeAccountBalanceDeltas(tx));
    }

    const byId = Object.fromEntries(accounts.map((a) => [a.id, a.balanceMinor]));
    expect(byId.acc_cc).toBe(-4_000);
    expect(byId.acc_ewallet).toBe(20_000 + 2_000 + 10_000); // 32,000
    expect(byId.acc_bank).toBe(100_000 - 10_150 + 25_000); // 114,850

    // Summary invariants: transfers do NOT inflate expense/income; reimbursement offsets Dining spend
    const summary = summarizeTransactions(txs);
    expect(summary.grossExpenseMinor).toBe(4_000);
    expect(summary.reimbursementMinor).toBe(2_000);
    expect(summary.netExpenseMinor).toBe(2_000);
    expect(summary.totalIncomeMinor).toBe(25_000); // Reimbursement did NOT inflate income!
    expect(summary.transferVolumeMinor).toBe(10_000);
    expect(summary.transferFeesMinor).toBe(150);
    expect(summary.categoryNetSpendMinor.cat_dining).toBe(2_000);

    // Net worth check
    const nw = computeNetWorthSummary(accounts);
    expect(nw.liquidBalanceMinor).toBe(114_850 + 32_000);
    expect(nw.creditCardDebtMinor).toBe(4_000);
    expect(nw.netWorthMinor).toBe(114_850 + 32_000 - 4_000);
  });

  it('reverses deltas cleanly on batch undo / delete', () => {
    const bank = makeAccount({ id: 'acc_bank', balanceMinor: 50_000 });
    const tx = makeTx({ type: 'expense', amountMinor: 3_500, accountId: 'acc_bank' });

    const afterPost = applyBalanceDeltasToAccounts([bank], computeAccountBalanceDeltas(tx, { direction: 1 }));
    expect(afterPost[0].balanceMinor).toBe(46_500);

    const afterUndo = applyBalanceDeltasToAccounts(afterPost, computeAccountBalanceDeltas(tx, { direction: -1 }));
    expect(afterUndo[0].balanceMinor).toBe(50_000);
  });
});

describe('Per-Credit-Card Statement Billing Cycle Engine', () => {
  it('computes exact billing cycle window and clamps 31st in February', () => {
    // Statement day = 15, due day = 5. On 2026-03-10 -> cycle is 2026-02-16 .. 2026-03-15, due 2026-04-05
    const cycle1 = getCreditCardBillingCycle(15, 5, '2026-03-10');
    expect(cycle1.startDateIso).toBe('2026-02-16');
    expect(cycle1.endDateIso).toBe('2026-03-15');
    expect(cycle1.dueDateIso).toBe('2026-04-05');
    expect(cycle1.daysRemaining).toBe(5);

    // Statement day = 31 in Feb 2026 (non-leap) -> closes 2026-02-28
    const cycleFeb = getCreditCardBillingCycle(31, 20, '2026-02-15');
    expect(cycleFeb.startDateIso).toBe('2026-02-01');
    expect(cycleFeb.endDateIso).toBe('2026-02-28');
  });

  it('aggregates only active cycle spending and computes credit utilization', () => {
    const card = makeAccount({
      id: 'acc_visa',
      name: 'Sapphire Visa',
      type: 'credit_card',
      balanceMinor: -120_000, // $1,200 owed
      statementDay: 15,
      dueDay: 5,
      creditLimitMinor: 500_000, // $5,000 limit
    });

    const txs: Transaction[] = [
      // Inside cycle (2026-02-16 .. 2026-03-15)
      makeTx({ id: 'c1', accountId: 'acc_visa', type: 'expense', amountMinor: 30_000, dateIso: '2026-02-20' }),
      makeTx({ id: 'c2', accountId: 'acc_visa', type: 'reimbursement', amountMinor: 5_000, dateIso: '2026-03-01' }),
      // Outside cycle (previous cycle)
      makeTx({ id: 'c3', accountId: 'acc_visa', type: 'expense', amountMinor: 95_000, dateIso: '2026-02-10' }),
    ];

    const summary = computeCreditCardCycleSummary(card, txs, '2026-03-10');
    expect(summary.cycleSpendMinor).toBe(25_000);
    expect(summary.outstandingBalanceMinor).toBe(120_000);
    expect(summary.utilizationRatio).toBeCloseTo(0.24);
    expect(summary.availableCreditMinor).toBe(380_000);
  });
});

describe('Budget Carry-Over Engine', () => {
  it('rolls over unused surplus up to optional cap and offsets reimbursements', () => {
    const budget: Budget = {
      id: 'b_dining',
      ledgerId: 'ledger_personal',
      categoryId: 'cat_dining',
      period: 'monthly',
      limitMinor: 50_000, // $500/mo
      carryoverEnabled: true,
      carryoverCapMinor: 15_000, // max $150 rollover
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };

    const txs: Transaction[] = [
      // Prior month (Feb 2026): spent $200 -> raw surplus $300 -> capped at $150
      makeTx({ id: 'p1', categoryId: 'cat_dining', type: 'expense', amountMinor: 20_000, dateIso: '2026-02-14' }),
      // Current month (Mar 2026): spent $400, reimbursed $50 -> net $350
      makeTx({ id: 'm1', categoryId: 'cat_dining', type: 'expense', amountMinor: 40_000, dateIso: '2026-03-05' }),
      makeTx({ id: 'm2', categoryId: 'cat_dining', type: 'reimbursement', amountMinor: 5_000, dateIso: '2026-03-06' }),
    ];

    const status = evaluateBudget(budget, txs, '2026-03-10');
    expect(status.carriedOverMinor).toBe(15_000);
    expect(status.effectiveLimitMinor).toBe(65_000);
    expect(status.netSpentMinor).toBe(35_000);
    expect(status.remainingMinor).toBe(30_000);
    expect(status.isOverBudget).toBe(false);
  });
});

describe('30-Day Cash-Flow Forecast Engine', () => {
  it('projects Safe-to-Spend = Liquid Balance + Planned Income - Upcoming Planned Expenses', () => {
    const accounts = [
      makeAccount({ id: 'acc_bank', type: 'bank', balanceMinor: 200_000 }), // $2,000
      makeAccount({ id: 'acc_cc', type: 'credit_card', balanceMinor: -20_000 }), // Excluded from liquid
    ];

    const plannedTxs: Transaction[] = [
      makeTx({
        id: 'pl_1',
        type: 'expense',
        status: 'planned',
        amountMinor: 12_000,
        accountId: 'acc_bank',
        dateIso: '2026-03-18',
        note: 'Electric Bill',
      }),
    ];

    const recurring: RecurringTemplate[] = [
      {
        id: 'rec_salary',
        ledgerId: 'ledger_personal',
        type: 'income',
        amountMinor: 300_000,
        currency: 'USD',
        accountId: 'acc_bank',
        toAccountId: null,
        categoryId: 'cat_salary',
        note: 'Monthly Salary',
        tags: [],
        frequency: 'monthly',
        nextDueDateIso: '2026-03-25',
        autoPost: false,
        isActive: true,
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      },
      {
        id: 'rec_rent',
        ledgerId: 'ledger_personal',
        type: 'expense',
        amountMinor: 150_000,
        currency: 'USD',
        accountId: 'acc_bank',
        toAccountId: null,
        categoryId: 'cat_housing',
        note: 'Rent',
        tags: [],
        frequency: 'monthly',
        nextDueDateIso: '2026-04-01',
        autoPost: false,
        isActive: true,
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      },
    ];

    const forecast = computeCashFlowForecast({
      accounts,
      transactions: plannedTxs,
      recurringTemplates: recurring,
      referenceDateIso: '2026-03-10',
      horizonDays: 30,
    });

    expect(forecast.currentLiquidBalanceMinor).toBe(200_000);
    expect(forecast.plannedIncomeMinor).toBe(300_000);
    expect(forecast.upcomingPlannedExpensesMinor).toBe(162_000); // 12,000 + 150,000
    expect(forecast.projectedSafeToSpendMinor).toBe(200_000 + 300_000 - 162_000); // 338,000
    expect(forecast.upcomingItems).toHaveLength(3);
  });
});

describe('Custom-Tenure & Per-Account Analytics Engine', () => {
  it('filters charts by credit card billing cycle, specific account, and #tags', () => {
    const card = makeAccount({
      id: 'acc_visa',
      type: 'credit_card',
      statementDay: 15,
      dueDay: 5,
      creditLimitMinor: 500_000,
    });

    const categories: Category[] = [
      { id: 'cat_dining', name: 'Dining', kind: 'expense', icon: 'utensils', color: '#E07A5F', sortOrder: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null },
      { id: 'cat_travel', name: 'Travel', kind: 'expense', icon: 'plane', color: '#06B6D4', sortOrder: 2, createdAt: NOW, updatedAt: NOW, deletedAt: null },
    ];

    const txs: Transaction[] = [
      makeTx({ id: 'a1', accountId: 'acc_visa', categoryId: 'cat_dining', amountMinor: 5_000, dateIso: '2026-02-20', tags: ['tokyo'] }),
      makeTx({ id: 'a2', accountId: 'acc_visa', categoryId: 'cat_travel', amountMinor: 15_000, dateIso: '2026-03-02', tags: ['tokyo'] }),
      // Different tag -> excluded when filtering by #tokyo
      makeTx({ id: 'a3', accountId: 'acc_visa', categoryId: 'cat_dining', amountMinor: 8_000, dateIso: '2026-03-05', tags: ['work'] }),
      // Different account -> excluded
      makeTx({ id: 'a4', accountId: 'acc_cash', categoryId: 'cat_dining', amountMinor: 4_000, dateIso: '2026-03-05', tags: ['tokyo'] }),
    ];

    const report = computeAnalyticsReport(txs, categories, {
      ledgerId: 'ledger_personal',
      rangePreset: 'credit_card_cycle',
      referenceDateIso: '2026-03-10',
      accountId: 'acc_visa',
      creditCardAccount: card,
      tags: ['#tokyo'],
    });

    expect(report.startDateIso).toBe('2026-02-16');
    expect(report.endDateIso).toBe('2026-03-15');
    expect(report.netExpenseMinor).toBe(20_000);
    expect(report.categoryBreakdown).toHaveLength(2);
    expect(report.categoryBreakdown[0].categoryId).toBe('cat_travel');
    expect(report.categoryBreakdown[0].percentage).toBeCloseTo(75);
  });
});
