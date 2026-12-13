import { beforeEach, describe, expect, it } from 'vitest';
import { onboardClient } from '../../src/app/onboard-client.js';
import { invoiceClient, startInvoiceRun } from '../../src/app/invoicing.js';
import { acceptStripeEvent, applyStripeEvent } from '../../src/app/stripe-events.js';
import { weeklyReport } from '../../src/app/reports.js';
import {
  MemoryAudit,
  MemoryBilling,
  MemoryClients,
  MemoryEntries,
  MemoryInbox,
  MemoryInvoices,
  MemoryProjects,
  MemoryQueue,
  MemoryWorkspace,
  silentLog,
} from '../support/memory.js';

const intake = {
  companyName: 'Acme',
  contactName: 'Jo Park',
  email: 'jo@acme.com',
  currency: 'USD',
  hourlyRate: 100,
  projects: [{ name: 'Website', budgetHours: 10 }, { name: 'SEO' }],
};
const period = { start: '2026-11-01', end: '2026-11-30' };

function world() {
  return {
    clients: new MemoryClients(),
    projects: new MemoryProjects(),
    entries: new MemoryEntries(),
    invoices: new MemoryInvoices(),
    billing: new MemoryBilling(),
    workspace: new MemoryWorkspace(),
    audit: new MemoryAudit(),
    inbox: new MemoryInbox(),
    queue: new MemoryQueue(),
    log: silentLog,
    incrementMinutes: 6,
  };
}

describe('onboardClient', () => {
  it('creates the client, projects, Stripe customer and Notion page', async () => {
    const w = world();
    const r = await onboardClient(w, intake);
    expect(r.createdProjects).toBe(2);
    expect(w.clients.rows[0]).toMatchObject({
      status: 'Active',
      stripeCustomerId: r.stripeCustomerId,
      notionPageUrl: r.notionPageUrl,
    });
    expect(w.audit.entries.map((e) => e.action)).toEqual(['client.activated']);
  });

  it('is safe to run twice', async () => {
    const w = world();
    const a = await onboardClient(w, intake);
    const b = await onboardClient(w, intake);
    expect(b).toEqual({ ...a, createdProjects: 0 });
    expect(w.clients.rows).toHaveLength(1);
    expect(w.projects.rows).toHaveLength(2);
    expect(w.billing.customers.size).toBe(1);
    expect(w.workspace.pages.size).toBe(1);
  });

  it('resumes after a failure in the Notion step', async () => {
    const w = world();
    const real = w.workspace.ensureClientPage.bind(w.workspace);
    w.workspace.ensureClientPage = async () => {
      throw new Error('notion 503');
    };
    await expect(onboardClient(w, intake)).rejects.toThrow('notion 503');
    expect(w.clients.rows[0]!.status).toBe('Onboarding');
    w.workspace.ensureClientPage = real;
    await onboardClient(w, intake);
    expect(w.clients.rows).toHaveLength(1);
    expect(w.clients.rows[0]!.status).toBe('Active');
    expect(w.billing.customers.size).toBe(1);
  });
});

describe('invoicing', () => {
  let w: ReturnType<typeof world>;
  let clientId: string;

  beforeEach(async () => {
    w = world();
    clientId = (await onboardClient(w, intake)).clientId;
    const [web] = w.projects.rows;
    w.entries.rows.push(
      {
        id: 'e1',
        projectId: web!.id,
        personId: 'u1',
        date: '2026-11-05',
        minutes: 90,
        billable: true,
        billed: false,
        invoiceId: null,
      },
      {
        id: 'e2',
        projectId: web!.id,
        personId: 'u1',
        date: '2026-11-06',
        minutes: 30,
        billable: false,
        billed: false,
        invoiceId: null,
      },
    );
  });

  it('queues one job per active client, once per period', async () => {
    expect(await startInvoiceRun(w, period)).toEqual({ queued: 1, skipped: 0 });
    expect(await startInvoiceRun(w, period)).toEqual({ queued: 0, skipped: 1 });
  });

  it('creates one draft invoice and marks entries billed', async () => {
    const r = await invoiceClient(w, clientId, period);
    expect(r).toMatchObject({ status: 'created', totalMinor: 15_000 });
    expect(w.invoices.rows[0]).toMatchObject({ state: 'draft', totalMinor: 15_000 });
    expect(w.entries.rows.find((e) => e.id === 'e1')!.billed).toBe(true);
    expect(await invoiceClient(w, clientId, period)).toMatchObject({ status: 'exists' });
    expect(w.billing.invoices.size).toBe(1);
  });

  it('recovers when Stripe created the invoice but the reply was lost', async () => {
    w.billing.failNextCreate = true;
    await expect(invoiceClient(w, clientId, period)).rejects.toThrow('socket hang up');
    expect(w.invoices.rows[0]!.state).toBe('creating');

    const r = await invoiceClient(w, clientId, period);
    expect(r.status).toBe('created');
    expect(w.billing.invoices.size).toBe(1);
    expect(w.billing.createCalls).toBe(1); // second run found it by key
    expect(w.invoices.rows).toHaveLength(1);
  });

  it('recovers when the run stopped after linking entries but before the draft state', async () => {
    const realUpdate = w.invoices.update.bind(w.invoices);
    let failed = false;
    w.invoices.update = async (id, patch) => {
      if (patch.state === 'draft' && !failed) {
        failed = true;
        throw new Error('airtable 503');
      }
      return realUpdate(id, patch);
    };
    await expect(invoiceClient(w, clientId, period)).rejects.toThrow('airtable 503');
    expect(w.entries.rows.find((e) => e.id === 'e1')!.billed).toBe(true);

    const r = await invoiceClient(w, clientId, period);
    expect(r).toMatchObject({ status: 'created', totalMinor: 15_000 });
    expect(w.invoices.rows[0]!.state).toBe('draft');
    expect(w.billing.invoices.size).toBe(1);
  });

  it('reports nothing to bill for an empty period', async () => {
    expect(await invoiceClient(w, clientId, { start: '2026-10-01', end: '2026-10-31' })).toEqual({ status: 'nothing_to_bill' });
    expect(w.invoices.rows).toHaveLength(0);
  });
});

describe('stripe events', () => {
  it('dedupes, queues, then moves the invoice to paid once', async () => {
    const w = world();
    const clientId = (await onboardClient(w, intake)).clientId;
    w.entries.rows.push({
      id: 'e1',
      projectId: w.projects.rows[0]!.id,
      personId: null,
      date: '2026-11-05',
      minutes: 60,
      billable: true,
      billed: false,
      invoiceId: null,
    });
    const created = await invoiceClient(w, clientId, period);
    if (created.status !== 'created') throw new Error('setup');

    const ev = { id: 'evt_1', type: 'invoice.paid', invoiceId: created.stripeInvoiceId, hostedUrl: 'https://pay.example/1' };
    expect(await acceptStripeEvent(w, ev)).toBe('queued');
    expect(await acceptStripeEvent(w, ev)).toBe('duplicate');
    expect(await acceptStripeEvent(w, { ...ev, id: 'evt_2', type: 'customer.created' })).toBe('ignored');

    expect(await applyStripeEvent(w, ev)).toBe('updated');
    expect(w.invoices.rows[0]).toMatchObject({ state: 'paid', hostedUrl: 'https://pay.example/1' });
    expect(await applyStripeEvent(w, ev)).toBe('unchanged');
    expect(await applyStripeEvent(w, { ...ev, invoiceId: 'in_other' })).toBe('unknown_invoice');
  });
});

describe('weeklyReport', () => {
  it('reports the client week', async () => {
    const w = world();
    const clientId = (await onboardClient(w, intake)).clientId;
    w.entries.rows.push({
      id: 'e1',
      projectId: w.projects.rows[0]!.id,
      personId: 'u1',
      date: '2026-12-08',
      minutes: 480,
      billable: true,
      billed: false,
      invoiceId: null,
    });
    const r = await weeklyReport(w, clientId, '2026-12-07');
    expect(r.projects[0]).toMatchObject({ name: 'Website', minutesThisWeek: 480, burnPct: 80, status: 'at_risk' });
    await expect(weeklyReport(w, 'nope', '2026-12-07')).rejects.toThrow('not found');
  });
});
