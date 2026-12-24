import {test, expect, type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
const fixtures = JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json', import.meta.url), 'utf8'));
const id = (n: number) => '68000000-0000-4000-8000-' + String(n).padStart(12, '0');
async function model(page: Page, lostAck = false) {
  const row = {variant_id: id(1), product_id: id(2), product_title: 'Áo thứ 300', sku: 'OPAQUE-299-11', variant_values: {color: 'Đen', size: 'XL'}, quantity: 10, reserved_quantity: 3, available_quantity: 7, version: 0};
  const state = {row, movements: [] as any[], posts: [] as any[], catalogReads: 0, movementReads: 0, movementUrls: [] as string[], applied: false};
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname.replace('/api/v1', '');
    if (path === '/auth/login' || path === '/auth/refresh') return route.fulfill({json: {...fixtures.login.response, access_token: 'inventory-fixture', context: {user_id: id(3), roles: ['CUSTOMER','SELLER'], role_permissions: [], token_version: 0, store_membership: {store_id: id(4), role: 'SELLER', status: 'ACTIVE', permissions: ['inventory.store.read_adjust']}}}, headers: {'set-cookie': 'pbl6_csrf=fixture; Path=/; SameSite=Strict'}});
    if (path === '/store/products') {state.catalogReads++; return route.fulfill({status: 403, json: {code: 'FORBIDDEN', message: 'No product permission'}});}
    if (path === '/store/inventory') return route.fulfill({json: {items: [row], page: 1, size: 20, total: 1}});
    if (path === '/store/inventory/movements') {state.movementReads++; state.movementUrls.push(request.url()); const page = Number(new URL(request.url()).searchParams.get('page') ?? 1); return route.fulfill({json: {items: state.movements.slice((page - 1) * 10, page * 10), page, size: 10, total: state.movements.length}});}
    if (path === '/store/inventory/adjustments') {
      const body = request.postDataJSON(); state.posts.push(body);
      if (!state.applied) {
        state.applied = true; const before = row.quantity; row.quantity += body.delta_quantity; row.available_quantity = row.quantity - row.reserved_quantity; row.version++;
        state.movements.unshift({...row, id: id(5), operation_id: body.operation_id, actor_user_id: id(3), delta_quantity: body.delta_quantity, delta_reserved: 0, reason: body.reason, quantity_before: before, quantity_after: row.quantity, reserved_before: 3, reserved_after: 3, inventory_version: row.version, occurred_at: new Date().toISOString()});
        if (lostAck) return route.fulfill({status: 503, json: {code: 'UNKNOWN', message: 'Chưa xác định kết quả'}});
      }
      return route.fulfill({status: 201, json: row});
    }
    return route.fulfill({status: 404, json: {code: 'NOT_FOUND', message: 'Fixture not configured'}});
  });
  await page.goto('/login'); await page.getByLabel('Email', {exact: true}).fill('employee@example.test'); await page.getByLabel('Mật khẩu', {exact: true}).fill('Fixture-password-123'); await page.getByRole('button', {name: 'Đăng nhập', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Đã đăng nhập', exact: true})).toBeVisible();
  await page.goto('/seller/inventory'); await expect(page.getByRole('button', {name: 'Điều chỉnh', exact: true})).toBeEnabled();
  return state;
}
test('inventory-only employee identifies the item, previews a reduction and immediately sees its history', async ({page}, info) => {
  const s = await model(page); await expect(page.locator('.inv-group')).toContainText('Áo thứ 300'); await expect(page.locator('.inv-variant-row')).toContainText('Đen / XL'); await expect(page.locator('.inv-variant-row')).toContainText('SKU: OPAQUE-299-11'); expect(s.catalogReads).toBe(0);
  const inventoryUrl = page.url();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button', {name: 'Điều chỉnh', exact: true}).click(); const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Loại điều chỉnh').selectOption('REMOVE'); await dialog.getByLabel('Số lượng', {exact: true}).fill('8'); await expect(dialog.getByRole('button', {name:/^Lưu điều chỉnh/})).toBeDisabled();
  await expect(dialog.getByLabel('Số lượng', {exact: true})).toHaveAccessibleDescription(/thấp hơn 3 đang giữ/);
  await dialog.getByLabel('Số lượng', {exact: true}).fill('2'); await dialog.getByLabel('Lý do', {exact: true}).fill('Hàng hỏng đã kiểm tra'); await expect(dialog).toContainText('Tồn khả dụng 7 → 5 · Đang giữ 3');
  await dialog.screenshot({path:info.outputPath('adjustment-mobile.png')});
  const reads = s.movementReads; await dialog.getByRole('button', {name:/^Lưu điều chỉnh/}).click(); await expect(dialog).toHaveCount(0); await expect(page.locator('main')).toContainText('Hàng hỏng đã kiểm tra'); await expect.poll(() => s.movementReads).toBeGreaterThan(reads); expect(s.posts).toHaveLength(1); expect(s.posts[0]).toMatchObject({delta_quantity: -2, expected_version: 0});
  await expect(page).toHaveURL(inventoryUrl);
});
test('desktop stock actions fit the row and search aligns across desktop breakpoints',async({page})=>{
  await model(page);
  const row = page.locator('.inv-variant-row').first();
  await expect(row).toBeVisible();
  for (const [width,height] of [[1024,768],[1200,800],[1201,800],[1280,720],[1440,900]]) {
    await page.setViewportSize({width,height});
    const bar = page.locator('.inventory-filter-bar');
    const field = (await bar.getByRole('searchbox').boundingBox())!;
    const submit = (await bar.getByRole('button',{name:'Tìm',exact:true}).boundingBox())!;
    expect([field.y,field.height]).toEqual([submit.y,submit.height]);
    const sku = row.locator('.inv-sku');
    await expect(sku).toContainText('OPAQUE-299-11');
    expect(await sku.evaluate(el=>el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight))).toBeLessThan(1.1);
    const actions = await row.locator('.inventory-row-actions > *').evaluateAll(els=>
      els.map(e=>{const {x,y,right,height}=e.getBoundingClientRect();return {x,y,right,height};}));
    expect(actions).toHaveLength(3);
    for (const [index,action] of actions.entries()) {
      expect(action.height).toBe(32);
      expect(action.y).toBe(actions[0].y);
      if (index) expect(action.x - actions[index-1].right).toBeCloseTo(8);
    }
    expect(await page.locator('.inv-table').evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('unknown adjustment outcome freezes input and retries the exact same operation without double stock', async ({page}) => {
  const s = await model(page, true); await page.getByRole('button', {name: 'Điều chỉnh', exact: true}).click(); const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Số lượng', {exact: true}).fill('4'); await dialog.getByLabel('Lý do', {exact: true}).fill('Nhập bổ sung'); await dialog.getByRole('button', {name:/^Lưu điều chỉnh/}).click();
  await expect(dialog.getByLabel('Loại điều chỉnh')).toBeDisabled(); await expect(dialog.getByLabel('Số lượng', {exact: true})).toBeDisabled(); await expect(dialog.getByRole('button', {name: 'Đóng', exact: true})).toBeDisabled();
  await dialog.getByRole('button', {name: 'Thử lại điều chỉnh', exact: true}).click(); await expect(dialog).toHaveCount(0); expect(s.posts).toHaveLength(2); expect(s.posts[0]).toEqual(s.posts[1]); expect(s.row.quantity).toBe(14);
});

test('adjusting from an older history page returns to the newest movement and preserves the inventory filter', async ({page}) => {
  const s = await model(page);
  for (let n = 0; n < 11; n++) s.movements.push({...s.row, id: id(100 + n), reason: 'Bút toán cũ ' + n, delta_quantity: 0, delta_reserved: 0, occurred_at: '2026-10-30T00:00:00Z'});
  await page.goto('/seller/inventory?variant_id=' + id(1) + '&history_page=2');
  await expect(page.locator('#stock-history')).toContainText('Bút toán cũ 10');
  await expect(page.locator('#stock-history')).not.toContainText('Bút toán cũ 0');
  await page.getByRole('button', {name: 'Điều chỉnh', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Lý do', {exact: true}).fill('Nhập mới từ trang lịch sử cũ');
  await dialog.getByRole('button', {name:/^Lưu điều chỉnh/}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp('variant_id=' + id(1) + '&history_page=1'));
  await expect(page.locator('#stock-history')).toContainText('Nhập mới từ trang lịch sử cũ');
  expect(s.posts).toHaveLength(1);
});

test('history date filter sends a bounded Vietnam period and can be cleared',async({page})=>{
 const s=await model(page);const history=page.getByRole('link',{name:'Xem biến động',exact:true});await expect(history).toBeVisible();await history.click();const form=page.locator('.stock-period-filter');await form.getByLabel('Từ ngày',{exact:true}).fill('2026-11-01');await form.getByLabel('Đến hết ngày',{exact:true}).fill('2026-11-02');await form.getByRole('button',{name:'Lọc lịch sử',exact:true}).click();await expect.poll(()=>s.movementUrls.some(value=>new URL(value).searchParams.get('from')==='2026-10-31T17:00:00.000Z'&&new URL(value).searchParams.get('to')==='2026-11-02T17:00:00.000Z')).toBe(true);await form.getByRole('button',{name:'Bỏ lọc ngày'}).click();await expect(page).not.toHaveURL(/stock_from=/);
});

test('D-175 D-230 D-231 D-235 D-321 D-323 filtered counts, inactive SKU and quantity when changing adjustment type',async({page})=>{
 const s=await model(page);
 const active={...s.row,variant_status:'ACTIVE',product_status:'ACTIVE',moderation_status:'VISIBLE'};
 const stopped={...active,variant_id:id(12),available_quantity:31,quantity:31,reserved_quantity:0,variant_status:'STOPPED'};
 const draft={...active,variant_id:id(13),product_id:id(14),product_status:'DRAFT'};
 await page.route('**/api/v1/store/inventory?**',route=>route.fulfill({json:{items:[active,stopped,draft],page:1,size:20,total:3,low_count:3,out_count:0,in_stock_count:3}}));
 await page.goto('/seller/inventory?q=OPAQUE');
 const group=page.locator('.inv-group').first();
 await expect(group).toContainText('Trong kết quả trên trang');
 await expect(group).toContainText(/Tồn khả dụng 38\s*Đang mở bán 7/);
 await expect(group).toContainText('Dừng bán');
 await expect(page.getByText(/Sắp hết .*1–4.*3/)).toHaveCount(1);
 await expect(page.locator('.inv-group').last()).toContainText('Bản nháp');
 await expect(page.locator('.inv-group').last().getByText('Xem trên gian hàng')).toHaveCount(0);
 await group.getByRole('button',{name:'Điều chỉnh',exact:true}).first().click();
 const dialog=page.getByRole('dialog');
 await dialog.getByLabel('Số lượng',{exact:true}).fill('4');
 await dialog.getByLabel('Loại điều chỉnh').selectOption('REMOVE');
 await expect(dialog.getByLabel('Số lượng',{exact:true})).toHaveValue('4');
 await expect(dialog).toContainText('Tồn khả dụng 7 → 3');
});
test('D-236 D-237 D-342 paging respects the stats view, period totals and focused SKU',async({page})=>{
 const s=await model(page);
 await page.route('**/api/v1/store/inventory/movements?**',route=>{
   const p=Number(new URL(route.request().url()).searchParams.get('page'));
   const items=Array.from({length:p===1?10:1},(_,i)=>({...s.row,id:id(100+p*10+i),delta_quantity:2,delta_reserved:0,occurred_at:'2026-10-30T00:00:00Z'}));
   return route.fulfill({json:{items,total:11,size:10,page:p,total_in:22,total_out:0,variant_count:1}});
 });
 await page.goto('/seller/inventory?view=stats&variant_id='+s.row.variant_id);
 const stats=page.locator('#inventory-stats');
 await expect(stats.getByRole('link',{name:'Xem tồn hiện tại'}).first()).toBeVisible();
 await expect(stats.locator('.is-in')).toContainText('+22');
 await stats.getByRole('button',{name:'Trang sau'}).click();
 await expect(page).toHaveURL(u=>u.searchParams.get('view')==='stats'&&u.searchParams.get('history_page')==='2');
 await expect(stats.getByRole('button',{name:'Trang 2',exact:true})).toHaveAttribute('aria-current','page');
 await expect(stats.locator('.is-in')).toContainText('+22');
});

test('desktop stock history keeps a laptop SKU together', async ({page}) => {
  const s = await model(page);
  const sku = 'AN-CANVAS-LAPTOP-15-Q619';
  s.movements.push({...s.row, id: id(150), sku, product_title: 'Ba lô canvas đi học ngăn đựng laptop 15 inch Q619',
    order_id: id(151), reason: 'RESERVE', delta_quantity: 0, delta_reserved: 2, occurred_at: '2026-10-30T00:00:00Z'});
  await page.goto('/seller/inventory?view=history');
  const code = page.locator('.stock-history-table .stock-sku').first();
  await expect(code).toHaveText('SKU: ' + sku);
  await expect(page.locator('.stock-history-table tbody tr').first().locator('td:last-child')).toHaveText('Giữ hàng');
  for (const font of ['Consolas', 'Courier New']) for (const [width, height] of [[1024,768], [1280,720], [1440,900]]) {
    // Courier New is as wide as the monospace fonts on macOS and Linux.
    await code.evaluate((el, family) => { el.style.fontFamily = `"${family}", monospace`; }, font);
    await page.setViewportSize({width,height});
    expect(await code.evaluate(el => el.offsetHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1 &&
      el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
});
