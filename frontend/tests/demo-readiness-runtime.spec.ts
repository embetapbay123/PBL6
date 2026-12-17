import {test,expect} from './runtime/isolated';
import {afterSaleMarket} from './runtime/after-sale-market';
import {prepare,deliver} from './runtime/carrier';
test.skip(process.env.CORE_FIX_DEMO!=='1','Isolated tagged accounts only.');
test('demo accounts buy the intended variant with a voucher and fulfil COD through the carrier',async({page,browser})=>{
  test.setTimeout(120000);
  const f=await afterSaleMarket(150000);
  const owner=await browser.newPage({baseURL:process.env.WEB_TEST_URL});
  try{
    for(const [code,name,value] of [['color','Màu sắc','Trắng'],['size','Kích cỡ','M']]){
      await f.api('/admin/attribute-definitions',f.admin,'POST',{product_type_id:f.product.product_type_id,code,name,data_type:'STRING',required:false,variant_axis:true,allowed_values:[value]});
    }
    const fresh=await f.api('/store/products/'+f.product.id,f.owner.access);
    await f.api('/store/products/'+fresh.id,f.owner.access,'PATCH',{title:f.tag+' Áo sơ mi Oxford',expected_version:fresh.version,
      variants:[{...fresh.variants[0],variant_values:{color:'Trắng',size:'M'}}]});
    const code='SHOP'+Date.now();
    await f.api('/store/vouchers',f.owner.access,'POST',{code,scope:'STORE',discount_type:'FIXED',discount_value:10000,min_goods_vnd:0,
      starts_at:new Date(Date.now()-60000).toISOString(),ends_at:new Date(Date.now()+3600000).toISOString(),usage_limit:5,per_customer_limit:1});
    await f.login(page,f.buyer.email);
    await page.goto('/products/'+fresh.id);
    await expect(page.getByRole('heading',{name:f.tag+' Áo sơ mi Oxford'})).toBeVisible();
    await page.getByRole('button',{name:'Mua ngay',exact:true}).click();
    await expect(page.locator('.purchase-summary')).toContainText('160.000');
    const confirmation=page.waitForResponse(r=>r.url().endsWith('/orders/batches')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Đặt hàng',exact:true}).click();
    const response=await confirmation;
    expect(response.status()).toBe(201);
    const [order]=(await response.json()).orders;
    expect(order.amounts).toMatchObject({store_discount_vnd:10000,payable_vnd:160000});
    expect(order.items[0]).toMatchObject({variant_id:f.variant.id,quantity:1,unit_price_vnd:150000,product_snapshot:{variant_values:{color:'Trắng',size:'M'}}});
    await f.login(owner,f.owner.email);
    const detail=await prepare(owner,order.id);
    await expect(detail).toContainText(f.tag+' Áo sơ mi Oxford');
    await deliver(f.api,f.admin,f.owner.access,order.id,160000);
    await page.goto('/customer/orders/'+order.id);
    await expect(page.locator('main')).toContainText(/Hoàn tất|Hoàn thành/);
    expect(await f.own(order.id)).toMatchObject({status:'COMPLETED',payment_status:'SUCCEEDED'});
    expect((await f.api('/store/inventory?variant_id='+f.variant.id,f.owner.access)).items[0]).toMatchObject({quantity:9,reserved_quantity:0});
  }finally{await owner.close();await f.cleanup();}
});
