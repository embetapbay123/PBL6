import { canRequestOrderReturn, returnDeadlineMs } from "../../components/order-actions";
import { OrderItemIdentity, ReturnPolicyNotice } from "../../components/OrderPresentation";
import { useCurrentOrderImages } from "../../components/useCurrentOrderImages";
import { Camera, PackageOpen, PackageX } from "lucide-react";
import { FormEvent, useEffect, useRef, useState, useId } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";
import { ErrorView, Loading } from "../../bootstrap/components";
import { customerReturnUrl, ReturnRequestView } from "./ReturnRequestView";
import { ReturnActions } from "./ReturnActions";
import { returnReasonLabels, type ReasonCode } from "./return-reasons";
import { compressEvidence, MAX_EVIDENCE, type EvidenceUpload } from "./return-evidence";
type Body = {
  type: "REFUND" | "EXCHANGE";
  reason: string;
  expected_order_version: number;
  reason_code: ReasonCode;
  lines?: { order_item_id: string; quantity: number }[];
  evidence?: { content_type: "image/jpeg"; data_base64: string }[];
};
/** Same formula the server settles with: part of an order refunds its share of the goods paid,
    and a change of mind on the whole order keeps the original delivery fee. */
function expectedRefund(order: OperationOutputs["getOwnOrder"], lines: { order_item_id: string; quantity: number }[], whole: boolean, code: ReasonCode | "") {
  const { payable_vnd: payable, shipping_vnd: shipping, goods_vnd: goods } = order.amounts;
  if (whole) return code === "CHANGE_OF_MIND" && payable > shipping ? payable - shipping : payable;
  const prices = new Map((order.items ?? []).map((item) => [String(item.id), Number(item.unit_price_vnd)]));
  const returned = lines.reduce((sum, line) => sum + (prices.get(line.order_item_id) ?? NaN) * line.quantity, 0);
  return goods > 0 && Number.isFinite(returned) ? Math.floor((Math.max(0, payable - shipping) * returned) / goods) : undefined;
}
const situations = {
  PROBLEM: {
    title: "Đã nhận hàng nhưng hàng có vấn đề",
    note: "Bể vỡ, sai mẫu, hàng lỗi, khác mô tả hoặc đổi ý.",
    icon: PackageX,
    reasons: ["WRONG_ITEM", "DAMAGED", "NOT_AS_DESCRIBED", "CHANGE_OF_MIND"] as ReasonCode[],
  },
  MISSING: {
    title: "Nhận thiếu hàng",
    note: "Thiếu sản phẩm hoặc thiếu phụ kiện trong đơn.",
    icon: PackageOpen,
    reasons: ["MISSING_ITEMS"] as ReasonCode[],
  },
};
type Situation = keyof typeof situations;
const itemTitle = (item: { product_snapshot?: unknown }) =>
  String((item.product_snapshot as Record<string, unknown> | undefined)?.title ?? "Sản phẩm");
export function OrderReturnsPanel({
  order,
}: {
  order: OperationOutputs["getOwnOrder"];
}) {
  if (!canRequestOrderReturn(order)) return null;
  return <Panel key={order.id} order={order} />;
}
function Panel({ order }: { order: OperationOutputs["getOwnOrder"] }) {
  const [now, setNow] = useState(() => Date.now());
  const deliveredOrCompletedAt = ['GHN', 'PLATFORM'].includes(order.shipping_mode ?? '')
    ? order.shipping_delivered_at
    : order.completed_at;
  const hasPolicy = !!order.return_policy_snapshot;
  const deadlineMs = returnDeadlineMs(order);
  const isExpired = hasPolicy && deadlineMs !== undefined && now > deadlineMs;

  useEffect(() => {
    if (!hasPolicy || deadlineMs === undefined) return;
    const remaining = deadlineMs - Date.now();
    if (remaining <= 0) {
      setNow(Date.now());
      return;
    }
    const timer = setTimeout(() => {
      setNow(Date.now());
    }, Math.min(remaining + 50, 1000));
    return () => clearTimeout(timer);
  }, [hasPolicy, deadlineMs, now]);
  const images = useCurrentOrderImages(order.items ?? []);
  const [situation, setSituation] = useState<Situation>();
  const fieldId = useId(),
    cache = useQueryClient(),
    flight = useRef(false);
  const [type, setType] = useState<"REFUND" | "EXCHANGE">("REFUND"),
    [reason, setReason] = useState(""),
    [reasonCode, setReasonCode] = useState<ReasonCode | "">(""),
    [pending, setPending] = useState<Body>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(),
    // D-85: which lines and how many; every line in full by default.
    [quantities, setQuantities] = useState<Record<string, number>>(() =>
      Object.fromEntries((order.items ?? []).filter((item) => item.id).map((item) => [String(item.id), Number(item.quantity ?? 1)])),
    ),
    [evidence, setEvidence] = useState<EvidenceUpload[]>([]),
    [evidenceError, setEvidenceError] = useState("");
  const chosenLines = (order.items ?? [])
    .filter((item) => item.id && (quantities[String(item.id)] ?? 0) > 0)
    .map((item) => ({ order_item_id: String(item.id), quantity: quantities[String(item.id)] }));
  const wholeOrder = (order.items ?? []).every((item) => quantities[String(item.id)] === Number(item.quantity));
  const chosenType = pending?.type ?? type, chosenReason = pending?.reason_code ?? reasonCode;
  const refund = expectedRefund(order, chosenLines, wholeOrder, chosenReason);
  // Match the return detail screen while a receipt or refund is being processed.
  const [polling, setPolling] = useState(true);
  useEffect(() => {
    setPolling(true);
    const timer = setTimeout(() => setPolling(false), 60_000);
    return () => clearTimeout(timer);
  }, [order.id]);
  const query = useQuery({
    refetchInterval: ({ state }) =>
      polling && state.data?.items.some((row) =>
        row.status === "RECEIVED" ||
        (row.status === "APPROVED" && row.conversion_status === "PROPOSED")
      ) ? 3000 : false,
    queryKey: ["return-requests", "CUSTOMER", order.id],
    refetchOnWindowFocus: false,
    queryFn: () =>
      callOperation("listOwnReturnRequests", {
        query: { order_id: order.id, page: 1, size: 1 },
      }),
  });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (flight.current || (!pending && (!reason.trim() || !reasonCode || !chosenLines.length))) return;
    const currentExpired = hasPolicy && deadlineMs !== undefined && Date.now() > deadlineMs;
    if (currentExpired && !pending) {
      setNow(Date.now());
      return;
    }
    const body = pending ?? {
      type,
      reason: reason.trim(),
      expected_order_version: order.version,
      reason_code: reasonCode as ReasonCode,
      ...(wholeOrder ? {} : { lines: chosenLines }),
      ...(evidence.length ? { evidence: evidence.map(({ content_type, data_base64 }) => ({ content_type, data_base64 })) } : {}),
    };
    flight.current = true;
    setBusy(true);
    setPending(body);
    setError(undefined);
    try {
      await callOperation("createReturnRequest", {
        path: { id: order.id },
        body,
      });
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["return-requests"] }),
        cache.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
      setPending(undefined);
      setReason("");
      setEvidence([]);
    } catch (e) {
      setError(e);
      if (
        e instanceof ApiError &&
        e.status >= 400 &&
        e.status < 500 &&
        e.status !== 429
      ) {
        setPending(undefined);
        if (e.status === 409) await query.refetch();
      }
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }
  return (
    <section id="returns" aria-label="Đổi trả đơn hàng">
      <h2>Đổi trả và hoàn tiền</h2>
      {query.isLoading && <Loading />}
      {query.error && (
        <ErrorView error={query.error} onRetry={() => void query.refetch()} />
      )}
      {query.data?.items.map((request) => (
        <ReturnRequestView key={request.id} request={request} showOrderLink={false}>
          <ReturnActions
            key={request.id}
            request={request}
            scope="CUSTOMER" embedded
            refresh={() =>
              cache.invalidateQueries(
                { queryKey: ["return-requests"] },
                { throwOnError: true },
              )
            }
          />
          <Link to={customerReturnUrl(request)}>Xem hồ sơ {request.type==='EXCHANGE'?'đổi':'trả'} hàng</Link>
        </ReturnRequestView>
      ))}
      {query.data && !query.data.items.length && (
        isExpired && !pending ? (
          <div className="return-expired-box">
            <h3>Đã hết hạn gửi yêu cầu đổi trả</h3>
            <p>
              Thời hạn yêu cầu đổi trả cho đơn hàng này đã kết thúc vào{" "}
              <strong>
                {new Date(deadlineMs!).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
              </strong>{" "}
              (giờ Việt Nam).
            </p>
            <details className="return-policy-details">
              <summary>Chính sách đổi trả</summary>
              <ReturnPolicyNotice policy={order.return_policy_snapshot} />
            </details>
          </div>
        ) : (
          !situation && !pending ? (
            <div className="return-situations">
              <h3>Tình huống bạn đang gặp?</h3>
              {(Object.keys(situations) as Situation[]).map((key) => {
                const { title, note, icon: Icon } = situations[key];
                return (
                  <button key={key} type="button" onClick={() => {
                    setSituation(key);
                    setReasonCode(situations[key].reasons.length === 1 ? situations[key].reasons[0] : "");
                  }}>
                    <Icon size={32} strokeWidth={1.5} aria-hidden="true" />
                    <span><strong>{title}</strong><small>{note}</small></span>
                  </button>
                );
              })}
              {hasPolicy && deliveredOrCompletedAt && (
                <p>Gửi yêu cầu trước{" "}
                  <strong>{new Date(deadlineMs!).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" })}</strong>.
                </p>
              )}
              <details className="return-policy-details">
                <summary>Chính sách đổi trả</summary>
                <ReturnPolicyNotice policy={order.return_policy_snapshot} />
              </details>
            </div>
          ) : (
          <form className="return-create-form customer-return-create" onSubmit={submit}>
            {situation && (
              <div className="return-section return-situation-chosen">
                <div>
                  <h3>Tình huống bạn đang gặp?</h3>
                  <p>{situations[situation].title}</p>
                </div>
                <button type="button" className="return-link" disabled={busy || !!pending} onClick={() => setSituation(undefined)}>Thay đổi</button>
              </div>
            )}
            <fieldset disabled={busy || !!pending} className="return-section return-lines">
              <legend>{chosenType === "EXCHANGE" ? "Sản phẩm cần đổi" : "Sản phẩm cần trả"}</legend>
              {(order.items ?? []).filter((item) => item.id).map((item) => {
                const key = String(item.id), max = Number(item.quantity ?? 1), value = quantities[key] ?? 0;
                return (
                  <div key={key} className="return-line">
                    <label>
                      <input
                        type="checkbox"
                        aria-label={"Chọn " + itemTitle(item)}
                        checked={value > 0}
                        onChange={(event) => setQuantities((current) => ({ ...current, [key]: event.target.checked ? max : 0 }))}
                      />
                      <OrderItemIdentity row item={item} currentImage={images.get(String(item.variant_id ?? item.product_id))} />
                    </label>
                    {max > 1 && value > 0 && (
                      <span className="return-line-quantity">
                        <input
                          type="number"
                          min={1}
                          max={max}
                          value={value}
                          aria-label={(chosenType === "EXCHANGE" ? "Số lượng đổi: " : "Số lượng trả: ") + itemTitle(item)}
                          onChange={(event) => {
                            const next = Math.min(max, Math.max(1, Number.parseInt(event.target.value, 10) || 1));
                            setQuantities((current) => ({ ...current, [key]: next }));
                          }}
                        />
                        / {max}
                      </span>
                    )}
                  </div>
                );
              })}
              {!chosenLines.length && <p role="alert">Chọn ít nhất một sản phẩm.</p>}
            </fieldset>
            <div className="return-section return-fields">
              <h3>Chi tiết yêu cầu</h3>
              <label htmlFor={fieldId + "-reason-code"}>Lý do</label>
              <select
                id={fieldId + "-reason-code"}
                required
                autoFocus={!pending}
                disabled={busy || !!pending}
                value={pending?.reason_code ?? reasonCode}
                onChange={(event) => setReasonCode(event.target.value as ReasonCode)}
              >
                <option value="" disabled>Chọn lý do</option>
                {(situation ? situations[situation].reasons : (Object.keys(returnReasonLabels) as ReasonCode[])).map((code) => (
                  <option key={code} value={code}>{returnReasonLabels[code]}</option>
                ))}
              </select>
              <label htmlFor={fieldId + "-reason"}>Mô tả</label>
              <div>
                <textarea
                  id={fieldId + "-reason"}
                  required
                  rows={5}
                  maxLength={2000}
                  placeholder="Chi tiết vấn đề bạn gặp phải"
                  disabled={busy || !!pending}
                  value={pending ? pending.reason : reason}
                  onChange={(event) => setReason(event.target.value)}
                />
                <p className="return-counter">{(pending ? pending.reason : reason).length}/2000</p>
              </div>
              <span id={fieldId + "-evidence-label"}>Hình ảnh</span>
              <div>
                <div className="return-evidence-tiles">
                  {evidence.map((photo, index) => (
                    <div key={index}>
                      <img src={photo.preview} alt={"Ảnh " + (index + 1)} />
                      <button type="button" aria-label={"Bỏ ảnh " + (index + 1)} disabled={busy || !!pending} onClick={() => setEvidence((current) => current.filter((_, i) => i !== index))}>Bỏ</button>
                    </div>
                  ))}
                  {evidence.length < MAX_EVIDENCE && (
                    <label className="return-evidence-add">
                      <Camera size={24} strokeWidth={1.5} aria-hidden="true" />
                      <span>Thêm hình ảnh</span>
                      <span>{evidence.length}/{MAX_EVIDENCE}</span>
                      <input
                        type="file"
                        aria-label={`Ảnh hàng nhận được (tối đa ${MAX_EVIDENCE})`}
                        accept="image/*"
                        multiple
                        disabled={busy || !!pending}
                        onChange={async (event) => {
                          const files = Array.from(event.target.files ?? []).slice(0, MAX_EVIDENCE - evidence.length);
                          event.target.value = "";
                          setEvidenceError("");
                          for (const file of files) {
                            try {
                              const photo = await compressEvidence(file);
                              setEvidence((current) => current.length < MAX_EVIDENCE ? [...current, photo] : current);
                            } catch (cause) {
                              setEvidenceError(cause instanceof Error ? cause.message : "Không đọc được ảnh.");
                            }
                          }
                        }}
                      />
                    </label>
                  )}
                </div>
                {evidenceError && <p role="alert">{evidenceError}</p>}
              </div>
              <label htmlFor={fieldId + "-type"}>Phương án</label>
              <select
                id={fieldId + "-type"}
                disabled={busy || !!pending}
                value={chosenType}
                onChange={(event) => setType(event.target.value as "REFUND" | "EXCHANGE")}
              >
                <option value="REFUND">Trả hàng và hoàn tiền</option>
                <option value="EXCHANGE">Đổi hàng</option>
              </select>
            </div>
            <div className="return-section">
              {/* D-198: an exchange never promises money. */}
              {chosenType === "EXCHANGE" ? (
                <>
                  <h3>Thông tin đổi hàng</h3>
                  <p>Shop gửi hàng thay thế cho phần đã chọn, không hoàn tiền.</p>
                </>
              ) : (
                <>
                  <h3>Thông tin hoàn tiền</h3>
                  <dl className="return-refund">
                    <div><dt>Số tiền hoàn dự kiến</dt><dd><strong>{!chosenLines.length ? "0₫" : refund === undefined ? "Shop xác nhận khi duyệt" : refund.toLocaleString("vi-VN") + "₫"}</strong></dd></div>
                    <div><dt>Hoàn tiền vào</dt><dd>Ví PBL6</dd></div>
                  </dl>
                  <p>{!wholeOrder ? "Trả một phần không hoàn phí giao." : chosenReason === "CHANGE_OF_MIND" ? "Đổi ý không hoàn phí giao." : "Đã gồm phí giao ban đầu."} Tiền hoàn sau khi Shop nhận và kiểm hàng.</p>
                </>
              )}
              <footer>
                <p>Chờ Shop duyệt rồi mới gửi trả hàng.</p>
                {pending && (
                  <button
                    type="button"
                    className="ui-button ui-button-secondary"
                    disabled={busy || query.isFetching}
                    onClick={async () => {
                      const res = await query.refetch();
                      if (res.data?.items?.length) {
                        setPending(undefined);
                        setReason("");
                      }
                    }}
                  >
                    Kiểm tra lại
                  </button>
                )}
                <button className="ui-button ui-button-primary" disabled={busy || (!pending && (!reason.trim() || !reasonCode || !chosenLines.length)) || (isExpired && !pending)}>
                  {busy ? "Đang gửi…" : pending ? "Gửi lại yêu cầu" : "Gửi yêu cầu"}
                </button>
              </footer>
            </div>
          </form>
          )
        )
      )}
      {error !== undefined && <ErrorView error={error} />}{" "}
      {pending && !busy && (
        <p>
          Chưa xác định được kết quả; gửi lại sẽ giữ nguyên nội dung yêu cầu.
        </p>
      )}
      {!query.data?.items.length && <Link to="/customer/returns">Xem danh sách đổi trả</Link>}
    </section>
  );
}
