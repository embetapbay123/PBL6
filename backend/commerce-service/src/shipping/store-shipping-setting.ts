import type { DataSource, EntityManager } from 'typeorm';
import { audit } from '../../../shared/src/audit';
import { database } from '../../../shared/src/database';
import { ApiError } from '../../../shared/src/errors';
import type { OperationInputs, OperationOutputs } from '../../../shared/src/operations.generated';
import { requireStorePermission } from '../scope';

type Setting = Omit<OperationOutputs['getStoreShippingSetting'], 'locations'>;
type Reader = Pick<EntityManager, 'query'>;
const DEFAULTS: Setting = { paused: false, pickup_from: '08:00', pickup_to: '18:00', version: 0 };
/** How many days ahead a pickup can be booked, today included. */
const PICKUP_DAYS = 4;
const DAY_MS = 86_400_000;

const vietnam = (at: number, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', ...options }).format(at);
export const dayInVietnam = (at: number) => vietnam(at, { year: 'numeric', month: '2-digit', day: '2-digit' });
const timeInVietnam = (at: number) => vietnam(at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const isDay = (value: string) => {
  const at = Date.parse(value + 'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(at) && new Date(at).toISOString().startsWith(value);
};
export const showDay = (value: string) => value.split('-').reverse().join('/');

/**
 * Days the carrier can still come: today until pickup hours end, then days before the hand-over deadline.
 * The nearest day is always offered, so an order close to its deadline can still be booked.
 */
export function pickupDates(setting: Pick<Setting, 'pickup_to'>, now = Date.now(), deadline?: number) {
  const first = timeInVietnam(now) < setting.pickup_to ? 0 : 1;
  return Array.from({ length: PICKUP_DAYS - first }, (_, i) => dayInVietnam(now + (first + i) * DAY_MS)).filter(
    (day, i) => i === 0 || deadline === undefined || day < dayInVietnam(deadline),
  );
}

/** When an accepted order is cancelled if the carrier has not taken it (BR-47). A new order is accepted now. */
export async function handoverDeadline(manager: Reader, orderId: string) {
  const [row] = await manager.query(
    "SELECT created_at FROM order_status_history WHERE order_id=$1 AND to_status='CONFIRMED' ORDER BY created_at DESC,id DESC LIMIT 1",
    [orderId],
  );
  const setting = Number(process.env.ORDER_HANDOVER_DEADLINE_HOURS);
  const hours = setting > 0 ? setting : 72;
  return (row ? new Date(row.created_at).getTime() : Date.now()) + hours * 3_600_000;
}

export async function readShippingSetting(manager: Reader, storeId: string, now = Date.now()): Promise<Setting> {
  const [row] = await manager.query(
    `SELECT paused,pause_note,to_char(resume_on,'YYYY-MM-DD') AS resume_on,pickup_from,pickup_to,version
     FROM store_shipping_setting WHERE store_id=$1`,
    [storeId],
  );
  if (!row) return { ...DEFAULTS };
  // The holiday ends by itself on the chosen day.
  const paused = row.paused && (!row.resume_on || dayInVietnam(now) < row.resume_on);
  return {
    paused,
    ...(paused && row.pause_note ? { pause_note: row.pause_note } : {}),
    ...(paused && row.resume_on ? { resume_on: row.resume_on } : {}),
    pickup_from: row.pickup_from,
    pickup_to: row.pickup_to,
    version: row.version,
  };
}

/** Checkout refuses a Shop on holiday. Orders it already has are not affected. */
export async function requireOpenStores(manager: Reader, stores: { id: string; name?: string }[], now = Date.now()) {
  const [paused] = await manager.query(
    `SELECT store_id,to_char(resume_on,'YYYY-MM-DD') AS resume_on FROM store_shipping_setting
     WHERE store_id=ANY($1::uuid[]) AND paused AND (resume_on IS NULL OR resume_on>$2::date) LIMIT 1`,
    [stores.map((store) => store.id), dayInVietnam(now)],
  );
  if (!paused) return;
  const name = stores.find((store) => store.id === paused.store_id)?.name ?? 'Cửa hàng';
  throw new ApiError(
    422,
    'STORE_PAUSED',
    `${name} đang tạm nghỉ${paused.resume_on ? ` đến ${showDay(paused.resume_on)}` : ''}. Hãy bỏ chọn hàng của cửa hàng này hoặc quay lại sau.`,
  );
}

export class StoreShippingSettingService {
  constructor(private readonly source: DataSource = database) {}

  private async view(manager: Reader, storeId: string): Promise<OperationOutputs['getStoreShippingSetting']> {
    const locations = await manager.query(
      'SELECT * FROM shipping_pickup_location WHERE store_id=$1 AND enabled ORDER BY created_at,id',
      [storeId],
    );
    return {
      ...(await readShippingSetting(manager, storeId)),
      locations: locations.map((row: any) => ({
        id: row.id,
        store_id: row.store_id,
        name: row.name,
        ...(row.shop_id ? { shop_id: row.shop_id } : {}),
        provider: row.provider,
        environment: row.environment,
        address: row.address_json,
        enabled: row.enabled,
        version: row.version,
      })),
    };
  }

  read(auth: any) {
    return this.view(this.source.manager, requireStorePermission(auth, 'order.store.read_status_cancel'));
  }

  async opening(storeId: string): Promise<OperationOutputs['getStoreOpening']> {
    const { paused, pause_note, resume_on } = await readShippingSetting(this.source.manager, storeId);
    return { paused, ...(pause_note ? { pause_note } : {}), ...(resume_on ? { resume_on } : {}) };
  }

  async save(input: OperationInputs['saveStoreShippingSetting']['body'], auth: any, trace: string) {
    const member = auth?.store_membership;
    if (!auth?.user_id || !member?.store_id || member.status !== 'ACTIVE' || member.role !== 'OWNER')
      throw new ApiError(403, 'OWNER_REQUIRED', 'Chỉ chủ Shop được đổi giờ lấy hàng và chế độ tạm nghỉ.');
    const storeId: string = member.store_id;
    if (input.pickup_from >= input.pickup_to)
      throw new ApiError(422, 'PICKUP_HOURS_INVALID', 'Giờ kết thúc phải sau giờ bắt đầu.');
    if (input.paused && input.resume_on && (!isDay(input.resume_on) || input.resume_on <= dayInVietnam(Date.now())))
      throw new ApiError(422, 'RESUME_DATE_INVALID', 'Ngày mở lại phải từ ngày mai trở đi.');
    return this.source.transaction(async (manager) => {
      // The same lock as checkout, so an order never slips in while the Shop goes on holiday.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['shipping-location:' + storeId]);
      const before = await readShippingSetting(manager, storeId);
      if (before.version !== input.expected_version)
        throw new ApiError(409, 'VERSION_CONFLICT', 'Cài đặt đã thay đổi. Hãy tải lại.');
      await manager.query(
        `INSERT INTO store_shipping_setting(store_id,paused,pause_note,resume_on,pickup_from,pickup_to,updated_by)
         VALUES($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT(store_id) DO UPDATE SET paused=excluded.paused,pause_note=excluded.pause_note,resume_on=excluded.resume_on,
           pickup_from=excluded.pickup_from,pickup_to=excluded.pickup_to,updated_by=excluded.updated_by,
           version=store_shipping_setting.version+1,updated_at=now()`,
        [
          storeId,
          input.paused,
          (input.paused && input.pause_note?.trim()) || null,
          (input.paused && input.resume_on) || null,
          input.pickup_from,
          input.pickup_to,
          auth.user_id,
        ],
      );
      const after = await readShippingSetting(manager, storeId);
      await audit(manager, 'M2', auth.user_id, 'StoreShippingSetting', storeId, 'SAVE_SHIPPING_SETTING', trace, before, after);
      return this.view(manager, storeId);
    });
  }
}
