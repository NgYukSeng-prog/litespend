/**
 * Client-side AI Voice-to-Multi-Expense Parser & Normalizer
 *
 * 1. Primary path: invokes Supabase Edge Function `/functions/v1/parse-voice-transactions`
 *    (Gemini Flash Multimodal Audio / STT + Strict Structured JSON Output).
 * 2. Offline / Local Deterministic Fallback: real multi-clause speech segmenter & parser
 *    that handles ordinals ("First... Second..."), relative dates ("yesterday", "last Friday"),
 *    inline self-corrections ("actually make that 25 instead of 20"), mixed types, and
 *    fuzzy account/category matching so offline & local dev flows work end-to-end.
 */

import type {
  Account,
  Category,
  Transaction,
  TransactionType,
  VoiceParsedTransaction,
  VoiceParseResponse,
} from '../../types/domain';
import { addDaysIso, parseIsoDate } from '../../domain/accounting/creditCardCycle';
import { toMinorUnits } from '../../domain/accounting/money';
import {
  getGoogleOAuthConfig,
  getStoredAuthSession,
  loadCustomApiUrl,
} from '../../services/authSessionStorage';
import { createId } from '../../utils/id';

export class VoiceApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'VoiceApiError';
    this.status = status;
    this.code = code;
  }
}

export interface VoiceQuotaInfo {
  tier: 'pro' | 'free';
  used: number;
  limit: number;
  remaining: number;
}

export interface DraftTransactionItem {
  draftId: string;
  selected: boolean;
  type: TransactionType;
  amount: number;
  amountText?: string;
  currency: string;
  merchantOrNote: string;
  categoryId: string | null;
  categoryName: string;
  accountId: string;
  accountName: string;
  isAccountAutoSelected: boolean;
  toAccountId: string | null;
  toAccountName: string | null;
  dateIso: string;
  tags: string[];
  confidence: 'high' | 'medium' | 'low';
}

export interface VoiceParseInput {
  audioBase64?: string;
  audioMimeType?: string;
  transcript?: string;
  languageHint?: string;
  categories: Category[];
  accounts: Account[];
  defaultCurrency: string;
  currentDateIso: string;
}

const WEEKDAY_INDEX: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

/**
 * Resolve relative date phrases ("yesterday", "2 days ago", "last Friday") against `currentDateIso`.
 */
export function resolveRelativeDate(clause: string, currentDateIso: string): string {
  const lower = clause.toLowerCase();
  if (/\byesterday\b/.test(lower)) {
    return addDaysIso(currentDateIso, -1);
  }
  if (/\btomorrow\b/.test(lower)) {
    return addDaysIso(currentDateIso, 1);
  }
  const daysAgoMatch = lower.match(/\b(\d+)\s+days?\s+ago\b/);
  if (daysAgoMatch) {
    return addDaysIso(currentDateIso, -Number(daysAgoMatch[1]));
  }
  const lastWeekdayMatch = lower.match(
    /\blast\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/
  );
  if (lastWeekdayMatch) {
    const targetDow = WEEKDAY_INDEX[lastWeekdayMatch[1]];
    const { year, month, day } = parseIsoDate(currentDateIso);
    const currentDow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const diff = ((currentDow - targetDow + 7) % 7) || 7;
    return addDaysIso(currentDateIso, -diff);
  }
  return currentDateIso;
}

const WORD_NUMBERS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

/**
 * Convert common spoken number phrases into digits before parsing
 * (e.g. "fifteen fifty" -> "15.50", "two dollars" -> "2 dollars", "twenty five" -> "25").
 */
export function normalizeSpokenNumbers(text: string): string {
  // Handle "<tens> <ones>" -> e.g. "twenty five" -> "25"
  let out = text.replace(
    /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[-\s]+(one|two|three|four|five|six|seven|eight|nine)\b/gi,
    (_, tens, ones) =>
      String(WORD_NUMBERS[tens.toLowerCase()] + WORD_NUMBERS[ones.toLowerCase()])
  );

  // Handle "<dollars> fifty/twenty/thirty/forty/ten" like "fifteen fifty" -> "15.50"
  out = out.replace(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)\s+(fifty|thirty|forty|twenty|ten)\b/gi,
    (_, major, minor) =>
      `${WORD_NUMBERS[major.toLowerCase()]}.${WORD_NUMBERS[minor.toLowerCase()]}`
  );

  // Handle standalone "<unit> hundred"
  out = out.replace(
    /\b(one|two|three|four|five|six|seven|eight|nine)\s+hundred\b/gi,
    (_, unit) => String(WORD_NUMBERS[unit.toLowerCase()] * 100)
  );

  // Convert number words followed by currency words (e.g. "two dollars", "five dollar", "twenty ringgit")
  out = out.replace(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\s+(dollars?|bucks?|ringgit|rm|sgd|usd|eur|gbp|yen|cents?)\b/gi,
    (_, word, curr) => `${WORD_NUMBERS[word.toLowerCase()]} ${curr}`
  );

  // Replace remaining number words near transaction cues (including "and five ...")
  out = out.replace(
    /\b(spent|paid|cost|for|earned|received|got|back|around|about|and|separate)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/gi,
    (_, cue, word) => `${cue} ${WORD_NUMBERS[word.toLowerCase()]}`
  );

  return out;
}

/**
 * Apply inline self-corrections like "spent 20, uh actually make that 25" or "25 instead of 20".
 */
export function extractCorrectedAmount(clause: string): {
  amount: number | null;
  hadCorrection: boolean;
} {
  const normalizedClause = normalizeSpokenNumbers(clause);

  // Pattern 1: "actually make that 25" / "sorry 25" / "no wait 25" / "make it 25.50"
  const correctionPattern =
    /(?:actually(?:\s+make\s+(?:that|it))?|make\s+(?:that|it)|sorry,?\s*(?:it\s+was)?|i\s+mean|wait,?\s*(?:it's)?)\s*(?:[$€£¥]|rm|s\$)?\s*(\d+(?:\.\d{1,2})?)/i;
  const corrMatch = normalizedClause.match(correctionPattern);
  if (corrMatch) {
    return { amount: Number(corrMatch[1]), hadCorrection: true };
  }

  // Pattern 2: "25 instead of 20"
  const insteadMatch = normalizedClause.match(
    /(?:[$€£¥]|rm|s\$)?\s*(\d+(?:\.\d{1,2})?)\s+instead\s+of\s+(?:[$€£¥]|rm|s\$)?\s*\d+(?:\.\d{1,2})?/i
  );
  if (insteadMatch) {
    return { amount: Number(insteadMatch[1]), hadCorrection: true };
  }

  // Standard first monetary number (skip "1st/2nd/3rd" ordinals and "2 days ago")
  const scrubbed = normalizedClause
    .replace(/\b\d+\s+days?\s+ago\b/gi, '')
    .replace(/\b\d+(?:st|nd|rd|th)\b/gi, '');
  const numMatch = scrubbed.match(/(?:[$€£¥]|rm|s\$)?\s*(\d+(?:\.\d{1,2})?)/i);
  if (numMatch) {
    return { amount: Number(numMatch[1]), hadCorrection: false };
  }

  return { amount: null, hadCorrection: false };
}

function detectTransactionType(clause: string): TransactionType {
  const lower = clause.toLowerCase();
  if (
    /\b(paid\s+me\s+back|reimburs|split\s+bill\s+back|refunded?\s+me|venmoed\s+me\s+back|owed\s+me)\b/.test(
      lower
    )
  ) {
    return 'reimbursement';
  }
  if (/\b(transfer(?:red)?|moved?|top(?:ped)?\s*up)\b/.test(lower) && /\bto\b/.test(lower)) {
    return 'transfer';
  }
  if (/\b(salary|earned|received\s+(?:my\s+)?pay|freelance\s+pay|dividend|bonus|income)\b/.test(lower)) {
    return 'income';
  }
  return 'expense';
}

const CATEGORY_KEYWORDS: Array<{ keywords: RegExp; categoryName: string }> = [
  {
    keywords: /\b(coffee|latte|espresso|americano|cappuccino|mocha|kopi|teh|boba|milk\s*tea|bubble\s*tea|tea|matcha|starbucks|cafe|drink|juice|smoothie)\b/i,
    categoryName: 'Coffee & Drinks',
  },
  {
    keywords: /\b(vegetable|vegetables|veggie|veggies|grocer|supermarket|mart|yogurt|yoghurt|milk|eggs|produce|fruit|fruits|meat|fish|chicken)\b/i,
    categoryName: 'Groceries',
  },
  {
    keywords: /\b(hotpot|hot\s*pot|steamboat|bbq|mookata|lok\s*lok|dim\s*sum|ramen|sushi|noodles|rice|nasi\s*lemak|chicken\s*rice|roti|burger|pizza|pasta|steak|lunch|dinner|breakfast|supper|brunch|meal|restaurant|mamak|kopitiam|dining|food\s+and\s+beverage|food|cake|pastry|bakery|bread|dessert|snack|ice\s*cream)\b/i,
    categoryName: 'Dining',
  },
  { keywords: /\b(uber|grab|taxi|bus|train|metro|mrt|subway|gas|fuel|petrol|parking|toll|transport)\b/i, categoryName: 'Transport' },
  { keywords: /\b(electric|water|internet|wifi|phone\s+bill|utility|utilities|bill)\b/i, categoryName: 'Bills & Utilities' },
  { keywords: /\b(rent|mortgage|condo|apartment)\b/i, categoryName: 'Housing & Rent' },
  { keywords: /\b(movie|cinema|concert|game|netflix|spotify|entertainment)\b/i, categoryName: 'Entertainment' },
  { keywords: /\b(flight|hotel|airbnb|travel)\b/i, categoryName: 'Travel' },
  { keywords: /\b(doctor|pharmacy|medicine|gym|clinic|health)\b/i, categoryName: 'Health & Wellness' },
  { keywords: /\b(clothes|shoes|amazon|shop|shopping|mall|name\s*card|business\s*card|stationery|print|book|gift)\b/i, categoryName: 'Shopping' },
  { keywords: /\b(salary|paycheck|payroll)\b/i, categoryName: 'Salary' },
  { keywords: /\b(freelance|client|side\s+hustle)\b/i, categoryName: 'Freelance & Side Hustle' },
];

function matchCategoryName(
  clause: string,
  txType: TransactionType,
  categories: Category[]
): string {
  const lower = clause.toLowerCase();
  // 1. Direct name match from user's categories
  for (const cat of categories) {
    if (lower.includes(cat.name.toLowerCase())) {
      return cat.name;
    }
  }
  // 2. Keyword match mapped to user's categories
  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.keywords.test(lower)) {
      const existing = categories.find(
        (c) => c.name.toLowerCase() === rule.categoryName.toLowerCase()
      );
      if (existing) return existing.name;
      return rule.categoryName;
    }
  }
  return txType === 'income' ? 'Other Income' : 'Other';
}

function matchAccountsInClause(
  clause: string,
  txType: TransactionType,
  accounts: Account[]
): { accountName: string | null; toAccountName: string | null } {
  const lower = clause.toLowerCase();

  const findAccountByHint = (text: string): Account | null => {
    // Exact or partial account name match
    for (const acc of accounts) {
      if (text.includes(acc.name.toLowerCase())) return acc;
    }
    // Account type aliases
    if (/\b(e-?wallet|grabpay|tng|touch\s*n\s*go|apple\s*pay|paypal|venmo)\b/i.test(text)) {
      return accounts.find((a) => a.type === 'ewallet') ?? null;
    }
    if (/\b(credit\s*card|visa|mastercard|amex|card)\b/i.test(text)) {
      return accounts.find((a) => a.type === 'credit_card') ?? null;
    }
    if (/\b(cash|wallet)\b/i.test(text)) {
      return accounts.find((a) => a.type === 'cash') ?? null;
    }
    if (/\b(bank|debit|checking)\b/i.test(text)) {
      return accounts.find((a) => a.type === 'bank') ?? null;
    }
    if (/\b(savings?|investment)\b/i.test(text)) {
      return accounts.find((a) => a.type === 'savings_investment') ?? null;
    }
    return null;
  };

  if (txType === 'transfer') {
    const parts = lower.split(/\bto\b/);
    const fromAcc = findAccountByHint(parts[0] ?? '');
    const toAcc = findAccountByHint(parts[1] ?? '');
    return {
      accountName: fromAcc?.name ?? null,
      toAccountName: toAcc && toAcc.id !== fromAcc?.id ? toAcc.name : null,
    };
  }

  const matched = findAccountByHint(lower);
  return { accountName: matched?.name ?? null, toAccountName: null };
}

const ITEM_KEYWORD_LABELS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bcoffee\b/i, label: 'Coffee' },
  { pattern: /\blatte\b/i, label: 'Latte' },
  { pattern: /\bespresso\b/i, label: 'Espresso' },
  { pattern: /\bcappuccino\b/i, label: 'Cappuccino' },
  { pattern: /\bbubble\s*tea\b|\bmilk\s*tea\b|\bboba\b/i, label: 'Milk Tea' },
  { pattern: /\bmatcha\b/i, label: 'Matcha' },
  { pattern: /\bkopi\b/i, label: 'Kopi' },
  { pattern: /\bteh\b/i, label: 'Teh' },
  { pattern: /\btea\b/i, label: 'Tea' },
  { pattern: /\bhot\s*pot\b|\bhotpot\b/i, label: 'Hotpot' },
  { pattern: /\bsteamboat\b/i, label: 'Steamboat' },
  { pattern: /\byoghu?rt\b/i, label: 'Yogurt' },
  { pattern: /\bdim\s*sum\b/i, label: 'Dim Sum' },
  { pattern: /\bramen\b/i, label: 'Ramen' },
  { pattern: /\bnasi\s*lemak\b/i, label: 'Nasi Lemak' },
  { pattern: /\bchicken\s*rice\b/i, label: 'Chicken Rice' },
  { pattern: /\bice\s*cream\b/i, label: 'Ice Cream' },
  { pattern: /\bvegetables?\b/i, label: 'Vegetable' },
  { pattern: /\bveggies?\b/i, label: 'Veggies' },
  { pattern: /\bcake\b/i, label: 'Cake' },
  { pattern: /\bpastry\b/i, label: 'Pastry' },
  { pattern: /\bbread\b/i, label: 'Bread' },
  { pattern: /\bfruits?\b/i, label: 'Fruit' },
  { pattern: /\bname\s*cards?\b/i, label: 'Name Card' },
  { pattern: /\bbusiness\s*cards?\b/i, label: 'Business Card' },
  { pattern: /\blunch\b/i, label: 'Lunch' },
  { pattern: /\bdinner\b/i, label: 'Dinner' },
  { pattern: /\bbreakfast\b/i, label: 'Breakfast' },
  { pattern: /\bbrunch\b/i, label: 'Brunch' },
  { pattern: /\bnoodles\b/i, label: 'Noodles' },
  { pattern: /\bpizza\b/i, label: 'Pizza' },
  { pattern: /\bburger\b/i, label: 'Burger' },
  { pattern: /\bsushi\b/i, label: 'Sushi' },
  { pattern: /\bgroceries?\b/i, label: 'Groceries' },
  { pattern: /\bmilk\b/i, label: 'Milk' },
  { pattern: /\beggs\b/i, label: 'Eggs' },
  { pattern: /\bgrab\b/i, label: 'Grab Ride' },
  { pattern: /\buber\b/i, label: 'Uber Ride' },
  { pattern: /\btaxi\b/i, label: 'Taxi' },
  { pattern: /\bparking\b/i, label: 'Parking' },
  { pattern: /\bpetrol\b|\bfuel\b|\bgas\b/i, label: 'Fuel' },
  { pattern: /\btransport\b/i, label: 'Transport' },
  { pattern: /\bsalary\b/i, label: 'Salary' },
  { pattern: /\brent\b/i, label: 'Rent' },
  { pattern: /\bsavings?\b/i, label: 'Saving' },
  { pattern: /\bmedicine\b|\bpharmacy\b/i, label: 'Medicine' },
  { pattern: /\bmovie\b|\bcinema\b/i, label: 'Movie' },
  { pattern: /\bbook\b/i, label: 'Book' },
  { pattern: /\bclothes\b|\bshirt\b/i, label: 'Clothes' },
  { pattern: /\bshoes\b/i, label: 'Shoes' },
];

function cleanMerchantNote(clause: string): string {
  // 1. Prefer an exact recognizable item/merchant keyword when present in noisy speech
  for (const entry of ITEM_KEYWORD_LABELS) {
    if (entry.pattern.test(clause)) {
      return entry.label;
    }
  }

  let cleaned = normalizeSpokenNumbers(clause)
    // Strip payment-method suffix like "using my e-wallet" / "with my credit card" / "by cash"
    .replace(
      /\b(?:using|with|via|by|on)\s+(?:my\s+)?(?:e-?wallet|credit\s*card|debit\s*card|card|cash|bank|grabpay|tng|apple\s*pay)\b/gi,
      ''
    )
    // Strip trailing companion/context phrases
    .replace(
      /\b(?:with\s+(?:my\s+)?(?:girlfriend|boyfriend|wife|husband|partner|friends?|family|colleagues?)|for\s+myself)\b/gi,
      ''
    )
    // Strip relative date words
    .replace(/\b(?:yesterday|today|tomorrow|\d+\s+days?\s+ago|last\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday))\b/gi, '')
    // Strip explicit monetary amounts + currency words/mishearings so only the clean item name remains
    .replace(/(?:[$€£¥]|rm|s\$)\s*\d+(?:\.\d{1,2})?/gi, '')
    .replace(/\b\d+(?:\.\d{1,2})?\s*(?:dollars?|bucks?|ringgit|rm|sgd|usd|eur|gbp|yen|cents?|and\s+get|in\s+get|ring\s+it|bring\s+it)\b/gi, '')
    .replace(/\b\d+(?:\.\d{1,2})?\b/g, '')
    // Strip standalone currency words/mishearings and filler phrases
    .replace(/\b(?:and\s+get|in\s+get|ring\s+it|bring\s+it|ringgit|rm|get\s+for\s+my|get\s+for|for\s+my|to\s+my|into\s+my)\b/gi, '')
    .replace(/#\w+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Iteratively strip conversational fillers, spending verb fragments, and leading prepositions/articles
  let prev = '';
  while (cleaned && cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned
      .replace(
        /^(?:um+|uh+|er+|ah+|so|well|and|then|also|basically|actually|first|second|third|fourth|fifth|next|and\s+then|lastly|finally)[,:\s]+/i,
        ''
      )
      .replace(
        /^(?:i\s+want\s+to\s+put|i'd\s+like\s+to\s+put|want\s+to\s+put|i\s+want\s+to\s+save|want\s+to\s+save|i\s+want\s+to|i'd\s+like\s+to|want\s+to|set\s+aside|i\s+have\s+purchased|i\s+purchased|have\s+purchased|purchased|i\s+bought|i\s+spent|i\s+paid|i\s+have\s+it|i\s+have|i'm|i\s+am|is\s+on|was\s+on|is\s+for|was\s+for|spent\s+on|paid\s+for|spend\s+on|get\s+for\s+my|get\s+for|for\s+my|to\s+my|into\s+my|in\s+buying|for\s+buying|to\s+buy|on\s+buying|i\s+mean|spent|spend|spending|paid|pay|paying|bought|buy|buying|purchase|drinking|drink|eating|eat|ordered|order|put|save|add|got|get|cost\s+me)\b[,:\s]*/i,
        ''
      )
      .replace(/^(?:on|for|at|to|into|of|in|my|the|a|an|some|it|over)\b[,:\s]*/i, '')
      .replace(/\s*\b(?:on|for|at|in|to|with|and|the|a|an|it|over)\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  if (!cleaned) {
    cleaned = clause.replace(/\s+/g, ' ').trim();
  }

  // Capitalize first letter of each word cleanly for short summaries
  const titled = cleaned
    .split(' ')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');

  return titled.length > 48 ? `${titled.slice(0, 45)}…` : titled;
}

/**
 * Split a normalized transcript into individual item clauses, including:
 * - "I spent 2 dollars in buying coffee and 5 dollar in buying name card"
 * - "I'm drinking a coffee for 5 ringgit and Buy food and beverage the vegetable for 136 ringgit and I also spend for 19 ringgit cake"
 * - "Purchased coffee and name card with separate $2 and $5"
 */
function splitTranscriptIntoClauses(transcript: string): string[] {
  const normalized = normalizeSpokenNumbers(transcript);

  // Special case: paired phrasing like "purchased X and Y with separate $2 and $5"
  const pairedMatch = normalized.match(
    /(?:bought|purchased|got)\s+(.+?)\s+(?:with|for)\s+(?:separate\s+)?(.+)/i
  );
  if (pairedMatch) {
    const itemParts = pairedMatch[1].split(/\s+and\s+|,\s*/i).map((s) => s.trim()).filter(Boolean);
    const amountParts = Array.from(
      pairedMatch[2].matchAll(/(?:[$€£¥]|rm|s\$)?\s*(\d+(?:\.\d{1,2})?)/gi)
    ).map((m) => m[0].trim());

    if (itemParts.length >= 2 && itemParts.length === amountParts.length) {
      return itemParts.map((item, i) => `${item} ${amountParts[i]}`);
    }
  }

  const initialClauses = normalized
    .split(
      /(?:(?<!\d)[.!?]+(?:\s+|$)|;+|\s+(?=(?:first|second|third|fourth|fifth|next|then|also|and\s+then|after\s+that|lastly|finally)\b)|,\s+(?=(?:i\s+)?(?:want\s+to\s+(?:put|save)|spent|spend|paid|pay|bought|buy|purchased|put|save|set\s+aside|add|got|earned|transferred|received|(?:[$€£¥]|rm|s\$)?\s*\d))|\s+and\s+(?=(?:(?:i\s+)?(?:have\s+)?(?:also\s+)?(?:want\s+to\s+(?:put|save)|spent|spend|paid|pay|bought|buy|purchased|put|save|set\s+aside|add|got|earned|transferred|received|drinking|eating|ordered)|(?:[$€£¥]|rm|s\$)?\s*\d+(?:\.\d{1,2})?\b)))/i
    )
    .map((c) => c.trim())
    .filter((c) => c.length > 1);

  // Guardrail pass: if any clause STILL has multiple distinct amounts (not a self-correction like "25 instead of 20"),
  // split cleanly after the first monetary currency expression so zero spoken items are ever dropped.
  const finalClauses: string[] = [];
  const moneyExprRegex = /(?:(?:[$€£¥]|rm|s\$)\s*\d+(?:\.\d{1,2})?|\b\d+(?:\.\d{1,2})?\s*(?:dollars?|bucks?|ringgit|rm|sgd|usd|eur|gbp|yen|cents?)\b)/gi;

  for (const clause of initialClauses) {
    const isSelfCorrection =
      /\b(?:actually|instead\s+of|i\s+mean|sorry|wait)\b/i.test(clause);
    if (isSelfCorrection) {
      finalClauses.push(clause);
      continue;
    }

    const matches = Array.from(clause.matchAll(moneyExprRegex));
    if (matches.length <= 1) {
      finalClauses.push(clause);
      continue;
    }

    let startIdx = 0;
    for (let i = 0; i < matches.length - 1; i++) {
      const m = matches[i];
      const endPos = (m.index ?? 0) + m[0].length;
      const chunk = clause.slice(startIdx, endPos).trim();
      if (chunk.length > 1) finalClauses.push(chunk);
      startIdx = endPos;
    }
    const tail = clause.slice(startIdx).trim();
    if (tail.length > 1) finalClauses.push(tail);
  }

  return finalClauses;
}

/**
 * Deterministic multi-expense transcript parser (offline fallback + unit-testable engine).
 */
export function parseTranscriptLocally(
  input: Omit<VoiceParseInput, 'audioBase64' | 'audioMimeType'>
): VoiceParseResponse {
  const transcript = (input.transcript ?? '').trim();
  if (!transcript) {
    return {
      original_transcript: '',
      transactions: [],
      warnings: ['No speech transcript was detected.'],
    };
  }

  const rawClauses = splitTranscriptIntoClauses(transcript);

  const transactions: VoiceParsedTransaction[] = [];
  const warnings: string[] = [];

  rawClauses.forEach((clause, idx) => {
    const { amount } = extractCorrectedAmount(clause);
    if (amount === null || amount <= 0) {
      warnings.push(`Item ${idx + 1} ("${clause.slice(0, 32)}") had an unclear amount—please verify.`);
      return;
    }

    const type = detectTransactionType(clause);
    const date_iso = resolveRelativeDate(clause, input.currentDateIso);
    const category_name = matchCategoryName(clause, type, input.categories);
    const { accountName, toAccountName } = matchAccountsInClause(clause, type, input.accounts);
    const tags = Array.from(clause.matchAll(/#([a-zA-Z0-9_-]+)/g)).map((m) =>
      m[1].toLowerCase()
    );

    const confidence: 'high' | 'medium' | 'low' =
      accountName && category_name !== 'Other'
        ? 'high'
        : category_name !== 'Other'
        ? 'medium'
        : 'low';

    if (confidence === 'low') {
      warnings.push(`Item ${transactions.length + 1} had low category confidence—please review.`);
    }

    transactions.push({
      type,
      amount,
      currency: input.defaultCurrency,
      merchant_or_note: cleanMerchantNote(clause),
      category_name,
      account_name: accountName,
      to_account_name: toAccountName,
      date_iso,
      tags,
      confidence,
    });
  });

  return {
    original_transcript: transcript,
    transactions,
    warnings,
  };
}

/**
 * Validate and normalize a raw response from the Supabase Edge Function.
 */
export function validateVoiceParseResponse(raw: unknown): VoiceParseResponse {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Malformed VoiceParseResponse payload.');
  }
  const obj = raw as Partial<VoiceParseResponse>;
  if (!Array.isArray(obj.transactions)) {
    throw new Error('VoiceParseResponse missing transactions array.');
  }
  return {
    original_transcript: typeof obj.original_transcript === 'string' ? obj.original_transcript : '',
    transactions: obj.transactions.map((t) => ({
      type:
        t.type === 'income' || t.type === 'transfer' || t.type === 'reimbursement'
          ? t.type
          : 'expense',
      amount: Number(t.amount) || 0,
      currency: typeof t.currency === 'string' && t.currency ? t.currency.toUpperCase() : 'USD',
      merchant_or_note: typeof t.merchant_or_note === 'string' ? t.merchant_or_note : '',
      category_name: typeof t.category_name === 'string' ? t.category_name : 'Other',
      account_name: typeof t.account_name === 'string' ? t.account_name : null,
      to_account_name: typeof t.to_account_name === 'string' ? t.to_account_name : null,
      date_iso:
        typeof t.date_iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date_iso)
          ? t.date_iso
          : new Date().toISOString().slice(0, 10),
      tags: Array.isArray(t.tags) ? t.tags.map(String) : [],
      confidence:
        t.confidence === 'high' || t.confidence === 'medium' || t.confidence === 'low'
          ? t.confidence
          : 'medium',
    })),
    warnings: Array.isArray(obj.warnings) ? obj.warnings.map(String) : [],
  };
}

/**
 * End-to-end Voice Parsing Entrypoint:
 * - Primary path: calls `/api/voice-parse` (Gemini 2.5 Flash) with Bearer session token.
 *   If server explicitly returns 401/403/429 (auth or quota exceeded), throws VoiceApiError
 *   so server-side abuse limits cannot be bypassed.
 * - Fallback: uses `parseTranscriptLocally` ONLY when offline / backend unreachable.
 */
export async function parseVoiceTransactions(
  input: VoiceParseInput
): Promise<{
  response: VoiceParseResponse;
  source: 'edge_gemini' | 'local_fallback';
  quota?: VoiceQuotaInfo;
}> {
  await loadCustomApiUrl();
  const neonApiUrl = getGoogleOAuthConfig().apiUrl;
  const session = await getStoredAuthSession();
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

  // Compact payload for /api/voice-parse (strip IDs, colors, icons, balances)
  const compactBody = JSON.stringify({
    audio_base64: input.audioBase64,
    audio_mime_type: input.audioMimeType,
    transcript: input.transcript,
    languageHint: input.languageHint,
    categoryNames: input.categories.map((c) => c.name),
    accountNames: input.accounts.map((a) => a.name),
    defaultCurrency: input.defaultCurrency,
    localDate: input.currentDateIso,
  });

  if (neonApiUrl && session?.token && session.mode === 'neondb') {
    try {
      const endpoint = `${neonApiUrl.replace(/\/$/, '')}/api/voice-parse`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: compactBody,
      });

      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: string;
          details?: string;
          code?: string;
        };
        const detailMsg = errJson.details ? ` (${errJson.details.slice(0, 140)})` : '';
        throw new VoiceApiError(
          `${errJson.error ?? `Voice API error (HTTP ${res.status})`}${detailMsg}`,
          res.status,
          errJson.code ?? 'VOICE_API_ERROR'
        );
      }

      const json = (await res.json()) as Record<string, unknown> & { quota?: VoiceQuotaInfo };
      const validated = validateVoiceParseResponse(json);
      if (validated.transactions.length === 0) {
        const effectiveTranscript = (validated.original_transcript || input.transcript || '').trim();
        if (effectiveTranscript && /\d/.test(normalizeSpokenNumbers(effectiveTranscript))) {
          const fallback = parseTranscriptLocally({
            ...input,
            transcript: effectiveTranscript,
          });
          if (fallback.transactions.length > 0) {
            return {
              response: fallback,
              source: 'local_fallback',
              quota: json.quota,
            };
          }
        }
      }
      return {
        response: validated,
        source: 'edge_gemini',
        quota: json.quota,
      };
    } catch (err) {
      if (err instanceof VoiceApiError) throw err;
      if (input.audioBase64 && !input.transcript?.trim()) {
        throw new VoiceApiError(
          'Unable to reach AI Voice server. Check your internet connection and try again.',
          0,
          'NETWORK_ERROR'
        );
      }
      // Network offline or backend unreachable with text transcript -> fall through to local instant parser
    }
  }

  if (supabaseUrl && supabaseAnonKey) {
    try {
      const endpoint = `${supabaseUrl.replace(/\/$/, '')}/functions/v1/parse-voice-transactions`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${supabaseAnonKey}`,
        },
        body: compactBody,
      });

      if (res.ok) {
        const json = await res.json();
        return {
          response: validateVoiceParseResponse(json),
          source: 'edge_gemini',
        };
      }
    } catch {
      // Network or offline failure -> fall through to local parser if transcript is available
    }
  }

  return {
    response: parseTranscriptLocally(input),
    source: 'local_fallback',
  };
}

/**
 * Convert `VoiceParseResponse` into editable `DraftTransactionItem[]` linked to real
 * local Category & Account IDs, marking unspoken accounts as `isAccountAutoSelected = true`.
 */
export function buildDraftItemsFromVoiceResponse(
  response: VoiceParseResponse,
  accounts: Account[],
  categories: Category[],
  defaultCurrency: string
): DraftTransactionItem[] {
  const primaryAccount: Pick<Account, 'id' | 'name' | 'currency'> =
    accounts.find((a) => a.isPrimary) ??
    accounts[0] ?? {
      id: '',
      name: 'Main Balance',
      currency: defaultCurrency,
    };

  return response.transactions.map((item) => {
    const matchedCategory =
      categories.find(
        (c) => c.name.toLowerCase() === item.category_name.toLowerCase()
      ) ??
      categories.find((c) =>
        c.name.toLowerCase().includes(item.category_name.toLowerCase())
      ) ??
      categories.find(
        (c) => c.kind === (item.type === 'income' ? 'income' : 'expense')
      ) ??
      null;

    const matchedAccount = item.account_name
      ? accounts.find(
          (a) =>
            a.name.toLowerCase() === item.account_name!.toLowerCase() ||
            a.name.toLowerCase().includes(item.account_name!.toLowerCase())
        ) ?? null
      : null;

    const matchedToAccount = item.to_account_name
      ? accounts.find(
          (a) =>
            a.name.toLowerCase() === item.to_account_name!.toLowerCase() ||
            a.name.toLowerCase().includes(item.to_account_name!.toLowerCase())
        ) ?? null
      : null;

    const resolvedAccount = matchedAccount ?? primaryAccount;

    return {
      draftId: createId('draft'),
      selected: true,
      type: item.type,
      amount: item.amount,
      amountText: String(item.amount),
      currency: item.currency || resolvedAccount.currency || defaultCurrency,
      merchantOrNote: item.merchant_or_note,
      categoryId: item.type === 'transfer' ? null : matchedCategory?.id ?? null,
      categoryName: item.type === 'transfer' ? 'Transfer' : matchedCategory?.name ?? item.category_name,
      accountId: resolvedAccount.id,
      accountName: resolvedAccount.name,
      isAccountAutoSelected: matchedAccount === null,
      toAccountId: item.type === 'transfer' ? matchedToAccount?.id ?? accounts.find((a) => a.id !== resolvedAccount.id)?.id ?? null : null,
      toAccountName: item.type === 'transfer' ? matchedToAccount?.name ?? accounts.find((a) => a.id !== resolvedAccount.id)?.name ?? null : null,
      dateIso: item.date_iso,
      tags: item.tags,
      confidence: item.confidence,
    };
  });
}

/**
 * Convert checked `DraftTransactionItem[]` into atomic `Transaction[]` ready for SQLite commit.
 */
export function draftsToCommitTransactions(
  drafts: DraftTransactionItem[],
  ledgerId: string
): Transaction[] {
  const batchId = createId('batch');
  const now = Date.now();
  return drafts
    .filter((d) => d.selected && d.amount > 0)
    .map((d, idx) => ({
      id: createId('tx'),
      ledgerId,
      type: d.type,
      amountMinor: toMinorUnits(d.amount, d.currency),
      currency: d.currency,
      accountId: d.accountId,
      toAccountId: d.type === 'transfer' ? d.toAccountId : null,
      toAmountMinor: d.type === 'transfer' ? toMinorUnits(d.amount, d.currency) : null,
      exchangeRate: 1,
      feeMinor: 0,
      categoryId: d.type === 'transfer' ? null : d.categoryId,
      note: d.merchantOrNote,
      tags: d.tags,
      dateIso: d.dateIso,
      status: 'posted',
      batchId,
      recurringTemplateId: null,
      createdAt: now + idx,
      updatedAt: now + idx,
      deletedAt: null,
    }));
}
