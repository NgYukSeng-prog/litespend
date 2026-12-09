/**
 * Minor-unit monetary math, currency metadata, and FX conversion helpers.
 */

export interface CurrencyInfo {
  code: string;
  symbol: string;
  name: string;
  decimals: number;
}

export const SUPPORTED_CURRENCIES: Record<string, CurrencyInfo> = {
  USD: { code: 'USD', symbol: '$', name: 'US Dollar', decimals: 2 },
  MYR: { code: 'MYR', symbol: 'RM', name: 'Malaysian Ringgit', decimals: 2 },
  SGD: { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', decimals: 2 },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', decimals: 2 },
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound', decimals: 2 },
  JPY: { code: 'JPY', symbol: '¥', name: 'Japanese Yen', decimals: 0 },
  KRW: { code: 'KRW', symbol: '₩', name: 'South Korean Won', decimals: 0 },
  AUD: { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', decimals: 2 },
  CAD: { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', decimals: 2 },
  CNY: { code: 'CNY', symbol: '¥', name: 'Chinese Yuan', decimals: 2 },
  THB: { code: 'THB', symbol: '฿', name: 'Thai Baht', decimals: 2 },
  IDR: { code: 'IDR', symbol: 'Rp', name: 'Indonesian Rupiah', decimals: 0 },
  TWD: { code: 'TWD', symbol: 'NT$', name: 'New Taiwan Dollar', decimals: 0 },
  HKD: { code: 'HKD', symbol: 'HK$', name: 'Hong Kong Dollar', decimals: 2 },
  INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee', decimals: 2 },
};

export function getCurrencyInfo(code: string): CurrencyInfo {
  const upper = code.toUpperCase();
  return (
    SUPPORTED_CURRENCIES[upper] ?? {
      code: upper,
      symbol: `${upper} `,
      name: upper,
      decimals: 2,
    }
  );
}

export function getMinorFactor(currency: string): number {
  const { decimals } = getCurrencyInfo(currency);
  return Math.pow(10, decimals);
}

/** Convert a major-unit decimal number (e.g. 15.5) into integer minor units (1550). */
export function toMinorUnits(amountMajor: number, currency: string): number {
  if (!Number.isFinite(amountMajor)) {
    throw new Error(`Invalid monetary amount: ${amountMajor}`);
  }
  const factor = getMinorFactor(currency);
  return Math.round(amountMajor * factor);
}

/** Convert integer minor units (e.g. 1550) into major-unit number (15.5). */
export function fromMinorUnits(amountMinor: number, currency: string): number {
  const factor = getMinorFactor(currency);
  return amountMinor / factor;
}

/** Format minor units for display (e.g. -1550 USD -> "-$15.50"). */
export function formatMoney(
  amountMinor: number,
  currency: string,
  options?: { showSign?: boolean; compact?: boolean }
): string {
  const info = getCurrencyInfo(currency);
  const absMajor = Math.abs(fromMinorUnits(amountMinor, currency));
  const sign =
    amountMinor < 0 ? '-' : options?.showSign && amountMinor > 0 ? '+' : '';

  if (options?.compact && absMajor >= 1000) {
    const formatted =
      absMajor >= 1_000_000
        ? `${(absMajor / 1_000_000).toFixed(1)}M`
        : `${(absMajor / 1_000).toFixed(1)}K`;
    return `${sign}${info.symbol}${formatted}`;
  }

  const formattedNumber = absMajor.toLocaleString('en-US', {
    minimumFractionDigits: info.decimals,
    maximumFractionDigits: info.decimals,
  });

  return `${sign}${info.symbol}${formattedNumber}`;
}

/**
 * Convert an amount in source currency minor units to destination currency minor units
 * using an explicit exchange rate (1 unit of sourceCurrency = exchangeRate units of destCurrency).
 */
export function convertMinorUnits(
  amountMinor: number,
  fromCurrency: string,
  toCurrency: string,
  exchangeRate: number
): number {
  if (fromCurrency.toUpperCase() === toCurrency.toUpperCase()) {
    return amountMinor;
  }
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
    throw new Error(`Invalid exchange rate: ${exchangeRate}`);
  }
  const fromMajor = fromMinorUnits(amountMinor, fromCurrency);
  const toMajor = fromMajor * exchangeRate;
  return toMinorUnits(toMajor, toCurrency);
}
