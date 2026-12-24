export const auditFieldLabels: Record<string,string> = {
  cancelled_by:'Bên hủy đơn',
  variants:'Các phân loại',variant_values:'Thuộc tính phân loại',variant_values_json:'Thuộc tính phân loại',attributes:'Thuộc tính',title:'Tên sản phẩm',sku:'SKU',price_vnd:'Giá bán',quantity:'Tồn thương mại',reserved_quantity:'Đang giữ',state:'Trạng thái xử lý kho',method:'Phương thức thanh toán',collectible_vnd:'Còn phải thu',collected_vnd:'Đã thu',refunded_vnd:'Đã hoàn',disposition:'Kết quả đối soát',provider:'Bộ xử lý thanh toán',delta_quantity:'Thay đổi tồn',delta_reserved:'Thay đổi giữ hàng',status:'Trạng thái',version:'Phiên bản',permissions:'Quyền',role:'Vai trò',reason:'Lý do',shipping_fee_vnd:'Phí giao hàng',amount_vnd:'Số tiền',payable_vnd:'Phải trả',inventory_status:'Tình trạng kho',type:'Loại yêu cầu',fault_party:'Trách nhiệm',fee_payer:'Bên chịu phí',
};
const permissions: Record<string,string> = {'product.store.read_write':'Quản lý sản phẩm','inventory.store.read_adjust':'Xem / điều chỉnh kho','order.store.read_status_cancel':'Xử lý đơn hàng','cod.store.collect':'Ghi nhận COD'};
const states: Record<string,string> = {ACTIVE:'Đang hoạt động',LOCKED:'Đã khóa',STOPPED:'Dừng hoạt động',DRAFT:'Bản nháp',PENDING:'Đang chờ',CONFIRMED:'Đã xác nhận',PROCESSING:'Đang xử lý',SHIPPED:'Đã bàn giao',COMPLETED:'Hoàn tất',CANCELLED:'Đã hủy',EXPIRED:'Hết hạn',REVOKED:'Đã thu hồi',ACCEPTED:'Đã chấp nhận',REQUESTED:'Đã gửi yêu cầu',UNKNOWN:'Chưa rõ kết quả',SUCCEEDED:'Đã xác nhận thành công',FAILED:'Thất bại',CONSUMED:'Đã trừ tồn',RESERVED:'Đang giữ',HELD:'Đang giữ',RELEASED:'Đã nhả giữ',RESTOCKED:'Đã hoàn tồn',APPLIED:'Đã áp dụng',SETTLING:'Đang đối chiếu',CLOSED:'Đã đóng',OPEN:'Đang mở',RECEIVED:'Đã nhận hàng'};
const attributes = new Set(['attributes','variant_values','variant_values_json']);
/** Translate controlled fields only. SKU, reasons and custom attribute values are literal evidence. */
export function auditValueText(value:unknown, key='', literal=false):string {
  const custom=literal||attributes.has(key);
  if(value===null||value===undefined)return '—';
  if(typeof value==='boolean')return value?'Có':'Không';
  if(Array.isArray(value))return value.map(item=>auditValueText(item,key,custom)).join('; ');
  if(typeof value==='object')return Object.entries(value).map(([name,item])=>(custom?name:auditFieldLabels[name]??name)+': '+auditValueText(item,name,custom)).join(' · ');
  const text=String(value);
  if(!custom){
    if(key==='cancelled_by'&&text==='CUSTOMER')return 'Khách hàng';
    if(key==='cancelled_by'&&text==='STORE')return 'Shop';
    if(key==='permissions')return permissions[text]??text;
    const label=key==='status'||key==='state'||key.endsWith('_status')?states[text]:key==='role'?({OWNER:'Chủ Shop',SELLER:'Nhân viên'} as Record<string,string>)[text]:key==='method'?({COD:'Thu hộ COD',SANDBOX:'Thanh toán online'} as Record<string,string>)[text]:undefined;
    if(label)return label+' ('+text+')';
  }
  return text;
}
export const storeAuditActions: Record<string, string> = {
  UPDATE: "Cập nhật",
  CREATE: "Tạo mới",
  ADJUST: "Điều chỉnh kho",
  VARIANT_ADD: "Thêm phân loại",
  IMAGE_ADD: "Thêm ảnh",
  IMAGE_REMOVE: "Gỡ ảnh",
  IMAGE_REORDER: "Đổi thứ tự ảnh",
  CREATE_STORE_VOUCHER: "Tạo mã giảm giá",
  UPDATE_STORE_VOUCHER: "Sửa mã giảm giá",
  BOOK_SHIPMENT: "Đặt lịch lấy hàng",
  RETURN_AUTO_APPROVED: "Hệ thống tự duyệt trả hàng",
  STOREFRONT_DRAFT_SAVED: "Lưu nháp trang trí Shop",
  STOREFRONT_PUBLISHED: "Xuất bản trang trí Shop",
  WALLET_PAYMENT_SUCCEEDED: "Thanh toán bằng ví thành công",
  WALLET_REFUND_SUCCEEDED: "Hoàn tiền vào ví thành công",
  STAFF_MEMBERSHIP_UPDATED: "Thay quyền / trạng thái nhân viên",
  STAFF_INVITATION_CREATED: "Mời nhân viên",
  STAFF_INVITATION_ACCEPTED: "Chấp nhận",
  STAFF_INVITATION_REVOKED: "Thu hồi lời mời",
  STAFF_INVITATION_EXPIRED: "Lời mời hết hạn",
  STAFF_INVITATION_DELIVERY_FAILED: "Gửi lời mời thất bại, đã thu hồi",
  TRANSITION_ORDER: "Đổi trạng thái đơn",
  CANCEL_ORDER: "Hủy đơn",
  DELIVERY_RETURN_CLOSED: "Đóng đơn sau hoàn về",
  COD_COLLECT: "Xác nhận thu COD",
  COD_REFUND_MANUALLY_CONFIRMED: "Chủ Shop xác nhận hoàn COD",
  INVENTORY_CONSUMED: "Hệ thống xác nhận trừ tồn",
  INVENTORY_RELEASED: "Hệ thống nhả giữ hàng",
  INVENTORY_RESTOCKED: "Hệ thống hoàn tồn",
  CALLBACK: "Hệ thống nhận kết quả thanh toán",
  REQUEST: "Hệ thống tạo lệnh hoàn tiền",
  PROVIDER_RESULT: "Hệ thống nhận kết quả hoàn tiền",
  LEASE_EXPIRED: "Chưa rõ kết quả sau gián đoạn",
  STATE_CHANGED: "Hệ thống cập nhật trạng thái",
  LOOKUP_STARTED: "Hệ thống bắt đầu đối soát",
  COMMAND_STARTED: "Hệ thống gửi lệnh hoàn tiền",
  RETRY_REQUEUED: "Hệ thống xếp lại lệnh hoàn tiền",
};
export const storeAuditTargets: Record<string, string> = {
  Product: "Sản phẩm",
  Inventory: "Tồn kho",
  Order: "Đơn hàng",
  Payment: "Thanh toán",
  Refund: "Hoàn tiền",
  ReturnRequest: "Yêu cầu trả hàng",
  DeliveryReturn: "Kiện giao không thành công",
  ShippingShipment: "Vận đơn",
  Voucher: "Mã giảm giá",
  Storefront: "Trang trí Shop",
  StaffInvitation: "Lời mời nhân viên",
  StoreMembership: "Nhân viên",
};
