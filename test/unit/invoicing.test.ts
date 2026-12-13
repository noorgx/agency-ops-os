import { describe, expect, it } from 'vitest';
import { buildInvoiceDraft, invoiceKey, type BillableEntry } from '../../src/domain/invoicing.js';
import { DomainError } from '../../src/domain/errors.js';

const client = { id: 'recClient1', name: 'Acme', currency: 'USD', defaultRateMinor: 10_000 };
const period = { start: '2026-11-01', end: '2026-11-30' };

function entry(over: Partial<BillableEntry>): BillableEntry {
  return {
    id: 'recE1',
    projectId: 'recP1',
    projectName: 'Website',
    date: '2026-11-10',
    minutes: 60,
    billable: true,
    billed: false,
    rateMinor: null,
    ...over,
  };
}

describe('invoiceKey', () => {
  it('is stable for a client and period', () => {
    expect(invoiceKey('recClient1', period)).toBe('inv_recClient1_2026-11-01_2026-11-30');
  });

  it('rejects a period that ends before it starts', () => {
    expect(() => invoiceKey('recClient1', { start: '2026-11-30', end: '2026-11-01' })).toThrow(DomainError);
  });
});

describe('buildInvoiceDraft', () => {
  it('groups entries by project and rate, with totals', () => {
    const draft = buildInvoiceDraft(client, period, [
      entry({ id: 'e1', minutes: 90 }),
      entry({ id: 'e2', minutes: 30 }),
      entry({ id: 'e3', projectId: 'recP2', projectName: 'SEO', minutes: 60, rateMinor: 8_000 }),
    ]);
    expect(draft).not.toBeNull();
    expect(draft!.key).toBe('inv_recClient1_2026-11-01_2026-11-30');
    expect(draft!.lines).toEqual([
      { projectId: 'recP1', description: 'Website: 2.00 h @ 100.00', minutes: 120, rateMinor: 10_000, amountMinor: 20_000 },
      { projectId: 'recP2', description: 'SEO: 1.00 h @ 80.00', minutes: 60, rateMinor: 8_000, amountMinor: 8_000 },
    ]);
    expect(draft!.totalMinor).toBe(28_000);
    expect(draft!.entryIds).toEqual(['e1', 'e2', 'e3']);
  });

  it('skips non-billable, already billed and out-of-period entries', () => {
    const draft = buildInvoiceDraft(client, period, [
      entry({ id: 'e1' }),
      entry({ id: 'e2', billable: false }),
      entry({ id: 'e3', billed: true }),
      entry({ id: 'e4', date: '2026-10-31' }),
      entry({ id: 'e5', date: '2026-12-01' }),
    ]);
    expect(draft!.entryIds).toEqual(['e1']);
  });

  it('rounds each entry up to the increment before summing', () => {
    const draft = buildInvoiceDraft(client, period, [entry({ id: 'e1', minutes: 1 }), entry({ id: 'e2', minutes: 7 })], {
      incrementMinutes: 6,
    });
    expect(draft!.lines[0]!.minutes).toBe(18);
    expect(draft!.totalMinor).toBe(3_000);
  });

  it('returns null when nothing is billable', () => {
    expect(buildInvoiceDraft(client, period, [entry({ billable: false })])).toBeNull();
  });

  it('refuses a client without a rate when an entry has none', () => {
    expect(() => buildInvoiceDraft({ ...client, defaultRateMinor: null }, period, [entry({})])).toThrow(/rate/);
  });
});
