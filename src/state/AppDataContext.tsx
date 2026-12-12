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
  updateTransactionAtomic,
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
  webUpdateTransaction,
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
  bumpLocalMutationEpoch,
  clearLocalUserData,
  pullAndHydrateFromNeonDb,
  syncWithNeonDb,
  type NeonSyncResult,
} from '../sync/neonSyncEngine';
import { createId, getTodayIso } from '../utils/id';
import {
  buildManualPayRecurringPayload,
  buildRecurringDueTransactions,
} from '../domain/accounting/recurringBilling';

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
  updateTransaction: (
    id: string,
    updates: Partial<
      Pick<
        Transaction,
        | 'type'
        | 'amountMinor'
        | 'categoryId'
        | 'note'
        | 'tags'
        | 'dateIso'
        | 'status'
        | 'accountId'
        | 'toAccountId'
        | 'toAmountMinor'
        | 'exchangeRate'
        | 'feeMinor'
      >
    >
  ) => Promise<void>;
  markPlannedPosted: (id: string) => Promise<void>;
  saveAccount: (account: Account) => Promise<void>;
  saveLedger: (ledger: Ledger) => Promise<void>;
  saveBudget: (budget: Budget) => Promise<void>;
  saveRecurringTemplate: (tpl: RecurringTemplate) => Promise<void>;
  payRecurringBill: (templateId: string) => Promise<void>;
  deleteRecurringTemplate: (templateId: string) => Promise<void>;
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
  const activeLedgerIdRef = useRef<string>(activeLedgerId);
  const loadSeqRef = useRef<number>(0);

  useEffect(() => {
    activeLedgerIdRef.current = activeLedgerId;
  }, [activeLedgerId]);

  const loadForLedger = useCallback(async (ledgerId: string) => {
    const seq = ++loadSeqRef.current;

    if (useWebFallbackRef.current) {
      const snap = await readWebSnapshot();
      if (seq !== loadSeqRef.current) return;

      const activeLedgers = snap.ledgers.filter((l) => l.deletedAt === null);
      const targetLedgerId =
        activeLedgers.length > 0 && !activeLedgers.some((l) => l.id === ledgerId)
          ? activeLedgers[0].id
          : ledgerId;

      if (targetLedgerId !== ledgerId) {
        activeLedgerIdRef.current = targetLedgerId;
        setActiveLedgerIdState(targetLedgerId);
        void AsyncStorage.setItem(STORAGE_KEY_ACTIVE_LEDGER, targetLedgerId);
      }

      setLedgers(activeLedgers);
      setAccounts(
        snap.accounts.filter((a) => a.deletedAt === null && a.ledgerId === targetLedgerId)
      );
      setCategories(snap.categories.filter((c) => c.deletedAt === null));
      setTransactions(
        snap.transactions.filter((t) => t.deletedAt === null && t.ledgerId === targetLedgerId)
      );
      setBudgets(
        snap.budgets.filter((b) => b.deletedAt === null && b.ledgerId === targetLedgerId)
      );
      setRecurringTemplates(
        snap.recurringTemplates.filter(
          (r) => r.deletedAt === null && r.ledgerId === targetLedgerId
        )
      );
      setExchangeRates(snap.exchangeRates);
      return;
    }

    const db = await getDatabase();
    const loadedLedgers = await listLedgers(db);
    if (seq !== loadSeqRef.current) return;

    const targetLedgerId =
      loadedLedgers.length > 0 && !loadedLedgers.some((l) => l.id === ledgerId)
        ? loadedLedgers[0].id
        : ledgerId;

    if (targetLedgerId !== ledgerId) {
      activeLedgerIdRef.current = targetLedgerId;
      setActiveLedgerIdState(targetLedgerId);
      void AsyncStorage.setItem(STORAGE_KEY_ACTIVE_LEDGER, targetLedgerId);
    }

    const [
      loadedAccounts,
      loadedCategories,
      loadedTransactions,
      loadedBudgets,
      loadedRecurring,
      loadedRates,
    ] = await Promise.all([
      listAccounts(db, targetLedgerId),
      listCategories(db),
      listTransactions(db, targetLedgerId),
      listBudgets(db, targetLedgerId),
      listRecurringTemplates(db, targetLedgerId),
      listExchangeRates(db),
    ]);
    if (seq !== loadSeqRef.current) return;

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
        await processDueRecurringBills(resolvedLedgerId);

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
            if (pullRes.hydratedFromCloud || pullRes.activeLedgerId) {
              if (pullRes.hydratedFromCloud) {
                setHasCompletedOnboarding(true);
              }
              const targetLedgerId = pullRes.activeLedgerId ?? resolvedLedgerId;
              activeLedgerIdRef.current = targetLedgerId;
              setActiveLedgerIdState(targetLedgerId);
              await loadForLedger(targetLedgerId);
              await processDueRecurringBills(targetLedgerId);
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
      activeLedgerIdRef.current = ledgerId;
      setActiveLedgerIdState(ledgerId);
      void AsyncStorage.setItem(STORAGE_KEY_ACTIVE_LEDGER, ledgerId);
      void loadForLedger(ledgerId);
    },
    [loadForLedger]
  );

  const refreshAll = useCallback(async () => {
    await loadForLedger(activeLedgerIdRef.current);
  }, [loadForLedger]);

  const triggerAutoSync = useCallback(() => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = setTimeout(() => {
      void syncWithNeonDb()
        .then(async (res) => {
          setLastSyncResult(res);
          if (res.activeLedgerId && res.activeLedgerId !== activeLedgerIdRef.current) {
            activeLedgerIdRef.current = res.activeLedgerId;
            setActiveLedgerIdState(res.activeLedgerId);
            await loadForLedger(res.activeLedgerId);
          }
        })
        .catch(() => {});
    }, 400);
  }, [loadForLedger]);

  const ensureNativeLedgerAccount = useCallback(
    async (
      db: Awaited<ReturnType<typeof getDatabase>>,
      ledgerId: string,
      currency: string,
      preferredAccountId?: string
    ): Promise<string> => {
      const existingLedgers = await listLedgers(db);
      if (!existingLedgers.some((l) => l.id === ledgerId)) {
        const now = Date.now();
        await upsertLedger(db, {
          id: ledgerId,
          name: 'Personal',
          currency,
          icon: 'book-open',
          isDefault: existingLedgers.length === 0,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
      }
      const existingAccs = await listAccounts(db, ledgerId);
      if (preferredAccountId && existingAccs.some((a) => a.id === preferredAccountId)) {
        return preferredAccountId;
      }
      if (existingAccs.length > 0) {
        return (existingAccs.find((a) => a.isPrimary) ?? existingAccs[0]).id;
      }
      const now = Date.now();
      const created: Account = {
        id: `acc_primary_${ledgerId}`,
        ledgerId,
        name: 'Main Balance',
        type: 'cash',
        currency,
        balanceMinor: 0,
        statementDay: null,
        dueDay: null,
        creditLimitMinor: null,
        isPrimary: true,
        icon: 'wallet',
        color: '#7CC4A8',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      await upsertAccount(db, created);
      return created.id;
    },
    []
  );

  const addTransaction = useCallback(
    async (tx: Transaction) => {
      bumpLocalMutationEpoch();
      const resolvedLedgerId = tx.ledgerId || activeLedgerIdRef.current;
      const preparedTx: Transaction = { ...tx, ledgerId: resolvedLedgerId };
      if (useWebFallbackRef.current) {
        await webCreateTransactions([preparedTx]);
      } else {
        const db = await getDatabase();
        const resolvedAccountId = await ensureNativeLedgerAccount(
          db,
          resolvedLedgerId,
          preparedTx.currency,
          preparedTx.accountId
        );
        await createTransactionAtomic(db, { ...preparedTx, accountId: resolvedAccountId });
      }
      await loadForLedger(activeLedgerIdRef.current);
      triggerAutoSync();
    },
    [ensureNativeLedgerAccount, loadForLedger, triggerAutoSync]
  );

  const commitBatch = useCallback(
    async (batch: Transaction[], summaryText: string) => {
      if (batch.length === 0) return;
      bumpLocalMutationEpoch();
      const batchId = batch[0].batchId ?? createId('batch');
      const normalized = batch.map((tx) => ({
        ...tx,
        ledgerId: tx.ledgerId || activeLedgerIdRef.current,
        batchId,
      }));
      if (useWebFallbackRef.current) {
        await webCreateTransactions(normalized);
      } else {
        const db = await getDatabase();
        const withAccounts: Transaction[] = [];
        for (const tx of normalized) {
          const resolvedAccountId = await ensureNativeLedgerAccount(
            db,
            tx.ledgerId,
            tx.currency,
            tx.accountId
          );
          withAccounts.push({ ...tx, accountId: resolvedAccountId });
        }
        await commitTransactionBatchAtomic(db, withAccounts);
      }
      await loadForLedger(activeLedgerIdRef.current);
      triggerAutoSync();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setUndoToast({ batchId, count: normalized.length, summaryText });
    },
    [ensureNativeLedgerAccount, loadForLedger, triggerAutoSync]
  );

  const undoLastBatch = useCallback(async () => {
    if (!undoToast) return;
    bumpLocalMutationEpoch();
    if (useWebFallbackRef.current) {
      await webUndoBatch(undoToast.batchId);
    } else {
      const db = await getDatabase();
      await undoBatchAtomic(db, undoToast.batchId);
    }
    setUndoToast(null);
    await loadForLedger(activeLedgerIdRef.current);
    triggerAutoSync();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  }, [undoToast, loadForLedger, triggerAutoSync]);

  const dismissUndoToast = useCallback(() => setUndoToast(null), []);

  const deleteTransaction = useCallback(
    async (id: string) => {
      bumpLocalMutationEpoch();
      if (useWebFallbackRef.current) {
        await webDeleteTransaction(id);
      } else {
        const db = await getDatabase();
        await deleteTransactionAtomic(db, id);
      }
      await loadForLedger(activeLedgerIdRef.current);
      triggerAutoSync();
    },
    [loadForLedger, triggerAutoSync]
  );

  const updateTransaction = useCallback(
    async (
      id: string,
      updates: Partial<
        Pick<
          Transaction,
          | 'type'
          | 'amountMinor'
          | 'categoryId'
          | 'note'
          | 'tags'
          | 'dateIso'
          | 'status'
          | 'accountId'
          | 'toAccountId'
          | 'toAmountMinor'
          | 'exchangeRate'
          | 'feeMinor'
        >
      >
    ) => {
      bumpLocalMutationEpoch();
      if (useWebFallbackRef.current) {
        await webUpdateTransaction(id, updates);
      } else {
        const db = await getDatabase();
        await updateTransactionAtomic(db, id, updates);
      }
      await loadForLedger(activeLedgerIdRef.current);
      triggerAutoSync();
    },
    [loadForLedger, triggerAutoSync]
  );

  const markPlannedPosted = useCallback(
    async (id: string) => {
      bumpLocalMutationEpoch();
      if (useWebFallbackRef.current) {
        await webMarkPlannedPosted(id);
      } else {
        const db = await getDatabase();
        await markPlannedTransactionPostedAtomic(db, id);
      }
      await loadForLedger(activeLedgerIdRef.current);
      triggerAutoSync();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    },
    [loadForLedger, triggerAutoSync]
  );

  const saveAccount = useCallback(
    async (account: Account) => {
      bumpLocalMutationEpoch();
      if (useWebFallbackRef.current) {
        await webUpsertAccount(account);
      } else {
        const db = await getDatabase();
        await upsertAccount(db, account);
      }
      await loadForLedger(activeLedgerIdRef.current);
      triggerAutoSync();
    },
    [loadForLedger, triggerAutoSync]
  );

  const saveLedger = useCallback(
    async (ledger: Ledger) => {
      bumpLocalMutationEpoch();
      if (useWebFallbackRef.current) {
        await webUpsertLedger(ledger);
      } else {
        const db = await getDatabase();
        await upsertLedger(db, ledger);
      }
      await loadForLedger(activeLedgerIdRef.current);
      triggerAutoSync();
    },
    [loadForLedger, triggerAutoSync]
  );

  const saveBudget = useCallback(
    async (budget: Budget) => {
      bumpLocalMutationEpoch();
      if (useWebFallbackRef.current) {
        await webUpsertBudget(budget);
      } else {
        const db = await getDatabase();
        await upsertBudget(db, budget);
      }
      await loadForLedger(activeLedgerIdRef.current);
      triggerAutoSync();
    },
    [loadForLedger, triggerAutoSync]
  );

  const processDueRecurringBills = useCallback(
    async (ledgerId: string) => {
      const todayIso = getTodayIso();
      let dueTxs: Transaction[] = [];
      let updatedTpls: RecurringTemplate[] = [];

      if (useWebFallbackRef.current) {
        const snap = await readWebSnapshot();
        const templates = snap.recurringTemplates.filter(
          (r) => r.deletedAt === null && r.ledgerId === ledgerId
        );
        const txs = snap.transactions.filter(
          (t) => t.deletedAt === null && t.ledgerId === ledgerId
        );
        const res = buildRecurringDueTransactions({
          templates,
          existingTransactions: txs,
          todayIso,
        });
        dueTxs = res.transactionsToPost;
        updatedTpls = res.updatedTemplates;
        if (dueTxs.length === 0 && updatedTpls.length === 0) return;

        bumpLocalMutationEpoch();
        if (dueTxs.length > 0) {
          await webCreateTransactions(dueTxs);
        }
        for (const tpl of updatedTpls) {
          await webUpsertRecurring(tpl);
        }
      } else {
        const db = await getDatabase();
        const [templates, txs] = await Promise.all([
          listRecurringTemplates(db, ledgerId),
          listTransactions(db, ledgerId),
        ]);
        const res = buildRecurringDueTransactions({
          templates,
          existingTransactions: txs,
          todayIso,
        });
        dueTxs = res.transactionsToPost;
        updatedTpls = res.updatedTemplates;
        if (dueTxs.length === 0 && updatedTpls.length === 0) return;

        bumpLocalMutationEpoch();
        if (dueTxs.length > 0) {
          const withAccounts: Transaction[] = [];
          for (const tx of dueTxs) {
            const resolvedAccountId = await ensureNativeLedgerAccount(
              db,
              tx.ledgerId,
              tx.currency,
              tx.accountId
            );
            withAccounts.push({ ...tx, accountId: resolvedAccountId });
          }
          await commitTransactionBatchAtomic(db, withAccounts);
        }
        for (const tpl of updatedTpls) {
          await upsertRecurringTemplate(db, tpl);
        }
      }

      await loadForLedger(ledgerId);
      triggerAutoSync();
    },
    [ensureNativeLedgerAccount, loadForLedger, triggerAutoSync]
  );

  const saveRecurringTemplate = useCallback(
    async (tpl: RecurringTemplate) => {
      bumpLocalMutationEpoch();
      const ledgerId = tpl.ledgerId || activeLedgerIdRef.current;
      if (useWebFallbackRef.current) {
        const snap = await readWebSnapshot();
        const existingAcc = snap.accounts.find(
          (a) => a.ledgerId === ledgerId && a.deletedAt === null
        );
        let accountId = tpl.accountId || existingAcc?.id || '';
        if (!accountId) {
          const now = Date.now();
          const created: Account = {
            id: `acc_primary_${ledgerId}`,
            ledgerId,
            name: 'Main Balance',
            type: 'cash',
            currency: tpl.currency,
            balanceMinor: 0,
            statementDay: null,
            dueDay: null,
            creditLimitMinor: null,
            isPrimary: true,
            icon: 'wallet',
            color: '#7CC4A8',
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          };
          await webUpsertAccount(created);
          accountId = created.id;
        }
        await webUpsertRecurring({ ...tpl, ledgerId, accountId });
      } else {
        const db = await getDatabase();
        const accountId = await ensureNativeLedgerAccount(
          db,
          ledgerId,
          tpl.currency,
          tpl.accountId
        );
        await upsertRecurringTemplate(db, { ...tpl, ledgerId, accountId });
      }
      await loadForLedger(activeLedgerIdRef.current);
      triggerAutoSync();
    },
    [ensureNativeLedgerAccount, loadForLedger, triggerAutoSync]
  );

  const payRecurringBill = useCallback(
    async (templateId: string) => {
      const ledgerId = activeLedgerIdRef.current;
      const todayIso = getTodayIso();
      let target: RecurringTemplate | undefined;

      if (useWebFallbackRef.current) {
        const snap = await readWebSnapshot();
        target = snap.recurringTemplates.find(
          (r) => r.id === templateId && r.deletedAt === null
        );
        if (!target) return;
        const { transaction, updatedTemplate } = buildManualPayRecurringPayload(target, todayIso);
        bumpLocalMutationEpoch();
        await webCreateTransactions([transaction]);
        await webUpsertRecurring(updatedTemplate);
      } else {
        const db = await getDatabase();
        const templates = await listRecurringTemplates(db, ledgerId);
        target = templates.find((r) => r.id === templateId && r.deletedAt === null);
        if (!target) return;
        const { transaction, updatedTemplate } = buildManualPayRecurringPayload(target, todayIso);
        bumpLocalMutationEpoch();
        const resolvedAccountId = await ensureNativeLedgerAccount(
          db,
          transaction.ledgerId,
          transaction.currency,
          transaction.accountId
        );
        await createTransactionAtomic(db, { ...transaction, accountId: resolvedAccountId });
        await upsertRecurringTemplate(db, updatedTemplate);
      }

      await loadForLedger(ledgerId);
      triggerAutoSync();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    },
    [ensureNativeLedgerAccount, loadForLedger, triggerAutoSync]
  );

  const deleteRecurringTemplate = useCallback(
    async (templateId: string) => {
      const ledgerId = activeLedgerIdRef.current;
      const now = Date.now();
      bumpLocalMutationEpoch();

      if (useWebFallbackRef.current) {
        const snap = await readWebSnapshot();
        const target = snap.recurringTemplates.find(
          (r) => r.id === templateId && r.deletedAt === null
        );
        if (!target) return;
        await webUpsertRecurring({ ...target, isActive: false, deletedAt: now, updatedAt: now });
      } else {
        const db = await getDatabase();
        const templates = await listRecurringTemplates(db, ledgerId);
        const target = templates.find((r) => r.id === templateId && r.deletedAt === null);
        if (!target) return;
        await upsertRecurringTemplate(db, {
          ...target,
          isActive: false,
          deletedAt: now,
          updatedAt: now,
        });
      }

      await loadForLedger(ledgerId);
      triggerAutoSync();
    },
    [loadForLedger, triggerAutoSync]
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
        const targetLedger = pullRes.activeLedgerId ?? activeLedgerIdRef.current;
        activeLedgerIdRef.current = targetLedger;
        setActiveLedgerIdState(targetLedger);
        await loadForLedger(targetLedger);
      }
      return session;
    },
    [refreshEntitlement, loadForLedger]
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
        const targetLedger = pullRes.activeLedgerId ?? activeLedgerIdRef.current;
        activeLedgerIdRef.current = targetLedger;
        setActiveLedgerIdState(targetLedger);
        await loadForLedger(targetLedger);
      }
      return session;
    },
    [refreshEntitlement, loadForLedger]
  );

  const signOutGoogle = useCallback(async () => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
    }
    bumpLocalMutationEpoch();
    await clearAuthSession();
    await clearLocalUserData();
    await AsyncStorage.removeItem(STORAGE_KEY_MONTHLY_INCOME);
    setAuthSession(null);
    setLastSyncResult(null);
    setMonthlyIncomeMinor(null);
    setHasCompletedOnboarding(false);
    activeLedgerIdRef.current = 'ledger_personal';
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
    if (pushRes.activeLedgerId && pushRes.activeLedgerId !== activeLedgerIdRef.current) {
      activeLedgerIdRef.current = pushRes.activeLedgerId;
      setActiveLedgerIdState(pushRes.activeLedgerId);
      await loadForLedger(pushRes.activeLedgerId);
    }
    const pullRes = await pullAndHydrateFromNeonDb();
    const targetLedger = pullRes.activeLedgerId ?? pushRes.activeLedgerId ?? activeLedgerIdRef.current;
    if (pullRes.hydratedFromCloud) {
      activeLedgerIdRef.current = targetLedger;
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
  }, [loadForLedger]);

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
      bumpLocalMutationEpoch();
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
        activeLedgerIdRef.current = personal.id;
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
      activeLedgerIdRef.current = personal.id;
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
      updateTransaction,
      markPlannedPosted,
      saveAccount,
      saveLedger,
      saveBudget,
      saveRecurringTemplate,
      payRecurringBill,
      deleteRecurringTemplate,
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
      updateTransaction,
      markPlannedPosted,
      saveAccount,
      saveLedger,
      saveBudget,
      saveRecurringTemplate,
      payRecurringBill,
      deleteRecurringTemplate,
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
