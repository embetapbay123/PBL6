jest.mock('../../shared/src/database', () => ({ database: { query: jest.fn(), transaction: jest.fn() } }));
jest.mock('../../shared/src/config', () => ({
  config: jest.fn(() => ({ id: 'M3', publicKey: 'public-key', origin: 'http://web', secureCookie: true, identityUrl: 'http://m3', internalKeys: { M3: 'key' } })),
  required: jest.fn(() => 'value'),
}));
jest.mock('jsonwebtoken', () => ({ __esModule: true, default: { verify: jest.fn(() => ({ sub: 'u1', sid: 's1' })) } }));
jest.mock('../../shared/src/http-client', () => ({ internalRequest: jest.fn() }));

import { database } from '../../shared/src/database';
import { AuthGuard, equalSecret, useLocalContext } from '../../shared/src/auth';
import { internalRequest } from '../../shared/src/http-client';
import { AuthController } from '../../identity-store-service/src/auth/auth.controller';
import { AuthService } from '../../identity-store-service/src/auth/auth.service';

const mail = { sendVerificationEmail: jest.fn(async () => {}), sendPasswordResetEmail: jest.fn(async () => {}) };

test('verification fails when the account is no longer pending (driver returns [rows, count])', async () => {
  const manager = { query: jest.fn(async (sql: string) =>
    sql.startsWith('SELECT user_id') ? [{ user_id: 'u1' }]
      : sql.startsWith('SELECT id, user_id') ? [{ id: 't1', user_id: 'u1', consumed_at: null, expires_at: new Date(Date.now() + 60000) }]
        : sql.startsWith('UPDATE "user"') ? [[], 0] : []) };
  (database.transaction as jest.Mock).mockImplementation(work => work(manager));
  await expect(new AuthService(mail).verify('token')).rejects.toMatchObject({ status: 400, response: { code: 'VERIFICATION_FAILED' } });
});

test('registration answers the same for a new and an existing email', async () => {
  const query = database.query as jest.Mock;
  (database.transaction as jest.Mock).mockImplementation(work => work({ query: jest.fn(async () => [{ id: 'role' }]) }));
  query.mockResolvedValueOnce([]);
  const created = await new AuthService(mail).register('new@example.test', 'Password-123');
  query.mockResolvedValueOnce([{ id: 'u1', status: 'ACTIVE' }]);
  expect(await new AuthService(mail).register('old@example.test', 'Password-123')).toEqual(created);
  expect(created).not.toHaveProperty('user_id');
});

test('a CSRF header with the right length but multi-byte characters is rejected, not a crash', async () => {
  expect(equalSecret('é'.repeat(4), 'a'.repeat(4))).toBe(false);
  expect(equalSecret('same', 'same')).toBe(true);
  const request: any = { cookies: { pbl6_refresh: 'r', pbl6_csrf: 'a'.repeat(48) }, headers: { origin: 'http://web', 'x-csrf-token': 'é'.repeat(48) } };
  await expect(new AuthController(new AuthService(mail)).refresh({} as any, request, {} as any)).rejects.toMatchObject({ status: 403, response: { code: 'CSRF_REJECTED' } });
});

test('M3 resolves its own context in process and still fails closed', async () => {
  const resolve = jest.fn().mockResolvedValueOnce({ user_id: 'u1', roles: ['CUSTOMER'] }).mockRejectedValueOnce(new Error('database down'));
  useLocalContext(resolve);
  const request: any = { method: 'POST', path: '/api/v1/me', headers: { authorization: 'Bearer t' } };
  const ctx: any = { getHandler: () => ({}), getClass: () => ({}), switchToHttp: () => ({ getRequest: () => request }) };
  const guard = new AuthGuard({ getAllAndOverride: () => undefined } as any);
  await expect(guard.canActivate(ctx)).resolves.toBe(true);
  expect(resolve).toHaveBeenCalledWith('t');
  await expect(guard.canActivate(ctx)).rejects.toMatchObject({ status: 503 });
  expect(internalRequest).not.toHaveBeenCalled();
});
