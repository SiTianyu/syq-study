interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/** Simple LRU cache with TTL (default 24h). */
export class LruTtlCache<T> {
  private readonly max: number;
  private readonly ttlMs: number;
  private readonly map = new Map<string, CacheEntry<T>>();

  constructor(opts: { max?: number; ttlMs?: number } = {}) {
    this.max = opts.max ?? 500;
    this.ttlMs = opts.ttlMs ?? 24 * 60 * 60 * 1000;
  }

  get(key: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    // LRU: refresh order
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.map.has(key)) this.map.delete(key);
    while (this.map.size >= this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest) this.map.delete(oldest);
    }
    this.map.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }
}

export const imageExtractCache = new LruTtlCache<unknown>();
export const gradeHomeworkCache = new LruTtlCache<unknown>();
export const extractQuestionsCache = new LruTtlCache<unknown>();
export const generateSimilarCache = new LruTtlCache<unknown>();
