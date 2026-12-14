import Redis from 'ioredis';

/**
 * Short-lived cache of the auth context M3 resolves for a session.
 *
 * A cached entry is used only while both epochs it was stored with are still current:
 * `authepoch:<user>` (bumped by M3 when that user's status, roles, membership or sessions
 * change) and `authepoch:all` (bumped when the role/permission catalogue changes).
 * Any Redis error falls back to asking M3, so the cache can only make a check slower,
 * never skip it.
 */
export type AuthEpochs = { user: string; all: string };
type Entry = { epochs: AuthEpochs; context: any };

export const userEpochKey = (userId: string) => `authepoch:${userId}`;
export const ALL_EPOCH_KEY = 'authepoch:all';
const contextKey = (userId: string, sid: string) => `authctx:${userId}:${sid}`;

export function authCacheTtlSeconds(env: NodeJS.ProcessEnv = process.env) {
  // Jest runs (JEST_WORKER_ID, even with NODE_ENV=development in the tools container) talk to
  // M3 directly unless a test opts in, so no Redis connection outlives the suite.
  const underTest = env.NODE_ENV === 'test' || env.JEST_WORKER_ID !== undefined;
  const enabled = env.AUTH_CONTEXT_CACHE ?? (underTest ? '0' : '1');
  if (enabled !== '1') return 0;
  const ttl = Number(env.AUTH_CONTEXT_TTL_SECONDS ?? 15);
  return Number.isInteger(ttl) && ttl >= 0 && ttl <= 60 ? ttl : 15;
}

export type RedisLike = Pick<Redis, 'mget' | 'set'>;

export class AuthContextCache {
  constructor(
    private readonly redis: RedisLike,
    private readonly ttlSeconds: number,
  ) {}

  /** Returns the cached context, or the current epochs to store with a fresh one. */
  async read(userId: string, sid: string): Promise<{ context?: any; epochs?: AuthEpochs }> {
    try {
      const [raw, user, all] = await this.redis.mget(contextKey(userId, sid), userEpochKey(userId), ALL_EPOCH_KEY);
      const epochs = { user: user ?? '0', all: all ?? '0' };
      if (raw) {
        const entry = JSON.parse(raw) as Entry;
        if (entry.epochs.user === epochs.user && entry.epochs.all === epochs.all)
          return { context: entry.context, epochs };
      }
      return { epochs };
    } catch {
      return {};
    }
  }

  /** Stores a context read from M3 under the epochs observed *before* asking M3. */
  async write(userId: string, sid: string, epochs: AuthEpochs | undefined, context: any) {
    if (!epochs || this.ttlSeconds <= 0) return;
    try {
      await this.redis.set(
        contextKey(userId, sid),
        JSON.stringify({ epochs, context } satisfies Entry),
        'EX',
        this.ttlSeconds,
      );
    } catch {
      /* cache is optional */
    }
  }
}

let shared: AuthContextCache | null | undefined;
/** Process-wide cache, or null when disabled. */
export function authContextCache(
  redisUrl: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): AuthContextCache | null {
  if (shared !== undefined) return shared;
  const ttl = authCacheTtlSeconds(env);
  if (!ttl || !redisUrl) return (shared = null);
  const redis = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 500,
    commandTimeout: 200,
  });
  redis.on('error', () => {});
  return (shared = new AuthContextCache(redis, ttl));
}
