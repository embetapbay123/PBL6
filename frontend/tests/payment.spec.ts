import { test, expect, Page } from '@playwright/test';
import {readFileSync} from 'node:fs';
const fixtures=JSON.parse(readFileSync(new URL('../src/api/fixtures.generated.json',import.meta.url),'utf8'));

test.beforeEach(async({page})=>{
  for(const action of ['login','refresh']) await page.route('**/api/v1/auth/'+action,route=>route.fulfill({json:{...fixtures.login.response,context:{user_id:ORDER_ID,roles:['CUSTOMER'],token_version:0}},headers:{'set-cookie':'pbl6_csrf=fixture-only; Path=/; SameSite=Strict'}}));
});

const ORDER_ID = '44444444-4444-4444-8444-444444444444';
const ATTEMPT_ID = '55555555-5555-4555-8555-555555555555';
const PAYMENT_ID = '66666666-6666-4666-8666-666666666666';
const QR = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2240%22 height=%2240%22%3E%3Crect width=%2240%22 height=%2240%22/%3E%3C/svg%3E';

const order = (over: Record<string, unknown> = {}) => ({
  id: ORDER_ID, purchase_group_id: 'g1', store_id: 's1', status: 'AWAITING_PAYMENT', version: 3,
  payment_method: 'SANDBOX',
  amounts: { goods_vnd: 100000, store_discount_vnd: 0, platform_discount_vnd: 0, shipping_vnd: 0, payable_vnd: 100000 },
  ...over,
});
const attempt = () => ({
  id: ATTEMPT_ID, payment_id: PAYMENT_ID, status: 'PENDING', provider: 'SEPAY_TEST', provider_reference:'PBL6TEST', payment_code: 'PBL6TEST', qr_url: QR,
  expires_at: new Date(Date.now() + 10 * 60000).toISOString(),
});
const payment = (status: string) => ({
  id: PAYMENT_ID, order_id: ORDER_ID, method: 'SANDBOX', status, payable_vnd: 100000, collectible_vnd: 0, collected_vnd:status==='SUCCEEDED'?100000:0, refunded_vnd:0,
});

type Reply = { status?: number; json: unknown };
const apiError = (status: number, message: string): Reply => ({ status, json: { code: 'ERR', message, details: [] } });

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill('customer1@pbl6.test');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('Fixture-password-123');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Đã đăng nhập' })).toBeVisible();
}

async function open(page: Page, o: {
  order?: Reply; attempt?: Reply; payment: (n: number) => Reply;
}) {
  const c = { attempts: 0, bodies: [] as unknown[], payments: 0 };
  await page.route('**/api/v1/me/orders/*', route => route.fulfill(o.order ?? { json: order() }));
  await page.route('**/api/v1/orders/*/payment-attempts', route => {
    c.attempts++;
    c.bodies.push(route.request().postDataJSON());
    return route.fulfill(o.attempt ?? { json: attempt() });
  });
  await page.route('**/api/v1/payments/*', route => {
    expect(new URL(route.request().url()).pathname).toBe('/api/v1/payments/'+PAYMENT_ID);
    c.payments++;
    return route.fulfill(o.payment(c.payments));
  });
  await page.clock.install();
  await page.goto(`/orders/${ORDER_ID}/pay`);
  return c;
}

test('shows QR, code and amount, keeps waiting on PENDING, then shows success only on SUCCEEDED', async ({ page }) => {
  await login(page);
  const c = await open(page, { payment: n => ({ json: payment(n >= 2 ? 'SUCCEEDED' : 'PENDING') }) });
  await expect(page.getByTestId('payment-waiting')).toBeVisible();
  await expect(page.getByAltText('Mã QR thanh toán')).toBeVisible();
  await expect(page.getByText('PBL6TEST')).toBeVisible();
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value: string) => { (window as unknown as { copied: string }).copied = value; } } }); });
  await page.getByRole('button', { name: 'Sao chép nội dung' }).click();
  await expect(page.getByText('Đã sao chép nội dung.')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe('PBL6TEST');
  await expect.poll(() => c.payments).toBe(1);
  await expect(page.getByTestId('payment-succeeded')).toHaveCount(0);
  await page.clock.runFor(4000);
  await expect(page.getByTestId('payment-succeeded')).toBeVisible();
  expect(c.attempts).toBe(1);
  expect(c.bodies[0]).toEqual({ expected_order_version: 3 });
});

test('UNKNOWN stops automatic polling and permits read-only reconciliation without another attempt', async ({ page }) => {
  await login(page);
  const c = await open(page, { payment: n => ({ json: payment(n===1?'UNKNOWN':'SUCCEEDED') }) });
  await expect(page.getByTestId('payment-unknown')).toBeVisible();
  await page.clock.runFor(12000);expect(c.payments).toBe(1);expect(c.attempts).toBe(1);
  await expect(page.getByTestId('payment-succeeded')).toHaveCount(0);
  await page.getByRole('button',{name:'Đối soát lại trạng thái',exact:true}).click();
  await expect(page.getByTestId('payment-succeeded')).toBeVisible();expect(c.payments).toBe(2);expect(c.attempts).toBe(1);
});

test('FAILED stops polling and offers a new attempt', async ({ page }) => {
  await login(page);
  const c = await open(page, { payment: () => ({ json: payment('FAILED') }) });
  await expect(page.getByTestId('payment-failed')).toBeVisible();
  await page.clock.runFor(12000);
  expect(c.payments).toBe(1);
  await expect(page.getByRole('button', { name: 'Tạo mã mới' })).toBeEnabled();
});

test('provider disabled (503) is an error with retry, not a QR', async ({ page }) => {
  await login(page);
  await open(page, { attempt: apiError(503, 'disabled'), payment: () => ({ json: payment('PENDING') }) });
  await expect(page.getByTestId('payment-disabled')).toContainText('Chuyển khoản chưa khả dụng');
  await expect(page.getByRole('button', { name: 'Thử lại' })).toBeEnabled();
  await expect(page.getByAltText('Mã QR thanh toán')).toHaveCount(0);
});

test('409 requires reconciliation and offers no retry', async ({ page }) => {
  await login(page);
  await open(page, { attempt: apiError(409, 'reconcile'), payment: () => ({ json: payment('PENDING') }) });
  await expect(page.getByTestId('payment-setup-error')).toContainText('đối soát');
  await expect(page.getByRole('button', { name: 'Thử lại' })).toHaveCount(0);
});

test('order not awaiting payment does not create an attempt', async ({ page }) => {
  await login(page);
  const c = await open(page, { order: { json: order({ status: 'CANCELLED' }) }, payment: () => ({ json: payment('PENDING') }) });
  await expect(page.getByTestId('payment-not-awaiting')).toContainText('CANCELLED');
  expect(c.attempts).toBe(0);
});

test('repeated polling failures end in an error and never in success', async ({ page }) => {
  await login(page);
  const c = await open(page, { payment: () => apiError(503, 'down') });
  for (let n = 1; n <= 5; n++) {
    await expect.poll(() => c.payments).toBe(n);
    await page.clock.runFor(4000);
  }
  await expect(page.getByTestId('payment-poll-error')).toBeVisible();
  await expect(page.getByTestId('payment-succeeded')).toHaveCount(0);
});

test('D-207 expired code stops polling and cannot extend the Order deadline',async({page})=>{
 await login(page);const c=await open(page,{attempt:{json:{...attempt(),expires_at:new Date(Date.now()-1000).toISOString()}},payment:()=>({json:payment('PENDING')})});
 await expect(page.getByTestId('payment-expired')).toBeVisible();await expect(page.getByText(/Quét mã QR SePay ngay/)).toHaveCount(0);await expect(page.getByAltText('Mã QR thanh toán')).toHaveCount(0);await page.clock.runFor(12000);expect(c.payments).toBe(1);await expect(page.getByRole('button',{name:'Tạo mã mới'})).toHaveCount(0);
});
test('REFUNDED is terminal and is not presented as payment success',async({page})=>{
 await login(page);const c=await open(page,{payment:()=>({json:payment('REFUNDED')})});await expect(page.getByTestId('payment-refunded')).toBeVisible();await page.clock.runFor(12000);expect(c.payments).toBe(1);await expect(page.getByTestId('payment-succeeded')).toHaveCount(0);
});
test('already paid Order is read without creating a payment attempt',async({page})=>{
 await login(page);const c=await open(page,{order:{json:order({status:'CONFIRMED',payment_status:'SUCCEEDED'})},payment:()=>({json:payment('PENDING')})});await expect(page.getByTestId('payment-succeeded')).toBeVisible();expect(c.attempts).toBe(0);
});

test('integration mode is visibly simulated and offers no bank QR or client-side fake callback',async({page})=>{
 await login(page);await open(page,{attempt:{json:{...attempt(),provider:'INTEGRATION',qr_url:undefined}},payment:()=>({json:payment('PENDING')})});
 await expect(page.getByTestId('payment-waiting')).toContainText('Không chuyển tiền thật');await expect(page.getByTestId('payment-waiting')).toContainText('Mã mô phỏng:');
 await expect(page.getByAltText('Mã QR thanh toán')).toHaveCount(0);await expect(page.getByRole('button',{name:/Mô phỏng.*Callback/})).toHaveCount(0);
});


test('zero payable is explained without a provider attempt, polling or a claim that money was received',async({page})=>{
 await login(page);const counters=await open(page,{order:{json:order({payment_status:'SUCCEEDED',amounts:{goods_vnd:100000,store_discount_vnd:100000,platform_discount_vnd:0,shipping_vnd:0,payable_vnd:0}})},payment:()=>({json:payment('SUCCEEDED')})});
 await expect(page.getByTestId('payment-not-required')).toContainText('Đơn 0đ không cần chuyển tiền');expect(counters.attempts).toBe(0);expect(counters.payments).toBe(0);await expect(page.getByText('Đã nhận thanh toán.',{exact:true})).toHaveCount(0);
});

test('D-418 reconciliation does not expose the previous QR while awaiting the provider',async({page})=>{
  await login(page);
  const c=await open(page,{payment:()=>({json:payment('UNKNOWN')})});
  await expect(page.getByTestId('payment-unknown')).toBeVisible();
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/v1/payments/*',async route=>{await pending;await route.fulfill({json:payment('SUCCEEDED')});});
  const requested=page.waitForRequest('**/api/v1/payments/*');
  await page.getByRole('button',{name:'Đối soát lại trạng thái',exact:true}).click();
  await requested;
  await expect(page.getByTestId('payment-unknown')).toBeVisible();
  await expect(page.getByAltText('Mã QR thanh toán')).toHaveCount(0);
  release();
  await expect(page.getByTestId('payment-succeeded')).toBeVisible();
  expect(c.attempts).toBe(1);
});
