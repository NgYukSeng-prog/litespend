import { toMinorUnits } from '../../domain/accounting/money';
import type { AccountType } from '../../types/domain';

export interface OnboardingStarterAccountInput {
  name: string;
  type: AccountType;
  balanceMinor: number;
  statementDay?: number | null;
  dueDay?: number | null;
  creditLimitMinor?: number | null;
  icon: string;
  color: string;
}

export interface OnboardingPayload {
  currency: string;
  monthlyIncomeMinor: number | null;
  starterAccounts: OnboardingStarterAccountInput[];
}

export function parseNonNegativeAmount(raw: string): number {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return num;
}

/**
 * Builds the onboarding completion payload with a single default primary account
 * ("Main Balance") and optional baseline monthly income.
 */
export function buildOnboardingPayload(params: {
  currency: string;
  startingBalanceStr: string;
  monthlyIncomeStr: string;
  skipped?: boolean;
}): OnboardingPayload {
  const startingMajor = params.skipped ? 0 : parseNonNegativeAmount(params.startingBalanceStr);
  const incomeMajor = params.skipped ? 0 : parseNonNegativeAmount(params.monthlyIncomeStr);

  return {
    currency: params.currency,
    monthlyIncomeMinor: incomeMajor > 0 ? toMinorUnits(incomeMajor, params.currency) : null,
    starterAccounts: [
      {
        name: 'Main Balance',
        type: 'cash',
        balanceMinor: toMinorUnits(startingMajor, params.currency),
        statementDay: null,
        dueDay: null,
        creditLimitMinor: null,
        icon: 'wallet',
        color: '#7CC4A8',
      },
    ],
  };
}
