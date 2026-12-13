import { describe, expect, it } from 'vitest';
import { addMoney, amountForMinutes, assertCurrency } from '../../src/domain/money.js';
import { hoursToMinutes, roundMinutes } from '../../src/domain/time.js';
import { DomainError } from '../../src/domain/errors.js';

describe('money', () => {
  it('bills minutes at an hourly rate, half-up to the minor unit', () => {
    expect(amountForMinutes(12_000, 60)).toBe(12_000);
    expect(amountForMinutes(12_000, 6)).toBe(1_200);
    expect(amountForMinutes(10_000, 1)).toBe(167); // 166.67
    expect(amountForMinutes(9_000, 1)).toBe(150);
  });

  it('refuses negative or fractional inputs', () => {
    expect(() => amountForMinutes(-1, 10)).toThrow(DomainError);
    expect(() => amountForMinutes(100.5, 10)).toThrow(DomainError);
  });

  it('adds only the same currency', () => {
    expect(addMoney({ amountMinor: 100, currency: 'USD' }, { amountMinor: 250, currency: 'USD' })).toEqual({
      amountMinor: 350,
      currency: 'USD',
    });
    expect(() => addMoney({ amountMinor: 1, currency: 'USD' }, { amountMinor: 1, currency: 'EUR' })).toThrow(/currency/);
  });

  it('accepts ISO 4217 codes only', () => {
    expect(assertCurrency('usd')).toBe('USD');
    expect(() => assertCurrency('US')).toThrow(DomainError);
  });
});

describe('time', () => {
  it('converts decimal hours to whole minutes', () => {
    expect(hoursToMinutes(1.5)).toBe(90);
    expect(hoursToMinutes(0.1)).toBe(6);
    expect(hoursToMinutes(0.333)).toBe(20);
  });

  it('rounds up to the billing increment', () => {
    expect(roundMinutes(1, 6, 'up')).toBe(6);
    expect(roundMinutes(6, 6, 'up')).toBe(6);
    expect(roundMinutes(7, 15, 'up')).toBe(15);
    expect(roundMinutes(0, 6, 'up')).toBe(0);
  });

  it('rounds to the nearest increment', () => {
    expect(roundMinutes(7, 15, 'nearest')).toBe(0);
    expect(roundMinutes(8, 15, 'nearest')).toBe(15);
  });

  it('rejects a bad increment', () => {
    expect(() => roundMinutes(10, 0, 'up')).toThrow(DomainError);
  });
});
