/**
 * Per-Credit-Card Statement Billing Cycle Engine
 *
 * Fixes Money+ complaint: each credit card has its own `statementDay` (1–31),
 * `dueDay` (1–31), and `creditLimitMinor`.
 *
 * Cycle convention:
 * If `statementDay` is 15:
 *   - On 2026-03-10 -> active cycle is 2026-02-16 through 2026-03-15 (closes on 15th)
 *   - On 2026-03-16 -> active cycle is 2026-03-16 through 2026-04-15
 * Handles short months (e.g. statementDay = 31 in Feb -> clamps to 28 or 29).
 */

import type { Account, Transaction } from '../../types/domain';

export interface BillingCycleWindow {
  startDateIso: string;
  endDateIso: string;
  dueDateIso: string;
  daysRemaining: number;
}

export interface CreditCardCycleSummary {
  accountId: string;
  accountName: string;
  currency: string;
  cycle: BillingCycleWindow;
  /** Net spending within the active billing cycle (expenses - reimbursements). */
  cycleSpendMinor: number;
  /** Total outstanding balance owed on the card (positive integer). */
  outstandingBalanceMinor: number;
  creditLimitMinor: number;
  /** Utilization ratio based on outstanding balance (0 to 1+, e.g. 0.42 = 42%). */
  utilizationRatio: number;
  /** Utilization ratio based on active cycle spend. */
  cycleUtilizationRatio: number;
  availableCreditMinor: number;
}

export function daysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function clampDay(year: number, month1Based: number, day: number): number {
  const maxDay = daysInMonth(year, month1Based);
  return Math.max(1, Math.min(day, maxDay));
}

export function formatIsoDate(year: number, month1Based: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month1Based).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(dateIso: string): { year: number; month: number; day: number } {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) {
    throw new Error(`Invalid ISO date: ${dateIso}`);
  }
  return { year: y, month: m, day: d };
}

export function addDaysIso(dateIso: string, deltaDays: number): string {
  const { year, month, day } = parseIsoDate(dateIso);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / 86_400_000);
}

function shiftMonth(year: number, month1Based: number, deltaMonths: number): { year: number; month: number } {
  const zeroBased = year * 12 + (month1Based - 1) + deltaMonths;
  return {
    year: Math.floor(zeroBased / 12),
    month: (zeroBased % 12 + 12) % 12 + 1,
  };
}

/**
 * Compute the active statement billing cycle window containing `referenceDateIso`.
 * Pass `cycleOffset = -1` for the previous statement cycle, `+1` for the next, etc.
 */
export function getCreditCardBillingCycle(
  statementDay: number,
  dueDay: number,
  referenceDateIso: string,
  cycleOffset = 0
): BillingCycleWindow {
  const ref = parseIsoDate(referenceDateIso);
  const thisMonthCloseDay = clampDay(ref.year, ref.month, statementDay);

  // If ref.day <= thisMonthCloseDay, the active cycle closes in ref.month;
  // otherwise it closes in ref.month + 1.
  let closeMonth =
    ref.day <= thisMonthCloseDay
      ? { year: ref.year, month: ref.month }
      : shiftMonth(ref.year, ref.month, 1);

  if (cycleOffset !== 0) {
    closeMonth = shiftMonth(closeMonth.year, closeMonth.month, cycleOffset);
  }

  const prevCloseMonth = shiftMonth(closeMonth.year, closeMonth.month, -1);
  const prevCloseDay = clampDay(prevCloseMonth.year, prevCloseMonth.month, statementDay);
  const endDay = clampDay(closeMonth.year, closeMonth.month, statementDay);

  const prevCloseIso = formatIsoDate(prevCloseMonth.year, prevCloseMonth.month, prevCloseDay);
  const startDateIso = addDaysIso(prevCloseIso, 1);
  const endDateIso = formatIsoDate(closeMonth.year, closeMonth.month, endDay);

  // Payment due date is typically after statement close:
  // if dueDay > statementDay, same month as statement close; else next month.
  const dueMonth =
    dueDay > statementDay ? closeMonth : shiftMonth(closeMonth.year, closeMonth.month, 1);
  const clampedDueDay = clampDay(dueMonth.year, dueMonth.month, dueDay);
  const dueDateIso = formatIsoDate(dueMonth.year, dueMonth.month, clampedDueDay);

  const daysRemaining = Math.max(0, diffDaysIso(referenceDateIso, endDateIso));

  return {
    startDateIso,
    endDateIso,
    dueDateIso,
    daysRemaining,
  };
}

/**
 * Compute active billing cycle spend and utilization for a credit card account.
 */
export function computeCreditCardCycleSummary(
  account: Account,
  transactions: Transaction[],
  referenceDateIso: string,
  cycleOffset = 0
): CreditCardCycleSummary {
  if (account.type !== 'credit_card') {
    throw new Error(`Account ${account.name} is not a credit card.`);
  }

  const statementDay = account.statementDay ?? 1;
  const dueDay = account.dueDay ?? Math.min(28, statementDay + 20 > 28 ? (statementDay + 20) % 28 || 1 : statementDay + 20);
  const creditLimitMinor = account.creditLimitMinor ?? 0;

  const cycle = getCreditCardBillingCycle(statementDay, dueDay, referenceDateIso, cycleOffset);

  let cycleSpendMinor = 0;
  for (const tx of transactions) {
    if (tx.deletedAt !== null || tx.status !== 'posted') continue;
    if (tx.accountId !== account.id) continue;
    if (tx.dateIso < cycle.startDateIso || tx.dateIso > cycle.endDateIso) continue;

    if (tx.type === 'expense') {
      cycleSpendMinor += tx.amountMinor;
    } else if (tx.type === 'reimbursement') {
      cycleSpendMinor -= tx.amountMinor;
    }
  }

  const outstandingBalanceMinor = account.balanceMinor < 0 ? Math.abs(account.balanceMinor) : 0;
  const utilizationRatio =
    creditLimitMinor > 0 ? outstandingBalanceMinor / creditLimitMinor : 0;
  const cycleUtilizationRatio =
    creditLimitMinor > 0 ? Math.max(0, cycleSpendMinor) / creditLimitMinor : 0;
  const availableCreditMinor = Math.max(0, creditLimitMinor - outstandingBalanceMinor);

  return {
    accountId: account.id,
    accountName: account.name,
    currency: account.currency,
    cycle,
    cycleSpendMinor: Math.max(0, cycleSpendMinor),
    outstandingBalanceMinor,
    creditLimitMinor,
    utilizationRatio,
    cycleUtilizationRatio,
    availableCreditMinor,
  };
}
