import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const f=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id=(n:number)=>'e9000000-0000-4000-8000-'+String(n).padStart(12,'0');
test.use({viewport:{width:1440,height:900}});
async function setup(page:Page){
 const reads:string[]=[];
 const auth={user_id:id(1),roles:['CUSTOMER','STORE_OWNER'],role_permissions:[],token_version:0,store_membership:{store_id:id(2),role:'OWNER',status:'ACTIVE',permissions:[]}};
 const products=Array.from({length:26},(_,n)=>({...f.getProduct.response,id:id(100+n),store_id:id(2),title:'Áo quản lý '+String(n).padStart(2,'0'),status:n%2?'DRAFT':'ACTIVE',moderation_status:'VISIBLE',version:0,images:[],variants:[{id:id(200+n),sku:'SKU-'+n,price_vnd:100000+n*1000,variant_values:{size:'M'},status:'ACTIVE',is_default:true}]}));
 await page.route('**/api/v1/**',r=>{const req=r.request(),url=new URL(req.url()),p=url.pathname.replace('/api/v1','');reads.push(url.pathname+url.search);
  if(p==='/auth/login'||p==='/auth/refresh')return r.fulfill({json:{...f.login.response,context:auth},headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});
  if(p==='/me/context')return r.fulfill({json:auth});
  if(p==='/store')return r.fulfill({json:{id:id(2),name:'Gian hàng kiểm tra',status:'ACTIVE',shipping_fee_vnd:20000,version:0,return_address:{recipient_name:'Kho',phone:'0900000000',line1:'1 Đường A',ward:'Phường B',district:'Quận C',city:'Huế'}}});
  const pageNumber=Number(url.searchParams.get('page')??1),size=Number(url.searchParams.get('size')??20);
  if(p==='/store/products'){let items=products.filter(v=>!url.searchParams.get('status')||v.status===url.searchParams.get('status'));const sort=url.searchParams.get('sort');items=[...items].sort((a,b)=>sort==='PRICE_ASC'?a.variants[0].price_vnd-b.variants[0].price_vnd:sort==='PRICE_DESC'?b.variants[0].price_vnd-a.variants[0].price_vnd:sort==='NAME_DESC'?b.title.localeCompare(a.title):a.title.localeCompare(b.title));return r.fulfill({json:{items:items.slice((pageNumber-1)*size,pageNumber*size),total:items.length,page:pageNumber,size}});}
  if(p==='/store/reports')return r.fulfill({json:{...f.getStoreReport.response,order_count:7,order_value_vnd:730000,completed_goods_revenue_vnd:500000,refunded_vnd:0,revenue_series:[]}});
  if(p==='/store/inventory'){let items=products.map((v,n)=>({variant_id:v.variants[0].id,product_id:v.id,product_status:v.status,moderation_status:v.moderation_status,product_title:v.title,sku:v.variants[0].sku,variant_values:{size:'M'},quantity:n,reserved_quantity:0,available_quantity:n,version:0}));const stock=url.searchParams.get('stock');if(stock==='LOW')items=items.filter(v=>v.quantity>0&&v.quantity<5);if(stock==='OUT')items=items.filter(v=>!v.quantity);if(stock==='IN_STOCK')items=items.filter(v=>v.quantity>0);return r.fulfill({json:{items:items.slice((pageNumber-1)*size,pageNumber*size),total:items.length,page:pageNumber,size}});}
  return r.fulfill({json:{items:[],total:0,page:pageNumber,size,unread_total:0}});
 });
 await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('owner@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('heading',{name:'Đã đăng nhập'})).toBeVisible();return {reads,products};
}
test('product status tabs and column sort query the full list; the table scrolls with the page and details are directly accessible',async({page},info)=>{
 const {reads}=await setup(page);await page.goto('/seller/products');const region=page.getByRole('region',{name:'Bảng sản phẩm, cuộn ngang để xem đủ cột'});await expect(region.locator('tbody tr')).toHaveCount(20);expect(await region.evaluate(e=>e.scrollHeight<=e.clientHeight+1)).toBe(true);
 await page.getByRole('button',{name:'Sắp xếp Giá tăng dần'}).click();await expect.poll(()=>reads.some(v=>v.includes('sort=PRICE_ASC'))).toBe(true);
 await page.getByRole('navigation',{name:'Lọc nhanh sản phẩm'}).getByRole('button',{name:/^Bản nháp/}).click();await expect(region.locator('tbody tr')).toHaveCount(13);await expect(page).toHaveURL(/status=DRAFT/);
 await region.getByRole('row',{name:/Áo quản lý 01/}).getByRole('button',{expanded:false}).click();await expect(region.getByRole('table',{name:'Phân loại của Áo quản lý 01'}).getByRole('columnheader',{name:'Phân loại'})).toBeVisible();await page.screenshot({path:info.outputPath('product-details.png')});
});
test('stock tabs and headers preserve URL state and rows link to actual products',async({page},info)=>{
 const {reads,products}=await setup(page);await page.goto('/seller/inventory');await expect(page.locator('tbody tr.inv-variant-row')).toHaveCount(20);
 await page.getByRole('button',{name:'Sắp xếp Tồn khả dụng tăng dần'}).click();await expect.poll(()=>reads.some(v=>v.includes('sort=AVAILABLE_ASC'))).toBe(true);
 await page.getByRole('button',{name:/^Sắp hết/}).click();await expect(page.locator('tbody tr.inv-variant-row')).toHaveCount(4);await expect(page).toHaveURL(/stock=LOW/);await expect(page.getByRole('link',{name:'Xem trên gian hàng'}).first()).toHaveAttribute('href','/products/'+products[2].id);await page.screenshot({path:info.outputPath('inventory-1440.png')});
});
test('overview offers a row of clickable work counts and collapsed guides',async({page},info)=>{
 await setup(page);await page.goto('/seller');await expect(page.getByText('Số đơn',{exact:true}).locator('..')).toContainText('7');
 const work=page.getByRole('region',{name:'Danh sách cần làm',exact:true});await expect(work.getByRole('link')).not.toHaveCount(0);await expect(work.getByRole('link').first()).toHaveAttribute('href',/^\/seller\//);await expect(page.locator('.seller-overview-guides details[open]')).toHaveCount(0);await page.screenshot({path:info.outputPath('overview-1440.png')});
});
test('a product row opens its classifications and saves price and stock in one step',async({page})=>{
 const {products}=await setup(page);const patches:any[]=[],adjustments:any[]=[];const first=products[0];
 await page.route('**/api/v1/store/inventory?*',route=>{const pid=new URL(route.request().url()).searchParams.get('product_id');const p=products.find((x:any)=>x.id===pid)??first;return route.fulfill({json:{items:p.variants.map((v:any)=>({variant_id:v.id,product_id:p.id,sku:v.sku,quantity:4,reserved_quantity:1,available_quantity:3,version:2})),page:1,size:100,total:p.variants.length}});});
 await page.route('**/api/v1/store/products/'+first.id,route=>{if(route.request().method()!=='PATCH')return route.fallback();patches.push(route.request().postDataJSON());return route.fulfill({json:{...first,version:(first.version??0)+1}});});
 await page.route('**/api/v1/store/inventory/adjustments',route=>{adjustments.push(route.request().postDataJSON());return route.fulfill({json:{variant_id:first.variants[0].id,quantity:9,reserved_quantity:1,available_quantity:8,version:3}});});
 await page.goto('/seller/products');const region=page.getByRole('region',{name:'Bảng sản phẩm, cuộn ngang để xem đủ cột'});
 await expect(region.getByRole('columnheader',{name:'Kho'})).toBeVisible();
 await region.getByRole('row',{name:new RegExp(first.title)}).first().getByRole('button',{expanded:false}).click();
 const table=region.getByRole('table',{name:'Phân loại của '+first.title});await expect(table.getByRole('textbox').nth(1)).toHaveValue('4');
 await table.getByRole('textbox').nth(0).fill('123000');await table.getByRole('textbox').nth(1).fill('9');
 await expect(region).toContainText('2 thay đổi chưa lưu');await region.getByRole('button',{name:'Lưu',exact:true}).click();await expect(region).toContainText('Đã lưu.');
 expect(patches).toHaveLength(1);expect(patches[0].expected_version).toBe(first.version);expect(patches[0].variants).toHaveLength(first.variants.length);expect(patches[0].variants[0]).toMatchObject({id:first.variants[0].id,price_vnd:123000});
 expect(adjustments).toEqual([expect.objectContaining({variant_id:first.variants[0].id,delta_quantity:5,expected_version:2})]);
});
