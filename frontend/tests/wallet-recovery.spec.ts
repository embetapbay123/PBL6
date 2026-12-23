import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const fixtures=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const user='67000000-0000-4000-8000-000000000007';
async function setup(page:Page,initialFailure=false){
  const state={fail:initialFailure,balance:275000};
  await page.route('**/api/v1/**',route=>{
    const path=new URL(route.request().url()).pathname.replace('/api/v1','');
    if(path==='/auth/login'||path==='/auth/refresh')return route.fulfill({json:{...fixtures.login.response,access_token:'wallet-test',context:{user_id:user,roles:['CUSTOMER'],role_permissions:[],token_version:0}},headers:{'set-cookie':'pbl6_csrf=test; Path=/; SameSite=Strict'}});
    if(path==='/me/wallet')return state.fail?route.fulfill({status:503,json:{code:'DEPENDENCY_UNAVAILABLE',message:'Unavailable'}}):route.fulfill({json:{balance_vnd:state.balance,status:'ACTIVE',bank_links:[],transactions:[]}});
    if(path==='/me')return route.fulfill({json:{user_id:user,email:'wallet@example.test',display_name:'Wallet test'}});
    return route.fulfill({json:{items:[],page:1,size:20,total:0}});
  });
  await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('wallet@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Đã đăng nhập',exact:true})).toBeVisible();await page.goto('/customer/wallet');
  return state;
}
test('failed refresh retains the confirmed balance, reports the error and permits recovery',async({page},info)=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  const state=await setup(page);await expect(page.getByText('275.000 ₫',{exact:true})).toBeVisible();
  state.fail=true;await page.getByRole('button',{name:'Làm mới dữ liệu'}).click();
  await expect(page.getByRole('alert')).toContainText('Không thể tải ví');await expect(page.getByText('275.000 ₫',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Rút tiền về ngân hàng',exact:true})).toHaveCount(0);
  for(const width of [1280,390]){await page.setViewportSize({width,height:800});const balance=page.getByText('275.000 ₫',{exact:true});await balance.evaluate(element=>element.scrollIntoView({block:'center',behavior:'instant'}));await expect.poll(()=>balance.evaluate(element=>{const r=element.getBoundingClientRect();return element.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));})).toBe(true);await page.screenshot({path:info.outputPath('wallet-error-'+width+'.png')});}
  state.fail=false;state.balance=150000;await page.getByRole('button',{name:'Làm mới dữ liệu'}).click();
  await expect(page.getByRole('alert')).toHaveCount(0);await expect(page.getByText('150.000 ₫',{exact:true})).toBeVisible();expect(errors).toEqual([]);
});
test('an initial failure shows an unknown balance instead of an empty active wallet',async({page})=>{
  await setup(page,true);await expect(page.getByRole('alert')).toContainText('Không thể tải ví');
  await expect(page.getByText('Chưa tải được số dư',{exact:true})).toBeVisible();await expect(page.getByText('0 ₫',{exact:true})).toHaveCount(0);
});

test('D-194 top-up accepts only decimal digits',async({page})=>{
 await setup(page)
 await page.getByRole('button',{name:/Nạp tiền qua SePay/}).click()
 const input=page.getByPlaceholder('Ví dụ: 350000'),create=page.getByRole('button',{name:/Tạo mã VietQR|Tạo QR nạp/})
 for(const value of ['50000.00','5e5','-50000','50,000','50 000']){
   await input.fill(value)
   await expect(create).toBeDisabled()
 }
 await input.fill('50000')
 await expect(create).toBeEnabled()
})

test('D-203 D-324 D-334 modal focus and bank cancellation',async({page})=>{
 await setup(page)
 const opener=page.getByRole('button',{name:/Nạp tiền qua SePay/})
 await opener.click()
 const modal=page.getByRole('dialog',{name:/Nạp tiền/})
 for(let i=0;i<14;i++){
   await page.keyboard.press('Tab')
   expect(await modal.evaluate(d=>d.contains(document.activeElement))).toBe(true)
 }
 await page.keyboard.press('Escape')
 await expect(opener).toBeFocused()
 await page.getByRole('button',{name:/Ngân hàng liên kết/}).click()
 const bank=page.getByRole('button',{name:'Thêm tài khoản ngân hàng'})
 await expect(bank).toHaveCount(1)
 for(const close of ['Hủy','Đóng','Escape']){
   await bank.click()
   const number=page.getByPlaceholder('Ví dụ: 0123456789'),owner=page.getByPlaceholder('Ví dụ: NGUYEN VAN A')
   await expect(number).toHaveValue('')
   await expect(owner).toHaveValue('')
   await number.fill('0123456789')
   await owner.fill('NGUYEN VAN A')
   if(close==='Escape') await page.keyboard.press(close)
   else await page.getByRole('dialog').getByRole('button',{name:close,exact:true}).click()
   await expect(bank).toBeFocused()
 }
})
test('D-302 D-219 D-299 D-348 wallet reference links to full order with consistent public code',async({page})=>{
 await setup(page)
 const id='abcdef12-0000-4000-8000-123456789012'
 await page.route('**/api/v1/me/wallet',r=>r.fulfill({json:{balance_vnd:101000,status:'ACTIVE',bank_links:[],transactions:[{id:'1',type:'REFUND',status:'COMPLETED',order_id:id,reference_code:'WALLETREFUND'+id,created_at:new Date().toISOString(),description:'Hoàn tiền đơn hàng #ABCDEF12',amount_vnd:1000,balance_after_vnd:101000}]}}))
 await page.setViewportSize({width:360,height:820})
 await page.reload()
 await expect(page.getByRole('heading',{name:'Ví của tôi',exact:true})).toHaveCount(1)
 await expect(page.getByText(/101\.000/).first()).toBeInViewport()
 await expect(page.getByRole('link',{name:'Đơn #56789012'})).toHaveAttribute('href','/customer/orders/'+id)
 await expect(page.getByText(/ABCDEF12$/)).toHaveCount(0)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})

test('desktop wallet title and dialogs are centered', async ({page}) => {
  await setup(page);
  for (const [width, height] of [[1024, 768], [1280, 720], [1440, 900]]) {
    await page.setViewportSize({width, height});
    const title = (await page.getByRole('heading', {name:'Ví của tôi', exact:true}).boundingBox())!;
    const reload = (await page.getByRole('button', {name:'Làm mới dữ liệu'}).boundingBox())!;
    expect(Math.abs(title.y + title.height / 2 - reload.y - reload.height / 2)).toBeLessThanOrEqual(1);
    await page.getByRole('button', {name:/Nạp tiền qua SePay/}).click();
    const dialog = page.getByRole('dialog');
    const box = (await dialog.boundingBox())!;
    expect(Math.abs(box.y * 2 + box.height - height)).toBeLessThanOrEqual(1);
    await dialog.getByRole('button', {name:'Đóng'}).click();
  }
})
