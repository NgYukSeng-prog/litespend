import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Pencil,
  RefreshCcw,
  Trash2,
} from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { useAppData } from '../../src/state/AppDataContext';
import { formatMoney } from '../../src/domain/accounting/money';
import {
  computeNetWorthSummary,
  summarizeTransactions,
} from '../../src/domain/accounting/ledgerEngine';
import { computeCashFlowForecast } from '../../src/domain/accounting/forecastEngine';
import { addDaysIso } from '../../src/domain/accounting/creditCardCycle';
import { getTodayIso } from '../../src/utils/id';
import { confirmAction } from '../../src/utils/notify';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { FadeInView } from '../../src/components/FadeInView';
import { HomeStatRing } from '../../src/components/HomeStatRing';
import { RemainingBalanceBar } from '../../src/components/RemainingBalanceBar';
import { AppHeader } from '../../src/components/TopNavMenu';

export default function HomeScreen() {
  const { theme } = useTheme();
  const {
    ledgers,
    activeLedger,
    accounts,
    categories,
    transactions,
    recurringTemplates,
    entitlement,
    setActiveLedgerId,
    markPlannedPosted,
    payRecurringBill,
    deleteTransaction,
  } = useAppData();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isWide = width >= 840;

  const [upcomingExpanded, setUpcomingExpanded] = useState(false);
  const [ledgerPickerOpen, setLedgerPickerOpen] = useState(false);
  const [activityPage, setActivityPage] = useState(1);
  const PAGE_SIZE = 5;

  const todayIso = getTodayIso();
  const yesterdayIso = addDaysIso(todayIso, -1);
  const currency = activeLedger?.currency ?? 'USD';

  const netWorth = useMemo(() => computeNetWorthSummary(accounts), [accounts]);

  const currentMonthPrefix = todayIso.slice(0, 7);
  const monthTransactions = useMemo(
    () => transactions.filter((tx) => tx.dateIso.startsWith(currentMonthPrefix)),
    [transactions, currentMonthPrefix]
  );
  const monthSummary = useMemo(
    () => summarizeTransactions(monthTransactions),
    [monthTransactions]
  );

  const forecast = useMemo(
    () =>
      computeCashFlowForecast({
        accounts,
        transactions,
        recurringTemplates,
        referenceDateIso: todayIso,
        horizonDays: 30,
      }),
    [accounts, transactions, recurringTemplates, todayIso]
  );

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );
  const accountMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  const postedTransactions = useMemo(
    () =>
      transactions
        .filter((tx) => tx.status === 'posted')
        .sort((a, b) => (a.dateIso !== b.dateIso ? b.dateIso.localeCompare(a.dateIso) : b.createdAt - a.createdAt)),
    [transactions]
  );

  const totalPages = Math.max(1, Math.ceil(postedTransactions.length / PAGE_SIZE));
  useEffect(() => {
    if (activityPage > totalPages) {
      setActivityPage(totalPages);
    }
  }, [activityPage, totalPages]);

  const pagedTransactions = useMemo(
    () => postedTransactions.slice((activityPage - 1) * PAGE_SIZE, activityPage * PAGE_SIZE),
    [postedTransactions, activityPage]
  );

  const formatFriendlyDate = (iso: string) => {
    if (iso === todayIso) return 'Today';
    if (iso === yesterdayIso) return 'Yesterday';
    return iso;
  };

  const confirmDelete = (id: string, label: string) => {
    confirmAction('Delete Record', `Remove "${label}" and update your balance?`, () => {
      void deleteTransaction(id);
    });
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Clean Brand Header + Profile + Hamburger Menu */}
        <AppHeader
          activeRoute="home"
          subtitle={`${activeLedger?.name ?? 'Personal'} · ${currency}`}
          showSubtitleChevron={ledgers.length > 1}
          onSubtitlePress={() => {
            if (ledgers.length > 1) setLedgerPickerOpen((v) => !v);
          }}
        />

        {ledgerPickerOpen && ledgers.length > 1 && (
          <View
            style={[
              styles.ledgerDropdown,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            {ledgers.map((l) => {
              const active = l.id === activeLedger?.id;
              return (
                <Pressable
                  key={l.id}
                  onPress={() => {
                    setActiveLedgerId(l.id);
                    setLedgerPickerOpen(false);
                  }}
                  style={[
                    styles.ledgerOption,
                    { backgroundColor: active ? theme.colors.accentSoft : 'transparent' },
                  ]}
                >
                  <Text
                    style={{
                      fontWeight: '700',
                      color: active ? theme.colors.accent : theme.colors.textPrimary,
                    }}
                  >
                    {l.name}
                  </Text>
                  <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>{l.currency}</Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {/* Responsive Hero Row: Balance Card + Interactive Spending & Cashflow Ring */}
        <FadeInView index={0}>
          <View style={[styles.heroRow, isWide && styles.heroRowWide]}>
            <View
              style={[
                styles.card,
                isWide && { flex: 4 },
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radii.card,
                  justifyContent: 'space-between',
                },
              ]}
            >
              <View style={styles.heroTop}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { color: theme.colors.textMuted }]}>
                    Your Balance
                  </Text>
                  <Text style={[styles.heroAmount, { color: theme.colors.textPrimary }]}>
                    {formatMoney(netWorth.netWorthMinor, currency)}
                  </Text>
                </View>

                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  <Pressable
                    onPress={() => router.push('/plans-modal')}
                    style={{
                      backgroundColor: '#EAF6F0',
                      borderColor: '#7CC4A8',
                      borderWidth: 1,
                      borderRadius: 999,
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#2F855A' }}>
                      ✦ {entitlement.planTier === 'free' ? 'Free · Compare Plans' : `${entitlement.planTier[0].toUpperCase()}${entitlement.planTier.slice(1)} · Plans`}
                    </Text>
                  </Pressable>
                  {forecast.upcomingItems.length > 0 && (
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.label, { color: theme.colors.textMuted }]}>
                        Safe to Spend
                      </Text>
                      <Text style={[styles.subAmount, { color: theme.colors.income }]}>
                        {formatMoney(forecast.projectedSafeToSpendMinor, currency)}
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              <RemainingBalanceBar
                currentBalanceMinor={netWorth.netWorthMinor}
                periodExpenseMinor={monthSummary.netExpenseMinor}
              />

              <View style={styles.monthMetricsRow}>
                <View style={[styles.metricPill, { backgroundColor: theme.colors.incomeSoft }]}>
                  <ArrowDownLeft size={15} color={theme.colors.income} />
                  <View>
                    <Text style={[styles.metricLabel, { color: theme.colors.textSecondary }]}>
                      Money In
                    </Text>
                    <Text style={[styles.metricValue, { color: theme.colors.income }]}>
                      {formatMoney(monthSummary.totalIncomeMinor, currency)}
                    </Text>
                  </View>
                </View>

                <View style={[styles.metricPill, { backgroundColor: theme.colors.expenseSoft }]}>
                  <ArrowUpRight size={15} color={theme.colors.expense} />
                  <View>
                    <Text style={[styles.metricLabel, { color: theme.colors.textSecondary }]}>
                      Money Out
                    </Text>
                    <Text style={[styles.metricValue, { color: theme.colors.expense }]}>
                      {formatMoney(monthSummary.netExpenseMinor, currency)}
                    </Text>
                  </View>
                </View>
              </View>

              {monthSummary.reimbursementMinor > 0 && (
                <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.reimbursement }}>
                  Includes {formatMoney(monthSummary.reimbursementMinor, currency)} paid back to you
                </Text>
              )}
            </View>

            <View style={isWide ? { flex: 6 } : undefined}>
              <HomeStatRing
                monthTransactions={monthTransactions}
                categories={categories}
                currency={currency}
                moneyInMinor={monthSummary.totalIncomeMinor}
                moneyOutMinor={monthSummary.netExpenseMinor}
                balanceMinor={netWorth.netWorthMinor}
              />
            </View>
          </View>
        </FadeInView>

        {/* Upcoming Bills (Only prominent when bills exist!) */}
        {forecast.upcomingItems.length > 0 && (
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
            <Pressable
              onPress={() => setUpcomingExpanded((v) => !v)}
              style={styles.sectionHeader}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <CalendarClock size={17} color={theme.colors.warning} />
                <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary }]}>
                  Upcoming Bills ({forecast.upcomingItems.length})
                </Text>
              </View>
              {upcomingExpanded ? (
                <ChevronUp size={18} color={theme.colors.textMuted} />
              ) : (
                <ChevronDown size={18} color={theme.colors.textMuted} />
              )}
            </Pressable>

            {upcomingExpanded && (
              <View style={{ gap: 8, marginTop: 6 }}>
                {forecast.upcomingItems.slice(0, 5).map((item) => (
                  <View
                    key={item.id}
                    style={[
                      styles.upcomingRow,
                      {
                        backgroundColor: theme.colors.surfaceMuted,
                        borderRadius: theme.radii.input,
                      },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
                        {item.note || 'Scheduled Bill'}
                      </Text>
                      <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                        Due {item.dueDateIso}
                      </Text>
                    </View>
                    <Text
                      style={{
                        fontWeight: '700',
                        color:
                          item.type === 'income'
                            ? theme.colors.income
                            : theme.colors.expense,
                      }}
                    >
                      {formatMoney(
                        item.type === 'income' ? item.amountMinor : -item.amountMinor,
                        item.currency,
                        { showSign: true }
                      )}
                    </Text>
                    {(item.source === 'planned_transaction' || item.source === 'recurring_template') && (
                      <Pressable
                        onPress={() =>
                          item.source === 'planned_transaction'
                            ? void markPlannedPosted(item.sourceId)
                            : void payRecurringBill(item.sourceId)
                        }
                        hitSlop={6}
                        style={[
                          styles.postNowBtn,
                          {
                            backgroundColor: theme.colors.accentSoft,
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            paddingHorizontal: 10,
                          },
                        ]}
                      >
                        <CheckCircle2 size={14} color={theme.colors.accent} />
                        <Text style={{ fontSize: 11, fontWeight: '700', color: theme.colors.accent }}>
                          {item.source === 'planned_transaction' ? 'Paid' : 'Pay'}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {/* Recent Activity */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary }]}>
            Recent Activity
          </Text>
          {postedTransactions.length > 0 && (
            <Pressable onPress={() => router.push('/(tabs)/analytics')}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.accent }}>
                See Summary →
              </Text>
            </Pressable>
          )}
        </View>

        {postedTransactions.length > 0 && totalPages > 1 && (
          <View
            style={[
              styles.paginationBar,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Pressable
              disabled={activityPage <= 1}
              onPress={() => setActivityPage((p) => Math.max(1, p - 1))}
              style={[styles.pageBtn, activityPage <= 1 && { opacity: 0.4 }]}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}>
                ‹ Prev
              </Text>
            </Pressable>
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textMuted }}>
              Page {activityPage} of {totalPages}
            </Text>
            <Pressable
              disabled={activityPage >= totalPages}
              onPress={() => setActivityPage((p) => Math.min(totalPages, p + 1))}
              style={[styles.pageBtn, activityPage >= totalPages && { opacity: 0.4 }]}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}>
                Next ›
              </Text>
            </Pressable>
          </View>
        )}

        {postedTransactions.length === 0 ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
                alignItems: 'center',
                paddingVertical: 26,
              },
            ]}
          >
            <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.textPrimary }}>
              No records yet
            </Text>
            <Text
              style={{
                fontSize: 13,
                color: theme.colors.textMuted,
                textAlign: 'center',
                marginTop: 4,
              }}
            >
              Tap Speak Expense or Add Record above to log your first item.
            </Text>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            {pagedTransactions.map((tx, txIndex) => {
              const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : null;

              const badgeColor =
                tx.type === 'expense'
                  ? theme.colors.expense
                  : tx.type === 'income'
                  ? theme.colors.income
                  : tx.type === 'transfer'
                  ? theme.colors.transfer
                  : theme.colors.reimbursement;

              const signedMinor =
                tx.type === 'expense'
                  ? -tx.amountMinor
                  : tx.amountMinor;

              return (
                <FadeInView key={tx.id} index={txIndex + 2}>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/transaction-modal',
                      params: { transactionId: tx.id },
                    })
                  }
                  style={[
                    styles.txCard,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.border,
                      borderRadius: theme.radii.card,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.txIcon,
                      { backgroundColor: `${cat?.color ?? badgeColor}22` },
                    ]}
                  >
                    {tx.type === 'transfer' ? (
                      <ArrowLeftRight size={18} color={theme.colors.transfer} />
                    ) : tx.type === 'reimbursement' ? (
                      <RefreshCcw size={18} color={theme.colors.reimbursement} />
                    ) : (
                      <CategoryIcon
                        name={cat?.icon ?? 'tag'}
                        size={18}
                        color={cat?.color ?? badgeColor}
                      />
                    )}
                  </View>

                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      style={{ fontSize: 15, fontWeight: '700', color: theme.colors.textPrimary }}
                      numberOfLines={1}
                    >
                      {tx.note || cat?.name || tx.type}
                    </Text>
                    <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                      {cat?.name ?? (tx.type === 'transfer' ? 'Transfer' : tx.type === 'reimbursement' ? 'Reimbursement' : 'General')} · {formatFriendlyDate(tx.dateIso)}
                    </Text>
                  </View>

                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: badgeColor }}>
                      {tx.type === 'transfer'
                        ? formatMoney(tx.amountMinor, tx.currency)
                        : formatMoney(signedMinor, tx.currency, { showSign: true })}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <Pressable
                        onPress={() =>
                          router.push({
                            pathname: '/transaction-modal',
                            params: { transactionId: tx.id },
                          })
                        }
                        hitSlop={8}
                        accessibilityLabel="Edit record"
                      >
                        <Pencil size={14} color={theme.colors.textMuted} />
                      </Pressable>
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation?.();
                          confirmDelete(tx.id, tx.note || cat?.name || tx.type);
                        }}
                        hitSlop={8}
                        accessibilityLabel="Delete record"
                      >
                        <Trash2 size={14} color={theme.colors.textMuted} />
                      </Pressable>
                    </View>
                  </View>
                </Pressable>
                </FadeInView>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 140, gap: 14 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandTitle: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  ledgerTrigger: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  profilePill: {
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 5,
    paddingRight: 12,
    paddingVertical: 4,
  },
  ledgerDropdown: { borderWidth: 1, padding: 8, gap: 4 },
  ledgerOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  heroRow: { flexDirection: 'column', gap: 14 },
  heroRowWide: { flexDirection: 'row', alignItems: 'stretch' },
  card: { borderWidth: 1, padding: 16, gap: 12 },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  label: { fontSize: 12, fontWeight: '600' },
  heroAmount: { fontSize: 32, fontWeight: '800', letterSpacing: -0.7, marginTop: 2 },
  subAmount: { fontSize: 16, fontWeight: '700', marginTop: 2 },
  monthMetricsRow: { flexDirection: 'row', gap: 10 },
  metricPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 14,
  },
  metricLabel: { fontSize: 11, fontWeight: '600' },
  metricValue: { fontSize: 14, fontWeight: '800' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  upcomingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  postNowBtn: { padding: 6, borderRadius: 999 },
  txCard: {
    borderWidth: 1,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  txIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paginationBar: {
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  pageBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
});
