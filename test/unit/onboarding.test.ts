import { describe, expect, it } from 'vitest';
import { normalizeIntake } from '../../src/domain/onboarding.js';
import { DomainError } from '../../src/domain/errors.js';

describe('normalizeIntake', () => {
  it('cleans the intake into a new client', () => {
    expect(
      normalizeIntake({
        companyName: '  Acme   Studio ',
        contactName: 'Jo Park',
        email: ' Jo@Acme.COM ',
        currency: 'usd',
        hourlyRate: 120,
        projects: [{ name: 'Website', budgetHours: 40 }],
      }),
    ).toEqual({
      name: 'Acme Studio',
      contactName: 'Jo Park',
      email: 'jo@acme.com',
      currency: 'USD',
      defaultRateMinor: 12_000,
      projects: [{ name: 'Website', budgetMinutes: 2_400 }],
      onboardingKey: 'onb_jo@acme.com',
    });
  });

  it('refuses a duplicate project name', () => {
    expect(() =>
      normalizeIntake({
        companyName: 'Acme',
        contactName: 'Jo',
        email: 'jo@acme.com',
        currency: 'USD',
        hourlyRate: 100,
        projects: [{ name: 'Web' }, { name: 'web ' }],
      }),
    ).toThrow(DomainError);
  });
});
