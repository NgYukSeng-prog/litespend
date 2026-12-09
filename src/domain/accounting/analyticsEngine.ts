/**
 * Custom-Tenure & Per-Account Analytics Engine
 *
 * Supports filtering every chart by:
 * 1. Custom Date Range (Week, Month, Specific Credit Card Billing Cycle, Year, or Custom Start–End Date)
 * 2. Specific Account / Credit Card (or All Accounts)
 * 3. Specific Ledger and #tags
 */

import type { Account, Category, Transaction } from '../../types/domain';
import {
  addDaysIso,
  daysInMonth,
  formatIsoDate,
  getCreditCardBillingCycle,
  parseIsoDate,
} from './creditCardCycle';
import { summarizeTransactions } from './ledgerEngine';

export type AnalyticsRangePreset =
  | 'week'
  | 'month'
  | 'credit_card_cycle'
  | 'year'
  | 'custom';

export interface AnalyticsFilter {
  ledgerId: string;
  rangePreset: AnalyticsRangePreset;
  referenceDateIso: string;
  customStartDateIso?: string;
  customEndDateIso?: string;
  /** Filter to a specific account or credit card; null = All Accounts */
  accountId: string | null;
  /** Required when rangePreset === 'credit_card_cycle' */
  creditCardAccount?: Account | null;
  /** Optional #tags filter (matches transactions containing ANY of the selected tags) */
  tags: string[];
}

export interface CategorySlice {
  categoryId: string;
  categoryName: string;
  color: string;
  icon: string;
  netSpendMinor: number;
  percentage: number;
}

export interface CashFlowBucket {
  label: string;
  startDateIso: string;
  endDateIso: string;
  incomeMinor: number;
  netExpenseMinor: number;
  netCashFlowMinor: number;
}

export interface AnalyticsReport {
  startDateIso: string;
  endDateIso: string;
  filteredTransactions: Transaction[];
  totalIncomeMinor: number;
  netExpenseMinor: number;
  reimbursementMinor: number;
  netCashFlowMinor: number;
  categoryBreakdown: CategorySlice[];
  cashFlowTrend: CashFlowBucket[];
}

export function resolveAnalyticsDateRange(filter: AnalyticsFilter): {
  startDateIso: string;
  endDateIso: string;
} {
  const { year, month, day } = parseIsoDate(filter.referenceDateIso);

  switch (filter.rangePreset) {
    case 'week': {
      const dt = new Date(Date.UTC(year, month - 1, day));
      const daysSinceMonday = (dt.getUTCDay() + 6) % 7;
      const start = addDaysIso(filter.referenceDateIso, -daysSinceMonday);
      return { startDateIso: start, endDateIso: addDaysIso(start, 6) };
    }
    case 'month': {
      const lastDay = daysInMonth(year, month);
      return {
        startDateIso: formatIsoDate(year, month, 1),
        endDateIso: formatIsoDate(year, month, lastDay),
      };
    }
    case 'credit_card_cycle': {
      const card = filter.creditCardAccount;
      if (card && card.type === 'credit_card') {
        const cycle = getCreditCardBillingCycle(
          card.statementDay ?? 1,
          card.dueDay ?? 20,
          filter.referenceDateIso
        );
        return { startDateIso: cycle.startDateIso, endDateIso: cycle.endDateIso };
      }
      // Fallback to month if no card selected
      const lastDay = daysInMonth(year, month);
      return {
        startDateIso: formatIsoDate(year, month, 1),
        endDateIso: formatIsoDate(year, month, lastDay),
      };
    }
    case 'year':
      return {
        startDateIso: formatIsoDate(year, 1, 1),
        endDateIso: formatIsoDate(year, 12, 31),
      };
    case 'custom': {
      const start = filter.customStartDateIso ?? filter.referenceDateIso;
      const end = filter.customEndDateIso ?? filter.referenceDateIso;
      return start <= end
        ? { startDateIso: start, endDateIso: end }
        : { startDateIso: end, endDateIso: start };
    }
  }
}

export function computeAnalyticsReport(
  transactions: Transaction[],
  categories: Category[],
  filter: AnalyticsFilter
): AnalyticsReport {
  const { startDateIso, endDateIso } = resolveAnalyticsDateRange(filter);
  const normalizedTags = filter.tags.map((t) => t.toLowerCase().replace(/^#/, ''));

  const filteredTransactions = transactions.filter((tx) => {
    if (tx.deletedAt !== null || tx.status !== 'posted') return false;
    if (tx.ledgerId !== filter.ledgerId) return false;
    if (tx.dateIso < startDateIso || tx.dateIso > endDateIso) return false;
    if (
      filter.accountId !== null &&
      tx.accountId !== filter.accountId &&
      tx.toAccountId !== filter.accountId
    ) {
      return false;
    }
    if (normalizedTags.length > 0) {
      const txTags = tx.tags.map((t) => t.toLowerCase().replace(/^#/, ''));
      if (!normalizedTags.some((tag) => txTags.includes(tag))) {
        return false;
      }
    }
    return true;
  });

  const summary = summarizeTransactions(filteredTransactions);
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  // Donut slices: only categories with positive net spend
  const rawSlices: Array<{ categoryId: string; netSpendMinor: number }> = [];
  let totalPositiveCategorySpend = 0;

  for (const [categoryId, netMinor] of Object.entries(summary.categoryNetSpendMinor)) {
    if (netMinor > 0) {
      rawSlices.push({ categoryId, netSpendMinor: netMinor });
      totalPositiveCategorySpend += netMinor;
    }
  }

  rawSlices.sort((a, b) => b.netSpendMinor - a.netSpendMinor);

  const categoryBreakdown: CategorySlice[] = rawSlices.map((slice) => {
    const cat = categoryMap.get(slice.categoryId);
    return {
      categoryId: slice.categoryId,
      categoryName: cat?.name ?? 'Uncategorized',
      color: cat?.color ?? '#64748B',
      icon: cat?.icon ?? 'tag',
      netSpendMinor: slice.netSpendMinor,
      percentage:
        totalPositiveCategorySpend > 0
          ? (slice.netSpendMinor / totalPositiveCategorySpend) * 100
          : 0,
    };
  });

  const cashFlowTrend = buildCashFlowBuckets(
    filteredTransactions,
    startDateIso,
    endDateIso,
    filter.rangePreset
  );

  return {
    startDateIso,
    endDateIso,
    filteredTransactions,
    totalIncomeMinor: summary.totalIncomeMinor,
    netExpenseMinor: summary.netExpenseMinor,
    reimbursementMinor: summary.reimbursementMinor,
    netCashFlowMinor: summary.netCashFlowMinor,
    categoryBreakdown,
    cashFlowTrend,
  };
}

function buildCashFlowBuckets(
  transactions: Transaction[],
  startDateIso: string,
  endDateIso: string,
  preset: AnalyticsRangePreset
): CashFlowBucket[] {
  const buckets: CashFlowBucket[] = [];

  if (preset === 'year') {
    const { year } = parseIsoDate(startDateIso);
    const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    for (let m = 1; m <= 12; m++) {
      const bStart = formatIsoDate(year, m, 1);
      const bEnd = formatIsoDate(year, m, daysInMonth(year, m));
      const inBucket = transactions.filter((tx) => tx.dateIso >= bStart && tx.dateIso <= bEnd);
      const s = summarizeTransactions(inBucket);
      buckets.push({
        label: monthLabels[m - 1],
        startDateIso: bStart,
        endDateIso: bEnd,
        incomeMinor: s.totalIncomeMinor,
        netExpenseMinor: s.netExpenseMinor,
        netCashFlowMinor: s.netCashFlowMinor,
      });
    }
    return buckets;
  }

  if (preset === 'week') {
    const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    for (let i = 0; i < 7; i++) {
      const dIso = addDaysIso(startDateIso, i);
      const inBucket = transactions.filter((tx) => tx.dateIso === dIso);
      const s = summarizeTransactions(inBucket);
      buckets.push({
        label: dayLabels[i],
        startDateIso: dIso,
        endDateIso: dIso,
        incomeMinor: s.totalIncomeMinor,
        netExpenseMinor: s.netExpenseMinor,
        netCashFlowMinor: s.netCashFlowMinor,
      });
    }
    return buckets;
  }

  // Month, Credit Card Cycle, or Custom: divide into up to 5 clean sub-periods
  const start = parseIsoDate(startDateIso);
  const end = parseIsoDate(endDateIso);
  const totalDays = Math.max(
    1,
    Math.round(
      (Date.UTC(end.year, end.month - 1, end.day) -
        Date.UTC(start.year, start.month - 1, start.day)) /
        86_400_000
    ) + 1
  );

  const bucketCount = Math.min(totalDays, 5);
  const step = Math.ceil(totalDays / bucketCount);

  for (let i = 0; i < bucketCount; i++) {
    const bStart = addDaysIso(startDateIso, i * step);
    if (bStart > endDateIso) break;
    const rawEnd = addDaysIso(startDateIso, (i + 1) * step - 1);
    const bEnd = rawEnd > endDateIso ? endDateIso : rawEnd;
    const inBucket = transactions.filter((tx) => tx.dateIso >= bStart && tx.dateIso <= bEnd);
    const s = summarizeTransactions(inBucket);
    const pStart = parseIsoDate(bStart);
    buckets.push({
      label: `${pStart.month}/${pStart.day}`,
      startDateIso: bStart,
      endDateIso: bEnd,
      incomeMinor: s.totalIncomeMinor,
      netExpenseMinor: s.netExpenseMinor,
      netCashFlowMinor: s.netCashFlowMinor,
    });
  }

  return buckets;
}
