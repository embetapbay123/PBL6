import 'reflect-metadata';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once as onceEvent} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {readdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {DataSource} from 'typeorm';
import {InventoryService} from '../../catalog-service/src/inventory/inventory.service';
import {WalletService} from '../../commerce-service/src/wallet/wallet.service';
import {PaymentService} from '../../commerce-service/src/payment/payment.service';
import {PaymentApiService} from '../../commerce-service/src/payment/payment.api.service';
import {PaymentCallbackService} from '../../commerce-service/src/payment/payment.callback.service';
import {fingerprint} from '../../shared/src/idempotency';
import {OrderInventoryRunner} from '../../commerce-service/src/order/order-inventory.runner';
import {RefundRunner,DisabledRefundProvider} from '../../commerce-service/src/payment/refund.runner';
import {registerRefundExecution} from '../../commerce-service/src/payment/refund-execution';
import {OrderService} from '../../commerce-service/src/order/order.service';

const suite=process.env.M1_DATABASE_URL&&process.env.M2_DATABASE_URL?describe:describe.skip;
suite('wallet money, payment, stock and refund reconciliation',()=>{
  let roots:DataSource[]=[],sources:DataSource[]=[],schemas:string[]=[];
  let m1:DataSource,m2:DataSource,inventory:InventoryService,wallet:WalletService,runner:OrderInventoryRunner;
  const store=randomUUID(),type=randomUUID();
  const previous={mode:process.env.PAYMENT_PROVIDER_MODE,bank:process.env.SEPAY_TEST_BANK,account:process.env.SEPAY_TEST_ACCOUNT,secret:process.env.SEPAY_WEBHOOK_SECRET,funding:process.env.WALLET_TOPUP_ENABLED};
  beforeAll(async()=>{
    for(const [id,folder] of [['M1','catalog-service'],['M2','commerce-service']]){
      const root=await new DataSource({type:'postgres',url:process.env[id+'_DATABASE_URL']}).initialize();roots.push(root);
      const schema='wallet_flow_'+randomUUID().replace(/-/g,'');schemas.push(schema);await root.query('CREATE SCHEMA '+schema);
      const db=await new DataSource({type:'postgres',url:process.env[id+'_DATABASE_URL'],extra:{options:'-csearch_path='+schema+',public',statement_timeout:10000}}).initialize();sources.push(db);
      const dir=resolve(__dirname,'../../'+folder+'/migrations');for(const file of readdirSync(dir).filter(f=>f.endsWith('.sql')).sort())await db.query(readFileSync(resolve(dir,file),'utf8'));
    }
    [m1,m2]=sources;
    const category=randomUUID();await m1.query("INSERT INTO category(id,name,slug,status) VALUES($1,'Wallet','wallet','ACTIVE')",[category]);
    await m1.query("INSERT INTO product_type(id,category_id,name,status) VALUES($1,$2,'Wallet','ACTIVE')",[type,category]);
    inventory=new InventoryService(undefined,m1);wallet=new WalletService(m2);
    runner=new OrderInventoryRunner(m2,async(op,body)=>op==='ConsumeReservation'?inventory.consume(body):op==='ReleaseReservation'?inventory.release(body):inventory.restockOrder(body));
    process.env.PAYMENT_PROVIDER_MODE='sepay_test';process.env.SEPAY_WEBHOOK_SECRET='isolated-test-secret';process.env.SEPAY_TEST_BANK='MB';process.env.SEPAY_TEST_ACCOUNT='123456789';process.env.WALLET_TOPUP_ENABLED='1';
  });
  afterAll(async()=>{
    for(const [key,value] of Object.entries({PAYMENT_PROVIDER_MODE:previous.mode,SEPAY_TEST_BANK:previous.bank,SEPAY_TEST_ACCOUNT:previous.account,SEPAY_WEBHOOK_SECRET:previous.secret,WALLET_TOPUP_ENABLED:previous.funding}))if(value===undefined)delete process.env[key];else process.env[key]=value;
    for(const source of sources)await source.destroy();
    for(let i=0;i<roots.length;i++){if(/^wallet_flow_[a-f0-9]{32}$/.test(schemas[i]))await roots[i].query('DROP SCHEMA '+schemas[i]+' CASCADE');await roots[i].destroy();}
  });
  async function fixture(){
    const order=randomUUID(),user=randomUUID(),product=randomUUID(),variant=randomUUID();
    await m1.query("INSERT INTO product(id,store_id,product_type_id,title,status,moderation_status) VALUES($1,$2,$3,'Wallet flow','ACTIVE','VISIBLE')",[product,store,type]);
    await m1.query("INSERT INTO product_variant(id,product_id,store_id,sku,price_vnd,variant_values_json,variant_signature,is_default,status) VALUES($1,$2,$3,$4,50000,'{}','default',true,'ACTIVE')",[variant,product,store,variant]);
    await m1.query('INSERT INTO inventory(variant_id,store_id,quantity) VALUES($1,$2,10)',[variant,store]);
    const expires=new Date(Date.now()+600000).toISOString();
    const held=await inventory.reserve({operation_id:randomUUID(),purchase_group_id:order,expires_at:expires,items:[{variant_id:variant,store_id:store,order_id:order,quantity:1}]});
    await m2.query(`INSERT INTO "order"(id,purchase_group_id,customer_user_id,store_id,status,payment_method,payment_expires_at,goods_vnd,store_discount_vnd,platform_discount_vnd,shipping_vnd,payable_vnd) VALUES($1,$1,$2,$3,'AWAITING_PAYMENT','SANDBOX',$4,50000,0,0,0,50000)`,[order,user,store,expires]);
    await m2.query("INSERT INTO order_item(order_id,product_id,variant_id,product_snapshot,sku_snapshot,unit_price_vnd,quantity,line_total_vnd) VALUES($1,$2,$3,'{}',$4,50000,1,50000)",[order,product,variant,'WALLET-SKU']);
    await m2.query("INSERT INTO order_inventory_state(order_id,reservation_ids,items_json,state,correlation_id) VALUES($1,$2,$3,'RESERVED','wallet-test')",[order,[held.reservations[0].id],JSON.stringify([{variant_id:variant,store_id:store,quantity:1}])]);
    const payment=await m2.transaction(m=>new PaymentService(m).createForOrder({order_id:order,method:'SANDBOX',payable_vnd:50000n,operation_id:randomUUID()}));
    await m2.query('INSERT INTO customer_wallet(user_id,balance_vnd) VALUES($1,100000)',[user]);
    return {order,user,variant,payment};
  }
  const balance=async(user:string)=>(await m2.query('SELECT balance_vnd FROM customer_wallet WHERE user_id=$1',[user]))[0].balance_vnd;
  test('refund worker reports readiness only after its first successful cycle',async()=>{
    const schema='worker_readiness_'+randomUUID().replace(/-/g,'');
    const root=roots[1];
    await root.query('CREATE SCHEMA '+schema);
    await root.query('CREATE TABLE '+schema+'.delivery_return_case ()');
    const url=new URL(process.env.M2_DATABASE_URL!);
    url.searchParams.set('options','-csearch_path='+schema+','+schemas[1]+',public');
    const worker=spawn(process.execPath,[resolve(__dirname,'../../dist/commerce-service/src/payment/refund.worker.js')],{
      env:{...process.env,M2_DATABASE_URL:url.toString(),REFUND_PROVIDER:'disabled'},windowsHide:true,
    });
    const closed=onceEvent(worker,'close');
    let logs='';
    worker.stdout.on('data',chunk=>{logs+=chunk;});
    worker.stderr.on('data',chunk=>{logs+=chunk;});
    const waitFor=async(pattern:RegExp)=>{
      const deadline=Date.now()+10000;
      while(!pattern.test(logs)&&worker.exitCode===null&&Date.now()<deadline)await delay(50);
      expect(logs).toMatch(pattern);
    };
    try {
      await waitFor(/REFUND_WORKER_FAILED[\s\S]*REFUND_WORKER_FAILED/);
      expect(logs).not.toContain('RECONCILIATION_READY');
      await root.query('DROP TABLE '+schema+'.delivery_return_case');
      await waitFor(/RECONCILIATION_READY/);
    } finally {
      worker.kill();await closed;
      await root.query('DROP SCHEMA '+schema+' CASCADE');
    }
  });
  test('concurrent/lost-response retries debit once; worker consumes real stock and seller can confirm',async()=>{
    const f=await fixture();const results=await Promise.all([wallet.payOrder(f.user,f.order,'first'),wallet.payOrder(f.user,f.order,'retry')]);expect(results[0]).toEqual(results[1]);
    expect(await balance(f.user)).toBe('50000');await runner.tick();await runner.tick();
    expect((await m2.query('SELECT state FROM order_inventory_state WHERE order_id=$1',[f.order]))[0].state).toBe('CONSUMED');
    expect((await m1.query('SELECT quantity,reserved_quantity FROM inventory WHERE variant_id=$1',[f.variant]))[0]).toEqual({quantity:9,reserved_quantity:0});
    expect(await m2.query('SELECT status,resolution FROM payment_followup WHERE order_id=$1',[f.order])).toEqual([{status:'DONE',resolution:'CONSUMED'}]);
    const order=(await m2.query('SELECT * FROM "order" WHERE id=$1',[f.order]))[0];expect(order.status).toBe('PENDING');
    const auth={user_id:randomUUID(),roles:['STORE_OWNER'],store_membership:{store_id:store,role:'OWNER',status:'ACTIVE',permissions:[]}};
    expect((await new OrderService(undefined,{source:m2}).transitionStoreOrder(f.order,{to_status:'CONFIRMED',expected_version:order.version},auth,'seller')).status).toBe('CONFIRMED');
    await wallet.payOrder(f.user,f.order,'lost-response');expect(await balance(f.user)).toBe('50000');
  });
  test('opening a bank QR before paying by wallet preserves references and refunds into the wallet once',async()=>{
    const f=await fixture(),bank=await new PaymentApiService(m2).createPaymentAttempt(f.order,{expected_order_version:0},{user_id:f.user},'qr');
    await wallet.payOrder(f.user,f.order,'wallet');
    expect((await m2.query('SELECT provider,status,provider_reference FROM payment_attempt WHERE id=$1',[bank.id]))[0]).toEqual({provider:'SEPAY_TEST',status:'PENDING',provider_reference:bank.provider_reference});
    const late=await new PaymentCallbackService(m2).sepay({id:123,accountNumber:'123456789',content:bank.provider_reference,transferAmount:50000,transferType:'in'} as any,'late-transfer');
    expect(late.disposition).toBe('EXTRA_TRANSFER_RECONCILE_REQUIRED');expect(await balance(f.user)).toBe('50000');
    await m2.query("UPDATE \"order\" SET status='CANCELLED' WHERE id=$1",[f.order]);
    await runner.tick();await runner.tick();expect(await balance(f.user)).toBe('100000');
    expect(await m2.query("SELECT type,amount_vnd FROM wallet_transaction WHERE order_id=$1 ORDER BY type",[f.order])).toEqual([{type:'PAYMENT',amount_vnd:'50000'},{type:'REFUND',amount_vnd:'50000'}]);
    expect(await m2.query('SELECT refund_id FROM refund_job WHERE refund_id IN (SELECT id FROM refund WHERE order_id=$1)',[f.order])).toHaveLength(0);
    expect((await m2.query('SELECT status,refunded_vnd FROM payment WHERE id=$1',[f.payment.id]))[0]).toEqual({status:'REFUNDED',refunded_vnd:'50000'});
  });
  test('legacy wallet collections retain a recoverable wallet source even when a bank attempt was reused',async()=>{
    const f=await fixture(),bank=await new PaymentApiService(m2).createPaymentAttempt(f.order,{expected_order_version:0},{user_id:f.user},'legacy-qr');
    await wallet.payOrder(f.user,f.order,'legacy-wallet');
    const [paid]=await m2.query("SELECT * FROM payment_attempt WHERE payment_id=$1 AND provider='WALLET'",[f.payment.id]);
    await m2.query('DELETE FROM payment_followup WHERE attempt_id=$1',[paid.id]);
    await m2.query('DELETE FROM payment_attempt WHERE id=$1',[paid.id]);
    await m2.query("UPDATE payment_attempt SET status='SUCCEEDED' WHERE id=$1",[bank.id]);
    await m2.query("UPDATE \"order\" SET status='PREPARING' WHERE id=$1",[f.order]);
    await m2.query(readFileSync(resolve(__dirname,'../../commerce-service/migrations/030_wallet_payment_source.sql'),'utf8'));
    expect((await m2.query('SELECT status FROM \"order\" WHERE id=$1',[f.order]))[0].status).toBe('RECOVERING');
    await runner.tick();
    expect((await m2.query('SELECT state FROM order_inventory_state WHERE order_id=$1',[f.order]))[0].state).toBe('CONSUMED');
    await m2.query("UPDATE \"order\" SET status='CANCELLED' WHERE id=$1",[f.order]);
    await runner.tick();expect(await balance(f.user)).toBe('100000');
    expect(await m2.query('SELECT refund_id FROM refund_job WHERE refund_id IN (SELECT id FROM refund WHERE order_id=$1)',[f.order])).toHaveLength(0);
  });
  async function queuedWalletRefund(provider='SEPAY_TEST'){
    const f=await fixture();await wallet.payOrder(f.user,f.order,'legacy-pay');
    await m2.query("UPDATE \"order\" SET status='CANCELLED' WHERE id=$1",[f.order]);
    const operation=randomUUID();
    const [refund]=await m2.query("INSERT INTO refund(payment_id,order_id,amount_vnd,status,operation_id) VALUES($1,$2,50000,'REQUESTED',$3) RETURNING *",[f.payment.id,f.order,operation]);
    const [job]=await m2.query("INSERT INTO refund_job(refund_id,operation_id,provider,payment_reference,amount_vnd,correlation_id) VALUES($1,$2,$3,$4,50000,'upgrade-test') RETURNING *",[refund.id,operation,provider,'LEGACY-'+f.order]);
    await m2.transaction(m=>registerRefundExecution(m,job));
    return {...f,refund,job};
  }
  const migrateWalletJobs=()=>m2.query(readFileSync(resolve(__dirname,'../../commerce-service/migrations/031_wallet_refund_reconciliation.sql'),'utf8'));
  test('an unsent legacy bank job settles into the wallet once and preserves execution identity',async()=>{
    const f=await queuedWalletRefund(),history=await m2.query('SELECT * FROM refund_execution WHERE refund_id=$1',[f.refund.id]);
    await migrateWalletJobs();expect((await m2.query('SELECT status,wallet_funding_state FROM refund_job WHERE refund_id=$1',[f.refund.id]))[0]).toEqual({status:'FAILED',wallet_funding_state:'PENDING'});
    const send=jest.fn(),lookup=jest.fn(),worker=new RefundRunner(m2,{enabled:true,name:'SEPAY_TEST',refund:send,lookup});
    await Promise.all([worker.tick(),worker.tick()]);await worker.tick();
    expect(await balance(f.user)).toBe('100000');expect(send).not.toHaveBeenCalled();expect(lookup).not.toHaveBeenCalled();
    expect(await m2.query('SELECT * FROM refund_execution WHERE refund_id=$1',[f.refund.id])).toEqual(history);
    expect((await m2.query('SELECT status,wallet_funding_state,provider FROM refund_job WHERE refund_id=$1',[f.refund.id]))[0]).toEqual({status:'DONE',wallet_funding_state:'SETTLED',provider:'SEPAY_TEST'});
    expect(await m2.query("SELECT id FROM wallet_transaction WHERE order_id=$1 AND type='REFUND'",[f.order])).toHaveLength(1);
  });
  test.each(['LEASED','RECONCILE','AUDIT','EXECUTION','RECEIPT'])('legacy %s evidence is held without sending or crediting',async evidence=>{
    const f=await queuedWalletRefund();
    if(evidence==='LEASED')await m2.query("UPDATE refund_job SET status='LEASED',attempts=1,lease_token=$2,lease_until=now()+interval '5 minutes' WHERE refund_id=$1",[f.refund.id,randomUUID()]);
    if(evidence==='RECONCILE')await m2.query("UPDATE refund_job SET status='RECONCILE',attempts=1 WHERE refund_id=$1",[f.refund.id]);
    if(evidence==='AUDIT')await m2.query("INSERT INTO m2_audit(id,actor_user_id,target_type,target_id,action,request_id,before_json,after_json,created_at) VALUES($1,$2,'Refund',$3,'COMMAND_STARTED','legacy-audit','{}','{}',now())",[randomUUID(),f.user,f.refund.id]);
    if(evidence==='EXECUTION')await m2.transaction(m=>registerRefundExecution(m,{...f.job,execution_operation_id:randomUUID()}));
    if(evidence==='RECEIPT')await m2.query("UPDATE refund_job SET provider_receipt='bank-receipt' WHERE refund_id=$1",[f.refund.id]);
    await migrateWalletJobs();const send=jest.fn(),lookup=jest.fn();await new RefundRunner(m2,{enabled:true,name:'SEPAY_TEST',refund:send,lookup}).tick();
    expect(await balance(f.user)).toBe('50000');expect(send).not.toHaveBeenCalled();expect(lookup).not.toHaveBeenCalled();
    expect((await m2.query('SELECT status,wallet_funding_state FROM refund_job WHERE refund_id=$1',[f.refund.id]))[0]).toEqual({status:'FAILED',wallet_funding_state:'HELD'});
    expect((await m2.query('SELECT status FROM refund WHERE id=$1',[f.refund.id]))[0].status).toBe('UNKNOWN');
  });
  test('an old writer wallet job is recovered with the external provider disabled after migration',async()=>{
    const f=await queuedWalletRefund('WALLET');await new RefundRunner(m2,new DisabledRefundProvider()).tick();expect(await balance(f.user)).toBe('100000');
  });
  test('the provider claim gate catches a legacy wallet job queued after the reconciliation sweep',async()=>{
    const f=await queuedWalletRefund(),send=jest.fn(),lookup=jest.fn(),worker=new RefundRunner(m2,{enabled:true,name:'SEPAY_TEST',refund:send,lookup});
    jest.spyOn(worker,'reconcileWalletRefunds').mockResolvedValueOnce(undefined);
    await worker.tick();expect(await balance(f.user)).toBe('100000');expect(send).not.toHaveBeenCalled();expect(lookup).not.toHaveBeenCalled();
  });
  test('an already completed external refund is retained for review without a second wallet credit',async()=>{
    const f=await queuedWalletRefund();
    await m2.query("UPDATE refund SET status='SUCCEEDED' WHERE id=$1",[f.refund.id]);
    await m2.query("UPDATE payment SET status='REFUNDED',refunded_vnd=50000 WHERE id=$1",[f.payment.id]);
    await m2.query("UPDATE refund_job SET status='DONE',provider_receipt='completed-bank-refund',attempts=1 WHERE refund_id=$1",[f.refund.id]);
    await migrateWalletJobs();await new RefundRunner(m2,new DisabledRefundProvider()).tick();
    expect(await balance(f.user)).toBe('50000');expect((await m2.query('SELECT status FROM refund WHERE id=$1',[f.refund.id]))[0].status).toBe('SUCCEEDED');
    expect((await m2.query('SELECT status,wallet_funding_state,provider_receipt FROM refund_job WHERE refund_id=$1',[f.refund.id]))[0]).toEqual({status:'DONE',wallet_funding_state:'HELD',provider_receipt:'completed-bank-refund'});
  });
  test('top-up and bank links stay closed unless WALLET_TOPUP_ENABLED=1',async()=>{
    const user=randomUUID();delete process.env.WALLET_TOPUP_ENABLED;
    try{
      await expect(wallet.createTopupQr(user,10000)).rejects.toMatchObject({status:503,response:{code:'WALLET_TOPUP_UNAVAILABLE'}});
      await expect(wallet.addBankLink(user,{bank_code:'MB',account_number:'123456789',account_holder:'NGUYEN VAN A'})).rejects.toMatchObject({status:503,response:{code:'WALLET_TOPUP_UNAVAILABLE'}});
      expect(await m2.query('SELECT id FROM wallet_topup_intent WHERE user_id=$1',[user])).toHaveLength(0);
      expect(await m2.query('SELECT id FROM wallet_bank_link WHERE user_id=$1',[user])).toHaveLength(0);
    }finally{process.env.WALLET_TOPUP_ENABLED='1';}
  });
  test('QR issuance rejects a missing webhook key before storing any intent',async()=>{
    const user=randomUUID(),secret=process.env.SEPAY_WEBHOOK_SECRET;delete process.env.SEPAY_WEBHOOK_SECRET;
    try{await expect(wallet.createTopupQr(user,10000)).rejects.toMatchObject({status:503});expect(await m2.query('SELECT id FROM wallet_topup_intent WHERE user_id=$1',[user])).toHaveLength(0);}
    finally{process.env.SEPAY_WEBHOOK_SECRET=secret;}
  });
  test('distinct bank transfers reusing a QR credit twice and callback retries cannot credit again',async()=>{
    const f=await fixture(),qr=await wallet.createTopupQr(f.user,10000),callbacks=new PaymentCallbackService(m2);
    const body={accountNumber:'123456789',content:qr.reference_code,transferAmount:10000,transferType:'in'} as const;
    const a={...body,id:42001},b={...body,id:42002};
    const first=await Promise.all([callbacks.sepay(a as any,'bank-a'),callbacks.sepay(b as any,'bank-b')]);expect(first.every(x=>x.disposition==='WALLET_TOPUP_SUCCEEDED'&&!x.duplicate)).toBe(true);
    expect((await callbacks.sepay(a as any,'replay-a')).duplicate).toBe(true);expect((await callbacks.sepay(b as any,'replay-b')).duplicate).toBe(true);expect(await balance(f.user)).toBe('120000');
    expect(await m2.query('SELECT event_id,user_id,amount_vnd FROM wallet_topup_receipt WHERE intent_id=(SELECT id FROM wallet_topup_intent WHERE reference_code=$1) ORDER BY event_id',[qr.reference_code])).toEqual([{event_id:'42001',user_id:f.user,amount_vnd:'10000'},{event_id:'42002',user_id:f.user,amount_vnd:'10000'}]);
    expect(await m2.query("SELECT id FROM wallet_transaction WHERE user_id=$1 AND type='TOPUP'",[f.user])).toHaveLength(2);
  });
  test('a top-up transfer with another amount credits nothing but keeps its receipt',async()=>{
    const f=await fixture(),qr=await wallet.createTopupQr(f.user,10000),before=await balance(f.user),callbacks=new PaymentCallbackService(m2);
    const body={id:42050,accountNumber:'123456789',content:qr.reference_code,transferAmount:9000,transferType:'in'} as any;
    await expect(callbacks.sepay(body,'short')).rejects.toMatchObject({status:422});expect(await balance(f.user)).toBe(before);
    expect(await m2.query("SELECT disposition,amount_vnd FROM payment_callback_receipt WHERE provider='SEPAY_TEST' AND event_id='42050'")).toEqual([{disposition:'AMOUNT_MISMATCH_RECONCILE_REQUIRED',amount_vnd:'9000'}]);
    expect(await callbacks.sepay(body,'retry')).toEqual({disposition:'AMOUNT_MISMATCH_RECONCILE_REQUIRED',duplicate:true});expect(await balance(f.user)).toBe(before);
  });
  test('an old missed transfer requires its exact recorded payload and credits once across operator and webhook retries',async()=>{
    const f=await fixture(), other=await fixture(), callbacks=new PaymentCallbackService(m2);
    const qr=await wallet.createTopupQr(f.user,10000), otherQr=await wallet.createTopupQr(other.user,10000);
    const first={id:42100,accountNumber:'123456789',content:qr.reference_code,transferAmount:10000,transferType:'in' as const,
      gateway:'MB',transactionDate:'2026-12-02 09:30:00',subAccount:null,code:qr.reference_code,description:'test',accumulated:10000,referenceCode:'TX-42100'};
    const missed={...first,id:42101,referenceCode:'TX-42101'};
    await callbacks.sepay(first,'first');
    await m2.query(`INSERT INTO payment_callback_receipt(provider,event_id,payload_hash,disposition,amount_vnd)
      VALUES('SEPAY_TEST',$1,$2,'ALREADY_SUCCEEDED',10000)`,[String(missed.id),fingerprint(missed)]);
    const pending=()=>m2.query('SELECT event_id FROM pending_wallet_topup_reconciliation WHERE event_id=$1',[String(missed.id)]);
    expect(await pending()).toHaveLength(1);
    await expect(callbacks.reconcileRecordedTopup({...missed,id:42102})).rejects.toMatchObject({status:404});
    await expect(callbacks.reconcileRecordedTopup({...missed,content:otherQr.reference_code,code:otherQr.reference_code})).rejects.toMatchObject({status:409});
    expect(await balance(f.user)).toBe('110000');expect(await balance(other.user)).toBe('100000');
    const results=await Promise.all([callbacks.reconcileRecordedTopup(missed),callbacks.sepay(missed,'bank-retry')]);
    expect(results.map(r=>r.duplicate).sort()).toEqual([false,true]);
    expect(results.every(r=>r.disposition==='WALLET_TOPUP_RECOVERED')).toBe(true);
    expect((await callbacks.reconcileRecordedTopup(missed)).duplicate).toBe(true);
    expect(await pending()).toHaveLength(0);expect(await balance(f.user)).toBe('120000');
    expect(await m2.query("SELECT transaction_id FROM wallet_topup_receipt WHERE provider='SEPAY_TEST' AND event_id='42101'")).toHaveLength(1);
  });
  test.each(['CANCELLED','EXPIRED','PENDING','COMPLETED'])('rejects late wallet payment for %s orders without debiting',async(status)=>{
    const f=await fixture();await m2.query('UPDATE "order" SET status=$2 WHERE id=$1',[f.order,status]);
    await expect(wallet.payOrder(f.user,f.order,'late')).rejects.toMatchObject({status:409});expect(await balance(f.user)).toBe('100000');
  });
  test('expired, COD, cancelled payment and unknown bank attempt cannot charge a wallet',async()=>{
    for(const kind of ['expiry','cod','cancelled-payment','unknown']){
      const f=await fixture();
      if(kind==='expiry')await m2.query("UPDATE \"order\" SET payment_expires_at=now()-interval '1 second' WHERE id=$1",[f.order]);
      if(kind==='cod')await m2.query("UPDATE \"order\" SET payment_method='COD' WHERE id=$1",[f.order]);
      if(kind==='cancelled-payment')await m2.query("UPDATE payment SET status='CANCELLED' WHERE id=$1",[f.payment.id]);
      if(kind==='unknown')await m2.query("INSERT INTO payment_attempt(payment_id,provider_reference,status,amount_vnd) VALUES($1,$2,'UNKNOWN',50000)",[f.payment.id,randomUUID()]);
      await expect(wallet.payOrder(f.user,f.order,'invalid')).rejects.toMatchObject({status:409});expect(await balance(f.user)).toBe('100000');
    }
  });
  test('cancellation holding the order lock wins before a waiting wallet debit',async()=>{
    const f=await fixture(),lock=m2.createQueryRunner();await lock.connect();await lock.startTransaction();
    try{await lock.query('SELECT id FROM "order" WHERE id=$1 FOR UPDATE',[f.order]);const paying=wallet.payOrder(f.user,f.order,'race');const rejected=expect(paying).rejects.toMatchObject({status:409});
      await lock.query("UPDATE \"order\" SET status='CANCELLED' WHERE id=$1",[f.order]);await lock.commitTransaction();await rejected;expect(await balance(f.user)).toBe('100000');
    }finally{if(lock.isTransactionActive)await lock.rollbackTransaction();await lock.release();}
  });
  test('disabled payouts and unconfigured QR cannot produce money changes or transfer instructions',async()=>{
    const f=await fixture();await expect(wallet.withdraw(f.user,{amount_vnd:10000})).rejects.toMatchObject({status:503});expect(await balance(f.user)).toBe('100000');
    process.env.PAYMENT_PROVIDER_MODE='disabled';
    try{await expect(wallet.createTopupQr(f.user,10000)).rejects.toMatchObject({status:503});expect(await m2.query('SELECT id FROM wallet_topup_intent WHERE user_id=$1',[f.user])).toHaveLength(0);}
    finally{process.env.PAYMENT_PROVIDER_MODE='sepay_test';process.env.SEPAY_WEBHOOK_SECRET='isolated-test-secret';}
  });
});
