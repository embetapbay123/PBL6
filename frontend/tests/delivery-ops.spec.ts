import {test,expect,type Page,type Route} from '@playwright/test';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../../backend/delivery-service/public/index.html',import.meta.url),'utf8');
const url='http://localhost/delivery/ops';
const address={name:'Kho Huế',address:'12 Đường Thử',phone:'0900000000'};
function parcel(n:number,status='READY_FOR_PICKUP'){
  return {tracking_code:'DLV-'+String(n).padStart(8,'0'),client_reference:'order-'+n,version:1,
    destination:address,pickup:address,cod_amount:120000,collected_vnd:status==='DELIVERED'?120000:0,
    status,courier_name:status==='READY_FOR_PICKUP'?null:'Người giao',contents:'Áo '+n+' × 1',
    remitted_at:null as string|null,note:'',attempts:[] as {at:string;note:string}[]};
}
async function model(page:Page){
  const state={items:Array.from({length:41},(_,n)=>parcel(n+1)),reads:[] as number[],writes:[] as any[],
    hold:false,fail:false,lost:false,commit:false,conflict:false,held:undefined as Route|undefined,checks:0,results:new Map<string,ReturnType<typeof parcel>>(),errors:[] as string[]};
  state.items[40]=parcel(41,'DELIVERED');
  page.on('pageerror',e=>state.errors.push(e.message));
  await page.route(url+'**',async route=>{
    const request=route.request(),u=new URL(request.url()),path=u.pathname;
    if(path.endsWith('/ops'))return route.fulfill({body:html,contentType:'text/html'});
    if(path.includes('/operations/')){
      state.checks++;
      return route.fulfill({json:{parcel:state.results.get(path.split('/').at(-1)!)??null}});
    }
    if(path.endsWith('/actions')){
      const body=request.postDataJSON();state.writes.push(body);
      if(state.conflict)return route.fulfill({status:409,json:{message:'Phiên bản cũ'}});
      const item=state.items.find(it=>it.client_reference===path.split('/').at(-2))!;
      if(!state.lost||state.commit){
        item.version++;
        if(body.action==='REMIT_COD'){item.remitted_at=new Date().toISOString();item.note=body.note;}
        if(body.action==='PICK_UP')item.status='PICKED_UP';
        if(body.action==='DELIVER'){item.status='DELIVERED';item.collected_vnd=body.collected_vnd;}
        state.results.set(body.operation_id,{...item});
      }
      if(state.lost)return route.abort();
      return route.fulfill({json:item});
    }
    if(!path.endsWith('/parcels'))return route.fulfill({json:{}});
    const p=Number(u.searchParams.get('page'));state.reads.push(p);
    if(state.hold){state.held=route;return;}
    if(state.fail)return route.fulfill({status:503,json:{message:'Mất kết nối'}});
    const all=state.items.filter(i=>i.tracking_code.includes(u.searchParams.get('tracking')??''));
    const due=all.filter(i=>i.collected_vnd&&!i.remitted_at);
    const items=u.searchParams.has('cod')?due:all;
    return route.fulfill({json:{items:items.slice((p-1)*20,p*20),page:p,total:items.length,
      pending_count:due.length,pending_vnd:due.length*120000,active_count:all.filter(i=>i.status!=='DELIVERED').length}});
  });
  return state;
}

test('D-499 D-505 show declared weight, retain oversized evidence and block submission',async({page})=>{
  const state=await model(page);
  Object.assign(state.items[40],{weight:5000});
  await page.goto(url+'?tracking=DLV-00000041');
  await page.getByText('Xem thông tin #00000041').click();
  await expect(page.locator('.details')).toContainText('5.000 g');
  await page.getByText('Nộp COD',{exact:true}).click();
  const evidence='A'.repeat(300)+'B';
  await page.locator('#confirm-input').fill(evidence);
  await page.locator('#cod').check();
  await expect(page.locator('#confirm-input')).toHaveValue(evidence);
  await expect(page.locator('#confirm-error')).toContainText('1 ký tự');
  await expect(page.locator('#confirm-delivery')).toBeDisabled();
  await page.locator('#confirm-input').fill(evidence.slice(1));
  await page.locator('#confirm-delivery').click();
  await expect.poll(()=>state.writes.length).toBe(1);
  expect(state.writes[0].note.endsWith(evidence.slice(1))).toBe(true);
});
for(const assigned of [true,false])test('D-500 D-501 lost pickup step and keyboard return, assigned='+assigned,async({page})=>{
  const state=await model(page);state.lost=true;
  if(assigned)state.items[0].courier_name='An';
  await page.goto(url);
  const row=page.locator('[data-key="order-1"]');
  await row.getByRole('button',{name:'Lấy hàng'}).click();
  const check=row.getByText(/Kiểm tra kết quả/);
  await check.click();
  await expect(page.locator('#review-evidence')).toContainText(assigned?'Đã phân công An':'Chưa xác nhận phân công');
  await page.locator('#close-review').click();
  await expect(check).toBeFocused();
  expect(state.writes).toHaveLength(1);
});
test('D-267 D-268 D-269 D-318 D-226 COD across pages and lost receipt check',async({page})=>{
  const s=await model(page);s.lost=true;s.commit=true;
  await page.goto(url);
  await expect(page.locator('#pending-cod')).toContainText('120.000');
  await page.locator('#pending-cod').click();
  await expect(page.locator('tr[data-key]')).toHaveCount(1);
  await page.getByText('Nộp COD',{exact:true}).click();
  await expect(page.locator('#confirm-delivery')).toBeDisabled();
  await page.locator('#confirm-input').fill('PHIEU41 · Bình');await page.locator('#cod').check();
  await page.locator('#confirm-delivery').click();
  await expect(page.locator('#notice')).toContainText('Đã nộp 120.000');
  await expect(page.locator('#empty')).toHaveText('Không có khoản COD chờ nộp.');
  expect(s.writes).toHaveLength(1);expect(s.checks).toBe(1);
  await page.goto(url+'?tracking=DLV-00000041');
  await expect(page.locator('tr.is-match')).toHaveCount(1);
  await page.getByText('Xem thông tin #00000041').click();
  await expect(page.locator('.details')).toContainText('PHIEU41');
  await expect(page.locator('.details')).toContainText('Đã nộp');
  await page.locator('#clear-filter').click();await expect(page.locator('tr[data-key]')).toHaveCount(20);
  expect(s.errors).toEqual([]);
});
test('D-270 D-271 D-276 uncertain delivery blocks only its own row and requires confirmation before replay',async({page})=>{
  const s=await model(page);s.items[0]=parcel(1,'OUT_FOR_DELIVERY');s.lost=true;
  await page.goto(url);
  await page.getByRole('button',{name:'Đã giao',exact:true}).click();
  await page.locator('#cod').check();await page.locator('#confirm-delivery').click();
  const first=page.locator('[data-key="order-1"]'),second=page.locator('[data-key="order-2"]');
  await expect(first.locator('.row-result')).toContainText('Chưa thấy kết quả');
  await expect(first.getByText('Đã giao',{exact:true})).toBeDisabled();
  await expect(second.getByRole('button',{name:'Lấy hàng'})).toBeEnabled();
  await first.getByText(/Kiểm tra kết quả/).click();await page.locator('#close-review').click();expect(s.writes).toHaveLength(1);
  s.lost=false;
  await first.getByText(/Kiểm tra kết quả/).click();await page.locator('#resend').click();
  await expect(first).toContainText('Đã thu tiền');expect(s.writes).toHaveLength(2);expect(s.writes[1]).toEqual(s.writes[0]);
  s.conflict=true;
  await expect(async()=>{await second.getByRole('button',{name:'Lấy hàng'}).click();await expect(second.locator('.row-result')).toContainText('#00000002',{timeout:1000});}).toPass({timeout:4000});
  expect(s.errors).toEqual([]);
});
test('D-273 D-274 D-275 D-319 D-332 disclosure and focus survive live updates',async({page})=>{
  await page.clock.install();const s=await model(page);
  s.items[1]=parcel(2,'DELIVERY_ATTEMPT_FAILED');
  s.items[1].attempts=[{at:new Date().toISOString(),note:'Đóng cửa'}];
  await page.goto(url);
  await expect(page.locator('[data-key="order-1"]')).toContainText('Chưa phân công');
  const summary=page.getByText('Xem thông tin #00000002');
  await summary.click();await expect(page.locator('.details:visible')).toContainText('Đóng cửa');
  await page.getByText('Chuyển hoàn',{exact:true}).click();await page.locator('#close-confirm').click();
  s.items[1].status='RETURNING';await page.clock.fastForward(11000);
  await expect(page.locator('[data-key="order-2"]')).toContainText('Đã hoàn');
  await expect(page.locator('.details:visible')).toContainText('Đóng cửa');await expect(summary).toBeFocused();
  expect(s.errors).toEqual([]);
});
test('D-277 D-278 D-372 D-373 D-381 D-382 page commits only after the matching response',async({page})=>{
  const s=await model(page);await page.goto(url);await expect(page.locator('#next')).toBeEnabled();
  s.hold=true;await page.locator('#next').dblclick();await expect.poll(()=>s.held!=null).toBe(true);
  await expect(page.locator('#next')).toBeDisabled();await expect(page.locator('#previous')).toBeDisabled();
  expect(s.reads).toEqual([1,2]);s.hold=false;
  await s.held!.fulfill({status:503,json:{message:'Mất kết nối'}});
  await expect(page.locator('#page-message')).toContainText('Chưa tải được trang 2');
  await expect(page.locator('#page')).toHaveText('Trang 1');
  await page.locator('#retry-page').click();await expect(page.locator('#list-title')).toBeFocused();
  await expect(page.locator('#total')).toContainText('21–40');await expect(page.locator('[data-key="order-21"]')).toBeInViewport();
  await page.locator('#logout').click();await page.locator('#password').fill('fixture');await page.locator('#login-button').click();
  await expect(page.locator('#page')).toHaveText('Trang 1');
  s.fail=true;await page.locator('#refresh').click();await expect(page.locator('#error')).toBeVisible();
  await expect(page.getByRole('button',{name:'Làm mới'})).toHaveCount(1);
  s.items=[];s.fail=false;await page.locator('#refresh').click();
  await expect(page.locator('#empty')).toHaveText('Chưa có vận đơn');await expect(page.locator('table')).toBeHidden();
  expect(s.errors).toEqual([]);
});

async function holdPoll(page:Page){
  await page.clock.install();
  const state=await model(page);
  await page.goto(url);
  await expect(page.locator('#next')).toBeEnabled();
  state.hold=true;
  await page.clock.fastForward(10500);
  await expect.poll(()=>state.held!==undefined).toBe(true);
  state.hold=false;
  return {state,poll:state.held!};
}

for(const loginAgain of [false,true]){
  test('D-389 stale poll cannot restore parcels after logout, new login '+loginAgain,async({page})=>{
    const {state,poll}=await holdPoll(page);
    await page.locator('#logout').click();
    await expect(page.locator('#login')).toBeVisible();
    const old={...state.items[0],contents:'private old session'};
    if(loginAgain){
      state.items=[parcel(55)];
      await page.locator('#password').fill('fixture');
      await page.locator('#login-button').click();
      await expect(page.locator('[data-key="order-55"]')).toBeVisible();
    }
    await page.evaluate(()=>{
      new MutationObserver(()=>{if(document.querySelector('[data-key="order-1"]'))document.body.dataset.leak='yes';})
        .observe(document.body,{childList:true,subtree:true});
    });
    await poll.fulfill({json:{page:1,total:1,items:[old]}});
    await page.clock.runFor(300);
    await expect(page.locator('body')).not.toHaveAttribute('data-leak','yes');
    await expect(page.locator('tr[data-key]')).toHaveCount(loginAgain?1:0);
    if(loginAgain)await expect(page.locator('[data-key="order-55"]')).toBeVisible();
    else await expect(page.locator('#login')).toBeVisible();
    expect(state.errors).toEqual([]);
  });
}

for(const action of ['search','page','cod']){
  test('D-390 one '+action+' command wins over a delayed poll',async({page})=>{
    const {state,poll}=await holdPoll(page);
    if(action==='search'){
      await page.locator('#tracking').fill('00000009');
      await page.locator('#tracking').press('Enter');
    }else await page.locator(action==='page'?'#next':'#pending-cod').click();
    const expected=page.locator('[data-key="order-'+(action==='page'?21:action==='cod'?41:9)+'"]');
    await expect(expected).toBeVisible();
    await poll.fulfill(action==='search'?{status:503,json:{message:'old failure'}}:
      action==='cod'?{status:401,json:{}}:{json:{items:state.items.slice(0,20),total:41,page:1}});
    await page.clock.runFor(300);
    await expect(expected).toBeVisible();
    await expect(page.locator('#error')).toBeHidden();
    expect(state.reads).toEqual([1,1,action==='page'?2:1]);
    expect(state.errors).toEqual([]);
  });
}

test('D-261 D-262 D-263 D-264 D-265 D-266 parcel identity, failure, return and COD need explicit evidence',async({page})=>{
  const s=await model(page);
  for (const n of [1,2]) s.items[n-1]=parcel(n,'OUT_FOR_DELIVERY');
  for(const [i,status] of ['RETURNING','CANCELLED','RETURNED','DELIVERED'].entries()){
    s.items[i+2]={...parcel(i+3,status),pickup:{...address,name:'Kho trả hàng'},destination:{...address,name:'Người nhận cũ'}};
  }
  await page.goto(url);
  const row=(n:number)=>page.locator('[data-key="order-'+n+'"]');
  const dialog=page.locator('#confirm'),submit=page.locator('#confirm-delivery');
  for(const n of [1,2]){
    await row(n).getByText('Đã giao',{exact:true}).click();
    await expect(dialog).toContainText('DLV-0000000'+n);
    await expect(dialog).toContainText('120.000');
    await expect(submit).toBeDisabled();
    await page.locator('#close-confirm').click();
  }
  for(const n of [3,4,5])await expect(row(n)).toContainText('Không thu COD');
  await row(3).getByText('Đã hoàn',{exact:true}).click();
  await expect(dialog).toContainText('Kho trả hàng');
  await expect(dialog).not.toContainText('Người nhận cũ');
  await expect(submit).toBeDisabled();
  await page.locator('#close-confirm').click();
  await row(6).getByText('Nộp COD',{exact:true}).click();
  await expect(page.locator('#confirm-input')).toHaveValue('');
  await page.locator('#cod').check();
  await expect(submit).toBeDisabled();
  await page.locator('#close-confirm').click();
  await row(1).getByText('Giao hụt',{exact:true}).dblclick();
  await expect(submit).toBeDisabled();
  expect(s.writes).toEqual([]);
  await dialog.getByLabel('Lý do khác').check();
  await page.locator('#confirm-input').fill('Kho đã đóng cửa');
  await submit.evaluate((button:HTMLButtonElement)=>{button.click();button.click();});
  await expect(page.locator('#confirm')).toBeHidden();
  expect(s.writes).toHaveLength(1);
  expect(s.writes[0]).toMatchObject({action:'FAIL',note:'Kho đã đóng cửa'});
});

test('D-444 D-442 punctuation cannot serve as COD evidence and search keeps pending filter',async({page})=>{
  const s=await model(page);
  await page.goto(url);
  await page.locator('#pending-cod').click();
  await page.locator('#tracking').fill('00000041');
  await page.locator('#tracking').press('Enter');
  await expect(page).toHaveURL(/tracking=00000041/);
  await page.reload();
  await expect(page.locator('#pending-cod')).toHaveAttribute('aria-pressed','true');
  await page.locator('[data-action="REMIT_COD"]').click();
  await page.locator('#cod').check();
  await page.locator('#confirm-input').fill('.');
  await expect(page.locator('#confirm-delivery')).toBeDisabled();
  await expect(page.locator('#confirm-error')).toBeVisible();
  expect(s.writes).toHaveLength(0);
});
test('D-472 insertion during poll leaves pickup under the same pointer',async({page})=>{
  await page.clock.install();
  const s=await model(page);
  await page.goto(url);
  const first=page.locator('[data-key="order-1"] [data-action="PICK_UP"]');
  await first.hover();
  const rect=await first.boundingBox();
  s.items.unshift(parcel(50));
  await page.clock.fastForward(11000);
  await expect.poll(()=>s.reads.length).toBeGreaterThan(1);
  await page.mouse.click(rect!.x+rect!.width/2,rect!.y+rect!.height/2);
  await expect.poll(()=>s.writes.length).toBe(2);
  expect(s.items[0].version).toBe(1);
  expect(s.items[1].status).toBe('PICKED_UP');
});
