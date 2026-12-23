import { verifyService } from './auth';

// A classroom can share a single IP. Only public catalog reads may opt into
// a separate allowance, capped at the supported high-traffic profile.
export function publicReadLimit(raw = process.env.CATALOG_READS_PER_MINUTE) {
  if (!raw || !/^[1-9]\d{0,3}$/.test(raw) || Number(raw) > 6000) return undefined;
  return Number(raw);
}

/** Authenticated service reads share a bounded caller budget, never the public IP budget.
 * This only classifies throttling; it grants no Product visibility or mutation permission.
 */
export function rateBudget(service: string, method: string, path: string, ip: string,
  headers: Record<string, unknown>, keys: Record<string, string>, readLimit = publicReadLimit()) {
  const publicCatalog = path === '/api/v1/products' || /^\/api\/v1\/products\/[0-9a-f-]{36}$/i.test(path);
  if (service === 'M1' && method === 'GET' && publicCatalog &&
      (headers['x-service-id'] !== undefined || headers['x-service-key'] !== undefined)) {
    const caller = verifyService(headers, keys, ['M2', 'M4']);
    return { scope: 'catalog-service:' + caller, limit: 6000 };
  }
  if (readLimit && service === 'M1' && method === 'GET' &&
      (publicCatalog || path === '/api/v1/categories')) {
    return { scope: 'catalog-read:' + ip, limit: readLimit };
  }
  const login = path === '/api/v1/auth/login' || path === '/api/v1/auth/demo-login';
  return { scope: (login ? 'login:' : 'api:') + ip, limit: login ? 30 : 600 };
}
