#!/usr/bin/env node
/** Append extra rich demo orders, returns, failed deliveries, reviews, and chat threads through business APIs. */
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { createHash } = require('node:crypto');

const DATASET = 'marketplace-rich-extra-2026-v1';
const idFor = (label) => {
  const h = createHash('sha256').update(DATASET + ':' + label).digest('hex');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20, 32);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const STORE_OWNERS = [
  { key: 'AN', owner: 'owner.a@pbl6.test' },
  { key: 'MX', owner: 'owner.b@pbl6.test' },
  { key: 'NEP', owner: 'seed26.owner.nep@pbl6.test' },
  { key: 'GOC', owner: 'seed26.owner.goc@pbl6.test' },
  { key: 'MOC', owner: 'seed26.owner.moc@pbl6.test' },
  { key: 'NHE', owner: 'seed26.owner.nhe@pbl6.test' },
];

const BUYER_EMAILS = [
  'customer.a@pbl6.test',
  'customer.b@pbl6.test',
  'seed26.customer.1@pbl6.test',
  'seed26.customer.2@pbl6.test',
  'seed26.customer.3@pbl6.test',
  'seed26.customer.4@pbl6.test',
  'seed26.customer.5@pbl6.test',
  'seed26.customer.6@pbl6.test',
];

// 10 varied orders per store = 60 extra orders total
const EXTRA_TARGETS = [
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPED',
  'COMPLETED',
  'COMPLETED',
  'COMPLETED',
  'CANCELLED',
  'AWAITING_PAYMENT',
  'DELIVERY_FAILED',
];

const REVIEW_COMMENTS = [
  'Sản phẩm đẹp hơn mong đợi, chất liệu dày dặn và đóng gói cẩn thận.',
  'Giao hàng nhanh, đúng màu và đúng phân loại mình đã chọn.',
  'Giá hợp lý so với chất lượng, sẽ ủng hộ gian hàng thêm lần sau.',
  'Dùng hằng ngày rất tiện, thông tin kích thước mô tả khá chuẩn.',
  'Ổn áp trong tầm giá, đường may/hoàn thiện gọn gàng.',
  'Hài lòng với dịch vụ, shop phản hồi tin nhắn nhanh và nhiệt tình.',
];

async function main(argv = process.argv.slice(2), env = process.env) {
  if (!argv.includes('--apply')) {
    console.log(JSON.stringify({ dataset: DATASET, mode: 'PLAN_ONLY', extra_orders: 60, extra_chats: 8 }));
    return;
  }
  if (env.NODE_ENV === 'production' || env.DEMO_SEED_ALLOWED !== '1' || !env.SEED_PASSWORD) {
    throw Error('Explicit non-production demo configuration required');
  }

  const req = createRequire(path.resolve(env.PBL6_BACKEND_ROOT ?? process.cwd(), 'package.json'));
  const bundle = req('./shared/src/contracts.runtime.generated.json');
  const routes = Object.values(bundle.operations)
    .filter((r) => !r.internal)
    .sort((a, b) => (a.route.match(/\{|:/g)?.length ?? 0) - (b.route.match(/\{|:/g)?.length ?? 0));
  const routeMatch = (template, value) =>
    new RegExp('^' + template.replace(/\{[^}]+\}|:[^/]+/g, '[^/]+') + '$').test(value);

  async function raw(route, actor, method = 'GET', body, key) {
    const p = route.split('?')[0];
    const op = routes.find((r) => r.method === method && routeMatch(r.route, p));
    if (!op) throw Error('Unmapped ' + method + ' ' + p);
    const base = env[op.service + '_API_URL'] ?? `http://${op.service.toLowerCase()}:${{ M1: 3101, M2: 3102, M3: 3103, M4: 3104 }[op.service]}/api/v1`;
    await wait(60);
    const r = await fetch(base + route, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(actor?.token ? { Authorization: 'Bearer ' + actor.token } : {}),
        ...(actor?.store ? { 'X-Store-Context': actor.store } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20000),
    });
    return { status: r.status, value: await r.json().catch(() => ({})), retry: Number(r.headers.get('Retry-After')) };
  }

  async function api(route, actor, method = 'GET', body, key) {
    for (let n = 0; ; n++) {
      const r = await raw(route, actor, method, body, key);
      if (r.status === 429 && r.value.code === 'RATE_LIMITED' && r.retry > 0 && r.retry <= 60 && n < 5) {
        await wait((r.retry + 1) * 1000);
        continue;
      }
      if (r.status >= 400) throw Error(method + ' ' + route.split('?')[0] + ': ' + r.status + ' ' + (r.value.code || r.value.message || ''));
      return r.value;
    }
  }

  async function list(route, actor) {
    const out = [];
    for (let page = 1; ; page++) {
      const r = await api(route + (route.includes('?') ? '&' : '?') + 'size=100&page=' + page, actor);
      out.push(...(r.items ?? []));
      if (!r.items?.length || out.length >= r.total) return out;
    }
  }

  const issued = [];
  let deliveryCookie;
  async function delivery(route, method = 'GET', body) {
    const operator = route.startsWith('/ops/');
    const r = await fetch(env.DELIVERY_API_URL + route, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(operator ? (deliveryCookie ? { Cookie: deliveryCookie } : {}) : { Authorization: 'Bearer ' + env.DELIVERY_API_KEY }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10000),
    });
    const value = await r.json();
    if (!r.ok) throw Error('Delivery ' + method + ' ' + r.status + ' ' + value.code);
    if (route === '/ops/api/login') deliveryCookie = r.headers.get('set-cookie')?.split(';')[0];
    return value;
  }

  async function login(email) {
    const value = await api('/auth/login', null, 'POST', { email, password: env.SEED_PASSWORD, client_type: 'MOBILE' });
    const actor = { email, id: value.context.user_id, token: value.access_token, refresh: value.refresh_token, store: value.context.store_membership?.store_id };
    issued.push(actor);
    return actor;
  }

  try {
    const admin = await login('admin@pbl6.test');
    const buyers = [];
    for (const email of BUYER_EMAILS) {
      const b = await login(email);
      const addrs = await list('/me/addresses', b);
      b.address = addrs[0];
      buyers.push(b);
    }

    await delivery('/ops/api/login', 'POST', { password: env.DELIVERY_OPERATOR_PASSWORD });
    const locations = (await api('/admin/shipping/locations', admin)).items;

    const stores = [];
    for (const s of STORE_OWNERS) {
      const owner = await login(s.owner);
      const store = await api('/store', owner);
      const pickup = locations.find((p) => p.store_id === store.id && p.enabled);
      const products = (await list('/store/products', owner)).filter((p) => p.status === 'ACTIVE');
      stores.push({ key: s.key, id: store.id, name: store.name, owner, pickup: pickup?.id, products });
    }

    async function advanceDelivery(order, target, store, buyer) {
      let data = await api('/store/orders/' + order.id + '/shipping', store.owner);
      let shipment = data.items.find((s) => s.leg === 'OUTBOUND' && s.status !== 'CANCELLED');
      if (!shipment) {
        shipment = await api('/store/orders/' + order.id + '/shipping', store.owner, 'POST', {
          operation_id: idFor('shipment:' + order.id),
          expected_order_version: order.version,
          pickup_location_id: store.pickup,
          weight: 600,
          length: 22,
          width: 18,
          height: 10,
          note: '[DEMO] Kiện hàng bổ sung',
        });
      }
      for (let n = 0; !shipment.tracking_code && n < 100; n++) {
        await wait(400);
        data = await api('/store/orders/' + order.id + '/shipping', store.owner);
        shipment = data.items.find((s) => s.id === shipment.id) || shipment;
        if (shipment.status === 'CREATE_FAILED') throw Error('Parcel creation failed');
      }
      const reference = 'pbl6-' + shipment.id;
      let parcel = await delivery('/api/v1/parcels/' + encodeURIComponent(reference));
      async function action(kind, extra = {}) {
        parcel = await delivery('/ops/api/parcels/' + encodeURIComponent(reference) + '/actions', 'POST', {
          operation_id: idFor('delivery:' + order.id + ':' + kind),
          expected_version: parcel.version,
          action: kind,
          note: '[DEMO] Giao nhận bổ sung',
          ...extra,
        });
      }
      if (!parcel.courier_name) await action('ASSIGN', { courier_name: '[DEMO] Shipper PBL6' });
      if (parcel.status === 'READY_FOR_PICKUP') await action('PICK_UP');
      if (target === 'COMPLETED') {
        if (['PICKED_UP', 'IN_TRANSIT'].includes(parcel.status)) await action('OUT_FOR_DELIVERY');
        if (parcel.status === 'OUT_FOR_DELIVERY') await action('DELIVER', { collected_vnd: parcel.cod_amount });
        if (parcel.cod_amount > 0 && !parcel.remitted_at) await action('REMIT_COD');
      }
      for (let n = 0; n < 120; n++) {
        const current = await api('/me/orders/' + order.id, buyer);
        if (current.status === target) return current;
        await wait(400);
      }
      return api('/me/orders/' + order.id, buyer);
    }

    let createdOrders = 0;
    let createdReviews = 0;
    let createdReturns = 0;

    for (const [si, store] of stores.entries()) {
      for (const [j, target] of EXTRA_TARGETS.entries()) {
        const buyer = buyers[(si * 2 + j) % buyers.length];
        const key = idFor('extra-order:' + store.key + ':' + j);
        let chosen = null;
        const quantity = 1 + (j % 2);
        for (let k = 0; k < store.products.length; k++) {
          const prod = store.products[(j * 3 + k) % store.products.length];
          const p = await api('/products/' + prod.id, buyer);
          const v = p.variants.find((x) => x.available_quantity >= quantity);
          if (v) {
            chosen = { p, v };
            break;
          }
        }
        if (!chosen) continue;

        const method = target === 'AWAITING_PAYMENT' ? 'SANDBOX' : 'COD';
        const input = {
          source: 'BUY_NOW',
          buy_now: { product_id: chosen.p.id, variant_id: chosen.v.id, quantity },
          address_id: buyer.address.id,
          payment_methods: { [store.id]: method },
        };
        const quote = await api('/checkout/quotes', buyer, 'POST', input);
        if ((quote.stores ?? []).some((s) => s.shipping_mode === 'GHN')) continue;
        const command = { ...input, quote_id: quote.quote_id, expected_payable_total_vnd: quote.payable_total_vnd };

        let batch;
        for (let n = 0; ; n++) {
          try {
            batch = await api('/orders/batches', buyer, 'POST', command, key);
            if (batch.orders) break;
          } catch (err) {
            if (!err.message.includes('ORDER_RECOVERY_PENDING') || n >= 25) throw err;
          }
          await wait(800);
        }
        const orderId = batch.orders[0].id;
        let order = await api('/me/orders/' + orderId, buyer);
        for (let n = 0; ['PREPARING', 'RECOVERING'].includes(order.status) && n < 60; n++) {
          await wait(350);
          order = await api('/me/orders/' + orderId, buyer);
        }

        if (target === 'AWAITING_PAYMENT') {
          createdOrders++;
          continue;
        }
        if (target === 'CANCELLED' && order.status === 'PENDING') {
          await api('/me/orders/' + orderId + '/cancel', buyer, 'POST', {
            expected_version: order.version,
            reason: '[DEMO] Thay đổi nhu cầu đặt hàng',
          });
          createdOrders++;
          continue;
        }

        const effectiveTarget = target === 'DELIVERY_FAILED' ? 'SHIPPED' : target;
        const sequence = ['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'COMPLETED'];
        while (sequence.indexOf(order.status) >= 0 && sequence.indexOf(order.status) < sequence.indexOf(effectiveTarget)) {
          const next = sequence[sequence.indexOf(order.status) + 1];
          if (['SHIPPED', 'COMPLETED'].includes(next) && order.shipping_mode === 'PLATFORM' && store.pickup) {
            order = await advanceDelivery(order, effectiveTarget, store, buyer);
            continue;
          }
          if (next === 'COMPLETED' && order.payment_status !== 'SUCCEEDED') {
            await api('/store/orders/' + orderId + '/cod-collection', store.owner, 'POST', {
              expected_version: order.version,
              amount_collected_vnd: order.amounts.payable_vnd,
            });
            order = await api('/me/orders/' + orderId, buyer);
          }
          await api('/store/orders/' + orderId + '/status', store.owner, 'PATCH', {
            expected_version: order.version,
            to_status: next,
          });
          order = await api('/me/orders/' + orderId, buyer);
        }
        createdOrders++;

        if (target === 'DELIVERY_FAILED' && order.status === 'SHIPPED') {
          try {
            const cur = await api('/store/orders/' + orderId, store.owner);
            await api('/store/orders/' + orderId + '/delivery-return', store.owner, 'POST', {
              operation_id: idFor('delivery-return:' + orderId),
              expected_order_version: cur.version,
              reason: '[DEMO] Giao không thành công, hoàn kiện về kho',
            });
          } catch {}
        }

        if (target === 'COMPLETED') {
          // Add review
          try {
            const item = order.items[0];
            await api('/me/reviews', buyer, 'POST', {
              order_item_id: item.id,
              rating: 3 + ((si + j) % 3),
              body: REVIEW_COMMENTS[(si + j) % REVIEW_COMMENTS.length],
            });
            createdReviews++;
          } catch {}

          // Create return request on the first COMPLETED order of each store
          if (j === 4) {
            try {
              const cur = await api('/me/orders/' + orderId, buyer);
              let reqReturn = await api('/me/orders/' + orderId + '/returns', buyer, 'POST', {
                type: si % 2 === 0 ? 'REFUND' : 'EXCHANGE',
                reason: '[DEMO] Kích thước chưa phù hợp hoặc cần đổi mẫu khác',
                expected_order_version: cur.version,
              });
              createdReturns++;
              if (si % 3 === 1) {
                await api('/store/returns/' + reqReturn.id, store.owner, 'PATCH', {
                  operation_id: idFor('approve-extra:' + reqReturn.id),
                  expected_version: reqReturn.version,
                  status: 'APPROVED',
                  decision_note: '[DEMO] Đồng ý hỗ trợ đổi trả theo chính sách',
                  fault_party: 'CUSTOMER',
                });
              }
            } catch {}
          }
        }
      }
      console.log(`Extra store ${store.key} done: orders=${createdOrders}, reviews=${createdReviews}, returns=${createdReturns}`);
    }

    // Create 6 rich Store-Customer chat conversations
    const chatMessages = [
      ['Chào shop, mẫu này còn đủ size và giao trong bao lâu ạ?', 'Chào bạn, sản phẩm hiện còn hàng sẵn kho, đặt hôm nay shop đóng gói giao ngay trong ngày nhé!'],
      ['Shop tư vấn giúp mình cách bảo quản sản phẩm này nhé.', 'Dạ bạn chỉ cần lau/giặt nhẹ và tránh ánh nắng trực tiếp là giữ form bền đẹp ạ.'],
      ['Mình muốn đổi sang màu khác cho đơn mới đặt được không shop?', 'Dạ được ạ, bạn nhắn giúp shop mã đơn để nhân viên kiểm tra và hỗ trợ ngay nhé!'],
    ];
    let createdChats = 0;
    for (let i = 0; i < stores.length; i++) {
      const store = stores[i];
      const buyer = buyers[i % 2];
      try {
        const conv = await api('/me/conversations', buyer, 'POST', { store_id: store.id });
        const pair = chatMessages[i % chatMessages.length];
        await api('/me/conversations/' + conv.id + '/messages', buyer, 'POST', { content: pair[0] });
        await api('/store/conversations/' + conv.id + '/messages', store.owner, 'POST', { content: pair[1] });
        createdChats++;
      } catch {}
    }

    console.log(JSON.stringify({ status: 'PASS', dataset: DATASET, createdOrders, createdReviews, createdReturns, createdChats }));
  } finally {
    if (deliveryCookie) {
      try { await delivery('/ops/api/logout', 'POST', {}); } catch {}
    }
    for (const actor of issued) {
      try { await api('/auth/logout', actor, 'POST', { refresh_token: actor.refresh }); } catch {}
    }
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error('Extra seed failed:', e.message);
    process.exitCode = 1;
  });
}
