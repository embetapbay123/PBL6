#!/usr/bin/env node
/** Add catalog, COD purchases and visibly synthetic reviews to the isolated demo. */
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync, renameSync } = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');

const dataset = 'marketplace-assortment-2026-v1';
const shops = {
  A: { name: 'An Nhiên Studio', email: 'owner.a@pbl6.test' },
  B: { name: 'Mây Xanh Living', email: 'owner.b@pbl6.test' },
};
const buyers = ['Lan', 'Minh', 'Trang', 'Huy'].map((name, i) => ({
  email: `assortment26.customer.${i + 1}@pbl6.test`, name: `[DEMO] ${name}`,
}));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function idFor(label) {
  const h = createHash('sha256').update(`${dataset}:${label}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function createPlan(catalog) {
  const { products } = catalog;
  assert.equal(catalog.dataset, dataset);
  assert.equal(products.length, 32);
  for (const field of ['key', 'title', 'photo']) {
    assert.equal(new Set(products.map(p => p[field])).size, products.length, `Duplicate ${field}`);
  }
  const typeKinds = new Map();
  for (const item of products) {
    assert(shops[item.store] && /^[A-Z0-9-]+$/.test(item.key), `Invalid product: ${item.key}`);
    assert(/^[a-z0-9-]+$/.test(item.photo));
    assert(Number.isInteger(item.price_vnd) && item.price_vnd > 0);
    assert(item.material && item.care && item.description && item.review);
    if (item.sizes) {
      const columnCount = item.labels.split(' / ').length;
      assert(item.fit && item.sizes.length >= 2 && new Set(item.sizes).size === item.sizes.length);
      assert.deepEqual(Object.keys(item.measurements_cm).sort(), [...item.sizes].sort());
      for (const size of item.sizes) {
        const row = item.measurements_cm[size];
        assert(row.length === columnCount && row.every(n => Number.isFinite(n) && n > 0));
      }
    } else assert(/\d/.test(item.dimensions));
    const typeKey = `${item.category}/${item.type}`;
    if (typeKinds.has(typeKey)) assert.equal(typeKinds.get(typeKey), Boolean(item.sizes));
    typeKinds.set(typeKey, Boolean(item.sizes));
  }
  const orders = [];
  for (const store of Object.keys(shops)) {
    const own = products.filter(p => p.store === store);
    const firstBuyer = orders.length % buyers.length;
    for (let i = 0; i < own.length; i += 4) {
      const lines = own.slice(i, i + 4).map((p, j) => ({ key: p.key, quantity: 1 + (i + j * 2) % 3 }));
      orders.push({ key: `${store}-${i / 4 + 1}`, store, lines, buyer: orders.length % buyers.length });
    }
    orders.push({ key: `${store}-repeat`, store, repeat: true, buyer: (firstBuyer + 2) % buyers.length,
      lines: own.slice(0, 4).map((p, i) => ({ key: p.key, quantity: 1 + i % 2 })) });
  }
  return { products, orders, reviews: orders.reduce((n, order) => n + order.lines.length, 0),
    units: orders.reduce((n, order) => n + order.lines.reduce((sum, line) => sum + line.quantity, 0), 0) };
}

function specs(item) {
  if (!item.sizes) return item.dimensions;
  const header = `${item.labels} (cm)`;
  return [item.fit, header, ...item.sizes.map(size => `${size} · ${item.measurements_cm[size].join(' / ')}`)].join('\n');
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const [mode = '--plan', reportPath] = argv;
  assert(['--plan', '--apply'].includes(mode) && argv.length <= 2 && (mode !== '--apply' || reportPath), 'Expected --plan or --apply REPORT');
  const data = JSON.parse(readFileSync(env.CURATED_CATALOG_FILE ?? path.join(__dirname, '../data/marketplace-assortment-2026.json'), 'utf8'));
  const plan = createPlan(data);
  const totals = { dataset, products: plan.products.length, orders: plan.orders.length, reviews: plan.reviews, units: plan.units };
  if (mode === '--plan') { console.log(JSON.stringify(totals)); return; }

  assert(env.DEMO_SEED_ALLOWED === '1' && env.NODE_ENV !== 'production' && env.SEED_PASSWORD, 'Expected isolated demo');
  assert(env.DELIVERY_API_URL === 'http://delivery:3110' && env.DELIVERY_API_KEY && env.DELIVERY_OPERATOR_PASSWORD, 'Expected internal Delivery demo');
  for (const service of ['M1', 'M2', 'M3']) {
    const db = new URL(env[`${service}_DATABASE_URL`]);
    assert(db.hostname === 'postgres' && db.pathname === `/${service.toLowerCase()}`, `Unexpected demo database for ${service}`);
  }
  const requireBackend = createRequire(path.join(env.PBL6_BACKEND_ROOT ?? process.cwd(), 'package.json'));
  const { Client } = requireBackend('pg');
  const bcrypt = requireBackend('bcryptjs');
  const report = { ...totals, status: 'RUNNING', listings: [], purchases: [], feedback: [] };
  function save() {
    writeFileSync(`${reportPath}.tmp`, JSON.stringify(report, null, 2) + '\n');
    renameSync(`${reportPath}.tmp`, reportPath);
  }
  async function db(service, query, args = []) {
    const client = new Client({ connectionString: env[`${service}_DATABASE_URL`] });
    await client.connect();
    try { return (await client.query(query, args)).rows; } finally { await client.end(); }
  }

  const sessions = [];
  const services = { m1: 'http://m1:3101', m2: 'http://m2:3102', m3: 'http://m3:3103' };
  async function api(service, route, actor, method = 'GET', body, key) {
    const headers = { 'Content-Type': 'application/json' };
    if (actor?.token) headers.Authorization = `Bearer ${actor.token}`;
    if (actor?.store) headers['X-Store-Context'] = actor.store;
    if (key) headers['Idempotency-Key'] = key;
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(`${services[service]}/api/v1${route}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000),
      });
      const value = await response.json().catch(() => ({}));
      if (response.ok) return value;
      const delay = Number(response.headers.get('Retry-After'));
      if (response.status === 429 && delay > 0 && delay <= 60 && attempt < 2) {
        await wait((delay + 1) * 1000);
        continue;
      }
      if (value.code === 'ORDER_RECOVERY_PENDING' && key && attempt < 25) { await wait(1000); continue; }
      throw Error(`${method} ${route.split('?')[0]}: ${response.status} ${value.code ?? ''}`);
    }
  }
  async function list(service, route, actor) {
    const rows = [];
    for (let page = 1; ; page++) {
      const result = await api(service, `${route}${route.includes('?') ? '&' : '?'}size=100&page=${page}`, actor);
      rows.push(...result.items);
      if (!result.items.length || rows.length >= result.total) return rows;
    }
  }
  async function login(email) {
    const auth = await api('m3', '/auth/login', null, 'POST', { email, password: env.SEED_PASSWORD, client_type: 'MOBILE' });
    const actor = { id: auth.context.user_id, token: auth.access_token, store: auth.context.store_membership?.store_id, refresh: auth.refresh_token };
    sessions.push(actor);
    return actor;
  }

  let deliveryCookie;
  async function delivery(route, method = 'GET', body) {
    const headers = { 'Content-Type': 'application/json' };
    if (route.startsWith('/ops/')) {
      if (deliveryCookie) headers.Cookie = deliveryCookie;
    } else headers.Authorization = `Bearer ${env.DELIVERY_API_KEY}`;
    const response = await fetch(env.DELIVERY_API_URL + route, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
    const value = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(`Delivery ${method} ${route.split('/actions')[0]}: ${response.status} ${value.code ?? ''}`);
    if (route === '/ops/api/login') deliveryCookie = response.headers.get('set-cookie')?.split(';')[0];
    return value;
  }

  async function createBuyers() {
    const [role] = await db('M3', "SELECT id FROM role WHERE code='CUSTOMER' AND status='ACTIVE'");
    assert(role, 'Missing CUSTOMER role');
    const hash = await bcrypt.hash(env.SEED_PASSWORD, 10);
    const actors = [];
    for (const fixture of buyers) {
      const id = idFor(fixture.email);
      const [existing] = await db('M3', 'SELECT u.id,u.status,p.display_name FROM "user" u LEFT JOIN customer_profile p ON p.user_id=u.id WHERE u.email=$1', [fixture.email]);
      if (existing) assert(existing.id === id && existing.status === 'ACTIVE' && existing.display_name === fixture.name, 'Synthetic buyer identity differs');
      else {
        await db('M3', `WITH created AS (
          INSERT INTO "user" (id,email,password_hash,status,email_verified_at,created_at,version)
          VALUES ($1,$2,$3,'ACTIVE',now(),now(),0) RETURNING id
        ), profile AS (
          INSERT INTO customer_profile (id,user_id,display_name,updated_at)
          SELECT $4,id,$5,now() FROM created
        ) INSERT INTO user_role (user_id,role_id,granted_at) SELECT id,$6,now() FROM created`,
        [id, fixture.email, hash, idFor(`profile:${id}`), fixture.name, role.id]);
      }
      const actor = await login(fixture.email);
      const addresses = await list('m3', '/me/addresses', actor);
      actor.address = addresses[0] ?? await api('m3', '/me/addresses', actor, 'POST', {
        recipient_name: fixture.name, phone: '0900000000', line1: '123 Đường Mẫu, khu dân cư minh họa',
        ward: 'Phường A', district: 'Quận B', city: 'Huế', is_default: true,
      });
      actor.reviewed = new Map((await list('m1', '/me/reviews', actor)).map(r => [r.order_item_id, r]));
      actors.push(actor);
    }
    return actors;
  }

  async function catalogTypes(admin) {
    const categories = await list('m1', '/categories', admin);
    const available = await list('m1', '/product-types', admin);
    const types = new Map();
    for (const item of plan.products) {
      const typeKey = `${item.category}/${item.type}`;
      if (types.has(typeKey)) continue;
      const category = categories.find(c => c.name === item.category);
      assert(category, `Missing category: ${item.category}`);
      const name = `${item.type} · Tuyển chọn demo`;
      const type = available.find(t => t.name === name && t.category_id === category.id)
        ?? await api('m1', '/admin/product-types', admin, 'POST', { name, category_id: category.id });
      const definitions = [
        { code: 'color', name: 'Màu sắc', variant_axis: Boolean(item.sizes) },
        ...(item.sizes ? [{ code: 'size', name: 'Kích cỡ', variant_axis: true }] : []),
        { code: 'material', name: 'Chất liệu' }, { code: 'dimensions', name: 'Quy cách' }, { code: 'care', name: 'Bảo quản' },
      ];
      for (const def of definitions) {
        if (!type.attribute_definitions?.some(d => d.code === def.code)) {
          await api('m1', '/admin/attribute-definitions', admin, 'POST', { ...def, product_type_id: type.id, data_type: 'STRING', required: true });
        }
      }
      types.set(typeKey, type.id);
    }
    return types;
  }

  async function publishProducts(stores, types, origin) {
    const catalog = new Map();
    for (const [storeKey, store] of Object.entries(stores)) {
      const listings = await list('m1', '/store/products', store.owner);
      for (const item of plan.products.filter(p => p.store === storeKey)) {
        const prefix = `EN26-${item.key}-`;
        const variants = (item.sizes ?? [null]).map((size, i) => ({ sku: `${prefix}${String(i + 1).padStart(3, '0')}`,
          price_vnd: item.price_vnd, variant_values: size ? { color: item.color, size } : {}, is_default: i === 0 }));
        const attributes = { color: item.color, material: item.material, dimensions: specs(item), care: item.care,
          ...(item.sizes ? { size: item.sizes[0] } : {}) };
        const typeId = types.get(`${item.category}/${item.type}`);
        const found = listings.find(p => p.variants?.some(v => v.sku === variants[0].sku));
        if (!found) assert(!listings.some(p => p.title === item.title), `Unexpected title already listed: ${item.title}`);
        const product = found ?? await api('m1', '/store/products', store.owner, 'POST', {
          title: item.title, description: item.description, product_type_id: typeId, attributes, status: 'ACTIVE', variants,
        });
        assert(product.title === item.title && product.product_type_id === typeId && product.status === 'ACTIVE', `Listing drift: ${item.key}`);
        assert.deepEqual(product.variants.map(v => v.sku).sort(), variants.map(v => v.sku).sort());
        const image_url = `${origin}/catalog/${item.photo}.webp`;
        if (!product.images?.some(image => image.image_url === image_url && !image.variant_id)) {
          await api('m1', `/store/products/${product.id}/images`, store.owner, 'POST', { image_url, position: 0 });
        }
        const inventory = await list('m1', `/store/inventory?product_id=${product.id}`, store.owner);
        for (const [index, variant] of [...product.variants].sort((a, b) => a.sku.localeCompare(b.sku)).entries()) {
          const row = inventory.find(i => i.variant_id === variant.id);
          assert(row, `Missing inventory: ${variant.sku}`);
          if (row.version === 0) await api('m1', '/store/inventory/adjustments', store.owner, 'POST', {
            variant_id: variant.id, delta_quantity: 18 + (catalog.size + index * 3) % 19, expected_version: 0,
            operation_id: idFor(`stock:${variant.sku}`), reason: '[DEMO] Tồn đầu của sản phẩm mẫu',
          });
        }
        catalog.set(item.key, { item, product });
        report.listings.push({ key: item.key, id: product.id, title: item.title });
        save();
      }
      console.log(`Catalog: ${catalog.size}/${plan.products.length}`);
    }
    return catalog;
  }

  async function waitFor(load, ready, message) {
    for (let i = 0; i < 100; i++) {
      const current = await load();
      if (ready(current)) return current;
      await wait(700);
    }
    throw Error(message);
  }

  async function purchase(order, buyer, store, catalog) {
    const key = idFor(`purchase:${order.key}`);
    const [prior] = await db('M2', 'SELECT phase,response_json FROM checkout_attempt WHERE customer_user_id=$1 AND key=$2', [buyer.id, key]);
    let batch = prior?.response_json;
    if (prior) assert(prior.phase === 'COMMITTED' && batch?.orders, `Unresolved checkout: ${order.key}`);
    else {
      const items = order.lines.map((line, i) => {
        const { product } = catalog.get(line.key);
        const variants = [...product.variants].sort((a, b) => a.sku.localeCompare(b.sku));
        const variant = variants[(i + (order.repeat ? 1 : 0)) % variants.length];
        return { product_id: product.id, variant_id: variant.id, quantity: line.quantity };
      });
      const cart = await list('m2', '/cart/items', buyer);
      assert(cart.every(row => items.some(item => item.variant_id === row.variant_id && item.quantity === row.quantity)), `Unexpected items in fixture cart: ${order.key}`);
      for (const item of items) {
        if (!cart.some(row => row.variant_id === item.variant_id)) await api('m2', '/cart/items', buyer, 'POST', item);
      }
      const rows = await list('m2', '/cart/items', buyer);
      assert.equal(rows.length, items.length);
      const request = { source: 'CART', cart_item_ids: rows.map(r => r.id), address_id: buyer.address.id,
        payment_methods: { [store.id]: 'COD' } };
      const quote = await api('m2', '/checkout/quotes', buyer, 'POST', request);
      assert(quote.stores?.length === 1 && quote.stores[0].store_id === store.id, 'Unexpected quoted store');
      if (quote.stores[0].shipping_mode) assert.equal(quote.stores[0].shipping_mode, 'PLATFORM');
      batch = await api('m2', '/orders/batches', buyer, 'POST', { ...request, quote_id: quote.quote_id,
        expected_payable_total_vnd: quote.payable_total_vnd }, key);
    }
    assert.equal(batch.orders.length, 1);
    const id = batch.orders[0].id;
    const load = () => api('m2', `/me/orders/${id}`, buyer);
    let current = await waitFor(load, o => !['PREPARING', 'RECOVERING'].includes(o.status), `Order ${order.key} did not reconcile`);
    assert(current.shipping_mode === 'PLATFORM' && current.payment_method === 'COD', 'Unexpected checkout mode');
    if (current.status === 'COMPLETED') return current;
    for (const [from, to] of [['PENDING', 'CONFIRMED'], ['CONFIRMED', 'PROCESSING']]) {
      if (current.status === from) {
        await api('m2', `/store/orders/${id}/status`, store.owner, 'PATCH', { expected_version: current.version, to_status: to });
        current = await load();
      }
    }
    const shippingRoute = `/store/orders/${id}/shipping`;
    const findShipment = async () => (await api('m2', shippingRoute, store.owner)).items.find(s => s.leg === 'OUTBOUND' && s.status !== 'CANCELLED');
    if (!await findShipment()) await api('m2', shippingRoute, store.owner, 'POST', {
      operation_id: idFor(`shipment:${id}`), expected_order_version: current.version, pickup_location_id: store.pickup,
      weight: 1500, length: 35, width: 25, height: 20, note: '[DEMO] Kiện hàng mẫu PBL6',
    });
    const shipment = await waitFor(findShipment, s => Boolean(s?.tracking_code), `No tracking for ${order.key}`);
    const parcelRef = `pbl6-${shipment.id}`;
    let parcel = await delivery(`/api/v1/parcels/${parcelRef}`);
    const action = async (kind, extra = {}) => {
      parcel = await delivery(`/ops/api/parcels/${parcelRef}/actions`, 'POST', { operation_id: idFor(`delivery:${id}:${kind}`),
        expected_version: parcel.version, action: kind, note: '[DEMO] Giao nhận mô phỏng', ...extra });
    };
    if (!parcel.courier_name) await action('ASSIGN', { courier_name: '[DEMO] Shipper PBL6' });
    if (parcel.status === 'READY_FOR_PICKUP') await action('PICK_UP');
    if (['PICKED_UP', 'IN_TRANSIT'].includes(parcel.status)) await action('OUT_FOR_DELIVERY');
    if (parcel.status === 'OUT_FOR_DELIVERY') await action('DELIVER', { collected_vnd: parcel.cod_amount });
    assert.equal(parcel.status, 'DELIVERED');
    if (parcel.cod_amount > 0 && !parcel.remitted_at) await action('REMIT_COD');
    return waitFor(load, o => o.status === 'COMPLETED' && o.payment_status === 'SUCCEEDED', `Delivery did not reconcile ${order.key}`);
  }

  save();
  try {
    const origin = 'https://demo.congnguyen.me';
    for (const { photo } of plan.products) {
      const response = await fetch(`${env.DEMO_MEDIA_ORIGIN ?? origin}/catalog/${photo}.webp`, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
      assert(response.ok && response.headers.get('content-type')?.includes('image/'), `Missing photo: ${photo}`);
    }
    const admin = await login('admin@pbl6.test');
    const stores = {};
    const locations = (await api('m2', '/admin/shipping/locations', admin)).items;
    await delivery('/ops/api/login', 'POST', { password: env.DELIVERY_OPERATOR_PASSWORD });
    for (const [key, shop] of Object.entries(shops)) {
      const owner = await login(shop.email);
      const store = await api('m3', '/store', owner);
      assert.equal(store.name, shop.name);
      const existing = locations.filter(l => l.store_id === store.id);
      let location = existing.find(l => l.enabled && l.provider === 'PLATFORM');
      if (!location) {
        assert.equal(existing.length, 0, `Store already has a different pickup configuration: ${shop.name}`);
        location = await api('m2', '/admin/shipping/platform/locations', admin, 'POST', {
          id: idFor(`pickup:${key}`), store_id: store.id, name: `[DEMO] Kho ${shop.name}`, enabled: true, expected_version: 0,
          address: { recipient_name: `[DEMO] ${shop.name}`, phone: '0900000000', line1: '123 Đường Mẫu',
            ward: 'Phường A', district: 'Quận B', city: 'Huế' },
        });
      }
      assert(location.enabled && location.provider === 'PLATFORM', `Unexpected pickup: ${shop.name}`);
      stores[key] = { id: store.id, owner, pickup: location.id };
    }
    const actors = await createBuyers();
    const catalog = await publishProducts(stores, await catalogTypes(admin), origin);
    for (const [index, order] of plan.orders.entries()) {
      const buyer = actors[order.buyer];
      const completed = await purchase(order, buyer, stores[order.store], catalog);
      assert.equal(completed.items.length, order.lines.length);
      report.purchases.push({ key: order.key, id: completed.id, status: completed.status });
      for (const [i, line] of order.lines.entries()) {
        const { item, product } = catalog.get(line.key);
        const bought = completed.items.find(row => row.product_id === product.id);
        assert(bought && bought.quantity === line.quantity, `Unexpected purchased item: ${line.key}`);
        const rating = [5, 4, 5, 4, 3, 5, 4][(index + i * 2) % 7];
        const message = order.repeat ? ['Dễ đối chiếu thông số trước khi chọn.', 'Mẫu nhìn đúng với ảnh. Bao gói gọn.', 'Phần mô tả chi tiết hữu ích khi lựa chọn.', 'Hàng mẫu đóng gói ổn, kích thước phù hợp nhu cầu.'][i] : item.review;
        const review = buyer.reviewed.get(bought.id) ?? await api('m1', '/me/reviews', buyer, 'POST', {
          order_item_id: bought.id, rating, body: `[DEMO] ${message}`,
        });
        assert.equal(review.product_id, product.id);
        report.feedback.push({ id: review.id, product: product.id, rating: review.rating });
      }
      save();
      console.log(`COD completed: ${report.purchases.length}/${plan.orders.length} | reviews: ${report.feedback.length}`);
    }
    assert.equal(report.feedback.length, plan.reviews);
    report.status = 'PASS';
    save();
    console.log(JSON.stringify({ ...totals, status: report.status }));
  } catch (error) {
    report.status = 'FAILED'; save(); throw error;
  } finally {
    if (deliveryCookie) await delivery('/ops/api/logout', 'POST', {}).catch(() => {});
    for (const actor of sessions) await api('m3', '/auth/logout', actor, 'POST', { refresh_token: actor.refresh }).catch(() => {});
  }
}

module.exports = { createPlan, specs };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
