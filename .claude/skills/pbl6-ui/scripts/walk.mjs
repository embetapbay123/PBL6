// Chụp và đo từng trang: giao diện từ bản build trên máy, dữ liệu từ demo, chặn mọi yêu cầu ghi.
// node walk.mjs --role admin|seller|buyer --dist <build> --out <thư mục> [--width 1440] <đường dẫn>...
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';

const { values: o, positionals } = parseArgs({ allowPositionals: true, options: {
  role: { type: 'string', default: 'admin' }, dist: { type: 'string' }, out: { type: 'string', default: 'artifacts/ui-shots' },
  width: { type: 'string', default: '1440' }, base: { type: 'string', default: 'https://demo.congnguyen.me' } } });
// Git Bash đổi '/admin' thành 'C:/Program Files/Git/admin', nên nhận đường dẫn không có dấu / ở đầu.
if (positionals.some(value => /^[a-z]:/i.test(value))) { console.error('Bỏ dấu / ở đầu đường dẫn, ví dụ admin?tab=orders'); process.exit(2); }
const paths = positionals.map(value => '/' + value.replace(/^\/+/, ''));
const who = { admin: /Admin|Quản trị/, seller: /Chủ Store An Nhiên/, buyer: /Khách hàng A/ }[o.role];
if (!o.dist || !who || !paths.length) { console.error('Cần --dist, --role admin|seller|buyer và ít nhất một đường dẫn'); process.exit(2); }
const dist = path.resolve(o.dist), index = path.join(dist, 'index.html');
if (!fs.existsSync(index)) { console.error('Chưa có bản build ở ' + dist); process.exit(2); }

const { chromium } = createRequire(path.resolve('frontend/package.json'))('@playwright/test');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' };
fs.mkdirSync(o.out, { recursive: true });
const browser = await chromium.launch();
let failed = false;
try {
  const context = await browser.newContext({ viewport: { width: Number(o.width), height: 900 }, locale: 'vi-VN' });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(String(error)));
  await context.route(url => url.origin === o.base && !/^\/(api|catalog)/.test(url.pathname), route => {
    let file = path.join(dist, decodeURIComponent(new URL(route.request().url()).pathname));
    if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = index;
    return route.fulfill({ body: fs.readFileSync(file), contentType: mime[path.extname(file)] ?? 'application/octet-stream' });
  });
  await page.goto(o.base + '/login');
  await page.getByRole('button', { name: who }).first().click();
  await page.waitForURL(url => !url.pathname.startsWith('/login'));
  // Chỉ còn đọc. Hai địa chỉ POST dưới đây không ghi dữ liệu nghiệp vụ.
  await page.route(/\/api\//, route => ['GET', 'HEAD', 'OPTIONS'].includes(route.request().method()) || /(auth\/refresh|audit\/actors)$/.test(route.request().url())
    ? route.fallback() : (console.log('CHẶN', route.request().method(), new URL(route.request().url()).pathname), route.abort()));

  for (const to of paths) {
    errors.length = 0;
    // Chuyển trang trong ứng dụng để không đăng nhập lại.
    await page.evaluate(target => { history.pushState({}, '', target); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, to);
    await page.waitForTimeout(400);
    await page.waitForFunction(() => !/Đang tải|Đang khôi phục phiên/.test(document.querySelector('main')?.innerText ?? 'Đang tải'), null, { timeout: 9000 }).catch(() => console.log('CHƯA TẢI XONG', to));
    await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
    const name = to.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home';
    await page.screenshot({ path: path.join(o.out, `${name}-${o.width}.png`), fullPage: true });
    const result = await page.evaluate(workspace => {
      const count = {}, add = key => { count[key] = (count[key] ?? 0) + 1; };
      const main = document.querySelector('main') ?? document.body;
      for (const element of main.querySelectorAll('*')) {
        const box = element.getBoundingClientRect(), style = getComputedStyle(element);
        if (box.width < 2 || box.height < 2 || style.visibility === 'hidden') continue;
        if ([...element.childNodes].some(node => node.nodeType === 3 && node.data.trim())) {
          if (![12, 13, 14, 16, 18, 20, 22].includes(parseFloat(style.fontSize))) add('chữ ' + style.fontSize);
          if (!['400', '500', '700'].includes(style.fontWeight)) add('độ đậm ' + style.fontWeight);
        }
        if (!workspace) continue;
        const drawn = style.borderTopWidth !== '0px' || style.backgroundColor !== 'rgba(0, 0, 0, 0)';
        if (drawn) for (const corner of new Set(style.borderRadius.split(' '))) if (!['0px', '2px', '4px', '16px', '50%'].includes(corner)) add('góc ' + corner);
        if (element.matches('input:not([type=checkbox], [type=radio], [type=file]), select, .ui-button-primary, .ui-button-secondary') && !element.closest('td') && ![32, 40].includes(Math.round(box.height))) add('cao ' + Math.round(box.height) + 'px');
      }
      return { title: main.querySelector('h1')?.textContent?.trim() ?? '(không có h1)', overflow: document.documentElement.scrollWidth - innerWidth, count };
    }, o.role !== 'buyer');
    const off = Object.entries(result.count).sort((a, b) => b[1] - a[1]).map(([key, n]) => `${key} ×${n}`).join(', ');
    console.log(`${to} | ${result.title} | tràn ngang ${result.overflow}px | lỗi trang ${errors.length}\n  LỆCH: ${off || 'không'}`);
    if (errors.length) console.log('  ' + errors.slice(0, 3).join('\n  '));
    failed ||= errors.length > 0 || result.overflow > 0;
  }
} finally { await browser.close(); }
process.exitCode = failed ? 1 : 0;
