import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const f=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id=(n:number)=>'7a000000-0000-4000-8000-'+String(n).padStart(12,'0');
async function model(page:Page,{conflict=false,lostAck=false,readbackFails=false,missingVersion=false,noPermission=false}={}){
 const users=Array.from({length:31},(_,n)=>({id:id(n+1),email:'account'+n+'@example.test',display_name:'Nguyễn Ánh Đỏ '+n,status:'ACTIVE',...(missingVersion?{}:{version:2})}));
 const stores=users.map((user,n)=>({id:id(n+101),name:'Store Đỏ '+n,status:'ACTIVE',version:3,shipping_fee_vnd:20000,...(n<30?{owner_user_id:user.id,owner_email:user.email,owner_display_name:user.display_name}:{})}));
 const writes:any[]=[],reads:string[]=[],pending:any[]=[];const state={holdPage:0};let failed=false,written=false;
 await page.route('**/api/v1/**',async route=>{const req=route.request(),url=new URL(req.url()),path=url.pathname.replace('/api/v1','');
  if(path==='/auth/login'||path==='/auth/refresh')return route.fulfill({json:{...f.login.response,context:{user_id:id(99),roles:['ADMIN'],role_permissions:noPermission?[]:['platform.admin'],token_version:0}},headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});
  if(path==='/admin/users'||path==='/admin/stores'){
   reads.push(path+url.search);if(readbackFails&&written)return route.fulfill({status:503,json:{code:'READ_FAILED',message:'Đọc lại thất bại'}});
   const q=url.searchParams.get('q')??'',status=url.searchParams.get('status'),p=Number(url.searchParams.get('page')??1),size=Number(url.searchParams.get('size')??20),all=path.endsWith('users')?users:stores;
   const filtered=all.filter(entry=>(!q||JSON.stringify(entry).includes(q))&&(!status||entry.status===status));const data={items:filtered.slice((p-1)*size,p*size),total:filtered.length,page:p,size};if(state.holdPage===p){pending.push({route,data});return;}return route.fulfill({json:data});
  }
  if(req.method()==='PATCH'&&/^\/admin\/(users|stores)\//.test(path)){
   const body=req.postDataJSON(),all=path.includes('/users/')?users:stores,entry=all.find(row=>path.endsWith(row.id))!;writes.push({path,body});written=true;
   if(conflict&&!failed){failed=true;entry.version=8;return route.fulfill({status:409,json:{code:'VERSION_CONFLICT',message:'Đối tượng đã được người khác cập nhật'}});}
   Object.assign(entry,{status:body.status,version:(entry.version??0)+1});if(lostAck)return route.fulfill({status:503,json:{code:'LOST_ACK',message:'Chưa rõ kết quả cập nhật'}});return route.fulfill({json:entry});
  }
  return route.fulfill({status:404,json:{code:'NOT_FOUND',message:'Fixture chưa cấu hình'}});
 });
 await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('fixture@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('heading',{name:'Đã đăng nhập',exact:true})).toBeVisible();return {users,stores,writes,reads,state,pending,release:async()=>{for(const item of pending)await item.route.fulfill({json:item.data}).catch(()=>{});}};
}
test('Admin identifies an account outside the first page, checks effect, cancels, then confirms once',async({page},info)=>{
 const m=await model(page);await page.goto('/admin?tab=users');await page.getByRole('searchbox',{name:'Tìm tài khoản',exact:true}).fill('account30@example.test');await page.getByRole('button',{name:'Tìm kiếm',exact:true}).click();await expect(page.locator('tbody tr')).toHaveCount(1);await page.getByRole('button',{name:/^Khóa tài khoản /}).click();let dialog=page.getByRole('dialog');await expect(dialog).toContainText(m.users[30].id);await expect(dialog).toContainText('không tự khóa Shop');await expect(dialog.getByRole('button',{name:/^Khóa (tài khoản|Shop)$/})).toBeDisabled();await dialog.getByRole('button',{name:'Hủy',exact:true}).click();expect(m.writes).toEqual([]);
 await page.getByRole('button',{name:/^Khóa tài khoản /}).click();dialog=page.getByRole('dialog');await dialog.getByRole('textbox',{name:'Lý do quyết định',exact:true}).fill('Đã xác minh phản ánh đúng tài khoản này');
 for(const width of (process.env.CORE_FIX_DESKTOP_ONLY==='1'?[1440,1024,768]:[1440,1024,768,390])){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:info.outputPath('account-decision-'+width+'.png'),fullPage:true});}
 await dialog.getByRole('button',{name:/^Khóa (tài khoản|Shop)$/}).dblclick();await expect(page.getByRole('dialog')).toHaveCount(0);expect(m.writes).toHaveLength(1);expect(m.writes[0]).toMatchObject({path:'/admin/users/'+m.users[30].id,body:{expected_version:2,status:'LOCKED'}});await expect(page.locator('tbody')).toContainText('Đã khóa');
});
test('Store dialog identifies Owner and preserves the distinction between Store and account lock',async({page})=>{
 const m=await model(page);await page.goto('/admin?tab=stores&q=account29@example.test');await expect(page.locator('tbody')).toContainText(m.stores[29].owner_user_id!);await page.getByRole('button',{name:/^Khóa Shop /}).click();const dialog=page.getByRole('dialog');await expect(dialog).toContainText('không khóa tài khoản chủ Shop');await expect(dialog).toContainText(m.stores[29].id);await dialog.getByLabel('Lý do quyết định').fill('Store cần tạm dừng để xác minh');await dialog.getByRole('button',{name:/^Khóa (tài khoản|Shop)$/}).click();await expect(page.getByRole('dialog')).toHaveCount(0);expect(m.writes[0]).toMatchObject({path:'/admin/stores/'+m.stores[29].id,body:{expected_version:3,status:'LOCKED'}});
});
test('409 preserves reason and requires readback of the exact ID before version8 can be confirmed',async({page})=>{
 const m=await model(page,{conflict:true});await page.goto('/admin?tab=users&q=account30@example.test');await page.getByRole('button',{name:/^Khóa tài khoản /}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Lý do quyết định').fill('Lý do cần giữ sau xung đột');await dialog.getByRole('button',{name:/^Khóa (tài khoản|Shop)$/}).click();await expect(dialog.getByRole('button',{name:'Làm mới',exact:true})).toBeVisible();await expect(dialog.getByLabel('Lý do quyết định')).toHaveValue('Lý do cần giữ sau xung đột');await dialog.getByRole('button',{name:'Làm mới',exact:true}).click();await expect(dialog).toContainText('Đã đọc lại: đang hoạt động');expect(m.writes).toHaveLength(1);expect(m.reads.some(path=>new URL('http://fixture'+path).searchParams.get('q')===m.users[30].id)).toBe(true);await dialog.getByRole('button',{name:/^Khóa (tài khoản|Shop)$/}).click();expect(m.writes[1].body.expected_version).toBe(8);
});
test('503 after commit reconciles state and never issues another PATCH',async({page})=>{
 const m=await model(page,{lostAck:true});await page.goto('/admin?tab=users&q=account30@example.test');await page.getByRole('button',{name:/^Khóa tài khoản /}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Lý do quyết định').fill('Quyết định cần đối chiếu sau mất phản hồi');await dialog.getByRole('button',{name:/^Khóa (tài khoản|Shop)$/}).click();await dialog.getByRole('button',{name:'Làm mới',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByText(/Đã đối chiếu:/)).toBeVisible();expect(m.writes).toHaveLength(1);
});
test('GET failure after an acknowledged decision stays a list error without reopening or replaying the mutation',async({page})=>{
 const m=await model(page,{readbackFails:true});await page.goto('/admin?tab=stores&q=Store%20Đỏ%2030');await page.getByRole('button',{name:/^Khóa Shop /}).click();const dialog=page.getByRole('dialog');await expect(dialog).toContainText('Chủ ShopChưa rõ');await dialog.getByLabel('Lý do quyết định').fill('Dừng bán để xác minh');await dialog.getByRole('button',{name:/^Khóa (tài khoản|Shop)$/}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('alert')).toContainText('Đọc lại thất bại');expect(m.writes).toHaveLength(1);
});
test('server query/status/page context survives reload and Back/Forward',async({page})=>{
 const m=await model(page);await page.goto('/admin?tab=users');await page.getByRole('button',{name:'Trang sau',exact:true}).click();await expect(page).toHaveURL(/page=2/);await expect(page.locator('tbody')).toContainText('account30@example.test');await page.getByRole('searchbox',{name:'Tìm tài khoản',exact:true}).fill('account30@example.test');await page.getByRole('button',{name:'Tìm kiếm',exact:true}).click();await expect(page).not.toHaveURL(/page=2/);await page.reload();await expect(page.getByRole('searchbox',{name:'Tìm tài khoản',exact:true})).toHaveValue('account30@example.test');await page.goBack();await expect(page).toHaveURL(/page=2/);await page.goForward();await expect(page.getByRole('searchbox',{name:'Tìm tài khoản',exact:true})).toHaveValue('account30@example.test');await page.getByRole('navigation',{name:'Trạng thái tài khoản'}).getByRole('button',{name:'Đã khóa',exact:true}).click();await expect.poll(()=>m.reads.some(path=>path.includes('status=LOCKED'))).toBe(true);await expect(page.getByText('Không có tài khoản phù hợp bộ lọc.',{exact:true})).toBeVisible();
});
test('missing version cannot be substituted with0',async({page})=>{
 await model(page,{missingVersion:true});await page.goto('/admin?tab=users&q=account30@example.test');await expect(page.getByRole('button',{name:/^Khóa tài khoản /})).toBeDisabled();await expect(page.locator('tbody')).toContainText('account30@example.test');
});
test('Admin without platform permission sends no directory request',async({page})=>{
 const m=await model(page,{noPermission:true});await page.goto('/admin?tab=users');await expect(page.getByRole('alert')).toContainText('chưa có quyền');expect(m.reads).toEqual([]);
});

for(const kind of ['users','stores'] as const){
 test('Admin '+kind+' directory reaches a newly added last page without a cached empty page redirect',async({page})=>{
  const m=await model(page),users=m.users.splice(20),stores=m.stores.splice(20);
  await page.goto('/admin?tab='+kind+'&page=2');await expect(page).toHaveURL(/page=1/);await expect(page.locator('tbody tr')).toHaveCount(20);await expect(page.locator('.boot-pagination')).toHaveCount(0);
  m.users.push(users[0]);m.stores.push(stores[0]);
  await page.getByRole('banner').getByRole('link',{name:'Trang chủ PBL6',exact:true}).click();
  await expect(page.getByRole('heading',{name:/Áo thun nhiều màu/})).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading',{level:2,name:/^21 (tài khoản|Shop)$/})).toBeVisible();await expect(page.getByRole('button',{name:'Trang 1',exact:true})).toHaveAttribute('aria-current','page');
  m.state.holdPage=2;await page.getByRole('button',{name:'Trang sau',exact:true}).click();await expect.poll(()=>m.pending.length).toBe(1);await expect(page).toHaveURL(/page=2/);await m.release();
  await expect(page.getByRole('button',{name:'Trang 2',exact:true})).toHaveAttribute('aria-current','page');await expect(page.locator('tbody tr')).toHaveCount(1);
 });
}

test('D-315 narrow Admin menu gives keyboard focus to the active link and returns it on Escape', async ({page})=>{
 await model(page);
 await page.setViewportSize({width:390,height:844});
 await page.goto('/admin?tab=users');
 const menu=page.getByRole('button',{name:'Mở menu',exact:true});
 await menu.press('Enter');
 const active=page.locator('#admin-sidebar [aria-current="page"]');
 await expect(active).toBeFocused();
 await expect(active).toBeInViewport();
 await page.keyboard.press('Escape');
 await expect(menu).toBeFocused();
 await expect(menu).toHaveAttribute('aria-expanded','false');
 await menu.click();
 await expect(active).toBeVisible();
});

test('D-358 D-359 D-329 D-330 D-370 directory actions honor the typed ID, owner and unfinished reason',async({page})=>{
 const m=await model(page);
 await page.goto('/admin?tab=stores');
 await page.getByRole('searchbox').last().fill('#'+m.stores[5].id);
 await page.getByRole('navigation',{name:'Trạng thái Shop'}).getByRole('button',{name:'Đang hoạt động',exact:true}).click();
 await expect(page.locator('tbody tr')).toHaveCount(1);
 await expect(page).toHaveURL(u=>u.searchParams.get('q')===m.stores[5].id);
 await page.locator('tbody').getByRole('link',{name:m.users[5].display_name}).click();
 await expect(page).toHaveURL(u=>u.searchParams.get('q')===m.users[5].id);
 await page.getByRole('button',{name:/^Khóa tài khoản /}).click();
 const dlg=page.getByRole('dialog');
 await dlg.getByLabel('Lý do quyết định').fill('Lý do chưa gửi');
 await page.mouse.click(4,4);
 await expect(dlg.getByLabel('Lý do quyết định')).toHaveValue('Lý do chưa gửi');
 await expect(dlg.getByRole('button',{name:'Hủy'})).toHaveClass(/secondary/);
 await expect(dlg.getByRole('button',{name:/^Khóa (tài khoản|Shop)$/})).toHaveClass(/danger/);
 await dlg.getByRole('button',{name:'Hủy'}).click();
 expect(m.writes).toEqual([]);
});
test('D-189 D-371 role switch confirmation preserves unsaved permissions, no unchanged save',async({page})=>{
 await model(page);
 await page.route('**/api/v1/admin/roles',r=>r.fulfill({json:{roles:['ADMIN','CUSTOMER'].map((name,n)=>({id:id(n+1),name,version:1,permission_ids:[]})),permissions:[{id:id(4),code:'order.read',name:'Đọc đơn'}]}}));
 await page.goto('/admin?tab=roles');
 const save=page.getByRole('button',{name:'Lưu quyền'});
 await expect(save).toBeDisabled();
 const field=page.getByRole('checkbox').first();
 await field.check();
 await expect(save).toBeEnabled();
 const discard=page.getByRole('button',{name:'Bỏ thay đổi'});
 const left=await discard.boundingBox(),right=await save.boundingBox();
 expect(left!.y).toBe(right!.y);
 expect(left!.height).toBe(right!.height);
 expect(right!.x-left!.x-left!.width).toBeGreaterThanOrEqual(8);
 await expect(discard).toHaveClass(/ui-button-secondary/);
 const roles=page.getByRole('navigation',{name:'Vai trò'}),admin=roles.getByRole('button').first();
 await roles.getByRole('button').last().click();
 await page.getByRole('dialog',{name:'Bỏ thay đổi chưa lưu?'}).getByRole('button',{name:'Quay lại',exact:true}).click();
 await expect(admin).toHaveAttribute('aria-pressed','true');
 await expect(field).toBeChecked();
 await field.uncheck();
 await expect(save).toBeDisabled();
});

test('D-351 AI panel retries the failed metrics request in place',async({page})=>{
 await model(page);
 let reads=0, fail=true;
 await page.route('**/api/v1/ai/metrics',r=>{reads++;return r.fulfill(fail?{status:503,json:{code:'DOWN',message:'Tạm lỗi'}}:{json:{mode:'mock',evaluation_status:'NOT_RUN'}});} );
 await page.goto('/admin?tab=ai');
 await expect(page.getByRole('alert')).toBeVisible();
 const before=reads; fail=false;
 await page.getByRole('button',{name:'Thử lại',exact:true}).click();
 await expect(page.getByText('Chưa chạy',{exact:false})).toBeVisible();
 expect(reads).toBe(before+1);
});
