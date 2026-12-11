/**
 * POST /api/voice-parse
 *
 * Server-side only Gemini 3.5 Flash-Lite Voice-to-Multi-Expense parser.
 * - Reads process.env.GEMINI_API_KEY and process.env.GEMINI_MODEL strictly on the server.
 * - Validates Bearer session token and enforces per-user NeonDB abuse limits (1 credit per request,
 *   even when the accuracy retry guardrail triggers):
 *     - Free tier: 5 lifetime parses (`voice_trial_used_count`)
 *     - Pro tier: 50 parses/day (`voice_daily_used_count` + `voice_daily_date`)
 */

import { ensureUsersQuotaSchema } from './_lib/db';
import {
  extractBearerToken,
  getCorsHeaders,
  getNeonSql,
  verifySessionToken,
} from './_lib/neon';
import {
  buildCompactVoiceContext,
  parseTranscriptFallbackServer,
  parseWithGeminiGuardrail,
} from './_lib/geminiVoice';
import {
  evaluateVoiceQuota,
  isUnlimitedOwnerEmail,
  MONTHLY_VOICE_LIMITS,
  normalizePlanTier,
  resolveUserPlanMeta,
  type UserVoiceQuotaRecord,
} from './_lib/voiceQuota';

interface ParseVoiceRequest {
  audio_base64?: string;
  audioBase64?: string;
  audio_mime_type?: string;
  audioMimeType?: string;
  transcript?: string;
  languageHint?: string;
  categoryNames?: string[];
  categories?: Array<{ name: string; kind?: string }>;
  accountNames?: string[];
  accounts?: Array<{ name: string; type?: string; currency?: string }>;
  defaultCurrency?: string;
  default_currency?: string;
  localDate?: string;
  current_date?: string;
}

const MAX_AUDIO_BASE64_BYTES = 2 * 1024 * 1024;
const MAX_TRANSCRIPT_CHARS = 4000;

function getUtcDateIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function OPTIONS(req: Request) {
  return new Response('ok', { headers: getCorsHeaders(req) });
}

export async function POST(req: Request) {
  const headers = getCorsHeaders(req);

  const token = extractBearerToken(req);
  const claims = token ? verifySessionToken(token) : null;
  if (!claims) {
    return new Response(
      JSON.stringify({
        error: 'Authentication required to use AI Voice parsing.',
        code: 'UNAUTHORIZED',
      }),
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
    const rawAudioBase64 = body.audio_base64 ?? body.audioBase64;
    const rawAudioMimeType = body.audio_mime_type ?? body.audioMimeType;
    if (!rawAudioBase64 && !body.transcript?.trim()) {
      return new Response(
        JSON.stringify({ error: 'Provide either audioBase64 or transcript.' }),
        { status: 400, headers }
      );
    }
    if (rawAudioBase64 && rawAudioBase64.length > MAX_AUDIO_BASE64_BYTES) {
      return new Response(
        JSON.stringify({ error: 'Audio recording too large. Keep clips under 20 seconds (<= 2 MB).' }),
        { status: 413, headers }
      );
    }
    if (body.transcript && body.transcript.length > MAX_TRANSCRIPT_CHARS) {
      return new Response(
        JSON.stringify({ error: 'Transcript exceeds maximum allowed length.' }),
        { status: 413, headers }
      );
    }

    const sql = getNeonSql();
    await ensureUsersQuotaSchema(sql);
    const todayUtc = getUtcDateIso();
    const currentMonth = todayUtc.slice(0, 7);

    const userRows = (await sql`
      SELECT is_pro, voice_trial_used_count, voice_daily_used_count, voice_daily_date, plan_tier, voice_monthly_used_count, voice_monthly_period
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

    const ownerPro = isUnlimitedOwnerEmail(claims.email);
    const quotaCheck = evaluateVoiceQuota(userRow, todayUtc, claims.email);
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

    // Reserve 1 monthly quota credit for non-owner users before calling Gemini
    const activeTier = normalizePlanTier(userRow);
    const monthlyLimit = MONTHLY_VOICE_LIMITS[activeTier];
    let reservedRows: UserVoiceQuotaRecord[] = [userRow];
    if (ownerPro) {
      if (!userRow.is_pro) {
        await sql`UPDATE public.users SET is_pro = true, plan_tier = 'pro' WHERE id = ${claims.userId}`;
      }
      reservedRows = [
        {
          ...userRow,
          is_pro: true,
          plan_tier: 'pro',
        },
      ];
    } else {
      reservedRows = (await sql`
        UPDATE public.users
        SET
          voice_monthly_used_count = CASE
            WHEN voice_monthly_period = ${currentMonth} THEN voice_monthly_used_count + 1
            ELSE 1
          END,
          voice_monthly_period = ${currentMonth},
          voice_trial_used_count = CASE
            WHEN ${activeTier} = 'free' THEN voice_trial_used_count + 1
            ELSE voice_trial_used_count
          END
        WHERE id = ${claims.userId}
          AND (voice_monthly_period IS DISTINCT FROM ${currentMonth} OR voice_monthly_used_count < ${monthlyLimit})
        RETURNING is_pro, voice_trial_used_count, voice_daily_used_count, voice_daily_date, plan_tier, voice_monthly_used_count, voice_monthly_period
      `) as UserVoiceQuotaRecord[];
    }

    if (reservedRows.length === 0) {
      const refreshed = evaluateVoiceQuota(userRow, todayUtc, claims.email);
      return new Response(
        JSON.stringify({
          error: refreshed.error ?? 'Voice quota exceeded.',
          code: refreshed.code,
        }),
        { status: activeTier === 'free' ? 403 : 429, headers }
      );
    }

    const compactInput = buildCompactVoiceContext(body);
    const result = await parseWithGeminiGuardrail({
      apiKey: geminiApiKey,
      input: compactInput,
    });

    if (!result.ok || !result.data) {
      if (!ownerPro) {
        try {
          await sql`
            UPDATE public.users
            SET voice_monthly_used_count = GREATEST(0, voice_monthly_used_count - 1)
            WHERE id = ${claims.userId} AND voice_monthly_period = ${currentMonth}
          `;
        } catch {
          // Best-effort rollback
        }
      }
      return new Response(
        JSON.stringify({ error: 'Gemini AI parsing error.', details: result.errorText }),
        { status: 502, headers }
      );
    }

    let finalData = result.data;
    const effectiveTranscript = (
      finalData.original_transcript ||
      compactInput.transcript ||
      ''
    ).trim();
    if (finalData.transactions.length === 0 && effectiveTranscript) {
      const serverFallback = parseTranscriptFallbackServer(effectiveTranscript, compactInput);
      if (serverFallback.transactions.length > 0) {
        finalData = serverFallback;
      }
    }

    const afterQuota = evaluateVoiceQuota(reservedRows[0], todayUtc, claims.email);
    const planMeta = resolveUserPlanMeta(reservedRows[0], todayUtc, claims.email);
    return new Response(
      JSON.stringify({
        ...finalData,
        transcript: finalData.original_transcript,
        meta: {
          model: result.modelUsed,
          retried: result.retried,
        },
        ...planMeta,
        quota: {
          tier: afterQuota.tier,
          used: afterQuota.used,
          limit: afterQuota.limit,
          remaining: afterQuota.remaining,
          isOwnerUnlimited: afterQuota.isOwnerUnlimited,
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
