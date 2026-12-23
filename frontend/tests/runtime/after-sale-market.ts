import {configurePickup} from './carrier';
import {expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {seededMarket} from './seeded-market';

/** Real commerce fixture; only identities are inserted into the isolated capture-enabled M3. */
export async function afterSaleMarket(price=100000,shipping=20000){
 const f=seededMarket('corecheckout',{verified:true}),buyer=await f.actor('after-buyer'),owner=await f.actor('after-owner');
 const admin=(await f.api('/auth/login',undefined,'POST',{email:'admin@pbl6.test',password:process.env.SEED_PASSWORD,client_type:'MOBILE'})).access_token;
 const app=await f.api('/me/store-applications',owner.access,'POST',{proposed_name:f.tag+' After sale',contact:owner.email});await f.api('/admin/store-applications/'+app.id,admin,'PATCH',{status:'APPROVED',expected_version:app.version});
 owner.access=(await f.api('/auth/login',undefined,'POST',{email:owner.email,password:f.password,client_type:'MOBILE'})).access_token;
 const store=await f.api('/store',owner.access),address={recipient_name:f.tag+' Người mua',phone:'0900000000',line1:'123 Đường giao hàng, cổng B',ward:'Phường Phú Xuân',city:'Huế'};
 await f.api('/store',owner.access,'PATCH',{expected_version:store.version,shipping_fee_vnd:shipping,return_address:{...address,recipient_name:f.tag+' Kho nhận trả',line1:'456 Kho nhận trả, cổng kiểm hàng C'}});
  await configurePickup(f.api,admin,store.id);
 const book=await f.api('/me/addresses',buyer.access,'POST',{...address,is_default:true}),category=await f.api('/admin/categories',admin,'POST',{name:f.tag+' After category'}),type=await f.api('/admin/product-types',admin,'POST',{name:f.tag+' After axes',category_id:category.id});
 const product=await f.api('/store/products',owner.access,'POST',{product_type_id:type.id,title:f.tag+' Áo đổi trả',attributes:{},status:'ACTIVE',variants:[{sku:f.tag+'-OPAQUE-009264',price_vnd:price,variant_values:{},is_default:true}]});const variant=product.variants[0];
 await f.api('/store/inventory/adjustments',owner.access,'POST',{variant_id:variant.id,delta_quantity:10,expected_version:0,reason:f.tag+' initial stock',operation_id:randomUUID()});
 const own=(id:string)=>f.api('/me/orders/'+id,buyer.access),merchant=(id:string)=>f.api('/store/orders/'+id,owner.access);
 async function purchase(method:'COD'|'SANDBOX',quantity=1,discounts:Record<string,unknown>={}){const input={source:'BUY_NOW',buy_now:{product_id:product.id,variant_id:variant.id,quantity},address_id:book.id,payment_methods:{[store.id]:method},...discounts},quote=await f.api('/checkout/quotes',buyer.access,'POST',input);const r=await fetch('http://127.0.0.1:18080/api/v1/orders/batches',{method:'POST',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+buyer.access,'Idempotency-Key':randomUUID()},body:JSON.stringify({...input,quote_id:quote.quote_id,expected_payable_total_vnd:quote.payable_total_vnd})});expect(r.status).toBe(201);return (await r.json()).orders[0];}
 async function transition(id:string,status:string){const o=await merchant(id);return f.api('/store/orders/'+id+'/status',owner.access,'PATCH',{expected_version:o.version,to_status:status});}
 async function ship(id:string){await expect.poll(async()=>(await own(id)).status,{timeout:15000}).toBe('PENDING');legacyDelivery(id,store.id);for(const next of ['CONFIRMED','PROCESSING','SHIPPED'])await transition(id,next);}
 async function collect(id:string){const o=await merchant(id);return f.api('/store/orders/'+id+'/cod-collection',owner.access,'POST',{expected_version:o.version,amount_collected_vnd:o.amounts.payable_vnd});}
 async function request(id:string,type:'REFUND'|'EXCHANGE'='REFUND'){const o=await own(id);return f.api('/me/orders/'+id+'/returns',buyer.access,'POST',{type,reason:f.tag+' Nhận hàng và kiểm tra đổi trả',expected_order_version:o.version});}
 async function readRequest(id:string){const rows=await f.api('/store/returns?size=100',owner.access);const result=rows.items.find((r:any)=>r.id===id);if(!result)throw Error('Private request missing');return result;}
 async function receive(id:string){let r=await readRequest(id);r=await f.api('/store/returns/'+id,owner.access,'PATCH',{operation_id:randomUUID(),expected_version:r.version,status:'APPROVED',decision_note:f.tag+' Store đã đối chiếu và chịu phí',fault_party:'STORE'});await f.api('/store/returns/'+id,owner.access,'PATCH',{operation_id:randomUUID(),expected_version:r.version,status:'RECEIVED',inspection_note:f.tag+' Đã nhận và kiểm đủ',inspection:r.items.map((i:any)=>({order_item_id:i.order_item_id,received_quantity:i.quantity,resellable_quantity:i.quantity,damaged_quantity:0,pending_quantity:0}))});await expect.poll(async()=>(await readRequest(id)).inventory_status,{timeout:15000}).toBe('APPLIED');return readRequest(id);}
 async function cleanup(){
  for(const o of (await f.api('/me/orders?size=100',buyer.access)).items){if(['PREPARING','RECOVERING'].includes(o.status))await expect.poll(async()=>['PREPARING','RECOVERING'].includes((await own(o.id)).status),{timeout:15000}).toBe(false);const fresh=await own(o.id);if(['AWAITING_PAYMENT','PENDING','CONFIRMED'].includes(fresh.status))await f.api('/me/orders/'+o.id+'/cancel',buyer.access,'POST',{expected_version:fresh.version,reason:f.tag+' fixture cleanup'});}
  await expect.poll(async()=>(await f.api('/store/inventory?variant_id='+variant.id,owner.access)).items[0].reserved_quantity,{timeout:15000}).toBe(0);
  const current=await f.api('/store/products/'+product.id,owner.access);await f.api('/store/products/'+product.id,owner.access,'PATCH',{expected_version:current.version,status:'STOPPED'});
  const code=`const {Client}=require('pg');(async()=>{let t='';for await(const b of process.stdin)t+=b;const x=JSON.parse(t);if(!/^corecheckout-[0-9]+$/.test(x.tag))throw Error('Private fixture required');const c=new Client({connectionString:process.env.M1_DATABASE_URL});await c.connect();try{await c.query('BEGIN');const active=await c.query("SELECT count(*)::int AS n FROM product WHERE product_type_id=$1 AND status='ACTIVE'",[x.type]);if(active.rows[0].n)throw Error('Active fixture');await c.query("UPDATE product_type SET status='STOPPED',version=version+1 WHERE id=$1 AND name=$2",[x.type,x.tag+' After axes']);await c.query("UPDATE category SET status='STOPPED',version=version+1 WHERE id=$1 AND name=$2",[x.category,x.tag+' After category']);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{await c.end();}})();`;
  execFileSync('docker',['exec','-i','pbl6-pw-m1-1','node','-e',code],{input:JSON.stringify({tag:f.tag,type:type.id,category:category.id}),encoding:'utf8'});
 }
 return {...f,buyer,owner,admin,store,product,variant,address,own,merchant,purchase,transition,ship,collect,request,readRequest,receive,cleanup};
}

// These scenarios exercise the retained manual shipping and provider-refund APIs.
// Only prepare an unshipped order owned by this fixture. Never modify a shipment.
export function legacyDelivery(id:string,store:string) {
 const script=`
 const {Client}=require('pg');
 (async()=>{
   if(process.env.PBL6_TEST_STACK!=='pbl6-fe-verify'||process.env.REFUND_DESTINATION!=='provider')throw Error('Private provider stack required');
   const c=new Client({connectionString:process.env.M2_DATABASE_URL});
   await c.connect();
   try{
     const result=await c.query(\`UPDATE "order" SET shipping_mode='LEGACY_MANUAL'
       WHERE id=$1 AND store_id=$2 AND status IN ('PREPARING','PENDING','PROCESSING','CONFIRMED')
       AND NOT EXISTS (SELECT 1 FROM shipping_shipment WHERE order_id=$1)\`,process.argv.slice(1));
     if(result.rowCount!==1)throw Error('Expected one private order before shipment');
   }finally{await c.end();}
 })();`;
 execFileSync('docker',['exec','pbl6-pw-m2-1','node','-e',script,id,store]);
}
