import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const f = JSON.parse(
  readFileSync(
    new URL("../src/api/fixtures.generated.json", import.meta.url),
    "utf8",
  ),
);
const id = (n: number) =>
  "7b000000-0000-4000-8000-" + String(n).padStart(12, "0");
async function model(
  page: Page,
  role: "CUSTOMER" | "SELLER" | "ADMIN" = "CUSTOMER",
  { listError = false, missing = false, delayed = false } = {},
) {
  const reads: string[] = [],
    details: string[] = [],
    pending: any[] = [];
  const state = { listError, holdPage: 0 };
  const orders = Array.from({ length: 45 }, (_, n) => ({
    id: id(n + 1),
    purchase_group_id: id(n + 100),
    store_id: id(1000),
    status: n === 44 ? "AWAITING_PAYMENT" : "COMPLETED",
    version: 3,
    refund_status: n === 43 ? "UNKNOWN" : n === 0 ? "REQUESTED" : undefined,
    payment_method: n === 44 ? "SANDBOX" : "COD",
    payment_status: n === 44 ? "UNKNOWN" : "SUCCEEDED",
    created_at: "2026-10-30T17:15:00Z",
    address_snapshot: {
      recipient_name: "Nguyễn Người Nhận",
      phone: "0912345678",
      line1: "123 đường kiểm thử",
      ward: "Phường A",
      district: "Quận B",
      city: "Huế",
    },
    amounts: {
      goods_vnd: 200000,
      store_discount_vnd: 0,
      platform_discount_vnd: 0,
      shipping_vnd: 20000,
      payable_vnd: 220000,
    },
    items: missing
      ? []
      : [
          {
            id: id(n + 200),
            product_id: id(2000),
            variant_id: id(3000),
            sku_snapshot: n === 44 ? "009264" : "SKU-" + n,
            product_snapshot:
              n === 44
                ? {
                    title: "Áo Đỏ snapshot cũ",
                    variant_values: { color: "Đỏ", size: "M" },
                  }
                : {
                    title: "Món phổ thông " + n,
                    variant_values: { size: "L" },
                  },
            quantity: 2,
            unit_price_vnd: 100000,
            line_total_vnd: 200000,
          },
        ],
  }));
  const context = {
    user_id: id(4000),
    roles:
      role === "ADMIN"
        ? ["ADMIN"]
        : role === "SELLER"
          ? ["CUSTOMER", "SELLER"]
          : ["CUSTOMER"],
    role_permissions: role === "ADMIN" ? ["platform.admin"] : [],
    token_version: 0,
    ...(role === "SELLER"
      ? {
          store_membership: {
            store_id: id(1000),
            role: "SELLER",
            status: "ACTIVE",
            permissions: ["order.store.read_status_cancel"],
          },
        }
      : {}),
  };
  const fulfill = (route: any, data: any) => route.fulfill({ json: data });
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.replace("/api/v1", "");
    if (path === "/auth/login" || path === "/auth/refresh")
      return route.fulfill({
        json: { ...f.login.response, context },
        headers: { "set-cookie": "pbl6_csrf=fixture; Path=/; SameSite=Strict" },
      });
    if (path === "/me/context") return fulfill(route, context);
    if (path === "/stores/" + id(1000))
      return fulfill(route, {
        id: id(1000),
        name: "Store tên hiện tại",
        shipping_fee_vnd: 20000,
      });
    if (["/me/orders", "/store/orders", "/admin/orders"].includes(path)) {
      reads.push(path + url.search);
      if (state.listError)
        return route.fulfill({
          status: 503,
          json: {
            code: "LIST_UNAVAILABLE",
            message: "Không đọc được danh sách đơn",
          },
        });
      const p = Number(url.searchParams.get("page") ?? 1),
        size = Number(url.searchParams.get("size") ?? 20),
        q = url.searchParams.get("q") ?? "",
        status = url.searchParams.get("status"),
        payment = url.searchParams.get("payment_status"),
        refund = url.searchParams.get("refund_status");
      const filtered = orders.filter(
        (order) =>
          (!q || JSON.stringify(order).includes(q)) &&
          (!status || order.status === status) &&
          (!payment || order.payment_status === payment) &&
          (!refund || order.refund_status === refund),
      );
      const data = {
        items: filtered.slice((p - 1) * size, p * size),
        total: filtered.length,
        page: p,
        size,
      };
      if ((delayed && q === "old-query") || state.holdPage === p) {
        pending.push({ route, data });
        return;
      }
      return fulfill(route, data);
    }
    if (/^\/(me|store)\/orders\/[^/]+$/.test(path)) {
      details.push(path);
      return fulfill(
        route,
        orders.find((order) => path.endsWith(order.id)),
      );
    }
    if (path.includes("/orders/") && path.endsWith("/refund"))
      return route.fulfill({
        status: 404,
        json: { code: "NOT_FOUND", message: "Chưa có hoàn tiền" },
      });
    if (path.includes("/delivery-return"))
      return route.fulfill({
        status: 404,
        json: { code: "NOT_FOUND", message: "Chưa có hồ sơ hoàn về" },
      });
    if (path === "/me/returns")
      return fulfill(route, { items: [], total: 0, page: 1, size: 20 });
    if (path.startsWith("/orders/batches/"))
      return fulfill(route, {
        purchase_group_id: orders[44].purchase_group_id,
        orders: [orders[44]],
        order_ids: [orders[44].id],
        payable_total_vnd: 220000,
      });
    return route.fulfill({
      status: 404,
      json: { code: "NOT_FOUND", message: "Fixture chưa cấu hình" },
    });
  });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("fixture@example.test");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill("Fixture-password-123");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Đã đăng nhập", exact: true }),
  ).toBeVisible();
  return {
    orders,
    reads,
    details,
    pending,
    state,
    release: async () => {
      for (const item of pending)
        try {
          await fulfill(item.route, item.data);
        } catch {
          /* canceled old request */
        }
    },
  };
}
async function search(page: Page, value: string) {
  const customer=new URL(page.url()).pathname==='/customer/orders';
  const input=page.getByRole("searchbox",{name:customer?"Tìm đơn hàng":"Tìm đơn theo mã, món, SKU hoặc người nhận",exact:true});
  await input.fill(value);
  await page
    .getByRole("button", { name: customer ? "Tìm đơn" : "Áp dụng", exact: true })
    .click();
  if(customer){
    const details=page.locator(".order-advanced-filters");
    if(await details.getAttribute('open')===null)await details.locator('summary').click();
  }
}
for (const [role, path] of [
  ["CUSTOMER", "/customer/orders"], ["SELLER", "/seller/orders"], ["ADMIN", "/admin?tab=orders"],
] as const) {
  test(role + " desktop order actions align with search and adjacent controls", async ({page}) => {
    await model(page, role);
    await page.goto(path);
    const form = page.locator(role === "CUSTOMER" ? ".order-inline-search-bar" : ".order-filter-panel form.admin-moderation-search");
    const field = form.locator(role === "CUSTOMER" ? ".order-search-input-wrap" : "input[type=search]");
    const submit = form.getByRole("button", {name: role === "CUSTOMER" ? /^Tìm đơn/ : /^Áp dụng/});
    const details = page.locator("main :is(a, button):visible").filter({hasText:/chi tiết/i}).first();
    await expect(details).toBeVisible();
    for (const [width, height] of [[1024, 768], [1201, 800], [1280, 720], [1440, 900]]) {
      await page.setViewportSize({width, height});
      // Tabs that no longer fit move into "Thêm" one frame after a resize; measure once they are back on one row.
      await expect.poll(() => page.locator("main .order-status-tabs > :is(button, a)").evaluateAll(nodes =>
        new Set(nodes.map(el => Math.round(el.getBoundingClientRect().y))).size)).toBeLessThanOrEqual(1);
      const input = (await field.boundingBox())!, button = (await submit.boundingBox())!;
      expect(Math.abs(input.y - button.y)).toBeLessThanOrEqual(1);
      const tall = role === "CUSTOMER" ? 40 : 32;
      expect([input.height, button.height]).toEqual([tall, tall]);
      if (role !== "SELLER") expect((await details.boundingBox())!.height).toBe(tall);
      if (role === "ADMIN") {
        const summary = page.locator(".store-order-extra-filters summary");
        const extra = (await summary.boundingBox())!;
        await summary.click();
        await expect(page.locator(".store-order-extra-filters select").first()).toBeVisible();
        expect(await summary.boundingBox()).toEqual(extra);
        expect(await submit.boundingBox()).toEqual(button);
        await summary.click();
        await expect(page.locator(".store-order-extra-filters select").first()).toBeHidden();
        const sidebar = page.locator(".market-sidebar");
        expect(await sidebar.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
        expect(extra.height).toBe(button.height);
        expect(Math.abs(extra.y - button.y)).toBeLessThanOrEqual(1);
      }
      if (role === "ADMIN") {
        await expect(page.locator(".admin-narrow-toggle")).toBeHidden();
        const table = page.locator(".order-queue-table");
        expect(await table.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const row = table.locator("tbody tr").filter({hasText: "₫"}).first();
        const total = (await row.locator("strong").filter({hasText: "₫"}).first().boundingBox())!;
        const action = (await row.locator("td:last-child").boundingBox())!;
        expect(total.x + total.width).toBeLessThanOrEqual(action.x);
      } else {
        const tabs = page.locator("main .order-status-tabs");
        await expect(tabs).toBeVisible();
        const tops = await tabs.locator(":scope > :is(button, a)").evaluateAll(nodes =>
          nodes.map(el => Math.round(el.getBoundingClientRect().y)));
        expect(new Set(tops).size).toBe(1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  });
}

test('Seller sorts all matching orders by money and resets paging while keeping filters',async({page})=>{
 const m=await model(page,'SELLER');await page.goto('/seller/orders?page=2&status=COMPLETED');
 await page.getByRole('combobox',{name:'Sắp xếp theo:'}).selectOption('TOTAL_ASC');
 await expect.poll(()=>m.reads.some(value=>{const url=new URL(value,'http://fixture');return url.searchParams.get('sort')==='TOTAL_ASC'&&url.searchParams.get('page')==='1'&&url.searchParams.get('status')==='COMPLETED';})).toBe(true);
 await expect(page.getByRole('combobox',{name:'Sắp xếp theo:'})).toHaveValue('TOTAL_ASC');
});
test("Customer finds an old order by SKU with snapshot identity and returns from details without losing query or money status", async ({
  page,
}) => {
  const m = await model(page);
  await page.goto("/customer/orders");
  await expect(
    page.getByText("Món phổ thông 0", { exact: true }),
  ).toBeVisible();
  await search(page, "009264");
  await page
    .getByRole("combobox", { name: "Tình trạng tiền", exact: true })
    .selectOption("UNKNOWN");
  await expect
    .poll(() =>
      m.reads.some(
        (path) =>
          path.includes("q=009264") && path.includes("payment_status=UNKNOWN"),
      ),
    )
    .toBe(true);
  await expect(
    page.getByText("Áo Đỏ snapshot cũ", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Store tên hiện tại", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Món phổ thông 0", { exact: true })).toHaveCount(
    0,
  );
  await page.getByRole("link", { name: "Xem chi tiết", exact: true }).click();
  await expect(page).toHaveURL(
    new RegExp("/customer/orders/" + m.orders[44].id + "$"),
  );
  await expect(
    page.getByText("Áo Đỏ snapshot cũ", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Quay lại đơn hàng", exact: true })
    .click();
  await expect(page).toHaveURL(/q=009264.*payment_status=UNKNOWN/);
  await expect(
    page.getByRole("searchbox", {
      name: "Tìm đơn hàng",
      exact: true,
    }),
  ).toHaveValue("009264");
});
test("Customer page, actual order states and filters survive reload and Back/Forward", async ({
  page,
}) => {
  const m = await model(page);
  await page.goto("/customer/orders");
  await page.getByRole("button", { name: "Trang sau", exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(
    page.getByText("Món phổ thông 20", { exact: true }),
  ).toBeVisible();
  await search(page, "009264");
  await expect(page).not.toHaveURL(/page=2/);
  const tabs = page.getByRole("navigation", { name: "Lọc nhanh trạng thái đơn" });
  await tabs.getByRole("button",{name:"Chờ thanh toán"}).click();
  await page.reload();
  await page.locator(".order-advanced-filters summary").click();
  await expect(page.getByRole("combobox", {name:"Trạng thái đơn",exact:true})).toHaveCount(0);
  await expect(tabs.getByRole("button",{name:"Chờ thanh toán"})).toHaveAttribute("aria-pressed","true");
  await page.goBack();
  await expect(tabs.getByRole("button",{name:"Tất cả",exact:true})).toHaveAttribute("aria-pressed","true");
  await page.goForward();
  await expect
    .poll(() =>
      m.reads.some((path) => path.includes("status=AWAITING_PAYMENT")),
    )
    .toBe(true);
});
test("Seller searches beyond the first page, recognizes snapshot item/recipient and closes details into the same queue", async ({
  page,
}, info) => {
  const m = await model(page, "SELLER");
  await page.goto("/seller/orders");
  await expect(page.getByRole("combobox", { name: "Trạng thái đơn", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Đặt lại", exact: true })).toBeDisabled();
  const more = page.locator('summary').filter({hasText:/^Bộ lọc thêm/});
  const payment = page.getByRole("combobox", { name: "Tình trạng tiền", exact: true });
  await expect(payment).toBeHidden();
  await more.click();
  await expect(payment).toBeVisible();
  await more.click();
  await search(page, "009264");
  await more.click();
  await payment.selectOption("UNKNOWN");
  await expect(more).toHaveText("Bộ lọc thêm (1)");
  await more.click();
  await expect(page.getByRole("button", { name: "Đặt lại", exact: true })).toBeEnabled();
  await expect(page.locator("tbody")).toContainText("Áo Đỏ snapshot cũ");
  await expect(page.locator("tbody")).toContainText("Nguyễn Người Nhận");
  await page
    .locator("tbody")
    .getByRole("button", { name: /^Xem chi tiết đơn / })
    .click();
  await expect(page.getByRole("region", { name: "Xử lý đơn Store", exact: true })).toContainText("009264");
  await page.goBack();
  await expect(page).toHaveURL(/q=009264.*payment_status=UNKNOWN/);
  expect(m.details).toContain("/store/orders/" + m.orders[44].id);
  for (const width of process.env.CORE_FIX_DESKTOP_ONLY === "1"
    ? [1440]
    : [1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (width === 390) {
      const cards = page.getByRole("list", {
        name: "Các đơn hàng phù hợp",
        exact: true,
      });
      await expect(cards).toContainText("Áo Đỏ snapshot cũ");
      await expect(
        cards.getByRole("button", { name: /^Xem chi tiết/ }),
      ).toBeVisible();
    }
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({
      path: info.outputPath("seller-order-queue-" + width + ".png"),
      fullPage: true,
    });
  }
});
test("Admin filters all orders using server state and shows original items and full recipient in its detail dialog", async ({
  page,
}, info) => {
  const m = await model(page, "ADMIN");
  await page.goto("/admin?tab=orders");
  await search(page, "009264");
  await page.getByText('Bộ lọc thêm',{exact:true}).click();
  await page
    .getByRole("combobox", { name: "Trạng thái đơn", exact: true })
    .selectOption("AWAITING_PAYMENT");
  await expect(
    page.getByText("1 đơn hàng", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      m.reads.some(
        (path) =>
          path.startsWith("/admin/orders?") &&
          path.includes("status=AWAITING_PAYMENT"),
      ),
    )
    .toBe(true);
  await page
    .locator("tbody")
    .getByRole("button", {
      name: "Chi tiết đơn " + m.orders[44].id,
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Áo Đỏ snapshot cũ");
  await expect(dialog.locator("address")).toContainText("Nguyễn Người Nhận");
  await expect(dialog).toContainText("009264");
  await page.keyboard.press("Escape");
  for (const width of process.env.CORE_FIX_DESKTOP_ONLY === "1"
    ? [1440]
    : [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath("admin-order-queue-" + width + ".png"),
      fullPage: true,
    });
  }
});
test("slow search response cannot replace a newer filtered queue", async ({
  page,
}) => {
  const m = await model(page, "CUSTOMER", { delayed: true });
  await page.goto("/customer/orders");
  await search(page, "old-query");
  await expect.poll(() => m.pending.length).toBe(1);
  await search(page, "009264");
  await expect(
    page.getByText("Áo Đỏ snapshot cũ", { exact: true }),
  ).toBeVisible();
  await m.release();
  await expect(
    page.getByText("Áo Đỏ snapshot cũ", { exact: true }),
  ).toBeVisible();
});
test("list failure and missing legacy item data are stated explicitly without current-catalog reconstruction", async ({
  page,
}) => {
  await model(page, "CUSTOMER", { listError: true });
  await page.goto("/customer/orders?q=009264");
  await expect(page.getByRole("alert")).toContainText(
    "Không đọc được danh sách đơn",
  );
  await expect(
    page.getByText("Không có đơn hàng phù hợp.", {
      exact: true,
    }),
  ).toHaveCount(0);
});
test("legacy queue item data remains unavailable instead of borrowing a current Product title", async ({
  page,
}) => {
  await model(page, "SELLER", { missing: true });
  await page.goto("/seller/orders?q=" + id(45));
  await expect(page.locator("tbody")).toContainText(
    "Đơn cũ chưa có dữ liệu món trong bản đọc này.",
  );
  await expect(
    page.getByText("Áo Đỏ snapshot cũ", { exact: true }),
  ).toHaveCount(0);
});

test("refund UNKNOWN uses a separate server filter and never appears as confirmed money returned", async ({
  page,
}) => {
  const m = await model(page, "ADMIN");
  await page.goto("/admin?tab=orders");
  await page.getByText('Bộ lọc thêm',{exact:true}).click();
  await page
    .getByRole("combobox", { name: "Trạng thái lệnh hoàn tiền", exact: true })
    .selectOption("UNKNOWN");
  await expect
    .poll(() => m.reads.some((path) => path.includes("refund_status=UNKNOWN")))
    .toBe(true);
  await expect(page.locator("tbody")).toContainText(
    "Hoàn tiền: Đang đối soát hoàn",
  );
  await expect(page.locator("tbody")).not.toContainText("Đã xác nhận hoàn");
  await expect(page.locator("tbody").getByRole("button", { name: /^Chi tiết đơn / })).toHaveCount(1);
});

for (const role of ["CUSTOMER", "SELLER", "ADMIN"] as const) {
  test(
    role +
      " can reopen a last order page after the list grows without cached empty data redirecting navigation",
    async ({ page }) => {
      const m = await model(page, role),
        removed = m.orders.splice(40);
      const path =
        role === "CUSTOMER"
          ? "/customer/orders?page=3"
          : role === "SELLER"
            ? "/seller/orders?page=3"
            : "/admin?tab=orders&page=3";
      await page.goto(path);
      await expect(page.getByRole("button", { name: "Trang 2", exact: true })).toHaveAttribute("aria-current", "page");
      m.orders.push(removed[0]);
      await page
        .getByRole("banner")
        .getByRole("link", { name: "Trang chủ PBL6", exact: true })
        .click();
      await expect(page).toHaveURL(/\/$/);
      // Wait until the lazy home route actually unmounts the queue before navigating back.
      await expect(page.locator('.boot-pagination, .ship-pager')).toHaveCount(0);
      await page.goBack();
      await expect(page.getByRole("button", { name: "Trang 2", exact: true })).toHaveAttribute("aria-current", "page");
      m.state.holdPage = 3;
      await page
        .getByRole("button", { name: "Trang sau", exact: true })
        .click();
      await expect.poll(() => m.pending.length).toBe(1);
      await expect(page).toHaveURL(/page=3/);
      await m.release();
      await expect(page.getByRole("button", { name: "Trang 3", exact: true })).toHaveAttribute("aria-current", "page");
      await expect(
        page.getByText("Món phổ thông 40", { exact: true }).first(),
      ).toBeVisible();
    },
  );
}

for (const role of ["CUSTOMER", "SELLER", "ADMIN"] as const) {
  test(
    role + " automatic queue page correction does not trap browser Back",
    async ({ page }) => {
      const m = await model(page, role);
      m.orders.splice(40);
      const path =
        role === "CUSTOMER"
          ? "/customer/orders?page=3"
          : role === "SELLER"
            ? "/seller/orders?page=3"
            : "/admin?tab=orders&page=3";
      await page.goto(path);
      await expect(page).toHaveURL(/page=2/);
      await page.goBack();
      await expect(page).toHaveURL(/\/login$/);
      await page.goForward();
      await expect(page).toHaveURL(/page=2/);
    },
  );
}

test('D-16 D-200 Shop search includes snapshot matches and opens expired siblings', async ({page})=>{
 const {orders}=await model(page,'CUSTOMER');
 const first=orders[0], sibling={...orders[1],purchase_group_id:first.purchase_group_id,status:'EXPIRED'};
 Object.assign(first,{purchase_group_size:2,items:[{...first.items[0],sku_snapshot:'Store tên hiện tại'}]});
 await page.route('**/orders/batches/'+first.purchase_group_id,route=>route.fulfill({json:{orders:[first,sibling]}}));
 await page.goto('/customer/orders?q='+encodeURIComponent('Store tên hiện tại'));
 await expect(page.getByText(/45 kết quả/)).toBeVisible();
 await page.getByRole('link',{name:'Cùng lần đặt · 2 đơn'}).click();
 await expect(page).toHaveURL(new RegExp('group='+first.purchase_group_id));
 await expect(page.getByRole('link',{name:'Xem chi tiết',exact:true})).toHaveCount(2);
 await expect(page.locator('main')).toContainText(/hết hạn/i);
});

test('D-220 seller checks the latest collection before confirming a cancellation', async ({page})=>{
 const {orders,details}=await model(page,'SELLER');
 const order=orders[0];
 Object.assign(order,{status:'PENDING',payment_method:'SANDBOX',payment_status:'SUCCEEDED',refund_status:undefined});
 await page.goto('/seller/orders/'+order.id);
 const form=page.locator('.seller-order-cancel');
 await form.locator('select').selectOption('Khác');
 await form.locator('input').fill('Hủy theo đề nghị khách');
 const before=details.length;
 Object.assign(order,{collected_vnd:187000,cancellation_refund_destination:'WALLET'});
 const messages:string[]=[];
 page.on('dialog',async dialog=>{messages.push(dialog.message());await dialog.dismiss();});
 await form.locator('button[type=submit]').click();
 await expect.poll(()=>messages.length).toBe(1);
 expect(details.length).toBeGreaterThan(before);
 expect(messages[0]).toContain('187.000');
 expect(messages[0]).toContain('ví PBL6');
 expect(messages[0]).not.toContain('220.000');
});

for(const role of ['ADMIN','SELLER'] as const){
 test('D-280 '+role+' shows exceptional COD separately from posted collections',async({page})=>{
  const {orders}=await model(page,role);
  const order=orders[0];
  Object.assign(order,{status:'CANCELLED',payment_method:'COD',payment_status:'CANCELLED',
    collected_vnd:0,carrier_cod_exception_vnd:120000,refund_status:undefined});
  if(role==='ADMIN'){
    await page.goto('/admin?tab=orders');
    await page.locator('tbody').getByRole('button',{name:'Chi tiết đơn '+order.id,exact:true}).click();
  }else await page.goto('/seller/orders/'+order.id);
  const details=page.locator(role==='ADMIN'?'dialog[open]':'.seller-order-layout');
  await expect(details).toContainText('Hãng báo đã thu 120.000₫');
  await expect(details).toContainText('đang đối soát');
  await expect(details).toContainText(/Sàn đã hạch toán\s*0/);
  await expect(details).not.toContainText(/không thu tiền/i);
 });
}

test('D-166 D-253 D-258 D-301 admin order detail stays identifiable and links directly to the return record',async({page})=>{
 const {orders}=await model(page,'ADMIN');
 const row=orders[0];
 Object.assign(row,{status:'CANCELLED',payment_status:'CANCELLED',has_delivery_return:true,has_return_request:false});
 await page.setViewportSize({width:1366,height:768});
 await page.goto('/admin?tab=orders&q='+row.id);
 await expect(page.locator('.admin-workspace-heading')).toHaveCount(0);
 await page.locator('tbody').getByRole('button',{name:'Chi tiết đơn '+row.id,exact:true}).click();
 const dlg=page.getByRole('dialog');
 await expect(dlg.locator('h2')).toBeInViewport();
 await expect(dlg.getByRole('link',{name:'Xem biên bản chuyển hoàn'})).toHaveAttribute('href','/admin?tab=delivery-returns&order_id='+row.id);
 await expect(dlg.getByRole('link',{name:'Xem yêu cầu đổi trả'})).toHaveCount(0);
 await dlg.evaluate(el=>{el.scrollTop=el.scrollHeight;});
 await expect(dlg.getByRole('button',{name:'Đóng',exact:true})).toBeInViewport();
});
test('D-218 D-313 seller sees the original payment channel and recorded totals on a closed order',async({page})=>{
 const {orders}=await model(page,'SELLER');
 Object.assign(orders[0],{status:'CANCELLED',payment_method:'SANDBOX',paid_via:'WALLET',payment_status:'REFUNDED',collected_vnd:187000,refunded_vnd:187000});
 await page.goto('/seller/orders/'+orders[0].id);
 const panel=page.locator('.seller-order-layout');
 await expect(panel).toContainText('Ví PBL6');
 await expect(panel).toContainText('Giá trị ban đầu');
 await expect(panel).toContainText(/Đã thu\s*187.000/);
 await expect(panel).not.toContainText('Khách trả');
});

test('D-391 existing admin dialog refreshes carrier COD separately from posted money',async({page})=>{
 const {orders}=await model(page,'ADMIN');
 const order=orders[0];
 Object.assign(order,{status:'CANCELLED',payment_method:'COD',payment_status:'CANCELLED',collected_vnd:0,refund_status:undefined});
 await page.goto('/admin?tab=orders');
 await page.locator('tbody').getByRole('button',{name:'Chi tiết đơn '+order.id,exact:true}).click();
 const details=page.locator('dialog[open]');
 await expect(details).toContainText(/không thu tiền/i);
 Object.assign(order,{carrier_cod_exception_vnd:220000});
 await page.evaluate(()=>{window.dispatchEvent(new Event('offline'));});
 await page.evaluate(()=>{window.dispatchEvent(new Event('online'));});
 await expect(details).toContainText('Hãng báo đã thu 220.000₫');
 await expect(details).not.toContainText(/không thu tiền/i);
});
