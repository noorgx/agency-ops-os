/**
 * End-to-end flows with real adapters, real Postgres + pg-boss (Testcontainers) and the official
 * stripe-mock image. Airtable and Notion are fake servers. Needs Docker.
 */
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { FastifyInstance } from 'fastify';
import pino from 'pino';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { buildContainer } from '../../src/container.js';
import { checkResponse } from '../support/openapi.js';
import { FakeAirtable, FakeNotion, listen } from '../support/fakes.js';

const KEY = 'k'.repeat(32);
const WHSEC = 'whsec_test_secret';
const auth = { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' };

let pg: StartedPostgreSqlContainer;
let stripeMock: StartedTestContainer;
let api: FastifyInstance;
let c: Awaited<ReturnType<typeof buildContainer>>;
const airtable = new FakeAirtable();
const notion = new FakeNotion();

async function until<T>(fn: () => T | undefined | false, ms = 20_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 200));
  }
}

beforeAll(async () => {
  [pg, stripeMock] = await Promise.all([
    new PostgreSqlContainer('postgres:17-alpine').start(),
    new GenericContainer('stripe/stripe-mock:latest').withExposedPorts(12111).withWaitStrategy(Wait.forListeningPorts()).start(),
  ]);
  const [airtableUrl, notionUrl] = await Promise.all([listen(airtable.app), listen(notion.app)]);
  const cfg = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: pg.getConnectionUri(),
    API_KEYS: `automation:${KEY}`,
    AIRTABLE_TOKEN: 'pat_test',
    AIRTABLE_BASE_ID: 'appTest',
    AIRTABLE_API_URL: airtableUrl,
    NOTION_TOKEN: 'ntn_test',
    NOTION_CLIENTS_DATA_SOURCE_ID: 'ds_test',
    NOTION_API_URL: notionUrl,
    STRIPE_SECRET_KEY: 'sk_test_123',
    STRIPE_WEBHOOK_SECRET: WHSEC,
    STRIPE_API_URL: `http://${stripeMock.getHost()}:${stripeMock.getMappedPort(12111)}`,
    CACHE_TTL_SECONDS: '1',
  });
  c = await buildContainer(cfg, pino({ level: 'silent' }), { pollingIntervalSeconds: 0.5 });
  await c.startWorkers();
  api = await c.startApi();
  await api.ready();
}, 240_000);

afterAll(async () => {
  await api?.close();
  await c?.stop();
  await Promise.all([airtable.app.close(), notion.app.close()]);
  await Promise.all([pg?.stop(), stripeMock?.stop()]);
});

describe('agency ops flows', () => {
  let clientId = '';
  let stripeInvoiceId = '';

  it('onboards a client through the queue, surviving an Airtable 429', async () => {
    airtable.fail429 = 1;
    const intake = {
      companyName: 'Acme Studio',
      contactName: 'Jo Park',
      email: 'jo@acme.test',
      currency: 'USD',
      hourlyRate: 100,
      projects: [{ name: 'Website', budgetHours: 80 }, { name: 'SEO' }],
    };
    const res = await api.inject({ method: 'POST', url: '/v1/onboarding', headers: auth, payload: intake });
    expect(res.statusCode).toBe(202);
    const { jobId } = res.json();

    const job = await (async () => {
      for (let i = 0; i < 100; i++) {
        const r = await api.inject({ method: 'GET', url: `/v1/jobs/onboarding.run/${jobId}`, headers: auth });
        if (r.json().state === 'completed') return r;
        await new Promise((ok) => setTimeout(ok, 200));
      }
      throw new Error('job did not complete');
    })();
    expect(checkResponse('/v1/jobs/{queue}/{id}', 'GET', 200, job.json())).toEqual([]);

    const client = airtable.rows('Clients')[0]!;
    clientId = client.id;
    expect(client.fields).toMatchObject({ Name: 'Acme Studio', Email: 'jo@acme.test', Status: 'Active', 'Hourly Rate': 100 });
    expect(String(client.fields['Stripe Customer ID'])).toMatch(/^cus_/);
    expect(airtable.rows('Projects').map((p) => p.fields.Name)).toEqual(['Website', 'SEO']);
    expect(notion.pages).toHaveLength(1);
    expect(client.fields['Notion Page']).toBe(notion.pages[0]!.url);
  });

  it('a second onboarding for the same email changes nothing', async () => {
    const intake = {
      companyName: 'Acme Studio',
      contactName: 'Jo Park',
      email: 'JO@acme.test',
      currency: 'USD',
      hourlyRate: 100,
      projects: [{ name: 'Website' }],
    };
    const res = await api.inject({ method: 'POST', url: '/v1/onboarding', headers: auth, payload: intake });
    const { jobId } = res.json();
    for (let i = 0; i < 100; i++) {
      const r = await api.inject({ method: 'GET', url: `/v1/jobs/onboarding.run/${jobId}`, headers: auth });
      if (r.json().state === 'completed') break;
      await new Promise((ok) => setTimeout(ok, 200));
    }
    expect(airtable.rows('Clients')).toHaveLength(1);
    expect(airtable.rows('Projects')).toHaveLength(2);
    expect(notion.pages).toHaveLength(1);
  });

  it('invoices 120 entries (two Airtable pages) into one Stripe draft', async () => {
    const website = airtable.rows('Projects').find((p) => p.fields.Name === 'Website')!;
    const person = airtable.seed('Team', { Name: 'Sam', 'Weekly Capacity Hours': 40 });
    for (let i = 0; i < 120; i++) {
      airtable.seed('Time Entries', {
        Project: [website.id],
        Person: [person.id],
        Date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
        Hours: 0.5,
        Billable: true,
      });
    }
    airtable.seed('Time Entries', { Project: [website.id], Person: [person.id], Date: '2026-11-03', Hours: 2, Billable: false });

    const run = await api.inject({
      method: 'POST',
      url: '/v1/invoice-runs',
      headers: auth,
      payload: { periodStart: '2026-11-01', periodEnd: '2026-11-30' },
    });
    expect(run.json()).toEqual({ queued: 1, skipped: 0 });

    const inv = await until(() => airtable.rows('Invoices').find((r) => r.fields.State === 'draft'));
    expect(inv.fields).toMatchObject({ 'Invoice Key': `inv_${clientId}_2026-11-01_2026-11-30`, Total: 6000, Client: [clientId] });
    stripeInvoiceId = String(inv.fields['Stripe Invoice ID']);
    expect(stripeInvoiceId).toMatch(/^in_/);
    const billed = airtable.rows('Time Entries').filter((e) => (e.fields.Invoice as string[] | undefined)?.[0] === inv.id);
    expect(billed).toHaveLength(120);
  });

  it('a repeat invoice run makes no second invoice', async () => {
    await api.inject({
      method: 'POST',
      url: '/v1/invoice-runs',
      headers: auth,
      payload: { periodStart: '2026-11-01', periodEnd: '2026-11-30' },
    });
    await new Promise((ok) => setTimeout(ok, 2_000));
    expect(airtable.rows('Invoices')).toHaveLength(1);
  });

  it('applies a signed Stripe webhook once', async () => {
    const payload = JSON.stringify({
      id: 'evt_test_paid_1',
      object: 'event',
      type: 'invoice.paid',
      data: { object: { object: 'invoice', id: stripeInvoiceId, hosted_invoice_url: 'https://invoice.stripe.test/1' } },
    });
    const header = c.stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
    const send = () =>
      api.inject({
        method: 'POST',
        url: '/v1/webhooks/stripe',
        headers: { 'content-type': 'application/json', 'stripe-signature': header },
        payload,
      });

    expect((await send()).json()).toEqual({ received: true, result: 'queued' });
    expect((await send()).json()).toEqual({ received: true, result: 'duplicate' });
    const forged = await api.inject({
      method: 'POST',
      url: '/v1/webhooks/stripe',
      headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=bad' },
      payload,
    });
    expect(forged.statusCode).toBe(400);

    await until(() => airtable.rows('Invoices')[0]!.fields.State === 'paid');
    expect(airtable.rows('Invoices')[0]!.fields['Hosted URL']).toBe('https://invoice.stripe.test/1');
    const audit = await c.pool.query<{ action: string }>('SELECT action FROM audit_log ORDER BY id');
    expect(audit.rows.map((r) => r.action)).toEqual(['client.activated', 'invoice.created', 'invoice.paid']);
  });

  it('serves the weekly report and utilization from live data', async () => {
    const r = await api.inject({
      method: 'GET',
      url: `/v1/reports/weekly?clientId=${clientId}&weekStart=2026-11-23`,
      headers: auth,
    });
    expect(r.statusCode).toBe(200);
    expect(checkResponse('/v1/reports/weekly', 'GET', 200, r.json())).toEqual([]);
    expect(r.json().projects[0]).toMatchObject({ name: 'Website', budgetMinutes: 4800 });
    const u = await api.inject({ method: 'GET', url: '/v1/reports/utilization?weekStart=2026-11-23', headers: auth });
    expect(u.statusCode).toBe(200);
    expect(u.json().people[0].name).toBe('Sam');
  });

  it('readiness and metrics', async () => {
    expect((await api.inject({ method: 'GET', url: '/readyz' })).statusCode).toBe(200);
    const m = await api.inject({ method: 'GET', url: '/metrics' });
    expect(m.body).toContain('jobs_total{queue="invoice.client",outcome="ok"}');
    expect(m.body).toContain('webhook_events_total{result="duplicate"} 1');
  });
});
