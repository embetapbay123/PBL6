import {test,expect,type Page,type Route} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {checkoutAddressState,readCheckoutAddress} from '../src/features/customer/checkout-intent';
const f=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id=(n:number)=>'84000000-0000-4000-8000-'+String(n).padStart(12,'0');
async function model(page:Page){
 const s={addresses:[{id:id(1),recipient_name:'Người nhận ban đầu',phone:'0901234567',line1:'123 Đường kiểm tra, cổng B',ward:'Phường A',district:'Quận B',city:'Huế',is_default:true}],profile:{user_id:id(9),email:'fixture@example.test',display_name:'Tên ban đầu',phone:'0901234567'},writes:[] as any[],quotes:[] as any[],lost:false,hold:false,pending:undefined as Route|undefined};
 await page.route('**/api/v1/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1',''),body=req.postData()?req.postDataJSON():undefined;
  if(path.startsWith('/auth/'))return route.fulfill({json:{...f.login.response,context:{user_id:id(9),roles:['CUSTOMER'],role_permissions:[],token_version:0}},headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});
  if(path==='/me/addresses'&&req.method()==='POST'){s.writes.push({path,body});const row={id:id(10+s.addresses.length),...body};s.addresses.push(row);return s.lost?route.fulfill({status:503,json:{code:'LOST_ACK',message:'Mất phản hồi lưu địa chỉ'}}):route.fulfill({status:201,json:row});}
  if(path==='/me/addresses')return route.fulfill({json:{items:s.addresses,total:s.addresses.length,page:1,size:100}});
  if(path==='/me/addresses/'+id(1)&&req.method()==='PATCH'){s.writes.push({path,body});s.addresses[0]={...s.addresses[0],...body};if(s.hold){s.pending=route;return;}return route.fulfill({json:s.addresses[0]});}
  if(path==='/me'){if(req.method()==='PATCH'){s.writes.push({path,body});s.profile={...s.profile,...body};if(s.hold){s.pending=route;return;}}return route.fulfill({json:s.profile});}
  if(path==='/cart/items')return route.fulfill({json:{items:[{id:id(3),product_id:id(4),variant_id:id(5),store_id:id(6),quantity:2}],total:1,page:1,size:100}});
  const product={...f.getProduct.response,id:id(4),store_id:id(6),title:'Áo giữ lựa chọn',status:'ACTIVE',moderation_status:'VISIBLE',variants:[{id:id(5),sku:'OPAQUE',price_vnd:100000,status:'ACTIVE',is_default:true,variant_values:{size:'L'}}]};
  if(path==='/products/'+id(4))return route.fulfill({json:product});
  // The cart reads its products in one batch request.
  if(path==='/products'&&new URL(req.url()).searchParams.get('ids')===id(4))return route.fulfill({json:{items:[product],total:1,page:1,size:100}});
  if(path==='/me/wallet')return route.fulfill({json:{user_id:id(9),balance_vnd:900000,status:'ACTIVE',created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z',bank_links:[],transactions:[]}});
  if(path==='/stores/'+id(6))return route.fulfill({json:{id:id(6),name:'Store địa chỉ',shipping_fee_vnd:20000}});
  if(path==='/checkout/quotes'){s.quotes.push(body);return route.fulfill({json:{quote_id:id(30+s.quotes.length),stores:[{store_id:id(6),items:[{product_id:id(4),variant_id:id(5),product_title:'Áo giữ lựa chọn',variant_values:{size:'L'},sku:'OPAQUE',quantity:2,unit_price_vnd:100000,line_total_vnd:200000}],amounts:{goods_vnd:200000,shipping_vnd:20000,store_discount_vnd:0,platform_discount_vnd:0,payable_vnd:220000}}],payable_total_vnd:220000,expires_at:new Date(Date.now()+600000).toISOString()}});}
  return route.fulfill({json:{items:[],page:1,size:100,total:0}});
 });await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('fixture@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('heading',{name:'Đã đăng nhập',exact:true})).toBeVisible();return s;
}
// The payment choices stay folded until the customer asks to change the method.
async function payWith(page:Page,name:string|RegExp){
 await page.getByRole('button',{name:'Thay đổi phương thức thanh toán',exact:true}).click();
 await page.getByRole('button',{name,exact:typeof name==='string'}).click();
}
async function fillAddress(page:Page){
 if(!await page.getByLabel('Họ và tên',{exact:true}).isVisible())await page.getByRole('button',{name:'Thêm địa chỉ',exact:true}).click();
 for(const [name,value]of [['Họ và tên','Người nhận mới'],['Số điện thoại','0901234568'],['Địa chỉ cụ thể','456 Ngõ nhận hàng mới, ĐIỂM CUỐI'],['Phường/xã','Phường A'],['Tỉnh/thành phố','Huế']])await page.getByLabel(name,{exact:true}).fill(value);
}
test('checkout opens the first address form and resumes with the exact selection',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const s=await model(page);s.addresses=[];
 await page.goto('/cart');await page.getByRole('button',{name:'Mua hàng',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('chưa có địa chỉ');
 await expect(page.getByRole('list',{name:'Các phần cần kiểm tra trước khi đặt'})).toHaveCount(0);
 await page.getByRole('link',{name:'Thêm địa chỉ',exact:true}).click();
 await expect(page.getByLabel('Họ và tên',{exact:true})).toBeVisible();
 await page.evaluate(()=>sessionStorage.removeItem('pbl6_checkout_selection_84000000-0000-4000-8000-000000000009'));
 await fillAddress(page);await page.getByRole('button',{name:'Hoàn thành',exact:true}).click();
 await expect(page).toHaveURL(/\/checkout$/);
 await expect(page.getByRole('button',{name:'Đặt hàng',exact:true})).toBeEnabled();
 await expect(page.locator('#checkout-address')).toContainText('ĐIỂM CUỐI');
 expect(s.quotes.at(-1)).toMatchObject({address_id:s.addresses[0].id,cart_item_ids:[id(3)]});
 expect(s.writes).toHaveLength(1);
});
test('address edit freezes fields and competing default/delete actions until the response settles',async({page})=>{
 const s=await model(page);await page.goto('/customer/addresses');await page.getByRole('button',{name:'Cập nhật',exact:true}).click();await page.getByLabel('Số điện thoại',{exact:true}).fill('0901234568');s.hold=true;await page.getByRole('button',{name:'Hoàn thành',exact:true}).click();await expect(page.getByLabel('Số điện thoại',{exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Cập nhật',exact:true})).toBeDisabled();await expect.poll(()=>!!s.pending).toBe(true);await s.pending!.fulfill({json:s.addresses[0]});await expect(page.getByRole('button',{name:'Thêm địa chỉ',exact:true})).toBeEnabled();expect(s.addresses[0]).toMatchObject({id:id(1),phone:'0901234568',is_default:true});expect(s.writes).toHaveLength(1);
});
test('an ambiguous create freezes mutation and uses GET-only manual reconciliation instead of silently posting again',async({page})=>{
 const s=await model(page);s.lost=true;await page.goto('/customer/addresses');await fillAddress(page);await page.getByRole('button',{name:'Hoàn thành',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Mất phản hồi');await expect(page.getByRole('button',{name:'Hoàn thành',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Làm mới',exact:true}).click();await expect(page.getByRole('region',{name:'Đối chiếu thao tác địa chỉ',exact:true})).toContainText('trước khi gửi lại');await expect(page.locator('main')).toContainText('ĐIỂM CUỐI');await page.getByRole('button',{name:'Đã kiểm tra',exact:true}).click();await expect(page.getByRole('button',{name:'Hoàn thành',exact:true})).toBeEnabled();expect(s.writes).toHaveLength(1);expect(s.addresses).toHaveLength(2);
});
test('a newly added non-default address is explicitly selected on checkout return without losing the payment choice',async({page})=>{
 const s=await model(page);await page.goto('/cart');await page.getByRole('button',{name:'Mua hàng',exact:true}).click();await expect(page.getByRole('button',{name:'Đặt hàng',exact:true})).toBeEnabled();await payWith(page,'Chuyển khoản qua SePay');await page.getByRole('link',{name:'Thay đổi địa chỉ',exact:true}).click();await fillAddress(page);await page.getByRole('button',{name:'Hoàn thành',exact:true}).click();await expect(page.getByLabel('Họ và tên',{exact:true})).toHaveCount(0);const card=page.getByRole('article',{name:'Địa chỉ Người nhận mới',exact:true});await card.getByRole('link',{name:'Giao đến đây',exact:true}).click();await expect(page.getByRole('button',{name:'Đặt hàng',exact:true})).toBeEnabled();await expect(page.locator('#checkout-address')).toContainText('ĐIỂM CUỐI');await expect(page.locator('#checkout-payment')).toContainText('Chuyển khoản qua SePay');expect(s.quotes.at(-1).address_id).toBe(s.addresses[1].id);expect(s.addresses[0].is_default).toBe(true);expect(s.addresses[1].is_default).toBe(false);
});
test('dirty address and profile fields can reject SPA navigation without losing their values',async({page})=>{
 await model(page);let prompts=0;page.on('dialog',async d=>{const answer=['dismiss','accept','dismiss'][prompts++];if(answer==='accept')await d.accept();else await d.dismiss();});await page.goto('/customer/addresses');await page.getByRole('button',{name:'Thêm địa chỉ',exact:true}).click();await page.getByLabel('Họ và tên',{exact:true}).fill('Chưa lưu');await page.locator('aside a[href="/customer/orders"]').first().dispatchEvent('click');await expect.poll(()=>prompts).toBe(1);await expect(page.getByLabel('Họ và tên',{exact:true})).toHaveValue('Chưa lưu');await page.locator('aside a[href="/customer/profile"]').first().dispatchEvent('click');await page.getByRole('button',{name:'Chỉnh sửa',exact:true}).click();await page.getByLabel('Tên hiển thị',{exact:true}).fill('Tên chưa lưu');await page.locator('aside a[href="/customer/orders"]').first().click();await expect.poll(()=>prompts).toBe(3);await expect(page.getByLabel('Tên hiển thị',{exact:true})).toHaveValue('Tên chưa lưu');
});
test('checkout address intent is owned, expiring and UUID-only',()=>{
 const owned=checkoutAddressState(id(9),id(1));expect(readCheckoutAddress(id(9),owned)).toBe(id(1));expect(readCheckoutAddress(id(8),owned)).toBeUndefined();expect(readCheckoutAddress(id(9),{...owned,checkoutExpiresAt:Date.now()-1})).toBeUndefined();expect(readCheckoutAddress(id(9),{...owned,checkoutAddressId:'https://other.test/'})).toBeUndefined();
});
test('an acknowledged save with a failed list read is reconciled without another write',async({page})=>{
 const s=await model(page);let failed=false;await page.route('**/api/v1/me/addresses**',route=>{if(route.request().method()!=='GET')return route.fallback();if(failed)return route.fulfill({status:503,json:{code:'READ_FAILED',message:'Không đọc được danh sách mới'}});return route.fallback();});await page.goto('/customer/addresses');await fillAddress(page);await page.route('**/api/v1/me/addresses',async route=>{if(route.request().method()!=='POST')return route.fallback();failed=true;return route.fallback();});await page.getByRole('button',{name:'Hoàn thành',exact:true}).click();const recovery=page.getByRole('region',{name:'Đối chiếu thao tác địa chỉ',exact:true});await expect(recovery).toContainText('Đã lưu');await recovery.getByRole('button',{name:'Làm mới',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Không đọc được');await expect(page.getByRole('button',{name:'Đã kiểm tra',exact:true})).toHaveCount(0);failed=false;await recovery.getByRole('button',{name:'Làm mới',exact:true}).click();await recovery.getByRole('button',{name:'Đã kiểm tra',exact:true}).click();expect(s.writes).toHaveLength(1);
});
test('a validation rejection preserves address input and permits correction without a false success',async({page})=>{
 const s=await model(page);await page.route('**/api/v1/me/addresses',route=>route.request().method()==='POST'?route.fulfill({status:422,json:{code:'VALIDATION_FAILED',message:'Số điện thoại không hợp lệ'}}):route.fallback());await page.goto('/customer/addresses');await fillAddress(page);await page.getByRole('button',{name:'Hoàn thành',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Số điện thoại không hợp lệ');await expect(page.getByLabel('Họ và tên',{exact:true})).toHaveValue('Người nhận mới');await expect(page.getByRole('button',{name:'Hoàn thành',exact:true})).toBeEnabled();expect(s.addresses).toHaveLength(1);
});
test('profile save freezes fields, and blank display names are rejected before PATCH',async({page})=>{
 const s=await model(page);await page.goto('/customer/profile');await page.getByRole('button',{name:'Chỉnh sửa',exact:true}).click();await page.getByLabel('Tên hiển thị',{exact:true}).fill('   ');await page.getByRole('button',{name:'Lưu',exact:true}).click();await expect(page.getByRole('alert')).toContainText('khoảng trắng');expect(s.writes).toEqual([]);await page.getByLabel('Tên hiển thị',{exact:true}).fill('Tên đã kiểm');s.hold=true;await page.getByRole('button',{name:'Lưu',exact:true}).click();await expect(page.getByLabel('Tên hiển thị',{exact:true})).toBeDisabled();await expect.poll(()=>!!s.pending).toBe(true);await s.pending!.fulfill({json:s.profile});await expect(page.getByRole('status')).toContainText('thành công');expect(s.writes).toHaveLength(1);
});
test('cancelling an edited address explicitly discards local changes without touching its identity or default',async({page})=>{
 const s=await model(page),before=structuredClone(s.addresses);await page.goto('/customer/addresses');await page.getByRole('button',{name:'Cập nhật',exact:true}).click();await page.getByLabel('Số điện thoại',{exact:true}).fill('0909999999');await page.getByRole('button',{name:'Trở lại',exact:true}).click();await page.getByRole('dialog',{name:'Bỏ thay đổi địa chỉ?'}).getByRole('button',{name:'Bỏ thay đổi',exact:true}).click();await expect(page.getByLabel('Số điện thoại',{exact:true})).toHaveCount(0);expect(s.addresses).toEqual(before);expect(s.writes).toEqual([]);
});
test('address management and checkout read beyond the first 100 rows and do not silently hide the selected destination',async({page})=>{
 await model(page);const all=Array.from({length:101},(_,n)=>({id:id(100+n),recipient_name:n===100?'Địa chỉ trang hai':'Người nhận '+n,phone:'0901234567',line1:'Địa chỉ '+n,ward:'Phường A',district:'Quận B',city:'Huế',is_default:n===0})),pages:number[]=[];
 await page.route('**/api/v1/me/addresses**',route=>{const p=Number(new URL(route.request().url()).searchParams.get('page')??1);pages.push(p);return route.fulfill({json:{items:all.slice((p-1)*100,p*100),total:101,page:p,size:100}});});await page.goto('/cart');await page.getByRole('button',{name:'Mua hàng',exact:true}).click();await expect(page.getByRole('button',{name:'Đặt hàng',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Thay đổi',exact:true}).click();await page.getByRole('link',{name:'Quản lý địa chỉ',exact:true}).click();await page.getByRole('article',{name:'Địa chỉ Địa chỉ trang hai',exact:true}).getByRole('link',{name:'Giao đến đây',exact:true}).click();await expect(page.locator('#checkout-address')).toContainText('Địa chỉ 100');expect(pages).toContain(2);
});
test('missing address identity and an incomplete page are errors, never selectable destinations',async({page})=>{
 const s=await model(page);let incomplete=false;await page.route('**/api/v1/me/addresses**',route=>route.fulfill({json:{items:incomplete?[]:[{...s.addresses[0],id:undefined}],page:1,size:100,total:1}}));await page.goto('/customer/addresses');await expect(page.getByRole('alert')).toContainText('thiếu mã nhận diện');await expect(page.getByRole('button',{name:'Hoàn thành',exact:true})).toHaveCount(0);incomplete=true;await page.getByRole('button',{name:'Thử lại',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Chưa đọc đủ');await expect(page.getByRole('article')).toHaveCount(0);
});
for(const width of (process.env.CORE_FIX_DESKTOP_ONLY==='1'?[1440,1024,768]:[1440,1024,768,390]))test('long address can be read and selected without clipped actions at '+width+'px',async({page},info)=>{
 await page.setViewportSize({width,height:900});const s=await model(page);s.addresses[0].recipient_name='Người nhận có tên dài '.repeat(5);s.addresses[0].line1='Ngõ nhận hàng, tòa nhà, tầng cao, cổng nhận khác '.repeat(3)+'ĐIỂM CUỐI';await page.goto('/customer/addresses?returnTo=%2Fcheckout');const card=page.getByRole('article');await expect(card).toContainText('ĐIỂM CUỐI');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);const link=card.getByRole('link',{name:'Giao đến đây',exact:true});await link.focus();await expect(link).toBeFocused();await link.scrollIntoViewIfNeeded();expect(await link.evaluate(e=>{const r=e.getBoundingClientRect(),top=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return e===top||e.contains(top);})).toBe(true);await page.screenshot({path:info.outputPath('address-long-'+width+'.png')});
});

const btn=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
test('D-291 hides payment actions on read failure',async({page})=>{
 await model(page)
 const order={id:id(51),purchase_group_id:id(52),store_id:id(6),payment_method:'SANDBOX',status:'AWAITING_PAYMENT',amounts:{goods_vnd:200000,shipping_vnd:20000,payable_vnd:220000,platform_discount_vnd:0,store_discount_vnd:0},version:0}
 await page.route('**/api/v1/orders/batches',r=>r.fulfill({json:{orders:[order],purchase_group_id:id(52),order_ids:[id(51)],payable_total_vnd:220000}}))
 await page.route('**/api/v1/me/orders/'+id(51),r=>r.fulfill({status:503,json:{code:'TEMPORARY',message:'busy'}}))
 await page.goto('/cart');await btn(page,'Mua hàng').click();await payWith(page,'Chuyển khoản qua SePay');await btn(page,'Đặt hàng').click()
 await expect(page.getByRole('heading',{name:'Đặt hàng thành công'})).toBeVisible()
 await expect(page.getByText(/Đang kiểm tra trạng thái/)).toHaveCount(0)
 await expect(btn(page,'Kiểm tra lại')).toBeVisible();await expect(page.getByRole('button',{name:/bằng ví/})).toHaveCount(0)
 expect(await page.locator('a[href$="/pay"]').count()).toBe(0)
})
test('D-156 cart voucher opt-out overrides an earlier draft',async({page})=>{
 const s=await model(page)
 await page.route('**/api/v1/checkout/voucher-suggestions',r=>r.fulfill({json:{selected:(r.request().postDataJSON().mode==='AUTO'||r.request().postDataJSON().platform_voucher_code)?{platform_voucher_code:'TEST30'}:{},discount_total_vnd:0,goods_total_vnd:200000,net_goods_total_vnd:200000}}))
 await page.goto('/cart');await page.locator('.cart-voucher-trigger').click();await btn(page,'Đồng ý').click()
 await btn(page,'Mua hàng').click();await expect(btn(page,'Đặt hàng')).toBeEnabled()
 expect(s.quotes.at(-1).platform_voucher_code).toBe('TEST30')
 await page.goBack();await page.locator('.cart-voucher-trigger').click();await btn(page,'Bỏ tất cả').click();await btn(page,'Đồng ý').click()
 await btn(page,'Mua hàng').click();await expect(btn(page,'Đặt hàng')).toBeEnabled()
 expect(s.quotes.at(-1).platform_voucher_code).toBeUndefined()
})
test('D-171 repeated purple',async({page})=>{
 await model(page)
 const variants=['Red','Purple'].map((v,i)=>({id:id(i+5),status:'ACTIVE',available_quantity:3,is_default:i===0,price_vnd:100000,sku:'SKU'+i,variant_values:{color:v,size:i===0?'L':'S'}}))
 await page.route('**/api/v1/products/'+id(4),r=>r.fulfill({json:{...f.getProduct.response,id:id(4),store_id:id(6),title:'Áo giữ lựa chọn',status:'ACTIVE',moderation_status:'VISIBLE',variants,variant_axes:[{code:'color',name:'Màu'},{code:'size',name:'Size'}]}}))
 await page.goto('/products/'+id(4));await btn(page,'Màu Purple').click()
 await btn(page,'Màu Purple').click()
 // Buying without a complete choice names what is missing and stays on the product.
 await btn(page,'Mua ngay').click()
 await expect(page.locator('.product-choice-error')).toContainText('Vui lòng chọn Phân loại hàng')
 await expect(page).toHaveURL(/\/products\//)
 await btn(page,'Size S').click();await expect(page.locator('.product-choice-error')).toHaveCount(0);await expect(btn(page,'Mua ngay')).toBeEnabled()
})
test('D-209 D-294 D-290 interrupted before create, recovery',async({page})=>{
 await model(page)
 const order={id:id(51),purchase_group_id:id(52),store_id:id(6),payment_method:'SANDBOX',status:'AWAITING_PAYMENT',amounts:{goods_vnd:200000,shipping_vnd:20000,payable_vnd:220000,platform_discount_vnd:0,store_discount_vnd:0},version:0}
 let count=0,pay=0,read=0
 await page.route('**/api/v1/orders/batches',r=>r.request().method()==='POST'?(count++,r.abort()):r.fulfill({json:{orders:[order],purchase_group_id:id(52),order_ids:[id(51)],payable_total_vnd:220000}}))
 await page.route('**/api/v1/me/orders/'+id(51),r=>{read++;return r.fulfill({json:{...order,status:'CANCELLED'}})})
 await page.route('**/api/v1/me/wallet/pay-order',r=>{pay++;return r.abort()})
 await page.goto('/cart');await btn(page,'Mua hàng').click();await payWith(page,/Ví số dư/);await btn(page,'Đặt hàng').click()
 await expect(page.locator('.checkout-page')).toContainText('Bấm Kiểm tra đơn đã gửi')
 await btn(page,'Kiểm tra đơn đã gửi').click()
 await expect(page.locator('.checkout-page')).toContainText(/Đã hủy/)
 await expect(page.locator('.checkout-page')).toContainText('Còn phải trả 0')
 expect(read).toBe(1)
 await page.reload()
 await expect(page.getByRole('heading',{name:'Đã hủy đơn hàng'})).toBeVisible()
 await expect(page.locator('.checkout-page')).toContainText('chưa tải lại được trạng thái mới')
 await page.route('**/api/v1/orders/batches/'+id(52),r=>r.fulfill({json:{
   purchase_group_id:id(52),orders:[{...order,status:'CANCELLED'}],order_ids:[order.id],payable_total_vnd:220000
 }}))
 await page.reload()
 await expect(page.getByRole('heading',{name:'Đã hủy đơn hàng'})).toBeVisible()
 await expect(page.locator('.checkout-page')).not.toContainText('Đặt hàng thành công')
 await expect(page.locator('.checkout-page')).toContainText('Còn phải trả 0')
 expect(pay).toBe(0);expect(count).toBe(1)
})
async function twoStoreCheckout(page:Page){
 await model(page)
 const orderLines=[0,1].map(i=>({id:id(3+10*i),product_id:id(4+10*i),variant_id:id(5+10*i),store_id:id(6+10*i),quantity:1}))
 const stores=orderLines.map(x=>({store_id:x.store_id,items:[{...x,product_title:'Áo',variant_values:{size:'L'},sku:'SKU',unit_price_vnd:100000,line_total_vnd:100000}],amounts:{goods_vnd:100000,shipping_vnd:20000,store_discount_vnd:0,platform_discount_vnd:0,payable_vnd:120000}}))
 await page.route('**/api/v1/cart/items**',r=>r.fulfill({json:{items:orderLines,total:2,page:1,size:100}}))
 await page.route('**/api/v1/checkout/quotes',r=>r.fulfill({json:{quote_id:id(77),stores,payable_total_vnd:240000,expires_at:new Date(Date.now()+600000).toISOString()}}))
 await page.evaluate(({items,uid})=>sessionStorage.setItem('pbl6_checkout_selection_'+uid,JSON.stringify(items.map(x=>x.id))),{items:orderLines,uid:id(9)})
 await page.goto('/checkout')
 await payWith(page,/Ví số dư/)
 await expect(btn(page,'Đặt hàng')).toBeEnabled()
 const orders=stores.map((s,i)=>({id:id(51+i),store_id:s.store_id,purchase_group_id:id(61),status:'AWAITING_PAYMENT',payment_method:'SANDBOX',amounts:s.amounts,version:0}))
 const pays:string[]=[]
 await page.route('**/api/v1/orders/batches',r=>r.fulfill({json:{orders,purchase_group_id:id(61),order_ids:orders.map(x=>x.id),payable_total_vnd:240000}}))
 await page.route('**/api/v1/me/orders/*',r=>r.fulfill({json:{...orders.find(x=>r.request().url().endsWith(x.id)),status:'AWAITING_PAYMENT',payment_status:'PENDING'}}))
 await page.route('**/api/v1/me/wallet/pay-order',r=>{pays.push(r.request().postDataJSON().order_id);return r.fulfill({json:{success:true,amount_paid_vnd:120000,new_wallet_balance_vnd:600000}})})
 return {orders,pays}
}
test('D-197 two stores',async({page})=>{
 const {pays}=await twoStoreCheckout(page)
 await page.getByText(/Tùy chỉnh riêng/).click()
 await page.getByText(/Xem chi tiết theo từng shop/).click()
 const choices=page.locator('select[aria-label^="Thanh toán cửa hàng"]')
 await choices.first().selectOption('COD')
 await expect(btn(page,'Đặt hàng')).toBeEnabled()
 await choices.first().selectOption('SANDBOX')
 await expect(btn(page,'Đặt hàng')).toBeEnabled()
 await page.locator('.checkout-store-breakdown summary').click()
 await expect(choices.first().locator('option:checked')).toHaveText('SePay');await expect(page.getByText(/Trừ ví/)).toHaveCount(0)
 await btn(page,'Đặt hàng').click()
 await expect(page.getByText(/Trạng thái 2 đơn hàng/)).toBeVisible()
 await expect(page.getByText(/Đang kiểm tra trạng thái/)).toHaveCount(0)
 await expect(page.locator('a[href$="/pay"]')).toHaveCount(2);expect(pays.length).toBe(0)
})
test('D-492 D-502 only the expired platform code is dropped, manual changes reset the comparison',async({page})=>{
  await model(page);
  const selected={platform_voucher_code:'SAN10',store_vouchers:{[id(6)]:'SHOP30'}};
  const quote=(discount:number)=>({quote_id:id(77),stores:[{store_id:id(6),items:[],amounts:{goods_vnd:200000,shipping_vnd:20000,store_discount_vnd:discount?30000:0,platform_discount_vnd:discount===40000?10000:0,payable_vnd:220000-discount}}],payable_total_vnd:220000-discount,expires_at:new Date(Date.now()+600000).toISOString()});
  await page.route('**/api/v1/checkout/voucher-suggestions',r=>{
    const body=r.request().postDataJSON();
    if(body.mode==='AUTO')return r.fulfill({json:{selected,quote:quote(40000),goods_total_vnd:200000,net_goods_total_vnd:160000,discount_total_vnd:40000}});
    const shop=body.store_vouchers?.[id(6)],discount=shop?30000:0;
    return r.fulfill({json:{selected:shop?{store_vouchers:{[id(6)]:shop}}:{},quote:quote(discount),goods_total_vnd:200000,net_goods_total_vnd:200000-discount,discount_total_vnd:discount}});
  });
  await page.route('**/api/v1/checkout/quotes',r=>{
    const body=r.request().postDataJSON();
    if(body.platform_voucher_code&&body.payment_methods[id(6)]==='SANDBOX')
      return r.fulfill({status:422,json:{code:'VOUCHER_EXPIRED',message:'Hết hạn',details:[{voucher_code:'SAN10'}]}});
    return r.fulfill({json:quote(body.platform_voucher_code?40000:body.store_vouchers?.[id(6)]?30000:0)});
  });
  await page.goto('/cart');await btn(page,'Mua hàng').click();
  await expect(page.locator('#checkout-vouchers')).toContainText('SAN10');
  await payWith(page,'Chuyển khoản qua SePay');
  await expect(page.getByRole('button',{name:/Đặt với giá 190.000/})).toBeEnabled();
  await expect(page.locator('.checkout-page')).toContainText('SHOP30');
  await expect(page.locator('#checkout-vouchers strong')).toHaveCount(0);
  await page.getByRole('button',{name:'Chọn Voucher Khác',exact:true}).click();
  await btn(page,'Bỏ tất cả').click();await expect(page.getByRole('dialog')).toContainText('Chưa chọn voucher nào');
  await btn(page,'Đồng ý').click();
  await expect(btn(page,'Đặt hàng')).toBeEnabled();
  await expect(page.getByText(/Tổng cũ/)).toHaveCount(0);
});
test('D-488 rejected COD quote can switch directly to bank transfer',async({page})=>{
  await model(page);
  await page.route('**/api/v1/checkout/quotes',r=>r.request().postDataJSON().payment_methods[id(6)]==='COD'
    ?r.fulfill({status:422,json:{code:'COD_LIMIT_EXCEEDED',message:'Vượt hạn mức COD.'}}):r.fallback());
  await page.goto('/cart');await btn(page,'Mua hàng').click();
  await expect(page.getByRole('link',{name:'Đổi phương thức thanh toán'})).toBeVisible();
  await payWith(page,'Chuyển khoản qua SePay');
  await expect(btn(page,'Đặt hàng')).toBeEnabled();
});
test('D-293 revoked voucher at confirm',async({page})=>{
 await model(page)
 await page.route('**/api/v1/checkout/voucher-suggestions',r=>r.fulfill({json:{selected:{platform_voucher_code:'SALE30'},discount_total_vnd:30000,goods_total_vnd:200000,net_goods_total_vnd:170000}}))
 await page.route('**/api/v1/checkout/quotes',r=>{
 const won=!!r.request().postDataJSON().platform_voucher_code,payable=won?190000:220000
 return r.fulfill({json:{quote_id:id(77),stores:[{store_id:id(6),items:[{product_id:id(4),variant_id:id(5),product_title:'Áo',quantity:2,unit_price_vnd:100000,line_total_vnd:200000}],amounts:{goods_vnd:200000,shipping_vnd:20000,store_discount_vnd:0,platform_discount_vnd:won?30000:0,payable_vnd:payable}}],payable_total_vnd:payable,expires_at:new Date(Date.now()+600000).toISOString()}})})
 await page.route('**/api/v1/orders/batches',r=>r.fulfill({status:422,json:{code:'VOUCHER_INACTIVE',message:'inactive'}}))
 await page.goto('/cart');await page.locator('.cart-voucher-trigger').click();await btn(page,'Đồng ý').click()
 await btn(page,'Mua hàng').click();await btn(page,'Đặt hàng').click()
 await expect(page.getByRole('button',{name:/Đặt với giá 220.000/})).toBeEnabled()
 await expect(page.getByText(/Tổng tăng từ 190.000/)).toBeVisible()
})

test('D-217 two wallet receipts while orders lag, including reload',async({page})=>{
 const {orders,pays}=await twoStoreCheckout(page)
 await page.route('**/api/v1/orders/batches/'+id(61),r=>r.fulfill({json:{orders:orders.map(o=>({...o,payment_status:'PENDING'})),purchase_group_id:id(61),order_ids:orders.map(x=>x.id),payable_total_vnd:240000}}))
 await btn(page,'Đặt hàng').click()
 await expect(page.getByText(/Đã nhận tiền, đang cập nhật đơn/)).toHaveCount(2,{timeout:11000})
 expect(pays).toEqual(orders.map(x=>x.id))
 await page.reload()
 await expect(page.getByText(/Đã nhận tiền, đang cập nhật đơn/)).toHaveCount(2)
 await expect(page.locator('a[href$="/pay"]')).toHaveCount(0)
 expect(pays).toHaveLength(2)
})

test('D-290 missing attempt requires separate explicit resend with the same key',async({page})=>{
 await model(page)
 const calls:{method:string,key:string}[]=[]
 await page.route('**/api/v1/orders/batches',r=>{
   const req=r.request()
   calls.push({method:req.method(),key:req.headers()['idempotency-key']})
   return req.method()==='POST'?r.abort():r.fulfill({status:404,json:{code:'CHECKOUT_NOT_FOUND',message:'Chưa có đơn'}})
 })
 await page.goto('/cart')
 await btn(page,'Mua hàng').click()
 await btn(page,'Đặt hàng').click()
 await btn(page,'Kiểm tra đơn đã gửi').click()
 await expect(btn(page,'Gửi lại yêu cầu đặt hàng')).toBeVisible()
 expect(calls.map(c=>c.method)).toEqual(['POST','GET'])
 await btn(page,'Gửi lại yêu cầu đặt hàng').click()
 await expect.poll(()=>calls.length).toBe(3)
 expect(calls[2].method).toBe('POST')
 expect(calls[0].key).toBeTruthy()
 expect(new Set(calls.map(c=>c.key)).size).toBe(1)
})

test('D-325 dirty new address survives an accidental close', async({page})=>{
 const s=await model(page);
 await page.goto('/customer/addresses');await fillAddress(page);
 await btn(page,'Trở lại').click();
 const dialog=page.getByRole('dialog',{name:'Bỏ thay đổi địa chỉ?'});
 await expect(dialog).toBeVisible();
 await dialog.getByRole('button',{name:'Quay lại',exact:true}).click();
 await expect(page.getByLabel('Họ và tên',{exact:true})).toHaveValue('Người nhận mới');
 await expect(page.getByLabel('Số điện thoại',{exact:true})).toHaveValue('0901234568');
 expect(s.writes).toEqual([]);
});
test('D-165 D-333 D-340 D-326 checkout shows one address link, current wallet amount and no stale voucher error',async({page})=>{
 await model(page);
 await page.goto('/cart');await btn(page,'Mua hàng').click();
 await expect(page.getByRole('link',{name:'Thay đổi địa chỉ'})).toBeVisible();
 await expect(page.getByLabel('Tóm tắt thanh toán').getByText(/Trả khi nhận 220.000/)).toBeVisible();
 await payWith(page,/Ví số dư/);
 const summary=page.getByLabel('Tóm tắt thanh toán');
 await expect(summary).toContainText('Trừ ví 220.000');
 await expect(summary.getByRole('link',{name:'Đổi phương thức'})).toHaveAttribute('href','#checkout-payment');
 await expect(page.locator('#checkout-payment')).not.toContainText('Các gian hàng đang chọn thanh toán khi nhận hàng');
 await page.route('**/api/v1/checkout/voucher-suggestions',r=>r.fulfill({status:422,json:{code:'BAD_CODE',message:'Mã cũ không tồn tại'}}));
 await page.locator('#checkout-vouchers').getByRole('button',{name:'Chọn Voucher',exact:true}).click();
 const field=page.getByLabel('Mã Voucher');
 await field.fill('OLDCODE');await field.press('Enter');
 await expect(page.getByText('Mã cũ không tồn tại')).toBeVisible();
 await field.fill('NEWCODE');
 await expect(page.getByText('Mã cũ không tồn tại')).toHaveCount(0);
});
test('D-295 D-296 retry missing selection or stock uses a fresh read and provides a way back',async({page})=>{
 const s=await model(page);
 await page.goto('/cart');await btn(page,'Mua hàng').click();
 await expect(btn(page,'Đặt hàng')).toBeEnabled();
 await page.route('**/api/v1/cart/items**',r=>r.fulfill({json:{items:[],total:0,page:1,size:100}}));
 await page.reload();
 await expect(page.getByRole('link',{name:'Xem đơn'})).toBeVisible();
 await page.unroute('**/api/v1/cart/items**');
 await page.route('**/api/v1/checkout/quotes',r=>r.fulfill({status:409,json:{code:'INSUFFICIENT_STOCK',message:'Đã hết tồn kho'}}));
 await btn(page,'Thử lại').click();
 await expect(page.getByRole('alert').filter({hasText:'Đã hết tồn kho'})).toContainText('Áo giữ lựa chọn');
 const before=s.quotes.length;
 await page.unroute('**/api/v1/checkout/quotes');
 await btn(page,'Kiểm tra lại tồn').click();
 await expect.poll(()=>s.quotes.length).toBeGreaterThan(before);
 await expect(btn(page,'Đặt hàng')).toBeEnabled();
});
test('D-308 D-338 D-362 D-368 compact settings, no empty application history and invalid entries never submit',async({page})=>{
 await model(page);
 await page.setViewportSize({width:390,height:844});
 await page.goto('/customer/settings');
 await expect(page.getByRole('heading',{name:'Cài đặt quyền riêng tư'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.goto('/customer/store-applications');
 await expect(page.getByText('Hồ sơ của bạn')).toHaveCount(0);
 const name=page.getByLabel(/Tên cửa hàng/),contact=page.getByLabel(/Email hoặc số điện thoại liên hệ/);
 await name.fill('   ');await contact.fill('abc');
 await btn(page,'Gửi hồ sơ').click();
 await expect(name).toHaveAttribute('aria-invalid','true');
 await expect(contact).toHaveAttribute('aria-invalid','true');
 await expect(name).toBeFocused();
 await name.fill('Shop QA');await btn(page,'Gửi hồ sơ').click();await expect(contact).toBeFocused();
});
