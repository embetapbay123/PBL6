import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const fixtures=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id=(n:number)=>'69000000-0000-4000-8000-'+String(n).padStart(12,'0');
async function model(page:Page,{employee=false,refund=false,lost=false}={}) {
 const s={order:{id:id(1),purchase_group_id:id(2),store_id:id(3),status:refund?'COMPLETED':'SHIPPED',version:3,payment_method:'COD',payment_status:refund?'SUCCEEDED':'PENDING',created_at:'2026-10-29T17:00:00Z',timeline:[{status:'SHIPPED',occurred_at:'2026-10-30T03:00:00Z',actor_kind:'STORE'}],address_snapshot:{recipient_name:'Nguyễn Người Nhận',phone:'0901234567',line1:'Tầng 15, cửa nhận hàng sau cổng B, 123 Đường Kiểm Thử',ward:'Phường A',district:'Quận B',city:'Huế'},amounts:{goods_vnd:200000,store_discount_vnd:0,platform_discount_vnd:0,shipping_vnd:20000,payable_vnd:220000},items:[{id:id(4),product_id:id(5),variant_id:id(6),product_snapshot:{title:'Áo snapshot trước khi sửa catalog',variant_values:{color:'Xanh',size:'L'}},sku_snapshot:'OPAQUE-12',quantity:2,unit_price_vnd:100000,line_total_vnd:200000}]},request:{inventory_status:'APPLIED',exchange_status:'NOT_STARTED',fault_party:'STORE',fee_payer:'STORE',items:[],id:id(7),order_id:id(1),type:'REFUND',reason:'Lỗi hàng',status:'RECEIVED',version:2,payment_method:'COD',amount_vnd:220000,created_at:'2026-10-30T00:00:00Z',updated_at:'2026-10-30T01:00:00Z',refund_status:undefined as string|undefined},posts:[] as any[],applied:false};
 await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1',''),body=req.postData()?req.postDataJSON():undefined;
  if(path==='/auth/login'||path==='/auth/refresh')return route.fulfill({json:{...fixtures.login.response,context:{user_id:id(8),roles:employee?['CUSTOMER','SELLER']:['CUSTOMER','STORE_OWNER'],role_permissions:[],token_version:0,store_membership:{store_id:id(3),role:employee?'SELLER':'OWNER',status:'ACTIVE',permissions:employee?['order.store.read_status_cancel']:[]}}},headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});
  if(path==='/store/orders')return route.fulfill({json:{items:[s.order],total:1,page:1,size:20}});
  if(path==='/store/orders/'+id(1))return route.fulfill({json:s.order});
  if(path==='/store/orders/'+id(1)+'/cancel'){
    s.posts.push(body);
    s.order={...s.order,status:'CANCELLED',payment_status:'CANCELLED',version:s.order.version+1,timeline:[{status:'CANCELLED',actor_kind:'STORE',occurred_at:'2026-11-21T01:00:00Z',reason:body.reason}]};
    return route.fulfill({json:s.order});
  }
  if(path==='/store/returns')return route.fulfill({json:{items:[s.request],total:1,page:1,size:20}});
  if(path==='/store/orders/'+id(1)+'/cod-collection'){s.posts.push(body);s.order.payment_status='SUCCEEDED';s.order.version++;return route.fulfill({json:s.order});}
  if(path==='/store/orders/'+id(1)+'/cod-refund'){
    s.posts.push(body);if(!s.applied){s.applied=true;s.request.refund_status='SUCCEEDED';s.order.payment_status='REFUNDED';s.order.version++;if(lost)return route.fulfill({status:503,json:{code:'UNKNOWN',message:'Chưa rõ kết quả'}});}
    return route.fulfill({status:201,json:{id:id(9),order_id:id(1),payment_id:id(10),amount_vnd:220000,status:'SUCCEEDED'}});
  }
  return route.fulfill({status:404,json:{code:'NOT_FOUND',message:'Fixture not configured'}});
 });
 await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('owner@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('heading',{name:'Đã đăng nhập',exact:true})).toBeVisible();return s;
}
test('shop cancellation requires a reason and shows the shop as the actor',async({page})=>{
 const s=await model(page,{employee:true});s.order.status='CONFIRMED';await page.goto('/seller/orders');
 // D-89: the Store confirms the cancel in a browser dialog.
 page.on('dialog',d=>void d.accept());
 await page.getByRole('button',{name:'Xem đơn',exact:true}).click();
 const dialog=page.getByRole('region',{name:'Xử lý đơn Store',exact:true});
 const submit=dialog.getByRole('button',{name:'Xác nhận hủy đơn'});
 await expect(submit).toBeDisabled();
 await dialog.getByLabel('Lý do hủy đơn').selectOption('Sản phẩm hết hàng');await submit.click();
 await expect(dialog.getByRole('region',{name:'Chi tiết đóng đơn'})).toContainText('Shop đã hủy');
 await expect(dialog.getByRole('region',{name:'Chi tiết đóng đơn'})).toContainText('Sản phẩm hết hàng');
 expect(s.posts).toEqual([{expected_version:3,reason:'Sản phẩm hết hàng'}]);
});
test('packing sheet shows original variant and full recipient, and requires explicit full COD attestation',async({page})=>{
 const s=await model(page);await page.goto('/seller/orders');await page.getByRole('button',{name:'Xem đơn',exact:true}).click();const dialog=page.getByRole('region',{name:'Xử lý đơn Store',exact:true});await expect(dialog).toContainText('Xanh / L');await expect(dialog).toContainText('OPAQUE-12');await expect(dialog).toContainText('Số lượng: 2');await expect(dialog.locator('address')).toContainText('sau cổng B');await expect(dialog).toContainText('10:00:00');
 await expect(dialog.locator('.seller-order-payment-summary')).toContainText('COD cần thu 220.000 ₫ · Chưa thu');
 await expect(dialog.getByRole('region',{name:'Thông tin thanh toán',exact:true})).toContainText('Khách trả');
 await expect(dialog.locator('.packing-list-heading').getByRole('button',{name:'In phiếu',exact:true})).toBeVisible();
 const complete=dialog.getByRole('button',{name:'Hoàn tất đơn',exact:true});await expect(complete).toBeDisabled();await expect(dialog.getByRole('button',{name:'Xác nhận COD',exact:true})).toBeDisabled();
 await dialog.getByRole('checkbox',{name:/Tôi đã nhận đủ/}).check();await dialog.getByRole('button',{name:'Xác nhận COD',exact:true}).click();await expect(complete).toBeEnabled();expect(s.posts).toEqual([{expected_version:3,amount_collected_vnd:220000}]);
});
test('employee without COD permission sees who must act next and cannot confirm cash',async({page})=>{
 await model(page,{employee:true});await page.goto('/seller/orders');await page.getByRole('button',{name:'Xem đơn',exact:true}).click();const dialog=page.getByRole('region',{name:'Xử lý đơn Store',exact:true});await expect(dialog).toContainText('Bạn thiếu quyền ghi nhận COD');await expect(dialog.getByRole('button',{name:'Xác nhận COD',exact:true})).toHaveCount(0);await expect(dialog.getByRole('button',{name:'Hoàn tất đơn',exact:true})).toBeDisabled();
});

for(const state of ['CANCELLED','REFUNDED','UNKNOWN'])test('packing sheet does not ask staff to collect COD in '+state,async({page})=>{
 const s=await model(page);s.order.payment_status=state;s.order.status=state==='CANCELLED'?'CANCELLED':state==='REFUNDED'?'COMPLETED':'SHIPPED';await page.goto('/seller/orders');await page.getByRole('button',{name:'Xem đơn',exact:true}).click();const dialog=page.getByRole('region',{name:'Xử lý đơn Store',exact:true});await expect(dialog).not.toContainText('COD cần thu');await expect(dialog).toContainText(state==='CANCELLED'?'Đơn đã đóng, không thu tiền':state==='REFUNDED'?'Đã hoàn tiền':'Chưa rõ kết quả thu tiền.');await expect(dialog.getByRole('region',{name:'Thông tin thanh toán',exact:true})).toContainText('Khách trả');await expect(page.getByRole('button',{name:'Xác nhận COD',exact:true})).toHaveCount(0);expect(s.posts).toEqual([]);
});
test('Owner COD refund requires proof and retries immutable confirmation after an ambiguous acknowledgement',async({page})=>{
 const s=await model(page,{refund:true,lost:true});await page.goto('/seller/returns');await page.getByRole('link',{name:'🔍 Xem chi tiết'}).click();const confirm=page.getByRole('button',{name:'Xác nhận đã hoàn đủ COD',exact:true});await expect(confirm).toBeDisabled();await page.getByLabel('Mã biên nhận',{exact:true}).fill('TEST-RECEIPT-1');await page.getByLabel('Người nhận tiền hoàn',{exact:true}).fill('Nguyễn Người Nhận');await page.getByLabel('Thời điểm hoàn (giờ trên thiết bị)',{exact:true}).fill('2026-10-30T18:00');await page.getByRole('checkbox',{name:/Tôi xác nhận người nhận đã nhận đủ/}).check();await expect(confirm).toBeEnabled();await confirm.click();await expect(page.getByLabel('Mã biên nhận',{exact:true})).toBeDisabled();await page.getByRole('button',{name:'Đối chiếu lại xác nhận cũ',exact:true}).click();await expect(page.getByRole('button',{name:'Hoàn tất yêu cầu',exact:true})).toBeEnabled();expect(s.posts).toHaveLength(2);expect(s.posts[0]).toEqual(s.posts[1]);expect(s.posts[0]).toMatchObject({expected_order_version:3,expected_return_version:2,receipt_reference:'TEST-RECEIPT-1',full_amount_confirmed:true});expect(s.posts[0]).not.toHaveProperty('amount_vnd');
});
