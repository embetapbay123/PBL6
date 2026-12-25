import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const f = JSON.parse(
  readFileSync(new URL("../src/api/fixtures.generated.json", import.meta.url), "utf8"),
);
const id = "a2000000-0000-4000-8000-000000000001";

test("a briefly rate-limited session refresh waits instead of asking a signed-in buyer to log in", async ({ page }) => {
  let refreshes = 0;
  await page.route("**/api/v1/**", (r) => {
    const p = new URL(r.request().url()).pathname.replace("/api/v1", "");
    if (p === "/auth/refresh") {
      refreshes++;
      return refreshes === 1
        ? r.fulfill({ status: 429, headers: { "retry-after": "1" }, json: { code: "RATE_LIMITED", message: "Quá nhanh" } })
        : r.fulfill({ json: { ...f.login.response, context: { user_id: id, roles: ["CUSTOMER"], token_version: 0 } } });
    }
    return r.fulfill({ json: { items: [], page: 1, size: 20, total: 0, unread: 0, unread_total: 0 } });
  });
  await page.addInitScript(() => { document.cookie = "pbl6_csrf=fixture; Path=/; SameSite=Strict"; });
  await page.goto("/customer/favorites");
  await expect(page.getByRole("heading", { name: "Sản phẩm yêu thích", exact: true })).toBeVisible();
  expect(refreshes).toBe(2);
  await expect(page.getByText("Đăng nhập để tiếp tục")).toHaveCount(0);
});

test("a rate limit from a service is explained in Vietnamese on the login form", async ({ page }) => {
  await page.route("**/api/v1/**", (r) => {
    const p = new URL(r.request().url()).pathname.replace("/api/v1", "");
    if (p === "/auth/login")
      return r.fulfill({ status: 429, headers: { "retry-after": "60" }, json: { code: "RATE_LIMITED", message: "Please retry later." } });
    if (p === "/auth/refresh") return r.fulfill({ status: 401, json: { code: "UNAUTHENTICATED", message: "" } });
    return r.fulfill({ json: { items: [], page: 1, size: 20, total: 0 } });
  });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("buyer@example.test");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("not-a-real-password");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByText("Bạn gửi yêu cầu quá nhanh. Hãy thử lại sau một phút.")).toBeVisible();
});
