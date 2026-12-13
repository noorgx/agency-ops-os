import CircuitBreaker from 'opossum';
import pRetry, { AbortError } from 'p-retry';
import pThrottle from 'p-throttle';

export interface AirtableRecord<F = Record<string, unknown>> {
  id: string;
  fields: F;
}

export class AirtableHttpError extends Error {
  constructor(
    public readonly status: number,
    body: string,
  ) {
    super(`Airtable HTTP ${status}: ${body.slice(0, 300)}`);
    this.name = 'AirtableHttpError';
  }
}

/** Too many calls already waiting for the rate limit. Callers get a fast 503 instead of a long hang. */
export class AirtableBusyError extends Error {
  constructor(public readonly pending: number) {
    super(`Airtable queue full (${pending} calls waiting)`);
    this.name = 'AirtableBusyError';
  }
}

export interface AirtableClientOptions {
  token: string;
  baseId: string;
  /** Override for tests (fake server). */
  apiUrl?: string;
  timeoutMs?: number;
  /** Airtable allows 5 requests per second per base. */
  requestsPerSecond?: number;
  retries?: number;
  /** Bulkhead: most calls allowed to wait for the rate limiter. At 5 req/s, 100 = 20 s of work. */
  maxPending?: number;
}

/**
 * Thin Airtable Web API client.
 * Every call: rate limit (token bucket) -> circuit breaker -> retry with backoff + jitter -> timeout.
 */
export class AirtableClient {
  private readonly apiUrl: string;
  private readonly throttled: (method: string, path: string, body?: unknown) => Promise<unknown>;
  pending = 0;
  readonly breaker: CircuitBreaker<[string, string, unknown?], unknown>;

  constructor(private readonly opts: AirtableClientOptions) {
    this.apiUrl = (opts.apiUrl ?? 'https://api.airtable.com').replace(/\/$/, '');
    const throttle = pThrottle({ limit: opts.requestsPerSecond ?? 5, interval: 1000 });
    this.breaker = new CircuitBreaker((method: string, path: string, body?: unknown) => this.withRetry(method, path, body), {
      timeout: false, // each attempt has its own timeout
      errorThresholdPercentage: 50,
      volumeThreshold: 10,
      resetTimeout: 30_000,
    });
    this.throttled = throttle((method: string, path: string, body?: unknown) => this.breaker.fire(method, path, body));
  }

  private async send(method: string, path: string, body?: unknown): Promise<unknown> {
    if (this.pending >= (this.opts.maxPending ?? 100)) throw new AirtableBusyError(this.pending);
    this.pending++;
    try {
      return await this.throttled(method, path, body);
    } finally {
      this.pending--;
    }
  }

  private async withRetry(method: string, path: string, body?: unknown): Promise<unknown> {
    return pRetry(
      async () => {
        const res = await fetch(`${this.apiUrl}${path}`, {
          method,
          headers: { Authorization: `Bearer ${this.opts.token}`, 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(this.opts.timeoutMs ?? 10_000),
        });
        const text = await res.text();
        if (res.ok) return text ? JSON.parse(text) : {};
        const err = new AirtableHttpError(res.status, text);
        // 429 and 5xx are worth another try. Other 4xx will fail the same way again.
        if (res.status === 429 || res.status >= 500) throw err;
        throw new AbortError(err);
      },
      { retries: this.opts.retries ?? 4, factor: 2, minTimeout: 250, maxTimeout: 8_000, randomize: true },
    );
  }

  private table(name: string): string {
    return `/v0/${this.opts.baseId}/${encodeURIComponent(name)}`;
  }

  /** Reads every page (Airtable pages hold up to 100 records). */
  async list<F>(table: string, params: { filterByFormula?: string; fields?: string[] } = {}): Promise<AirtableRecord<F>[]> {
    const out: AirtableRecord<F>[] = [];
    let offset: string | undefined;
    do {
      const q = new URLSearchParams({ pageSize: '100' });
      if (params.filterByFormula) q.set('filterByFormula', params.filterByFormula);
      for (const f of params.fields ?? []) q.append('fields[]', f);
      if (offset) q.set('offset', offset);
      const page = (await this.send('GET', `${this.table(table)}?${q}`)) as { records: AirtableRecord<F>[]; offset?: string };
      out.push(...page.records);
      offset = page.offset;
    } while (offset);
    return out;
  }

  async get<F>(table: string, id: string): Promise<AirtableRecord<F> | null> {
    try {
      return (await this.send('GET', `${this.table(table)}/${id}`)) as AirtableRecord<F>;
    } catch (e) {
      if (e instanceof AirtableHttpError && e.status === 404) return null;
      throw e;
    }
  }

  async create<F>(table: string, fields: Partial<F>): Promise<AirtableRecord<F>> {
    const res = (await this.send('POST', this.table(table), { records: [{ fields }], typecast: true })) as {
      records: AirtableRecord<F>[];
    };
    return res.records[0]!;
  }

  /** Airtable takes at most 10 records per write. */
  async updateMany<F>(table: string, rows: { id: string; fields: Partial<F> }[]): Promise<void> {
    for (let i = 0; i < rows.length; i += 10) {
      await this.send('PATCH', this.table(table), { records: rows.slice(i, i + 10), typecast: true });
    }
  }

  async update<F>(table: string, id: string, fields: Partial<F>): Promise<AirtableRecord<F>> {
    const res = (await this.send('PATCH', this.table(table), { records: [{ id, fields }], typecast: true })) as {
      records: AirtableRecord<F>[];
    };
    return res.records[0]!;
  }

  /** Schema calls for scripts/setup-airtable.ts */
  meta(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    return this.send(method, `/v0/meta/bases/${this.opts.baseId}${path}`, body);
  }
}

/** Quote a value for filterByFormula. */
export function formulaString(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}
