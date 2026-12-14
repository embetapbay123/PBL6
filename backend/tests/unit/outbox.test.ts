import { claimOutbox, markFailed, markPublished, pruneProcessedEvents, retentionDays } from '../../shared/src/outbox';

const db = () => ({ query: jest.fn() });

test('claim takes a lease without a long transaction and returns rows in creation order', async () => {
  const d = db();
  d.query.mockResolvedValueOnce([[
    { id: 'b', created_at: '2026-12-01T00:00:02Z', attempts: 0 },
    { id: 'a', created_at: '2026-12-01T00:00:01Z', attempts: 0 },
  ], 2]);
  const rows = await claimOutbox(d, 20);
  expect(rows.map(r => r.id)).toEqual(['a', 'b']);
  const [sql, params] = d.query.mock.calls[0];
  expect(sql).toContain('locked_until IS NULL OR locked_until<now()');
  expect(sql).toContain('FOR UPDATE SKIP LOCKED');
  expect(params).toEqual([20, 30]);
});

test('claim accepts plain row arrays', async () => {
  const d = db();
  d.query.mockResolvedValueOnce([{ id: 'a', created_at: new Date(), attempts: 0 }]);
  expect((await claimOutbox(d)).map(r => r.id)).toEqual(['a']);
});

test('published rows release their lease', async () => {
  const d = db();
  await markPublished(d, 'a');
  expect(d.query.mock.calls[0][0]).toContain('published_at=now(),locked_until=NULL');
});

test('failures keep the capped backoff and report the new attempt count', async () => {
  const d = db();
  d.query.mockResolvedValueOnce([[{ attempts: 5 }], 1]);
  expect(await markFailed(d, { id: 'a', attempts: 4 }, () => 0)).toBe(5);
  expect(d.query.mock.calls[0][1]).toEqual(['a', 16]);
  d.query.mockResolvedValueOnce([[{ attempts: 21 }], 1]);
  await markFailed(d, { id: 'a', attempts: 20 }, () => 0);
  expect(d.query.mock.calls[1][1]).toEqual(['a', 256]);
});

test('pruning deletes only published outbox rows and old inbox keys, in batches', async () => {
  const d = db();
  d.query.mockResolvedValue([]);
  await pruneProcessedEvents(d, { OUTBOX_RETENTION_DAYS: '3' } as any, 100);
  expect(d.query.mock.calls[0][0]).toContain('published_at IS NOT NULL');
  expect(d.query.mock.calls[0][1]).toEqual([3, 100]);
  expect(d.query.mock.calls[1][0]).toContain('DELETE FROM inbox');
  expect(d.query.mock.calls[1][1]).toEqual([30, 100]);
});

test('invalid retention settings fall back to defaults', () => {
  expect(retentionDays({ X: '0' } as any, 'X', 7)).toBe(7);
  expect(retentionDays({ X: 'abc' } as any, 'X', 7)).toBe(7);
  expect(retentionDays({} as any, 'X', 7)).toBe(7);
  expect(retentionDays({ X: '14' } as any, 'X', 7)).toBe(14);
});
