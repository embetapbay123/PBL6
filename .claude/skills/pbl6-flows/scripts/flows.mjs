// Đi các luồng trong docs/business-flows.md bằng đơn thật trên bản của stack.mjs.
//   node .claude/skills/pbl6-flows/scripts/flows.mjs          chạy hết, khoảng một phút
//   node .claude/skills/pbl6-flows/scripts/flows.mjs hoan     chỉ các luồng có tên chứa "hoan"
import { call, carrier, delivered, failed, login, randomUUID, shop, sql, until } from './lib.mjs';

const only = process.argv[2];
let bad = 0;
const results = [];
function same(actual, expected, what) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(`${what}: được ${JSON.stringify(actual)}, cần ${JSON.stringify(expected)}`);
}
async function rejected(promise, code) {
  const error = await promise.then(() => undefined, (e) => e);
  if (!error?.message.includes(code)) throw Error(`cần bị từ chối ${code}, được ${error?.message ?? 'thành công'}`);
}
async function flow(name, run) {
  if (only && !name.includes(only)) return;
  const from = Date.now();
  try { await run(); results.push(['ĐẠT', name, from]); console.log('ĐẠT  ', name, Math.round((Date.now() - from) / 1000) + 's'); }
  catch (error) { bad++; console.log('HỎNG ', name, '\n      ' + error.message); }
}

const [s, admin] = await Promise.all([shop('owner.a', 'customer.a'), login('admin')]);
const op = () => ({ operation_id: randomUUID() });
const returnOf = async (id) => (await call('/store/returns?size=50', s.own)).items.find((r) => r.order_id === id);
const inspection = (order, good) => order.items.map((i) => ({ order_item_id: i.id, received_quantity: i.quantity, resellable_quantity: good ? i.quantity : 0, damaged_quantity: good ? 0 : i.quantity, pending_quantity: 0 }));
const askReturn = async (order, reason_code) => call(`/me/orders/${order.id}/returns`, s.buyer, 'POST', { type: 'REFUND', reason: 'Thử luồng trả hàng', reason_code, expected_order_version: order.version });
const decide = async (id, body) => { const r = await returnOf(id); return call('/store/returns/' + r.id, s.own, 'PATCH', { expected_version: r.version, ...op(), ...body }); };
async function deliver(index, method) {
  const order = await s.buy(index, method);
  const parcel = await s.prepare(order.id);
  await carrier(parcel.id, delivered(method === 'SANDBOX' ? 0 : order.amounts.payable_vnd));
  return s.status(order.id, 'COMPLETED');
}
async function sendBack(order) {
  const parcel = await s.parcel(order.id, (p) => p.tracking_code, 'kiện trả tự đặt', 'CUSTOMER_RETURN');
  await carrier(parcel.id, delivered(0));
  await s.parcel(order.id, (p) => p.status === 'DELIVERED', 'kiện trả về kho', 'CUSTOMER_RETURN');
}
const refunded = (order) => until(() => returnOf(order.id), (r) => r.status === 'COMPLETED' && r.refund_status === 'SUCCEEDED', 'hoàn tiền xong');

await Promise.all([
  flow('huy: người mua hủy khi chưa xác nhận', async () => {
    const o = await s.buy(0);
    await call(`/me/orders/${o.id}/cancel`, s.buyer, 'POST', { expected_version: o.version, reason: 'Đổi ý' });
    same((await s.order(o.id)).status, 'CANCELLED', 'đơn');
  }),
  flow('huy: đã xác nhận thì phải xin, Shop từ chối, Shop tự hủy được', async () => {
    const o = await s.buy(1);
    let now = await s.move(o.id, 'CONFIRMED');
    await rejected(call(`/me/orders/${o.id}/cancel`, s.buyer, 'POST', { expected_version: now.version }), 'CANCEL_NEEDS_STORE');
    now = await call(`/me/orders/${o.id}/cancel-request`, s.buyer, 'POST', { expected_version: now.version, reason: 'Đổi ý' });
    now = await call(`/store/orders/${o.id}/cancel-request/decision`, s.own, 'POST', { expected_version: now.version, accept: false, note: 'Hàng đã đóng gói' });
    same([now.status, now.cancel_request.status], ['CONFIRMED', 'REJECTED'], 'đơn và yêu cầu');
    now = await call(`/store/orders/${o.id}/cancel`, s.own, 'POST', { expected_version: now.version, reason: 'Sản phẩm hết hàng' });
    same(now.status, 'CANCELLED', 'đơn');
  }),
  flow('huy: đã gọi lấy hàng thì Shop không tự hủy, đồng ý yêu cầu thì chờ hãng', async () => {
    const o = await s.buy(2);
    await s.prepare(o.id);
    let now = await s.order(o.id);
    await rejected(call(`/store/orders/${o.id}/cancel`, s.own, 'POST', { expected_version: now.version, reason: 'Sản phẩm hết hàng' }), 'ORDER_CANNOT_BE_CANCELLED');
    now = await call(`/me/orders/${o.id}/cancel-request`, s.buyer, 'POST', { expected_version: now.version, reason: 'Đổi ý' });
    now = await call(`/store/orders/${o.id}/cancel-request/decision`, s.own, 'POST', { expected_version: now.version, accept: true });
    same([now.status, now.cancel_request.status], ['PROCESSING', 'CANCELLING'], 'đơn và yêu cầu');
    same((await s.status(o.id, 'CANCELLED')).cancel_request.status, 'ACCEPTED', 'yêu cầu');
  }),
  flow('hoan: giao hỏng, giao lại, chuyển hoàn, kiểm hàng, đóng hồ sơ', async () => {
    const o = await s.buy(3);
    const p = await s.prepare(o.id);
    await carrier(p.id, failed);
    const stuck = await s.parcel(o.id, (x) => x.status === 'DELIVERY_ATTEMPT_FAILED', 'báo giao hỏng');
    await call(`/store/shipping/shipments/${p.id}/commands`, s.own, 'POST', { ...op(), expected_version: stuck.version, kind: 'REDELIVER' });
    await s.parcel(o.id, (x) => x.status === 'IN_TRANSIT', 'giao lại');
    await carrier(p.id, failed.slice(2));
    const again = await s.parcel(o.id, (x) => x.status === 'DELIVERY_ATTEMPT_FAILED' && !x.pending_command, 'báo giao hỏng lần hai');
    await call(`/store/shipping/shipments/${p.id}/commands`, s.own, 'POST', { ...op(), expected_version: again.version, kind: 'RETURN' });
    await s.parcel(o.id, (x) => x.status === 'RETURNING', 'chuyển hoàn');
    await carrier(p.id, [{ action: 'RECEIVE_RETURN', note: 'Shop đã ký nhận' }]);
    await s.parcel(o.id, (x) => x.status === 'RETURNED', 'về Shop');
    const find = async () => (await call('/store/delivery-returns?order_id=' + o.id, s.own)).items[0];
    let row = await find();
    row = await call(`/store/delivery-returns/${row.id}/inspection`, s.own, 'POST', { ...op(), expected_version: row.version, note: 'Còn nguyên', lines: inspection(o, true) });
    await call(`/store/delivery-returns/${row.id}/settle`, s.own, 'POST', { ...op(), expected_version: row.version });
    await until(find, (r) => r.status === 'CLOSED', 'đóng hồ sơ');
    same((await s.order(o.id)).status, 'CANCELLED', 'đơn');
  }),
  flow('tra: trả hàng, Shop khiếu nại, quản trị phân xử, hoàn đủ; rồi mua bằng ví', async () => {
    const o = await deliver(4);
    const before = await s.wallet();
    await askReturn(o, 'DAMAGED');
    await decide(o.id, { status: 'APPROVED', fault_party: 'STORE', decision_note: 'Đồng ý' });
    await sendBack(o);
    let r = await returnOf(o.id);
    await call(`/store/returns/${r.id}/resolution`, s.own, 'POST', { ...op(), expected_version: r.version, action: 'DISPUTE', note: 'Áo đã cắt mác' });
    await decide(o.id, { status: 'RECEIVED', inspection_note: 'Đã nhận đủ', inspection: inspection(o, false) });
    r = await until(() => returnOf(o.id), (x) => x.inventory_status === 'APPLIED', 'đối chiếu kho');
    same([r.status, r.fault_party, r.refund_status ?? null], ['RECEIVED', 'DISPUTED', null], 'giữ tiền khi tranh chấp');
    await call(`/admin/returns/${r.id}/resolution`, admin, 'POST', { ...op(), expected_version: r.version, action: 'RESOLVE', fault_party: 'STORE', note: 'Ảnh cho thấy hàng lỗi' });
    await refunded(o);
    same((await s.wallet()) - before, o.amounts.payable_vnd, 'tiền hoàn đủ');
    same((await s.order(o.id)).status, 'COMPLETED', 'đơn không đổi');

    const paid = await s.buy(4, 'SANDBOX');
    same((await s.wallet()) - before, o.amounts.payable_vnd - paid.amounts.payable_vnd, 'ví sau khi trả đơn');
    await call(`/me/orders/${paid.id}/cancel`, s.buyer, 'POST', { expected_version: paid.version, reason: 'Đổi ý' });
    await until(s.wallet, (v) => v - before === o.amounts.payable_vnd, 'hoàn đơn trả trước bị hủy');

    const again = await deliver(4, 'SANDBOX');
    await askReturn(again, 'CHANGE_OF_MIND');
    await decide(again.id, { status: 'APPROVED', fault_party: 'CUSTOMER', decision_note: 'Khách đổi ý' });
    await sendBack(again);
    await decide(again.id, { status: 'RECEIVED', inspection_note: 'Còn nguyên', inspection: inspection(again, true) });
    await refunded(again);
    same((await s.wallet()) - before, o.amounts.payable_vnd - again.amounts.shipping_vnd, 'đổi ý thì trừ phí giao');
  }),
  flow('doi: đổi hàng, giao kiện đổi, người mua xác nhận', async () => {
    const o = await deliver(6);
    await call(`/me/orders/${o.id}/returns`, s.buyer, 'POST', { type: 'EXCHANGE', reason: 'Thử luồng đổi hàng', reason_code: 'WRONG_ITEM', expected_order_version: o.version });
    await decide(o.id, { status: 'APPROVED', fault_party: 'STORE', decision_note: 'Đồng ý đổi' });
    await sendBack(o);
    await decide(o.id, { status: 'RECEIVED', inspection_note: 'Đã nhận đủ', inspection: inspection(o, true) });
    await until(() => returnOf(o.id), (r) => r.inventory_status === 'APPLIED', 'đối chiếu kho');
    await decide(o.id, { status: 'EXCHANGE_SENT', replacements: o.items.map((i) => ({ order_item_id: i.id, variant_id: i.variant_id })) });
    let r = await until(() => returnOf(o.id), (x) => x.exchange_status === 'APPLIED', 'trừ tồn hàng đổi');
    const p = await s.book(o.id, { return_request_id: r.id }, 'EXCHANGE_OUTBOUND');
    await carrier(p.id, delivered(0));
    r = await until(() => returnOf(o.id), (x) => x.status === 'EXCHANGE_SENT', 'kiện đổi đã lấy');
    await s.parcel(o.id, (x) => x.status === 'DELIVERED', 'giao kiện đổi', 'EXCHANGE_OUTBOUND');
    r = await returnOf(o.id);
    await call(`/me/returns/${r.id}/confirm`, s.buyer, 'POST', { expected_version: r.version });
    same((await returnOf(o.id)).status, 'COMPLETED', 'yêu cầu');
  }),
  flow('han: 15 phút không trả tiền thì hết hạn', async () => {
    const o = await s.buy(11, 'SANDBOX', false);
    same(o.status, 'AWAITING_PAYMENT', 'đơn');
    await sql(`UPDATE "order" SET payment_expires_at=now()-interval '1 minute' WHERE id='${o.id}'`);
    await s.status(o.id, 'EXPIRED');
  }),
  flow('han: 48 giờ không nhận đơn, 72 giờ chưa bàn giao thì tự hủy', async () => {
    const [a, b] = [await s.buy(7), await s.buy(8)];
    await s.move(b.id, 'CONFIRMED');
    const late = (id, status, hours) => sql(`UPDATE order_status_history SET created_at=created_at-interval '${hours} hours' WHERE order_id='${id}' AND to_status='${status}' RETURNING 1`);
    if (!(await late(a.id, 'PENDING', 49)) || !(await late(b.id, 'CONFIRMED', 73))) throw Error('không lùi được thời gian');
    const reason = (id) => sql(`SELECT reason FROM order_status_history WHERE order_id='${id}' AND to_status='CANCELLED'`);
    await Promise.all([s.status(a.id, 'CANCELLED'), s.status(b.id, 'CANCELLED')]);
    same([await reason(a.id), await reason(b.id)], ['CONFIRM_TIMEOUT', 'HANDOVER_TIMEOUT'], 'lý do');
  }),
  flow('han: 24 giờ không trả lời yêu cầu hủy, 48 giờ không trả lời trả hàng thì tự đồng ý', async () => {
    const [a, b] = await Promise.all([s.buy(9), deliver(10)]);
    const now = await s.move(a.id, 'CONFIRMED');
    await call(`/me/orders/${a.id}/cancel-request`, s.buyer, 'POST', { expected_version: now.version, reason: 'Đổi ý' });
    await askReturn(b, 'DAMAGED');
    await sql(`UPDATE order_cancel_request SET respond_by=now()-interval '1 minute' WHERE order_id='${a.id}'`);
    await sql(`UPDATE order_return_request SET created_at=now()-interval '49 hours' WHERE order_id='${b.id}'`);
    same((await s.status(a.id, 'CANCELLED')).cancel_request.status, 'ACCEPTED', 'yêu cầu hủy');
    same((await until(() => returnOf(b.id), (r) => r.status === 'APPROVED', 'tự duyệt trả hàng')).fault_party, 'STORE', 'bên chịu lỗi');
    await s.parcel(b.id, (p) => p.tracking_code, 'kiện trả tự đặt', 'CUSTOMER_RETURN');
  }),
]);
await flow('nghi: Shop tạm nghỉ thì không đặt được, mở lại thì được', async () => {
  const save = async (paused) => { const now = await call('/store/shipping/settings', s.own); return call('/store/shipping/settings', s.own, 'PUT', { paused, pickup_from: now.pickup_from, pickup_to: now.pickup_to, expected_version: now.version }); };
  await save(true);
  try { await rejected(s.quote(5), 'STORE_PAUSED'); } finally { await save(false); }
  await s.quote(5);
});
console.log(bad ? `\n${bad} luồng hỏng` : `\n${results.length} luồng đều đạt`);
process.exitCode = bad ? 1 : 0;
