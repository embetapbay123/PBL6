import { isOpenDispute } from "./dispute";
import { AfterSaleHistory } from "./AfterSaleHistory";
import { reasonText } from "./return-reasons";
import { ReturnEvidence } from "./ReturnEvidence";
import { refundStatusLabel } from "../../components/OrderListTools";
import { ReturnPolicyNotice } from "../../components/OrderPresentation";
import { OrderItemIdentity, OrderItemsTable } from "../../components/OrderPresentation";
import { InspectionSummary } from "../../components/InspectionSummary";
import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import type { OperationOutputs } from "../../api/operations.generated";
import { ProgressSteps } from "../../components/ui/ProgressSteps";
import { shipmentStatusLabel } from "../shipping/ShippingPanel";
import {useCurrentOrderImages} from '../../components/useCurrentOrderImages';
import "./customer-return.css";
export type ReturnRequest =
  OperationOutputs["listOwnReturnRequests"]["items"][number];
function verifiedWalletRefund(request: ReturnRequest) {
  const credit = request.wallet_refund;
  return credit && credit.amount_vnd === (request.refunded_vnd ?? request.amount_vnd) ? credit : undefined;
}
export function confirmedRefund(request: ReturnRequest) {
  const credit = verifiedWalletRefund(request);
  return credit
    ? <>Đã hoàn {credit.amount_vnd.toLocaleString("vi-VN")}₫ vào ví PBL6 <span className="wallet-refund-reference" title={credit.reference_code}>Mã hoàn tiền #{credit.reference_code.slice(-8).toUpperCase()}</span></>
    : `Đã xác nhận hoàn ${(request.refunded_vnd ?? request.amount_vnd).toLocaleString("vi-VN")}₫ · đang đối chiếu nơi nhận.`;
}

export function customerReturnUrl(request: Pick<ReturnRequest, "id" | "order_id">) {
  return "/customer/returns?" + new URLSearchParams({
    return_id: request.id,
    order_id: request.order_id,
  });
}
export const returnStatus: Record<string, string> = {
  REQUESTED: "Chờ xét duyệt",
  APPROVED: "Đã chấp thuận",
  REJECTED: "Đã từ chối",
  RECEIVED: "Đã nhận hàng trả",
  EXCHANGE_SENT: "Đã gửi hàng đổi",
  COMPLETED: "Đã hoàn tất",
};
export function refundAmount(request:ReturnRequest) {
  if(request.type!=='REFUND' && request.conversion_status!=='PROPOSED')return request.amount_vnd;
  if(request.refund_status==='SUCCEEDED')return request.refunded_vnd??request.amount_vnd;
  if(request.expected_refund_vnd!=null)return request.expected_refund_vnd;
  const fee=request.shipping_vnd??0;
  return !isOpenDispute(request)&&(request.fee_payer ?? request.fault_party)==='CUSTOMER'&&request.amount_vnd>fee
    ? request.amount_vnd-fee : request.amount_vnd;
}
export function requestLabel(request:ReturnRequest){
  if(isOpenDispute(request))return 'Chờ Admin phân xử';
  if(request.type==='EXCHANGE'&&request.status==='RECEIVED'&&request.exchange_dispatch){
    if(request.exchange_returned)return 'Hàng đổi đã hoàn về';
    return request.exchange_picked_up_at?'Đã bàn giao hàng đổi':request.exchange_shipment_status==='READY_FOR_PICKUP'?'Chờ lấy hàng đổi':'Đã chuẩn bị hàng đổi';
  }
  return returnStatus[request.status]??request.status;
}
function pickupMessage(request:ReturnRequest){
  const status=request.return_shipment_status;
  if(status==='READY_FOR_PICKUP')return 'Đóng gói và chờ PBL6 Delivery đến lấy hàng trả.';
  if(status==='DELIVERED')return 'Đã về Shop, chờ kiểm hàng.';
  if(status)return 'Kiện trả · '+shipmentStatusLabel('CUSTOMER_RETURN',status);
  return 'Chờ xác nhận lịch lấy hàng trả.';
}
const customerNextStep: Record<string, string> = {
  REQUESTED: "Chờ cửa hàng xét duyệt.",
  APPROVED: "Gửi hàng theo hướng dẫn bên dưới.",
  RECEIVED: "Cửa hàng đang xử lý hàng trả.",
  EXCHANGE_SENT: "Kiểm tra hàng đổi trước khi xác nhận đã nhận.",
  COMPLETED: "Yêu cầu đã hoàn tất.",
  REJECTED: "Cửa hàng đã từ chối yêu cầu.",
};
// D-86: on platform delivery the return parcel must reach the warehouse before anyone records an inspection.
const returnParcelArrived = (request: ReturnRequest) =>
  request.shipping_mode !== "PLATFORM" || request.return_shipment_status === "DELIVERED";
const inspectionStage = (request: ReturnRequest, scope: "CUSTOMER" | "STORE" | "ADMIN") =>
  scope !== "CUSTOMER" &&
  ["APPROVED", "RECEIVED"].includes(request.status) &&
  (!request.inventory_status || request.inventory_status === "NOT_STARTED");
export function canInspectReturn(request: ReturnRequest, scope: "CUSTOMER" | "STORE" | "ADMIN") {
  return inspectionStage(request, scope) && returnParcelArrived(request);
}
/** Why inspection is not open yet, or undefined when it is (or does not apply). */
export function returnParcelWait(request: ReturnRequest, scope: "CUSTOMER" | "STORE" | "ADMIN") {
  if (!inspectionStage(request, scope) || returnParcelArrived(request)) return undefined;
  if (!request.return_shipment_status)
    return "Chưa có lịch lấy hàng trả. Chưa kiểm hàng được; nếu kéo dài, báo Admin đối soát.";
  return `Kiện trả: ${shipmentStatusLabel("CUSTOMER_RETURN", request.return_shipment_status)}. Kiểm hàng sau khi đơn vị vận chuyển giao về kho.`;
}

export function ReturnRequestView({
  request,
  children,
  showOrderLink = true,
  scope = "CUSTOMER",
  context,
  detail = false,
}: {
  request: ReturnRequest;
  children?: ReactNode;
  context?: ReactNode;
  showOrderLink?: boolean;
  scope?: "CUSTOMER" | "STORE" | "ADMIN";
  detail?: boolean;
}) {
  const inspecting = canInspectReturn(request, scope);
  const images = useCurrentOrderImages(inspecting ? [] : request.items ?? []);
  const customer = scope === "CUSTOMER";
  const walletRefund = verifiedWalletRefund(request);
  const dispute=isOpenDispute(request);
  const converting = !dispute && request.conversion_status === "PROPOSED" && request.type==='EXCHANGE' && ['APPROVED','RECEIVED'].includes(request.status);
  const platformPickup=request.shipping_mode==='PLATFORM'&&request.status==='APPROVED';
  const amount=refundAmount(request);
  const pickupAt=request.exchange_picked_up_at;
  const manual=request.shipping_mode==='LEGACY_MANUAL'||!request.shipping_mode;
  const dispatchLabel=pickupAt||manual&&['EXCHANGE_SENT','COMPLETED'].includes(request.status)?'Hàng đổi đã bàn giao':'Hàng đổi đã chuẩn bị';
  const returnAddress = request.return_policy_snapshot?.return_address;
  const exchangeSent = ["EXCHANGE_SENT", "COMPLETED"].includes(request.status);
  const feeMessage = request.fault_party === "DISPUTED"
    ? "Đang xem xét bên chịu phí gửi trả."
    : request.fee_payer === "STORE"
      ? "Cửa hàng chịu phí gửi trả."
      : request.fee_payer === "CUSTOMER" ? "Bạn chịu phí gửi trả." : undefined;
  const purchasedItems = request.items?.map((item) => (
    <OrderItemIdentity
      key={item.order_item_id}
      item={{ ...item, id: item.order_item_id }}
      currentImage={images.get(item.variant_id)}
      scope={scope}
    />
  ));
  const Heading = detail && inspecting ? "h1" : "h2";
  return (
    <article className={customer ? "boot-card customer-return-card" : "boot-card"}>
      <div className="market-return-heading">
        <Heading>
          {inspecting ? "Kiểm hàng trả" : request.type === "REFUND" ? "Trả hàng và hoàn tiền" : "Đổi hàng"}
        </Heading>
        <span className="market-badge">
          {requestLabel(request)}
        </span>
      </div>
      {inspecting && (
        <div className="return-inspecting-context p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1 mb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-700">
              Yêu cầu <strong className="font-mono">#{request.id.slice(-8).toUpperCase()}</strong> · Đơn <strong className="font-mono">#{request.order_id.slice(-8).toUpperCase()}</strong>
            </span>
            <span className="text-slate-900 font-semibold">
              Giá trị: {request.amount_vnd.toLocaleString("vi-VN")}₫
            </span>
          </div>
          <p className="text-slate-500 m-0">
            Loại: {request.type === "REFUND" ? "Trả hàng hoàn tiền" : "Đổi hàng"} · Bước hiện tại: Nhận và kiểm tra phân loại chất lượng hàng hoàn về trước khi xử lý hoàn tiền hoặc gửi hàng đổi.
          </p>
        </div>
      )}
      {customer ? (
        <>
          {request.status !== "REJECTED" && <ProgressSteps
            label="Tiến trình đổi trả"
            steps={["Gửi yêu cầu", dispute ? "Admin phân xử" : "Shop xét duyệt", "Shop kiểm hàng", request.type === "EXCHANGE" ? "Nhận hàng đổi" : "Hoàn tiền"]}
            current={request.status === "COMPLETED"
              ? request.type === "EXCHANGE" || request.refund_status === "SUCCEEDED" || !request.amount_vnd ? 4 : 3
              : ["RECEIVED", "EXCHANGE_SENT"].includes(request.status) ? 3 : request.status === "APPROVED" && !dispute ? 2 : 1}
          />}
          <p className="customer-return-meta">
            <span>Đơn #{request.order_id.slice(-8).toUpperCase()}</span>
            <strong>{converting?'Dự kiến hoàn ':request.type==='REFUND'&&(request.refund_status==='SUCCEEDED'?'Đã hoàn ':request.fee_payer?'Dự kiến hoàn ':'')}{amount.toLocaleString("vi-VN")}₫</strong>
            {showOrderLink && <Link to={"/customer/orders/" + request.order_id}>Xem đơn hàng</Link>}
          </p>
          {amount<request.amount_vnd&&<details><summary>Cách tính tiền hoàn</summary>Giá trị yêu cầu {request.amount_vnd.toLocaleString('vi-VN')}₫ · {request.amount_vnd-amount===request.shipping_vnd?'Phí giao không hoàn':'Chênh lệch'} {(request.amount_vnd-amount).toLocaleString('vi-VN')}₫</details>}
          {dispute&&request.disputed_at&&<blockquote>Đã gửi tranh chấp lúc {new Date(request.disputed_at).toLocaleString('vi-VN')}<p>{request.dispute_note}</p></blockquote>}
          {!['COMPLETED','REJECTED'].includes(request.status)&&<p role="status">{dispute?'Admin đang xem xét yêu cầu. Kết quả là quyết định cuối cùng.':converting ? "Phản hồi đề nghị hoàn tiền của cửa hàng." :
            request.status === "APPROVED" && !!request.inspection?.length
              ? "Cửa hàng đang kiểm tra hàng trả."
              : platformPickup ? pickupMessage(request)
              : request.status==='RECEIVED'&&request.type==='EXCHANGE'&&request.exchange_dispatch ? requestLabel(request)
                : customerNextStep[request.status]}</p>}
          {request.status === "REJECTED" && request.decision_note && <p>{request.decision_note}</p>}
          {platformPickup&&feeMessage&&<p>{feeMessage}</p>}
          {request.status === "APPROVED" && !platformPickup && (
            request.inspection?.length ? (
              <div className="customer-return-post-inspection" style={{ margin: "12px 0" }}>
                {feeMessage && <p className="customer-return-fee">{feeMessage}</p>}
                <details className="customer-return-reference">
                  <summary style={{ cursor: "pointer", color: "#475569", fontSize: "13.5px" }}>
                    Địa chỉ và hướng dẫn gửi trả (tham khảo)
                  </summary>
                  <div style={{ padding: "8px 0" }}>
                    {request.return_instructions
                      ? <p className="return-instructions-text">{request.return_instructions}</p>
                      : returnAddress
                        ? <address>
                            {returnAddress.recipient_name} · {returnAddress.phone}<br />
                            {[returnAddress.line1, returnAddress.ward, returnAddress.district, returnAddress.city].filter(Boolean).join(", ")}
                          </address>
                        : <p>Liên hệ cửa hàng để xác nhận địa chỉ nhận hàng trả.</p>}
                  </div>
                </details>
              </div>
            ) : (
              <section className="customer-return-guidance">
                <h3>Hướng dẫn gửi trả:</h3>
                {request.return_instructions
                  ? <p className="return-instructions-text">{request.return_instructions}</p>
                  : returnAddress
                    ? <address>
                        {returnAddress.recipient_name} · {returnAddress.phone}<br />
                        {[returnAddress.line1, returnAddress.ward, returnAddress.district, returnAddress.city].filter(Boolean).join(", ")}
                      </address>
                    : <p>Liên hệ cửa hàng để xác nhận địa chỉ nhận hàng trả.</p>}
                {feeMessage && <p>{feeMessage}</p>}
              </section>
            )
          )}
        </>
      ) : inspecting || ['REJECTED','COMPLETED'].includes(request.status) ? null : scope === 'STORE' ? <p className="seller-return-next" role="status"><strong>Tiếp theo: </strong>{dispute?'Chờ Admin phân xử.':converting?'Chờ khách phản hồi đề nghị hoàn tiền.':request.status === 'REQUESTED' ? 'Xét duyệt yêu cầu.' : request.status === 'APPROVED' ? 'Nhận và kiểm hàng trả.' : request.status === 'RECEIVED' ? (request.type === 'EXCHANGE' ? 'Chuẩn bị hàng đổi.' : 'Xử lý hoàn tiền.') : 'Chờ khách nhận hàng đổi.'}</p> : <ProgressSteps
        label="Tiến trình xử lý đổi trả"
        steps={[
          "Gửi yêu cầu",
          dispute?"Chờ Admin phân xử":"Cửa hàng xét duyệt",
          "Nhận và kiểm hàng",
          request.type === "EXCHANGE" ? "Gửi hàng đổi" : "Xử lý hoàn tiền",
          "Kết thúc",
        ]}
        current={
          dispute ? 1 : request.status === "COMPLETED"
            ? 4
            : request.status === "EXCHANGE_SENT"
              ? 3
              : request.status === "RECEIVED"
                ? 3
                : request.status === "APPROVED"
                  ? 2
                  : 1
        }
      />}
      {context}
      {inspecting && children}
      {request.original_type === "EXCHANGE" && request.type === "REFUND" && (
        <p>
          Khách đã đồng ý chuyển đổi hàng sang hoàn tiền.
        </p>
      )}
      {!customer && !inspecting && <section className="return-items-section"><h3>Hàng yêu cầu trả</h3>{scope === "STORE" && request.items?.length
        ? <OrderItemsTable items={request.items.map((item) => ({ ...item, id: item.order_item_id }))} images={images} label="Hàng yêu cầu trả" />
        : purchasedItems}</section>}
      {request.exchange_dispatch && (
        <section aria-label={dispatchLabel}>
          <h3>{dispatchLabel}</h3>
          {pickupAt&&<p>Hãng lấy lúc <time dateTime={pickupAt}>{new Date(pickupAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</time> (giờ Việt Nam).</p>}
          {!customer&&<p>Xuất kho lúc <time dateTime={request.exchange_dispatch.dispatched_at}>{new Date(request.exchange_dispatch.dispatched_at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</time> (giờ Việt Nam).</p>}
          {request.exchange_dispatch.items.map((item) => (
            <OrderItemIdentity
              key={item.original_variant_id}
              snapshotKind="EXCHANGE"
              item={{ ...item, id: item.variant_id }}
              scope={scope}
            />
          ))}
        </section>
      )}
      {request.type === "EXCHANGE" &&
        exchangeSent &&
        !request.exchange_dispatch && (
          <p role="status">
            Lần đổi cũ chưa lưu tên và phân loại hàng đã bàn giao.{" "}
            {customer
              ? "Hãy kiểm tra kiện hàng đổi hoặc liên hệ cửa hàng để hỗ trợ."
              : "Cần đối chiếu tham chiếu giao hàng với cửa hàng trước khi xác nhận; không dùng phân loại ban đầu để suy hàng đổi."}
          </p>
        )}
      {customer && converting && request.conversion_note && <p>{request.conversion_note}</p>}
      {customer && request.type === "EXCHANGE" && exchangeSent && request.replacement_reference && (
        <p>Mã giao hàng đổi <strong>{request.replacement_reference}</strong></p>
      )}
      {customer && children}
      {customer && request.type === "REFUND" && (
        <p role="status"><strong>Hoàn tiền</strong> · <span>{request.amount_vnd === 0
          ? "Đơn 0đ không phát sinh khoản hoàn (Áp dụng ưu đãi 100%)"
          : request.refund_status === "SUCCEEDED"
            ? confirmedRefund(request)
            : request.refund_status
              ? refundStatusLabel(request.refund_status)
              : request.status === "REJECTED"
                ? "Không hoàn tiền."
                : "Tiền hoàn vào ví PBL6 sau khi Shop nhận và kiểm hàng."}</span></p>
      )}
      {customer ? (
        <details open={showOrderLink}>
          <summary>Chi tiết yêu cầu</summary>
          <p><strong>Lý do yêu cầu</strong><br />{reasonText(request)}</p>
          <ReturnEvidence request={request} scope={scope} />
          {request.decision_note && request.status !== "REJECTED" && (
            <p><strong>Phản hồi của cửa hàng</strong><br />{request.decision_note}</p>
          )}
          {request.status !== "APPROVED" && feeMessage && <p>{feeMessage}</p>}
          <h3>Hàng yêu cầu trả</h3>
          {purchasedItems}
        </details>
      ) : (
      <>
      <ReturnEvidence request={request} scope={scope} />
      <div className="market-table-scroll return-details-table">
        <table>
          <tbody>
            <tr>
              <th scope="row">Lý do yêu cầu</th>
              <td><strong>{reasonText(request)}</strong></td>
            </tr>
            <tr>
              <th scope="row">{request.requested_lines ? "Giá trị hàng trả" : "Giá trị đơn"}</th>
              <td><strong>{request.amount_vnd.toLocaleString("vi-VN")}₫</strong></td>
            </tr>
            {request.fault_party && (
              <tr>
                <th scope="row">Trách nhiệm & Phí</th>
                <td>
                  <div><span className="market-badge">{dispute?'Chờ Admin kết luận':request.fee_payer==='STORE'?'Shop chịu phí':request.fee_payer==='CUSTOMER'?'Khách chịu phí':'Chưa xác định bên chịu phí'}</span></div>
                  {!dispute&&request.fee_payer&&<small>{request.fee_payer==='STORE'?'Shop chịu toàn bộ chi phí đổi/trả.':'Khách chịu phí đổi/trả do đổi ý hoặc chọn sai.'}</small>}
                </td>
              </tr>
            )}
            {request.return_instructions && (
              <tr>
                <th scope="row">Hướng dẫn gửi trả</th>
                <td className="return-instructions-text">{request.return_instructions}</td>
              </tr>
            )}
            {!customer && request.inventory_status && (
              <tr>
                <th scope="row">Trạng thái kho</th>
                <td>
                  <span className="market-badge">
                    {request.inventory_status === "APPLIED"
                      ? (request.inspection ?? []).some((line) => line.resellable_quantity > 0)
                        ? "Đã cộng tồn phần bán lại được"
                        : "Không cộng tồn: hàng không bán lại được"
                      : request.inventory_status === "LEGACY_RECONCILED"
                        ? "Đã đối chiếu đơn cũ"
                        : request.inventory_status === "PENDING"
                          ? "Đang đối chiếu kho"
                          : "Chưa xác nhận kiểm kho"}
                  </span>
                </td>
              </tr>
            )}
            {request.type === "REFUND" && (
              <tr>
                <th scope="row">Trạng thái hoàn tiền</th>
                <td>
                  {request.amount_vnd === 0 ? (
                    <span className="market-badge">{customer ? "Đơn 0đ không phát sinh khoản hoàn." : "Đơn 0đ: Không phát sinh khoản tiền thu cần hoàn trả."}</span>
                  ) : request.refund_status === "SUCCEEDED" ? (
                    <div className="return-refund-details">
                      {walletRefund ? (
                        <>
                          <strong>Đã hoàn {walletRefund.amount_vnd.toLocaleString("vi-VN")}₫ vào ví PBL6</strong>
                          <time dateTime={walletRefund.created_at}>
                            {new Date(walletRefund.created_at).toLocaleString("vi-VN")}
                          </time>
                          <span>Mã hoàn tiền <code>{walletRefund.reference_code}</code></span>
                        </>
                      ) : confirmedRefund(request)}
                    </div>
                  ) : request.refund_status ? (
                    <span className="market-badge">{"Kết quả hoàn tiền: " + refundStatusLabel(request.refund_status)}</span>
                  ) : (
                    <span className="market-badge">Chưa có xác nhận hoàn tiền.</span>
                  )}
                </td>
              </tr>
            )}
            {request.decision_note && (
              <tr>
                <th scope="row">Phản hồi xử lý</th>
                <td>{request.decision_note}</td>
              </tr>
            )}
            {request.replacement_reference && (
              <tr>
                <th scope="row">Mã giao hàng đổi</th>
                <td><code>{request.replacement_reference}</code></td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <details className="return-policy-details" style={{ margin: '8px 0' }}>
        <summary>Chính sách đổi trả</summary>
        <ReturnPolicyNotice policy={request.return_policy_snapshot} scope={scope} />
      </details>
      </>
      )}
      {customer && (request.exchange_status === "PENDING" || request.last_error) && (
        <p role="status">{request.exchange_status === "PENDING"
          ? "Cửa hàng đang xác nhận việc gửi hàng đổi."
          : "Đang xử lý. Liên hệ cửa hàng nếu cần hỗ trợ."}</p>
      )}
      {!customer && request.exchange_status === "PENDING" && (
        <p role="status">
          {request.last_error === "EXCHANGE_DISPATCH_PAUSED"
            ? "Tạm dừng xuất hàng đổi. Chờ hệ thống kiểm tra, không gửi yêu cầu mới."
            : "Đang xác nhận xuất hàng đổi. Không gửi lại yêu cầu."}
        </p>
      )}
      {!customer && request.last_error && (
        <p role="status">
          {request.exchange_status === "BLOCKED"
            ? "Chưa xuất được hàng đổi. Chọn lại phân loại hoặc đề nghị hoàn tiền."
            : request.exchange_status === "PENDING" &&
                request.last_error === "EXCHANGE_DISPATCH_PAUSED"
              ? "Làm mới để kiểm tra kết quả."
              : "Chưa rõ kết quả kho. Làm mới hoặc liên hệ hỗ trợ."}
        </p>
      )}
      {request.last_error && scope === 'ADMIN' && <details><summary>Chi tiết lỗi</summary><code>{request.last_error}</code></details>}
      {!customer && converting && (
        <p role="status">
          Shop đề nghị hoàn {amount.toLocaleString('vi-VN')}₫, đang chờ khách xác nhận.{" "}
          {request.conversion_note}
        </p>
      )}
      {request.type === "REFUND" &&
        request.payment_method === "SANDBOX" &&
        request.refund_status === "FAILED" && (
          <p>
            Khoản hoàn chưa thành công. {customer
              ? "Bạn có thể theo dõi cập nhật tại đây."
              : "Chủ cửa hàng hoặc Admin cần đối soát trước khi thử lại; chưa xác nhận bạn đã nhận tiền."}
          </p>
        )}
      <AfterSaleHistory
        orderId={request.order_id}
        scope={scope}
        items={request.items}
        revision={request.version + ":" + request.refund_status}
        label={inspecting || (!customer && !!request.inspection?.length) ? "Lịch sử kiểm hàng" : undefined}
        context={!customer && <>
          <p className="break-all">Mã hồ sơ <code>{request.id}</code><br />Mã đơn <code>{request.order_id}</code></p>
          {request.inspection_note && <p>{request.inspection_note}</p>}
          <InspectionSummary lines={request.inspection ?? []} items={request.items ?? []} heading="Biên bản gần nhất" />
        </>}
      />
      <p>
        <small>
          Cập nhật {new Date(request.updated_at).toLocaleString("vi-VN")}
        </small>
      </p>
      {!customer && showOrderLink && (
        <Link to={"/customer/orders/" + request.order_id}>Xem đơn hàng</Link>
      )}
      {!customer && !inspecting && children}
    </article>
  );
}
