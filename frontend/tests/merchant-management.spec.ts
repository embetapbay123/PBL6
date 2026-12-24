import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const f=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id=(n:number)=>'78000000-0000-4000-8000-'+String(n).padStart(12,'0');
async function model(page:Page,{unknownCreate=false,voucherConflict=false,statusUnknown=false}={}){
 let failVoucherReads=false;const memberPages:number[]=[],invitePages:number[]=[],writes:any[]=[];
 const members=Array.from({length:101},(_,n)=>({id:id(1000+n),user_id:id(2000+n),email:'staff'+(n+1)+'@example.test',permissions:['inventory.store.read_adjust'],status:'ACTIVE',version:3}));
 const invitations=Array.from({length:101},(_,n)=>({id:id(3000+n),invited_email:'invite'+(n+1)+'@example.test',permissions:[],status:'PENDING',expires_at:'2099-01-01T00:00:00Z'}));
 let voucher={id:id(4),code:'STORE-EDIT',scope:'STORE',discount_type:'FIXED',discount_value:10000,min_goods_vnd:50000,usage_limit:100,per_customer_limit:1,status:'STOPPED',version:3,starts_at:'2030-01-01T01:02:45Z',ends_at:'2031-01-01T01:02:45Z'},conflicted=false;
 const product={...f.getProduct.response,id:id(5),product_type_id:id(6),title:'Sản phẩm quản lý có tên dài để kiểm tra đúng dòng trên điện thoại',status:'DRAFT',moderation_status:'VISIBLE',version:3,variants:[{id:id(7),sku:'009264',price_vnd:100500,variant_values:{size:'M'},status:'ACTIVE',is_default:true}],images:[]};
 const products=[product];
 const auth={...f.login.response,context:{user_id:id(1),roles:['CUSTOMER','STORE_OWNER'],role_permissions:[],token_version:0,store_membership:{store_id:id(2),role:'OWNER',status:'ACTIVE',permissions:[]}}};
 await page.route('**/api/v1/**',async route=>{const req=route.request(),url=new URL(req.url()),path=url.pathname.replace('/api/v1',''),body=req.postData()?req.postDataJSON():undefined;
  if(path==='/auth/login'||path==='/auth/refresh')return route.fulfill({json:auth,headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});
  if(path==='/me/context')return route.fulfill({json:auth.context});
  if(path==='/product-types')return route.fulfill({json:{items:[{id:id(6),name:'Loại kiểm thử',status:'ACTIVE',attribute_definitions:[]}],page:1,size:100,total:1}});
  if(path==='/store/products'&&req.method()==='POST'){writes.push({path,body});products.push({...product,id:id(8),title:body.title,variants:body.variants});if(unknownCreate)return route.fulfill({status:503,json:{code:'LOST_ACK',message:'Chưa rõ kết quả'}});return route.fulfill({status:201,json:products.at(-1)});}
  if(path==='/store/products')return route.fulfill({json:{items:products,page:1,size:20,total:products.length}});
  if(path==='/store/products/'+id(5))return route.fulfill({json:product});
  if(path==='/store/inventory')return route.fulfill({json:{items:product.variants.map(v=>({variant_id:v.id,product_id:product.id,product_title:product.title,sku:v.sku,variant_values:v.variant_values,quantity:0,reserved_quantity:0,available_quantity:0,version:0})),total:product.variants.length,page:1,size:100}});
  if(path==='/store/staff'){const page=Number(url.searchParams.get('page')??1),size=Number(url.searchParams.get('size')??20);memberPages.push(page);return route.fulfill({json:{items:members.slice((page-1)*size,page*size),total:members.length,page,size}});}
  if(path==='/store/staff/invitations'){const page=Number(url.searchParams.get('page')??1),size=Number(url.searchParams.get('size')??20);invitePages.push(page);return route.fulfill({json:{items:invitations.slice((page-1)*size,page*size),total:invitations.length,page,size}});}
  if(path.startsWith('/store/staff/invitations/')&&path.endsWith('/revoke')&&req.method()==='POST'){writes.push({path});const index=invitations.findIndex(i=>path.endsWith(i.id+'/revoke'));if(index>=0)invitations.splice(index,1);return route.fulfill({json:{id:path.split('/').at(-1),status:'REVOKED'}});}
  if(path.startsWith('/store/staff/')&&req.method()==='PATCH'){writes.push({path,body});const m=members.find(m=>path.endsWith(m.id));if(m)Object.assign(m,body,{version:m.version+1});return route.fulfill({json:m});}
  if(path==='/store/vouchers')return failVoucherReads?route.fulfill({status:503,json:{code:'READ_UNAVAILABLE',message:'Chưa đọc lại được voucher'}}):route.fulfill({json:{items:[voucher],total:1,page:1,size:20}});
  if(path==='/store/vouchers/'+id(4)&&req.method()==='PATCH'){writes.push({path,body});if(voucherConflict&&!conflicted){conflicted=true;voucher={...voucher,version:4,discount_value:7777};return route.fulfill({status:409,json:{code:'VERSION_CONFLICT',message:'Voucher đã thay đổi'}});}expect(body.expected_version).toBe(voucher.version);voucher={...voucher,...body,version:voucher.version+1};if(statusUnknown&&body.status){failVoucherReads=true;return route.fulfill({status:503,json:{code:'LOST_ACK',message:'Chưa rõ kết quả quyết định voucher'}});}return route.fulfill({json:voucher});}
  return route.fulfill({status:404,json:{code:'NOT_FOUND',message:'Fixture chưa cấu hình '+path}});
 });
 await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('owner@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('heading',{name:'Đã đăng nhập',exact:true})).toBeVisible();return {writes,memberPages,invitePages,product,recoverVoucher:()=>{failVoucherReads=false;}};
}
async function confirmNavigation(page:Page,action:()=>Promise<unknown>,accept:boolean){const handled=page.waitForEvent('dialog').then(async dialog=>{expect(dialog.type()).toBe('confirm');if(accept)await dialog.accept();else await dialog.dismiss();});await Promise.all([handled,action()]);}
async function createForm(page:Page){
 await page.goto('/seller/products');
 await page.getByRole('link',{name:'Thêm sản phẩm',exact:true}).click();
 const form=page.getByRole('main');
 await form.getByRole('combobox',{name:/Ngành hàng/}).selectOption(id(6));
 await form.getByLabel('Tên sản phẩm',{exact:true}).fill('Món mới kiểm thử');
 await form.getByLabel('SKU Mặc định').fill('009264');
 await form.getByLabel('Giá Mặc định').fill('100500');
 return form;
}
test('product create accepts integer VND100500 and preserves leading-zero SKU',async({page})=>{
 const m=await model(page),form=await createForm(page);
 await form.getByRole('button',{name:'Lưu nháp'}).click();
 await expect(page).toHaveURL(/\/seller\/products$/);
 expect(m.writes[0].body.variants[0]).toMatchObject({sku:'009264',price_vnd:100500});
});
test('price input accepts integer VND boundaries and rejects negatives fractions and unsafe amounts before POST',async({page})=>{
 const m=await model(page),form=await createForm(page),price=form.getByLabel('Giá Mặc định'),save=form.getByRole('button',{name:'Lưu nháp'});
 for(const value of ['0','100001','100500','9007199254740991']){
  await price.fill(value);await expect(price).toHaveValue(value);await expect(save).toBeEnabled();
 }
 for(const value of ['-1','100000.5','9007199254740992']){
  await price.fill(value);await expect(price).toHaveValue(value);await expect(price).toHaveAttribute('aria-invalid','true');await expect(save).toBeDisabled();
 }
 expect(m.writes).toHaveLength(0);
});
test('503 after product create freezes input and cannot issue a second create',async({page})=>{
 const m=await model(page,{unknownCreate:true}),form=await createForm(page);
 const save=form.getByRole('button',{name:'Lưu nháp'});
 await save.click();await expect(form.getByText(/Chưa rõ sản phẩm đã được tạo/)).toBeVisible();
 await expect(save).toBeDisabled();await expect(form.getByLabel('Tên sản phẩm',{exact:true})).toBeDisabled();
 await page.getByRole('navigation',{name:'Vị trí trang'}).getByRole('link',{name:'Sản phẩm',exact:true}).click();
 await page.getByRole('button',{name:'Làm mới'}).click();await expect(page.locator('tbody')).toContainText('Món mới kiểm thử');
 expect(m.writes).toHaveLength(1);
});
test('mobile product actions do not stick over identified rows',async({page})=>{
 test.skip(process.env.CORE_FIX_DESKTOP_ONLY==='1','Mobile waived by user; historical evidence retained.');
 await model(page);await page.goto('/seller/products');for(const width of [1440,1024,768,390]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);if(width===390)expect(await page.locator('tbody td:last-child').first().evaluate(e=>getComputedStyle(e).position)).toBe('static');await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:test.info().outputPath('products-'+width+'.png'),fullPage:true});}
});
test('dirty product edit warns once and keeps the draft when navigation is declined',async({page})=>{
 await model(page);await page.goto('/seller/products/'+id(5)+'/edit');await page.getByLabel('Tên sản phẩm',{exact:true}).fill('Bản nháp cần giữ');await confirmNavigation(page,()=>page.getByRole('navigation',{name:'Vị trí trang'}).getByRole('link',{name:'Sản phẩm',exact:true}).click(),false);await expect(page).toHaveURL(/\/edit$/);await expect(page.getByLabel('Tên sản phẩm',{exact:true})).toHaveValue('Bản nháp cần giữ');await confirmNavigation(page,()=>page.getByRole('navigation',{name:'Vị trí trang'}).getByRole('link',{name:'Sản phẩm',exact:true}).click(),true);await expect(page).toHaveURL(/\/seller\/products$/);
});
test('Back preserves two dirty product sections with one warning; accepting it leaves without a stale guard',async({page})=>{
 await model(page);await page.goto('/seller/products');await page.locator('tbody').getByRole('link',{name:/^Cập nhật /}).click();await page.getByLabel('Tên sản phẩm',{exact:true}).fill('Tên chưa lưu');await page.getByLabel('SKU Mặc định',{exact:true}).fill('009264-CHUA-LUU');let dialogs=0;page.on('dialog',()=>{dialogs++;});
 await confirmNavigation(page,()=>page.goBack(),false);await expect(page).toHaveURL(/\/edit$/);await expect(page.getByLabel('Tên sản phẩm',{exact:true})).toHaveValue('Tên chưa lưu');await expect(page.getByLabel('SKU Mặc định',{exact:true})).toHaveValue('009264-CHUA-LUU');expect(dialogs).toBe(1);
 await confirmNavigation(page,()=>page.goBack(),true);await expect(page).toHaveURL(/\/seller\/products$/);expect(dialogs).toBe(2);await page.goForward();await expect(page.getByLabel('Tên sản phẩm',{exact:true})).not.toHaveValue('Tên chưa lưu');await page.getByRole('navigation',{name:'Vị trí trang'}).getByRole('link',{name:'Sản phẩm',exact:true}).click();await expect(page).toHaveURL(/\/seller\/products$/);expect(dialogs).toBe(2);
});
test('Forward also protects an unsaved image URL and preserves the forward history after declining',async({page})=>{
 await model(page);await page.goto('/seller/products');await page.locator('tbody').getByRole('link',{name:/^Cập nhật /}).click();await page.getByRole('navigation',{name:'Vị trí trang'}).getByRole('link',{name:'Sản phẩm',exact:true}).click();await page.goBack();await page.getByRole('textbox',{name:'Link ảnh',exact:true}).fill('https://example.test/unsaved.png');
 await confirmNavigation(page,()=>page.goForward(),false);await expect(page).toHaveURL(/\/edit$/);await expect(page.getByRole('textbox',{name:'Link ảnh',exact:true})).toHaveValue('https://example.test/unsaved.png');await confirmNavigation(page,()=>page.goForward(),true);await expect(page).toHaveURL(/\/seller\/products$/);
});
test('a successful section save releases its guard and a pending variant edit still has its own protection',async({page})=>{
 const m=await model(page);await page.route('**/api/v1/store/products/'+id(5),async route=>{if(route.request().method()==='PATCH'){const body=route.request().postDataJSON();expect(body.expected_version).toBe(3);Object.assign(m.product,body,{version:4});}await route.fulfill({json:m.product});});await page.goto('/seller/products/'+id(5)+'/edit');await page.getByLabel('Tên sản phẩm',{exact:true}).fill('Tên đã lưu');await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();await expect(page.getByRole('status')).toContainText('Đã lưu sản phẩm');await page.getByRole('navigation',{name:'Vị trí trang'}).getByRole('link',{name:'Sản phẩm',exact:true}).click();await expect(page).toHaveURL(/\/seller\/products$/);await page.locator('tbody').getByRole('link',{name:/^Cập nhật /}).click();await page.getByLabel('SKU Mặc định',{exact:true}).fill('DANG-NHAP');await confirmNavigation(page,()=>page.getByRole('navigation',{name:'Vị trí trang'}).getByRole('link',{name:'Sản phẩm',exact:true}).click(),false);await expect(page.getByLabel('SKU Mặc định',{exact:true})).toHaveValue('DANG-NHAP');
});
test('staff and invitation pagination are independent and reach entries beyond100',async({page})=>{
 const m=await model(page);await page.goto('/seller/staff');for(let n=2;n<=6;n++){await page.getByRole('navigation',{name:'Trang nhân viên',exact:true}).getByRole('button',{name:'Trang sau',exact:true}).click();await expect(page.getByRole('navigation',{name:'Trang nhân viên',exact:true})).toContainText('Trang '+n+' · 101 kết quả');}await expect(page.getByText('staff101@example.test',{exact:true})).toBeVisible();await page.getByRole('button',{name:/^Lời mời/}).click();await expect(page.getByRole('navigation',{name:'Trang lời mời',exact:true})).toContainText('Trang 1');
 for(let n=2;n<=6;n++){await page.getByRole('navigation',{name:'Trang lời mời',exact:true}).getByRole('button',{name:'Trang sau',exact:true}).click();await expect(page.getByRole('navigation',{name:'Trang lời mời',exact:true})).toContainText('Trang '+n+' · 101 kết quả');}await expect(page.getByRole('button',{name:'Thu hồi',exact:true})).toHaveCount(1);await page.getByRole('button',{name:'Thu hồi',exact:true}).click();await page.getByRole('button',{name:'Thu hồi lời mời',exact:true}).click();await expect(page.getByRole('navigation',{name:'Trang lời mời',exact:true})).toContainText('Trang 5 · 100 kết quả');expect(m.memberPages).toContain(6);expect(m.invitePages).toContain(6);expect(m.writes.at(-1).path).toContain(id(3100));await page.getByRole('button',{name:/^Nhân viên/}).click();await expect(page.getByRole('navigation',{name:'Trang nhân viên',exact:true})).toContainText('Trang 6');
});
test('voucher edit preserves seconds, version and scope; stopped voucher can be reopened',async({page})=>{
 const m=await model(page);await page.goto('/seller/vouchers');await page.getByRole('button',{name:'Chỉnh sửa STORE-EDIT',exact:true}).click();await expect(page.getByRole('textbox',{name:'Mã voucher',exact:true})).toHaveAttribute('readonly','');await expect(page.getByRole('button',{name:'Bật lại STORE-EDIT',exact:true})).toBeDisabled();await page.getByRole('spinbutton',{name:/^Mức giảm \(/}).fill('100500');await page.getByRole('button',{name:'Xác nhận',exact:true}).click();await expect(page.getByRole('heading',{name:'Sửa mã giảm giá',exact:true})).toHaveCount(0);expect(m.writes[0].body).toMatchObject({expected_version:3,discount_value:100500,starts_at:'2030-01-01T01:02:45.000Z',ends_at:'2031-01-01T01:02:45.000Z'});expect(m.writes[0].body).not.toHaveProperty('scope');expect(m.writes[0].body).not.toHaveProperty('code');await page.getByRole('button',{name:'Bật lại STORE-EDIT',exact:true}).click();expect(m.writes[1].body).toEqual({status:'ACTIVE',expected_version:4});
});
test('voucher409 requires explicit readback, takes the field changed elsewhere and keeps the rest of the draft',async({page})=>{
 const m=await model(page,{voucherConflict:true});await page.goto('/seller/vouchers');await page.getByRole('button',{name:'Chỉnh sửa STORE-EDIT',exact:true}).click();await page.getByRole('spinbutton',{name:/^Mức giảm \(/}).fill('100500');await page.getByRole('spinbutton',{name:'Tổng lượt sử dụng tối đa',exact:true}).fill('250');await page.getByRole('button',{name:'Xác nhận',exact:true}).click();await expect(page.getByRole('button',{name:'Xác nhận',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Đọc lại voucher trước khi sửa tiếp',exact:true}).click();expect(m.writes).toHaveLength(1);await expect(page.getByText('Bản hiện tại trên server',{exact:true})).toBeVisible();await expect(page.getByText(/Đã cập nhật các trường thay đổi từ lần lưu khác/)).toBeVisible();await expect(page.getByRole('spinbutton',{name:/^Mức giảm \(/})).toHaveValue('7777');await expect(page.getByRole('spinbutton',{name:'Tổng lượt sử dụng tối đa',exact:true})).toHaveValue('250');await page.getByRole('button',{name:'Xác nhận',exact:true}).click();await expect.poll(()=>m.writes.length).toBe(2);expect(m.writes[1].body).toMatchObject({expected_version:4,discount_value:7777,usage_limit:250});
});

test('Seller search is sent to the server by SKU and filters survive editor return and Back/Forward',async({page})=>{
 const m=await model(page),requests:any[]=[];await page.route('**/api/v1/store/products?*',route=>{const url=new URL(route.request().url()),q=url.searchParams.get('q'),status=url.searchParams.get('status');requests.push({q,status});return route.fulfill({json:{items:q?[m.product]:[{...m.product,id:id(99),title:'Món khác ở trang đầu'}],total:q?1:301,page:1,size:20}});});
 await page.goto('/seller/products');await page.getByRole('searchbox',{name:'Tìm tên hoặc SKU trong Shop',exact:true}).fill('009264');await page.getByRole('button',{name:/^Bản nháp/}).click();await expect(page.locator('tbody')).toContainText(m.product.title);await expect.poll(()=>requests).toContainEqual({q:'009264',status:'DRAFT'});await page.locator('tbody').getByRole('link',{name:/^Cập nhật /}).click();await expect(page).toHaveURL(/\/edit$/);await page.getByRole('navigation',{name:'Vị trí trang'}).getByRole('link',{name:'Sản phẩm',exact:true}).click();await expect(page).toHaveURL(/q=009264.*status=DRAFT/);await expect(page.getByRole('searchbox',{name:'Tìm tên hoặc SKU trong Shop',exact:true})).toHaveValue('009264');await page.goBack();await expect(page).toHaveURL(/\/edit$/);await page.goForward();await expect(page).toHaveURL(/q=009264.*status=DRAFT/);
});

test('a lost status ACK and failed readback cannot issue a second voucher mutation before explicit readback',async({page})=>{
 const m=await model(page,{statusUnknown:true});await page.goto('/seller/vouchers');await page.getByRole('button',{name:'Bật lại STORE-EDIT',exact:true}).click();const review=page.getByRole('region',{name:'Kiểm tra quyết định voucher',exact:true});await expect(review).toContainText('STORE-EDIT');await expect(page.getByRole('alert').filter({hasText:'Chưa đọc lại được voucher'})).toBeVisible();expect(m.writes).toHaveLength(1);m.recoverVoucher();await review.getByRole('button',{name:'Làm mới',exact:true}).click();await expect(page.getByRole('status')).toContainText('Trạng thái đã đạt yêu cầu');await expect(page.getByRole('button',{name:'Dừng STORE-EDIT',exact:true})).toBeEnabled();expect(m.writes).toHaveLength(1);expect(m.writes[0].body).toEqual({status:'ACTIVE',expected_version:3});
});
