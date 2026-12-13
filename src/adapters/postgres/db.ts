import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { AuditLog, Inbox } from '../../app/ports.js';

export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool({ connectionString, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
}

const MIGRATIONS_DIR = fileURLToPath(new URL('../../../migrations/', import.meta.url));

/** Applies migrations/*.sql in name order, once each, under an advisory lock (safe with many replicas). */
export async function migrate(pool: pg.Pool, dir = MIGRATIONS_DIR): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock(728001)');
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const done = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(file)) continue;
      const sql = await readFile(`${dir}/${file}`, 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(728001)').catch(() => undefined);
    client.release();
  }
  return applied;
}

export class PgInbox implements Inbox {
  constructor(private readonly pool: pg.Pool) {}
  async recordOnce(source: string, eventId: string): Promise<boolean> {
    const res = await this.pool.query('INSERT INTO inbox_events (source, event_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
      source,
      eventId,
    ]);
    return res.rowCount === 1;
  }
}

export class PgAuditLog implements AuditLog {
  constructor(private readonly pool: pg.Pool) {}
  async write(e: { actor: string; action: string; entity: string; entityId: string; data?: unknown }): Promise<void> {
    await this.pool.query('INSERT INTO audit_log (actor, action, entity, entity_id, data) VALUES ($1, $2, $3, $4, $5)', [
      e.actor,
      e.action,
      e.entity,
      e.entityId,
      e.data === undefined ? null : JSON.stringify(e.data),
    ]);
  }
}
