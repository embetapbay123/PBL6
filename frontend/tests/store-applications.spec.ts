import { test, expect, Page } from '@playwright/test';

const application = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  proposed_name: 'API Store', contact: 'seller@example.test', status: 'PENDING', version: 0,
};


async function signInAs(page: Page, role: 'CUSTOMER' | 'ADMIN') {
  await page.route('**/api/v1/**', route => route.fulfill({status:404,json:{code:'NOT_FOUND',message:'Unconfigured fixture',details:[]}}));
  await page.route('**/api/v1/auth/login', route => route.fulfill({ json: {
    access_token: 'test-access-token', refresh_token: 'test-refresh-token', token_type: 'Bearer', expires_in: 900,
    context: { user_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', roles: [role], role_permissions: role === 'ADMIN' ? ['platform.admin'] : [], token_version: 0 },
  } }));
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(`${role.toLowerCase()}@example.test`);
  await page.locator('input[type="password"]').fill('test-password');
  const loginResponse = page.waitForResponse(response => response.url().endsWith('/api/v1/auth/login'));
  await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  expect((await loginResponse).status()).toBe(200);
  await expect(page.getByRole('heading',{name:'Đã đăng nhập',exact:true})).toBeVisible();
}

test('customer submission and history use the API and display the server response', async ({ page }) => {
  await signInAs(page, 'CUSTOMER');
  const submitted: unknown[] = [];
  let saved:typeof application|undefined;
  await page.route('**/api/v1/me/store-applications*', async route => {
    if (route.request().method() === 'POST') {
      submitted.push(route.request().postDataJSON());
      saved={ ...application, id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' };
      await route.fulfill({ json: saved, status: 201 });
    } else {
      // A pending application disables a second submission. Start as a new applicant,
      // then expose the actual created row in the history readback.
      await route.fulfill({ json: { items: saved?[saved]:[], total: saved?1:0, page: 1, size: 10 } });
    }
  });
  await page.getByRole('link',{name:'Bán hàng cùng PBL6',exact:true}).first().click();
  const inputs = page.locator('.store-app-form input');
  await inputs.nth(0).fill('API Store');
  await inputs.nth(1).fill('seller@example.test');
  await page.locator('.store-app-form button').click();
  await expect(page.locator('.store-app-notice')).toContainText('API Store');
  await expect.poll(() => submitted.length).toBe(1);
  expect(submitted[0]).toEqual({ proposed_name: 'API Store', contact: 'seller@example.test' });
  await expect(page.locator('.store-app-row')).toContainText('API Store');
  expect(await page.evaluate(() => localStorage.getItem('pbl6_mock_store_applications'))).toBeNull();
});

test('API 409 is shown and never falls back to browser storage', async ({ page }) => {
  await signInAs(page, 'CUSTOMER');
  await page.route('**/api/v1/me/store-applications*', async route => {
    if (route.request().method() === 'POST') {
      await route.fulfill({ status: 409, json: { code: 'DUPLICATE_APPLICATION', message: 'An application is already pending', details: [], correlation_id: 'store-409' } });
    } else {
      await route.fulfill({ json: { items: [], total: 0, page: 1, size: 10 } });
    }
  });
  await page.getByRole('link',{name:'Bán hàng cùng PBL6',exact:true}).first().click();
  const inputs = page.locator('.store-app-form input');
  await inputs.nth(0).fill('API Store');
  await inputs.nth(1).fill('seller@example.test');
  await page.locator('.store-app-form button').click();
  await expect(page.getByRole('alert')).toContainText('An application is already pending');
  await expect(page.getByRole('alert')).toContainText('store-409');
  expect(await page.evaluate(() => localStorage.getItem('pbl6_mock_store_applications'))).toBeNull();
});

test('Admin review uses API operations and reports the server decision', async ({ page }) => {
  await signInAs(page, 'ADMIN');
  const requests: Array<{ method: string; path: string; body?: unknown }> = [];
  await page.route(url => new URL(url).pathname.startsWith('/api/v1/admin/store-applications'), async route => {
    const request = route.request();
    requests.push({ method: request.method(), path: new URL(request.url()).pathname,
      ...(request.method() === 'PATCH' ? { body: request.postDataJSON() } : {}) });
    if (request.method() === 'PATCH') {
      await route.fulfill({ json: { ...application, status: 'APPROVED', version: 1 } });
    } else {
      await route.fulfill({ json: { items: [application], total: 1, page: 1, size: 10 } });
    }
  });
  await page.getByRole('link',{name:'Quản trị hệ thống',exact:true}).click();
  await page.getByRole('link',{name:/[Hh]ồ sơ mở Shop/}).first().click();
  await page.getByRole('button',{name:/^Duyệt hồ sơ /}).first().click();
  await page.getByRole('button',{name:'Duyệt hồ sơ',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Đã duyệt hồ sơ'})).toContainText('API Store');
  expect(requests.some(request => request.method === 'GET')).toBe(true);
  expect(requests).toContainEqual({
    method: 'PATCH', path: `/api/v1/admin/store-applications/${application.id}`,
    body: { status: 'APPROVED', expected_version: 0 },
  });
  expect(await page.evaluate(() => localStorage.getItem('pbl6_mock_store_applications'))).toBeNull();
});

test.describe('browser storage', () => {
  test.use({ baseURL: 'http://127.0.0.1:38575' });

test('explicit fixture mode writes a clearly labeled browser fixture', async ({ page }) => {
  await signInAs(page, 'CUSTOMER');
  await page.evaluate(() => localStorage.setItem('pbl6_mock_store_applications','[]'));
  let apiWrites = 0;
  await page.route('**/api/v1/me/store-applications*', route => { apiWrites += 1; return route.continue(); });
  await page.getByRole('link',{name:'Bán hàng cùng PBL6',exact:true}).first().click();
  const inputs = page.locator('.store-app-form input');
  await inputs.nth(0).fill('Fixture Store');
  await inputs.nth(1).fill('fixture@example.test');
  await page.locator('.store-app-form button').click();
  await expect(page.locator('.store-app-notice')).toContainText('fixture');
  expect(await page.evaluate(() => localStorage.getItem('pbl6_mock_store_applications'))).toContain('Fixture Store');
  expect(apiWrites).toBe(0);
});

test('fixture approval is not reported as a persisted Store creation', async ({ page }) => {
  await signInAs(page, 'ADMIN');
  let reviewCalls = 0;
  await page.route(url => new URL(url).pathname.startsWith('/api/v1/admin/store-applications'), route => { reviewCalls += 1; return route.continue(); });
  await page.getByRole('link',{name:'Quản trị hệ thống',exact:true}).click();
  await page.getByRole('link',{name:/[Hh]ồ sơ mở Shop/}).first().click();
  await page.getByRole('button',{name:/^Duyệt hồ sơ /}).first().click();
  await page.getByRole('button',{name:'Duyệt hồ sơ',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'fixture'})).toContainText('No real Store or membership was created');
  expect(await page.evaluate(() => localStorage.getItem('pbl6_mock_store_applications'))).not.toBeNull();
  expect(reviewCalls).toBe(0);
});

});
