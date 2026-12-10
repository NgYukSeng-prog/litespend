/**
 * Server-side Voice Parse Quota & Monthly Tier Rules
 *
 * - `free`: 5 AI Voice parses / month
 * - `plus`: 50 AI Voice parses / month
 * - `pro`: 100 AI Voice parses / month
 * - Owner Exception (`PRO_OWNER_EMAILS` / `ngyukseng2004@gmail.com`): unlimited testing bypass (`isOwnerUnlimited: true`).
 */

export type PlanTier = 'free' | 'plus' | 'pro';

export const FREE_VOICE_TRIAL_LIMIT = 5;
export const PRO_VOICE_DAILY_LIMIT = 50;

export const MONTHLY_VOICE_LIMITS: Record<PlanTier, number> = {
  free: 5,
  plus: 50,
  pro: 100,
};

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
  plan_tier?: string | null;
  voice_monthly_used_count?: number | null;
  voice_monthly_period?: string | null;
}

export interface UserPlanMeta {
  planTier: PlanTier;
  voiceMonthlyUsedCount: number;
  voiceMonthlyLimit: number;
  isOwnerUnlimited: boolean;
}

export interface QuotaCheckResult {
  allowed: boolean;
  statusCode: 200 | 403 | 429;
  code: 'OK' | 'TRIAL_EXHAUSTED' | 'DAILY_CAP_REACHED' | 'MONTHLY_CAP_REACHED';
  error?: string;
  tier: PlanTier;
  used: number;
  limit: number;
  remaining: number;
  isOwnerUnlimited: boolean;
}

export function normalizePlanTier(record: Pick<UserVoiceQuotaRecord, 'plan_tier' | 'is_pro'>): PlanTier {
  const raw = record.plan_tier?.trim().toLowerCase();
  if (raw === 'pro' || raw === 'plus' || raw === 'free') {
    return raw;
  }
  return record.is_pro ? 'pro' : 'free';
}

export function resolveUserPlanMeta(
  record: Partial<UserVoiceQuotaRecord>,
  currentDateIso = new Date().toISOString().slice(0, 10),
  email?: string | null
): UserPlanMeta {
  const isOwnerUnlimited = isUnlimitedOwnerEmail(email);
  const planTier: PlanTier = isOwnerUnlimited
    ? 'pro'
    : normalizePlanTier({ plan_tier: record.plan_tier, is_pro: Boolean(record.is_pro) });
  const currentMonth = currentDateIso.slice(0, 7);
  const voiceMonthlyUsedCount =
    record.voice_monthly_period === currentMonth
      ? Math.max(0, Number(record.voice_monthly_used_count ?? 0))
      : 0;

  return {
    planTier,
    voiceMonthlyUsedCount,
    voiceMonthlyLimit: MONTHLY_VOICE_LIMITS[planTier],
    isOwnerUnlimited,
  };
}

export function evaluateVoiceQuota(
  record: UserVoiceQuotaRecord,
  todayDateIso: string,
  email?: string | null
): QuotaCheckResult {
  const meta = resolveUserPlanMeta(record, todayDateIso, email);

  if (meta.isOwnerUnlimited) {
    return {
      allowed: true,
      statusCode: 200,
      code: 'OK',
      tier: 'pro',
      used: meta.voiceMonthlyUsedCount,
      limit: MONTHLY_VOICE_LIMITS.pro,
      remaining: MONTHLY_VOICE_LIMITS.pro,
      isOwnerUnlimited: true,
    };
  }

  // Backward-compatible fallback if monthly columns haven't been populated yet
  const usedThisMonth =
    record.voice_monthly_period != null
      ? meta.voiceMonthlyUsedCount
      : meta.planTier === 'free'
      ? Math.max(0, record.voice_trial_used_count)
      : record.voice_daily_date === todayDateIso
      ? Math.max(0, record.voice_daily_used_count)
      : 0;

  const limit = MONTHLY_VOICE_LIMITS[meta.planTier];
  if (usedThisMonth >= limit) {
    return {
      allowed: false,
      statusCode: meta.planTier === 'free' ? 403 : 429,
      code: meta.planTier === 'free' ? 'TRIAL_EXHAUSTED' : 'MONTHLY_CAP_REACHED',
      error: `Monthly AI Voice limit reached (${limit} of ${limit} parses used this month on ${meta.planTier.toUpperCase()}).`,
      tier: meta.planTier,
      used: usedThisMonth,
      limit,
      remaining: 0,
      isOwnerUnlimited: false,
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    code: 'OK',
    tier: meta.planTier,
    used: usedThisMonth,
    limit,
    remaining: Math.max(0, limit - usedThisMonth),
    isOwnerUnlimited: false,
  };
}
