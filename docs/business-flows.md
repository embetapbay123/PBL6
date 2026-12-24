# Luồng nghiệp vụ

Viết lại ngày 24/12/2026 theo code hiện tại. Các luồng đã được đi bằng đơn thật trên một bản PBL6 riêng: đặt hàng COD và trả bằng ví, chuẩn bị, giao, giao lại, chuyển hoàn, hủy, trả hàng, đổi hàng, phân xử, tạm nghỉ và năm hạn tự động. Trả bằng mã QR, tiền tới muộn và giao hỏng đơn trả trước chỉ đối chiếu với code.

Trang này nói **ai làm gì, ở đâu, kết quả ra sao**. Điều kiện chính xác nằm ở [quy tắc nghiệp vụ](business-rules.md) (mã BR), trạng thái của từng đối tượng ở [bảng chuyển trạng thái](state-transitions.md).

## Các bên

| Bên | Làm gì | Vào ở |
| --- | --- | --- |
| Người mua | Đặt hàng, trả tiền, xin hủy, trả hàng, đánh giá | `/`, `/customer/…` |
| Shop | Chủ Shop và nhân viên: chuẩn bị hàng, trả lời yêu cầu, kiểm hàng hoàn | `/seller/…` |
| Đơn vị giao | PBL6 Delivery: lấy hàng, giao, thu hộ, trả hàng về Shop | `/delivery/` |
| Quản trị | Duyệt Shop, phân xử tranh chấp, theo dõi vận chuyển và đối soát | `/admin` |
| Hệ thống | Tự hủy, tự duyệt, đặt lấy hàng trả, hoàn tiền vào ví | Tiến trình nền của commerce-service |

## Trạng thái đơn hàng

```mermaid
stateDiagram-v2
  [*] --> PREPARING: Đặt hàng
  PREPARING --> AWAITING_PAYMENT: Trả online
  PREPARING --> PENDING: COD, đã trừ tồn
  AWAITING_PAYMENT --> RECOVERING: Nhận tiền, đang trừ tồn
  RECOVERING --> PENDING: Đã trừ tồn
  AWAITING_PAYMENT --> EXPIRED: Quá 15 phút
  RECOVERING --> EXPIRED: Không còn hàng, hoàn tiền
  AWAITING_PAYMENT --> CANCELLED: Hủy
  PENDING --> CONFIRMED: Shop bấm Chuẩn bị hàng
  PENDING --> CANCELLED: Hủy hoặc quá 48 giờ
  CONFIRMED --> PROCESSING: Cùng lần bấm đó
  CONFIRMED --> CANCELLED: Hủy hoặc quá 72 giờ
  PROCESSING --> SHIPPED: Đơn vị giao lấy hàng
  PROCESSING --> CANCELLED: Đồng ý yêu cầu hủy hoặc quá 72 giờ
  SHIPPED --> COMPLETED: Giao xong, đã thu đủ tiền
  SHIPPED --> CANCELLED: Giao hỏng, hàng đã về và kiểm xong
```

| Trạng thái | Người mua thấy | Shop thấy (tab) |
| --- | --- | --- |
| AWAITING_PAYMENT | Chờ thanh toán | Chờ thanh toán |
| PENDING | Chờ xác nhận | Chờ lấy hàng, mục Chưa xử lý |
| CONFIRMED, PROCESSING | Đã xác nhận, Đang chuẩn bị | Chờ lấy hàng; sang mục Đã xử lý khi đã gọi lấy hàng |
| SHIPPED | Chờ giao hàng | Đang giao |
| COMPLETED | Hoàn thành | Đã giao |
| CANCELLED, EXPIRED | Đã hủy, Hết hạn thanh toán | Trả hàng/Hoàn tiền/Hủy |

Trả hàng không đổi trạng thái đơn: đơn vẫn COMPLETED, yêu cầu trả hàng có trạng thái riêng.

## Thời hạn

| Việc | Hạn | Quá hạn thì | Đổi bằng |
| --- | --- | --- | --- |
| Giá đã báo ở trang thanh toán | 15 phút | Phải tính lại giá | Viết trong code |
| Trả tiền online | 15 phút từ lúc đặt | EXPIRED, trả tồn và lượt voucher | Viết trong code |
| Shop nhận đơn (BR-42) | 48 giờ từ PENDING | Hủy `CONFIRM_TIMEOUT` | `ORDER_CONFIRM_DEADLINE_HOURS` |
| Đơn vị giao lấy hàng (BR-47) | 72 giờ từ CONFIRMED | Hủy `HANDOVER_TIMEOUT` | `ORDER_HANDOVER_DEADLINE_HOURS` |
| Shop trả lời yêu cầu hủy (BR-49) | 24 giờ | Tự đồng ý hủy | `CANCEL_REQUEST_RESPONSE_HOURS` |
| Người mua gửi yêu cầu trả hàng | 7×24 giờ từ lúc giao xong | Không gửi được nữa | Chính sách chốt trên đơn |
| Shop trả lời yêu cầu trả hàng (BR-48) | 48 giờ | Tự duyệt, Shop chịu lỗi | `RETURN_STORE_RESPONSE_HOURS` |
| Shop khiếu nại kiện trả (BR-55) | 48 giờ từ lúc kiện về kho | Không khiếu nại được nữa | Viết trong code |

`infrastructure/compose.yaml` mới truyền `ORDER_CONFIRM_DEADLINE_HOURS` vào máy chủ; muốn đổi ba hạn kia phải thêm biến ở đó. Giao diện Shop đếm ngược 48 và 72 giờ bằng số viết sẵn trong `frontend/src/features/seller/orders/toShip.ts`. Đổi hạn thì phải sửa cả tệp này.

## 1. Đặt hàng và thanh toán

| Bước | Ai | Màn hình | Kết quả |
| --- | --- | --- | --- |
| 1 | Người mua | Trang sản phẩm, giỏ hàng | Chọn phân loại, số lượng; Mua Ngay hoặc chọn từ giỏ |
| 2 | Người mua | Thanh toán | Chọn địa chỉ, voucher, cách trả tiền cho **từng Shop**. Máy chủ báo giá |
| 3 | Người mua | Bấm Đặt hàng | Giữ tồn mọi món, rồi tạo một đơn cho mỗi Shop trong cùng một lần |
| 4a | Hệ thống | COD | Trừ tồn, đơn vào PENDING |
| 4b | Người mua | Online: QR hoặc ví PBL6 | Nhận đủ tiền thì trừ tồn, đơn vào PENDING |

- Bất kỳ món, voucher hay Shop nào không hợp lệ thì không tạo đơn nào (BR-18).
- Các đơn cùng lần mua chỉ chung `purchase_group_id`. Tiền, trạng thái và việc hủy độc lập (BR-16).
- Đã nhận tiền nhưng chưa trừ được tồn: đơn ở RECOVERING và tự thử lại, không thu thêm. Hết hàng thật thì EXPIRED và hoàn tiền (BR-22).
- Tiền online tới sau khi đơn hết hạn: không mở lại đơn, hoàn vào ví (BR-23).
- Shop đang tạm nghỉ: vẫn xem được sản phẩm, không đặt được (BR-52).
- Khi đơn còn AWAITING_PAYMENT hoặc PENDING, người mua đổi được địa chỉ nếu phí giao không đổi (BR-50).

## 2. Shop chuẩn bị và bàn giao

| Bước | Ai | Màn hình | Kết quả |
| --- | --- | --- | --- |
| 1 | Shop | Tất cả đơn, tab Chờ lấy hàng | Đơn gần hạn xếp trước, có đếm ngược |
| 2 | Shop | **Chuẩn bị hàng**: chọn ngày lấy, cỡ kiện, ghi chú cho người giao | Một lần bấm: PENDING → CONFIRMED → PROCESSING, rồi tạo vận đơn |
| 3 | Hệ thống | | Lấy mã vận đơn, thường sau vài giây. Kiện thành READY_FOR_PICKUP |
| 4 | Shop | In phiếu giao, dán lên kiện | Mỗi kiện một trang A5 |
| 5 | Đơn vị giao | Phân người giao, xác nhận đã lấy | Đơn thành SHIPPED |

- Nhiều đơn thì dùng **Giao Hàng Loạt**: chọn nhiều đơn, gọi lấy hàng và in một lần. Đơn nào lỗi thì chỉ đơn đó phải thử lại.
- **Bàn Giao Đơn Hàng** gộp kiện theo ngày và đơn vị giao để hai bên ký nhận.
- Lỡ giữa chừng thì bấm lại: hệ thống làm tiếp từ bước dở, không tạo vận đơn thứ hai.
- Ngày lấy hàng chỉ chọn trong danh sách máy chủ đưa ra (BR-53). Hết khung giờ lấy hàng thì ngày sớm nhất là ngày mai.
- Đang có yêu cầu hủy chờ trả lời thì chưa gọi lấy hàng được.
- Shop không tự chuyển đơn sang Đang giao hay Đã giao. Đơn vị giao báo (BR-43).

## 3. Giao hàng và thu tiền

| Kiện | Đơn | Ai cập nhật |
| --- | --- | --- |
| PICKED_UP | SHIPPED | Đơn vị giao |
| IN_TRANSIT, OUT_FOR_DELIVERY | SHIPPED | Đơn vị giao |
| DELIVERED | COMPLETED nếu đã đủ tiền | Đơn vị giao |
| DELIVERY_ATTEMPT_FAILED | SHIPPED, chờ Shop chọn | Đơn vị giao, bắt buộc ghi lý do |

- COD: lúc báo giao xong phải nhập đúng số tiền thu hộ, sai số thì không lưu được. Nộp tiền về nền tảng là bước riêng, không làm đơn đổi trạng thái.
- Người mua không cần bấm "Đã nhận được hàng": giao xong và đủ tiền là hoàn thành.
- Từ lúc giao xong: tính 7 ngày trả hàng, mở đánh giá từng món (một món một lần, sửa được), và đơn được tính vào doanh thu.

## 4. Giao không thành công

| Bước | Ai | Kết quả |
| --- | --- | --- |
| 1 | Đơn vị giao | Báo giao hỏng kèm lý do |
| 2a | Shop chọn **Giao lại** | Kiện trở lại IN_TRANSIT |
| 2b | Shop chọn **Chuyển hoàn**, xác nhận | Kiện RETURNING, mở hồ sơ ở Giao không thành công. Không quay lại được |
| 3 | Đơn vị giao | Trả kiện về Shop: RETURNED |
| 4 | Shop | Kiểm từng món: Thực nhận = Bán lại được + Hỏng + Chờ kiểm |
| 5 | Shop | Bấm đối chiếu khi đã nhận đủ và không còn món Chờ kiểm |
| 6 | Hệ thống | Cộng tồn món bán lại được; hoàn tiền vào ví nếu đã trả online; đóng hồ sơ, đơn thành CANCELLED |

COD chưa thu tiền nên không hoàn gì.

## 5. Hủy đơn

| Đơn đang ở | Người mua | Shop | Hệ thống |
| --- | --- | --- | --- |
| AWAITING_PAYMENT | Hủy ngay | Hủy, ghi lý do | Hết hạn sau 15 phút |
| PENDING | Hủy ngay | Hủy, ghi lý do | Hủy sau 48 giờ |
| CONFIRMED | Gửi yêu cầu hủy | Hủy, ghi lý do | Hủy sau 72 giờ |
| PROCESSING, chưa lấy hàng | Gửi yêu cầu hủy | Chỉ trả lời yêu cầu của người mua | Hủy sau 72 giờ |
| SHIPPED trở đi | Không hủy | Không hủy | |

Yêu cầu hủy của người mua:

1. REQUESTED: Shop có 24 giờ để **Đồng ý hủy** hoặc **Từ chối** kèm lý do. Không trả lời thì tự đồng ý.
2. Chưa có vận đơn thì đơn hủy ngay. Đã có vận đơn thì yêu cầu thành CANCELLING và chờ đơn vị giao hủy kiện.
3. Kiện hủy xong: ACCEPTED, đơn CANCELLED. Kiện đã bị lấy trước đó: yêu cầu bị từ chối và đơn giao tiếp.

Khi đơn hủy: hoàn đủ tiền đã trả vào ví, trả lại tồn, trả lượt voucher nếu mọi đơn cùng dùng voucher đó đều đã đóng (BR-25, BR-30). Shop hủy với lý do "Sản phẩm hết hàng" thì **không** cộng lại tồn.

## 6. Trả hàng và hoàn tiền

| Bước | Ai | Trạng thái yêu cầu | Việc |
| --- | --- | --- | --- |
| 1 | Người mua | REQUESTED | Chọn món, số lượng, lý do, mô tả, tối đa 3 ảnh. Rút được khi Shop chưa trả lời |
| 2 | Shop | APPROVED hoặc REJECTED | Chọn bên chịu lỗi và ghi quyết định. Quá 48 giờ thì tự duyệt, Shop chịu lỗi |
| 3 | Hệ thống | APPROVED | Tự đặt đơn vị giao tới lấy kiện trả |
| 4 | Đơn vị giao | APPROVED | Lấy kiện, giao về kho Shop |
| 5 | Shop | RECEIVED | Kiểm từng món. Còn thiếu hoặc Chờ kiểm thì vẫn ở APPROVED |
| 6 | Hệ thống | COMPLETED | Cộng tồn món bán lại được, hoàn tiền vào ví, đóng yêu cầu |

| Trường hợp | Tiền hoàn |
| --- | --- |
| Trả cả đơn, Shop chịu lỗi | Toàn bộ số đã trả, gồm phí giao |
| Trả cả đơn, người mua đổi ý | Số đã trả trừ phí giao ban đầu |
| Chỉ trả một số món | Tiền của các món đó sau giảm giá, không gồm phí giao |

- Đơn COD cũng hoàn vào ví PBL6. Ví dùng để trả đơn khác, chưa rút ra ngân hàng được.
- Mỗi đơn có một yêu cầu trả hàng.

### Đổi hàng

Bước 1 đến 5 như trên. Sau khi kiểm hàng, Shop chọn phân loại thay thế của đúng sản phẩm đó và cùng giá, hệ thống trừ tồn, Shop đặt lấy kiện đổi. Đơn vị giao lấy kiện thì yêu cầu thành EXCHANGE_SENT; giao xong, người mua xác nhận thì COMPLETED. Shop không còn hàng để đổi thì đề nghị hoàn tiền; kiện đổi bị trả về thì hệ thống tự đề nghị. Người mua đồng ý thì đi tiếp theo luồng hoàn tiền.

### Tranh chấp

| Ai mở | Khi nào |
| --- | --- |
| Người mua | Shop đã từ chối, hoặc yêu cầu đang APPROVED/RECEIVED |
| Shop | Kiện trả đã về kho chưa quá 48 giờ |

Không mở được khi quản trị đã phân xử hoặc đã có khoản hoàn. Trong lúc tranh chấp, Shop vẫn kiểm hàng được nhưng tiền chưa hoàn. Yêu cầu còn REQUESTED thì chờ quản trị, không tự duyệt.

Quản trị xem lời của hai bên và ảnh, rồi chọn một kết quả cuối cùng:

- **Khách đúng, Shop chịu**: hoàn đủ. Nếu Shop đã từ chối trước đó thì yêu cầu được duyệt và tự đặt lấy hàng trả.
- **Khách đổi ý**: hoàn trừ phí giao. Nếu yêu cầu chưa được duyệt thì bị từ chối hẳn.

Sau phán quyết, Shop vẫn phải kiểm hàng xong thì tiền mới hoàn.

## 7. Cài đặt của Shop

| Việc | Ai | Ảnh hưởng |
| --- | --- | --- |
| Khung giờ lấy hàng | Chủ Shop | Ngày lấy hàng được chọn |
| Tạm nghỉ, lời nhắn, ngày mở lại | Chủ Shop | Khóa đặt mới. Đơn đã đặt vẫn tính hạn như thường |
| Ghi chú trên đơn | Người xử lý đơn | Chỉ Shop thấy |
| Voucher, nhân viên, báo cáo, trang trí | Chủ Shop | Nhân viên không vào được |

## 8. Quản trị

| Việc | Kết quả |
| --- | --- |
| Duyệt đơn mở Shop | Duyệt thì tạo Shop và quyền chủ Shop; từ chối phải ghi lý do, gửi lại bằng đơn mới |
| Khóa Shop | Ngừng bán mới, đơn cũ vẫn xử lý tiếp |
| Ẩn sản phẩm, đánh giá | Có lý do và nhật ký; Shop không tự gỡ được |
| Kho lấy hàng của Shop | Shop không có kho đang bật thì không đặt hàng được. Còn đơn chưa bàn giao thì không tắt được |
| Phân xử tranh chấp | Xem mục 6 |
| COD thu trên đơn đã đóng | Không tự ghi nhận. Vận đơn báo `COD_ON_CLOSED_ORDER` để người đối soát quyết định |

## Chỗ còn hở

Đây là chỗ code chưa xử lý, không phải quy tắc. Cần quyết định trước khi sửa.

| Chỗ hở | Hậu quả |
| --- | --- |
| Sau khi bấm Chuẩn bị hàng, Shop không tự hủy được | Đóng gói mới biết hết hàng thì phải nhờ người mua xin hủy, hoặc chờ hết 72 giờ |
| Kiện trả đã về nhưng Shop không kiểm thì không có hạn | Tiền của người mua bị treo; quản trị phân xử xong vẫn phải có người kiểm hàng |
| Giao hỏng mà Shop không chọn Giao lại hay Chuyển hoàn thì không có hạn; hàng hoàn chưa kiểm cũng vậy | Đơn đứng ở Đang giao, đơn trả trước chưa được hoàn |
| Không giới hạn số lần giao lại | Kiện có thể giao lại mãi |
| Phí giao của kiện trả chỉ ghi bên chịu, chưa thu của ai | Báo cáo không có khoản này |

## Code ở đâu

| Phần | Tệp trong `backend/commerce-service/src/` |
| --- | --- |
| Báo giá, đặt hàng | `order/checkout.service.ts`, `order/checkout.runner.ts` |
| Chuyển trạng thái, hủy, các hạn | `order/order.service.ts`, `order/order-cancellation.ts` |
| Tồn kho theo đơn | `order/order-inventory.runner.ts` |
| Vận đơn, đồng bộ đơn vị giao | `shipping/shipping.service.ts`, `shipping/delivery-sync.ts`, `shipping/shipping.transitions.ts` |
| Giờ lấy hàng, tạm nghỉ | `shipping/store-shipping-setting.ts` |
| Trả hàng, tranh chấp, tự duyệt | `returns/returns.service.ts`, `returns/returns.runner.ts` |
| Giao không thành công | `returns/delivery-return.service.ts`, `returns/delivery-return.runner.ts` |
| Hoàn tiền vào ví | `payment/refund.runner.ts`, `payment/wallet-credit.ts` |

Thao tác được phép của đơn vị giao: `backend/delivery-service/src/contracts.ts`.
