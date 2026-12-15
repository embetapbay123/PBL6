import type { OrderSearch } from './order-search';
import { DeliveryReturnRunner } from '../returns/delivery-return.runner';
import { ReturnsRunner } from '../returns/returns.runner';
import { assertDeliveryNotReturning } from '../returns/delivery-return-guards';
import {
  OrderInventoryRunner,
  queueInventoryCommand,
  changeOrderStatus,
  requestClosedRefund,
} from './order-inventory.runner';
import { ORDER_SYSTEM_ACTOR } from './order-timeline';
import { randomUUID } from 'node:crypto';
import { database } from '../../../shared/src/database';
import { ApiError } from '../../../shared/src/errors';
import { config } from '../../../shared/src/config';
import { InternalClients } from '../../../shared/src/internal-clients';
import { moneyNumber } from '../../../shared/src/money';
import { CatalogDirectory } from '../catalog-client';
import { accessToken, requireStorePermission } from '../scope';
import { deliveryFeeVnd } from './shipping-fee';
import { PaymentService } from '../payment/payment.service';
import { PaymentPort } from '../payment/payment.port';
import { DataSource, EntityManager } from 'typeorm';
import { QuoteStore } from './quote-store';
import { emitEvent } from '../../../shared/src/events';
import { audit } from '../../../shared/src/audit';
import { VoucherRepository } from '../voucher/voucher.repository';
import { OrderRepository, OrderRow, OrderItemRow } from './order.repository';
import { CheckoutService } from './checkout.service';
import { toOrderDto } from './order-dto';
import type { OperationOutputs, OperationInputs } from '../../../shared/src/operations.generated';

const positiveSetting = (name: string, fallback: number): number => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

async function emitOrderCompleted(
  manager: EntityManager,
  order: OrderRow & { items: OrderItemRow[] },
  version: number,
  correlation: string,
): Promise<void> {
  await emitEvent(
    manager,
    'OrderCompleted',
    {
      order_id: order.id,
      store_id: order.store_id,
      user_id: order.customer_user_id,
      version,
      items: order.items.map(it => ({ product_id: it.product_id, variant_id: it.variant_id, quantity: it.quantity })),
    },
    correlation,
  );
}

export const OUT_OF_STOCK_REASON = 'Sản phẩm hết hàng';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export { commandId as deterministicUuid } from './checkout.runner';

export class OrderService {
  constructor(
    private readonly internalClientsFactory?: (
      caller: 'M2',
      key: string,
      urls: Record<'M1' | 'M2' | 'M3', string>,
    ) => InternalClients,
    private readonly dependencies: {
      source?: DataSource;
      catalog?: CatalogDirectory;
      quotes?: QuoteStore;
      payments?: (manager: EntityManager) => PaymentPort;
      vouchers?: (manager: EntityManager) => VoucherRepository;
    } = {},
  ) {
    this.checkout = new CheckoutService(internalClientsFactory, dependencies);
  }

  private get source(): DataSource {
    return this.dependencies.source ?? database;
  }
  private payments(manager: EntityManager): PaymentPort {
    const port = this.dependencies.payments?.(manager) ?? new PaymentService(manager);
    if (port.manager !== manager) throw new Error('TRANSACTION_MANAGER_MISMATCH');
    return port;
  }
  private vouchers(manager: EntityManager): VoucherRepository {
    return this.dependencies.vouchers?.(manager) ?? new VoucherRepository(manager);
  }

  private getInternalClients(): InternalClients {
    if (this.internalClientsFactory) return this.internalClientsFactory('M2', 'test', { M1: '', M2: '', M3: '' });
    const c = config('M2');
    return new InternalClients('M2', c.internalKeys.M2, { M1: c.catalogUrl, M2: '', M3: c.identityUrl });
  }
  /** Checkout endpoints live in CheckoutService; these keep the existing OrderService API. */
  private readonly checkout: CheckoutService;
  quoteVariants(items: Array<{ variant_id: string; store_id: string; quantity: number }>, correlation: string) {
    return this.checkout.quoteVariants(items, correlation);
  }
  revalidateQuote(...args: Parameters<CheckoutService['revalidateQuote']>) {
    return this.checkout.revalidateQuote(...args);
  }
  suggestCheckoutVouchers(...args: Parameters<CheckoutService['suggestCheckoutVouchers']>) {
    return this.checkout.suggestCheckoutVouchers(...args);
  }
  quoteCheckout(...args: Parameters<CheckoutService['quoteCheckout']>) {
    return this.checkout.quoteCheckout(...args);
  }
  confirmCheckout(...args: Parameters<CheckoutService['confirmCheckout']>) {
    return this.checkout.confirmCheckout(...args);
  }
  private mapOrderRowToDto(order: OrderRow & { items: OrderItemRow[] }): OperationOutputs['getOwnOrder'] {
    return toOrderDto(order);
  }

  async recoverOrders() {
    const call = (op: any, body: any, corr: string) => this.getInternalClients().call(op, body, corr);
    // Each step runs on its own: one failing step must not stop the deadlines and runners after it.
    const steps: Array<[string, () => Promise<unknown>]> = [
      ['CHECKOUT_RECOVERY', () => this.checkout.checkoutRunner().tick()],
      ['CONFIRM_DEADLINE', () => this.runOrderDeadlines()],
      ['HANDOVER_DEADLINE', () => this.runHandoverDeadlines()],
      ['CANCEL_REQUEST_DEADLINE', () => this.runCancelRequestDeadlines()],
      ['ORDER_INVENTORY', () => new OrderInventoryRunner(this.source, call).tick()],
      ['DELIVERY_RETURN', () => new DeliveryReturnRunner(this.source, call).tick()],
      ['RETURNS', () => new ReturnsRunner(this.source, call).tick()],
    ];
    let failed: unknown;
    for (const [step, run] of steps) {
      try {
        await run();
      } catch (error) {
        failed ??= error;
        console.error(JSON.stringify({ service: 'M2', code: 'ORDER_RUNNER_FAILED', step,
          reason: (error as { code?: string })?.code ?? (error as Error)?.name ?? 'UNKNOWN' }));
      }
    }
    if (failed) throw failed;
  }

  async getPurchaseGroupOrders(
    purchaseGroupId: string,
    auth: any,
    _correlation: string,
  ): Promise<OperationOutputs['getPurchaseGroupOrders']> {
    const userId = auth?.user_id;
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');

    if (!purchaseGroupId || !UUID_REGEX.test(purchaseGroupId)) {
      throw new ApiError(422, 'VALIDATION_FAILED', 'purchase_group_id không hợp lệ.');
    }

    const repo = new OrderRepository(this.source.manager);
    const ordersWithItems = await repo.findOrdersByPurchaseGroupId(purchaseGroupId, userId);

    if (!ordersWithItems.length) {
      throw new ApiError(
        404,
        'NOT_FOUND',
        'Không tìm thấy nhóm đơn hàng hoặc nhóm đơn hàng không thuộc quyền sở hữu của bạn.',
      );
    }

    const orders: OperationOutputs['getPurchaseGroupOrders']['orders'] = ordersWithItems.map(this.mapOrderRowToDto);

    const payableTotalVnd = orders.reduce((sum, o) => sum + o.amounts.payable_vnd, 0);

    return {
      purchase_group_id: purchaseGroupId,
      order_ids: orders.map(o => o.id),
      orders,
      payable_total_vnd: payableTotalVnd,
    };
  }

  // --- ORDER-03: Order Read Endpoints ---

  async listOwnOrders(
    query: { page?: number; size?: number } & OrderSearch,
    auth: any,
    _correlation: string,
  ): Promise<OperationOutputs['listOwnOrders']> {
    const userId = auth?.user_id;
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');

    const page = Math.max(1, Number(query?.page ?? 1));
    const size = Math.min(100, Math.max(1, Number(query?.size ?? 20)));

    const repo = new OrderRepository(this.source.manager);
    const { items, total } = await repo.pageCustomerOrders(userId, page, size, query);

    return {
      items: items.map(this.mapOrderRowToDto),
      total,
      page,
      size,
    };
  }

  async getOwnOrder(id: string, auth: any, _correlation: string): Promise<OperationOutputs['getOwnOrder']> {
    const userId = auth?.user_id;
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');

    if (!id || !UUID_REGEX.test(id)) {
      throw new ApiError(422, 'VALIDATION_FAILED', 'Mã đơn hàng id không hợp lệ.');
    }

    const repo = new OrderRepository(this.source.manager);
    const order = await repo.findCustomerOrderById(id, userId);
    if (!order) {
      throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy đơn hàng hoặc đơn hàng không thuộc quyền sở hữu của bạn.');
    }

    return this.mapOrderRowToDto(order);
  }

  async listStoreOrders(
    query: { page?: number; size?: number } & OrderSearch,
    auth: any,
    _correlation: string,
  ): Promise<OperationOutputs['listStoreOrders']> {
    const storeId = requireStorePermission(auth, 'order.store.read_status_cancel');
    if (!storeId) {
      throw new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập đơn hàng của cửa hàng.');
    }

    const page = Math.max(1, Number(query?.page ?? 1));
    const size = Math.min(100, Math.max(1, Number(query?.size ?? 20)));

    const repo = new OrderRepository(this.source.manager);
    const { items, total } = await repo.pageStoreOrders(storeId, page, size, query);

    return {
      items: items.map(this.mapOrderRowToDto),
      total,
      page,
      size,
    };
  }

  async getStoreOrder(id: string, auth: any, _correlation: string): Promise<OperationOutputs['getStoreOrder']> {
    const storeId = requireStorePermission(auth, 'order.store.read_status_cancel');
    if (!storeId) {
      throw new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập đơn hàng của cửa hàng.');
    }

    if (!id || !UUID_REGEX.test(id)) {
      throw new ApiError(422, 'VALIDATION_FAILED', 'Mã đơn hàng id không hợp lệ.');
    }

    const repo = new OrderRepository(this.source.manager);
    const order = await repo.findStoreOrderById(id, storeId);
    if (!order) {
      throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy đơn hàng trong cửa hàng của bạn.');
    }

    return this.mapOrderRowToDto(order);
  }

  // --- ORDER-04: Order State Machine & Cancellation ---

  async transitionStoreOrder(
    id: string,
    input: OperationInputs['transitionStoreOrder']['body'],
    auth: any,
    correlation: string,
  ): Promise<OperationOutputs['transitionStoreOrder']> {
    const storeId = requireStorePermission(auth, 'order.store.read_status_cancel');
    if (!storeId) {
      throw new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền thao tác đơn hàng của cửa hàng.');
    }

    if (!id || !UUID_REGEX.test(id)) {
      throw new ApiError(422, 'VALIDATION_FAILED', 'Mã đơn hàng id không hợp lệ.');
    }

    if (input?.expected_version === undefined || typeof input.expected_version !== 'number') {
      throw new ApiError(422, 'VALIDATION_FAILED', 'expected_version phải là số nguyên.');
    }

    const toStatus = input?.to_status;
    const validTargetStatuses = ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'COMPLETED'];
    if (!validTargetStatuses.includes(toStatus)) {
      throw new ApiError(422, 'VALIDATION_FAILED', `to_status không hợp lệ: ${toStatus}`);
    }

    return this.source.transaction(async manager => {
      const repo = new OrderRepository(manager);
      const order = await repo.lockStoreOrderById(id, storeId);
      if (!order) {
        throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy đơn hàng trong cửa hàng của bạn.');
      }

      if (order.version !== input.expected_version) {
        throw new ApiError(409, 'VERSION_CONFLICT', 'Phiên bản đơn hàng không khớp (xung đột dữ liệu).');
      }

      await assertDeliveryNotReturning(manager, id);
      if (['GHN', 'PLATFORM'].includes(order.shipping_mode ?? '') && ['SHIPPED', 'COMPLETED'].includes(toStatus))
        throw new ApiError(409, 'CARRIER_MANAGED_ORDER', 'Trạng thái giao hàng được xác nhận bởi hãng vận chuyển.');
      // Legal state transitions:
      // PENDING is reached only after inventory consumption by the checkout/payment workflow.
      // CONFIRMED -> PROCESSING
      // PROCESSING -> SHIPPED
      // SHIPPED -> COMPLETED
      const legalTransitions: Record<string, string[]> = {
        PENDING: ['CONFIRMED'],
        CONFIRMED: ['PROCESSING'],
        PROCESSING: ['SHIPPED'],
        SHIPPED: ['COMPLETED'],
      };

      const allowedNext = legalTransitions[order.status] ?? [];
      if (!allowedNext.includes(toStatus)) {
        throw new ApiError(
          409,
          'INVALID_STATE_TRANSITION',
          `Không thể chuyển trạng thái đơn hàng từ "${order.status}" sang "${toStatus}".`,
        );
      }

      if (toStatus === 'COMPLETED') {
        const payment = await repo.lockPaymentByOrderId(id);
        if (!payment || payment.status !== 'SUCCEEDED' || BigInt(payment.collected_vnd) < BigInt(order.payable_vnd))
          throw new ApiError(409, 'PAYMENT_NOT_COLLECTED', 'Chưa thu đủ tiền.');
      }
      const updated = await repo.updateOrderStatusWithHistory({
        order_id: id,
        from_status: order.status,
        to_status: toStatus,
        expected_version: input.expected_version,
        actor_user_id: auth.user_id,
      });

      if (!updated) {
        throw new ApiError(409, 'VERSION_CONFLICT', 'Phiên bản đơn hàng đã thay đổi.');
      }

      if (toStatus === 'SHIPPED') await repo.ship(id);
      if (toStatus === 'COMPLETED') await repo.deliver(id);
      await audit(
        manager,
        'M2',
        auth.user_id,
        'Order',
        id,
        'TRANSITION_ORDER',
        correlation,
        { status: order.status, version: order.version },
        { status: updated.status, version: updated.version },
      );

      // If transition to COMPLETED: emit OrderCompleted outbox event (BR: OrderCompleted outbox cùng transaction)
      if (toStatus === 'COMPLETED') await emitOrderCompleted(manager, order, updated.version, correlation);

      const current = await repo.findStoreOrderById(id, storeId);
      if (!current) throw new ApiError(409, 'ORDER_STATE_CONFLICT', 'Không đọc được Order sau khi cập nhật.');
      return this.mapOrderRowToDto(current);
    });
  }

  /**
   * BR-42, run by the M2 worker: cancel orders the Store left unconfirmed past the deadline,
   * refunding what was paid. Each order is its own transaction; one that cannot close yet is
   * skipped and retried on the next tick.
   */
  async runOrderDeadlines(): Promise<void> {
    const repo = new OrderRepository(this.source.manager);
    const hours = positiveSetting('ORDER_CONFIRM_DEADLINE_HOURS', 48);
    for (const candidate of await repo.findUnconfirmedPastDeadline(hours, 20))
      await this.closeOnDeadline(candidate, 'PENDING', async (manager, order, correlation) =>
        this.closeCancelled(manager, order, 'CONFIRM_TIMEOUT', correlation, ORDER_SYSTEM_ACTOR));
  }
  /**
   * BR-47: a confirmed order the carrier has not picked up within ORDER_HANDOVER_DEADLINE_HOURS is cancelled
   * with HANDOVER_TIMEOUT. A booked, not yet picked parcel gets a carrier CANCEL command in the same transaction.
   */
  async runHandoverDeadlines(): Promise<void> {
    const repo = new OrderRepository(this.source.manager);
    const hours = positiveSetting('ORDER_HANDOVER_DEADLINE_HOURS', 72);
    for (const candidate of await repo.findUnhandedPastDeadline(hours, 20))
      await this.closeOnDeadline(candidate, candidate.status, async (manager, order, correlation) => {
        if (!(await this.cancelBookedParcels(manager, order.id))) return;
        await this.closeCancelled(manager, order, 'HANDOVER_TIMEOUT', correlation, ORDER_SYSTEM_ACTOR);
      });
  }
  private async closeOnDeadline(
    candidate: { id: string; store_id: string },
    expectedStatus: string,
    close: (manager: EntityManager, order: OrderRow & { items: OrderItemRow[] }, correlation: string) => Promise<void>,
  ): Promise<void> {
    const correlation = randomUUID();
    try {
      await this.source.transaction(async manager => {
        const order = await new OrderRepository(manager).lockStoreOrderById(candidate.id, candidate.store_id);
        if (order?.status === expectedStatus) await close(manager, order, correlation);
      });
    } catch (error) {
      console.warn(JSON.stringify({
        level: 'warn', service: 'M2', event: 'ORDER_DEADLINE_SKIPPED', order_id: candidate.id, correlation_id: correlation,
        code: error instanceof ApiError ? (error.getResponse() as { code?: string }).code : 'UNEXPECTED',
      }));
    }
  }

  /** Queue a carrier CANCEL for each booked, not yet picked parcel. False when a parcel is already moving. */
  private async cancelBookedParcels(manager: EntityManager, orderId: string): Promise<boolean> {
    const parcels = await manager.query(
      "SELECT * FROM shipping_shipment WHERE order_id=$1 AND leg='OUTBOUND' AND status NOT IN ('CANCELLED','CREATE_FAILED') FOR UPDATE",
      [orderId],
    );
    if (parcels.some((row: any) => row.status !== 'READY_FOR_PICKUP' || !row.tracking_code)) return false;
    for (const parcel of parcels)
      if ((await manager.query("SELECT id FROM shipping_command WHERE shipment_id=$1 AND status IN ('PENDING','UNKNOWN')", [parcel.id])).length)
        return false;
    for (const parcel of parcels) {
      await manager.query("INSERT INTO shipping_command(id,shipment_id,kind) VALUES($1,$2,'CANCEL')", [randomUUID(), parcel.id]);
      await manager.query('UPDATE shipping_shipment SET version=version+1,updated_at=now() WHERE id=$1', [parcel.id]);
    }
    return true;
  }

  /** D-08: before the Store confirms, the customer may move the delivery address when the fee stays the same. */
  async changeOwnOrderAddress(
    id: string,
    input: OperationInputs['changeOwnOrderAddress']['body'],
    auth: any,
    correlation: string,
  ): Promise<OperationOutputs['changeOwnOrderAddress']> {
    if (!auth?.user_id) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
    if (!UUID_REGEX.test(id) || !UUID_REGEX.test(input?.address_id ?? '') || !Number.isInteger(input?.expected_version))
      throw new ApiError(422, 'VALIDATION_FAILED', 'Yêu cầu đổi địa chỉ không hợp lệ.');
    const [target] = await this.source.query('SELECT store_id FROM "order" WHERE id=$1 AND customer_user_id=$2', [id, auth.user_id]);
    if (!target) throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy Order.');
    const context = await this.getInternalClients().call(
      'ResolveCheckoutContext',
      { token: accessToken(auth), address_id: input.address_id, store_ids: [target.store_id] },
      correlation,
    );
    const store = context.stores?.[0];
    if (!store?.return_address) throw new ApiError(409, 'STORE_RETURN_ADDRESS_REQUIRED', 'Cửa hàng chưa có địa chỉ nhận trả.');
    return this.source.transaction(async manager => {
      const repo = new OrderRepository(manager);
      const order = await repo.lockCustomerOrderById(id, auth.user_id);
      if (!order) throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy Order.');
      if (order.version !== input.expected_version) throw new ApiError(409, 'VERSION_CONFLICT', 'Đơn đã thay đổi. Tải lại để xem trạng thái mới.');
      if (!['AWAITING_PAYMENT', 'PENDING'].includes(order.status))
        throw new ApiError(409, 'ADDRESS_CHANGE_NOT_ALLOWED', 'Chỉ đổi địa chỉ khi Shop chưa xác nhận đơn.');
      const fee = deliveryFeeVnd(store.shipping_fee_vnd, store.return_address?.city, context.address_snapshot?.city);
      if (fee !== BigInt(order.shipping_vnd))
        throw new ApiError(
          409,
          'SHIPPING_FEE_CHANGED',
          `Địa chỉ mới có phí giao ${moneyNumber(fee).toLocaleString('vi-VN')} ₫ thay vì ${moneyNumber(order.shipping_vnd).toLocaleString('vi-VN')} ₫. Hãy hủy đơn và đặt lại.`,
        );
      await manager.query('UPDATE "order" SET address_snapshot=$2,version=version+1 WHERE id=$1', [id, context.address_snapshot]);
      await audit(manager, 'M2', auth.user_id, 'Order', id, 'CHANGE_ADDRESS', correlation, { address_snapshot: order.address_snapshot }, { address_snapshot: context.address_snapshot });
      const current = await repo.findCustomerOrderById(id, auth.user_id);
      return this.mapOrderRowToDto(current!);
    });
  }

  /** BR-49: once the Store has confirmed, the customer asks instead of cancelling. */
  async requestOwnOrderCancellation(
    id: string,
    input: OperationInputs['requestOwnOrderCancellation']['body'],
    auth: any,
    _correlation: string,
  ): Promise<OperationOutputs['requestOwnOrderCancellation']> {
    if (!auth?.user_id) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
    const reason = input?.reason?.trim();
    if (!UUID_REGEX.test(id) || !Number.isInteger(input?.expected_version) || !reason || reason.length > 200)
      throw new ApiError(422, 'VALIDATION_FAILED', 'Cần chọn lý do hủy.');
    return this.source.transaction(async manager => {
      const repo = new OrderRepository(manager);
      const order = await repo.lockCustomerOrderById(id, auth.user_id);
      if (!order) throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy Order.');
      if (order.version !== input.expected_version) throw new ApiError(409, 'VERSION_CONFLICT', 'Đơn đã thay đổi. Tải lại để xem trạng thái mới.');
      if (!['CONFIRMED', 'PROCESSING'].includes(order.status))
        throw new ApiError(409, 'CANCEL_REQUEST_NOT_ALLOWED', 'Chỉ gửi yêu cầu hủy khi Shop đã xác nhận và chưa giao hàng.');
      const [moving] = await manager.query(
        "SELECT id FROM shipping_shipment WHERE order_id=$1 AND leg='OUTBOUND' AND status NOT IN ('READY_FOR_PICKUP','CANCELLED','CREATE_FAILED','CREATING')",
        [id],
      );
      if (moving) throw new ApiError(409, 'ORDER_ALREADY_HANDED_OVER', 'Đơn đã giao cho đơn vị vận chuyển, không thể hủy.');
      const [open] = await manager.query("SELECT id FROM order_cancel_request WHERE order_id=$1 AND status='REQUESTED'", [id]);
      if (open) throw new ApiError(409, 'CANCEL_REQUEST_EXISTS', 'Bạn đã gửi yêu cầu hủy cho đơn này.');
      const hours = positiveSetting('CANCEL_REQUEST_RESPONSE_HOURS', 24);
      await manager.query(
        "INSERT INTO order_cancel_request(id,order_id,customer_user_id,reason,status,respond_by) VALUES($1,$2,$3,$4,'REQUESTED',now()+make_interval(hours=>$5))",
        [randomUUID(), id, auth.user_id, reason, hours],
      );
      await manager.query('UPDATE "order" SET version=version+1 WHERE id=$1', [id]);
      const current = await repo.findCustomerOrderById(id, auth.user_id);
      return this.mapOrderRowToDto(current!);
    });
  }

  async decideStoreOrderCancellation(
    id: string,
    input: OperationInputs['decideStoreOrderCancellation']['body'],
    auth: any,
    correlation: string,
  ): Promise<OperationOutputs['decideStoreOrderCancellation']> {
    const storeId = requireStorePermission(auth, 'order.store.read_status_cancel');
    const note = input?.note?.trim();
    if (!UUID_REGEX.test(id) || !Number.isInteger(input?.expected_version) || typeof input?.accept !== 'boolean')
      throw new ApiError(422, 'VALIDATION_FAILED', 'Yêu cầu không hợp lệ.');
    if (!input.accept && !note) throw new ApiError(422, 'DECISION_NOTE_REQUIRED', 'Cần nêu lý do từ chối để khách biết.');
    return this.source.transaction(async manager => {
      const repo = new OrderRepository(manager);
      const order = await repo.lockStoreOrderById(id, storeId);
      if (!order) throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy Order.');
      if (order.version !== input.expected_version) throw new ApiError(409, 'VERSION_CONFLICT', 'Đơn đã thay đổi. Tải lại để xem trạng thái mới.');
      const [request] = await manager.query("SELECT * FROM order_cancel_request WHERE order_id=$1 AND status='REQUESTED' FOR UPDATE", [id]);
      if (!request) throw new ApiError(409, 'CANCEL_REQUEST_NOT_FOUND', 'Không còn yêu cầu hủy đang chờ.');
      if (input.accept) await this.acceptCancelRequest(manager, order, request, auth.user_id, note, correlation);
      else {
        await manager.query(
          "UPDATE order_cancel_request SET status='REJECTED',decision_note=$2,decided_by=$3,decided_at=now() WHERE id=$1",
          [request.id, note, auth.user_id],
        );
        await manager.query('UPDATE "order" SET version=version+1 WHERE id=$1', [id]);
      }
      const current = await repo.findStoreOrderById(id, storeId);
      return this.mapOrderRowToDto(current!);
    });
  }

  private async acceptCancelRequest(
    manager: EntityManager,
    order: OrderRow & { items: OrderItemRow[] },
    request: { id: string; reason: string },
    actor: string,
    note: string | undefined,
    correlation: string,
  ): Promise<void> {
    if (!['CONFIRMED', 'PROCESSING'].includes(order.status) || !(await this.cancelBookedParcels(manager, order.id)))
      throw new ApiError(409, 'ORDER_ALREADY_HANDED_OVER', 'Đơn đã giao cho đơn vị vận chuyển, không thể hủy.');
    await manager.query(
      "UPDATE order_cancel_request SET status='ACCEPTED',decision_note=$2,decided_by=$3,decided_at=now() WHERE id=$1",
      [request.id, note ?? null, actor],
    );
    await this.closeCancelled(manager, order, request.reason, correlation, actor, 'CUSTOMER');
  }

  /** BR-49: a cancel request the Store leaves unanswered is accepted; one overtaken by pickup is closed. */
  async runCancelRequestDeadlines(): Promise<void> {
    const due = await this.source.query(
      "SELECT c.id,c.order_id,o.store_id FROM order_cancel_request c JOIN \"order\" o ON o.id=c.order_id WHERE c.status='REQUESTED' AND c.respond_by<now() ORDER BY c.respond_by LIMIT 20",
    );
    for (const candidate of due) {
      const correlation = randomUUID();
      try {
        await this.source.transaction(async manager => {
          const order = await new OrderRepository(manager).lockStoreOrderById(candidate.order_id, candidate.store_id);
          const [request] = await manager.query("SELECT * FROM order_cancel_request WHERE id=$1 AND status='REQUESTED' FOR UPDATE", [candidate.id]);
          if (!order || !request) return;
          try {
            await this.acceptCancelRequest(manager, order, request, ORDER_SYSTEM_ACTOR, 'Tự chấp nhận do Shop không trả lời đúng hạn.', correlation);
          } catch (error) {
            if (!(error instanceof ApiError)) throw error;
            await manager.query(
              "UPDATE order_cancel_request SET status='REJECTED',decision_note='Đơn đã giao cho đơn vị vận chuyển.',decided_at=now() WHERE id=$1",
              [request.id],
            );
          }
        });
      } catch {
        console.warn(JSON.stringify({ level: 'warn', service: 'M2', event: 'CANCEL_REQUEST_DEADLINE_SKIPPED', order_id: candidate.order_id, correlation_id: correlation }));
      }
    }
  }

  async cancelOwnOrder(
    id: string,
    input: OperationInputs['cancelOwnOrder']['body'],
    auth: any,
    correlation: string,
  ): Promise<OperationOutputs['cancelOwnOrder']> {
    if (!auth?.user_id) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
    return this.cancelOrder(id, input, auth, correlation);
  }

  async cancelStoreOrder(
    id: string,
    input: OperationInputs['cancelStoreOrder']['body'],
    auth: any,
    correlation: string,
  ): Promise<OperationOutputs['cancelStoreOrder']> {
    const storeId = requireStorePermission(auth, 'order.store.read_status_cancel');
    return this.cancelOrder(id, input, auth, correlation, storeId);
  }
  private async cancelOrder(
    id: string,
    input: OperationInputs['cancelOwnOrder']['body'],
    auth: any,
    correlation: string,
    storeId?: string,
  ): Promise<OperationOutputs['cancelOwnOrder']> {
    if (
      !UUID_REGEX.test(id) ||
      !Number.isInteger(input?.expected_version) ||
      input.expected_version < 0 ||
      (input.reason !== undefined && (typeof input.reason !== 'string' || input.reason.length > 200))
    )
      throw new ApiError(422, 'VALIDATION_FAILED', 'Yêu cầu hủy không hợp lệ.');
    return this.source.transaction(async manager => {
      const repo = new OrderRepository(manager);
      const order = storeId
        ? await repo.lockStoreOrderById(id, storeId)
        : await repo.lockCustomerOrderById(id, auth.user_id);
      if (!order) throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy Order.');
      if (storeId && !input.reason?.trim())
        throw new ApiError(422, 'VALIDATION_FAILED', 'Store cần nhập lý do hủy đơn.');
      this.checkCancellation(order, input.expected_version, storeId ? 'STORE' : 'CUSTOMER');
      const reason = input.reason?.trim() || (storeId ? 'STORE_CANCELLED' : 'CUSTOMER_CANCELLED');
      await this.closeCancelled(manager, order, reason, correlation, auth.user_id, storeId ? 'STORE' : 'CUSTOMER');
      const current = storeId
        ? await repo.findStoreOrderById(id, storeId)
        : await repo.findCustomerOrderById(id, auth.user_id);
      if (!current) throw new ApiError(409, 'ORDER_STATE_CONFLICT', 'Không đọc được Order sau khi hủy.');
      return this.mapOrderRowToDto(current);
    });
  }
  /** Cancel a locked, cancellable Order: refund what was paid, return stock and voucher holds. */
  private async closeCancelled(
    manager: EntityManager,
    order: OrderRow & { items: OrderItemRow[] },
    reason: string,
    correlation: string,
    actorUserId: string,
    actorKind?: 'CUSTOMER' | 'STORE',
  ): Promise<void> {
    const id = order.id;
    const repo = new OrderRepository(manager);
      const payment = await repo.lockPaymentByOrderId(id);
      if (!payment) throw new ApiError(409, 'PAYMENT_CONTEXT_MISSING', 'Order thiếu Payment; cần đối soát.');
      const uncertain = await manager.query("SELECT id FROM payment_attempt WHERE payment_id=$1 AND status='UNKNOWN'", [
        payment.id,
      ]);
      if (uncertain.length)
        throw new ApiError(
          409,
          'PAYMENT_RECONCILIATION_REQUIRED',
          'Giao dịch chưa rõ kết quả; cần đối soát trước khi hủy.',
        );
      if (payment.method === 'COD' && (payment.status === 'SUCCEEDED' || BigInt(payment.collected_vnd) > 0n))
        throw new ApiError(409, 'COD_ALREADY_COLLECTED', 'Đơn đã thu COD cần đối soát hoàn tiền.');
      const [stock] = await manager.query('SELECT * FROM order_inventory_state WHERE order_id=$1 FOR UPDATE', [id]);
      if (!stock) throw new ApiError(409, 'INVENTORY_CONTEXT_MISSING', 'Order thiếu reservation thực; cần đối soát.');
      const updated = await changeOrderStatus(manager, order, 'CANCELLED', reason, correlation, actorUserId, actorKind);
      await requestClosedRefund(manager, updated, payment, correlation);
      // Never overwrite an uncertain Consume: first replay it, then Restock if it applied.
      if (!stock.command_kind) {
        if (stock.state === 'RESERVED') await queueInventoryCommand(manager, id, 'RELEASE', correlation);
        // D-89: a Store that cancels for lack of stock does not put phantom units back on sale.
        else if (stock.state === 'CONSUMED' && !(actorKind === 'STORE' && reason === OUT_OF_STOCK_REASON))
          await queueInventoryCommand(manager, id, 'RESTOCK', correlation);
      }
      await this.vouchers(manager).releaseVoucherReservations(order.purchase_group_id);
  }
  private checkCancellation(order: OrderRow, version: number, actor: 'CUSTOMER' | 'STORE'): void {
    if (order.version !== version) throw new ApiError(409, 'VERSION_CONFLICT', 'Order đã thay đổi.');
    // BR-44: once the Store has confirmed, it may already be packing; only the Store cancels then.
    if (actor === 'CUSTOMER' && order.status === 'CONFIRMED')
      throw new ApiError(
        409,
        'CANCEL_NEEDS_STORE',
        'Shop đã xác nhận đơn. Hãy nhắn tin cho Shop để yêu cầu hủy.',
      );
    if (!['AWAITING_PAYMENT', 'PENDING', 'CONFIRMED'].includes(order.status))
      throw new ApiError(409, 'ORDER_CANNOT_BE_CANCELLED', 'Không thể hủy ở trạng thái này.');
  }

  async collectCod(
    id: string,
    input: OperationInputs['collectCod']['body'],
    auth: any,
    _correlation: string,
  ): Promise<OperationOutputs['collectCod']> {
    const storeId = requireStorePermission(auth, 'cod.store.collect');
    return this.source.transaction(async manager => {
      const repo = new OrderRepository(manager),
        order = await repo.lockStoreOrderById(id, storeId);
      if (!order) throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy Order.');
      if (order.version !== input.expected_version) throw new ApiError(409, 'VERSION_CONFLICT', 'Order đã thay đổi.');
      if (['GHN', 'PLATFORM'].includes(order.shipping_mode ?? ''))
        throw new ApiError(409, 'CARRIER_MANAGED_COD', 'Nền tảng đối soát COD từ hãng vận chuyển.');
      if (BigInt(order.payable_vnd) === 0n)
        throw new ApiError(409, 'PAYMENT_NOT_REQUIRED', 'Đơn 0đ không cần thu tiền.');
      if (order.status !== 'SHIPPED' || order.payment_method !== 'COD')
        throw new ApiError(409, 'INVALID_STATE_TRANSITION', 'Chỉ thu COD cho đơn đang giao.');
      const payment = await repo.lockPaymentByOrderId(id);
      if (!payment || ['SUCCEEDED', 'CANCELLED'].includes(payment.status))
        throw new ApiError(409, 'PAYMENT_STATE_CONFLICT', 'Payment không cho phép thu COD.');
      if (input.amount_collected_vnd !== moneyNumber(payment.collectible_vnd))
        throw new ApiError(422, 'COD_AMOUNT_MISMATCH', 'Phải thu đủ số tiền phải thu.');
      const result = await this.payments(manager).recordCodCollection({
        order_id: id,
        amount_vnd: BigInt(input.amount_collected_vnd),
        operation_id: randomUUID(),
        actor_user_id: auth.user_id,
        correlation_id: _correlation,
      });
      if (
        result.status !== 'SUCCEEDED' ||
        result.order_id !== id ||
        result.collected_vnd !== moneyNumber(payment.collectible_vnd)
      )
        throw new ApiError(409, 'PAYMENT_STATE_CONFLICT', 'Payment chưa xác nhận thu đủ COD.');
      const updated = await repo.incrementOrderVersion(id, input.expected_version);
      if (!updated) throw new ApiError(409, 'VERSION_CONFLICT', 'Order đã thay đổi.');
      const current = await repo.findStoreOrderById(id, storeId);
      if (!current) throw new ApiError(409, 'ORDER_STATE_CONFLICT', 'Không đọc được Order sau khi xác nhận COD.');
      return this.mapOrderRowToDto(current);
    });
  }

  async verifyReviewEligibility(
    input: OperationInputs['VerifyReviewEligibility']['body'],
  ): Promise<OperationOutputs['VerifyReviewEligibility']> {
    const orderItemId = input?.order_item_id;
    const customerUserId = input?.customer_user_id;
    const productId = input?.product_id;

    if (!orderItemId || !UUID_REGEX.test(orderItemId)) {
      throw new ApiError(422, 'VALIDATION_FAILED', 'order_item_id không hợp lệ.');
    }
    if (!customerUserId || !UUID_REGEX.test(customerUserId)) {
      throw new ApiError(422, 'VALIDATION_FAILED', 'customer_user_id không hợp lệ.');
    }
    if (productId !== undefined && !UUID_REGEX.test(productId)) {
      throw new ApiError(422, 'VALIDATION_FAILED', 'product_id không hợp lệ.');
    }

    const repo = new OrderRepository(this.source.manager);
    const item = await repo.findOrderItemEligibility(orderItemId);

    if (!item) {
      return {
        eligible: false,
        reason: 'Không tìm thấy mục đơn hàng tương ứng.',
      };
    }

    if (item.customer_user_id !== customerUserId) {
      return {
        eligible: false,
        reason: 'Mục đơn hàng không thuộc về khách hàng này.',
      };
    }

    if (productId !== undefined && item.product_id !== productId) {
      return {
        eligible: false,
        reason: 'Sản phẩm không khớp với mục đơn hàng.',
      };
    }

    if (item.order_status !== 'COMPLETED') {
      return {
        eligible: false,
        reason: `Đơn hàng chưa hoàn thành (trạng thái: ${item.order_status}).`,
      };
    }

    return {
      eligible: true,
      ...(productId === undefined ? { product_id: item.product_id } : {}),
    };
  }
}
