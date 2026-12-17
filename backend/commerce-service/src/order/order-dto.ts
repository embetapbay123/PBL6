import { publicEvidence } from './order-evidence';
import { orderTimelineEvent } from './order-timeline';
import { readReturnPolicy } from '../returns/return-policy';
import { moneyNumber } from '../../../shared/src/money';
import type { OrderRow, OrderItemRow } from './order.repository';
import type { OperationOutputs } from '../../../shared/src/operations.generated';

/** Maps a stored Order (with items) to the public Order DTO. */
export function toOrderDto(order: OrderRow & { items: OrderItemRow[] }): OperationOutputs['getOwnOrder'] {
  return {
    id: order.id,
    ...publicEvidence(order),
    ...(order.purchase_group_size ? { purchase_group_size: order.purchase_group_size } : {}),
    shipping_mode: order.shipping_mode ?? 'LEGACY_MANUAL',
    ...(order.shipping_delivered_at
      ? { shipping_delivered_at: new Date(order.shipping_delivered_at).toISOString() }
      : {}),
    ...(order.created_at ? { created_at: new Date(order.created_at).toISOString() } : {}),
    ...(order.status_history
      ? { timeline: order.status_history.map(event => orderTimelineEvent(event, order.customer_user_id)) }
      : {}),
    purchase_group_id: order.purchase_group_id,
    store_id: order.store_id,
    status: order.status as any,
    version: order.version,
    payment_method: order.payment_method as any,
    payment_status: order.payment_status ?? undefined,
    refund_status: order.refund_status ?? undefined,
    ...(Number(order.refunded_vnd ?? 0) > 0 ? { refunded_vnd: Number(order.refunded_vnd) } : {}),
    ...(paidVia(order.paid_via) ? { paid_via: paidVia(order.paid_via)! } : {}),
    payment_expires_at: order.payment_expires_at ? new Date(order.payment_expires_at).toISOString() : undefined,
    ...(readReturnPolicy(order.return_policy_snapshot)
      ? { return_policy_snapshot: readReturnPolicy(order.return_policy_snapshot)! }
      : {}),
    ...(order.completed_at ? { completed_at: new Date(order.completed_at).toISOString() } : {}),
    ...(order.address_snapshot ? { address_snapshot: order.address_snapshot } : {}),
    ...(order.cancel_request
      ? {
          cancel_request: {
            status: order.cancel_request.status as 'REQUESTED' | 'CANCELLING' | 'ACCEPTED' | 'REJECTED',
            reason: order.cancel_request.reason,
            requested_at: new Date(order.cancel_request.created_at).toISOString(),
            respond_by: new Date(order.cancel_request.respond_by).toISOString(),
            ...(order.cancel_request.decision_note ? { decision_note: order.cancel_request.decision_note } : {}),
            ...(order.cancel_request.decided_at
              ? { decided_at: new Date(order.cancel_request.decided_at).toISOString() }
              : {}),
          },
        }
      : {}),
    amounts: {
      goods_vnd: moneyNumber(order.goods_vnd),
      store_discount_vnd: moneyNumber(order.store_discount_vnd),
      platform_discount_vnd: moneyNumber(order.platform_discount_vnd),
      shipping_vnd: moneyNumber(order.shipping_vnd),
      payable_vnd: moneyNumber(order.payable_vnd),
    },
    items: order.items.map(it => ({
      id: it.id,
      order_id: it.order_id,
      product_id: it.product_id,
      variant_id: it.variant_id,
      product_snapshot: it.product_snapshot,
      sku_snapshot: it.sku_snapshot,
      unit_price_vnd: moneyNumber(it.unit_price_vnd),
      quantity: it.quantity,
      line_total_vnd: moneyNumber(it.line_total_vnd),
    })),
  };
}

/** D-252: the channel that actually collected the money, separate from the method chosen at checkout. */
export function paidVia(provider?: string | null): 'WALLET' | 'BANK_TRANSFER' | undefined {
  if (provider === 'WALLET') return 'WALLET';
  if (provider && ['SEPAY_TEST', 'LEGACY_SANDBOX', 'INTEGRATION'].includes(provider)) return 'BANK_TRANSFER';
  return undefined;
}
