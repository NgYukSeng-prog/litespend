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

  it('enforces 50 daily parses for Pro users and resets on a new day', () => {
    const blockedToday = evaluateVoiceQuota(
      {
        is_pro: true,
        voice_trial_used_count: 5,
        voice_daily_used_count: PRO_VOICE_DAILY_LIMIT,
        voice_daily_date: '2026-12-10',
      },
      '2026-12-10'
    );
    expect(blockedToday.allowed).toBe(false);
    expect(blockedToday.statusCode).toBe(429);
    expect(blockedToday.code).toBe('DAILY_CAP_REACHED');

    const resetNextDay = evaluateVoiceQuota(
      {
        is_pro: true,
        voice_trial_used_count: 5,
        voice_daily_used_count: PRO_VOICE_DAILY_LIMIT,
        voice_daily_date: '2026-12-10',
      },
      '2026-12-11'
    );
    expect(resetNextDay.allowed).toBe(true);
    expect(resetNextDay.used).toBe(0);
    expect(resetNextDay.remaining).toBe(PRO_VOICE_DAILY_LIMIT);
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
