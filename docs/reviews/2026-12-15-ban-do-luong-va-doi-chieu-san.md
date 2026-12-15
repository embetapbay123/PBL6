# Bản đồ luồng PBL6 và đối chiếu với Shopee, Lazada

Ngày 15/12/2026. Tài liệu này thay cách sửa từng trang lẻ bằng cách nhìn theo **luồng công việc**: mỗi luồng đi qua nhiều trang, nên sửa theo luồng thì các trang liên quan đổi cùng lúc và dùng chung một khuôn giao diện.

- Phần "PBL6" lấy từ code (`frontend/src/features/*/routes.tsx`, `live/seller/*`), [quy tắc nghiệp vụ](../business-rules.md) và lần đi lại trên demo ngày 15/12.
- Phần "Shopee/Lazada" lấy từ hướng dẫn công khai cho người bán (GHN, Sapo, BigSeller, Misa eShop, blog Shopee). Đây không phải tài liệu chính thức, tên menu có thể khác theo phiên bản. Chỉ mượn cách tổ chức luồng và bố cục, không chép nhận diện thương hiệu.
- Mã D-xx trỏ tới [note rà soát](2026-12-14-demo-ux-findings.md).

## 1. Vai trò và khu vực

| Vai trò | Khu vực | Trang hiện có |
| --- | --- | --- |
| Người mua | Web công khai, `/customer/*` | Trang chủ, tìm kiếm, sản phẩm, gian hàng, giỏ, thanh toán, đơn, đổi trả, ví, địa chỉ, tin nhắn, thông báo, yêu thích, đánh giá, đăng ký mở Shop, lời mời làm nhân viên |
| Chủ Shop, nhân viên | `/seller/*` | Tổng quan, Đơn hàng (+ trang chi tiết), Vận chuyển, Đổi trả, Giao thất bại, Sản phẩm (+ thêm/sửa), Tồn kho, Tin nhắn, Voucher, Báo cáo, Thông tin gian hàng, Trang gian hàng, Nhân viên, Nhật ký |
| Admin sàn | `/admin?tab=…` | Tổng quan + hàng đợi (đơn mở Shop, thanh toán chưa rõ, đơn đang đối soát, hoàn tiền lỗi), Người dùng, Gian hàng, Danh mục, Sản phẩm, Đánh giá, Đơn, Đổi trả, Vận chuyển, Voucher sàn, AI |
| Điều phối giao hàng | Ứng dụng Delivery riêng | Lấy hàng, giao, giao lại, hoàn về |

## 2. Các luồng và vòng đời đơn

```mermaid
flowchart LR
  subgraph Mua[Người mua]
    A1[Tìm, xem sản phẩm] --> A2[Giỏ nhiều Shop] --> A3[Thanh toán: địa chỉ, phí, voucher, COD/SePay/Ví]
  end
  A3 --> O1((Chờ thanh toán)) --> O2((Chờ xác nhận))
  A3 --> O2
  subgraph Shop[Shop]
    O2 -->|48 giờ| O3((Đã xác nhận / chuẩn bị))
    O3 -->|72 giờ, in phiếu| O4((Chờ lấy hàng))
  end
  subgraph Giao[Đơn vị giao]
    O4 --> O5((Đang giao)) --> O6((Đã giao))
    O5 --> F1((Giao thất bại → hoàn về Shop))
  end
  O6 -->|7 ngày| O7((Hoàn tất)) --> R1[Đánh giá]
  O6 --> T1[Yêu cầu trả hàng] -->|Shop 48 giờ hoặc tự duyệt| T2[Lấy hàng trả] --> T3[Shop kiểm hàng] --> T4[Hoàn vào ví]
  T3 -.không đồng ý.-> T5[Admin phân xử]
  O2 -.khách hủy.-> X((Đã hủy, hoàn ví, trả voucher))
  O3 -.yêu cầu hủy, Shop 24 giờ.-> X
```

Các hạn 48/72/24/48 giờ và hoàn vào ví đã làm ở đợt sửa P0/P1 (BR-42, BR-47, BR-48, BR-49). Về nghiệp vụ, vòng đời đơn đã gần với sàn lớn. **Phần còn lệch chủ yếu là cách các trang Shop chia và trình bày luồng**, không phải quy tắc.

## 3. Đối chiếu theo luồng

Mức: ✅ tương đương · 🟡 có nhưng khó dùng hoặc thiếu bước · ❌ chưa có.

### Người mua

| Luồng | PBL6 hiện tại | Shopee/Lazada | Mức | Còn lệch |
| --- | --- | --- | --- | --- |
| M1 Tìm và mua | Tìm kiếm, lọc thuộc tính, trang sản phẩm chọn phân loại, giỏ chia theo Shop | Giống | ✅ | Kiểm lại trên demo các mục P2 D-22…D-28 |
| M2 Thanh toán | Một lần đặt tạo một đơn cho mỗi Shop; voucher Shop + sàn; phí theo tỉnh; COD/SePay/Ví | Giống; một lần thanh toán cho cả giỏ | 🟡 | SePay vẫn mỗi đơn một mã chuyển khoản (D-05, cố ý vì BR-40) |
| M3 Theo dõi, hủy | Tab trạng thái, hủy tự do trước xác nhận, yêu cầu hủy sau xác nhận | Giống | ✅ | — |
| M4 Trả hàng | Lý do theo danh mục, chọn dòng, ảnh, tự lấy hàng trả, hoàn ví | Giống; thêm "chỉ hoàn tiền" không trả hàng | ✅ | — |
| M5 Đánh giá | Đánh giá đơn hoàn tất | Giống; Shop trả lời được đánh giá | 🟡 | Shop không trả lời được (xem S6) |
| M6 Chat | Chat theo Shop, gắn thẻ sản phẩm/đơn, ảnh | Giống | ✅ | — |

### Shop (phần lệch nhiều nhất)

| Luồng | PBL6 hiện tại | Shopee/Lazada | Mức | Còn lệch |
| --- | --- | --- | --- | --- |
| S1 Đăng và sửa sản phẩm | Trang sửa chia 5 tab, mỗi tab một nút lưu; phân loại là các khối gập; "Chi tiết" mở popup; danh sách không có kho và đã bán | Một trang dài chia khối (Thông tin cơ bản → Chi tiết → Thông tin bán hàng → Vận chuyển → Khác), mục lục bên cạnh, **bảng phân loại** sửa trực tiếp giá/kho/SKU, áp giá hàng loạt, thanh "Lưu" cố định cuối trang. Danh sách có Doanh số, Giá, Kho, mở rộng phân loại ngay trong dòng | 🟡 | D-129, D-130, D-131 |
| S2 Kho | Trang Tồn kho riêng, nhóm theo sản phẩm, điều chỉnh có lý do | Kho sửa ngay trong danh sách sản phẩm; báo sắp hết hàng | 🟡 | Kho tách khỏi Sản phẩm; nên gộp: Sản phẩm hiện kho, sửa nhanh tại chỗ, "Tồn kho" thành lịch sử biến động |
| S3 Xử lý đơn | Đơn hàng: tab trạng thái, xác nhận hàng loạt, trang chi tiết riêng. In phiếu và theo dõi kiện nằm ở trang Vận chuyển khác | Một nơi "Quản lý đơn": Chờ xác nhận → **Chờ lấy hàng** (Chưa xử lý / Đã xử lý) → Đang giao → Đã giao → Đơn hủy → Trả hàng/Hoàn tiền → Giao không thành công. "Giao hàng loạt" chọn nhiều đơn, in phiếu, sắp theo hạn giao | 🟡 | D-114, D-132; đơn và vận đơn bị tách hai trang |
| S4 Vận chuyển | Trang Vận đơn liệt kê theo chặng; trang Giao thất bại riêng | Là một tab trong luồng đơn; cài đặt vận chuyển (đơn vị, địa chỉ lấy hàng) ở mục riêng | 🟡 | D-132, D-134 |
| S5 Đổi trả | Danh sách + trang chi tiết, kiểm hàng, khiếu nại lên Admin | Tab "Trả hàng/Hoàn tiền" trong Quản lý đơn, có hạn phản hồi đếm ngược | 🟡 | D-133: không link về đơn, thiếu khách, kiểu cũ |
| S6 Chăm sóc khách | Tin nhắn; không có trang đánh giá phía Shop; không có thông báo cho Shop | Chat có cột thông tin khách và đơn gần đây, trả lời nhanh; "Quản lý đánh giá" có trả lời; chuông thông báo | 🟡/❌ | D-135; thiếu quản lý đánh giá, thông báo Shop |
| S7 Marketing | Voucher Shop | "Kênh Marketing": voucher, khuyến mãi, combo, flash sale…; mỗi chương trình có hiệu quả (đơn, doanh thu) | 🟡 | D-138; ngoài voucher là ngoài phạm vi đồ án |
| S8 Tài chính, số liệu | Báo cáo: tổng hợp tiền theo kỳ, CSV | "Tài chính" (doanh thu sẽ/đã thanh toán, số dư) và "Phân tích bán hàng" (biểu đồ, sản phẩm bán chạy, tỷ lệ chuyển đổi) | 🟡 | D-136; không có số dư (D-110, cố ý) |
| S9 Thiết lập Shop | Thông tin gian hàng, Trang gian hàng, Nhân viên, Nhật ký | "Quản lý Shop" (hồ sơ, trang trí, danh mục) và "Thiết lập" (địa chỉ, vận chuyển, tài khoản phụ) | 🟡 | D-137, D-139…D-141 |

### Admin và giao hàng

| Luồng | PBL6 hiện tại | Sàn lớn | Mức | Còn lệch |
| --- | --- | --- | --- | --- |
| A1 Duyệt Shop, khóa tài khoản | Có, kèm lý do và nhật ký | Giống | ✅ | — |
| A2 Kiểm duyệt sản phẩm, đánh giá | Ẩn/hiện có lý do | Giống, thêm chấm điểm vi phạm | ✅ | — |
| A3 Tranh chấp trả hàng | Hàng đợi riêng, quyết định hoàn đủ, một phần hoặc từ chối | Giống | ✅ | Chưa rà lại giao diện Admin sau đợt sửa |
| A4 Giám sát tiền | Hàng đợi thanh toán chưa rõ, hoàn tiền lỗi, đối soát | Giống | ✅ | — |
| G1 Giao hàng | Điều phối bấm tay; giao lại và hoàn về | Giới hạn số lần giao, chặn COD khách hay bom hàng | 🟡 | D-109, để sau |

**Kết luận:** người mua và Admin đã gần với sàn lớn. Khoảng cách tập trung ở **Kênh người bán**, do ba nguyên nhân gốc:

1. **Chia menu theo bảng dữ liệu, không theo công việc.** Đơn, vận đơn, giao thất bại, đổi trả là bốn trang, trong khi người bán coi đó là một luồng "xử lý đơn". Sản phẩm và kho cũng tách đôi.
2. **Mỗi trang một kiểu giao diện**, vì được làm ở các thời điểm khác nhau: tab dạng viên, ô chọn, tab gạch dưới; popup, trang riêng hay khối gập; nút "Làm mới" ở đầu trang; nhiều nút lưu.
3. **Thiếu thông tin nối các trang**: mã đơn không bấm được, không có tên khách, không có số đếm trên tab.

## 4. Kênh người bán đề xuất

Gom 15 mục menu còn 6 nhóm theo công việc:

| Nhóm | Mục | Gộp từ trang cũ |
| --- | --- | --- |
| Tổng quan | Việc cần làm (số đếm theo hạn), số liệu hôm nay | Tổng quan |
| **Đơn hàng** | Tất cả · Chờ xác nhận · Chờ lấy hàng · Đang giao · Đã giao · Đơn hủy · Trả hàng/Hoàn tiền · Giao không thành công (là **tab** của một trang) | Đơn hàng, Vận chuyển, Đổi trả, Giao thất bại |
| | Giao hàng loạt (chọn đơn → in phiếu → đánh dấu đã đóng gói) | Thao tác ở tab Chờ lấy hàng |
| **Sản phẩm** | Tất cả sản phẩm (có cột kho, đã bán, sửa nhanh giá/kho) · Thêm sản phẩm | Sản phẩm, Tồn kho |
| | Lịch sử kho (biến động, đối chiếu kỳ) | Phần còn lại của Tồn kho |
| **Chăm sóc khách hàng** | Tin nhắn · Đánh giá (mới) | Tin nhắn |
| **Marketing** | Voucher | Voucher |
| **Tài chính và số liệu** | Doanh thu và dòng tiền · Phân tích bán hàng | Báo cáo |
| **Shop** | Hồ sơ Shop · Trang trí Shop · Địa chỉ và vận chuyển · Nhân viên · Nhật ký | Thông tin gian hàng, Trang gian hàng, Nhân viên, Nhật ký |

Đường dẫn cũ (`/seller/shipping`, `/seller/returns`, `/seller/delivery-returns`, `/seller/inventory`) chuyển hướng sang tab tương ứng để không gãy link và test.

## 5. Khuôn trang dùng chung

Làm một lần rồi áp cho mọi trang Shop, thay vì chỉnh từng trang:

| Khuôn | Quy ước |
| --- | --- |
| Trang danh sách | Tiêu đề + một nút chính bên phải → **tab gạch dưới có số đếm** → thanh lọc một hàng (ô tìm, 1–3 ô chọn, khoảng ngày) → bảng. Không có nút "Làm mới" (dữ liệu tự làm mới khi quay lại trang). |
| Bảng | Cột đầu là đối tượng (ảnh nhỏ + tên là link + mã phụ); số tiền và số lượng căn phải; trạng thái là nhãn màu thống nhất; cột cuối tối đa 1 nút chính + menu "Khác". Dòng có thể mở rộng (phân loại, món trong đơn). Chọn nhiều thì hiện thanh thao tác hàng loạt. |
| Trang chi tiết | Link quay lại → tiêu đề + trạng thái → hai cột: thông tin (trái), thao tác (phải, dính khi cuộn). Không dùng popup cho nội dung xem; popup chỉ để xác nhận thao tác không hoàn tác. |
| Form dài | Một trang chia khối, mục lục bên trái, **một thanh Lưu cố định** cuối trang, báo lỗi tại ô. |
| Chữ | Một cách gọi: "Shop" trong Kênh người bán, "gian hàng" ở phía người mua; "phân loại" thay "biến thể"; giờ dạng "dd/MM HH:mm"; không có mã kỹ thuật hay UUID. |

Khuôn trang chi tiết đơn (commit 175ca73) và danh sách đơn (fef1a5c) đã theo hướng này, dùng làm mẫu.

## 6. Lộ trình theo luồng

Mỗi đợt xong một luồng từ đầu đến cuối, kiểm tra bằng cách đi lại đúng luồng đó trên demo.

| Đợt | Nội dung | Gồm | Xong khi |
| --- | --- | --- | --- |
| 1 | Khung chung | Menu 6 nhóm, chuyển hướng đường dẫn cũ, thành phần dùng chung (tab có số đếm, thanh lọc, bảng mở rộng, thanh lưu), thống nhất chữ (D-142) | Mọi trang Shop dùng chung khung; test điều hướng qua |
| 2 | Xử lý đơn | Gộp Đơn/Vận chuyển/Đổi trả/Giao thất bại thành tab; tab Chờ lấy hàng có Giao hàng loạt và in phiếu; tab Trả hàng có hạn đếm ngược, link đơn, khách (D-114, D-132…D-134) | Đi được: đơn mới → xác nhận → in phiếu → bàn giao → giao xong → trả hàng → kiểm hàng, không rời trang Đơn hàng trừ trang chi tiết |
| 3 | Sản phẩm và kho | Danh sách có kho, đã bán, mở rộng phân loại, sửa nhanh; trang thêm/sửa một trang với bảng phân loại và thanh Lưu; bỏ popup Chi tiết (D-129…D-131) | Tạo sản phẩm 2 cấp phân loại và sửa giá/kho 6 phân loại trong một lần lưu |
| 4 | Chăm sóc khách | Chat cao hết màn hình, cột khách và đơn gần đây; trang Đánh giá có trả lời (cần thêm API); thông báo cho Shop (D-135) | Trả lời một khách và một đánh giá từ đúng một nơi |
| 5 | Số liệu và thiết lập | Báo cáo gọn bộ lọc, biểu đồ theo ngày, sản phẩm bán chạy; Voucher, Hồ sơ Shop, Nhân viên, Nhật ký theo khuôn (D-136…D-141) | Các trang còn lại qua checklist khuôn ở mục 5 |

Đợt 4 (trả lời đánh giá, thông báo Shop) cần thêm backend; các đợt khác chỉ là frontend trên API sẵn có, trừ số đếm theo tab của Vận chuyển và Đổi trả nếu API chưa trả.

## 7. Cố ý khác sàn lớn

- Không có số dư Shop hay rút tiền thật (BR-15, D-110); tiền hoàn nằm ở ví PBL6.
- Chỉ có voucher; không làm combo, flash sale, quảng cáo.
- Đơn vị giao là PBL6 Delivery/GHN mô phỏng; không chọn nhiều hãng hay tủ nhận hàng.
- Chưa giới hạn số lần giao lại và chặn COD (D-109).

## Nguồn

- GHN, quy trình xử lý đơn Shopee: https://ghn.vn/blogs/tip-ban-hang/quy-trinh-xu-ly-don-hang-shopee-nhu-the-nao-thoi-gian-bao-lau
- GHN, Kênh quản lý Shopee: https://ghn.vn/blogs/tip-ban-hang/kenh-quan-ly-shopee
- Sapo, in đơn hàng loạt trên Shopee: https://www.sapo.vn/blog/huong-dan-cach-in-don-hang-loat-tren-shopee
- Misa eShop, giao hàng loạt: https://www.misaeshop.vn/?p=48577
- BigSeller, phiếu gửi hàng Shopee: https://www.bigseller.com/blog/articleDetails/2181/ban-hang-tren-shopee-co-can-may-in-khong.htm
- Shopee blog, cách đăng sản phẩm: https://shopee.vn/blog/cach-dang-san-pham-tren-shopee/
- Sapo, đăng sản phẩm Shopee: https://www.sapo.vn/blog/cach-dang-san-pham-tren-shopee
- Sapo, quản lý kho Shopee: https://www.sapo.vn/blog/quan-ly-kho-hang-shopee
- Sapo, xử lý đơn Lazada: https://www.sapo.vn/blog/cach-xu-ly-don-hang-tren-lazada
- Các nguồn về đổi trả, hủy, hoàn tiền: xem mục "Đối chiếu với quy trình của các sàn lớn" trong [note rà soát](2026-12-14-demo-ux-findings.md).
