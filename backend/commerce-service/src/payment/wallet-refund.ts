import {EntityManager} from 'typeorm';
import {ApiError} from '../../../shared/src/errors';
import {audit} from '../../../shared/src/audit';
import {returnedRow} from '../../../shared/src/postgres-returning';
import {recordMoneyMovement} from './money-journal';
import {PaymentFollowupPort} from './payment.followup.port';
import {refundOrderEligible} from './refund-eligibility';

export async function usesWallet(manager:EntityManager,paymentId:string):Promise<boolean> {
  const [row]=await manager.query('SELECT payment_uses_wallet($1) AS uses_wallet',[paymentId]);return row.uses_wallet;
}
async function provenDebit(manager:EntityManager,order:any,payment:any,refund:any) {
  const [debit]=await manager.query(`SELECT t.id FROM wallet_transaction t JOIN money_movement m
    ON m.payment_id=$1 AND m.kind='COLLECTION' AND m.source_type='CUSTOMER_WALLET'
      AND m.source_id=t.reference_code AND m.amount_vnd=t.amount_vnd
    WHERE t.user_id=$2 AND t.order_id=$3 AND t.type='PAYMENT' AND t.status='COMPLETED' AND t.amount_vnd=$4`,
    [payment.id,order.customer_user_id,order.id,refund.amount_vnd]);
  return !!debit&&payment.order_id===order.id&&refund.payment_id===payment.id&&refund.order_id===order.id&&payment.method==='SANDBOX'&&payment.status==='SUCCEEDED'&&payment.refunded_vnd==='0'
    &&payment.collected_vnd===refund.amount_vnd&&payment.payable_vnd===refund.amount_vnd&&order.payable_vnd===refund.amount_vnd
    &&await refundOrderEligible(manager,order);
}
/** Caller holds Order, Payment and Refund locks; credit, journal and settlement commit together. */
export async function settleWalletRefund(manager:EntityManager,order:any,payment:any,refund:any,trace:string) {
  if(!await provenDebit(manager,order,payment,refund))throw new ApiError(409,'REFUND_RECONCILIATION_REQUIRED','Cần đối chiếu khoản thanh toán ví trước khi hoàn.');
  const wallet=returnedRow<{balance_vnd:string}>(await manager.query('UPDATE customer_wallet SET balance_vnd=balance_vnd+$2,updated_at=now() WHERE user_id=$1 RETURNING balance_vnd',[order.customer_user_id,refund.amount_vnd]));
  if(!wallet)throw new ApiError(409,'REFUND_RECONCILIATION_REQUIRED','Không tìm thấy ví đã thanh toán.');
  const [credit]=await manager.query("INSERT INTO wallet_transaction(user_id,type,amount_vnd,balance_after_vnd,reference_code,order_id,description,status) VALUES($1,'REFUND',$2,$3,$4,$5,$6,'COMPLETED') RETURNING id",[order.customer_user_id,refund.amount_vnd,wallet.balance_vnd,'WALLETREFUND'+refund.id,order.id,'Hoàn tiền đơn hàng #'+order.id.slice(0,8).toUpperCase()]);
  await manager.query("UPDATE refund SET status='SUCCEEDED' WHERE id=$1",[refund.id]);
  await manager.query("UPDATE payment SET status='REFUNDED',refunded_vnd=collected_vnd,version=version+1 WHERE id=$1",[payment.id]);
  await recordMoneyMovement(manager,{paymentId:payment.id,orderId:order.id,storeId:order.store_id,kind:'REFUND',amount:refund.amount_vnd,sourceType:'CUSTOMER_WALLET',sourceId:credit.id,timeSource:'SYSTEM_CONFIRMED'});
  if(['CANCELLED','EXPIRED'].includes(order.status)) {
    const pending=await manager.query("SELECT operation_id FROM payment_followup WHERE order_id=$1 AND status='PENDING'",[order.id]);
    for(const f of pending)await new PaymentFollowupPort(manager).complete(f.operation_id,'REFUNDED');
  }
  await audit(manager,'M2',order.customer_user_id,'Refund',refund.id,'WALLET_REFUND_SUCCEEDED',trace,{}, {status:'SUCCEEDED',amount_vnd:refund.amount_vnd});
}

/** Old queued commands keep their original provider/execution history, even after wallet settlement. */
export async function reconcileWalletJob(manager:EntityManager,order:any,payment:any,refund:any,job:any) {
  if(!job||job.wallet_funding_state==='SETTLED'||job.wallet_funding_state==='HELD')return;
  const [history]=await manager.query(`SELECT
    EXISTS(SELECT 1 FROM refund_execution e WHERE e.refund_id=$1 AND
      (e.operation_id<>$2 OR e.provider<>$3 OR e.payment_reference<>$4 OR e.amount_vnd<>$5 OR e.correlation_id<>$6))
    OR EXISTS(SELECT 1 FROM refund_recovery_request WHERE refund_id=$1)
    OR EXISTS(SELECT 1 FROM m2_audit WHERE target_type='Refund' AND target_id=$1 AND action<>'REQUEST')
    OR EXISTS(SELECT 1 FROM money_movement WHERE payment_id=$7 AND kind='REFUND')
    OR EXISTS(SELECT 1 FROM payment_event WHERE payment_id=$7 AND event_type='REFUNDED') AS uncertain`,
    [refund.id,job.execution_operation_id,job.provider,job.payment_reference,job.amount_vnd,job.correlation_id,payment.id]);
  const unsent=(job.status==='PENDING'||job.status==='FAILED'&&job.wallet_funding_state==='PENDING')
    &&job.attempts===0&&!job.lease_token&&!job.lease_until&&!job.provider_receipt
    &&refund.status==='REQUESTED'&&job.operation_id===refund.operation_id&&job.execution_operation_id===job.operation_id
    &&job.amount_vnd===refund.amount_vnd&&!history.uncertain&&await provenDebit(manager,order,payment,refund);
  if(!unsent){
    await manager.query("UPDATE refund_job SET status=CASE WHEN status='DONE' THEN status ELSE 'FAILED' END,wallet_funding_state='HELD',last_error='WALLET_SOURCE_RECONCILIATION_REQUIRED',lease_token=NULL,lease_until=NULL,updated_at=now() WHERE refund_id=$1",[refund.id]);
    if(refund.status!=='SUCCEEDED')await manager.query("UPDATE refund SET status='UNKNOWN' WHERE id=$1",[refund.id]);
    await manager.query("UPDATE refund_recovery_request SET status='BLOCKED',updated_at=now() WHERE refund_id=$1 AND status='PENDING'",[refund.id]);
    return;
  }
  await settleWalletRefund(manager,order,payment,refund,job.correlation_id);
  await manager.query("UPDATE refund_job SET status='DONE',wallet_funding_state='SETTLED',last_error=NULL,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE refund_id=$1",[refund.id]);
}
