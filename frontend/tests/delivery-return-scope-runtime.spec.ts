import {test,expect} from './runtime/isolated';
import {randomUUID,createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {afterSaleMarket} from './runtime/after-sale-market';

test.skip(process.env.CORE_FIX_DELIVERY_SCOPE!=='1','Private tagged scope validation only.');
test('another real Store Owner cannot read, inspect, settle or refund accepted delivery-return orders',async({},info)=>{
 test.setTimeout(120000);const f=await afterSaleMarket(),other=await afterSaleMarket(),orders=[];
 for(let i=0;i<6;i++){
  const order=await other.purchase('COD');
  await other.ship(order.id);
  const current=await other.own(order.id);
  const opened=await other.api('/store/orders/'+order.id+'/delivery-return',other.owner.access,'POST',{operation_id:randomUUID(),expected_order_version:current.version,reason:other.tag+' refused delivery'});
  const checked=await other.api('/store/delivery-returns/'+opened.id+'/inspection',other.owner.access,'POST',{operation_id:randomUUID(),expected_version:opened.version,note:other.tag+' verified',lines:opened.items.map((item:any)=>({order_item_id:item.order_item_id,received_quantity:1,resellable_quantity:1,damaged_quantity:0,pending_quantity:0}))});
  await other.api('/store/delivery-returns/'+opened.id+'/settle',other.owner.access,'POST',{operation_id:randomUUID(),expected_version:checked.version});
  // Settlement queues the restock. A quote made before it lands becomes stale
  // when checkout validates the inventory version for the next order.
  await expect.poll(async()=>{
   const stock=await other.api('/store/inventory?variant_id='+other.variant.id,other.owner.access);
   return stock.items[0].quantity;
  },{timeout:15000}).toBe(10);
  orders.push({id:order.id,case_id:opened.id,store_id:other.store.id});
 }
 expect(orders).toHaveLength(6);expect(orders.every((o:any)=>o.store_id!==f.store.id)).toBe(true);
 const cases=async()=>{const list=await f.api('/admin/delivery-returns?size=100',f.admin);return list.items.filter((c:any)=>orders.some((o:any)=>o.case_id===c.id)).sort((a:any,b:any)=>a.id.localeCompare(b.id));};
 await expect.poll(async()=>(await cases()).filter((c:any)=>c.status==='COMPLETED'||c.status==='CLOSED').length,{timeout:15000}).toBe(6);const before=await cases();expect(before).toHaveLength(6);const attempts:unknown[]=[];
 try{
  for(const order of orders){
   const read=await f.raw('/store/orders/'+order.id,f.owner.access);expect(read.status).toBe(404);
   const list=await f.api('/store/delivery-returns?order_id='+order.id,f.owner.access);expect(list.items).toEqual([]);
   const original=before.find((c:any)=>c.id===order.case_id);expect(original).toBeDefined();
   const receipt={operation_id:randomUUID(),expected_version:0,lines:original.inspection,note:f.tag+' Denied wrong Store receipt'};
   const commands=[
    ['/store/orders/'+order.id+'/delivery-return',{operation_id:randomUUID(),expected_order_version:0,reason:f.tag+' Denied wrong Store open'}],
    ['/store/delivery-returns/'+order.case_id+'/inspection',receipt],
    ['/store/delivery-returns/'+order.case_id+'/settle',{operation_id:randomUUID(),expected_version:0}],
    ['/store/orders/'+order.id+'/cod-refund',{operation_id:randomUUID(),expected_order_version:0,expected_case_version:0,receipt_reference:f.tag+'-DENIED',recipient_name:f.tag+' Fixture',refunded_at:new Date().toISOString(),full_amount_confirmed:true}],
   ] as const;
   const denied=[];for(const [path,body] of commands){const r=await f.raw(path,f.owner.access,'POST',body);expect(r.status,path).toBe(404);denied.push({path,status:r.status,code:r.value.code});}
   attempts.push({order_id:order.id,case_id:order.case_id,foreign_order_read:read.status,foreign_list_count:0,commands:denied});
  }
  const after=await cases();expect(after).toEqual(before);
  writeFileSync(info.outputPath('delivery-scope-checkpoints.json'),JSON.stringify({status:'PASS',tag:f.tag,store_id:f.store.id,runtime:'Node37/AI37/frontend39',evidence:'REAL_M3_AUTH_AND_SCOPED_M2_HTTP',known_existing_cases:6,attempts,unchanged_admin_readback:true,admin_case_projection_sha256:createHash('sha256').update(JSON.stringify(after)).digest('hex'),limits:['Cases are terminal; real open-case races are covered by isolated PostgreSQL tests, not claimed here.']},null,2));
 }finally{await f.cleanup();await other.cleanup();}
});
