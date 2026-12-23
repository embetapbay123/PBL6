import {test,expect,type Page,type Route} from '@playwright/test';
import {readFileSync} from 'node:fs';
const f=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));
const id=(n:number)=>'89000000-0000-4000-8000-'+String(n).padStart(12,'0');
async function model(page:Page,scope:'STORE'|'PLATFORM'='STORE',percent=false){
 const voucher={id:id(3),code:'STORE-FIRST',scope,...(scope==='STORE'?{store_id:id(2)}:{}),discount_type:percent?'PERCENT':'FIXED',discount_value:percent?90:10000,min_goods_vnd:0,starts_at:'2026-01-01T01:02:45.123Z',ends_at:'2030-01-01T01:02:45.456Z',usage_limit:100,per_customer_limit:1,status:'ACTIVE',version:0};
 const s={items:[voucher,{...voucher,id:id(4),code:'STORE-SECOND'}] as any[],writes:[] as any[],hold:false,pending:undefined as Route|undefined,lost:false,commitLost:true,failReads:false,duplicate:false,readPaths:[] as string[]};
 const base=scope==='STORE'?'/store/vouchers':'/admin/vouchers',context={user_id:id(1),roles:scope==='STORE'?['CUSTOMER','STORE_OWNER']:['ADMIN'],role_permissions:scope==='PLATFORM'?['platform.admin']:[],token_version:0,...(scope==='STORE'?{store_membership:{store_id:id(2),role:'OWNER',status:'ACTIVE',permissions:[]}}:{})};
 await page.route('**/api/v1/**',async r=>{const q=r.request(),u=new URL(q.url()),path=u.pathname.replace('/api/v1','');if(path==='/auth/login'||path==='/auth/refresh')return r.fulfill({json:{...f.login.response,context},headers:{'set-cookie':'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});if(path==='/me/context')return r.fulfill({json:context});
  if(path===base&&q.method()==='GET'){s.readPaths.push(u.search);if(s.failReads)return r.fulfill({status:503,json:{code:'READ_FAILED',message:'Chưa đọc được voucher'}});const page=Number(u.searchParams.get('page')??1),size=Number(u.searchParams.get('size')??20);return r.fulfill({json:{items:s.items.slice((page-1)*size,page*size),total:s.items.length,page,size}});}
  if(path.startsWith(base)&&(q.method()==='PATCH'||q.method()==='POST')){const body=q.postDataJSON();s.writes.push({path,body});if(s.hold){s.pending=r;return;}if(s.duplicate)return r.fulfill({status:409,json:{code:'VOUCHER_CODE_EXISTS',message:'Mã voucher đã tồn tại'}});if(s.lost&&!s.commitLost)return r.fulfill({status:503,json:{code:'LOST_ACK',message:'Chưa rõ kết quả lưu voucher'}});let v;if(q.method()==='POST'){v={...body,id:id(10+s.writes.length),version:0,status:'ACTIVE',...(scope==='STORE'?{store_id:id(2)}:{})};s.items.unshift(v);}else{v=s.items.find(v=>path.endsWith('/'+v.id));Object.assign(v,body,{version:v.version+1});delete v.expected_version;if(v.max_discount_vnd===null)delete v.max_discount_vnd;}return s.lost?r.fulfill({status:503,json:{code:'LOST_ACK',message:'Chưa rõ kết quả lưu voucher'}}):r.fulfill({status:q.method()==='POST'?201:200,json:v});}
  return r.fulfill({status:404,json:{code:'NOT_FOUND'}});
 });await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill('voucher@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill('Fixture-password-123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page.getByRole('heading',{name:'Đã đăng nhập',exact:true})).toBeVisible();await page.goto(scope==='STORE'?'/seller/vouchers':'/admin?tab=vouchers');await expect(page.locator('tbody')).toContainText('STORE-FIRST');return s;
}
async function fillCreate(page:Page){await page.getByRole('button',{name:'Tạo voucher mới',exact:true}).click();await page.getByRole('textbox',{name:'Mã voucher',exact:true}).fill('NEW-UNIQUE');await page.getByRole('button',{name:'Tạo voucher',exact:true}).click();}

test('a pending edit cannot be closed or replaced by another voucher form',async({page})=>{
 const s=await model(page);await page.locator('tr').filter({hasText:'STORE-FIRST'}).getByRole('button',{name:'Sửa voucher',exact:true}).click();await page.getByRole('spinbutton',{name:'Mức giảm',exact:true}).fill('15000');s.hold=true;await page.getByRole('button',{name:'Lưu voucher',exact:true}).click();await expect.poll(()=>!!s.pending).toBe(true);await expect(page.getByRole('button',{name:'Đóng form sửa',exact:true})).toBeDisabled();await expect(page.locator('tr').filter({hasText:'STORE-SECOND'}).getByRole('button',{name:'Sửa voucher',exact:true})).toBeDisabled();await s.pending!.fulfill({json:{...s.items[0],discount_value:15000,version:1}});expect(s.writes).toHaveLength(1);
});
test('a known duplicate code can be corrected without trapping the create form',async({page})=>{
 const s=await model(page);s.duplicate=true;await fillCreate(page);await expect(page.getByRole('alert')).toContainText('Mã voucher đã tồn tại');await expect(page.getByRole('textbox',{name:'Mã voucher',exact:true})).toBeEditable();s.duplicate=false;await page.getByRole('textbox',{name:'Mã voucher',exact:true}).fill('ANOTHER-UNIQUE');await page.getByRole('button',{name:'Tạo voucher',exact:true}).click();await expect(page.getByRole('heading',{name:'Tạo ưu đãi',exact:true})).toHaveCount(0);expect(s.writes).toHaveLength(2);
});
test('lost create ACK has an explicit read-only recovery and never sends a second create',async({page})=>{
 const s=await model(page);s.lost=true;await fillCreate(page);await expect(page.getByRole('button',{name:'Tạo voucher',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Đọc lại kết quả tạo voucher',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Đã tìm thấy mã voucher'})).toBeVisible();await page.getByRole('button',{name:'Đã đối chiếu, về danh sách',exact:true}).click();await expect(page.getByRole('heading',{name:'Tạo ưu đãi',exact:true})).toHaveCount(0);expect(s.writes).toHaveLength(1);
});

for(const scope of ['STORE','PLATFORM'] as const)test(`${scope} quota edit preserves an uncapped percentage and fractional timestamps; adding/removing cap is deliberate`,async({page})=>{
 const s=await model(page,scope,true),row=()=>page.locator('tr').filter({hasText:'STORE-FIRST'});await row().getByRole('button',{name:'Sửa voucher',exact:true}).click();await expect(page.getByRole('checkbox',{name:'Giới hạn số tiền giảm tối đa',exact:true})).not.toBeChecked();await page.getByRole('spinbutton',{name:'Tổng lượt dùng',exact:true}).fill('200');await page.getByRole('button',{name:'Lưu voucher',exact:true}).click();await expect(page.getByRole('heading',{name:'Sửa ưu đãi STORE-FIRST',exact:true})).toHaveCount(0);expect(s.writes[0].body).toMatchObject({max_discount_vnd:null,usage_limit:200,starts_at:'2026-01-01T01:02:45.123Z',ends_at:'2030-01-01T01:02:45.456Z',expected_version:0});await row().getByRole('button',{name:'Sửa voucher',exact:true}).click();await page.getByRole('checkbox',{name:'Giới hạn số tiền giảm tối đa',exact:true}).check();await page.getByRole('spinbutton',{name:'Giảm tối đa (VND)',exact:true}).fill('75000');await page.getByRole('button',{name:'Lưu voucher',exact:true}).click();await expect(row()).toContainText('75.000');await row().getByRole('button',{name:'Sửa voucher',exact:true}).click();await page.getByRole('checkbox',{name:'Giới hạn số tiền giảm tối đa',exact:true}).uncheck();await page.getByRole('button',{name:'Lưu voucher',exact:true}).click();await expect(row()).not.toContainText('75.000');expect(s.writes[2].body).toMatchObject({max_discount_vnd:null,expected_version:2});
});
test('readback finds the original create beyond the first100 records without another write',async({page})=>{
 const s=await model(page);s.lost=true;await fillCreate(page);await expect(page.getByRole('button',{name:'Tạo voucher',exact:true})).toBeDisabled();const created=s.items.find(v=>v.code==='NEW-UNIQUE');s.items=Array.from({length:101},(_,n)=>({...s.items[1],id:id(100+n),code:'OTHER-'+n})).concat([created]);await page.getByRole('button',{name:'Đọc lại kết quả tạo voucher',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Đã tìm thấy mã voucher'})).toBeVisible();expect(s.readPaths.some(q=>q.includes('page=2')&&q.includes('size=100'))).toBe(true);expect(s.writes).toHaveLength(1);
});
test('a failed read keeps create frozen; an absent code permits only an explicit retry of the exact original body',async({page})=>{
 const s=await model(page);s.lost=true;s.commitLost=false;await fillCreate(page);await expect(page.getByRole('button',{name:'Tạo voucher',exact:true})).toBeDisabled();s.failReads=true;await page.getByRole('button',{name:'Đọc lại kết quả tạo voucher',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Chưa đọc được voucher');await expect(page.getByRole('button',{name:'Đóng form tạo',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Gửi lại đúng dữ liệu và mã ban đầu',exact:true})).toHaveCount(0);s.failReads=false;await page.getByRole('button',{name:'Đọc lại kết quả tạo voucher',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Chưa tìm thấy mã voucher'})).toBeVisible();await expect(page.getByRole('textbox',{name:'Mã voucher',exact:true})).toBeDisabled();s.lost=false;await page.getByRole('button',{name:'Gửi lại đúng dữ liệu và mã ban đầu',exact:true}).click();await expect(page.getByRole('heading',{name:'Tạo ưu đãi',exact:true})).toHaveCount(0);expect(s.writes).toHaveLength(2);expect(s.writes[1].body).toEqual(s.writes[0].body);
});
test('unsaved voucher draft stays inside its modal until a deliberate discard decision',async({page})=>{
 const s=await model(page);await page.locator('tr').filter({hasText:'STORE-FIRST'}).getByRole('button',{name:'Sửa voucher',exact:true}).click();const editor=page.getByRole('dialog',{name:'Sửa voucher',exact:true});await editor.getByRole('spinbutton',{name:'Mức giảm',exact:true}).fill('17000');await page.keyboard.press('Escape');const decision=page.getByRole('dialog',{name:'Bỏ thay đổi voucher?',exact:true});await decision.getByRole('button',{name:'Quay lại',exact:true}).click();await expect(editor.getByRole('spinbutton',{name:'Mức giảm',exact:true})).toHaveValue('17000');await page.keyboard.press('Escape');await page.getByRole('dialog',{name:'Bỏ thay đổi voucher?',exact:true}).getByRole('button',{name:'Bỏ bản nháp',exact:true}).click();await expect(editor).toHaveCount(0);expect(s.writes).toEqual([]);
});

test('Escape in the same instant as an edit still asks before discarding the voucher draft',async({page})=>{
 await model(page);await page.locator('tr').filter({hasText:'STORE-FIRST'}).getByRole('button',{name:'Sửa voucher',exact:true}).click();
 const editor=page.getByRole('dialog',{name:'Sửa voucher',exact:true}),amount=editor.getByRole('spinbutton',{name:'Mức giảm',exact:true});
 await amount.evaluate(el=>{
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,'17000');
  el.dispatchEvent(new Event('input',{bubbles:true}));
  el.closest('dialog')!.dispatchEvent(new Event('cancel',{cancelable:true}));
 });
 await page.getByRole('dialog',{name:'Bỏ thay đổi voucher?',exact:true}).getByRole('button',{name:'Quay lại',exact:true}).click({timeout:5000});
 await expect(amount).toHaveValue('17000');
});

for(const scope of ['STORE','PLATFORM'] as const) test('D-177 D-178 D-375 D-376 voucher draft and validation '+scope,async({page})=>{
 const state=await model(page,scope);
 await page.getByRole('button',{name:'Tạo voucher mới'}).click();
 const dialog=page.getByRole('dialog',{name:'Tạo voucher mới'});
 await dialog.getByLabel('Mã voucher',{exact:true}).fill('MAY20');
 const type=dialog.getByLabel('Loại giảm'),amount=dialog.getByLabel('Mức giảm',{exact:true});
 await amount.fill('44000');
 await type.selectOption('PERCENT');await amount.fill('17');
 await type.selectOption('FIXED');await expect(amount).toHaveValue('44000');
 await type.selectOption('PERCENT');await expect(amount).toHaveValue('17');
 const cap=dialog.getByLabel('Giảm tối đa (VND)',{exact:true}),submit=dialog.getByRole('button',{name:'Tạo voucher',exact:true});
 await cap.fill('');await expect(cap).toHaveValue('');await expect(submit).toBeDisabled();
 await expect(dialog.getByRole('alert')).toContainText('lớn hơn 0');
 await cap.fill('0');await expect(submit).toBeDisabled();
 await cap.fill('15000');await expect(submit).toBeEnabled();
 await expect(dialog.getByText(/tất cả đơn dùng mã/)).toBeVisible();
 const end=dialog.getByLabel('Kết thúc'),future=await end.inputValue();
 await end.fill(await dialog.getByLabel('Bắt đầu').inputValue());
 await expect(submit).toBeDisabled();await expect(dialog.getByRole('alert')).toContainText('sau giờ bắt đầu');
 await end.fill(future);expect(state.writes).toHaveLength(0);
 await submit.click();await expect.poll(()=>state.writes.length).toBe(1);
 expect(state.writes[0].body).toMatchObject({discount_value:17,max_discount_vnd:15000});
});
test('D-176 D-238 D-239 D-240 D-336 D-344 filter before pagination, refresh inline, confirm stopping and undo',async({page})=>{
 const state=await model(page);
 const active={...state.items[0],usage_summary:{voucher_id:id(3),redeemed_count:1,reserved_count:0,remaining_count:0}};
 state.items=[...Array.from({length:101},(_,n)=>({...active,id:id(100+n),code:'FUTURE'+n,starts_at:'2029-01-01T00:00:00Z'})),active];
 await page.route('**/store/vouchers/*/usage',r=>r.fulfill({json:{voucher_id:id(3),redeemed_count:0,reserved_count:0,remaining_count:1}}));
 await page.reload();await page.getByRole('button',{name:/Đang diễn ra/}).click();
 const row=page.locator('tbody tr').filter({hasText:active.code});
 await expect(row).toBeVisible();await expect(page.locator('tbody tr')).toHaveCount(1);
 await row.getByText('Làm mới lượt dùng').click();await expect(row).toContainText('Còn 1 lượt');await expect(row).not.toContainText('Còn 0 lượt');
 await row.getByText('Dừng voucher').click();await page.getByRole('button',{name:'Quay lại',exact:true}).click();
 expect(state.writes).toHaveLength(0);
 await row.getByText('Dừng voucher').click();await page.getByRole('button',{name:'Xác nhận dừng'}).click();
 await expect(row).toHaveCount(0);await page.getByRole('button',{name:'Bật lại STORE-FIRST'}).click();
 await expect(row).toBeVisible();expect(state.writes.map(w=>w.body.status)).toEqual(['STOPPED','ACTIVE']);
 state.items=[];await page.reload();await expect(page.getByText('Chưa có voucher.')).toBeVisible();await expect(page.locator('table')).toHaveCount(0);
});

for(const scope of ['STORE','PLATFORM'] as const) test('D-419 conflict preserves new discount when only extending voucher '+scope,async({page})=>{
  const s=await model(page,scope,true);
  await page.locator('tr').filter({hasText:'STORE-FIRST'}).getByRole('button',{name:'Sửa voucher',exact:true}).click();
  const modal=page.getByRole('dialog',{name:'Sửa voucher',exact:true});
  await modal.locator('input[type=datetime-local]').last().fill('2030-01-02T08:05');
  s.hold=true;
  await modal.getByRole('button',{name:'Lưu voucher'}).click();
  await expect.poll(()=>!!s.pending).toBe(true);
  Object.assign(s.items[0],{version:1,discount_value:10,max_discount_vnd:10000});
  s.hold=false;
  await s.pending!.fulfill({status:409,json:{code:'VERSION_CONFLICT',message:'Voucher đã thay đổi'}});
  await modal.getByText('Đọc lại voucher trước khi sửa tiếp').click();
  await modal.getByRole('button',{name:'Lưu voucher'}).click();
  await expect.poll(()=>s.writes.length).toBe(2);
  expect(s.writes[1].body).toMatchObject({expected_version:1,discount_value:10,max_discount_vnd:10000,ends_at:'2030-01-02T01:05:00.000Z'});
});

for (const scope of ['STORE', 'PLATFORM'] as const) {
  test('desktop voucher status stays clear of actions at 1024px ' + scope, async ({page}) => {
    await page.setViewportSize({width: 1024, height: 768});
    await model(page, scope);
    const table = page.locator('.voucher-list-table');
    const row = table.locator('tbody tr').first();
    const refresh = row.getByRole('button', {name: 'Làm mới lượt dùng'});
    await expect(refresh).toBeVisible();
    expect((await refresh.boundingBox())!.height).toBe(32);
    await expect(refresh).toHaveCSS('border-top-width', '1px');
    expect(await table.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const status = await row.locator('.market-badge').boundingBox();
    const actions = await row.locator('td:last-child').boundingBox();
    expect(status!.x + status!.width).toBeLessThanOrEqual(actions!.x + 1);
  });
}
