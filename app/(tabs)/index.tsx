import React, { useMemo, useState } from 'react';
import {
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
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Mic,
  Plus,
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
import { AnimatedAvatar } from '../../src/components/AnimatedAvatar';
import { BrandLogo } from '../../src/components/BrandLogo';
import { FadeInView } from '../../src/components/FadeInView';
import { PressableScale } from '../../src/components/PressableScale';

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

  const [upcomingExpanded, setUpcomingExpanded] = useState(false);
  const [ledgerPickerOpen, setLedgerPickerOpen] = useState(false);

  const todayIso = getTodayIso();
  const yesterdayIso = addDaysIso(todayIso, -1);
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
        {/* Clean Brand Header + User Avatar */}
        <View style={styles.headerRow}>
          <View style={styles.brandLeft}>
            <BrandLogo size={38} />
            <View>
              <Text style={[styles.brandTitle, { color: theme.colors.textPrimary }]}>
                LiteSpend
              </Text>
              <Pressable
                onPress={() => {
                  if (ledgers.length > 1) setLedgerPickerOpen((v) => !v);
                }}
                style={styles.ledgerTrigger}
              >
                <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.textMuted }}>
                  {activeLedger?.name ?? 'Personal'} · {currency}
                </Text>
                {ledgers.length > 1 && (
                  <ChevronDown size={13} color={theme.colors.textMuted} />
                )}
              </Pressable>
            </View>
          </View>

          <Pressable
            onPress={() => router.push(authSession ? '/(tabs)/settings' : '/auth-modal')}
            style={[
              styles.profilePill,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <AnimatedAvatar avatarId={authSession?.user.avatar_id ?? avatarId} size={28} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}>
              {authSession ? authSession.user.name.split(' ')[0] : 'Sign in'}
            </Text>
          </Pressable>
        </View>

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

        {/* Calm, Easy-to-Understand Balance Card */}
        <FadeInView index={0}>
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
                Your Balance
              </Text>
              <Text style={[styles.heroAmount, { color: theme.colors.textPrimary }]}>
                {formatMoney(netWorth.netWorthMinor, currency)}
              </Text>
            </View>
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

          <View style={styles.monthMetricsRow}>
            <View style={[styles.metricPill, { backgroundColor: theme.colors.incomeSoft }]}>
              <ArrowDownLeft size={16} color={theme.colors.income} />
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
              <ArrowUpRight size={16} color={theme.colors.expense} />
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

        {/* Clear Everyday Quick-Action Row */}
        </FadeInView>
        <FadeInView index={1}>
        <View style={styles.quickRow}>
          <PressableScale
            onPress={() => router.push('/voice-modal')}
            style={[
              styles.quickBtn,
              {
                backgroundColor: theme.colors.voiceMicBg,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Mic size={19} color="#FFFFFF" />
            <View>
              <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>
                Speak Expense
              </Text>
              <Text style={{ fontSize: 11, color: 'rgba(255,255,255,0.82)' }}>
                Log multiple at once
              </Text>
            </View>
          </PressableScale>

          <PressableScale
            onPress={() => router.push('/transaction-modal')}
            style={[
              styles.quickBtn,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderWidth: 1,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Plus size={19} color={theme.colors.accent} />
            <View>
              <Text style={{ fontSize: 14, fontWeight: '800', color: theme.colors.textPrimary }}>
                Add Record
              </Text>
              <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
                With calculator
              </Text>
            </View>
          </PressableScale>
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
                    {item.source === 'planned_transaction' && (
                      <Pressable
                        onPress={() => void markPlannedPosted(item.sourceId)}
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
                          Paid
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
            {postedTransactions.map((tx, txIndex) => {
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
                  : tx.amountMinor;

              return (
                <FadeInView key={tx.id} index={txIndex + 2}>
                <View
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
                        ? `${acc?.name ?? 'Wallet'} → ${destAcc?.name ?? 'Wallet'}`
                        : `${acc?.name ?? 'Wallet'}`}{' '}
                      · {formatFriendlyDate(tx.dateIso)}
                    </Text>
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
    padding: 11,
    borderRadius: 14,
  },
  metricLabel: { fontSize: 11, fontWeight: '600' },
  metricValue: { fontSize: 14, fontWeight: '800' },
  quickRow: { flexDirection: 'row', gap: 10 },
  quickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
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
});
