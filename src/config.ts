import { z } from 'zod';

/** 12-factor: every setting comes from the environment, checked once at boot. */
const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(8080),
  ROLE: z.enum(['all', 'api', 'worker']).default('all'),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_URL: z.string().url(),
  /** "role:key" pairs, comma separated. Roles: automation (n8n), reporter (Apps Script). */
  API_KEYS: z.string().min(1),
  AIRTABLE_TOKEN: z.string().min(1),
  AIRTABLE_BASE_ID: z.string().min(1),
  AIRTABLE_API_URL: z.string().url().optional(),
  NOTION_TOKEN: z.string().min(1),
  NOTION_CLIENTS_DATA_SOURCE_ID: z.string().min(1),
  NOTION_API_URL: z.string().url().optional(),
  STRIPE_SECRET_KEY: z.string().startsWith('sk_'),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_'),
  STRIPE_API_URL: z.string().url().optional(),
  BILLING_INCREMENT_MINUTES: z.coerce.number().int().positive().default(6),
  CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(60),
  /** Per client IP. The webhook route has its own higher limit. */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Bad configuration: ${fields}`);
  }
  if (parsed.data.STRIPE_SECRET_KEY.startsWith('sk_live_') && parsed.data.NODE_ENV !== 'production') {
    throw new Error('Live Stripe key outside production');
  }
  return parsed.data;
}

export type Role = 'automation' | 'reporter';

export function parseApiKeys(raw: string): Map<string, Role> {
  const keys = new Map<string, Role>();
  for (const pair of raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)) {
    const idx = pair.indexOf(':');
    const role = pair.slice(0, idx);
    const key = pair.slice(idx + 1);
    if (role !== 'automation' && role !== 'reporter') throw new Error(`Unknown API key role: ${role}`);
    if (key.length < 24) throw new Error('API keys must be at least 24 characters');
    keys.set(key, role);
  }
  return keys;
}
