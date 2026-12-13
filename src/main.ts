import pino from 'pino';
import { loadConfig } from './config.js';
import { buildContainer } from './container.js';

const cfg = loadConfig();
const log = pino({ level: cfg.LOG_LEVEL });
const c = await buildContainer(cfg, log);

if (cfg.ROLE !== 'api') {
  await c.startWorkers();
  log.info('workers started');
}
const app = cfg.ROLE !== 'worker' ? await c.startApi() : null;
if (app) await app.listen({ host: '0.0.0.0', port: cfg.PORT });

// Graceful shutdown: stop taking requests, let running jobs finish, close the pool.
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, async () => {
    log.info({ sig }, 'shutting down');
    await app?.close();
    await c.stop();
    process.exit(0);
  });
}
