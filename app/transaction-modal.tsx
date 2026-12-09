import React, { useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Calculator, Hash, X } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { useAppData } from '../src/state/AppDataContext';
import {
  convertMinorUnits,
  getCurrencyInfo,
  toMinorUnits,
} from '../src/domain/accounting/money';
import type { TransactionType } from '../src/types/domain';
import { createId, getTodayIso } from '../src/utils/id';
import { addDaysIso } from '../src/domain/accounting/creditCardCycle';
import {
  evaluateCalculatorExpression,
  QuickCalculatorKeypad,
} from '../src/components/QuickCalculatorKeypad';
import { CategoryIcon } from '../src/components/CategoryIcon';

const TX_TYPES: Array<{ type: TransactionType; label: string }> = [
  { type: 'expense', label: 'Expense' },
  { type: 'income', label: 'Income' },
  { type: 'transfer', label: 'Transfer' },
  { type: 'reimbursement', label: 'Reimburse' },
];

export default function TransactionModal() {
  const { theme } = useTheme();
  const { activeLedger, accounts, categories, addTransaction } = useAppData();
  const router = useRouter();

  const [type, setType] = useState<TransactionType>('expense');
  const [amountExpr, setAmountExpr] = useState('');
  const [showKeypad, setShowKeypad] = useState(true);
  const [accountId, setAccountId] = useState<string>(accounts[0]?.id ?? '');
  const [toAccountId, setToAccountId] = useState<string>(accounts[1]?.id ?? '');
  const [feeStr, setFeeStr] = useState('0');
  const [exchangeRateStr, setExchangeRateStr] = useState('1');
  const [categoryId, setCategoryId] = useState<string>(
    categories.find((c) => c.kind === 'expense')?.id ?? ''
  );
  // Always-visible Note/Memo field
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [dateIso, setDateIso] = useState(getTodayIso());
  const [isPlanned, setIsPlanned] = useState(false);

  const sourceAccount = useMemo(
    () => accounts.find((a) => a.id === accountId) ?? accounts[0] ?? null,
    [accounts, accountId]
  );
  const destAccount = useMemo(
    () => accounts.find((a) => a.id === toAccountId) ?? null,
    [accounts, toAccountId]
  );

  const currency = sourceAccount?.currency ?? activeLedger?.currency ?? 'USD';
  const currencyInfo = getCurrencyInfo(currency);
  const isCrossCurrency =
    type === 'transfer' &&
    sourceAccount &&
    destAccount &&
    sourceAccount.currency !== destAccount.currency;

  const visibleCategories = useMemo(() => {
    if (type === 'income') return categories.filter((c) => c.kind === 'income');
    return categories.filter((c) => c.kind === 'expense');
  }, [categories, type]);

  const handleTypeChange = (next: TransactionType) => {
    setType(next);
    if (next === 'income') {
      const firstInc = categories.find((c) => c.kind === 'income');
      if (firstInc) setCategoryId(firstInc.id);
    } else if (next === 'expense' || next === 'reimbursement') {
      const firstExp = categories.find((c) => c.kind === 'expense');
      if (firstExp) setCategoryId(firstExp.id);
    }
  };

  const addTag = () => {
    const clean = tagInput.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-');
    if (!clean) return;
    if (!tags.includes(clean)) {
      setTags((prev) => [...prev, clean]);
    }
    setTagInput('');
  };

  const handleSave = async () => {
    const evaluated = evaluateCalculatorExpression(amountExpr);
    if (evaluated === null || evaluated <= 0) {
      Alert.alert('Invalid Amount', 'Please enter a positive amount.');
      return;
    }
    if (!sourceAccount) {
      Alert.alert('No Account', 'Please create an account first.');
      return;
    }
    if (type === 'transfer' && (!destAccount || destAccount.id === sourceAccount.id)) {
      Alert.alert('Invalid Transfer', 'Select two different accounts for a transfer.');
      return;
    }

    const amountMinor = toMinorUnits(evaluated, currency);
    const feeMinor = type === 'transfer' ? toMinorUnits(Number(feeStr) || 0, currency) : 0;
    const fxRate = isCrossCurrency ? Number(exchangeRateStr) || 1 : 1;
    const toAmountMinor =
      type === 'transfer' && destAccount
        ? convertMinorUnits(amountMinor, currency, destAccount.currency, fxRate)
        : null;

    const now = Date.now();
    try {
      await addTransaction({
        id: createId('tx'),
        ledgerId: activeLedger?.id ?? 'ledger_personal',
        type,
        amountMinor,
        currency,
        accountId: sourceAccount.id,
        toAccountId: type === 'transfer' ? destAccount?.id ?? null : null,
        toAmountMinor,
        exchangeRate: fxRate,
        feeMinor,
        categoryId: type === 'transfer' ? null : categoryId || visibleCategories[0]?.id || null,
        note: note.trim(),
        tags,
        dateIso,
        status: isPlanned ? 'planned' : 'posted',
        batchId: null,
        recurringTemplateId: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      router.back();
    } catch (err) {
      Alert.alert('Could Not Save', err instanceof Error ? err.message : 'Unknown error');
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>Log Transaction</Text>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <X size={22} color={theme.colors.textPrimary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* 4-Type Double-Entry Selector */}
        <View
          style={[
            styles.segmentBar,
            { backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.pill },
          ]}
        >
          {TX_TYPES.map((item) => {
            const active = type === item.type;
            return (
              <Pressable
                key={item.type}
                onPress={() => handleTypeChange(item.type)}
                style={[
                  styles.segmentBtn,
                  {
                    backgroundColor: active ? theme.colors.accent : 'transparent',
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: active ? theme.colors.accentText : theme.colors.textSecondary,
                  }}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {type === 'reimbursement' && (
          <View style={[styles.infoBanner, { backgroundColor: theme.colors.reimbursementSoft }]}>
            <Text style={{ fontSize: 12, color: theme.colors.reimbursement, fontWeight: '600' }}>
              Reimbursements increase your account balance and offset net spending in the chosen category instead of inflating Income.
            </Text>
          </View>
        )}

        {/* Amount Display + Keypad Toggle */}
        <View
          style={[
            styles.amountBox,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, flex: 1 }}>
            <Text style={{ fontSize: 22, fontWeight: '700', color: theme.colors.textMuted }}>
              {currencyInfo.symbol}
            </Text>
            <Text
              style={{ fontSize: 32, fontWeight: '800', color: theme.colors.textPrimary }}
              numberOfLines={1}
            >
              {amountExpr || '0.00'}
            </Text>
          </View>
          <Pressable
            onPress={() => setShowKeypad((v) => !v)}
            style={[styles.keypadToggle, { backgroundColor: theme.colors.surfaceMuted }]}
          >
            <Calculator size={18} color={theme.colors.accent} />
          </Pressable>
        </View>

        {/* Always-Visible Note / Memo & Inline #Tag Chips */}
        <View style={{ gap: 8 }}>
          <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
            Note / Merchant (Always Visible)
          </Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="e.g., Team lunch at Nando's, split 3 ways"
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

          <View style={styles.tagInputRow}>
            <View
              style={[
                styles.tagInputBox,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radii.pill,
                },
              ]}
            >
              <Hash size={14} color={theme.colors.textMuted} />
              <TextInput
                value={tagInput}
                onChangeText={setTagInput}
                onSubmitEditing={addTag}
                placeholder="Add #tag (e.g. tokyo, work)"
                placeholderTextColor={theme.colors.textMuted}
                style={{ flex: 1, color: theme.colors.textPrimary, fontSize: 13 }}
              />
            </View>
            <Pressable
              onPress={addTag}
              style={[
                styles.addTagBtn,
                { backgroundColor: theme.colors.accentSoft, borderRadius: theme.radii.pill },
              ]}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.accent }}>
                + Tag
              </Text>
            </Pressable>
          </View>

          {tags.length > 0 && (
            <View style={styles.chipWrap}>
              {tags.map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setTags((prev) => prev.filter((x) => x !== t))}
                  style={[
                    styles.tagPill,
                    { backgroundColor: theme.colors.accentSoft, borderRadius: theme.radii.pill },
                  ]}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.accent }}>
                    #{t} ×
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>

        {/* Account Selection */}
        <View style={{ gap: 6 }}>
          <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
            {type === 'transfer' ? 'From Account' : type === 'expense' ? 'Paid From Account' : 'Deposit Into Account'}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {accounts.map((acc) => {
              const active = acc.id === sourceAccount?.id;
              return (
                <Pressable
                  key={acc.id}
                  onPress={() => setAccountId(acc.id)}
                  style={[
                    styles.selectChip,
                    {
                      backgroundColor: active ? theme.colors.accent : theme.colors.surface,
                      borderColor: active ? theme.colors.accent : theme.colors.border,
                      borderRadius: theme.radii.pill,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '700',
                      color: active ? theme.colors.accentText : theme.colors.textPrimary,
                    }}
                  >
                    {acc.name} ({acc.currency})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {type === 'transfer' && (
          <View style={{ gap: 10 }}>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>To Account</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {accounts
                .filter((a) => a.id !== sourceAccount?.id)
                .map((acc) => {
                  const active = acc.id === destAccount?.id;
                  return (
                    <Pressable
                      key={acc.id}
                      onPress={() => setToAccountId(acc.id)}
                      style={[
                        styles.selectChip,
                        {
                          backgroundColor: active ? theme.colors.transfer : theme.colors.surface,
                          borderColor: active ? theme.colors.transfer : theme.colors.border,
                          borderRadius: theme.radii.pill,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: '700',
                          color: active ? '#FFFFFF' : theme.colors.textPrimary,
                        }}
                      >
                        {acc.name} ({acc.currency})
                      </Text>
                    </Pressable>
                  );
                })}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
                  Transfer Fee ({currency})
                </Text>
                <TextInput
                  value={feeStr}
                  onChangeText={setFeeStr}
                  keyboardType="decimal-pad"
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
              </View>
              {isCrossCurrency && (
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
                    FX Rate (1 {sourceAccount?.currency} → {destAccount?.currency})
                  </Text>
                  <TextInput
                    value={exchangeRateStr}
                    onChangeText={setExchangeRateStr}
                    keyboardType="decimal-pad"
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
                </View>
              )}
            </View>
          </View>
        )}

        {/* Category Picker (Hidden for Transfer) */}
        {type !== 'transfer' && (
          <View style={{ gap: 6 }}>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
              {type === 'reimbursement' ? 'Category to Offset' : 'Category'}
            </Text>
            <View style={styles.chipWrap}>
              {visibleCategories.map((cat) => {
                const active = cat.id === categoryId;
                return (
                  <Pressable
                    key={cat.id}
                    onPress={() => setCategoryId(cat.id)}
                    style={[
                      styles.catChip,
                      {
                        backgroundColor: active ? `${cat.color}26` : theme.colors.surface,
                        borderColor: active ? cat.color : theme.colors.border,
                        borderRadius: theme.radii.pill,
                      },
                    ]}
                  >
                    <CategoryIcon name={cat.icon} size={14} color={cat.color} />
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: theme.colors.textPrimary,
                      }}
                    >
                      {cat.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        {/* Date Quick Selector & Planned Toggle */}
        <View style={{ gap: 8 }}>
          <Text style={[styles.label, { color: theme.colors.textSecondary }]}>Date</Text>
          <View style={styles.dateRow}>
            {[
              { label: 'Yesterday', value: addDaysIso(getTodayIso(), -1) },
              { label: 'Today', value: getTodayIso() },
              { label: 'Tomorrow', value: addDaysIso(getTodayIso(), 1) },
            ].map((d) => {
              const active = dateIso === d.value;
              return (
                <Pressable
                  key={d.label}
                  onPress={() => setDateIso(d.value)}
                  style={[
                    styles.selectChip,
                    {
                      backgroundColor: active ? theme.colors.accentSoft : theme.colors.surface,
                      borderColor: active ? theme.colors.accent : theme.colors.border,
                      borderRadius: theme.radii.pill,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: active ? theme.colors.accent : theme.colors.textPrimary,
                    }}
                  >
                    {d.label}
                  </Text>
                </Pressable>
              );
            })}
            <TextInput
              value={dateIso}
              onChangeText={setDateIso}
              placeholder="YYYY-MM-DD"
              style={[
                styles.dateInput,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  color: theme.colors.textPrimary,
                  borderRadius: theme.radii.pill,
                },
              ]}
            />
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: theme.colors.textPrimary, fontSize: 13 }}>
                Schedule as Planned Future Item
              </Text>
              <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
                Appears in Upcoming Bills & 30-Day Cash-Flow Forecast without deducting today.
              </Text>
            </View>
            <Switch value={isPlanned} onValueChange={setIsPlanned} />
          </View>
        </View>

        {/* Built-in Quick Calculator Keypad */}
        {showKeypad && (
          <QuickCalculatorKeypad
            expression={amountExpr}
            onChangeExpression={setAmountExpr}
          />
        )}

        <Pressable
          onPress={() => void handleSave()}
          style={[
            styles.saveBtn,
            { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
          ]}
        >
          <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.accentText }}>
            {isPlanned ? 'Schedule Transaction' : 'Save Transaction'}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  title: { fontSize: 20, fontWeight: '800' },
  scroll: { padding: 16, gap: 14, paddingBottom: 40 },
  segmentBar: { flexDirection: 'row', padding: 4 },
  segmentBtn: { flex: 1, paddingVertical: 9, alignItems: 'center' },
  infoBanner: { padding: 10, borderRadius: 12 },
  amountBox: {
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  keypadToggle: { padding: 10, borderRadius: 12 },
  label: { fontSize: 12, fontWeight: '700' },
  input: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15 },
  tagInputRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  tagInputBox: {
    flex: 1,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 38,
  },
  addTagBtn: { paddingHorizontal: 14, height: 38, justifyContent: 'center' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tagPill: { paddingHorizontal: 10, paddingVertical: 5 },
  selectChip: { paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1 },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
  },
  dateRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  dateInput: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7, fontSize: 12, width: 105 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  saveBtn: { paddingVertical: 15, alignItems: 'center', marginTop: 4 },
});
