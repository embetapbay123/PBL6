import { of, throwError, lastValueFrom } from 'rxjs';
jest.mock('../../identity-store-service/src/auth/auth-invalidation', () => ({ drainAuthInvalidations: jest.fn().mockResolvedValue(1) }));
import { drainAuthInvalidations } from '../../identity-store-service/src/auth/auth-invalidation';
import { AuthInvalidationInterceptor } from '../../identity-store-service/src/auth/auth-invalidation.interceptor';

const ctx = (method: string) => ({ switchToHttp: () => ({ getRequest: () => ({ method }) }) }) as any;

test('M3 write requests flush invalidations after success and failure, reads skip it', async () => {
  const drain = drainAuthInvalidations as jest.Mock;
  const interceptor = new AuthInvalidationInterceptor({ incr: jest.fn() } as any);
  await expect(lastValueFrom(interceptor.intercept(ctx('POST'), { handle: () => of('ok') }))).resolves.toBe('ok');
  expect(drain).toHaveBeenCalledTimes(1);
  await expect(lastValueFrom(interceptor.intercept(ctx('DELETE'), { handle: () => throwError(() => new Error('x')) }))).rejects.toThrow('x');
  expect(drain).toHaveBeenCalledTimes(2);
  await lastValueFrom(interceptor.intercept(ctx('GET'), { handle: () => of('read') }));
  expect(drain).toHaveBeenCalledTimes(2);
});
