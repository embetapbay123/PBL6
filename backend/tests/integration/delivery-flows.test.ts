import {ReportService} from '../../commerce-service/src/report/report.service';
import {StockCommitmentsService} from '../../commerce-service/src/order/stock-commitments.service';
import {OrderService} from '../../commerce-service/src/order/order.service';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {DataSource} from 'typeorm';
import {startDeliveryServer} from '../../delivery-service/src/server';
import {PlatformDeliveryService} from '../../commerce-service/src/shipping/platform-delivery.service';
import {ShippingService} from '../../commerce-service/src/shipping/shipping.service';
import {DeliverySync} from '../../commerce-service/src/shipping/delivery-sync';
import {DeliveryApi} from '../../commerce-service/src/shipping/delivery-api';
import {PaymentService} from '../../commerce-service/src/payment/payment.service';
import {DeliveryReturnService} from '../../commerce-service/src/returns/delivery-return.service';
import {ReturnsService} from '../../commerce-service/src/returns/returns.service';
import {ApiError} from '../../shared/src/errors';

const url=process.env.SHIPPING_TEST_DATABASE_URL;
(url?describe:describe.skip)('Delivery recovery and reverse logistics over the merchant API',()=>{
  const saved={...process.env},schema='delivery_flows_'+randomUUID().replace(/-/g,''),merchantSchema=schema+'_merchant';
  const store=randomUUID(),customer=randomUUID(),pickup=randomUUID();
  const admin={user_id:randomUUID(),roles:['ADMIN'],role_permissions:['platform.admin']};
  const owner={user_id:randomUUID(),store_membership:{store_id:store,role:'OWNER',status:'ACTIVE',permissions:[]}};
  const buyer={user_id:customer};
  const address={recipient_name:'Khách thử',phone:'0900000000',line1:'123 Địa chỉ khách',ward:'Hải Châu',city:'Đà Nẵng'};
  const warehouse={...address,recipient_name:'Kho nhận trả',line1:'456 Địa chỉ kho'};
  let root:DataSource,db:DataSource,api:DeliveryApi,worker:DeliverySync,shipping:ShippingService,platform:PlatformDeliveryService;
  let app:Awaited<ReturnType<typeof startDeliveryServer>>|undefined,base:string,cookie:string;
  // Deliberately reject callbacks: these cases must recover through the carrier lookup API.
  const callback=createServer((_req,res)=>res.writeHead(503).end('{}'));

  beforeAll(async()=>{
    if(new URL(url!).pathname!=='/shipping_test')throw new Error('Dedicated test database required');
    root=await new DataSource({type:'postgres',url}).initialize();
    await root.query('CREATE SCHEMA '+schema);await root.query('CREATE SCHEMA '+merchantSchema);
    db=await new DataSource({type:'postgres',url,extra:{options:'-csearch_path='+merchantSchema+',public'}}).initialize();
    const folder=resolve(__dirname,'../../commerce-service/migrations');
    for(const file of readdirSync(folder).filter(f=>f.endsWith('.sql')).sort())await db.query(readFileSync(resolve(folder,file),'utf8'));
    callback.listen(0,'127.0.0.1');await once(callback,'listening');
    const providerDb=new URL(url!);providerDb.searchParams.set('options','-csearch_path='+schema+',public');
    Object.assign(process.env,{DELIVERY_DATABASE_URL:providerDb.toString(),DELIVERY_API_KEY:'test-flows-merchant-key-at-least-24',DELIVERY_OPERATOR_PASSWORD:'operator-test-password',DELIVERY_SESSION_KEY:'test-flows-session-key-at-least-24',DELIVERY_WEBHOOK_SECRET:'test-flows-webhook-key-at-least-24',DELIVERY_WEBHOOK_URL:'http://127.0.0.1:'+(callback.address() as any).port,PORT:'0',DELIVERY_PUBLIC_PATH:'/',DELIVERY_COOKIE_SECURE:'0'});
    app=await startDeliveryServer();if(!app.server.listening)await once(app.server,'listening');
    base='http://127.0.0.1:'+(app.server.address() as any).port;process.env.DELIVERY_API_URL=base;
    api=new DeliveryApi();worker=new DeliverySync(db,api);shipping=new ShippingService(db);platform=new PlatformDeliveryService(db);
    await platform.savePickup({id:pickup,store_id:store,name:'Kho thử',address:warehouse,enabled:true,expected_version:0},admin,'test');
    const login=await fetch(base+'/ops/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:process.env.DELIVERY_OPERATOR_PASSWORD})});
    expect(login.status).toBe(200);cookie=login.headers.get('set-cookie')!.split(';')[0];
  });
  afterAll(async()=>{
    jest.restoreAllMocks();
    if(app)await app.close();
    callback.closeAllConnections();if(callback.listening)await new Promise<void>(done=>callback.close(()=>done()));
    if(db?.isInitialized)await db.destroy();
    if(root?.isInitialized){await root.query('DROP SCHEMA IF EXISTS '+merchantSchema+' CASCADE');await root.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await root.destroy();}
    for(const key of Object.keys(process.env))if(!(key in saved))delete process.env[key];Object.assign(process.env,saved);
  });

  async function orderFixture(){
    const id=randomUUID();
    await db.query(`INSERT INTO "order"(id,purchase_group_id,customer_user_id,store_id,address_snapshot,status,payment_method,goods_vnd,store_discount_vnd,platform_discount_vnd,shipping_vnd,payable_vnd)
      VALUES($1,$1,$2,$3,$4,'PREPARING','COD',100000,0,0,20000,120000)`,[id,customer,store,address]);
    const [item]=await db.query(`INSERT INTO order_item(order_id,product_id,variant_id,product_snapshot,sku_snapshot,unit_price_vnd,quantity,line_total_vnd) VALUES($1,$2,$3,'{"title":"Test item"}','TEST',100000,1,100000) RETURNING *`,[id,randomUUID(),randomUUID()]);
    await db.transaction(m=>new PaymentService(m).createForOrder({order_id:id,method:'COD',payable_vnd:120000n,operation_id:randomUUID()}));
    await db.query('UPDATE "order" SET status=$2 WHERE id=$1',[id,'PROCESSING']);
    return {id,item};
  }
  it('D-491 keeps the platform location enabled while a parcel awaits booking',async()=>{
    const {id}=await orderFixture();
    await expect(platform.savePickup({id:pickup,store_id:store,name:'Kho thử',address:warehouse,enabled:false,expected_version:0},admin,'test'))
      .rejects.toMatchObject({response:{code:'PICKUP_IN_USE'}});
    expect((await shipping.timeline(id,owner,'STORE')).locations).toMatchObject([{id:pickup,enabled:true}]);
  });
  async function book(order:string,request?:string){
    const [current]=await db.query('SELECT version FROM "order" WHERE id=$1',[order]);
    const operation=randomUUID();
    const result=await shipping.book(order,{operation_id:operation,expected_order_version:current.version,pickup_location_id:pickup,weight:500,length:10,width:10,height:10,...(request?{return_request_id:request}:{})},owner,'test');
    return {result,operation};
  }
  async function local(id:string){return (await db.query('SELECT * FROM shipping_shipment WHERE id=$1',[id]))[0];}
  async function reconcile(id:string){
    await db.query('UPDATE shipping_shipment SET next_sync_at=now() WHERE id=$1',[id]);await worker.tick();return local(id);
  }
  async function act(reference:string,action:string,extra={}){
    const before=await api.lookup(reference);
    const response=await fetch(base+'/ops/api/parcels/'+reference+'/actions',{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify({operation_id:randomUUID(),expected_version:before.version,action,...extra})});
    expect(response.status).toBe(200);return response.json();
  }
  async function merchant(id:string,kind:'CANCEL'|'REDELIVER'|'RETURN'){
    const row=await local(id),operation=randomUUID();
    await shipping.command(id,{operation_id:operation,expected_version:row.version,kind},owner,'STORE','test');
    await worker.processCommand(operation);
    expect((await db.query('SELECT status FROM shipping_command WHERE id=$1',[operation]))[0].status).toBe('APPLIED');
    return local(id);
  }
  async function dispatch(reference:string){await act(reference,'ASSIGN',{courier_name:'Shipper demo'});await act(reference,'PICK_UP');await act(reference,'OUT_FOR_DELIVERY');}

  it('recovers a lost create acknowledgement once and releases a definitively rejected booking',async()=>{
    const {id}=await orderFixture(),first=await book(id);
    const create=api.create.bind(api);
    jest.spyOn(api,'create').mockImplementationOnce(async(reference,body)=>{await create(reference,body);throw new ApiError(503,'DELIVERY_RESULT_UNKNOWN','lost acknowledgement');});
    await worker.processCommand(first.operation);
    expect((await local(first.result.id)).status).toBe('CREATE_UNKNOWN');
    await worker.processCommand(first.operation);
    const recovered=await local(first.result.id),provider=await api.lookup(recovered.client_order_code);
    expect(recovered.status).toBe('READY_FOR_PICKUP');expect(recovered.tracking_code).toBe(provider.tracking_code);expect(provider.version).toBe(1);
    await merchant(first.result.id,'CANCEL');
    const second=await book(id);
    await db.query("UPDATE shipping_shipment SET request_json=jsonb_set(request_json,'{weight}','0'::jsonb) WHERE id=$1",[second.result.id]);
    await worker.processCommand(second.operation);
    const rejected=await local(second.result.id);
    expect(rejected.status).toBe('CREATE_FAILED');expect(rejected.last_error).toBe('DELIVERY_CREATE_REJECTED');
    expect((await db.query('SELECT status FROM shipping_command WHERE id=$1',[second.operation]))[0].status).toBe('FAILED');
    await expect(api.lookup(rejected.client_order_code)).rejects.toMatchObject({status:404});
    await shipping.command(rejected.id,{operation_id:randomUUID(),expected_version:rejected.version,kind:'CANCEL'},owner,'STORE','test');
    const third=await book(id);await worker.processCommand(third.operation);
    expect((await local(third.result.id)).status).toBe('READY_FOR_PICKUP');
    expect(await db.query("SELECT id FROM shipping_shipment WHERE order_id=$1 AND status<>'CANCELLED'",[id])).toHaveLength(1);
  });

  it('requests redelivery and return from PBL6, waits for physical receipt and never collects failed COD',async()=>{
    const {id,item}=await orderFixture(),{result,operation}=await book(id);await worker.processCommand(operation);
    const row=await local(result.id);await dispatch(row.client_order_code);await act(row.client_order_code,'FAIL',{note:'Khách vắng mặt'});
    expect((await reconcile(row.id)).status).toBe('DELIVERY_ATTEMPT_FAILED');
    expect(await db.query('SELECT id FROM delivery_return_case WHERE order_id=$1',[id])).toHaveLength(0);
    expect((await merchant(row.id,'REDELIVER')).status).toBe('IN_TRANSIT');
    await act(row.client_order_code,'OUT_FOR_DELIVERY');await act(row.client_order_code,'FAIL',{note:'Khách từ chối nhận'});await reconcile(row.id);
    expect((await merchant(row.id,'RETURN')).status).toBe('RETURNING');
    const cases=await db.query('SELECT * FROM delivery_return_case WHERE order_id=$1',[id]);expect(cases).toHaveLength(1);
    const inspection={operation_id:randomUUID(),expected_version:cases[0].version,note:'Đã nhận đủ',lines:[{order_item_id:item.id,received_quantity:1,resellable_quantity:1,damaged_quantity:0,pending_quantity:0}]};
    const returns=new DeliveryReturnService(db);
    await expect(returns.inspect(cases[0].id,inspection,owner,'test')).rejects.toMatchObject({response:{code:'CARRIER_RETURN_NOT_RECEIVED'}});
    await act(row.client_order_code,'RECEIVE_RETURN',{note:'Kho nhận đủ kiện'});await reconcile(row.id);await reconcile(row.id);
    const received=await returns.inspect(cases[0].id,inspection,owner,'test');expect(received.status).toBe('RECEIVED');
    await returns.settle(cases[0].id,{operation_id:randomUUID(),expected_version:received.version},owner,'test');
    expect((await db.query('SELECT status,collected_vnd FROM payment WHERE order_id=$1',[id]))[0]).toMatchObject({status:'CANCELLED',collected_vnd:'0'});
    expect((await db.query('SELECT status FROM "order" WHERE id=$1',[id]))[0].status).toBe('SHIPPED');
    expect(await db.query('SELECT id FROM delivery_return_case WHERE order_id=$1',[id])).toHaveLength(1);
  });

  it('delivers a separate zero-COD customer return before seller inspection and gates exchange acceptance on carrier delivery',async()=>{
    const {id,item}=await orderFixture(),request=randomUUID();
    await db.query("UPDATE \"order\" SET status='COMPLETED' WHERE id=$1",[id]);
    await db.query("INSERT INTO order_inventory_state(order_id,reservation_ids,items_json,state,correlation_id) VALUES($1,$2,'[]','CONSUMED','test')",[id,[randomUUID()]]);
    await db.query("INSERT INTO order_return_request(id,order_id,type,reason,status,fault_party,fee_payer) VALUES($1,$2,'EXCHANGE','Đổi phân loại','APPROVED','STORE','STORE')",[request,id]);
    const pickupOperation=randomUUID(),input={operation_id:pickupOperation,expected_version:0};
    const reverse=await platform.requestReturnPickup(request,input,buyer);
    expect((await platform.requestReturnPickup(request,input,buyer)).id).toBe(reverse.id);
    await worker.processCommand(pickupOperation);const row=await local(reverse.id),parcel=await api.lookup(row.client_order_code);
    expect(parcel.contents).toContain('Lấy hàng đổi #'+request.slice(-8).toUpperCase());
    expect(parcel.contents).toContain(' × 1');
    expect(parcel.pickup.name).toBe(address.recipient_name);expect(parcel.destination.name).toBe(warehouse.recipient_name);expect(parcel.cod_amount).toBe(0);
    const returns=new ReturnsService(db),inspection={operation_id:randomUUID(),expected_version:1,status:'RECEIVED' as const,inspection_note:'Nhận đủ và nguyên vẹn',inspection:[{order_item_id:item.id,received_quantity:1,resellable_quantity:1,damaged_quantity:0,pending_quantity:0}]};
    await expect(returns.transition(request,inspection,owner,'STORE','test')).rejects.toMatchObject({response:{code:'RETURN_PICKUP_NOT_DELIVERED'}});
    await dispatch(row.client_order_code);await act(row.client_order_code,'DELIVER',{note:'Bàn giao cho kho',collected_vnd:0});await reconcile(row.id);
    expect((await returns.transition(request,inspection,owner,'STORE','test')).status).toBe('RECEIVED');
    // The inventory handoff is separately tested against M1 in shipping.test.ts.
    const replacement=randomUUID(),items=[{variant_id:replacement,quantity:1,unit_price_vnd:100000,sku_snapshot:'REPLACEMENT',product_snapshot:{title:'Hàng đổi'}}];
    await db.query("UPDATE order_return_request SET inventory_status='APPLIED',exchange_status='APPLIED',exchange_dispatch_snapshot=$2 WHERE id=$1",[request,{items}]);
    const exchange=await book(id,request);await worker.processCommand(exchange.operation);const outgoing=await local(exchange.result.id);
    expect((await api.lookup(outgoing.client_order_code)).cod_amount).toBe(0);
    expect((await api.lookup(outgoing.client_order_code)).contents).toContain('Giao hàng thay thế #'+request.slice(-8).toUpperCase()+' · Hàng đổi × 1');
    expect(outgoing.tracking_code).not.toBe(row.tracking_code);
    await dispatch(outgoing.client_order_code);await reconcile(outgoing.id);
    const [current]=await db.query('SELECT version,status FROM order_return_request WHERE id=$1',[request]);expect(current.status).toBe('EXCHANGE_SENT');
    const acceptance={operation_id:randomUUID(),expected_version:current.version,status:'COMPLETED' as const};
    await expect(returns.transition(request,acceptance,buyer,'CUSTOMER','test')).rejects.toMatchObject({response:{code:'EXCHANGE_NOT_DELIVERED'}});
    await act(outgoing.client_order_code,'DELIVER',{note:'Khách nhận kiện đổi',collected_vnd:0});await reconcile(outgoing.id);
    expect((await returns.transition(request,acceptance,buyer,'CUSTOMER','test')).status).toBe('COMPLETED');
    expect((await db.query('SELECT status FROM "order" WHERE id=$1',[id]))[0].status).toBe('COMPLETED');
    expect(await db.query('SELECT id FROM delivery_return_case WHERE order_id=$1',[id])).toHaveLength(0);
  });

  it('keeps a failed customer collection intact and permits exactly one new collection after return to the customer',async()=>{
    const {id}=await orderFixture(),request=randomUUID();
    await db.query("UPDATE \"order\" SET status='COMPLETED' WHERE id=$1",[id]);
    await db.query("INSERT INTO order_return_request(id,order_id,type,reason,status) VALUES($1,$2,'REFUND','Trả sản phẩm','APPROVED')",[request,id]);
    const operation=randomUUID(),first=await platform.requestReturnPickup(request,{operation_id:operation,expected_version:0},buyer);
    await worker.processCommand(operation);const row=await local(first.id);await dispatch(row.client_order_code);
    await act(row.client_order_code,'FAIL',{note:'Kho chưa nhận được kiện'});await reconcile(row.id);await merchant(row.id,'RETURN');
    await expect(platform.requestReturnPickup(request,{operation_id:randomUUID(),expected_version:1},buyer)).rejects.toMatchObject({response:{code:'RETURN_PICKUP_EXISTS'}});
    await act(row.client_order_code,'RECEIVE_RETURN',{note:'Đã bàn giao lại cho khách'});await reconcile(row.id);
    const secondOperation=randomUUID(),second=await platform.requestReturnPickup(request,{operation_id:secondOperation,expected_version:1},buyer);
    await worker.processCommand(secondOperation);
    expect(second.id).not.toBe(first.id);expect((await local(first.id)).status).toBe('RETURNED');expect((await local(second.id)).status).toBe('READY_FOR_PICKUP');
    await expect(platform.requestReturnPickup(request,{operation_id:randomUUID(),expected_version:2},buyer)).rejects.toMatchObject({response:{code:'RETURN_PICKUP_EXISTS'}});
    expect(await db.query('SELECT id FROM delivery_return_case WHERE order_id=$1',[id])).toHaveLength(0);
    expect((await db.query('SELECT status FROM "order" WHERE id=$1',[id]))[0].status).toBe('COMPLETED');
  });

  it('records one external-return receipt event and replays inspection without duplicating it',async()=>{
    const {id,item}=await orderFixture(),request=randomUUID();
    await db.query("UPDATE \"order\" SET status='COMPLETED',shipping_mode='GHN' WHERE id=$1",[id]);
    await db.query("INSERT INTO order_inventory_state(order_id,reservation_ids,items_json,state,correlation_id) VALUES($1,$2,'[]','CONSUMED','test')",[id,[randomUUID()]]);
    await db.query("INSERT INTO order_return_request(id,order_id,type,reason,status) VALUES($1,$2,'REFUND','Trả sản phẩm','APPROVED')",[request,id]);
    const external=await shipping.externalReturn(request,{operation_id:randomUUID(),expected_version:0,carrier_name:'Hãng tự gửi',tracking_code:'EXTERNAL-DEMO'},buyer);
    const returns=new ReturnsService(db),inspection={operation_id:randomUUID(),expected_version:1,status:'RECEIVED' as const,inspection_note:'Nhận đủ',inspection:[{order_item_id:item.id,received_quantity:1,resellable_quantity:1,damaged_quantity:0,pending_quantity:0}]};
    expect((await returns.transition(request,inspection,owner,'STORE','test')).status).toBe('RECEIVED');
    await returns.transition(request,inspection,owner,'STORE','test');
    expect((await local(external.id)).status).toBe('MANUAL_RECEIVED');
    expect(await db.query("SELECT id FROM shipping_event WHERE shipment_id=$1 AND status='MANUAL_RECEIVED'",[external.id])).toHaveLength(1);
  });
  it('D211 D212 D215 D283: ruling, pickup and replacement stock',async()=>{
    const {id,item}=await orderFixture(),request=randomUUID(),returns=new ReturnsService(db);
    await db.query("UPDATE \"order\" SET status='COMPLETED',return_policy_snapshot=$2 WHERE id=$1",[id,{version:'PLATFORM_2026_10_30',window_hours:168,full_refund_includes_original_shipping:true,fault_fee_rule:'STORE_IF_STORE_FAULT_CUSTOMER_IF_CHANGE_OF_MIND_ADMIN_IF_DISPUTED',return_address:warehouse}]);
    await db.query("INSERT INTO order_return_request(id,order_id,type,reason,status) VALUES($1,$2,'EXCHANGE','Đổi phân loại','REQUESTED')",[request,id]);
    const approved=await returns.transition(request,{operation_id:randomUUID(),expected_version:0,status:'APPROVED',fault_party:'DISPUTED',decision_note:'Test',return_instructions:'Đóng gói'},owner,'STORE','test')
    expect(approved.return_shipment_status).toBeUndefined();
    const resolved=await returns.resolve(request,{operation_id:randomUUID(),expected_version:approved.version,action:'RESOLVE',fault_party:'STORE',note:'test'},admin,'ADMIN','test')
    expect(resolved.admin_ruled).toBe(true);expect(resolved.return_shipment_status).toBe('CREATING')
    await expect(returns.resolve(request,{operation_id:randomUUID(),expected_version:resolved.version,action:'DISPUTE',note:'test'} as any,buyer,'CUSTOMER','test')).rejects.toMatchObject({response:{code:'RETURN_RULING_FINAL'}})
    const rows=await db.query("SELECT request_json FROM shipping_shipment WHERE return_request_id=$1",[request]);expect(rows).toHaveLength(1);expect(rows[0].request_json.to.line1).toBe(warehouse.line1)
    const replacement=randomUUID(),items=[{variant_id:replacement,product_id:item.product_id,quantity:1,sku_snapshot:'SKU',product_snapshot:{title:'Hàng đổi'}}];
    await db.query("UPDATE order_return_request SET status='RECEIVED',inventory_status='APPLIED',exchange_status='APPLIED',exchange_dispatch_snapshot=$2 WHERE id=$1",[request,{items}]);
    const stock=new StockCommitmentsService(db)
    expect((await stock.list({variant_id:replacement},owner)).consumed_quantity).toBe(1)
    const outgoing=await book(id,request);await worker.processCommand(outgoing.operation);const ship=await local(outgoing.result.id);await dispatch(ship.client_order_code);await worker.apply(await api.lookup(ship.client_order_code));
    expect((await stock.list({variant_id:replacement},owner)).consumed_quantity).toBe(0)
  });
  for(const scenario of ['carrierCancel','pickupFirst','lateCOD','unanswered']){
    it('D279 D216 D280 '+scenario,async()=>{
      const {id}=await orderFixture(),{result,operation}=await book(id);await worker.processCommand(operation);
      const row=await local(result.id),orders=new OrderService(undefined,{source:db});
      await db.query("INSERT INTO order_inventory_state(order_id,reservation_ids,items_json,state,correlation_id) VALUES($1,$2,'[]','CONSUMED','test')",[id,[randomUUID()]]);
      if(scenario==='lateCOD'){
        await db.query("UPDATE \"order\" SET status='CANCELLED' WHERE id=$1",[id])
        await db.query("UPDATE payment SET status='CANCELLED' WHERE order_id=$1",[id])
        await dispatch(row.client_order_code);const delivery=await act(row.client_order_code,'DELIVER',{note:'ok',collected_vnd:120000});
        for (const note of ['.', 'Đã nộp 120.000 ₫. Tham chiếu: .']) {
          const invalid = await fetch(base+'/ops/api/parcels/'+row.client_order_code+'/actions',{
            method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},
            body:JSON.stringify({operation_id:randomUUID(),expected_version:delivery.version,action:'REMIT_COD',note})});
          expect(invalid.status).toBe(422);
        }
        const remit=await act(row.client_order_code,'REMIT_COD',{note:'test'})
        for(const event of [remit,delivery,remit])await worker.apply(event)
        expect((await local(row.id)).last_error).toBe('COD_ON_CLOSED_ORDER')
        const evidence={carrier_cod_exception_vnd:120000,payment_status:'CANCELLED',collected_vnd:0}
        expect(await orders.getOwnOrder(id,buyer,'test')).toMatchObject(evidence)
        expect(await orders.getStoreOrder(id,owner,'test')).toMatchObject(evidence)
        const page=await new ReportService(undefined,undefined,db).listAllOrders({q:id},admin,'test')
        expect(page.items.find(item=>item.id===id)).toMatchObject(evidence)
        expect(await db.query('SELECT status,collected_vnd::int,refunded_vnd::int FROM payment WHERE order_id=$1',[id]))
          .toEqual([{status:'CANCELLED',collected_vnd:0,refunded_vnd:0}])
        const recorded=await local(row.id)
        expect(recorded.cod_collected_at.toISOString()).toBe(delivery.updated_at)
        expect(recorded.cod_remitted_at.toISOString()).toBe(remit.remitted_at)
        expect(recorded.cod_collected_recorded_at.getTime()).toBeLessThanOrEqual(recorded.cod_remitted_recorded_at.getTime())
        expect(await db.query('SELECT * FROM shipping_cod_evidence WHERE shipment_id=$1 AND amount_vnd=120000',[row.id])).toHaveLength(1)
        return
      }
      const [current]=await db.query('SELECT version FROM "order" WHERE id=$1',[id]);
      const requested=await orders.requestOwnOrderCancellation(id,{reason:'test',expected_version:current.version},buyer,'test')
      if(scenario!=='unanswered'){
        const accepted=await orders.decideStoreOrderCancellation(id,{expected_version:requested.version,accept:true},owner,'test')
        expect(accepted.cancel_request?.status).toBe('CANCELLING')
      }
      if(scenario!=='carrierCancel')await dispatch(row.client_order_code)
      const [command]=await db.query("SELECT id FROM shipping_command WHERE shipment_id=$1 AND kind='CANCEL'",[row.id])
      if(command)await worker.processCommand(command.id)
      const snapshot=await api.lookup(row.client_order_code);await worker.apply(snapshot);await worker.apply(snapshot)
      const [actual]=await db.query('SELECT o.status,c.status AS request,i.command_kind FROM "order" o JOIN order_cancel_request c ON o.id=c.order_id JOIN order_inventory_state i ON i.order_id=o.id WHERE o.id=$1',[id])
      expect(actual).toEqual(scenario==='carrierCancel'?{status:'CANCELLED',request:'ACCEPTED',command_kind:'RESTOCK'}:{status:'SHIPPED',request:'REJECTED',command_kind:null})
    })
  }

 it.each([false,true])('D216 overlapping deadlines with an open buyer request, pickup first = %s',async(pickupFirst)=>{
   const {id}=await orderFixture(),{result,operation}=await book(id);await worker.processCommand(operation);
   const orders=new OrderService(undefined,{source:db});
   await db.query("INSERT INTO order_inventory_state(order_id,reservation_ids,items_json,state,correlation_id) VALUES($1,$2,'[]','CONSUMED','test')",[id,[randomUUID()]]);
   await db.query("UPDATE \"order\" SET created_at=now()-interval '4 days' WHERE id=$1",[id])
   const [current]=await db.query('SELECT version FROM "order" WHERE id=$1',[id]);
   await orders.requestOwnOrderCancellation(id,{reason:'test',expected_version:current.version},buyer,'test')
   await orders.runHandoverDeadlines()
   const [command]=await db.query("SELECT id FROM shipping_command WHERE shipment_id=$1 AND kind='CANCEL'",[result.id])
   const status=async()=> (await db.query('SELECT o.status,c.status AS request,c.decision_note FROM "order" o JOIN order_cancel_request c ON o.id=c.order_id WHERE o.id=$1',[id]))[0]
   await db.query("UPDATE order_cancel_request SET respond_by=now()-interval '1 second' WHERE order_id=$1",[id])
   await orders.runCancelRequestDeadlines()
   expect(await status()).toMatchObject({status:'PROCESSING',request:'CANCELLING'})
   const parcel=await local(result.id)
   if(pickupFirst)await dispatch(parcel.client_order_code)
   await worker.processCommand(command.id)
   await worker.apply(await api.lookup(parcel.client_order_code))
   await orders.runCancelRequestDeadlines()
   expect(await status()).toMatchObject(pickupFirst
     ? {status:'SHIPPED',request:'REJECTED',decision_note:expect.stringContaining('lấy hàng')}
     : {status:'CANCELLED',request:'ACCEPTED'})
 })

  it('D216: a new booking waits for the seller to answer the cancellation',async()=>{
    const {id}=await orderFixture(),orders=new OrderService(undefined,{source:db});
    const [current]=await db.query('SELECT version FROM "order" WHERE id=$1',[id]);
    const requested=await orders.requestOwnOrderCancellation(id,{reason:'test',expected_version:current.version},buyer,'test');
    await expect(book(id)).rejects.toMatchObject({response:{code:'CANCEL_REQUEST_OPEN'}});
    expect(await db.query('SELECT id FROM shipping_shipment WHERE order_id=$1',[id])).toHaveLength(0);
    await orders.decideStoreOrderCancellation(id,{expected_version:requested.version,accept:false,note:'Đã thống nhất giao'},owner,'test');
    expect((await book(id)).result.status).toBe('CREATING');
  });

  it('D216: a failed close rolls back and retries without inventing a pickup', async()=>{
    const {id}=await orderFixture(),orders=new OrderService(undefined,{source:db});
    const [current]=await db.query('SELECT version FROM "order" WHERE id=$1',[id]);
    await orders.requestOwnOrderCancellation(id,{reason:'test',expected_version:current.version},buyer,'test');
    await db.query("UPDATE order_cancel_request SET respond_by=now()-interval '1 second' WHERE order_id=$1",[id]);
    const status=async()=> (await db.query('SELECT status FROM order_cancel_request WHERE order_id=$1',[id]))[0].status;
    await orders.runCancelRequestDeadlines();
    expect(await status()).toBe('REQUESTED');
    await db.query("INSERT INTO order_inventory_state(order_id,reservation_ids,items_json,state,correlation_id) VALUES($1,$2,'[]','CONSUMED','test')",[id,[randomUUID()]]);
    await orders.runCancelRequestDeadlines();
    expect(await status()).toBe('ACCEPTED');
  });

  it('D290: checkout lookup is read only, scoped by buyer and reads the current order', async()=>{
    const {id}=await orderFixture(),key=randomUUID(),orders=new OrderService(undefined,{source:db});
    const lookup=(auth=buyer)=>orders.getCheckoutByKey(key,auth,'test');
    await expect(lookup()).rejects.toMatchObject({response:{code:'CHECKOUT_NOT_FOUND'}});
    await db.query("INSERT INTO checkout_attempt(customer_user_id,key,payload_hash,phase,plan_json,correlation_id) VALUES($1,$2,'abc','READY','{}','test')",[customer,key]);
    await expect(lookup()).rejects.toMatchObject({response:{code:'ORDER_RECOVERY_PENDING'}});
    await db.query("UPDATE checkout_attempt SET phase='COMMITTED',response_json=$2 WHERE key=$1",[key,{purchase_group_id:id}]);
    await expect(lookup({user_id:randomUUID()})).rejects.toMatchObject({response:{code:'CHECKOUT_NOT_FOUND'}});
    expect((await lookup()).orders).toMatchObject([{id,status:'PROCESSING'}]);
  });
});
