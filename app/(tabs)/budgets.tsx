import React, { useMemo, useState } from 'react';
import { confirmAction, notify } from '../../src/utils/notify';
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
import { CalendarClock, CheckCircle2, Pause, Pencil, Play, Plus, Repeat, Trash2 } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { useAppData } from '../../src/state/AppDataContext';
import { evaluateBudget } from '../../src/domain/accounting/budgetEngine';
import { formatMoney, fromMinorUnits, toMinorUnits } from '../../src/domain/accounting/money';
import type { BudgetPeriod, RecurrenceFrequency, RecurringTemplate } from '../../src/types/domain';
import { createId, getTodayIso } from '../../src/utils/id';
import { CategoryIcon } from '../../src/components/CategoryIcon';
import { AppHeader } from '../../src/components/TopNavMenu';

const INSTALLMENT_PRESETS: Array<{ label: string; note: string; categoryId: string }> = [
  { label: 'Mortgage', note: 'Mortgage Installment', categoryId: 'cat_housing' },
  { label: 'Car Loan', note: 'Car Installment', categoryId: 'cat_transport' },
  { label: 'Rent', note: 'Monthly Rent', categoryId: 'cat_housing' },
  { label: 'Utilities', note: 'Electricity & Water', categoryId: 'cat_bills' },
  { label: 'Insurance', note: 'Insurance Premium', categoryId: 'cat_health' },
  { label: 'Subscription', note: 'Monthly Subscription', categoryId: 'cat_subscriptions' },
];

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
    payRecurringBill,
    deleteRecurringTemplate,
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

  // Quick Scheduled Regular Billing Creator / Editor state
  const [showAddRecurring, setShowAddRecurring] = useState(false);
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [rNote, setRNote] = useState('');
  const [rAmountStr, setRAmountStr] = useState('');
  const [rCategoryId, setRCategoryId] = useState('cat_housing');
  const [rFreq, setRFreq] = useState<RecurrenceFrequency>('monthly');
  const [rNextDate, setRNextDate] = useState(todayIso);
  const [rAutoPost, setRAutoPost] = useState(true);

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

  const resetRecurringForm = () => {
    setEditingTplId(null);
    setRNote('');
    setRAmountStr('');
    setRCategoryId('cat_housing');
    setRFreq('monthly');
    setRNextDate(todayIso);
    setRAutoPost(true);
  };

  const openEditRecurring = (tpl: RecurringTemplate) => {
    setEditingTplId(tpl.id);
    setRNote(tpl.note);
    setRAmountStr(String(fromMinorUnits(tpl.amountMinor, tpl.currency)));
    setRCategoryId(tpl.categoryId ?? 'cat_bills');
    setRFreq(tpl.frequency);
    setRNextDate(tpl.nextDueDateIso);
    setRAutoPost(tpl.autoPost);
    setShowAddRecurring(true);
  };

  const handleSaveRecurring = async () => {
    const amt = Number(rAmountStr);
    if (!rNote.trim() || !Number.isFinite(amt) || amt <= 0) {
      notify('Missing Details', 'Enter a bill name and positive amount.');
      return;
    }
    const cleanDate = rNextDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      notify('Invalid Date', 'Enter next due date in YYYY-MM-DD format.');
      return;
    }
    const now = Date.now();
    const existing = editingTplId
      ? recurringTemplates.find((r) => r.id === editingTplId)
      : undefined;

    await saveRecurringTemplate({
      id: existing?.id ?? createId('rec'),
      ledgerId: existing?.ledgerId ?? activeLedger?.id ?? 'ledger_personal',
      type: existing?.type ?? 'expense',
      amountMinor: toMinorUnits(amt, currency),
      currency: existing?.currency ?? currency,
      accountId: existing?.accountId ?? accounts[0]?.id ?? '',
      toAccountId: null,
      categoryId: rCategoryId,
      note: rNote.trim(),
      tags: existing?.tags ?? ['bill', 'scheduled'],
      frequency: rFreq,
      nextDueDateIso: cleanDate,
      autoPost: rAutoPost,
      isActive: existing?.isActive ?? true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
    });
    resetRecurringForm();
    setShowAddRecurring(false);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <AppHeader activeRoute="budgets" />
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

        {/* Scheduled Regular Billing (Installments, Mortgage, Car Loan, Bills) */}
        <View style={styles.headerRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <Repeat size={17} color={theme.colors.accent} />
            <View>
              <Text style={{ fontSize: 18, fontWeight: '800', color: theme.colors.textPrimary }}>
                Scheduled Regular Billing
              </Text>
              <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
                Mortgage, car loan, rent & monthly installments
              </Text>
            </View>
          </View>
          <Pressable
            onPress={() => {
              if (showAddRecurring) {
                resetRecurringForm();
                setShowAddRecurring(false);
              } else {
                resetRecurringForm();
                setShowAddRecurring(true);
              }
            }}
            style={[
              styles.addBtn,
              { backgroundColor: theme.colors.accentSoft, borderRadius: theme.radii.pill },
            ]}
          >
            <Plus size={14} color={theme.colors.accent} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.accent }}>
              {showAddRecurring ? 'Close' : 'Schedule'}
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
            <Text style={{ fontWeight: '800', color: theme.colors.textPrimary }}>
              {editingTplId ? 'Edit Scheduled Billing' : 'New Scheduled Billing'}
            </Text>

            {!editingTplId && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {INSTALLMENT_PRESETS.map((p) => (
                  <Pressable
                    key={p.label}
                    onPress={() => {
                      setRNote(p.note);
                      setRCategoryId(p.categoryId);
                    }}
                    style={[
                      styles.miniChip,
                      {
                        backgroundColor: theme.colors.surface,
                        borderColor: theme.colors.border,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: theme.colors.textPrimary }}>
                      {p.label}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}

            <TextInput
              value={rNote}
              onChangeText={setRNote}
              placeholder="Name (e.g., Mortgage, Car Loan, Rent, WiFi)"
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
                maxLength={10}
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

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {expenseCategories.map((c) => {
                const active = rCategoryId === c.id;
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => setRCategoryId(c.id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? `${c.color}26` : theme.colors.surface,
                        borderColor: active ? c.color : theme.colors.border,
                        borderWidth: 1,
                        borderRadius: theme.radii.pill,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}>
                      {c.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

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
                    {f[0].toUpperCase() + f.slice(1)}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.textPrimary }}>
                  Auto-deduct on due date
                </Text>
                <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
                  Automatically posts an expense & advances to next cycle when due.
                </Text>
              </View>
              <Switch value={rAutoPost} onValueChange={setRAutoPost} />
            </View>

            <Pressable
              onPress={() => void handleSaveRecurring()}
              style={[
                styles.saveBtn,
                { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
              ]}
            >
              <Text style={{ fontWeight: '800', color: theme.colors.accentText }}>
                {editingTplId ? 'Save Changes' : 'Save Scheduled Bill'}
              </Text>
            </Pressable>
          </View>
        )}

        {recurringTemplates.length === 0 ? (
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
              No scheduled regular bills yet
            </Text>
            <Text style={{ fontSize: 13, color: theme.colors.textMuted }}>
              Add your mortgage, car installment, rent, or subscriptions to auto-track every billing cycle.
            </Text>
          </View>
        ) : (
          recurringTemplates.map((tpl) => {
            const cat = tpl.categoryId ? categoryMap.get(tpl.categoryId) : null;
            return (
              <View
                key={tpl.id}
                style={[
                  styles.card,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radii.card,
                    opacity: tpl.isActive ? 1 : 0.65,
                  },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View
                    style={[
                      styles.iconCircle,
                      { backgroundColor: `${cat?.color ?? theme.colors.warning}22` },
                    ]}
                  >
                    <CategoryIcon
                      name={cat?.icon ?? 'repeat'}
                      size={17}
                      color={cat?.color ?? theme.colors.warning}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '800', fontSize: 15, color: theme.colors.textPrimary }}>
                      {tpl.note}
                    </Text>
                    <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                      {tpl.frequency[0].toUpperCase() + tpl.frequency.slice(1)} · Due {tpl.nextDueDateIso}
                      {tpl.autoPost ? ' · Auto-pay' : ' · Manual'}
                      {!tpl.isActive ? ' · Paused' : ''}
                    </Text>
                  </View>
                  <Text style={{ fontWeight: '800', fontSize: 15, color: theme.colors.expense }}>
                    {formatMoney(tpl.amountMinor, tpl.currency)}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Pressable
                    onPress={() => void payRecurringBill(tpl.id)}
                    style={[
                      styles.miniActionBtn,
                      { backgroundColor: theme.colors.accentSoft },
                    ]}
                  >
                    <CheckCircle2 size={13} color={theme.colors.accent} />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.accent }}>
                      Pay Now
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      void saveRecurringTemplate({
                        ...tpl,
                        isActive: !tpl.isActive,
                        updatedAt: Date.now(),
                      })
                    }
                    style={[
                      styles.miniActionBtn,
                      { backgroundColor: theme.colors.surfaceMuted },
                    ]}
                  >
                    {tpl.isActive ? (
                      <Pause size={13} color={theme.colors.textSecondary} />
                    ) : (
                      <Play size={13} color={theme.colors.income} />
                    )}
                    <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary }}>
                      {tpl.isActive ? 'Pause' : 'Resume'}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => openEditRecurring(tpl)}
                    style={[
                      styles.miniActionBtn,
                      { backgroundColor: theme.colors.surfaceMuted },
                    ]}
                  >
                    <Pencil size={13} color={theme.colors.textSecondary} />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary }}>
                      Edit
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      confirmAction(
                        'Delete Scheduled Bill',
                        `Stop and remove "${tpl.note}"?`,
                        () => {
                          void deleteRecurringTemplate(tpl.id);
                        }
                      )
                    }
                    style={[
                      styles.miniActionBtn,
                      { backgroundColor: theme.colors.dangerSoft },
                    ]}
                  >
                    <Trash2 size={13} color={theme.colors.danger} />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.danger }}>
                      Delete
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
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
  miniChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  miniActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  input: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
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
