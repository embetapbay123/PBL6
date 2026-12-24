import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { StoreOrderNoteService } from '../../commerce-service/src/order/store-order-note.service';
import { PaymentService } from '../../commerce-service/src/payment/payment.service';
import { ReturnsService } from '../../commerce-service/src/returns/returns.service';
import { requirePickupLocations } from '../../commerce-service/src/shipping/booking-policy';
import { shippingConfig } from '../../commerce-service/src/shipping/ghn.adapter';
import { PlatformDeliveryService } from '../../commerce-service/src/shipping/platform-delivery.service';
import { ShippingService } from '../../commerce-service/src/shipping/shipping.service';
import { dayInVietnam, StoreShippingSettingService } from '../../commerce-service/src/shipping/store-shipping-setting';
import { schemaErrors } from '../../shared/src/contract-validation';
import contracts from '../../shared/src/contracts.runtime.generated.json';

const url = process.env.SHIPPING_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const code = (value: string) => ({ response: { code: value } });
const day = (offset: number) => dayInVietnam(Date.now() + offset * 86_400_000);
const conforms = (operation: string, value: unknown) =>
  expect(schemaErrors(value, (contracts as any).operations[operation].responses['200'])).toEqual([]);

suite('Shop note, pickup day, holiday mode and return claims', () => {
  let db: DataSource, root: DataSource, schema: string;
  const env = { ...process.env };
  const store = randomUUID(), customer = randomUUID(), pickup = randomUUID();
  const member = { store_id: store, role: 'OWNER', status: 'ACTIVE', permissions: [] as string[] };
  const owner = { user_id: randomUUID(), roles: ['STORE_OWNER'], store_membership: member };
  const seller = { user_id: randomUUID(), roles: ['SELLER'], store_membership: { ...member, role: 'SELLER', permissions: ['order.store.read_status_cancel'] } };
  const other = { ...owner, store_membership: { ...member, store_id: randomUUID() } };
  const admin = { user_id: randomUUID(), roles: ['ADMIN'], role_permissions: ['platform.admin'] };
  const address = { recipient_name: 'Khách thử', phone: '0900000000', line1: '1 Đường Mẫu', ward: 'Phường A', city: 'Huế' };
  const hours = { pickup_from: '00:00', pickup_to: '23:59' };
  let shipping: ShippingService, settings: StoreShippingSettingService, notes: StoreOrderNoteService, returns: ReturnsService;

  beforeAll(async () => {
    if (new URL(url!).pathname !== '/shipping_test') throw new Error('Use a dedicated shipping_test database');
    Object.assign(process.env, { DELIVERY_API_URL: 'http://127.0.0.1:1', DELIVERY_API_KEY: 'k'.repeat(24), DELIVERY_WEBHOOK_SECRET: 's'.repeat(24) });
    root = await new DataSource({ type: 'postgres', url }).initialize();
    schema = 'handling_' + randomUUID().replace(/-/g, '');
    await root.query('CREATE SCHEMA ' + schema);
    db = await new DataSource({ type: 'postgres', url, extra: { options: '-csearch_path=' + schema + ',public' } }).initialize();
    const folder = resolve(__dirname, '../../commerce-service/migrations');
    for (const file of readdirSync(folder).filter((f) => f.endsWith('.sql')).sort()) await db.query(readFileSync(resolve(folder, file), 'utf8'));
    shipping = new ShippingService(db, shippingConfig({}));
    settings = new StoreShippingSettingService(db);
    notes = new StoreOrderNoteService(db);
    returns = new ReturnsService(db);
    await new PlatformDeliveryService(db).savePickup({ id: pickup, store_id: store, name: 'Kho', address, enabled: true, expected_version: 0 }, admin, 'test');
  });
  afterAll(async () => {
    process.env = env;
    if (db?.isInitialized) await db.destroy();
    if (root?.isInitialized) {
      if (/^handling_[a-f0-9]{32}$/.test(schema)) await root.query('DROP SCHEMA ' + schema + ' CASCADE');
      await root.destroy();
    }
  });

  async function order(status = 'PROCESSING', confirmedHoursAgo = 1) {
    const id = randomUUID();
    await db.query(`INSERT INTO "order"(id,purchase_group_id,customer_user_id,store_id,address_snapshot,status,payment_method,shipping_mode,goods_vnd,store_discount_vnd,platform_discount_vnd,shipping_vnd,payable_vnd)
      VALUES($1,$1,$2,$3,$4,'PREPARING','COD','PLATFORM',100000,0,0,20000,120000)`, [id, customer, store, address]);
    await db.query(`INSERT INTO order_item(order_id,product_id,variant_id,product_snapshot,sku_snapshot,unit_price_vnd,quantity,line_total_vnd) VALUES($1,$2,$3,'{"title":"Áo"}','AO',100000,1,100000)`, [id, randomUUID(), randomUUID()]);
    await db.transaction((m) => new PaymentService(m).createForOrder({ order_id: id, method: 'COD', payable_vnd: 120000n, operation_id: randomUUID() }));
    await db.query('UPDATE "order" SET status=$2 WHERE id=$1', [id, status]);
    await db.query(`INSERT INTO order_status_history(order_id,from_status,to_status,actor_user_id,created_at,operation_id) VALUES($1,'PENDING','CONFIRMED',$2,now()-make_interval(hours=>$3),$4)`, [id, owner.user_id, confirmedHoursAgo, randomUUID()]);
    return id;
  }
  const parcel = (extra = {}) => ({ operation_id: randomUUID(), expected_order_version: 0, pickup_location_id: pickup, expected_pickup_version: 0, weight: 500, length: 20, width: 15, height: 8, ...extra });

  it('keeps one private note per order and refuses a stale edit or another Shop', async () => {
    const id = await order();
    expect(await notes.get(id, seller)).toEqual({ note: '', version: 0 });
    const saved = await notes.save(id, { note: '  Gói quà  ', expected_version: 0 }, seller, 'test');
    expect(saved).toMatchObject({ note: 'Gói quà', version: 1 });
    conforms('saveStoreOrderNote', saved);
    await expect(notes.save(id, { note: 'Khác', expected_version: 0 }, owner, 'test')).rejects.toMatchObject(code('VERSION_CONFLICT'));
    await expect(notes.get(id, other)).rejects.toMatchObject(code('NOT_FOUND'));
    await expect(notes.save(id, { note: 'x', expected_version: 1 }, other, 'test')).rejects.toMatchObject(code('NOT_FOUND'));
    expect(await notes.save(id, { note: '', expected_version: 1 }, owner, 'test')).toMatchObject({ note: '', version: 2 });
  });

  it('books only an offered pickup day and tells the driver', async () => {
    await settings.save({ paused: false, ...hours, expected_version: 0 }, owner, 'test');
    const id = await order();
    const timeline = await shipping.timeline(id, seller, 'STORE');
    expect(timeline.pickup_dates).toEqual([0, 1, 2, 3].map(day).filter((value) => value < dayInVietnam(Date.now() + 71 * 3_600_000)));
    conforms('getStoreShipping', timeline);
    for (const pickup_date of [day(-1), day(4), day(9), '2026-02-31'])
      await expect(shipping.book(id, parcel({ pickup_date }), seller, 'test')).rejects.toMatchObject(code('PICKUP_DATE_NOT_AVAILABLE'));
    const booked = await shipping.book(id, parcel({ pickup_date: day(1), note: 'Dễ vỡ' }), seller, 'test');
    expect(booked.pickup_date).toBe(day(1));
    conforms('bookStoreShipment', booked);
    const [row] = await db.query('SELECT request_json FROM shipping_shipment WHERE id=$1', [booked.id]);
    expect(row.request_json.handling_note).toBe('Lấy hàng ngày ' + day(1).split('-').reverse().join('/') + '. Dễ vỡ');
    // Clients from before this change send no day.
    const old = await shipping.book(await order(), parcel(), seller, 'test');
    expect(old.pickup_date).toBeUndefined();
    // An order near its hand-over deadline offers fewer days.
    expect((await shipping.timeline(await order('PROCESSING', 71), seller, 'STORE')).pickup_dates).toEqual([day(0)]);
  });

  it('stops new orders while the Shop is on holiday and opens again on the chosen day', async () => {
    const { version } = await settings.read(seller);
    const stores = [{ id: store, name: 'Shop A' }];
    await expect(settings.save({ paused: true, ...hours, expected_version: version }, seller, 'test')).rejects.toMatchObject(code('OWNER_REQUIRED'));
    await expect(settings.save({ paused: true, resume_on: day(0), ...hours, expected_version: version }, owner, 'test')).rejects.toMatchObject(code('RESUME_DATE_INVALID'));
    await expect(settings.save({ paused: false, pickup_from: '18:00', pickup_to: '08:00', expected_version: version }, owner, 'test')).rejects.toMatchObject(code('PICKUP_HOURS_INVALID'));
    await requirePickupLocations(db.manager, stores);
    const saved = await settings.save({ paused: true, pause_note: 'Nghỉ Tết', resume_on: day(2), ...hours, expected_version: version }, owner, 'test');
    expect(saved).toMatchObject({ paused: true, resume_on: day(2), locations: [{ id: pickup }] });
    conforms('saveStoreShippingSetting', saved);
    expect(await settings.opening(store)).toEqual({ paused: true, pause_note: 'Nghỉ Tết', resume_on: day(2) });
    await expect(requirePickupLocations(db.manager, stores)).rejects.toMatchObject(code('STORE_PAUSED'));
    // Orders the Shop already has go on.
    await shipping.book(await order(), parcel(), seller, 'test');
    await db.query('UPDATE store_shipping_setting SET resume_on=$2 WHERE store_id=$1', [store, day(0)]);
    await requirePickupLocations(db.manager, stores);
    expect(await settings.opening(store)).toEqual({ paused: false });
    expect(await settings.opening(randomUUID())).toEqual({ paused: false });
  });

  it('lets the Shop contest a returned parcel only within 48 hours of its arrival', async () => {
    const claim = async (deliveredHoursAgo?: number) => {
      const orderId = await order('COMPLETED');
      const [request] = await db.query(`INSERT INTO order_return_request(order_id,type,reason,original_type,status,fault_party,fee_payer) VALUES($1,'REFUND','Lỗi','REFUND','APPROVED','STORE','STORE') RETURNING id,version`, [orderId]);
      if (deliveredHoursAgo !== undefined)
        await db.query(`INSERT INTO shipping_shipment(id,order_id,store_id,return_request_id,leg,provider,environment,account_key,client_order_code,status,request_json,delivered_at)
          VALUES($1,$2,$3,$4,'CUSTOMER_RETURN','PLATFORM','production','platform-internal',$5,'DELIVERED','{}',now()-make_interval(hours=>$6))`, [randomUUID(), orderId, store, request.id, 'pbl6-' + randomUUID(), deliveredHoursAgo]);
      const send = (auth: any, version: number, extra: any = { action: 'DISPUTE', note: 'Khách trả sai hàng' }, scope: any = 'STORE') =>
        returns.resolve(request.id, { operation_id: randomUUID(), expected_version: version, ...extra }, auth, scope, 'test');
      return { send, version: request.version };
    };
    const early = await claim(), late = await claim(49), fresh = await claim(2);
    await expect(early.send(seller, early.version)).rejects.toMatchObject(code('RETURN_DISPUTE_NOT_ALLOWED'));
    await expect(late.send(seller, late.version)).rejects.toMatchObject(code('RETURN_DISPUTE_NOT_ALLOWED'));
    await expect(fresh.send(other, fresh.version)).rejects.toMatchObject(code('NOT_FOUND'));
    const disputed = await fresh.send(seller, fresh.version);
    expect(disputed).toMatchObject({ status: 'APPROVED', fault_party: 'DISPUTED', disputed_by: 'STORE', dispute_note: 'Khách trả sai hàng' });
    conforms('resolveStoreReturn', disputed);
    const listed = await returns.list(seller, 'STORE', {});
    conforms('listStoreReturnRequests', listed);
    expect(listed.items[0]).toMatchObject({ recipient_name: 'Khách thử' });
    const ruled = await fresh.send(admin, disputed.version, { action: 'RESOLVE', note: 'Ảnh khớp', fault_party: 'CUSTOMER' }, 'ADMIN');
    expect(ruled).toMatchObject({ status: 'APPROVED', fault_party: 'CUSTOMER', fee_payer: 'CUSTOMER', admin_ruled: true });
    await expect(fresh.send(seller, ruled.version)).rejects.toMatchObject(code('RETURN_RULING_FINAL'));
  });
});
