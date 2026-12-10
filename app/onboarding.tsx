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
import { useRouter } from 'expo-router';
import * as Localization from 'expo-localization';
import { Check, ChevronRight, Moon, Sun } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { useAppData } from '../src/state/AppDataContext';
import { SUPPORTED_CURRENCIES, toMinorUnits } from '../src/domain/accounting/money';
import type { AccountType, AvatarId, ThemePreset } from '../src/types/domain';
import { CategoryIcon } from '../src/components/CategoryIcon';
import { AvatarPicker } from '../src/components/AvatarPicker';
import { BrandLogo } from '../src/components/BrandLogo';

interface StarterAccountDraft {
  key: string;
  name: string;
  type: AccountType;
  enabled: boolean;
  balanceStr: string;
  statementDay: number | null;
  dueDay: number | null;
  creditLimitStr: string;
  icon: string;
  color: string;
}

const DEFAULT_STARTERS: StarterAccountDraft[] = [
  {
    key: 'cash',
    name: 'Cash Wallet',
    type: 'cash',
    enabled: true,
    balanceStr: '150',
    statementDay: null,
    dueDay: null,
    creditLimitStr: '',
    icon: 'banknote',
    color: '#10B981',
  },
  {
    key: 'bank',
    name: 'Main Bank',
    type: 'bank',
    enabled: true,
    balanceStr: '2500',
    statementDay: null,
    dueDay: null,
    creditLimitStr: '',
    icon: 'landmark',
    color: '#3B82F6',
  },
  {
    key: 'ewallet',
    name: 'E-Wallet',
    type: 'ewallet',
    enabled: true,
    balanceStr: '200',
    statementDay: null,
    dueDay: null,
    creditLimitStr: '',
    icon: 'smartphone',
    color: '#8B5CF6',
  },
  {
    key: 'credit_card',
    name: 'Primary Credit Card',
    type: 'credit_card',
    enabled: true,
    balanceStr: '0',
    statementDay: 15,
    dueDay: 5,
    creditLimitStr: '5000',
    icon: 'credit-card',
    color: '#E07A5F',
  },
];

export default function OnboardingScreen() {
  const { theme, preset, mode, setPreset, setMode } = useTheme();
  const { completeOnboarding, avatarId, updateAvatar } = useAppData();
  const router = useRouter();
  const [selectedAvatar, setSelectedAvatar] = useState<AvatarId>(avatarId);

  const detectedCurrency = useMemo(() => {
    const locales = Localization.getLocales();
    const code = locales[0]?.currencyCode?.toUpperCase();
    return code && SUPPORTED_CURRENCIES[code] ? code : 'USD';
  }, []);

  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [currency, setCurrency] = useState<string>(detectedCurrency);
  const [starters, setStarters] = useState<StarterAccountDraft[]>(DEFAULT_STARTERS);
  const [saving, setSaving] = useState(false);

  const popularCurrencies = ['USD', 'MYR', 'SGD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD'];

  const handleFinish = async (useDefaults = false) => {
    setSaving(true);
    try {
      await updateAvatar(selectedAvatar);
      const selected = (useDefaults ? DEFAULT_STARTERS : starters).filter((s) => s.enabled);
      const finalList = selected.length > 0 ? selected : [DEFAULT_STARTERS[0]];

      await completeOnboarding({
        currency,
        starterAccounts: finalList.map((acc) => {
          const balMajor = Number(acc.balanceStr) || 0;
          const signedMinor =
            acc.type === 'credit_card' && balMajor > 0
              ? -toMinorUnits(balMajor, currency)
              : toMinorUnits(balMajor, currency);
          const limitMajor = Number(acc.creditLimitStr) || 0;
          return {
            name: acc.name.trim() || 'Account',
            type: acc.type,
            balanceMinor: signedMinor,
            statementDay: acc.statementDay,
            dueDay: acc.dueDay,
            creditLimitMinor:
              acc.type === 'credit_card' && limitMajor > 0
                ? toMinorUnits(limitMajor, currency)
                : null,
            icon: acc.icon,
            color: acc.color,
          };
        }),
      });
      router.replace('/(tabs)');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]}>
      {/* Top Bar */}
      <View style={styles.topRow}>
        <View style={styles.dots}>
          {[0, 1, 2].map((idx) => (
            <View
              key={idx}
              style={[
                styles.dot,
                {
                  width: step === idx ? 24 : 8,
                  backgroundColor:
                    step === idx ? theme.colors.accent : theme.colors.border,
                },
              ]}
            />
          ))}
        </View>
        <Pressable onPress={() => void handleFinish(true)} disabled={saving}>
          <Text style={[styles.skipText, { color: theme.colors.textMuted }]}>Skip</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {step === 0 && (
          <View style={styles.stepBox}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <BrandLogo size={60} />
              <View>
                <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.accent }}>
                  LiteSpend by LiteWork Group
                </Text>
                <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                  Simple · Ad-free · Voice-ready
                </Text>
              </View>
            </View>
            <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
              Money tracking, made simple.
            </Text>
            <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
              Choose your main currency to get started.
            </Text>

            <View style={styles.currencyGrid}>
              {popularCurrencies.map((code) => {
                const info = SUPPORTED_CURRENCIES[code];
                const active = currency === code;
                return (
                  <Pressable
                    key={code}
                    onPress={() => setCurrency(code)}
                    style={[
                      styles.currencyChip,
                      {
                        backgroundColor: active ? theme.colors.accent : theme.colors.surface,
                        borderColor: active ? theme.colors.accent : theme.colors.border,
                        borderRadius: theme.radii.card,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.currencySymbol,
                        { color: active ? theme.colors.accentText : theme.colors.textPrimary },
                      ]}
                    >
                      {info.symbol}
                    </Text>
                    <Text
                      style={[
                        styles.currencyCode,
                        { color: active ? theme.colors.accentText : theme.colors.textSecondary },
                      ]}
                    >
                      {code}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        {step === 1 && (
          <View style={styles.stepBox}>
            <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
              Your wallets
            </Text>
            <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
              Pick which wallets you want to track. You can adjust balances anytime.
            </Text>

            <View style={{ gap: 12 }}>
              {starters.map((item, idx) => (
                <View
                  key={item.key}
                  style={[
                    styles.accountCard,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: item.enabled ? theme.colors.accent : theme.colors.border,
                      borderRadius: theme.radii.card,
                    },
                  ]}
                >
                  <Pressable
                    onPress={() =>
                      setStarters((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, enabled: !s.enabled } : s))
                      )
                    }
                    style={styles.accountHeader}
                  >
                    <View style={[styles.iconCircle, { backgroundColor: `${item.color}22` }]}>
                      <CategoryIcon name={item.icon} size={18} color={item.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.accountName, { color: theme.colors.textPrimary }]}>
                        {item.name}
                      </Text>
                      <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                        {item.type === 'credit_card'
                          ? `Statement closes day ${item.statementDay} · Due day ${item.dueDay}`
                          : item.type.replace('_', ' ')}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.checkbox,
                        {
                          backgroundColor: item.enabled ? theme.colors.accent : 'transparent',
                          borderColor: item.enabled ? theme.colors.accent : theme.colors.border,
                        },
                      ]}
                    >
                      {item.enabled && <Check size={14} color={theme.colors.accentText} />}
                    </View>
                  </Pressable>

                  {item.enabled && (
                    <View style={styles.inputRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.inputLabel, { color: theme.colors.textMuted }]}>
                          {item.type === 'credit_card' ? `Current Owed (${currency})` : `Starting Balance (${currency})`}
                        </Text>
                        <TextInput
                          value={item.balanceStr}
                          onChangeText={(val) =>
                            setStarters((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, balanceStr: val } : s))
                            )
                          }
                          keyboardType="decimal-pad"
                          style={[
                            styles.input,
                            {
                              backgroundColor: theme.colors.surfaceMuted,
                              color: theme.colors.textPrimary,
                              borderRadius: theme.radii.input,
                            },
                          ]}
                        />
                      </View>
                      {item.type === 'credit_card' && (
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.inputLabel, { color: theme.colors.textMuted }]}>
                            Credit Limit ({currency})
                          </Text>
                          <TextInput
                            value={item.creditLimitStr}
                            onChangeText={(val) =>
                              setStarters((prev) =>
                                prev.map((s, i) => (i === idx ? { ...s, creditLimitStr: val } : s))
                              )
                            }
                            keyboardType="decimal-pad"
                            style={[
                              styles.input,
                              {
                                backgroundColor: theme.colors.surfaceMuted,
                                color: theme.colors.textPrimary,
                                borderRadius: theme.radii.input,
                              },
                            ]}
                          />
                        </View>
                      )}
                    </View>
                  )}
                </View>
              ))}
            </View>
          </View>
        )}

        {step === 2 && (
          <View style={styles.stepBox}>
            <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
              Choose your vibe & mascot
            </Text>
            <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
              Pick Soft Pastel (Orange), Crisp Minimal (Grey), or Blush Pink—zero ads in both Free and Pro.
            </Text>

            <View style={{ gap: 12 }}>
              {(
                [
                  {
                    id: 'pastel' as ThemePreset,
                    title: 'Soft Pastel (Warm Orange)',
                    desc: 'Warm cream surfaces, pill-rounded cards, calm friendly palette.',
                    swatches: ['#FFF9F4', '#E07A5F', '#2B8A6E', '#6C63FF'],
                  },
                  {
                    id: 'minimal' as ThemePreset,
                    title: 'Crisp Minimal (Sleek Grey)',
                    desc: 'Clean fintech hierarchy, sharp edges, high-contrast neutral tones.',
                    swatches: ['#F8FAFC', '#0F172A', '#059669', '#2563EB'],
                  },
                  {
                    id: 'pink' as ThemePreset,
                    title: 'Blush Pink (Sakura)',
                    desc: 'Soft rose surfaces, playful pink accents, crisp readability.',
                    swatches: ['#FFF5F8', '#EC4899', '#9333EA', '#059669'],
                  },
                ] as const
              ).map((option) => {
                const active = preset === option.id;
                return (
                  <Pressable
                    key={option.id}
                    onPress={() => setPreset(option.id)}
                    style={[
                      styles.themeCard,
                      {
                        backgroundColor: theme.colors.surface,
                        borderColor: active ? theme.colors.accent : theme.colors.border,
                        borderRadius: theme.radii.card,
                      },
                    ]}
                  >
                    <View style={styles.themeCardTop}>
                      <Text style={[styles.accountName, { color: theme.colors.textPrimary }]}>
                        {option.title}
                      </Text>
                      {active && <Check size={18} color={theme.colors.accent} />}
                    </View>
                    <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 4 }}>
                      {option.desc}
                    </Text>
                    <View style={styles.swatchRow}>
                      {option.swatches.map((hex) => (
                        <View
                          key={hex}
                          style={[
                            styles.swatch,
                            { backgroundColor: hex, borderColor: theme.colors.border },
                          ]}
                        />
                      ))}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.modeRow}>
              <Pressable
                onPress={() => setMode('light')}
                style={[
                  styles.modeBtn,
                  {
                    backgroundColor: mode === 'light' ? theme.colors.accent : theme.colors.surface,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radii.button,
                  },
                ]}
              >
                <Sun size={16} color={mode === 'light' ? theme.colors.accentText : theme.colors.textPrimary} />
                <Text
                  style={{
                    fontWeight: '600',
                    color: mode === 'light' ? theme.colors.accentText : theme.colors.textPrimary,
                  }}
                >
                  Light Mode
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setMode('dark')}
                style={[
                  styles.modeBtn,
                  {
                    backgroundColor: mode === 'dark' ? theme.colors.accent : theme.colors.surface,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radii.button,
                  },
                ]}
              >
                <Moon size={16} color={mode === 'dark' ? theme.colors.accentText : theme.colors.textPrimary} />
                <Text
                  style={{
                    fontWeight: '600',
                    color: mode === 'dark' ? theme.colors.accentText : theme.colors.textPrimary,
                  }}
                >
                  Dark Mode
                </Text>
              </Pressable>
            </View>

            <Text style={[styles.accountName, { color: theme.colors.textPrimary, marginTop: 8 }]}>
              Pick Your Animated Mascot
            </Text>
            <AvatarPicker selected={selectedAvatar} onSelect={setSelectedAvatar} />
          </View>
        )}
      </ScrollView>

      {/* Bottom CTA */}
      <View style={styles.footer}>
        {step > 0 && (
          <Pressable
            onPress={() => setStep((s) => (s - 1) as 0 | 1 | 2)}
            style={[
              styles.backBtn,
              { borderColor: theme.colors.border, borderRadius: theme.radii.button },
            ]}
          >
            <Text style={{ fontWeight: '600', color: theme.colors.textSecondary }}>Back</Text>
          </Pressable>
        )}
        <Pressable
          onPress={() => {
            if (step < 2) {
              setStep((s) => (s + 1) as 0 | 1 | 2);
            } else {
              void handleFinish(false);
            }
          }}
          disabled={saving}
          style={[
            styles.nextBtn,
            { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
          ]}
        >
          <Text style={[styles.nextText, { color: theme.colors.accentText }]}>
            {step < 2 ? 'Continue' : saving ? 'Setting up…' : 'Start Tracking'}
          </Text>
          <ChevronRight size={18} color={theme.colors.accentText} />
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { height: 8, borderRadius: 4 },
  skipText: { fontSize: 14, fontWeight: '600' },
  scroll: { paddingHorizontal: 20, paddingBottom: 32 },
  stepBox: { gap: 14, marginTop: 12 },
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  badgeText: { fontSize: 12, fontWeight: '700' },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  subtitle: { fontSize: 15, lineHeight: 22 },
  currencyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
  },
  currencyChip: {
    width: '22.5%',
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: 1,
  },
  currencySymbol: { fontSize: 20, fontWeight: '700' },
  currencyCode: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  accountCard: { borderWidth: 1.5, padding: 14, gap: 12 },
  accountHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountName: { fontSize: 15, fontWeight: '700' },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputRow: { flexDirection: 'row', gap: 10 },
  inputLabel: { fontSize: 11, fontWeight: '600', marginBottom: 4 },
  input: { paddingHorizontal: 12, paddingVertical: 8, fontSize: 15, fontWeight: '600' },
  themeCard: { borderWidth: 1.5, padding: 16 },
  themeCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  swatchRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1 },
  modeRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderWidth: 1,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  backBtn: {
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 15,
  },
  nextText: { fontSize: 16, fontWeight: '700' },
});
