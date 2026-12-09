/**
 * 30-Day Cash-Flow Forecast & Upcoming Bills Engine
 *
 * Formula:
 * Projected Safe-to-Spend = Current Liquid Balance + Planned Income - Upcoming Planned Expenses
 *
 * Projects both explicit `planned` transactions AND active `RecurringTemplate` occurrences
 * falling within [referenceDateIso, referenceDateIso + horizonDays].
 */

import type {
  Account,
  RecurrenceFrequency,
  RecurringTemplate,
  Transaction,
  TransactionType,
} from '../../types/domain';
import { addDaysIso, clampDay, formatIsoDate, parseIsoDate } from './creditCardCycle';
import { computeNetWorthSummary } from './ledgerEngine';

export interface UpcomingBillItem {
  id: string;
  source: 'planned_transaction' | 'recurring_template';
  sourceId: string;
  type: TransactionType;
  amountMinor: number;
  currency: string;
  accountId: string;
  categoryId: string | null;
  note: string;
  dueDateIso: string;
}

export interface CashFlowForecast {
  startDateIso: string;
  endDateIso: string;
  horizonDays: number;
  currentLiquidBalanceMinor: number;
  plannedIncomeMinor: number;
  upcomingPlannedExpensesMinor: number;
  /** Current Liquid Balance + Planned Income - Upcoming Planned Expenses */
  projectedSafeToSpendMinor: number;
  upcomingItems: UpcomingBillItem[];
}

export function advanceRecurrenceDate(
  dateIso: string,
  frequency: RecurrenceFrequency
): string {
  switch (frequency) {
    case 'daily':
      return addDaysIso(dateIso, 1);
    case 'weekly':
      return addDaysIso(dateIso, 7);
    case 'monthly': {
      const { year, month, day } = parseIsoDate(dateIso);
      const nextMonth = month === 12 ? 1 : month + 1;
      const nextYear = month === 12 ? year + 1 : year;
      return formatIsoDate(nextYear, nextMonth, clampDay(nextYear, nextMonth, day));
    }
    case 'yearly': {
      const { year, month, day } = parseIsoDate(dateIso);
      const nextYear = year + 1;
      return formatIsoDate(nextYear, month, clampDay(nextYear, month, day));
    }
  }
}

/**
 * Compute the 30-day (or custom horizon) cash-flow forecast for a ledger.
 */
export function computeCashFlowForecast(params: {
  accounts: Account[];
  transactions: Transaction[];
  recurringTemplates: RecurringTemplate[];
  referenceDateIso: string;
  horizonDays?: number;
}): CashFlowForecast {
  const horizonDays = params.horizonDays ?? 30;
  const startDateIso = params.referenceDateIso;
  const endDateIso = addDaysIso(startDateIso, horizonDays);

  const { liquidBalanceMinor: currentLiquidBalanceMinor } = computeNetWorthSummary(
    params.accounts
  );

  const upcomingItems: UpcomingBillItem[] = [];

  // 1. Explicit planned future transactions within horizon
  for (const tx of params.transactions) {
    if (tx.deletedAt !== null || tx.status !== 'planned') continue;
    if (tx.dateIso < startDateIso || tx.dateIso > endDateIso) continue;
    upcomingItems.push({
      id: `planned_${tx.id}`,
      source: 'planned_transaction',
      sourceId: tx.id,
      type: tx.type,
      amountMinor: tx.amountMinor,
      currency: tx.currency,
      accountId: tx.accountId,
      categoryId: tx.categoryId,
      note: tx.note,
      dueDateIso: tx.dateIso,
    });
  }

  // 2. Recurring templates projected within horizon (avoid duplicating if a planned tx already references the template on that date)
  const existingTemplateDates = new Set(
    params.transactions
      .filter((tx) => tx.deletedAt === null && tx.recurringTemplateId !== null)
      .map((tx) => `${tx.recurringTemplateId}:${tx.dateIso}`)
  );

  for (const tpl of params.recurringTemplates) {
    if (tpl.deletedAt !== null || !tpl.isActive) continue;
    let cursor = tpl.nextDueDateIso;
    let guard = 0;

    // Fast-forward past dates before startDateIso if needed
    while (cursor < startDateIso && guard < 400) {
      cursor = advanceRecurrenceDate(cursor, tpl.frequency);
      guard++;
    }

    while (cursor <= endDateIso && guard < 400) {
      const key = `${tpl.id}:${cursor}`;
      if (!existingTemplateDates.has(key)) {
        upcomingItems.push({
          id: `rec_${tpl.id}_${cursor}`,
          source: 'recurring_template',
          sourceId: tpl.id,
          type: tpl.type,
          amountMinor: tpl.amountMinor,
          currency: tpl.currency,
          accountId: tpl.accountId,
          categoryId: tpl.categoryId,
          note: tpl.note,
          dueDateIso: cursor,
        });
      }
      cursor = advanceRecurrenceDate(cursor, tpl.frequency);
      guard++;
    }
  }

  upcomingItems.sort((a, b) => a.dueDateIso.localeCompare(b.dueDateIso));

  let plannedIncomeMinor = 0;
  let upcomingPlannedExpensesMinor = 0;

  for (const item of upcomingItems) {
    if (item.type === 'income' || item.type === 'reimbursement') {
      plannedIncomeMinor += item.amountMinor;
    } else if (item.type === 'expense') {
      upcomingPlannedExpensesMinor += item.amountMinor;
    }
  }

  const projectedSafeToSpendMinor =
    currentLiquidBalanceMinor + plannedIncomeMinor - upcomingPlannedExpensesMinor;

  return {
    startDateIso,
    endDateIso,
    horizonDays,
    currentLiquidBalanceMinor,
    plannedIncomeMinor,
    upcomingPlannedExpensesMinor,
    projectedSafeToSpendMinor,
    upcomingItems,
  };
}
