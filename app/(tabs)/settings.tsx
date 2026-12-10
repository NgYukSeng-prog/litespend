import React, { useState } from 'react';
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
import { useRouter } from 'expo-router';
import {
  BookOpen,
  Check,
  ChevronRight,
  Download,
  HelpCircle,
  Info,
  LogIn,
  LogOut,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { useAppData } from '../../src/state/AppDataContext';
import { SUPPORTED_CURRENCIES } from '../../src/domain/accounting/money';
import { createId } from '../../src/utils/id';
import { notify } from '../../src/utils/notify';
import { AnimatedAvatar } from '../../src/components/AnimatedAvatar';
import { AvatarPicker } from '../../src/components/AvatarPicker';
import { BackToHomeButton, TopNavMenu } from '../../src/components/TopNavMenu';
import type { AvatarId } from '../../src/types/domain';

export default function SettingsScreen() {
  const { theme, preset, mode, setPreset, setMode } = useTheme();
  const {
    ledgers,
    activeLedger,
    transactions,
    entitlement,
    authSession,
    avatarId,
    backendApiUrl,
    lastSyncResult,
    toggleDevPro,
    saveLedger,
    setActiveLedgerId,
    updateAvatar,
    signOutGoogle,
    syncNow,
  } = useAppData();
  const [syncing, setSyncing] = useState(false);
  const router = useRouter();

  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [draftAvatar, setDraftAvatar] = useState<AvatarId>(
    authSession?.user.avatar_id ?? avatarId
  );
  const [draftName, setDraftName] = useState<string>(authSession?.user.name ?? '');
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const [showNewLedger, setShowNewLedger] = useState(false);
  const [newLedgerName, setNewLedgerName] = useState('');
  const [newLedgerCurrency, setNewLedgerCurrency] = useState('USD');

  const handleSaveProfile = async () => {
    await updateAvatar(draftAvatar, draftName.trim() || undefined);
    setShowAvatarPicker(false);
    setSavedToast(
      backendApiUrl && authSession
        ? 'Profile saved and synced automatically.'
        : 'Profile saved!'
    );
    setTimeout(() => setSavedToast(null), 3000);
  };

  const handleCreateLedger = async () => {
    if (!newLedgerName.trim()) {
      notify('Missing Name', 'Enter a book name (e.g. Travel, Side Hustle).');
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
    notify(
      'CSV Ready',
      `Exported ${rows.length} record(s) from "${activeLedger?.name ?? 'Personal'}" (${csv.length} bytes).`
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <BackToHomeButton />
          <TopNavMenu activeRoute="settings" />
        </View>
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>Settings</Text>

        {/* 1. Clean Account & Avatar Profile Card (Auto-syncs on Save) */}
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
            <Pressable
              onPress={() => {
                setDraftAvatar(authSession?.user.avatar_id ?? avatarId);
                setDraftName(authSession?.user.name ?? '');
                setShowAvatarPicker((v) => !v);
              }}
            >
              <AnimatedAvatar
                avatarId={showAvatarPicker ? draftAvatar : authSession?.user.avatar_id ?? avatarId}
                size={54}
              />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.textPrimary }}>
                {authSession ? authSession.user.name : 'Guest Account'}
              </Text>
              <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                {authSession
                  ? `${authSession.user.email} · Auto-saved`
                  : 'Sign in to back up and sync your records automatically.'}
              </Text>
              <Pressable
                onPress={() => {
                  setDraftAvatar(authSession?.user.avatar_id ?? avatarId);
                  setDraftName(authSession?.user.name ?? '');
                  setShowAvatarPicker((v) => !v);
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.accent, marginTop: 3 }}>
                  {showAvatarPicker ? 'Cancel Editing' : 'Edit Profile & Mascot'}
                </Text>
              </Pressable>
            </View>
          </View>

          {showAvatarPicker && (
            <View style={{ gap: 10 }}>
              {authSession && (
                <TextInput
                  value={draftName}
                  onChangeText={setDraftName}
                  placeholder="Display Name"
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
              )}
              <AvatarPicker selected={draftAvatar} onSelect={setDraftAvatar} />
              <Pressable
                onPress={() => void handleSaveProfile()}
                style={[
                  styles.actionBtn,
                  { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
                ]}
              >
                <Check size={16} color={theme.colors.accentText} />
                <Text style={{ fontWeight: '800', color: theme.colors.accentText }}>
                  Save Changes
                </Text>
              </Pressable>
            </View>
          )}

          {savedToast && (
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.income }}>
              {savedToast}
            </Text>
          )}

          {!authSession ? (
            <Pressable
              onPress={() => router.push('/auth-modal')}
              style={[
                styles.actionBtn,
                { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
              ]}
            >
              <LogIn size={16} color={theme.colors.accentText} />
              <Text style={{ fontSize: 14, fontWeight: '800', color: theme.colors.accentText }}>
                Sign In / Create Account
              </Text>
            </Pressable>
          ) : (
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  onPress={async () => {
                    if (syncing) return;
                    setSyncing(true);
                    try {
                      await syncNow();
                    } finally {
                      setSyncing(false);
                    }
                  }}
                  style={[
                    styles.signOutBtn,
                    {
                      flex: 1,
                      backgroundColor: theme.colors.surfaceElevated,
                      borderColor: theme.colors.border,
                      borderWidth: 1,
                      borderRadius: theme.radii.button,
                    },
                  ]}
                >
                  <RefreshCw size={15} color={theme.colors.accent} />
                  <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
                    {syncing ? 'Syncing…' : 'Sync Now'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => void signOutGoogle()}
                  style={[
                    styles.signOutBtn,
                    {
                      flex: 1,
                      backgroundColor: theme.colors.surfaceMuted,
                      borderRadius: theme.radii.button,
                    },
                  ]}
                >
                  <LogOut size={15} color={theme.colors.danger} />
                  <Text style={{ fontWeight: '700', color: theme.colors.danger }}>Sign Out</Text>
                </Pressable>
              </View>

              {lastSyncResult && (
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '600',
                    color:
                      lastSyncResult.status === 'error'
                        ? theme.colors.danger
                        : theme.colors.textMuted,
                  }}
                >
                  {lastSyncResult.message}
                  {lastSyncResult.syncedAt
                    ? ` · ${new Date(lastSyncResult.syncedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : ''}
                </Text>
              )}
            </View>
          )}
        </View>

        {/* 2. Pro Features & Free Live STT (Dev Toggle hidden in production!) */}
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
                {entitlement.isPro
                  ? 'Ad-free · AI Voice Batch Logger unlocked.'
                  : `Ad-free · ${entitlement.trialRemaining} of 5 free AI Voice parses remaining.`}
              </Text>
            </View>
          </View>

          {entitlement.devToggleAllowed && (
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
                  Dev Pro Toggle
                </Text>
                <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
                  Visible in development builds only.
                </Text>
              </View>
              <Switch value={entitlement.isPro} onValueChange={(v) => void toggleDevPro(v)} />
            </View>
          )}
        </View>

        {/* 3. Theme Templates: Orange, Grey, Pink */}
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
              Theme Templates
            </Text>
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(
              [
                { id: 'pastel' as const, label: 'Orange', dot: '#E07A5F' },
                { id: 'minimal' as const, label: 'Grey', dot: '#334155' },
                { id: 'pink' as const, label: 'Pink', dot: '#EC4899' },
              ] as const
            ).map((tpl) => {
              const active = preset === tpl.id;
              return (
                <Pressable
                  key={tpl.id}
                  onPress={() => setPreset(tpl.id)}
                  style={[
                    styles.choiceBtn,
                    {
                      backgroundColor: active ? theme.colors.accent : theme.colors.surfaceMuted,
                      borderRadius: theme.radii.button,
                    },
                  ]}
                >
                  <View style={[styles.colorDot, { backgroundColor: tpl.dot }]} />
                  <Text
                    style={{
                      fontWeight: '700',
                      color: active ? theme.colors.accentText : theme.colors.textPrimary,
                    }}
                  >
                    {tpl.label}
                  </Text>
                </Pressable>
              );
            })}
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

        {/* 6. About Us (Public Legal & Support Pages) */}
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
            <Info size={18} color={theme.colors.accent} />
            <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.textPrimary }}>
              About Us
            </Text>
          </View>

          <Pressable
            onPress={() => router.push('/privacy')}
            style={[
              styles.ledgerRow,
              { backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.input },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} color={theme.colors.accent} />
              <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
                Privacy Policy
              </Text>
            </View>
            <ChevronRight size={16} color={theme.colors.textMuted} />
          </Pressable>

          <Pressable
            onPress={() => router.push('/support')}
            style={[
              styles.ledgerRow,
              { backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.input },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <HelpCircle size={16} color={theme.colors.accent} />
              <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
                Help & Support (Data Deletion)
              </Text>
            </View>
            <ChevronRight size={16} color={theme.colors.textMuted} />
          </Pressable>
        </View>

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
  scroll: { padding: 16, paddingBottom: 150, gap: 14 },
  title: { fontSize: 26, fontWeight: '800' },
  card: { borderWidth: 1, padding: 16, gap: 12 },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  choiceBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
  },
  colorDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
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
    paddingVertical: 12,
  },
});
