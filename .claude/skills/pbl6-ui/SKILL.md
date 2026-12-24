---
name: pbl6-ui
description: Bộ quy tắc giao diện của PBL6 theo kiểu Shopee (mua hàng, Kênh người bán, quản trị). Dùng khi thêm hoặc sửa trang, bảng, form, hộp thoại, bộ lọc, CSS hay chữ trên giao diện trong frontend/, nhất là khi làm trang quản trị giống bên người bán.
---

# Giao diện PBL6

Trang phẳng, vuông và gọn như Shopee: nền xám, khối trắng, chữ thường, màu cam chỉ cho việc chính. Số đo của Shopee lấy từ ảnh và CSS xem được công khai. Không chép mã nguồn, logo, hình minh họa hay số liệu của Shopee.

Đọc thêm khi cần:

- `references/components.md`: component nào dùng cho việc gì, kèm khung mã mẫu.
- `references/admin.md`: khung, lớp CSS và phần dùng chung của trang quản trị.
- `frontend/CONTENT_GUIDELINES.md`: quy tắc viết chữ.
- Skill `pbl6-flows`: ai được làm gì ở trạng thái nào, thời hạn, và cách thử bằng đơn thật.

## Số đo (từ 1024px trở lên)

| Phần | Người bán và quản trị | Mua hàng |
|---|---|---|
| Nền trang | `#f6f6f6` | `#f5f5f5` |
| Khối trắng | góc 4px, bóng `0 1px 4px rgb(0 0 0 / .06)`, không viền, lề trong 24px, cách nhau 16px | góc 2-3px, khung rộng 1200px |
| Đầu trang | cao 56px, trắng, đường dẫn chữ 16px | nền cam |
| Menu trái | rộng 176px, nhóm 14px đậm xám, mục 13px, mục đang mở đậm màu cam | không có |
| Tiêu đề trang (h1) | 20px / 500 | 18-20px / 400-500 |
| Tiêu đề khối (h2) | 18px / 700 | 18px / 400-500 |
| Tiêu đề con (h3) | 16px / 700 | 16px / 500 |
| Chữ thường | 14px / 400 `#333` | 14px / 400 `#222` |
| Chữ phụ | 12px `#767676` | 12px `#757575` |
| Số liệu lớn | 18-22px / 700 | giá màu cam |
| Nút | cao 32px, góc 4px; nút ở hàng tiêu đề cao 40px | cao 40px, góc 2px |
| Ô nhập | cao 32px, viền `#e5e5e5`, góc 4px | cao 40px, góc 2px |
| Đầu bảng | cao 40px, nền `#f6f6f6`, chữ 14px / 400 `#666` | |
| Tab trong khối | cao 52px, chữ 14px, vạch cam 3px bên dưới | |
| Nhãn trạng thái | 12px, góc 2px, lề 1px 6px | |

Màu lấy từ `frontend/src/styles/palette.cjs`: `--ui-accent` `#ee4d2d`, `--ui-accent-hover` `#d73211`. Liên kết và thao tác trong bảng: `#2673dd`. Font: Helvetica/Arial, không dùng chữ đơn cách cho mã đơn.

Chỉ dùng các cỡ chữ 12, 13, 14, 16, 18, 20, 22 và độ đậm 400, 500, 700.

## Bố cục

1. Hàng tiêu đề nằm trên nền xám: tên trang bên trái, tối đa một nút cam và vài nút trắng bên phải. Không bọc h1 trong khối trắng.
2. Danh sách là **một** khối trắng, từ trên xuống: tab trạng thái, hàng tìm và lọc, "N đơn" cỡ 18px đậm, bảng có khung.
3. Không lồng hộp trong hộp. Trong khối trắng, tách phần bằng khoảng cách hoặc một đường kẻ mảnh.
4. Bảng: cột chữ canh trái, cột tiền và số canh phải, thao tác là chữ xanh ở cột cuối. Tiền viết `317.200₫`, không xuống dòng.
5. Bảng tiền của đơn: các dòng canh phải ngay dưới bảng hàng, dòng tổng 20px màu cam.
6. Form ngắn (mời, khóa, từ chối, sửa một trường) mở hộp thoại. Form dài đặt trên trang, nhãn canh phải rộng 136px, nút lưu ở thanh dính đáy.
7. Trang chi tiết: một dòng cho biết việc cần làm tiếp, rồi thông tin, bảng hàng, tiền, lịch sử.
8. Việc có hạn thì hiện đếm ngược ngay trong danh sách và xếp gần hạn lên trước. Việc đang chờ hệ thống thì ghi đang chờ gì và tự đọc lại.

## Nút và chữ

- Mỗi màn hình có một nút cam. Còn lại là nút trắng hoặc chữ xanh. Nút xóa, khóa, từ chối dùng `variant="danger"` trong hộp thoại xác nhận.
- Hộp thoại: nút phụ bên trái, nút chính bên phải, sát lề phải. Nút chính ghi đúng việc: "Gửi lời mời", "Khóa tài khoản", không ghi "OK".
- Gọi giống Shopee: "Tìm kiếm", "Đặt lại", "Xem chi tiết", "Chỉnh sửa", "Phản hồi", "Trả hàng/Hoàn tiền/Hủy", "Người mua", "Shop".
- Không hiện với người dùng: UUID, tên quyền, `UPDATE`, `Product`, "Phiên bản: 0", "request". Mã cần đối soát đặt trong `<details>` tên "Mã kỹ thuật".
- Ngày viết `25/11/2026`, có giờ thì `17:16 18/12/2026`. Khoảng ngày ghi "Từ ngày" và "Đến hết ngày".
- Luôn để lộ tiền, phí, số lượng, hạn xử lý, lỗi cần sửa và việc không hoàn tác được.
- Hai nút cùng chữ trong một danh sách phải có `aria-label` khác nhau, ví dụ kèm mã đơn.

## CSS viết ở đâu

- `.live-market` bọc toàn bộ trang; `.storefront-shell` là bên mua, `.workspace-shell` là người bán và quản trị, cả hai đều có `.seller-workspace`, riêng quản trị thêm `.admin-shell`.
- Thứ tự nạp nằm trong `frontend/src/live/LiveApp.tsx`. Tệp sau đè tệp trước: `ui-components`, `seller-workspace`, `customer-polish`, `seller-shell`, `order-controls`, `buyer-desktop`, `seller-center`, `storefront-scale`, `seller-scale`, `voucher`, `buyer-steps`, `seller-steps`, `admin-steps`, `seller-orders`.
- Kiểu dùng chung cho nhiều trang người bán: `seller-scale.css`. Kiểu riêng từng bước: `seller-steps.css` và `buyer-steps.css`. Luồng chuẩn bị hàng (lớp `ship-…`, `mass-ship-…`): `seller-orders.css`.
- Nhiều luật cũ rất cụ thể. Muốn đè, viết `.live-market.workspace-shell.seller-workspace main .ten-khoi` trong `@media (min-width: 1024px)`, tránh `!important`.
- Không viết `style={{…}}` cho màu, lề, cỡ chữ: CSS ngoài không đè được.
- Sửa component dùng chung nhiều vai trò (báo cáo, trả hàng, vận chuyển, voucher, bảng đơn) thì xem lại ở cả ba vai trò.

## Cách làm một trang

1. Tìm ảnh hoặc trang Shopee cùng chức năng và **mở ra xem** trước khi sửa. Không có thì ghi rõ là đang suy ra từ trang gần nhất.
2. Chụp và đo trang hiện tại bằng `scripts/walk.mjs`.
3. Ghi những chỗ thiếu, sai, thừa; sửa theo thứ tự: bố cục, chữ, rồi cỡ và màu.
   Trạng thái mà demo không có (ví dụ đơn chờ lấy hàng) thì dựng bản riêng theo skill `pbl6-flows` và tạo đơn thật ở đó. Dữ liệu giả trong trình duyệt chỉ để xem nhanh bố cục: nó không lộ được lỗi về thời gian chờ và dữ liệu thật.
4. Chụp lại ở 1440, 1024 và 390px, và đo cột, dòng bằng số chứ không nhìn ước lượng. Không được tràn ngang và không có lỗi trang.
5. Build rồi deploy theo `AGENTS.md`.

Chạy đo (từ gốc dự án, Git Bash). Bản build này bật nút đăng nhập demo và nằm ngoài `dist` chính:

```bash
VITE_DEMO_LOGIN_ENABLED=1 npm --prefix frontend run build -- --outDir ../artifacts/ui-dist --emptyOutDir
node .claude/skills/pbl6-ui/scripts/walk.mjs --role admin --dist artifacts/ui-dist --out artifacts/ui-shots "admin?tab=orders" admin/store-applications
```

Viết đường dẫn không có dấu `/` ở đầu, vì Git Bash sẽ đổi nó thành đường dẫn Windows. Script lấy giao diện từ bản build, lấy dữ liệu từ demo và chặn mọi yêu cầu ghi. Chạy từng lượt một vì demo giới hạn số yêu cầu. Dòng `LỆCH` liệt kê cỡ chữ, góc bo và chiều cao khác bảng trên; đó là gợi ý để xem lại, không phải lỗi chắc chắn.

## Giới hạn

- Trên demo chỉ mở trang và hộp thoại. Không tạo, sửa, xóa, gửi hay duyệt gì khi chưa được đồng ý.
- Không thao tác gì với đơn, giỏ hàng hay tài khoản Shopee thật. Không đưa ảnh có thông tin tài khoản vào dự án.
- Giữ tên và logo PBL6. Không thêm số liệu chưa có trong API.
