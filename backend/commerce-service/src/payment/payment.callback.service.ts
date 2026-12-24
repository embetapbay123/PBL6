import {integrationAdaptersEnabled} from './integration-provider';
import {recordMoneyMovement} from './money-journal';
import { DataSource, EntityManager } from 'typeorm';
import { database } from '../../../shared/src/database';
import { ApiError } from '../../../shared/src/errors';
import { audit } from '../../../shared/src/audit';
import { fingerprint } from '../../../shared/src/idempotency';
import type { OperationInputs } from '../../../shared/src/operations.generated';
import {sepayConfiguration} from './sepay.config';

type Provider = 'SEPAY_TEST' | 'LEGACY_SANDBOX' | 'INTEGRATION';
interface Callback {
  provider: Provider; eventId:string; reference?:string; result:'SUCCESS'|'FAILED'|'CANCELLED'|'IGNORED';
  amount?:number; payloadHash:string;
}
// A provider ACK confirms durable receipt, not inventory consumption or Order success.
export class PaymentCallbackService {
  constructor(private readonly source:DataSource=database) {}
  private sepayEvent(input:OperationInputs['sepayCallback']['body']):Callback {
    const code=input.code?.trim().toUpperCase();
    const references=[...new Set((input.content.match(/(?<![A-Za-z0-9])PBL6[A-Fa-f0-9]{32}(?![A-Za-z0-9])/gi) ?? []).map(x=>x.toUpperCase()))];
    if(code && references.some(reference=>reference!==code) || references.length>1)
      throw new ApiError(422,'CALLBACK_REFERENCE_AMBIGUOUS','Callback chứa mã thanh toán mâu thuẫn.');
    const reference=code || references[0];
    return {provider:'SEPAY_TEST',eventId:String(input.id),reference,
      result:input.transferType==='out' || !reference?'IGNORED':'SUCCESS',amount:input.transferAmount,payloadHash:fingerprint(input)};
  }
  async sepay(input:OperationInputs['sepayCallback']['body'],correlation:string) {
    const {account}=sepayConfiguration();
    if(input.accountNumber!==account)
      throw new ApiError(422,'CALLBACK_ACCOUNT_MISMATCH','Tài khoản nhận không khớp.');
    const event=this.sepayEvent(input);
    try{return await this.apply(event,correlation);}
    catch(error){
      // The bank already holds this money. Keep its receipt for reconciliation, credit nothing, still answer 422.
      if(error instanceof ApiError && (error.getResponse() as {code?:string}).code==='CALLBACK_AMOUNT_MISMATCH')
        await this.source.query(`INSERT INTO payment_callback_receipt(provider,event_id,payload_hash,disposition,attempt_id,amount_vnd)
          VALUES($1,$2,$3,'AMOUNT_MISMATCH_RECONCILE_REQUIRED',NULL,$4) ON CONFLICT DO NOTHING`,[event.provider,event.eventId,event.payloadHash,event.amount]);
      throw error;
    }
  }
  reconcileRecordedTopup(input:OperationInputs['sepayCallback']['body']) {
    return this.apply(this.sepayEvent(input),'wallet-topup-reconciliation',true);
  }
  integration(input:OperationInputs['integrationPaymentCallback']['body'],correlation:string) {
    if(!integrationAdaptersEnabled()||process.env.PAYMENT_PROVIDER_MODE!=='integration')throw new ApiError(503,'TEST_PROVIDER_DISABLED','Adapter mô phỏng chưa được bật.');
    return this.apply({provider:'INTEGRATION',eventId:input.provider_event_id,reference:input.provider_reference,result:input.result,amount:input.amount_vnd,payloadHash:fingerprint(input)},correlation);
  }
  sandbox(input:OperationInputs['sandboxCallback']['body'],correlation:string) {
    // The legacy body signature is compatibility metadata, not authentication. Header HMAC is checked first.
    const {signature:_signature,...payload}=input;
    return this.apply({provider:'LEGACY_SANDBOX',eventId:input.provider_event_id,reference:input.provider_reference,
      result:input.result,payloadHash:fingerprint(payload)},correlation);
  }
  private async creditTopup(manager:EntityManager,input:Callback,intent:{id:string;user_id:string;amount_vnd:string;reference_code:string}) {
    if(input.provider!=='SEPAY_TEST'||!Number.isSafeInteger(input.amount)||BigInt(input.amount!)!==BigInt(intent.amount_vnd))
      throw new ApiError(422,'CALLBACK_AMOUNT_MISMATCH','Số tiền chuyển không khớp với yêu cầu nạp ví.');
    await manager.query("UPDATE wallet_topup_intent SET status='SUCCEEDED' WHERE id=$1",[intent.id]);
    const [wallet]=await manager.query(`INSERT INTO customer_wallet(user_id,balance_vnd) VALUES($1,$2)
      ON CONFLICT(user_id) DO UPDATE SET balance_vnd=customer_wallet.balance_vnd+excluded.balance_vnd,updated_at=now()
      RETURNING balance_vnd`,[intent.user_id,intent.amount_vnd]);
    const [credit]=await manager.query(`INSERT INTO wallet_transaction(user_id,type,amount_vnd,balance_after_vnd,reference_code,description,status)
      VALUES($1,'TOPUP',$2,$3,$4,'Nạp tiền vào ví qua VietQR SePay','COMPLETED') RETURNING id`,
      [intent.user_id,intent.amount_vnd,wallet.balance_vnd,intent.reference_code]);
    await manager.query(`INSERT INTO wallet_topup_receipt(provider,event_id,intent_id,user_id,amount_vnd,transaction_id)
      VALUES($1,$2,$3,$4,$5,$6)`,[input.provider,input.eventId,intent.id,intent.user_id,intent.amount_vnd,credit.id]);
  }
  private apply(input:Callback,correlation:string,recordedTopupOnly=false) {
    return this.source.transaction(async manager=>{
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['payment-callback:'+input.provider+':'+input.eventId]);
      const [seen]=await manager.query('SELECT * FROM payment_callback_receipt WHERE provider=$1 AND event_id=$2',[input.provider,input.eventId]);
      if(seen){
        if(seen.payload_hash!==input.payloadHash)throw new ApiError(409,'CALLBACK_EVENT_CONFLICT','Event ID đã dùng với dữ liệu khác.');
        if(input.provider==='SEPAY_TEST' && seen.disposition==='ALREADY_SUCCEEDED' && seen.attempt_id===null){
          const [intent]=await manager.query('SELECT * FROM wallet_topup_intent WHERE reference_code=$1 FOR UPDATE',[input.reference]);
          if(input.result!=='SUCCESS'||!intent||intent.status!=='SUCCEEDED'||intent.amount_vnd!==seen.amount_vnd)
            throw new ApiError(409,'WALLET_TOPUP_RECONCILIATION_REQUIRED','Chưa đối chiếu được giao dịch với yêu cầu nạp ví.');
          await this.creditTopup(manager,input,intent);
          await manager.query("UPDATE payment_callback_receipt SET disposition='WALLET_TOPUP_RECOVERED' WHERE provider=$1 AND event_id=$2",[input.provider,input.eventId]);
          return {disposition:'WALLET_TOPUP_RECOVERED',duplicate:false};
        }
        if(recordedTopupOnly && !['WALLET_TOPUP_SUCCEEDED','WALLET_TOPUP_RECOVERED'].includes(seen.disposition))
          throw new ApiError(409,'NOT_A_WALLET_TOPUP','Biên nhận này không thuộc giao dịch nạp ví cần đối soát.');
        return {disposition:seen.disposition as string,duplicate:true};
      }
      if(recordedTopupOnly)throw new ApiError(404,'CALLBACK_RECEIPT_NOT_FOUND','Không tìm thấy biên nhận ngân hàng đã xác thực.');
      let disposition='IGNORED',attemptId:string|null=null;
      if(input.result!=='IGNORED'){
        // Check if callback reference is a wallet topup
        const [walletTopup]=await manager.query('SELECT * FROM wallet_topup_intent WHERE reference_code=$1 FOR UPDATE',[input.reference]);
        if(walletTopup){
          if(input.result==='SUCCESS'){
            await this.creditTopup(manager,input,walletTopup);
            disposition='WALLET_TOPUP_SUCCEEDED';
          }
          await manager.query('INSERT INTO payment_callback_receipt(provider,event_id,payload_hash,disposition,attempt_id,amount_vnd) VALUES($1,$2,$3,$4,$5,$6)',[input.provider,input.eventId,input.payloadHash,disposition,null,input.amount ?? walletTopup.amount_vnd]);
          return {disposition,duplicate:false};
        }
        // Discover immutable IDs, then lock in the same order as Order/Payment/attempt writers.
        const [target]=await manager.query('SELECT a.id,a.payment_id,p.order_id FROM payment_attempt a JOIN payment p ON p.id=a.payment_id WHERE a.provider_reference=$1 AND a.provider=$2',[input.reference,input.provider]);
        if(!target)throw new ApiError(404,'PAYMENT_REFERENCE_NOT_FOUND','Không tìm thấy PaymentAttempt của provider.');
        const [order]=await manager.query('SELECT * FROM "order" WHERE id=$1 FOR UPDATE',[target.order_id]);
        const [payment]=await manager.query('SELECT * FROM payment WHERE id=$1 FOR UPDATE',[target.payment_id]);
        const [attempt]=await manager.query('SELECT * FROM payment_attempt WHERE id=$1 FOR UPDATE',[target.id]);
        attemptId=attempt.id;
        if(order.payment_method!=='SANDBOX' || payment.method!=='SANDBOX' || BigInt(attempt.amount_vnd)!==BigInt(payment.payable_vnd) || BigInt(payment.payable_vnd)!==BigInt(order.payable_vnd))
          throw new ApiError(409,'PAYMENT_SNAPSHOT_CONFLICT','Amount/method của Order/Payment/Attempt không khớp.');
        if(input.result==='SUCCESS'){
          if(input.amount!==undefined && BigInt(input.amount)!==BigInt(attempt.amount_vnd))
            throw new ApiError(422,'CALLBACK_AMOUNT_MISMATCH','Callback phải khớp số tiền của Attempt.');
          if(attempt.status==='SUCCEEDED'){
            if(payment.status!=='SUCCEEDED' || BigInt(payment.collected_vnd)!==BigInt(attempt.amount_vnd))
              throw new ApiError(409,'PAYMENT_RECONCILIATION_REQUIRED','Attempt thành công nhưng Payment không khớp.');
            // A different SePay transaction ID may represent a second bank transfer.
            // Keep its amount for PAY-03 reconciliation; never silently call it a replay.
            disposition=input.provider!=='LEGACY_SANDBOX'?'EXTRA_TRANSFER_RECONCILE_REQUIRED':'ALREADY_SUCCEEDED';
          }else if(['SUCCEEDED','REFUNDED'].includes(payment.status) && input.provider!=='LEGACY_SANDBOX'){
            // A bank transfer arriving after a wallet debit is a separate receipt to reconcile.
            // It must never replace the wallet funding source or trigger another stock consume.
            disposition='EXTRA_TRANSFER_RECONCILE_REQUIRED';
          }else{
            if(!['CREATED','PENDING','UNKNOWN','FAILED','CANCELLED','EXPIRED'].includes(attempt.status) || !['PENDING','FAILED','CANCELLED'].includes(payment.status) || BigInt(payment.collected_vnd)!==0n)
              throw new ApiError(409,'PAYMENT_RECONCILIATION_REQUIRED','Không ghi đè tiền đã thu hoặc trạng thái cần đối soát.');
            await manager.query("UPDATE payment_attempt SET status='SUCCEEDED' WHERE id=$1",[attempt.id]);
            await manager.query("UPDATE payment SET status='SUCCEEDED',collected_vnd=$2,version=version+1 WHERE id=$1",[payment.id,attempt.amount_vnd]);
            await recordMoneyMovement(manager,{paymentId:payment.id,orderId:order.id,storeId:order.store_id,kind:'COLLECTION',amount:attempt.amount_vnd,sourceType:'PROVIDER_CALLBACK',sourceId:input.provider+':'+input.eventId,timeSource:'SYSTEM_RECEIVED'});
            // Expiry alone does not prove inventory release. Order owner must reconcile before compensation.
            const kind=['EXPIRED','CANCELLED'].includes(order.status)?'REFUND_REQUIRED':
              order.status==='AWAITING_PAYMENT' && order.payment_expires_at && new Date(order.payment_expires_at).getTime()>Date.now()?'CONSUME_REQUIRED':'RECONCILE_REQUIRED';
            await manager.query('INSERT INTO payment_followup(attempt_id,payment_id,order_id,kind,correlation_id) VALUES($1,$2,$3,$4,$5)',[attempt.id,payment.id,order.id,kind,correlation]);
            if(kind==='CONSUME_REQUIRED')await manager.query('UPDATE order_inventory_state SET next_attempt_at=now() WHERE order_id=$1',[order.id]);
            disposition=kind;
          }
        }else if(attempt.status==='SUCCEEDED' || payment.status==='SUCCEEDED')disposition='STALE';
        else{
          // Failure of an older attempt must not fail a newer active attempt or its Payment.
          const [newer]=await manager.query("SELECT id FROM payment_attempt WHERE payment_id=$1 AND id<>$2 AND status IN ('CREATED','PENDING','UNKNOWN','SUCCEEDED')",[payment.id,attempt.id]);
          if(!['CREATED','PENDING','UNKNOWN'].includes(attempt.status))disposition='STALE';
          else{
            await manager.query('UPDATE payment_attempt SET status=$2 WHERE id=$1',[attempt.id,input.result==='FAILED'?'FAILED':'CANCELLED']);
            if(!newer && payment.status==='PENDING')await manager.query("UPDATE payment SET status='FAILED',version=version+1 WHERE id=$1",[payment.id]);
            disposition=input.result;
          }
        }
        await manager.query('INSERT INTO payment_event(attempt_id,payment_id,provider_event_id,event_type,payload_hash) VALUES($1,$2,$3,$4,$5)',[attempt.id,payment.id,input.provider+':'+input.eventId,input.result,input.payloadHash]);
        await audit(manager,'M2',order.customer_user_id,'Payment',payment.id,'CALLBACK',correlation,{status:payment.status},{disposition,provider:input.provider,attempt_id:attempt.id});
      }
      await manager.query('INSERT INTO payment_callback_receipt(provider,event_id,payload_hash,disposition,attempt_id,amount_vnd) VALUES($1,$2,$3,$4,$5,$6)',[input.provider,input.eventId,input.payloadHash,disposition,attemptId,input.amount ?? null]);
      return {disposition,duplicate:false};
    });
  }
}
