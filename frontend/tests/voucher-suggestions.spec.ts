import {test,expect,type Page,type Route} from '@playwright/test';
import {readFileSync} from 'node:fs';
const f=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id=(n:number)=>'b1020000-0000-4000-8000-'+String(n).padStart(12,'0');
const user=id(1),store=id(2),product=id(3),variant=id(4),line=id(5);
async function model(page:Page, openCartPicker = true){
 const state={changed:"",requests:[] as any[],errors:[] as string[],reject:false,limited:false,hold:false,pending:undefined as Route|undefined};
 const paged=(items:any[])=>({items,total:items.length,page:1,size:20});
 const p={...f.getProduct.response,id:product,store_id:store,title:'Áo sơ mi xanh',status:'ACTIVE',moderation_status:'VISIBLE',variants:[{id:variant,status:'ACTIVE',sku:'SKU',price_vnd:100000,available_quantity:5,variant_values:{size:'M'}}]};
 await page.context().addCookies([{name:'pbl6_csrf',value:'fixture',url:process.env.WEB_TEST_URL!}]);
 await page.route('**/api/v1/**',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname.replace('/api/v1','');
  const reply=(json:any)=>route.fulfill({json});
  if(path.startsWith('/auth/'))return reply({...f.login.response,context:{user_id:user,roles:['CUSTOMER'],role_permissions:[],token_version:0}});
  if(path==='/me')return reply({...f.getProfile.response,user_id:user});
  if(path==='/me/wallet')return reply({balance_vnd:0,status:'ACTIVE',bank_links:[],transactions:[]});
  if(path==='/me/addresses')return reply(paged([{id:id(7),recipient_name:'Khách thử',phone:'0901112233',line1:'1 Đường thử',ward:'Phường A',district:'Quận B',city:'Đà Nẵng',is_default:true}]));
  if(path==='/cart/items')return reply(paged([{id:line,store_id:store,product_id:product,variant_id:variant,quantity:2}]));
  if(path==='/products')return reply(paged([p]));
  if(path==='/products/'+product)return reply(p);
  if(path==='/stores/'+store)return reply({id:store,name:'Gian hàng áo',shipping_fee_vnd:20000});
  if(path==='/me/vouchers')return reply(paged([{id:id(9),code:'SMALL',scope:'STORE',store_id:store,discount_type:'FIXED',discount_value:20000,min_goods_vnd:0,ends_at:'2030-01-01T00:00:00Z'}]));
  if(path==='/checkout/voucher-suggestions'){
   const body=req.postDataJSON();state.requests.push(body);
   if(state.hold){state.pending=route;return;}
   if(state.reject||body.code==='INVALID')return route.fulfill({status:422,json:{code:'VOUCHER_OUT_OF_QUOTA',message:'Mã vừa hết lượt. Hãy chọn mã khác.',details:[]}});
   const selected=body.mode==='AUTO'?{store_vouchers:{[store]:'SMALL'},platform_voucher_code:'PLATFORM'}:body.code?{store_vouchers:{[store]:body.code}}:{...(body.store_vouchers&&Object.keys(body.store_vouchers).length?{store_vouchers:body.store_vouchers}:{}),...(body.platform_voucher_code?{platform_voucher_code:body.platform_voucher_code}:{})};
   const discount=selected.platform_voucher_code?70000:selected.store_vouchers?20000:0;
   const quote=body.address_id?{quote_id:id(8),expires_at:new Date(Date.now()+60000).toISOString(),payable_total_vnd:220000-discount,stores:[{
    store_id:store,amounts:{goods_vnd:200000,store_discount_vnd:20000,platform_discount_vnd:discount-20000,shipping_vnd:20000,payable_vnd:220000-discount},
    items:[{product_id:product,variant_id:state.changed==='variant'?id(99):variant,quantity:state.changed==='quantity'?9:2,unit_price_vnd:100000,line_total_vnd:200000}]
   }],address_snapshot:{id:id(7),recipient_name:state.changed==='address'?'Người khác':'Khách thử',phone:'0901112233',line1:'1 Đường thử',ward:'Phường A',district:'Quận B',city:'Đà Nẵng'}}:undefined;
   return reply({selected,goods_total_vnd:200000,discount_total_vnd:discount,net_goods_total_vnd:200000-discount,optimality:body.mode==='AUTO'?(state.limited?'LIMITED':'OPTIMAL'):'MANUAL',quote});
  }
  return reply(paged([]));
 });
 page.on('pageerror',e=>state.errors.push(e.message));await page.goto('/cart');if(openCartPicker)await page.getByRole('button',{name:/Mã giảm giá/}).click();
 return state;
}
test('first open auto-selects for selected cart lines and shows savings excluding shipping',async({page})=>{
 const s=await model(page);const dialog=page.getByRole('dialog');await expect(dialog).toContainText('Ưu đãi tốt nhất');await expect(dialog).toContainText('70.000');await expect(dialog).toContainText('130.000');await expect(dialog).toContainText('chưa gồm phí giao hàng');expect(s.requests).toEqual([{cart_item_ids:[line],mode:'AUTO'}]);
 await dialog.getByRole('button',{name:'Áp dụng',exact:true}).click();await expect(dialog).toHaveCount(0);expect(s.requests.at(-1)).toMatchObject({mode:'MANUAL',store_vouchers:{[store]:'SMALL'},platform_voucher_code:'PLATFORM'});
 await page.getByRole('button',{name:/Mã giảm giá/}).click();await expect(page.getByRole('dialog')).toContainText('Ưu đãi đã chọn');expect(s.requests.at(-1).mode).toBe('MANUAL');expect(s.errors).toEqual([]);
});
test('a repurchase only quotes the vouchers of shops in the current cart',async({page})=>{
 const state=await model(page);
 await page.getByRole('dialog').getByRole('button',{name:'Áp dụng',exact:true}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.evaluate(()=>{
   const key=Object.keys(sessionStorage).find(k=>k.startsWith("pbl6_cart_vouchers_")&&!k.includes("_none_"))!;
   const saved=JSON.parse(sessionStorage.getItem(key)!);
   saved.store_vouchers["00000000-0000-4000-8000-000000000099"]="OLD_SHOP";
   sessionStorage.setItem(key,JSON.stringify(saved));
 });
 const before=state.requests.length;
 await page.reload();
 await expect(page.locator(".cart-voucher-trigger")).toContainText("SMALL");
 await expect(page.locator(".cart-voucher-trigger")).not.toContainText("OLD_SHOP");
 await expect.poll(()=>state.requests.length).toBeGreaterThan(before);
 expect(state.requests.at(-1).store_vouchers).toEqual({[store]:"SMALL"});
});
test('typed code outside current page is resolved by server and rejection keeps input and old selection',async({page})=>{
 const s=await model(page),dialog=page.getByRole('dialog');await expect(dialog).toContainText('Ưu đãi tốt nhất');
 await dialog.getByLabel('Mã giảm giá',{exact:true}).fill('OFF-PAGE-STORE');await dialog.getByRole('button',{name:'Chọn mã',exact:true}).click();await expect(dialog).toContainText('Đã chọn mã OFF-PAGE-STORE.');expect(s.requests.at(-1)).toMatchObject({mode:'MANUAL',code:'OFF-PAGE-STORE'});await expect(dialog).toContainText('Shop: OFF-PAGE-STORE');
 await dialog.getByLabel('Mã giảm giá',{exact:true}).fill('INVALID');await dialog.getByRole('button',{name:'Chọn mã',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('Mã vừa hết lượt');await expect(dialog.getByLabel('Mã giảm giá',{exact:true})).toHaveValue('INVALID');await expect(dialog).toContainText('Shop: OFF-PAGE-STORE');await expect(dialog.getByRole('button',{name:'Áp dụng',exact:true})).toBeDisabled();
 await dialog.getByRole('button',{name:'Bỏ tất cả',exact:true}).click();await expect(dialog).toContainText('200.000');await expect(dialog.getByRole('button',{name:'Áp dụng',exact:true})).toBeEnabled();expect(s.errors).toEqual([]);
});
test('late response after closing cannot overwrite a newly opened manual selection',async({page})=>{
 const s=await model(page),dialog=page.getByRole('dialog');await expect(dialog).toContainText('Ưu đãi tốt nhất');s.hold=true;await dialog.getByRole('button',{name:'Tự chọn lại',exact:true}).click();await expect.poll(()=>Boolean(s.pending)).toBe(true);await dialog.getByRole('button',{name:'Trở lại',exact:true}).click();s.hold=false;
 await page.getByRole('button',{name:/Mã giảm giá/}).click();await expect(page.getByRole('dialog')).toContainText('Ưu đãi tốt nhất');
 await s.pending!.fulfill({json:{selected:{},goods_total_vnd:200000,discount_total_vnd:0,net_goods_total_vnd:200000,optimality:'OPTIMAL'}}).catch(()=>{});await expect(page.getByRole('dialog')).toContainText('130.000');expect(s.errors).toEqual([]);
});
for(const width of [320,390,1366])test(`limited suggestion is honestly labelled and dialog fits ${width}px`,async({page},info)=>{
 await page.setViewportSize({width,height:844});const s=await model(page);await expect(page.getByRole('dialog')).toContainText('Ưu đãi tốt nhất');s.limited=true;await page.getByRole('button',{name:'Tự chọn lại',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('Gợi ý ưu đãi');await expect(page.getByRole('dialog')).not.toContainText('Ưu đãi tốt nhất');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:info.outputPath('voucher.png'),fullPage:true});expect(s.errors).toEqual([]);
});

test('checkout uses one code field and accepts the server quote for auto and manual vouchers',async({page})=>{
 const state=await model(page,false);
 await page.getByRole('button',{name:'Thanh toán',exact:true}).click();
 const vouchers=page.locator('#checkout-vouchers');
 const input=vouchers.getByRole('searchbox',{name:'Tìm mã ưu đãi'});
 await expect(input).toBeVisible();
 await expect(vouchers.getByRole('searchbox')).toHaveCount(1);
 await expect(vouchers).toContainText('PLATFORM');
 for (const width of [1024,1280,1440]) {
   await page.setViewportSize({width,height:800});
   const form = vouchers.locator('.checkout-voucher-search');
   await expect(form.getByRole('button')).toHaveCount(2);
   const tops=await form.locator('input,button').evaluateAll(els=>els.map(e=>e.getBoundingClientRect().top));
   expect(new Set(tops).size).toBe(1);
   const methods=page.locator('.checkout-method-options button');
   await expect(methods).toHaveCount(3);
   expect(await methods.evaluateAll(els=>els.map(e=>e.offsetHeight))).toEqual([40,40,40]);
 }
 await expect(page.getByRole('region',{name:'Tóm tắt thanh toán'})).toContainText('150.000');
 expect(state.requests.at(-1)).toMatchObject({mode:'AUTO',address_id:id(7),cart_item_ids:[line]});
 await input.fill('OFF-PAGE-STORE');
 await vouchers.getByRole('button',{name:'Áp dụng',exact:true}).click();
 await expect(vouchers).toContainText('OFF-PAGE-STORE');
 await expect(page.getByRole('region',{name:'Tóm tắt thanh toán'})).toContainText('200.000');
 await input.fill('INVALID');
 await vouchers.getByRole('button',{name:'Áp dụng',exact:true}).click();
 await expect(vouchers.getByRole('alert')).toContainText('Mã vừa hết lượt');
 // D-326: editing also supersedes a response that arrives after the input changes.
 await input.fill('NEXT');await expect(vouchers.getByRole('alert')).toHaveCount(0);
 state.hold=true;await vouchers.getByRole('button',{name:'Áp dụng',exact:true}).click();
 await expect.poll(()=>!!state.pending).toBe(true);await input.fill('NEW');
 await state.pending!.fulfill({status:422,json:{code:'VOUCHER_OUT_OF_QUOTA',message:'Mã vừa hết lượt.'}});
 await expect(vouchers.getByRole('button',{name:'Áp dụng',exact:true})).toBeEnabled();
 await expect(vouchers.getByRole('alert')).toHaveCount(0);
 await expect(vouchers).toContainText('OFF-PAGE-STORE');
 expect(state.errors).toEqual([]);
});

for(const width of [360,390,430]) test('D-204 D-205 D-206 D-307 cart savings, empty voucher state and over-limit quantities '+width,async({page})=>{
 await page.setViewportSize({width,height:844});
 await model(page);const picker=page.getByRole('dialog');
 const input=picker.getByRole('textbox',{name:'Mã giảm giá'});
 await expect(input).toBeInViewport();
 await expect(picker.getByRole('button',{name:'Bỏ tất cả'})).toBeVisible();
 await picker.getByRole('button',{name:'Bỏ tất cả'}).click();
 await expect(picker.getByText('Chưa chọn voucher nào')).toHaveCount(1);
 await expect(picker.getByRole('button',{name:'Bỏ tất cả'})).toHaveCount(0);
 await picker.getByRole('button',{name:'Tự chọn lại'}).click();
 await picker.getByRole('button',{name:'Áp dụng',exact:true}).click();
 await expect(page.locator('.shopee-cart-total-price')).toContainText('130.000');
 await expect(page.locator('.cart-summary-total')).toContainText('Giảm 70.000');
 await expect(page.locator('.shopee-cart-store-footer a')).toContainText('Xem gian hàng');
 const writes:number[]=[];
 await page.route('**/cart/items/'+line,async route=>{
   writes.push(route.request().postDataJSON().quantity);
   await route.fulfill({json:{id:line,store_id:store,product_id:product,variant_id:variant,quantity:5}});
 });
 const quantity=page.getByRole('spinbutton',{name:'Số lượng sản phẩm'});
 await quantity.fill('999');await quantity.press('Tab');
 await expect(page.getByText(/Giỏ vẫn giữ 2/)).toBeVisible();expect(writes).toEqual([]);
 await expect(page.locator('.shopee-cart-checkout-btn')).toBeDisabled();
 await page.getByRole('button',{name:'Dùng 5'}).click();
 await expect.poll(()=>writes).toEqual([5]);
 await expect(page.locator('.shopee-cart-total-price')).not.toContainText('130.000');
});

for (const field of ['variant','quantity','address']) test('D-431 D-432 D-433 checkout rejects a different '+field+' even at the same total',async({page})=>{
  const state = await model(page,false);
  state.changed=field;
  await page.getByRole('button',{name:'Thanh toán',exact:true}).click();
  await expect(page.getByRole('button',{name:'Tải lại đơn và địa chỉ'})).toBeVisible();
  await expect(page.getByRole('button',{name:/Đặt hàng/})).toHaveCount(0);
  expect(state.errors).toEqual([]);
});
