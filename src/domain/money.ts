import { DomainError } from './errors.js';

/** Amounts are integers in the currency's minor unit (cents). No floats for money. */
export interface Money {
  amountMinor: number;
  currency: string;
}

export function assertCurrency(code: string): string {
  const up = code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(up)) throw new DomainError('currency_invalid', `Not an ISO 4217 code: ${code}`);
  return up;
}

function assertWhole(name: string, n: number): void {
  if (!Number.isSafeInteger(n) || n < 0) throw new DomainError('amount_invalid', `${name} must be a whole number >= 0`);
}

/** rate per hour (minor units) x minutes, rounded half-up to one minor unit. */
export function amountForMinutes(rateMinorPerHour: number, minutes: number): number {
  assertWhole('rate', rateMinorPerHour);
  assertWhole('minutes', minutes);
  return Math.floor((rateMinorPerHour * minutes + 30) / 60);
}

export function addMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency) {
    throw new DomainError('currency_mismatch', `Cannot add ${a.currency} and ${b.currency} (currency mismatch)`);
  }
  return { amountMinor: a.amountMinor + b.amountMinor, currency: a.currency };
}

export function formatMinor(amountMinor: number): string {
  return (amountMinor / 100).toFixed(2);
}
