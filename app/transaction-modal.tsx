import React, { useEffect, useMemo, useRef, useState } from 'react';
import { notify } from '../src/utils/notify';
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Calculator, ChevronDown, ChevronUp, Hash, X } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { useAppData } from '../src/state/AppDataContext';
import {
  convertMinorUnits,
  formatMoney,
  fromMinorUnits,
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

const TX_TYPES: Array<{ type: TransactionType; label: string; hint?: string }> = [
  { type: 'expense', label: 'Expense' },
  { type: 'income', label: 'Income' },
  { type: 'transfer', label: 'Transfer', hint: 'Move money between your own wallets without affecting spending charts.' },
  { type: 'reimbursement', label: 'Split Back', hint: 'Friend paid you back? Reduces spending in that category instead of inflating income.' },
];

export default function TransactionModal() {
  const { theme } = useTheme();
  const { activeLedger, accounts, categories, transactions, addTransaction, updateTransaction } =
    useAppData();
  const { transactionId } = useLocalSearchParams<{ transactionId?: string }>();
  const router = useRouter();
  const safeDismiss = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  const editingTx = useMemo(
    () =>
      transactionId
        ? transactions.find((t) => t.id === transactionId && t.deletedAt === null) ?? null
        : null,
    [transactionId, transactions]
  );

  const [type, setType] = useState<TransactionType>('expense');
  const [amountExpr, setAmountExpr] = useState('');
  // Calculator opens docked at the bottom like a phone keyboard
  const [showKeypad, setShowKeypad] = useState(!transactionId);
  const [showMore, setShowMore] = useState(false);

  const [accountId, setAccountId] = useState<string>(accounts[0]?.id ?? '');
  const [toAccountId, setToAccountId] = useState<string>(accounts[1]?.id ?? '');

  useEffect(() => {
    if (accounts.length > 0 && (!accountId || !accounts.some((a) => a.id === accountId))) {
      setAccountId(accounts[0].id);
    }
  }, [accounts, accountId]);
  const [feeStr, setFeeStr] = useState('0');
  const [exchangeRateStr, setExchangeRateStr] = useState('1');
  const [categoryId, setCategoryId] = useState<string>(
    categories.find((c) => c.kind === 'expense')?.id ?? ''
  );
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [dateIso, setDateIso] = useState(getTodayIso());
  const [isPlanned, setIsPlanned] = useState(false);

  const hydratedEditIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!editingTx || hydratedEditIdRef.current === editingTx.id) return;
    hydratedEditIdRef.current = editingTx.id;
    setType(editingTx.type);
    setAmountExpr(String(fromMinorUnits(editingTx.amountMinor, editingTx.currency)));
    setAccountId(editingTx.accountId);
    setToAccountId(editingTx.toAccountId ?? '');
    setFeeStr(String(fromMinorUnits(editingTx.feeMinor, editingTx.currency)));
    setExchangeRateStr(String(editingTx.exchangeRate || 1));
    setCategoryId(editingTx.categoryId ?? '');
    setNote(editingTx.note ?? '');
    setTags(editingTx.tags ?? []);
    setDateIso(editingTx.dateIso);
    setIsPlanned(editingTx.status === 'planned');
    setShowKeypad(false);
  }, [editingTx]);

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

  const evaluatedPreview = useMemo(
    () => evaluateCalculatorExpression(amountExpr),
    [amountExpr]
  );
  const hasMathOperator = /[+\-×÷]/.test(amountExpr);

  const openCalculatorKeyboard = () => {
    Keyboard.dismiss();
    setShowKeypad(true);
  };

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
      notify('Enter an Amount', 'Use the calculator keyboard below to enter an amount.');
      openCalculatorKeyboard();
      return;
    }
    if (type === 'transfer' && (!sourceAccount || !destAccount || destAccount.id === sourceAccount.id)) {
      notify('Select Destination Wallet', 'Choose two different wallets for a transfer.');
      return;
    }

    const cleanDate = dateIso.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      notify('Invalid Date', 'Enter date in YYYY-MM-DD format (e.g. 2026-12-01).');
      return;
    }

    const effectiveLedgerId = activeLedger?.id ?? 'ledger_personal';
    const effectiveAccountId = sourceAccount?.id ?? '';
    const amountMinor = toMinorUnits(evaluated, currency);
    const feeMinor = type === 'transfer' ? toMinorUnits(Number(feeStr) || 0, currency) : 0;
    const fxRate = isCrossCurrency ? Number(exchangeRateStr) || 1 : 1;
    const toAmountMinor =
      type === 'transfer' && destAccount
        ? convertMinorUnits(amountMinor, currency, destAccount.currency, fxRate)
        : null;
    const resolvedCategoryId =
      type === 'transfer' ? null : categoryId || visibleCategories[0]?.id || null;

    const now = Date.now();
    try {
      if (editingTx) {
        await updateTransaction(editingTx.id, {
          type,
          amountMinor,
          accountId: effectiveAccountId || editingTx.accountId,
          toAccountId: type === 'transfer' ? destAccount?.id ?? null : null,
          toAmountMinor,
          exchangeRate: fxRate,
          feeMinor,
          categoryId: resolvedCategoryId,
          note: note.trim(),
          tags,
          dateIso: cleanDate,
          status: isPlanned ? 'planned' : 'posted',
        });
      } else {
        await addTransaction({
          id: createId('tx'),
          ledgerId: effectiveLedgerId,
          type,
          amountMinor,
          currency,
          accountId: effectiveAccountId,
          toAccountId: type === 'transfer' ? destAccount?.id ?? null : null,
          toAmountMinor,
          exchangeRate: fxRate,
          feeMinor,
          categoryId: resolvedCategoryId,
          note: note.trim(),
          tags,
          dateIso: cleanDate,
          status: isPlanned ? 'planned' : 'posted',
          batchId: null,
          recurringTemplateId: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
      }
      safeDismiss();
    } catch (err) {
      notify('Could Not Save', err instanceof Error ? err.message : 'Unknown error');
    }
  };

  const activeTypeMeta = TX_TYPES.find((t) => t.type === type);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top', 'bottom']}>
      {/* Top Bar */}
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
          {editingTx ? 'Edit Record' : 'Add Record'}
        </Text>
        <Pressable onPress={safeDismiss} hitSlop={10}>
          <X size={22} color={theme.colors.textPrimary} />
        </Pressable>
      </View>

      {/* Scrollable Form Body */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Simple Type Tabs */}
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

        {activeTypeMeta?.hint && (
          <View style={[styles.infoBanner, { backgroundColor: theme.colors.surfaceElevated }]}>
            <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
              {activeTypeMeta.hint}
            </Text>
          </View>
        )}

        {/* 2. Hero Amount Display (Tapping opens/focuses fixed bottom calculator keyboard) */}
        <Pressable
          onPress={openCalculatorKeyboard}
          style={[
            styles.amountBox,
            {
              backgroundColor: theme.colors.surface,
              borderColor: showKeypad ? theme.colors.accent : theme.colors.border,
              borderWidth: showKeypad ? 1.8 : 1,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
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
            {hasMathOperator && evaluatedPreview !== null && (
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.accent, marginTop: 2 }}>
                = {formatMoney(toMinorUnits(evaluatedPreview, currency), currency)}
              </Text>
            )}
          </View>

          <Pressable
            onPress={() => {
              if (showKeypad) {
                setShowKeypad(false);
              } else {
                openCalculatorKeyboard();
              }
            }}
            style={[
              styles.keypadToggle,
              {
                backgroundColor: showKeypad
                  ? theme.colors.accent
                  : theme.colors.surfaceMuted,
              },
            ]}
          >
            <Calculator
              size={18}
              color={showKeypad ? theme.colors.accentText : theme.colors.accent}
            />
          </Pressable>
        </Pressable>

        {/* 3. Always-Visible Note / Description */}
        <TextInput
          value={note}
          onChangeText={setNote}
          onFocus={() => setShowKeypad(false)}
          placeholder="What was this for? (e.g. Coffee, Lunch, Grab ride)"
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

        {/* 4. Category Picker (Horizontal clean pills) */}
        {type !== 'transfer' && (
          <View style={{ gap: 8 }}>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
              {type === 'reimbursement' ? 'Category Being Split Back' : 'Category'}
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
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
                        fontSize: 13,
                        fontWeight: '700',
                        color: theme.colors.textPrimary,
                      }}
                    >
                      {cat.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* 5. Wallet / Account Picker (only shown for transfers; regular records use primary wallet silently) */}
        {type === 'transfer' && (
          <View style={{ gap: 8 }}>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
              From Wallet
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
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
                      {acc.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {type === 'transfer' && (
          <View style={{ gap: 8 }}>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>To Wallet</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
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
                        {acc.name}
                      </Text>
                    </Pressable>
                  );
                })}
            </ScrollView>
          </View>
        )}

        {/* 6. Simple Date Quick Chips + Direct Date Input + Collapsible "More Options" */}
        <View style={styles.dateRow}>
          {[
            { label: 'Today', value: getTodayIso() },
            { label: 'Yesterday', value: addDaysIso(getTodayIso(), -1) },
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

          <Pressable
            onPress={() => {
              setShowKeypad(false);
              setShowMore((v) => !v);
            }}
            style={[
              styles.moreToggle,
              {
                backgroundColor: theme.colors.surfaceMuted,
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary }}>
              More options
            </Text>
            {showMore ? (
              <ChevronUp size={14} color={theme.colors.textSecondary} />
            ) : (
              <ChevronDown size={14} color={theme.colors.textSecondary} />
            )}
          </Pressable>
        </View>

        <View style={{ gap: 4 }}>
          <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
            Date (YYYY-MM-DD)
          </Text>
          <TextInput
            value={dateIso}
            onChangeText={setDateIso}
            onFocus={() => setShowKeypad(false)}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={theme.colors.textMuted}
            maxLength={10}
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

        {showMore && (
          <View
            style={[
              styles.moreCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
              Custom Date (YYYY-MM-DD)
            </Text>
            <TextInput
              value={dateIso}
              onChangeText={setDateIso}
              onFocus={() => setShowKeypad(false)}
              placeholder="YYYY-MM-DD"
              style={[
                styles.input,
                {
                  backgroundColor: theme.colors.surfaceMuted,
                  borderColor: theme.colors.border,
                  color: theme.colors.textPrimary,
                  borderRadius: theme.radii.input,
                },
              ]}
            />

            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>#Tags</Text>
            <View style={styles.tagInputRow}>
              <View
                style={[
                  styles.tagInputBox,
                  {
                    backgroundColor: theme.colors.surfaceMuted,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <Hash size={14} color={theme.colors.textMuted} />
                <TextInput
                  value={tagInput}
                  onChangeText={setTagInput}
                  onFocus={() => setShowKeypad(false)}
                  onSubmitEditing={addTag}
                  placeholder="e.g. work, travel"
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
                  Add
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

            {type === 'transfer' && (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
                    Transfer Fee ({currency})
                  </Text>
                  <TextInput
                    value={feeStr}
                    onChangeText={setFeeStr}
                    onFocus={() => setShowKeypad(false)}
                    keyboardType="decimal-pad"
                    style={[
                      styles.input,
                      {
                        backgroundColor: theme.colors.surfaceMuted,
                        borderColor: theme.colors.border,
                        color: theme.colors.textPrimary,
                        borderRadius: theme.radii.input,
                      },
                    ]}
                  />
                </View>
                {isCrossCurrency && (
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
                      FX Rate
                    </Text>
                    <TextInput
                      value={exchangeRateStr}
                      onChangeText={setExchangeRateStr}
                      onFocus={() => setShowKeypad(false)}
                      keyboardType="decimal-pad"
                      style={[
                        styles.input,
                        {
                          backgroundColor: theme.colors.surfaceMuted,
                          borderColor: theme.colors.border,
                          color: theme.colors.textPrimary,
                          borderRadius: theme.radii.input,
                        },
                      ]}
                    />
                  </View>
                )}
              </View>
            )}

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: theme.colors.textPrimary, fontSize: 13 }}>
                  Schedule for Later (Planned Bill)
                </Text>
                <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
                  Counts toward your 30-day Safe-to-Spend forecast without deducting today.
                </Text>
              </View>
              <Switch value={isPlanned} onValueChange={setIsPlanned} />
            </View>
          </View>
        )}
      </ScrollView>

      {/* Fixed Bottom Action + Phone-Style Docked Calculator Keyboard */}
      <View
        style={[
          styles.bottomDock,
          {
            backgroundColor: theme.colors.background,
            borderTopColor: theme.colors.border,
          },
        ]}
      >
        <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
          <Pressable
            onPress={() => void handleSave()}
            style={[
              styles.saveBtn,
              { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
            ]}
          >
            <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.accentText }}>
              {editingTx
                ? 'Save Changes'
                : isPlanned
                ? 'Schedule Bill'
                : `Save ${activeTypeMeta?.label ?? 'Record'}`}
            </Text>
          </Pressable>
        </View>

        {showKeypad && (
          <QuickCalculatorKeypad
            expression={amountExpr}
            onChangeExpression={setAmountExpr}
            onDone={() => setShowKeypad(false)}
          />
        )}
      </View>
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
    paddingVertical: 10,
  },
  title: { fontSize: 20, fontWeight: '800' },
  scroll: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 20, gap: 12 },
  segmentBar: { flexDirection: 'row', padding: 4 },
  segmentBtn: { flex: 1, paddingVertical: 8, alignItems: 'center' },
  infoBanner: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  amountBox: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  keypadToggle: { padding: 10, borderRadius: 12 },
  label: { fontSize: 12, fontWeight: '700' },
  input: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 16,
    minWidth: 0,
    flexShrink: 1,
    maxWidth: '100%',
  },
  selectChip: { paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1 },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderWidth: 1,
  },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  moreToggle: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  moreCard: { borderWidth: 1, padding: 14, gap: 10 },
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
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bottomDock: { borderTopWidth: 1 },
  saveBtn: { paddingVertical: 14, alignItems: 'center' },
});
