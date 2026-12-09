import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import type {
  Account,
  Budget,
  Category,
  ExchangeRate,
  Ledger,
  RecurringTemplate,
  Transaction,
} from '../types/domain';
import { getDatabase } from '../db/database';
import {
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
} from '../db/repositories';
import {
  getEntitlementState,
  setDevProEnabled,
  type EntitlementState,
} from '../services/entitlements';
import { createId } from '../utils/id';

const STORAGE_KEY_ONBOARDED = '@litespend/onboarded_v1';
const STORAGE_KEY_ACTIVE_LEDGER = '@litespend/active_ledger_id';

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
  undoToast: UndoToastState | null;
  setActiveLedgerId: (ledgerId: string) => void;
  refreshAll: () => Promise<void>;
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
  completeOnboarding: (params: {
    currency: string;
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
    source: 'free',
    planLabel: 'LiteSpend Free',
  });
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);

  const loadForLedger = useCallback(async (ledgerId: string) => {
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
        const db = await getDatabase();
        const [onboardedVal, savedLedgerId, ent, loadedLedgers] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEY_ONBOARDED),
          AsyncStorage.getItem(STORAGE_KEY_ACTIVE_LEDGER),
          getEntitlementState(),
          listLedgers(db),
        ]);

        if (!mounted) return;
        const resolvedLedgerId =
          savedLedgerId && loadedLedgers.some((l) => l.id === savedLedgerId)
            ? savedLedgerId
            : loadedLedgers[0]?.id ?? 'ledger_personal';

        setActiveLedgerIdState(resolvedLedgerId);
        setHasCompletedOnboarding(onboardedVal === 'true');
        setEntitlement(ent);
        await loadForLedger(resolvedLedgerId);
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

  const addTransaction = useCallback(
    async (tx: Transaction) => {
      const db = await getDatabase();
      await createTransactionAtomic(db, tx);
      await loadForLedger(activeLedgerId);
    },
    [activeLedgerId, loadForLedger]
  );

  const commitBatch = useCallback(
    async (batch: Transaction[], summaryText: string) => {
      if (batch.length === 0) return;
      const db = await getDatabase();
      const batchId = batch[0].batchId ?? createId('batch');
      const normalized = batch.map((tx) => ({ ...tx, batchId }));
      await commitTransactionBatchAtomic(db, normalized);
      await loadForLedger(activeLedgerId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setUndoToast({ batchId, count: normalized.length, summaryText });
    },
    [activeLedgerId, loadForLedger]
  );

  const undoLastBatch = useCallback(async () => {
    if (!undoToast) return;
    const db = await getDatabase();
    await undoBatchAtomic(db, undoToast.batchId);
    setUndoToast(null);
    await loadForLedger(activeLedgerId);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  }, [undoToast, activeLedgerId, loadForLedger]);

  const dismissUndoToast = useCallback(() => setUndoToast(null), []);

  const deleteTransaction = useCallback(
    async (id: string) => {
      const db = await getDatabase();
      await deleteTransactionAtomic(db, id);
      await loadForLedger(activeLedgerId);
    },
    [activeLedgerId, loadForLedger]
  );

  const markPlannedPosted = useCallback(
    async (id: string) => {
      const db = await getDatabase();
      await markPlannedTransactionPostedAtomic(db, id);
      await loadForLedger(activeLedgerId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    },
    [activeLedgerId, loadForLedger]
  );

  const saveAccount = useCallback(
    async (account: Account) => {
      const db = await getDatabase();
      await upsertAccount(db, account);
      await loadForLedger(activeLedgerId);
    },
    [activeLedgerId, loadForLedger]
  );

  const saveLedger = useCallback(
    async (ledger: Ledger) => {
      const db = await getDatabase();
      await upsertLedger(db, ledger);
      await loadForLedger(activeLedgerId);
    },
    [activeLedgerId, loadForLedger]
  );

  const saveBudget = useCallback(
    async (budget: Budget) => {
      const db = await getDatabase();
      await upsertBudget(db, budget);
      await loadForLedger(activeLedgerId);
    },
    [activeLedgerId, loadForLedger]
  );

  const saveRecurringTemplate = useCallback(
    async (tpl: RecurringTemplate) => {
      const db = await getDatabase();
      await upsertRecurringTemplate(db, tpl);
      await loadForLedger(activeLedgerId);
    },
    [activeLedgerId, loadForLedger]
  );

  const saveExchangeRate = useCallback(
    async (rate: ExchangeRate) => {
      const db = await getDatabase();
      await upsertExchangeRate(db, rate);
      await loadForLedger(activeLedgerId);
    },
    [activeLedgerId, loadForLedger]
  );

  const toggleDevPro = useCallback(async (enabled: boolean) => {
    const next = await setDevProEnabled(enabled);
    setEntitlement(next);
  }, []);

  const completeOnboarding = useCallback(
    async (params: {
      currency: string;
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
      const db = await getDatabase();
      const now = Date.now();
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
        for (let i = 0; i < params.starterAccounts.length; i++) {
          const item = params.starterAccounts[i];
          await upsertAccount(db, {
            id: createId('acc'),
            ledgerId: personal.id,
            name: item.name,
            type: item.type,
            currency: params.currency,
            balanceMinor: item.balanceMinor,
            statementDay: item.statementDay ?? null,
            dueDay: item.dueDay ?? null,
            creditLimitMinor: item.creditLimitMinor ?? null,
            isPrimary: i === 0,
            icon: item.icon,
            color: item.color,
            createdAt: now + i,
            updatedAt: now + i,
            deletedAt: null,
          });
        }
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
      undoToast,
      setActiveLedgerId,
      refreshAll,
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
      undoToast,
      setActiveLedgerId,
      refreshAll,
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
