import React, { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  BookOpen,
  Check,
  ChevronRight,
  Cloud,
  Download,
  HelpCircle,
  LogIn,
  LogOut,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  User,
  Wallet,
} from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { useAppData } from '../../src/state/AppDataContext';
import { formatMoney, SUPPORTED_CURRENCIES, toMinorUnits } from '../../src/domain/accounting/money';
import { createId } from '../../src/utils/id';
import { confirmAction, notify } from '../../src/utils/notify';
import { AnimatedAvatar } from '../../src/components/AnimatedAvatar';
import { AvatarPicker } from '../../src/components/AvatarPicker';
import { PlansShowcase } from '../../src/components/PlansShowcase';
import { AppHeader } from '../../src/components/TopNavMenu';
import { clearLocalUserData } from '../../src/sync/neonSyncEngine';
import type { AvatarId } from '../../src/types/domain';

type SettingsSection = 'profile' | 'plan' | 'preferences' | 'sync' | 'account';

const SECTIONS: Array<{ id: SettingsSection; label: string; Icon: typeof User }> = [
  { id: 'profile', label: 'Profile', Icon: User },
  { id: 'plan', label: 'Plan & AI', Icon: Sparkles },
  { id: 'preferences', label: 'Preferences', Icon: SlidersHorizontal },
  { id: 'sync', label: 'Sync & Data', Icon: Cloud },
  { id: 'account', label: 'Account', Icon: ShieldAlert },
];

export default function SettingsScreen() {
  const { theme, preset, mode, setPreset, setMode } = useTheme();
  const {
    ledgers,
    activeLedger,
    accounts,
    transactions,
    entitlement,
    authSession,
    avatarId,
    backendApiUrl,
    lastSyncResult,
    toggleDevPro,
    saveLedger,
    saveAccount,
    setActiveLedgerId,
    updateAvatar,
    signOutGoogle,
    syncNow,
    refreshAll,
  } = useAppData();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isWide = width >= 840;

  const [activeSection, setActiveSection] = useState<SettingsSection>('profile');
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [draftAvatar, setDraftAvatar] = useState<AvatarId>(
    authSession?.user.avatar_id ?? avatarId
  );
  const [draftName, setDraftName] = useState<string>(authSession?.user.name ?? '');
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  const primaryAccount = useMemo(
    () => accounts.find((a) => a.isPrimary) ?? accounts[0] ?? null,
    [accounts]
  );
  const currency = activeLedger?.currency ?? 'MYR';
  const [balanceInput, setBalanceInput] = useState<string>(() =>
    primaryAccount ? (primaryAccount.balanceMinor / 100).toFixed(2) : '0.00'
  );
  const [balanceSavedMsg, setBalanceSavedMsg] = useState<string | null>(null);

  const [showNewLedger, setShowNewLedger] = useState(false);
  const [newLedgerName, setNewLedgerName] = useState('');
  const [newLedgerCurrency, setNewLedgerCurrency] = useState(currency);
  const [syncing, setSyncing] = useState(false);

  const handleSaveProfile = async () => {
    await updateAvatar(draftAvatar, draftName.trim() || undefined);
    setProfileSavedMsg(
      authSession?.mode === 'neondb'
        ? 'Profile saved and synced automatically.'
        : 'Profile updated on this device.'
    );
    setTimeout(() => setProfileSavedMsg(null), 3000);
  };

  const handleAdjustBalance = async () => {
    const parsed = Number(balanceInput);
    if (!Number.isFinite(parsed)) {
      notify('Invalid Amount', 'Enter a valid numeric balance.');
      return;
    }
    const now = Date.now();
    const targetLedgerId = activeLedger?.id ?? 'ledger_personal';
    const nextMinor = toMinorUnits(parsed, currency);

    if (primaryAccount) {
      await saveAccount({
        ...primaryAccount,
        balanceMinor: nextMinor,
        updatedAt: now,
      });
    } else {
      await saveAccount({
        id: `acc_primary_${targetLedgerId}`,
        ledgerId: targetLedgerId,
        name: 'Main Wallet',
        type: 'cash',
        currency,
        balanceMinor: nextMinor,
        statementDay: null,
        dueDay: null,
        creditLimitMinor: null,
        isPrimary: true,
        icon: 'wallet',
        color: '#7CC4A8',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
    }
    setBalanceSavedMsg(`Balance updated to ${formatMoney(nextMinor, currency)}.`);
    setTimeout(() => setBalanceSavedMsg(null), 3000);
  };

  const handleCreateLedger = async () => {
    if (!newLedgerName.trim()) {
      notify('Book Name Required', 'Enter a name like "Travel" or "Side Hustle".');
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
    const header = 'date,type,amount,currency,note,tags';
    const rows = transactions.map(
      (tx) =>
        `${tx.dateIso},${tx.type},${(tx.amountMinor / 100).toFixed(2)},${tx.currency},"${tx.note.replace(/"/g, '""')}","${tx.tags.join(' ')}"`
    );
    const csv = [header, ...rows].join('\n');

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `litespend-${activeLedger?.name?.toLowerCase().replace(/\s+/g, '-') ?? 'records'}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return;
    }

    notify(
      'CSV Ready',
      `Exported ${rows.length} record(s) from "${activeLedger?.name ?? 'Personal'}" (${csv.length} bytes).`
    );
  };

  const handleClearCache = () => {
    confirmAction(
      'Clear Local Cache',
      'This clears cached local data on this device. Your synced NeonDB cloud records remain safe.',
      async () => {
        await clearLocalUserData();
        await refreshAll();
        notify('Local Cache Cleared', 'Local device cache has been reset.');
      }
    );
  };

  const authProviderBadge = authSession
    ? authSession.user.google_sub
      ? 'Google Connected'
      : 'Email Account'
    : 'Not Signed In';

  const isSyncedOnline = Boolean(
    authSession?.mode === 'neondb' && backendApiUrl && lastSyncResult?.status !== 'error'
  );

  const renderSectionContent = () => {
    if (activeSection === 'profile') {
      return (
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
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
              <AnimatedAvatar avatarId={draftAvatar} size={56} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 17, fontWeight: '800', color: theme.colors.textPrimary }}>
                  {authSession ? authSession.user.name : 'LiteSpend Guest'}
                </Text>
                <Text style={{ fontSize: 12, color: theme.colors.textMuted }} numberOfLines={1}>
                  {authSession ? authSession.user.email : 'Sign in to sync across devices'}
                </Text>
                <View style={[styles.badgePill, { backgroundColor: '#EAF6F0' }]}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#2F855A' }}>
                    {authProviderBadge}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {!authSession ? (
            <Pressable
              onPress={() => router.push('/auth-modal')}
              style={[
                styles.actionBtn,
                { backgroundColor: '#7CC4A8', borderRadius: theme.radii.button },
              ]}
            >
              <LogIn size={16} color="#FFFFFF" />
              <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>
                Sign In / Create Account
              </Text>
            </Pressable>
          ) : (
            <View style={{ gap: 10 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary }}>
                Display Name
              </Text>
              <TextInput
                value={draftName}
                onChangeText={setDraftName}
                placeholder="Your display name"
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

              <View
                style={[
                  styles.cartoonRow,
                  {
                    backgroundColor: theme.colors.surfaceMuted,
                    borderRadius: theme.radii.input,
                  },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                  <AnimatedAvatar avatarId={draftAvatar} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.textPrimary }}>
                      Your Cartoon
                    </Text>
                    <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
                      Tap to preview animations
                    </Text>
                  </View>
                </View>
                <Pressable
                  onPress={() => setShowAvatarPicker(true)}
                  style={[
                    styles.cartoonBtn,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.border,
                      borderRadius: theme.radii.button,
                    },
                  ]}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}>
                    Choose Your Cartoon
                  </Text>
                </Pressable>
              </View>

              <Modal
                visible={showAvatarPicker}
                transparent
                animationType="fade"
                onRequestClose={() => setShowAvatarPicker(false)}
              >
                <Pressable
                  style={styles.modalBackdrop}
                  onPress={() => setShowAvatarPicker(false)}
                >
                  <Pressable
                    onPress={(e) => e.stopPropagation()}
                    style={[
                      styles.cartoonModalCard,
                      {
                        backgroundColor: theme.colors.surface,
                        borderColor: theme.colors.border,
                        borderRadius: theme.radii.card,
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.textPrimary }}>
                        Choose Your Cartoon
                      </Text>
                      <AnimatedAvatar avatarId={draftAvatar} size={44} />
                    </View>
                    <AvatarPicker selected={draftAvatar} onSelect={setDraftAvatar} />
                    <Pressable
                      onPress={() => {
                        setShowAvatarPicker(false);
                        void handleSaveProfile();
                      }}
                      style={[
                        styles.actionBtn,
                        { backgroundColor: '#7CC4A8', borderRadius: theme.radii.button },
                      ]}
                    >
                      <Check size={16} color="#FFFFFF" />
                      <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>
                        Save
                      </Text>
                    </Pressable>
                  </Pressable>
                </Pressable>
              </Modal>

              <Pressable
                onPress={() => void handleSaveProfile()}
                style={[
                  styles.actionBtn,
                  { backgroundColor: '#7CC4A8', borderRadius: theme.radii.button },
                ]}
              >
                <Check size={16} color="#FFFFFF" />
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>
                  Save Profile
                </Text>
              </Pressable>

              {profileSavedMsg && (
                <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.income }}>
                  {profileSavedMsg}
                </Text>
              )}
            </View>
          )}
        </View>
      );
    }

    if (activeSection === 'plan') {
      return (
        <View style={{ gap: 14 }}>
          <PlansShowcase />
          {entitlement.devToggleAllowed && (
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
            </View>
          )}
        </View>
      );
    }

    if (activeSection === 'preferences') {
      return (
        <View style={{ gap: 14 }}>
          {/* Currency & Adjust Balance */}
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
              <Wallet size={18} color="#7CC4A8" />
              <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.textPrimary }}>
                Currency & Balance
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
              Active book currency: <Text style={{ fontWeight: '800', color: theme.colors.textPrimary }}>{currency}</Text>
            </Text>

            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary }}>
              Adjust Primary Balance ({currency})
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                value={balanceInput}
                onChangeText={setBalanceInput}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={theme.colors.textMuted}
                style={[
                  styles.input,
                  {
                    flex: 1,
                    backgroundColor: theme.colors.surfaceMuted,
                    color: theme.colors.textPrimary,
                    borderRadius: theme.radii.input,
                  },
                ]}
              />
              <Pressable
                onPress={() => void handleAdjustBalance()}
                style={[
                  styles.inlineSaveBtn,
                  { backgroundColor: '#7CC4A8', borderRadius: theme.radii.button },
                ]}
              >
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#FFFFFF' }}>
                  Update
                </Text>
              </Pressable>
            </View>
            {balanceSavedMsg && (
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.income }}>
                {balanceSavedMsg}
              </Text>
            )}
          </View>

          {/* Theme Templates */}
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

          {/* Books / Ledgers */}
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
        </View>
      );
    }

    if (activeSection === 'sync') {
      return (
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
              <Cloud size={18} color="#7CC4A8" />
              <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.textPrimary }}>
                Cloud Sync & Export
              </Text>
            </View>
            <View
              style={[
                styles.badgePill,
                { backgroundColor: isSyncedOnline ? '#EAF6F0' : '#FEE2E2' },
              ]}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '800',
                  color: isSyncedOnline ? '#2F855A' : '#B91C1C',
                }}
              >
                {isSyncedOnline ? 'Synced' : 'Offline'}
              </Text>
            </View>
          </View>

          <View style={[styles.infoBox, { backgroundColor: theme.colors.surfaceMuted }]}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}>
              {transactions.length} transaction(s) in active ledger
            </Text>
            <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
              {lastSyncResult
                ? `${lastSyncResult.message}${
                    lastSyncResult.syncedAt
                      ? ` · ${new Date(lastSyncResult.syncedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : ''
                  }`
                : 'Tap Sync Now to pull & push latest cloud records.'}
            </Text>
          </View>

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
              styles.actionBtn,
              { backgroundColor: '#7CC4A8', borderRadius: theme.radii.button },
            ]}
          >
            <RefreshCw size={16} color="#FFFFFF" />
            <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>
              {syncing ? 'Syncing…' : 'Sync Now'}
            </Text>
          </Pressable>

          <Pressable
            onPress={handleExportCsv}
            style={[
              styles.actionBtn,
              {
                backgroundColor: theme.colors.surfaceElevated,
                borderColor: theme.colors.border,
                borderWidth: 1,
                borderRadius: theme.radii.button,
              },
            ]}
          >
            <Download size={16} color={theme.colors.textPrimary} />
            <Text style={{ fontSize: 14, fontWeight: '700', color: theme.colors.textPrimary }}>
              Export CSV
            </Text>
          </Pressable>
        </View>
      );
    }

    // Account & Security (Danger Zone + Legal)
    return (
      <View style={{ gap: 14 }}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: '#FCA5A5',
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <View style={styles.rowHeader}>
            <ShieldAlert size={18} color={theme.colors.danger} />
            <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.danger }}>
              Account & Security
            </Text>
          </View>

          {authSession && (
            <Pressable
              onPress={() => void signOutGoogle()}
              style={[
                styles.actionBtn,
                { backgroundColor: '#FEE2E2', borderRadius: theme.radii.button },
              ]}
            >
              <LogOut size={15} color={theme.colors.danger} />
              <Text style={{ fontWeight: '800', color: theme.colors.danger }}>Sign Out</Text>
            </Pressable>
          )}

          <Pressable
            onPress={handleClearCache}
            style={[
              styles.actionBtn,
              {
                backgroundColor: theme.colors.surfaceMuted,
                borderColor: '#FCA5A5',
                borderWidth: 1,
                borderRadius: theme.radii.button,
              },
            ]}
          >
            <Trash2 size={15} color={theme.colors.danger} />
            <Text style={{ fontWeight: '700', color: theme.colors.danger }}>
              Clear Local Cache
            </Text>
          </Pressable>
        </View>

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
          <Pressable
            onPress={() => router.push('/privacy')}
            style={[
              styles.ledgerRow,
              { backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.input },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} color="#7CC4A8" />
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
              <HelpCircle size={16} color="#7CC4A8" />
              <Text style={{ fontWeight: '700', color: theme.colors.textPrimary }}>
                Support & Data Deletion
              </Text>
            </View>
            <ChevronRight size={16} color={theme.colors.textMuted} />
          </Pressable>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <AppHeader activeRoute="settings" />

        <View>
          <Text style={[styles.title, { color: theme.colors.textPrimary }]}>Settings</Text>
          <Text style={{ fontSize: 13, color: theme.colors.textMuted }}>
            Manage your profile, AI plan, preferences, and cloud sync
          </Text>
        </View>

        {!isWide && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {SECTIONS.map(({ id, label, Icon }) => {
              const active = activeSection === id;
              return (
                <Pressable
                  key={id}
                  onPress={() => setActiveSection(id)}
                  style={[
                    styles.navPill,
                    {
                      backgroundColor: active ? '#7CC4A8' : theme.colors.surface,
                      borderColor: active ? '#7CC4A8' : theme.colors.border,
                    },
                  ]}
                >
                  <Icon size={14} color={active ? '#FFFFFF' : theme.colors.textSecondary} />
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: active ? '#FFFFFF' : theme.colors.textPrimary,
                    }}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        <View style={[styles.portalRow, isWide && styles.portalRowWide]}>
          {isWide && (
            <View
              style={[
                styles.sidebarCard,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radii.card,
                },
              ]}
            >
              {SECTIONS.map(({ id, label, Icon }) => {
                const active = activeSection === id;
                return (
                  <Pressable
                    key={id}
                    onPress={() => setActiveSection(id)}
                    style={[
                      styles.sidebarItem,
                      {
                        backgroundColor: active ? '#EAF6F0' : 'transparent',
                        borderRadius: 12,
                      },
                    ]}
                  >
                    <Icon
                      size={16}
                      color={active ? '#3D9970' : theme.colors.textSecondary}
                    />
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: active ? '800' : '600',
                        color: active ? '#2D3436' : theme.colors.textPrimary,
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <View style={isWide ? { flex: 1 } : undefined}>{renderSectionContent()}</View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 120, gap: 14 },
  title: { fontSize: 26, fontWeight: '800' },
  portalRow: { flexDirection: 'column', gap: 14 },
  portalRowWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
  sidebarCard: { width: 220, borderWidth: 1, padding: 8, gap: 4 },
  sidebarItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  navPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  card: { borderWidth: 1, padding: 16, gap: 12 },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  badgePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    marginTop: 4,
  },
  infoBox: { borderRadius: 12, padding: 12, gap: 4 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
  },
  inlineSaveBtn: {
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  choiceBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  colorDot: { width: 10, height: 10, borderRadius: 5 },
  input: { paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  miniChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  cartoonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    gap: 10,
  },
  cartoonBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 24, 28, 0.32)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  cartoonModalCard: {
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
});
