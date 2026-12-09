/**
 * Budgeting & Carry-Over Engine
 *
 * Supports weekly and monthly category budgets with:
 * - Net spending calculation (expenses minus linked reimbursements)
 * - Carry-over surplus from the prior cycle (when carryoverEnabled = true)
 * - Optional carry-over cap (carryoverCapMinor)
 */

import type { Budget, BudgetPeriod, Transaction } from '../../types/domain';
import { addDaysIso, daysInMonth, formatIsoDate, parseIsoDate } from './creditCardCycle';

export interface BudgetPeriodWindow {
  startDateIso: string;
  endDateIso: string;
}

export interface BudgetStatus {
  budgetId: string;
  categoryId: string;
  period: BudgetPeriod;
  window: BudgetPeriodWindow;
  baseLimitMinor: number;
  carriedOverMinor: number;
  effectiveLimitMinor: number;
  grossSpentMinor: number;
  reimbursedMinor: number;
  /** Net spend = max(0, grossSpentMinor - reimbursedMinor) */
  netSpentMinor: number;
  remainingMinor: number;
  utilizationRatio: number;
  isOverBudget: boolean;
}

/**
 * Get the start and end dates (YYYY-MM-DD) for a budget period containing `referenceDateIso`.
 * Weekly budgets run Monday–Sunday.
 */
export function getBudgetPeriodWindow(
  period: BudgetPeriod,
  referenceDateIso: string,
  periodOffset = 0
): BudgetPeriodWindow {
  const { year, month, day } = parseIsoDate(referenceDateIso);

  if (period === 'monthly') {
    const zeroBased = year * 12 + (month - 1) + periodOffset;
    const targetYear = Math.floor(zeroBased / 12);
    const targetMonth = ((zeroBased % 12) + 12) % 12 + 1;
    const lastDay = daysInMonth(targetYear, targetMonth);
    return {
      startDateIso: formatIsoDate(targetYear, targetMonth, 1),
      endDateIso: formatIsoDate(targetYear, targetMonth, lastDay),
    };
  }

  // Weekly: Monday = 0, Sunday = 6
  const dt = new Date(Date.UTC(year, month - 1, day));
  const jsDay = dt.getUTCDay(); // 0 = Sun, 1 = Mon, ...
  const daysSinceMonday = (jsDay + 6) % 7;
  const mondayIso = addDaysIso(referenceDateIso, -daysSinceMonday + periodOffset * 7);
  const sundayIso = addDaysIso(mondayIso, 6);
  return {
    startDateIso: mondayIso,
    endDateIso: sundayIso,
  };
}

function computeCategorySpendInWindow(
  categoryId: string,
  ledgerId: string,
  transactions: Transaction[],
  window: BudgetPeriodWindow
): { grossSpentMinor: number; reimbursedMinor: number; netSpentMinor: number } {
  let grossSpentMinor = 0;
  let reimbursedMinor = 0;

  for (const tx of transactions) {
    if (tx.deletedAt !== null || tx.status !== 'posted') continue;
    if (tx.ledgerId !== ledgerId || tx.categoryId !== categoryId) continue;
    if (tx.dateIso < window.startDateIso || tx.dateIso > window.endDateIso) continue;

    if (tx.type === 'expense') {
      grossSpentMinor += tx.amountMinor;
    } else if (tx.type === 'reimbursement') {
      reimbursedMinor += tx.amountMinor;
    }
  }

  return {
    grossSpentMinor,
    reimbursedMinor,
    netSpentMinor: Math.max(0, grossSpentMinor - reimbursedMinor),
  };
}

/**
 * Evaluate a budget for the period containing `referenceDateIso`.
 * If `carryoverEnabled` is true, unused surplus from the immediately preceding period
 * rolls over, optionally capped at `carryoverCapMinor`.
 */
export function evaluateBudget(
  budget: Budget,
  transactions: Transaction[],
  referenceDateIso: string
): BudgetStatus {
  const currentWindow = getBudgetPeriodWindow(budget.period, referenceDateIso, 0);
  const currentSpend = computeCategorySpendInWindow(
    budget.categoryId,
    budget.ledgerId,
    transactions,
    currentWindow
  );

  let carriedOverMinor = 0;
  if (budget.carryoverEnabled) {
    const prevWindow = getBudgetPeriodWindow(budget.period, referenceDateIso, -1);
    const prevSpend = computeCategorySpendInWindow(
      budget.categoryId,
      budget.ledgerId,
      transactions,
      prevWindow
    );
    const rawSurplus = Math.max(0, budget.limitMinor - prevSpend.netSpentMinor);
    carriedOverMinor =
      budget.carryoverCapMinor !== null
        ? Math.min(rawSurplus, budget.carryoverCapMinor)
        : rawSurplus;
  }

  const effectiveLimitMinor = budget.limitMinor + carriedOverMinor;
  const remainingMinor = effectiveLimitMinor - currentSpend.netSpentMinor;
  const utilizationRatio =
    effectiveLimitMinor > 0 ? currentSpend.netSpentMinor / effectiveLimitMinor : 0;

  return {
    budgetId: budget.id,
    categoryId: budget.categoryId,
    period: budget.period,
    window: currentWindow,
    baseLimitMinor: budget.limitMinor,
    carriedOverMinor,
    effectiveLimitMinor,
    grossSpentMinor: currentSpend.grossSpentMinor,
    reimbursedMinor: currentSpend.reimbursedMinor,
    netSpentMinor: currentSpend.netSpentMinor,
    remainingMinor,
    utilizationRatio,
    isOverBudget: remainingMinor < 0,
  };
}
