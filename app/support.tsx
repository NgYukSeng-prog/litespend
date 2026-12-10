import React from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Mail, Trash2 } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { BrandLogo } from '../src/components/BrandLogo';

const SUPPORT_EMAIL = 'group.litework@gmail.com';

const FAQS = [
  {
    q: 'How does the AI Voice Batch Logger work?',
    a: 'Tap the Voice button, speak multiple expenses naturally (e.g. "Spent 15.50 on lunch with e-wallet and 42 for transport on credit card"), and LiteSpend splits them into editable confirmation cards. Free accounts include 5 trial parses; LiteSpend Pro unlocks higher daily limits.',
  },
  {
    q: 'How do Reimbursements / Split-Backs work?',
    a: 'When a friend pays you back for a shared meal or purchase, log it as "Split Back" (Reimbursement) linked to that expense category. It adds money back to your wallet AND reduces your net spending in that category instead of inflating your Income.',
  },
  {
    q: 'How do Credit Card Billing Cycles work?',
    a: 'Each credit card stores its own Statement Day and Due Day in Accounts. LiteSpend automatically shows your spending within the active statement window and lets you filter Analytics by a specific card cycle.',
  },
];

export default function SupportScreen() {
  const { theme } = useTheme();
  const router = useRouter();

  const openEmail = () => {
    void Linking.openURL(
      `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('LiteSpend Support Request')}`
    );
  };

  const openDeletionEmail = () => {
    void Linking.openURL(
      `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('LiteSpend Account & Data Deletion Request')}&body=${encodeURIComponent(
        'Please permanently delete my LiteSpend account and all associated cloud data.\n\nRegistered Email: '
      )}`
    );
  };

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
          Support & Help
        </Text>
        <View style={{ width: 52 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Contact Card */}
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
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <BrandLogo size={40} />
            <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
              LiteWork Group Support
            </Text>
          </View>
          <Text style={{ fontSize: 14, lineHeight: 20, color: theme.colors.textSecondary }}>
            Questions, bug reports, or billing help? Reach our team directly—we typically respond within 1–2 business days.
          </Text>
          <Pressable
            onPress={openEmail}
            style={[
              styles.primaryBtn,
              { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
            ]}
          >
            <Mail size={16} color={theme.colors.accentText} />
            <Text style={{ fontWeight: '800', color: theme.colors.accentText }}>
              Email {SUPPORT_EMAIL}
            </Text>
          </Pressable>
        </View>

        {/* Account & Data Deletion Instructions (App Store / Play Store requirement) */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.dangerSoft,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Trash2 size={18} color={theme.colors.danger} />
            <Text style={[styles.secTitle, { color: theme.colors.textPrimary }]}>
              Account & Data Deletion
            </Text>
          </View>
          <Text style={[styles.secBody, { color: theme.colors.textSecondary }]}>
            1. To clear local browser/device data, sign out in Settings and clear app storage or uninstall the app.{'\n'}
            2. To permanently delete your Google-linked or email account and all synced NeonDB records (ledgers, accounts, transactions, budgets), send a deletion request from your registered email address to {SUPPORT_EMAIL}. All server records are permanently purged within 7 days.
          </Text>
          <Pressable
            onPress={openDeletionEmail}
            style={[
              styles.deleteBtn,
              { backgroundColor: theme.colors.dangerSoft, borderRadius: theme.radii.button },
            ]}
          >
            <Text style={{ fontWeight: '700', color: theme.colors.danger }}>
              Request Account Deletion
            </Text>
          </Pressable>
        </View>

        {/* FAQ */}
        <Text style={[styles.faqHeading, { color: theme.colors.textPrimary }]}>
          Frequently Asked Questions
        </Text>
        {FAQS.map((item) => (
          <View
            key={item.q}
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Text style={[styles.secTitle, { color: theme.colors.textPrimary }]}>{item.q}</Text>
            <Text style={[styles.secBody, { color: theme.colors.textSecondary }]}>{item.a}</Text>
          </View>
        ))}

        <Pressable
          onPress={() => router.push('/privacy')}
          style={[
            styles.linkBtn,
            { backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.button },
          ]}
        >
          <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
            Read Privacy Policy →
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
  card: { borderWidth: 1, padding: 16, gap: 10 },
  title: { fontSize: 20, fontWeight: '800' },
  secTitle: { fontSize: 15, fontWeight: '800' },
  secBody: { fontSize: 14, lineHeight: 21 },
  faqHeading: { fontSize: 17, fontWeight: '800', marginTop: 4 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
  },
  deleteBtn: { paddingVertical: 11, alignItems: 'center' },
  linkBtn: { paddingVertical: 13, alignItems: 'center' },
});
