# PBL6 Marketplace Web

The default site is the live Customer, Store and Admin interface. Read the [live web handoff](../docs/implementation/live-demo-ui.md) for routes, permissions, mutation/retry rules and remaining module work. The UI uses the existing demo design with real API data; there is no role-switching shortcut or mock payment action in this mode.

Open `/seller` after a Store Owner/Seller login, `/admin` after an Admin login, and `/customer/orders` for owned orders. `/?mode=api-tools` (development only) opens the earlier API scaffold. The original mock demo has been removed.

Store Application pages use the real backend operations by default. Browser fixtures are selected explicitly with `VITE_API_MODE=fixture` during development (`npm run dev`); production builds always use API mode. Fixture submissions and reviews only alter browser data and never create a persisted Store or owner membership. API failures, including duplicate submission HTTP 409 responses, are shown without localStorage fallback.

The frontend uses the real API by default. Set `VITE_API_MODE=fixture` only during development to select browser fixtures.

---

## 🚀 Hướng Dẫn Khởi Chạy

Từ thư mục gốc dự án hoặc thư mục `frontend`:

```bash
# Cách 1: Chạy từ thư mục gốc c:\PBL6
npm run dev

# Cách 2: Chạy trong thư mục frontend
cd frontend
npm run dev
```

Mở trình duyệt truy cập: **`http://localhost:3000`**

---

## Customer API sample retry

The default API-mode product list uses `ProductsSample` and the shared `ErrorView`. API failures display the server message and correlation ID with an optional retry action. Retrying keeps the same query, shows loading and prevents another retry while the request runs; it never switches to mock data.

PR #89 covers this retry behavior only. WEB-01 remains open for its full acceptance criteria. `tests/scaffold.spec.ts` checks 503 → retry → real M1 recovery at a phone viewport, together with search, pagination and the existing API samples.
