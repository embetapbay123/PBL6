import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const f = JSON.parse(
  readFileSync(
    new URL("../src/api/fixtures.generated.json", import.meta.url),
    "utf8",
  ),
);
const id = (n: number) =>
  "b5000000-0000-4000-8000-" + String(n).padStart(12, "0");
test.use({ viewport: { width: 1440, height: 900 } });
async function model(page: Page, owner = false, numericAxis = false) {
  const s = {
    writes: [] as { path: string; body: any }[],
    profile: {
      user_id: id(1),
      email: "fixture@example.test",
      display_name: "Tên nguyên bản",
      phone: "0901234567",
    },
    products: [] as any[],
    member: {
      id: id(5),
      user_id: id(6),
      email: "staff@example.test",
      permissions: ["product.store.read_write"],
      status: "ACTIVE",
      version: 3,
    },
  };
  const context = {
    user_id: id(1),
    roles: owner ? ["CUSTOMER", "STORE_OWNER"] : ["CUSTOMER"],
    role_permissions: [],
    token_version: 0,
    ...(owner
      ? {
          store_membership: {
            store_id: id(2),
            role: "OWNER",
            status: "ACTIVE",
            permissions: [],
          },
        }
      : {}),
  };
  const type = {
    id: id(3),
    name: "Áo thun",
    status: "ACTIVE",
    category_id: id(4),
    version: 1,
    attribute_definitions: [
      {
        code: "color",
        name: "Màu sắc",
        data_type: "STRING",
        required: true,
        variant_axis: true,
        allowed_values: ["Đỏ", "Xanh", "Đen"],
      },
      {
        code: "size",
        name: "Kích cỡ",
        data_type: "STRING",
        required: true,
        variant_axis: true,
        allowed_values: ["S", "M", "L", "XL"],
      },
      ...(numericAxis ? [{ code: "width", name: "Độ rộng", data_type: "NUMBER", required: true, variant_axis: true }] : []),
    ],
  };
  const order = {
    ...f.getOwnOrder.response,
    id: id(10),
    store_id: id(2),
    status: "SHIPPED",
    shipping_mode: "PLATFORM",
    payment_method: "COD",
    payment_status: "PENDING",
    version: 3,
    address_snapshot: {
      recipient_name: "Nguyễn Người Nhận",
      phone: "0901234567",
      line1: "123 Đường kiểm thử",
      ward: "Phường A",
      district: "Quận B",
      city: "Đà Nẵng",
    },
    items: [
      {
        id: id(11),
        product_id: id(12),
        variant_id: id(13),
        sku_snapshot: "SKU-ĐỎ-M",
        product_snapshot: {
          title: "Áo đúng lúc đặt <script>unsafe</script>",
          variant_values: { color: "Đỏ", size: "M" },
        },
        quantity: 2,
        unit_price_vnd: 50000,
        line_total_vnd: 100000,
      },
    ],
    amounts: {
      goods_vnd: 100000,
      shipping_vnd: 20000,
      store_discount_vnd: 0,
      platform_discount_vnd: 0,
      payable_vnd: 120000,
    },
    created_at: "2026-11-01T01:00:00Z",
    timeline: [
      {
        status: "PENDING",
        actor_kind: "CUSTOMER",
        occurred_at: "2026-11-01T01:00:00Z",
      },
      {
        status: "SHIPPED",
        actor_kind: "STORE",
        occurred_at: "2026-11-02T01:00:00Z",
      },
    ],
  };
  await page.route("**/api/v1/**", (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.replace("/api/v1", "");
    if (path === "/auth/login" || path === "/auth/refresh")
      return route.fulfill({
        json: { ...f.login.response, context },
        headers: { "set-cookie": "pbl6_csrf=fixture; Path=/; SameSite=Strict" },
      });
    if (path === "/me/context") return route.fulfill({ json: context });
    if (path === "/me") {
      if (req.method() === "PATCH") {
        const body = req.postDataJSON();
        s.writes.push({ path, body });
        Object.assign(s.profile, body);
      }
      return route.fulfill({ json: s.profile });
    }
    if (path === "/product-types")
      return route.fulfill({
        json: { items: [type], total: 1, page: 1, size: 100 },
      });
    if (path === "/store/products") {
      if (req.method() === "POST") {
        const body = req.postDataJSON();
        s.writes.push({ path, body });
        const product = {
          ...body,
          id: id(20),
          store_id: id(2),
          version: 1,
          moderation_status: "VISIBLE",
        };
        s.products.push(product);
        return route.fulfill({ status: 201, json: product });
      }
      return route.fulfill({
        json: {
          items: s.products,
          page: 1,
          size: 20,
          total: s.products.length,
        },
      });
    }
    if (path === "/store/staff")
      return route.fulfill({
        json: { items: [s.member], page: 1, size: 20, total: 1 },
      });
    if (path === "/store/staff/" + s.member.id && req.method() === "PATCH") {
      s.writes.push({ path, body: req.postDataJSON() });
      Object.assign(s.member, req.postDataJSON());
      return route.fulfill({ json: s.member });
    }
    if(path === "/store/orders/"+order.id+"/shipping")
      return route.fulfill({json:{mode:"PLATFORM",locations:[],items:[{events:[],provider:"PLATFORM",leg:"OUTBOUND",status:"PICKED_UP",tracking_code:"AWB123456"}]}});
    if (path === "/me/orders" || path === "/store/orders")
      return route.fulfill({
        json: { items: [order], page: 1, size: 20, total: 1 },
      });
    if (
      path === "/me/orders/" + order.id ||
      path === "/store/orders/" + order.id
    )
      return route.fulfill({ json: order });
    if (path === "/stores/" + id(2))
      return route.fulfill({ json: { id: id(2), name: "Store hiện tại" } });
    if (path === "/store/staff/invitations")
      return route.fulfill({
        json: { items: [], total: 0, page: 1, size: 20 },
      });
    return route.fulfill({
      status: 404,
      json: {
        code: "NOT_FOUND",
        message: "Không có dữ liệu phụ trong fixture",
      },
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
  return { s, order };
}
test("desktop profile actions stay centered and both edit fields share their edges", async ({ page }) => {
  await model(page);
  await page.goto("/customer/profile");
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const rows = page.locator(".account-read-view .read-only-fields > div:has(button)");
    await expect(rows).toHaveCount(2);
    for (const row of await rows.all()) {
      const value = await row.locator("dd").boundingBox();
      const action = await row.getByRole("button").boundingBox();
      expect(action!.height).toBe(32);
      expect(Math.abs(action!.y + action!.height / 2 - value!.y - value!.height / 2)).toBeLessThan(1);
    }
    await page.getByRole("button", { name: "Chỉnh sửa", exact: true }).click();
    const name = await page.locator("#profile-display-name").boundingBox();
    const phone = await page.locator("#profile-phone").boundingBox();
    expect(phone!.x).toBe(name!.x);
    expect(phone!.width).toBe(name!.width);
    await page.getByRole("button", { name: "Hủy", exact: true }).click();
  }
});

test("editing just a phone does not send the name, and cancellation restores saved data", async ({
  page,
}) => {
  const { s } = await model(page);
  await page.goto("/customer/profile");
  await page
    .getByRole("button", { name: "Thay đổi số điện thoại", exact: true })
    .click();
  await expect(page.getByLabel("Tên hiển thị", { exact: true })).toHaveCount(0);
  await page.getByLabel("Số điện thoại", { exact: true }).fill("0909999999");
  await page.getByRole("button", { name: "Lưu", exact: true }).click();
  await expect(page.getByRole("status")).toContainText(
    "Cập nhật thông tin thành công",
  );
  expect(s.writes).toEqual([{ path: "/me", body: { phone: "0909999999" } }]);
  await page.getByRole("button", { name: "Thay đổi tên", exact: true }).click();
  await page.getByLabel("Tên hiển thị", { exact: true }).fill("Tên chưa lưu");
  await page.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Thông tin cá nhân hiện tại" }),
  ).toContainText("Tên nguyên bản");
  expect(s.writes).toHaveLength(1);
});
test("matrix previews twelve variants, submits their exact prices and SKUs without setting stock", async ({
  page,
}, info) => {
  const { s } = await model(page, true);
  await page.goto("/seller/products");
  await page.getByRole("link",{name:"Thêm sản phẩm",exact:true}).click();
  const dialog = page.getByRole("main");
  await dialog.getByRole("combobox",{name:/Ngành hàng/}).selectOption(id(3));
  await dialog.getByLabel("Tên sản phẩm",{exact:true}).fill("Áo 12 phân loại");
  const matrix = dialog.getByRole("region",{name:"Bán hàng"});
  for (const value of ["Đỏ","Xanh","Đen","S","M","L","XL"]) {
    const option=matrix.getByRole("button",{name:value,exact:true});
    if(await option.getAttribute("aria-pressed")!=="true") await option.click();
  }
  await expect(matrix.locator("tbody tr")).toHaveCount(12);
  const create=dialog.getByRole("button",{name:"Lưu nháp"});
  const common=matrix.getByLabel("Giá cho tất cả phân loại");
  const apply=matrix.getByRole("button",{name:"Áp dụng cho 12 phân loại"});
  await expect(create).toBeDisabled();
  await common.fill("100000");await apply.click();
  await common.fill("159000");
  await expect(matrix.getByLabel("Giá Đỏ / S",{exact:true})).toHaveValue("100000");
  await apply.click();
  await matrix.getByLabel("SKU Đen / XL").fill("CUSTOM-XL");
  await matrix.getByLabel("Giá Đen / XL").fill("95000");
  await expect(matrix.getByLabel("Giá Đỏ / S",{exact:true})).toHaveValue("159000");
  await expect(matrix.getByLabel("Giá Đen / XL")).toHaveValue("95000");
  await page.screenshot({path:info.outputPath("variant-matrix.png")});
  await page.setViewportSize({width:390,height:844});
  await common.scrollIntoViewIfNeeded();
  await expect(dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).resolves.toBe(true);
  await expect(apply).toBeInViewport();
  await page.screenshot({path:info.outputPath("variant-matrix-mobile.png")});
  await create.click();
  await expect(page).toHaveURL(/\/seller\/products$/);
  expect(s.writes).toHaveLength(1);
  const rows = s.writes[0].body.variants;
  expect(rows).toHaveLength(12);
  expect(rows.slice(0, 11).map((row: any) => row.price_vnd)).toEqual(Array(11).fill(159000));
  expect(s.writes[0].body.attributes).toEqual({ color: "Đỏ", size: "S" });
  expect(rows.filter((r: any) => r.is_default)).toHaveLength(1);
  expect(rows[11]).toMatchObject({
    sku: "CUSTOM-XL",
    price_vnd: 95000,
    variant_values: { color: "Đen", size: "XL" },
  });
  expect(
    rows.every(
      (r: any) =>
        r.available_quantity === undefined && r.quantity === undefined,
    ),
  ).toBe(true);
});
test("matrix explains an invalid free value next to its field before generation", async ({
  page,
}) => {
  const { s } = await model(page, true, true);
  await page.goto("/seller/products/new");
  await page.getByRole("combobox", {name:/Ngành hàng/}).selectOption(id(3));
  await page.getByLabel("Tên sản phẩm",{exact:true}).fill("Áo thử Độ rộng");
  const width = page.getByLabel("Thêm Độ rộng");
  await width.fill("rộng");
  await width.press("Enter");
  await expect(page.getByRole('alert')).toContainText(/số/);
  await expect(page.getByRole("button",{name:"Lưu nháp"})).toBeDisabled();
  expect(s.writes).toEqual([]);
});
test("permission selection is a draft until explicit save and contains only actual inventory permission", async ({
  page,
}) => {
  const { s } = await model(page, true);
  await page.goto("/seller/staff");
  await page.setViewportSize({ width: 1280, height: 720 });
  const row = page.locator(".seller-staff-row").first();
  await expect(row.locator(".seller-status")).toBeVisible();
  expect((await row.locator(".seller-status").boundingBox())!.height).toBeLessThanOrEqual(32);
  const buttons = await row.locator(".seller-staff-actions > button").evaluateAll(items =>
    items.map(item => item.getBoundingClientRect()));
  expect(buttons.map(button => button.height)).toEqual([24, 24]);
  expect(buttons[1].left - buttons[0].right).toBe(8);
  await page.getByRole("button", { name: "Sửa quyền", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Sửa quyền nhân viên" });
  await dialog.getByLabel("Quản lý sản phẩm").uncheck();
  await expect(dialog.getByRole("button", { name: "Bỏ thay đổi" })).toHaveClass(/ui-button-secondary/);
  await expect(dialog.getByRole("button", { name: "Lưu quyền" })).toHaveClass(/ui-button-primary/);
  await dialog.getByLabel("Xem và điều chỉnh kho").check();
  await expect(
    dialog.getByLabel("Xem và điều chỉnh kho", { exact: true }),
  ).toBeChecked();
  await expect(
    dialog.getByLabel("Quản lý sản phẩm", { exact: true }),
  ).not.toBeChecked();
  expect(s.writes).toEqual([]);
  await dialog.getByRole("button", { name: "Lưu quyền", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(s.writes[0].body).toEqual({
    expected_version: 3,
    permissions: ["inventory.store.read_adjust"],
  });
});
test("customer detail has two desktop columns while timeline and item identity remain real", async ({
  page,
}, info) => {
  const { s, order } = await model(page);
  await page.goto("/customer/orders/" + order.id);
  const cards=page.locator(".order-detail-info-card");
  await expect(cards).toHaveCount(2);
  const main=await cards.first().boundingBox(), side=await cards.last().boundingBox();
  expect(side!.x).toBeGreaterThanOrEqual(main!.x+main!.width);
  await expect(page.getByRole("list",{name:"Tiến trình đơn hàng"})).toContainText("Đang giao hàng");
  await expect(page.getByRole("region",{name:"Địa chỉ giao hàng"})).toContainText("Nguyễn Người Nhận");
  await expect(page.locator("#order-items")).toContainText(
    "Áo đúng lúc đặt <script>unsafe</script>",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(s.writes).toEqual([]);
  await page.screenshot({
    path: info.outputPath("customer-order-detail.png"),
    fullPage: true,
  });
});
test("packing print uses order snapshots as text and does not collect money or transition the order", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    window.print = () => {
      document.documentElement.dataset.printRequested = "1";
    };
  });
  const { s } = await model(page, true);
  await page.goto("/seller/orders");
  await page.getByRole("button", { name: /^Xem chi tiết đơn / }).click();
  await page
    .getByRole("button", { name: "In phiếu giao", exact: true })
    .click();
  const slip = page.frameLocator('iframe[title^="Phiếu gửi hàng AWB"]');
  await expect(slip.locator("body")).toContainText("Đỏ / M");
  await expect(slip.locator("body")).toContainText(/Tiền thu người nhận:.*120\.000 VND.*Thu hộ \(COD\)/is);
  await expect(slip.locator("script")).toHaveCount(0);
  await expect(slip.locator("body")).toContainText(
    "<script>unsafe</script>",
  );
  expect(s.writes).toEqual([]);
  await page.screenshot({ path: info.outputPath("packing-source.png") });
});
test("security settings redirect survives reload and notifications remain reachable", async ({
  page,
}) => {
  const { s } = await model(page);
  await page.goto("/customer/settings?section=security");
  await expect(page).toHaveURL(/\/change-password$/);
  await page.reload();
  await expect(page.getByLabel("Mật khẩu hiện tại",{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Thông báo",exact:true}).click();
  await expect(page).toHaveURL(/\/customer\/notifications/);
  expect(s.writes).toEqual([]);
});
