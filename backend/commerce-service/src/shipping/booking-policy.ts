import type { EntityManager } from 'typeorm';
import { ApiError } from '../../../shared/src/errors';
import { shippingConfig } from './ghn.adapter';
import { requireOpenStores } from './store-shipping-setting';

export const COD_LIMIT_VND = 50_000_000;

/** Every Shop must be open and have a pickup location that booking accepts. Changes to either share the commit locks. */
export async function requirePickupLocations(
  manager: EntityManager,
  stores: { id: string; name?: string }[],
  lock = false,
) {
  const ids = stores.map(store => store.id).sort();
  if (lock) {
    for (const id of ids) {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['shipping-location:' + id]);
    }
  }
  await requireOpenStores(manager, stores);
  const cfg = shippingConfig();
  const [missing] = await manager.query(
    `SELECT id FROM unnest($1::uuid[]) AS stores(id)
     WHERE NOT EXISTS (
       SELECT 1 FROM shipping_pickup_location p WHERE p.store_id=stores.id AND p.enabled AND
         ((p.provider='PLATFORM' AND p.environment='production' AND p.account_key='platform-internal')
           OR (p.provider='GHN' AND p.environment=$2 AND p.account_key=$3))
     ) LIMIT 1`,
    [ids, cfg.environment, cfg.accountKey],
  );
  if (missing) {
    const name = stores.find(store => store.id === missing.id)?.name ?? 'Cửa hàng';
    throw new ApiError(
      422,
      'PICKUP_NOT_AVAILABLE',
      `${name} chưa có kho lấy hàng. Hãy bỏ chọn hàng của cửa hàng này hoặc thử lại sau.`,
    );
  }
}

/** Must run under the same per-store lock as checkout, before disabling either carrier. */
export async function checkPickupDeactivation(manager: EntityManager, storeId: string, provider: string) {
  const [pending] = await manager.query(
    `SELECT count(*)::int AS total FROM "order"
     WHERE store_id=$1 AND shipping_mode=$2
       AND status IN ('PREPARING','AWAITING_PAYMENT','RECOVERING','PENDING','CONFIRMED','PROCESSING')`,
    [storeId, provider],
  );
  if (pending.total) {
    throw new ApiError(
      409,
      'PICKUP_IN_USE',
      `Còn ${pending.total} đơn chưa bàn giao. Hãy xử lý các đơn này trước khi tắt kho.`,
    );
  }
}
