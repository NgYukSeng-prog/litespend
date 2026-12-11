/**
 * Gemini 3.5 Flash-Lite Voice Parser with Cost-Optimized Thinking & Accuracy Guardrail
 *
 * - Default model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
 * - First pass: lowest supported thinkingLevel ('MINIMAL') to minimize token cost
 * - Accuracy guardrail: if transactions.length === 0, any amount <= 0, or any confidence === 'low',
 *   automatically runs ONE retry with higher thinkingLevel ('HIGH') without charging extra quota.
 * - Compact input tokens: strips IDs, colors, icons, and metadata, passing only categoryNames[],
 *   accountNames[], defaultCurrency, and localDate.
 */

export const DEFAULT_GEMINI_MODEL = 'gemini-3.1-flash-lite';
export const FIRST_PASS_THINKING_LEVEL = 'MINIMAL';
export const RETRY_THINKING_LEVEL = 'HIGH';

export interface CompactVoiceInput {
  audioBase64?: string;
  audioMimeType?: string;
  transcript?: string;
  languageHint?: string;
  categoryNames: string[];
  accountNames: string[];
  defaultCurrency: string;
  localDate: string;
}

export interface ParsedVoiceTx {
  type: 'expense' | 'income' | 'transfer' | 'reimbursement';
  amount: number;
  currency: string;
  merchant_or_note: string;
  category_name: string;
  account_name: string | null;
  to_account_name: string | null;
  date_iso: string;
  tags: string[];
  confidence: 'high' | 'medium' | 'low';
}

export interface GeminiVoiceResult {
  original_transcript: string;
  transactions: ParsedVoiceTx[];
  warnings: string[];
}

export const VOICE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: ['original_transcript', 'transactions', 'warnings'],
  properties: {
    original_transcript: { type: 'STRING' },
    transactions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: [
          'type',
          'amount',
          'currency',
          'merchant_or_note',
          'category_name',
          'account_name',
          'to_account_name',
          'date_iso',
          'tags',
          'confidence',
        ],
        properties: {
          type: { type: 'STRING', enum: ['expense', 'income', 'transfer', 'reimbursement'] },
          amount: { type: 'NUMBER' },
          currency: { type: 'STRING' },
          merchant_or_note: { type: 'STRING' },
          category_name: { type: 'STRING' },
          account_name: { type: 'STRING', nullable: true },
          to_account_name: { type: 'STRING', nullable: true },
          date_iso: { type: 'STRING' },
          tags: { type: 'ARRAY', items: { type: 'STRING' } },
          confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
        },
      },
    },
    warnings: { type: 'ARRAY', items: { type: 'STRING' } },
  },
};

/**
 * Strip IDs, colors, icons, balances, and other metadata so Gemini receives only compact names.
 */
export function buildCompactVoiceContext(raw: {
  audio_base64?: string;
  audioBase64?: string;
  audio_mime_type?: string;
  audioMimeType?: string;
  transcript?: string;
  languageHint?: string;
  categoryNames?: unknown[];
  categories?: Array<{ name?: unknown }>;
  accountNames?: unknown[];
  accounts?: Array<{ name?: unknown }>;
  defaultCurrency?: string;
  default_currency?: string;
  localDate?: string;
  current_date?: string;
}): CompactVoiceInput {
  const categoryNames = Array.isArray(raw.categoryNames)
    ? raw.categoryNames.map((n) => String(n).trim()).filter(Boolean)
    : Array.isArray(raw.categories)
    ? raw.categories.map((c) => String(c?.name ?? '').trim()).filter(Boolean)
    : [];

  const accountNames = Array.isArray(raw.accountNames)
    ? raw.accountNames.map((n) => String(n).trim()).filter(Boolean)
    : Array.isArray(raw.accounts)
    ? raw.accounts.map((a) => String(a?.name ?? '').trim()).filter(Boolean)
    : [];

  const rawMime = (raw.audio_mime_type ?? raw.audioMimeType ?? 'audio/m4a').split(';')[0].trim();

  return {
    audioBase64: raw.audio_base64 ?? raw.audioBase64,
    audioMimeType: rawMime || 'audio/m4a',
    transcript: raw.transcript,
    languageHint: raw.languageHint,
    categoryNames,
    accountNames,
    defaultCurrency: (raw.defaultCurrency ?? raw.default_currency ?? 'USD').toUpperCase(),
    localDate: raw.localDate ?? raw.current_date ?? new Date().toISOString().slice(0, 10),
  };
}

/**
 * Accuracy guardrail check: trigger retry when output is empty, has non-positive amounts,
 * or any item is flagged with low confidence.
 */
export function needsAccuracyRetry(parsed: GeminiVoiceResult | null): boolean {
  if (!parsed || !Array.isArray(parsed.transactions)) return true;
  if (parsed.transactions.length === 0) return true;
  return parsed.transactions.some(
    (tx) =>
      !Number.isFinite(tx.amount) ||
      tx.amount <= 0 ||
      tx.confidence === 'low'
  );
}

function buildSystemPrompt(input: CompactVoiceInput): string {
  const cats = input.categoryNames.join(', ') || 'Dining, Coffee & Drinks, Groceries, Transport, Shopping, Bills & Utilities, Other, Salary';
  const accs = input.accountNames.join(', ') || 'Main Wallet';

  return `LiteSpend double-entry voice parser. Date: ${input.localDate}. Currency: ${input.defaultCurrency}.
Categories: ${cats}. Accounts: ${accs}.
CRITICAL: Every spoken phrase in the Voice Logger is an instruction to log a transaction right now. NEVER skip or return 0 items because the user says "I want to...", "I'd like to...", "put ... into/to...", "transfer...", or "save...".
Treat savings allocations like "I want to put 500 ringgit to my saving" or "save 500 ringgit" as valid transactions (type: "expense" so it deducts from spendable balance, merchant_or_note: "Saving", amount: 500).
Auto-detect English, Chinese (Simplified/Traditional, Mandarin/Cantonese), Bahasa Melayu, or mixed Manglish (including spoken numbers like "five ringgit", "五块", "lima ringgit").
Understand Malaysian currency words (ringgit, RM, buck, 块, 令吉) and ignore phonetic mishearings of "ringgit" after a number ("and get", "in get", "ring it", "bring it")—never include currency words or misheard currency fragments in the title.
Put detected speech in original_transcript. Extract 1-15+ transactions (expense, income, transfer, reimbursement), resolving relative dates & self-corrections ("20, actually 25" -> 25).
merchant_or_note MUST be a clean, concise 1-2 word title for only the core item/purpose—strip all filler verbs, pronouns, and prepositions ("I want to put", "I have spent", "paid for", "bought", "get for my", "for my", "to my", "into my", "on", "at").
Examples:
- "I want to put 500 ringgit to my saving" -> merchant_or_note: "Saving", amount: 500, type: "expense", category_name: "Other"
- "I have spent 500 ringgit for my saving" -> merchant_or_note: "Saving", amount: 500, type: "expense"
- "I have spent 500 and get for my saving" -> merchant_or_note: "Saving", amount: 500, type: "expense"
- "Bought 15 ringgit chicken rice for lunch" -> merchant_or_note: "Chicken Rice", amount: 15, type: "expense"
Match closest category_name from Categories ("Other" only if none fit); account_name from Accounts (null if unspoken).`;
}

async function invokeGeminiPass(params: {
  apiKey: string;
  model: string;
  thinkingLevel: string;
  input: CompactVoiceInput;
  fetchImpl: typeof fetch;
}): Promise<{ ok: boolean; status: number; data?: GeminiVoiceResult; errorText?: string }> {
  const parts: Array<Record<string, unknown>> = [];
  if (params.input.audioBase64) {
    parts.push({
      inlineData: {
        mimeType: params.input.audioMimeType ?? 'audio/m4a',
        data: params.input.audioBase64,
      },
    });
    parts.push({ text: 'Transcribe and extract all financial transactions as JSON.' });
  } else {
    parts.push({ text: `Transcript:\n"""\n${params.input.transcript}\n"""` });
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model
  )}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const res = await params.fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: buildSystemPrompt(params.input) }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: VOICE_RESPONSE_SCHEMA,
        thinkingConfig: {
          thinkingLevel: params.thinkingLevel,
        },
      },
    }),
  });

  if (!res.ok) {
    const errorText = await res.text();
    return { ok: false, status: res.status, errorText };
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    return { ok: false, status: 502, errorText: 'Empty Gemini response.' };
  }

  try {
    const rawObj = JSON.parse(rawText) as Record<string, unknown>;
    const rawItems = Array.isArray(rawObj.transactions)
      ? rawObj.transactions
      : Array.isArray(rawObj.items)
      ? rawObj.items
      : [];
    const parsed: GeminiVoiceResult = {
      original_transcript:
        typeof rawObj.original_transcript === 'string'
          ? rawObj.original_transcript
          : typeof rawObj.transcript === 'string'
          ? rawObj.transcript
          : '',
      transactions: rawItems as ParsedVoiceTx[],
      warnings: Array.isArray(rawObj.warnings) ? rawObj.warnings.map(String) : [],
    };
    return { ok: true, status: 200, data: parsed };
  } catch {
    return { ok: false, status: 502, errorText: 'Invalid JSON returned by Gemini.' };
  }
}

/**
 * Execute Gemini voice parsing with 2-stage thinkingLevel guardrail:
 * 1. First pass at MINIMAL thinkingLevel.
 * 2. If empty, amount <= 0, or confidence === 'low', run ONE retry at HIGH thinkingLevel.
 */
export async function parseWithGeminiGuardrail(params: {
  apiKey: string;
  input: CompactVoiceInput;
  model?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  ok: boolean;
  status: number;
  data?: GeminiVoiceResult;
  errorText?: string;
  retried: boolean;
  modelUsed: string;
}> {
  const model = params.model || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
  const fetchImpl = params.fetchImpl ?? fetch;

  const firstPass = await invokeGeminiPass({
    apiKey: params.apiKey,
    model,
    thinkingLevel: FIRST_PASS_THINKING_LEVEL,
    input: params.input,
    fetchImpl,
  });

  if (!firstPass.ok) {
    return {
      ok: false,
      status: firstPass.status,
      errorText: firstPass.errorText,
      retried: false,
      modelUsed: model,
    };
  }

  if (!needsAccuracyRetry(firstPass.data ?? null)) {
    return {
      ok: true,
      status: 200,
      data: firstPass.data,
      retried: false,
      modelUsed: model,
    };
  }

  // Accuracy guardrail: ONE retry with higher thinkingLevel (no extra quota charge)
  const retryPass = await invokeGeminiPass({
    apiKey: params.apiKey,
    model,
    thinkingLevel: RETRY_THINKING_LEVEL,
    input: params.input,
    fetchImpl,
  });

  if (retryPass.ok && retryPass.data && retryPass.data.transactions.length > 0) {
    return {
      ok: true,
      status: 200,
      data: retryPass.data,
      retried: true,
      modelUsed: model,
    };
  }

  // Fallback to first pass if retry failed or produced fewer items
  return {
    ok: true,
    status: 200,
    data: firstPass.data,
    retried: true,
    modelUsed: model,
  };
}

/**
 * Lightweight, dependency-free server fallback when Gemini returns 0 items for a
 * non-empty transcript that clearly contains monetary amounts.
 */
export function parseTranscriptFallbackServer(
  transcript: string,
  input: CompactVoiceInput
): GeminiVoiceResult {
  const clean = transcript.trim();
  if (!clean) {
    return { original_transcript: '', transactions: [], warnings: [] };
  }
  const clauses = clean
    .split(/\s*(?:,|;|[.!?]+|\band\s+(?=(?:i\s+)?(?:want\s+to|spent|bought|paid|put|save|RM|\$|\d)))\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const transactions: ParsedVoiceTx[] = [];
  for (const clause of clauses) {
    const numMatch = clause.match(/(?:rm|\$|sgd|usd)?\s*(\d+(?:\.\d{1,2})?)/i);
    if (!numMatch) continue;
    const amount = Number(numMatch[1]);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    let title = clause
      .replace(/(?:rm|\$|sgd|usd)?\s*\d+(?:\.\d{1,2})?\s*(?:ringgit|rm|dollars?|bucks?|and\s+get|in\s+get)?/gi, '')
      .replace(/\b(?:i\s+want\s+to\s+put|want\s+to\s+put|i\s+have\s+spent|i\s+spent|i\s+bought|i\s+paid|put|spent|bought|paid|for\s+my|to\s+my|into\s+my|for|to|my|on|at)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!title) title = 'Expense';
    title = title
      .split(' ')
      .slice(0, 3)
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
      .join(' ');

    const lower = clause.toLowerCase();
    const matchedCat =
      input.categoryNames.find((c) => lower.includes(c.toLowerCase())) ??
      (/\b(coffee|latte|tea|kopi|teh|drink)\b/.test(lower)
        ? input.categoryNames.find((c) => /coffee|drink/i.test(c))
        : /\b(bread|grocer|vegetable|milk|egg|yogurt)\b/.test(lower)
        ? input.categoryNames.find((c) => /grocer/i.test(c))
        : /\b(lunch|dinner|breakfast|chicken\s*rice|food|meal)\b/.test(lower)
        ? input.categoryNames.find((c) => /dining/i.test(c))
        : undefined) ??
      'Other';

    transactions.push({
      type: 'expense',
      amount,
      currency: input.defaultCurrency,
      merchant_or_note: title,
      category_name: matchedCat,
      account_name: null,
      to_account_name: null,
      date_iso: input.localDate,
      tags: [],
      confidence: 'medium',
    });
  }

  return {
    original_transcript: clean,
    transactions,
    warnings: [],
  };
}
