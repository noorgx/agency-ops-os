import { PgBoss } from 'pg-boss';
import type { JobQueue, Logger, QueueName } from '../app/ports.js';
import { QUEUES } from '../app/ports.js';
import { DomainError } from '../domain/errors.js';
import { jobsTotal } from '../observability/metrics.js';
import type { JobReader } from '../http/server.js';

/**
 * Postgres-backed queue (pg-boss). Per queue: 5 retries, exponential backoff with jitter up to 5 min,
 * then the job moves to <name>.dlq. Policy "exclusive" = one live job per singleton key.
 */
export async function startBoss(connectionString: string): Promise<PgBoss> {
  const boss = new PgBoss({ connectionString, schema: 'pgboss' });
  await boss.start();
  for (const name of QUEUES) {
    const dlq = `${name}.dlq`;
    if (!(await boss.getQueue(dlq))) await boss.createQueue(dlq, { retentionSeconds: 14 * 24 * 3600 });
    if (!(await boss.getQueue(name))) {
      await boss.createQueue(name, {
        policy: 'exclusive',
        retryLimit: 5,
        retryDelay: 5,
        retryBackoff: true,
        retryDelayMax: 300,
        expireInSeconds: 120,
        deadLetter: dlq,
      });
    }
  }
  return boss;
}

export class BossQueue implements JobQueue, JobReader {
  constructor(private readonly boss: PgBoss) {}
  enqueue(queue: QueueName, data: object, opts: { singletonKey: string }): Promise<string | null> {
    return this.boss.send(queue, data, { singletonKey: opts.singletonKey });
  }
  async get(queue: QueueName, id: string) {
    const job = await this.boss.getJobById<object>(queue, id);
    return job ? { id: job.id, state: job.state, output: job.output } : null;
  }
}

/**
 * Registers a handler. A DomainError is a poison message: retrying cannot fix bad input,
 * so the job completes with a "rejected" output and is logged, instead of burning retries.
 */
export async function work<T>(
  boss: PgBoss,
  queue: QueueName,
  log: Logger,
  handler: (data: T) => Promise<unknown>,
  pollingIntervalSeconds = 2,
): Promise<void> {
  await boss.work<T>(queue, { batchSize: 1, pollingIntervalSeconds }, async ([job]) => {
    if (!job) return;
    try {
      const out = await handler(job.data);
      jobsTotal.inc({ queue, outcome: 'ok' });
      return out;
    } catch (e) {
      if (e instanceof DomainError) {
        jobsTotal.inc({ queue, outcome: 'rejected' });
        log.error({ queue, jobId: job.id, code: e.code }, 'job rejected');
        return { status: 'rejected', code: e.code, message: e.message };
      }
      jobsTotal.inc({ queue, outcome: 'retry' });
      log.warn({ queue, jobId: job.id, err: (e as Error).message }, 'job failed, will retry');
      throw e;
    }
  });
}
