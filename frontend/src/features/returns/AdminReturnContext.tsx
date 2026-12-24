import {Link} from 'react-router-dom';
import {AdminStoreIdentity,AdminCustomerIdentity,type useAdminParties} from '../admin/AdminParties';
import {orderStatusLabel} from '../../components/OrderPresentation';
import {paymentStatusLabel} from '../../components/OrderListTools';
import type {ReturnRequest} from './ReturnRequestView';
export function AdminReturnContext({request,parties}:{request:ReturnRequest;parties:ReturnType<typeof useAdminParties>}){
 const context=request.admin_context,money=(amount:number)=>amount.toLocaleString('vi-VN')+'₫';
 return <section className="admin-return-context" aria-label="Đơn hàng của yêu cầu">
  {context?<dl className="admin-facts">
   <div><dt>Shop</dt><dd><AdminStoreIdentity compact id={context.store_id} parties={parties}/></dd></div>
   <div><dt>Người mua</dt><dd><AdminCustomerIdentity compact id={context.customer_user_id} parties={parties}/></dd></div>
   <div><dt>Đơn hàng</dt><dd>{orderStatusLabel(context.order_status)}, đặt lúc <time dateTime={context.order_created_at}>{new Date(context.order_created_at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</time></dd></div>
   <div><dt>Thanh toán</dt><dd>{context.payment_status?paymentStatusLabel(context.payment_status):'Chưa có dữ liệu đối chiếu'}</dd></div>
   <div><dt>Đã thu</dt><dd>{context.collected_vnd===undefined?'Chưa có dữ liệu đối chiếu':money(context.collected_vnd)}</dd></div>
   <div><dt>Đã hoàn</dt><dd>{context.refunded_vnd===undefined?'Chưa có dữ liệu đối chiếu':money(context.refunded_vnd)}</dd></div>
  </dl>:<p role="status">Chưa đủ thông tin Shop, người mua và tiền. Bấm Làm mới hoặc mở đơn gốc trước khi xử lý.</p>}
  <Link className="ui-button ui-button-secondary ui-button-size-sm" target="_blank" rel="noopener noreferrer" to={'/admin?tab=orders&q='+encodeURIComponent(request.order_id)}>Xem đơn hàng</Link>
  <details className="technical-id"><summary>Mã kỹ thuật</summary><small>Yêu cầu: {request.id}</small><small>Đơn: {request.order_id}</small>{context&&<><small>Shop: {context.store_id}</small><small>Người mua: {context.customer_user_id}</small></>}</details>
 </section>;
}
