# PBL6 Marketplace

**Nền để bắt đầu code:** [contract, DTO runtime, adapter/fixture và mẫu chạy được](docs/implementation/foundation-handoff.md).

**Kiến trúc hiện tại:** [hiện trạng triển khai](docs/architecture.md) — ranh giới service, worker, outbox, cache xác thực. Lịch Week 1–5 và mốc demo 03/11/2026 đã qua; các handoff [Week 3](docs/implementation/week3.md), [Week 4](docs/implementation/week4.md), [Week 5](docs/implementation/week5.md) giữ làm lịch sử.

**Schema đã chốt:** [database baseline 2.2](docs/implementation/database-schema.md) — thành viên code theo migration và contract hiện có.

**Demo công khai:** [Deploy và khôi phục trên `debian2`](docs/implementation/demo-debian2-deployment.md).

[![Scaffold checks](https://github.com/embetapbay123/PBL6/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/embetapbay123/PBL6/actions/workflows/ci.yml)

Marketplace nhiều cửa hàng: mua sắm, đơn hàng, ví/thanh toán, đổi trả, giao hàng và trợ lý AI. Phần còn thiếu ghi trong các tài liệu bàn giao. Thiết kế nghiệp vụ nằm trong [docs](docs/README.md), phần bàn giao code nằm trong [implementation](docs/implementation/README.md).

| Phần | Công nghệ | Người hoàn thiện |
| --- | --- | --- |
| M1 Catalog & Inventory | NestJS / TypeORM / PostgreSQL | Thịnh + Seller Web |
| M2 Commerce | NestJS / TypeORM / PostgreSQL | Hoa: Cart, Order, Voucher, report; Công: Payment, Refund |
| M3 Identity & Store | NestJS / TypeORM / PostgreSQL | Trí + Admin Web |
| M4 AI | FastAPI / SQLAlchemy / pgvector | Công |
| Delivery (hãng giao hàng demo) | Node.js / PostgreSQL | Công |
| Edge guard (tùy chọn) | Lọc request trước gateway, xem `infrastructure/compose.edge-guard.yaml` | Công |
| Customer Web | React / TypeScript / TanStack Query | Hatsaphone |
| Customer Android | Flutter / Riverpod / Dio | Hoa |

Mỗi service có database và tài khoản DB riêng trên một PostgreSQL instance. Cart/Order/Payment là module của **cùng M2**, được dùng chung transaction M2. Gateway, Redis và RabbitMQ là hạ tầng.

## Chạy lần đầu

Cần Docker Compose v2, Node 22, Python 3.12; Flutter stable cho Mobile. Mở Docker Desktop trước. Từ thư mục gốc:

```powershell
python scripts/setup_local.py
npm ci
npm --prefix backend ci
npm --prefix frontend ci
docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml build
docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml up -d --wait postgres redis rabbitmq
docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml run --rm tools node dist/shared/src/migrate.js
docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml run --rm tools node dist/shared/src/seed.js
npm run infra:up
```

Mở [http://localhost:8080](http://localhost:8080). Đăng nhập `customer1@pbl6.test`, `customer2@pbl6.test`, `owner@pbl6.test` hoặc `admin@pbl6.test`. Mật khẩu là `SEED_PASSWORD` trong `infrastructure/.env`, mặc định local `<SEED_PASSWORD từ infrastructure/.env>`. Seed chỉ là dữ liệu giả để phát triển. Script giữ cấu hình/khóa đã có, không in secret.

Web mặc định dùng giao diện marketplace nối API cho Customer, Store và Admin: catalog/detail, cart/checkout/voucher, lịch sử đơn/thanh toán, kho/đơn/COD và các màn quản trị. Xem [bàn giao giao diện live](docs/implementation/live-demo-ui.md) để biết route, phạm vi và kiểm thử. `/?mode=api-tools` (chỉ khi chạy dev) giữ khung API; giao diện mock cũ đã được gỡ bỏ. Review backend, email thật, provider Refund và nghiệm thu thiết bị vẫn còn; không suy Done từ việc đã có UI.

## Nhận việc

Toàn bộ **71 task của5 member** đã giao trước trên [bảng tổng Kanban](https://github.com/users/embetapbay123/projects/1/views/3); [bảng phân công đầy đủ](docs/implementation/task-assignment.md) dẫn tới scope/ưu tiên/dependency của từng issue. Member tự chọn việc phù hợp, code bằng contract/seed/fixture trong lúc chờ API tích hợp, không đợi mở task từng đợt. Kéo thẻ để cập nhật tiến độ theo [hướng dẫn](docs/implementation/kanban-guide.md). Username: Công `embetapbay123`, Thịnh `QT-2005`, Hoa `mimidangeiu`, Trí `phantri1912`, Hatsaphone `HATSAPHONE`. Cả bốn member đã có quyền cộng tác; Assignee của toàn bộ task được đối chiếu với Owner. Status trên Kanban là nguồn tiến độ, không suy từ số PR.

1. Mở [Week 2](docs/implementation/week2.md), tìm tên mình và thứ tự task; tra [bảng giao toàn bộ task](docs/implementation/task-assignment.md) khi cần phạm vi lâu dài. Kế hoạch ghi API/file bắt đầu, dependency, mốc bàn giao và tiêu chí demo.
2. Đọc [phân công](docs/implementation/service-ownership.md) và [backlog tổng thể](docs/implementation/member-backlog.md) để biết phạm vi lâu dài.
3. Tra [trạng thái endpoint](docs/implementation/endpoint-status.md), [OpenAPI công khai](docs/contracts/openapi.json) và [API nội bộ](docs/contracts/internal-api.json). Phân biệt mẫu, mock và stub 501.
4. Làm theo [hướng dẫn phát triển](docs/implementation/development-guide.md); lấy Auth/Catalog và test làm mẫu. Dùng [mẫu issue](.github/ISSUE_TEMPLATE/member-task.md) để ghi task, branch riêng và PR về `main`.

| Member | Task đầu tiên | Phạm vi lâu dài |
| --- | --- | --- |
| Công | PAY-01: Payment/attempt/port; review nền CORE/FLOW đã có | Shared/hạ tầng/tích hợp; M2 Payment/Refund/COD; M4 AI |
| Thịnh | INV-02: reserve/consume/release; tiếp inventory/Catalog | M1 và Seller Web |
| Hoa | ORDER-01/02: quote thật rồi confirm/quota, phối hợp COD | M2 Cart/Order/Voucher/report và Customer Android |
| Trí | AUTH-01/02/03: Auth/token/session; tiếp RBAC/Store | M3 và Admin Web |
| Hatsaphone | Chốt WEB-01, detail/Profile/Address/Cart theo Week 2 | Customer Web theo từng màn và API bàn giao |

AUTH-01/AUTH-02 and affected RBAC completion claims remain pending. Registration/reset email delivery is unavailable until a real adapter is configured and verified; see [endpoint status](docs/implementation/endpoint-status.md).

Clone repo và tạo branch theo task, ví dụ cho ID-01:

```powershell
git clone https://github.com/embetapbay123/PBL6.git
cd PBL6
git switch -c feat/id-01-addresses
```

Chạy phần **Chạy lần đầu** phía trên; `.env`, khóa, dependencies và artifacts không có trong Git, script setup tạo cấu hình local. Làm xong demo theo tiêu chí task, ghi kết quả kiểm chứng vào PR; cập nhật contract/types/status/README khi có đổi. Không đổi cả endpoint sang `IMPLEMENTED` nếu mới hoàn thành một phần.

```powershell
npm run generate:types
npm run build:backend
npm run test:backend
npm run build
npm run docs:check
npm run contracts:check
docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml run --rm tools npm run test:integration
docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml exec -T m4 python -m pytest -q -p no:cacheprovider
```

Web development: Vite cấu hình port **3000**. Đặt `WEB_ORIGIN=http://localhost:3000` trong `infrastructure/.env`, chạy lại `npm run infra:up` rồi `npm run dev`; mở http://localhost:3000, Vite proxy gọi gateway. Trả origin về http://localhost:8080 khi dùng Web container/test. Nếu Vite báo dùng port khác vì 3000 đang bận, giải phóng port hoặc cập nhật origin theo port thực. Mobile: xem [mobile/README](mobile/README.md). Test giao diện: `npm --prefix frontend run test:e2e` khi gateway đã chạy; cần Playwright Chromium đã cài hoặc `PLAYWRIGHT_CHANNEL=msedge` trên máy có Edge.

### Chạy đầy đủ Playwright trên máy cá nhân

Sau bước thiết lập khóa JWT cục bộ, cần Docker Compose 2.24.4 trở lên, Node.js 22 và các gói của frontend. Chạy từ thư mục gốc của dự án.

```sh
node frontend/node_modules/@playwright/test/cli.js install chromium
npm --prefix frontend run test:e2e:all
```

Có thể thêm `-- web`, `-- curated` hoặc `-- runtime` để chạy riêng từng nhóm. Lệnh `test:e2e` thông thường vẫn bỏ qua các ca cần môi trường riêng.

| Nhóm | Dữ liệu và dịch vụ | Cổng localhost |
| --- | --- | --- |
| web | Dữ liệu mẫu chuẩn, máy chủ Vite cho đăng nhập và hồ sơ đăng ký cửa hàng | 38572, 38574–38575, 18082–18083 |
| curated | Danh mục 32 sản phẩm trên cơ sở dữ liệu mới | 3119, 18084–18085 |
| runtime | Tài khoản thử, hộp thư cục bộ, mô phỏng thanh toán, dịch vụ vận chuyển và các worker | 3109, 18080–18081 |

Trình chạy tạo mật khẩu ngẫu nhiên và dùng dự án Compose riêng cho kiểm thử. Nhóm runtime chạy tuần tự vì có ca tạm dừng ghi, khởi động lại dịch vụ hoặc thay đổi hạn mức dùng chung trong môi trường thử. Trình chạy xóa container và volume của dự án thử sau mỗi nhóm, giữ bằng chứng lỗi trong `.tmp/playwright-<nhóm>`. Nếu lần chạy trước bị ngắt và còn container hoặc volume, trình chạy sẽ dừng để tránh xóa dữ liệu có sẵn.

Sau khi sửa backend: build image `m1` rồi `npm run infra:up`; M1/M2/M3/worker dùng chung image để tiện phát triển nhưng chạy riêng process. Thay schema bằng migration mới rồi chạy lại migrate. Không sửa migration đã áp dụng, không bật TypeORM `synchronize`.

## Giới hạn bàn giao

Đây là đồ án chạy ở chế độ demo: thanh toán dùng môi trường thử, hãng giao hàng là dịch vụ mô phỏng, đánh giá AI trên dữ liệu hành vi thật chưa có.

[Bảo mật](docs/implementation/security.md), [chịu tải](docs/implementation/performance-and-capacity.md), [phục hồi](docs/implementation/observability-and-recovery.md) phân biệt phần đã có với phần phải làm. Đã đo tải hỗn hợp 100 client nhưng chưa đạt mục tiêu lỗi dưới 1%. Xem [biên bản kiểm tra khung](docs/implementation/validation-record.md).
