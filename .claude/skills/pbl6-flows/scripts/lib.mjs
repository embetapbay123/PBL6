// Hàm dùng chung để đi luồng trên bản dựng bằng stack.mjs.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { base, composeArgs, dockerEnv, root, secret } from './stack.mjs';

export { base, randomUUID };
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function call(path, token, method = 'GET', body, headers = {}) {
  const response = await fetch(base + '/api/v1' + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!response.ok) throw Object.assign(Error(`${method} ${path} ${response.status} ${text.slice(0, 200)}`), { status: response.status, code: data?.code ?? data?.error?.code });
  return data;
}

/** Tài khoản mẫu: customer.a, customer.b, owner.a, owner.b, seller.a, seller.b, admin. */
export const login = async (name) =>
  (await call('/auth/login', undefined, 'POST', { email: name + '@pbl6.test', password: secret('SEED_PASSWORD'), client_type: 'MOBILE' })).access_token;

/** Đọc lại tới khi `done` đúng. Tiến trình nền chạy mỗi 5 giây nên đừng đoán thời gian chờ. */
export async function until(read, done, what, seconds = 60) {
  let last;
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(700)) {
    last = await read();
    if (done(last)) return last;
  }
  throw Error('Hết giờ chờ: ' + what + '. Lần đọc cuối: ' + JSON.stringify(last)?.slice(0, 300));
}

async function delivery(path, headers, body) {
  const response = await fetch(base + '/delivery' + path, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) });
  if (!response.ok) throw Error(`đơn vị giao ${path} ${response.status} ${(await response.text()).slice(0, 200)}`);
  return response;
}
// Một phiên cho cả lần chạy: trang của đơn vị giao giới hạn số lần đăng nhập mỗi phút.
let session;
const operator = () => (session ??= delivery('/ops/api/login', {}, { password: secret('DELIVERY_OPERATOR_PASSWORD') }).then((r) => ({ Cookie: r.headers.get('set-cookie').split(';')[0] })));
/** Đóng vai đơn vị giao cho một kiện. steps: [{action:'ASSIGN',courier_name}, {action:'PICK_UP'}, …] */
export async function carrier(shipmentId, steps) {
  const ref = '/parcels/pbl6-' + shipmentId;
  const key = { Authorization: 'Bearer ' + secret('DELIVERY_API_KEY') };
  let parcel = await until(() => delivery('/api/v1' + ref, key).then((r) => r.json(), () => undefined), Boolean, 'đơn vị giao nhận kiện ' + shipmentId);
  for (const step of steps) parcel = await (await delivery('/ops/api' + ref + '/actions', await operator(), { ...step, operation_id: randomUUID(), expected_version: parcel.version })).json();
  return parcel.status;
}
/** Chạy SQL thẳng vào cơ sở dữ liệu đơn hàng của bản riêng, để giả lập đã quá hạn. */
export async function sql(text) {
  const { stdout } = await promisify(execFile)('docker', composeArgs('exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'm2', '-v', 'ON_ERROR_STOP=1', '-Atc', text), { cwd: root, env: dockerEnv });
  return stdout.trim();
}
const courier = { action: 'ASSIGN', courier_name: 'Trần Văn Giao' };
export const picked = [courier, { action: 'PICK_UP' }];
export const delivered = (cod) => [...picked, { action: 'OUT_FOR_DELIVERY' }, { action: 'DELIVER', collected_vnd: cod, note: 'Đã giao tận tay' }];
export const failed = [...picked, { action: 'OUT_FOR_DELIVERY' }, { action: 'FAIL', note: 'Khách không nghe máy' }];

/** Một người mua và một Shop, với các bước của luồng đặt hàng và chuẩn bị hàng. */
export async function shop(ownerName, buyerName) {
  const [own, buyer] = await Promise.all([login(ownerName), login(buyerName)]);
  const store = await call('/store', own);
  // Mỗi sản phẩm một phân loại còn nhiều hàng, để chạy lại nhiều lần không hết.
  const stock = (await call('/store/inventory?size=100', own)).items.filter((i) => i.product_status === 'ACTIVE' && i.variant_status === 'ACTIVE' && i.available_quantity >= 5);
  const products = [...new Map(stock.map((i) => [i.product_id, i])).values()].sort((a, b) => a.sku.localeCompare(b.sku));
  const address = (await call('/me/addresses', buyer)).items[0];
  const order = (id) => call('/store/orders/' + id, own);

  async function quote(index, method = 'COD') {
    const { product_id, variant_id } = products[index % products.length];
    const input = { source: 'BUY_NOW', buy_now: { product_id, variant_id, quantity: 1 }, address_id: address.id, payment_methods: { [store.id]: method } };
    return { input, result: await call('/checkout/quotes', buyer, 'POST', input) };
  }
  /** Trả online thì trả ngay bằng ví; `pay` là false thì để đơn ở Chờ thanh toán. */
  async function buy(index, method, pay = true) {
    const { input, result } = await quote(index, method);
    const group = await call('/orders/batches', buyer, 'POST',
      { ...input, quote_id: result.quote_id, expected_payable_total_vnd: result.payable_total_vnd }, { 'Idempotency-Key': randomUUID() });
    const id = group.order_ids[0];
    if (!pay) return order(id);
    if (method === 'SANDBOX') await call('/me/wallet/pay-order', buyer, 'POST', { order_id: id });
    return until(() => order(id), (o) => o.status === 'PENDING', 'đơn vào PENDING');
  }
  const move = async (id, to_status) => call(`/store/orders/${id}/status`, own, 'PATCH', { to_status, expected_version: (await order(id)).version });
  const shipment = async (id, leg = 'OUTBOUND') => (await call('/store/shipping/shipments?size=100', own)).items.find((s) => s.order_id === id && s.leg === leg && s.status !== 'CANCELLED');
  const parcel = (id, test, what, leg) => until(() => shipment(id, leg), (s) => s && test(s), what);

  /** Đặt đơn vị giao tới lấy, chờ mã vận đơn. */
  async function book(id, extra = {}, leg = 'OUTBOUND') {
    const ship = await call(`/store/orders/${id}/shipping`, own);
    await call(`/store/orders/${id}/shipping`, own, 'POST', {
      operation_id: randomUUID(), expected_order_version: (await order(id)).version, pickup_location_id: ship.locations[0].id,
      expected_pickup_version: ship.locations[0].version, weight: 500, length: 20, width: 15, height: 8, note: '',
      ...(ship.pickup_dates ? { pickup_date: ship.pickup_dates[0] } : {}), ...extra,
    });
    return parcel(id, (s) => s.status === 'READY_FOR_PICKUP' && s.tracking_code, 'mã vận đơn', leg);
  }
  /** Nút "Chuẩn bị hàng": nhận đơn, chuyển sang chuẩn bị, đặt lấy hàng. */
  async function prepare(id) {
    await move(id, 'CONFIRMED');
    await move(id, 'PROCESSING');
    return book(id);
  }
  const status = (id, wanted) => until(() => order(id), (o) => o.status === wanted, 'đơn thành ' + wanted);
  const wallet = async () => (await call('/me/wallet', buyer)).balance_vnd;
  return { own, buyer, store, products, order, quote, buy, move, parcel, book, prepare, status, wallet };
}
