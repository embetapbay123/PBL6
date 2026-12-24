import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const fixtures=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id='64000000-0000-4000-8000-000000000011',store='64000000-0000-4000-8000-000000000012',shipmentId='64000000-0000-4000-8000-000000000013',pickupId='64000000-0000-4000-8000-000000000014';
const location={id:pickupId,store_id:store,name:'Kho Đà Nẵng',shop_id:123,environment:'staging',enabled:true,version:0,address:{recipient_name:'Kho',phone:'0900000000',line1:'123 Test',ward:'Hải Châu',district:'Hải Châu',city:'Đà Nẵng'}};
const shipment={id:shipmentId,order_id:id,store_id:store,leg:'OUTBOUND',provider:'GHN',status:'READY_FOR_PICKUP',tracking_code:'GHN-DEMO-01',version:1,created_at:'2026-11-04T00:00:00Z',environment:'staging',cod_vnd:120000,label_available:true,events:[]};
async function setup(page:Page,role:'STORE_OWNER'|'CUSTOMER'|'ADMIN',initial:Array<typeof shipment & {provider_status?:string}> = [],options:{mode?:string;status?:string;locations?:any[]}={}) {
  let shipments:any[]=initial;
  const order={...fixtures.getStoreOrder.response,id,store_id:store,status:options.status??'PROCESSING',version:0,shipping_mode:options.mode??'GHN',payment_method:'COD',payment_status:'PENDING',items:[],amounts:{goods_vnd:100000,shipping_vnd:20000,store_discount_vnd:0,platform_discount_vnd:0,payable_vnd:120000}};
  const writes:any[]=[],shipmentReads:URLSearchParams[]=[],consoleErrors:string[]=[];page.on('pageerror',e=>consoleErrors.push(e.message));
  await page.route('**/api/v1/**',route=>{
    const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1','');
    const json=(value:any)=>route.fulfill({json:value});
    if(path==='/auth/login'||path==='/auth/refresh')return route.fulfill({json:{...fixtures.login.response,context:{user_id:id,roles:[role],role_permissions:role==='ADMIN'?['platform.admin']:[],token_version:0,...(role==='STORE_OWNER'?{store_membership:{store_id:store,role:'OWNER',status:'ACTIVE',permissions:[]}}:{})}},headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});
    if(path==='/store/orders'||path==='/admin/orders')return json({items:[order],total:1,page:1,size:20});
    if(path==='/store/orders/'+id||path==='/me/orders/'+id)return json(order);
    if(path==='/store/orders/'+id+'/shipping'&&req.method()==='POST'){
      writes.push(req.postDataJSON());shipments=[{...shipment,provider:order.shipping_mode==='PLATFORM'?'PLATFORM':'GHN',tracking_code:order.shipping_mode==='PLATFORM'?'DLV-DEMO-01':shipment.tracking_code}];order.version++;return json(shipments[0]);
    }
    if(path==='/store/orders/'+id+'/shipping')return json({mode:order.shipping_mode,items:shipments,locations:options.locations??[location],booking_enabled:true});
    if(path==='/me/orders/'+id+'/shipping')return json({mode:'GHN',items:shipments});
    if(path==='/admin/shipping/shipments'||path==='/store/shipping/shipments'){
      const params=new URL(req.url()).searchParams;
      shipmentReads.push(params);
      const size=Number(params.get('size')??20),page=Number(params.get('page')??1);
      const items=shipments.filter(s=>(!params.has('order_id')||s.order_id===params.get('order_id'))&&(!params.has('status')||s.status===params.get('status')));
      return json({items:items.slice((page-1)*size,page*size),page,size,total:items.length});
    }
    if(path.endsWith('/actions')){
      const body=req.postDataJSON();writes.push(body);
      const states:Record<string,string>={PICK_UP:'PICKED_UP',OUT_FOR_DELIVERY:'OUT_FOR_DELIVERY',DELIVER:'DELIVERED'};
      shipments=shipments.map(item=>({...item,version:item.version+1,...(body.courier_name?{courier_name:body.courier_name}:{}),...(states[body.action]?{status:states[body.action]}:{})}));
      return json(shipments[0]);
    }
    if(path.endsWith('/commands')){writes.push(req.postDataJSON());shipments=shipments.map(s=>({...s,pending_command:req.postDataJSON().kind,pending_command_status:'PENDING'}));return json(shipments[0]);}
    if(path==='/admin/shipping/connection')return json({provider:'GHN',environment:'staging',configured:false,booking_enabled:false,cod_verification_enabled:false});
    if(path==='/admin/shipping/locations')return json({items:[]});
    if(path==='/admin/stores')return json({items:[{id:store,name:'Shop Demo'}],total:1,page:1,size:100});
    if(path==='/me/notifications')return json({items:[],page:1,size:20,total:0,unread_count:0});
    if(path.endsWith('/unread-count'))return json({unread_total:0});
    if(path==='/me/cart')return json({items:[]});
    return json({items:[],total:0,page:1,size:20});
  });
  await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('shipping@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Test-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('heading',{name:'Đã đăng nhập'})).toBeVisible();
  return {writes,shipmentReads,consoleErrors};
}

test('shipment lookup searches beyond the first API batch and opens the matching order', async ({page},info) => {
  const delivered = {...shipment,status:'DELIVERED',tracking_code:'GHN-OLDER-71',label_available:false,cod_vnd:0};
  const recent = Array.from({length:100}, (_,index) => ({...shipment,
    id:`65000000-0000-4000-8000-${String(index).padStart(12,'0')}`,
    order_id:`65000000-0000-4000-8000-${String(index + 100).padStart(12,'0')}`,
    tracking_code:`GHN-RECENT-${index}`,label_available:false,
  }));
  const state = await setup(page,'STORE_OWNER',[...recent,delivered]);
  await page.goto('/seller/shipping');
  const queue=page.getByRole('region',{name:'Danh sách vận đơn'});
  await expect(queue.getByRole('button',{name:'Trang sau'})).toBeEnabled();
  const search=queue.getByRole('searchbox',{name:'Mã đơn hoặc mã vận đơn'});
  await search.fill('ghn-older-71');
  await search.press('Enter');
  await expect(queue.getByText(delivered.tracking_code,{exact:true})).toBeVisible();
  await expect(queue.getByText('Đã giao',{exact:true})).toBeVisible();
  await expect(queue.getByRole('button',{name:'Trang sau'})).toHaveCount(0);
  expect(state.shipmentReads.some(params=>params.get('size')==='100'&&params.get('page')==='2')).toBe(true);
  await queue.getByRole('button',{name:'Chuẩn bị lấy hàng',exact:true}).click();
  await expect(queue.getByText('Không tìm thấy vận đơn phù hợp.')).toBeVisible();
  await expect(queue.getByText(/0 kết quả/)).toHaveCount(0);
  await queue.getByRole('button',{name:'Đã giao / đã nhận',exact:true}).click();
  await search.fill('#00000011');
  await search.press('Enter');
  await expect.poll(()=>Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({shipment_status:'delivered',shipment_q:'00000011'});
  const link = queue.getByRole('link',{name:'#00000011',exact:true});
  await expect(link).toBeVisible();
  for (const width of [1280,390]) {
    await page.setViewportSize({width,height:844});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    // A responsive layout change can remount the table during the scroll.
    await expect(async () => {
      await queue.getByRole('table').scrollIntoViewIfNeeded({timeout:1500});
      await expect(queue.getByRole('cell',{name:'Đã giao',exact:true})).toBeInViewport({timeout:1500});
    }).toPass({timeout:6000});
    await queue.screenshot({path:info.outputPath(`shipping-queue-${width}.png`)});
  }
  await link.click();
  await expect(page.getByRole('region',{name:'Xử lý đơn Store',exact:true})).toBeVisible();
  expect(state.writes).toEqual([]);
});

test('carrier-managed orders with no return case point to shipment lookup', async ({page}) => {
  const state = await setup(page,'STORE_OWNER',[shipment],{mode:'PLATFORM',status:'SHIPPED'});
  await page.goto('/seller/delivery-returns');
  await expect(page.getByText('Chưa có yêu cầu nào.')).toBeVisible();
  await page.goto('/seller/delivery-returns?order_id='+id);
  await expect(page.getByText('Chưa có kiện chuyển hoàn',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Ghi nhận giao thất bại',exact:true})).toHaveCount(0);
  await page.getByRole('link',{name:'Xem vận đơn'}).click();
  await expect(page.getByText(shipment.tracking_code,{exact:true})).toBeVisible();
  expect(state.shipmentReads.some(params=>params.get('order_id')===id)).toBe(true);
  expect(state.writes).toEqual([]);
});

test('admin shipment order link opens the matching admin order details', async ({page}) => {
  await setup(page,'ADMIN',[shipment]);
  await page.goto('/admin?tab=shipping');
  await page.getByRole('link',{name:'#00000011',exact:true}).click();
  await expect(page).toHaveURL(/tab=orders/);
  await expect(page.getByRole('dialog',{name:`Chi tiết đơn ${id}`,exact:true})).toBeVisible();
});
for(const width of [1280,390])test('seller books a parcel and cannot mark delivery manually at '+width,async({page})=>{
  await page.setViewportSize({width,height:900});const state=await setup(page,'STORE_OWNER');
  await page.goto('/seller/orders');await page.getByRole('button',{name:/^Xem chi tiết đơn/}).filter({visible:true}).click();
  await expect(page.getByRole('button',{name:'Bàn giao'})).toHaveCount(0);
  await page.getByLabel('Khối lượng (g)',{exact:true}).fill('600');await page.getByLabel('Dài (cm)',{exact:true}).fill('25');await page.getByLabel('Rộng (cm)',{exact:true}).fill('20');await page.getByLabel('Cao (cm)',{exact:true}).fill('8');
  await page.screenshot({path:'test-results/shipping-booking-'+width+'.png',fullPage:true});
  await page.getByRole('button',{name:'Đặt lịch',exact:true}).click();
  await expect(page.getByText('GHN-DEMO-01',{exact:true})).toBeVisible();expect(state.writes).toHaveLength(1);expect(state.writes[0]).toMatchObject({weight:600,length:25,width:20,height:8,pickup_location_id:pickupId});
  expect(state.consoleErrors).toEqual([]);
});
test('failed delivery can request redelivery and waits for carrier acknowledgement',async({page})=>{
  const state=await setup(page,'STORE_OWNER',[{...shipment,status:'RETURN_PENDING',provider_status:'waiting_to_return'}] as never[]);
  await page.clock.install();
  await page.goto('/seller/shipping?shipment_status=attention');await page.getByRole('button',{name:'Giao lại'}).click();await expect(page.getByText('Đang gửi yêu cầu tới hãng.')).toBeVisible();await expect(page.getByRole('button',{name:'Giao lại'})).toBeDisabled();expect(state.writes[0].kind).toBe('REDELIVER');
  const reads=state.shipmentReads.length;
  await page.clock.fastForward(21000);
  await expect.poll(()=>state.shipmentReads.length).toBeGreaterThan(reads);
});

for(const width of [1024,1280,1440,390])test('Delivery orders require pickup booking and wait for carrier instead of seller completion at '+width,async({page})=>{
  await page.setViewportSize({width,height:900});const state=await setup(page,'STORE_OWNER',[],{mode:'PLATFORM'});
  await page.goto('/seller/orders');await page.getByRole('button',{name:/^Xem chi tiết đơn/}).filter({visible:true}).click();
  await expect(page.getByRole('heading',{name:'Chờ lấy hàng',level:1})).toBeVisible();
  // Only admins have a link to the carrier portal. Shops book through the order.
  await expect(page.locator('a[href^="/delivery/ops"]')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Bàn giao'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Hoàn tất đơn'})).toHaveCount(0);
  await expect(page.getByRole('spinbutton')).toHaveCount(0);
  await page.getByRole('button',{name:'Chuẩn bị hàng',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Chuẩn bị hàng'}),book=dialog.getByRole('button',{name:'Xác nhận',exact:true});
  await expect(dialog).toContainText('123 Test');
  await expect(book).toBeDisabled();
  const parcel=dialog.getByRole('radio',{name:width===390?/^Hàng to/:/^Hàng nhỏ/});
  await expect(parcel).toHaveAccessibleName(width===390?/5\.000 g · 50×35×30 cm/:/500 g · 20×15×8 cm/);
  const boxes=await dialog.locator('label:has(input[name="parcel-size"])').evaluateAll(labels=>labels.map(label=>{const {top,width,height}=label.getBoundingClientRect();return {top,width,height};}));
  expect(boxes).toHaveLength(2);
  if(width>=1024)expect(boxes[1].top).toBe(boxes[0].top);
  expect(boxes[1].height).toBe(boxes[0].height);
  await parcel.check();
  if(width===390)await dialog.getByLabel('Lưu ý').fill('Hàng dễ vỡ');
  await expect(book).toBeEnabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:'test-results/shipping-required-'+width+'.png',fullPage:true});
  await book.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status').filter({hasText:'Đã gọi lấy hàng'})).toBeVisible();
  await expect(page.getByText('# DLV-DEMO-01',{exact:true})).toBeVisible();expect(state.writes).toHaveLength(1);expect(state.consoleErrors).toEqual([]);
  expect(state.writes[0]).toMatchObject(width===390
    ? {weight:5000,length:50,width:35,height:30,note:'Hàng dễ vỡ'}
    : {weight:500,length:20,width:15,height:8,note:''});
});

test('order actions stay visible while scrolling and an order opens on its own page with a way back',async({page})=>{
  await page.setViewportSize({width:1024,height:768});
  await setup(page,'STORE_OWNER',[],{mode:'PLATFORM'});
  await page.goto('/seller/orders');
  const table=page.getByRole('region',{name:/Danh sách đơn hàng, cuộn ngang/});
  const opener=table.getByRole('button',{name:/^Xem chi tiết đơn/});
  const fits=()=>opener.evaluate(button=>{
    const wrapper=button.closest('.order-queue-table')!;
    const rect=button.getBoundingClientRect(),bounds=wrapper.getBoundingClientRect();
    return rect.left>=bounds.left&&rect.right<=Math.min(bounds.right,innerWidth);
  });
  await expect.poll(fits).toBe(true);
  await table.evaluate(element=>{element.scrollLeft=element.scrollWidth;});
  await expect.poll(fits).toBe(true);
  await page.setViewportSize({width:1280,height:720});
  await expect(page.locator('.seller-chat-launcher')).toHaveCount(0);
  await expect(page.getByRole('complementary',{name:'Menu Shop'}).getByRole('link',{name:'Tin nhắn'})).toBeVisible();
  await opener.focus();await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/seller\/orders\/[^/?]+$/);
  await expect(page.getByRole('region',{name:'Xử lý đơn Store',exact:true})).toBeVisible();
  await page.getByRole('link',{name:/^(Danh sách đơn hàng|Tất cả|Đơn hàng)$/}).filter({visible:true}).first().click();
  await expect(table).toBeVisible();
});

test('missing Delivery pickup blocks booking without offering manual shipping',async({page})=>{
  await setup(page,'STORE_OWNER',[],{mode:'PLATFORM',locations:[]});
  await page.goto('/seller/orders');await page.getByRole('button',{name:/^Xem chi tiết đơn/}).filter({visible:true}).click();
  await page.getByRole('button',{name:'Chuẩn bị hàng',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Chuẩn bị hàng'});
  await expect(dialog.getByRole('alert')).toContainText('Shop chưa có địa chỉ lấy hàng hoạt động.');
  await expect(dialog.getByRole('button',{name:'Xác nhận',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Bàn giao'})).toHaveCount(0);
});
test('admin can prepare a warehouse but cannot enable an unconfigured carrier',async({page})=>{
  await setup(page,'ADMIN');await page.goto('/admin?tab=shipping');await page.getByText(/^Kho lấy hàng/).click();await page.getByText('Thêm kho GHN',{exact:true}).click();
  await expect(page.getByRole('checkbox',{name:'Áp dụng GHN cho đơn mới của Shop'})).toBeDisabled();
  await expect(page.getByText('Có thể lưu kho trước.',{exact:false})).toBeVisible();
  await page.screenshot({path:'test-results/shipping-admin.png',fullPage:true});
});

test('PBL6 opens the separate delivery portal and cannot dispatch locally',async({page})=>{
  await setup(page,'ADMIN',[{...shipment,provider:'PLATFORM',tracking_code:'DLV-TEST',label_available:false}] as never[]);
  await page.goto('/admin?tab=shipping');
  await expect(page.getByRole('link',{name:'Trang giao hàng ↗',exact:true})).toHaveAttribute('href','/delivery/ops');
  await expect(page.getByRole('link',{name:/Mở cổng điều phối/})).toHaveAttribute('href','/delivery/ops?tracking=DLV-TEST');
  await expect(page.getByRole('button',{name:'Đã lấy hàng',exact:true})).toHaveCount(0);
});

for(const width of [1280,390])test('Delivery merchant requests stay pending until the independent carrier confirms at '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  const state=await setup(page,'STORE_OWNER',[{...shipment,provider:'PLATFORM',status:'DELIVERY_ATTEMPT_FAILED',tracking_code:'DLV-DEMO-01',label_available:false}] as never[]);
  await page.goto('/seller/shipping');
  await expect(page.getByRole('button',{name:'Giao lại',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Chuyển hoàn',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Hủy lịch',exact:true})).toHaveCount(0);
  await page.screenshot({path:'test-results/shipping-delivery-merchant-'+width+'.png',fullPage:true});
  await page.getByRole('button',{name:'Giao lại',exact:true}).click();
  await expect(page.getByText('Đang gửi yêu cầu tới hãng.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Giao lại',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Chuyển hoàn',exact:true})).toBeDisabled();
  expect(state.writes).toHaveLength(1);expect(state.writes[0]).toMatchObject({kind:'REDELIVER',expected_version:1});
  expect(state.consoleErrors).toEqual([]);
});

for(const scenario of [
  {status:'READY_FOR_PICKUP',button:'Hủy lịch',kind:'CANCEL'},
  {status:'CREATE_FAILED',button:'Hủy yêu cầu',kind:'CANCEL'},
  {status:'DELIVERY_ATTEMPT_FAILED',button:'Chuyển hoàn',kind:'RETURN'},
])test('Delivery supports merchant '+scenario.status,async({page})=>{
  const state=await setup(page,'STORE_OWNER',[{...shipment,provider:'PLATFORM',tracking_code:scenario.status==='CREATE_FAILED'?undefined:'DLV-DEMO-01',status:scenario.status,label_available:false,...(scenario.status==='CREATE_FAILED'?{last_error:'DELIVERY_CREATE_REJECTED'}:{})}] as never[]);
  await page.goto('/seller/shipping');
  if(scenario.status==='CREATE_FAILED')await expect(page.getByText('Chưa tạo được kiện.',{exact:false})).toBeVisible();
  if(scenario.status==='READY_FOR_PICKUP')await page.getByText('Thao tác khác').click();
  await page.getByRole('button',{name:scenario.button,exact:true}).click();
  if(scenario.status!=='CREATE_FAILED'){
    expect(state.writes).toHaveLength(0);
    await expect(page.getByRole('dialog')).toContainText('DLV-DEMO-01');
    await page.getByRole('button',{name:scenario.kind==='RETURN'?'Xác nhận chuyển hoàn':'Xác nhận hủy lịch'}).click();
  }
  await expect.poll(()=>state.writes.length).toBe(1);
  expect(state.writes).toHaveLength(1);expect(state.writes[0].kind).toBe(scenario.kind);
});

test('D-282 attention includes a delivered parcel with a reconciliation error on page two',async({page})=>{
 const normal=Array.from({length:100},(_,i)=>({...shipment,status:'DELIVERED',tracking_code:'OK-'+i,id:'65000000-0000-4000-8000-'+String(i).padStart(12,'0')}))
 const issue={...shipment,status:'DELIVERED',tracking_code:'LATE-COD',last_error:'COD_ON_CLOSED_ORDER'}
 const m=await setup(page,'ADMIN',[...normal,issue])
 await page.goto('/admin?tab=shipping')
 await page.getByRole('navigation',{name:'Nhóm trạng thái vận đơn'}).getByRole('button',{name:'Cần xử lý',exact:true}).click()
 await expect(page.getByText('LATE-COD',{exact:true})).toBeVisible()
 await expect(page.getByText('OK-0',{exact:true})).toHaveCount(0)
 expect(m.shipmentReads.some(r=>r.get('page')==='2')).toBe(true)
})
test('D-244 D-245 remote search distinguishes identical store names',async({page})=>{
 await setup(page,'ADMIN')
 const shops=[{id:store,name:'Gấu Trúc',status:'ACTIVE',owner_display_name:'Chủ A'},{id, name:'Gấu Trúc',status:'LOCKED',owner_display_name:'Chủ B'}]
 await page.route('**/api/v1/admin/stores**',r=>{
   const q=new URL(r.request().url()).searchParams
   const items=q.get('q')==='Gấu Trúc'?shops:shops.filter(s=>s.id===q.get('ids'))
   return r.fulfill({json:{items,total:items.length||125,page:1,size:20}})
 })
 await page.goto('/admin?tab=shipping')
 await page.getByText(/^Kho lấy hàng/).click()
 await page.getByText('Thêm kho PBL6',{exact:true}).click()
 const picker=page.locator('.shipping-store-picker').first()
 await picker.getByRole('searchbox').fill('Gấu Trúc')
 const select=picker.locator('select')
 await expect(select).toContainText('#00000011 · Đã khóa')
 await expect(select).toContainText('#00000012 · Đang hoạt động')
 await select.selectOption(id)
 await expect(picker.getByRole('status')).toContainText('Chủ B')
})

const dispute={id:shipmentId,order_id:id,status:'APPROVED',reason:'Sai màu',type:'EXCHANGE',amount_vnd:120000,payment_method:'COD',fault_party:'DISPUTED',version:1,admin_context:{store_id:store,customer_user_id:id},items:[],created_at:'2026-11-01T08:00:00Z',updated_at:'2026-11-01T08:00:00Z'}
test('D-214 D-249 open disputes are counted and both exchange rulings allocate fees',async({page})=>{
 await setup(page,'ADMIN')
 await page.route('**/api/v1/admin/returns**',r=>{
   const items=[dispute,{...dispute,id:store,status:'COMPLETED'},{...dispute,id,fault_party:'STORE'}]
   return r.fulfill({json:{items,page:1,total:3,size:50}})
 })
 await page.route('**/api/v1/admin/users**',r=>r.fulfill({json:{items:[{id,user_id:id,email:'test@example.test',display_name:'Khách'}],total:1,page:1,size:100}}))
 await page.goto('/admin')
 const link=page.getByRole('link',{name:/Tranh chấp chờ phán quyết/})
 await expect(link.locator('strong')).toHaveText('1')
 await link.click()
 const requests=page.getByRole('table',{name:'Bảng tóm tắt yêu cầu đổi trả'})
 await expect(requests.locator('tbody')).toHaveCount(1)
 await requests.getByRole('link',{name:'Phán quyết'}).click()
 const radios=page.locator('.admin-dispute-verdict')
 await expect(radios.locator('input:checked')).toHaveCount(0)
 await expect(page.getByRole('button',{name:'Lưu phán quyết'})).toBeDisabled()
 await radios.getByRole('radio',{name:/Shop chịu phí cả hai chặng đổi hàng/}).check()
 await radios.getByRole('radio',{name:/khách chịu phí đổi hàng/}).check()
 await expect(radios).not.toContainText('hoàn')
})
test('D-182 incomplete store lookup cannot claim an empty result',async({page})=>{
 await setup(page,'ADMIN')
 await page.route('**/api/v1/admin/returns**',r=>r.fulfill({json:{items:[dispute],page:1,total:1,size:50}}))
 await page.route('**/api/v1/admin/stores**',r=>r.fulfill({status:503,json:{code:'DOWN',message:'Tạm ngừng'}}))
 await page.goto('/admin?tab=returns&q=shop52')
 await expect(page.getByText(/Chưa tra được tên Shop/)).toBeVisible()
 await expect(page.getByText(/Không có yêu cầu đổi trả nào phù hợp/)).toHaveCount(0)
})
test('D-252 D-181 admin sees the wallet and partial refund',async({page})=>{
 await setup(page,'ADMIN',[shipment])
 const order={...fixtures.getStoreOrder.response,id,store_id:store,status:'COMPLETED',payment_method:'SANDBOX',paid_via:'WALLET',payment_status:'REFUNDED',refund_status:'SUCCEEDED',refunded_vnd:40000,amounts:{goods_vnd:100000,shipping_vnd:20000,store_discount_vnd:0,platform_discount_vnd:0,payable_vnd:120000}}
 await page.route('**/api/v1/admin/orders**',r=>r.fulfill({json:{items:[order],page:1,size:20,total:1}}))
 await page.goto('/admin?tab=shipping')
 await page.getByRole('link',{name:'#00000011',exact:true}).click()
 const dialog=page.getByRole('dialog')
 await expect(dialog).toContainText('Ví PBL6')
 await expect(dialog).toContainText(/40\.000\s?₫ \/ 120\.000\s?₫/)
})
test('D-157 seller COD shows the partial amount refunded',async({page})=>{
 await setup(page,'STORE_OWNER')
 const order={...fixtures.getStoreOrder.response,id,store_id:store,status:'COMPLETED',payment_method:'COD',payment_status:'REFUNDED',refund_status:'SUCCEEDED',refunded_vnd:40000,amounts:{goods_vnd:100000,shipping_vnd:20000,store_discount_vnd:0,platform_discount_vnd:0,payable_vnd:120000}}
 await page.route('**/api/v1/store/orders/'+id,r=>r.fulfill({json:order}))
 await page.goto('/seller/orders/'+id)
 await expect(page.locator('.ship-order-payment .packing-list-heading').getByText('COD · Đã hoàn 40.000₫', {exact: true})).toBeVisible()
})

for (const role of ['CUSTOMER','STORE_OWNER'] as const) test('D-216 delivered orders ignore stale cancellation actions for '+role,async({page})=>{
  await setup(page,role)
  const customer=role==='CUSTOMER'
  const order={...fixtures.getStoreOrder.response,id,store_id:store,status:'COMPLETED',shipping_mode:'PLATFORM',shipping_delivered_at:new Date().toISOString(),
    cancel_request:{status:'REQUESTED',reason:'Đổi ý',requested_at:new Date().toISOString(),respond_by:new Date(Date.now()+86400000).toISOString()}}
  await page.route('**/api/v1/'+(customer?'me':'store')+'/orders/'+id,r=>r.fulfill({json:order}))
  await page.goto((customer?'/customer':'/seller')+'/orders/'+id)
  await expect(page.getByText(/Hoàn tất|Đã giao|Hoàn thành/).first()).toBeVisible()
  await expect(page.getByText(/Shop trả lời trước|Trả lời trước|Khách yêu cầu hủy/)).toHaveCount(0)
  await expect(page.getByRole('button',{name:'Đồng ý hủy'})).toHaveCount(0)
})
test('D-216 seller must resolve cancellation before booking a pickup',async({page})=>{
  await setup(page,'STORE_OWNER')
  const order={...fixtures.getStoreOrder.response,id,store_id:store,status:'PROCESSING',shipping_mode:'GHN',shipping_delivered_at:undefined,completed_at:undefined,
    cancel_request:{status:'REQUESTED',reason:'Đổi ý',requested_at:new Date().toISOString(),respond_by:new Date(Date.now()+86400000).toISOString()}}
  await page.route('**/api/v1/store/orders/'+id,r=>r.fulfill({json:order}))
  await page.goto('/seller/orders/'+id)
  await expect(page.getByRole('button',{name:'Đồng ý hủy'})).toBeVisible()
  await expect(page.getByRole('region',{name:'Thông tin vận chuyển'})).toBeVisible()
  await expect(page.getByRole('button',{name:'Đặt lịch'})).toHaveCount(0)
})

test('D-112 D-225 stale uses the latest event and COD excludes remitted parcels',async({page})=>{
  const lastWeek=new Date(Date.now()-8*86400000).toISOString();
  const now=new Date().toISOString();
  await setup(page,'ADMIN',[
    {...shipment,created_at:lastWeek},
    {...shipment,id:pickupId,tracking_code:'RECENT',created_at:lastWeek,events:[{status:'IN_TRANSIT',occurred_at:now}]},
    {...shipment,id:store,tracking_code:'UNPAID',status:'DELIVERED',cod_collected_at:lastWeek},
    {...shipment,id,tracking_code:'PAID',status:'DELIVERED',cod_collected_at:lastWeek,cod_remitted_at:now},
  ] as never[]);
  await page.goto('/admin?tab=shipping');
  const group=page.getByRole('navigation',{name:'Nhóm trạng thái vận đơn'});
  await expect(page.getByText(/COD .*Đã nộp/)).toBeVisible();
  await group.getByRole('button',{name:'COD chờ nộp',exact:true}).click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tbody')).toContainText('UNPAID');
  await group.getByRole('button',{name:'Lâu chưa cập nhật',exact:true}).click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tbody')).toContainText('GHN-DEMO-01');
  await page.getByLabel('Thời gian chưa cập nhật').selectOption('14');
  await expect(page.getByText('Không tìm thấy vận đơn phù hợp.')).toBeVisible();
});

test('D-374 D-380 D-385 one pickup editor, confirm dirty cancel, omit obsolete district',async({page})=>{
  await setup(page,'ADMIN');
  const writes:any[]=[];
  await page.route('**/api/v1/admin/shipping/locations',r=>{
    if(r.request().method()==='GET')return r.fulfill({json:{items:[{...location,provider:'GHN',enabled:false}]}});
    writes.push(r.request().postDataJSON());
    return r.fulfill({json:location});
  });
  await page.goto('/admin?tab=shipping');
  await page.getByText(/^Kho lấy hàng/).click();
  await page.getByRole('button',{name:'Thêm kho GHN'}).click();
  await page.getByRole('button',{name:'Hủy',exact:true}).click();
  await page.getByRole('button',{name:/^Chỉnh sửa kho/}).click();
  await expect(page.getByRole('button',{name:/Thêm kho/})).toHaveCount(0);
  await page.getByLabel('Tên kho').fill('Kho mới');
  await page.getByRole('button',{name:'Hủy',exact:true}).click();
  await page.getByRole('dialog').getByText('Quay lại').click();
  await expect(page.getByLabel('Tên kho')).toHaveValue('Kho mới');
  await page.getByLabel('Địa chỉ mới có').check();
  await expect(page.getByLabel(/Quận . huyện/)).toHaveCount(0);
  await page.getByRole('button',{name:'Lưu thay đổi'}).click();
  await expect.poll(()=>writes.length).toBe(1);
  expect(writes[0].address.new_address).toBe(true);
  expect(writes[0].address).not.toHaveProperty('district');
});

test('D-496 D-497 D-498 protect drafts and compare a conflicting warehouse before saving again',async({page})=>{
  await setup(page,'ADMIN');
  const {shop_id,...warehouse}=location;
  const versions:number[]=[];
  await page.route('**/api/v1/admin/shipping/locations',r=>r.fulfill({json:{items:[
    {...warehouse,name:versions.length?'Kho thay đổi':'Kho gốc',version:versions.length,provider:'PLATFORM',environment:'production'}
  ]}}));
  await page.route('**/api/v1/admin/shipping/platform/locations',r=>{
    versions.push(r.request().postDataJSON().expected_version);
    return r.fulfill({status:409,json:{code:'VERSION_CONFLICT',message:'Kho đã thay đổi.'}});
  });
  await page.goto('/admin?tab=shipping');
  await page.getByText(/^Kho lấy hàng/).click();
  await expect(page.getByRole('region',{name:'Danh sách kho lấy hàng'})).toContainText('Shop Demo');
  await page.getByRole('button',{name:/^Chỉnh sửa kho/}).click();
  await page.getByLabel('Tên kho').fill('Bản sửa');
  let warned=false;
  page.once('dialog',dialog=>{warned=true;void dialog.dismiss();});
  await page.getByRole('link',{name:'Shop',exact:true}).first().click();
  await expect.poll(()=>warned).toBe(true);
  await expect(page.getByLabel('Tên kho')).toHaveValue('Bản sửa');
  const save=page.getByRole('button',{name:'Lưu thay đổi'});
  await save.click();
  await expect(page.getByText(/Bản đang lưu · Kho thay đổi/)).toBeVisible();
  await expect(save).toBeDisabled();
  await page.getByRole('button',{name:'Giữ bản nhập để sửa tiếp'}).click();
  await save.click();
  await expect.poll(()=>versions).toEqual([0,1]);
});
test('D-497 lost save acknowledgement reads back the same warehouse without resending',async({page})=>{
  await setup(page,'ADMIN');
  const {shop_id,...warehouse}=location;
  let writes=0;
  await page.route('**/api/v1/admin/shipping/locations',r=>r.fulfill({json:{items:[
    {...warehouse,name:writes?'Bản vừa lưu':'Kho gốc',version:writes,provider:'PLATFORM',environment:'production'}
  ]}}));
  await page.route('**/api/v1/admin/shipping/platform/locations',r=>{writes++;return r.abort();});
  await page.goto('/admin?tab=shipping');
  await page.getByText(/^Kho lấy hàng/).click();
  await page.getByRole('button',{name:/^Chỉnh sửa kho/}).click();
  await page.getByLabel('Tên kho').fill('Bản vừa lưu');
  await page.getByRole('button',{name:'Lưu thay đổi'}).click();
  await expect(page.getByRole('button',{name:/^Chỉnh sửa kho/})).toBeVisible();
  await expect(page.getByRole('button',{name:'Chỉnh sửa kho Bản vừa lưu',exact:true})).toBeVisible();
  expect(writes).toBe(1);
});
test('D-490 Enter in store search cannot create a warehouse for the previous store',async({page})=>{
  await setup(page,'ADMIN');
  let writes=0;
  await page.route('**/api/v1/admin/shipping/platform/locations',r=>{writes++;return r.fulfill({json:{}});});
  await page.goto('/admin?tab=shipping');
  await page.getByText(/^Kho lấy hàng/).click();
  await page.getByRole('button',{name:'Thêm kho PBL6'}).click();
  const picker=page.locator('.shipping-store-picker');
  await picker.locator('select').selectOption(store);
  for(const [key,value] of Object.entries({'Tên kho':'Kho A','Người bàn giao':'An','Điện thoại':'0900000000','Địa chỉ kho':'12 Test','Tỉnh / thành phố':'Huế','Phường / xã':'A'})){
    await page.locator('.admin-pickups').getByLabel(key,{exact:true}).fill(value);
  }
  const save=page.getByRole('button',{name:'Tạo kho',exact:true});
  await expect(save).toBeEnabled();
  await picker.getByRole('searchbox').press('Enter');
  await picker.getByRole('searchbox').fill('Shop khác');
  await picker.getByRole('searchbox').press('Enter');
  await expect(picker.locator('select')).toHaveValue('');
  await expect(save).toBeDisabled();
  expect(writes).toBe(0);
});
for(const sameId of [true,false])test('D-489 D-494 re-confirm changed pickup without losing parcel, same id='+sameId,async({page})=>{
  await setup(page,'STORE_OWNER',[],{mode:'PLATFORM'});
  const writes:any[]=[];
  await page.route('**/api/v1/store/orders/*/shipping',r=>{
    if(r.request().method()==='POST'){
      writes.push(r.request().postDataJSON());
      return r.fulfill({status:409,json:{code:'PICKUP_CHANGED',message:'Kho đã thay đổi.'}});
    }
    const next={...location,id:sameId?pickupId:shipmentId,version:1,name:'Kho mới'};
    return r.fulfill({json:{mode:'PLATFORM',locations:[writes.length?next:location],items:[],booking_enabled:true,pickup_version_required:true}});
  });
  await page.goto('/seller/orders/'+id);
  await page.getByRole('button',{name:'Chuẩn bị hàng',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Chuẩn bị hàng'});
  await dialog.getByRole('radio',{name:/^Hàng to/}).check();
  await dialog.getByLabel('Lưu ý').fill('Hàng dễ vỡ');
  await dialog.getByRole('button',{name:'Xác nhận',exact:true}).click();
  // Nothing is sent again until the Shop has read why and presses retry.
  await expect(dialog.getByRole('alert')).toContainText('Kho đã thay đổi.');
  expect(writes).toHaveLength(1);
  await expect(dialog.getByRole('radio',{name:/^Hàng to/})).toBeChecked();
  await expect(dialog.getByLabel('Lưu ý')).toHaveValue('Hàng dễ vỡ');
  await dialog.getByRole('button',{name:'Thử lại 1 đơn'}).click();
  await expect.poll(()=>writes.length).toBe(2);
  expect(writes[0].expected_pickup_version).toBe(0);
  expect(writes[1]).toMatchObject({expected_pickup_version:1,pickup_location_id:sameId?pickupId:shipmentId,weight:5000,note:'Hàng dễ vỡ'});
});
test('D-297 booking conflict requires reading the shipment again',async({page})=>{
  await setup(page,'STORE_OWNER',[],{mode:'PLATFORM'});
  const calls:string[]=[];
  await page.route('**/api/v1/store/orders/'+id,r=>{calls.push('read');return r.fallback();});
  await page.route('**/api/v1/store/orders/*/shipping',r=>{
    if(r.request().method()!=='POST')return r.fallback();
    calls.push('book');
    return r.fulfill({status:409,json:{code:'ORDER_VERSION_CONFLICT',message:'Đơn vừa thay đổi.'}});
  });
  await page.goto('/seller/orders/'+id);
  await page.getByRole('button',{name:'Chuẩn bị hàng',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Chuẩn bị hàng'});
  await dialog.getByRole('radio',{name:/^Hàng nhỏ/}).check();
  await dialog.getByRole('button',{name:'Xác nhận',exact:true}).click();
  await expect(dialog.getByRole('alert')).toContainText('Đơn vừa thay đổi.');
  const before=calls.length;
  await dialog.getByRole('button',{name:'Thử lại 1 đơn'}).click();
  await expect.poll(()=>calls.slice(before)).toEqual(['read','book']);
});

test('desktop pickup checkbox aligns with the label', async ({page}) => {
  await setup(page, 'ADMIN');
  await page.goto('/admin?tab=shipping');
  await page.getByText(/^Kho lấy hàng/).click();
  await page.getByRole('button', {name:'Thêm kho PBL6'}).click();
  const toggle = page.getByRole('checkbox', {name:'Bật kho PBL6 Delivery'});
  await expect(toggle).toBeVisible();
  for (const [width, height] of [[1024,768],[1280,720],[1440,900]]) {
    await page.setViewportSize({width, height});
    const actions = page.locator('.pickup-actions');
    const cancel = (await actions.getByRole('button', {name:'Hủy'}).boundingBox())!;
    const save = (await actions.getByRole('button', {name:'Tạo kho'}).boundingBox())!;
    const row = (await actions.boundingBox())!;
    expect(cancel.x + cancel.width).toBeLessThan(save.x);
    expect([cancel.y, cancel.height]).toEqual([save.y, save.height]);
    expect(Math.abs(row.x + row.width - save.x - save.width)).toBeLessThanOrEqual(1);
    expect((await toggle.boundingBox())!.width).toBe(18);
    const [gap, offset] = await toggle.evaluate(el => {
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el.parentElement!.lastChild!);
      const text = range.getBoundingClientRect();
      return [text.left - box.right, Math.abs(text.y + text.height/2 - box.y - box.height/2)];
    });
    expect(gap).toBeGreaterThanOrEqual(7);
    expect(offset).toBeLessThanOrEqual(1);
  }
});
test('only a web address from the carrier becomes a label link',async({page})=>{
  await setup(page,'ADMIN',[shipment]);
  let url='javascript:alert(1)';
  await page.route('**/api/v1/admin/shipping/shipments/*/label',route=>route.fulfill({json:{url,expires_at:'2026-12-31T00:00:00Z'}}));
  await page.goto('/admin?tab=shipping');
  await page.getByRole('button',{name:'Lấy nhãn'}).first().click();
  await expect(page.getByText('Hãng trả về liên kết nhãn không hợp lệ')).toBeVisible();
  await expect(page.getByRole('link',{name:'In nhãn'})).toHaveCount(0);
  url='https://carrier.example.test/label/1';
  await page.getByRole('button',{name:'Lấy nhãn'}).first().click();
  await expect(page.getByRole('link',{name:'In nhãn'})).toHaveAttribute('href',url);
});
