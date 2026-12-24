import {test,expect,Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const f=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id='45000000-0000-4000-8000-000000000001';
async function setup(page:Page,{status='PENDING',conflict=false,missing=false,unavailable=false,lostAck=false}={}){
 let current={...f.getOwnOrder.response,id,status,completed_at:status==='COMPLETED'?new Date().toISOString():undefined,shipping_delivered_at:status==='COMPLETED'?new Date().toISOString():undefined,version:7,payment_method:'SANDBOX',payment_status:'SUCCEEDED',items:[{id,product_id:id,variant_id:id,product_snapshot:{title:'Actual purchased product'},quantity:2,unit_price_vnd:100000}],amounts:{goods_vnd:200000,shipping_vnd:15000,store_discount_vnd:10000,platform_discount_vnd:5000,payable_vnd:200000}};
 const writes:any[]=[],pages:string[]=[];
 await page.route('**/api/v1/**',route=>{const req=route.request(),url=new URL(req.url()),path=url.pathname;
  if(path.endsWith('/auth/login')||path.endsWith('/auth/refresh'))return route.fulfill({json:{...f.login.response,context:{user_id:id,roles:['CUSTOMER'],role_permissions:[],token_version:0}},headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});
  if(path==='/api/v1/me/orders'){pages.push(url.searchParams.get('page')!);return route.fulfill(unavailable?{status:503,json:{code:'DOWN',message:'Orders unavailable',details:[]}}:{json:{items:[current],page:Number(url.searchParams.get('page')),size:20,total:21}})}
  if(path==='/api/v1/me/orders/'+id)return route.fulfill(missing?{status:404,json:{code:'NOT_FOUND',message:'Order not found or outside ownership',details:[]}}:{json:current});
  if(path==='/api/v1/me/orders/'+id+'/cancel'){
   writes.push(req.postDataJSON());if(conflict)return route.fulfill({status:409,json:{code:'VERSION_CONFLICT',message:'Order version changed',details:[]}});
   current={...current,status:'CANCELLED',version:8,refund_status:'REQUESTED',timeline:[{status:'CANCELLED',actor_kind:'CUSTOMER',occurred_at:'2026-11-21T01:00:00Z',reason:req.postDataJSON().reason}]};if(lostAck)return route.fulfill({status:503,json:{code:'UNKNOWN_OUTCOME',message:'Chưa rõ hủy đã ghi hay chưa'}});return route.fulfill({json:current});
  }
  return route.fulfill({status:404,json:{code:'NOT_FOUND',message:'Unconfigured fixture',details:[]}});
 });
 await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('fixture@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('heading',{name:'Đã đăng nhập'})).toBeVisible();return {writes,pages,current,serverStatus:(status:string)=>{current={...current,status,version:current.version+1};}};
}
async function cancelWithReason(page:Page, reason:string) {
  await page.getByRole('button',{name:'Hủy đơn hàng',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Lý do hủy',exact:true});
  const submit=dialog.getByRole('button',{name:'Hủy đơn hàng',exact:true});
  await expect(submit).toBeDisabled();
  await dialog.getByRole('radio',{name:'Tôi không tìm thấy lý do hủy phù hợp',exact:true}).check();
  await dialog.getByLabel('Lý do của bạn').fill(reason);
  await submit.click();
  return dialog;
}
test('owned history is reachable, paginated and links to the real Order UUID',async({page})=>{
  const t=await setup(page);await page.getByRole('button',{name:'Menu tài khoản',exact:true}).click();await page.getByRole('navigation',{name:'Menu tài khoản'}).getByRole('link',{name:'Đơn hàng',exact:true}).click();await page.getByRole('button',{name:'Trang 2',exact:true}).click();await expect(page.getByText('21 kết quả')).toBeVisible();await expect.poll(()=>[...new Set(t.pages)]).toEqual(['1','2']);await page.getByRole('link',{name:'Xem chi tiết',exact:true}).click();await expect(page).toHaveURL(new RegExp('/customer/orders/'+id));await expect(page.getByText('Actual purchased product',{exact:true})).toBeVisible();await expect(page.getByText('ORD-001')).toHaveCount(0);
});

test('customer detail displays the full address and policy agreed at purchase without consulting the current address book',async({page})=>{
 await setup(page);const address={recipient_name:'Người nhận khi đặt',phone:'0901234567',line1:'123 Địa chỉ cũ, cổng B, tầng 15',ward:'Phường A',district:'Quận B',city:'Huế'},policy={version:'PLATFORM_2026_10_30',window_hours:168,full_refund_includes_original_shipping:true,fault_fee_rule:'STORE_IF_STORE_FAULT_CUSTOMER_IF_CHANGE_OF_MIND_ADMIN_IF_DISPUTED',return_address:{...address,line1:'456 Kho nhận trả đã chốt'}};let currentAddressReads=0;
 await page.route('**/api/v1/me/addresses**',route=>{currentAddressReads++;return route.fulfill({json:{items:[{...address,line1:'999 Địa chỉ hồ sơ mới'}]}});});await page.route('**/api/v1/me/orders/'+id,route=>route.fulfill({json:{...f.getOwnOrder.response,id,status:'CONFIRMED',address_snapshot:address,return_policy_snapshot:policy}}));await page.goto('/customer/orders/'+id);await expect(page.getByRole('region',{name:'Địa chỉ giao hàng',exact:true})).toContainText(address.line1);await page.getByText('Xem chính sách đổi trả đã chốt',{exact:true}).click();await expect(page.getByRole('region',{name:'Chính sách đổi trả đã chốt',exact:true})).toContainText('456 Kho nhận trả đã chốt');await expect(page.locator('main')).not.toContainText('999 Địa chỉ hồ sơ mới');expect(currentAddressReads).toBe(0);
});

test('historical customer detail explains missing address and policy instead of inventing current values',async({page})=>{
 await setup(page);await page.route('**/api/v1/me/orders/'+id,route=>route.fulfill({json:{...f.getOwnOrder.response,id,status:'CONFIRMED',address_snapshot:{},return_policy_snapshot:undefined}}));await page.goto('/customer/orders/'+id);await expect(page.getByRole('region',{name:'Địa chỉ giao hàng',exact:true})).toContainText('Chưa có đầy đủ thông tin địa chỉ người nhận.');await page.getByText('Xem chính sách đổi trả đã chốt',{exact:true}).click();await expect(page.locator('main')).toContainText('Áp dụng theo chính sách đổi trả tiêu chuẩn của sàn và gian hàng.');
});
test('customer cancellation shows the saved reason and keeps the refund pending after reload',async({page})=>{
 const t=await setup(page);await page.goto('/customer/orders/'+id);await cancelWithReason(page,'Muốn đặt lại sau');
 const summary=page.getByRole('region',{name:'Thông tin hủy đơn'});
 await expect(summary).toContainText('Người mua');await expect(summary).toContainText('Muốn đặt lại sau');
 await expect(page.getByText(/Đã yêu cầu hoàn, chưa xác nhận/)).toBeVisible();
 expect(t.writes).toEqual([{expected_version:7,reason:'Muốn đặt lại sau'}]);
 await page.reload();await expect(summary).toContainText('Muốn đặt lại sau');
 await expect(page.getByRole('button',{name:'Hủy đơn hàng',exact:true})).toHaveCount(0);
});
test('409 keeps the cancellation reason and requires a reload before another write',async({page})=>{
 const t=await setup(page,{conflict:true});await page.goto('/customer/orders/'+id);
 const dialog=await cancelWithReason(page,'Giữ lại bản nháp');await expect(dialog.getByRole('alert')).toContainText('Order version changed');
 await expect(dialog.getByLabel('Lý do của bạn')).toHaveValue('Giữ lại bản nháp');
 await expect(dialog.getByRole('button',{name:'Hủy đơn hàng'})).toBeDisabled();expect(t.writes).toHaveLength(1);
});
test('missing or foreign Order remains 404 with no fabricated details',async({page})=>{
 await setup(page,{missing:true});await page.goto('/customer/orders/'+id);await expect(page.getByRole('alert')).toContainText('outside ownership');await expect(page.getByText('Actual purchased product',{exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Hủy đơn',exact:true})).toHaveCount(0);
});
test('shipped Orders cannot be cancelled from the UI',async({page})=>{
 await setup(page,{status:'SHIPPED'});await page.goto('/customer/orders/'+id);await expect(page.locator('.order-detail-topbar').getByText('ĐANG GIAO HÀNG',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Hủy đơn',exact:true})).toHaveCount(0);
});
test('list failure remains an error rather than an empty successful history',async({page})=>{
 await setup(page,{unavailable:true});await page.goto('/customer/orders');await expect(page.getByRole('alert')).toContainText('Orders unavailable');await expect(page.getByText('Bạn chưa có đơn hàng ở trang này.')).toHaveCount(0);
});

test('an unknown cancellation result freezes the reason and reads back the committed result without another POST',async({page})=>{
 const t=await setup(page,{lostAck:true});await page.goto('/customer/orders/'+id);
 const dialog=await cancelWithReason(page,'Giữ đúng lý do ban đầu');await expect(dialog.getByRole('alert')).toContainText('Chưa rõ hủy đã ghi hay chưa');
 await expect(dialog.getByLabel('Lý do của bạn')).toBeDisabled();await dialog.getByRole('button',{name:'Làm mới'}).click();
 await expect(page.getByRole('region',{name:'Thông tin hủy đơn'})).toContainText('Giữ đúng lý do ban đầu');
 await expect(page.getByRole('button',{name:'Hủy đơn hàng',exact:true})).toHaveCount(0);expect(t.writes).toEqual([{expected_version:7,reason:'Giữ đúng lý do ban đầu'}]);
});

test('a shop cancellation is visible on the customer detail without opening history',async({page})=>{
 await setup(page);
 await page.route('**/api/v1/me/orders/'+id,route=>route.fulfill({json:{...f.getOwnOrder.response,id,status:'CANCELLED',timeline:[{status:'CANCELLED',actor_kind:'STORE',occurred_at:'2026-11-21T01:00:00Z',reason:'Sản phẩm hết hàng'}]}}));
 await page.goto('/customer/orders/'+id);
 const summary=page.getByRole('region',{name:'Thông tin hủy đơn'});
 await expect(summary).toContainText('Người bán');await expect(summary).toContainText('Sản phẩm hết hàng');
});
test('Customer can reload an order after Store completion',async({page})=>{
 const t=await setup(page,{status:'PENDING'});await page.goto('/customer/orders/'+id);await expect(page.getByRole('button',{name:'Hủy đơn hàng',exact:true})).toBeVisible();t.serverStatus('COMPLETED');await page.reload();await expect(page.locator('.order-detail-topbar').getByText('HOÀN TẤT',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Viết đánh giá',exact:true})).toBeVisible();expect(t.writes).toHaveLength(0);
});

test('D-322 cancel requires an explicit click and resets on reopen', async({page})=>{
 const {writes}=await setup(page,{status:'PENDING'})
 await page.goto('/customer/orders/'+id)
 const cancel=page.getByRole('button',{name:'Hủy đơn hàng',exact:true}), modal=page.getByRole('dialog')
 await cancel.click()
 const other=modal.getByRole('radio',{name:'Tôi không tìm thấy lý do hủy phù hợp',exact:true})
 await other.check()
 const detail=modal.getByLabel('Lý do của bạn')
 await detail.fill('Tôi muốn thay đổi đơn')
 await detail.press('Enter')
 await expect(modal).toBeVisible()
 await page.keyboard.press('Escape')
 await cancel.click()
 await expect(other).not.toBeChecked()
 await expect(modal.getByRole('button',{name:'Hủy đơn hàng'})).toBeDisabled()
 await other.check()
 await expect(detail).toHaveValue('')
 expect(writes).toHaveLength(0)
})
test('D-198 partial exchange offers replacement only',async({page})=>{
 await setup(page,{status:'COMPLETED'})
 await page.route('**/api/v1/me/returns**',r=>r.fulfill({json:{items:[],total:0,page:1,size:20}}))
 await page.goto('/customer/orders/'+id)
 await page.getByRole('button',{name:/^Đã nhận hàng nhưng hàng có vấn đề/}).click()
 await page.getByLabel('Phương án').selectOption('EXCHANGE')
 await page.getByLabel(/Số lượng đổi/).fill('1')
 await expect(page.getByText(/Shop gửi hàng thay thế/)).toBeVisible()
 await expect(page.getByText(/Trả một phần:/)).toHaveCount(0)
})

test('D-07 repurchase leaves a merged cart line unselected for review', async({page})=>{
 await setup(page,{status:'COMPLETED'})
 const old='45000000-0000-4000-8000-000000000002',item={id,product_id:id,variant_id:id,store_id:id,quantity:5}
 const writes:any[]=[]
 await page.route('**/api/v1/cart/items**',r=>{
   if(r.request().method()==='POST'){writes.push(r.request().postDataJSON());return r.fulfill({json:item})}
   return r.fulfill({json:{items:[item,{...item,id:old,variant_id:old}],total:2,page:1,size:100}})
 })
 await page.goto('/customer/orders')
 await page.evaluate(({old,id})=>sessionStorage.setItem('pbl6_checkout_selection_'+id,JSON.stringify([old])),{old,id})
 await page.getByRole('button',{name:'Mua lại'}).first().click()
 await expect(page).toHaveURL(/\/cart$/)
 await expect.poll(()=>page.evaluate(id=>JSON.parse(sessionStorage.getItem('pbl6_cart_seen_'+id)??'[]'),id)).toContain(old)
 // Adding 2 to an existing line made it 5, so the buyer must check that quantity before paying.
 await expect(page.getByText(/Đã gộp thành 5\. Kiểm tra và chọn lại trong giỏ\./)).toBeVisible()
 expect(await page.evaluate(id=>JSON.parse(sessionStorage.getItem('pbl6_checkout_selection_'+id)!),id)).toEqual([])
 expect(writes).toEqual([{product_id:id,variant_id:id,quantity:2}])
})

test('D-201 D-346 D-347 D-202 deep link reviews only the remaining line and preserves the draft',async({page})=>{
 await setup(page,{status:'COMPLETED'});
 const done=id.slice(0,-1)+'2';
 const line={id,product_id:id,variant_id:id,quantity:1,product_snapshot:{title:'Chưa nhận xét',variant_values:{size:'XL'}}};
 const order={...f.getOwnOrder.response,id,status:'COMPLETED',items:[line,{...line,id:done,product_snapshot:{title:'Đã nhận xét rồi'}}]};
 const writes:any[]=[];
 await page.route('**/api/v1/me/orders?*',r=>r.fulfill({json:{items:[order],total:1,page:1,size:100}}));
 await page.route('**/api/v1/me/orders/'+id,r=>r.fulfill({json:order}));
 await page.route('**/api/v1/me/reviews**',r=>{
   if(r.request().method()==='POST'){writes.push(r.request().postDataJSON());return r.fulfill({json:{id}});}
   return r.fulfill({json:{items:[{id:done,order_item_id:done,product_id:id,rating:3}],page:1,size:100,total:1}});
 });
 await page.goto('/customer/reviews');
 await page.getByRole('button',{name:'Chưa đánh giá'}).click();
 await expect(page.getByText('Chưa nhận xét',{exact:true})).toBeVisible();
 await expect(page.getByText('Đã nhận xét rồi',{exact:true})).toHaveCount(0);
 await page.getByRole('link',{name:'Đánh giá ngay'}).click();
 const form=page.getByRole('dialog',{name:'Đánh giá sản phẩm'});
 await form.getByRole('textbox').fill('Vừa vặn');
 await expect(form.getByRole('button',{name:'Gửi đánh giá'})).toBeDisabled();
 await form.getByRole('radio',{name:'4 sao'}).check();
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Viết đánh giá'}).click();
 await expect(form.getByRole('textbox')).toHaveValue('Vừa vặn');
 await expect(form.getByRole('radio',{name:'4 sao'})).toBeChecked();
 await form.getByRole('button',{name:'Gửi đánh giá'}).click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes[0]).toMatchObject({order_item_id:id,rating:4});
});

test('D-180 mixed repurchase reads the cart after a lost response',async({page})=>{
 await setup(page,{status:'COMPLETED'});
 const second=id.slice(0,-1)+'2';
 const item={id,product_id:id,variant_id:id,store_id:id,quantity:1,product_snapshot:{title:'Áo xanh'}};
 let writes=0,reads=0;
 await page.route('**/api/v1/me/orders/'+id,r=>r.fulfill({json:{...f.getOwnOrder.response,id,status:'COMPLETED',items:[item,{...item,id:second,variant_id:second,product_snapshot:{title:'Áo đỏ'}}]}}));
 await page.route('**/api/v1/cart/items**',r=>{
   if(r.request().method()==='POST')return ++writes===1?r.fulfill({json:item}):r.abort();
   if(writes)reads++;
   return r.fulfill({json:{items:[item],page:1,size:100,total:1}});
 });
 await page.goto('/customer/orders/'+id);
 await page.getByRole('button',{name:'Mua lại'}).click();
 await expect(page.getByText(/Áo xanh · Đã thêm 1.*Áo đỏ · Mất kết nối/)).toBeVisible();
 await expect.poll(()=>reads).toBeGreaterThan(0);
 expect(writes).toBe(2);
});

test('D-280 a late carrier collection stays separate from cancelled payment in list and detail',async({page})=>{
 const s=await setup(page,{status:'CANCELLED'});
 Object.assign(s.current,{payment_method:'COD',payment_status:'CANCELLED',collected_vnd:0,carrier_cod_exception_vnd:120000});
 for(const path of ['/customer/orders','/customer/orders/'+id]){
  await page.goto(path);
  const payment=page.locator(path.endsWith('/orders')?'.order-microcopy-hint':'#payment').filter({hasText:'Hãng báo'});
  await expect(payment).toContainText('Hãng báo đã thu 120.000₫');
  await expect(payment).toContainText('đang đối soát');
  await expect(payment).not.toContainText('không thu tiền');
 }
 delete s.current.carrier_cod_exception_vnd;
 await page.reload();
 await expect(page.locator('#payment')).toContainText('Đã đóng, không thu tiền');
 expect(s.writes).toEqual([]);
});

test('D-13 D-218 D-339 accurate status tabs, one store link and actual wallet channel after cancellation',async({page})=>{
 const {current}=await setup(page,{status:'CANCELLED'});
 Object.assign(current,{paid_via:'WALLET',payment_status:'REFUNDED',refunded_vnd:200000});
 await page.goto('/customer/orders');
 const tabs=page.getByRole('navigation',{name:'Lọc nhanh trạng thái đơn'});
 await expect(tabs).toContainText('Đã xác nhận');
 await expect(tabs).toContainText('Đang chuẩn bị');
 await expect(tabs).not.toContainText('Chờ lấy hàng');
 await expect(page.getByText('Actual purchased product',{exact:true})).toBeVisible();
 await expect(page.getByRole('link',{name:'Xem Shop',exact:true})).toHaveCount(0);
 await page.goto('/customer/orders/'+id);
 await expect(page.locator('#payment')).toContainText('Ví PBL6');
});
test('D-335 cannot save the unchanged delivery address and add opens its editor',async({page})=>{
 const {current}=await setup(page);
 const address={id,recipient_name:'Khách QA',line1:'1 Phố Huế',ward:'A',city:'Huế',phone:'0900000000'};
 current.address_snapshot=address;
 await page.route('**/api/v1/me/addresses**',r=>r.fulfill({json:{items:[address],total:1,size:100,page:1}}));
 await page.goto('/customer/orders/'+id);
 await page.getByRole('link',{name:'Thêm địa chỉ'}).click();
 await expect(page).toHaveURL(u=>u.searchParams.get('add')==='1'&&u.searchParams.get('returnTo')==='/customer/orders/'+id);
 await expect(page.getByLabel('Họ và tên',{exact:true})).toBeVisible();
});
test('D-223 D-309 D-352 order detail can confirm its own exchange and links to one shipment timeline',async({page})=>{
 const {current}=await setup(page,{status:'COMPLETED'});
 Object.assign(current,{shipping_mode:'PLATFORM',refund_status:undefined});
 const row={id,order_id:id,shipping_mode:'PLATFORM',status:'EXCHANGE_SENT',type:'EXCHANGE',reason:'Đổi cỡ',version:3,
  payment_method:'COD',amount_vnd:200000,items:[],created_at:current.completed_at,updated_at:current.completed_at};
 await page.route('**/api/v1/me/returns**',r=>r.fulfill({json:{items:[row],total:1,page:1,size:20}}));
 await page.route('**/api/v1/me/orders/'+id+'/shipping',r=>r.fulfill({json:{mode:'PLATFORM',items:[{
  id,order_id:id,return_request_id:id,provider:'PLATFORM',leg:'EXCHANGE_OUTBOUND',tracking_code:'EX-TEST',status:'DELIVERED',created_at:current.completed_at,events:[]}]}}));
 const writes:any[]=[];
 await page.route('**/api/v1/me/returns/'+id+'/confirm',r=>{writes.push(r.request().postDataJSON());row.status='COMPLETED';return r.fulfill({json:row})});
 await page.goto('/customer/orders/'+id);
 await expect(page.getByRole('link',{name:/Đến hành trình EX-TEST/})).toHaveAttribute('href','#parcel-'+id);
 await expect(page.locator('#parcel-'+id)).toHaveCount(1);
 await expect(page.getByRole('link',{name:/Xem chi tiết đơn/})).toHaveCount(0);
 await page.getByRole('button',{name:'Đã nhận hàng',exact:true}).click();
 await expect.poll(()=>writes).toEqual([{expected_version:3}]);
});
