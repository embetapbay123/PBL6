import { moneyNumber } from '../../../shared/src/money';
import { walletRefundsEnabled } from '../payment/wallet-credit';

/** Shared evidence for customer, seller and admin order views. Never infer a wallet credit from the payment method. */
export const orderEvidence = `
  p.collected_vnd AS collected_vnd,
  (SELECT sum(e.amount_vnd) FROM shipping_shipment s
    JOIN shipping_cod_evidence e ON e.shipment_id=s.id
    WHERE s.order_id=o.id AND e.source='DELIVERY_API_EXCEPTION'
      AND e.amount_vnd>0) AS carrier_cod_exception_vnd,
  EXISTS(SELECT 1 FROM delivery_return_case c WHERE c.order_id=o.id) AS has_delivery_return,
  EXISTS(SELECT 1 FROM order_return_request r WHERE r.order_id=o.id) AS has_return_request,
  EXISTS(SELECT 1 FROM delivery_return_case c JOIN shipping_shipment s ON s.order_id=c.order_id
    WHERE c.order_id=o.id AND c.status='OPEN' AND s.leg='OUTBOUND' AND s.status='RETURNED') AS awaiting_return_inspection,
  EXISTS(SELECT 1 FROM wallet_transaction w WHERE w.user_id=o.customer_user_id AND w.order_id=o.id
    AND w.type='REFUND' AND w.status='COMPLETED' AND w.amount_vnd=p.refunded_vnd AND w.amount_vnd>0) AS refund_to_wallet`;
export interface OrderEvidence {
  collected_vnd?: string | null;
  carrier_cod_exception_vnd?: string | null;
  paid_via?: string | null;
  has_delivery_return?: boolean;
  has_return_request?: boolean;
  awaiting_return_inspection?: boolean;
  refund_to_wallet?: boolean;
}
export function publicEvidence(row: OrderEvidence) {
  const destination = walletRefundsEnabled() || row.paid_via === 'WALLET' ? 'WALLET' as const : 'PROVIDER' as const;
  return {
    // Carrier evidence is not a posted payment or a refund instruction.
    ...(row.carrier_cod_exception_vnd != null
      ? { carrier_cod_exception_vnd: moneyNumber(row.carrier_cod_exception_vnd) }
      : {}),
    ...(row.collected_vnd != null ? { collected_vnd: moneyNumber(row.collected_vnd) } : {}),
    ...(Number(row.collected_vnd) > 0 ? { cancellation_refund_destination: destination } : {}),
    ...(row.has_delivery_return != null ? { has_delivery_return: row.has_delivery_return } : {}),
    ...(row.has_return_request != null ? { has_return_request: row.has_return_request } : {}),
    ...(row.awaiting_return_inspection ? { awaiting_return_inspection: true } : {}),
    ...(row.refund_to_wallet ? { refund_to_wallet: true } : {}),
  };
}
