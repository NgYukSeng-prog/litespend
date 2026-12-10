import React, { useMemo, useState } from 'react';
import { notify } from '../src/utils/notify';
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { useAppData } from '../src/state/AppDataContext';
import {
  fromMinorUnits,
  SUPPORTED_CURRENCIES,
  toMinorUnits,
} from '../src/domain/accounting/money';
import type { AccountType } from '../src/types/domain';
import { createId } from '../src/utils/id';

const TYPE_OPTIONS: Array<{ type: AccountType; label: string; icon: string; color: string }> = [
  { type: 'cash', label: 'Cash', icon: 'banknote', color: '#10B981' },
  { type: 'bank', label: 'Bank / Debit', icon: 'landmark', color: '#3B82F6' },
  { type: 'ewallet', label: 'E-Wallet', icon: 'smartphone', color: '#8B5CF6' },
  { type: 'credit_card', label: 'Credit Card', icon: 'credit-card', color: '#E07A5F' },
  { type: 'savings_investment', label: 'Savings', icon: 'piggy-bank', color: '#06B6D4' },
];

export default function AccountModal() {
  const { theme } = useTheme();
  const { accounts, activeLedger, saveAccount } = useAppData();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();

  const existing = useMemo(
    () => accounts.find((a) => a.id === params.id) ?? null,
    [accounts, params.id]
  );

  const [name, setName] = useState(existing?.name ?? '');
  const [type, setType] = useState<AccountType>(existing?.type ?? 'bank');
  const [currency, setCurrency] = useState(existing?.currency ?? activeLedger?.currency ?? 'USD');
  const [balanceStr, setBalanceStr] = useState(
    existing ? String(fromMinorUnits(existing.balanceMinor, existing.currency)) : '0'
  );
  const [statementDay, setStatementDay] = useState(String(existing?.statementDay ?? 15));
  const [dueDay, setDueDay] = useState(String(existing?.dueDay ?? 5));
  const [creditLimitStr, setCreditLimitStr] = useState(
    existing?.creditLimitMinor != null
      ? String(fromMinorUnits(existing.creditLimitMinor, existing.currency))
      : '5000'
  );
  const [isPrimary, setIsPrimary] = useState(existing?.isPrimary ?? accounts.length === 0);

  const handleSave = async () => {
    if (!name.trim()) {
      notify('Missing Name', 'Please enter an account name.');
      return;
    }
    const now = Date.now();
    const meta = TYPE_OPTIONS.find((t) => t.type === type) ?? TYPE_OPTIONS[0];
    const parsedBal = Number(balanceStr) || 0;
    const parsedLimit = Number(creditLimitStr) || 0;

    await saveAccount({
      id: existing?.id ?? createId('acc'),
      ledgerId: existing?.ledgerId ?? activeLedger?.id ?? 'ledger_personal',
      name: name.trim(),
      type,
      currency,
      balanceMinor: toMinorUnits(parsedBal, currency),
      statementDay: type === 'credit_card' ? Math.max(1, Math.min(31, Number(statementDay) || 1)) : null,
      dueDay: type === 'credit_card' ? Math.max(1, Math.min(31, Number(dueDay) || 20)) : null,
      creditLimitMinor:
        type === 'credit_card' && parsedLimit > 0 ? toMinorUnits(parsedLimit, currency) : null,
      isPrimary,
      icon: meta.icon,
      color: meta.color,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
    });
    router.back();
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
          {existing ? 'Edit Account' : 'New Account'}
        </Text>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <X size={22} color={theme.colors.textPrimary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>Account Type</Text>
        <View style={styles.chipWrap}>
          {TYPE_OPTIONS.map((opt) => {
            const active = type === opt.type;
            return (
              <Pressable
                key={opt.type}
                onPress={() => setType(opt.type)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? theme.colors.accent : theme.colors.surface,
                    borderColor: active ? theme.colors.accent : theme.colors.border,
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <Text
                  style={{
                    fontWeight: '700',
                    fontSize: 13,
                    color: active ? theme.colors.accentText : theme.colors.textPrimary,
                  }}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>Account Name</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="e.g., GrabPay E-Wallet, Sapphire Visa"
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

        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>Currency</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {Object.keys(SUPPORTED_CURRENCIES).map((code) => {
            const active = currency === code;
            return (
              <Pressable
                key={code}
                onPress={() => setCurrency(code)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? theme.colors.accent : theme.colors.surface,
                    borderColor: active ? theme.colors.accent : theme.colors.border,
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <Text
                  style={{
                    fontWeight: '700',
                    color: active ? theme.colors.accentText : theme.colors.textPrimary,
                  }}
                >
                  {code}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
          {type === 'credit_card'
            ? 'Current Balance (negative = owed, e.g. -250)'
            : 'Current Balance'}
        </Text>
        <TextInput
          value={balanceStr}
          onChangeText={setBalanceStr}
          keyboardType="numbers-and-punctuation"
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

        {type === 'credit_card' && (
          <View
            style={[
              styles.ccSection,
              {
                backgroundColor: theme.colors.surfaceElevated,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Text style={{ fontWeight: '800', color: theme.colors.textPrimary }}>
              Credit Card Billing Cycle
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
                  Statement Day (1–31)
                </Text>
                <TextInput
                  value={statementDay}
                  onChangeText={setStatementDay}
                  keyboardType="number-pad"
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
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
                  Due Day (1–31)
                </Text>
                <TextInput
                  value={dueDay}
                  onChangeText={setDueDay}
                  keyboardType="number-pad"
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
            </View>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
              Credit Limit ({currency})
            </Text>
            <TextInput
              value={creditLimitStr}
              onChangeText={setCreditLimitStr}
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

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
              Primary Account
            </Text>
            <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
              Used as the auto-selected fallback when unspoken in Voice Logger.
            </Text>
          </View>
          <Switch value={isPrimary} onValueChange={setIsPrimary} />
        </View>

        <Pressable
          onPress={() => void handleSave()}
          style={[
            styles.saveBtn,
            { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
          ]}
        >
          <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.accentText }}>
            Save Account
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
    paddingVertical: 14,
  },
  title: { fontSize: 20, fontWeight: '800' },
  scroll: { padding: 20, gap: 14, paddingBottom: 40 },
  label: { fontSize: 12, fontWeight: '700' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1 },
  input: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    minWidth: 0,
    flexShrink: 1,
    maxWidth: '100%',
  },
  ccSection: { borderWidth: 1, padding: 14, gap: 10 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  saveBtn: { paddingVertical: 15, alignItems: 'center', marginTop: 10 },
});
