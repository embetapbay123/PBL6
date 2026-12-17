import type {OperationOutputs} from '../api/operations.generated';
type Order=OperationOutputs['getOwnOrder'];
export function codToCollect(order: Order) {
  return order.payment_method === "COD" &&
    order.payment_status === "PENDING" &&
    !["CANCELLED", "EXPIRED"].includes(order.status)
    ? order.amounts.payable_vnd
    : 0;
}
/** Older DTOs may omit payment status; the server still validates every attempt. */
export function canStartOrderPayment(order:Order){
 return order.status==='AWAITING_PAYMENT'&&order.payment_method==='SANDBOX'&&order.amounts.payable_vnd>0&&(!order.payment_status||['PENDING','FAILED'].includes(order.payment_status));
}
/** BR-44: once the Store confirms, only the Store may cancel; the customer messages the Store. */
export function canCancelOrder(order: Order, store = false) {
  return (store ? ['AWAITING_PAYMENT', 'PENDING', 'CONFIRMED'] : ['AWAITING_PAYMENT', 'PENDING']).includes(order.status)
    && order.payment_status !== 'UNKNOWN'
    && !(order.payment_method === 'COD' && order.payment_status === 'SUCCEEDED');
}
/** BR-49: after the Store confirms and before handover, the customer asks the Store to cancel. */
export function beforeHandover(order: Order) {
  return ['CONFIRMED', 'PROCESSING'].includes(order.status) && !order.shipping_delivered_at;
}
export function canRequestOrderCancel(order: Order) {
  return beforeHandover(order) && !['REQUESTED', 'CANCELLING'].includes(order.cancel_request?.status ?? '');
}
export function canRequestOrderReturn(order: Order) {
  return order.status === "COMPLETED" ||
    (order.status === "SHIPPED" && !!order.shipping_delivered_at && ["GHN", "PLATFORM"].includes(order.shipping_mode ?? ""));
}
/** End of the return window from the order's policy snapshot; undefined when unknown. */
export function returnDeadlineMs(order: Order) {
  const since = ['GHN', 'PLATFORM'].includes(order.shipping_mode ?? '') ? order.shipping_delivered_at : order.completed_at;
  const hours = order.return_policy_snapshot?.window_hours;
  return order.return_policy_snapshot && since && typeof hours === 'number'
    ? new Date(since).getTime() + hours * 3600000
    : undefined;
}
/** Whether the customer may still open a return; the server enforces the same window. */
export function returnWindowOpen(order: Order, now = Date.now()) {
  const deadline = returnDeadlineMs(order);
  // An order already refunded in full has nothing left to return.
  return canRequestOrderReturn(order) && order.refund_status !== 'SUCCEEDED' && (deadline === undefined || now <= deadline);
}
export function orderNextStep(order:Order,store=false){
 if(order.carrier_cod_exception_vnd)return 'Đang đối soát COD với hãng. Không thu lại.';
 if(['GHN','PLATFORM'].includes(order.shipping_mode??'')&&order.status==='PROCESSING')return store?'Đóng gói và đặt lịch lấy hàng.':'Chờ cửa hàng bàn giao cho hãng vận chuyển.';
 if(['GHN','PLATFORM'].includes(order.shipping_mode??'')&&order.status==='SHIPPED')return order.shipping_delivered_at?'Đã giao hàng, đang xác nhận thanh toán.':'Theo dõi hành trình giao hàng bên dưới.';
 if(order.status==='PREPARING')return 'Đang xác nhận đơn. Vui lòng chờ, không đặt lại.';
 if(order.status==='RECOVERING')return 'Đang kiểm tra kết quả đặt hàng. Không đặt hoặc thanh toán lại.';
 if(['CANCELLED','EXPIRED'].includes(order.status))return 'Đơn đã đóng. '+(order.refund_status==='SUCCEEDED'?'Đã hoàn tiền.':order.refund_status?'Khoản hoàn vẫn đang xử lý.':'Nếu đã trả tiền, liên hệ cửa hàng để kiểm tra.');
 if(order.payment_status==='UNKNOWN')return 'Chưa rõ kết quả thanh toán. Liên hệ hỗ trợ, không trả thêm tiền.';
 if(order.status==='AWAITING_PAYMENT')return canStartOrderPayment(order)?(store?'Chờ khách thanh toán trước khi giao hàng.':'Thanh toán để tiếp tục. Nếu đã trả tiền, kiểm tra kết quả trước.'):'Đang kiểm tra thanh toán. Không trả thêm tiền.';
 if(order.status==='PENDING')return store?'Kiểm tra hàng và xác nhận đơn.':'Chờ cửa hàng xác nhận đơn.';
 if(order.status==='CONFIRMED')return store?'Chuẩn bị đúng phân loại và số lượng đã đặt.':'Cửa hàng đang chuẩn bị hàng. Muốn hủy, gửi yêu cầu hủy cho Shop.';
 if(order.status==='PROCESSING')return store?'Kiểm đủ hàng và địa chỉ trước khi bàn giao.':'Cửa hàng đang đóng gói đơn.';
 if(order.status==='SHIPPED')return store?'Chỉ hoàn tất sau khi giao thành công và thu đủ tiền.':order.amounts.payable_vnd===0?'Đơn 0đ, không cần trả tiền.':order.payment_status==='SUCCEEDED'?'Đã thanh toán đủ, không trả thêm.':order.payment_method==='COD'?'Trả đúng tổng tiền khi nhận hàng.':'Chờ xác nhận thanh toán, không trả thêm.';
 if(order.status==='COMPLETED')return store?undefined:'Đã hoàn tất. Bạn có thể đánh giá hoặc yêu cầu đổi trả.';
 return 'Làm mới đơn hoặc liên hệ hỗ trợ.';
}
