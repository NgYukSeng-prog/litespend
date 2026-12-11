import { describe, expect, it } from 'vitest';
import type { Account, Category } from '../../../types/domain';
import {
  buildDraftItemsFromVoiceResponse,
  draftsToCommitTransactions,
  extractCorrectedAmount,
  parseTranscriptLocally,
  resolveRelativeDate,
  validateVoiceParseResponse,
} from '../voiceParser';

const NOW = 1_760_000_000_000;

const ACCOUNTS: Account[] = [
  {
    id: 'acc_bank',
    ledgerId: 'ledger_personal',
    name: 'Main Bank',
    type: 'bank',
    currency: 'USD',
    balanceMinor: 250_000,
    statementDay: null,
    dueDay: null,
    creditLimitMinor: null,
    isPrimary: true,
    icon: 'landmark',
    color: '#3B82F6',
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
  },
  {
    id: 'acc_ewallet',
    ledgerId: 'ledger_personal',
    name: 'E-Wallet',
    type: 'ewallet',
    currency: 'USD',
    balanceMinor: 50_000,
    statementDay: null,
    dueDay: null,
    creditLimitMinor: null,
    isPrimary: false,
    icon: 'smartphone',
    color: '#8B5CF6',
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
  },
  {
    id: 'acc_cc',
    ledgerId: 'ledger_personal',
    name: 'Credit Card',
    type: 'credit_card',
    currency: 'USD',
    balanceMinor: 0,
    statementDay: 15,
    dueDay: 5,
    creditLimitMinor: 500_000,
    isPrimary: false,
    icon: 'credit-card',
    color: '#E07A5F',
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
  },
];

const CATEGORIES: Category[] = [
  { id: 'cat_dining', name: 'Dining', kind: 'expense', icon: 'utensils', color: '#E07A5F', sortOrder: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null },
  { id: 'cat_coffee', name: 'Coffee & Drinks', kind: 'expense', icon: 'coffee', color: '#B45309', sortOrder: 2, createdAt: NOW, updatedAt: NOW, deletedAt: null },
  { id: 'cat_transport', name: 'Transport', kind: 'expense', icon: 'car', color: '#3B82F6', sortOrder: 4, createdAt: NOW, updatedAt: NOW, deletedAt: null },
  { id: 'cat_groceries', name: 'Groceries', kind: 'expense', icon: 'shopping-basket', color: '#10B981', sortOrder: 3, createdAt: NOW, updatedAt: NOW, deletedAt: null },
];

describe('AI Voice-to-Multi-Expense Parser', () => {
  it('resolves relative dates accurately (yesterday, 2 days ago, last Friday)', () => {
    // 2026-03-10 is Tuesday
    expect(resolveRelativeDate('spent 12 yesterday on coffee', '2026-03-10')).toBe('2026-03-09');
    expect(resolveRelativeDate('paid 30 2 days ago for dinner', '2026-03-10')).toBe('2026-03-08');
    expect(resolveRelativeDate('groceries last Friday', '2026-03-10')).toBe('2026-03-06');
  });

  it('handles inline self-corrections cleanly', () => {
    expect(extractCorrectedAmount('spent 20, uh actually make that 25 on lunch')).toEqual({
      amount: 25,
      hadCorrection: true,
    });
    expect(extractCorrectedAmount('paid 18.50 instead of 15 for uber')).toEqual({
      amount: 18.5,
      hadCorrection: true,
    });
  });

  it('splits multi-expense speech with mixed types, accounts, and unspoken fallback', () => {
    const transcript =
      'First, I spent 15.50 on lunch using my e-wallet. Second, I paid 42 for transport with my credit card. Third, yesterday John paid me back 20 for dinner. Fourth, spent 8 on coffee.';

    const parsed = parseTranscriptLocally({
      transcript,
      categories: CATEGORIES,
      accounts: ACCOUNTS,
      defaultCurrency: 'USD',
      currentDateIso: '2026-03-10',
    });

    expect(parsed.transactions).toHaveLength(4);

    // Item 1: Lunch on e-wallet
    expect(parsed.transactions[0].type).toBe('expense');
    expect(parsed.transactions[0].amount).toBe(15.5);
    expect(parsed.transactions[0].category_name).toBe('Dining');
    expect(parsed.transactions[0].account_name).toBe('E-Wallet');

    // Item 2: Transport on credit card
    expect(parsed.transactions[1].type).toBe('expense');
    expect(parsed.transactions[1].amount).toBe(42);
    expect(parsed.transactions[1].category_name).toBe('Transport');
    expect(parsed.transactions[1].account_name).toBe('Credit Card');

    // Item 3: Reimbursement yesterday
    expect(parsed.transactions[2].type).toBe('reimbursement');
    expect(parsed.transactions[2].amount).toBe(20);
    expect(parsed.transactions[2].date_iso).toBe('2026-03-09');
    expect(parsed.transactions[2].category_name).toBe('Dining');

    // Item 4: Coffee with unspoken account -> null in parsed, Auto-selected in drafts
    expect(parsed.transactions[3].account_name).toBeNull();

    const drafts = buildDraftItemsFromVoiceResponse(parsed, ACCOUNTS, CATEGORIES, 'USD');
    expect(drafts).toHaveLength(4);
    expect(drafts[0].isAccountAutoSelected).toBe(false);
    expect(drafts[3].isAccountAutoSelected).toBe(true);
    expect(drafts[3].accountId).toBe('acc_bank'); // Primary fallback

    // Convert checked drafts to atomic SQLite batch transactions
    drafts[1].selected = false; // Uncheck item 2
    const toCommit = draftsToCommitTransactions(drafts, 'ledger_personal');
    expect(toCommit).toHaveLength(3);
    expect(toCommit[0].batchId).toBeTruthy();
    expect(toCommit[0].batchId).toBe(toCommit[2].batchId);
    expect(toCommit[0].amountMinor).toBe(1550);
  });

  it('validates strict VoiceParseResponse contract from Edge Function', () => {
    const validated = validateVoiceParseResponse({
      original_transcript: 'Paid 12 for coffee',
      transactions: [
        {
          type: 'expense',
          amount: 12,
          currency: 'usd',
          merchant_or_note: 'Coffee',
          category_name: 'Coffee & Drinks',
          account_name: null,
          to_account_name: null,
          date_iso: '2026-03-10',
          tags: ['morning'],
          confidence: 'high',
        },
      ],
      warnings: [],
    });

    expect(validated.transactions[0].currency).toBe('USD');
    expect(validated.transactions[0].tags).toEqual(['morning']);
  });

  it('normalizes spoken number words from free live STT into exact amounts', () => {
    const parsed = parseTranscriptLocally({
      transcript:
        'Spent fifteen fifty on coffee, bought groceries for twenty five',
      categories: CATEGORIES,
      accounts: ACCOUNTS,
      defaultCurrency: 'USD',
      currentDateIso: '2026-03-10',
    });

    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.transactions[0].amount).toBe(15.5);
    expect(parsed.transactions[0].category_name).toBe('Coffee & Drinks');
    expect(parsed.transactions[1].amount).toBe(25);
    expect(parsed.transactions[1].category_name).toBe('Groceries');
  });

  it('splits multi-item "and" phrasing and paired amounts into summarized cards', () => {
    const parsed1 = parseTranscriptLocally({
      transcript: 'I have spent two dollars in buying coffee and five dollar in buying name card',
      categories: [
        ...CATEGORIES,
        { id: 'cat_shopping', name: 'Shopping', kind: 'expense', icon: 'shopping-bag', color: '#EC4899', sortOrder: 5, createdAt: NOW, updatedAt: NOW, deletedAt: null },
      ],
      accounts: ACCOUNTS,
      defaultCurrency: 'MYR',
      currentDateIso: '2026-12-10',
    });

    expect(parsed1.transactions).toHaveLength(2);
    expect(parsed1.transactions[0].amount).toBe(2);
    expect(parsed1.transactions[0].merchant_or_note).toBe('Coffee');
    expect(parsed1.transactions[0].category_name).toBe('Coffee & Drinks');
    expect(parsed1.transactions[1].amount).toBe(5);
    expect(parsed1.transactions[1].merchant_or_note).toBe('Name Card');
    expect(parsed1.transactions[1].category_name).toBe('Shopping');

    const parsed2 = parseTranscriptLocally({
      transcript: 'Purchased coffee and name card with separate $2 and $5',
      categories: CATEGORIES,
      accounts: ACCOUNTS,
      defaultCurrency: 'USD',
      currentDateIso: '2026-12-10',
    });
    expect(parsed2.transactions).toHaveLength(2);
    expect(parsed2.transactions[0].amount).toBe(2);
    expect(parsed2.transactions[0].merchant_or_note).toBe('Coffee');
    expect(parsed2.transactions[1].amount).toBe(5);
    expect(parsed2.transactions[1].merchant_or_note).toBe('Name Card');
  });

  it('extracts keywords (Coffee, Vegetable, Cake) and never drops middle items in long noisy speech', () => {
    const parsed = parseTranscriptLocally({
      transcript:
        "I have it I'm drinking a coffee for five ringgit and Buy food and beverage the vegetable for 136 ringgit and I also spend It kicked on For over 19 ringgit I mean tech CAKE",
      categories: [
        ...CATEGORIES,
        { id: 'cat_groceries', name: 'Groceries', kind: 'expense', icon: 'shopping-basket', color: '#10B981', sortOrder: 3, createdAt: NOW, updatedAt: NOW, deletedAt: null },
      ],
      accounts: ACCOUNTS,
      defaultCurrency: 'MYR',
      currentDateIso: '2026-12-10',
    });

    expect(parsed.transactions).toHaveLength(3);
    expect(parsed.transactions[0].merchant_or_note).toBe('Coffee');
    expect(parsed.transactions[0].amount).toBe(5);
    expect(parsed.transactions[0].category_name).toBe('Coffee & Drinks');

    expect(parsed.transactions[1].merchant_or_note).toBe('Vegetable');
    expect(parsed.transactions[1].amount).toBe(136);
    expect(parsed.transactions[1].category_name).toBe('Groceries');

    expect(parsed.transactions[2].merchant_or_note).toBe('Cake');
    expect(parsed.transactions[2].amount).toBe(19);
    expect(parsed.transactions[2].category_name).toBe('Dining');
  });

  it('strips fillers/companions and maps Yogurt and Hot Pot accurately', () => {
    const parsed = parseTranscriptLocally({
      transcript:
        'Um so  I have purchased  5 Ringgit on my yogurt  And 76 Ringgit is on Hot Pot with my girlfriend',
      categories: [
        ...CATEGORIES,
        { id: 'cat_groceries', name: 'Groceries', kind: 'expense', icon: 'shopping-basket', color: '#10B981', sortOrder: 3, createdAt: NOW, updatedAt: NOW, deletedAt: null },
      ],
      accounts: ACCOUNTS,
      defaultCurrency: 'MYR',
      currentDateIso: '2026-12-10',
    });

    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.transactions[0].merchant_or_note).toBe('Yogurt');
    expect(parsed.transactions[0].amount).toBe(5);
    expect(parsed.transactions[0].category_name).not.toBe('Other');

    expect(parsed.transactions[1].merchant_or_note).toBe('Hotpot');
    expect(parsed.transactions[1].amount).toBe(76);
    expect(parsed.transactions[1].category_name).toBe('Dining');
  });

  it('strips phonetic ringgit mishearings ("and get") and filler phrases to produce clean 1-2 word titles', () => {
    const parsed = parseTranscriptLocally({
      transcript: 'I have spent 500 and get for my saving',
      categories: CATEGORIES,
      accounts: ACCOUNTS,
      defaultCurrency: 'MYR',
      currentDateIso: '2026-12-11',
    });

    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.transactions[0].merchant_or_note).toBe('Saving');
    expect(parsed.transactions[0].amount).toBe(500);
  });

  it('parses intent-phrased savings ("I want to put 500 ringgit to my saving") into Saving expense', () => {
    const parsed = parseTranscriptLocally({
      transcript: 'I want to put 500 ringgit to my saving',
      categories: CATEGORIES,
      accounts: ACCOUNTS,
      defaultCurrency: 'MYR',
      currentDateIso: '2026-12-11',
    });

    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.transactions[0].merchant_or_note).toBe('Saving');
    expect(parsed.transactions[0].amount).toBe(500);
    expect(parsed.transactions[0].type).toBe('expense');
  });

  it('extracts 2 items for "I bought coffee for 6.50 ringgit and bread for 2 ringgit" and builds drafts even when accounts is empty', () => {
    const parsed = parseTranscriptLocally({
      transcript: 'I bought coffee for 6.50 ringgit and bread for 2 ringgit',
      categories: CATEGORIES,
      accounts: [],
      defaultCurrency: 'MYR',
      currentDateIso: '2026-12-11',
    });

    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.transactions[0].merchant_or_note).toBe('Coffee');
    expect(parsed.transactions[0].amount).toBe(6.5);
    expect(parsed.transactions[1].merchant_or_note).toBe('Bread');
    expect(parsed.transactions[1].amount).toBe(2);

    const drafts = buildDraftItemsFromVoiceResponse(parsed, [], CATEGORIES, 'MYR');
    expect(drafts).toHaveLength(2);
    expect(drafts[0].merchantOrNote).toBe('Coffee');
    expect(drafts[0].amount).toBe(6.5);
    expect(drafts[1].merchantOrNote).toBe('Bread');
    expect(drafts[1].amount).toBe(2);
  });
});
