import { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import Redis from 'ioredis';
import { from, Observable } from 'rxjs';
import { catchError, concatMap, map } from 'rxjs/operators';
import { database } from '../../../shared/src/database';
import { drainAuthInvalidations } from './auth-invalidation';

/**
 * After any M3 write request, publish pending auth invalidations before the response is sent,
 * so a client that just logged out or lost a permission is rejected by M1/M2 on its next call.
 * Failures are left to the worker's periodic drain and never change the response.
 */
export class AuthInvalidationInterceptor implements NestInterceptor {
  constructor(private readonly redis: Pick<Redis, 'incr'>) {}
  private flush() {
    return drainAuthInvalidations(database, this.redis).catch(() => 0);
  }
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const method = context.switchToHttp().getRequest()?.method;
    if (!method || method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next.handle();
    return next.handle().pipe(
      concatMap(value => from(this.flush()).pipe(map(() => value))),
      catchError(error =>
        from(this.flush()).pipe(
          concatMap(() => {
            throw error;
          }),
        ),
      ),
    );
  }
}

export function createAuthInvalidationInterceptor(redisUrl: string) {
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 1, enableOfflineQueue: false, commandTimeout: 200 });
  redis.on('error', () => {});
  return new AuthInvalidationInterceptor(redis);
}
