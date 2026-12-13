import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ReadCache } from '../../src/adapters/cache.js';
import { buildServer } from '../../src/http/server.js';
import { checkResponse, spec } from '../support/openapi.js';
import { MemoryClients, MemoryEntries, MemoryInbox, MemoryProjects, MemoryQueue, MemoryTeam } from '../support/memory.js';

const AUTO = 'a'.repeat(32);
const REPORTER = 'r'.repeat(32);
const CLIENT = 'recAAAAAAAAAAAAA1';

let app: FastifyInstance;
const routes: { method: string; url: string }[] = [];
const queue = new MemoryQueue();

beforeAll(async () => {
  const clients = new MemoryClients();
  clients.rows.push({
    id: CLIENT,
    name: 'Acme',
    contactName: 'Jo',
    email: 'jo@acme.com',
    currency: 'USD',
    defaultRateMinor: 10_000,
    status: 'Active',
    stripeCustomerId: 'cus_1',
    notionPageUrl: 'https://notion.so/x',
  });
  const projects = new MemoryProjects();
  projects.rows.push({ id: 'recP1', clientId: CLIENT, name: 'Website', budgetMinutes: 600, rateMinor: null });
  const entries = new MemoryEntries();
  entries.rows.push({
    id: 'e1',
    projectId: 'recP1',
    personId: 'u1',
    date: '2026-12-08',
    minutes: 120,
    billable: true,
    billed: false,
    invoiceId: null,
  });
  const team = new MemoryTeam();
  team.rows.push({ id: 'u1', name: 'Sam', capacityMinutes: 2_400 });

  app = await buildServer({
    apiKeys: new Map([
      [AUTO, 'automation'],
      [REPORTER, 'reporter'],
    ]),
    clients,
    projects,
    team,
    entries,
    inbox: new MemoryInbox(),
    queue,
    jobs: {
      get: async (_q, id) =>
        id === '00000000-0000-4000-8000-000000000001' ? { id, state: 'completed', output: { ok: true } } : null,
    },
    reportCache: new ReadCache(60_000),
    parseStripeEvent: (raw, sig) => {
      if (sig !== 'valid') throw new Error('bad sig');
      const e = JSON.parse(raw.toString());
      return { id: e.id, type: e.type, invoiceId: e.data.object.id, hostedUrl: null };
    },
    ready: async () => true,
    logLevel: 'silent',
  });
  await app.ready();
  routes.push(
    ...Object.entries(spec.paths).flatMap(([url, ops]) => Object.keys(ops).map((m) => ({ method: m.toUpperCase(), url }))),
  );
});

afterAll(() => app.close());

const auth = (key: string) => ({ authorization: `Bearer ${key}` });

async function call(
  method: 'GET' | 'POST',
  specPath: string,
  url: string,
  opts: { headers?: Record<string, string>; body?: unknown } = {},
) {
  const res = await app.inject({
    method,
    url,
    headers: { 'content-type': 'application/json', ...opts.headers },
    payload: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const body = res.body && res.headers['content-type']?.toString().includes('json') ? res.json() : res.body;
  expect(checkResponse(specPath, method, res.statusCode, body), `${method} ${url} ${res.statusCode}`).toEqual([]);
  return { res, body };
}

describe('contract: every documented route exists', () => {
  it('has a handler for each path in openapi.yaml', () => {
    for (const r of routes) {
      const url = r.url.replace('{queue}', ':queue').replace('{id}', ':id');
      expect(app.hasRoute({ method: r.method as 'GET', url }), `${r.method} ${r.url}`).toBe(true);
    }
  });
});

describe('contract: responses match the spec', () => {
  const intake = {
    companyName: 'Acme',
    contactName: 'Jo',
    email: 'new@acme.com',
    currency: 'USD',
    hourlyRate: 100,
    projects: [{ name: 'Web' }],
  };

  it('ops endpoints', async () => {
    await call('GET', '/healthz', '/healthz');
    await call('GET', '/readyz', '/readyz');
  });

  it('onboarding: 202, then already_queued, 400, 401, 403, 422', async () => {
    const a = await call('POST', '/v1/onboarding', '/v1/onboarding', { headers: auth(AUTO), body: intake });
    expect(a.res.statusCode).toBe(202);
    expect(a.res.headers.location).toMatch(/^\/v1\/jobs\/onboarding\.run\//);
    const b = await call('POST', '/v1/onboarding', '/v1/onboarding', { headers: auth(AUTO), body: intake });
    expect(b.body).toMatchObject({ status: 'already_queued', jobId: null });

    const bad = await call('POST', '/v1/onboarding', '/v1/onboarding', {
      headers: auth(AUTO),
      body: { ...intake, email: 'nope' },
    });
    expect(bad.res.statusCode).toBe(400);
    expect(bad.res.headers['content-type']).toContain('application/problem+json');
    expect((bad.body as { errors: { path: string }[] }).errors[0]!.path).toBe('email');

    expect((await call('POST', '/v1/onboarding', '/v1/onboarding', { body: intake })).res.statusCode).toBe(401);
    expect(
      (await call('POST', '/v1/onboarding', '/v1/onboarding', { headers: auth(REPORTER), body: intake })).res.statusCode,
    ).toBe(403);
    const dup = { ...intake, email: 'dup@acme.com', projects: [{ name: 'Web' }, { name: 'web' }] };
    expect((await call('POST', '/v1/onboarding', '/v1/onboarding', { headers: auth(AUTO), body: dup })).res.statusCode).toBe(422);
  });

  it('job status: 200 and 404', async () => {
    await call('GET', '/v1/jobs/{queue}/{id}', '/v1/jobs/onboarding.run/00000000-0000-4000-8000-000000000001', {
      headers: auth(AUTO),
    });
    const nf = await call('GET', '/v1/jobs/{queue}/{id}', '/v1/jobs/onboarding.run/00000000-0000-4000-8000-000000000002', {
      headers: auth(AUTO),
    });
    expect(nf.res.statusCode).toBe(404);
  });

  it('invoice run: 202 and 400', async () => {
    const ok = await call('POST', '/v1/invoice-runs', '/v1/invoice-runs', {
      headers: auth(AUTO),
      body: { periodStart: '2026-11-01', periodEnd: '2026-11-30' },
    });
    expect(ok.body).toEqual({ queued: 1, skipped: 0 });
    const bad = await call('POST', '/v1/invoice-runs', '/v1/invoice-runs', {
      headers: auth(AUTO),
      body: { periodStart: '2026-11-30', periodEnd: '2026-11-01' },
    });
    expect(bad.res.statusCode).toBe(400);
  });

  it('stripe webhook: queued, duplicate, bad signature', async () => {
    const ev = { id: 'evt_1', type: 'invoice.paid', data: { object: { id: 'in_1' } } };
    const sig = { 'stripe-signature': 'valid' };
    expect((await call('POST', '/v1/webhooks/stripe', '/v1/webhooks/stripe', { headers: sig, body: ev })).body).toMatchObject({
      result: 'queued',
    });
    expect((await call('POST', '/v1/webhooks/stripe', '/v1/webhooks/stripe', { headers: sig, body: ev })).body).toMatchObject({
      result: 'duplicate',
    });
    const bad = await call('POST', '/v1/webhooks/stripe', '/v1/webhooks/stripe', {
      headers: { 'stripe-signature': 'forged' },
      body: ev,
    });
    expect(bad.res.statusCode).toBe(400);
  });

  it('weekly report: 200 with ETag, 304, 404, 422', async () => {
    const url = `/v1/reports/weekly?clientId=${CLIENT}&weekStart=2026-12-07`;
    const first = await call('GET', '/v1/reports/weekly', url, { headers: auth(REPORTER) });
    expect(first.body).toMatchObject({ clientName: 'Acme', totals: { minutes: 120 } });
    const etag = first.res.headers.etag as string;
    expect(first.res.headers['cache-control']).toBe('private, max-age=300');
    const again = await app.inject({ method: 'GET', url, headers: { ...auth(REPORTER), 'if-none-match': etag } });
    expect(again.statusCode).toBe(304);

    const nf = await call('GET', '/v1/reports/weekly', '/v1/reports/weekly?clientId=recBBBBBBBBBBBBB1&weekStart=2026-12-07', {
      headers: auth(REPORTER),
    });
    expect(nf.res.statusCode).toBe(404);
    const tue = await call('GET', '/v1/reports/weekly', `/v1/reports/weekly?clientId=${CLIENT}&weekStart=2026-12-08`, {
      headers: auth(REPORTER),
    });
    expect(tue.res.statusCode).toBe(422);
  });

  it('utilization: 200', async () => {
    const r = await call('GET', '/v1/reports/utilization', '/v1/reports/utilization?weekStart=2026-12-07', {
      headers: auth(REPORTER),
    });
    expect(r.body).toMatchObject({ teamUtilizationPct: 5 });
  });

  it('unknown route returns a problem', async () => {
    const r = await app.inject({ method: 'GET', url: '/nope' });
    expect(r.statusCode).toBe(404);
    expect(r.headers['content-type']).toContain('application/problem+json');
  });
});
