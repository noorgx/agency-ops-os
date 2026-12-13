import { DomainError } from './errors.js';
import { assertCurrency } from './money.js';
import { hoursToMinutes } from './time.js';

export interface IntakeInput {
  companyName: string;
  contactName: string;
  email: string;
  currency: string;
  hourlyRate: number;
  projects: { name: string; budgetHours?: number }[];
}

export interface NewClient {
  name: string;
  contactName: string;
  email: string;
  currency: string;
  defaultRateMinor: number;
  projects: { name: string; budgetMinutes: number | null }[];
  /** One onboarding per email. Used as the job singleton key and Stripe idempotency prefix. */
  onboardingKey: string;
}

const squash = (s: string) => s.trim().replace(/\s+/g, ' ');

export function normalizeIntake(input: IntakeInput): NewClient {
  const email = input.email.trim().toLowerCase();
  const seen = new Set<string>();
  const projects = input.projects.map((p) => {
    const name = squash(p.name);
    const k = name.toLowerCase();
    if (seen.has(k)) throw new DomainError('project_duplicate', `Project listed twice: ${name}`);
    seen.add(k);
    return { name, budgetMinutes: p.budgetHours == null ? null : hoursToMinutes(p.budgetHours) };
  });
  return {
    name: squash(input.companyName),
    contactName: squash(input.contactName),
    email,
    currency: assertCurrency(input.currency),
    defaultRateMinor: Math.round(input.hourlyRate * 100),
    projects,
    onboardingKey: `onb_${email}`,
  };
}
