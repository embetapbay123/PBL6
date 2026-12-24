---
name: pbl6-flows
description: Luồng nghiệp vụ của PBL6 (đặt hàng, thanh toán, chuẩn bị hàng, giao, hủy, giao hỏng, trả và đổi hàng, tranh chấp, hoàn tiền, tạm nghỉ). Dùng khi thêm hoặc sửa một luồng, một trạng thái, một thời hạn; khi cần biết ai được làm gì ở bước nào; hoặc khi cần thử luồng bằng đơn thật mà không đụng tới demo.
---

# Luồng nghiệp vụ PBL6

Nguồn chính là `docs/business-flows.md`: từng bước theo vai trò, thời hạn, tiền hoàn, chỗ còn hở và tệp code. Đọc mục liên quan trước khi sửa. Quy tắc có mã BR nằm ở `docs/business-rules.md`. Giao diện thì dùng thêm skill `pbl6-ui`.

## Nguyên tắc không được phá

- **Tiền**: chỉ hoàn sau khi hủy xong hoặc kiểm hàng xong. Mỗi đơn chỉ được cộng ví một lần. Có tranh chấp thì giữ tiền.
- **Tồn kho**: chỉ cộng lại món bán lại được. Hủy vì hết hàng thì không cộng.
- **Đơn vị giao quyết định** Đang giao, Đã giao và tiền thu hộ. Shop và quản trị không tự chuyển.
- **Đã có vận đơn** thì hủy phải chờ đơn vị giao trả lời, rồi mới hoàn tiền và trả tồn.
- **Hai người cùng thao tác**: mọi lệnh ghi gửi `expected_version`, lệnh có tác động ra ngoài gửi thêm `operation_id`. Gửi lại cùng mã thì không được chạy hai lần.
- **Khóa đơn trước**, rồi mới khóa vận đơn, yêu cầu trả hàng, thanh toán. Sai thứ tự dễ kẹt chéo.
- Phán quyết của quản trị là cuối cùng.

## Sửa một luồng

1. Xem Shopee làm thế nào: đọc bài hướng dẫn công khai cùng chủ đề và mở ảnh trong bài. Ghi lại từng bước, tên nút, thời hạn. Không thao tác trên đơn thật ở Shopee.
2. So với `docs/business-flows.md`. Chia thành ba nhóm: đã có, thiếu ở giao diện, thiếu ở máy chủ. Thiếu ở máy chủ thì hỏi trước khi làm.
3. Trả lời đủ các câu này trước khi viết code: ai được làm, ở trạng thái nào, hạn bao lâu, quá hạn thì sao, tiền, tồn và voucher đổi thế nào, người kia thấy gì, bấm hai lần thì sao.
4. Làm theo thứ tự: migration → `docs/contracts/openapi.json` và chạy lại phần sinh mã → máy chủ → giao diện → tài liệu.
5. Giao diện phải chạy được cả khi máy chủ chưa có tính năng mới, vì web và backend đưa lên riêng.
6. Thử bằng bản riêng bên dưới, thêm một luồng vào `scripts/flows.mjs`, rồi cập nhật `docs/business-flows.md` và `docs/business-rules.md`. Chạy `npm run -s docs:check`.

Gộp bước cho Shop khi máy chủ có nhiều bước: "Chuẩn bị hàng" gọi ba lệnh, lỡ giữa chừng thì đọc lại đơn và làm tiếp từ chỗ dở. Xem `frontend/src/features/seller/orders/prepare.ts`.

## Thử bằng đơn thật trên bản riêng

Demo gần như không có đơn đang xử lý và không được tạo đơn ở đó. Bản riêng chạy backend thật với cơ sở dữ liệu mới, chỉ trên máy này.

```bash
npm --prefix backend run build
VITE_DEMO_LOGIN_ENABLED=1 npm --prefix frontend run build -- --outDir ../artifacts/ui-dist --emptyOutDir
node .claude/skills/pbl6-flows/scripts/stack.mjs up
node .claude/skills/pbl6-flows/scripts/flows.mjs
node .claude/skills/pbl6-flows/scripts/stack.mjs down
```

- Bỏ dòng build giao diện nếu chỉ thử API. Có giao diện thì mở `http://127.0.0.1:18090`, đăng nhập bằng nút tài khoản demo.
- `up` cần Docker và hai ảnh `pbl6-pw-node:local`, `pbl6-pw-identity:local`. Thiếu ảnh thì hỏi trước khi dựng vì phải tải gói từ mạng.
- `up full` nạp bộ dữ liệu đầy đủ thay cho bộ nhỏ: 11 Shop, 103 sản phẩm, hơn 300 đơn ở mọi trạng thái trải ra nhiều tuần, trả hàng, tranh chấp, voucher, đánh giá, chat. Mất vài phút. Dùng khi cần xem trang có nhiều dữ liệu.
- `seed --open` thêm đơn đang mở. Đơn chờ xác nhận tự hủy sau 48 giờ, đơn chờ giao cho vận chuyển sau 72 giờ, nên bộ để lâu sẽ hết đơn mở.
- `flows.mjs` đi 10 luồng trong khoảng một phút; thêm một từ để lọc, ví dụ `flows.mjs huy`.
- `lib.mjs` có sẵn hàm để viết kịch bản riêng: `shop()` đặt hàng và chuẩn bị hàng, `carrier()` đóng vai đơn vị giao, `sql()` lùi thời gian để thử quá hạn, `until()` chờ tiến trình nền.
- Thử giao diện: tạo đơn bằng `lib.mjs`, rồi mở trang bằng Playwright. Lỗi chỉ lộ khi có đơn thật: vận đơn chưa có mã, hành trình lặp trạng thái, nút sát nhau ở trang có nhiều khối.
- Luôn chạy `down` khi xong. Lệnh này xóa hẳn dữ liệu của `pbl6-flow`, không đụng project khác.

## Giới hạn

- Trên demo chỉ mở trang và hộp thoại, không bấm xác nhận.
- Đưa backend hoặc migration lên demo phải hỏi riêng từng lần. Quyền đưa web lên không bao gồm việc này.
- Thay dữ liệu demo bằng `scripts/reset-demo-showcase.ps1 -Yes` cũng phải hỏi từng lần. Lệnh giữ dữ liệu cũ dưới tên khác và tự trả lại nếu nạp hỏng. Nội dung bộ dữ liệu ở `data/marketplace-showcase.cjs`, cách nạp ở `scripts/seed_demo_showcase.cjs`.
- Không ghi khóa, mật khẩu, tên hay địa chỉ người thật vào tệp trong dự án.
