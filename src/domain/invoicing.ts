import { DomainError } from './errors.js';
import { amountForMinutes, assertCurrency, formatMinor } from './money.js';
import { assertIsoDate, roundMinutes } from './time.js';

export interface Period {
  start: string; // inclusive, YYYY-MM-DD
  end: string; // inclusive
}

export interface BillingClient {
  id: string;
  name: string;
  currency: string;
  defaultRateMinor: number | null;
}

export interface BillableEntry {
  id: string;
  projectId: string;
  projectName: string;
  date: string;
  minutes: number;
  billable: boolean;
  billed: boolean;
  /** Project rate override. Null means the client default. */
  rateMinor: number | null;
}

export interface InvoiceLine {
  projectId: string;
  description: string;
  minutes: number;
  rateMinor: number;
  amountMinor: number;
}

export interface InvoiceDraft {
  key: string;
  clientId: string;
  currency: string;
  period: Period;
  lines: InvoiceLine[];
  totalMinor: number;
  entryIds: string[];
}

export interface DraftOptions {
  /** Each entry is rounded up to this many minutes. 1 = no rounding. */
  incrementMinutes?: number;
}

function assertPeriod(period: Period): void {
  assertIsoDate('period.start', period.start);
  assertIsoDate('period.end', period.end);
  if (period.end < period.start) throw new DomainError('period_invalid', 'Period end is before its start');
}

/** Same client + same period = same key. Used as the Airtable primary value and the Stripe idempotency key. */
export function invoiceKey(clientId: string, period: Period): string {
  assertPeriod(period);
  return `inv_${clientId}_${period.start}_${period.end}`;
}

export function buildInvoiceDraft(
  client: BillingClient,
  period: Period,
  entries: BillableEntry[],
  opts: DraftOptions = {},
): InvoiceDraft | null {
  const key = invoiceKey(client.id, period);
  const currency = assertCurrency(client.currency);
  const increment = opts.incrementMinutes ?? 1;

  const picked = entries.filter((e) => e.billable && !e.billed && e.date >= period.start && e.date <= period.end);
  if (picked.length === 0) return null;

  const groups = new Map<string, { projectId: string; projectName: string; rateMinor: number; minutes: number }>();
  for (const e of picked) {
    const rate = e.rateMinor ?? client.defaultRateMinor;
    if (rate == null) throw new DomainError('rate_missing', `No hourly rate for project ${e.projectName}`);
    const groupKey = `${e.projectId}|${rate}`;
    const g = groups.get(groupKey) ?? { projectId: e.projectId, projectName: e.projectName, rateMinor: rate, minutes: 0 };
    g.minutes += roundMinutes(e.minutes, increment, 'up');
    groups.set(groupKey, g);
  }

  const lines: InvoiceLine[] = [...groups.values()].map((g) => ({
    projectId: g.projectId,
    description: `${g.projectName}: ${(g.minutes / 60).toFixed(2)} h @ ${formatMinor(g.rateMinor)}`,
    minutes: g.minutes,
    rateMinor: g.rateMinor,
    amountMinor: amountForMinutes(g.rateMinor, g.minutes),
  }));

  return {
    key,
    clientId: client.id,
    currency,
    period,
    lines,
    totalMinor: lines.reduce((s, l) => s + l.amountMinor, 0),
    entryIds: picked.map((e) => e.id),
  };
}
