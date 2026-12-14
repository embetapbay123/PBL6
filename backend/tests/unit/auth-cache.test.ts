import { ALL_EPOCH_KEY, AuthContextCache, authCacheTtlSeconds, userEpochKey } from '../../shared/src/auth-cache';
import { drainAuthInvalidations } from '../../identity-store-service/src/auth/auth-invalidation';

function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    mget: jest.fn(async (...keys: string[]) => keys.map(k => store.get(k) ?? null)),
    set: jest.fn(async (k: string, v: string) => { store.set(k, v); return 'OK'; }),
    incr: jest.fn(async (k: string) => { const n = Number(store.get(k) ?? 0) + 1; store.set(k, String(n)); return n; }),
  };
}

test('a cached context is served only while user and global epochs are unchanged', async () => {
  const redis = fakeRedis();
  const cache = new AuthContextCache(redis as any, 15);
  const first = await cache.read('u1', 's1');
  expect(first.context).toBeUndefined();
  await cache.write('u1', 's1', first.epochs, { user_id: 'u1', roles: ['ADMIN'] });
  expect((await cache.read('u1', 's1')).context).toEqual({ user_id: 'u1', roles: ['ADMIN'] });
  expect((await cache.read('u1', 's2')).context).toBeUndefined();

  await redis.incr(userEpochKey('u1'));
  expect((await cache.read('u1', 's1')).context).toBeUndefined();

  const again = await cache.read('u1', 's1');
  await cache.write('u1', 's1', again.epochs, { user_id: 'u1', roles: [] });
  await redis.incr(ALL_EPOCH_KEY);
  expect((await cache.read('u1', 's1')).context).toBeUndefined();
});

test('redis errors fall back to M3 and never serve a context', async () => {
  const cache = new AuthContextCache({ mget: jest.fn().mockRejectedValue(new Error('down')), set: jest.fn() } as any, 15);
  await expect(cache.read('u1', 's1')).resolves.toEqual({});
  await cache.write('u1', 's1', undefined, {});
});

test('cache is off in jest unless enabled and TTL is bounded', () => {
  expect(authCacheTtlSeconds({ NODE_ENV: 'test' } as any)).toBe(0);
  expect(authCacheTtlSeconds({ NODE_ENV: 'production' } as any)).toBe(15);
  expect(authCacheTtlSeconds({ NODE_ENV: 'development', JEST_WORKER_ID: '1' } as any)).toBe(0);
  expect(authCacheTtlSeconds({ AUTH_CONTEXT_CACHE: '0' } as any)).toBe(0);
  expect(authCacheTtlSeconds({ AUTH_CONTEXT_CACHE: '1', AUTH_CONTEXT_TTL_SECONDS: '5' } as any)).toBe(5);
  expect(authCacheTtlSeconds({ AUTH_CONTEXT_CACHE: '1', AUTH_CONTEXT_TTL_SECONDS: '999' } as any)).toBe(15);
});

test('M3 drains invalidation rows into epoch bumps and deletes them only after Redis succeeds', async () => {
  const redis = fakeRedis();
  const manager = { query: jest.fn() };
  const source = { transaction: (fn: any) => fn(manager) } as any;
  manager.query.mockResolvedValueOnce([{ id: '1', user_id: 'u1' }, { id: '2', user_id: 'u1' }, { id: '3', user_id: null }]).mockResolvedValueOnce([]);
  expect(await drainAuthInvalidations(source, redis)).toBe(3);
  expect(redis.incr).toHaveBeenCalledTimes(2);
  expect(redis.store.get(userEpochKey('u1'))).toBe('1');
  expect(redis.store.get(ALL_EPOCH_KEY)).toBe('1');
  expect(manager.query.mock.calls[1][1]).toEqual([['1', '2', '3']]);

  manager.query.mockReset().mockResolvedValueOnce([{ id: '4', user_id: 'u2' }]);
  redis.incr.mockRejectedValueOnce(new Error('down'));
  await expect(drainAuthInvalidations(source, redis)).rejects.toThrow('down');
  expect(manager.query).toHaveBeenCalledTimes(1);
});
