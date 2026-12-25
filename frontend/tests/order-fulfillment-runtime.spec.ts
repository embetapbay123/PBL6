import {legacyDelivery} from './runtime/after-sale-market';
import {test,expect,type Page} from './runtime/isolated';
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {exchangeMarket} from './runtime/exchange-market';
test.skip(process.env.CORE_FIX_FULFILLMENT!=='1','Private pbl6-pw only, with tagged data and controlled payment adapter.');
test('staff resolves stale order and cash results, respects revoked rights, and all roles read the same timeline',async({page,browser},info)=>{
 test.setTimeout(240000);const width=Number(process.env.CORE_FIX_FULFILLMENT_WIDTH??1440),f=await exchangeMarket(),contexts:any[]=[],checks:any[]=[],errors:string[]=[];page.setDefaultTimeout(15000);await page.setViewportSize({width,height:900});page.on('pageerror',e=>errors.push(e.message));
 const record=(step:string,data:any)=>{checks.push({step,...data});writeFileSync(info.outputPath('fulfillment-checkpoints.json'),JSON.stringify({tag:f.tag,width,runtime:process.env.CORE_FIX_RUNTIME_MANIFEST,evidence:'REAL_UI_HTTP_DATABASE_WORKER',identity_setup:'Tagged verified M3 seed, not signup/email acceptance.',checkpoints:checks},null,2));};

 async function staffPage(email:string){const context=await browser.newContext({baseURL:'http://127.0.0.1:3109',viewport:{width,height:900}});contexts.push(context);const view=await context.newPage();view.setDefaultTimeout(15000);view.on('pageerror',e=>errors.push(e.message));await f.login(view,email);await view.getByRole('button',{name:'Menu tài khoản',exact:true}).click();await view.getByRole('navigation',{name:'Menu tài khoản',exact:true}).getByRole('link',{name:'Kênh người bán',exact:true}).click();await view.getByRole('complementary',{name:'Menu Shop'}).getByRole('link',{name:/^Tất cả( ·|$)/}).click();return view;}
 async function open(view:Page,id:string){
  await view.goto('/seller/orders?q='+id);
  await view.getByRole('button',{name:'Xem chi tiết đơn '+id.slice(-8).toUpperCase(),exact:true}).click();
  const detail=view.locator('.seller-order-page');
  await expect(detail).toContainText(id.slice(-8).toUpperCase());
  return detail;
 }
 try{
  record('SETUP',{store_id:f.store.id,product_id:f.product.id,variant:f.variant.id});
  const staff=await f.actor('fulfillment-staff'),cashier=await f.actor('fulfillment-cashier');
  for(const [actor,permissions]of [[staff,['order.store.read_status_cancel']],[cashier,['order.store.read_status_cancel','cod.store.collect']]] as const){const invite=await f.api('/store/staff/invitations',f.owner.access,'POST',{invited_email:actor.email,permissions});await f.api('/me/invitations/'+invite.id+'/accept',actor.access,'POST',{});actor.access=(await f.api('/auth/login',undefined,'POST',{email:actor.email,password:f.password,client_type:'MOBILE'})).access_token;}
  const first=await f.purchase('COD'),address=(await f.api('/me/addresses',f.buyer.access)).items[0],input={source:'BUY_NOW',buy_now:{product_id:f.product.id,variant_id:f.large.id,quantity:1},address_id:address.id,payment_methods:{[f.store.id]:'COD'}},quote=await f.api('/checkout/quotes',f.buyer.access,'POST',input);const response=await fetch('http://127.0.0.1:18080/api/v1/orders/batches',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+f.buyer.access,'Idempotency-Key':randomUUID()},body:JSON.stringify({...input,quote_id:quote.quote_id,expected_payable_total_vnd:quote.payable_total_vnd})});expect(response.status).toBe(201);const second=(await response.json()).orders[0];for(const o of [first,second])await expect.poll(async()=>(await f.own(o.id)).status,{timeout:15000}).toBe('PENDING');record('ORDERS_CREATED',{ids:[first.id,second.id],same_amount:120000,staff_user_id:staff.user,cashier_user_id:cashier.user});
  legacyDelivery(first.id,f.store.id);
  const seller=await staffPage(staff.email),cash=await staffPage(cashier.email);
  const dialog=await open(seller,first.id),beforeConfirm=await f.merchant(first.id);
  await f.transition(first.id,'CONFIRMED');
  const stale=await f.raw('/store/orders/'+first.id+'/status',staff.access,'PATCH',{expected_version:beforeConfirm.version,to_status:'CONFIRMED'});
  expect(stale.status).toBe(409);
  await seller.reload();
  await expect(dialog).toContainText(f.product.title);
  await f.transition(first.id,'PROCESSING');
  await f.transition(first.id,'SHIPPED');
  await open(cash,first.id);
  const shipped=await f.merchant(first.id);
  const amount={expected_version:shipped.version,amount_collected_vnd:120000};
  const path='/store/orders/'+first.id+'/cod-collection';
  expect((await f.raw(path,staff.access,'POST',amount)).status).toBe(403);
  const member=(await f.api('/store/staff',f.owner.access)).items.find((m:any)=>m.user_id===cashier.user);await f.api('/store/staff/'+member.id,f.owner.access,'PATCH',{expected_version:member.version,permissions:['order.store.read_status_cancel']});
  expect((await f.raw(path,cashier.access,'POST',amount)).status).toBe(403);
  expect((await f.own(first.id)).payment_status).toBe('PENDING');
  record('REVOKED_CASH_PERMISSION',{order_id:first.id,status:403,money_unchanged:true});
  const currentMember=(await f.api('/store/staff',f.owner.access)).items.find((m:any)=>m.id===member.id);await f.api('/store/staff/'+member.id,f.owner.access,'PATCH',{expected_version:currentMember.version,permissions:['order.store.read_status_cancel','cod.store.collect']});
  // Only legacy shipments accept manual COD. Drop the successful response at the browser boundary.
  let count=0;
  await cash.route('**/api/v1'+path,async route=>{
    count++;
    const result=await route.fetch();
    expect(result.status()).toBe(200);
    await route.fulfill({status:503,json:{code:'LOST_ACK'}});
  });
  const status=await cash.evaluate(async({path,token,amount})=>(await fetch('/api/v1'+path,{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(amount)
  })).status,{path,token:cashier.access,amount});
  expect(status).toBe(503);
  await cash.reload();
  expect((await f.merchant(first.id)).payment_status).toBe('SUCCEEDED');
  expect(count).toBe(1);
  await f.transition(first.id,'COMPLETED');
  await seller.reload();
  await expect(dialog).toContainText(/Hoàn tất/i);
  record('COLLECTED_ONCE_AFTER_LOST_ACK',{order:await f.own(first.id),collection_requests_after_grant:count});
  await open(seller,second.id);
  const before=await f.own(second.id);
    const race=await Promise.all([f.raw('/me/orders/'+second.id+'/cancel',f.buyer.access,'POST',{expected_version:before.version,reason:f.tag+' cancellation versus confirmation'}),f.raw('/store/orders/'+second.id+'/status',staff.access,'PATCH',{expected_version:before.version,to_status:'CONFIRMED'})]);expect(race.map(r=>r.status).sort()).toEqual([200,409]);
  const after=await f.own(second.id);
  if(after.status==='CONFIRMED')await f.api('/store/orders/'+second.id+'/cancel',staff.access,'POST',{expected_version:after.version,reason:f.tag+' competing cancellation'});
  await expect.poll(async()=>(await f.own(second.id)).status).toBe('CANCELLED');
  await expect.poll(async()=>(await f.quantity(f.large.id)).quantity).toBe(3);
  expect((await f.quantity(f.variant.id)).quantity).toBe(9);
  record('CANCEL_CONFIRM_CONFLICT',{order:await f.own(second.id),responses:race.map(r=>r.status)});
  await f.login(page,f.buyer.email);await page.goto('/customer/orders/'+first.id);
  await expect(page.locator('main')).toContainText(f.product.title);
  await expect(page.locator('main')).toContainText(/hoàn tất/i);
  const own=await f.own(first.id),merchant=await f.merchant(first.id),admin=(await f.api('/admin/orders?size=100&q='+first.id,f.admin)).items.find((o:any)=>o.id===first.id);expect(merchant.timeline).toEqual(own.timeline);expect(admin.timeline).toEqual(own.timeline);expect(own.timeline.map((e:any)=>e.status)).toEqual(['PREPARING','PENDING','CONFIRMED','PROCESSING','SHIPPED','COMPLETED']);expect(own.timeline.map((e:any)=>e.actor_kind)).toEqual(['CUSTOMER','SYSTEM','STORE','STORE','STORE','STORE']);const adminContext=await browser.newContext({baseURL:'http://127.0.0.1:3109',viewport:{width,height:900}});contexts.push(adminContext);const administration=await adminContext.newPage();administration.setDefaultTimeout(15000);administration.on('pageerror',e=>errors.push(e.message));await administration.goto('/login');await administration.getByLabel('Email',{exact:true}).fill('admin@pbl6.test');await administration.getByLabel('Mật khẩu',{exact:true}).fill(process.env.SEED_PASSWORD!);await administration.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(administration.getByRole('heading',{name:'Đã đăng nhập',exact:true})).toBeVisible();await administration.getByRole('button',{name:'Menu tài khoản',exact:true}).click();await administration.getByRole('navigation',{name:'Menu tài khoản',exact:true}).getByRole('link',{name:'Admin Portal',exact:true}).click();await administration.getByRole('complementary',{name:'Menu quản trị'}).getByRole('link',{name:'Đơn hàng',exact:true}).click();await administration.goto('/admin?tab=orders&q='+first.id);await administration.getByRole('button',{name:'Chi tiết đơn '+first.id,exact:true}).click();const timeline=administration.getByRole('region',{name:'Lịch sử cập nhật trạng thái',exact:true});await timeline.getByText('Xem lịch sử cập nhật trạng thái',{exact:false}).click();await expect(timeline).toContainText('Hoàn tất');await expect(timeline.locator('li')).toHaveCount(6);await administration.screenshot({path:info.outputPath('admin-timeline.png'),fullPage:true});expect(errors).toEqual([]);record('THREE_ROLE_TIMELINE',{order:own,merchant_timeline:merchant.timeline,admin_timeline:admin.timeline,page_errors:errors,stock:await f.quantity(f.variant.id)});
 }finally{for(const c of contexts)await c.close();await f.cleanup();record('CLEANUP',{products_stopped:true,transactions_retained:true});}
});
