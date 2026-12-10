/**
 * Server-side Voice Parse Quota & Abuse Protection Rules
 *
 * - Free tier: max 5 lifetime AI voice parses (tracked in NeonDB `users.voice_trial_used_count`).
 * - Pro tier: fair-use cap of 50 AI voice parses per UTC day (tracked in `users.voice_daily_used_count` + `voice_daily_date`).
 */

export const FREE_VOICE_TRIAL_LIMIT = 5;
export const PRO_VOICE_DAILY_LIMIT = 50;
const DEFAULT_PRO_OWNER_EMAILS = ['ngyukseng2004@gmail.com'];

export function isUnlimitedOwnerEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  const raw = process.env.PRO_OWNER_EMAILS?.trim();
  const allowList = raw
    ? raw
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    : DEFAULT_PRO_OWNER_EMAILS;
  return allowList.includes(normalized);
}

export interface UserVoiceQuotaRecord {
  is_pro: boolean;
  voice_trial_used_count: number;
  voice_daily_used_count: number;
  voice_daily_date: string | null;
}

export interface QuotaCheckResult {
  allowed: boolean;
  statusCode: 200 | 403 | 429;
  code: 'OK' | 'TRIAL_EXHAUSTED' | 'DAILY_CAP_REACHED';
  error?: string;
  tier: 'pro' | 'free';
  used: number;
  limit: number;
  remaining: number;
}

export function evaluateVoiceQuota(
  record: UserVoiceQuotaRecord,
  todayDateIso: string,
  email?: string | null
): QuotaCheckResult {
  if (isUnlimitedOwnerEmail(email)) {
    return {
      allowed: true,
      statusCode: 200,
      code: 'OK',
      tier: 'pro',
      used: 0,
      limit: 999999,
      remaining: 999999,
    };
  }

  if (record.is_pro) {
    const usedToday =
      record.voice_daily_date === todayDateIso ? record.voice_daily_used_count : 0;
    if (usedToday >= PRO_VOICE_DAILY_LIMIT) {
      return {
        allowed: false,
        statusCode: 429,
        code: 'DAILY_CAP_REACHED',
        error: `Daily fair-use limit reached (${PRO_VOICE_DAILY_LIMIT} AI voice parses per day). Please try again tomorrow.`,
        tier: 'pro',
        used: usedToday,
        limit: PRO_VOICE_DAILY_LIMIT,
        remaining: 0,
      };
    }
    return {
      allowed: true,
      statusCode: 200,
      code: 'OK',
      tier: 'pro',
      used: usedToday,
      limit: PRO_VOICE_DAILY_LIMIT,
      remaining: Math.max(0, PRO_VOICE_DAILY_LIMIT - usedToday),
    };
  }

  const trialUsed = Math.max(0, record.voice_trial_used_count);
  if (trialUsed >= FREE_VOICE_TRIAL_LIMIT) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'TRIAL_EXHAUSTED',
      error: `Free trial limit reached (${FREE_VOICE_TRIAL_LIMIT} of ${FREE_VOICE_TRIAL_LIMIT} AI voice parses used). Upgrade to LiteSpend Pro for unlimited access.`,
      tier: 'free',
      used: trialUsed,
      limit: FREE_VOICE_TRIAL_LIMIT,
      remaining: 0,
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    code: 'OK',
    tier: 'free',
    used: trialUsed,
    limit: FREE_VOICE_TRIAL_LIMIT,
    remaining: Math.max(0, FREE_VOICE_TRIAL_LIMIT - trialUsed),
  };
}
