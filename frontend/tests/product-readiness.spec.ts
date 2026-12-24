import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const f=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id=(n:number)=>'7f000000-0000-4000-8000-'+String(n).padStart(12,'0');
async function model(page:Page,{productOnly=false,stockError=false,soldOutDraft=false}={}){
 const variants=Array.from({length:12},(_,n)=>({id:id(10+n),sku:'OPAQUE-299-'+n,price_vnd:100500,variant_values:{color:['Đỏ','Xanh','Đen'][n%3],size:['S','M','L','XL'][Math.floor(n/3)]},status:'ACTIVE',is_default:n===0}));
 const product={...f.getProduct.response,id:id(1),store_id:id(2),product_type_id:id(3),title:'Áo thứ 300 có tên dài để kiểm tra đúng món',status:soldOutDraft?'DRAFT':'ACTIVE',moderation_status:'VISIBLE',version:3,attributes:{},variants,images:[]};
 const products=Array.from({length:299},(_,n)=>({...product,id:id(1000+n),title:'A món ở trang trước '+n,variants:[{...variants[0],id:id(2000+n),sku:'OTHER-'+n}]})).concat(product);
 const reads:any[]=[],context={user_id:id(4),roles:productOnly?['CUSTOMER','SELLER']:['CUSTOMER','STORE_OWNER'],role_permissions:[],token_version:0,store_membership:{store_id:id(2),role:productOnly?'SELLER':'OWNER',status:'ACTIVE',permissions:productOnly?['product.store.read_write']:[]}};
 let failed=stockError;
 await page.route('**/api/v1/**',route=>{const url=new URL(route.request().url()),path=url.pathname.replace('/api/v1',''),query=Object.fromEntries(url.searchParams);reads.push({path,query});
  if(path==='/auth/login'||path==='/auth/refresh')return route.fulfill({json:{...f.login.response,context},headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});
  if(path==='/me/context')return route.fulfill({json:context});
  if(path==='/product-types')return route.fulfill({json:{items:[{id:id(3),name:'Áo',status:'ACTIVE',attribute_definitions:[{id:'color',code:'color',name:'Màu',data_type:'STRING',required:true,variant_axis:true,allowed_values:['Đỏ','Xanh','Đen']},{id:'size',code:'size',name:'Cỡ',data_type:'STRING',required:true,variant_axis:true,allowed_values:['S','M','L','XL']}]}],total:1,page:1,size:100}});
  if(path==='/store/products/'+product.id)return route.fulfill({json:product});
  if(path==='/store/products'){const rows=query.q?products.filter(p=>p.variants.some(v=>v.sku===query.q)):products;return route.fulfill({json:{items:rows.slice(0,20),total:rows.length,page:1,size:20}});}
  if(path==='/store/inventory'){
   if(failed)return route.fulfill({status:503,json:{code:'INVENTORY_UNAVAILABLE',message:'Kho chưa phản hồi'}});
   const selected=variants.filter(v=>!query.variant_id||v.id===query.variant_id),rows=selected.map(v=>({variant_id:v.id,product_id:product.id,product_title:product.title,sku:v.sku,variant_values:v.variant_values,quantity:v.id===variants[0].id?0:5,reserved_quantity:soldOutDraft&&v.id!==variants[0].id?5:0,available_quantity:soldOutDraft||v.id===variants[0].id?0:5,version:0}));return route.fulfill({json:{items:rows,total:rows.length,page:1,size:Number(query.size??20)}});
  }
  if(path==='/store/inventory/movements')return route.fulfill({json:{items:[],total:0,page:1,size:10}});
  return route.fulfill({status:404,json:{code:'NOT_FOUND',message:'Fixture chưa cấu hình'}});
 });
 await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('fixture@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('heading',{name:'Đã đăng nhập',exact:true})).toBeVisible();return {product,variants,reads,recover:()=>{failed=false;}};
}
test('Owner finds the 300th product by its 12th SKU and follows the checklist to precisely that inventory variant',async({page},info)=>{
 const m=await model(page);await page.goto('/seller/products');await expect(page.locator('tbody')).not.toContainText(m.product.title);await page.getByRole('searchbox',{name:'Tìm tên hoặc SKU trong Shop',exact:true}).fill('OPAQUE-299-11');await page.locator('tbody tr').filter({hasText:m.product.title}).getByRole('link',{name:'Cập nhật '+m.product.title,exact:true}).click();const checklist=page.getByRole('region',{name:'Tình trạng phân loại đã lưu',exact:true});await expect(checklist).toContainText('11/12 phân loại đang bán còn tồn khả dụng');await checklist.locator('summary').click();
 for(const width of process.env.CORE_FIX_DESKTOP_ONLY==='1'?[1440]:[1440,1024,768,390]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:info.outputPath('product-readiness-'+width+'.png'),fullPage:true});}
 await checklist.locator('li').filter({hasText:'SKU OPAQUE-299-11'}).getByRole('link',{name:'Kiểm kho',exact:true}).click();await expect(page).toHaveURL(new RegExp('variant_id='+m.variants[11].id));await expect(page.locator('tbody').first()).toContainText('Đen / XL');await expect(page.locator('.inv-variant-row')).toHaveCount(1);expect(m.reads.some(r=>r.path==='/store/inventory'&&r.query.variant_id===m.variants[11].id)).toBe(true);await page.getByRole('link',{name:'Xem biến động',exact:true}).click();await expect.poll(()=>m.reads.some(r=>r.path==='/store/inventory/movements'&&r.query.variant_id===m.variants[11].id)).toBe(true);await expect(page.locator('#stock-history')).toBeInViewport();await page.goBack();await page.goBack();await expect(page).toHaveURL(/\/edit$/);await expect(checklist).toBeVisible();
});
test('a product-only Seller sees the stock handoff and does not gain inventory access',async({page})=>{
 const m=await model(page,{productOnly:true});await page.goto('/seller/products/'+m.product.id+'/edit');const checklist=page.getByRole('region',{name:'Tình trạng phân loại đã lưu',exact:true});await expect(checklist).toContainText('Nhờ chủ Shop hoặc nhân viên kho kiểm tra tồn theo SKU');await expect(checklist.getByRole('link')).toHaveCount(0);expect(m.reads.filter(r=>r.path==='/store/inventory')).toHaveLength(0);
});
test('failed inventory read does not claim zero stock or readiness, and explicit retry reads current data',async({page})=>{
 const m=await model(page,{stockError:true});await page.goto('/seller/products/'+m.product.id+'/edit');const checklist=page.getByRole('region',{name:'Tình trạng phân loại đã lưu',exact:true});await expect(checklist.getByRole('alert')).toContainText('Kho chưa phản hồi');await expect(checklist).not.toContainText('còn tồn khả dụng');m.recover();await checklist.getByRole('button',{name:'Thử lại',exact:true}).click();await expect(page.getByLabel('Kho Xanh / S',{exact:true})).toHaveValue('5');await expect(checklist).toContainText('11/12 phân loại đang bán còn tồn khả dụng');
});


test('readiness identifies invalid saved axes instead of claiming the active variants are valid',async({page})=>{
 const m=await model(page);m.variants[0].variant_values.color='Tím';await page.goto('/seller/products/'+m.product.id+'/edit');const checklist=page.getByRole('region',{name:'Tình trạng phân loại đã lưu',exact:true});await expect(checklist).toContainText('Cần sửa thuộc tính phân loại của OPAQUE-299-0');await expect(checklist).not.toContainText('12 phân loại đang bán có SKU và giá hợp lệ');
});

test('readiness identifies a variant consistently when response object keys arrive in a different order',async({page})=>{
 const m=await model(page);m.variants[11].variant_values={size:'XL',color:'Đen'};await page.goto('/seller/products/'+m.product.id+'/edit');const checklist=page.getByRole('region',{name:'Tình trạng phân loại đã lưu',exact:true});await checklist.locator('summary').click();await expect(checklist.locator('li').filter({hasText:'SKU OPAQUE-299-11'}).locator('strong')).toHaveText('Đen / XL');
});

test('D-233 D-152 D-153 D-232 and concurrent price',async({page})=>{
 const {product,variants}=await model(page)
 const patches:any[]=[]
 const stockWrites:any[]=[]
 await page.route('**/api/v1/store/products/'+product.id,async r=>{patches.push(r.request().postDataJSON());return r.fulfill({json:product})})
 page.on('request',req=>{if(req.url().includes('/store/inventory')&&req.method()!=='GET')stockWrites.push(req.postData())})
 await page.route('**/api/v1/store/products?*',route=>route.fulfill({json:{items:[product],total:1,page:1,size:20}}))
 await page.goto('/seller/products')
 await page.locator('.pl-toggle').first().click()
 const prices=page.locator('input[aria-label^="Giá "]'),stock=page.locator('input[aria-label^="Kho "]')
 await expect(stock.nth(1)).toHaveValue('5')
 await prices.first().fill('389.000,00')
 await expect(prices.first()).toHaveValue('389.000,00');await expect(page.getByRole('button',{name:'Lưu',exact:true})).toBeDisabled()
 await prices.first().fill('200000')
 variants[1].price_vnd=300000
 product.version=4
 await page.route('**/api/v1/store/inventory?*',r=>r.fulfill({json:{items:variants.map(v=>({variant_id:v.id,product_id:product.id,quantity:8,available_quantity:8,reserved_quantity:0,version:1})),page:1,size:100,total:12}}))
 await page.locator('.seller-refresh-button').first().click()
 await expect(stock.nth(1)).toHaveValue('8')
 await page.getByRole('button',{name:'Lưu',exact:true}).click()
 await expect.poll(()=>patches.length).toBe(1)
 expect(patches[0].expected_version).toBe(4)
 expect(stockWrites).toHaveLength(0)
 expect(patches[0].variants[1].price_vnd).toBe(300000)
 await expect(page.getByText('Đã lưu.',{exact:true})).toBeVisible()
 await prices.first().fill('220000')
 await expect(page.getByText('Đã lưu.',{exact:true})).toHaveCount(0)
})

test('D-154 D-155 existing stock needs an explicit zero and default can move',async({page})=>{
 const m=await model(page), writes:any[]=[]
 await page.route('**/api/v1/store/products/'+m.product.id,r=>{
   if(r.request().method()==='GET')return r.fallback()
   writes.push(r.request().postDataJSON())
   return r.fulfill({json:{...m.product,version:4}})
 })
 await page.goto('/seller/products/'+m.product.id+'/edit')
 const stock=page.locator('tbody input[aria-label^="Kho "]').first()
 const submit=page.getByRole('button',{name:'Lưu thay đổi'})
 await expect(stock).toHaveValue('0')
 await stock.fill('')
 await expect(page.getByText(/nhập 0 nếu hết hàng/)).toBeVisible()
 await stock.fill('0')
 await page.locator('input[name=pf-default-variant]').nth(1).check()
 await page.locator('input[aria-label^="Đang bán "]').first().uncheck()
 await submit.click()
 await expect.poll(()=>writes.length).toBe(1)
 expect(writes[0].variants.filter((v:any)=>v.is_default)).toHaveLength(1)
 expect(writes[0].variants[0]).toMatchObject({status:'STOPPED',is_default:false})
 expect(writes[0].variants[1].is_default).toBe(true)
})

test('D-227 reselect restores typed price, stock and SKU',async({page})=>{
 await model(page)
 await page.goto('/seller/products/new')
 await page.getByRole('combobox',{name:/Ngành hàng/}).selectOption(id(3))
 const toggle=(name:string)=>page.getByRole('button',{name,exact:true}).click()
 await toggle('Xanh')
 const red=page.locator('tbody tr').filter({hasText:'Đỏ'}).first()
 for(const [name,value] of [['Giá','177000'],['Kho','8'],['SKU','RED-52']])await red.getByLabel(new RegExp('^'+name+' ')).fill(value)
 await toggle('Đỏ')
 await expect(red).toHaveCount(0)
 await toggle('Đỏ')
 for(const [name,value] of [['Giá','177000'],['Kho','8'],['SKU','RED-52']])await expect(red.getByLabel(new RegExp('^'+name+' '))).toHaveValue(value)
})

test('desktop product prices and quick edits stay inside the table',async({page})=>{
 const {product}=await model(page)
 await page.route('**/api/v1/store/products?*',route=>route.fulfill({json:{items:[product],total:1,page:1,size:20}}))
 await page.goto('/seller/products')
 const table=page.locator('.seller-product-list .market-table-scroll').first()
 const toggle=table.locator('.pl-toggle').first()
 await expect(toggle).toBeVisible()
 for(const width of [1024,1201,1280,1440]){
   await page.setViewportSize({width,height:800})
   for(const expanded of [false,true]){
     if(expanded) await toggle.click()
     await expect(toggle).toHaveAttribute('aria-expanded',String(expanded))
     expect(await table.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
     expect(await toggle.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
     if(expanded) await toggle.click()
   }
 }
})
test('D-161 D-163 D-168 D-311 D-341 quick edit keeps drafts and accepts zero on narrow screens',async({page})=>{
 const {product}=await model(page)
 await page.route('**/api/v1/store/products?*',route=>route.fulfill({json:{items:[product],total:1,page:1,size:20}}))
 await page.setViewportSize({width:360,height:820})
 await page.goto('/seller/products')
 const toggle=page.getByRole('button',{name:/Sửa giá, kho/})
 await toggle.click()
 const price=page.locator('.pl-quick input[aria-label^="Giá "]').first()
 const stock=page.locator('.pl-quick input[aria-label^="Kho "]').first()
 await expect(stock).toBeEnabled()
 await price.fill('0')
 await stock.fill('11')
 await toggle.click()
 await toggle.click()
 await expect(price).toHaveValue('0')
 await expect(stock).toHaveValue('11')
 await expect(page.getByRole('button',{name:'Lưu',exact:true})).toBeEnabled()
 await expect(page.getByRole('button',{name:/Dừng bán|Đăng bán/}).last()).toBeVisible()
 for(const width of [360,390,430]){
   await page.setViewportSize({width,height:820})
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
   for (const control of [toggle,price,stock,page.locator('.seller-product-list .ui-button-primary').first()]) {
     const rect=await control.boundingBox()
     expect(rect!.x+rect!.width).toBeLessThanOrEqual(width)
   }
 }
})
test('D-162 D-164 D-356 D-357 bulk change validates both fields and all image links before applying',async({page})=>{
 await model(page)
 await page.goto('/seller/products/new')
 await expect(page.getByRole('combobox',{name:/Ngành hàng/})).toHaveValue(id(3))
 await page.getByRole('button',{name:'Xanh',exact:true}).click()
 await page.getByLabel('Giá cho tất cả phân loại').fill('999')
 const stock=page.getByLabel('Kho cho tất cả phân loại')
 await stock.fill('-1')
 const apply=page.getByRole('button',{name:'Áp dụng cho 2 phân loại'})
 await expect(apply).toBeDisabled()
 await expect(page.locator('tbody input[aria-label^="Giá "]').first()).toHaveValue('')
 await stock.fill('0')
 await apply.click()
 await expect(page.locator('tbody input[aria-label^="Giá "]').last()).toHaveValue('999')
 const links=page.getByLabel('Link ảnh')
 const add=page.getByRole('button',{name:'Thêm ảnh',exact:true})
 await links.fill('https://example.test/a\nhttps://example.test/a')
 await add.click()
 await expect(page.getByText(/Dòng 2.*trùng/)).toBeVisible()
 await expect(page.locator('.pf-image')).toHaveCount(0)
 await links.fill('https://example.test/a\nhttps://example.test/b')
 await add.click()
 await expect(page.locator('.pf-image')).toHaveCount(2)
 await expect(page.getByRole('button',{name:'Bỏ ảnh sản phẩm 1'})).toBeVisible()
})

test('D-228 duplicate SKU selects the conflict and offers an unused suffix without changing price or stock',async({page})=>{
 const {product}=await model(page);
 await page.route('**/api/v1/store/products/'+product.id,r=>r.request().method()==='GET'?r.fallback():r.fulfill({status:409,
  json:{code:'SKU_CONFLICT',message:'SKU đã tồn tại',details:[{field:'sku:CLASH'}]}}));
 await page.route('**/api/v1/store/products?*',r=>r.fulfill({json:{items:[{...product,variants:[{sku:'CLASH-2'}]}],total:1,page:1,size:100}}));
 await page.goto('/seller/products/'+product.id+'/edit');
 const sku=page.locator('tbody input[aria-label^="SKU "]').first();
 const price=page.locator('tbody input[aria-label^="Giá "]').first();
 const stock=page.locator('tbody input[aria-label^="Kho "]').first();
 await expect(stock).toHaveValue('0');
 await sku.fill('CLASH');await price.fill('245000');await stock.fill('6');
 await page.getByRole('button',{name:'Lưu thay đổi'}).click();
 await expect(sku).toBeFocused();
 expect(await sku.evaluate((e:HTMLInputElement)=>e.selectionEnd!-e.selectionStart!)).toEqual(5);
 await page.getByRole('button',{name:'Dùng CLASH-3'}).click();
 await expect(sku).toHaveValue('CLASH-3');
 await expect(price).toHaveValue('245000');
 await expect(stock).toHaveValue('6');
});
test('D-229 D-160 stopped variant is excluded from price and seller chat does not cover product actions',async({page})=>{
 const {product,variants}=await model(page);
 Object.assign(variants[1],{status:'STOPPED',price_vnd:12345});
 const items=Array.from({length:7},(_,i)=>({...product,id:id(50+i)}));
 await page.route('**/api/v1/store/products?*',r=>r.fulfill({json:{items,total:7,page:1,size:20}}));
 await page.setViewportSize({width:1366,height:768});
 await page.goto('/seller/products');
 const row=page.locator('.seller-product-list tbody tr').nth(5);
 await expect(row).toContainText('100.500');
 await expect(row).not.toContainText('12.345');
 const chat=page.locator('.seller-chat-launcher');
 await expect(chat).toHaveCSS('position','relative');
 await row.getByRole('link',{name:/^Cập nhật Áo/}).click({trial:true});
});
