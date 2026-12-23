import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const fixtures = JSON.parse(
  readFileSync(
    new URL("../src/api/fixtures.generated.json", import.meta.url),
    "utf8",
  ),
);
const id = (n: number) =>
  "89000000-0000-4000-8000-" + String(n).padStart(12, "0");
const user = id(1),
  store = id(2),
  product = id(3),
  red = id(4),
  blue = id(5);
const title = "Áo công sở cùng tên";
const rowName = (color: string) => "Dòng giỏ: " + title + " · " + color;

async function model(page: Page, { brokenImage = false, singleVariant = false, loseChangeAck = false, productTitle = title } = {}) {
  const productData = {
    ...fixtures.getProduct.response,
    id: product,
    store_id: store,
    title: productTitle,
    status: "ACTIVE",
    moderation_status: "VISIBLE",
    images: [],
    variants: [
      {
        id: red,
        sku: "OPAQUE-009264",
        variant_values: { color: "Đỏ", size: "M" },
        price_vnd: 100000,
        status: "ACTIVE",
        is_default: true,
      },
      {
        id: blue,
        sku: "OPAQUE-009265",
        variant_values: { color: "Xanh", size: "L" },
        price_vnd: 150000,
        status: "ACTIVE",
        is_default: false,
      },
    ],
  };
  const state = {
    cart: [
      {
        id: id(6),
        product_id: product,
        variant_id: red,
        store_id: store,
        quantity: 3,
      },
      {
        id: id(7),
        product_id: product,
        variant_id: blue,
        store_id: store,
        quantity: 1,
      },
    ],
    writes: [] as { path: string; method: string; body: any }[],
    failProduct: false,
  };
  if (singleVariant) {
    productData.variants.splice(1);
    state.cart.splice(1);
  }
  if (brokenImage) {
    productData.images = [
      {
        id: id(9),
        product_id: product,
        image_url: "https://image.fixture.test/cart-broken.png",
        position: 0,
      },
    ];
    await page.route("https://image.fixture.test/cart-broken.png", (route) =>
      route.abort(),
    );
  }
  const paged = (items: unknown[]) => ({
    items,
    total: items.length,
    page: 1,
    size: 100,
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname.replace("/api/v1", ""),
      body = request.postData() ? request.postDataJSON() : undefined;
    if (request.method() !== "GET")
      state.writes.push({ path, method: request.method(), body });
    if (path.startsWith("/auth/"))
      return route.fulfill({
        json: {
          ...fixtures.login.response,
          access_token: "fixture-cart-usability",
          context: {
            user_id: user,
            roles: ["CUSTOMER"],
            role_permissions: [],
            token_version: 0,
          },
        },
        headers: { "set-cookie": "pbl6_csrf=fixture; Path=/; SameSite=Strict" },
      });
    if (path === "/products/" + product)
      return state.failProduct
        ? route.fulfill({
            status: 503,
            json: { code: "UNAVAILABLE", message: "Không đọc được sản phẩm" },
          })
        : route.fulfill({ json: productData });
    if (path === "/products")
      return state.failProduct
        ? route.fulfill({
            status: 503,
            json: { code: "UNAVAILABLE", message: "Không đọc được sản phẩm" },
          })
        : route.fulfill({ json: paged([productData]) });
    if (path === "/stores/" + store)
      return route.fulfill({
        json: { id: store, name: "Store Áo Việt", shipping_fee_vnd: 20000 },
      });
    if (path === "/cart/items" && request.method() === "GET")
      return route.fulfill({ json: paged(state.cart) });
    if (path === "/cart/items" && request.method() === "POST") {
      const row = state.cart.find(
        (item) => item.variant_id === body.variant_id,
      )!;
      row.quantity += body.quantity;
      return route.fulfill({ status: 201, json: row });
    }
    const row = state.cart.find((item) => path === "/cart/items/" + item.id);
    if (row && request.method() === "PATCH") {
      if (body.variant_id && body.variant_id !== row.variant_id) {
        // Like M2: the quantity moves onto the line that already has that variant.
        const target = state.cart.find((item) => item.variant_id === body.variant_id);
        if (target) {
          target.quantity += body.quantity;
          state.cart = state.cart.filter((item) => item.id !== row.id);
        } else Object.assign(row, { variant_id: body.variant_id, quantity: body.quantity });
        if (loseChangeAck) return route.fulfill({ status: 503, json: { code: "LOST_ACK", message: "Mất phản hồi" } });
        return route.fulfill({ json: target ?? row });
      }
      row.quantity = body.quantity;
      return route.fulfill({ json: row });
    }
    if (row && request.method() === "DELETE") {
      state.cart = state.cart.filter((item) => item.id !== row.id);
      return route.fulfill({ json: { status: "SUCCESS" } });
    }
    if (path.startsWith("/recommendations/"))
      return route.fulfill({
        json: {
          source: "BASELINE",
          product_ids: [],
          recently_viewed_product_ids: [],
        },
      });
    return route.fulfill({ json: paged([]) });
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
  await page
    .locator("header")
    .getByRole("link", { name: "Giỏ hàng", exact: true })
    .click();
  await expect(page.locator(".cart-store-group")).toHaveCount(1);
  await expect(page.getByLabel("Chọn tất cả sản phẩm của gian hàng Store Áo Việt")).toBeVisible();
  return state;
}

test("UX02: keyboard users distinguish same-product variants and see line and selected totals", async ({
  page,
}) => {
  const s = await model(page),
    redRow = page.getByRole("group", { name: rowName("Đỏ / M"), exact: true }),
    blueRow = page.getByRole("group", {
      name: rowName("Xanh / L"),
      exact: true,
    });
  await expect(redRow).toContainText(/Thành tiền:\s*300\.000\s*₫/);
  await expect(blueRow).toContainText(/Thành tiền:\s*150\.000\s*₫/);
  const summary = page.locator(".cart-summary-purchase");
  await expect(summary).toContainText(/Tạm tính trước giảm \(\d+ sản phẩm\)\s*450\.000\s*₫/);
  const blueChoice = blueRow.getByRole("checkbox", {
    name: "Chọn " + title + " · Xanh / L",
    exact: true,
  });
  await blueChoice.focus();
  await page.keyboard.press("Space");
  await expect(blueChoice).not.toBeChecked();
  await expect(summary).toContainText(/Tạm tính trước giảm \(\d+ sản phẩm\)\s*300\.000\s*₫/);
  const minus = redRow.getByRole("button", {
    name: "Giảm số lượng",
    exact: true,
  });
  await expect(minus).toHaveAccessibleDescription(
    /Áo công sở cùng tên.*Đỏ \/ M/,
  );
  await minus.focus();
  await page.keyboard.press("Enter");
  await expect(summary).toContainText(/Tạm tính trước giảm \(\d+ sản phẩm\)\s*200\.000\s*₫/);
  await expect(
    page.getByRole("status").filter({ hasText: "Đã cập nhật" }),
  ).toContainText("Số lượng: 2");
  expect(s.cart.map((row) => row.quantity)).toEqual([2, 1]);
  expect(s.writes.filter((call) => call.path.startsWith("/cart"))).toEqual([
    { path: "/cart/items/" + id(6), method: "PATCH", body: { quantity: 2, expected_quantity: 3, expected_variant_id: red } },
  ]);
});

test("desktop bulk removal requires confirmation and an unsaved variant blocks checkout", async ({page}) => {
  const state = await model(page);
  const checkout = page.getByRole("button", {name:"Thanh toán", exact:true});
  await page.getByRole("button", {name:"Xóa (2)", exact:true}).click();
  await page.getByRole("dialog").getByRole("button", {name:"Giữ lại"}).click();
  const row = page.getByRole("group", {name:rowName("Đỏ / M"), exact:true});
  await row.getByRole("button", {name:/^Đổi phân loại/}).click();
  await row.getByLabel("Đổi phân loại", {exact:true}).selectOption(blue);
  await expect(checkout).toBeDisabled();
  await row.getByRole("button", {name:"Hủy", exact:true}).click();
  await expect(checkout).toBeEnabled();
  expect(state.writes.filter(call => call.path.startsWith("/cart"))).toHaveLength(0);
});

for (const success of [true, false]) {
  test("desktop checkout waits for typed quantity, PATCH success = " + success, async ({page}) => {
    const state = await model(page);
    const row = page.getByRole("group", {name:rowName("Đỏ / M"), exact:true});
    if (!success) await page.route("**/cart/items/" + id(6), route =>
      route.fulfill({status:503, json:{code:"UNAVAILABLE"}}));
    await row.getByRole("spinbutton").fill("2");
    await page.getByRole("button", {name:"Thanh toán", exact:true}).click();
    if (success) {
      await expect(page).toHaveURL(/\/checkout/);
      expect(state.cart[0].quantity).toBe(2);
    } else {
      await expect(page.getByRole("alert").getByRole("button", {name:"Làm mới"})).toBeVisible();
      await expect(page).toHaveURL(/\/cart$/);
      await expect(page.getByRole("button", {name:"Thanh toán", exact:true})).toBeDisabled();
    }
  });
}

test("UX02: changing the variant in the cart merges the quantity and restores focus", async ({
  page,
}) => {
  const s = await model(page),
    redRow = page.getByRole("group", { name: rowName("Đỏ / M"), exact: true });
  const changeBtn = redRow.getByRole("button", { name: /^Đổi phân loại/ });
  if (await changeBtn.isVisible()) await changeBtn.click();
  await redRow.getByLabel("Đổi phân loại", { exact: true }).selectOption(blue);
  expect(s.writes.filter((call) => call.path.startsWith("/cart"))).toHaveLength(
    0,
  );
  const blueRow = page.getByRole("group", { name: rowName("Xanh / L"), exact: true });
  await blueRow.getByRole("checkbox").uncheck();
  await redRow.getByRole("button", {name:"Đổi", exact:true}).click();
  await expect(page.getByText(/Hãy chọn cả hai dòng/)).toBeVisible();
  expect(s.writes.filter(call => call.path.startsWith("/cart"))).toHaveLength(0);
  await blueRow.getByRole("checkbox").check();
  await changeBtn.click();
  await redRow.getByLabel("Đổi phân loại", { exact: true }).selectOption(blue);
  await redRow.getByRole("button", { name: "Đổi", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/cart$/);
  await expect(redRow).toHaveCount(0);
  await expect(blueRow).toContainText(/Thành tiền:\s*600\.000\s*₫/);
  await expect(blueRow.getByRole("checkbox")).toBeChecked();
  await expect(
    page.getByRole("checkbox", {
      name: "Chọn " + title + " · Xanh / L",
      exact: true,
    }),
  ).toBeFocused();
  await expect(page.locator(".cart-summary-purchase")).toContainText(/Tạm tính trước giảm \(\d+ sản phẩm\)\s*600\.000\s*₫/);
  expect(s.cart).toEqual([
    expect.objectContaining({ variant_id: blue, quantity: 4 }),
  ]);
  expect(
    s.writes
      .filter((call) => call.path.startsWith("/cart"))
      .map((call) => [call.method, call.path, call.body]),
  ).toEqual([
    ["PATCH", "/cart/items/" + id(6), { variant_id: blue, quantity: 3, expected_quantity: 3, expected_variant_id: red, expected_target_quantity: 1 }],
  ]);
});

test("a cart row with no alternative does not offer a variant change", async ({ page }) => {
  await model(page, { singleVariant: true });
  await expect(page.getByRole("group", { name: rowName("Đỏ / M"), exact: true })).toBeVisible();
  await expect(page.getByLabel("Đổi phân loại", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Trang sau", exact: true })).toHaveCount(0);
  await expect(page.locator(".cart-summary-purchase")).toContainText("Tạm tính trước giảm (3 sản phẩm)");
  await expect(page.locator(".cart-summary-purchase")).toContainText(/Tạm tính trước giảm \(\d+ sản phẩm\)\s*300\.000\s*₫/);
});

test("a lost variant-change response asks for readback without sending the change again", async ({ page }) => {
  const s = await model(page, { loseChangeAck: true });
  const redRow = page.getByRole("group", { name: rowName("Đỏ / M"), exact: true });
  await redRow.getByRole("button", { name: /^Đổi phân loại/ }).click();
  await redRow.getByLabel("Đổi phân loại", { exact: true }).selectOption(blue);
  await redRow.getByRole("button", { name: "Đổi", exact: true }).click();
  await expect(page.getByText("Hãy tải lại giỏ trước khi đổi phân loại lần nữa.")).toBeVisible();
  await page.getByRole("button", { name: "Làm mới", exact: true }).click();
  await expect(redRow).toHaveCount(0);
  await expect(page.getByRole("group", { name: rowName("Xanh / L"), exact: true })).toContainText(/600\.000\s*₫/);
  expect(s.writes.filter((call) => call.path.startsWith("/cart")).map((call) => call.method)).toEqual(["PATCH"]);
});

test("UX02: failed metadata read hides stale prices instead of claiming a standard choice or zero; retry is GET-only", async ({
  page,
}) => {
  await page.clock.install();
  const s = await model(page);
  await expect(page.locator(".cart-summary-purchase")).toContainText(/Tạm tính trước giảm \(\d+ sản phẩm\)\s*450\.000\s*₫/);
  await page.clock.fastForward(31000);
  s.failProduct = true;
  const failedRead = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/products/" + product &&
      response.status() === 503,
  );
  await page.getByRole("link", { name: title, exact: true }).first().click();
  // Establish that the detail route mounted and its stale metadata read actually failed
  // before using the persistent header to navigate back to the cart.
  await expect(page).toHaveURL("/products/" + product);
  await failedRead;
  await expect(
    page.getByRole("alert").filter({ hasText: "Không đọc được sản phẩm" }),
  ).toBeVisible();
  await page
    .locator("header")
    .getByRole("link", { name: "Giỏ hàng", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Đọc lại thông tin hàng", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".cart-summary-purchase")).toContainText(
    "Chưa có giá",
  );
  await expect(page.locator(".cart-store-group")).not.toContainText(
    "Phân loại tiêu chuẩn",
  );
  await expect(page.locator(".cart-store-group")).not.toContainText(
    "Giá hiện tại:",
  );
  s.failProduct = false;
  await page
    .getByRole("button", { name: "Đọc lại thông tin hàng", exact: true })
    .click();
  await expect(page.locator(".cart-summary-purchase")).toContainText(/Tạm tính trước giảm \(\d+ sản phẩm\)\s*450\.000\s*₫/);
  expect(
    s.writes.filter((call) => !call.path.startsWith("/auth/")),
  ).toHaveLength(0);
});

test("broken cart thumbnails have an accessible fallback while ordered identity and price remain readable", async ({
  page,
}) => {
  await model(page, { brokenImage: true });
  await expect(
    page.getByRole("img", {
      name: "Không tải được ảnh của " + title,
      exact: true,
    }),
  ).toHaveCount(2);
  await expect(
    page.locator('img[src="https://image.fixture.test/cart-broken.png"]'),
  ).toHaveCount(0);
  await expect(
    page.getByRole("group", { name: rowName("Đỏ / M"), exact: true }),
  ).toContainText(/Áo công sở cùng tên.*Đỏ \/ M.*100\.000\s*₫/);
  await expect(page.locator(".cart-summary-purchase")).toContainText("450.000");
});

test("desktop cart shows the complete product name including the distinguishing suffix", async ({page}) => {
  const productTitle = "Ba lô canvas đi học ngăn đựng laptop 15 inch Q619";
  await model(page, { productTitle });
  const link = page.getByRole("link", { name: productTitle, exact: true }).first();
  await expect(link).toBeVisible();
  for (const [width,height] of [[1024,768],[1280,720],[1440,900]]) {
    await page.setViewportSize({width,height});
    expect(await link.evaluate(e => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  }
});
