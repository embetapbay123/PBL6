import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const fixtures=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id=(n:number)=>'65000000-0000-4000-8000-'+String(n).padStart(12,'0'),type=id(1),attribute=id(2),review=id(3),product=id(4);
async function setup(page:Page){
  const writes:{path:string;body:any}[]=[];let version=7,reviewStatus='VISIBLE',productStatus='HIDDEN';
  await page.route('**/api/v1/**',route=>{
    const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1','');
    if(path==='/auth/login'||path==='/auth/refresh')return route.fulfill({json:{...fixtures.login.response,context:{user_id:id(5),roles:['ADMIN'],role_permissions:['platform.admin'],token_version:0}},headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});
    if(path==='/admin/stores')return route.fulfill({json:{items:[{id:fixtures.getProduct.response.store_id,name:'Store kiểm duyệt',status:'ACTIVE',version:1,shipping_fee_vnd:20000}],total:1,page:1,size:100}});
    if(path==='/categories')return route.fulfill({json:{items:[],total:0,page:1,size:100}});
    if(path==='/admin/products')return route.fulfill({json:{items:[{...fixtures.getProduct.response,id:product,title:'Áo đang chờ kiểm tra',status:'DRAFT',moderation_status:productStatus,version:9}],total:1,page:1,size:20}});
    if(path==='/admin/products/'+product+'/restore'){writes.push({path,body:req.postDataJSON()});productStatus='VISIBLE';return route.fulfill({json:{...fixtures.getProduct.response,id:product,status:'DRAFT',moderation_status:'VISIBLE',version:10}});}
    if(path==='/product-types')return route.fulfill({json:{items:[{id:type,name:'Áo',status:'ACTIVE',version:0,attribute_definitions:[{id:attribute,product_type_id:type,name:'Kích thước',code:'size',data_type:'STRING',required:true,variant_axis:true,allowed_values:['S','M'],version}]}],total:1,page:1,size:100}});
    if(path==='/admin/attribute-definitions/'+attribute){const body=req.postDataJSON();writes.push({path,body});version++;return route.fulfill({json:{id:attribute,product_type_id:type,code:'size',...body,version}});}
    if(path==='/admin/reviews')return route.fulfill({json:{items:[{id:review,product_id:product,order_item_id:id(6),rating:2,body:'Cần kiểm tra nội dung',version:4,status:reviewStatus}],total:1,page:1,size:20}});
    if(path==='/admin/reviews/'+review+'/hide'){writes.push({path,body:req.postDataJSON()});reviewStatus='HIDDEN';return route.fulfill({json:{id:review,product_id:product,order_item_id:id(6),rating:2,version:5,status:'HIDDEN'}});}
    return route.fulfill({status:404,json:{code:'NOT_FOUND',message:'Fixture chưa cấu hình',details:[]}});
  });
  await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('fixture@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('heading',{name:'Đã đăng nhập'})).toBeVisible();await page.goto('/admin?tab=catalog');return writes;
}
test('Admin edits an attribute chosen from taxonomy and sends its actual version',async({page})=>{
  const writes=await setup(page);await page.getByRole('link',{name:'Thuộc tính',exact:true}).click();await page.getByLabel('Loại sản phẩm chứa thuộc tính').selectOption(type);await page.getByLabel('Thuộc tính cần sửa').selectOption(attribute);await page.getByRole('button',{name:'Sửa thuộc tính',exact:true}).click();await expect(page.getByLabel('Mã thuộc tính',{exact:true})).toHaveValue('size');await expect(page.getByLabel('Mã thuộc tính',{exact:true})).toHaveAttribute('readonly','');await page.getByLabel('Tên thuộc tính',{exact:true}).fill('Cỡ áo');await page.getByRole('button',{name:'Lưu thuộc tính',exact:true}).click();
  await expect.poll(()=>writes.length).toBe(1);expect(writes[0]).toMatchObject({path:'/admin/attribute-definitions/'+attribute,body:{name:'Cỡ áo',expected_version:7,data_type:'STRING',variant_axis:true,required:true,allowed_values:['S','M']}});await expect(page.getByLabel('Attribute ID sửa')).toHaveCount(0);
});
test('Admin moderates a listed review without entering its ID or version',async({page})=>{
  const writes=await setup(page);await page.getByRole('link',{name:'Kiểm duyệt đánh giá',exact:true}).click();const section=page.getByRole('region',{name:'Kiểm duyệt đánh giá'});await section.getByRole('button',{name:'Ẩn đánh giá',exact:true}).click();
  await section.getByLabel('Lý do kiểm duyệt').fill('Nội dung cần xác minh');await section.getByRole('button',{name:'Ẩn đánh giá',exact:true}).click();await expect(section.getByRole('button',{name:'Hiện lại đánh giá',exact:true})).toBeVisible();expect(writes).toEqual([{path:'/admin/reviews/'+review+'/hide',body:{expected_version:4,reason:'Nội dung cần xác minh'}}]);await expect(page.getByLabel('Review ID',{exact:true})).toHaveCount(0);
});

test('restoring a selected hidden Product sends its version and leaves sale status DRAFT',async({page})=>{
  const writes=await setup(page);await page.getByRole('link',{name:'Kiểm duyệt sản phẩm',exact:true}).click();const section=page.getByRole('region',{name:'Kiểm duyệt sản phẩm'});await expect(section.getByRole('heading',{name:'Áo đang chờ kiểm tra'})).toBeVisible();await section.getByText('Bỏ ẩn sản phẩm…',{exact:true}).click();await section.getByLabel('Lý do kiểm duyệt sản phẩm').fill('Đã xem xét nội dung');await section.getByRole('button',{name:'Xác nhận bỏ ẩn',exact:true}).click();await expect(section.getByText('Ẩn sản phẩm…',{exact:true})).toBeVisible();await expect(section.locator('article')).toContainText('Trạng thái bán: Bản nháp');await expect(section.locator('article')).toContainText('Được hiển thị');expect(writes).toEqual([{path:'/admin/products/'+product+'/restore',body:{expected_version:9,reason:'Đã xem xét nội dung'}}]);await expect(page.getByLabel('Product ID',{exact:true})).toHaveCount(0);
});

test('D-246 Enter edits the selected category',async({page})=>{
 await setup(page)
 const category={id:id(8),name:'Áo khoác',version:8,status:'ACTIVE'},writes:any[]=[]
 await page.route('**/api/v1/categories**',r=>r.fulfill({json:{items:[category],page:1,total:1,size:100}}))
 await page.route('**/api/v1/admin/categories**',r=>{
   const req=r.request()
   writes.push({path:new URL(req.url()).pathname,body:req.postDataJSON()})
   return r.fulfill({json:category})
 })
 await page.reload()
 await page.getByLabel(/Sửa danh mục có sẵn/).selectOption(category.id)
 const input=page.getByLabel('Tên mới')
 await input.fill('Áo mùa đông')
 await input.press('Enter')
 await expect.poll(()=>writes.length).toBe(1)
 expect(writes[0]).toMatchObject({path:'/api/v1/admin/categories/'+category.id,body:{name:'Áo mùa đông',expected_version:8}})
})

test('D-246 Enter updates the selected product type without creating a second type',async({page})=>{
 await setup(page)
 const category={id:id(8),name:'Áo khoác',version:8,status:'ACTIVE'},writes:any[]=[]
 await page.route('**/api/v1/categories**',r=>r.fulfill({json:{items:[category],page:1,total:1,size:100}}))
 await page.route('**/api/v1/admin/product-types**',r=>{
   const req=r.request()
   writes.push({method:req.method(),path:new URL(req.url()).pathname,body:req.postDataJSON()})
   return r.fulfill({json:{id:type,version:1,name:'Áo gió'}})
 })
 await page.reload()
 await page.getByLabel(/Sửa loại có sẵn/).selectOption(type)
 const form=page.locator('form').filter({has:page.getByLabel(/Sửa loại có sẵn/)})
 await form.getByRole('combobox',{name:/Danh mục/}).selectOption(category.id)
 const input=form.getByLabel('Tên mới')
 await input.fill('Áo gió')
 await input.press('Enter')
 await expect.poll(()=>writes.length).toBe(1)
 expect(writes[0]).toMatchObject({method:'PATCH',path:'/api/v1/admin/product-types/'+type,body:{name:'Áo gió',expected_version:0,category_id:category.id}})
})

test('D-247 D-248 D-331 last option is submitted and feedback belongs to the saved attribute',async({page})=>{
 await setup(page);
 const writes:any[]=[];
 await page.route('**/api/v1/admin/attribute-definitions',route=>{
  const body=route.request().postDataJSON();writes.push(body);
  return route.fulfill({json:{...body,id:id(99),version:1}});
 });
 await page.getByRole('link',{name:'Thuộc tính',exact:true}).click();
 await page.getByLabel('Loại sản phẩm chứa thuộc tính').selectOption(type);
 await page.getByRole('button',{name:'Tạo thuộc tính mới'}).click();
 const form=page.getByRole('dialog');
 await form.getByLabel('Tên thuộc tính',{exact:true}).fill('Màu áo');
 const code=form.getByLabel('Mã thuộc tính',{exact:true});
 await code.fill('mau-ao');
 await expect(code).toHaveAttribute('aria-invalid','true');
 const submit=form.getByRole('button',{name:'Tạo thuộc tính',exact:true});
 await expect(submit).toBeDisabled();
 await code.fill('mau_ao');
 await form.getByLabel('Thêm giá trị cho phép').fill('Đỏ');
 await submit.click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes[0].allowed_values).toEqual(['Đỏ']);
 await expect(page.getByText(/Đã tạo thuộc tính Màu áo/)).toBeVisible();
});
test('D-188 D-192 D-259 review draft survives a filter and the latest hidden reason is visible',async({page})=>{
 await setup(page);
 await page.route('**/api/v1/admin/reviews?**',r=>{
  const hidden=new URL(r.request().url()).searchParams.get('status')==='HIDDEN';
  return r.fulfill({json:{items:[{id:hidden?id(88):review,store_id:fixtures.getProduct.response.store_id,product_id:product,
   product_title:hidden?'Áo khác':'Áo thun',order_item_id:id(6),rating:2,body:'Mẫu giống nhau',version:4,status:hidden?'HIDDEN':'VISIBLE',hidden_reason:hidden?'Bị ẩn do thư rác':undefined}],total:1,page:1,size:20}});
 });
 await page.getByRole('link',{name:'Kiểm duyệt đánh giá',exact:true}).click();
 const section=page.getByRole('region',{name:'Kiểm duyệt đánh giá'});
 await expect(section).toContainText('Áo thun');
 await section.getByRole('button',{name:'Ẩn đánh giá',exact:true}).click();
 await section.getByLabel('Lý do kiểm duyệt').fill('Bản đang viết');
 await section.locator('select').selectOption('HIDDEN');
 await expect(section).toContainText('Bị ẩn do thư rác');
 await expect(section).toContainText('Áo khác');
 await section.locator('select').selectOption('VISIBLE');
 await expect(section.getByLabel('Lý do kiểm duyệt')).toHaveValue('Bản đang viết');
});

test('D-193 D-354 moderation shows each size next to its price, simple products need no expansion',async({page})=>{
 await setup(page);
 const variants=['S','M','L','XL'].map((size,i)=>({id:id(30+i),sku:'SKU-'+size,price_vnd:100000+i*1000,status:'ACTIVE',variant_values:{size}}));
 const item={...fixtures.getProduct.response,id:product,title:'Áo đủ cỡ',description:'Mô tả ngắn',attributes:{size:'S'},status:'ACTIVE',moderation_status:'VISIBLE',variants};
 await page.route('**/api/v1/admin/products**',r=>r.fulfill({json:{items:[item,{...item,id:id(99),title:'Áo một cỡ',variants:variants.slice(0,1)}],page:1,total:2,size:20}}));
 await page.getByRole('link',{name:'Kiểm duyệt sản phẩm',exact:true}).click();
 const cards=page.locator('.moderation-card');
 await expect(cards.last().getByText('Mô tả ngắn')).toBeVisible();
 await expect(cards.last().getByText('SKU-S',{exact:true})).toBeVisible();
 await cards.first().getByText(/Phân loại và giá/).click();
 for(const v of variants)await expect(cards.first().locator('li').filter({hasText:v.sku})).toContainText(v.price_vnd.toLocaleString('vi-VN'));
});

test('D-445 Enter on a size edits only the draft',async({page})=>{
  const writes=await setup(page);
  await page.getByRole('link',{name:'Thuộc tính',exact:true}).click();
  await page.getByLabel('Loại sản phẩm chứa thuộc tính').selectOption(type);
  await page.getByLabel('Thuộc tính cần sửa').selectOption(attribute);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'Sửa thuộc tính',exact:true}).click();
  const field=page.getByLabel('Thêm giá trị cho phép');
  await field.fill('XXXL');
  await field.press('Enter');
  await expect(field).toHaveValue('');
  await expect(page.getByRole('dialog').getByText('XXXL',{exact:true})).toBeVisible();
  expect(writes).toHaveLength(0);
});
