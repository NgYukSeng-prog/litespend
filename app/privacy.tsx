import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { BrandLogo } from '../src/components/BrandLogo';

const SECTIONS = [
  {
    title: '1. Who We Are',
    body: 'LiteSpend: AI Voice Budget ("LiteSpend") is developed and operated by LiteWork Group. We build calm, ad-free personal finance tools. We never sell your personal or financial data and never display third-party advertisements.',
  },
  {
    title: '2. Account & Google OAuth Information',
    body: 'When you sign in with Google or create an email account, we collect only your Google user identifier, email address, display name, and chosen mascot avatar so we can maintain your single personal account and keep your ledgers synchronized across devices.',
  },
  {
    title: '3. Financial Data & NeonDB Cloud Sync',
    body: 'Your ledgers, accounts, credit card billing cycles, budgets, and transactions are stored locally on your device first and, when signed in, synced securely over HTTPS to your isolated user record in our NeonDB (PostgreSQL) database. Every API read and write is strictly scoped to your authenticated user ID.',
  },
  {
    title: '4. AI Voice Processing (Gemini API)',
    body: 'When you use the AI Voice Logger, your spoken transcript or audio clip—along with your category and account names—is sent securely through our backend to Google Gemini 2.5 Flash solely to split your speech into structured transaction drafts. Paid Tier user data is never used to train Google AI models, and audio payloads are processed transiently and not retained on our servers.',
  },
  {
    title: '5. Your Rights & Data Deletion',
    body: 'You can export your ledger data as CSV at any time in Settings, or request permanent deletion of your account and all cloud records stored in NeonDB by emailing group.litework@gmail.com (see our Support page for full deletion instructions).',
  },
];

export default function PrivacyPolicyScreen() {
  const { theme } = useTheme();
  const router = useRouter();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top', 'bottom']}>
      <View style={[styles.header, { borderBottomColor: theme.colors.border }]}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          hitSlop={10}
          style={styles.backBtn}
        >
          <ArrowLeft size={20} color={theme.colors.textPrimary} />
          <Text style={{ fontSize: 14, fontWeight: '700', color: theme.colors.textPrimary }}>
            Back
          </Text>
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.colors.textPrimary }]}>
          Privacy Policy
        </Text>
        <View style={{ width: 52 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View
          style={[
            styles.heroCard,
            {
              backgroundColor: theme.colors.surfaceElevated,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <BrandLogo size={48} />
          <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
            LiteSpend Privacy Policy
          </Text>
          <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>
            LiteWork Group · Effective December 10, 2026
          </Text>
        </View>

        {SECTIONS.map((sec) => (
          <View
            key={sec.title}
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Text style={[styles.secTitle, { color: theme.colors.textPrimary }]}>
              {sec.title}
            </Text>
            <Text style={[styles.secBody, { color: theme.colors.textSecondary }]}>
              {sec.body}
            </Text>
          </View>
        ))}

        <Pressable
          onPress={() => router.push('/support')}
          style={[
            styles.linkBtn,
            { backgroundColor: theme.colors.accentSoft, borderRadius: theme.radii.button },
          ]}
        >
          <Text style={{ fontWeight: '800', color: theme.colors.accent }}>
            Need help or data deletion? Visit Support →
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
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerTitle: { fontSize: 17, fontWeight: '800' },
  scroll: { padding: 16, paddingBottom: 40, gap: 14 },
  heroCard: { borderWidth: 1, padding: 18, gap: 6 },
  title: { fontSize: 22, fontWeight: '800' },
  card: { borderWidth: 1, padding: 16, gap: 8 },
  secTitle: { fontSize: 15, fontWeight: '800' },
  secBody: { fontSize: 14, lineHeight: 21 },
  linkBtn: { paddingVertical: 14, alignItems: 'center' },
});
