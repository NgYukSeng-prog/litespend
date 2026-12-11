import { describe, expect, it } from 'vitest';
import { buildOnboardingPayload, parseNonNegativeAmount } from '../onboardingSetup';

describe('buildOnboardingPayload', () => {
  it('initializes a single Main Balance account with starting balance and optional monthly income', () => {
    const payload = buildOnboardingPayload({
      currency: 'MYR',
      startingBalanceStr: '2000',
      monthlyIncomeStr: '4500.50',
      skipped: false,
    });

    expect(payload.currency).toBe('MYR');
    expect(payload.monthlyIncomeMinor).toBe(450050);
    expect(payload.starterAccounts).toHaveLength(1);
    expect(payload.starterAccounts[0]).toMatchObject({
      name: 'Main Balance',
      type: 'cash',
      balanceMinor: 200000,
      creditLimitMinor: null,
    });
  });

  it('defaults starting balance to 0 and clears monthly income when skipped or blank', () => {
    const skippedPayload = buildOnboardingPayload({
      currency: 'MYR',
      startingBalanceStr: '999',
      monthlyIncomeStr: '5000',
      skipped: true,
    });

    expect(skippedPayload.starterAccounts).toHaveLength(1);
    expect(skippedPayload.starterAccounts[0].balanceMinor).toBe(0);
    expect(skippedPayload.monthlyIncomeMinor).toBeNull();

    const blankPayload = buildOnboardingPayload({
      currency: 'MYR',
      startingBalanceStr: '',
      monthlyIncomeStr: '',
    });

    expect(blankPayload.starterAccounts).toHaveLength(1);
    expect(blankPayload.starterAccounts[0].balanceMinor).toBe(0);
    expect(blankPayload.monthlyIncomeMinor).toBeNull();
  });

  it('safely ignores commas and non-positive values', () => {
    expect(parseNonNegativeAmount('1,250.75')).toBe(1250.75);
    expect(parseNonNegativeAmount('-50')).toBe(0);
    expect(parseNonNegativeAmount('abc')).toBe(0);
  });
});
