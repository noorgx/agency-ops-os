import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AirtableBusyError, AirtableClient, AirtableHttpError } from '../../src/adapters/airtable/client.js';
import { FakeAirtable, listen } from '../support/fakes.js';

const fake = new FakeAirtable();
let url = '';

beforeAll(async () => {
  for (let i = 0; i < 230; i++) fake.seed('Time Entries', { Hours: 1, Date: '2026-11-01' });
  url = await listen(fake.app);
});
afterAll(() => fake.app.close());

describe('AirtableClient', () => {
  it('reads every page', async () => {
    const at = new AirtableClient({ token: 't', baseId: 'app', apiUrl: url, requestsPerSecond: 50 });
    expect(await at.list('Time Entries')).toHaveLength(230);
  });

  it('retries a 429, then succeeds', async () => {
    const at = new AirtableClient({ token: 't', baseId: 'app', apiUrl: url, requestsPerSecond: 50 });
    fake.fail429 = 2;
    const before = fake.requests;
    expect(await at.get('Time Entries', fake.rows('Time Entries')[0]!.id)).not.toBeNull();
    expect(fake.requests - before).toBe(3);
  });

  it('does not retry a 4xx other than 429', async () => {
    const at = new AirtableClient({ token: 't', baseId: 'app', apiUrl: url, requestsPerSecond: 50 });
    const before = fake.requests;
    await expect(at.meta('POST', '/nope')).rejects.toBeInstanceOf(AirtableHttpError);
    expect(fake.requests - before).toBe(1);
  });

  it('fails fast when too many calls are waiting (bulkhead)', async () => {
    const at = new AirtableClient({ token: 't', baseId: 'app', apiUrl: url, requestsPerSecond: 1, maxPending: 2 });
    const id = fake.rows('Time Entries')[0]!.id;
    const calls = [at.get('Time Entries', id), at.get('Time Entries', id), at.get('Time Entries', id)];
    const results = await Promise.allSettled(calls);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    expect((results[2] as PromiseRejectedResult).reason).toBeInstanceOf(AirtableBusyError);
  });
});
