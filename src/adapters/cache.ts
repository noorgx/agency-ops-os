import { LRUCache } from 'lru-cache';

/**
 * Cache-aside for small, read-heavy lists (clients, projects, team).
 * TTL 60 s. Our own writes invalidate at once; edits made in the Airtable UI show up within the TTL.
 * lru-cache fetchMethod coalesces concurrent misses, so a cold key costs one Airtable call (stampede guard).
 */
export class ReadCache {
  private readonly cache: LRUCache<string, object>;
  hits = 0;
  misses = 0;
  constructor(ttlMs = 60_000) {
    this.cache = new LRUCache<string, object>({
      max: 500,
      ttl: ttlMs,
      fetchMethod: async (_key, _stale, { context }) => {
        this.misses++;
        return (context as () => Promise<object>)();
      },
    });
  }
  async get<T extends object>(key: string, load: () => Promise<T>): Promise<T> {
    if (this.cache.has(key)) this.hits++;
    return (await this.cache.fetch(key, { context: load })) as T;
  }
  invalidate(prefix: string): void {
    for (const k of this.cache.keys()) if (k.startsWith(prefix)) this.cache.delete(k);
  }
}
