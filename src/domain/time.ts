import { DomainError } from './errors.js';

/** Time is stored as whole minutes. Airtable keeps decimal hours; convert once at the edge. */
export function hoursToMinutes(hours: number): number {
  if (!Number.isFinite(hours) || hours < 0) throw new DomainError('hours_invalid', 'Hours must be >= 0');
  return Math.round(hours * 60);
}

export function roundMinutes(minutes: number, increment: number, mode: 'up' | 'nearest'): number {
  if (!Number.isInteger(increment) || increment <= 0) {
    throw new DomainError('increment_invalid', 'Increment must be a whole number of minutes > 0');
  }
  const steps = minutes / increment;
  return (mode === 'up' ? Math.ceil(steps) : Math.round(steps)) * increment;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function assertIsoDate(name: string, value: string): string {
  if (!ISO_DATE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw new DomainError('date_invalid', `${name} must be YYYY-MM-DD`);
  }
  return value;
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function dayOfWeek(isoDate: string): number {
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}
