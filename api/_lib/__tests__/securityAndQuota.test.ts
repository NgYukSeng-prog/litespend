import { afterEach, describe, expect, it } from 'vitest';
import {
  evaluateVoiceQuota,
  FREE_VOICE_TRIAL_LIMIT,
  PRO_VOICE_DAILY_LIMIT,
} from '../voiceQuota';
import { signSessionToken, verifySessionToken } from '../neon';
import { isDevProToggleAllowed } from '../../../src/services/entitlements';

describe('Server-Side AI Voice Quota & Abuse Protection', () => {
  it('enforces 5 lifetime parses for Free users', () => {
    const allowed = evaluateVoiceQuota(
      {
        is_pro: false,
        voice_trial_used_count: 4,
        voice_daily_used_count: 0,
        voice_daily_date: null,
      },
      '2026-12-10'
    );
    expect(allowed.allowed).toBe(true);
    expect(allowed.remaining).toBe(1);
    expect(allowed.limit).toBe(FREE_VOICE_TRIAL_LIMIT);

    const blocked = evaluateVoiceQuota(
      {
        is_pro: false,
        voice_trial_used_count: 5,
        voice_daily_used_count: 0,
        voice_daily_date: null,
      },
      '2026-12-10'
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.code).toBe('TRIAL_EXHAUSTED');
  });

  it('enforces monthly parses (50 Plus / 100 Pro) and resets on a new month', () => {
    const blockedProThisMonth = evaluateVoiceQuota(
      {
        is_pro: true,
        plan_tier: 'pro',
        voice_trial_used_count: 5,
        voice_daily_used_count: 0,
        voice_daily_date: null,
        voice_monthly_used_count: 100,
        voice_monthly_period: '2026-12',
      },
      '2026-12-10'
    );
    expect(blockedProThisMonth.allowed).toBe(false);
    expect(blockedProThisMonth.statusCode).toBe(429);
    expect(blockedProThisMonth.code).toBe('MONTHLY_CAP_REACHED');

    const resetNextMonth = evaluateVoiceQuota(
      {
        is_pro: true,
        plan_tier: 'pro',
        voice_trial_used_count: 5,
        voice_daily_used_count: 0,
        voice_daily_date: null,
        voice_monthly_used_count: 100,
        voice_monthly_period: '2026-12',
      },
      '2027-01-01'
    );
    expect(resetNextMonth.allowed).toBe(true);
    expect(resetNextMonth.used).toBe(0);
    expect(resetNextMonth.remaining).toBe(100);

    const ownerBypass = evaluateVoiceQuota(
      {
        is_pro: true,
        plan_tier: 'pro',
        voice_trial_used_count: 5,
        voice_daily_used_count: 0,
        voice_daily_date: null,
        voice_monthly_used_count: 250,
        voice_monthly_period: '2026-12',
      },
      '2026-12-10',
      'ngyukseng2004@gmail.com'
    );
    expect(ownerBypass.allowed).toBe(true);
    expect(ownerBypass.isOwnerUnlimited).toBe(true);
  });
});

describe('Session Token HMAC Security', () => {
  const originalSecret = process.env.AUTH_SECRET;
  const originalNodeEnv = process.env.NODE_ENV;
  const originalDevFlag = process.env.EXPO_PUBLIC_ENABLE_DEV_PRO;

  afterEach(() => {
    process.env.AUTH_SECRET = originalSecret;
    process.env.NODE_ENV = originalNodeEnv;
    process.env.EXPO_PUBLIC_ENABLE_DEV_PRO = originalDevFlag;
  });

  it('signs and verifies session tokens and rejects tampered tokens', () => {
    process.env.AUTH_SECRET = 'test_secret_at_least_32_characters_long';
    const token = signSessionToken({ userId: 'usr_123', email: 'ben@example.com' });
    const claims = verifySessionToken(token);
    expect(claims?.userId).toBe('usr_123');
    expect(claims?.email).toBe('ben@example.com');

    const tampered = `${token.slice(0, -4)}xxxx`;
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it('disables Dev Pro Toggle automatically in production builds', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.EXPO_PUBLIC_ENABLE_DEV_PRO;
    expect(isDevProToggleAllowed()).toBe(false);

    process.env.NODE_ENV = 'development';
    expect(isDevProToggleAllowed()).toBe(true);
  });
});
