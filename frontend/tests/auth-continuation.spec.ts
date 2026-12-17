import {test,expect,type Page,type BrowserContext,type Route} from '@playwright/test';
import {readFileSync} from 'node:fs';
const f=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id=(n:number)=>'85000000-0000-4000-8000-'+String(n).padStart(12,'0');
async function model(page:Page,context:BrowserContext){
 const state={logged:false,held:undefined as Route|undefined,hold:false,writes:[] as string[]};
 await context.route('**/api/v1/**',route=>{const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1','');
  const auth={...f.login.response,context:{user_id:id(9),roles:['CUSTOMER'],role_permissions:[],token_version:0}};
  if(path==='/auth/login'){state.logged=true;return route.fulfill({json:auth,headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});}
  if(path==='/auth/refresh')return state.logged?route.fulfill({json:auth}):route.fulfill({status:401,json:{code:'NO_SESSION',message:'Chưa đăng nhập'}});
  if(path==='/auth/register'){state.writes.push(path);if(state.hold){state.held=route;return;}return route.fulfill({status:201,json:{status:'OK',message:'Kiểm tra email để xác thực.'}});}
  if(req.method()!=='GET')state.writes.push(path);
  if(path==='/products/'+id(1))return route.fulfill({json:{...f.getProduct.response,id:id(1),store_id:id(2),title:'Áo tiếp tục sau xác thực',images:[],status:'ACTIVE',moderation_status:'VISIBLE',variant_axes:[{code:'size',name:'Cỡ'}],variants:[{id:id(3),sku:'OPAQUE',price_vnd:100000,variant_values:{size:'L'},is_default:true,status:'ACTIVE',available_quantity:3}]}});
  if(path==='/stores/'+id(2))return route.fulfill({json:{id:id(2),name:'Store lựa chọn',shipping_fee_vnd:20000}});
  return route.fulfill({json:{items:[],page:1,size:100,total:0}});
 });await page.goto('/products/'+id(1));await page.getByRole('spinbutton',{name:'Số lượng',exact:true}).fill('2');await page.getByRole('link',{name:'Đăng nhập để mua ngay',exact:true}).click();return state;
}
async function logIn(page:Page){await page.getByLabel('Email',{exact:true}).fill('fixture@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();}
for(const route of ['register','forgot-password'])test('another tab login gives an explicit safe continuation on '+route,async({page,context})=>{
 const s=await model(page,context);await page.locator('form').getByRole('link',{name:route==='register'?'Đăng ký tài khoản':'Quên mật khẩu',exact:true}).click();await expect(page).toHaveURL(new RegExp('/'+route+'$'));const other=await context.newPage();await other.goto('/login');await logIn(other);await expect(other.getByRole('heading',{name:'Đã đăng nhập',exact:true})).toBeVisible();await page.getByRole('button',{name:'Mua tiếp',exact:true}).click();await expect(page).toHaveURL(new RegExp('/products/'+id(1)+'$'));await expect(page.getByRole('spinbutton',{name:'Số lượng',exact:true})).toHaveValue('2');await expect(page.getByText('Phân loại: L',{exact:true})).toBeVisible();expect(s.writes).toEqual([]);
});
test('expired return opens the product without restoring its stale quantity or writing a transaction',async({page,context})=>{
 const s=await model(page,context);await page.evaluate(()=>{const value=JSON.parse(sessionStorage.getItem('pbl6_auth_return')!);value.expires=Date.now()-1;sessionStorage.setItem('pbl6_auth_return',JSON.stringify(value));});await logIn(page);await expect(page).toHaveURL(/\/login$/);await expect(page.getByRole('status')).toContainText('đã hết hạn');await page.getByRole('link',{name:'Mở lại trang mua sắm',exact:true}).click();await expect(page.getByRole('spinbutton',{name:'Số lượng',exact:true})).toHaveValue('1');expect(s.writes).toEqual([]);
});
for(const target of ['https://other.test/path','//other.test/','/products/'+id(1)+'?redirect=https://other.test'])test('rejects an untrusted auth return '+target,async({page,context})=>{
 const s=await model(page,context);await page.evaluate(({path})=>sessionStorage.setItem('pbl6_auth_return',JSON.stringify({path,expires:Date.now()+60000})),{path:target});await logIn(page);await expect(page.getByRole('heading',{name:'Đã đăng nhập',exact:true})).toBeVisible();expect(new URL(page.url()).pathname).toBe('/login');expect(await page.evaluate(()=>sessionStorage.getItem('pbl6_auth_return'))).toBeNull();expect(s.writes).toEqual([]);
});
test('a choice that expires while continuation is visible must be reviewed rather than silently restored',async({page,context})=>{
 const s=await model(page,context);await page.locator('form').getByRole('link',{name:'Quên mật khẩu',exact:true}).click();const other=await context.newPage();await other.goto('/login');await logIn(other);await expect(page.getByRole('button',{name:'Mua tiếp',exact:true})).toBeVisible();await page.evaluate(()=>{const value=JSON.parse(sessionStorage.getItem('pbl6_auth_return')!);value.expires=Date.now()-1;sessionStorage.setItem('pbl6_auth_return',JSON.stringify(value));});await page.getByRole('button',{name:'Mua tiếp',exact:true}).click();await expect(page.getByRole('status')).toContainText('đã hết hạn');await expect(page).toHaveURL(/\/forgot-password$/);expect(s.writes).toEqual([]);
});
test('registration fields stay frozen while the submitted identity is pending',async({page,context})=>{
 const s=await model(page,context);await page.locator('form').getByRole('link',{name:'Đăng ký tài khoản',exact:true}).click();await expect(page.getByRole('heading',{name:'Đăng ký tài khoản',exact:true})).toBeVisible();await page.getByLabel('Email',{exact:true}).fill('fixture@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');s.hold=true;await page.getByRole('button',{name:'Đăng ký',exact:true}).click();await expect(page.getByLabel('Email',{exact:true})).toBeDisabled();await expect(page.getByLabel('Mật khẩu',{exact:true})).toBeDisabled();await expect.poll(()=>!!s.held).toBe(true);await s.held!.fulfill({status:201,json:{status:'OK',message:'Kiểm tra email'}});await expect(page.getByRole('status')).toContainText('Kiểm tra email');expect(s.writes).toEqual(['/auth/register']);
});
test('D-12: signing in finishes a guest cart addition only once',async({page,context})=>{
 const s=await model(page,context);await page.evaluate(()=>sessionStorage.removeItem('pbl6_auth_return'));await page.route('**/api/v1/products?*',route=>route.fulfill({json:{items:[{...f.getProduct.response,id:id(1),store_id:id(2),title:'Áo tiếp tục sau xác thực',status:'ACTIVE',variants:[{id:id(3),sku:'OPAQUE',price_vnd:100000,status:'ACTIVE',is_default:true,variant_values:{size:'L'},available_quantity:3}]}],page:1,size:20,total:1}}));await page.goto('/');await page.locator('.product-card').getByRole('button',{name:'Thêm vào giỏ',exact:true}).click();await logIn(page);await expect(page).toHaveURL(new RegExp('/products/'+id(1)+'(\\?variant='+id(3)+')?$'));await expect.poll(()=>s.writes).toEqual(['/cart/items']);
 await page.reload();
 await expect(page.getByRole('heading',{name:'Áo tiếp tục sau xác thực'})).toBeVisible();
 expect(s.writes).toEqual(['/cart/items']);
});
test('Guest cart login returns to the current account cart without restoring foreign cart IDs',async({page,context})=>{
 const s=await model(page,context);await page.evaluate(()=>sessionStorage.removeItem('pbl6_auth_return'));await page.goto('/cart');await page.getByRole('link',{name:'Đăng nhập',exact:true}).click();await logIn(page);await expect(page).toHaveURL(/\/cart$/);await expect(page.getByText('Giỏ hàng của bạn đang trống.',{exact:true})).toBeVisible();expect(s.writes).toEqual([]);
});
for(const width of (process.env.CORE_FIX_DESKTOP_ONLY==='1'?[1440,1024,768]:[1440,1024,768,390]))test('auth continuation is readable and keyboard-operable at '+width+'px',async({page,context},info)=>{
 await page.setViewportSize({width,height:900});const s=await model(page,context);await page.locator('form').getByRole('link',{name:'Đăng ký tài khoản',exact:true}).click();const other=await context.newPage();await other.goto('/login');await logIn(other);const button=page.getByRole('button',{name:'Mua tiếp',exact:true});await expect(button).toBeEnabled();await button.scrollIntoViewIfNeeded();await button.focus();await expect(button).toBeFocused();expect(await button.evaluate(e=>{const r=e.getBoundingClientRect(),top=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return top===e||e.contains(top);})).toBe(true);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:info.outputPath('auth-continuation-'+width+'.png')});await page.keyboard.press('Enter');await expect(page).toHaveURL(new RegExp('/products/'+id(1)+'$'));await expect(page.getByRole('spinbutton',{name:'Số lượng',exact:true})).toHaveValue('2');expect(s.writes).toEqual([]);
});

test('D-12 guest chooses the second variant on a card and login adds exactly that one once',async({page,context})=>{
 await model(page,context)
 await page.evaluate(()=>sessionStorage.removeItem('pbl6_auth_return'))
 const product={...f.getProduct.response,id:id(1),store_id:id(2),title:'Áo chọn cỡ',images:[],status:'ACTIVE',moderation_status:'VISIBLE',variant_axes:[{code:'size',name:'Cỡ'}],variants:['L','XL'].map((size,i)=>({id:id(3+i),sku:size,price_vnd:100000,status:'ACTIVE',is_default:i===0,variant_values:{size},available_quantity:3}))}
 const writes:any[]=[]
 await page.route('**/api/v1/products?*',r=>r.fulfill({json:{items:[product],page:1,size:20,total:1}}))
 await page.route('**/api/v1/products/'+product.id,r=>r.fulfill({json:product}))
 await page.route('**/api/v1/cart/items',r=>{if(r.request().method()==='POST')writes.push(r.request().postDataJSON());return r.fulfill({json:{id:id(22)}})})
 await page.goto('/')
 await page.locator('.product-card').getByRole('button',{name:'Chọn phân loại',exact:true}).click()
 const dialog=page.getByRole('dialog')
 await dialog.getByText('XL',{exact:true}).click()
 await dialog.getByRole('button',{name:'Thêm vào giỏ'}).click()
 await logIn(page)
 await expect.poll(()=>writes).toEqual([{product_id:id(1),variant_id:id(4),quantity:1}])
 await page.reload()
 await expect(page.getByRole('heading',{name:'Áo chọn cỡ'})).toBeVisible()
 expect(writes).toHaveLength(1)
})

test('D-210 login resumes Buy Now at checkout without adding or placing the order',async({page,context})=>{
 const state=await model(page,context);
 await logIn(page);await expect(page).toHaveURL(/\/checkout$/);
 await expect(page.getByRole('heading',{name:'Kiểm tra và đặt hàng'})).toBeVisible();
 expect(state.writes).toEqual([]);
 await page.getByRole('link',{name:/Quay lại sản phẩm/}).click();
 await expect(page.locator('#purchase-quantity')).toHaveValue('2');
});
test('D-11 D-172 D-179 selection survives refresh, sign-in and add confirmation',async({page,context})=>{
 await model(page,context);await page.evaluate(()=>sessionStorage.removeItem('pbl6_auth_return'));
 const product={...f.getProduct.response,id:id(1),store_id:id(2),title:'Áo chọn cỡ',images:[],status:'ACTIVE',moderation_status:'VISIBLE',variant_axes:[{code:'size',name:'Cỡ'}],variants:['L','XL'].map((size,i)=>({id:id(3+i),sku:size,price_vnd:100000+i*50000,variant_values:{size},is_default:!i,status:'ACTIVE',available_quantity:i?24:13}))};
 const writes:any[]=[];
 await page.route('**/api/v1/products/'+product.id,r=>r.fulfill({json:product}));
 await page.route('**/api/v1/cart/items',r=>{if(r.request().method()==='POST')writes.push(r.request().postDataJSON());return r.fulfill({json:{id:id(22)}})});
 await page.goto('/products/'+product.id);
 const units=page.locator('#purchase-quantity');
 await units.fill('30');await expect(page.getByText(/Chỉ còn 13/)).toBeVisible();
 await page.getByRole('button',{name:/XL/}).first().click();await expect(page.getByText(/Chỉ còn 13/)).toHaveCount(0);
 await units.fill('30');await expect(page.getByText(/Mỗi lần mua tối đa 19/)).toBeVisible();
 await page.getByRole('button',{name:'Giảm số lượng'}).click();await expect(page.getByText(/Mỗi lần mua tối đa 19/)).toHaveCount(0);
 await units.fill('2');await expect(page).toHaveURL(new RegExp('variant='+id(4)));
 await page.reload();await expect(units).toHaveValue('2');await expect(page.locator('.market-detail-price')).toContainText('150.000');
 await page.getByRole('link',{name:'Đăng nhập để thêm vào giỏ hàng'}).click();
 await logIn(page);
 await expect(page.getByRole('status').filter({hasText:/XL × 2/})).toBeVisible();
 await expect(units).toHaveValue('2');await page.reload();await expect(units).toHaveValue('2');
 expect(writes).toEqual([{product_id:id(1),variant_id:id(4),quantity:2}]);
});
for(const width of [360,390,430])test('D-298 D-361 D-367 visible price and no empty choices '+width,async({page,context})=>{
 await page.setViewportSize({width,height:844});
 await model(page,context);
 const product={...f.getProduct.response,id:id(1),store_id:id(2),title:'Ấm trà kim loại hình học',images:[{image_url:'https://fixture.test/photo.png'}],status:'ACTIVE',attributes:{},moderation_status:'VISIBLE',review_summary:{count:0,average:0},variants:[{id:id(3),sku:'TEA',price_vnd:349000,variant_values:{},is_default:true,status:'ACTIVE',available_quantity:0}]};
 await page.route('**/api/v1/products/'+product.id,r=>r.fulfill({json:product}));
 await page.route('**/photo.png',route=>route.abort());
 await page.goto('/products/'+product.id);
 const price=page.locator('.market-detail-price');
 await expect(price).toBeInViewport({ratio:1});
 expect(await price.evaluate(el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.left+10,b.top+b.height/2));})).toBe(true);
 await expect(page.locator('.market-detail-thumbnails,#purchase-quantity,a[href="#reviews"],.product-attributes')).toHaveCount(0);
 await expect(page.getByText('Sản phẩm tạm hết hàng.')).toBeVisible();
});
test('D-305 D-387 login destinations and show/hide controls are unambiguous',async({page,context})=>{
 await model(page,context);
 await expect(page.locator('a[href="/register"]')).toHaveCount(1);
 await expect(page.locator('a[href="/forgot-password"]')).toHaveCount(1);
 for(const [path,code] of [['/verify-email','mã xác thực'],['/reset-password','mã đặt lại']]){
  await page.goto(path);await page.getByRole('button',{name:'Hiện '+code}).click();
  await expect(page.getByRole('button',{name:'Ẩn '+code})).toBeVisible();
 }
});
