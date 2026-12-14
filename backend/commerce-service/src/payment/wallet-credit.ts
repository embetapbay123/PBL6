import {EntityManager} from 'typeorm';
import {ApiError} from '../../../shared/src/errors';
import {audit} from '../../../shared/src/audit';
import {returnedRow} from '../../../shared/src/postgres-returning';
import {recordMoneyMovement} from './money-journal';
import {PaymentFollowupPort} from './payment.followup.port';

/**
 * Demo money never leaves the platform (BR-15): every refund of a SePay or COD
 * payment is credited to the customer's PBL6 wallet instead of a bank provider.
 * Set REFUND_DESTINATION=provider to keep the old provider queue.
 */
export function walletRefundsEnabled(env:NodeJS.ProcessEnv=process.env):boolean {
  return (env.REFUND_DESTINATION??'wallet')==='wallet';
}

/** Refund amount for a return: a change-of-mind return keeps the original delivery fee (BR-46). */
export function returnRefundAmount(order:{payable_vnd:string|bigint;shipping_vnd:string|bigint},faultParty:string|null|undefined):bigint {
  const payable=BigInt(order.payable_vnd),shipping=BigInt(order.shipping_vnd);
  return faultParty==='CUSTOMER'&&payable>shipping?payable-shipping:payable;
}

/**
 * Caller holds the Order, Payment and Refund locks. Credit, journal and settlement commit together,
 * and the unique REFUND row per order in wallet_transaction stops a second credit.
 */
export async function creditRefundToWallet(manager:EntityManager,input:{order:any;payment:any;refund:any;trace:string;label:string}) {
  const {order,payment,refund}=input,amount=BigInt(refund.amount_vnd);
  if(amount<=0n||amount>BigInt(payment.collected_vnd)||BigInt(payment.refunded_vnd)!==0n||payment.status!=='SUCCEEDED')
    throw new ApiError(409,'REFUND_RECONCILIATION_REQUIRED','Khoản thanh toán chưa đủ điều kiện hoàn vào ví.');
  const wallet=returnedRow<{balance_vnd:string}>(await manager.query(
    `INSERT INTO customer_wallet(user_id,balance_vnd) VALUES($1,$2)
     ON CONFLICT(user_id) DO UPDATE SET balance_vnd=customer_wallet.balance_vnd+EXCLUDED.balance_vnd,updated_at=now()
     RETURNING balance_vnd`,[order.customer_user_id,amount.toString()]));
  if(!wallet)throw new ApiError(409,'REFUND_RECONCILIATION_REQUIRED','Không cộng được ví của khách.');
  const [credit]=await manager.query(
    `INSERT INTO wallet_transaction(user_id,type,amount_vnd,balance_after_vnd,reference_code,order_id,description,status)
     VALUES($1,'REFUND',$2,$3,$4,$5,$6,'COMPLETED') RETURNING id`,
    [order.customer_user_id,amount.toString(),wallet.balance_vnd,'REFUND-'+refund.id,order.id,input.label]);
  await manager.query("UPDATE refund SET status='SUCCEEDED' WHERE id=$1",[refund.id]);
  await manager.query("UPDATE payment SET status='REFUNDED',refunded_vnd=$2,version=version+1 WHERE id=$1",[payment.id,amount.toString()]);
  await manager.query("UPDATE refund_job SET status='DONE',lease_token=NULL,lease_until=NULL,last_error=NULL,provider_receipt=coalesce(provider_receipt,$2),updated_at=now() WHERE refund_id=$1",[refund.id,'WALLET-'+credit.id]);
  await recordMoneyMovement(manager,{paymentId:payment.id,orderId:order.id,storeId:order.store_id,kind:'REFUND',amount:amount.toString(),sourceType:'WALLET_CREDIT',sourceId:credit.id,timeSource:'SYSTEM_CONFIRMED'});
  const pending=await manager.query("SELECT operation_id FROM payment_followup WHERE payment_id=$1 AND kind='REFUND_REQUIRED' AND status='PENDING'",[payment.id]);
  for(const row of pending)await new PaymentFollowupPort(manager).complete(row.operation_id,'REFUNDED');
  await audit(manager,'M2',order.customer_user_id,'Refund',refund.id,'WALLET_CREDIT_SUCCEEDED',input.trace,{status:refund.status},{status:'SUCCEEDED',amount_vnd:amount.toString(),wallet_transaction_id:credit.id});
  return {...refund,status:'SUCCEEDED'};
}

/**
 * D-85: a return of only some lines refunds that share of the goods, after discounts,
 * and never the delivery fee. Covering every line in full keeps the whole-order amounts.
 */
export function partialReturnBase(
  order:{payable_vnd:string|bigint|number;shipping_vnd:string|bigint|number;goods_vnd:string|bigint|number},
  requested:boolean,
  returnedItems:{quantity:number;unit_price_vnd:string|bigint|number}[],
):{payable_vnd:bigint;shipping_vnd:bigint} {
  const payable=BigInt(order.payable_vnd),shipping=BigInt(order.shipping_vnd),goods=BigInt(order.goods_vnd);
  if(!requested||goods<=0n)return {payable_vnd:payable,shipping_vnd:shipping};
  const returned=returnedItems.reduce((sum,item)=>sum+BigInt(item.unit_price_vnd)*BigInt(item.quantity),0n);
  if(returned>=goods)return {payable_vnd:payable,shipping_vnd:shipping};
  const base=payable>shipping?payable-shipping:0n;
  return {payable_vnd:base*returned/goods,shipping_vnd:0n};
}
