#!/usr/bin/env node
/** Clean base + curated catalog bootstrap (7 quick-login accounts, 2 curated stores, 32 products, base vouchers). */
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { randomUUID, createHash } = require('node:crypto');

const DATASET = 'marketplace-base-curated-2026-v1';
const idFor = (label) => {
  const h = createHash('sha256').update(DATASET + ':' + label).digest('hex');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20, 32);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const PEOPLE = [
  { key: 'admin', email: 'admin@pbl6.test', name: '[DEMO] Quản trị viên', role: 'ADMIN' },
  { key: 'customerA', email: 'customer.a@pbl6.test', name: '[DEMO] Nguyễn Minh An', role: 'CUSTOMER' },
  { key: 'customerB', email: 'customer.b@pbl6.test', name: '[DEMO] Trần Ngọc Mai', role: 'CUSTOMER' },
  { key: 'ownerA', email: 'owner.a@pbl6.test', name: '[DEMO] Chủ An Nhiên', role: 'CUSTOMER' },
  { key: 'ownerB', email: 'owner.b@pbl6.test', name: '[DEMO] Chủ Mây Xanh', role: 'CUSTOMER' },
  { key: 'staffA', email: 'seller.a@pbl6.test', name: '[DEMO] Nhân viên xử lý đơn', role: 'CUSTOMER' },
  { key: 'staffB', email: 'seller.b@pbl6.test', name: '[DEMO] Nhân viên kho', role: 'CUSTOMER' },
];
const PERMISSIONS = {
  staffA: ['product.store.read_write', 'inventory.store.read_adjust', 'order.store.read_status_cancel'],
  staffB: ['inventory.store.read_adjust'],
};

function variantsFor(p) {
  return p.sizes ? (p.colors ?? [p.color]).flatMap((color) => p.sizes.map((size) => ({ color, size }))) : [{}];
}
function detailsFor(item) {
  let dimensions = item.dimensions;
  if (item.garment_measurements_cm) {
    const measurements = item.sizes.map((size) => {
      const { chest_width, body_length, shoulder_width } = item.garment_measurements_cm[size];
      return `${size} · ${chest_width} / ${body_length} / ${shoulder_width}`;
    });
    dimensions = [item.dimensions, 'Áo trải phẳng (cm) · Ngang ngực / Dài áo / Ngang vai', ...measurements].join('\n');
  }
  return { material: item.material, dimensions, care: item.care };
}

async function main(argv = process.argv.slice(2), env = process.env) {
  if (!argv.includes('--apply')) {
    console.log(JSON.stringify({ dataset: DATASET, mode: 'PLAN_ONLY', accounts: PEOPLE.length, stores: 2, products: 32 }));
    return;
  }
  if (env.NODE_ENV === 'production' || env.DEMO_SEED_ALLOWED !== '1' || !env.SEED_PASSWORD) {
    throw Error('Explicit non-production demo configuration required');
  }

  const req = createRequire(path.resolve(env.PBL6_BACKEND_ROOT ?? process.cwd(), 'package.json'));
  const { Client } = req('pg');
  const bcrypt = req('bcryptjs');
  const bundle = req('./shared/src/contracts.runtime.generated.json');
  const catalog = JSON.parse(fs.readFileSync(env.CURATED_CATALOG_FILE ?? path.join(__dirname, '../data/marketplace-catalog.json'), 'utf8'));

  async function db(id, fn) {
    const c = new Client({ connectionString: env[id + '_DATABASE_URL'] });
    await c.connect();
    try {
      return await fn(c);
    } finally {
      await c.end();
    }
  }

  const actors = {};
  await db('M3', async (c) => {
    await c.query('BEGIN');
    try {
      for (const code of ['CUSTOMER', 'ADMIN']) {
        await c.query("INSERT INTO role(id,code,scope,status) VALUES($1,$2,'GLOBAL','ACTIVE') ON CONFLICT DO NOTHING", [randomUUID(), code]);
      }
      await c.query("INSERT INTO permission(id,code,resource,action) VALUES($1,'platform.admin','platform','admin') ON CONFLICT(code) DO NOTHING", [randomUUID()]);
      await c.query("INSERT INTO role_permission(role_id,permission_id) SELECT r.id,p.id FROM role r CROSS JOIN permission p WHERE r.code='ADMIN' AND p.code='platform.admin' ON CONFLICT DO NOTHING");

      const hash = await bcrypt.hash(env.SEED_PASSWORD, 10);
      for (const person of PEOPLE) {
        let user = (await c.query('SELECT id,password_hash,status FROM "user" WHERE email=$1', [person.email])).rows[0];
        if (!user) {
          user = { id: randomUUID(), password_hash: hash, status: 'ACTIVE' };
          await c.query(
            'INSERT INTO "user"(id,email,password_hash,status,created_at,version,email_verified_at) VALUES($1,$2,$3,\'ACTIVE\',now(),0,now())',
            [user.id, person.email, hash]
          );
          await c.query(
            'INSERT INTO customer_profile(id,user_id,display_name,updated_at) VALUES($1,$2,$3,now())',
            [randomUUID(), user.id, person.name]
          );
        }
        await c.query(
          'INSERT INTO user_role(user_id,role_id,granted_at) SELECT $1,id,now() FROM role WHERE code=$2 ON CONFLICT DO NOTHING',
          [user.id, person.role]
        );
        actors[person.key] = { ...person, id: user.id };
      }
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    }
  });

  const routes = Object.values(bundle.operations)
    .filter((r) => !r.internal)
    .sort((a, b) => (a.route.match(/\{|:/g)?.length ?? 0) - (b.route.match(/\{|:/g)?.length ?? 0));
  const matchRoute = (template, value) =>
    new RegExp('^' + template.replace(/\{[^}]+\}|:[^/]+/g, '[^/]+') + '$').test(value);

  async function api(route, actor, method = 'GET', body, key) {
    const pathname = route.split('?')[0];
    const record = routes.find((r) => r.method === method && matchRoute(r.route, pathname));
    if (!record) throw Error('Unmapped ' + method + ' ' + pathname);
    const base = env[record.service + '_API_URL'] ?? `http://${record.service.toLowerCase()}:${{ M1: 3101, M2: 3102, M3: 3103, M4: 3104 }[record.service]}/api/v1`;
    await wait(50);
    for (let attempt = 0; ; attempt++) {
      const r = await fetch(base + route, {
        method,
        signal: AbortSignal.timeout(20000),
        headers: {
          'Content-Type': 'application/json',
          ...(actor?.access ? { Authorization: 'Bearer ' + actor.access } : {}),
          ...(actor?.store ? { 'X-Store-Context': actor.store } : {}),
          ...(key ? { 'Idempotency-Key': key } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const result = r.status === 204 ? undefined : await r.json().catch(() => ({}));
      const delay = Number(r.headers.get('Retry-After'));
      if (r.status === 429 && delay > 0 && delay <= 60 && attempt < 4) {
        await wait((delay + 1) * 1000);
        continue;
      }
      if (!r.ok) throw Error(method + ' ' + pathname + ': ' + r.status + ' ' + (result?.code || result?.message || ''));
      return result;
    }
  }

  async function list(route, actor) {
    const out = [];
    for (let page = 1; ; page++) {
      const r = await api(route + (route.includes('?') ? '&' : '?') + `page=${page}&size=100`, actor);
      out.push(...(r.items ?? []));
      if (!r.items?.length || out.length >= r.total) return out;
    }
  }

  async function login(actor) {
    const auth = await api('/auth/login', undefined, 'POST', { email: actor.email, password: env.SEED_PASSWORD, client_type: 'MOBILE' });
    actor.access = auth.access_token;
    actor.refresh = auth.refresh_token;
    actor.store = auth.context.store_membership?.store_id;
  }

  for (const actor of Object.values(actors)) await login(actor);

  const address = (label, line) => ({
    recipient_name: label,
    phone: '0900000000',
    line1: line,
    ward: 'Phường A',
    district: 'Quận B',
    city: 'Huế',
  });

  // Default customer addresses
  for (const key of ['A', 'B']) {
    const c = actors['customer' + key];
    const rows = await list('/me/addresses', c);
    if (!rows.length) {
      await api('/me/addresses', c, 'POST', { ...address(c.name.replace('[DEMO] ', ''), '123 Đường Minh Họa'), is_default: true });
    }
  }

  // Categories & Product Types
  const categories = {};
  const types = {};
  for (const name of catalog.categories) {
    let row = (await list('/categories', actors.admin)).find((c) => c.name === name);
    if (!row) row = await api('/admin/categories', actors.admin, 'POST', { name });
    categories[name] = row.id;

    let type = (await list('/product-types', actors.admin)).find((t) => t.name === 'Danh mục · ' + name);
    if (!type) type = await api('/admin/product-types', actors.admin, 'POST', { name: 'Danh mục · ' + name, category_id: row.id });
    const defs = [
      { code: 'color', name: 'Màu sắc', variant_axis: name === 'Thời trang' },
      { code: 'material', name: 'Chất liệu' },
      { code: 'dimensions', name: 'Quy cách' },
      { code: 'care', name: 'Bảo quản' },
      ...(name === 'Thời trang' ? [{ code: 'size', name: 'Kích cỡ', variant_axis: true, allowed_values: ['S', 'M', 'L', 'XL'] }] : []),
    ];
    for (const def of defs) {
      if (!type.attribute_definitions?.some((d) => d.code === def.code)) {
        await api('/admin/attribute-definitions', actors.admin, 'POST', { ...def, product_type_id: type.id, data_type: 'STRING', required: true });
      }
    }
    types[name] = type.id;
  }

  const baseOrigin = (env.DEMO_PUBLIC_ORIGIN ?? 'https://demo.congnguyen.me').replace(/\/$/, '');

  // 2 Curated Stores + Staff + 32 Products + Store Vouchers
  for (const [i, key] of ['A', 'B'].entries()) {
    const owner = actors['owner' + key];
    const storeInfo = catalog.stores[key];
    let apps = await list('/me/store-applications', owner);
    let app = apps.find((x) => x.proposed_name === storeInfo.name);
    if (!app) app = await api('/me/store-applications', owner, 'POST', { proposed_name: storeInfo.name, contact: owner.email });
    if (app.status === 'PENDING') {
      await api('/admin/store-applications/' + app.id, actors.admin, 'PATCH', { status: 'APPROVED', expected_version: app.version });
    }
    await login(owner);
    let store = await api('/store', owner);
    if (store.name !== storeInfo.name || store.description !== storeInfo.description || !store.return_address) {
      store = await api('/store', owner, 'PATCH', {
        expected_version: store.version,
        name: storeInfo.name,
        description: storeInfo.description,
        shipping_fee_vnd: i ? 30000 : 20000,
        return_address: address('Kho nhận trả ' + storeInfo.name, '456 Đường Minh Họa, cổng kiểm hàng C'),
      });
    }

    const locations = (await api('/admin/shipping/locations', actors.admin)).items;
    if (!locations.some((p) => p.store_id === store.id && p.enabled)) {
      await api('/admin/shipping/platform/locations', actors.admin, 'POST', {
        id: idFor('pickup:' + key),
        store_id: store.id,
        name: '[DEMO] Kho ' + storeInfo.name,
        address: address('[DEMO] Kho ' + storeInfo.name, '456 Đường Minh Họa'),
        enabled: true,
        expected_version: 0,
      });
    }

    const staff = actors['staff' + key];
    await db('M3', async (c) => {
      let m = (await c.query('SELECT id,store_id,role FROM store_membership WHERE user_id=$1', [staff.id])).rows[0];
      if (!m) {
        m = { id: randomUUID() };
        await c.query("INSERT INTO store_membership(id,store_id,user_id,role,status,joined_at,version) VALUES($1,$2,$3,'SELLER','ACTIVE',now(),0)", [m.id, store.id, staff.id]);
      }
      for (const code of PERMISSIONS[staff.key]) {
        await c.query('INSERT INTO membership_permission(membership_id,permission_id,granted_at,version) SELECT $1,id,now(),0 FROM permission WHERE code=$2 ON CONFLICT DO NOTHING', [m.id, code]);
      }
    });

    const old = await list('/store/products', owner);
    for (const item of catalog.products.filter((p) => p.store === key)) {
      let product = old.find((p) => p.variants?.some((v) => v.sku === item.id + '-001'));
      const values = variantsFor(item);
      const attrs = { color: item.color, ...detailsFor(item), ...(item.sizes ? { size: item.sizes[0] } : {}) };
      if (!product) {
        product = await api('/store/products', owner, 'POST', {
          title: item.title,
          description: item.description,
          product_type_id: types[item.category],
          attributes: attrs,
          status: 'ACTIVE',
          variants: values.map((v, idx) => ({
            sku: item.id + '-' + String(idx + 1).padStart(3, '0'),
            price_vnd: item.price_vnd + (item.sizes && v.size === 'XL' ? 10000 : 0),
            variant_values: v,
            is_default: idx === 0,
          })),
        });
      }
      const balance = await list('/store/inventory?product_id=' + product.id, owner);
      for (const [idx, v] of product.variants.entries()) {
        const row = balance.find((b) => b.variant_id === v.id);
        if (!row) continue;
        const initial = item.id === 'AN-TS01' ? (idx === 11 ? 0 : idx === 10 ? 1 : 24) : ['AN-HB02', 'MX-HP04'].includes(item.id) ? 1 : item.id === 'MX-SH01' ? 0 : 12 + (catalog.products.indexOf(item) % 17);
        if (row.version === 0 && initial) {
          await api('/store/inventory/adjustments', owner, 'POST', {
            variant_id: v.id,
            delta_quantity: initial,
            expected_version: 0,
            operation_id: idFor('stock:' + v.id),
            reason: 'Nhập tồn kho ban đầu · ' + item.id,
          });
        }
      }
      if (item.colors) {
        for (const [colorIdx, color] of item.colors.entries()) {
          for (const variant of product.variants.filter((v) => v.variant_values.color === color)) {
            await api('/store/products/' + product.id + '/images', owner, 'POST', {
              image_url: baseOrigin + '/catalog/' + item.photos[colorIdx] + '.webp',
              variant_id: variant.id,
              position: colorIdx,
            });
          }
        }
      } else {
        for (const [idx, photo] of item.photos.entries()) {
          await api('/store/products/' + product.id + '/images', owner, 'POST', {
            image_url: baseOrigin + '/catalog/' + photo + '.webp',
            position: idx,
          });
        }
      }
    }

    const code = 'DEMO-' + key + '-10K';
    if (!(await list('/store/vouchers', owner)).some((v) => v.code === code)) {
      await api('/store/vouchers', owner, 'POST', {
        code,
        scope: 'STORE',
        discount_type: 'FIXED',
        discount_value: 10000,
        min_goods_vnd: 100000,
        starts_at: new Date(Date.now() - 60000).toISOString(),
        ends_at: new Date(Date.now() + 365 * 86400000).toISOString(),
        usage_limit: 300,
        per_customer_limit: 50,
      });
    }
  }

  if (!(await list('/admin/vouchers', actors.admin)).some((v) => v.code === 'DEMO-SAN-5K')) {
    await api('/admin/vouchers', actors.admin, 'POST', {
      code: 'DEMO-SAN-5K',
      scope: 'PLATFORM',
      discount_type: 'FIXED',
      discount_value: 5000,
      min_goods_vnd: 100000,
      starts_at: new Date(Date.now() - 60000).toISOString(),
      ends_at: new Date(Date.now() + 365 * 86400000).toISOString(),
      usage_limit: 500,
      per_customer_limit: 50,
    });
  }

  console.log(JSON.stringify({ status: 'PASS', dataset: DATASET, accounts: PEOPLE.length, stores: 2, products: 32 }));
}

if (require.main === module) {
  main().catch((e) => {
    console.error('Base curated seed failed:', e.message);
    process.exitCode = 1;
  });
}
