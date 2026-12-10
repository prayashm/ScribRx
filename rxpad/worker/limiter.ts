export interface UsageRequest {
  day: string;
  ipHash: string;
  ipDailyLimit: number;
  globalDailyLimit: number;
}

export type UsageResult = { allowed: true } | { allowed: false; reason: 'ip_limit' | 'global_limit' };

interface DurableObjectStorageLike {
  get<T>(key: string): Promise<T | undefined>;
  put(entries: Record<string, unknown>): Promise<void>;
  deleteAll(): Promise<void>;
}

/**
 * Counts AI requests per day. All traffic goes through one instance, so the counts
 * are exact. It stores only salted IP hashes and clears them when the day changes.
 */
export class UsageLimiter {
  private storage: DurableObjectStorageLike;

  constructor(state: { storage: DurableObjectStorageLike }) {
    this.storage = state.storage;
  }

  async fetch(request: Request): Promise<Response> {
    return Response.json(await this.consume((await request.json()) as UsageRequest));
  }

  async consume({ day, ipHash, ipDailyLimit, globalDailyLimit }: UsageRequest): Promise<UsageResult> {
    if ((await this.storage.get<string>('day')) !== day) {
      await this.storage.deleteAll();
      await this.storage.put({ day });
    }

    const globalCount = (await this.storage.get<number>('global')) ?? 0;
    if (globalCount >= globalDailyLimit) return { allowed: false, reason: 'global_limit' };

    const ipKey = `ip:${ipHash}`;
    const ipCount = (await this.storage.get<number>(ipKey)) ?? 0;
    if (ipCount >= ipDailyLimit) return { allowed: false, reason: 'ip_limit' };

    await this.storage.put({ global: globalCount + 1, [ipKey]: ipCount + 1 });
    return { allowed: true };
  }
}
