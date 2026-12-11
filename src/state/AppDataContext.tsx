import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import type {
  Account,
  AvatarId,
  Budget,
  Category,
  ExchangeRate,
  Ledger,
  RecurringTemplate,
  Transaction,
} from '../types/domain';
import {
  getDatabase,
  commitTransactionBatchAtomic,
  createTransactionAtomic,
  deleteTransactionAtomic,
  listAccounts,
  listBudgets,
  listCategories,
  listExchangeRates,
  listLedgers,
  listRecurringTemplates,
  listTransactions,
  markPlannedTransactionPostedAtomic,
  undoBatchAtomic,
  upsertAccount,
  upsertBudget,
  upsertExchangeRate,
  upsertLedger,
  upsertRecurringTemplate,
} from '../db/nativeDb';
import {
  readWebSnapshot,
  webCreateTransactions,
  webDeleteTransaction,
  webMarkPlannedPosted,
  webUndoBatch,
  webUpsertAccount,
  webUpsertBudget,
  webUpsertExchangeRate,
  webUpsertLedger,
  webUpsertRecurring,
} from '../db/webStore';
import {
  getEntitlementState,
  incrementLocalTrialUsedCount,
  setDevProEnabled,
  type EntitlementState,
} from '../services/entitlements';
import {
  authenticateWithEmail,
  clearAuthSession,
  exchangeGoogleTokenForSession,
  getGoogleOAuthConfig,
  getStoredAuthSession,
  getStoredAvatarId,
  loadCustomApiUrl,
  refreshAuthSessionFromServer,
  saveStoredAvatarId,
  setCustomApiUrl,
  updateUserProfile,
  type AuthSession,
} from '../services/googleAuth';
import {
  clearLocalUserData,
  pullAndHydrateFromNeonDb,
  syncWithNeonDb,
  type NeonSyncResult,
} from '../sync/neonSyncEngine';
import { createId } from '../utils/id';

const STORAGE_KEY_ONBOARDED = '@litespend/onboarded_v1';
const STORAGE_KEY_ACTIVE_LEDGER = '@litespend/active_ledger_id';
const STORAGE_KEY_MONTHLY_INCOME = '@litespend/monthly_income_minor_v1';

export interface UndoToastState {
  batchId: string;
  count: number;
  summaryText: string;
}

interface AppDataContextValue {
  isReady: boolean;
  hasCompletedOnboarding: boolean;
  ledgers: Ledger[];
  activeLedger: Ledger | null;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurringTemplates: RecurringTemplate[];
  exchangeRates: ExchangeRate[];
  entitlement: EntitlementState;
  authSession: AuthSession | null;
  avatarId: AvatarId;
  backendApiUrl: string;
  lastSyncResult: NeonSyncResult | null;
  undoToast: UndoToastState | null;
  monthlyIncomeMinor: number | null;
  setActiveLedgerId: (ledgerId: string) => void;
  refreshAll: () => Promise<void>;
  loginWithEmail: (params: {
    mode: 'login' | 'register';
    email: string;
    password: string;
    name?: string;
    avatarId?: AvatarId;
  }) => Promise<AuthSession>;
  updateAvatar: (avatarId: AvatarId, name?: string) => Promise<void>;
  saveBackendApiUrl: (url: string) => Promise<void>;
  signInWithGoogle: (params: { idToken?: string; accessToken?: string }) => Promise<AuthSession>;
  signOutGoogle: () => Promise<void>;
  syncNow: () => Promise<NeonSyncResult>;
  addTransaction: (tx: Transaction) => Promise<void>;
  commitBatch: (transactions: Transaction[], summaryText: string) => Promise<void>;
  undoLastBatch: () => Promise<void>;
  dismissUndoToast: () => void;
  deleteTransaction: (id: string) => Promise<void>;
  markPlannedPosted: (id: string) => Promise<void>;
  saveAccount: (account: Account) => Promise<void>;
  saveLedger: (ledger: Ledger) => Promise<void>;
  saveBudget: (budget: Budget) => Promise<void>;
  saveRecurringTemplate: (tpl: RecurringTemplate) => Promise<void>;
  saveExchangeRate: (rate: ExchangeRate) => Promise<void>;
  toggleDevPro: (enabled: boolean) => Promise<void>;
  recordVoiceTrialUse: () => Promise<void>;
  refreshEntitlement: () => Promise<void>;
  completeOnboarding: (params: {
    currency: string;
    monthlyIncomeMinor?: number | null;
    starterAccounts: Array<{
      name: string;
      type: Account['type'];
      balanceMinor: number;
      statementDay?: number | null;
      dueDay?: number | null;
      creditLimitMinor?: number | null;
      icon: string;
      color: string;
    }>;
  }) => Promise<void>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

export function AppDataProvider({ children }: { children: React.ReactNode }) {
  const [isReady, setIsReady] = useState(false);
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState(true);
  const [ledgers, setLedgers] = useState<Ledger[]>([]);
  const [activeLedgerId, setActiveLedgerIdState] = useState<string>('ledger_personal');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [recurringTemplates, setRecurringTemplates] = useState<RecurringTemplate[]>([]);
  const [exchangeRates, setExchangeRates] = useState<ExchangeRate[]>([]);
  const [entitlement, setEntitlement] = useState<EntitlementState>({
    isPro: false,
    planTier: 'free',
    isOwnerUnlimited: false,
    canViewAllTimeHistory: false,
    canExportCsv: false,
    source: 'free',
    planLabel: 'LiteSpend Free',
    devToggleAllowed: false,
    trialUsed: 0,
    trialRemaining: 5,
    monthlyUsed: 0,
    monthlyLimit: 5,
  });
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [avatarId, setAvatarId] = useState<AvatarId>('shiba');
  const [backendApiUrl, setBackendApiUrl] = useState<string>(getGoogleOAuthConfig().apiUrl);
  const [lastSyncResult, setLastSyncResult] = useState<NeonSyncResult | null>(null);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const [monthlyIncomeMinor, setMonthlyIncomeMinor] = useState<number | null>(null);
  const useWebFallbackRef = useRef<boolean>(Platform.OS === 'web');
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadForLedger = useCallback(async (ledgerId: string) => {
    if (useWebFallbackRef.current) {
      const snap = await readWebSnapshot();
      setLedgers(snap.ledgers.filter((l) => l.deletedAt === null));
      setAccounts(snap.accounts.filter((a) => a.deletedAt === null && a.ledgerId === ledgerId));
      setCategories(snap.categories.filter((c) => c.deletedAt === null));
      setTransactions(
        snap.transactions.filter((t) => t.deletedAt === null && t.ledgerId === ledgerId)
      );
      setBudgets(snap.budgets.filter((b) => b.deletedAt === null && b.ledgerId === ledgerId));
      setRecurringTemplates(
        snap.recurringTemplates.filter((r) => r.deletedAt === null && r.ledgerId === ledgerId)
      );
      setExchangeRates(snap.exchangeRates);
      return;
    }

    const db = await getDatabase();
    const [
      loadedLedgers,
      loadedAccounts,
      loadedCategories,
      loadedTransactions,
      loadedBudgets,
      loadedRecurring,
      loadedRates,
    ] = await Promise.all([
      listLedgers(db),
      listAccounts(db, ledgerId),
      listCategories(db),
      listTransactions(db, ledgerId),
      listBudgets(db, ledgerId),
      listRecurringTemplates(db, ledgerId),
      listExchangeRates(db),
    ]);

    setLedgers(loadedLedgers);
    setAccounts(loadedAccounts);
    setCategories(loadedCategories);
    setTransactions(loadedTransactions);
    setBudgets(loadedBudgets);
    setRecurringTemplates(loadedRecurring);
    setExchangeRates(loadedRates);
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        let loadedLedgers: Ledger[] = [];
        if (useWebFallbackRef.current) {
          const snap = await readWebSnapshot();
          loadedLedgers = snap.ledgers.filter((l) => l.deletedAt === null);
        } else {
          const db = await getDatabase();
          loadedLedgers = await listLedgers(db);
        }

        const [onboardedVal, savedLedgerId, ent, storedAuth, storedAvatar, loadedApiUrl, savedIncome] =
          await Promise.all([
            AsyncStorage.getItem(STORAGE_KEY_ONBOARDED),
            AsyncStorage.getItem(STORAGE_KEY_ACTIVE_LEDGER),
            getEntitlementState(),
            getStoredAuthSession(),
            getStoredAvatarId(),
            loadCustomApiUrl(),
            AsyncStorage.getItem(STORAGE_KEY_MONTHLY_INCOME),
          ]);

        if (!mounted) return;
        let resolvedLedgerId =
          savedLedgerId && loadedLedgers.some((l) => l.id === savedLedgerId)
            ? savedLedgerId
            : loadedLedgers[0]?.id ?? 'ledger_personal';

        setActiveLedgerIdState(resolvedLedgerId);
        setHasCompletedOnboarding(onboardedVal === 'true');
        setEntitlement(ent);
        setAuthSession(storedAuth);
        setAvatarId(storedAuth?.user.avatar_id ?? storedAvatar);
        setBackendApiUrl(loadedApiUrl);
        if (savedIncome) {
          const parsedIncome = Number(savedIncome);
          if (Number.isFinite(parsedIncome) && parsedIncome > 0) {
            setMonthlyIncomeMinor(parsedIncome);
          }
        }
        await loadForLedger(resolvedLedgerId);

        if (storedAuth?.mode === 'neondb') {
          const refreshedSession = await refreshAuthSessionFromServer();
          if (mounted && refreshedSession) {
            setAuthSession(refreshedSession);
            setAvatarId(refreshedSession.user.avatar_id);
            const nextEnt = await getEntitlementState();
            if (mounted) setEntitlement(nextEnt);
          }

          const pullRes = await pullAndHydrateFromNeonDb({ pushLocalIfCloudEmpty: true });
          if (mounted) {
            setLastSyncResult(pullRes);
            if (pullRes.hydratedFromCloud) {
              setHasCompletedOnboarding(true);
              const targetLedgerId = pullRes.activeLedgerId ?? resolvedLedgerId;
              setActiveLedgerIdState(targetLedgerId);
              await loadForLedger(targetLedgerId);
            }
          }
        }
      } finally {
        if (mounted) setIsReady(true);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [loadForLedger]);

  const setActiveLedgerId = useCallback(
    (ledgerId: string) => {
      setActiveLedgerIdState(ledgerId);
      void AsyncStorage.setItem(STORAGE_KEY_ACTIVE_LEDGER, ledgerId);
      void loadForLedger(ledgerId);
    },
    [loadForLedger]
  );

  const refreshAll = useCallback(async () => {
    await loadForLedger(activeLedgerId);
  }, [activeLedgerId, loadForLedger]);

  const triggerAutoSync = useCallback(() => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = setTimeout(() => {
      void syncWithNeonDb()
        .then((res) => setLastSyncResult(res))
        .catch(() => {});
    }, 400);
  }, []);

  const addTransaction = useCallback(
    async (tx: Transaction) => {
      if (useWebFallbackRef.current) {
        await webCreateTransactions([tx]);
      } else {
        const db = await getDatabase();
        await createTransactionAtomic(db, tx);
      }
      await loadForLedger(activeLedgerId);
      triggerAutoSync();
    },
    [activeLedgerId, loadForLedger, triggerAutoSync]
  );

  const commitBatch = useCallback(
    async (batch: Transaction[], summaryText: string) => {
      if (batch.length === 0) return;
      const batchId = batch[0].batchId ?? createId('batch');
      const normalized = batch.map((tx) => ({ ...tx, batchId }));
      if (useWebFallbackRef.current) {
        await webCreateTransactions(normalized);
      } else {
        const db = await getDatabase();
        await commitTransactionBatchAtomic(db, normalized);
      }
      await loadForLedger(activeLedgerId);
      triggerAutoSync();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setUndoToast({ batchId, count: normalized.length, summaryText });
    },
    [activeLedgerId, loadForLedger, triggerAutoSync]
  );

  const undoLastBatch = useCallback(async () => {
    if (!undoToast) return;
    if (useWebFallbackRef.current) {
      await webUndoBatch(undoToast.batchId);
    } else {
      const db = await getDatabase();
      await undoBatchAtomic(db, undoToast.batchId);
    }
    setUndoToast(null);
    await loadForLedger(activeLedgerId);
    triggerAutoSync();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  }, [undoToast, activeLedgerId, loadForLedger, triggerAutoSync]);

  const dismissUndoToast = useCallback(() => setUndoToast(null), []);

  const deleteTransaction = useCallback(
    async (id: string) => {
      if (useWebFallbackRef.current) {
        await webDeleteTransaction(id);
      } else {
        const db = await getDatabase();
        await deleteTransactionAtomic(db, id);
      }
      await loadForLedger(activeLedgerId);
      triggerAutoSync();
    },
    [activeLedgerId, loadForLedger, triggerAutoSync]
  );

  const markPlannedPosted = useCallback(
    async (id: string) => {
      if (useWebFallbackRef.current) {
        await webMarkPlannedPosted(id);
      } else {
        const db = await getDatabase();
        await markPlannedTransactionPostedAtomic(db, id);
      }
      await loadForLedger(activeLedgerId);
      triggerAutoSync();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    },
    [activeLedgerId, loadForLedger, triggerAutoSync]
  );

  const saveAccount = useCallback(
    async (account: Account) => {
      if (useWebFallbackRef.current) {
        await webUpsertAccount(account);
      } else {
        const db = await getDatabase();
        await upsertAccount(db, account);
      }
      await loadForLedger(activeLedgerId);
      triggerAutoSync();
    },
    [activeLedgerId, loadForLedger, triggerAutoSync]
  );

  const saveLedger = useCallback(
    async (ledger: Ledger) => {
      if (useWebFallbackRef.current) {
        await webUpsertLedger(ledger);
      } else {
        const db = await getDatabase();
        await upsertLedger(db, ledger);
      }
      await loadForLedger(activeLedgerId);
      triggerAutoSync();
    },
    [activeLedgerId, loadForLedger, triggerAutoSync]
  );

  const saveBudget = useCallback(
    async (budget: Budget) => {
      if (useWebFallbackRef.current) {
        await webUpsertBudget(budget);
      } else {
        const db = await getDatabase();
        await upsertBudget(db, budget);
      }
      await loadForLedger(activeLedgerId);
      triggerAutoSync();
    },
    [activeLedgerId, loadForLedger, triggerAutoSync]
  );

  const saveRecurringTemplate = useCallback(
    async (tpl: RecurringTemplate) => {
      if (useWebFallbackRef.current) {
        await webUpsertRecurring(tpl);
      } else {
        const db = await getDatabase();
        await upsertRecurringTemplate(db, tpl);
      }
      await loadForLedger(activeLedgerId);
      triggerAutoSync();
    },
    [activeLedgerId, loadForLedger, triggerAutoSync]
  );

  const saveExchangeRate = useCallback(
    async (rate: ExchangeRate) => {
      if (useWebFallbackRef.current) {
        await webUpsertExchangeRate(rate);
      } else {
        const db = await getDatabase();
        await upsertExchangeRate(db, rate);
      }
      await loadForLedger(activeLedgerId);
    },
    [activeLedgerId, loadForLedger]
  );

  const toggleDevPro = useCallback(async (enabled: boolean) => {
    const next = await setDevProEnabled(enabled);
    setEntitlement(next);
  }, []);

  const refreshEntitlement = useCallback(async () => {
    const next = await getEntitlementState();
    setEntitlement(next);
  }, []);

  const recordVoiceTrialUse = useCallback(async () => {
    await incrementLocalTrialUsedCount();
    const next = await getEntitlementState();
    setEntitlement(next);
  }, []);

  const loginWithEmail = useCallback(
    async (params: {
      mode: 'login' | 'register';
      email: string;
      password: string;
      name?: string;
      avatarId?: AvatarId;
    }) => {
      const session = await authenticateWithEmail(params);
      setAuthSession(session);
      setAvatarId(session.user.avatar_id);
      await refreshEntitlement();

      if (session.mode === 'neondb') {
        const pullRes = await pullAndHydrateFromNeonDb({ pushLocalIfCloudEmpty: true });
        setLastSyncResult(pullRes);
        if (pullRes.hydratedFromCloud) {
          setHasCompletedOnboarding(true);
        }
        const targetLedger = pullRes.activeLedgerId ?? activeLedgerId;
        setActiveLedgerIdState(targetLedger);
        await loadForLedger(targetLedger);
      }
      return session;
    },
    [refreshEntitlement, activeLedgerId, loadForLedger]
  );

  const updateAvatar = useCallback(async (nextAvatar: AvatarId, name?: string) => {
    setAvatarId(nextAvatar);
    await saveStoredAvatarId(nextAvatar);
    const updatedSession = await updateUserProfile({ avatarId: nextAvatar, name });
    if (updatedSession) {
      setAuthSession(updatedSession);
    }
    triggerAutoSync();
  }, [triggerAutoSync]);

  const saveBackendApiUrl = useCallback(async (url: string) => {
    const cleaned = await setCustomApiUrl(url);
    setBackendApiUrl(cleaned);
  }, []);

  const signInWithGoogle = useCallback(
    async (params: { idToken?: string; accessToken?: string }) => {
      const session = await exchangeGoogleTokenForSession(params);
      setAuthSession(session);
      setAvatarId(session.user.avatar_id);
      await refreshEntitlement();

      if (session.mode === 'neondb') {
        const pullRes = await pullAndHydrateFromNeonDb({ pushLocalIfCloudEmpty: true });
        setLastSyncResult(pullRes);
        if (pullRes.hydratedFromCloud) {
          setHasCompletedOnboarding(true);
        }
        const targetLedger = pullRes.activeLedgerId ?? activeLedgerId;
        setActiveLedgerIdState(targetLedger);
        await loadForLedger(targetLedger);
      }
      return session;
    },
    [refreshEntitlement, activeLedgerId, loadForLedger]
  );

  const signOutGoogle = useCallback(async () => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
    }
    await clearAuthSession();
    await clearLocalUserData();
    await AsyncStorage.removeItem(STORAGE_KEY_MONTHLY_INCOME);
    setAuthSession(null);
    setLastSyncResult(null);
    setMonthlyIncomeMinor(null);
    setHasCompletedOnboarding(false);
    setActiveLedgerIdState('ledger_personal');
    await loadForLedger('ledger_personal');
    await refreshEntitlement();
  }, [refreshEntitlement, loadForLedger]);

  const syncNow = useCallback(async (): Promise<NeonSyncResult> => {
    const pushRes = await syncWithNeonDb();
    if (pushRes.status !== 'synced') {
      setLastSyncResult(pushRes);
      return pushRes;
    }
    const pullRes = await pullAndHydrateFromNeonDb();
    const targetLedger = pullRes.activeLedgerId ?? activeLedgerId;
    if (pullRes.hydratedFromCloud) {
      setActiveLedgerIdState(targetLedger);
      await loadForLedger(targetLedger);
    }
    const finalRes: NeonSyncResult = {
      ...pullRes,
      pushedCount: pushRes.pushedCount,
      message:
        pullRes.status === 'synced'
          ? `Synced ${pushRes.pushedCount} pushed · ${pullRes.cloudCount ?? 0} cloud record(s).`
          : pullRes.message,
    };
    setLastSyncResult(finalRes);
    return finalRes;
  }, [activeLedgerId, loadForLedger]);

  const completeOnboarding = useCallback(
    async (params: {
      currency: string;
      monthlyIncomeMinor?: number | null;
      starterAccounts: Array<{
        name: string;
        type: Account['type'];
        balanceMinor: number;
        statementDay?: number | null;
        dueDay?: number | null;
        creditLimitMinor?: number | null;
        icon: string;
        color: string;
      }>;
    }) => {
      const now = Date.now();
      if (typeof params.monthlyIncomeMinor === 'number' && params.monthlyIncomeMinor > 0) {
        await AsyncStorage.setItem(STORAGE_KEY_MONTHLY_INCOME, String(params.monthlyIncomeMinor));
        setMonthlyIncomeMinor(params.monthlyIncomeMinor);
      } else {
        await AsyncStorage.removeItem(STORAGE_KEY_MONTHLY_INCOME);
        setMonthlyIncomeMinor(null);
      }
      if (useWebFallbackRef.current) {
        const snap = await readWebSnapshot();
        const existingLedgers = snap.ledgers.filter((l) => l.deletedAt === null);
        const personal = existingLedgers[0] ?? {
          id: 'ledger_personal',
          name: 'Personal',
          currency: params.currency,
          icon: 'book-open',
          isDefault: true,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        };
        await webUpsertLedger({ ...personal, currency: params.currency, updatedAt: now });
        const existingAccs = snap.accounts.filter(
          (a) => a.deletedAt === null && a.ledgerId === personal.id
        );
        if (existingAccs.length === 0) {
          const totalBalanceMinor = params.starterAccounts.reduce(
            (sum, s) => sum + (s.balanceMinor ?? 0),
            0
          );
          const first = params.starterAccounts[0];
          await webUpsertAccount({
            id: `acc_primary_${personal.id}`,
            ledgerId: personal.id,
            name: first?.name?.trim() || 'Main Balance',
            type: first?.type ?? 'cash',
            currency: params.currency,
            balanceMinor: totalBalanceMinor,
            statementDay: null,
            dueDay: null,
            creditLimitMinor: null,
            isPrimary: true,
            icon: first?.icon ?? 'wallet',
            color: first?.color ?? '#7CC4A8',
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          });
        }
        await AsyncStorage.setItem(STORAGE_KEY_ONBOARDED, 'true');
        await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_LEDGER, personal.id);
        setActiveLedgerIdState(personal.id);
        setHasCompletedOnboarding(true);
        await loadForLedger(personal.id);
        return;
      }

      const db = await getDatabase();
      const existingLedgers = await listLedgers(db);
      const personal = existingLedgers[0] ?? {
        id: 'ledger_personal',
        name: 'Personal',
        currency: params.currency,
        icon: 'book-open',
        isDefault: true,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };

      await upsertLedger(db, {
        ...personal,
        currency: params.currency,
        updatedAt: now,
      });

      const existingAccs = await listAccounts(db, personal.id);
      if (existingAccs.length === 0) {
        const totalBalanceMinor = params.starterAccounts.reduce(
          (sum, s) => sum + (s.balanceMinor ?? 0),
          0
        );
        const first = params.starterAccounts[0];
        await upsertAccount(db, {
          id: `acc_primary_${personal.id}`,
          ledgerId: personal.id,
          name: first?.name?.trim() || 'Main Balance',
          type: first?.type ?? 'cash',
          currency: params.currency,
          balanceMinor: totalBalanceMinor,
          statementDay: null,
          dueDay: null,
          creditLimitMinor: null,
          isPrimary: true,
          icon: first?.icon ?? 'wallet',
          color: first?.color ?? '#7CC4A8',
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
      }

      await AsyncStorage.setItem(STORAGE_KEY_ONBOARDED, 'true');
      await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_LEDGER, personal.id);
      setActiveLedgerIdState(personal.id);
      setHasCompletedOnboarding(true);
      await loadForLedger(personal.id);
    },
    [loadForLedger]
  );

  const activeLedger = useMemo(
    () => ledgers.find((l) => l.id === activeLedgerId) ?? ledgers[0] ?? null,
    [ledgers, activeLedgerId]
  );

  const value = useMemo<AppDataContextValue>(
    () => ({
      isReady,
      hasCompletedOnboarding,
      ledgers,
      activeLedger,
      accounts,
      categories,
      transactions,
      budgets,
      recurringTemplates,
      exchangeRates,
      entitlement,
      authSession,
      avatarId,
      backendApiUrl,
      lastSyncResult,
      undoToast,
      monthlyIncomeMinor,
      setActiveLedgerId,
      refreshAll,
      loginWithEmail,
      updateAvatar,
      saveBackendApiUrl,
      signInWithGoogle,
      signOutGoogle,
      syncNow,
      addTransaction,
      commitBatch,
      undoLastBatch,
      dismissUndoToast,
      deleteTransaction,
      markPlannedPosted,
      saveAccount,
      saveLedger,
      saveBudget,
      saveRecurringTemplate,
      saveExchangeRate,
      toggleDevPro,
      recordVoiceTrialUse,
      refreshEntitlement,
      completeOnboarding,
    }),
    [
      isReady,
      hasCompletedOnboarding,
      ledgers,
      activeLedger,
      accounts,
      categories,
      transactions,
      budgets,
      recurringTemplates,
      exchangeRates,
      entitlement,
      authSession,
      avatarId,
      backendApiUrl,
      lastSyncResult,
      undoToast,
      monthlyIncomeMinor,
      setActiveLedgerId,
      refreshAll,
      loginWithEmail,
      updateAvatar,
      saveBackendApiUrl,
      signInWithGoogle,
      signOutGoogle,
      syncNow,
      addTransaction,
      commitBatch,
      undoLastBatch,
      dismissUndoToast,
      deleteTransaction,
      markPlannedPosted,
      saveAccount,
      saveLedger,
      saveBudget,
      saveRecurringTemplate,
      saveExchangeRate,
      toggleDevPro,
      recordVoiceTrialUse,
      refreshEntitlement,
      completeOnboarding,
    ]
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) {
    throw new Error('useAppData must be used within AppDataProvider');
  }
  return ctx;
}
