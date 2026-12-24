import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const fixtures=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id=(n:number)=>'69100000-0000-4000-8000-'+String(n).padStart(12,'0');
const order=(n:number,status:string,extra:Record<string,unknown>={})=>({id:id(n),purchase_group_id:id(90),store_id:id(99),status,version:1,payment_method:'COD',payment_status:'PENDING',created_at:'2026-12-14T03:00:00Z',address_snapshot:{recipient_name:'Người nhận '+n,phone:'0901234567',line1:'1 Đường Kiểm Thử',ward:'Phường A',city:'Huế'},amounts:{goods_vnd:100000,store_discount_vnd:0,platform_discount_vnd:0,shipping_vnd:20000,payable_vnd:120000},items:[{id:id(n+100),product_id:id(n+200),variant_id:id(n+300),product_snapshot:{title:'Áo kiểm thử '+n,variant_title:'M / Đen'},sku_snapshot:'SKU-'+n,quantity:1,unit_price_vnd:100000,line_total_vnd:100000},{id:id(n+400),product_id:id(n+500),variant_id:id(n+600),product_snapshot:{title:'Quần kiểm thử '+n},sku_snapshot:'SKU-B'+n,quantity:2,unit_price_vnd:0,line_total_vnd:0}],...extra});
async function setup(page:Page,{failId}:{failId?:string}={}){
 const s={orders:[order(1,'PENDING'),order(2,'PENDING'),order(3,'PENDING'),order(4,'SHIPPED',{created_at:'2026-11-20T03:00:00Z'})],patches:[] as {id:string;to:string}[]};
 await page.route('**/api/v1/**',async route=>{const req=route.request(),url=new URL(req.url()),path=url.pathname.replace('/api/v1',''),body=req.postData()?req.postDataJSON():undefined;
  if(path==='/auth/login'||path==='/auth/refresh')return route.fulfill({json:{...fixtures.login.response,context:{user_id:id(80),roles:['CUSTOMER','STORE_OWNER'],role_permissions:[],token_version:0,store_membership:{store_id:id(99),role:'OWNER',status:'ACTIVE',permissions:[]}}},headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});
  if(path==='/store')return route.fulfill({json:{...fixtures.getOwnStore?.response,id:id(99),name:'Cửa hàng Kiểm Thử'}});
  if(path==='/store/orders'){const status=url.searchParams.get('status');const items=s.orders.filter(o=>!status||o.status===status);return route.fulfill({json:{items,total:items.length,page:1,size:20}});}
  const m=path.match(/^\/store\/orders\/([^/]+)\/status$/);
  if(m&&req.method()==='PATCH'){s.patches.push({id:m[1],to:body.to_status});if(m[1]===failId)return route.fulfill({status:409,json:{code:'VERSION_CONFLICT',message:'Đơn đã thay đổi',details:[]}});const o=s.orders.find(o=>o.id===m[1])!;o.status=body.to_status;o.version++;return route.fulfill({json:o});}
  if(path.endsWith('/shipping'))return route.fulfill({json:{mode:'SELF',locations:[],items:[]}});
  if(path==='/store/shipping/shipments')return route.fulfill({json:{items:[],total:0,page:1,size:100}});
  if(path==='/store/returns')return route.fulfill({json:{items:[],total:0,page:1,size:20}});
  return route.fulfill({status:404,json:{code:'NOT_FOUND',message:'Fixture not configured',details:[]}});
 });
 await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('owner@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('heading',{name:'Đã đăng nhập',exact:true})).toBeVisible();
 return s;
}
test('D-343 the menu and tabs count new orders and each one is confirmed from its row',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 const s=await setup(page);await page.goto('/seller/orders?status=TO_SHIP');
 const menu=page.getByRole('complementary',{name:'Menu Shop'});
 await expect(menu.getByRole('link',{name:/3 đơn chưa xử lý/})).toBeVisible();
 await expect(page.getByRole('banner')).toContainText('Cửa hàng Kiểm Thử');
 const tab=page.getByRole('navigation',{name:'Lọc nhanh trạng thái đơn'}).getByRole('button',{name:/Chờ lấy hàng/});
 await expect(tab).toContainText('3');
 for(const n of [1,2]){
  const code=id(n).slice(-8).toUpperCase();
  await page.getByRole('button',{name:'Xác nhận đơn '+code,exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Đã xác nhận đơn '+code})).toBeVisible();
  await expect(page.getByRole('button',{name:'Xác nhận đơn '+code,exact:true})).toHaveCount(0);
 }
 expect(s.patches).toEqual([{id:id(1),to:'CONFIRMED'},{id:id(1),to:'PROCESSING'},{id:id(2),to:'CONFIRMED'},{id:id(2),to:'PROCESSING'}]);
 await expect(page.getByRole('button',{name:'Xác nhận đơn '+id(3).slice(-8).toUpperCase(),exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('a failed confirmation says why and leaves that order waiting',async({page})=>{
 await page.setViewportSize({width:1024,height:768});
 const s=await setup(page,{failId:id(2)});await page.goto('/seller/orders?status=TO_SHIP');
 const button=page.getByRole('button',{name:'Xác nhận đơn '+id(2).slice(-8).toUpperCase(),exact:true});
 await button.click();
 await expect(page.getByRole('alert')).toContainText('Đơn đã thay đổi');
 await expect(button).toBeEnabled();
 expect(s.patches).toEqual([{id:id(2),to:'CONFIRMED'}]);
 expect(s.orders.find(o=>o.id===id(2))!.status).toBe('PENDING');
 const box=await page.getByRole('button',{name:/^Xem chi tiết đơn/}).first().boundingBox();expect(box&&box.x+box.width<=1024).toBe(true);
});
