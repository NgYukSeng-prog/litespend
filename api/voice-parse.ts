/**
 * POST /api/voice-parse
 *
 * Server-side only Gemini 2.5 Flash Voice-to-Multi-Expense parser.
 * - Reads process.env.GEMINI_API_KEY strictly on the server.
 * - Validates Bearer session token and enforces per-user NeonDB abuse limits:
 *     - Free tier: 5 lifetime parses (`voice_trial_used_count`)
 *     - Pro tier: 50 parses/day (`voice_daily_used_count` + `voice_daily_date`)
 */

import {
  extractBearerToken,
  getCorsHeaders,
  getNeonSql,
  verifySessionToken,
} from './_lib/neon';
import {
  evaluateVoiceQuota,
  FREE_VOICE_TRIAL_LIMIT,
  PRO_VOICE_DAILY_LIMIT,
  type UserVoiceQuotaRecord,
} from './_lib/voiceQuota';

interface ParseVoiceRequest {
  audio_base64?: string;
  audio_mime_type?: string;
  transcript?: string;
  categories?: Array<{ name: string; kind: 'expense' | 'income' }>;
  accounts?: Array<{ name: string; type: string; currency: string }>;
  default_currency?: string;
  current_date?: string;
}

const MAX_AUDIO_BASE64_BYTES = 6 * 1024 * 1024; // ~4.5 MB audio guard
const MAX_TRANSCRIPT_CHARS = 4000;

const RESPONSE_SCHEMA = {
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

function getUtcDateIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function OPTIONS(req: Request) {
  return new Response('ok', { headers: getCorsHeaders(req) });
}

export async function POST(req: Request) {
  const headers = getCorsHeaders(req);

  // 1. Authenticate caller
  const token = extractBearerToken(req);
  const claims = token ? verifySessionToken(token) : null;
  if (!claims) {
    return new Response(
      JSON.stringify({ error: 'Authentication required to use AI Voice parsing.', code: 'UNAUTHORIZED' }),
      { status: 401, headers }
    );
  }

  try {
    const geminiApiKey = process.env.GEMINI_API_KEY;
    if (!geminiApiKey) {
      return new Response(
        JSON.stringify({ error: 'GEMINI_API_KEY is not configured on the server.' }),
        { status: 500, headers }
      );
    }

    const body = (await req.json()) as ParseVoiceRequest;
    if (!body.audio_base64 && !body.transcript?.trim()) {
      return new Response(
        JSON.stringify({ error: 'Provide either audio_base64 or transcript.' }),
        { status: 400, headers }
      );
    }
    if (body.audio_base64 && body.audio_base64.length > MAX_AUDIO_BASE64_BYTES) {
      return new Response(
        JSON.stringify({ error: 'Audio recording too large. Keep clips under ~2 minutes.' }),
        { status: 413, headers }
      );
    }
    if (body.transcript && body.transcript.length > MAX_TRANSCRIPT_CHARS) {
      return new Response(
        JSON.stringify({ error: 'Transcript exceeds maximum allowed length.' }),
        { status: 413, headers }
      );
    }

    // 2. Enforce & reserve NeonDB server-side quota atomically
    const sql = getNeonSql();
    const todayUtc = getUtcDateIso();

    const userRows = (await sql`
      SELECT is_pro, voice_trial_used_count, voice_daily_used_count, voice_daily_date
      FROM public.users
      WHERE id = ${claims.userId}
      LIMIT 1
    `) as UserVoiceQuotaRecord[];

    const userRow = userRows[0];
    if (!userRow) {
      return new Response(JSON.stringify({ error: 'User account not found.' }), {
        status: 401,
        headers,
      });
    }

    const quotaCheck = evaluateVoiceQuota(userRow, todayUtc);
    if (!quotaCheck.allowed) {
      return new Response(
        JSON.stringify({
          error: quotaCheck.error,
          code: quotaCheck.code,
          quota: {
            tier: quotaCheck.tier,
            used: quotaCheck.used,
            limit: quotaCheck.limit,
            remaining: quotaCheck.remaining,
          },
        }),
        { status: quotaCheck.statusCode, headers }
      );
    }

    // Atomic conditional increment BEFORE upstream LLM call to prevent concurrent abuse
    let reservedRows: UserVoiceQuotaRecord[] = [];
    if (userRow.is_pro) {
      reservedRows = (await sql`
        UPDATE public.users
        SET
          voice_daily_used_count = CASE
            WHEN voice_daily_date = ${todayUtc} THEN voice_daily_used_count + 1
            ELSE 1
          END,
          voice_daily_date = ${todayUtc}
        WHERE id = ${claims.userId}
          AND is_pro = true
          AND (voice_daily_date IS DISTINCT FROM ${todayUtc} OR voice_daily_used_count < ${PRO_VOICE_DAILY_LIMIT})
        RETURNING is_pro, voice_trial_used_count, voice_daily_used_count, voice_daily_date
      `) as UserVoiceQuotaRecord[];
    } else {
      reservedRows = (await sql`
        UPDATE public.users
        SET voice_trial_used_count = voice_trial_used_count + 1
        WHERE id = ${claims.userId}
          AND is_pro = false
          AND voice_trial_used_count < ${FREE_VOICE_TRIAL_LIMIT}
        RETURNING is_pro, voice_trial_used_count, voice_daily_used_count, voice_daily_date
      `) as UserVoiceQuotaRecord[];
    }

    if (reservedRows.length === 0) {
      const refreshed = evaluateVoiceQuota(userRow, todayUtc);
      return new Response(
        JSON.stringify({
          error: refreshed.error ?? 'Voice quota exceeded.',
          code: refreshed.code,
        }),
        { status: userRow.is_pro ? 429 : 403, headers }
      );
    }

    const rollbackReservation = async () => {
      try {
        if (userRow.is_pro) {
          await sql`
            UPDATE public.users
            SET voice_daily_used_count = GREATEST(0, voice_daily_used_count - 1)
            WHERE id = ${claims.userId} AND voice_daily_date = ${todayUtc}
          `;
        } else {
          await sql`
            UPDATE public.users
            SET voice_trial_used_count = GREATEST(0, voice_trial_used_count - 1)
            WHERE id = ${claims.userId}
          `;
        }
      } catch {
        // Best-effort rollback
      }
    };

    const categories = Array.isArray(body.categories) ? body.categories : [];
    const accounts = Array.isArray(body.accounts) ? body.accounts : [];
    const defaultCurrency = body.default_currency ?? 'USD';
    const currentDate = body.current_date ?? todayUtc;

    const categoryList = categories.map((c) => `${c.name} (${c.kind})`).join(', ');
    const accountList = accounts.map((a) => `${a.name} [${a.type}, ${a.currency}]`).join(', ');

    const systemPrompt = `You are LiteSpend's strict double-entry financial voice parser.
Given an audio recording or transcript of 1 to 15+ personal finance items, split the speech into an array of individual structured transactions.

CONTEXT:
- User local date (today): ${currentDate}
- Default currency: ${defaultCurrency}
- User's existing categories: ${categoryList || 'Dining, Coffee & Drinks, Groceries, Transport, Shopping, Bills & Utilities, Other, Salary'}
- User's existing accounts: ${accountList || 'Cash Wallet, Main Bank, E-Wallet, Credit Card'}

RULES:
1. Segment every distinct item into its own transaction (including "bought X and Y for $2 and $5" -> 2 items).
2. Types: "expense", "income", "transfer" (between own accounts), "reimbursement" (friend paid user back for shared expense).
3. Handle filler words and inline self-corrections (e.g. "20, actually make that 25" -> 25).
4. Resolve relative dates ("yesterday", "last Friday") into YYYY-MM-DD using ${currentDate} as today.
5. Summarize merchant_or_note cleanly (e.g. "Coffee", "Name Card") without filler phrases.
6. Match category_name to user's existing categories and account_name to user's accounts (or null if unspoken).`;

    const parts: Array<Record<string, unknown>> = [];
    if (body.audio_base64) {
      parts.push({
        inlineData: {
          mimeType: body.audio_mime_type ?? 'audio/m4a',
          data: body.audio_base64,
        },
      });
      parts.push({ text: 'Transcribe and extract all financial transactions as JSON.' });
    } else {
      parts.push({ text: `Transcript:\n"""\n${body.transcript}\n"""` });
    }

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        geminiApiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
            responseSchema: RESPONSE_SCHEMA,
          },
        }),
      }
    );

    if (!res.ok) {
      await rollbackReservation();
      const errDetail = await res.text();
      return new Response(
        JSON.stringify({ error: 'Gemini AI parsing error.', details: errDetail }),
        { status: 502, headers }
      );
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      await rollbackReservation();
      return new Response(JSON.stringify({ error: 'Empty Gemini response.' }), {
        status: 502,
        headers,
      });
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const afterQuota = evaluateVoiceQuota(reservedRows[0], todayUtc);

    return new Response(
      JSON.stringify({
        ...parsed,
        quota: {
          tier: afterQuota.tier,
          used: afterQuota.used,
          limit: afterQuota.limit,
          remaining: afterQuota.remaining,
        },
      }),
      { status: 200, headers }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Parse failed' }),
      { status: 500, headers }
    );
  }
}
