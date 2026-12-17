import {test,expect} from './runtime/isolated';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {seededMarket} from './runtime/seeded-market';

test.skip(process.env.CORE_FIX_SELLER_CATALOG!=='1','Tagged pbl6-pw only; actual API/SQL with controlled ACK loss.');
const width=Number(process.env.CORE_FIX_SELLER_WIDTH??1440);test.use({viewport:{width,height:900}});
test('Seller recovers a created Product, corrects legacy axes and reconciles image mutations without duplicate writes',async({page,context},info)=>{
 test.setTimeout(180000);page.setDefaultTimeout(15000);const f=seededMarket('corecheckout',{verified:true}),owner=await f.actor('catalog-owner'),checkpoints:any[]=[];let category:any,type:any,product:any,access=owner.access,colorDefinition:any;
 const admin=(await f.api('/auth/login',undefined,'POST',{email:'admin@pbl6.test',password:process.env.SEED_PASSWORD,client_type:'MOBILE'})).access_token;
 function record(step:string,data:any){checkpoints.push(JSON.parse(JSON.stringify({step,...data})));writeFileSync(info.outputPath('seller-catalog-checkpoints.json'),JSON.stringify({tag:f.tag,runtime:process.env.CORE_FIX_RUNTIME_MANIFEST??'manifest26',viewport:{width,height:900},evidence:'REAL_UI_HTTP_DATABASE',identity_setup:'Private M3 seeded users, not registration acceptance.',injection:'Real create/reorder commits; only the acknowledgement is replaced with503. Local SVG URLs have controlled browser responses.',checkpoints},null,2));}
 try{
  const app=await f.api('/me/store-applications',owner.access,'POST',{proposed_name:f.tag+' Store',contact:owner.email});await f.api('/admin/store-applications/'+app.id,admin,'PATCH',{status:'APPROVED',expected_version:app.version});access=(await f.api('/auth/login',undefined,'POST',{email:owner.email,password:f.password,client_type:'MOBILE'})).access_token;category=await f.api('/admin/categories',admin,'POST',{name:f.tag+' Category'});type=await f.api('/admin/product-types',admin,'POST',{name:f.tag+' Catalog axes',category_id:category.id});
  for(const d of [{code:'color',name:'Màu',data_type:'STRING',required:true,variant_axis:true,allowed_values:['Đỏ','Xanh']},{code:'size',name:'Cỡ',data_type:'STRING',required:true,variant_axis:true,allowed_values:['S','M']},{code:'width',name:'Độ rộng',data_type:'NUMBER',required:false,variant_axis:true},{code:'coated',name:'Phủ bảo vệ',data_type:'BOOLEAN',required:false,variant_axis:true}]){const created=await f.api('/admin/attribute-definitions',admin,'POST',{...d,product_type_id:type.id});if(d.code==='color')colorDefinition=created;}
  try{await test.step('Login private Owner; credentials withheld',()=>f.login(page,owner.email),{box:true});}finally{await page.evaluate(()=>document.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach(e=>{e.value='';})).catch(()=>{});}await page.getByRole('button',{name:'Menu tài khoản',exact:true}).click();await page.getByRole('navigation',{name:'Menu tài khoản',exact:true}).getByRole('link',{name:'Kênh người bán',exact:true}).click();await page.getByRole('complementary').getByRole('link',{name:'Tất cả sản phẩm',exact:true}).click();
  let creates=0;await page.route('**/api/v1/store/products',async route=>{if(route.request().method()!=='POST')return route.continue();creates++;const response=await route.fetch();expect(response.status()).toBe(201);product=await response.json();await route.fulfill({status:503,json:{code:'ACK_LOST',message:'Đã cố ý bỏ phản hồi sau khi Product commit.'}});});
  await page.getByRole('main').getByRole('link',{name:'Thêm sản phẩm',exact:true}).click();
  const modal=page.getByRole('main');
  await modal.getByRole('combobox',{name:/Ngành hàng/}).selectOption(type.id);
  await modal.getByLabel('Tên sản phẩm',{exact:true}).fill(f.tag+' Áo thao tác');
  const sales=modal.getByRole('region',{name:'Bán hàng'});
  for(const name of ['Đỏ','S']){
    const button=sales.getByRole('button',{name,exact:true});
    if(await button.getAttribute('aria-pressed')!=='true')await button.click();
  }
  await sales.getByRole('textbox',{name:/^SKU /}).fill('009264');
  await sales.getByRole('textbox',{name:/^Giá /}).last().fill('100500');
  await modal.getByRole('button',{name:'Lưu nháp',exact:true}).click();
  await expect(modal).toContainText('Chưa rõ sản phẩm đã được tạo');
  await expect(modal.getByRole('button',{name:'Lưu nháp'})).toBeDisabled();
  expect(creates).toBe(1);
  expect(product.variants[0]).toMatchObject({sku:'009264',price_vnd:100500});
  await modal.getByRole('link',{name:'Hủy',exact:true}).click();
  const search=page.getByRole('searchbox',{name:'Tìm tên hoặc SKU trong Shop'});
  await search.fill(f.tag);
  await search.press('Enter');
  const link=page.getByRole('link',{name:'Sửa '+product.title,exact:true});
  await expect(link).toHaveCount(1);
  await expect(link).toBeInViewport();
  await link.click();
  await expect(sales.getByLabel(/^SKU /)).toHaveValue('009264');
  record('CREATE_ACK_LOST_RECONCILED',{product_id:product.id,create_posts:creates,management_matches:1});
  const read=()=>f.api('/store/products/'+product.id,access);
  let current=await read();
  const variants=[{...current.variants[0],price_vnd:100001},{sku:f.tag+'-SECOND',price_vnd:120000,variant_values:{color:'Xanh',size:'M',width:0,coated:false},is_default:false,status:'ACTIVE'}];
  current=await f.api('/store/products/'+product.id,access,'PATCH',{expected_version:current.version,variants});
  const second=current.variants.find((v:any)=>v.sku===f.tag+'-SECOND');
  expect(second.variant_values).toMatchObject({color:'Xanh',size:'M',width:0,coated:false});
  const corrupt=`const {Client}=require('pg');(async()=>{let t='';for await(const b of process.stdin)t+=b;const x=JSON.parse(t),c=new Client({connectionString:process.env.M1_DATABASE_URL});await c.connect();try{const r=await c.query('UPDATE product_variant v SET variant_values_json=v.variant_values_json||$1::jsonb,variant_signature=$2 FROM product p WHERE v.product_id=p.id AND p.id=$3 AND v.id=$4 AND p.title=$5 RETURNING v.id',[JSON.stringify({obsolete_axis:'Dữ liệu cũ'}),'legacy-fixture:'+x.variant,x.product,x.variant,x.title]);if(r.rowCount!==1)throw Error('Exact tagged variant missing');}finally{await c.end();}})();`;execFileSync('docker',['exec','-i','pbl6-pw-m1-1','node','-e',corrupt],{input:JSON.stringify({product:product.id,variant:second.id,title:product.title}),encoding:'utf8'});
  const legacy=await read();
  expect(legacy.variants.find((v:any)=>v.id===second.id).variant_values.obsolete_axis).toBe('Dữ liệu cũ');
  await f.api('/store/products/'+product.id,access,'PATCH',{expected_version:legacy.version,variants:current.variants});
  current=await read();
  expect(current.variants.find((v:any)=>v.id===second.id).variant_values).toEqual(second.variant_values);
  expect(current.variants.find((v:any)=>v.sku==='009264').price_vnd).toBe(100001);
  record('TYPED_AXES_AND_LEGACY_CORRECTION',{variant_id:second.id,values:second.variant_values,version:current.version});
  await page.reload();
  const images=page.getByRole('main');
  await context.route('**/__core-images/**',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#c2410c"/></svg>'}));const urls=['http://127.0.0.1:3109/__core-images/'+f.tag+'-A.svg','http://127.0.0.1:3109/__core-images/'+f.tag+'-B.svg'];
  for(const url of urls){
    await images.getByLabel('Link ảnh',{exact:true}).fill(url);
    await images.getByRole('button',{name:'Thêm ảnh',exact:true}).click();
    await expect.poll(async()=>(await read()).images.map((i:any)=>i.image_url)).toContain(url);
  }
    current=await f.api('/store/products/'+product.id,access);expect(current.images.map((i:any)=>i.image_url)).toEqual(urls);let reorders=0;await page.route('**/api/v1/store/products/*/images/reorder',async route=>{reorders++;const response=await route.fetch();expect(response.status()).toBe(200);await route.fulfill({status:503,json:{code:'ACK_LOST',message:'Bỏ ACK sau khi đổi thứ tự commit.'}});});
  await images.getByRole('button',{name:'Làm ảnh bìa'}).click();
  await expect.poll(()=>reorders).toBe(1);
  await expect.poll(async()=>(await read()).images.map((i:any)=>i.image_url)).toEqual([...urls].reverse());
  await page.reload();
  await expect(images.locator('img').first()).toHaveAttribute('src',urls[1]);
  await images.getByRole('button',{name:'Bỏ ảnh sản phẩm 1'}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Bỏ ảnh',exact:true}).click();
  await expect.poll(async()=>(await read()).images.map((i:any)=>i.image_url)).toEqual([urls[0]]);
  expect(reorders).toBe(1);
  record('IMAGE_ACK_LOST_RECONCILED',{reorder_posts:reorders,images_after:[urls[0]],no_create_replay:creates===1});
  const sql=`const {Client}=require('pg');(async()=>{let t='';for await(const b of process.stdin)t+=b;const x=JSON.parse(t),c=new Client({connectionString:process.env.M1_DATABASE_URL});await c.connect();try{const p=await c.query('SELECT id,status,version FROM product WHERE title=$1',[x.title]),v=await c.query('SELECT v.id,v.sku,v.variant_values_json AS values,i.quantity,i.reserved_quantity FROM product_variant v JOIN inventory i ON i.variant_id=v.id WHERE v.product_id=$1 ORDER BY v.sku',[x.product]),img=await c.query('SELECT url AS image_url,position,status FROM product_image WHERE product_id=$1 ORDER BY status,position',[x.product]);process.stdout.write(JSON.stringify({products:p.rows,variants:v.rows,images:img.rows}));}finally{await c.end();}})();`;const proof=JSON.parse(execFileSync('docker',['exec','-i','pbl6-pw-m1-1','node','-e',sql],{input:JSON.stringify({title:product.title,product:product.id}),encoding:'utf8'}));expect(proof.products).toHaveLength(1);expect(proof.variants).toHaveLength(2);expect(proof.variants.every((v:any)=>v.quantity===0&&v.reserved_quantity===0&&!('obsolete_axis' in v.values))).toBe(true);expect(proof.images.filter((i:any)=>i.status==='ACTIVE').map((i:any)=>i.image_url)).toEqual([urls[0]]);record('SQL_FINAL',proof);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await images.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('seller-catalog-'+width+'.png')});
 }finally{
  if(product){const current=await f.api('/store/products/'+product.id,access);await f.api('/store/products/'+product.id,access,'PATCH',{expected_version:current.version,status:'STOPPED'});record('CLEANUP',{product_id:product.id,status:'STOPPED',transactions_retained:true});const store=await f.api('/store',access);await f.api('/admin/stores/'+store.id,admin,'PATCH',{expected_version:store.version,status:'LOCKED',reason:f.tag+' withdraw catalog mutation fixture'});record('STORE_WITHDRAWN',{store_id:store.id,status:'LOCKED'});}if(category&&type){const code=`const {Client}=require('pg');(async()=>{let t='';for await(const b of process.stdin)t+=b;const x=JSON.parse(t);if(!/^corecheckout-[0-9]+$/.test(x.tag))throw Error('Tagged only');const c=new Client({connectionString:process.env.M1_DATABASE_URL});await c.connect();try{await c.query('BEGIN');const p=await c.query("SELECT count(*)::int AS n FROM product WHERE product_type_id=$1 AND status='ACTIVE'",[x.type]);if(p.rows[0].n)throw Error('Active fixture');await c.query("UPDATE product_type SET status='STOPPED',version=version+1 WHERE id=$1 AND name=$2",[x.type,x.tag+' Catalog axes']);await c.query("UPDATE category SET status='STOPPED',version=version+1 WHERE id=$1 AND name=$2",[x.category,x.tag+' Category']);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{await c.end();}})();`;execFileSync('docker',['exec','-i','pbl6-pw-m1-1','node','-e',code],{input:JSON.stringify({tag:f.tag,type:type.id,category:category.id}),encoding:'utf8'});}
 }
});
