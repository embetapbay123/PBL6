import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import { timingSafeEqual } from 'node:crypto';
import { config, ServiceId } from './config';
import { ApiError } from './errors';
import { internalRequest } from './http-client';
import { authContextCache } from './auth-cache';
export const Public = () => SetMetadata('public', true);
export const Roles = (...roles: string[]) => SetMetadata('roles', roles);
export const Permissions = (...permissions: string[]) => SetMetadata('permissions', permissions);
export const ServiceCallers = (...ids: (ServiceId | 'M4')[]) => SetMetadata('service_callers', ids);
export function verifyToken(token: string, publicKey: string) {
  try {
    const claims = jwt.verify(token, publicKey, { algorithms: ['RS256'], issuer: 'pbl6-identity', audience: 'pbl6-clients' });
    if (typeof claims === 'string' || typeof claims.sub !== 'string' || typeof claims.sid !== 'string') throw new Error();
    return claims;
  } catch { throw new ApiError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ.'); }
}
/** Compares bytes, not characters: `timingSafeEqual` throws when the byte lengths differ. */
export function equalSecret(left: string, right: string) {
  const a = Buffer.from(left); const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function verifyService(headers: Record<string, any>, keys: Record<string, string>, allowed: string[]) {
  const id = headers['x-service-id']; const value = headers['x-service-key'];
  if (typeof id !== 'string' || !allowed.includes(id) || typeof value !== 'string' || !keys[id]) throw new ApiError(401, 'INVALID_SERVICE_IDENTITY', 'Không xác thực được service.');
  if (!equalSecret(value, keys[id])) throw new ApiError(401, 'INVALID_SERVICE_IDENTITY', 'Không xác thực được service.');
  return id;
}
let localContext: ((token: string) => Promise<any>) | undefined;
/** M3 owns the auth context: it resolves in process instead of calling its own HTTP endpoint. */
export function useLocalContext(resolve: (token: string) => Promise<any>) { localContext = resolve; }
async function resolveLocally(resolve: (token: string) => Promise<any>, token: string) {
  try { return await resolve(token); }
  catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(503, 'DEPENDENCY_UNAVAILABLE', 'Dịch vụ liên quan không phản hồi.');
  }
}
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  async canActivate(ctx: ExecutionContext) {
    if (this.reflector.getAllAndOverride('public', [ctx.getHandler(), ctx.getClass()])) return true;
    const request = ctx.switchToHttp().getRequest();
    const c = config(process.env.SERVICE_ID as ServiceId);
    const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
    const claims = verifyToken(token, c.publicKey);
    // Signature/expiry are checked locally; the live context (status, roles, membership, session)
    // comes from M3. Only reads may use the short per-session cache (dropped as soon as M3 reports
    // a change); every write is authorised against M3's current state (docs/architecture.md).
    const readOnly = request.method === 'GET' || request.method === 'HEAD';
    const cache = c.id === 'M3' || !readOnly ? null : authContextCache(c.redisUrl);
    const cached = cache ? await cache.read(claims.sub as string, claims.sid as string) : {};
    let context = cached.context;
    if (!context) {
      context = c.id === 'M3' && localContext ? await resolveLocally(localContext, token)
        : await internalRequest<any>(`${c.identityUrl}/internal/context`, c.id, c.internalKeys[c.id], request.correlationId, { token });
      await cache?.write(claims.sub as string, claims.sid as string, cached.epochs, context);
    }
    const path=request.path??request.url?.split('?')[0]??'';
    const expected=request.headers['x-store-context'];
    // This is an assertion about the caller's Store, never a Store selector.
    // Resolve current authority first, then reject before any handler can write.
    if(/^\/(?:api\/v1\/)?store(?:\/|$)/i.test(path)&&expected!==undefined){
      if(typeof expected!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(expected))throw new ApiError(400,'INVALID_STORE_CONTEXT','Mã Store của yêu cầu không hợp lệ.');
      const member=context.store_membership;
      if(member?.status!=='ACTIVE'||typeof member.store_id!=='string'||member.store_id.toLowerCase()!==expected.toLowerCase())throw new ApiError(409,'STORE_CONTEXT_CHANGED','Phạm vi Store đã thay đổi. Đọc lại quyền và mở lại công việc trước khi thao tác.');
    }
    const roles = this.reflector.getAllAndOverride<string[]>('roles', [ctx.getHandler(), ctx.getClass()]);
    const hasRequiredRole = !roles?.length || roles.some(role => context.roles.includes(role));
    const permissions = this.reflector.getAllAndOverride<string[]>('permissions', [ctx.getHandler(), ctx.getClass()]);
    // Keep ADMIN routes fail-closed even if a controller omits explicit permission metadata.
    const requiredPermissions = [...new Set([...(permissions ?? []), ...(roles?.includes('ADMIN') ? ['platform.admin'] : [])])];
    const currentPermissions = new Set<string>(context.role_permissions ?? []);
    const hasRequiredPermissions = requiredPermissions.every(permission => currentPermissions.has(permission));
    if (!hasRequiredRole || !hasRequiredPermissions) throw new ApiError(403, 'FORBIDDEN', 'Access denied.');
    request.auth = { ...context, access_token: token };
    return true;
  }
}
@Injectable()
export class ServiceGuard implements CanActivate {
  constructor(private readonly reflector:Reflector) {}
  canActivate(ctx:ExecutionContext) {
    const request=ctx.switchToHttp().getRequest();
    const allowed=this.reflector.getAllAndOverride<string[]>('service_callers',[ctx.getHandler(),ctx.getClass()]) ?? [];
    request.caller=verifyService(request.headers,config(process.env.SERVICE_ID as ServiceId).internalKeys,allowed);
    return true;
  }
}
