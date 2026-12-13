/** Composition root: builds every adapter from config. Used by main.ts and the integration tests. */
import type pino from 'pino';
import { AirtableClient } from './adapters/airtable/client.js';
import {
  AirtableClients,
  AirtableInvoices,
  AirtableProjects,
  AirtableTeam,
  AirtableTimeEntries,
  CachedTimeEntries,
} from './adapters/airtable/repos.js';
import { ReadCache } from './adapters/cache.js';
import { NotionWorkspace } from './adapters/notion/workspace.js';
import { createPool, migrate, PgAuditLog, PgInbox } from './adapters/postgres/db.js';
import { createStripe, parseStripeWebhook, StripeBilling } from './adapters/stripe/billing.js';
import { invoiceClient } from './app/invoicing.js';
import { onboardClient } from './app/onboard-client.js';
import { applyStripeEvent, type StripeEventDto } from './app/stripe-events.js';
import { parseApiKeys, type Config } from './config.js';
import type { Period } from './domain/invoicing.js';
import type { IntakeInput } from './domain/onboarding.js';
import { buildServer } from './http/server.js';
import { BossQueue, startBoss, work } from './jobs/queue.js';

export async function buildContainer(cfg: Config, log: pino.Logger, opts: { pollingIntervalSeconds?: number } = {}) {
  const pool = createPool(cfg.DATABASE_URL);
  const applied = await migrate(pool);
  log.info({ applied }, 'migrations');
  const boss = await startBoss(cfg.DATABASE_URL);
  const queue = new BossQueue(boss);

  const airtable = new AirtableClient({ token: cfg.AIRTABLE_TOKEN, baseId: cfg.AIRTABLE_BASE_ID, apiUrl: cfg.AIRTABLE_API_URL });
  const cache = new ReadCache(cfg.CACHE_TTL_SECONDS * 1000);
  const stripe = createStripe({
    secretKey: cfg.STRIPE_SECRET_KEY,
    webhookSecret: cfg.STRIPE_WEBHOOK_SECRET,
    apiUrl: cfg.STRIPE_API_URL,
  });

  const deps = {
    clients: new AirtableClients(airtable, cache),
    projects: new AirtableProjects(airtable, cache),
    team: new AirtableTeam(airtable, cache),
    entries: new AirtableTimeEntries(airtable),
    invoices: new AirtableInvoices(airtable),
    billing: new StripeBilling(stripe),
    workspace: new NotionWorkspace({
      token: cfg.NOTION_TOKEN,
      dataSourceId: cfg.NOTION_CLIENTS_DATA_SOURCE_ID,
      baseUrl: cfg.NOTION_API_URL,
    }),
    audit: new PgAuditLog(pool),
    inbox: new PgInbox(pool),
    queue,
    log,
    incrementMinutes: cfg.BILLING_INCREMENT_MINUTES,
  };

  async function startWorkers() {
    const p = opts.pollingIntervalSeconds;
    await work<IntakeInput>(boss, 'onboarding.run', log, (d) => onboardClient(deps, d), p);
    await work<{ clientId: string; period: Period }>(
      boss,
      'invoice.client',
      log,
      (d) => invoiceClient(deps, d.clientId, d.period),
      p,
    );
    await work<StripeEventDto>(boss, 'stripe.event', log, (d) => applyStripeEvent(deps, d), p);
  }

  function startApi() {
    return buildServer({
      ...deps,
      entries: new CachedTimeEntries(airtable, cache),
      apiKeys: parseApiKeys(cfg.API_KEYS),
      jobs: queue,
      reportCache: new ReadCache(5 * 60 * 1000),
      parseStripeEvent: (raw, sig) => parseStripeWebhook(stripe, raw, sig, cfg.STRIPE_WEBHOOK_SECRET),
      ready: async () => (await pool.query('SELECT 1')).rowCount === 1,
      logLevel: cfg.LOG_LEVEL,
      rateLimitPerMinute: cfg.RATE_LIMIT_PER_MINUTE,
    });
  }

  async function stop() {
    await boss.stop({ graceful: true, timeout: 30_000 });
    await pool.end();
  }

  return { deps, pool, boss, airtable, stripe, startWorkers, startApi, stop };
}
