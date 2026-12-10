import React, { useMemo, useState } from 'react';
import { notify } from '../../src/utils/notify';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CalendarClock, Plus, Repeat } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { useAppData } from '../../src/state/AppDataContext';
import { evaluateBudget } from '../../src/domain/accounting/budgetEngine';
import { formatMoney, toMinorUnits } from '../../src/domain/accounting/money';
import type { BudgetPeriod, RecurrenceFrequency } from '../../src/types/domain';
import { createId, getTodayIso } from '../../src/utils/id';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { BackToHomeButton, TopNavMenu } from '../../src/components/TopNavMenu';

export default function BudgetsScreen() {
  const { theme } = useTheme();
  const {
    activeLedger,
    accounts,
    categories,
    transactions,
    budgets,
    recurringTemplates,
    saveBudget,
    saveRecurringTemplate,
  } = useAppData();

  const todayIso = getTodayIso();
  const currency = activeLedger?.currency ?? 'USD';
  const expenseCategories = useMemo(
    () => categories.filter((c) => c.kind === 'expense'),
    [categories]
  );
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  // Quick Budget Creator state
  const [showAddBudget, setShowAddBudget] = useState(false);
  const [bCatId, setBCatId] = useState(expenseCategories[0]?.id ?? 'cat_dining');
  const [bPeriod, setBPeriod] = useState<BudgetPeriod>('monthly');
  const [bLimitStr, setBLimitStr] = useState('500');
  const [bCarryover, setBCarryover] = useState(true);
  const [bCapStr, setBCapStr] = useState('150');

  // Quick Recurring Bill Creator state
  const [showAddRecurring, setShowAddRecurring] = useState(false);
  const [rNote, setRNote] = useState('');
  const [rAmountStr, setRAmountStr] = useState('');
  const [rFreq, setRFreq] = useState<RecurrenceFrequency>('monthly');
  const [rNextDate, setRNextDate] = useState(todayIso);

  const evaluatedBudgets = useMemo(
    () => budgets.map((b) => evaluateBudget(b, transactions, todayIso)),
    [budgets, transactions, todayIso]
  );

  const handleSaveBudget = async () => {
    const limitNum = Number(bLimitStr);
    if (!Number.isFinite(limitNum) || limitNum <= 0) {
      notify('Invalid Limit', 'Enter a positive budget limit.');
      return;
    }
    const capNum = bCapStr.trim() ? Number(bCapStr) : null;
    const now = Date.now();
    await saveBudget({
      id: createId('bdg'),
      ledgerId: activeLedger?.id ?? 'ledger_personal',
      categoryId: bCatId,
      period: bPeriod,
      limitMinor: toMinorUnits(limitNum, currency),
      carryoverEnabled: bCarryover,
      carryoverCapMinor:
        bCarryover && capNum !== null && capNum > 0
          ? toMinorUnits(capNum, currency)
          : null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    setShowAddBudget(false);
  };

  const handleSaveRecurring = async () => {
    const amt = Number(rAmountStr);
    if (!rNote.trim() || !Number.isFinite(amt) || amt <= 0) {
      notify('Missing Details', 'Enter a bill name and positive amount.');
      return;
    }
    if (!accounts[0]) {
      notify('No Account', 'Create an account first.');
      return;
    }
    const now = Date.now();
    await saveRecurringTemplate({
      id: createId('rec'),
      ledgerId: activeLedger?.id ?? 'ledger_personal',
      type: 'expense',
      amountMinor: toMinorUnits(amt, currency),
      currency,
      accountId: accounts[0].id,
      toAccountId: null,
      categoryId: 'cat_bills',
      note: rNote.trim(),
      tags: ['bill'],
      frequency: rFreq,
      nextDueDateIso: rNextDate,
      autoPost: false,
      isActive: true,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    setRNote('');
    setRAmountStr('');
    setShowAddRecurring(false);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <BackToHomeButton />
          <TopNavMenu activeRoute="budgets" />
        </View>
        <View style={styles.headerRow}>
          <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
            Budgets & Bills
          </Text>
          <Pressable
            onPress={() => setShowAddBudget((v) => !v)}
            style={[
              styles.addBtn,
              { backgroundColor: theme.colors.accent, borderRadius: theme.radii.pill },
            ]}
          >
            <Plus size={15} color={theme.colors.accentText} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.accentText }}>
              Budget
            </Text>
          </Pressable>
        </View>

        {showAddBudget && (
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
            <Text style={{ fontWeight: '800', color: theme.colors.textPrimary }}>
              New Category Budget (Carry-Over Ready)
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {expenseCategories.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setBCatId(c.id)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: bCatId === c.id ? theme.colors.accent : theme.colors.surface,
                      borderRadius: theme.radii.pill,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: bCatId === c.id ? theme.colors.accentText : theme.colors.textPrimary,
                    }}
                  >
                    {c.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['monthly', 'weekly'] as BudgetPeriod[]).map((p) => (
                <Pressable
                  key={p}
                  onPress={() => setBPeriod(p)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: bPeriod === p ? theme.colors.textPrimary : theme.colors.surface,
                      borderRadius: theme.radii.pill,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: bPeriod === p ? theme.colors.background : theme.colors.textPrimary,
                    }}
                  >
                    {p === 'monthly' ? 'Monthly' : 'Weekly'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <TextInput
              value={bLimitStr}
              onChangeText={setBLimitStr}
              keyboardType="decimal-pad"
              placeholder={`Limit (${currency})`}
              placeholderTextColor={theme.colors.textMuted}
              style={[
                styles.input,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  color: theme.colors.textPrimary,
                  borderRadius: theme.radii.input,
                },
              ]}
            />

            <View style={styles.switchRow}>
              <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: theme.colors.textPrimary }}>
                Roll over unused surplus (Carry-Over)
              </Text>
              <Switch value={bCarryover} onValueChange={setBCarryover} />
            </View>

            {bCarryover && (
              <TextInput
                value={bCapStr}
                onChangeText={setBCapStr}
                keyboardType="decimal-pad"
                placeholder={`Optional Carry-Over Cap (${currency})`}
                placeholderTextColor={theme.colors.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    color: theme.colors.textPrimary,
                    borderRadius: theme.radii.input,
                  },
                ]}
              />
            )}

            <Pressable
              onPress={() => void handleSaveBudget()}
              style={[
                styles.saveBtn,
                { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
              ]}
            >
              <Text style={{ fontWeight: '800', color: theme.colors.accentText }}>Save Budget</Text>
            </Pressable>
          </View>
        )}

        {/* Active Budgets List */}
        {evaluatedBudgets.length === 0 ? (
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
            <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
              No budgets configured yet
            </Text>
            <Text style={{ fontSize: 13, color: theme.colors.textMuted }}>
              Tap + Budget to track monthly or weekly spending with surplus carry-over.
            </Text>
          </View>
        ) : (
          evaluatedBudgets.map((st) => {
            const cat = categoryMap.get(st.categoryId);
            const pct = Math.min(100, Math.round(st.utilizationRatio * 100));
            const barColor = st.isOverBudget
              ? theme.colors.danger
              : pct >= 80
              ? theme.colors.warning
              : theme.colors.income;

            return (
              <View
                key={st.budgetId}
                style={[
                  styles.card,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radii.card,
                  },
                ]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View
                      style={[
                        styles.iconCircle,
                        { backgroundColor: `${cat?.color ?? '#64748B'}22` },
                      ]}
                    >
                      <CategoryIcon name={cat?.icon ?? 'tag'} size={17} color={cat?.color} />
                    </View>
                    <View>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.textPrimary }}>
                        {cat?.name ?? 'Category'}
                      </Text>
                      <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
                        {st.period.toUpperCase()} · {st.window.startDateIso} → {st.window.endDateIso}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 14, fontWeight: '800', color: barColor }}>
                    {formatMoney(st.remainingMinor, currency)} left
                  </Text>
                </View>

                <View style={[styles.track, { backgroundColor: theme.colors.surfaceMuted }]}>
                  <View style={[styles.fill, { width: `${pct}%`, backgroundColor: barColor }]} />
                </View>

                <View style={styles.rowBetween}>
                  <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                    Net Spent: {formatMoney(st.netSpentMinor, currency)} /{' '}
                    {formatMoney(st.effectiveLimitMinor, currency)}
                  </Text>
                  {st.carriedOverMinor > 0 && (
                    <Text style={{ fontSize: 11, fontWeight: '700', color: theme.colors.income }}>
                      +{formatMoney(st.carriedOverMinor, currency)} rolled over
                    </Text>
                  )}
                </View>
              </View>
            );
          })
        )}

        {/* Recurring Bills & Templates */}
        <View style={styles.headerRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Repeat size={17} color={theme.colors.accent} />
            <Text style={{ fontSize: 18, fontWeight: '800', color: theme.colors.textPrimary }}>
              Recurring Bills
            </Text>
          </View>
          <Pressable onPress={() => setShowAddRecurring((v) => !v)}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.accent }}>
              + Add Bill
            </Text>
          </Pressable>
        </View>

        {showAddRecurring && (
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
            <TextInput
              value={rNote}
              onChangeText={setRNote}
              placeholder="Bill name (e.g., Rent, Fiber Internet, Spotify)"
              placeholderTextColor={theme.colors.textMuted}
              style={[
                styles.input,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  color: theme.colors.textPrimary,
                  borderRadius: theme.radii.input,
                },
              ]}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TextInput
                value={rAmountStr}
                onChangeText={setRAmountStr}
                keyboardType="decimal-pad"
                placeholder={`Amount (${currency})`}
                placeholderTextColor={theme.colors.textMuted}
                style={[
                  styles.input,
                  {
                    flex: 1,
                    minWidth: 0,
                    flexShrink: 1,
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    color: theme.colors.textPrimary,
                    borderRadius: theme.radii.input,
                  },
                ]}
              />
              <TextInput
                value={rNextDate}
                onChangeText={setRNextDate}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={theme.colors.textMuted}
                style={[
                  styles.input,
                  {
                    flex: 1,
                    minWidth: 0,
                    flexShrink: 1,
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    color: theme.colors.textPrimary,
                    borderRadius: theme.radii.input,
                  },
                ]}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['weekly', 'monthly', 'yearly'] as RecurrenceFrequency[]).map((f) => (
                <Pressable
                  key={f}
                  onPress={() => setRFreq(f)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: rFreq === f ? theme.colors.accent : theme.colors.surface,
                      borderRadius: theme.radii.pill,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: rFreq === f ? theme.colors.accentText : theme.colors.textPrimary,
                    }}
                  >
                    {f}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable
              onPress={() => void handleSaveRecurring()}
              style={[
                styles.saveBtn,
                { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
              ]}
            >
              <Text style={{ fontWeight: '800', color: theme.colors.accentText }}>
                Save Recurring Bill
              </Text>
            </Pressable>
          </View>
        )}

        {recurringTemplates.map((tpl) => (
          <View
            key={tpl.id}
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
              },
            ]}
          >
            <CalendarClock size={18} color={theme.colors.warning} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
                {tpl.note}
              </Text>
              <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                {tpl.frequency} · Next due {tpl.nextDueDateIso}
              </Text>
            </View>
            <Text style={{ fontWeight: '800', color: theme.colors.expense }}>
              {formatMoney(tpl.amountMinor, tpl.currency)}
            </Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 120, gap: 14 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 26, fontWeight: '800' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  card: { borderWidth: 1, padding: 16, gap: 10 },
  chip: { paddingHorizontal: 14, paddingVertical: 7 },
  input: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    minWidth: 0,
    flexShrink: 1,
    maxWidth: '100%',
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  saveBtn: { paddingVertical: 12, alignItems: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
});
