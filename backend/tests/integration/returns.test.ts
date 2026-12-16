import { InventoryService } from '../../catalog-service/src/inventory/inventory.service';
import { setTimeout as delay } from 'node:timers/promises';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
const base = process.env.TEST_API_URL ?? 'http://gateway/api/v1',
  order = randomUUID(),
  group = randomUUID(),
  traces: string[] = [];
const buyerId = '10000000-0000-4000-8000-000000000001',
  store = '10000000-0000-4000-8000-000000000061';
const type = randomUUID(),
  product = randomUUID(),
  variant = randomUUID(),
  replacement = randomUUID(),
  item = randomUUID();
const receiveId = randomUUID(),
  dispatchId = randomUUID();
let catalog: DataSource, db: DataSource, buyer: string, other: string, owner: string, requestId: string;
async function login(email: string) {
  const r = await fetch(base + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: process.env.SEED_PASSWORD, client_type: 'MOBILE' }),
  });
  expect(r.status).toBe(200);
  return ((await r.json()) as any).access_token as string;
}
async function call(path: string, token: string, method = 'GET', body?: unknown) {
  const trace = randomUUID();
  traces.push(trace);
  return fetch(base + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'X-Correlation-Id': trace },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
beforeAll(async () => {
  db = new DataSource({ type: 'postgres', url: process.env.M2_DATABASE_URL });
  await db.initialize();
  buyer = await login('customer1@pbl6.test');
  other = await login('customer2@pbl6.test');
  owner = await login('owner@pbl6.test');
  // Own both sizes so the real M2 worker can dispatch through M1 without changing demo stock.
  catalog = await new DataSource({ type: 'postgres', url: process.env.M1_DATABASE_URL }).initialize();
  const inventory = new InventoryService(undefined, catalog);
  await catalog.query(
    `INSERT INTO product_type(id,category_id,name,status)
    VALUES($1,'10000000-0000-4000-8000-000000000070',$2,'ACTIVE')`,
    [type, 'Áo ' + type],
  );
  await catalog.query(
    `INSERT INTO attribute_definition(product_type_id,code,name,data_type,required,variant_factor,allowed_values)
    VALUES($1,'size','Cỡ','STRING',false,true,'["M","L"]')`,
    [type],
  );
  await catalog.query(
    `INSERT INTO product(id,store_id,product_type_id,title,status,moderation_status)
    VALUES($1,$2,$3,'Áo đổi cỡ','ACTIVE','VISIBLE')`,
    [product, store, type],
  );
  for (const [id, size] of [
    [variant, 'M'],
    [replacement, 'L'],
  ]) {
    await catalog.query(
      `INSERT INTO product_variant(id,product_id,store_id,sku,price_vnd,variant_values_json,variant_signature,is_default,status)
      VALUES($1,$2,$3,$4,100000,$5,$6,$7,'ACTIVE')`,
      [id, product, store, 'R-' + id, JSON.stringify({ size }), size, id === variant],
    );
    await catalog.query('INSERT INTO inventory(variant_id,store_id,quantity) VALUES($1,$2,1)', [id, store]);
  }
  const items = [{ variant_id: variant, store_id: store, quantity: 1 }];
  const held = await inventory.reserve({
    operation_id: randomUUID(),
    purchase_group_id: group,
    expires_at: new Date(Date.now() + 600000).toISOString(),
    items: [{ ...items[0], order_id: order }],
  });
  const reservationIds = held.reservations.map(row => row.id);
  await inventory.consume({ operation_id: randomUUID(), order_id: order, reservation_ids: reservationIds });
  await db.query(
    `INSERT INTO "order"(id,purchase_group_id,customer_user_id,store_id,status,payment_method,goods_vnd,store_discount_vnd,platform_discount_vnd,shipping_vnd,payable_vnd) VALUES($1,$2,$3,$4,'COMPLETED','COD',100000,0,0,0,100000)`,
    [order, group, buyerId, store],
  );
  // Migration 027 assigns a carrier on INSERT. This historical order uses manual handoff.
  await db.query(`UPDATE "order" SET shipping_mode='LEGACY_MANUAL' WHERE id=$1`, [order]);
  await db.query(
    `INSERT INTO order_item(id,order_id,product_id,variant_id,product_snapshot,sku_snapshot,unit_price_vnd,quantity,line_total_vnd)
    VALUES($1,$2,$3,$4,'{"title":"Áo đổi cỡ","variant_values":{"size":"M"}}',$5,100000,1,100000)`,
    [item, order, product, variant, 'R-' + variant],
  );
  await db.query(
    `INSERT INTO order_inventory_state(order_id,reservation_ids,items_json,state,correlation_id)
    VALUES($1,$2,$3,'CONSUMED',$4)`,
    [order, reservationIds, JSON.stringify(items), order],
  );
});
afterAll(async () => {
  try {
    if (db?.isInitialized)
      await db.transaction(async manager => {
        await manager.query(
          'DELETE FROM customer_notification_read WHERE event_id IN (SELECT id FROM return_status_history WHERE request_id=$1)',
          [requestId],
        );
        await manager.query('DELETE FROM return_operation_history WHERE request_id=$1', [requestId]);
        await manager.query('DELETE FROM return_status_history WHERE request_id=$1', [requestId]);
        await manager.query('DELETE FROM order_return_request WHERE order_id=$1', [order]);
        await manager.query('DELETE FROM operation_result WHERE operation_id=ANY($1::uuid[])', [
          [receiveId, dispatchId],
        ]);
        await manager.query('DELETE FROM m2_audit WHERE request_id=ANY($1::text[])', [
          [...traces, 'return-operation-' + requestId],
        ]);
        await manager.query('DELETE FROM order_inventory_state WHERE order_id=$1', [order]);
        await manager.query('DELETE FROM order_item WHERE order_id=$1', [order]);
        await manager.query('DELETE FROM "order" WHERE id=$1', [order]);
      });
    if (catalog?.isInitialized)
      await catalog.transaction(async manager => {
        // The dispatch and its receipt are immutable on the disposable integration database.
        await manager.query(
          'DELETE FROM operation_result WHERE operation_id IN (SELECT operation_id FROM stock_movement WHERE order_id=$1)',
          [order],
        );
        await manager.query('DELETE FROM stock_movement WHERE order_id=$1', [order]);
        await manager.query(
          'DELETE FROM reservation_item WHERE reservation_id IN (SELECT id FROM inventory_reservation WHERE order_id=$1)',
          [order],
        );
        await manager.query('DELETE FROM inventory_reservation WHERE order_id=$1', [order]);
        await manager.query('DELETE FROM inventory WHERE variant_id=ANY($1::uuid[])', [[variant, replacement]]);
        await manager.query('DELETE FROM product_variant WHERE product_id=$1', [product]);
        await manager.query('DELETE FROM product WHERE id=$1', [product]);
        await manager.query('DELETE FROM attribute_definition WHERE product_type_id=$1', [type]);
        await manager.query('DELETE FROM product_type WHERE id=$1', [type]);
      });
  } finally {
    if (db?.isInitialized) await db.destroy();
    if (catalog?.isInitialized) await catalog.destroy();
  }
});
async function waitForStock(field: 'inventory_status' | 'exchange_status') {
  const deadline = Date.now() + 10000;
  do {
    const [row] = await db.query(
      'SELECT status,version,inventory_status,exchange_status,last_error FROM order_return_request WHERE id=$1',
      [requestId],
    );
    if (row[field] !== 'PENDING' || row.last_error || Date.now() >= deadline) {
      expect(row).toMatchObject({ [field]: 'APPLIED', last_error: null });
      return row;
    }
    await delay(100);
  } while (true);
}
test('an owned exchange persists through Seller decisions and Customer receipt with version and scope protection', async () => {
  const body = { type: 'EXCHANGE', reason: 'Sai kích thước', expected_order_version: 0 };
  expect((await call('/me/orders/' + order + '/returns', other, 'POST', body)).status).toBe(404);
  const created = await call('/me/orders/' + order + '/returns', buyer, 'POST', body);
  expect(created.status).toBe(201);
  const row = (await created.json()) as { id: string };
  requestId = row.id;
  expect(row).toMatchObject({ status: 'REQUESTED', version: 0 });
  expect(((await (await call('/me/orders/' + order + '/returns', buyer, 'POST', body)).json()) as any).id).toBe(
    requestId,
  );
  expect((await call('/me/orders/' + order + '/returns', buyer, 'POST', { ...body, reason: 'Khác' })).status).toBe(409);
  expect(((await (await call('/me/returns?order_id=' + order, other)).json()) as any).items).toEqual([]);
  const path = '/store/returns/' + requestId;
  expect(
    (await call(path, owner, 'PATCH', { status: 'APPROVED', expected_version: 1, decision_note: 'Đồng ý' })).status,
  ).toBe(409);
  const approval = { status: 'APPROVED', expected_version: 0, decision_note: 'Đồng ý đổi hàng' };
  const missingFault = await call(path, owner, 'PATCH', approval);
  expect(missingFault.status).toBe(422);
  expect(await missingFault.json()).toMatchObject({ code: 'RETURN_FAULT_DECISION_REQUIRED' });
  const approved = await call(path, owner, 'PATCH', {
    ...approval,
    fault_party: 'STORE',
    return_instructions: 'Gửi về kho 12 Đường Kiểm Thử, Huế, 0900000000',
  });
  expect(approved.status).toBe(200);
  expect(await approved.json()).toMatchObject({ status: 'APPROVED', version: 1, fee_payer: 'STORE' });

  const received = await call(path, owner, 'PATCH', {
    operation_id: receiveId,
    status: 'RECEIVED',
    expected_version: 1,
    inspection_note: 'Hàng nguyên vẹn, có thể bán lại',
    inspection: [
      { order_item_id: item, received_quantity: 1, resellable_quantity: 1, damaged_quantity: 0, pending_quantity: 0 },
    ],
  });
  expect(received.status).toBe(200);
  expect(await received.json()).toMatchObject({ status: 'RECEIVED', version: 2, inventory_status: 'PENDING' });
  expect(await waitForStock('inventory_status')).toMatchObject({ status: 'RECEIVED', version: 3 });

  const dispatch = await call(path, owner, 'PATCH', {
    operation_id: dispatchId,
    status: 'EXCHANGE_SENT',
    expected_version: 3,
    replacement_reference: 'TEST-SHIP-' + order,
    replacements: [{ order_item_id: item, variant_id: replacement }],
  });
  expect(dispatch.status).toBe(200);
  expect(await dispatch.json()).toMatchObject({ status: 'RECEIVED', version: 4, exchange_status: 'PENDING' });
  expect(await waitForStock('exchange_status')).toMatchObject({ status: 'EXCHANGE_SENT', version: 5 });
  expect(
    await catalog.query(
      'SELECT variant_id,quantity FROM inventory WHERE variant_id=ANY($1::uuid[]) ORDER BY quantity',
      [[variant, replacement]],
    ),
  ).toEqual([
    { variant_id: replacement, quantity: 0 },
    { variant_id: variant, quantity: 1 },
  ]);

  expect((await call(path, owner, 'PATCH', { status: 'COMPLETED', expected_version: 5 })).status).toBe(409);
  const confirm = '/me/returns/' + requestId + '/confirm';
  expect((await call(confirm, other, 'POST', { expected_version: 5 })).status).toBe(404);
  const confirmed = await call(confirm, buyer, 'POST', { expected_version: 5 });
  expect(confirmed.status).toBe(201);
  expect(await confirmed.json()).toMatchObject({ status: 'COMPLETED', version: 6 });
  const history = await db.query(
    'SELECT to_status FROM return_status_history WHERE request_id=$1 ORDER BY created_at',
    [requestId],
  );
  expect(history.map((row: { to_status: string }) => row.to_status)).toEqual([
    'REQUESTED',
    'APPROVED',
    'RECEIVED',
    'EXCHANGE_SENT',
    'COMPLETED',
  ]);
  // The feed groups updates by order and omits the buyer's own request and confirmation.
  const feed = await call('/me/notifications?size=100', buyer);
  expect(feed.status).toBe(200);
  const notifications = (await feed.json()) as { items: Array<{ order_id: string; kind: string }> };
  expect(notifications.items.filter(entry => entry.order_id === order && entry.kind === 'RETURN_STATUS')).toEqual([
    expect.objectContaining({ event_status: 'EXCHANGE_SENT', update_count: 3, unread_count: 3 }),
  ]);
});
