import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import type { Role } from '../config.js';
import { startInvoiceRun } from '../app/invoicing.js';
import type { ClientsRepo, Inbox, JobQueue, ProjectsRepo, QueueName, TeamRepo, TimeEntriesRepo } from '../app/ports.js';
import { utilization, weeklyReport } from '../app/reports.js';
import { acceptStripeEvent, type StripeEventDto } from '../app/stripe-events.js';
import type { ReadCache } from '../adapters/cache.js';
import { normalizeIntake } from '../domain/onboarding.js';
import { cacheRequests, httpDuration, registry, webhookEvents } from '../observability/metrics.js';
import { IntakeDto, InvoiceRunDto, JobParams, UtilizationQuery, WeeklyReportQuery } from './dto.js';
import { HttpProblem, sendProblem, toProblem } from './problem.js';

export interface JobReader {
  get(queue: QueueName, id: string): Promise<{ id: string; state: string; output: unknown } | null>;
}

export interface AppDeps {
  apiKeys: Map<string, Role>;
  clients: ClientsRepo;
  projects: ProjectsRepo;
  team: TeamRepo;
  entries: TimeEntriesRepo;
  inbox: Inbox;
  queue: JobQueue;
  jobs: JobReader;
  reportCache: ReadCache;
  parseStripeEvent: (raw: Buffer, signature: string) => StripeEventDto;
  ready: () => Promise<boolean>;
  logLevel?: string;
  rateLimitPerMinute?: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: Buffer;
    role?: Role;
  }
  interface FastifyContextConfig {
    roles?: Role[];
  }
}

function findRole(keys: Map<string, Role>, header: string | undefined): Role | undefined {
  if (!header?.startsWith('Bearer ')) return undefined;
  const given = Buffer.from(header.slice(7));
  for (const [key, role] of keys) {
    const k = Buffer.from(key);
    if (k.length === given.length && timingSafeEqual(k, given)) return role;
  }
  return undefined;
}

export async function buildServer(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: deps.logLevel ?? 'info', redact: ['req.headers.authorization', 'req.headers["stripe-signature"]'] },
    genReqId: (req) => (req.headers['x-request-id'] as string) || randomUUID(),
    requestIdHeader: 'x-request-id',
    bodyLimit: 256 * 1024,
  });

  // Keep the raw body: Stripe signs the exact bytes.
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body: Buffer, done) => {
    req.rawBody = body;
    if (body.length === 0) return done(null, undefined);
    try {
      done(null, JSON.parse(body.toString('utf8')));
    } catch {
      done(new HttpProblem(400, 'Invalid JSON'), undefined);
    }
  });

  await app.register(rateLimit, {
    max: deps.rateLimitPerMinute ?? 300,
    timeWindow: '1 minute',
    allowList: (req) => req.url === '/healthz' || req.url === '/readyz' || req.url === '/metrics',
  });

  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-request-id', req.id);
    const roles = req.routeOptions.config.roles;
    if (!roles) return;
    const role = findRole(deps.apiKeys, req.headers.authorization);
    if (!role) throw new HttpProblem(401, 'Unauthorized', 'Missing or unknown API key');
    if (!roles.includes(role)) throw new HttpProblem(403, 'Forbidden', `Role ${role} cannot call this route`);
    req.role = role;
  });

  app.addHook('onResponse', async (req, reply) => {
    httpDuration.observe(
      { method: req.method, route: req.routeOptions.url ?? 'unknown', status: String(reply.statusCode) },
      reply.elapsedTime / 1000,
    );
  });

  app.setErrorHandler((err, req, reply) => {
    const p = toProblem(err, req);
    if (p.status === 503) reply.header('retry-after', '5');
    else if (p.status >= 500) req.log.error({ err }, 'request failed');
    return sendProblem(reply, p);
  });
  app.setNotFoundHandler((req, reply) =>
    sendProblem(reply, { type: 'about:blank', title: 'Not found', status: 404, instance: req.url }),
  );

  // ---- ops
  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/readyz', async (_req, reply) => {
    const ok = await deps.ready().catch(() => false);
    return reply.code(ok ? 200 : 503).send({ status: ok ? 'ready' : 'not_ready' });
  });
  app.get('/metrics', async (_req, reply) => reply.type(registry.contentType).send(await registry.metrics()));

  // ---- v1
  app.post('/v1/onboarding', { config: { roles: ['automation'] } }, async (req, reply) => {
    const dto = IntakeDto.parse(req.body);
    const { onboardingKey } = normalizeIntake(dto); // domain checks now, not in the worker
    const jobId = await deps.queue.enqueue('onboarding.run', dto, { singletonKey: onboardingKey });
    if (jobId) reply.header('location', `/v1/jobs/onboarding.run/${jobId}`);
    return reply.code(202).send({ jobId, status: jobId ? 'queued' : 'already_queued' });
  });

  app.get('/v1/jobs/:queue/:id', { config: { roles: ['automation'] } }, async (req) => {
    const { queue, id } = JobParams.parse(req.params);
    const job = await deps.jobs.get(queue, id);
    if (!job) throw new HttpProblem(404, 'Not found', `Job ${id} not found`);
    return { id: job.id, queue, state: job.state, output: job.output ?? null };
  });

  app.post('/v1/invoice-runs', { config: { roles: ['automation'] } }, async (req, reply) => {
    const dto = InvoiceRunDto.parse(req.body);
    const r = await startInvoiceRun(deps, { start: dto.periodStart, end: dto.periodEnd });
    return reply.code(202).send(r);
  });

  app.post(
    '/v1/webhooks/stripe',
    { config: { rateLimit: { max: Math.max(1000, deps.rateLimitPerMinute ?? 0), timeWindow: '1 minute' } } },
    async (req: FastifyRequest) => {
      const sig = req.headers['stripe-signature'];
      if (typeof sig !== 'string' || !req.rawBody) throw new HttpProblem(400, 'Missing signature');
      let event: StripeEventDto;
      try {
        event = deps.parseStripeEvent(req.rawBody, sig);
      } catch {
        webhookEvents.inc({ result: 'bad_signature' });
        throw new HttpProblem(400, 'Bad signature');
      }
      const result = await acceptStripeEvent(deps, event);
      webhookEvents.inc({ result });
      return { received: true, result };
    },
  );

  const sendCached = async (
    req: FastifyRequest,
    reply: import('fastify').FastifyReply,
    key: string,
    load: () => Promise<object>,
  ) => {
    const before = deps.reportCache.hits;
    const body = await deps.reportCache.get(key, load);
    cacheRequests.inc({ result: deps.reportCache.hits > before ? 'hit' : 'miss' });
    const etag = `"${createHash('sha1').update(JSON.stringify(body)).digest('base64url')}"`;
    reply.header('etag', etag).header('cache-control', 'private, max-age=300');
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    return reply.send(body);
  };

  app.get('/v1/reports/weekly', { config: { roles: ['automation', 'reporter'] } }, async (req, reply) => {
    const q = WeeklyReportQuery.parse(req.query);
    return sendCached(req, reply, `weekly:${q.clientId}:${q.weekStart}`, () => weeklyReport(deps, q.clientId, q.weekStart));
  });

  app.get('/v1/reports/utilization', { config: { roles: ['automation', 'reporter'] } }, async (req, reply) => {
    const q = UtilizationQuery.parse(req.query);
    return sendCached(req, reply, `util:${q.weekStart}`, () => utilization(deps, q.weekStart));
  });

  return app;
}
