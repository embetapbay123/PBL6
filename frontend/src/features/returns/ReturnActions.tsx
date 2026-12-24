import {CodRefundForm} from './CodRefundForm';
import { RefundRecoveryPanel } from "./RefundRecoveryPanel";
import { suggestedFault } from "./return-reasons";
import {ReturnShipping,ConfirmExchangeButton} from '../shipping/ReturnShipping';
import { useState, useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../api/auth-context";
import { callOperation } from "../../api/operations";
import type { OperationInputs } from "../../api/operations.generated";
import { ErrorView } from "../../bootstrap/components";
import { ReturnInspectionFields } from "./ReturnInspectionFields";
import "./return-inspection.css";
import { OrderItemIdentity } from "../../components/OrderPresentation";
import { variantLabel } from "../../components/variant-identity";
import { useShopSetting } from "../seller/orders/shopSetting";
import { CaseFeedback, useCaseCommand } from "./DeliveryReturnsPage";
import { canInspectReturn, returnParcelWait, type ReturnRequest } from "./ReturnRequestView";

type Scope = "CUSTOMER" | "STORE" | "ADMIN";
type Body = OperationInputs["updateStoreReturnRequest"]["body"] & {
  operation_id: string;
};
type Resolution = OperationInputs["resolveStoreReturn"]["body"];
type ActionProps = {
  request: ReturnRequest;
  embedded?:boolean;
  onRuling?:(request:ReturnRequest)=>void;
  scope: Scope;
  refresh: () => Promise<unknown>;
};
export function ReturnActions(props: ActionProps) {
  const { request, scope } = props;
  const inspecting = canInspectReturn(request, scope);
  const [receiptNotice, setReceiptNotice] = useState("");
  const showPendingRefund =
    scope !== "CUSTOMER" &&
    request.type === "REFUND" &&
    request.status === "RECEIVED" &&
    request.amount_vnd > 0 &&
    request.refund_status !== "SUCCEEDED" &&
    !!request.fee_payer &&
    (request.inventory_status === "APPLIED" ||
      request.inventory_status === "LEGACY_RECONCILED");
  // Revisions reset decisions and inspections, but preserve a receipt draft or immutable pending command.
  return (
    <>
      {!inspecting && <ReturnShipping {...props}/>}
      {scope==='CUSTOMER'&&request.type==='EXCHANGE'&&request.status==='EXCHANGE_SENT'&&!request.exchange_returned&&<ConfirmExchangeButton request={request}/>}
      {request.manual_cod_refund&&scope==='STORE'&&<CodRefundForm request={request}/>}
      {showPendingRefund && !request.manual_cod_refund && (
        <p className="return-refund-note" role="status">
          Hệ thống tự hoàn {formatVnd(expectedRefund(request, request.fault_party))} vào ví khách sau khi đối chiếu kho.
        </p>
      )}
      <ReturnDecisionActions
        key={request.id + ":" + request.version}
        {...props}
        onReceiptSaved={(complete) => setReceiptNotice(complete
          ? "Đã lưu kiểm hàng. Đang đối chiếu kho."
          : "Đã lưu kiểm hàng. Cập nhật khi nhận hoặc kiểm thêm.")}
      />
      {receiptNotice && <p className="return-inspection-saved" role="status">{receiptNotice}</p>}
      {inspecting && <ReturnShipping {...props}/>}
    </>
  );
}
function ReturnDecisionActions({ request, scope, refresh, onRuling, onReceiptSaved }: ActionProps & { onReceiptSaved: (complete: boolean) => void }) {
  const fieldId = useId();
  const { session } = useAuth(),
    key = `${session?.context?.user_id}_${session?.context?.store_membership?.store_id ?? scope}_${request.id}`;
  const state = useCaseCommand<Body>("pbl6_return_transition_" + key),
    resolve = useCaseCommand<Resolution>("pbl6_return_resolution_" + key);
  const [note, setNote] = useState(state.saved?.decision_note ?? ""),
    [fault, setFault] = useState<"STORE" | "CUSTOMER" | "DISPUTED">(
      state.saved?.fault_party ?? suggestedFault(request.reason_code) ?? "STORE",
    ),
    [instructions, setInstructions] = useState(
      state.saved?.return_instructions ?? "",
    ),
    [reject, setReject] = useState(state.saved?.status === "REJECTED");
  const [inspectionNote, setInspectionNote] = useState(
      state.saved?.inspection_note ?? request.inspection_note ?? "",
    ),
    [legacy, setLegacy] = useState(
      state.saved?.legacy_reconciliation_note ?? "",
    ),
    [reference, setReference] = useState(
      state.saved?.replacement_reference ?? "",
    );
  const items = request.items ?? [];
  const [lines, setLines] = useState(
      items.map(
        (item) =>
          state.saved?.inspection?.find((line) => line.order_item_id === item.order_item_id) ??
          request.inspection?.find(
            (line) => line.order_item_id === item.order_item_id,
          ) ?? {
            order_item_id: item.order_item_id,
            received_quantity: 0,
            resellable_quantity: 0,
            damaged_quantity: 0,
            pending_quantity: 0,
          },
      ),
  );
  const [replacements, setReplacements] = useState(
    state.saved?.replacements ??
      items.map((item) => ({
        order_item_id: item.order_item_id,
        variant_id: "",
      })),
  );
  const [resolutionNote, setResolutionNote] = useState(
      resolve.saved?.note ?? "",
    ),
    [resolutionFault, setResolutionFault] = useState<"STORE" | "CUSTOMER" | undefined>(
      resolve.saved?.fault_party,
    );
  const canInspect = canInspectReturn(request, scope);
  const invalidLine = items.findIndex((item, index) => {
    const line = lines[index];
    return !line || ![line.received_quantity, line.resellable_quantity, line.damaged_quantity, line.pending_quantity].every(n => Number.isSafeInteger(n) && n >= 0)
      || line.received_quantity > item.quantity
      || line.received_quantity !== line.resellable_quantity + line.damaged_quantity + line.pending_quantity;
  });
  const inspectionError = invalidLine < 0 ? "" : `Mục ${invalidLine + 1}: Thực nhận phải bằng Bán lại được + Hỏng / không bán lại + Chờ kiểm và không vượt số lượng đã mua.`;
  const inspectionComplete = items.length > 0 && invalidLine < 0 && items.every((item, index) => lines[index].received_quantity === item.quantity && lines[index].pending_quantity === 0);
  const ready =
    request.inventory_status === "APPLIED" ||
    request.inventory_status === "LEGACY_RECONCILED";
  // D-88: the Admin only settles disputes; processing and inspection stay with the Store.
  const actionable =
    scope === "STORE" && !(request.status==='REQUESTED'&&request.fault_party==='DISPUTED') &&
    ["REQUESTED", "APPROVED", "RECEIVED"].includes(request.status);
  const refundPending =
    request.type === "REFUND" &&
    request.status === "RECEIVED" &&
    request.amount_vnd > 0 &&
    request.refund_status !== "SUCCEEDED";
  const exchanging =
    scope === "STORE" &&
    request.type === "EXCHANGE" &&
    request.status === "RECEIVED" &&
    request.inventory_status === "APPLIED" &&
    ["NOT_STARTED", "BLOCKED"].includes(
      request.exchange_status ?? "NOT_STARTED",
    ) &&
    request.conversion_status !== "PROPOSED" &&
    request.fault_party !== "DISPUTED" &&
    !request.exchange_returned;
  const products = useQuery({
    queryKey: ["return-replacement-options", request.id],
    enabled: exchanging,
    retry: false,
    queryFn: async () =>
      Promise.all(
        items.map(async (item) => ({
          item,
          product: await callOperation("getProduct", {
            path: { id: item.product_id },
          }),
        })),
      ),
  });
  const exchangeSelectionReady =
    !!products.data &&
    !products.error &&
    items.every((item) => {
      const product = products.data.find(
          (row) => row.item.order_item_id === item.order_item_id,
        )?.product,
        selected = replacements.find(
          (row) => row.order_item_id === item.order_item_id,
        )?.variant_id,
        variant = product?.variants?.find((v) => v.id === selected);
      return (
        typeof item.unit_price_vnd === "number" &&
        product?.status === "ACTIVE" &&
        product.moderation_status === "VISIBLE" &&
        variant?.status === "ACTIVE" &&
        variant.price_vnd === item.unit_price_vnd
      );
    });
  const locked =
    state.busy ||
    state.uncertain ||
    state.stale ||
    resolve.busy ||
    resolve.uncertain ||
    resolve.stale;
  const reload = () =>
    void refresh()
      .then(() => {
        state.reset();
        resolve.reset();
      })
      .catch(state.setError);
  async function send(status: Body["status"]) {
    if (status === "RECEIVED" && !state.uncertain && inspectionError) {
      document.getElementById(fieldId + "-line-" + invalidLine)?.focus();
      return;
    }
    await state.run(
      () => ({
        operation_id: crypto.randomUUID(),
        expected_version: request.version,
        status,
        ...(note.trim() ? { decision_note: note.trim() } : {}),
        ...(status === "APPROVED"
          ? { fault_party: fault, return_instructions: instructions.trim() }
          : {}),
        ...(status === "RECEIVED"
          ? {
              inspection: lines,
              inspection_note: inspectionNote.trim(),
              ...(legacy.trim()
                ? { legacy_reconciliation_note: legacy.trim() }
                : {}),
            }
          : {}),
        ...(status === "EXCHANGE_SENT"
          ? { ...(['GHN','PLATFORM'].includes(request.shipping_mode??'')?{}:{replacement_reference:reference.trim()}), replacements }
          : {}),
      }),
      (body) =>
        scope === "STORE"
          ? callOperation("updateStoreReturnRequest", {
              path: { id: request.id },
              body,
            })
          : callOperation("updateAdminReturnRequest", {
              path: { id: request.id },
              body,
            }),
      async () => {
        await refresh();
        if (status === "RECEIVED") onReceiptSaved(inspectionComplete);
      },
    );
  }
  const shopSetting = useShopSetting(scope === "STORE");
  async function decide(action: Resolution["action"]) {
    if (action === "RESOLVE" && !resolutionFault) return;
    await resolve.run(
      () => ({
        operation_id: crypto.randomUUID(),
        expected_version: request.version,
        action,
        note: resolutionNote.trim() || (action === "ACCEPT_REFUND" ? "Đồng ý hoàn tiền" : action === "DECLINE_REFUND" ? "Tiếp tục đổi hàng" : ""),
        ...(action === "RESOLVE" ? { fault_party: resolutionFault } : {}),
      }),
      (body) =>
        scope === "STORE"
          ? callOperation("resolveStoreReturn", {
              path: { id: request.id },
              body,
            })
          : scope === "ADMIN"
            ? callOperation("resolveAdminReturn", {
                path: { id: request.id },
                body,
              }).then(result=>{if(body.action==='RESOLVE')onRuling?.(result);return result;})
            : callOperation("respondOwnReturn", {
                path: { id: request.id },
                body,
              }),
      refresh,
    );
  }
  const optionalDispute = scope === "CUSTOMER" && request.conversion_status !== "PROPOSED";
  const ResolutionPanel = optionalDispute ? "details" : "section";
  return (
    <div className="market-return-decision">
      {scope !== "CUSTOMER" &&
        request.payment_method === "SANDBOX" &&
        request.type === "REFUND" &&
        request.status === "RECEIVED" &&
        !!request.refund_status && (
          <RefundRecoveryPanel orderId={request.order_id} scope={scope} />
        )}
      {actionable && (
        <form className={canInspect ? "return-inspection-form" : undefined}
          onSubmit={(event) => {
            event.preventDefault();
            void send(
              request.status === "REQUESTED"
                ? reject
                  ? "REJECTED"
                  : "APPROVED"
                : canInspect
                  ? "RECEIVED"
                  : exchanging
                    ? "EXCHANGE_SENT"
                    : "COMPLETED",
            );
          }}
        >
          {!canInspect && <h3>Xử lý yêu cầu</h3>}
          {request.status === "REQUESTED" && (
            <>
              <label>
                Quyết định
                <select
                  disabled={locked}
                  value={reject ? "REJECTED" : "APPROVED"}
                  onChange={(e) => setReject(e.target.value === "REJECTED")}
                >
                  <option value="APPROVED">Chấp thuận</option>
                  <option value="REJECTED">Từ chối</option>
                </select>
              </label>
              {!reject && (
                <>
                  <label htmlFor={fieldId + "-fault"}>
                    Kết luận trách nhiệm
                  </label>
                  <select
                    id={fieldId + "-fault"}
                    disabled={locked}
                    value={fault}
                    onChange={(e) => setFault(e.target.value as typeof fault)}
                  >
                    <option value="DISPUTED">
                      Chưa thống nhất — chuyển Admin xem xét
                    </option>
                    <option value="STORE">
                      Lỗi Shop, Shop chịu phí đổi/trả
                    </option>
                    <option value="CUSTOMER">
                      Đổi ý / chọn sai — khách chịu phí đổi/trả
                    </option>
                  </select>
                  <p>
                    Kết luận cần có căn cứ, không tự suy từ lý do khách gửi.
                  </p>
                  {request.type === "REFUND" && fault !== "DISPUTED" && (
                    <p className="return-refund-preview">
                      Số tiền sẽ hoàn vào ví khách:{" "}
                      <strong>{formatVnd(expectedRefund(request, fault))}</strong>
                      {fault === "CUSTOMER" && request.shipping_vnd
                        ? ` (không hoàn phí giao ${formatVnd(request.shipping_vnd)})`
                        : ""}
                    </p>
                  )}
                  {request.return_policy_snapshot?.return_address && (
                    <p className="return-refund-preview">
                      Đơn vị vận chuyển lấy hàng và giao về:{" "}
                      <strong>{[request.return_policy_snapshot.return_address.recipient_name, request.return_policy_snapshot.return_address.phone, request.return_policy_snapshot.return_address.line1, request.return_policy_snapshot.return_address.ward, request.return_policy_snapshot.return_address.district, request.return_policy_snapshot.return_address.city].filter(Boolean).join(", ")}</strong>
                    </p>
                  )}
                  <label htmlFor={fieldId + "-instructions"}>
                    {request.return_policy_snapshot
                      ? "Ghi chú đóng gói cho khách (không đổi địa chỉ nhận)"
                      : "Hướng dẫn và địa chỉ gửi trả"}
                  </label>
                  <textarea
                    id={fieldId + "-instructions"}
                    required={!request.return_policy_snapshot}
                    maxLength={2000}
                    disabled={locked}
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                  />
                </>
              )}
            </>
          )}
          {request.status === "REQUESTED" && (
            <>
              <label htmlFor={fieldId + "-decision"}>
                Giải thích quyết định
              </label>
              <textarea
                id={fieldId + "-decision"}
                required
                maxLength={2000}
                disabled={locked}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </>
          )}
          {canInspect && (
            <>
              <ReturnInspectionFields items={items} lines={lines} locked={locked} id={fieldId}
                onChange={next => { setLines(next); if (!state.uncertain && !state.stale) state.setError(undefined); }} />
              <div className="return-inspection-notes">
              <label htmlFor={fieldId + "-inspection"}>Ghi chú kiểm hàng</label>
              <textarea
                id={fieldId + "-inspection"}
                rows={3}
                placeholder="Ví dụ: Đã nhận 1/2 balo, sản phẩm còn nguyên; chờ khách gửi bổ sung."
                required
                maxLength={2000}
                disabled={locked}
                value={inspectionNote}
                onChange={(e) => setInspectionNote(e.target.value)}
              />
              {session?.context?.store_membership?.role === "OWNER" && (
                <details className="return-inspection-advanced">
                  <summary>Kiểm tra đơn cũ</summary>
                  <label>
                    Đối chiếu riêng cho đơn cũ thiếu nguồn xuất tồn (chỉ
                    Owner/Admin)
                    <textarea
                      maxLength={2000}
                      disabled={locked}
                      value={legacy}
                      onChange={(e) => setLegacy(e.target.value)}
                    />
                  </label>
                  <p>
                    Chỉ dùng khi thiếu chứng cứ kho cũ: ghi cách đối chiếu, để
                    lượng bán lại bằng0. Hệ thống không tự cộng tồn; nếu cần,
                    tạo điều chỉnh bù riêng với lý do.
                  </p>
                </details>
              )}
              </div>
            </>
          )}
          {exchanging && (
            <>
              <h4>Kiểm tra hàng đổi trước bàn giao</h4>
              <p>
                Chọn rõ từng phân loại gửi đổi, không tự dùng lại phân loại cũ.
                Chỉ đổi toàn bộ đơn, cùng sản phẩm và cùng giá đã mua; chưa hỗ
                trợ đổi riêng một món hoặc đổi khác giá. Mỗi lựa chọn áp dụng
                cho toàn bộ số lượng của dòng hàng gốc bên dưới. Lệnh kiểm tra
                và trừ tồn thực tế phải được xác nhận trước khi báo đã gửi.
              </p>
              {products.error ? (
                <>
                  <ErrorView
                    error={products.error}
                    onRetry={() => void products.refetch()}
                  />
                  <p>
                    Chưa đọc được lựa chọn hàng đổi. Có thể làm mới hoặc đề nghị
                    hoàn tiền để khách xác nhận.
                  </p>
                </>
              ) : (
                products.data?.map(({ item, product }, index) => {
                  const inputId =
                    fieldId + "-replacement-" + item.order_item_id;
                  return (
                    <fieldset key={item.order_item_id} disabled={locked}>
                      <legend>Đổi mục {index + 1}</legend>
                      <OrderItemIdentity
                        item={{ ...item, id: item.order_item_id }}
                      />
                      <label htmlFor={inputId}>
                        {String(
                          item.product_snapshot.title ?? item.sku_snapshot,
                        )}{" "}
                        — phân loại gửi đổi (mục {index + 1})
                      </label>
                      <select
                        id={inputId}
                        required
                        value={
                          replacements.find(
                            (row) => row.order_item_id === item.order_item_id,
                          )?.variant_id ?? ""
                        }
                        onChange={(e) =>
                          setReplacements(
                            replacements.map((row) =>
                              row.order_item_id === item.order_item_id
                                ? { ...row, variant_id: e.target.value }
                                : row,
                            ),
                          )
                        }
                      >
                        <option value="">Chọn phân loại</option>
                        {product.variants?.map((v) => (
                          <option
                            key={v.id}
                            value={v.id}
                            disabled={
                              v.status !== "ACTIVE" ||
                              typeof item.unit_price_vnd !== "number" ||
                              v.price_vnd !== item.unit_price_vnd
                            }
                          >
                            {variantLabel(v.variant_values, v.sku)} ·{" "}
                            {v.price_vnd.toLocaleString("vi-VN")}₫
                            {v.status !== "ACTIVE"
                              ? " · Ngừng bán"
                              : typeof item.unit_price_vnd !== "number"
                                ? " · Chưa đối chiếu giá đã mua"
                                : v.price_vnd !== item.unit_price_vnd
                                  ? " · Khác giá đã mua — không hỗ trợ"
                                  : ""}
                          </option>
                        ))}
                      </select>
                    </fieldset>
                  );
                })
              )}
              {!['GHN','PLATFORM'].includes(request.shipping_mode??'')&&<label>
                Mã vận đơn / tham chiếu bàn giao hàng đổi
                <input
                  required
                  maxLength={200}
                  disabled={locked}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </label>}
            </>
          )}
          {returnParcelWait(request, scope) && <p role="status">{returnParcelWait(request, scope)}</p>}
          {request.status === "RECEIVED" && !ready && (
            <p role="status">
              Chờ đối chiếu biên bản và kho. Chưa thể hoàn tiền hoặc gửi đổi.
            </p>
          )}
          {refundPending && (
            <p>
              Chưa xác nhận hoàn tiền. Làm mới để kiểm tra, không hoàn lại lần nữa.
            </p>
          )}
          <div className={canInspect ? "return-inspection-actions" : undefined}>
          <button
            disabled={
              state.busy ||
              state.stale ||
              resolve.busy ||
              resolve.uncertain ||
              resolve.stale ||
              (!state.uncertain &&
                request.status !== "REQUESTED" &&
                !canInspect &&
                (!ready ||
                  refundPending ||
                  (request.type === "EXCHANGE" && !exchanging) ||
                  request.fault_party === "DISPUTED" ||
                  (exchanging && !exchangeSelectionReady)))
            }
          >
            {state.uncertain
              ? "Thử lại thao tác cũ"
              : request.status === "REQUESTED"
                ? "Lưu quyết định"
                : canInspect
                  ? state.busy ? "Đang lưu biên bản…" : "Lưu kiểm hàng"
                  : exchanging
                    ? ['GHN','PLATFORM'].includes(request.shipping_mode??'')?"Chuẩn bị hàng đổi":"Chuẩn bị hàng đổi"
                    : "Hoàn tất yêu cầu"}
          </button>
          <CaseFeedback state={state} reload={reload} />
          </div>
        </form>
      )}
      {scope === "CUSTOMER" && request.fault_party!=='DISPUTED' && (request.status === "REQUESTED" || (request.status === "REJECTED" && request.decision_note !== "Khách đã rút yêu cầu." && !request.admin_ruled)) && (
        <details className="return-customer-actions">
          <summary>{request.status === "REQUESTED" ? "Rút yêu cầu" : "Không đồng ý với quyết định của Shop?"}</summary>
          <label htmlFor={fieldId + "-customer-note"}>
            {request.status === "REQUESTED" ? "Lý do rút" : "Vì sao bạn cần Admin xem xét"}
          </label>
          <textarea
            id={fieldId + "-customer-note"}
            required
            maxLength={2000}
            disabled={locked}
            value={resolutionNote}
            onChange={(e) => setResolutionNote(e.target.value)}
          />
          <button
            disabled={locked || !resolutionNote.trim()}
            onClick={() => void decide(request.status === "REQUESTED" ? "WITHDRAW" : "DISPUTE")}
          >
            {request.status === "REQUESTED" ? "Rút yêu cầu" : "Yêu cầu Admin xem xét"}
          </button>
        </details>
      )}
      {scope === "STORE" && shopSetting.supported && ["APPROVED", "RECEIVED"].includes(request.status) && request.return_shipment_status === "DELIVERED" &&
        request.fault_party !== "DISPUTED" && !request.admin_ruled && !request.refund_status && (
        <details className="return-customer-actions">
          <summary>Khiếu nại đến PBL6</summary>
          <p>Gửi trong 48 giờ sau khi kiện trả về tới kho. Admin xem chứng cứ rồi quyết định, yêu cầu tạm dừng trong lúc chờ.</p>
          <label htmlFor={fieldId + "-store-dispute"}>Vì sao Shop không đồng ý hoàn tiền</label>
          <textarea id={fieldId + "-store-dispute"} required maxLength={2000} disabled={locked} value={resolutionNote} onChange={(e) => setResolutionNote(e.target.value)} />
          <button disabled={locked || !resolutionNote.trim()} onClick={() => void decide("DISPUTE")}>Gửi khiếu nại</button>
        </details>
      )}
      {(["APPROVED", "RECEIVED"].includes(request.status) ||
        (scope === "ADMIN" && request.status === "REQUESTED")) &&
        request.exchange_status !== "PENDING" &&
        request.exchange_status !== "APPLIED" &&
        ((scope === "STORE" && request.fault_party!=='DISPUTED' && request.type === "EXCHANGE" && request.conversion_status !== "PROPOSED") ||
          (scope === "CUSTOMER" && request.fault_party !== "DISPUTED" && (!request.admin_ruled||request.conversion_status==='PROPOSED')) ||
          (scope === "ADMIN" && request.fault_party === "DISPUTED")) && (
          <ResolutionPanel>
            {optionalDispute
              ? <summary>Xem lại phí</summary>
              : <h3>Thống nhất cách xử lý</h3>}
            {scope === "ADMIN" && (request.dispute_note?<blockquote className="return-dispute-complaint"><strong>{request.disputed_by === "STORE" ? "Shop khiếu nại" : "Khách khiếu nại"}</strong><p>{request.dispute_note}</p></blockquote>:<DisputeComplaint orderId={request.order_id} />)}
            <label htmlFor={fieldId + "-resolution"}>
              {scope === "STORE" ? "Lý do đề nghị hoàn tiền thay cho đổi hàng" : "Nội dung trao đổi / căn cứ"}{scope === "CUSTOMER" && request.conversion_status === "PROPOSED" ? " (chỉ bắt buộc khi tranh chấp)" : ""}
            </label>
            <textarea
              id={fieldId + "-resolution"}
              required={scope !== "CUSTOMER" || request.conversion_status !== "PROPOSED"}
              maxLength={2000}
              disabled={locked}
              value={resolutionNote}
              onChange={(e) => setResolutionNote(e.target.value)}
            />
            {scope === "STORE" &&
              request.type === "EXCHANGE" &&
              request.conversion_status !== "PROPOSED" && (
                <button
                  className="ui-button ui-button-secondary"
                  disabled={locked || !resolutionNote.trim()}
                  onClick={() => void decide("PROPOSE_REFUND")}
                >
                  Đề nghị hoàn tiền
                </button>
              )}
            {scope === "CUSTOMER" &&
              request.type === "EXCHANGE" &&
              request.conversion_status === "PROPOSED" && (
                <>
                  <p>
                    Shop đề nghị hoàn <strong>{formatVnd(expectedRefund(request, request.fee_payer ?? request.fault_party))}</strong> vào ví sau khi bạn đồng ý.
                    {(request.fee_payer ?? request.fault_party) === "CUSTOMER" && !!request.shipping_vnd &&
                      ` Không hoàn phí giao ban đầu ${formatVnd(request.shipping_vnd)}.`}
                  </p>
                  {request.exchange_returned && (
                    <p>Kiện đổi đã hoàn về nên không gửi đổi lần hai. Nếu không đồng ý hoàn tiền, hãy nhờ Admin xem xét.</p>
                  )}
                  <div className="ui-actions">
                    <button
                      disabled={locked}
                      onClick={() => void decide("ACCEPT_REFUND")}
                    >
                      Đồng ý hoàn tiền
                    </button>
                    {!request.exchange_returned && (
                      <button
                        disabled={locked}
                        onClick={() => void decide("DECLINE_REFUND")}
                      >
                        Tiếp tục đổi
                      </button>
                    )}
                  </div>
                </>
              )}
            {scope === "CUSTOMER" && request.fault_party !== "DISPUTED" && !request.admin_ruled && (
              <button
                disabled={locked || !resolutionNote.trim()}
                onClick={() => void decide("DISPUTE")}
              >
                Gửi tranh chấp
              </button>
            )}
            {scope === "CUSTOMER" && request.admin_ruled && (
              <p>Admin đã ra phán quyết cuối cùng về bên chịu phí cho yêu cầu này.</p>
            )}
            {scope === "ADMIN" && request.fault_party === "DISPUTED" && (
              <>
                <fieldset className="admin-dispute-verdict">
                  <legend>Phán quyết</legend>
                  <label>
                    <input type="radio" name={fieldId + "-verdict"} disabled={locked} checked={resolutionFault === "STORE"} onChange={() => setResolutionFault("STORE")} />
                    {request.type === "EXCHANGE"
                      ? "Khách đúng: Shop chịu phí cả hai chặng đổi hàng"
                      : `Khách đúng, Shop chịu: hoàn ${formatVnd(expectedRefund(request, "STORE"))}`}
                  </label>
                  <label>
                    <input type="radio" name={fieldId + "-verdict"} disabled={locked} checked={resolutionFault === "CUSTOMER"} onChange={() => setResolutionFault("CUSTOMER")} />
                    {request.status === "REQUESTED"
                      ? "Khách không đúng: từ chối yêu cầu"
                      : request.type === "EXCHANGE"
                        ? "Khách đổi ý: khách chịu phí đổi hàng"
                        : `Khách đổi ý: hoàn ${formatVnd(expectedRefund(request, "CUSTOMER"))}, không hoàn phí giao`}
                  </label>
                </fieldset>
                {request.type === "EXCHANGE" && request.status !== "REQUESTED" && (
                  <p className="text-xs text-slate-500">Phán quyết chỉ chốt bên chịu phí. Hồ sơ vẫn là đổi hàng, không tạo khoản hoàn.</p>
                )}
                {request.status === "REQUESTED" && resolutionFault === "STORE" && (
                  <p className="text-xs text-slate-500">Yêu cầu được duyệt và hệ thống đặt lấy hàng trả.</p>
                )}
                <button
                  disabled={locked || !resolutionNote.trim() || !resolutionFault}
                  onClick={() => {
                    if (!resolutionFault) return;
                    const ruling = request.status === "REQUESTED" && resolutionFault === "CUSTOMER"
                      ? "Từ chối yêu cầu"
                      : (resolutionFault === "STORE" ? "Shop chịu phí" : "Khách chịu phí") +
                        (request.type === "REFUND" ? ` · hoàn ${formatVnd(expectedRefund(request, resolutionFault))}` : " · đổi hàng");
                    if (window.confirm(`Đơn #${request.order_id.slice(-8).toUpperCase()} · ${ruling}. Lưu phán quyết cuối cùng?`)) void decide("RESOLVE");
                  }}
                >
                  Lưu phán quyết
                </button>
              </>
            )}
            <CaseFeedback state={resolve} reload={reload} />
            {resolve.uncertain && resolve.saved && (
              <button
                disabled={resolve.busy}
                onClick={() => void decide(resolve.saved!.action)}
              >
                Thử lại
              </button>
            )}
          </ResolutionPanel>
        )}
    </div>
  );
}

const formatVnd = (value: number) => value.toLocaleString("vi-VN") + "₫";
/** BR-46: a change-of-mind return keeps the original delivery fee. */
function expectedRefund(
  request: { amount_vnd: number; shipping_vnd?: number },
  fault: string | null | undefined,
): number {
  const shipping = request.shipping_vnd ?? 0;
  return fault === "CUSTOMER" && request.amount_vnd > shipping
    ? request.amount_vnd - shipping
    : request.amount_vnd;
}

/** The customer's latest "Yêu cầu Admin xem xét" note, shown where Admin decides. */
function DisputeComplaint({ orderId }: { orderId: string }) {
  const history = useQuery({
    queryKey: ["dispute-complaint", orderId],
    queryFn: ({ signal }) =>
      callOperation("listAdminAfterSaleHistory", { path: { id: orderId }, query: { size: 50 } }, { signal }),
  });
  const complaint = history.data?.items
    .filter((event) => event.action === "DISPUTE" && event.note)
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))[0];
  if (history.isError) return <p role="status">Chưa tải được lý do khách khiếu nại. Xem trong Lịch sử đổi trả.</p>;
  if (!complaint) return null;
  return (
    <blockquote className="return-dispute-complaint">
      <strong>Khách khiếu nại</strong>
      <p>{complaint.note}</p>
    </blockquote>
  );
}
