/**
 * Load-test target: the real API + Postgres + pg-boss, with fake Airtable (150 ms per call, like
 * the real one) seeded with 20 clients, 60 projects and 5,000 time entries.
 *   npx tsx loadtest/server.ts   then run k6 (see loadtest/README.md)
 */
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import pino from 'pino';
import { loadConfig } from '../src/config.js';
import { buildContainer } from '../src/container.js';
import { FakeAirtable, FakeNotion, listen } from '../test/support/fakes.js';

const airtable = new FakeAirtable();
airtable.app.addHook('onRequest', async () => new Promise((r) => setTimeout(r, 150)));
const clients = Array.from({ length: 20 }, (_, i) =>
  airtable.seed('Clients', {
    Name: `Client ${i}`,
    Email: `c${i}@example.test`,
    Status: 'Active',
    Currency: 'USD',
    'Hourly Rate': 100,
  }),
);
const team = Array.from({ length: 8 }, (_, i) => airtable.seed('Team', { Name: `Person ${i}`, 'Weekly Capacity Hours': 40 }));
const projects = clients.flatMap((c) =>
  [0, 1, 2].map((j) => airtable.seed('Projects', { Name: `Project ${j}`, Client: [c.id], 'Budget Hours': 100 })),
);
for (let i = 0; i < 5000; i++) {
  airtable.seed('Time Entries', {
    Project: [projects[i % projects.length]!.id],
    Person: [team[i % team.length]!.id],
    Date: `2026-11-${String((i % 30) + 1).padStart(2, '0')}`,
    Hours: 1.5,
    Billable: i % 5 !== 0,
  });
}

const pg = await new PostgreSqlContainer('postgres:17-alpine').start();
const cfg = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: 'warn',
  DATABASE_URL: pg.getConnectionUri(),
  API_KEYS: `automation:${'k'.repeat(32)}`,
  AIRTABLE_TOKEN: 'pat_load',
  AIRTABLE_BASE_ID: 'appLoad',
  AIRTABLE_API_URL: await listen(airtable.app),
  NOTION_TOKEN: 'ntn_load',
  NOTION_CLIENTS_DATA_SOURCE_ID: 'ds',
  NOTION_API_URL: await listen(new FakeNotion().app),
  STRIPE_SECRET_KEY: 'sk_test_load',
  STRIPE_WEBHOOK_SECRET: 'whsec_load',
  RATE_LIMIT_PER_MINUTE: '100000',
});
const c = await buildContainer(cfg, pino({ level: 'warn' }));
const app = await c.startApi();
await app.listen({ host: '0.0.0.0', port: 8080 });
console.log(JSON.stringify({ ready: true, clientIds: clients.map((x) => x.id) }));
