import {test,expect} from '@playwright/test';
test('catalog sort, filters and page survive reload and browser history',async({page})=>{
  const queries:URLSearchParams[]=[];
  await page.route('**/api/v1/**',route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith('/products')){queries.push(url.searchParams);return route.fulfill({json:{items:[],total:41,page:Number(url.searchParams.get('page')),size:20}});}
    return route.fulfill({json:{items:[],total:0,page:1,size:100}});
  });
  await page.goto('/?q=abc&page=2&sort=price_desc');await expect(page.getByLabel('Sắp xếp')).toHaveValue('price_desc');await expect(page.getByRole('button',{name:'Trang 2',exact:true})).toHaveAttribute('aria-current','page');await page.reload();await expect(page.getByLabel('Sắp xếp')).toHaveValue('price_desc');
  await page.getByLabel('Sắp xếp').selectOption('price_asc');await expect(page).toHaveURL(/sort=price_asc/);await expect(page.getByRole('button',{name:'Trang 1',exact:true})).toHaveAttribute('aria-current','page');await page.goBack();await expect(page.getByLabel('Sắp xếp')).toHaveValue('price_desc');await expect(page.getByRole('button',{name:'Trang 2',exact:true})).toHaveAttribute('aria-current','page');
  await page.goto('/?all=1&page=1.5');await expect(page.getByRole('button',{name:'Trang 1',exact:true})).toHaveAttribute('aria-current','page');expect(queries.at(-1)?.get('page')).toBe('1');
});

for (const [width,height] of [[1366,768],[1440,900]]) {
  test('D-173 price filters reveal both view controls and the clear button at '+width,async({page})=>{
    await page.setViewportSize({width,height});
    const categories=Array.from({length:18},(_,i)=>({
      id:'10000000-0000-4000-8000-'+String(i).padStart(12,'0'), name:'Ngành hàng '+i,
    }));
    await page.route('**/api/v1/**',route=>{
      const items=new URL(route.request().url()).pathname.endsWith('/categories')?categories:[];
      return route.fulfill({json:{items,total:items.length,page:1,size:100}});
    });
    await page.goto('/?category='+categories[1].id);
    await expect(page.getByRole('button',{name:'Ngành hàng 17'})).toBeVisible();
    const form=page.locator('.catalog-price-filter:visible');
    for(const name of ['min','max']){
      const input=form.locator('[name='+name+']');
      await input.fill('399000');
      await input.blur();
      await expect(input).toHaveValue('399.000');
      expect(await input.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    }
    await form.getByRole('button',{name:'Áp dụng'}).click();
    await expect(page).toHaveURL(/min=399000/);
    // A Playwright click can scroll an obscured control into view and hide the defect.
    for(const name of ['Xem dạng danh sách','Xem dạng lưới','Xóa bộ lọc']){
      const button=page.getByRole('button',{name,exact:true});
      await expect.poll(()=>button.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      })).toBe(true);
      await button.click();
    }
    await expect(page).not.toHaveURL(/min=/);
  });
}

test('desktop catalog aligns prices and keeps the price filter visible', async ({page}) => {
  const products = ['Ấm trà', 'Áo khoác màu xanh có mũ tháo rời'].map((title, i) => ({
    id: '10000000-0000-4000-8000-00000000000' + i, title, status: 'ACTIVE', images: [],
    variants: [], review_summary: {count: i, average: 4.5},
  }));
  const categories = Array.from({length: 4}, (_, i) => ({id: products[0].id.slice(0, -1) + i, name: 'Ngành ' + i}));
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    const items = path.endsWith('/products') ? products : path.endsWith('/categories') ? categories : [];
    return route.fulfill({json: {items, total: items.length, page: 1, size: 20}});
  });
  await page.goto('/?all=1');
  const grid = page.locator('.market-product-grid').first();
  const prices = grid.locator('.market-price');
  await expect(prices).toHaveCount(2);
  await expect(grid.locator('.star-rating')).toHaveCount(1);
  for (const [width, height] of [[1024,768],[1280,720],[1440,900]]) {
    await page.setViewportSize({width, height});
    const tops = await prices.evaluateAll(nodes => nodes.map(el => Math.round(el.getBoundingClientRect().top)));
    expect(tops[0]).toBe(tops[1]);
    const filters = page.locator('.catalog-filters:visible');
    expect(await filters.evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  }
});
