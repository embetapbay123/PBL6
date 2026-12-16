import type { EntityManager } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { ApiError } from '../../../shared/src/errors';
import { VoucherRepository } from '../voucher/voucher.repository';
import { OrderRepository, OrderRow, OrderItemRow } from './order.repository';
import { changeOrderStatus, queueInventoryCommand, requestClosedRefund } from './order-inventory.runner';

export const OUT_OF_STOCK_REASON = 'Sản phẩm hết hàng';

type LockedOrder = OrderRow & { items: OrderItemRow[] };

/** Cancel a locked, cancellable Order: refund what was paid, return stock and voucher holds. */
export async function closeCancelledOrder(
  manager: EntityManager,
  order: LockedOrder,
  reason: string,
  correlation: string,
  actorUserId: string,
  actorKind?: 'CUSTOMER' | 'STORE',
  vouchers: VoucherRepository = new VoucherRepository(manager),
): Promise<void> {
  const id = order.id;
  const repo = new OrderRepository(manager);
  const payment = await repo.lockPaymentByOrderId(id);
  if (!payment) throw new ApiError(409, 'PAYMENT_CONTEXT_MISSING', 'Order thiếu Payment; cần đối soát.');
  const uncertain = await manager.query("SELECT id FROM payment_attempt WHERE payment_id=$1 AND status='UNKNOWN'", [payment.id]);
  if (uncertain.length)
    throw new ApiError(409, 'PAYMENT_RECONCILIATION_REQUIRED', 'Giao dịch chưa rõ kết quả; cần đối soát trước khi hủy.');
  if (payment.method === 'COD' && (payment.status === 'SUCCEEDED' || BigInt(payment.collected_vnd) > 0n))
    throw new ApiError(409, 'COD_ALREADY_COLLECTED', 'Đơn đã thu COD cần đối soát hoàn tiền.');
  const [stock] = await manager.query('SELECT * FROM order_inventory_state WHERE order_id=$1 FOR UPDATE', [id]);
  if (!stock) throw new ApiError(409, 'INVENTORY_CONTEXT_MISSING', 'Order thiếu reservation thực; cần đối soát.');
  const updated = await changeOrderStatus(manager, order, 'CANCELLED', reason, correlation, actorUserId, actorKind);
  // A handover deadline can close the order while a buyer request is still open.
  await manager.query(
    "UPDATE order_cancel_request SET status='ACCEPTED',decided_at=coalesce(decided_at,now()) WHERE order_id=$1 AND status IN ('REQUESTED','CANCELLING')",
    [id],
  );
  await requestClosedRefund(manager, updated, payment, correlation);
  // Never overwrite an uncertain Consume: first replay it, then Restock if it applied.
  if (!stock.command_kind) {
    if (stock.state === 'RESERVED') await queueInventoryCommand(manager, id, 'RELEASE', correlation);
    // D-89: a Store that cancels for lack of stock does not put phantom units back on sale.
    else if (stock.state === 'CONSUMED' && !(actorKind === 'STORE' && reason === OUT_OF_STOCK_REASON))
      await queueInventoryCommand(manager, id, 'RESTOCK', correlation);
  }
  await vouchers.releaseVoucherReservations(order.purchase_group_id);
}

/**
 * D-279/D-281: queue a carrier CANCEL for each booked parcel and park the cancellation until the
 * carrier answers. Nothing is refunded, restocked or given back before the carrier confirms.
 * Returns 'NONE' when no parcel is booked (the caller closes now), 'QUEUED' when the order now waits,
 * and false when a parcel is already moving or a carrier command is still in flight.
 */
export async function requestCarrierCancellation(
  manager: EntityManager,
  order: LockedOrder,
  pending: { reason: string; actorUserId: string; actorKind?: 'CUSTOMER' | 'STORE'; cancelRequestId?: string; correlation: string },
): Promise<'NONE' | 'QUEUED' | false> {
  const parcels = await manager.query(
    "SELECT * FROM shipping_shipment WHERE order_id=$1 AND leg='OUTBOUND' AND status NOT IN ('CANCELLED','CREATE_FAILED') FOR UPDATE",
    [order.id],
  );
  if (!parcels.length) return 'NONE';
  if (parcels.some((row: any) => row.status !== 'READY_FOR_PICKUP' || !row.tracking_code)) return false;
  for (const parcel of parcels)
    if ((await manager.query("SELECT id FROM shipping_command WHERE shipment_id=$1 AND status IN ('PENDING','UNKNOWN')", [parcel.id])).length)
      return false;
  const [existing] = await manager.query('SELECT order_id FROM order_pending_cancellation WHERE order_id=$1 FOR UPDATE', [order.id]);
  if (existing) return 'QUEUED';
  for (const parcel of parcels) {
    await manager.query("INSERT INTO shipping_command(id,shipment_id,kind) VALUES($1,$2,'CANCEL')", [randomUUID(), parcel.id]);
    await manager.query('UPDATE shipping_shipment SET version=version+1,updated_at=now() WHERE id=$1', [parcel.id]);
  }
  await manager.query(
    'INSERT INTO order_pending_cancellation(order_id,reason,actor_user_id,actor_kind,cancel_request_id,correlation_id) VALUES($1,$2,$3,$4,$5,$6)',
    [order.id, pending.reason.slice(0, 200), pending.actorUserId, pending.actorKind ?? null, pending.cancelRequestId ?? null, pending.correlation.slice(0, 100)],
  );
  await manager.query('UPDATE "order" SET version=version+1 WHERE id=$1', [order.id]);
  return 'QUEUED';
}

/**
 * Finish or drop a parked cancellation once the carrier has answered. Caller holds the Order lock.
 * CARRIER_CANCELLED closes the order only when every booked outbound parcel is cancelled;
 * CARRIER_REFUSED (picked up first, or the cancel was rejected) keeps the order moving.
 */
export async function settlePendingCancellation(
  manager: EntityManager,
  orderId: string,
  outcome: 'CARRIER_CANCELLED' | 'CARRIER_REFUSED',
): Promise<void> {
  const [pending] = await manager.query('SELECT * FROM order_pending_cancellation WHERE order_id=$1 FOR UPDATE', [orderId]);
  if (!pending) return;
  if (outcome === 'CARRIER_REFUSED') {
    if (pending.cancel_request_id)
      await manager.query(
        "UPDATE order_cancel_request SET status='REJECTED',decision_note=$2,decided_at=now() WHERE id=$1 AND status='CANCELLING'",
        [pending.cancel_request_id, 'Đơn vị vận chuyển đã lấy hàng trước khi hủy được. Đơn tiếp tục giao.'],
      );
    await manager.query('DELETE FROM order_pending_cancellation WHERE order_id=$1', [orderId]);
    await manager.query('UPDATE "order" SET version=version+1 WHERE id=$1', [orderId]);
    return;
  }
  const open = await manager.query(
    "SELECT id FROM shipping_shipment WHERE order_id=$1 AND leg='OUTBOUND' AND status NOT IN ('CANCELLED','CREATE_FAILED')",
    [orderId],
  );
  if (open.length) return;
  const [target] = await manager.query('SELECT store_id FROM "order" WHERE id=$1', [orderId]);
  const order = target && (await new OrderRepository(manager).lockStoreOrderById(orderId, target.store_id));
  if (!order || !['CONFIRMED', 'PROCESSING'].includes(order.status)) {
    await manager.query('DELETE FROM order_pending_cancellation WHERE order_id=$1', [orderId]);
    return;
  }
  await closeCancelledOrder(manager, order, pending.reason, pending.correlation_id, pending.actor_user_id, pending.actor_kind ?? undefined);
  await manager.query('DELETE FROM order_pending_cancellation WHERE order_id=$1', [orderId]);
}
