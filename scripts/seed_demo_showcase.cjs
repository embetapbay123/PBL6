#!/usr/bin/env node
/**
 * Bộ dữ liệu demo đầy đủ: Shop, sản phẩm, đơn ở mọi trạng thái, trả hàng, voucher, đánh giá, chat.
 *   --apply          dựng cả bộ trên cơ sở dữ liệu vừa migrate, chưa có dữ liệu nào
 *   --apply --resume làm tiếp từ bước đơn hàng, khi lần trước dừng sau bước sản phẩm
 *   --apply --open   chỉ thêm một loạt đơn đang mở (chạy trước buổi demo, vì đơn mở tự hủy sau 48-72 giờ)
 * Mọi đơn, tồn kho, tiền và trả hàng đi qua API thật. SQL chỉ dùng cho ba việc: tạo tài khoản và số dư ví ban đầu,
 * ép quá hạn, và trải thời gian của đơn ra nhiều tuần (đi kèm tính lại sổ kho và sổ ví theo thứ tự mới).
 */
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { randomUUID, createHash } = require('node:crypto');

const DATA = require(process.env.SHOWCASE_DATA_FILE ?? path.join(__dirname, '../data/marketplace-showcase.cjs'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const HOUR = 3600e3, DAY = 24 * HOUR;
const LANES = Number(process.env.SHOWCASE_LANES ?? 28);
const HISTORY = Number(process.env.SHOWCASE_HISTORY ?? 230);

// Số ngẫu nhiên cố định để mỗi lần dựng ra cùng một bộ.
let seedState = 20261224;
const rnd = () => { seedState = (seedState + 0x6d2b79f5) | 0; let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (a, b) => a + rnd() * (b - a);
const docks = {};
const pick = (list) => list[Math.floor(rnd() * list.length)];
const weighted = (list, weight) => { let x = rnd() * list.reduce((s, i) => s + weight(i), 0); return list.find((i) => (x -= weight(i)) <= 0) ?? list.at(-1); };

const buyable = (m) => Object.values(m.stores).filter((s) => !['PC', 'GS'].includes(s.key));
const share = { AN: 5, MX: 4, NT: 3, BP: 3, KD: 2, AV: 4, BM: 3, UT: 3, VH: 2.5 };
const GAPS = { CONFIRMED: [0.4, 12], PROCESSING: [0.01, 0.03], READY_FOR_PICKUP: [0.01, 0.05], SHIPPED: [3, 22], PICKED_UP: [3, 22], IN_TRANSIT: [2, 9], OUT_FOR_DELIVERY: [10, 38], DELIVERED: [0.6, 5], COMPLETED: [0.005, 0.01], DELIVERY_ATTEMPT_FAILED: [1, 6], RETURNING: [2, 12], RETURNED: [18, 50], CANCELLED: [0.2, 6], EXPIRED: [0.25, 0.26], RETURN_REQUESTED: [6, 60], RETURN_APPROVED: [2, 18], RETURN_REJECTED: [2, 18], RETURN_RECEIVED: [1, 10], RETURN_OTHER: [0.5, 6] };

async function pool(jobs, size, run) {
  const queue = [...jobs], errors = [];
  await Promise.all(Array.from({ length: size }, async () => {
    for (let job; (job = queue.shift()) !== undefined;) try { await run(job); } catch (error) { errors.push([job, error]); }
  }));
  return errors;
}

async function main(argv = process.argv.slice(2), env = process.env) {
  if (!argv.includes('--apply')) {
    console.log(JSON.stringify({ mode: 'PLAN_ONLY', stores: DATA.stores.length, products: DATA.products.length, buyers: DATA.buyers.length, history_orders: HISTORY }));
    return;
  }
  if (env.NODE_ENV === 'production' || env.DEMO_SEED_ALLOWED !== '1' || !env.SEED_PASSWORD) throw Error('Cần cấu hình demo rõ ràng (DEMO_SEED_ALLOWED=1, SEED_PASSWORD).');
  const openOnly = argv.includes('--open');
  const origin = (env.DEMO_PUBLIC_ORIGIN ?? '').replace(/\/$/, '');
  if (!origin) throw Error('Thiếu DEMO_PUBLIC_ORIGIN.');
  const req = createRequire(path.resolve(env.PBL6_BACKEND_ROOT ?? process.cwd(), 'package.json'));
  const { Client } = req('pg');
  const bcrypt = req('bcryptjs');
  const contract = (() => { try { return req('./dist/shared/src/contracts.runtime.generated.json'); } catch { return req('./shared/src/contracts.runtime.generated.json'); } })();
  const operations = Object.values(contract.operations).filter((r) => !r.internal)
    .sort((a, b) => (a.route.match(/\{|:/g)?.length ?? 0) - (b.route.match(/\{|:/g)?.length ?? 0))
    .map((r) => ({ ...r, test: new RegExp('^' + r.route.replace(/\{[^}]+\}|:[^/]+/g, '[^/]+') + '$') }));
  const started = Date.now();
  const say = (text) => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${text}`);

  // ---------- Kết nối ----------
  const db = {};
  for (const id of ['M1', 'M2', 'M3']) { db[id] = new Client({ connectionString: env[id + '_DATABASE_URL'] }); await db[id].connect(); }
  // Mỗi kết nối chỉ chạy một lệnh một lúc.
  const chain = { M1: Promise.resolve(), M2: Promise.resolve(), M3: Promise.resolve() };
  const sql = (id, text, args = []) => (chain[id] = chain[id].catch(() => {}).then(() => db[id].query(text, args).then((r) => r.rows)));

  const actors = {};
  async function signIn(actor) {
    const auth = await api('/auth/login', undefined, 'POST', { email: actor.email, password: env.SEED_PASSWORD, client_type: 'MOBILE' });
    Object.assign(actor, { access: auth.access_token, id: auth.context.user_id, store: auth.context.store_membership?.store_id });
    return actor;
  }
  async function api(route, actor, method = 'GET', body, headers = {}) {
    const pathname = route.split('?')[0], op = operations.find((r) => r.method === method && r.test.test(pathname));
    if (!op) throw Error('Không có API ' + method + ' ' + pathname);
    const base = env[op.service + '_API_URL'] ?? `http://${op.service.toLowerCase()}:${{ M1: 3101, M2: 3102, M3: 3103, M4: 3104 }[op.service]}/api/v1`;
    const raw = body instanceof Buffer;
    for (let attempt = 0; ; attempt++) {
      const r = await fetch(base + route, {
        method, signal: AbortSignal.timeout(60000),
        headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json', ...(actor ? { Authorization: 'Bearer ' + actor.access } : {}), ...(actor?.store ? { 'X-Store-Context': actor.store } : {}), ...headers },
        ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
      });
      const result = await r.text().then((t) => (t ? JSON.parse(t) : undefined));
      if (r.ok) return result;
      const retry = Number(r.headers.get('Retry-After'));
      if (r.status === 429 && attempt < 8) { await wait(Math.min(60, retry > 0 ? retry + 1 : 3) * 1000); continue; }
      if (r.status === 401 && actor?.email && attempt < 2) { await signIn(actor); continue; }
      throw Object.assign(Error(`${method} ${route} ${r.status} ${JSON.stringify(result)?.slice(0, 260)}`), { status: r.status, code: result?.code });
    }
  }
  async function list(route, actor) {
    const out = [];
    for (let page = 1; ; page++) { const r = await api(`${route}${route.includes('?') ? '&' : '?'}page=${page}&size=100`, actor); out.push(...r.items); if (!r.items.length || out.length >= r.total) return out; }
  }
  async function until(read, done, what, seconds = 240) {
    let last, pause = 250;
    for (const end = Date.now() + seconds * 1000; Date.now() < end; pause = Math.min(1500, pause * 1.3)) { last = await read(); if (done(last)) return last; await wait(pause); }
    throw Error('Hết giờ chờ ' + what + ': ' + JSON.stringify(last)?.slice(0, 260));
  }
  let cookie;
  async function carrierCall(route, body) {
    const r = await fetch(env.DELIVERY_API_URL + route, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(20000), headers: { 'Content-Type': 'application/json', ...(route.startsWith('/ops/') ? (cookie ? { Cookie: cookie } : {}) : { Authorization: 'Bearer ' + env.DELIVERY_API_KEY }) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const value = await r.json().catch(() => undefined);
    if (!r.ok) throw Object.assign(Error(`Đơn vị giao ${route} ${r.status} ${JSON.stringify(value)}`), { status: r.status });
    if (route === '/ops/api/login') cookie = r.headers.get('set-cookie').split(';')[0];
    return value;
  }
  const COURIERS = ['Nguyễn Văn Giao', 'Trần Thị Nhanh', 'Lê Đình Vận', 'Phạm Hữu Kiện'];
  async function carrier(shipmentId, actions, extra = {}) {
    const ref = '/parcels/' + encodeURIComponent('pbl6-' + shipmentId);
    let parcel = await until(() => carrierCall('/api/v1' + ref).catch((e) => { if (e.status === 404) return; throw e; }), Boolean, 'đơn vị giao nhận kiện');
    for (const action of actions) parcel = await carrierCall('/ops/api' + ref + '/actions', { action, operation_id: randomUUID(), expected_version: parcel.version, ...(action === 'ASSIGN' ? { courier_name: COURIERS[parseInt(shipmentId.slice(0, 4), 16) % 4] } : {}), ...(action === 'DELIVER' ? { collected_vnd: parcel.cod_amount, note: 'Đã giao tận tay' } : {}), ...(action === 'FAIL' ? { note: extra.fail ?? 'Gọi ba lần người nhận không nghe máy' } : {}), ...(action === 'RECEIVE_RETURN' ? { note: 'Shop đã ký nhận kiện hoàn' } : {}), ...(action === 'REMIT_COD' ? { note: 'Phiếu nộp tiền ' + parcel.tracking_code } : {}) });
    return parcel;
  }
  async function photo(name) {
    for (const dir of [env.CATALOG_IMAGE_DIR, path.join(__dirname, '../frontend/public/catalog'), '/catalog'].filter(Boolean)) if (fs.existsSync(path.join(dir, name + '.webp'))) return fs.readFileSync(path.join(dir, name + '.webp'));
    const r = await fetch(origin + '/catalog/' + name + '.webp');
    if (!r.ok) throw Error('Không đọc được ảnh ' + name);
    return Buffer.from(await r.arrayBuffer());
  }
  const op = () => ({ operation_id: randomUUID() });

  try {
    const people = [
      { key: 'admin', mail: 'admin', name: 'Quản trị viên', role: 'ADMIN' },
      ...DATA.stores.map((s) => ({ key: s.key, mail: s.owner, name: s.ownerName })),
      ...DATA.buyers.map((b) => ({ key: b.mail, mail: b.mail, name: b.name })),
      { key: 'seller.a', mail: 'seller.a', name: 'Trương Mỹ Lệ' }, { key: 'seller.b', mail: 'seller.b', name: 'Đoàn Văn Kho' },
      { key: 'nv.nghi', mail: 'nhanvien.danghi', name: 'Hà Quang Nghỉ' }, { key: 'nv.moi', mail: 'nhanvien.moi', name: 'Phùng Thị Mới' },
      { key: 'xin1', mail: 'chuquan.gom', name: 'Đào Thị Gốm' }, { key: 'xin2', mail: 'chuquan.sach', name: 'Kiều Văn Sách' }, { key: 'xin3', mail: 'chuquan.la', name: 'Tô Gia Lạ' },
      { key: 'trong', mail: 'khach.moi', name: 'Khách Mới Toanh' }, { key: 'khoa', mail: 'khach.bikhoa', name: 'Mã Văn Bom' },
    ].map((p) => ({ ...p, email: p.mail + '@pbl6.test' }));
    for (const p of people) actors[p.key] = p;
    const seeded = (await sql('M3', 'SELECT 1 FROM "user" WHERE email=$1', ['shop.nangtho@pbl6.test'])).length > 0;
    if (openOnly && !seeded) throw Error('Chưa có bộ dữ liệu này. Chạy --apply trước.');
    const resume = argv.includes('--resume');
    if (resume && (!seeded || (await sql('M2', 'SELECT 1 FROM "order" LIMIT 1')).length)) throw Error('Chỉ làm tiếp được khi đã có sản phẩm và chưa có đơn nào.');
    if (!openOnly && !resume) {
      if (seeded) throw Error('Bộ dữ liệu này đã có. Dùng --open để thêm đơn đang mở.');
      const [{ n }] = await sql('M1', 'SELECT count(*)::int AS n FROM product');
      if (n) throw Error(`Cơ sở dữ liệu đã có ${n} sản phẩm. Script này chỉ chạy trên cơ sở dữ liệu trống.`);
      await createAccounts(people);
    }
    await pool(people, 6, signIn);
    if (env.DELIVERY_OPERATOR_PASSWORD) await carrierCall('/ops/api/login', { password: env.DELIVERY_OPERATOR_PASSWORD }); else throw Error('Thiếu DELIVERY_OPERATOR_PASSWORD.');
    say('tài khoản: ' + people.length);

    if (!openOnly && !resume) { await createCatalog(); await createVouchers(); }
    const market = await loadMarket();
    const past = openOnly ? [] : historyPlans(market);
    // Ca nhiều bước (trả hàng, đổi hàng) chạy trước để không dồn về cuối.
    const plans = [...openPlans(market, openOnly).reverse(), ...past];
    const done = {};
    let count = 0;
    const errors = await pool(plans, LANES, async (plan) => { try { await runPlan(plan, market); } catch (error) { console.error('HỎNG', plan.kind, plan.store, error.message); throw error; } done[plan.kind] = (done[plan.kind] ?? 0) + 1; if (++count % 40 === 0) say(`${count}/${plans.length} đơn`); });
    say(`đơn: ${count}/${plans.length}`);
    if (!openOnly) await finishStores(market);
    await spreadTime(plans.filter((p) => p.orders?.length), !openOnly);
    if (!openOnly) { await writeReviews(market, plans); await writeChats(market); await quietNotifications(); }
    console.log(JSON.stringify({ status: errors.length ? 'PARTIAL' : 'PASS', seconds: Math.round((Date.now() - started) / 1000), orders: done, failed: errors.length }));
    if (errors.length) process.exitCode = 2;
  } finally { for (const c of Object.values(db)) await c.end().catch(() => {}); }

  // ---------- Tài khoản ----------
  async function createAccounts(people) {
    const hash = await bcrypt.hash(env.SEED_PASSWORD, 10);
    for (const code of ['CUSTOMER', 'ADMIN']) await sql('M3', "INSERT INTO role(id,code,scope,status) VALUES($1,$2,'GLOBAL','ACTIVE') ON CONFLICT DO NOTHING", [randomUUID(), code]);
    await sql('M3', "INSERT INTO permission(id,code,resource,action) VALUES($1,'platform.admin','platform','admin') ON CONFLICT(code) DO NOTHING", [randomUUID()]);
    await sql('M3', "INSERT INTO role_permission(role_id,permission_id) SELECT r.id,p.id FROM role r CROSS JOIN permission p WHERE r.code='ADMIN' AND p.code='platform.admin' ON CONFLICT DO NOTHING");
    for (const [i, p] of people.entries()) {
      const id = randomUUID(), at = new Date(Date.now() - (130 - (i % 9) * 3) * DAY);
      await sql('M3', `INSERT INTO "user"(id,email,password_hash,status,created_at,version,email_verified_at) VALUES($1,$2,$3,'ACTIVE',$4,0,$4)`, [id, p.email, hash, p.key === 'trong' ? new Date() : at]);
      await sql('M3', 'INSERT INTO customer_profile(id,user_id,display_name,phone,updated_at) VALUES($1,$2,$3,$4,now())', [randomUUID(), id, p.name, p.role ? null : '09000000' + String(10 + i)]);
      await sql('M3', 'INSERT INTO user_role(user_id,role_id,granted_at) SELECT $1,id,now() FROM role WHERE code=$2', [id, p.role ?? 'CUSTOMER']);
      if (DATA.buyers.some((b) => b.mail === p.key)) {
        // Hệ thống chưa mở nạp tiền, nên số dư ban đầu được ghi rõ là số dư mẫu.
        const amount = p.key === 'customer.a' ? 30000000 : 20000000;
        await sql('M2', 'INSERT INTO customer_wallet(user_id,balance_vnd,created_at) VALUES($1,$2,$3)', [id, amount, at]);
        await sql('M2', "INSERT INTO wallet_transaction(user_id,type,amount_vnd,balance_after_vnd,reference_code,description,status,created_at) VALUES($1,'TOPUP',$2,$2,$3,'Số dư mẫu','COMPLETED',$4)", [id, amount, 'MAU-' + id.slice(0, 8).toUpperCase(), new Date(Date.now() - 120 * DAY)]);
      }
    }
  }

  // ---------- Danh mục, Shop, sản phẩm ----------
  async function createCatalog() {
    const admin = actors.admin, category = {}, type = {};
    for (const name of DATA.categories) category[name] = (await api('/admin/categories', admin, 'POST', { name })).id;
    await Promise.all(Object.entries(DATA.types).map(async ([key, t]) => {
      const row = await api('/admin/product-types', admin, 'POST', { name: t.name, category_id: category[t.category] });
      type[key] = row.id;
      const defs = [
        ...(t.axes.color ? [{ code: 'color', name: 'Màu sắc', variant_axis: true, required: true }] : []),
        ...(t.axes.size ? [{ code: 'size', name: 'Kích cỡ', variant_axis: true, required: true, allowed_values: t.axes.size }] : []),
        ...(t.axes.option ? [{ code: 'option', name: 'Phân loại', variant_axis: true, required: false }] : []),
        { code: 'material', name: 'Chất liệu', required: true }, { code: 'dimensions', name: 'Quy cách', required: true }, { code: 'care', name: 'Bảo quản', required: true },
      ];
      for (const d of defs) await api('/admin/attribute-definitions', admin, 'POST', { ...d, product_type_id: row.id, data_type: 'STRING' });
    }));
    await Promise.all(DATA.stores.map(async (s, si) => {
      const owner = actors[s.key], place = { recipient_name: 'Kho ' + s.name, phone: '09000001' + String(10 + si), line1: s.from[2], ward: s.from[1], city: s.from[0] };
      const app = await api('/me/store-applications', owner, 'POST', { proposed_name: s.name, contact: owner.email });
      await api('/admin/store-applications/' + app.id, admin, 'PATCH', { status: 'APPROVED', expected_version: app.version });
      await signIn(owner);
      const store = await api('/store', owner);
      await api('/store', owner, 'PATCH', { expected_version: store.version, name: s.name, description: s.about, shipping_fee_vnd: s.fee, return_address: place, logo_url: `${origin}/catalog/${s.logo}.webp` });
      if (!(await api('/admin/shipping/locations', admin)).items.some((l) => l.store_id === store.id && l.enabled))
        await api('/admin/shipping/platform/locations', admin, 'POST', { id: randomUUID(), store_id: store.id, name: 'Kho ' + s.name, address: place, enabled: true, expected_version: 0 });
      for (const [i, p] of DATA.products.entries()) if (p.s === s.key) await createProduct(owner, p, i, type);
      if (DATA.quickReplies[s.key]) await api('/store/conversations/quick-replies', owner, 'PUT', { items: DATA.quickReplies[s.key], expected_version: 0 }).catch((e) => { if (e.status !== 404 && !/Không có API/.test(e.message)) throw e; });
    }));
    // Địa chỉ người mua, hồ sơ mở Shop chưa duyệt và bị từ chối.
    await Promise.all(DATA.buyers.map(async (b, i) => {
      for (const [j, at] of [b.at, ...(b.more ?? [])].entries()) await api('/me/addresses', actors[b.mail], 'POST', { recipient_name: b.name, phone: '09000002' + String(10 + i), line1: at[2], ward: at[1], city: at[0], is_default: j === 0 });
    }));
    await api('/me/store-applications', actors.xin1, 'POST', { proposed_name: 'Gốm Nhà Đào', contact: actors.xin1.email });
    await api('/me/store-applications', actors.xin2, 'POST', { proposed_name: 'Sách Cũ Góc Phố', contact: actors.xin2.email });
    const odd = await api('/me/store-applications', actors.xin3, 'POST', { proposed_name: 'Shop Chính Hãng 100% Real', contact: actors.xin3.email });
    await api('/admin/store-applications/' + odd.id, admin, 'PATCH', { status: 'REJECTED', decision_reason: 'Tên Shop dễ gây hiểu nhầm là gian hàng chính hãng. Hãy đổi tên rồi gửi lại.', expected_version: odd.version });
    say('Shop: ' + DATA.stores.length + ', sản phẩm: ' + DATA.products.length);
  }
  async function createProduct(owner, p, index, type) {
    const sku = p.s + String(index + 1).padStart(3, '0'), t = DATA.types[p.t];
    const values = p.c ? Object.keys(p.c).flatMap((color) => p.z.map((size) => ({ price: p.p, v: { color, size } }))) : p.o ? p.o.map(([option, price]) => ({ price, v: { option } })) : [{ price: p.p, v: {} }];
    const first = values[0].v;
    const product = await api('/store/products', owner, 'POST', {
      title: p.n, product_type_id: type[p.t], status: p.status === 'STOPPED' ? 'ACTIVE' : p.status ?? 'ACTIVE',
      description: [p.d, '', 'THÔNG TIN SẢN PHẨM', '- Chất liệu: ' + p.m, '- Quy cách: ' + p.q.replaceAll('\n', '; '), '- Bảo quản: ' + p.k, '', 'ĐỔI TRẢ', '- Gửi yêu cầu trong 7 ngày từ lúc nhận hàng nếu hàng lỗi, thiếu hoặc không đúng mô tả.'].join('\n'),
      attributes: { ...(t.axes.color ? { color: first.color } : {}), ...(t.axes.size ? { size: first.size } : {}), ...(first.option ? { option: first.option } : {}), material: p.m, dimensions: p.q, care: p.k },
      variants: values.map((x, i) => ({ sku: `${sku}-${String(i + 1).padStart(2, '0')}`, price_vnd: x.price, variant_values: x.v, is_default: i === 0 })),
    });
    const rows = await list('/store/inventory?product_id=' + product.id, owner);
    for (const v of product.variants) {
      const special = typeof p.stock === 'object' ? p.stock[v.variant_values.size] : p.stock;
      const quantity = special ?? Math.round(18 + (p.hot || 1) * between(9, 22));
      const row = rows.find((r) => r.variant_id === v.id);
      if (quantity) await api('/store/inventory/adjustments', owner, 'POST', { variant_id: v.id, delta_quantity: quantity, expected_version: row.version, ...op(), reason: 'Nhập hàng đầu kỳ' });
    }
    const shots = p.c ? Object.entries(p.c) : (p.i ?? []).map((i) => [undefined, i]);
    let position = 0;
    for (const [color, name] of shots) {
      const image_url = `${origin}/catalog/${name}.webp`;
      // Ảnh của màu gắn vào mọi cỡ của màu đó.
      if (color && shots.length > 1) for (const v of product.variants.filter((x) => x.variant_values.color === color)) await api(`/store/products/${product.id}/images`, owner, 'POST', { image_url, variant_id: v.id, position });
      else await api(`/store/products/${product.id}/images`, owner, 'POST', { image_url, position });
      position++;
    }
    for (const name of p.extra ?? []) await api(`/store/products/${product.id}/images`, owner, 'POST', { image_url: `${origin}/catalog/${name}.webp`, position: position++ });
    const age = p.hot >= 4 ? between(70, 115) : index % 6 === 0 ? between(1, 6) : between(25, 100);
    if (p.status !== 'DRAFT') await sql('M1', 'UPDATE product SET first_published_at=$2 WHERE id=$1 AND first_published_at IS NOT NULL', [product.id, new Date(Date.now() - age * DAY)]);
    if (p.status === 'STOPPED') { const now = await api('/store/products/' + product.id, owner).catch(() => product); await api('/store/products/' + product.id, owner, 'PATCH', { status: 'STOPPED', expected_version: now.version }); }
    if (p.hide) await api(`/admin/products/${product.id}/hide`, actors.admin, 'POST', { reason: p.hide, expected_version: product.version });
  }
  async function createVouchers() {
    for (const v of DATA.vouchers) {
      const who = v.s ? actors[v.s] : actors.admin, base = v.s ? '/store/vouchers' : '/admin/vouchers';
      const row = await api(base, who, 'POST', { code: v.code, scope: v.s ? 'STORE' : 'PLATFORM', discount_type: v.type, discount_value: v.value, min_goods_vnd: v.min, ...(v.cap ? { max_discount_vnd: v.cap } : {}), starts_at: new Date(Date.now() + v.from * DAY).toISOString(), ends_at: new Date(Date.now() + v.to * DAY).toISOString(), usage_limit: v.limit, per_customer_limit: v.each });
      if (v.stop) await api(`${base}/${row.id}`, who, 'PATCH', { status: 'STOPPED', expected_version: row.version });
    }
    say('voucher: ' + DATA.vouchers.length);
  }
  async function loadMarket() {
    const stores = {};
    await Promise.all(DATA.stores.map(async (s) => {
      const owner = actors[s.key], store = await api('/store', owner).catch(() => undefined);
      if (!store) return;
      const [products, stock] = await Promise.all([list('/store/products', owner), list('/store/inventory', owner)]);
      const items = products.map((p) => ({ ...p, meta: DATA.products.find((d) => d.n === p.title && d.s === s.key) })).filter((p) => p.meta && p.status === 'ACTIVE' && p.moderation_status !== 'HIDDEN' && p.meta.hot > 0)
        .map((p) => ({ ...p, stock: p.variants.map((v) => ({ ...v, left: stock.find((r) => r.variant_id === v.id)?.available_quantity ?? 0 })) }));
      stores[s.key] = { key: s.key, id: store.id, name: store.name, owner, items };
    }));
    const buyers = await Promise.all(DATA.buyers.map(async (b) => ({ key: b.mail, actor: actors[b.mail], address: (await list('/me/addresses', actors[b.mail])).sort((x, y) => y.is_default - x.is_default)[0], cart: Promise.resolve() })));
    return { stores, buyers };
  }

  // ---------- Kế hoạch đơn ----------
  /** Chọn món còn nhiều hàng và trừ tạm, để nhiều đơn chạy cùng lúc không tranh nhau món cuối. */
  function goods(store, lines = 1, name, quantity) {
    const chosen = [];
    for (let i = 0; i < lines; i++) {
      const ready = store.items.filter((p) => !chosen.some((c) => c.product_id === p.id) && (!name || p.title.startsWith(name)) && p.stock.some((v) => v.left > 8));
      if (!ready.length) break;
      const p = weighted(ready, (x) => x.meta.hot ** 2.2), v = pick(p.stock.filter((x) => x.left > 8));
      const n = quantity ?? (v.price_vnd < 130000 ? pick([1, 1, 2, 2, 3]) : v.price_vnd < 500000 ? pick([1, 1, 1, 2]) : 1);
      v.left -= n;
      chosen.push({ product_id: p.id, variant_id: v.id, quantity: n, price: v.price_vnd, category: DATA.types[p.meta.t].category });
    }
    return chosen;
  }
  function historyPlans(m) {
    return Array.from({ length: HISTORY }, (_, i) => {
      const store = weighted(buyable(m), (s) => share[s.key]);
      // Càng gần đây càng nhiều đơn; cuối tuần đông hơn.
      let age = 80 * rnd() ** 1.5 + 0.4;
      if (![0, 6].includes(new Date(Date.now() - age * DAY).getDay()) && rnd() < 0.25) age += 1;
      const roll = rnd(), kind = roll < 0.88 ? 'completed' : roll < 0.93 ? 'cancelled_buyer' : roll < 0.96 ? 'cancelled_store' : 'cancelled_soldout';
      return { kind, store: store.key, buyer: weighted(m.buyers, (b) => (b.key === 'customer.a' ? 2.2 : b.key === 'customer.b' ? 1.8 : 1)).key, lines: goods(store, pick([1, 1, 1, 1, 2, 2, 3])), method: rnd() < 0.62 ? 'COD' : 'SANDBOX', voucher: age < 26 && rnd() < 0.55, history: true, endAge: age * 24, index: i };
    });
  }
  function openPlans(m, light = false) {
    const out = [];
    // spec: loại, số lượng, tuổi của sự kiện cuối tính bằng giờ. Ba lượt đầu dành cho tài khoản đăng nhập nhanh.
    const seats = [['AN', 'customer.a'], ['AN', 'customer.b'], ['MX', 'customer.a'], ['MX', 'customer.b']];
    const add = (kind, n, ages, extra = {}) => { for (let i = 0; i < n; i++) {
      const [storeKey, buyer] = i < seats.length ? seats[i] : [weighted(buyable(m), (s) => share[s.key]).key, pick(m.buyers.slice(2)).key];
      const store = m.stores[extra.store ?? storeKey];
      out.push({ kind, store: store.key, buyer: extra.buyer ?? buyer, lines: goods(store, extra.lines ?? pick([1, 1, 2]), extra.name, extra.quantity), method: extra.method ?? pick(['COD', 'SANDBOX']), endAge: between(...ages), ...(extra.plan ?? {}) });
    } };
    add('awaiting', 4, [0.02, 0.1], { method: 'SANDBOX' });
    add('pending', 9, [0.3, 20]);
    add('confirmed', 4, [1, 20]);
    add('ready', 7, [1, 22]);
    add('picked', 3, [1, 6]);
    add('transit', 4, [2, 20]);
    add('delivering', 4, [0.3, 4]);
    add('failed', 3, [1, 14]);
    add('cancel_asked', 3, [0.5, 10]);
    if (light) return out;
    add('noted', 2, [2, 18]);
    add('redelivered', 2, [2, 10]);
    add('returning', 2, [3, 20]);
    add('returned_waiting', 2, [2, 20]);
    add('returned_closed', 4, [30, 400]);
    add('cancel_refused', 2, [4, 30]);
    add('cancel_accepted', 3, [20, 300]);
    add('expired', 4, [20, 500], { method: 'SANDBOX' });
    add('timeout', 2, [50, 500]);
    add('handover_timeout', 1, [60, 400]);
    add('return_asked', 4, [1, 20]);
    add('return_withdrawn', 1, [60, 300]);
    add('return_refused', 3, [10, 200]);
    add('return_booked', 3, [2, 20]);
    add('return_onway', 2, [2, 20]);
    add('return_arrived', 3, [2, 24]);
    add('return_refunded', 6, [60, 900]);
    add('return_changed_mind', 3, [60, 700]);
    add('return_partial', 3, [40, 400], { lines: 2, quantity: 2 });
    add('return_auto', 1, [10, 60]);
    add('dispute_buyer', 2, [3, 40]);
    add('dispute_store', 2, [3, 40]);
    add('dispute_store_fault', 1, [80, 300]);
    add('dispute_customer_fault', 1, [80, 300]);
    add('exchange_asked', 2, [2, 20], { lines: 1 });
    add('exchange_onway', 1, [3, 20], { lines: 1 });
    add('exchange_done', 2, [80, 500], { lines: 1 });
    add('exchange_to_refund', 1, [3, 20], { lines: 1 });
    // Mua chung nhiều Shop trong một lần thanh toán.
    for (const [buyer, keys, endAge] of [['customer.a', ['AN', 'MX', 'BM'], 5], ['customer.b', ['NT', 'UT'], 9], ['customer.a', ['AV', 'VH'], 150], ['khach.linh', ['KD', 'BM', 'VH'], 220]])
      out.push({ kind: endAge > 100 ? 'group_completed' : 'group_pending', store: keys[0], buyer, group: keys.map((k) => goods(m.stores[k], 1)), stores: keys, lines: [], method: 'COD', voucher: true, endAge });
    return out;
  }

  // ---------- Chạy một đơn ----------
  async function runPlan(plan, m) {
    const kind = plan.kind, buyer = m.buyers.find((b) => b.key === plan.buyer), me = buyer.actor, keys = plan.stores ?? [plan.store];
    if (!plan.lines.length && !plan.group) throw Error('không còn món đủ hàng');
    plan.orders = [];
    const ids = await place(plan, buyer, m, keys);
    plan.orders = ids;
    const id = ids[0], own = m.stores[plan.store].owner;
    // Mỗi địa chỉ chỉ được 600 yêu cầu/phút, nên phần chờ đọc thẳng cơ sở dữ liệu; API chỉ dùng cho thao tác thật.
    const order = async (x = id) => (await sql('M2', `SELECT o.id,o.status,o.version,(SELECT json_agg(i ORDER BY i.id) FROM order_item i WHERE i.order_id=o.id) AS items FROM "order" o WHERE o.id=$1`, [x]))[0];
    const status = (wanted, x = id, who = own) => until(() => order(x, who), (o) => o.status === wanted, `${kind} → ${wanted}`);
    if (kind === 'awaiting') { await sql('M2', `UPDATE "order" SET payment_expires_at=now()+interval '3 days' WHERE id=$1`, [id]); return; }
    if (kind === 'expired') { await sql('M2', `UPDATE "order" SET payment_expires_at=now()-interval '1 minute' WHERE id=$1`, [id]); await status('EXPIRED'); return; }
    if (plan.method === 'SANDBOX') for (const x of ids) await api('/me/wallet/pay-order', me, 'POST', { order_id: x });
    const ownerOf = (i) => m.stores[keys[i]].owner;
    const orders = await Promise.all(ids.map((x, i) => status('PENDING', x, ownerOf(i))));
    if (kind === 'pending' || kind === 'group_pending') return;
    const move = async (to_status, x = id, who = own) => api(`/store/orders/${x}/status`, who, 'PATCH', { to_status, expected_version: (await order(x, who)).version });
    if (kind === 'cancelled_buyer') return api(`/me/orders/${id}/cancel`, me, 'POST', { expected_version: orders[0].version, reason: pick(['Muốn đổi sang phân loại khác', 'Muốn nhập mã giảm giá', 'Đổi ý, không mua nữa', 'Muốn đổi địa chỉ nhận hàng', 'Tìm được nơi khác giá tốt hơn']) });
    if (kind === 'cancelled_store' || kind === 'cancelled_soldout') return api(`/store/orders/${id}/cancel`, own, 'POST', { expected_version: orders[0].version, reason: kind === 'cancelled_soldout' ? 'Sản phẩm hết hàng' : 'Người mua yêu cầu hủy đơn' });
    const late = (to, hours) => sql('M2', 'UPDATE order_status_history SET created_at=created_at-make_interval(hours=>$3) WHERE order_id=$1 AND to_status=$2', [id, to, hours]);
    // Ép quá hạn xong thì trả giờ về chỗ cũ, để bước trải thời gian giữ đúng thứ tự và đúng hạn 48, 72 giờ.
    if (kind === 'timeout') { await late('PENDING', 49); await status('CANCELLED'); await late('PENDING', -49); plan.gaps = { CANCELLED: [48.01, 48.05] }; return; }
    if (kind === 'confirmed') return move('CONFIRMED');
    if (kind === 'handover_timeout') { await move('CONFIRMED'); await late('CONFIRMED', 73); await status('CANCELLED'); await late('CONFIRMED', -73); plan.gaps = { CANCELLED: [72.01, 72.05] }; return; }
    if (kind === 'cancel_asked' || kind === 'cancel_refused' ) {
      let now = await move('CONFIRMED');
      now = await api(`/me/orders/${id}/cancel-request`, me, 'POST', { expected_version: now.version, reason: pick(['Đặt nhầm cỡ, mình muốn đặt lại', 'Mình cần gấp mà giao không kịp', 'Muốn đổi địa chỉ nhận hàng']) });
      if (kind === 'cancel_asked') return;
      await api(`/store/orders/${id}/cancel-request/decision`, own, 'POST', { expected_version: now.version, accept: false, note: 'Hàng đã đóng gói xong và đang chờ lấy, mong bạn thông cảm.' });
    }
    const shipments = (x) => sql('M2', `SELECT s.*,(SELECT c.kind FROM shipping_command c WHERE c.shipment_id=s.id AND c.status IN ('PENDING','UNKNOWN') LIMIT 1) AS pending_command FROM shipping_shipment s WHERE s.order_id=$1`, [x]);
    const parcel = (test, what, leg = 'OUTBOUND', x = id, who = own) => until(async () => (await shipments(x, who)).find((s) => s.order_id === x && s.leg === leg && s.status !== 'CANCELLED'), (s) => s && test(s), `${kind}: ${what}`);
    async function book(x = id, who = own, extra = {}, leg = 'OUTBOUND') {
      const ship = await (docks[who.store] ??= api(`/store/orders/${x}/shipping`, who)), place = ship.locations[0];
      await api(`/store/orders/${x}/shipping`, who, 'POST', { ...op(), expected_order_version: (await order(x, who)).version, pickup_location_id: place.id, expected_pickup_version: place.version, weight: Math.round(between(200, 1800)), length: 30, width: 22, height: Math.round(between(4, 16)), note: pick(['', '', 'Hàng dễ vỡ, xin nhẹ tay', 'Gọi trước khi giao']), ...(ship.pickup_dates ? { pickup_date: ship.pickup_dates[0] } : {}), ...extra });
      return parcel((s) => s.status === 'READY_FOR_PICKUP' && s.tracking_code, 'mã vận đơn', leg, x, who);
    }
    async function prepare(x = id, who = own) { if ((await order(x, who)).status === 'PENDING') await move('CONFIRMED', x, who); await move('PROCESSING', x, who); return book(x, who); }
    if (kind === 'group_completed') {
      await Promise.all(ids.map(async (x, i) => { const s = await prepare(x, ownerOf(i)); await carrier(s.id, ['ASSIGN', 'PICK_UP', 'TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVER', 'REMIT_COD']); await status('COMPLETED', x, ownerOf(i)); }));
      return;
    }
    const ship = await prepare();
    if (kind === 'cancel_refused') return;
    if (kind === 'noted') return api(`/store/orders/${id}/note`, own, 'PUT', { note: pick(['Khách quen, tặng kèm một túi vải.', 'Khách dặn giao giờ hành chính, gọi trước 15 phút.']), expected_version: (await api(`/store/orders/${id}/note`, own)).version ?? 0 });
    if (kind === 'ready') return;
    if (kind === 'cancel_accepted') {
      let now = await api(`/me/orders/${id}/cancel-request`, me, 'POST', { expected_version: (await order()).version, reason: 'Mình đặt trùng hai đơn' });
      await api(`/store/orders/${id}/cancel-request/decision`, own, 'POST', { expected_version: now.version, accept: true });
      await status('CANCELLED'); return;
    }
    // Mỗi bước là một callback riêng nên lịch sử đơn vẫn đủ mốc; chỉ cần chờ PBL6 nhận bước cuối.
    const steps = async (actions, leg = 'OUTBOUND', s = ship) => {
      const seen = { PICK_UP: 'PICKED_UP', TRANSIT: 'IN_TRANSIT', OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY', DELIVER: 'DELIVERED', FAIL: 'DELIVERY_ATTEMPT_FAILED', RECEIVE_RETURN: 'RETURNED' };
      await carrier(s.id, actions, { fail: plan.fail ?? pick(['Gọi ba lần người nhận không nghe máy', 'Người nhận hẹn giao ngày khác', 'Sai số nhà, không liên hệ được']) });
      const last = seen[actions.at(-1)];
      if (last) await parcel((p) => p.id === s.id && p.status === last, 'nhận ' + last, leg);
    };
    const trip = ['ASSIGN', 'PICK_UP', 'TRANSIT', 'OUT_FOR_DELIVERY'], stop = { picked: 2, transit: 3, delivering: 4 }[kind];
    if (stop) return steps(trip.slice(0, stop));
    if (['failed', 'redelivered', 'returning', 'returned_waiting', 'returned_closed'].includes(kind)) {
      await steps([...trip, 'FAIL']); if (kind === 'failed') return;
      const command = async (k, wanted) => { const p = await parcel((x) => !x.pending_command, 'sẵn sàng nhận lệnh'); await api(`/store/shipping/shipments/${ship.id}/commands`, own, 'POST', { ...op(), expected_version: p.version, kind: k }); await parcel((x) => x.status === wanted, wanted); };
      if (kind === 'redelivered') return command('REDELIVER', 'IN_TRANSIT');
      await command('RETURN', 'RETURNING'); if (kind === 'returning') return;
      await steps(['RECEIVE_RETURN']); if (kind === 'returned_waiting') return;
      const find = async () => (await api('/store/delivery-returns?order_id=' + id, own)).items[0];
      let row = await until(find, Boolean, 'hồ sơ giao hỏng');
      row = await api(`/store/delivery-returns/${row.id}/inspection`, own, 'POST', { ...op(), expected_version: row.version, note: 'Đủ hàng, còn nguyên tem', lines: inspect(orders[0].items, true) });
      await api(`/store/delivery-returns/${row.id}/settle`, own, 'POST', { ...op(), expected_version: row.version });
      await until(find, (r) => r.status === 'CLOSED', 'đóng hồ sơ giao hỏng'); return;
    }
    await steps([...trip, 'DELIVER']);
    if (plan.method === 'COD' && plan.endAge > 72) await steps(['REMIT_COD']);
    const finished = await status('COMPLETED');
    if (kind === 'completed') return;

    // ---------- Trả hàng ----------
    const find = async () => (await api('/store/returns?order_id=' + id, own)).items[0];
    const decide = async (body) => { const r = await find(); return api('/store/returns/' + r.id, own, 'PATCH', { expected_version: r.version, ...op(), ...body }); };
    const resolve = async (side, who, action, note, extra = {}) => { const r = await find(); return api(`/${side}/returns/${r.id}/resolution`, who, 'POST', { ...op(), expected_version: r.version, action, note, ...extra }); };
    const exchange = kind.startsWith('exchange'), mind = kind === 'return_changed_mind' || kind === 'dispute_customer_fault';
    const [reason_code, reason] = mind ? ['CHANGE_OF_MIND', 'Mình đổi ý vì đã có món tương tự, hàng còn nguyên tem mác.'] : exchange ? ['WRONG_ITEM', 'Shop gửi nhầm phân loại, mình muốn đổi đúng loại đã đặt.']
      : pick([['DAMAGED', 'Hàng bị trầy một góc khi mở hộp, mình có chụp lại.'], ['NOT_AS_DESCRIBED', 'Màu và chất liệu khác mô tả trên trang.'], ['WRONG_ITEM', 'Nhận không đúng phân loại đã đặt.'], ['DAMAGED', 'Dùng được một hôm thì hỏng, mình đã thử lại nhiều lần.']]);
    const items = kind === 'return_partial' ? [{ order_item_id: finished.items[0].id, quantity: 1 }] : undefined;
    const shot = DATA.products.find((p) => p.n === finished.items[0].product_snapshot?.title);
    const evidence = mind ? undefined : [{ content_type: 'image/webp', data_base64: (await photo(shot?.i?.[0] ?? Object.values(shot?.c ?? { x: 'tablet-coffee' })[0])).toString('base64') }];
    await api(`/me/orders/${id}/returns`, me, 'POST', { type: exchange ? 'EXCHANGE' : 'REFUND', reason, reason_code, expected_order_version: finished.version, ...(items ? { lines: items } : {}), ...(evidence ? { evidence } : {}) });
    if (kind === 'return_asked' || kind === 'exchange_asked') return;
    if (kind === 'return_withdrawn') return resolve('me', me, 'WITHDRAW', 'Mình tìm thấy phụ kiện thiếu trong hộp rồi, xin rút yêu cầu.');
    if (kind === 'return_auto') { await sql('M2', "UPDATE order_return_request SET created_at=now()-interval '49 hours' WHERE order_id=$1", [id]); await until(find, (r) => r.status === 'APPROVED', 'tự duyệt'); await sql('M2', "UPDATE order_return_request SET created_at=created_at+interval '49 hours' WHERE order_id=$1", [id]); plan.gaps = { RETURN_APPROVED: [48.01, 48.05] }; await parcel((p) => p.tracking_code, 'kiện trả', 'CUSTOMER_RETURN'); return; }
    if (kind === 'return_refused' || kind === 'dispute_buyer') {
      await decide({ status: 'REJECTED', fault_party: 'CUSTOMER', decision_note: 'Ảnh cho thấy hàng đã qua sử dụng, Shop chưa thể nhận lại.' });
      if (kind === 'dispute_buyer') await resolve('me', me, 'DISPUTE', 'Mình mới mở hộp, chưa dùng lần nào. Nhờ quản trị xem lại ảnh.');
      return;
    }
    await decide({ status: 'APPROVED', fault_party: mind ? 'CUSTOMER' : 'STORE', decision_note: mind ? 'Shop đồng ý nhận lại, phí giao ban đầu không hoàn.' : 'Shop xin lỗi vì sự cố và đồng ý xử lý.' });
    const back = await parcel((p) => p.tracking_code && p.status === 'READY_FOR_PICKUP', 'kiện trả', 'CUSTOMER_RETURN');
    if (kind === 'return_booked') return;
    await steps(['ASSIGN', 'PICK_UP', 'TRANSIT'], 'CUSTOMER_RETURN', back); if (kind === 'return_onway') return;
    await steps(['OUT_FOR_DELIVERY', 'DELIVER'], 'CUSTOMER_RETURN', back); if (kind === 'return_arrived') return;
    if (kind.startsWith('dispute')) {
      await resolve('store', own, 'DISPUTE', 'Hàng gửi về đã cắt tem và có vết bẩn, khác với ảnh người mua gửi.');
      if (kind === 'dispute_store') return;
      await decide({ status: 'RECEIVED', inspection_note: 'Đủ số lượng', inspection: inspect(finished.items, mind) });
      await until(find, (r) => r.inventory_status === 'APPLIED', 'đối chiếu kho');
      await resolve('admin', actors.admin, 'RESOLVE', mind ? 'Hàng không lỗi, người mua đổi ý. Hoàn tiền hàng, không hoàn phí giao.' : 'Ảnh lúc mở hộp cho thấy lỗi có từ trước. Hoàn đủ cho người mua.', { fault_party: mind ? 'CUSTOMER' : 'STORE' });
    } else {
      const wanted = items ? finished.items.filter((i) => i.id === items[0].order_item_id).map((i) => ({ ...i, quantity: 1 })) : finished.items;
      await decide({ status: 'RECEIVED', inspection_note: mind ? 'Còn nguyên, nhập lại kho' : 'Đã nhận đủ, đúng lỗi người mua báo', inspection: inspect(wanted, mind || exchange) });
    }
    if (kind === 'exchange_to_refund') { await until(find, (r) => r.inventory_status === 'APPLIED', 'đối chiếu kho'); return resolve('store', own, 'PROPOSE_REFUND', 'Phân loại này vừa hết hàng, Shop xin hoàn tiền cho bạn thay vì đổi.'); }
    if (exchange) {
      await until(find, (r) => r.inventory_status === 'APPLIED', 'đối chiếu kho');
      await decide({ status: 'EXCHANGE_SENT', replacements: finished.items.map((i) => ({ order_item_id: i.id, variant_id: i.variant_id })) });
      const r = await until(find, (x) => x.exchange_status === 'APPLIED', 'trừ kho hàng đổi');
      const fresh = await book(id, own, { return_request_id: r.id }, 'EXCHANGE_OUTBOUND');
      await steps(['ASSIGN', 'PICK_UP', 'TRANSIT'], 'EXCHANGE_OUTBOUND', fresh); if (kind === 'exchange_onway') return;
      await steps(['OUT_FOR_DELIVERY', 'DELIVER'], 'EXCHANGE_OUTBOUND', fresh);
      const last = await until(find, (x) => x.status === 'EXCHANGE_SENT', 'kiện đổi');
      return api(`/me/returns/${last.id}/confirm`, me, 'POST', { expected_version: last.version });
    }
    await until(find, (r) => r.status === 'COMPLETED' && r.refund_status === 'SUCCEEDED', 'hoàn tiền');
  }
  function inspect(items, good) { return items.map((i) => ({ order_item_id: i.id, received_quantity: i.quantity, resellable_quantity: good ? i.quantity : 0, damaged_quantity: good ? 0 : i.quantity, pending_quantity: 0 })); }

  /** Đặt hàng. Một món thì Mua ngay, nhiều món hoặc nhiều Shop thì qua giỏ. Mỗi người mua một lượt giỏ một lúc. */
  async function place(plan, buyer, m, keys) {
    const me = buyer.actor, lines = plan.group?.flat() ?? plan.lines;
    const run = async () => {
      let source;
      if (lines.length === 1) source = { source: 'BUY_NOW', buy_now: { product_id: lines[0].product_id, variant_id: lines[0].variant_id, quantity: lines[0].quantity } };
      else {
        for (const l of lines) await api('/cart/items', me, 'POST', { product_id: l.product_id, variant_id: l.variant_id, quantity: l.quantity });
        const cart = await list('/cart/items', me);
        source = { source: 'CART', cart_item_ids: cart.filter((c) => lines.some((l) => l.variant_id === c.variant_id)).map((c) => c.id) };
      }
      const input = { ...source, address_id: buyer.address.id, payment_methods: Object.fromEntries(keys.map((k) => [m.stores[k].id, plan.method])) };
      const total = (k) => (plan.group ? plan.group[keys.indexOf(k)] : lines).reduce((s, l) => s + l.price * l.quantity, 0);
      const usable = (scope, amount) => DATA.vouchers.find((v) => v.s === scope && !v.stop && v.from < -1 && v.to > 1 && v.min <= amount);
      const vouchers = plan.voucher ? { store_vouchers: Object.fromEntries(keys.map((k) => [m.stores[k].id, usable(k, total(k))?.code]).filter(([, c]) => c)), ...((plan.index ?? 0) % 3 === 0 && usable(null, keys.reduce((s, k) => s + total(k), 0)) ? { platform_voucher_code: usable(null, keys.reduce((s, k) => s + total(k), 0)).code } : {}) } : {};
      const attempt = async (extra) => {
        const body = { ...input, ...extra }, quote = await api('/checkout/quotes', me, 'POST', body), key = randomUUID();
        for (let n = 0; ; n++) try {
          const batch = await api('/orders/batches', me, 'POST', { ...body, quote_id: quote.quote_id, expected_payable_total_vnd: quote.payable_total_vnd }, { 'Idempotency-Key': key });
          return batch.order_ids ?? batch.orders.map((o) => o.id);
        } catch (e) { if (e.code !== 'ORDER_RECOVERY_PENDING' || n > 40) throw e; await wait(700); }
      };
      // Hết lượt voucher thì vẫn mua, không dùng mã.
      // Người khác vừa mua cùng món làm tồn kho đổi: lấy báo giá mới rồi đặt lại, như ở trang thanh toán.
      const order = async (extra) => { for (let n = 0; ; n++) try { return await attempt(extra); } catch (e) { if (e.code !== 'QUOTE_CHANGED' || n > 12) throw e; await wait(200 + Math.random() * 1200); } };
      const ids = await order(vouchers).catch((e) => { if (plan.voucher && /VOUCHER/.test(e.code ?? '')) return order({}); throw e; });
      if (keys.length === 1) return ids;
      const rows = await sql('M2', 'SELECT id,store_id FROM "order" WHERE id=ANY($1::uuid[])', [ids]);
      return keys.map((k) => rows.find((r) => r.store_id === m.stores[k].id).id);
    };
    if (lines.length === 1) return run();
    const turn = buyer.cart.catch(() => {}).then(run);
    buyer.cart = turn;
    return turn;
  }

  // ---------- Trang trí Shop, nhân viên, khóa, tạm nghỉ, giỏ, yêu thích ----------
  async function finishStores(m) {
    const admin = actors.admin, find = (k, name) => m.stores[k].items.find((p) => p.title.startsWith(name));
    const banners = { AN: ['rack-of-blank-tshirts', 'Đồ cơ bản, mặc mỗi ngày', 'Áo thun 5 màu, đủ cỡ S đến XL', 'ANNHIEN20K'], MX: ['photo-of-a-desk-and-white-corner-seating-area', 'Góc nhỏ gọn gàng', 'Đèn, kệ, cây xanh cho phòng trọ và căn hộ', 'MAYXANH8'], NT: ['strappy-dress-in-blue', 'Váy xinh cuối năm', 'May số lượng ít, có bảng số đo', 'NANGTHO25K'], AV: ['headphones-over-ear', 'Nghe hay, giá vừa', 'Thử máy trước khi gửi', 'AMVANG10'] };
    for (const [k, [name, title, subtitle, code]] of Object.entries(banners)) {
      const s = m.stores[k], bytes = await photo(name);
      const asset = await api('/store/storefront/banners', s.owner, 'POST', { client_upload_id: randomUUID(), size_bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
      const ready = await api(`/store/storefront/banners/${asset.id}/content`, s.owner, 'PUT', bytes, { 'Content-Length': String(bytes.length) });
      const hot = [...s.items].sort((a, b) => b.meta.hot - a.meta.hot).map((p) => p.id), voucher = (await list('/store/vouchers', s.owner)).find((v) => v.code === code);
      const now = await api('/store/storefront', s.owner);
      const saved = await api('/store/storefront', s.owner, 'PUT', { expected_version: now.version, content: { enabled: true, banner: { asset_id: ready.id, title, subtitle, link_type: 'ALL_PRODUCTS' }, campaign: { title: 'Mã giảm dành cho bạn', voucher_id: voucher.id, starts_at: new Date(Date.now() - DAY).toISOString(), ends_at: new Date(Date.now() + 25 * DAY).toISOString() }, groups: [{ id: randomUUID(), title: 'Chủ Shop chọn', kind: 'CURATED', product_ids: hot.slice(0, 8) }, { id: randomUUID(), title: 'Bán chạy', kind: 'BEST_SELLING', product_ids: [] }, { id: randomUUID(), title: 'Hàng mới', kind: 'NEW', product_ids: [] }] } });
      await api('/store/storefront/publish', s.owner, 'POST', { expected_version: saved.version });
    }
    // Nhân viên: hai người đang làm, một người đã khóa, lời mời chờ, thu hồi và hết hạn.
    const rights = { 'seller.a': ['AN', ['product.store.read_write', 'inventory.store.read_adjust', 'order.store.read_status_cancel'], 'ACTIVE'], 'seller.b': ['MX', ['inventory.store.read_adjust'], 'ACTIVE'], 'nv.nghi': ['AN', ['order.store.read_status_cancel'], 'LOCKED'] };
    for (const [key, [storeKey, codes, status]] of Object.entries(rights)) {
      const id = randomUUID();
      await sql('M3', "INSERT INTO store_membership(id,store_id,user_id,role,status,joined_at,version) VALUES($1,$2,$3,'SELLER',$4,now()-interval '60 days',0)", [id, m.stores[storeKey].id, actors[key].id, status]);
      await sql('M3', 'INSERT INTO membership_permission(membership_id,permission_id,granted_at,version) SELECT $1,id,now(),0 FROM permission WHERE code=ANY($2)', [id, codes]);
    }
    const invite = (email, permissions) => api('/store/staff/invitations', actors.AN, 'POST', { invited_email: email, permissions });
    await invite(actors['nv.moi'].email, ['order.store.read_status_cancel']);
    const undo = await invite('nguoi.cu@pbl6.test', ['inventory.store.read_adjust']);
    await api(`/store/staff/invitations/${undo.id ?? undo.invitation?.id}/revoke`, actors.AN, 'POST');
    const old = await invite('tre.hen@pbl6.test', ['product.store.read_write']);
    await sql('M3', "UPDATE staff_invitation SET created_at=now()-interval '20 days',expires_at=now()-interval '13 days' WHERE id=$1", [old.id ?? old.invitation?.id]);
    // Giỏ và yêu thích của tài khoản đăng nhập nhanh.
    const wish = [['customer.a', ['AN:Áo Hoodie', 'AV:Tai Nghe Bluetooth Chụp', 'MX:Đèn Bàn', 'UT:Túi Tròn', 'BP:Giày Thể Thao', 'BM:Ly Sứ', 'PC:Máy Ảnh Phim'], ['AN:Áo Khoác Jean', 'AN:Áo Sơ Mi', 'BM:Dao Múc', 'AV:Củ Sạc']], ['customer.b', ['NT:Đầm Hai Dây', 'UT:Túi Xách Nữ', 'VH:Nến Thơm Sáp', 'KD:Đầm Bé Gái Kẻ'], ['NT:Váy Boho', 'VH:Son Dưỡng']]];
    for (const [key, likes, cart] of wish) {
      for (const x of likes) { const [k, name] = x.split(':'); await api('/me/favorites/' + find(k, name).id, actors[key], 'PUT'); }
      for (const x of cart) { const [k, name] = x.split(':'), p = find(k, name), v = p.stock.find((s) => s.left > 3); await api('/cart/items', actors[key], 'POST', { product_id: p.id, variant_id: v.id, quantity: 1 }); }
    }
    for (const s of DATA.stores) {
      const store = m.stores[s.key];
      if (s.paused) { const now = await api('/store/shipping/settings', store.owner); await api('/store/shipping/settings', store.owner, 'PUT', { paused: true, pause_note: s.paused, resume_on: new Date(Date.now() + 14 * DAY).toISOString().slice(0, 10), pickup_from: now.pickup_from, pickup_to: now.pickup_to, expected_version: now.version }); }
      if (s.locked) { const row = (await list('/admin/stores?q=' + encodeURIComponent(s.name), admin))[0]; await api('/admin/stores/' + row.id, admin, 'PATCH', { status: 'LOCKED', reason: s.locked, expected_version: row.version }); }
    }
    const bad = (await list('/admin/users?q=' + encodeURIComponent(actors.khoa.email), admin))[0];
    await api('/admin/users/' + bad.id, admin, 'PATCH', { status: 'LOCKED', reason: 'Đặt nhiều đơn COD rồi không nhận hàng.', expected_version: bad.version });
    say('trang trí, nhân viên, khóa, giỏ, yêu thích');
  }

  // ---------- Trải thời gian ----------
  async function spreadTime(plans, rebuild) {
    const ids = plans.flatMap((p) => p.orders.map((id) => [id, p]));
    const events = await sql('M2', `SELECT order_id,at::text AS at,(extract(epoch FROM at)*1000)::float8 AS ms,name FROM (
        SELECT order_id,created_at at,to_status name FROM order_status_history
        UNION ALL SELECT s.order_id,e.created_at,e.status FROM shipping_event e JOIN shipping_shipment s ON s.id=e.shipment_id
        UNION ALL SELECT r.order_id,h.created_at,'RETURN_'||h.to_status FROM return_status_history h JOIN order_return_request r ON r.id=h.request_id
        UNION ALL SELECT r.order_id,h.created_at,'RETURN_OTHER' FROM return_operation_history h JOIN order_return_request r ON r.id=h.request_id
        UNION ALL SELECT c.order_id,h.created_at,'RETURN_OTHER' FROM delivery_return_history h JOIN delivery_return_case c ON c.id=h.case_id
        UNION ALL SELECT order_id,created_at,'RETURN_OTHER' FROM order_cancel_request
        UNION ALL SELECT order_id,created_at,'CREATED' FROM refund
        UNION ALL SELECT id,created_at,'CREATED' FROM "order") x WHERE order_id=ANY($1::uuid[]) ORDER BY order_id,x.at`, [ids.map(([id]) => id)]);
    const byOrder = Map.groupBy(events, (e) => e.order_id), maps = [];
    const sharedStart = new Map();
    for (const [id, plan] of ids) {
      // Mốc có khoảng chờ riêng (GAPS) luôn là một chặng, dù máy ghi chúng sát nhau; mốc khác cách nhau dưới 0,4 giây là một việc.
      const src = [], gaps = [];
      let lead = 0, last;
      const steps = Map.groupBy(byOrder.get(id), (e) => e.ms);
      for (const [ms, list] of steps) {
        const waits = list.map((e) => plan.gaps?.[e.name] ?? GAPS[e.name] ?? [0.002, 0.004]), longest = waits.reduce((a, b) => (b[1] > a[1] ? b : a)), gap = between(...longest);
        if (last !== undefined && ms - last < 400 && longest[1] < 0.1) {
          if (lead) gaps[lead] = Math.max(gaps[lead], gap);
          src.push(list[0].at); gaps.push(0.0003);
        } else { lead = src.length; src.push(list[0].at); gaps.push(lead ? gap : 0); }
        last = ms;
      }
      let end = Date.now() - plan.endAge * HOUR, span = gaps.reduce((a, b) => a + b, 0) * HOUR;
      // Các đơn của một lần mua có cùng lúc đặt; đặt hàng vào giờ người ta còn thức.
      let begin = end - span;
      if (plan.history) { const hour = (new Date(begin).getUTCHours() + 7) % 24; if (hour < 7) begin -= (hour + between(1, 9)) * HOUR; }
      if (plan.orders.length > 1) { if (sharedStart.has(plan)) begin = sharedStart.get(plan); else sharedStart.set(plan, begin); }
      let at = begin; const dst = gaps.map((g) => (at += g * HOUR));
      const over = dst.at(-1) - (Date.now() - 60e3); if (over > 0) for (let i = 0; i < dst.length; i++) dst[i] -= over;
      maps.push([id, src, dst.map((x) => new Date(x))]);
    }
    const where = {
      M2: {
        order: 't.id', ...Object.fromEntries('order_status_history order_cancel_request order_pending_cancellation order_inventory_state delivery_return_case order_return_request payment_followup refund money_movement shipping_shipment shipment c_o_d_collection voucher_redemption voucher_redemption_reversal wallet_transaction store_order_note'.split(' ').map((t) => [t, 't.order_id'])),
        delivery_return_history: '(SELECT order_id FROM delivery_return_case x WHERE x.id=t.case_id)',
        ...Object.fromEntries('return_status_history return_operation_history order_return_evidence'.split(' ').map((t) => [t, '(SELECT order_id FROM order_return_request x WHERE x.id=t.request_id)'])),
        payment_attempt: '(SELECT order_id FROM payment x WHERE x.id=t.payment_id)', payment_event: '(SELECT order_id FROM payment x WHERE x.id=t.payment_id)',
        refund_job: '(SELECT order_id FROM refund x WHERE x.id=t.refund_id)', refund_execution: '(SELECT order_id FROM refund x WHERE x.id=t.refund_id)',
        ...Object.fromEntries('shipping_event shipping_command shipping_cod_evidence shipping_exchange_receipt'.split(' ').map((t) => [t, '(SELECT order_id FROM shipping_shipment x WHERE x.id=t.shipment_id)'])),
        m2_audit: "coalesce((SELECT id FROM \"order\" x WHERE x.id=t.target_id),(SELECT order_id FROM order_return_request x WHERE x.id=t.target_id),(SELECT order_id FROM shipping_shipment x WHERE x.id=t.target_id))",
      },
      M1: { stock_movement: 't.order_id', inventory_reservation: 't.order_id', inventory_return_receipt: 't.order_id' },
    };
    const skip = ['lease_until', 'next_attempt_at', 'next_sync_at', 'payment_expires_at', 'published_at', 'provider_updated_at'];
    const warp = `CREATE FUNCTION pg_temp.warp(t timestamptz,s timestamptz[],d timestamptz[]) RETURNS timestamptz LANGUAGE plpgsql IMMUTABLE AS $$
      DECLARE n int:=array_length(s,1); BEGIN IF t IS NULL THEN RETURN NULL; END IF; IF t<=s[1] THEN RETURN d[1]-least(s[1]-t,interval '2 seconds'); END IF;
      FOR i IN 2..n LOOP IF t<=s[i] THEN RETURN d[i-1]+(d[i]-d[i-1])*(extract(epoch FROM t-s[i-1])/greatest(extract(epoch FROM s[i]-s[i-1]),0.000001)); END IF; END LOOP; RETURN d[n]+(t-s[n]); END $$`;
    for (const id of ['M2', 'M1']) {
      const q = (text, args) => sql(id, text, args);
      await q('BEGIN');
      try {
        await q(warp);
        await q('CREATE TEMP TABLE warp_map(order_id uuid PRIMARY KEY,s timestamptz[],d timestamptz[]) ON COMMIT DROP');
        for (const row of maps) await q('INSERT INTO warp_map VALUES($1,$2,$3)', row);
        const columns = await q("SELECT table_name t,column_name c FROM information_schema.columns WHERE table_schema='public' AND data_type LIKE 'timestamp%' AND table_name=ANY($1)", [Object.keys(where[id])]);
        for (const [table, link] of Object.entries(where[id])) {
          const cols = columns.filter((x) => x.t === table && !skip.includes(x.c)).map((x) => x.c);
          if (!cols.length) continue;
          await q(`ALTER TABLE "${table}" DISABLE TRIGGER USER`);
          await q(`UPDATE "${table}" t SET ${cols.map((c) => `"${c}"=pg_temp.warp(t."${c}",m.s,m.d)`).join(',')} FROM warp_map m WHERE m.order_id=${link}`);
          await q(`ALTER TABLE "${table}" ENABLE TRIGGER USER`);
        }
        if (id === 'M2') {
          await q(`UPDATE "order" o SET payment_expires_at=created_at+interval '15 minutes' FROM warp_map m WHERE m.order_id=o.id AND payment_expires_at IS NOT NULL AND status<>'AWAITING_PAYMENT'`);
          // Giờ do đơn vị giao ghi nằm ngoài trình tự trên, nên lấy lại theo đúng mốc của kiện.
          await q('UPDATE shipping_event e SET occurred_at=e.created_at FROM shipping_shipment s JOIN warp_map m ON m.order_id=s.order_id WHERE s.id=e.shipment_id');
          await q(`UPDATE shipping_shipment s SET picked_up_at=CASE WHEN s.picked_up_at IS NOT NULL THEN x.up END,delivered_at=CASE WHEN s.delivered_at IS NOT NULL THEN x.done END,
              cod_collected_at=CASE WHEN s.cod_collected_at IS NOT NULL THEN x.done END,cod_collected_recorded_at=CASE WHEN s.cod_collected_recorded_at IS NOT NULL THEN x.done END,
              cod_remitted_at=CASE WHEN s.cod_remitted_at IS NOT NULL THEN x.paid END,cod_remitted_recorded_at=CASE WHEN s.cod_remitted_recorded_at IS NOT NULL THEN x.paid END
            FROM (SELECT shipment_id,min(created_at) FILTER (WHERE status='PICKED_UP') up,max(created_at) FILTER (WHERE status='DELIVERED') done,
                least(max(created_at) FILTER (WHERE status='DELIVERED')+interval '1 day'+random()*interval '40 hours',now()-interval '20 minutes') paid FROM shipping_event GROUP BY 1) x, warp_map m
            WHERE x.shipment_id=s.id AND m.order_id=s.order_id`);
          await q(`UPDATE "order" o SET shipping_delivered_at=s.delivered_at FROM shipping_shipment s JOIN warp_map m ON m.order_id=s.order_id WHERE s.order_id=o.id AND s.leg='OUTBOUND' AND s.delivered_at IS NOT NULL AND o.shipping_delivered_at IS NOT NULL`);
          await q(`UPDATE shipping_shipment s SET pickup_date=(coalesce(picked_up_at,created_at+interval '1 day') AT TIME ZONE 'Asia/Ho_Chi_Minh')::date FROM warp_map m WHERE m.order_id=s.order_id AND s.pickup_date IS NOT NULL AND s.status<>'READY_FOR_PICKUP'`);
          // Sổ ví: số dư sau mỗi giao dịch tính lại theo thứ tự thời gian mới.
          await q(`UPDATE wallet_transaction w SET balance_after_vnd=x.b FROM (SELECT id,sum(CASE WHEN type IN ('TOPUP','REFUND') THEN amount_vnd ELSE -amount_vnd END) OVER (PARTITION BY user_id ORDER BY created_at,id) b FROM wallet_transaction WHERE status='COMPLETED') x WHERE x.id=w.id AND w.balance_after_vnd<>x.b`);
        } else if (rebuild) {
          await q("UPDATE stock_movement SET created_at=now()-interval '120 days',recorded_at=now()-interval '120 days' WHERE order_id IS NULL");
          await q("UPDATE m1_audit SET created_at=created_at-interval '119 days' WHERE target_id NOT IN (SELECT order_id FROM warp_map)");
        }
        if (id === 'M1') {
          // Sổ kho: tồn trước và sau của từng dòng tính lại theo thứ tự thời gian mới.
          await q(`WITH x AS (SELECT id,sum(delta_quantity) OVER w q,sum(delta_reserved) OVER w r,row_number() OVER w n FROM stock_movement WINDOW w AS (PARTITION BY inventory_id ORDER BY created_at,inventory_version,id))
            UPDATE stock_movement m SET quantity_before=x.q-m.delta_quantity,quantity_after=x.q,reserved_before=x.r-m.delta_reserved,reserved_after=x.r,inventory_version=x.n FROM x WHERE x.id=m.id AND m.quantity_after IS NOT NULL`);
        }
        await q('COMMIT');
      } catch (e) { await q('ROLLBACK'); throw e; }
    }
    if (rebuild) {
      await sql('M3', "UPDATE store_application SET submitted_at=now()-interval '126 days',decided_at=now()-interval '125 days' WHERE status='APPROVED'");
      await sql('M3', "UPDATE store_application SET submitted_at=now()-interval '3 days',decided_at=now()-interval '2 days' WHERE status='REJECTED'");
      await sql('M3', "UPDATE store_application SET submitted_at=now()-(row_number*interval '9 hours') FROM (SELECT id i,row_number() OVER() FROM store_application WHERE status='PENDING') x WHERE x.i=store_application.id");
      await sql('M3', "UPDATE store_membership SET joined_at=now()-interval '125 days' WHERE role<>'SELLER'");
    }
    say('trải thời gian cho ' + maps.length + ' đơn');
  }

  // ---------- Đánh giá, chat, thông báo ----------
  async function writeReviews(m, plans) {
    const used = {}, wanted = plans.filter((p) => p.orders?.length && ['completed', 'group_completed', 'return_withdrawn'].includes(p.kind));
    let written = 0;
    const jobs = [];
    for (const plan of wanted) for (const [i, id] of plan.orders.entries()) {
      // Chừa lại vài đơn chưa đánh giá để có nút Đánh giá.
      if (plan.endAge < 60 && rnd() < 0.6 || rnd() < 0.12) continue;
      jobs.push({ plan, id });
    }
    await pool(jobs, LANES, async ({ plan, id }) => {
      const me = actors[plan.buyer], order = await api('/me/orders/' + id, me);
      if (order.status !== 'COMPLETED') return;
      for (const item of order.items) {
        const meta = DATA.products.find((p) => p.n === item.product_snapshot?.title);
        const category = meta && DATA.types[meta.t].category, texts = DATA.reviews[category];
        if (!texts) continue;
        const slot = used[meta.n] ??= new Set(), free = texts.map((_, n) => n).filter((n) => !slot.has(n));
        // Hết lời khác nhau thì chỉ chấm sao, không lặp lại nguyên văn.
        const n = free.length ? free[Math.floor(rnd() * free.length)] : -1; slot.add(n);
        const [rating, body] = n < 0 ? [pick([5, 5, 4]), ''] : texts[n];
        const row = await api('/me/reviews', me, 'POST', { order_item_id: item.id, rating, ...(body ? { body } : {}) });
        const at = new Date(Math.min(Date.now() - 20 * 60e3, +new Date(Date.now() - plan.endAge * HOUR) + between(2, 70) * HOUR));
        await sql('M1', 'UPDATE review SET created_at=$2,updated_at=$2 WHERE id=$1', [row.id, at]);
        written++;
      }
    }).then((e) => { for (const [, x] of e.slice(0, 5)) console.error('Đánh giá hỏng:', x.message); if (e.length) process.exitCode = 2; });
    const [target] = await sql('M1', "SELECT r.id,r.customer_user_id FROM review r JOIN product p ON p.id=r.product_id WHERE p.title LIKE 'Củ Sạc%' OR p.title LIKE 'Cáp Sạc%' ORDER BY r.created_at LIMIT 1");
    if (target) {
      const who = Object.values(actors).find((a) => a.id === target.customer_user_id), mine = (await list('/me/reviews', who)).find((r) => r.id === target.id);
      const now = await api('/me/reviews/' + target.id, who, 'PATCH', { rating: DATA.badReview[0], body: DATA.badReview[1], expected_version: mine.version });
      await api(`/admin/reviews/${target.id}/hide`, actors.admin, 'POST', { reason: 'Rủ rê giao dịch ngoài sàn.', expected_version: now.version });
    }
    say('đánh giá: ' + written);
  }
  async function writeChats(m) {
    for (const c of DATA.chats) {
      const me = actors[c.buyer], s = m.stores[c.shop], conversation = await api('/me/conversations', me, 'POST', { store_id: s.id });
      const [recent] = await sql('M2', 'SELECT id FROM "order" WHERE customer_user_id=$1 AND store_id=$2 ORDER BY created_at DESC LIMIT 1', [me.id, s.id]);
      let at = Date.now() - c.days * DAY - (c.days ? 0 : 50 * 60e3) - between(0.1, 2) * HOUR;
      for (const [side, text, extra] of c.lines) {
        const product = extra?.sp && s.items.find((p) => p.title.startsWith(extra.sp));
        if (extra?.sp && !product) throw Error('Chat: không thấy ' + extra.sp);
        const sent = await api(`/${side === 'b' ? 'me' : 'store'}/conversations/${conversation.id}/messages`, side === 'b' ? me : s.owner, 'POST', { content: product ? `Sản phẩm: ${product.title}\n${origin}/products/${product.id}\n\n${text}` : text, client_message_id: randomUUID(), ...(extra?.don && recent ? { order_id: recent.id } : {}) });
        await sql('M3', 'UPDATE store_message SET created_at=$2 WHERE id=$1', [sent.id, new Date(at)]);
        at += between(0.7, 7) * 60e3;
      }
      await sql('M3', `UPDATE store_conversation SET created_at=$2,updated_at=(SELECT max(created_at) FROM store_message WHERE conversation_id=$1),customer_read_sequence=greatest(0,store_message_sequence-$3),store_read_sequence=greatest(0,store_message_sequence-$4),store_archived_at=CASE WHEN $5 THEN now() END WHERE id=$1`, [conversation.id, new Date(Date.now() - (c.days + 0.2) * DAY), c.unread ?? 0, c.shopUnread ?? 0, !!c.archive]);
      if (c.pin || c.mute) await api(`/me/conversations/${conversation.id}/preferences`, me, 'POST', { ...(c.pin ? { pinned: true } : {}), ...(c.mute ? { muted: true } : {}) }).catch((e) => { if (e.status !== 404 && !/Không có API/.test(e.message)) throw e; });
    }
    say('hội thoại: ' + DATA.chats.length);
  }
  /** Thông báo cũ hơn hai ngày coi như đã đọc. */
  async function quietNotifications() {
    await pool(DATA.buyers, 4, (b) => api('/me/notifications/read-all', actors[b.mail], 'POST'));
    await sql('M2', `DELETE FROM customer_notification_read r WHERE EXISTS(SELECT 1 FROM order_status_history h WHERE h.id=r.event_id AND h.created_at>now()-interval '2 days') OR EXISTS(SELECT 1 FROM return_status_history h WHERE h.id=r.event_id AND h.created_at>now()-interval '2 days') OR EXISTS(SELECT 1 FROM payment_event h WHERE h.id=r.event_id AND h.received_at>now()-interval '2 days')`);
  }
}

if (require.main === module) main().catch((e) => { console.error('Không dựng được bộ dữ liệu:', e.stack?.split('\n').slice(0, 4).join('\n')); process.exitCode = 1; });
