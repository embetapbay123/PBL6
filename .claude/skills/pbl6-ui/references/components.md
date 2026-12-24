# Component dùng lại

Đường dẫn tính từ `frontend/src/`. Dùng component có sẵn trước khi viết mới.

## Khung trang

| Component | Tệp | Dùng khi |
|---|---|---|
| `SellerPageHeader` | `components/seller/SellerPage.tsx` | Hàng tiêu đề: `title`, `description`, `back`, `actions` |
| `SellerRefreshButton` | như trên | Nút "Làm mới" màu trắng, có `busy` |
| `SellerTabs` | như trên | Tab có số đếm; `variant="chips"` cho hàng lọc nhỏ |
| `SellerToolbar` | như trên | Hàng lọc và tìm trên một dòng |
| `SellerTopPager` | như trên | Chuyển trang nhanh "2/5" ở đầu bảng dài |
| `SellerSaveBar` | như trên | Thanh lưu dính đáy của form dài |
| `SellerReturnNav` | như trên | Ba tab trả hàng, đơn hủy, giao không thành công. Liên kết cố định tới `/seller/…` |
| `.seller-panel`, `.seller-panel-head` | `styles/seller-shell.css` | Khối trắng và đầu khối (lớp CSS, chưa có component) |

`SellerPage.tsx` không gọi API và, trừ `SellerReturnNav` và `AdminReturnNav`, không gắn với vai trò người bán. Trang quản trị dùng lại được.

Khung một trang danh sách:

```tsx
<section>
  <SellerPageHeader title="Đơn hàng" actions={<SellerRefreshButton busy={q.isFetching} onClick={() => void q.refetch()} />} />
  <div className="seller-panel">
    <SellerTabs label="Trạng thái đơn" items={tabs} value={status} onChange={setStatus} />
    <SellerToolbar label="Lọc đơn">…</SellerToolbar>
    <h2 className="ten-trang-count">{total} đơn hàng</h2>
    <div className="market-table-scroll" role="region" aria-label="Danh sách đơn hàng" tabIndex={0}><table>…</table></div>
    <Pagination page={page} size={size} total={total} onPage={setPage} />
  </div>
</section>
```

## Nút, form, hộp thoại

| Component | Tệp | Ghi chú |
|---|---|---|
| `Button` | `components/ui/Button.tsx` | `variant`: primary, secondary, danger, ghost, icon; `loading` tự khóa nút |
| `FormField` | `components/FormField.tsx` | Nhãn, ô nhập và lỗi của trường |
| `PasswordField` | `components/PasswordField.tsx` | Mật khẩu có nút hiện |
| `Modal` | `components/Modal.tsx` | Hộp thoại `dialog` thật: giữ focus, Esc, bấm ra ngoài; `variant="drawer"`; `busy` chặn đóng |
| `useConfirm` | `components/ConfirmDialog.tsx` | Hỏi trước thao tác khó hoàn tác; `danger`, `confirmLabel`. Thay cho `window.confirm` |
| `useUnsavedChanges` | `components/useUnsavedChanges.ts` | Hỏi khi rời trang lúc đang sửa dở |
| `ActionMenu` | `components/ActionMenu.tsx` | Gom thao tác ít dùng |
| `useToast` | `components/ToastProvider.tsx` | Báo đã xong. Lỗi thì để cạnh chỗ gây lỗi |

Mẫu hộp thoại có form: "Mời nhân viên" trong `features/seller/StaffPage.tsx`.

## Trạng thái tải, lỗi, trống

| Component | Tệp |
|---|---|
| `Loading`, `Empty`, `ErrorView`, `Pagination` | `bootstrap/components.tsx` |
| `Alert` | `components/ui/Alert.tsx` |
| `ProgressSteps` | `components/ui/ProgressSteps.tsx` |

`ErrorView` nhận `onRetry`. Danh sách trống nêu một câu và nhiều nhất một nút.

## Bảng và dữ liệu

| Component | Tệp | Dùng khi |
|---|---|---|
| `SortHeader` | `components/SortHeader.tsx` | Cột sắp xếp được |
| `OrderItemsTable` | `components/OrderPresentation.tsx` | Bảng STT, Sản phẩm, Đơn giá, Số lượng, Thành tiền |
| `StoreOrderQueue` | `live/seller/StoreOrderQueue.tsx` | Khung từng đơn; `admin` hiện tên Shop và bỏ thao tác của Shop |
| `OrderListFilters`, `useOrderListFilters` | `components/OrderListTools.tsx` | Lọc đơn, lưu trong URL |
| `orderStatusWithCancellation`, `orderStatusLabel` | `components/OrderPresentation.tsx` | Tên trạng thái đơn, giống nhau ở ba vai trò |
| `paymentStatusLabel`, `paymentMethodLabel`, `refundStatusLabel` | `components/OrderListTools.tsx` | Tên trạng thái tiền |
| `ProductImage`, `ImagePreview` | `components/` | Ảnh có dự phòng, xem ảnh lớn |
| `CopyButton` | `components/CopyButton.tsx` | Chép mã; `compact` trong bảng |
| `AdminStoreIdentity`, `AdminCustomerIdentity`, `useAdminParties` | `features/admin/AdminParties.tsx` | Đổi mã Shop và người mua thành tên |

Nhãn trạng thái dùng lớp `market-badge` hoặc `seller-status`.

## Chuẩn bị hàng của Shop

Nằm trong `features/seller/orders/`. Số đo và luồng: `outputs/ui-ux-desktop-2026-12-24/luong-xu-ly-don.md`.

| Phần | Tệp | Dùng khi |
|---|---|---|
| `useToShip`, `toShipOf`, `filterToShip`, `timeLeft` | `toShip.ts` | Đơn chờ lấy hàng, hạn xử lý, đếm số chưa xử lý |
| `prepareOrder` | `prepare.ts` | Nhận đơn và gọi lấy hàng; thử lại không tạo vận đơn thứ hai |
| `PrepareDialog` | `PrepareDialog.tsx` | Hộp Chuẩn bị hàng cho một hoặc nhiều đơn |
| `ToShipStatus`, `Countdown`, `ToShipCarrier`, `ToShipActions` | `ToShipCells.tsx` | Ô trạng thái, đếm ngược, vận chuyển, thao tác |
| `ToShipFilterPanel`, `ToShipSort` | `ToShipFilters.tsx` | Hàng lọc dạng viên và sắp xếp, lưu trong URL |
| `ShipPager` | `ToShipFilters.tsx` | Phân trang "‹ 1 2 ›" ở thanh trắng cuối danh sách |
| `useShopSetting` | `shopSetting.ts` | Giờ lấy hàng, tạm nghỉ; `supported` là false khi máy chủ chưa có tính năng thì ẩn phần liên quan |
| `OrderNote` | `OrderNote.tsx` | Ghi chú riêng của Shop trên trang đơn |
| `awaitingCode` | `toShip.ts` | Kiện đang chờ mã vận đơn; danh sách tự đọc lại mỗi 5 giây tới khi đủ mã |
| `StorePausedNotice`, `useStoreOpening` | `components/StorePausedNotice.tsx` | Báo Shop tạm nghỉ và khóa nút mua |
| `HandoverPage`, `ShippingSettingsPage` | cùng tên | Bàn Giao Đơn Hàng, Cài Đặt Vận Chuyển |
| `AfterSaleList` | `features/returns/AfterSaleList.tsx` | Trả hàng, đơn hủy và giao không thành công trong một bảng tám cột; `group` chọn nhóm |
| `printPage` | `components/PrintPackingSlip.tsx` | In một trang tự dựng từ khung ẩn (phiếu, biên bản) |
| `qrSvg`, `code128Svg` | `components/qr.ts`, `components/code128.ts` | Mã QR và mã vạch, không cần thư viện |
| `printPackingSlips` | `components/PrintPackingSlip.tsx` | In nhiều phiếu, mỗi kiện một trang A5 |

## Trang dùng chung nhiều vai trò

| Trang | Tệp | Phân vai trò bằng |
|---|---|---|
| Trả hàng | `features/returns/ReturnsPage.tsx` | `scope`: CUSTOMER, STORE, ADMIN |
| Giao không thành công | `features/returns/DeliveryReturnsPage.tsx` | `admin` |
| Vận chuyển | `features/shipping/ShippingAdmin.tsx` (`ShippingQueue`) | `admin` |
| Báo cáo | `features/reports/FinancialReport.tsx` | `scope` |
| Voucher | `live/VoucherPanel.tsx` | `scope`: PLATFORM là quản trị |

## Trang mẫu nên mở ra xem

- Danh sách: `live/seller/StoreOrders.tsx`, `live/seller/StoreInventory.tsx`
- Danh sách dạng khung từng mục: `AfterSaleList.tsx`
- Hồ sơ một đối tượng: `live/seller/StoreSettings.tsx`
- Nhật ký: `features/seller/StoreAuditPage.tsx`
- Số liệu: `live/seller/SellerOverview.tsx`, `FinancialReport.tsx`
- Danh sách mã và form dài: `live/VoucherPanel.tsx`, `features/seller/ProductForm.tsx`

## Chat

Toàn bộ CSS chat nằm ở một tệp: `frontend/src/chat/chat-workspace.css`. Không viết luật chat ở tệp khác. Mỗi luật bắt đầu bằng `:is(.chat-ui, #_)`, và khung ngoài của chat phải có lớp `chat-ui`. Phần tử nằm trong hộp thoại xác nhận (`.market-native-dialog`) và `.ui-button` không bị luật chat đặt lại.

| Cần | Dùng |
|---|---|
| Cửa sổ chat bên mua (642×582), nút Chat (100×48) | `chat/ChatCenter.tsx` |
| Danh sách và hội thoại, cho cả cửa sổ nhỏ lẫn trang riêng, bên mua và Shop | `chat/ConversationWorkspace.tsx` |
| Cửa sổ chat ở đầu Kênh người bán | `chat/SellerChatLauncher.tsx` |
| Cột đơn hàng, sản phẩm bên phải của Shop; bảng chọn sản phẩm, đơn ở ô nhập | `chat/ChatSidePanel.tsx` |
| Thẻ đơn, thẻ sản phẩm, thanh "đang trao đổi về…" | `chat/ChatCards.tsx` |
| Ô nhập, bảng nhỏ mở từ biểu tượng (`ToolPopover`) | `chat/ChatPrimitives.tsx` |
| Nhận ra sản phẩm trong tin, nhãn ngày, dòng xem trước | `chat/chat-mention.ts` |
| Tin nhắn mẫu của Shop: bảng chọn ở ô nhập và hộp thoại sửa | `chat/ChatQuickReplies.tsx` |

Lọc chưa đọc, ghim và tắt thông báo nằm trong `ConversationWorkspace.tsx`. Các nút này chỉ hiện khi máy chủ trả về `pinned` và `muted` (biến `extras`), nên bản web mới vẫn chạy được với máy chủ cũ.

Số đo lấy trực tiếp từ cửa sổ chat của Shopee: đầu 40px, cột trái 224px, dòng 63px, ảnh 32px, số chưa đọc 16px, bong bóng góc 8px (của mình `#d7f7ef`, của người kia trắng), thẻ đơn 304px, nền `#f0f0f0`, biểu tượng ô nhập 18px.
