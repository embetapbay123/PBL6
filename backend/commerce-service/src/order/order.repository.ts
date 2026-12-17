import {orderEvidence,type OrderEvidence} from '../order/order-evidence';
import {orderSearch,type OrderSearch} from './order-search';
import { EntityManager } from 'typeorm';
import { OwnedRepository } from '../../../shared/src/repository';
import { ApiError } from '../../../shared/src/errors';

export interface CartItemCheckoutRow {
  id: string;
  cart_id: string;
  variant_id: string;
  product_id?: string | null;
  store_id: string;
  quantity: number;
}

export interface VoucherCheckoutRow {
  id: string;
  code: string;
  scope: string;
  store_id: string | null;
  owner_user_id: string;
  discount_type: string;
  discount_value: string;
  max_discount_vnd: string | null;
  min_goods_vnd: string;
  starts_at: Date;
  ends_at: Date;
  usage_limit: number;
  per_customer_limit: number;
  status: string;
  version: number;
}

export interface IdempotencyRecordRow {
  id: string;
  customer_user_id: string;
  key: string;
  payload_hash: string;
  purchase_group_id: string;
  response_json: Record<string, unknown> | null;
  expires_at: Date;
}

export interface OrderTimelineRow {
  from_status: string | null;
  to_status: string;
  actor_user_id: string;
  created_at: Date | string;
  reason?: string | null;
  cancellation_actor_kind?: 'CUSTOMER' | 'STORE' | null;
}

const latestClosureHistory = `CASE WHEN o.status IN ('CANCELLED', 'EXPIRED') THEN (
  SELECT jsonb_build_array(to_jsonb(closure))
  FROM (
    SELECT from_status, to_status, actor_user_id, created_at, reason, cancellation_actor_kind
    FROM order_status_history
    WHERE order_id = o.id AND to_status = o.status
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  ) closure
) END AS status_history`;

export interface OrderRow extends OrderEvidence {
  purchase_group_size?:number;
  cancel_request?: {status:string;reason:string;created_at:string;respond_by:string;decision_note?:string|null;decided_at?:string|null}|null;
  shipping_mode?: 'LEGACY_MANUAL'|'GHN'|'PLATFORM';
  shipping_delivered_at?: Date|string|null;
  return_policy_snapshot?: Record<string,unknown> | null;
  completed_at?: Date|string|null;
  status_history?: OrderTimelineRow[] | null;
  id: string;
  purchase_group_id: string;
  customer_user_id: string;
  store_id: string;
  address_snapshot: Record<string, unknown>;
  status: string;
  payment_method: string;
  payment_expires_at: Date | null;
  goods_vnd: string;
  store_discount_vnd: string;
  platform_discount_vnd: string;
  shipping_vnd: string;
  payable_vnd: string;
  version: number;
  created_at: Date;
  payment_status?: string | null;
  refund_status?: string | null;
  refunded_vnd?: string | number | null;
  paid_via?: string | null;
}

export interface OrderItemRow {
  id: string;
  order_id: string;
  product_id: string;
  variant_id: string;
  product_snapshot: Record<string, unknown>;
  sku_snapshot: string;
  unit_price_vnd: string;
  quantity: number;
  line_total_vnd: string;
}

export interface PaymentRow {
  id: string;
  order_id: string;
  method: string;
  status: string;
  payable_vnd: string;
  collectible_vnd: string;
  collected_vnd: string;
  refunded_vnd: string;
  version: number;
}

export interface OrderItemEligibilityRow {
  order_item_id: string;
  order_id: string;
  product_id: string;
  customer_user_id: string;
  order_status: string;
}

export class OrderRepository extends OwnedRepository {
  constructor(manager: EntityManager) {
    super(manager);
  }

  async findCartItemsWithOwnership(
    cartItemIds: string[],
    customerUserId: string
  ): Promise<CartItemCheckoutRow[]> {
    if (!cartItemIds.length) return [];
    const rows = await this.manager.query(
      `SELECT ci.id, ci.cart_id, ci.variant_id, ci.product_id, ci.store_id, ci.quantity
       FROM cart_item ci
       INNER JOIN cart c ON c.id = ci.cart_id
       WHERE ci.id = ANY($1::uuid[]) AND c.customer_user_id = $2`,
      [cartItemIds, customerUserId]
    );
    return rows;
  }

  async findStoreVoucherByCode(code: string, storeId: string): Promise<VoucherCheckoutRow | undefined> {
    const [row] = await this.manager.query(
      `SELECT id, code, scope, store_id, owner_user_id, discount_type, discount_value, max_discount_vnd, min_goods_vnd, starts_at, ends_at, usage_limit, per_customer_limit, status, version
       FROM voucher
       WHERE upper(code) = upper($1) AND scope = 'STORE' AND store_id = $2`,
      [code.trim(), storeId]
    );
    return row;
  }

  async findPlatformVoucherByCode(code: string): Promise<VoucherCheckoutRow | undefined> {
    const [row] = await this.manager.query(
      `SELECT id, code, scope, store_id, owner_user_id, discount_type, discount_value, max_discount_vnd, min_goods_vnd, starts_at, ends_at, usage_limit, per_customer_limit, status, version
       FROM voucher
       WHERE upper(code) = upper($1) AND scope = 'PLATFORM'`,
      [code.trim()]
    );
    return row;
  }

  async findIdempotencyRecord(key: string, customerUserId: string): Promise<IdempotencyRecordRow | undefined> {
    const res = await this.manager.query(
      `SELECT id, customer_user_id, key, payload_hash, purchase_group_id, response_json, expires_at
       FROM idempotency_record
       WHERE key = $1 AND customer_user_id = $2`,
      [key, customerUserId]
    );
    const row = Array.isArray(res) ? res[0] : undefined;
    if (row && typeof row.response_json === 'string') {
      try {
        row.response_json = JSON.parse(row.response_json);
      } catch {
        // ignore
      }
    }
    return row;
  }

  async saveIdempotencyRecord(data: {
    id?: string;
    customer_user_id: string;
    key: string;
    payload_hash: string;
    purchase_group_id: string;
    response_json: Record<string, unknown>;
    expires_at: Date;
  }): Promise<void> {
    await this.manager.query(
      `INSERT INTO idempotency_record (id, customer_user_id, key, payload_hash, purchase_group_id, response_json, expires_at)
       VALUES (COALESCE($1, gen_random_uuid()), $2, $3, $4, $5, $6, $7)
       ON CONFLICT (customer_user_id, key) DO UPDATE SET response_json = EXCLUDED.response_json`,
      [
        data.id ?? null,
        data.customer_user_id,
        data.key,
        data.payload_hash,
        data.purchase_group_id,
        JSON.stringify(data.response_json),
        data.expires_at,
      ]
    );
  }

  async createOrder(data: {
    id: string;
    purchase_group_id: string;
    customer_user_id: string;
    store_id: string;
    address_snapshot: Record<string, unknown>;
    status: string;
    payment_method: string;
    payment_expires_at?: Date | null;
    goods_vnd: number;
    store_discount_vnd: number;
    platform_discount_vnd: number;
    shipping_vnd: number;
    payable_vnd: number;
    version?: number;
  }): Promise<OrderRow> {
    const [created] = await this.manager.query(
      `INSERT INTO "order" (
         id, purchase_group_id, customer_user_id, store_id, address_snapshot,
         status, payment_method, payment_expires_at, goods_vnd, store_discount_vnd,
         platform_discount_vnd, shipping_vnd, payable_vnd, version, created_at
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9, $10,
         $11, $12, $13, $14, NOW()
       ) RETURNING id, purchase_group_id, customer_user_id, store_id, address_snapshot,
                   status, payment_method, payment_expires_at, goods_vnd, store_discount_vnd,
                   platform_discount_vnd, shipping_vnd, payable_vnd, version, created_at,
                   shipping_mode, shipping_delivered_at, return_policy_snapshot`,
      [
        data.id,
        data.purchase_group_id,
        data.customer_user_id,
        data.store_id,
        JSON.stringify(data.address_snapshot),
        data.status,
        data.payment_method,
        data.payment_expires_at ?? null,
        data.goods_vnd,
        data.store_discount_vnd,
        data.platform_discount_vnd,
        data.shipping_vnd,
        data.payable_vnd,
        data.version ?? 0,
      ]
    );
    return created;
  }

  async createOrderItem(data: {
    id?: string;
    order_id: string;
    product_id: string;
    variant_id: string;
    product_snapshot?: Record<string, unknown>;
    sku_snapshot?: string;
    unit_price_vnd: number;
    quantity: number;
    line_total_vnd: number;
  }): Promise<OrderItemRow> {
    const [created] = await this.manager.query(
      `INSERT INTO order_item (
         id, order_id, product_id, variant_id, product_snapshot,
         sku_snapshot, unit_price_vnd, quantity, line_total_vnd
       ) VALUES (
         COALESCE($1, gen_random_uuid()), $2, $3, $4, $5,
         $6, $7, $8, $9
       ) RETURNING id, order_id, product_id, variant_id, product_snapshot,
                   sku_snapshot, unit_price_vnd, quantity, line_total_vnd`,
      [
        data.id ?? null,
        data.order_id,
        data.product_id,
        data.variant_id,
        JSON.stringify(data.product_snapshot ?? {}),
        data.sku_snapshot ?? '',
        data.unit_price_vnd,
        data.quantity,
        data.line_total_vnd,
      ]
    );
    return created;
  }



  async recordVoucherRedemption(data: {
    voucher_id: string;
    purchase_group_id: string;
    order_id: string;
    customer_user_id: string;
    discount_vnd: number;
  }): Promise<void> {
    await this.manager.query(
      `INSERT INTO voucher_redemption (
         id, voucher_id, purchase_group_id, order_id, customer_user_id,
         discount_vnd, redeemed_at
       ) VALUES (
         gen_random_uuid(), $1, $2, $3, $4, $5, NOW()
       )`,
      [
        data.voucher_id,
        data.purchase_group_id,
        data.order_id,
        data.customer_user_id,
        data.discount_vnd,
      ]
    );
  }



  async removeCartItems(cartItemIds: string[], customerUserId: string): Promise<void> {
    if (!cartItemIds.length) return;
    await this.manager.query(
      `DELETE FROM cart_item ci
       USING cart c
       WHERE ci.cart_id = c.id AND ci.id = ANY($1::uuid[]) AND c.customer_user_id = $2`,
      [cartItemIds, customerUserId]
    );
  }

  async findOrdersByPurchaseGroupId(
    purchaseGroupId: string,
    customerUserId: string
  ): Promise<Array<OrderRow & { items: OrderItemRow[] }>> {
    const orders: OrderRow[] = await this.manager.query(
      `SELECT o.id, o.purchase_group_id, o.customer_user_id, o.store_id, o.address_snapshot,
              o.shipping_mode, o.shipping_delivered_at, o.return_policy_snapshot, o.status, o.payment_method, o.payment_expires_at, o.goods_vnd, o.store_discount_vnd,
              o.platform_discount_vnd, o.shipping_vnd, o.payable_vnd, o.version, o.created_at,
              (SELECT h.created_at FROM order_status_history h WHERE h.order_id=o.id AND h.to_status='COMPLETED' ORDER BY h.created_at,h.id LIMIT 1) AS completed_at,
              (SELECT jsonb_agg(jsonb_build_object('from_status',h.from_status,'to_status',h.to_status,'actor_user_id',h.actor_user_id,'created_at',h.created_at,'reason',h.reason,'cancellation_actor_kind',h.cancellation_actor_kind) ORDER BY h.created_at,h.id) FROM order_status_history h WHERE h.order_id=o.id) AS status_history,
              p.status AS payment_status, p.refunded_vnd AS refunded_vnd, (SELECT a.provider FROM payment_attempt a WHERE a.payment_id=p.id AND a.status='SUCCEEDED' ORDER BY a.created_at DESC,a.id DESC LIMIT 1) AS paid_via,
              ${orderEvidence},
              r.status AS refund_status,
              (SELECT row_to_json(c) FROM order_cancel_request c WHERE c.order_id=o.id ORDER BY c.created_at DESC LIMIT 1) AS cancel_request
       FROM "order" o
       LEFT JOIN payment p ON p.order_id = o.id
       LEFT JOIN LATERAL (
         SELECT status FROM refund WHERE order_id = o.id ORDER BY created_at DESC,id DESC LIMIT 1
       ) r ON true
       WHERE o.purchase_group_id = $1 AND o.customer_user_id = $2
       ORDER BY o.created_at ASC, o.id ASC`,
      [purchaseGroupId, customerUserId]
    );

    if (!orders.length) return [];

    const orderIds = orders.map(o => o.id);
    const allItems: OrderItemRow[] = await this.manager.query(
      `SELECT id, order_id, product_id, variant_id, product_snapshot,
              sku_snapshot, unit_price_vnd, quantity, line_total_vnd
       FROM order_item
       WHERE order_id = ANY($1::uuid[])
       ORDER BY id ASC`,
      [orderIds]
    );

    const itemsMap = new Map<string, OrderItemRow[]>();
    for (const item of allItems) {
      if (!itemsMap.has(item.order_id)) {
        itemsMap.set(item.order_id, []);
      }
      itemsMap.get(item.order_id)!.push(item);
    }

    return orders.map(order => ({
      ...order,
      items: itemsMap.get(order.id) ?? [],
    }));
  }

  // --- ORDER-03: Order Read methods ---

  async pageCustomerOrders(
    customerUserId: string,
    page: number,
    size: number,
    filters:OrderSearch={}
  ): Promise<{ items: Array<OrderRow & { items: OrderItemRow[] }>; total: number }> {
    const args:unknown[]=[customerUserId],extra=orderSearch(filters,args);
    const [countRow] = await this.manager.query(extra?`SELECT count(*)::int AS total FROM "order" o WHERE o.customer_user_id = $1${extra}`:`SELECT count(*)::int AS total FROM "order" WHERE customer_user_id = $1`,args);
    const offset = (page - 1) * size;
    const orders: OrderRow[] = await this.manager.query(
      `SELECT o.id, o.purchase_group_id, o.customer_user_id, o.store_id, o.address_snapshot,
              (SELECT count(*)::int FROM "order" sibling WHERE sibling.purchase_group_id=o.purchase_group_id AND sibling.customer_user_id=o.customer_user_id) AS purchase_group_size,
              o.shipping_mode, o.shipping_delivered_at, o.return_policy_snapshot, o.status, o.payment_method, o.payment_expires_at, o.goods_vnd, o.store_discount_vnd,
              o.platform_discount_vnd, o.shipping_vnd, o.payable_vnd, o.version, o.created_at,
              ${latestClosureHistory}, p.status AS payment_status, p.refunded_vnd AS refunded_vnd, (SELECT a.provider FROM payment_attempt a WHERE a.payment_id=p.id AND a.status='SUCCEEDED' ORDER BY a.created_at DESC,a.id DESC LIMIT 1) AS paid_via,
              ${orderEvidence},
              r.status AS refund_status,
              (SELECT row_to_json(c) FROM order_cancel_request c WHERE c.order_id=o.id ORDER BY c.created_at DESC LIMIT 1) AS cancel_request
       FROM "order" o
       LEFT JOIN payment p ON p.order_id = o.id
       LEFT JOIN LATERAL (
         SELECT status FROM refund WHERE order_id = o.id ORDER BY created_at DESC,id DESC LIMIT 1
       ) r ON true
       WHERE o.customer_user_id = $1${extra}
       ORDER BY o.created_at DESC, o.id ASC
       LIMIT $${args.length+1} OFFSET $${args.length+2}`,
      [...args, size, offset]
    );

    if (!orders.length) {
      return { items: [], total: countRow?.total ?? 0 };
    }

    const orderIds = orders.map(o => o.id);
    const allItems: OrderItemRow[] = await this.manager.query(
      `SELECT id, order_id, product_id, variant_id, product_snapshot,
              sku_snapshot, unit_price_vnd, quantity, line_total_vnd
       FROM order_item
       WHERE order_id = ANY($1::uuid[])
       ORDER BY id ASC`,
      [orderIds]
    );

    const itemsMap = new Map<string, OrderItemRow[]>();
    for (const item of allItems) {
      if (!itemsMap.has(item.order_id)) {
        itemsMap.set(item.order_id, []);
      }
      itemsMap.get(item.order_id)!.push(item);
    }

    return {
      items: orders.map(order => ({
        ...order,
        items: itemsMap.get(order.id) ?? [],
      })),
      total: countRow?.total ?? 0,
    };
  }

  async findCustomerOrderById(
    orderId: string,
    customerUserId: string
  ): Promise<(OrderRow & { items: OrderItemRow[] }) | undefined> {
    const [order]: OrderRow[] = await this.manager.query(
      `SELECT o.id, o.purchase_group_id, o.customer_user_id, o.store_id, o.address_snapshot,
              o.shipping_mode, o.shipping_delivered_at, o.return_policy_snapshot, o.status, o.payment_method, o.payment_expires_at, o.goods_vnd, o.store_discount_vnd,
              o.platform_discount_vnd, o.shipping_vnd, o.payable_vnd, o.version, o.created_at,
              p.status AS payment_status, p.refunded_vnd AS refunded_vnd, (SELECT a.provider FROM payment_attempt a WHERE a.payment_id=p.id AND a.status='SUCCEEDED' ORDER BY a.created_at DESC,a.id DESC LIMIT 1) AS paid_via,
              ${orderEvidence},
              r.status AS refund_status,
              (SELECT row_to_json(c) FROM order_cancel_request c WHERE c.order_id=o.id ORDER BY c.created_at DESC LIMIT 1) AS cancel_request
       FROM "order" o
       LEFT JOIN payment p ON p.order_id = o.id
       LEFT JOIN LATERAL (
         SELECT status FROM refund WHERE order_id = o.id ORDER BY created_at DESC,id DESC LIMIT 1
       ) r ON true
       WHERE o.id = $1 AND o.customer_user_id = $2`,
      [orderId, customerUserId]
    );

    if (!order) return undefined;

    const items: OrderItemRow[] = await this.manager.query(
      `SELECT id, order_id, product_id, variant_id, product_snapshot,
              sku_snapshot, unit_price_vnd, quantity, line_total_vnd
       FROM order_item
       WHERE order_id = $1
       ORDER BY id ASC`,
      [orderId]
    );

    const status_history = await this.manager.query(
      'SELECT from_status,to_status,actor_user_id,created_at,reason,cancellation_actor_kind FROM order_status_history WHERE order_id=$1 ORDER BY created_at,id', [orderId]);
    return {
      ...order,
      items,
      status_history,
      completed_at: status_history.find((event:OrderTimelineRow)=>event.to_status==='COMPLETED')?.created_at ?? null,
    };
  }

  async pageStoreOrders(
    storeId: string,
    page: number,
    size: number,
    filters:OrderSearch={}
  ): Promise<{ items: Array<OrderRow & { items: OrderItemRow[] }>; total: number }> {
    // BR-45: a Store's "all orders" view leaves out orders whose payment expired; they never
    // needed the Store's work and are still listed under their own EXPIRED filter.
    const lookup=filters.q?.trim().replace(/^#\s*/,'').toLowerCase()??'';
    const args:unknown[]=[storeId];
    let extra=orderSearch(filters,args);
    if(!filters.status){
      if(/^(?:[a-f0-9]{8}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(lookup)){
        args.push(lookup);
        extra+=` AND (o.status<>'EXPIRED' OR right(o.id::text,length($${args.length}::text))=$${args.length})`;
      }else extra+=" AND o.status<>'EXPIRED'";
    }
    const [countRow] = await this.manager.query(`SELECT count(*)::int AS total FROM "order" o WHERE o.store_id = $1${extra}`,args);
    const offset = (page - 1) * size;
    const orders: OrderRow[] = await this.manager.query(
      `SELECT o.id, o.purchase_group_id, o.customer_user_id, o.store_id, o.address_snapshot,
              o.shipping_mode, o.shipping_delivered_at, o.return_policy_snapshot, o.status, o.payment_method, o.payment_expires_at, o.goods_vnd, o.store_discount_vnd,
              o.platform_discount_vnd, o.shipping_vnd, o.payable_vnd, o.version, o.created_at,
              ${latestClosureHistory}, p.status AS payment_status, p.refunded_vnd AS refunded_vnd, (SELECT a.provider FROM payment_attempt a WHERE a.payment_id=p.id AND a.status='SUCCEEDED' ORDER BY a.created_at DESC,a.id DESC LIMIT 1) AS paid_via,
              ${orderEvidence},
              r.status AS refund_status,
              (SELECT row_to_json(c) FROM order_cancel_request c WHERE c.order_id=o.id ORDER BY c.created_at DESC LIMIT 1) AS cancel_request
       FROM "order" o
       LEFT JOIN payment p ON p.order_id = o.id
       LEFT JOIN LATERAL (
         SELECT status FROM refund WHERE order_id = o.id ORDER BY created_at DESC,id DESC LIMIT 1
       ) r ON true
       WHERE o.store_id = $1${extra}
       ORDER BY ${filters.sort==='CREATED_ASC'?'o.created_at ASC':filters.sort==='TOTAL_ASC'?'o.payable_vnd ASC':filters.sort==='TOTAL_DESC'?'o.payable_vnd DESC':'o.created_at DESC'}, o.id ASC
       LIMIT $${args.length+1} OFFSET $${args.length+2}`,
      [...args, size, offset]
    );

    if (!orders.length) {
      return { items: [], total: countRow?.total ?? 0 };
    }

    const orderIds = orders.map(o => o.id);
    const allItems: OrderItemRow[] = await this.manager.query(
      `SELECT id, order_id, product_id, variant_id, product_snapshot,
              sku_snapshot, unit_price_vnd, quantity, line_total_vnd
       FROM order_item
       WHERE order_id = ANY($1::uuid[])
       ORDER BY id ASC`,
      [orderIds]
    );

    const itemsMap = new Map<string, OrderItemRow[]>();
    for (const item of allItems) {
      if (!itemsMap.has(item.order_id)) {
        itemsMap.set(item.order_id, []);
      }
      itemsMap.get(item.order_id)!.push(item);
    }

    return {
      items: orders.map(order => ({
        ...order,
        items: itemsMap.get(order.id) ?? [],
      })),
      total: countRow?.total ?? 0,
    };
  }

  async findStoreOrderById(
    orderId: string,
    storeId: string
  ): Promise<(OrderRow & { items: OrderItemRow[] }) | undefined> {
    const [order]: OrderRow[] = await this.manager.query(
      `SELECT o.id, o.purchase_group_id, o.customer_user_id, o.store_id, o.address_snapshot,
              o.shipping_mode, o.shipping_delivered_at, o.return_policy_snapshot, o.status, o.payment_method, o.payment_expires_at, o.goods_vnd, o.store_discount_vnd,
              o.platform_discount_vnd, o.shipping_vnd, o.payable_vnd, o.version, o.created_at,
              p.status AS payment_status, p.refunded_vnd AS refunded_vnd, (SELECT a.provider FROM payment_attempt a WHERE a.payment_id=p.id AND a.status='SUCCEEDED' ORDER BY a.created_at DESC,a.id DESC LIMIT 1) AS paid_via,
              ${orderEvidence},
              r.status AS refund_status,
              (SELECT row_to_json(c) FROM order_cancel_request c WHERE c.order_id=o.id ORDER BY c.created_at DESC LIMIT 1) AS cancel_request
       FROM "order" o
       LEFT JOIN payment p ON p.order_id = o.id
       LEFT JOIN LATERAL (
         SELECT status FROM refund WHERE order_id = o.id ORDER BY created_at DESC,id DESC LIMIT 1
       ) r ON true
       WHERE o.id = $1 AND o.store_id = $2`,
      [orderId, storeId]
    );

    if (!order) return undefined;

    const items: OrderItemRow[] = await this.manager.query(
      `SELECT id, order_id, product_id, variant_id, product_snapshot,
              sku_snapshot, unit_price_vnd, quantity, line_total_vnd
       FROM order_item
       WHERE order_id = $1
       ORDER BY id ASC`,
      [orderId]
    );

    const status_history = await this.manager.query(
      'SELECT from_status,to_status,actor_user_id,created_at,reason,cancellation_actor_kind FROM order_status_history WHERE order_id=$1 ORDER BY created_at,id', [orderId]);
    return {
      ...order,
      items,
      status_history,
      completed_at: status_history.find((event:OrderTimelineRow)=>event.to_status==='COMPLETED')?.created_at ?? null,
    };
  }

  async findPaymentByOrderId(orderId: string): Promise<PaymentRow | undefined> {
    const [row] = await this.manager.query(
      `SELECT id, order_id, method, status, payable_vnd, collectible_vnd, collected_vnd, refunded_vnd, version
       FROM payment
       WHERE order_id = $1`,
      [orderId]
    );
    return row;
  }

  async updateOrderStatusWithHistory(data: {
    order_id: string;
    from_status: string;
    to_status: string;
    expected_version: number;
    actor_user_id: string;
    reason?: string;
    cancellation_actor_kind?: 'CUSTOMER' | 'STORE';
  }): Promise<OrderRow | null> {
    const updated = await this.updateReturning(
      `UPDATE "order"
       SET status = $1, version = version + 1
       WHERE id = $2 AND version = $3
       RETURNING id, purchase_group_id, customer_user_id, store_id, address_snapshot,
                 status, payment_method, payment_expires_at, goods_vnd, store_discount_vnd,
                 platform_discount_vnd, shipping_vnd, payable_vnd, version, created_at,
                 shipping_mode, shipping_delivered_at, return_policy_snapshot`,
      [data.to_status, data.order_id, data.expected_version]
    );

    if (!updated) return null;

    await this.manager.query(
      `INSERT INTO order_status_history (
         id, order_id, from_status, to_status, actor_user_id, reason, cancellation_actor_kind, operation_id, created_at
       ) VALUES (
         gen_random_uuid(), $1, $2, $3, $4, $5, $6, gen_random_uuid(), NOW()
       )`,
      [
        data.order_id,
        data.from_status,
        data.to_status,
        data.actor_user_id,
        data.reason ?? null,
        data.cancellation_actor_kind ?? null,
      ]
    );

    return updated;
  }









  async incrementOrderVersion(orderId: string, expectedVersion: number): Promise<OrderRow | null> {
    const updated = await this.updateReturning(
      `UPDATE "order"
       SET version = version + 1
       WHERE id = $1 AND version = $2
       RETURNING id, purchase_group_id, customer_user_id, store_id, address_snapshot,
                 status, payment_method, payment_expires_at, goods_vnd, store_discount_vnd,
                 platform_discount_vnd, shipping_vnd, payable_vnd, version, created_at,
                 shipping_mode, shipping_delivered_at, return_policy_snapshot`,
      [orderId, expectedVersion]
    );
    return updated ?? null;
  }

  async ship(orderId:string):Promise<void> {
    const [created]=await this.manager.query("INSERT INTO shipment(order_id,status,shipped_at) VALUES($1,'SHIPPED',now()) ON CONFLICT(order_id) DO NOTHING RETURNING id",[orderId]);
    if(!created) throw new ApiError(409,'SHIPMENT_STATE_CONFLICT','Order đã có Shipment; cần kiểm tra lại trạng thái.');
  }

  async deliver(orderId:string):Promise<void> {
    const updated=await this.updateReturning("UPDATE shipment SET status='DELIVERED',delivered_at=now() WHERE order_id=$1 AND status='SHIPPED' RETURNING id",[orderId]);
    if(!updated) throw new ApiError(409,'SHIPMENT_STATE_CONFLICT','Shipment chưa ở trạng thái đang giao.');
  }

  async findOrderItemEligibility(orderItemId: string): Promise<OrderItemEligibilityRow | undefined> {
    const [row] = await this.manager.query(
      `SELECT oi.id AS order_item_id, oi.order_id, oi.product_id, o.customer_user_id, o.status AS order_status
       FROM order_item oi
       INNER JOIN "order" o ON o.id = oi.order_id
       WHERE oi.id = $1`,
      [orderItemId]
    );
    return row;
  }

  async lockCustomerOrderById(id:string,userId:string) {
    await this.manager.query('SELECT id FROM "order" WHERE id=$1 AND customer_user_id=$2 FOR UPDATE',[id,userId]);
    return this.findCustomerOrderById(id,userId);
  }
  async lockStoreOrderById(id:string,storeId:string) {
    await this.manager.query('SELECT id FROM "order" WHERE id=$1 AND store_id=$2 FOR UPDATE',[id,storeId]);
    return this.findStoreOrderById(id,storeId);
  }
  /** BR-42: PENDING orders the Store has not confirmed within the deadline, oldest first. */
  async findUnconfirmedPastDeadline(hours:number,limit:number):Promise<Array<{id:string;store_id:string}>> {
    return this.manager.query(`SELECT o.id,o.store_id FROM "order" o
      WHERE o.status='PENDING'
        AND coalesce((SELECT max(h.created_at) FROM order_status_history h WHERE h.order_id=o.id AND h.to_status='PENDING'),o.created_at)
            < now()-make_interval(hours=>$1)
      ORDER BY o.created_at,o.id LIMIT $2`,[hours,limit]);
  }
  /** BR-47: confirmed orders the carrier has not picked up within the handover deadline. */
  async findUnhandedPastDeadline(hours:number,limit:number):Promise<Array<{id:string;store_id:string;status:string}>> {
    return this.manager.query(`SELECT o.id,o.store_id,o.status FROM "order" o
      WHERE o.status IN ('CONFIRMED','PROCESSING')
        AND coalesce((SELECT max(h.created_at) FROM order_status_history h WHERE h.order_id=o.id AND h.to_status='CONFIRMED'),o.created_at)
            < now()-make_interval(hours=>$1)
        AND NOT EXISTS(SELECT 1 FROM shipping_shipment s WHERE s.order_id=o.id AND s.leg='OUTBOUND'
          AND s.status NOT IN ('READY_FOR_PICKUP','CANCELLED','CREATE_FAILED'))
        AND NOT EXISTS(SELECT 1 FROM order_pending_cancellation p WHERE p.order_id=o.id)
      ORDER BY o.created_at,o.id LIMIT $2`,[hours,limit]);
  }
  async lockPaymentByOrderId(id:string):Promise<PaymentRow|undefined> {
    const [row]=await this.manager.query('SELECT * FROM payment WHERE order_id=$1 FOR UPDATE',[id]);return row;
  }
  async voucherAvailable(voucher:VoucherCheckoutRow,userId:string):Promise<boolean> {
    const [c]=await this.manager.query(`WITH used AS (
      SELECT purchase_group_id,customer_user_id FROM voucher_redemption WHERE voucher_id=$1
      UNION SELECT purchase_group_id,customer_user_id FROM voucher_reservation WHERE voucher_id=$1 AND status IN ('ACTIVE','RESERVED') AND expires_at>now()
    ) SELECT COUNT(*)::int AS total,COUNT(*) FILTER(WHERE customer_user_id=$2)::int AS customer FROM used`,[voucher.id,userId]);
    return Number(c?.total ?? 0)<voucher.usage_limit && Number(c?.customer ?? 0)<voucher.per_customer_limit;
  }

  async findVoucherByCode(code: string): Promise<VoucherCheckoutRow | undefined> {
    const [row] = await this.manager.query('SELECT * FROM voucher WHERE upper(code)=upper($1)', [code.trim()]);
    return row;
  }

  async suggestionCandidates(storeIds: string[], userId: string, limit = 501): Promise<VoucherCheckoutRow[]> {
    // Same usage accounting as voucherAvailable: one purchase group consumes one use,
    // including live reservations. This read never reserves or consumes a voucher.
    return this.manager.query(`SELECT v.* FROM voucher v
      WHERE v.status='ACTIVE' AND v.starts_at<=now() AND v.ends_at>now()
        AND (v.scope='PLATFORM' OR (v.scope='STORE' AND v.store_id=ANY($1::uuid[])))
        AND EXISTS (SELECT 1 FROM (
          SELECT count(*) AS total, count(*) FILTER(WHERE customer_user_id=$2) AS customer
          FROM (SELECT purchase_group_id,customer_user_id FROM voucher_redemption WHERE voucher_id=v.id
            UNION SELECT purchase_group_id,customer_user_id FROM voucher_reservation
              WHERE voucher_id=v.id AND status IN ('ACTIVE','RESERVED') AND expires_at>now()) used
        ) counts WHERE counts.total<v.usage_limit AND counts.customer<v.per_customer_limit)
      ORDER BY v.code, v.id LIMIT $3`, [storeIds, userId, limit]);
  }
}



