# Trang quản trị

Đã làm lại ngày 24/12/2026: 13 tab của `/admin` và `/admin/store-applications`. Shopee không công khai giao diện quản trị sàn, nên chuẩn để so là Kênh người bán của PBL6.

## Khung

- Gốc trang có cả `seller-workspace` và `admin-shell`, nên mọi CSS của người bán đều áp dụng. Phần riêng nằm ở `styles/admin-steps.css`, nạp sau cùng. Sửa `.seller-workspace` thì phải xem lại cả quản trị.
- Menu khai báo ở `adminSectionGroups` trong `live/LiveApp.tsx`. Mỗi tab tự có `SellerPageHeader`.

## Lớp dùng lại

| Lớp | Dùng cho |
|---|---|
| `seller-panel admin-panel` | Một khối danh sách: tab, lọc, số lượng, bảng, phân trang. Lề 24px đã có sẵn cho từng phần con |
| `admin-filters` | Một hàng lọc: `label.inset-field` + Tìm kiếm + Đặt lại |
| `admin-count` | Số kết quả, 18px đậm |
| `admin-panel-title` | Tiêu đề hoặc ô chọn bên trái, nút thêm bên phải |
| `admin-facts` | Cặp tên và giá trị (`dl > div > dt + dd`) trong khối hoặc hộp thoại |
| `admin-stack`, `admin-columns` | Xếp nhiều khối dọc, hoặc hai cột từ 1280px |
| `admin-kpis` | Hàng số liệu, thêm vào `seller-sales-kpis` |
| `admin-product` | Ảnh 56px và tên hàng trong bảng |

## Phần dùng chung với người bán

- `StoreOrderQueue admin`: khung từng đơn, có tên Shop, bỏ thao tác của Shop.
- `OrderStatusTabs admin`, `OrderListFilters admin`, `AdminReturnNav`, `ShippingQueue admin`.
- `ReturnsPage` dùng một bảng cho STORE và ADMIN; chi tiết mở bằng `return_id` trên địa chỉ.
- `AdminStoreIdentity`, `AdminCustomerIdentity`: `compact` trong bảng, bỏ `compact` khi cần xem mã.

## Quy tắc

- Chỉ dùng từ "Shop". Không dùng "Store", "Gian hàng", "Owner".
- Trạng thái trong bảng quản trị có màu: `is-success`, `is-warning`, `is-danger`.
- Mã đầy đủ nằm trong `details.technical-id`.
- Giữ cảnh báo khóa tài khoản, mất quyền quản trị, hoàn tiền và tranh chấp.
- API danh sách đơn của quản trị không trả `shipping_mode` và `shipping_delivered_at`. Đừng suy ra "chưa giao" từ đó.

Nhiều tệp trong `frontend/tests/` đọc trang quản trị theo cấu trúc và tên nút cũ, chưa cập nhật.
