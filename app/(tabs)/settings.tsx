import React, { useEffect, useState } from 'react';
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
import * as Google from 'expo-auth-session/providers/google';
import {
  BookOpen,
  Database,
  Download,
  LogOut,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Sparkles,
  Sun,
  UserCheck,
} from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { useAppData } from '../../src/state/AppDataContext';
import { SUPPORTED_CURRENCIES } from '../../src/domain/accounting/money';
import { createId } from '../../src/utils/id';
import {
  getGoogleOAuthConfig,
  isGoogleAuthConfigured,
  isNeonApiConfigured,
} from '../../src/services/googleAuth';

export default function SettingsScreen() {
  const { theme, preset, mode, setPreset, setMode } = useTheme();
  const {
    ledgers,
    activeLedger,
    transactions,
    entitlement,
    authSession,
    toggleDevPro,
    saveLedger,
    setActiveLedgerId,
    signInWithGoogle,
    signOutGoogle,
    syncNow,
  } = useAppData();

  const googleCfg = getGoogleOAuthConfig();
  const googleReady = isGoogleAuthConfigured();
  const neonReady = isNeonApiConfigured();

  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: googleCfg.webClientId || 'unconfigured',
    iosClientId: googleCfg.iosClientId || undefined,
    androidClientId: googleCfg.androidClientId || undefined,
  });

  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [showNewLedger, setShowNewLedger] = useState(false);
  const [newLedgerName, setNewLedgerName] = useState('');
  const [newLedgerCurrency, setNewLedgerCurrency] = useState('USD');

  useEffect(() => {
    if (response?.type === 'success') {
      const idToken = response.authentication?.idToken ?? undefined;
      const accessToken = response.authentication?.accessToken ?? undefined;
      if (idToken || accessToken) {
        void signInWithGoogle({ idToken, accessToken })
          .then((session) => {
            setSyncMessage(`Signed in as ${session.user.email}.`);
          })
          .catch((err) => {
            Alert.alert(
              'Google Sign-In Error',
              err instanceof Error ? err.message : 'Unable to complete sign-in.'
            );
          });
      }
    }
  }, [response, signInWithGoogle]);

  const handleGoogleLoginPress = async () => {
    if (!googleReady) {
      Alert.alert(
        'Google Sign-In Setup Needed',
        'To enable live Google login, set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID (and EXPO_PUBLIC_NEON_API_URL for NeonDB sync) in your .env before building.'
      );
      return;
    }
    await promptAsync();
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await syncNow();
      setSyncMessage(res.message);
    } finally {
      setSyncing(false);
    }
  };

  const handleCreateLedger = async () => {
    if (!newLedgerName.trim()) {
      Alert.alert('Missing Name', 'Enter a book name (e.g. Travel, Side Hustle).');
      return;
    }
    const now = Date.now();
    const id = createId('ledger');
    await saveLedger({
      id,
      name: newLedgerName.trim(),
      currency: newLedgerCurrency,
      icon: 'book-open',
      isDefault: false,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    setActiveLedgerId(id);
    setNewLedgerName('');
    setShowNewLedger(false);
  };

  const handleExportCsv = () => {
    const header = 'date,type,amount_minor,currency,note,tags';
    const rows = transactions.map(
      (tx) =>
        `${tx.dateIso},${tx.type},${tx.amountMinor},${tx.currency},"${tx.note.replace(/"/g, '""')}","${tx.tags.join(' ')}"`
    );
    const csv = [header, ...rows].join('\n');
    Alert.alert(
      'CSV Ready',
      `Exported ${rows.length} record(s) from "${activeLedger?.name ?? 'Personal'}" (${csv.length} bytes).`
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>Settings</Text>

        {/* 1. Single Google Account + NeonDB Cloud Database */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: authSession ? theme.colors.income : theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <View style={styles.rowHeader}>
            {authSession ? (
              <UserCheck size={20} color={theme.colors.income} />
            ) : (
              <Database size={20} color={theme.colors.transfer} />
            )}
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.textPrimary }}>
                {authSession ? authSession.user.name : 'Google Account & NeonDB Sync'}
              </Text>
              <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                {authSession
                  ? `${authSession.user.email} · One account per Google login`
                  : 'Sign in with Google to save and sync your data in NeonDB PostgreSQL.'}
              </Text>
            </View>
          </View>

          {!authSession ? (
            <Pressable
              onPress={() => void handleGoogleLoginPress()}
              disabled={googleReady && !request}
              style={[
                styles.googleBtn,
                {
                  backgroundColor: theme.colors.surfaceElevated,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radii.button,
                },
              ]}
            >
              <Text style={{ fontSize: 14, fontWeight: '800', color: theme.colors.textPrimary }}>
                Continue with Google
              </Text>
            </Pressable>
          ) : (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                onPress={() => void handleSyncNow()}
                disabled={syncing}
                style={[
                  styles.choiceBtn,
                  { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
                ]}
              >
                <RefreshCw size={15} color={theme.colors.accentText} />
                <Text style={{ fontWeight: '700', color: theme.colors.accentText }}>
                  {syncing ? 'Syncing…' : 'Sync to NeonDB'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void signOutGoogle()}
                style={[
                  styles.signOutBtn,
                  { backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.button },
                ]}
              >
                <LogOut size={15} color={theme.colors.danger} />
                <Text style={{ fontWeight: '700', color: theme.colors.danger }}>Sign Out</Text>
              </Pressable>
            </View>
          )}

          <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
            {neonReady
              ? 'NeonDB API connected'
              : 'Local-first storage active (deploy /api + NeonDB to sync across devices).'}
          </Text>
          {syncMessage && (
            <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>{syncMessage}</Text>
          )}
        </View>

        {/* 2. Pro Features & Dev Toggle */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: entitlement.isPro ? theme.colors.voiceMicBg : theme.colors.border,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <View style={styles.rowHeader}>
            <Sparkles size={18} color={theme.colors.voiceMicBg} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.textPrimary }}>
                {entitlement.planLabel}
              </Text>
              <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                Always ad-free. Pro unlocks AI Voice multi-expense logging.
              </Text>
            </View>
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
                Try Pro Mode (Dev Toggle)
              </Text>
              <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
                Turn on to test the AI Voice Batch Logger immediately.
              </Text>
            </View>
            <Switch value={entitlement.isPro} onValueChange={(v) => void toggleDevPro(v)} />
          </View>
        </View>

        {/* 3. Theme & Appearance */}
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
          <View style={styles.rowHeader}>
            <Palette size={18} color={theme.colors.accent} />
            <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.textPrimary }}>
              Appearance
            </Text>
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              onPress={() => setPreset('pastel')}
              style={[
                styles.choiceBtn,
                {
                  backgroundColor:
                    preset === 'pastel' ? theme.colors.accent : theme.colors.surfaceMuted,
                  borderRadius: theme.radii.button,
                },
              ]}
            >
              <Text
                style={{
                  fontWeight: '700',
                  color:
                    preset === 'pastel' ? theme.colors.accentText : theme.colors.textPrimary,
                }}
              >
                Soft Pastel
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setPreset('minimal')}
              style={[
                styles.choiceBtn,
                {
                  backgroundColor:
                    preset === 'minimal' ? theme.colors.accent : theme.colors.surfaceMuted,
                  borderRadius: theme.radii.button,
                },
              ]}
            >
              <Text
                style={{
                  fontWeight: '700',
                  color:
                    preset === 'minimal' ? theme.colors.accentText : theme.colors.textPrimary,
                }}
              >
                Crisp Minimal
              </Text>
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              onPress={() => setMode('light')}
              style={[
                styles.choiceBtn,
                {
                  backgroundColor:
                    mode === 'light' ? theme.colors.textPrimary : theme.colors.surfaceMuted,
                  borderRadius: theme.radii.button,
                },
              ]}
            >
              <Sun
                size={15}
                color={mode === 'light' ? theme.colors.background : theme.colors.textPrimary}
              />
              <Text
                style={{
                  fontWeight: '700',
                  color: mode === 'light' ? theme.colors.background : theme.colors.textPrimary,
                }}
              >
                Light
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setMode('dark')}
              style={[
                styles.choiceBtn,
                {
                  backgroundColor:
                    mode === 'dark' ? theme.colors.textPrimary : theme.colors.surfaceMuted,
                  borderRadius: theme.radii.button,
                },
              ]}
            >
              <Moon
                size={15}
                color={mode === 'dark' ? theme.colors.background : theme.colors.textPrimary}
              />
              <Text
                style={{
                  fontWeight: '700',
                  color: mode === 'dark' ? theme.colors.background : theme.colors.textPrimary,
                }}
              >
                Dark
              </Text>
            </Pressable>
          </View>
        </View>

        {/* 4. Separate Books / Ledgers */}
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
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <BookOpen size={18} color={theme.colors.accent} />
              <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.textPrimary }}>
                Books ({ledgers.length})
              </Text>
            </View>
            <Pressable onPress={() => setShowNewLedger((v) => !v)}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Plus size={14} color={theme.colors.accent} />
                <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.accent }}>
                  New Book
                </Text>
              </View>
            </Pressable>
          </View>

          {showNewLedger && (
            <View style={{ gap: 8 }}>
              <TextInput
                value={newLedgerName}
                onChangeText={setNewLedgerName}
                placeholder="Book name (e.g. Travel, Side Hustle)"
                placeholderTextColor={theme.colors.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.surfaceMuted,
                    color: theme.colors.textPrimary,
                    borderRadius: theme.radii.input,
                  },
                ]}
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6 }}
              >
                {Object.keys(SUPPORTED_CURRENCIES)
                  .slice(0, 8)
                  .map((code) => (
                    <Pressable
                      key={code}
                      onPress={() => setNewLedgerCurrency(code)}
                      style={[
                        styles.miniChip,
                        {
                          backgroundColor:
                            newLedgerCurrency === code
                              ? theme.colors.accent
                              : theme.colors.surfaceMuted,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color:
                            newLedgerCurrency === code
                              ? theme.colors.accentText
                              : theme.colors.textPrimary,
                        }}
                      >
                        {code}
                      </Text>
                    </Pressable>
                  ))}
              </ScrollView>
              <Pressable
                onPress={() => void handleCreateLedger()}
                style={[
                  styles.actionBtn,
                  { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
                ]}
              >
                <Text style={{ fontWeight: '800', color: theme.colors.accentText }}>
                  Create Book
                </Text>
              </Pressable>
            </View>
          )}

          {ledgers.map((l) => (
            <Pressable
              key={l.id}
              onPress={() => setActiveLedgerId(l.id)}
              style={[
                styles.ledgerRow,
                {
                  backgroundColor:
                    l.id === activeLedger?.id
                      ? theme.colors.accentSoft
                      : theme.colors.surfaceMuted,
                  borderRadius: theme.radii.input,
                },
              ]}
            >
              <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>{l.name}</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary }}>
                {l.currency} {l.id === activeLedger?.id ? '· Active' : ''}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* 5. Export Data */}
        <Pressable
          onPress={handleExportCsv}
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.card,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            },
          ]}
        >
          <Download size={18} color={theme.colors.accent} />
          <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
            Export Records as CSV
          </Text>
        </Pressable>

        <Text
          style={{
            textAlign: 'center',
            fontSize: 11,
            color: theme.colors.textMuted,
            marginTop: 8,
          }}
        >
          LiteSpend: AI Voice Budget · Built by LiteWork Group · Zero Ads
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 120, gap: 14 },
  title: { fontSize: 26, fontWeight: '800' },
  card: { borderWidth: 1, padding: 16, gap: 12 },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  googleBtn: {
    borderWidth: 1,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
  },
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  input: { paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  miniChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  ledgerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
  },
});
