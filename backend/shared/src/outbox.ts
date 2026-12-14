/**
 * Outbox storage operations used by the relay. Each call is its own short statement, so no
 * row lock is held while the relay talks to RabbitMQ: a claimed row is protected by a lease
 * (`locked_until`) and becomes claimable again if the worker dies mid-publish.
 */
import { returnedRow } from './postgres-returning';

export type Queryable = { query: (sql: string, params?: unknown[]) => Promise<any> };

export type OutboxRow = {
  id: string;
  event_type: string;
  payload: unknown;
  correlation_id: string;
  created_at: Date | string;
  attempts: number;
};

/** Attempts after which a still-failing event is reported for reconciliation (docs/architecture.md). */
export const OUTBOX_ALERT_ATTEMPTS = 5;
const LEASE_SECONDS = 30;

export async function claimOutbox(db: Queryable, limit = 20): Promise<OutboxRow[]> {
  const result = await db.query(
    `UPDATE outbox SET locked_until=now()+$2*interval '1 second'
      WHERE id IN (SELECT id FROM outbox
        WHERE published_at IS NULL AND next_attempt_at<=now() AND (locked_until IS NULL OR locked_until<now())
        ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT $1)
      RETURNING id,event_type,payload,correlation_id,created_at,attempts`,
    [limit, LEASE_SECONDS],
  );
  // TypeORM returns `[rows, count]` for UPDATE ... RETURNING; plain pg returns rows.
  const rows: OutboxRow[] =
    Array.isArray(result) && Array.isArray(result[0])
      ? result[0]
      : Array.isArray(result)
        ? result
        : (result?.rows ?? []);
  // RETURNING has no defined order; keep publication in creation order.
  return [...rows].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
}

export async function markPublished(db: Queryable, id: string) {
  await db.query('UPDATE outbox SET published_at=now(),locked_until=NULL WHERE id=$1', [id]);
}

/** Schedules a retry with the existing capped exponential backoff; returns the new attempt count. */
export async function markFailed(
  db: Queryable,
  row: Pick<OutboxRow, 'id' | 'attempts'>,
  random = Math.random,
): Promise<number> {
  const delay = Math.min(300, 2 ** Math.min(row.attempts, 8)) + random();
  const result = await db.query(
    "UPDATE outbox SET attempts=attempts+1,next_attempt_at=now()+$2*interval '1 second',locked_until=NULL WHERE id=$1 RETURNING attempts",
    [row.id, delay],
  );
  return Number(returnedRow<{ attempts: number }>(result)?.attempts ?? row.attempts + 1);
}

export function retentionDays(env: NodeJS.ProcessEnv, name: string, fallback: number) {
  const value = Number(env[name] ?? fallback);
  return Number.isInteger(value) && value >= 1 ? value : fallback;
}

/** Deletes published outbox rows and old inbox dedup keys in bounded batches. */
export async function pruneProcessedEvents(db: Queryable, env: NodeJS.ProcessEnv = process.env, batch = 5000) {
  const outboxDays = retentionDays(env, 'OUTBOX_RETENTION_DAYS', 7);
  const inboxDays = retentionDays(env, 'INBOX_RETENTION_DAYS', 30);
  await db.query(
    `DELETE FROM outbox WHERE id IN (SELECT id FROM outbox
      WHERE published_at IS NOT NULL AND published_at<now()-$1*interval '1 day' LIMIT $2)`,
    [outboxDays, batch],
  );
  await db.query(
    `DELETE FROM inbox WHERE (producer,event_id) IN (SELECT producer,event_id FROM inbox
      WHERE received_at<now()-$1*interval '1 day' LIMIT $2)`,
    [inboxDays, batch],
  );
}
