import React, { useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
import { getTodayIso } from '../../src/utils/id';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { AnimatedAvatar } from '../../src/components/AnimatedAvatar';

export default function HomeScreen() {
  const { theme } = useTheme();
  const {
    ledgers,
    activeLedger,
    accounts,
    categories,
    transactions,
    recurringTemplates,
    authSession,
    avatarId,
    setActiveLedgerId,
    markPlannedPosted,
    deleteTransaction,
  } = useAppData();
  const router = useRouter();

  const [upcomingExpanded, setUpcomingExpanded] = useState(true);
  const [ledgerPickerOpen, setLedgerPickerOpen] = useState(false);

  const todayIso = getTodayIso();
  const currency = activeLedger?.currency ?? 'USD';

  const netWorth = useMemo(() => computeNetWorthSummary(accounts), [accounts]);

  const currentMonthPrefix = todayIso.slice(0, 7);
  const monthSummary = useMemo(() => {
    const inMonth = transactions.filter((tx) => tx.dateIso.startsWith(currentMonthPrefix));
    return summarizeTransactions(inMonth);
  }, [transactions, currentMonthPrefix]);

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
    () => transactions.filter((tx) => tx.status === 'posted').slice(0, 25),
    [transactions]
  );

  const confirmDelete = (id: string, label: string) => {
    Alert.alert('Delete Transaction', `Remove "${label}" and reverse its balance impact?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void deleteTransaction(id),
      },
    ]);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Header + Multi-Ledger Switcher */}
        <View style={styles.headerRow}>
          <View>
            <Text style={[styles.brandEyebrow, { color: theme.colors.textMuted }]}>
              LITESPEND
            </Text>
            <Pressable
              onPress={() => setLedgerPickerOpen((v) => !v)}
              style={styles.ledgerTrigger}
            >
              <BookOpen size={18} color={theme.colors.accent} />
              <Text style={[styles.ledgerName, { color: theme.colors.textPrimary }]}>
                {activeLedger?.name ?? 'Personal'}
              </Text>
              <ChevronDown size={16} color={theme.colors.textSecondary} />
            </Pressable>
          </View>
          <Pressable
            onPress={() => router.push(authSession ? '/(tabs)/settings' : '/auth-modal')}
            style={[
              styles.currencyPill,
              {
                backgroundColor: theme.colors.surfaceElevated,
                borderRadius: theme.radii.pill,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingLeft: 6,
                paddingRight: 12,
                paddingVertical: 4,
              },
            ]}
          >
            <AnimatedAvatar avatarId={authSession?.user.avatar_id ?? avatarId} size={28} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary }}>
              {authSession ? authSession.user.name.split(' ')[0] : 'Sign in'} · {currency}
            </Text>
          </Pressable>
        </View>

        {ledgerPickerOpen && (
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

        {/* Hero Balance & Monthly Summary Card */}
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
          <View style={styles.heroTop}>
            <View>
              <Text style={[styles.label, { color: theme.colors.textMuted }]}>
                Total Balance
              </Text>
              <Text style={[styles.heroAmount, { color: theme.colors.textPrimary }]}>
                {formatMoney(netWorth.netWorthMinor, currency)}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[styles.label, { color: theme.colors.textMuted }]}>
                Available Cash
              </Text>
              <Text style={[styles.subAmount, { color: theme.colors.income }]}>
                {formatMoney(netWorth.liquidBalanceMinor, currency)}
              </Text>
            </View>
          </View>

          <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />

          <View style={styles.monthMetricsRow}>
            <View style={[styles.metricPill, { backgroundColor: theme.colors.incomeSoft }]}>
              <ArrowDownLeft size={15} color={theme.colors.income} />
              <View>
                <Text style={[styles.metricLabel, { color: theme.colors.textSecondary }]}>
                  Income (Mo)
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
                  Net Spend (Mo)
                </Text>
                <Text style={[styles.metricValue, { color: theme.colors.expense }]}>
                  {formatMoney(monthSummary.netExpenseMinor, currency)}
                </Text>
              </View>
            </View>
          </View>

          {monthSummary.reimbursementMinor > 0 && (
            <Text style={[styles.reimburseNote, { color: theme.colors.reimbursement }]}>
              Includes {formatMoney(monthSummary.reimbursementMinor, currency)} reimbursement offset
            </Text>
          )}
        </View>

        {/* 30-Day Cash-Flow Forecast Widget */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surfaceElevated,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary }]}>
              Safe to Spend (Next 30 Days)
            </Text>
          </View>

          <Text
            style={[
              styles.forecastAmount,
              {
                color:
                  forecast.projectedSafeToSpendMinor >= 0
                    ? theme.colors.income
                    : theme.colors.danger,
              },
            ]}
          >
            {formatMoney(forecast.projectedSafeToSpendMinor, currency)}
          </Text>

          <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
            Available cash ({formatMoney(forecast.currentLiquidBalanceMinor, currency, { compact: true })}) + upcoming income ({formatMoney(forecast.plannedIncomeMinor, currency, { compact: true })}) − upcoming bills ({formatMoney(forecast.upcomingPlannedExpensesMinor, currency, { compact: true })})
          </Text>
        </View>

        {/* Collapsible Upcoming Bills Strip */}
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
            <View style={{ gap: 10, marginTop: 10 }}>
              {forecast.upcomingItems.length === 0 ? (
                <Text style={{ fontSize: 13, color: theme.colors.textMuted }}>
                  No scheduled bills in the next 30 days. Add planned or recurring bills in Budgets.
                </Text>
              ) : (
                forecast.upcomingItems.slice(0, 5).map((item) => (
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
                        {item.note || 'Scheduled Item'}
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
                    {item.source === 'planned_transaction' && (
                      <Pressable
                        onPress={() => void markPlannedPosted(item.sourceId)}
                        hitSlop={6}
                        style={[
                          styles.postNowBtn,
                          { backgroundColor: theme.colors.accentSoft, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10 },
                        ]}
                      >
                        <CheckCircle2 size={14} color={theme.colors.accent} />
                        <Text style={{ fontSize: 11, fontWeight: '700', color: theme.colors.accent }}>
                          Mark Paid
                        </Text>
                      </Pressable>
                    )}
                  </View>
                ))
              )}
            </View>
          )}
        </View>

        {/* Recent Transactions */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary }]}>
            Recent Transactions
          </Text>
          <Pressable onPress={() => router.push('/transaction-modal')}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.accent }}>
              + Add
            </Text>
          </Pressable>
        </View>

        {postedTransactions.length === 0 ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
                alignItems: 'center',
                paddingVertical: 28,
              },
            ]}
          >
            <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.textPrimary }}>
              Ready for your first record
            </Text>
            <Text
              style={{
                fontSize: 13,
                color: theme.colors.textMuted,
                textAlign: 'center',
                marginTop: 4,
                marginBottom: 12,
              }}
            >
              Speak multiple expenses at once with Voice, or tap + Add Record below.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                onPress={() => router.push('/voice-modal')}
                style={{
                  backgroundColor: theme.colors.voiceMicBg,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: theme.radii.pill,
                }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
                  Speak Expenses
                </Text>
              </Pressable>
              <Pressable
                onPress={() => router.push('/transaction-modal')}
                style={{
                  backgroundColor: theme.colors.accentSoft,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: theme.radii.pill,
                }}
              >
                <Text style={{ color: theme.colors.accent, fontWeight: '700', fontSize: 13 }}>
                  + Add Record
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            {postedTransactions.map((tx) => {
              const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : null;
              const acc = accountMap.get(tx.accountId);
              const destAcc = tx.toAccountId ? accountMap.get(tx.toAccountId) : null;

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
                  : tx.type === 'income' || tx.type === 'reimbursement'
                  ? tx.amountMinor
                  : tx.amountMinor;

              return (
                <View
                  key={tx.id}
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
                      {tx.type === 'transfer'
                        ? `${acc?.name ?? 'Account'} → ${destAcc?.name ?? 'Account'}`
                        : `${cat?.name ?? 'Uncategorized'} · ${acc?.name ?? 'Account'}`}{' '}
                      · {tx.dateIso}
                    </Text>
                    {tx.tags.length > 0 && (
                      <View style={styles.tagRow}>
                        {tx.tags.map((tag) => (
                          <View
                            key={tag}
                            style={[
                              styles.tagChip,
                              { backgroundColor: theme.colors.surfaceMuted },
                            ]}
                          >
                            <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>
                              #{tag}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>

                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: badgeColor }}>
                      {tx.type === 'transfer'
                        ? formatMoney(tx.amountMinor, tx.currency)
                        : formatMoney(signedMinor, tx.currency, { showSign: true })}
                    </Text>
                    <Pressable
                      onPress={() => confirmDelete(tx.id, tx.note || cat?.name || tx.type)}
                      hitSlop={8}
                    >
                      <Trash2 size={14} color={theme.colors.textMuted} />
                    </Pressable>
                  </View>
                </View>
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
  scroll: { padding: 16, paddingBottom: 120, gap: 14 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandEyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  ledgerTrigger: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  ledgerName: { fontSize: 22, fontWeight: '800' },
  currencyPill: { paddingHorizontal: 12, paddingVertical: 6 },
  ledgerDropdown: { borderWidth: 1, padding: 8, gap: 4 },
  ledgerOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  card: { borderWidth: 1, padding: 16, gap: 10 },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  label: { fontSize: 12, fontWeight: '600' },
  heroAmount: { fontSize: 30, fontWeight: '800', letterSpacing: -0.6, marginTop: 2 },
  subAmount: { fontSize: 18, fontWeight: '700', marginTop: 2 },
  divider: { height: 1, marginVertical: 4 },
  monthMetricsRow: { flexDirection: 'row', gap: 10 },
  metricPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 14,
  },
  metricLabel: { fontSize: 11, fontWeight: '600' },
  metricValue: { fontSize: 14, fontWeight: '800' },
  reimburseNote: { fontSize: 12, fontWeight: '600' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  forecastAmount: { fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
  forecastFormulaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  formulaChip: { fontSize: 12, fontWeight: '600' },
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
    padding: 14,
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
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  tagChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
});
