import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Plus, Star } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { useAppData } from '../../src/state/AppDataContext';
import { formatMoney } from '../../src/domain/accounting/money';
import { computeCreditCardCycleSummary } from '../../src/domain/accounting/creditCardCycle';
import { getTodayIso } from '../../src/utils/id';
import type { Account, AccountType } from '../../src/types/domain';
import { CategoryIcon } from '../../src/components/CategoryIcon';

const ACCOUNT_GROUP_META: Array<{ type: AccountType; title: string }> = [
  { type: 'cash', title: 'Cash' },
  { type: 'bank', title: 'Bank & Debit' },
  { type: 'ewallet', title: 'E-Wallets' },
  { type: 'credit_card', title: 'Credit Cards (Billing Cycles)' },
  { type: 'savings_investment', title: 'Savings & Investments' },
];

export default function AccountsScreen() {
  const { theme } = useTheme();
  const { accounts, transactions, activeLedger } = useAppData();
  const router = useRouter();
  const todayIso = getTodayIso();

  const grouped = useMemo(() => {
    return ACCOUNT_GROUP_META.map((group) => ({
      ...group,
      items: accounts.filter((a) => a.type === group.type),
    })).filter((g) => g.items.length > 0);
  }, [accounts]);

  const renderCreditCardDetails = (card: Account) => {
    const summary = computeCreditCardCycleSummary(card, transactions, todayIso);
    const pct = Math.min(100, Math.round(summary.utilizationRatio * 100));
    const barColor =
      pct >= 80
        ? theme.colors.danger
        : pct >= 50
        ? theme.colors.warning
        : theme.colors.income;

    return (
      <View
        style={[
          styles.ccBox,
          { backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.input },
        ]}
      >
        <View style={styles.ccRow}>
          <Text style={[styles.ccLabel, { color: theme.colors.textSecondary }]}>
            Active Cycle: {summary.cycle.startDateIso} → {summary.cycle.endDateIso}
          </Text>
          <Text style={[styles.ccLabel, { color: theme.colors.textMuted }]}>
            Due {summary.cycle.dueDateIso}
          </Text>
        </View>

        <View style={styles.ccRow}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.textPrimary }}>
            Cycle Spend: {formatMoney(summary.cycleSpendMinor, card.currency)}
          </Text>
          <Text style={{ fontSize: 12, fontWeight: '700', color: barColor }}>
            {pct}% used
          </Text>
        </View>

        <View style={[styles.progressTrack, { backgroundColor: theme.colors.border }]}>
          <View
            style={[
              styles.progressFill,
              { width: `${pct}%`, backgroundColor: barColor },
            ]}
          />
        </View>

        <View style={styles.ccRow}>
          <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
            Available: {formatMoney(summary.availableCreditMinor, card.currency)}
          </Text>
          <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
            Limit: {formatMoney(summary.creditLimitMinor, card.currency)}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <View>
            <Text style={[styles.title, { color: theme.colors.textPrimary }]}>Wallets</Text>
            <Text style={{ fontSize: 13, color: theme.colors.textMuted }}>
              {activeLedger?.name ?? 'Personal'} · {accounts.length} wallet{accounts.length === 1 ? '' : 's'}
            </Text>
          </View>
          <Pressable
            onPress={() => router.push('/account-modal')}
            style={[
              styles.addBtn,
              { backgroundColor: theme.colors.accent, borderRadius: theme.radii.pill },
            ]}
          >
            <Plus size={16} color={theme.colors.accentText} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.accentText }}>
              Add Wallet
            </Text>
          </Pressable>
        </View>

        {grouped.length === 0 ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
                alignItems: 'center',
                paddingVertical: 32,
              },
            ]}
          >
            <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
              No accounts in this ledger yet
            </Text>
            <Text style={{ fontSize: 13, color: theme.colors.textMuted, marginTop: 4 }}>
              Add your Cash, Bank, E-Wallet, or Credit Cards to start tracking.
            </Text>
          </View>
        ) : (
          grouped.map((group) => (
            <View key={group.type} style={{ gap: 10 }}>
              <Text style={[styles.groupTitle, { color: theme.colors.textSecondary }]}>
                {group.title}
              </Text>
              {group.items.map((acc) => (
                <Pressable
                  key={acc.id}
                  onPress={() => router.push({ pathname: '/account-modal', params: { id: acc.id } })}
                  style={[
                    styles.card,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.border,
                      borderRadius: theme.radii.card,
                    },
                  ]}
                >
                  <View style={styles.accHeader}>
                    <View style={[styles.iconBox, { backgroundColor: `${acc.color}22` }]}>
                      <CategoryIcon name={acc.icon} size={20} color={acc.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={[styles.accName, { color: theme.colors.textPrimary }]}>
                          {acc.name}
                        </Text>
                        {acc.isPrimary && (
                          <Star size={13} color={theme.colors.warning} fill={theme.colors.warning} />
                        )}
                      </View>
                      <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                        {acc.currency}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text
                        style={[
                          styles.accBalance,
                          {
                            color:
                              acc.balanceMinor < 0
                                ? theme.colors.expense
                                : theme.colors.textPrimary,
                          },
                        ]}
                      >
                        {formatMoney(acc.balanceMinor, acc.currency)}
                      </Text>
                      {acc.type === 'credit_card' && (
                        <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
                          Outstanding
                        </Text>
                      )}
                    </View>
                  </View>

                  {acc.type === 'credit_card' && renderCreditCardDetails(acc)}
                </Pressable>
              ))}
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 120, gap: 16 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 26, fontWeight: '800' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  groupTitle: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
  card: { borderWidth: 1, padding: 14, gap: 12 },
  accHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accName: { fontSize: 16, fontWeight: '700' },
  accBalance: { fontSize: 17, fontWeight: '800' },
  ccBox: { padding: 12, gap: 8 },
  ccRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ccLabel: { fontSize: 11, fontWeight: '600' },
  progressTrack: { height: 7, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4 },
});
