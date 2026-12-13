import client from 'prom-client';

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });

export const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration',
  labelNames: ['method', 'route', 'status'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  registers: [registry],
});

export const jobsTotal = new client.Counter({
  name: 'jobs_total',
  help: 'Jobs processed, by queue and outcome',
  labelNames: ['queue', 'outcome'] as const,
  registers: [registry],
});

export const webhookEvents = new client.Counter({
  name: 'webhook_events_total',
  help: 'Stripe webhook events, by result',
  labelNames: ['result'] as const,
  registers: [registry],
});

export const cacheRequests = new client.Counter({
  name: 'cache_requests_total',
  help: 'Report cache lookups',
  labelNames: ['result'] as const,
  registers: [registry],
});
