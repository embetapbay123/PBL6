# Rà soát trải nghiệm trên demo — 14/12/2026

Test tay trên https://demo.congnguyen.me (web sau commit `0f60590`, backend chưa deploy `1e9be04`/`0f60590`). Chưa sửa mục nào. Mã `D-xx` dùng khi tách việc.

Mức: **P0** sai tiền/dữ liệu hoặc chặn luồng · **P1** gây khó chịu rõ · **P2** hoàn thiện.

## Người mua

| Mã | Mức | Vấn đề | Cách tái hiện |
| --- | --- | --- | --- |
| D-01 | P0 | Đặt hàng lần đầu đôi khi trả 503 `ORDER_RECOVERY_PENDING`, khách thấy câu kỹ thuật "thử lại cùng Idempotency-Key và payload"; đơn hiện "Đang tạo đơn". | Mua ngay → Đặt hàng (ngắt quãng). |
| D-02 | P0 | Địa chỉ không được kiểm tra: lưu được tỉnh "Da Nang", quận "x". Tỉnh/phường chỉ là gợi ý (datalist), gõ không dấu không ra phường. | Sổ địa chỉ → Thêm. |
| D-03 | P0 | Form bắt buộc "Quận/huyện" trong khi danh sách tỉnh theo mô hình 34 tỉnh (không còn cấp quận). | Sổ địa chỉ → Thêm. |
| D-04 | P0 | Phí giao là một mức cố định cho mỗi Store (vd. 20.000 ₫, Mây Xanh 30.000 ₫), không phụ thuộc địa chỉ, kể cả địa chỉ sai. | Checkout, đổi địa chỉ. |
| D-05 | P0 | Mua từ 2 Store bằng SePay → 2 lần chuyển khoản QR riêng; số tiền lẻ (vd. 345.482 ₫) do chia giảm giá sàn. | Checkout nhiều Store. |
| D-06 | P0 | Ví 0 ₫ vẫn chọn được ở checkout và trang sau đặt ("Thanh toán ngay bằng Ví (0 ₫)"). | Checkout. |
| D-07 | P1 | "Mua lại" chọn lại toàn bộ giỏ (vd. 15 sản phẩm, 5,4 triệu), không chỉ món mua lại. | Đơn đã hủy → Mua lại. |
| D-08 | P1 | Không đổi được địa chỉ khi đơn chưa giao; lý do hủy đầu tiên lại là "Muốn thay đổi địa chỉ". | Chi tiết đơn PENDING. |
| D-09 | P1 | Đơn đã hủy vẫn hiện "Chờ cửa hàng đặt lịch giao hàng"; COD đã hủy ghi "Không cần thanh toán". | Hủy đơn COD. |
| D-10 | P1 | Khách thấy "Chưa xác nhận thu" (từ ngữ của Shop) cho đơn COD và đơn chờ thanh toán. | Chi tiết đơn. |
| D-11 | P1 | Gõ số lượng 20 khi còn 13 → ô tự thành 13, không báo. | Trang sản phẩm. |
| D-12 | P1 | Khách chưa đăng nhập bấm "Thêm vào giỏ" → sang đăng nhập; sau đăng nhập món không vào giỏ. | Đăng xuất → Thêm vào giỏ. |
| D-13 | P1 | Nhãn trạng thái lệch: CONFIRMED = "Chờ lấy hàng" đứng trước "Đang đóng gói"; thông báo ghi "đã xác nhận và đang được đóng gói"; thanh tiến trình 4 bước không có đóng gói. Đơn CONFIRMED từ 3/12 không có hạn đặt lịch giao. | Đơn hàng của tôi. |
| D-14 | P1 | Khách nhận thông báo về chính thao tác của mình ("đã hủy thành công"); 1 lần đặt + 1 lần hủy tăng 3 thông báo chưa đọc. | Thông báo. |
| D-15 | P1 | Nút "Đánh giá" trong danh sách hiện cả khi đã đánh giá. | Đơn hàng của tôi. |
| D-16 | P1 | Thẻ đơn không có mã đơn, ngày đặt; "Đã giao / Hoàn tất" gộp; đơn cùng một lần đặt không gom nhóm. | Đơn hàng của tôi. |
| D-17 | P1 | Đơn một Store vẫn báo "Đã tạo nhóm đơn hàng". | Đặt đơn 1 Store. |
| D-18 | P1 | Trợ lý AI không tra được đơn, bảo liên hệ "bộ phận chăm sóc khách hàng" không tồn tại. | Chat → Trợ lý AI. |
| D-19 | P1 | Chat AI cho gửi ảnh/video, chat với Shop chỉ cho văn bản (khách cần gửi ảnh hàng lỗi). | Chat. |
| D-20 | P1 | Điện thoại: trang sản phẩm không có thanh mua cố định; giá và nút mua nằm dưới màn hình đầu. | 375×812. |
| D-21 | P1 | Điện thoại: giỏ hàng, thanh tổng tiền + điều hướng dưới chiếm ~40% màn hình; "Chọn tất cả" 2 lần; giỏ/tài khoản ở cả header và thanh dưới. | 375×812. |
| D-22 | P2 | Ví: tab "Ngân hàng liên kết" và bộ lọc "Rút tiền" trong khi rút tiền chưa khả dụng. | Ví số dư. |
| D-23 | P2 | Lỗi form hiện bằng thông báo trình duyệt tiếng Anh ("Please match the requested format"), không nói định dạng số điện thoại. | Sổ địa chỉ. |
| D-24 | P2 | Thứ tự phân loại lệch: "Xám / M" ở checkout, "M / Xám" ở đơn; trang sản phẩm lặp "Xám". | Checkout áo có phân loại. |
| D-25 | P2 | "Sản phẩm liên quan" phân trang tới 24 trang, có "Quay lại kết quả" ngay trong trang sản phẩm. | Trang sản phẩm. |
| D-26 | P2 | Biệt ngữ "Đơn giá báo giá"; mã giảm giá xuất hiện cả ở giỏ và checkout. | Checkout. |
| D-27 | P2 | 19 nút "Thêm vào giỏ" cùng tên, không kèm tên sản phẩm (trình đọc màn hình). | Trang chủ. |
| D-28 | P2 | Đã đăng nhập mở `/login` → trang cụt "Về trang chủ". | `/login`. |

## Store, Admin, kho (đã báo trước đó)

| Mã | Mức | Vấn đề |
| --- | --- | --- |
| D-40 | P0 | Sau khi đặt lịch giao, Store và Admin chỉ có link "Delivery ↗" đòi "Mật khẩu điều phối"; nhiều vận đơn đứng ở "Đã lấy hàng" từ 3/12. |
| D-41 | P1 | Store phải bấm Xác nhận → Chuẩn bị hàng → Gọi Delivery; CONFIRMED và PROCESSING thừa một bước. "In AWB" có trước khi xác nhận. |
| D-42 | P1 | Admin thấy link "Bán hàng cùng PBL6", "Theo dõi đơn hàng" rồi bị báo không có quyền. |
| D-43 | P1 | Đơn Admin: cột Store là UUID; đơn hết hạn ghi "Không cần thanh toán"; trang giao nhận hiện chữ "production". |
| D-44 | P2 | Tồn kho: hai bộ lọc sắp hết/hết hàng trùng nhau, 5 tab phụ, biệt ngữ "Tồn thương mại". |
| D-45 | P2 | Ô "Dễ vỡ" có tên truy cập "on". |
| D-46 | P2 | Ngay sau deploy web, edge trả 503 "Chưa kiểm tra được giới hạn truy cập" khoảng 10 giây. |

## Chat, chatbot, hiển thị AI

Khi test: chat Shop gửi/nhận được, nội dung HTML hiển thị an toàn, tin chỉ có khoảng trắng không gửi, xóa hội thoại có hộp xác nhận, AI từ chối in system prompt và dữ liệu khách khác, không gửi được hai lần khi đang chờ. Chưa test được đính kèm ảnh/video cho AI (trình duyệt test không tải được file).

| Mã | Mức | Vấn đề | Ghi chú |
| --- | --- | --- | --- |
| D-60 | P0 | Câu hỏi tiếp theo mất sản phẩm vừa gợi ý: "so sánh 2 cái đó" chỉ tìm lại được 1 trong 2 áo, AI trả lời không lập được bảng. | `ai-service/app/chat/conversation.py` `search_question`: tìm lại bằng chữ của câu trước, không giữ `product_ids` đã gợi ý. |
| D-61 | P1 | Ngân sách bị giữ vĩnh viễn trong phiên: hỏi balo, tivi, chính sách đều bị gắn "dưới 600k"; chỉ bỏ được khi gõ đúng "bỏ giới hạn ngân sách". | `search_question`, `budget_cleared`. |
| D-62 | P1 | Mỗi câu trả lời bị nối thêm dòng "Tên — 559,000 VND; … Giá và trạng thái cần kiểm tra lại khi đặt hàng.", lặp lại nội dung model vừa viết và câu nhắc này có khi xuất hiện 2 lần. Giá hiện 3 kiểu: "559.000đ" (model), "559,000 VND" (dòng nối), "559.000 ₫" (thẻ). | `provider.py` `compose()` dòng 143–146. |
| D-63 | P1 | Câu trả lời AI không render markdown: danh sách hiện nguyên "- ", xuống dòng thô. | Web `chat-text-line whitespace-pre-wrap`. |
| D-64 | P1 | AI không biết chính sách sàn (đổi trả 7 ngày, phí giao theo Store) dù trang sản phẩm có ghi; trả lời "chưa có thông tin". | Chưa đưa chính sách vào ngữ cảnh. |
| D-65 | P1 | AI lộ chi tiết nội bộ: "kết quả lần này chỉ có tai nghe, áo thun, giày…". | Prompt/ngữ cảnh truy xuất. |
| D-66 | P1 | Chờ khoảng 10 giây mỗi câu, chỉ có "Đang tải phản hồi…", không stream. | |
| D-67 | P1 | Khách không thấy tin Shop trả lời: header, tab "Gian hàng" và dòng hội thoại đều không có dấu chưa đọc; không có thông báo. | Phía Shop có số "3 tin chưa đọc". |
| D-68 | P1 | Bấm "Xem" trên thẻ sản phẩm của AI: trang chuyển nhưng khung chat vẫn đè gần hết trang sản phẩm. Thẻ không có nút thêm vào giỏ. | |
| D-69 | P1 | Khung chat nổi đè lên menu tài khoản: khi chat mở không bấm được "Đăng xuất". | z-index. |
| D-70 | P1 | Nhắn Shop từ trang sản phẩm chèn bản nháp có link thô `https://demo…/products/<uuid>`; tin gửi đi là chữ, link không bấm được, không có thẻ sản phẩm (trong khi đơn hàng có thẻ "Xem đơn"). | |
| D-71 | P2 | Danh sách hội thoại vẫn ghi "Đơn được nhắc tới: #828F2C9D" dưới tin mới nhất không liên quan đơn. | |
| D-72 | P2 | Phía Shop: nút nổi bật nhất là "Lưu trữ hội thoại"; không có khung thông tin khách/đơn của khách, không có câu trả lời mẫu. | `/seller/messages`. |
| D-73 | P2 | Trên điện thoại, mở Chat luôn ra phiên AI trống thay vì phiên đang dở; còn nút "Mở rộng" và "Mở toàn màn hình" vô nghĩa khi đã toàn màn hình; mở từ trang sản phẩm không gợi ý nhắn Shop đó. | 375×812. |
| D-74 | P2 | Lịch sử AI đặt tên phiên theo câu đầu ("tim ao khoac nam…") dù chủ đề đã đổi; có nút "Xóa toàn bộ lịch sử" nằm sẵn ở cuối danh sách. | |
| D-75 | P2 | Có 3 lối vào chat trên desktop (icon header, bong bóng "Chat" góc dưới, nút "Nhắn tin"), trên điện thoại thêm thanh dưới. | |

## Hủy đơn, đổi trả, hoàn tiền

Đã test trên demo: khách hủy đơn COD chờ xác nhận và đơn SePay chờ thanh toán (tồn được trả lại đủ), khách bị chặn hủy đơn đã xác nhận, Shop hủy đơn đã xác nhận, Shop duyệt và kiểm một yêu cầu trả hàng, xem đổi trả phía khách và Admin. Không test được hoàn tiền thật vì SePay trên demo là QR thật (không có nút giả lập) và ví đều 0 ₫. Quy tắc tiền đối chiếu bằng code.

| Mã | Mức | Vấn đề | Căn cứ |
| --- | --- | --- | --- |
| D-80 | P0 | Hoàn tiền SePay không bao giờ chạy: provider mặc định `DisabledRefundProvider` luôn trả UNKNOWN; đơn đã trả bằng chuyển khoản mà bị hủy/hoàn sẽ treo "đang đối soát" không hạn. | `payment/refund.runner.ts:18-22`, `refund.worker.ts`. |
| D-81 | P0 | Tài liệu mâu thuẫn: BR-30 ghi không khôi phục lượt, BR-42 ghi hủy đơn thì "lượt voucher giữ được trả lại", code không trả: voucher đã dùng mất luôn khi hủy, kể cả do Shop hủy hoặc hệ thống hủy. Hủy 1 đơn trong lần đặt nhiều Store thì đơn còn lại vẫn giữ phần giảm giá sàn đã chia. | `voucher/voucher.repository.ts:495-505`, `voucher.service.ts:59-60`; `docs/business-rules.md` BR-42. |
| D-82 | P0 | Trả hàng không có thời hạn cho Shop: 6 yêu cầu trên demo nằm "Chờ duyệt"/"Đã duyệt" từ 3/12; không tự chuyển Admin, không tự duyệt. Dashboard Shop lại ghi "Phản hồi trong 48h". | Không có runner hạn trả hàng (`returns/returns.runner.ts`). |
| D-83 | P0 | Không có hạn bàn giao cho đơn vị giao: đơn "Chờ lấy hàng" từ 3/12 vẫn treo; chỉ có hạn 48 giờ cho bước xác nhận. | `order.service.ts:355-361`. |
| D-84 | P1 | Trách nhiệm "khách chịu phí" không đổi số tiền: luôn hoàn toàn bộ `payable_vnd` gồm cả phí giao; màn hình Shop vừa cho chọn "khách chịu phí" vừa ghi "không trừ phí gửi trả". | `refund.service.ts:27`, `returns.service.ts:153`. |
| D-85 | P1 | Không trả được một phần: phải kiểm đủ mọi dòng, đủ số lượng, nếu không yêu cầu đứng ở "Đã duyệt". Không có ảnh/bằng chứng khi gửi yêu cầu, Shop và Admin không thấy hàng lỗi. | `returns.service.ts:43-58, 85, 119`. |
| D-86 | P1 | Sau khi Shop duyệt, màn hình chuyển ngay sang form "Kiểm hàng trả" bấm được, lưu thì báo "Bộ phận giao hàng cần bàn giao kiện trả…" kèm UUID và câu "Dữ liệu hoặc quyền đã thay đổi". Không cho biết khách đã đặt lấy hàng trả chưa, kiện đang ở đâu; ô "Hướng dẫn gửi trả" lại bảo khách tự gửi tới kho. | `/seller/returns`, `returns.service.ts:113-116`. |
| D-87 | P1 | Trang đổi trả của khách: đang chờ Shop duyệt đã ghi "Hoàn tiền · Đang xử lý hoàn tiền"; không thấy lại lý do mình gửi; không hủy được yêu cầu; nút "Yêu cầu Admin xem xét" chỉ có sau khi Shop duyệt, nên Shop im lặng thì khách không làm gì được. | `/customer/returns`, `ReturnActions.tsx:592`. |
| D-88 | P1 | Mặc định trách nhiệm là "Chưa thống nhất — chuyển Admin xem xét" ngay cả khi Shop chọn Chấp thuận; Admin dùng cùng form nên có thể "chuyển Admin" cho chính mình. Admin có nút "Lưu kiểm hàng" (việc của kho Shop). Không có hàng đợi riêng cho vụ tranh chấp. | `ReturnActions.tsx:67-68`, `/admin?tab=returns`. |
| D-89 | P1 | Shop hủy đơn đã xác nhận không có bước hỏi lại; lý do "Sản phẩm hết hàng" vẫn cộng tồn trở lại (tồn ảo). Đơn đã hủy vẫn có "In phiếu gửi hàng (AWB)". | `order.service.ts:420-423, 460-464`. |
| D-90 | P1 | Đơn đã xác nhận: khách chỉ thấy "Muốn hủy, hãy nhắn tin cho Shop", không có nút mở chat với đơn, không có "yêu cầu hủy" để Shop chấp nhận/từ chối. | Chi tiết đơn CONFIRMED. |
| D-91 | P1 | Hộp hủy của khách không nói voucher sẽ mất, không nói đơn cùng lần đặt vẫn giữ nguyên; trang chi tiết đơn chờ thanh toán ghi "Chờ cửa hàng đặt lịch giao hàng" và không có hạn thanh toán. | Chi tiết đơn AWAITING_PAYMENT. |
| D-92 | P2 | Đơn chưa trả giữ hết tồn (13/13) trong thời gian QR còn hạn; trang sản phẩm báo "Hãy chọn phân loại còn hàng" dù chỉ có một phân loại. Trang thanh toán SePay có 2 nút không tên, không có nút hủy. | Trang sản phẩm, `/orders/:id/pay`. |
| D-93 | P2 | Ghi chú kiểm hàng bắt buộc nhưng không đánh dấu, chỉ báo bằng thông báo trình duyệt tiếng Anh. Hộp "Xử lý đơn hàng" của Shop không có role dialog. | `/seller/returns`, `/seller/orders`. |

### Chạy trọn một vòng trả hàng trên demo (15/12)

Đơn COD #E7ED6504 (Khách hàng A, An Nhiên, váy 399.000 ₫, giảm Shop 39.900 ₫ + sàn 25.000 ₫, phí giao 20.000 ₫, phải trả 354.100 ₫): Shop xác nhận → chuẩn bị → gọi Delivery → điều phối lấy, giao, thu COD → khách gửi trả (lỗi đường may) → Shop duyệt, chọn lỗi Store → khách đặt lấy hàng trả → điều phối giao kiện về kho → Shop kiểm (1 hỏng) → Shop xác nhận đã hoàn COD bằng biên nhận tự khai → hoàn tất. Luồng chạy hết, không lỗi kỹ thuật; báo cáo doanh thu loại đơn đã hoàn.

| Mã | Mức | Vấn đề | Căn cứ |
| --- | --- | --- | --- |
| D-94 | P0 | Hoàn tiền đơn COD là việc ngoài hệ thống: Shop tự chuyển khoản cho khách rồi tự nhập "mã biên nhận, người nhận, thời điểm" và tích ô cam kết. Khách không có chỗ nhập tài khoản nhận tiền, không xác nhận đã nhận, và sau khi Hoàn tất thì không còn nút khiếu nại. Trong khi đó tiền COD vẫn đang ở đơn vị giao (vận đơn gốc còn "Nộp COD"). Sàn lớn hoàn vào ví sàn. | `/seller/returns` "Xác nhận hoàn COD thủ công", `cod-refund.service.ts`. Đề xuất: hoàn vào ví PBL6 (đã có ví số dư ở checkout). |
| D-95 | P1 | Khách chỉ thấy "Hoàn tiền · Đã xác nhận hoàn", không biết tiền về đâu, bao nhiêu, khi nào. Đơn hoàn đủ vẫn mang trạng thái "Đã giao / Hoàn tất" ở cả hai phía; timeline khách đã hiện "Hoàn tất" ngay lúc giao dù còn 7 ngày đổi trả. | Chi tiết đơn khách và danh sách đơn Store. |
| D-96 | P1 | Hướng dẫn mâu thuẫn sau khi Shop duyệt: một dòng bảo "Gửi trả tới: Kho nhận trả…", dòng dưới lại bảo "Delivery sẽ lấy tại địa chỉ nhận đơn · Đặt lịch". Trước khi khách bấm đặt lịch, Shop thấy mục "Giao hàng qua nền tảng" trống và form kiểm hàng đã mở. | Trang đổi trả phía khách và Shop. |
| D-97 | P1 | Hệ thống tự hủy sau 48 giờ không chạy trên demo: đơn #A6B7E807 (An Nhiên) vẫn "Chờ xác nhận" từ 3/12. Cần kiểm tra worker M2 trên server. | `/seller/orders`; BR-42. |
| D-98 | P2 | Trang điều phối không phân biệt kiện giao đi và kiện trả về (kiện trả chỉ hiện người nhận "Kho nhận trả…"). Shop có thể bấm "In phiếu gửi hàng (AWB)" khi đơn còn chờ xác nhận, chưa có vận đơn. | `/delivery/ops`, hộp "Xử lý đơn hàng". |
| D-99 | P2 | Tìm "An Nhiên" không ra gì: ô tìm toàn sàn không khớp tên Shop. Ô thời điểm hoàn hiển thị kiểu mm/dd/yyyy. Kiểm hàng ghi "Đã cộng tồn theo kiểm hàng" dù số bán lại được là 0. | Trang chủ, `/seller/returns`. |

## Đối chiếu với quy trình của các sàn lớn

Nguồn là bài hướng dẫn công khai (blog Shopee, GHN, Sapo, BigSeller, VnExpress, FPT Shop), không phải tài liệu chính thức cho người bán; số ngày giữa các nguồn có chỗ khác nhau, nên chỉ dùng làm mốc tham khảo. Phần "PBL6" lấy từ code và `docs/business-rules.md`.

| Mã | Bước | Các sàn lớn (Shopee là chính) | PBL6 hiện tại | Đề xuất |
| --- | --- | --- | --- | --- |
| D-100 | Khách hủy sau khi Shop xác nhận | Khách gửi "yêu cầu hủy"; Shop có 24 giờ chấp nhận/từ chối, im lặng thì sàn tự chấp nhận. | BR-44: chỉ hiện "nhắn tin cho Shop"; không có yêu cầu hủy, không có hạn. | Thêm `CANCEL_REQUESTED` cho CONFIRMED/PROCESSING (chưa bàn giao), hạn 24 giờ, quá hạn tự hủy. |
| D-101 | Hạn chuẩn bị/bàn giao | Shop phải chuẩn bị hàng trong khoảng 2–3 ngày, quá hạn đơn tự hủy và tính vào tỷ lệ giao trễ/hủy của Shop. | Chỉ có hạn 48 giờ cho bước xác nhận (BR-42); CONFIRMED/PROCESSING/chờ lấy hàng treo không hạn (D-83). | Hạn bàn giao `ORDER_HANDOVER_DEADLINE_HOURS`, quá hạn hủy với lý do `HANDOVER_TIMEOUT`, hoàn tiền. |
| D-102 | Voucher khi hủy | Voucher còn hạn được trả lại vào ví sau khi hủy; sàn/đối tác hủy thì có thể bù voucher. | BR-30 ghi "không khôi phục lượt", BR-42 lại ghi "trả lại"; code theo BR-30 (D-81). | Chốt một quy tắc: trả lượt voucher khi hủy trước giao (mọi bên hủy), sửa BR-30/BR-42 cho khớp. |
| D-103 | Hoàn tiền | Đơn trả trước bị hủy: hoàn về ví sàn trong vòng khoảng 24 giờ; về ngân hàng/ví ngoài vài ngày làm việc. | Ví: tức thì. SePay: provider tắt, treo mãi (D-80). | Với demo: hoàn SePay về ví PBL6 (hoặc provider sandbox) thay vì để UNKNOWN; hiện hạn dự kiến cho khách. |
| D-104 | Gửi yêu cầu trả hàng | Chọn lý do theo danh mục (chưa nhận, thiếu, sai, hỏng, đổi ý), chọn sản phẩm và số lượng, chọn "chỉ hoàn tiền" hoặc "trả hàng hoàn tiền", bắt buộc ảnh/video. | Chỉ có loại (Trả hàng hoàn tiền / Đổi hàng) và ô lý do tự do; trả cả đơn; không có ảnh (D-85). Chat đã có đính kèm ảnh/video nên có thể dùng lại. | Danh mục lý do, chọn dòng + số lượng, đính kèm ảnh (dùng lại upload của chat). |
| D-105 | Thời hạn đổi trả | Shopee 15 ngày từ khi giao (có giai đoạn 7 ngày tùy ngành hàng); Lazada 7–15 ngày tùy sản phẩm. | Cố định 7×24 giờ từ lúc giao thành công; thẻ đơn có nút "Yêu cầu đổi trả" khi còn hạn, hạn hiện trong chi tiết đơn. | Giữ 7 ngày cho demo; hiện số ngày còn lại ngay trên thẻ đơn. |
| D-106 | Shop phản hồi trả hàng | Shop có khoảng 2 ngày phản hồi; im lặng thì sàn hoàn tiền cho khách. Từ 2022 Shopee trực tiếp tiếp nhận và quyết định, Shop chỉ khiếu nại kèm bằng chứng. | Không hạn, không tự xử lý; Admin dùng chung form với Shop (D-82, D-88). | Hạn 48 giờ, quá hạn tự duyệt; khi không thống nhất thì chuyển hàng đợi tranh chấp của Admin có quyết định hoàn toàn phần/một phần. |
| D-107 | Lấy hàng trả | Sàn tạo vận đơn chiều về khi yêu cầu được duyệt; Shop thấy kiện đang về. | Khách phải tự bấm "Đặt lịch" sau khi Shop duyệt; Shop/Admin không thấy trạng thái kiện (D-86). | Tự tạo lượt lấy hàng trả khi duyệt (PLATFORM), hiện trạng thái kiện ở phía Shop và Admin. |
| D-108 | Hoàn một phần, ai chịu phí | Shop được đề xuất hoàn một phần; phí gửi trả theo lỗi (Shop lỗi: Shop chịu; đổi ý: khách chịu hoặc theo chính sách). | Luôn hoàn đủ `payable_vnd` gồm phí giao; lựa chọn "khách chịu phí" không đổi số tiền (D-84). | Tính tiền hoàn theo dòng được duyệt, trừ phí chiều về khi lỗi do khách; hiện số tiền ở bước duyệt. |
| D-109 | Giao thất bại / bom hàng COD | Giao lại 1–2 lần rồi hoàn về Shop; tài khoản có từ 3 đơn giao thất bại do lỗi khách trong 90 ngày bị khóa COD. | Delivery có FAIL/REDELIVER/RETURN do điều phối bấm tay, không giới hạn số lần; không chặn COD với khách hay bom hàng. | Giới hạn số lần giao lại; đếm đơn từ chối nhận theo khách và tắt COD khi vượt ngưỡng. |
| D-110 | Tiền về Shop | Tiền giữ ở sàn, chuyển vào số dư Shop khi khách xác nhận đã nhận hoặc vài ngày sau giao nếu không có yêu cầu trả hàng; Shop rút về ngân hàng. | Không có số dư/đối soát cho Shop (BR-15: không settlement thật); doanh thu chỉ là báo cáo. | Ngoài phạm vi đồ án; ghi rõ trong tài liệu hoặc thêm số dư "dự kiến" chỉ để hiển thị. |
| D-111 | Khách xác nhận đã nhận | Có nút "Đã nhận được hàng" (đẩy nhanh việc trả tiền cho Shop) và tự xác nhận sau vài ngày. | Đã bỏ nút; COMPLETED do đơn vị giao cập nhật. Trạng thái hiển thị gộp "ĐÃ GIAO / HOÀN TẤT". | Hợp lý khi không có settlement; nên tách nhãn "Đã giao" và "Hoàn tất (hết hạn đổi trả)". |

Điểm PBL6 đã khớp hoặc tốt hơn: hủy tự do khi chưa xác nhận, tự hủy khi Shop không xác nhận trong 48 giờ, hoàn tồn khi hủy, chỉ đánh giá được đơn đã hoàn tất, chat gắn ngữ cảnh đơn (`order_id`), có loại "Đổi hàng".

Nguồn tham khảo:
- https://ghn.vn/blogs/tip-ban-hang/cach-huy-don-hang-tren-shopee
- https://ghn.vn/blogs/tip-ban-hang/quy-trinh-xu-ly-don-hang-shopee-nhu-the-nao-thoi-gian-bao-lau
- https://www.sapo.vn/blog/chinh-sach-tra-hang-hoan-tien-shopee-moi-nhat
- https://vnreview.vn/threads/shopee-cho-phep-nguoi-dung-yeu-cau-hoan-tien-khong-can-tra-hang-quyen-loi-cua-nguoi-ban-co-dang-bi-bo-qua.20294/latest
- https://shopee.vn/blog/cach-tra-hang-hoan-tien-tren-shopee/
- https://shopee.vn/blog/shopee-khong-cho-thanh-toan-khi-nhan-hang/
- https://ghn.vn/blogs/tip-ban-hang/giao-hang-khong-thanh-cong-tren-shopee-co-giao-lai-khong
- https://www.bigseller.com/blog/articleDetails/shopee-tra-tien-cho-nguoi-ban-khi-nao.4996.htm
- https://www.bigseller.com/blog/articleDetails/thoi-gian-chuan-bi-hang-shopee-la-gi.3965.htm
- https://voh.com.vn/apps/cach-doi-tra-hang-tren-lazada-509701.html
- https://fptshop.com.vn/tin-tuc/danh-gia/hoan-tien-lazada-la-gi-183065

## Dữ liệu test đã tạo trên demo

- Khách hàng A: đơn COD #7D18CCFC (đã đặt lịch Delivery), SePay #F4A81A1A, #05FE5867 (chưa trả).
- Khách hàng B: đơn COD #8295FFF5 (đã hủy), địa chỉ "Test Nguoi Nhan", tin nhắn "[TEST]" tới Mây Xanh Living, giỏ có 13 ấm trà.
- Khách hàng B: đơn SePay #A4B888F0 (13 ấm trà, đã hủy), #8F46A980 (balo, chờ thanh toán, sẽ hết hạn); đơn #5714226A bị An Nhiên hủy.
- An Nhiên: yêu cầu trả #161E4E16 đã được duyệt (khách chịu phí, ghi chú "[TEST]").
- Vòng trả hàng đầy đủ: đơn #E7ED6504 (Khách hàng A, An Nhiên), yêu cầu trả #27AAC511 đã hoàn tất với biên nhận "TEST-RCPT-001"; vận đơn giao #325BEF1C (chưa "Nộp COD"), vận đơn trả #CFA703E5.

## Trạng thái sửa (15/12/2026)

Đã sửa trên nhánh `codex/live-ui-search-api` theo kế hoạch P0 + P1:

- **Tiền:** D-01, D-05, D-06, D-80, D-81, D-84, D-94, D-102, D-103, D-108. Hoàn SePay/COD vào ví PBL6; voucher được trả lượt khi đơn huỷ trước khi giao; số tiền hoàn tính theo bên có lỗi.
- **Thời hạn:** D-82, D-83, D-86, D-90, D-96, D-100, D-101, D-106, D-107.
  - Hạn bàn giao 72 giờ.
  - Shop không phản hồi yêu cầu trả hàng trong 48 giờ thì tự duyệt, và hệ thống tự đặt lấy hàng trả.
  - Yêu cầu huỷ sau khi Shop xác nhận; Shop không trả lời trong 24 giờ thì tự chấp nhận.
- **Địa chỉ và phí:** D-02, D-03, D-04, D-08.
  - Địa chỉ theo 34 tỉnh, không còn quận/huyện.
  - Backend kiểm tra tỉnh/phường và số điện thoại.
  - Phụ phí khác tỉnh 15.000 ₫.
  - Khách đổi được địa chỉ khi đơn chưa xác nhận.
- **Đổi trả và trạng thái:** D-09, D-10, D-13, D-16, D-85 (lý do theo danh mục), D-87, D-88 (bỏ mặc định "Chưa thống nhất"), D-89, D-91, D-95, D-111.
- **Người mua, Shop, Admin:** D-07, D-11, D-12, D-14, D-15, D-17 (đã hết từ trước), D-20, D-21, D-40, D-41, D-42, D-43, D-97.
- **Đổi trả, phần sau (b691d80):**
  - D-85: khách chọn món và số lượng trả, gửi kèm tối đa 3 ảnh. Trả một phần thì hoàn phần tiền hàng, không hoàn phí giao.
  - D-88: tab "Tranh chấp" cho Admin; Admin chỉ ra phán quyết, không dùng form kiểm hàng của Shop.
- **Chat và AI (b691d80, f33294a):** D-18, D-60, D-61, D-62, D-63, D-64, D-65, D-66 (trạng thái đang soạn rõ hơn, chưa stream), D-67, D-68, D-69, D-70. D-19 dùng luồng gửi ảnh có sẵn của chat Shop.
- **Lỗi phát sinh khi deploy:** tìm sản phẩm trả 500 (d9446af); đường dẫn worker trong compose của server.
- **Lỗi tìm ra khi test trên demo (539dfa6):**
  - Worker M2 dừng ở bước hạn bàn giao do truy vấn đọc cột không có. Từ 7847bb4 đến 539dfa6, các bước sau nó không chạy trên demo: hạn yêu cầu huỷ, trả tồn kho, hoàn hàng giao lỗi, tự duyệt trả hàng. Nay mỗi bước chạy riêng và ghi log theo tên.
  - AI loại câu so sánh có nêu chênh lệch giá; thẻ đơn hiện mã lý do thô (CONFIRM_TIMEOUT); đơn đã hoàn đủ vẫn có nút "Yêu cầu đổi trả".
- **Vòng trả một phần + tranh chấp (đơn #3D533CA7, 15/12):** khách trả 1/2 túi kèm ảnh, số tiền 291.470 ₫ (phần hàng, không phí giao) → Shop từ chối → khách yêu cầu Admin → Admin xử khách đúng → hệ thống tự tạo vận đơn lấy hàng trả → Shop kiểm hàng (hỏng) → 291.470 ₫ vào ví khách. Lỗi tìm ra và đã sửa:
  - Đơn hoàn một phần hiện "Đã hoàn tiền" như hoàn đủ. Order có thêm `refunded_vnd`; nhãn ghi "Hoàn tất · Đã hoàn 291.470 ₫".
  - Sau khi khách yêu cầu Admin, trang khách vẫn ghi "Chờ cửa hàng xét duyệt"; nay ghi Admin đang xem xét.
  - Shop ghi hàng hỏng nhưng thấy "Đã cộng tồn theo kiểm hàng" (kho thực tế không cộng); nhãn nay theo biên bản kiểm hàng.
  - Admin chỉ thấy lý do khách khiếu nại trong "Lịch sử đổi trả" (đang thu gọn); nay hiện "Khách khiếu nại" ngay trên ô phán quyết.

## Rà soát UX Shop và Admin (15/12, sau đợt sửa P0/P1)

Đi qua tổng quan, đơn, vận đơn, sản phẩm, tồn kho, báo cáo của Shop (desktop và mobile 375px) và tổng quan, đơn, giao nhận, kiểm duyệt, gian hàng của Admin.

Đã sửa ngay:
- Danh sách đơn Admin hiện "Đã hoàn tiền" cho đơn hoàn một phần (truy vấn danh sách Admin chưa trả `refunded_vnd`).
- Danh sách đơn Admin hiện "Store: <UUID>" thay cho tên Store.

Còn lại:

| Mã | Mức | Vai trò | Vấn đề |
|---|---|---|---|
| D-112 | P1 | Shop, Admin | 18 vận đơn giao kẹt "Đã lấy hàng" từ 2/12 (#01AFB53A, #7552F02C, #717EF0D8…) không có cảnh báo. Cột "Xử lý" ở trang Vận đơn của Shop luôn trống, tổng quan Admin ghi "Không có việc tồn đọng". |
| D-113 | P1 | Shop | Tab đơn "Chờ lấy hàng" (CONFIRMED) đứng trước "Đang đóng gói" (PROCESSING), trong khi từ D-41 nút "Xác nhận đơn" đi thẳng sang PROCESSING. Tên tab sai thứ tự công việc và khác nhãn trạng thái ("Đang chuẩn bị"). |
| D-114 | P1 | Shop | Không chọn nhiều đơn được: không xác nhận, in AWB hay đặt lấy hàng hàng loạt. Tab trạng thái không có số đếm. |
| D-115 | P2 | Shop | "Tất cả" ở trang Đơn hàng có 21 đơn nhưng báo cáo ghi 24, vì tab "Tất cả" bỏ qua đơn hết hạn thanh toán. |
| D-116 | P2 | Shop | Báo cáo loại trọn đơn hoàn một phần khỏi "Tiền hàng đơn hoàn tất" (#3D533CA7 bị bỏ cả 867.000 ₫ dù chỉ hoàn 291.470 ₫). Chưa có số "Shop thực nhận" (gắn với D-110). |
| D-117 | P2 | Shop | Thẻ tổng quan tô đỏ/cam cả khi bằng 0. "Tin nhắn khách chờ: Duy trì phản hồi ≥ 85%" không hiện tỉ lệ thật. Không có doanh số hôm nay/7 ngày. |
| D-118 | P2 | Shop | Danh sách sản phẩm không có ô tìm, không có cột tồn; tồn kho là 74 dòng phẳng không gom theo sản phẩm, không đưa dòng hết/sắp hết lên đầu. |
| D-119 | P2 | Shop | Mobile: hamburger, dải menu ngang và dải tab chồng nhau, nội dung bắt đầu ở nửa dưới màn hình; thẻ đơn hiện UUID đầy đủ. Header Shop vẫn có link "Bán hàng cùng PBL6". |
| D-120 | P2 | Admin | Danh sách Store không có số đơn, doanh số, tỉ lệ hoàn/hủy, đánh giá; chỉ có "Khóa Store", hiện "Phiên bản: 1" và "Mã đối chiếu". |
| D-121 | P2 | Admin | Kiểm duyệt sản phẩm là danh sách toàn bộ sản phẩm, không có hàng đợi (mới đăng, bị báo cáo). Mỗi thẻ lặp "Tên/trạng thái Store hiện tại" và mã Store. |
| D-122 | P2 | Admin | Trang Danh mục hiện cùng lúc 4 form (tạo/sửa danh mục, tạo/sửa loại). Mỗi dòng vận đơn lặp "Mở cổng điều phối Delivery ↗". Đầu mỗi tab lặp "Duyệt gian hàng →" và "Về cửa hàng". |
| D-46 | P2 | Tất cả | 503 "Chưa kiểm tra được giới hạn truy cập" xảy ra cả khi không deploy (khoảng 8 phút sau deploy web, 15/12). |
| D-123 | P1 | Khách, Shop | 3 yêu cầu trả "Đã duyệt" từ 2/12 (giao qua nền tảng, lỗi khách: #161E4E16, #B1AB62E0, #CC44A09A) không có vận đơn lấy hàng trả. `scheduleReturnPickup` chỉ chạy lúc chuyển REQUESTED → APPROVED, không có bước quét lại; khách không còn nút đặt lịch (D-107), nên yêu cầu kẹt mãi. |
| D-124 | P2 | Khách, Shop | Tin "nhắn Shop" từ trang sản phẩm lưu sản phẩm dưới dạng chữ trong bản nháp. Khách gõ vào dòng đầu thì nội dung dính vào tên sản phẩm ("Áo thun Everyday cổ trònShop còn size L…"): thẻ sản phẩm không hiện, dòng "Khách nhắc sản phẩm" bên Shop mang cả câu hỏi. |
| D-125 | P2 | Shop | Nhật ký Store hiện mã thô và dính chữ: "IMAGE_ADDTúi mini…", "Điều chỉnh khoTúi mini…"; cột người thực hiện hiện UUID. |
| D-126 | P2 | Shop | Trang gian hàng có cả "Lưu nháp", "Xuất bản" và "Lưu nháp và xuất bản". Cài đặt ghi "Cước phí giao hàng cố định" dù đã có phụ phí khác tỉnh (D-04); nhãn "Return Address" tiếng Anh. |
| D-127 | P2 | Admin | Hồ sơ mở gian hàng dùng bố cục riêng (không có menu quản trị, có "← Quay lại trang quản trị"). Danh sách tài khoản không có cột/bộ lọc vai trò, hiện "Phiên bản: 0" và "Mã đối chiếu". |
| D-128 | P2 | Tất cả | Trong một phiên test 15/12, API lỗi chập chờn 3 lần (503 edge, "Không kết nối được API" khi đăng nhập nhanh và ở Hồ sơ giao thất bại của Admin); tải lại thì hết. Log edge-guard, gateway, tunnel không có lỗi; chưa rõ nguyên nhân. |

Làm lại khu Shop (15/12, theo phản hồi "rối, nhỏ, bí bách"):
- Một thanh đầu trang (logo, tên gian hàng, "Về trang mua sắm", tài khoản), bỏ dải tiện ích và breadcrumb. Menu 9 mục việc hằng ngày + nhóm "Cửa hàng", có số việc chờ ở Đơn hàng, Đổi trả, Tin nhắn; nút thu gọn nằm cuối menu.
- Chữ trong khu Shop tối thiểu 13px (nội dung 14px), bỏ chữ in hoa ở nhãn và tiêu đề bảng, bảng cuộn theo trang thay vì khung 520px.
- Trang Đơn hàng: mỗi đơn một dòng (khoảng 80px thay vì 145–225px), tab theo đúng thứ tự công việc có số đếm (D-113), nút "Xác nhận" ngay trên dòng và chọn nhiều đơn để xác nhận hàng loạt (D-114, phần xác nhận). Đơn đang giao quá lâu có nhãn đỏ "Đặt N ngày, chưa giao xong" (một phần D-112).
- Tổng quan: thẻ bằng 0 để màu xám; thẻ "Đang chuẩn bị" đếm đơn PROCESSING; bỏ câu "Duy trì phản hồi ≥ 85%" (một phần D-117).
- Vòng 2, theo Seller Center của Shopee/Lazada (phản hồi "vẫn rối mắt"): nền xám, mỗi khối là một thẻ trắng không viền; menu chia nhóm Đơn hàng / Sản phẩm / Khách hàng / Quản lý Shop, bỏ icon khi menu mở rộng; tab dạng gạch chân; trạng thái trong bảng là chữ màu thay cho nhãn xám; thao tác phụ trên dòng là link xanh, chỉ việc tiếp theo là nút đặc.
- Tổng quan vòng 2: còn "Việc cần làm" (một hàng số, số có việc màu xanh) và "Phân tích bán hàng" 7 ngày (giá trị đơn, số đơn, hàng đã giao xong, đã hoàn tiền; có thêm doanh số theo D-117); thiết lập shop và quyền nằm ở cột phải. Bỏ 3 thẻ đếm, "Thông tin vận hành" và dải "đã hoàn tất 4/4 bước".
- Vòng 3 (phản hồi "đơn chưa chia kỹ, thiếu link"): danh sách đơn thành từng khối như Shopee: dòng đầu có mã đơn, giờ đặt, người nhận, "Nhắn khách"; từng món có ảnh, link trang sản phẩm, phân loại, SKU, số lượng, đơn giá; cột Khách trả / Trạng thái (kèm hạn xác nhận 48 giờ, lý do hủy) / Vận chuyển. Tab "Đã xác nhận" ẩn khi trống, thêm tab "Trả hàng / Hoàn tiền". Chi tiết đơn có "Thông tin thanh toán" (tiền hàng, voucher Shop/sàn, phí giao, khách trả, đã hoàn) và link sản phẩm.
- Tồn kho vòng 3 (D-118): gom phân loại dưới từng sản phẩm, có ảnh, "Sửa sản phẩm", "Xem trên gian hàng", tổng có thể bán; nhãn Hết hàng/Sắp hết; đổi "Tồn thương mại" thành "Tồn kho"; điện thoại hiện dạng thẻ có nhãn.

Còn lại:
- Toàn bộ P2, D-109 (chặn COD với khách hay bom hàng), D-110 (số dư Shop).
- D-112 (cảnh báo ở trang Vận đơn và Admin), D-114 (in AWB, đặt lấy hàng hàng loạt), D-123 (P1 mới từ rà soát Shop/Admin).
- D-66: trả lời AI theo dạng stream.
- Địa chỉ cũ không chuyển sang 34 tỉnh (ADR-24): chấp nhận cho demo, cần migration trước khi dùng thật.

## Rà soát UX khu Shop trên desktop, vòng 4 (15/12, 1440px)

Xem lại các trang Shop còn lại sau khi làm Đơn hàng, Tồn kho và trang chi tiết đơn. So với Seller Center của Shopee/Lazada. Chưa sửa.

### P1: khó dùng hằng ngày

- D-129 Sản phẩm: danh sách không có cột kho (tổng có thể bán), phải sang Tồn kho mới biết. Dòng phụ "1 ảnh sản phẩm" ít giá trị; nên là SKU/mã sản phẩm. Tab không có số đếm.
- D-130 Sản phẩm: "Chi tiết" vẫn mở popup, nội dung trùng trang sửa và thiếu tồn kho, đã bán theo phân loại. Nên bỏ popup, cho mở rộng các phân loại ngay trong dòng (giá, tồn, SKU) như Shopee.
- D-131 Sửa sản phẩm: mỗi tab có nút lưu riêng (Lưu, Lưu thuộc tính, Áp giá vào bản nháp…), form hẹp giữa trang rộng. Phân loại là các khối gập từng cái; Shopee dùng một bảng phân loại sửa trực tiếp giá/kho/SKU và một thanh "Lưu" cố định cuối trang. Khung gợi ý "Công thức đặt tên chuẩn SEO" ví dụ bằng tên thương hiệu thật.
- D-132 Vận chuyển: lọc trạng thái là ô chọn, không phải tab có số đếm; cột "Xử lý" trống; thiếu người nhận, món, tiền thu hộ, hạn giao/lần cập nhật cuối. Mã vận đơn dài chiếm dòng. Vận đơn "Đã lấy hàng" từ 3/12 không có cảnh báo trễ. Tiêu đề "Vận đơn" khác menu "Vận chuyển". Chưa in nhiều phiếu/đặt lấy hàng loạt (D-114).
- D-133 Đổi trả: mã đơn trong bảng và trong trang chi tiết không bấm được để mở trang đơn; chi tiết không có tên khách và "Nhắn khách"; ảnh khách gửi chỉ là ảnh nhỏ. Vẫn còn kiểu cũ (dòng chữ in hoa "HỒ SƠ CHI TIẾT & XỬ LÝ YÊU CẦU", "Chờ xét duyệt: 0" lơ lửng).
- D-134 Giao thất bại / hoàn về: một mục menu riêng cho trang gần như luôn trống, trùng nhóm "Chuyển hoàn" ở Vận chuyển. Nên gộp vào Vận chuyển (tab Chuyển hoàn) hoặc Đổi trả.
- D-135 Tin nhắn: khung chat chỉ cao khoảng nửa màn hình, phía dưới bỏ trống. Không có cột thông tin khách (đơn gần đây, sản phẩm đang hỏi) như chat Shopee; dữ liệu last_order_id đã có. Thẻ sản phẩm dính chữ "Áo thun Everyday cổ trònShop còn size…". Nút đỏ nổi bật nhất lại là "Lưu trữ hội thoại". Màu be của kiểu cũ.
- D-136 Báo cáo: bộ chọn ngày chiếm nửa màn hình (ô lớn, nút đỏ cả hàng), nhãn "Đến trước ngày (không bao gồm)" khó hiểu, ngày hiện dạng 2026-11-16. Không có biểu đồ theo ngày, không có sản phẩm bán chạy. 4 thẻ số 4 màu khác nhau; bảng bên dưới lặp lại đúng các số đó.
- D-137 Nhật ký: tab nguồn và ô "Khu vực nhật ký" là cùng một bộ lọc hiện hai lần, nhãn lại khác nhau. Bộ lọc xếp dọc chiếm cả màn hình; ô "Hành động" bắt gõ mã tiếng Anh (UPDATE, ADJUST). Bảng hiện mã thô (IMAGE_ADD) và UUID người dùng, sản phẩm.

### P2: chưa gọn

- D-138 Voucher: vẫn kiểu cũ (tab dạng viên, 3 nút viền mỗi dòng, "Dừng voucher" đỏ). Giờ có cả giây. Khung "Gợi ý thiết lập" luôn mở. Không có số đơn/doanh thu từ voucher.
- D-139 Thông tin gian hàng: các nút "Sửa …" là chữ đậm nằm dưới từng dòng thay vì link bên phải; thêm nút "Chỉnh sửa gian hàng" trùng. "Return Address" tiếng Anh, "1.5 ngày" dùng dấu chấm. Không hiện điểm lấy hàng dù Tổng quan có nhắc.
- D-140 Trang gian hàng: không có xem trước bên cạnh khi soạn; nút "Đọc lại" khó hiểu; ô "Hiển thị nội dung trên trang gian hàng" không nói rõ tắt thì sao.
- D-141 Nhân viên: hiện email và "ID: 56226a97…" thay vì tên; nút "Thêm" không rõ là gì; có thẻ main lồng trong main.
- D-142 Chung: còn trộn "Store", "Shop", "gian hàng" trong tiêu đề ("Sản phẩm của Store", "Quản lý nhân viên Store", "Nhật ký Store", "Voucher gian hàng"). Nhiều trang còn nút "Làm mới" ở đầu trang.

## Rà soát Thêm / Sửa sản phẩm (15/12, 1440px)

Xem trên demo với Shop An Nhiên, so với trang đăng sản phẩm của Shopee/Lazada. Chưa sửa.

### P1: khó dùng hằng ngày

- D-143 Thêm và Sửa là hai giao diện khác nhau. Thêm là một form dài có 4 khối và thanh lưu ở dưới. Sửa chia 5 tab, mỗi tab có nút lưu riêng (D-131). Người bán phải học hai cách. Nên dùng chung một trang có các khối giống nhau và một thanh lưu.
- D-144 Tồn kho:
  - Khi tạo sản phẩm không nhập được tồn. "Lưu & Mở bán ngay" tạo sản phẩm Đang bán với tồn 0 nên khách không mua được, phải sang Tồn kho điều chỉnh từng phân loại.
  - Tab "Tồn kho" trong trang sửa là link sang `/seller/inventory`, rời khỏi trang sửa.
  - Cần cột "Kho hàng" trong bảng phân loại. API `adjustInventory` đã có, gọi được sau khi tạo.
- D-145 Ảnh:
  - Chỉ dán được link https, không tải ảnh từ máy. Banner ở Trang trí Shop đã tải được tệp, ảnh sản phẩm thì chưa (cần backend).
  - Các nút "Mẫu Áo thun / Giày / Ba lô / Đồng hồ" là dữ liệu demo nhưng hiện với mọi Shop.
  - Ảnh chỉ được lưu sau khi sản phẩm đã tạo, nên nếu lỗi thì sản phẩm vẫn được tạo mà thiếu ảnh.
- D-146 Bảng phân loại khi thêm:
  - Cột "Tên hiển thị *" bắt nhập cho từng dòng dù đã có Màu/Size.
  - Cột "Trạng thái" hiện "Mặc định / Thứ 2", thực ra là thứ tự.
  - Không có cột kho.
  - Tiêu đề "DANH SÁCH BIẾN THỂ SKU" viết hoa và còn chữ "biến thể"; nút "+ + Thêm Nhóm phân loại 2" bị lặp dấu +.
- D-147 Sửa phân loại:
  - Mỗi phân loại là một khối gập, phải mở từng khối để đổi giá.
  - Thêm phân loại là form từng cái (SKU, tên hiển thị, giá, Kích cỡ, Màu sắc gõ tự do), khác với khi tạo (chọn thẻ).
  - Không thêm được một giá trị mới cho cả nhóm (ví dụ thêm màu Đen cho mọi size) trong một lần.
- D-148 Ngành hàng:
  - Ô chọn trộn "Danh mục · Thời trang" với "Thời trang · Bộ sưu tập 2026" (8 dòng), không rõ nên chọn dòng nào và không tìm được.
  - Sau khi tạo không đổi được, trang sửa chỉ hiện chữ.
- D-149 Nút "Lưu & Mở bán ngay" mờ khi thiếu thông tin nhưng không nói thiếu gì (không có title hay dòng báo).

### P2: chưa gọn

- D-150 Chữ:
  - Huy hiệu "Đăng sản phẩm nhanh" và câu giới thiệu dài không cần.
  - Khung "Công thức đặt tên chuẩn SEO" luôn mở ở cả hai trang.
  - Khối 4 "Lưu ý đóng gói & vận chuyển" chỉ là chữ và gọi "Quản lý Tồn kho" (menu ghi "Tồn kho").
  - Trang sửa còn chữ "Biến thể" (D-142).
- D-151 Trang sửa chưa dùng khung trang chung:
  - Nút "← Quay lại" có viền to, tiêu đề hai dòng, trong khối lại có tiêu đề "Sửa sản phẩm".
  - "Điều kiện bán" gập nằm giữa hàng tab và form.
  - Ở danh sách, tên sản phẩm không bấm được, chỉ có nút "Sửa".
- Ghi chú: không có cân nặng hay kích thước kiện như Shopee. Phí giao ở đây cố định theo Shop nên tạm chấp nhận.

### Đã sửa (15/12)

Thêm và Sửa sản phẩm dùng chung `features/seller/ProductForm.tsx`: ba khối (Thông tin, Ảnh, Bán hàng) và một thanh lưu.
- D-143: một bố cục cho cả hai trang. Trang sửa lưu bằng một lần `updateProduct` (tên, mô tả, trạng thái, thuộc tính, toàn bộ phân loại), không còn tab và nút lưu riêng.
- D-144: bảng phân loại có cột Kho. Khi tạo, kho được ghi bằng `adjustInventory` ngay sau khi có phân loại; khi sửa, phần chênh lệch được ghi vào lịch sử kho. Bỏ tab "Tồn kho" chuyển trang.
- D-146, D-147: phân loại chọn bằng thẻ, bảng tự sinh theo tổ hợp; tên hiển thị tự lấy từ Màu/Size; phân loại đã lưu không bị xoá mà bỏ chọn ô "Bán".
- D-149: thanh lưu ghi "Còn thiếu: …".
- D-150, D-151: bỏ huy hiệu, câu giới thiệu, khung SEO và khối lưu ý; ảnh mẫu thu vào "Ảnh mẫu"; đầu trang dùng khung chung.
- Còn lại: D-145 tải ảnh từ máy (cần backend), D-148 danh sách ngành hàng (dữ liệu taxonomy), ngành hàng vẫn không đổi được sau khi tạo.

Danh sách sản phẩm (đợt 3, 15/12):
- D-129: thêm cột Kho (tổng có thể bán, "Hết hàng" tô đỏ) và giá dạng khoảng thấp–cao; dòng phụ là SKU hoặc số phân loại.
- D-130: bỏ popup "Chi tiết". Bấm số phân loại để mở bảng phân loại ngay trong dòng, sửa nhanh giá và kho rồi lưu một lần; tên sản phẩm mở trang sửa. Thông tin kiểm duyệt xem ở trang sửa.
- Xoá form tạo sản phẩm cũ còn sót trong `ProductList.tsx` (không còn được dùng).
