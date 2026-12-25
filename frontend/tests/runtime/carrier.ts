import {expect, type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import type {privateMarket} from './private-market';

type Api = ReturnType<typeof privateMarket>['api'];

// Checkout requires an active warehouse before the buyer can place an order.
export async function configurePickup(api:Api,admin:string,storeId:string){
  const pickup=randomUUID();
  await api('/admin/shipping/platform/locations',admin,'POST',{
    id:pickup,store_id:storeId,name:'Kho '+pickup.slice(-8),enabled:true,expected_version:0,
    address:{recipient_name:'Kho nhận hàng',phone:'0901234567',line1:'125 Đường thử nghiệm',ward:'Phường Phú Xuân',city:'Huế'}
  });
}

export async function prepare(page:Page,id:string){
  await page.goto('/seller/orders?q='+id);
  await page.getByRole('button',{name:'Xem chi tiết đơn '+id.slice(-8).toUpperCase(),exact:true}).click();
  const dialog=page.locator('.seller-order-page');
  // "Chuẩn bị hàng" accepts the order and books the pickup in one go.
  await dialog.getByRole('button',{name:'Chuẩn bị hàng',exact:true}).click();
  const form=page.getByRole('dialog',{name:'Chuẩn bị hàng',exact:true});
  await form.getByRole('radio').last().check();
  const reply=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/orders/'+id+'/shipping'));
  await form.getByRole('button',{name:'Xác nhận',exact:true}).click();
  expect((await reply).ok()).toBe(true);
  await expect(form).toHaveCount(0);
  return dialog;
}

// The operator session stays inside the private carrier container. Use its HTTP
// commands so both the signed callback and the commerce worker run as deployed.
export async function deliver(api:Api,_admin:string,owner:string,id:string,collect:number){
  const path='/store/orders/'+id;
  const order=await api(path,owner);
  expect(order.status).toBe('PROCESSING');
  const shipping=await api(path+'/shipping',owner);
  const pickup=shipping.locations.find((row:any)=>row.provider==='PLATFORM');
  expect(pickup).toBeDefined();
  const booked=shipping.items.find((row:any)=>row.leg==='OUTBOUND'&&row.status!=='CANCELLED');
  const parcel=booked??await api(path+'/shipping',owner,'POST',{operation_id:randomUUID(),expected_order_version:order.version,pickup_location_id:pickup.id,expected_pickup_version:pickup.version,weight:500,length:10,width:10,height:10});
  const code=`
   (async()=>{
    const [ref,amount]=process.argv.slice(1);
    const post=async(path,data,cookie='')=>{
      const response=await fetch('http://127.0.0.1:3110/ops/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(data)});
      if(!response.ok)throw Error(path+' '+response.status+' '+(await response.json()).code);
      return response;
    };
    const session=await post('login',{password:process.env.DELIVERY_OPERATOR_PASSWORD});
    const cookie=session.headers.get('set-cookie').split(';')[0];
    let current;
    for(let i=0;i<50;i++){
      const response=await fetch('http://127.0.0.1:3110/api/v1/parcels/'+ref,{headers:{Authorization:'Bearer '+process.env.DELIVERY_API_KEY}});
      if(response.ok){current=await response.json();break;}
      if(response.status!==404)throw Error('lookup '+response.status);
      await new Promise(resolve=>setTimeout(resolve,400));
    }
    if(!current)throw Error('Parcel not booked');
    for(const step of [{action:'ASSIGN',courier_name:'Shipper thử'},{action:'PICK_UP'},{action:'OUT_FOR_DELIVERY'},{action:'DELIVER',collected_vnd:Number(amount),note:'Đã giao'}]){
      current=await (await post('parcels/'+ref+'/actions',{...step,operation_id:crypto.randomUUID(),expected_version:current.version},cookie)).json();
    }
   })();`;
  execFileSync('docker',['exec','pbl6-pw-delivery-1','node','-e',code,'pbl6-'+parcel.id,String(collect)],{timeout:35000});
  await expect.poll(async()=>(await api(path,owner)).status,{timeout:30000}).toBe('COMPLETED');
}
