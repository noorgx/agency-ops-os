/**
 * Fake Airtable and Notion servers for integration tests. They speak the subset of each
 * REST API the adapters use, so the real adapter code runs unchanged.
 */
import { randomBytes } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';

type Row = { id: string; fields: Record<string, unknown> };

const recId = () =>
  `rec${randomBytes(10)
    .toString('base64')
    .replace(/[^A-Za-z0-9]/g, 'x')
    .slice(0, 14)}`;
const unq = (s: string) => s.replace(/\\'/g, "'").replace(/\\\\/g, '\\');

/** Evaluates only the formula shapes the repos produce. Unknown shapes throw, so drift is caught. */
export function matchFormula(formula: string | undefined, f: Record<string, unknown>): boolean {
  if (!formula) return true;
  const date = (op: string) => new RegExp(`IS_${op}\\(\\{Date\\}, DATETIME_PARSE\\('([\\d-]+)', 'YYYY-MM-DD'\\)\\)`);
  const d = String(f.Date ?? '');
  const both = formula.match(/^AND\(NOT\((.+)\), NOT\((.+)\)\)$/);
  if (both) return matchFormula(`NOT(${both[1]})`, f) && matchFormula(`NOT(${both[2]})`, f);
  let m = formula.match(new RegExp(`^NOT\\(${date('AFTER').source}\\)$`));
  if (m) return d <= m[1]!;
  m = formula.match(new RegExp(`^NOT\\(${date('BEFORE').source}\\)$`));
  if (m) return d >= m[1]!;
  m = formula.match(/^LOWER\(\{([^}]+)\}\) = '((?:[^'\\]|\\.)*)'$/);
  if (m) return String(f[m[1]!] ?? '').toLowerCase() === unq(m[2]!);
  m = formula.match(/^\{([^}]+)\} = '((?:[^'\\]|\\.)*)'$/);
  if (m) return String(f[m[1]!] ?? '') === unq(m[2]!);
  throw new Error(`fake airtable: unsupported formula ${formula}`);
}

export class FakeAirtable {
  tables = new Map<string, Row[]>();
  requests = 0;
  /** Next N requests answer 429, to exercise the retry path. */
  fail429 = 0;
  app: FastifyInstance = Fastify();

  constructor() {
    const t = (name: string) => {
      if (!this.tables.has(name)) this.tables.set(name, []);
      return this.tables.get(name)!;
    };
    this.app.addHook('onRequest', async (_req, reply) => {
      this.requests++;
      if (this.fail429 > 0) {
        this.fail429--;
        return reply.code(429).send({ errors: [{ error: 'RATE_LIMIT_REACHED' }] });
      }
    });
    this.app.get<{ Params: { table: string }; Querystring: { filterByFormula?: string; offset?: string } }>(
      '/v0/:base/:table',
      async (req) => {
        const rows = t(req.params.table).filter((r) => matchFormula(req.query.filterByFormula, r.fields));
        const start = Number(req.query.offset ?? 0);
        const page = rows.slice(start, start + 100);
        return { records: page, ...(start + 100 < rows.length ? { offset: String(start + 100) } : {}) };
      },
    );
    this.app.get<{ Params: { table: string; id: string } }>('/v0/:base/:table/:id', async (req, reply) => {
      const row = t(req.params.table).find((r) => r.id === req.params.id);
      return row ?? reply.code(404).send({ error: 'NOT_FOUND' });
    });
    this.app.post<{ Params: { table: string }; Body: { records: { fields: Record<string, unknown> }[] } }>(
      '/v0/:base/:table',
      async (req) => ({
        records: req.body.records.map((r) => {
          const row = { id: recId(), fields: { ...r.fields } };
          t(req.params.table).push(row);
          return row;
        }),
      }),
    );
    this.app.patch<{ Params: { table: string }; Body: { records: Row[] } }>('/v0/:base/:table', async (req, reply) => {
      if (req.body.records.length > 10) return reply.code(422).send({ error: 'TOO_MANY_RECORDS' });
      return {
        records: req.body.records.map((r) => {
          const row = t(req.params.table).find((x) => x.id === r.id)!;
          Object.assign(row.fields, r.fields);
          return row;
        }),
      };
    });
  }

  seed(table: string, fields: Record<string, unknown>): Row {
    const row = { id: recId(), fields };
    if (!this.tables.has(table)) this.tables.set(table, []);
    this.tables.get(table)!.push(row);
    return row;
  }

  rows(table: string): Row[] {
    return this.tables.get(table) ?? [];
  }
}

export class FakeNotion {
  pages: { id: string; url: string; properties: Record<string, { email?: string }>; children: unknown[] }[] = [];
  app: FastifyInstance = Fastify();

  constructor() {
    this.app.post<{ Body: { filter?: { email?: { equals: string } } } }>('/v1/data_sources/:id/query', async (req) => {
      const email = req.body.filter?.email?.equals;
      return {
        object: 'list',
        results: this.pages.filter((p) => p.properties.Email?.email === email),
        has_more: false,
        next_cursor: null,
      };
    });
    this.app.post<{ Body: { properties: Record<string, { email?: string }>; children: unknown[] } }>('/v1/pages', async (req) => {
      const id = randomBytes(16).toString('hex');
      const page = { id, url: `https://www.notion.so/${id}`, properties: req.body.properties, children: req.body.children };
      this.pages.push(page);
      return { object: 'page', ...page };
    });
  }
}

export async function listen(app: FastifyInstance): Promise<string> {
  await app.listen({ host: '127.0.0.1', port: 0 });
  const addr = app.server.address();
  if (!addr || typeof addr === 'string') throw new Error('no port');
  return `http://127.0.0.1:${addr.port}`;
}
