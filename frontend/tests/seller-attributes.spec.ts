import {installRenderDiagnostics} from './runtime/render-diagnostics';
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

installRenderDiagnostics(test);
const fixtures=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id='61000000-0000-4000-8000-000000000001',typeId='61000000-0000-4000-8000-000000000002';
const definitions=[
  {id:'weight',code:'weight',name:'Khối lượng',data_type:'NUMBER',unit:'kg',required:true},
  {id:'fragile',code:'fragile',name:'Dễ vỡ',data_type:'BOOLEAN',required:true},
  {id:'color',code:'color',name:'Màu',data_type:'STRING',variant_axis:true,required:true,allowed_values:['red','blue']},
  {id:'extra',code:'legacy_code',name:'Mã phụ',data_type:'NUMBER',variant_axis:true,required:false},
];
async function setup(page:Page,withAxes=true,extra:typeof definitions = []){
  let product={id,store_id:'store',product_type_id:typeId,title:'Sản phẩm thuộc tính',description:'Mô tả',status:'DRAFT',moderation_status:'VISIBLE',version:7,attributes:{weight:1.5,fragile:false,color:'red'},variants:[
    {id:'v1',sku:'RED',price_vnd:10000,variant_values:{color:'red',legacy_code:2},is_default:true,status:'ACTIVE'},
    {id:'v2',sku:'BLUE',price_vnd:20000,variant_values:{color:'blue',legacy_code:3},is_default:false,status:'STOPPED'},
  ],images:[]};
  const writes:any[]=[];
  const context={user_id:'user',roles:['CUSTOMER','STORE_OWNER'],role_permissions:[],token_version:0,store_membership:{store_id:'store',role:'OWNER',status:'ACTIVE',permissions:[]}};
  await page.route('**/api/v1/**',route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname.replace('/api/v1','');
    if(path==='/auth/login'||path==='/auth/refresh')return route.fulfill({json:{...fixtures.login.response,context},headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});
    if(path==='/product-types')return route.fulfill({json:{items:[{id:typeId,name:'Hàng gia dụng',status:'ACTIVE',attribute_definitions:withAxes?[...definitions,...extra]:[]}],total:1,page:1,size:100}});
    if(path==='/store/inventory')return route.fulfill({json:{items:product.variants.map(v=>({variant_id:v.id,quantity:0,reserved_quantity:0,available_quantity:0,version:0})),total:product.variants.length,page:1,size:100}});
    if(path===`/store/products/${id}`){
      if(request.method()==='PATCH'){
        const body=request.postDataJSON();writes.push(body);
        if(body.expected_version!==product.version)return route.fulfill({status:409,json:{code:'VERSION_CONFLICT',message:'Dữ liệu đã thay đổi',details:[]}});
        product={...product,...body,version:product.version+1};
      }
      return route.fulfill({json:product});
    }
    return route.fulfill({status:404,json:{code:'NOT_FOUND',message:'Fixture chưa cấu hình '+path,details:[]}});
  });
  await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('owner@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('heading',{name:'Đã đăng nhập'})).toBeVisible();
  await page.goto(`/seller/products/${id}/edit`);
  return writes;
}

test('product taxonomy fields preserve numeric and boolean values when saved',async({page})=>{
  const writes=await setup(page),section=page.getByRole('region',{name:'Thông tin'});
  await section.getByLabel('Khối lượng (kg) *').fill('2.75');
  await section.getByLabel('Dễ vỡ *').selectOption('true');
 await page.getByRole('button',{name:'Lưu thay đổi'}).click();
 await expect(page.getByText('Đã lưu sản phẩm.')).toBeVisible();
 expect(writes[0]).toMatchObject({expected_version:7,attributes:{weight:2.75,fragile:true,color:'red'}});
});

test('a taxonomy rejection refreshes choices while preserving the unsent SKU price and typed draft',async({page})=>{
 await setup(page);let changed=false,reads=0;
 await page.route('**/api/v1/product-types**',r=>{reads++;return r.fulfill({json:{items:[{id:typeId,name:'Updated taxonomy',status:'ACTIVE',attribute_definitions:definitions.map(d=>d.code==='color'?{...d,allowed_values:changed?['red']:['red','blue']}:d)}],page:1,size:100,total:1}});});
 const posts:any[]=[];
 await page.route('**/api/v1/store/products/'+id,r=>{
  if(r.request().method()!=='PATCH')return r.fallback();
  posts.push(r.request().postDataJSON());changed=true;
  return r.fulfill({status:422,json:{code:'INVALID_VARIANT_ATTRIBUTES',message:'Lựa chọn không còn hợp lệ'}});
 });
 await page.getByLabel('SKU blue / 3').fill('KEEP-009264');
 await page.getByLabel('Giá blue / 3').fill('100501');
 await page.getByLabel('Đang bán blue / 3').check();
 await page.getByRole('button',{name:'Lưu thay đổi'}).click();
 await expect.poll(()=>reads).toBeGreaterThan(0);
 await expect(page.getByText('Lựa chọn không còn hợp lệ')).toBeVisible();
 await expect(page.getByLabel('SKU blue / 3')).toHaveValue('KEEP-009264');
 await expect(page.getByLabel('Giá blue / 3')).toHaveValue('100501');
 expect(posts).toHaveLength(1);
});

test('an out-of-range legacy option is identified and cannot be resubmitted unchanged',async({page})=>{
 await setup(page);await page.route('**/api/v1/store/products/'+id,route=>route.fulfill({json:{id,product_type_id:typeId,title:'Old choice',attributes:{weight:1.5,fragile:false,color:'red'},version:7,status:'DRAFT',variants:[{id:'v1',sku:'OLD',price_vnd:10,variant_values:{color:'green'},status:'ACTIVE'}],images:[]}}));await page.reload();await expect(page.getByRole('alert')).toContainText('Cần sửa thuộc tính phân loại của OLD');
 await page.getByLabel('Giá green').fill('20');
 await expect(page.getByRole('button',{name:'Lưu thay đổi'})).toBeDisabled();
 await page.getByLabel('Đang bán green').uncheck();
 await page.getByRole('button',{name:'blue',exact:true}).click();
 await expect(page.getByLabel('SKU blue')).toBeVisible();
});

test('a stopped unchanged historical Variant can remain stopped while active rows are corrected',async({page})=>{
 const writes=await setup(page);await page.route('**/api/v1/store/products/'+id,route=>{if(route.request().method()==='PATCH'){writes.push(route.request().postDataJSON());return route.fulfill({json:{id,version:8,attributes:{},variants:route.request().postDataJSON().variants}});}return route.fulfill({json:{id,product_type_id:typeId,title:'Stopped legacy',attributes:{weight:1.5,fragile:false,color:'red'},version:7,status:'DRAFT',variants:[{id:'v1',sku:'LIVE',price_vnd:10,variant_values:{color:'red'},status:'ACTIVE'},{id:'v2',sku:'OLD',price_vnd:10,variant_values:{old_key:2},status:'STOPPED'}],images:[]}});});await page.reload();await page.getByLabel('Giá red',{exact:true}).fill('20');
 await page.getByRole('button',{name:'Lưu thay đổi'}).click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes[0].variants[0].price_vnd).toBe(20);
 expect(writes[0].variants[1]).toMatchObject({status:'STOPPED',variant_values:{old_key:2}});
});
test('adding a variant with an axis submits the visible SKU, integer price and selected values',async({page})=>{
 const writes=await setup(page);
 await page.getByLabel('Thêm Mã phụ').fill('4');await page.getByLabel('Thêm Mã phụ').press('Enter');
 await page.getByLabel('SKU blue / 4').fill('009264');
 await page.getByLabel('Giá blue / 4').fill('100500');
 await page.getByRole('button',{name:'Lưu thay đổi'}).click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes[0].variants.find((v:any)=>v.sku==='009264')).toMatchObject({price_vnd:100500,variant_values:{color:'blue',legacy_code:4}});
});
test('adding a new variant refreshes the stock checklist without reloading or dropping the new SKU',async({page})=>{
 await setup(page);let product:any={id,store_id:'store',product_type_id:typeId,title:'Sản phẩm thuộc tính',status:'DRAFT',moderation_status:'VISIBLE',version:7,attributes:{weight:1.5,fragile:false,color:'red'},variants:[{id:'v1',sku:'RED',price_vnd:10000,variant_values:{color:'red'},is_default:true,status:'ACTIVE'}],images:[]};
 let reads=0;
 await page.route('**/api/v1/store/products/'+id,route=>{
   if(route.request().method()==='PATCH'){
     const input=route.request().postDataJSON();
     product={...product,version:8,variants:input.variants.map((v:any)=>({...v,id:v.id??'v-new'}))};
   }
   return route.fulfill({json:product});
 });
 await page.route('**/api/v1/store/inventory?*',route=>{reads++;return route.fulfill({json:{items:product.variants.map((v:any)=>({variant_id:v.id,quantity:0,reserved_quantity:0,available_quantity:0,version:0})),total:product.variants.length,page:1,size:100}});});
 await page.reload();const checklist=page.getByRole('region',{name:'Tình trạng phân loại đã lưu'});
 await expect(checklist).toContainText('0/1 phân loại đang bán còn tồn khả dụng');const before=reads;
 await page.getByRole('button',{name:'blue',exact:true}).click();
 await page.getByLabel('SKU blue').fill('NEW-BLUE');await page.getByLabel('Giá blue').fill('100500');
 await page.getByRole('button',{name:'Lưu thay đổi'}).click();
 await expect(checklist).toContainText('0/2 phân loại đang bán còn tồn khả dụng');
 await expect(page.getByLabel('SKU blue')).toHaveValue('NEW-BLUE');
 await expect.poll(()=>reads).toBeGreaterThan(before);
});

test('attribute forms remain usable across desktop, tablet and phone widths',async({page},testInfo)=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await setup(page);
  for(const width of (process.env.CORE_FIX_DESKTOP_ONLY==='1'?[1440,768]:[1440,768,390])){
    await page.setViewportSize({width,height:900});
    await expect(page.getByRole('region',{name:'Thông tin'}).getByLabel('Khối lượng (kg) *')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({path:testInfo.outputPath(`seller-attributes-${width}.png`),fullPage:true});
  }
  expect(errors).toEqual([]);
});

test('missing variant taxonomy disables adding variants instead of requesting raw attribute codes',async({page})=>{
 await setup(page,false);
 await expect(page.getByLabel('SKU Mặc định')).toHaveCount(2);
 await expect(page.getByRole('group',{name:'Chọn Màu'})).toHaveCount(0);
 await expect(page.getByLabel('Thêm Mã phụ')).toHaveCount(0);
 await expect(page.getByLabel('Tên thuộc tính biến thể',{exact:true})).toHaveCount(0);
});

test('desktop product save waits for its own refresh but reports an actual version conflict', async ({page}) => {
  await setup(page);
  const title = page.getByLabel('Tên sản phẩm', {exact:true});
  const save = page.getByRole('button', {name:'Lưu thay đổi', exact:true});
  const reload = page.getByRole('button', {name:'Tải lại sản phẩm'});
  await title.fill('Đã sửa');
  let resume!: () => void;
  const gate = new Promise<void>(resolve => { resume = resolve; });
  const path = '**/api/v1/store/products/' + id;
  await page.route(path, async route => {
    if (route.request().method() === 'GET') await gate;
    await route.fallback();
  });
  const refresh = page.waitForRequest(r => r.method() === 'GET' && r.url().endsWith('/store/products/' + id));
  await save.click();
  try {
    await refresh;
    await expect(save).toBeDisabled();
    await expect(reload).toHaveCount(0);
  } finally {
    resume();
  }
  await expect(page.getByText('Đã lưu sản phẩm.')).toBeVisible();
  await page.route(path, route => route.request().method() === 'PATCH'
    ? route.fulfill({status:409, json:{code:'VERSION_CONFLICT', message:'Dữ liệu đã thay đổi', details:[]}})
    : route.fallback());
  await title.fill('Không bỏ thay đổi');
  await save.click();
  await expect(reload).toBeVisible();
  await expect(title).toHaveValue('Không bỏ thay đổi');
});

test('one save sends title, attributes and every variant, keeping saved values exactly',async({page})=>{
  const writes=await setup(page);
  const sales=page.getByRole('region',{name:'Bán hàng'});
  await page.getByLabel('Tên sản phẩm',{exact:true}).fill('Tên mới');
  await page.getByRole('region',{name:'Thông tin'}).getByLabel('Khối lượng (kg) *').fill('2');
  await sales.getByLabel('Giá red / 2',{exact:true}).fill('12000');
  await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();
  await expect(page.getByText('Đã lưu sản phẩm.')).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({expected_version:7,title:'Tên mới',status:'DRAFT'});
  expect(writes[0].attributes).toMatchObject({weight:2,fragile:false,color:'red'});
  expect(writes[0].variants).toEqual([
    {id:'v1',sku:'RED',price_vnd:12000,variant_values:{color:'red',legacy_code:2},is_default:true,status:'ACTIVE'},
    {id:'v2',sku:'BLUE',price_vnd:20000,variant_values:{color:'blue',legacy_code:3},is_default:false,status:'STOPPED'},
  ]);
});

test('stock typed in the table is written as one inventory change after the product save',async({page})=>{
  const writes=await setup(page),adjustments:any[]=[];
  await page.route('**/api/v1/store/inventory/adjustments',route=>{adjustments.push(route.request().postDataJSON());return route.fulfill({json:{variant_id:'v1',quantity:5,reserved_quantity:0,available_quantity:5,version:1}});});
  await page.getByRole('region',{name:'Bán hàng'}).getByLabel('Kho red / 2',{exact:true}).fill('5');
  await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();
  await expect(page.getByText('Đã lưu sản phẩm.')).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(adjustments).toHaveLength(1);
  expect(adjustments[0]).toMatchObject({variant_id:'v1',delta_quantity:5,expected_version:0});
});

test('the save bar names what is missing and sends nothing incomplete',async({page})=>{
  const writes=await setup(page);
  await page.getByLabel('Tên sản phẩm',{exact:true}).fill('');
  await expect(page.locator('.seller-save-bar')).toContainText('Còn thiếu: tên sản phẩm');
  await expect(page.getByRole('button',{name:'Lưu thay đổi',exact:true})).toBeDisabled();
  expect(writes).toHaveLength(0);
});

test('a new option adds rows marked new and sends them without ids and with typed values',async({page})=>{
  const writes=await setup(page),sales=page.getByRole('region',{name:'Bán hàng'});
  const input=sales.getByLabel('Thêm Mã phụ',{exact:true});
  await input.fill('4');await input.press('Enter');
  await expect(sales.getByRole('row',{name:/^red \/ 4/})).toContainText('Mới');
  await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();
  await expect(page.getByText('Đã lưu sản phẩm.')).toBeVisible();
  const added=writes[0].variants.filter((v:any)=>!v.id);
  expect(added.map((v:any)=>v.variant_values)).toEqual(expect.arrayContaining([{color:'red',legacy_code:4,_display_name:'red / 4'}]));
  expect(writes[0].variants.filter((v:any)=>v.id)).toHaveLength(2);
});

test('create sends the chosen options as variants and writes the stock typed for all of them',async({page})=>{
  await setup(page);const created:any[]=[],adjustments:any[]=[];
  await page.route('**/api/v1/store/products',route=>{if(route.request().method()!=='POST')return route.fallback();const body=route.request().postDataJSON();created.push(body);return route.fulfill({status:201,json:{...body,id:'new-product',version:1,variants:body.variants.map((v:any,i:number)=>({...v,id:'nv'+i,status:'ACTIVE'})),images:[]}});});
  await page.route('**/api/v1/store/inventory/adjustments',route=>{adjustments.push(route.request().postDataJSON());return route.fulfill({json:{variant_id:'nv0',quantity:3,reserved_quantity:0,available_quantity:3,version:1}});});
  await page.goto('/seller/products/new');
  await page.getByRole('combobox',{name:/Ngành hàng/}).selectOption({label:'Hàng gia dụng'});
  await page.getByLabel('Tên sản phẩm',{exact:true}).fill('Ấm đun');
  const info=page.getByRole('region',{name:'Thông tin'}),sales=page.getByRole('region',{name:'Bán hàng'});
  await info.getByLabel('Khối lượng (kg) *').fill('1');
  await info.getByLabel('Dễ vỡ *').selectOption('false');
  await sales.getByRole('button',{name:'blue',exact:true}).click();
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    await expect(sales.getByRole('columnheader',{name:/SKU/})).toHaveCSS('text-align','left');
  }
  await sales.getByLabel('Giá cho tất cả phân loại',{exact:true}).fill('150000');
  await sales.getByLabel('Kho cho tất cả phân loại',{exact:true}).fill('3');
  await sales.getByRole('button',{name:'Áp dụng cho 2 phân loại',exact:true}).click();
  await page.getByRole('button',{name:'Lưu và đăng bán',exact:true}).click();
  await expect.poll(()=>adjustments.length).toBe(2);
  expect(created[0]).toMatchObject({product_type_id:typeId,title:'Ấm đun',status:'ACTIVE'});
  expect(created[0].variants.map((v:any)=>[v.variant_values.color,v.price_vnd,v.is_default])).toEqual([['red',150000,true],['blue',150000,false]]);
  expect(adjustments.map(a=>[a.variant_id,a.delta_quantity,a.expected_version])).toEqual([['nv0',3,0],['nv1',3,0]]);
});

test('desktop product attributes keep the whole value visible after blur', async ({page}) => {
  const writes = await setup(page, true, [
    {id:'care',code:'care',name:'Bảo quản',data_type:'STRING',required:false},
  ]);
  const field = page.getByLabel('Bảo quản', { exact:true });
  const value = 'Lau bằng khăn ẩm, phơi nơi thoáng mát. '.repeat(4).trim();
  await field.fill(value);
  await field.blur();
  for (const [width,height] of [[1024,768],[1280,720],[1440,900]]) {
    await page.setViewportSize({width,height});
    await expect(field).toHaveValue(value);
    expect(await field.evaluate(e => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1)).toBe(true);
  }
  await page.getByRole('button',{name:'Lưu thay đổi'}).click();
  await expect.poll(() => writes[0]?.attributes?.care).toBe(value);
});
