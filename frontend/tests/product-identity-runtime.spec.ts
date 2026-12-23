import {legacyDelivery} from './runtime/after-sale-market';
import {test,expect,type Page} from './runtime/isolated';
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {afterSaleMarket} from './runtime/after-sale-market';

test.skip(process.env.CORE_FIX_IDENTITY!=='1','Private pbl6-pw tagged products and orders only.');
test('two Stores with identical titles and SKUs preserve the chosen identity through cart, quote, packing and inspected returns',async({page,browser},info)=>{
 test.setTimeout(240000);const width=Number(process.env.CORE_FIX_IDENTITY_WIDTH??1440),a=await afterSaleMarket(),b=await afterSaleMarket(),markets=[a,b],contexts=[],checks:unknown[]=[],errors:string[]=[];
 const title=a.tag+' Áo thun cùng tên',names=[a.tag+' Áo Việt Huế',a.tag+' Áo Việt Đà Nẵng'],variants:any[][]=[];
 const record=(step:string,data:Record<string,unknown>)=>{checks.push({step,...data});writeFileSync(info.outputPath('product-identity-checkpoints.json'),JSON.stringify({tags:markets.map(f=>f.tag),width,runtime:process.env.CORE_FIX_RUNTIME_MANIFEST,evidence:'REAL_UI_HTTP_DATABASE_WORKER',identity_setup:'Private verified M3 seed, not email/signup acceptance.',checkpoints:checks},null,2));};
 page.setDefaultTimeout(12000);await page.setViewportSize({width,height:900});page.on('pageerror',error=>errors.push(error.message));
 async function lookup(view:Page,orderId:string){await view.getByRole('searchbox',{name:'Tìm đơn theo mã, món, SKU hoặc người nhận',exact:true}).fill(orderId);const found=view.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.endsWith('/orders')&&new URL(r.url()).searchParams.get('q')===orderId);await view.getByRole('button',{name:'Tìm đơn',exact:true}).click();expect((await found).status()).toBe(200);}
 async function customerOrder(id:string){await page.goto('/customer/orders/'+id);}
 try{
  record('SETUP',{stores:markets.map(f=>f.store.id),products:markets.map(f=>f.product.id),title});
  for(const [index,f] of markets.entries()){
   const store=await f.api('/store',f.owner.access);await f.api('/store',f.owner.access,'PATCH',{expected_version:store.version,name:names[index]});
   for(const [code,name,values] of [['color','Màu',['Đỏ','Xanh','Đen']],['size','Cỡ',['S','M','L','XL']]] as const)await f.api('/admin/attribute-definitions',f.admin,'POST',{product_type_id:f.product.product_type_id,code,name,data_type:'STRING',required:true,variant_axis:true,allowed_values:values});
   const current=await f.api('/store/products/'+f.product.id,f.owner.access),rows=[];let n=0;
   for(const color of ['Đỏ','Xanh','Đen'])for(const size of ['S','M','L','XL'])rows.push({...(n===0?{id:f.variant.id}:{}),sku:a.tag+'-OPAQUE-'+String(++n).padStart(4,'0'),price_vnd:100000,variant_values:{color,size},is_default:n===1,status:'ACTIVE'});
   const product=await f.api('/store/products/'+f.product.id,f.owner.access,'PATCH',{expected_version:current.version,title,attributes:{color:'Đỏ',size:'S'},variants:rows});variants.push(product.variants);
   for(const v of product.variants)if(v.id!==f.variant.id)await f.api('/store/inventory/adjustments',f.owner.access,'POST',{operation_id:randomUUID(),expected_version:0,variant_id:v.id,delta_quantity:5,reason:f.tag+' identifiable stock'});
  }
  const targetA=variants[0].find(v=>v.variant_values.color==='Đỏ'&&v.variant_values.size==='M'),targetB=variants[1].find(v=>v.variant_values.color==='Xanh'&&v.variant_values.size==='L');
  await a.login(page,a.buyer.email);await page.getByRole('searchbox',{name:'Tìm kiếm toàn sàn',exact:true}).fill(title);await page.getByRole('button',{name:'Tìm toàn sàn',exact:true}).click();
  await expect(page.getByRole('region',{name:'Danh sách sản phẩm',exact:true}).locator('.product-card')).toHaveCount(2);const chosen=[targetA,targetB],amounts=[2,1];
  for(const [index,f] of markets.entries()){
   if(index){await page.getByRole('searchbox',{name:'Tìm kiếm toàn sàn',exact:true}).fill(title);await page.getByRole('button',{name:'Tìm toàn sàn',exact:true}).click();}
   const card=page.getByRole('region',{name:'Danh sách sản phẩm',exact:true}).locator('.product-card').filter({hasText:names[index]});await expect(card).toHaveCount(1);
   await card.locator('.market-product-link').click();await expect(page).toHaveURL(new RegExp('/products/'+f.product.id+'(?:[?]|$)'));await expect(page.locator('.product-store-actions').getByRole('link',{name:'Gian hàng: '+names[index],exact:true})).toBeVisible();
   for(const [axis,value] of [['color',index?'Xanh':'Đỏ'],['size',index?'L':'M']]){
     const choice=page.locator('[data-variant-axis="'+axis+'"] button').filter({hasText:new RegExp('^'+value+'$')});
     await choice.click();await expect(choice).toHaveAttribute('aria-pressed','true');
   }
   await page.getByRole('spinbutton',{name:'Số lượng',exact:true}).fill(String(amounts[index]));
   const added=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/cart/items');await page.getByRole('button',{name:'Thêm vào giỏ hàng',exact:true}).click();expect((await added).status()).toBe(201);await expect(page.getByText('Đã thêm sản phẩm vào giỏ hàng.',{exact:true})).toBeVisible();
  }
  await page.getByRole('banner').getByRole('link',{name:'Giỏ hàng',exact:true}).click();for(const [index] of markets.entries()){const group=page.locator('.cart-store-group').filter({has:page.getByRole('link',{name:names[index],exact:true})});await expect(group).toContainText(index?'Xanh / L':'Đỏ / M');expect((await a.api('/cart/items',a.buyer.access)).items).toContainEqual(expect.objectContaining({variant_id:chosen[index].id,quantity:amounts[index]}));}
  await page.getByRole('button',{name:'Thanh toán',exact:true}).click();await expect(page.locator('main')).toContainText('Đỏ / M');await expect(page.locator('main')).toContainText('Xanh / L');for(const name of names)await expect(page.getByRole('link',{name,exact:true})).toBeVisible();
  const created=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/orders/batches');await page.getByRole('button',{name:'Đặt hàng',exact:true}).click();const response=await created;expect(response.status()).toBe(201);const group=await response.json();expect(group.orders).toHaveLength(2);
  const orders=await Promise.all(group.orders.map((o:any)=>a.api('/me/orders/'+o.id,a.buyer.access)));for(const [index,f] of markets.entries()){const order=orders.find((o:any)=>o.store_id===f.store.id);expect(order.items).toHaveLength(1);expect(order.items[0]).toMatchObject({variant_id:chosen[index].id,quantity:amounts[index],sku_snapshot:chosen[index].sku,product_snapshot:{title,variant_values:chosen[index].variant_values}});}
  record('CUSTOMER_CHOSE_TWO_STORES',{stores:markets.map(f=>f.store.id),names,title,variants_per_product:variants.map(v=>v.length),selected:chosen,amounts,purchase_group_id:group.purchase_group_id,orders});
  const staff=await a.actor('packing-staff'),invitation=await a.api('/store/staff/invitations',a.owner.access,'POST',{invited_email:staff.email,permissions:['order.store.read_status_cancel']});await a.api('/me/invitations/'+invitation.id+'/accept',staff.access,'POST',{});staff.access=(await a.api('/auth/login',undefined,'POST',{email:staff.email,password:a.password,client_type:'MOBILE'})).access_token;
  expect((await a.raw('/store/products',staff.access)).status).toBe(403);expect((await a.raw('/store/inventory',staff.access)).status).toBe(403);
  // Change current metadata only after the order committed. Omission is the supported soft-removal path.
  for(const [index,f] of markets.entries()){
   let p=await f.api('/store/products/'+f.product.id,f.owner.access);const changed=p.variants.filter((v:any)=>index!==0||v.id!==chosen[index].id).map((v:any)=>({...v,price_vnd:150000,...(index===1&&v.id===chosen[index].id?{status:'STOPPED'}:{})}));
   p=await f.api('/store/products/'+p.id,f.owner.access,'PATCH',{expected_version:p.version,title:f.tag+' Tên hiện tại đã sửa',variants:changed});expect(p.variants.find((v:any)=>v.id===chosen[index].id).status).toBe('STOPPED');
   if(index===0){const book=await a.api('/me/addresses',a.buyer.access),old=book.items[0];await a.api('/me/addresses/'+old.id,a.buyer.access,'PATCH',{recipient_name:a.tag+' Người nhận mới',phone:'0911111111',line1:'Địa chỉ hiện tại khác hoàn toàn',ward:old.ward,district:old.district,city:old.city,is_default:true});}
   const order=orders.find((o:any)=>o.store_id===f.store.id);await expect.poll(async()=>(await a.api('/me/orders/'+order.id,a.buyer.access)).status,{timeout:15000}).toBe('PENDING');
   const context=await browser.newContext({baseURL:'http://127.0.0.1:3109',viewport:{width,height:900}});contexts.push(context);const seller=await context.newPage();seller.setDefaultTimeout(12000);seller.on('pageerror',error=>errors.push(error.message));await f.login(seller,index===0?staff.email:f.owner.email);await seller.goto('/seller/orders?q='+order.id);await seller.getByRole('button',{name:'Xem chi tiết',exact:true}).click();
   const packing=seller.locator('.seller-order-page');await expect(packing).toContainText(title);await expect(packing).toContainText(chosen[index].sku);await expect(packing).toContainText(a.address.recipient_name);await expect(packing).toContainText(a.address.line1);await expect(packing).toContainText('0900000000');await expect(packing).not.toContainText('Địa chỉ hiện tại khác hoàn toàn');await expect(packing).not.toContainText('Tên hiện tại đã sửa');
   legacyDelivery(order.id,f.store.id);
   for(const state of ['CONFIRMED','PROCESSING','SHIPPED'])await f.transition(order.id,state);
   await seller.screenshot({path:info.outputPath('packing-store-'+index+'.png'),fullPage:true});await customerOrder(order.id);await expect(page.locator('main')).toContainText(title);await expect(page.locator('main')).toContainText(index?/Xanh \/ L|L \/ Xanh/:/Đỏ \/ M|M \/ Đỏ/);await expect(page.locator('main')).toContainText(a.address.line1);
   if(index===0){
    await seller.goto('/seller/delivery-returns?order_id='+order.id);await seller.getByLabel('Lý do giao thất bại / từ chối nhận (hiển thị cho khách)',{exact:true}).fill(a.tag+' Kiểm snapshot hàng đã dừng bán');await seller.getByRole('button',{name:'Ghi nhận giao thất bại',exact:true}).click();await seller.getByLabel('Thực nhận',{exact:true}).fill('2');await seller.getByLabel('Đủ điều kiện bán lại',{exact:true}).fill('1');await seller.getByLabel('Hỏng / không bán lại',{exact:true}).fill('1');await seller.getByRole('textbox',{name:'Kết quả kiểm hàng thực tế',exact:true}).fill(a.tag+' Đã kiểm đúng Đỏ/M: một tốt, một hỏng');await seller.getByRole('button',{name:'Lưu kiểm hàng',exact:true}).click();const receipt=seller.getByRole('list',{name:'Hàng hoàn về đã ghi nhận',exact:true});await expect(receipt).toContainText(/Đỏ \/ M|M \/ Đỏ/);expect((await f.merchant(order.id)).items[0].sku_snapshot).toBe(chosen[index].sku);await expect(receipt.getByRole('term').filter({hasText:'Bán lại được'}).locator('..').getByRole('definition')).toHaveText('1');await receipt.screenshot({path:info.outputPath('receipt-stopped-variant.png')});await seller.getByRole('button',{name:'Bắt đầu đối chiếu tồn và tiền',exact:true}).click();await expect(seller.getByRole('heading',{name:'Đã đóng hoàn về',exact:true})).toBeVisible({timeout:15000});
   }else{await f.collect(order.id);await f.transition(order.id,'COMPLETED');}
   const customer=await a.api('/me/orders/'+order.id,a.buyer.access),merchant=await f.merchant(order.id),admin=await a.api('/admin/orders?size=100&q='+order.id,a.admin);expect(merchant.items).toEqual(customer.items);expect(admin.items.find((o:any)=>o.id===order.id).items).toEqual(customer.items);
   record('SNAPSHOT_AFTER_CATALOG_CHANGE_'+index,{order:customer,merchant_items:merchant.items,current_product:p,variant:chosen[index],change:index===0?'Omitted from edit => soft STOPPED':'Explicit STOPPED',customer_original_address_preserved:true,operator:index===0?'SELLER_ORDER_ONLY':'STORE_OWNER',staff_product_inventory_denied:true});
  }
  expect(errors).toEqual([]);for(const context of contexts)for(const view of context.pages())expect(await view.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);record('BROWSER_ERRORS',{page_errors:errors});
 }finally{for(const context of contexts)await context.close();for(const f of markets)await f.cleanup();record('CLEANUP',{products_status:'STOPPED',transactions_retained:true});}
});
