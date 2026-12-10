import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeftRight, ChevronDown, ChevronUp, Filter, RefreshCcw, Trash2 } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { useAppData } from '../../src/state/AppDataContext';
import {
  computeAnalyticsReport,
  type AnalyticsRangePreset,
} from '../../src/domain/accounting/analyticsEngine';
import { formatMoney } from '../../src/domain/accounting/money';
import { getTodayIso } from '../../src/utils/id';
import { confirmAction } from '../../src/utils/notify';
import { addDaysIso } from '../../src/domain/accounting/creditCardCycle';
import { DonutChart } from '../../src/components/charts/DonutChart';
import { CashFlowBarChart } from '../../src/components/charts/CashFlowBarChart';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { BackToHomeButton, TopNavMenu } from '../../src/components/TopNavMenu';

const RANGE_PRESETS: Array<{ id: AnalyticsRangePreset; label: string }> = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'credit_card_cycle', label: 'Card Cycle' },
  { id: 'year', label: 'Year' },
  { id: 'custom', label: 'Custom' },
];

export default function AnalyticsScreen() {
  const { theme } = useTheme();
  const { ledgers, activeLedger, accounts, categories, transactions, setActiveLedgerId, deleteTransaction } =
    useAppData();

  const todayIso = getTodayIso();
  const yesterdayIso = addDaysIso(todayIso, -1);
  const [activityPeriod, setActivityPeriod] = useState<'all' | 'month' | '7d'>('all');
  const [activityCategoryId, setActivityCategoryId] = useState<string | null>(null);
  const [activityType, setActivityType] = useState<'all' | 'expense' | 'income'>('all');
  const [rangePreset, setRangePreset] = useState<AnalyticsRangePreset>('month');
  const [customStart, setCustomStart] = useState(addDaysIso(todayIso, -30));
  const [customEnd, setCustomEnd] = useState(todayIso);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const creditCards = useMemo(
    () => accounts.filter((a) => a.type === 'credit_card'),
    [accounts]
  );

  const [selectedCardId, setSelectedCardId] = useState<string | null>(
    creditCards[0]?.id ?? null
  );

  const activeCreditCard = useMemo(
    () => creditCards.find((c) => c.id === selectedCardId) ?? creditCards[0] ?? null,
    [creditCards, selectedCardId]
  );

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const tx of transactions) {
      for (const t of tx.tags) set.add(t);
    }
    return Array.from(set).sort();
  }, [transactions]);

  const report = useMemo(
    () =>
      computeAnalyticsReport(transactions, categories, {
        ledgerId: activeLedger?.id ?? 'ledger_personal',
        rangePreset,
        referenceDateIso: todayIso,
        customStartDateIso: customStart,
        customEndDateIso: customEnd,
        accountId:
          rangePreset === 'credit_card_cycle' && activeCreditCard
            ? activeCreditCard.id
            : selectedAccountId,
        creditCardAccount: activeCreditCard,
        tags: selectedTags,
      }),
    [
      transactions,
      categories,
      activeLedger,
      rangePreset,
      todayIso,
      customStart,
      customEnd,
      selectedAccountId,
      activeCreditCard,
      selectedTags,
    ]
  );

  const currency = activeLedger?.currency ?? 'USD';

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const activeCategoryChips = useMemo(() => {
    const usedIds = new Set(
      transactions.filter((t) => t.status === 'posted' && t.categoryId).map((t) => t.categoryId!)
    );
    return categories.filter((c) => usedIds.has(c.id));
  }, [transactions, categories]);

  const groupedActivities = useMemo(() => {
    const monthPrefix = todayIso.slice(0, 7);
    const sevenDaysAgo = addDaysIso(todayIso, -6);

    const filtered = transactions
      .filter((tx) => tx.status === 'posted')
      .filter((tx) => {
        if (activityPeriod === 'month') return tx.dateIso.startsWith(monthPrefix);
        if (activityPeriod === '7d') return tx.dateIso >= sevenDaysAgo;
        return true;
      })
      .filter((tx) => {
        if (activityCategoryId && tx.categoryId !== activityCategoryId) return false;
        if (activityType === 'expense') return tx.type === 'expense';
        if (activityType === 'income') return tx.type === 'income';
        return true;
      })
      .sort((a, b) =>
        a.dateIso !== b.dateIso ? b.dateIso.localeCompare(a.dateIso) : b.createdAt - a.createdAt
      );

    const groups = new Map<string, { dateIso: string; items: typeof filtered; netMinor: number }>();
    for (const tx of filtered) {
      const existing = groups.get(tx.dateIso) ?? { dateIso: tx.dateIso, items: [], netMinor: 0 };
      existing.items.push(tx);
      if (tx.type === 'expense') existing.netMinor -= tx.amountMinor;
      else if (tx.type === 'income' || tx.type === 'reimbursement') existing.netMinor += tx.amountMinor;
      groups.set(tx.dateIso, existing);
    }
    return Array.from(groups.values());
  }, [transactions, todayIso, activityPeriod, activityCategoryId, activityType]);

  const formatDateHeader = (iso: string) => {
    if (iso === todayIso) return 'Today';
    if (iso === yesterdayIso) return 'Yesterday';
    const parsed = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return iso;
    return parsed.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.topNavRow}>
          <BackToHomeButton />
          <TopNavMenu activeRoute="analytics" />
        </View>
        <View>
          <Text style={[styles.title, { color: theme.colors.textPrimary }]}>Summary & Trends</Text>
          <Text style={{ fontSize: 13, color: theme.colors.textMuted }}>
            {report.startDateIso} → {report.endDateIso} · {report.filteredTransactions.length} records
          </Text>
        </View>

        {/* Clean Period Bar + Collapsible Extra Filters */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          {/* 1. Date Range Preset */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {RANGE_PRESETS.map((p) => {
              const active = rangePreset === p.id;
              return (
                <Pressable
                  key={p.id}
                  onPress={() => setRangePreset(p.id)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? theme.colors.accent : theme.colors.surfaceMuted,
                      borderRadius: theme.radii.pill,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: active ? theme.colors.accentText : theme.colors.textPrimary,
                    }}
                  >
                    {p.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Pressable
            onPress={() => setShowAdvancedFilters((v) => !v)}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Filter size={13} color={theme.colors.accent} />
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary }}>
                Filter by wallet, card, or #tag
              </Text>
            </View>
            {showAdvancedFilters ? (
              <ChevronUp size={15} color={theme.colors.textMuted} />
            ) : (
              <ChevronDown size={15} color={theme.colors.textMuted} />
            )}
          </Pressable>

          {/* Custom Date Range Inputs */}
          {rangePreset === 'custom' && (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TextInput
                value={customStart}
                onChangeText={setCustomStart}
                placeholder="Start YYYY-MM-DD"
                style={[
                  styles.dateInput,
                  {
                    backgroundColor: theme.colors.surfaceMuted,
                    color: theme.colors.textPrimary,
                    borderRadius: theme.radii.input,
                  },
                ]}
              />
              <TextInput
                value={customEnd}
                onChangeText={setCustomEnd}
                placeholder="End YYYY-MM-DD"
                style={[
                  styles.dateInput,
                  {
                    backgroundColor: theme.colors.surfaceMuted,
                    color: theme.colors.textPrimary,
                    borderRadius: theme.radii.input,
                  },
                ]}
              />
            </View>
          )}

          {/* Credit Card Selector when Card Cycle active */}
          {rangePreset === 'credit_card_cycle' && creditCards.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {creditCards.map((cc) => {
                const active = activeCreditCard?.id === cc.id;
                return (
                  <Pressable
                    key={cc.id}
                    onPress={() => setSelectedCardId(cc.id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.colors.transfer : theme.colors.surfaceMuted,
                        borderRadius: theme.radii.pill,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: active ? '#FFFFFF' : theme.colors.textPrimary,
                      }}
                    >
                      {cc.name} (Day {cc.statementDay})
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          {/* 2. Specific Account / All Accounts */}
          {showAdvancedFilters && rangePreset !== 'credit_card_cycle' && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              <Pressable
                onPress={() => setSelectedAccountId(null)}
                style={[
                  styles.chip,
                  {
                    backgroundColor:
                      selectedAccountId === null ? theme.colors.textPrimary : theme.colors.surfaceMuted,
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color:
                      selectedAccountId === null ? theme.colors.background : theme.colors.textPrimary,
                  }}
                >
                  All Wallets
                </Text>
              </Pressable>
              {accounts.map((acc) => {
                const active = selectedAccountId === acc.id;
                return (
                  <Pressable
                    key={acc.id}
                    onPress={() => setSelectedAccountId(acc.id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.colors.textPrimary : theme.colors.surfaceMuted,
                        borderRadius: theme.radii.pill,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: active ? theme.colors.background : theme.colors.textPrimary,
                      }}
                    >
                      {acc.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          {/* 3. Ledger & #Tags */}
          {showAdvancedFilters && (ledgers.length > 1 || allTags.length > 0) && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {ledgers.length > 1 &&
              ledgers.map((l) => (
                <Pressable
                  key={l.id}
                  onPress={() => setActiveLedgerId(l.id)}
                  style={[
                    styles.miniChip,
                    {
                      borderColor:
                        l.id === activeLedger?.id ? theme.colors.accent : theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color:
                        l.id === activeLedger?.id ? theme.colors.accent : theme.colors.textSecondary,
                    }}
                  >
                    Ledger: {l.name}
                  </Text>
                </Pressable>
              ))}
            {allTags.map((tag) => {
              const active = selectedTags.includes(tag);
              return (
                <Pressable
                  key={tag}
                  onPress={() => toggleTag(tag)}
                  style={[
                    styles.miniChip,
                    {
                      backgroundColor: active ? theme.colors.accentSoft : 'transparent',
                      borderColor: active ? theme.colors.accent : theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: active ? theme.colors.accent : theme.colors.textSecondary,
                    }}
                  >
                    #{tag}
                  </Text>
                </Pressable>
              );
            })}
            </View>
          )}
        </View>

        {/* Summary Strip */}
        <View style={styles.kpiRow}>
          <View
            style={[
              styles.kpiCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Text style={{ fontSize: 11, fontWeight: '600', color: theme.colors.textMuted }}>
              Income
            </Text>
            <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.income }}>
              {formatMoney(report.totalIncomeMinor, currency)}
            </Text>
          </View>
          <View
            style={[
              styles.kpiCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Text style={{ fontSize: 11, fontWeight: '600', color: theme.colors.textMuted }}>
              Net Expense
            </Text>
            <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.expense }}>
              {formatMoney(report.netExpenseMinor, currency)}
            </Text>
          </View>
          <View
            style={[
              styles.kpiCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Text style={{ fontSize: 11, fontWeight: '600', color: theme.colors.textMuted }}>
              Net Flow
            </Text>
            <Text
              style={{
                fontSize: 16,
                fontWeight: '800',
                color:
                  report.netCashFlowMinor >= 0 ? theme.colors.income : theme.colors.danger,
              }}
            >
              {formatMoney(report.netCashFlowMinor, currency, { showSign: true })}
            </Text>
          </View>
        </View>

        {/* Donut Chart: Category Breakdown */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary }]}>
            Category Breakdown (Net of Reimbursements)
          </Text>
          {report.categoryBreakdown.length === 0 ? (
            <Text style={{ fontSize: 13, color: theme.colors.textMuted, paddingVertical: 16 }}>
              No expenses matching the selected filters.
            </Text>
          ) : (
            <DonutChart
              slices={report.categoryBreakdown}
              totalMinor={report.netExpenseMinor}
              currency={currency}
            />
          )}
        </View>

        {/* Cash-Flow Trend Chart */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary }]}>
            Cash-Flow Trend
          </Text>
          <CashFlowBarChart buckets={report.cashFlowTrend} />
        </View>

        {/* Full Filterable Activity Ledger */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <View style={styles.topNavRow}>
            <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary }]}>
              All Activities
            </Text>
            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.textMuted }}>
              {groupedActivities.reduce((sum, g) => sum + g.items.length, 0)} items
            </Text>
          </View>

          {/* Period + Type Row */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {(
              [
                { id: 'all', label: 'All Time' },
                { id: 'month', label: 'This Month' },
                { id: '7d', label: 'Last 7 Days' },
              ] as const
            ).map((p) => {
              const active = activityPeriod === p.id;
              return (
                <Pressable
                  key={p.id}
                  onPress={() => setActivityPeriod(p.id)}
                  style={[
                    styles.miniChip,
                    {
                      backgroundColor: active ? '#7CC4A8' : theme.colors.surfaceMuted,
                      borderColor: active ? '#7CC4A8' : theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: active ? '#FFFFFF' : theme.colors.textPrimary,
                    }}
                  >
                    {p.label}
                  </Text>
                </Pressable>
              );
            })}

            {(
              [
                { id: 'all', label: 'All' },
                { id: 'expense', label: 'Expense' },
                { id: 'income', label: 'Income' },
              ] as const
            ).map((t) => {
              const active = activityType === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setActivityType(t.id)}
                  style={[
                    styles.miniChip,
                    {
                      backgroundColor: active ? '#F4977E' : theme.colors.surfaceMuted,
                      borderColor: active ? '#F4977E' : theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: active ? '#FFFFFF' : theme.colors.textPrimary,
                    }}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Category Filter Pills */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            <Pressable
              onPress={() => setActivityCategoryId(null)}
              style={[
                styles.miniChip,
                {
                  backgroundColor: !activityCategoryId ? theme.colors.accent : theme.colors.surfaceMuted,
                  borderColor: !activityCategoryId ? theme.colors.accent : theme.colors.border,
                },
              ]}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: !activityCategoryId ? theme.colors.accentText : theme.colors.textPrimary,
                }}
              >
                All Categories
              </Text>
            </Pressable>
            {activeCategoryChips.map((cat) => {
              const active = activityCategoryId === cat.id;
              return (
                <Pressable
                  key={cat.id}
                  onPress={() => setActivityCategoryId((prev) => (prev === cat.id ? null : cat.id))}
                  style={[
                    styles.miniChip,
                    {
                      backgroundColor: active ? theme.colors.accent : theme.colors.surfaceMuted,
                      borderColor: active ? theme.colors.accent : theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: active ? theme.colors.accentText : theme.colors.textPrimary,
                    }}
                  >
                    {cat.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {groupedActivities.length === 0 ? (
            <Text style={{ fontSize: 13, color: theme.colors.textMuted, paddingVertical: 14 }}>
              No activities match the selected filters.
            </Text>
          ) : (
            <View style={{ gap: 14 }}>
              {groupedActivities.map((group) => (
                <View key={group.dateIso} style={{ gap: 8 }}>
                  <View style={styles.dateHeaderRow}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: theme.colors.textSecondary }}>
                      {formatDateHeader(group.dateIso)}
                    </Text>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: group.netMinor >= 0 ? theme.colors.income : theme.colors.expense,
                      }}
                    >
                      {formatMoney(group.netMinor, currency, { showSign: true })}
                    </Text>
                  </View>

                  {group.items.map((tx) => {
                    const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : null;
                    const badgeColor =
                      tx.type === 'expense'
                        ? theme.colors.expense
                        : tx.type === 'income'
                        ? theme.colors.income
                        : tx.type === 'transfer'
                        ? theme.colors.transfer
                        : theme.colors.reimbursement;
                    const signedMinor = tx.type === 'expense' ? -tx.amountMinor : tx.amountMinor;

                    return (
                      <View
                        key={tx.id}
                        style={[
                          styles.activityRow,
                          {
                            backgroundColor: theme.colors.surfaceElevated,
                            borderColor: theme.colors.border,
                            borderRadius: 12,
                          },
                        ]}
                      >
                        <View
                          style={[
                            styles.activityIcon,
                            { backgroundColor: `${cat?.color ?? badgeColor}22` },
                          ]}
                        >
                          {tx.type === 'transfer' ? (
                            <ArrowLeftRight size={16} color={theme.colors.transfer} />
                          ) : tx.type === 'reimbursement' ? (
                            <RefreshCcw size={16} color={theme.colors.reimbursement} />
                          ) : (
                            <CategoryIcon
                              name={cat?.icon ?? 'tag'}
                              size={16}
                              color={cat?.color ?? badgeColor}
                            />
                          )}
                        </View>

                        <View style={{ flex: 1, gap: 1 }}>
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 14, fontWeight: '700', color: theme.colors.textPrimary }}
                          >
                            {tx.note || cat?.name || tx.type}
                          </Text>
                          <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
                            {cat?.name ?? (tx.type === 'transfer' ? 'Transfer' : 'General')} · {formatDateHeader(tx.dateIso)}
                          </Text>
                        </View>

                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                          <Text style={{ fontSize: 14, fontWeight: '800', color: badgeColor }}>
                            {tx.type === 'transfer'
                              ? formatMoney(tx.amountMinor, tx.currency)
                              : formatMoney(signedMinor, tx.currency, { showSign: true })}
                          </Text>
                          <Pressable
                            hitSlop={8}
                            onPress={() =>
                              confirmAction(
                                'Delete Record',
                                `Remove "${tx.note || cat?.name || tx.type}" and update your balance?`,
                                () => {
                                  void deleteTransaction(tx.id);
                                }
                              )
                            }
                          >
                            <Trash2 size={13} color={theme.colors.textMuted} />
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 120, gap: 14 },
  title: { fontSize: 26, fontWeight: '800' },
  card: { borderWidth: 1, padding: 16, gap: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 7 },
  miniChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  dateInput: { flex: 1, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13 },
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiCard: { flex: 1, borderWidth: 1, padding: 12, gap: 4 },
  sectionTitle: { fontSize: 15, fontWeight: '800' },
  topNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 2,
  },
  activityRow: {
    borderWidth: 1,
    padding: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  activityIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
