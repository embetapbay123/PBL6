import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** One database session (pg Client or a PoolClient): the advisory lock is per session. */
export type MigrationSession = { query: (sql: string, params?: unknown[]) => Promise<{ rowCount: number | null }> };

const LOCK_ID = 721602;

/**
 * Applies `NNN_name.sql` files from `folder` in name order, once each, recording them in
 * `schema_migration`. A session-level advisory lock serialises concurrent runners.
 * Used by the migrate tool for M1–M4 and by delivery-service at startup.
 */
export async function applyMigrations(session: MigrationSession, folder: string, label: string, log = console.log) {
  await session.query(
    'CREATE TABLE IF NOT EXISTS schema_migration(version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
  );
  await session.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
  try {
    for (const file of readdirSync(folder)
      .filter(f => f.endsWith('.sql'))
      .sort()) {
      if ((await session.query('SELECT 1 FROM schema_migration WHERE version=$1', [file])).rowCount) continue;
      await session.query('BEGIN');
      try {
        await session.query(readFileSync(resolve(folder, file), 'utf8'));
        await session.query('INSERT INTO schema_migration(version) VALUES($1)', [file]);
        await session.query('COMMIT');
        log(`${label}: applied ${file}`);
      } catch (error) {
        await session.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    await session.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]);
  }
}
