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
import { Check, ChevronRight, Moon, Sun, Wallet } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { useAppData } from '../src/state/AppDataContext';
import { SUPPORTED_CURRENCIES } from '../src/domain/accounting/money';
import type { AvatarId, ThemePreset } from '../src/types/domain';
import { AvatarPicker } from '../src/components/AvatarPicker';
import { BrandLogo } from '../src/components/BrandLogo';
import { buildOnboardingPayload } from '../src/features/onboarding/onboardingSetup';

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
  const [startingBalanceStr, setStartingBalanceStr] = useState('');
  const [monthlyIncomeStr, setMonthlyIncomeStr] = useState('');
  const [saving, setSaving] = useState(false);

  const popularCurrencies = ['USD', 'MYR', 'SGD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD'];

  const handleFinish = async (skipped = false) => {
    setSaving(true);
    try {
      await updateAvatar(selectedAvatar);
      const payload = buildOnboardingPayload({
        currency,
        startingBalanceStr,
        monthlyIncomeStr,
        skipped,
      });
      await completeOnboarding(payload);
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
              Starting Balance & Income
            </Text>
            <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
              Set your starting point in seconds. Both fields are optional and can be updated anytime.
            </Text>

            <View
              style={[
                styles.accountCard,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radii.card,
                  padding: 18,
                  gap: 18,
                },
              ]}
            >
              <View style={styles.accountHeader}>
                <View style={[styles.iconCircle, { backgroundColor: '#7CC4A822' }]}>
                  <Wallet size={18} color="#7CC4A8" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.accountName, { color: theme.colors.textPrimary }]}>
                    Main Balance
                  </Text>
                  <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                    One clean balance—no multi-wallet juggling
                  </Text>
                </View>
              </View>

              <View style={{ gap: 6 }}>
                <Text style={[styles.fieldLabel, { color: theme.colors.textPrimary }]}>
                  Starting Balance ({currency})
                </Text>
                <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                  How much do you have right now?
                </Text>
                <TextInput
                  value={startingBalanceStr}
                  onChangeText={setStartingBalanceStr}
                  keyboardType="decimal-pad"
                  placeholder="2000"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[
                    styles.balanceInput,
                    {
                      backgroundColor: theme.colors.surfaceMuted,
                      color: theme.colors.textPrimary,
                      borderColor: theme.colors.border,
                      borderRadius: theme.radii.input,
                    },
                  ]}
                />
              </View>

              <View style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[styles.fieldLabel, { color: theme.colors.textPrimary }]}>
                    Monthly Income ({currency})
                  </Text>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: theme.colors.textMuted }}>
                    Optional
                  </Text>
                </View>
                <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                  Monthly income (optional, helps estimate Safe to Spend)
                </Text>
                <TextInput
                  value={monthlyIncomeStr}
                  onChangeText={setMonthlyIncomeStr}
                  keyboardType="decimal-pad"
                  placeholder="Optional"
                  placeholderTextColor={theme.colors.textMuted}
                  style={[
                    styles.balanceInput,
                    {
                      backgroundColor: theme.colors.surfaceMuted,
                      color: theme.colors.textPrimary,
                      borderColor: theme.colors.border,
                      borderRadius: theme.radii.input,
                    },
                  ]}
                />
              </View>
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
  fieldLabel: { fontSize: 13, fontWeight: '700' },
  balanceInput: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 17,
    fontWeight: '700',
  },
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
