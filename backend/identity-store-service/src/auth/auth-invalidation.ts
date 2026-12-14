import type { DataSource } from 'typeorm';
import { ALL_EPOCH_KEY, userEpochKey } from '../../../shared/src/auth-cache';

type EpochStore = { incr: (key: string) => Promise<unknown> };

/**
 * Turns rows written by the auth_invalidation triggers (migration 019) into Redis epoch bumps,
 * which make other services drop their cached auth context. Rows are deleted only after every
 * bump succeeded, so a Redis outage delays invalidation instead of losing it; cache TTL bounds
 * the delay either way.
 */
export async function drainAuthInvalidations(source: DataSource, redis: EpochStore, batch = 500): Promise<number> {
  return source.transaction(async manager => {
    const rows: { id: string; user_id: string | null }[] = await manager.query(
      'SELECT id,user_id FROM auth_invalidation ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED',
      [batch],
    );
    if (!rows.length) return 0;
    const keys = new Set(rows.map(row => (row.user_id ? userEpochKey(row.user_id) : ALL_EPOCH_KEY)));
    for (const key of keys) await redis.incr(key);
    await manager.query('DELETE FROM auth_invalidation WHERE id=ANY($1::bigint[])', [rows.map(row => row.id)]);
    return rows.length;
  });
}
