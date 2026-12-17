import { canRequestOrderReturn, returnDeadlineMs } from "../../components/order-actions";
import { ReturnPolicyNotice } from "../../components/OrderPresentation";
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
          <div className="return-expired-box" style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: 16, margin: "14px 0" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: "15px", color: "#334155" }}>Đã hết hạn gửi yêu cầu đổi trả</h3>
            <p style={{ margin: 0, fontSize: "13px", color: "#475569" }}>
              Thời hạn yêu cầu đổi trả cho đơn hàng này đã kết thúc vào{" "}
              <strong>
                {new Date(deadlineMs!).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
              </strong>{" "}
              (giờ Việt Nam).
            </p>
            <details className="return-policy-details" style={{ marginTop: 12 }}>
              <summary>Chính sách đổi trả</summary>
              <ReturnPolicyNotice policy={order.return_policy_snapshot} />
            </details>
          </div>
        ) : (
          <form className="return-create-form customer-return-create" onSubmit={submit}>
            <p>Chờ cửa hàng duyệt rồi mới gửi trả hàng.</p>
            {hasPolicy && deliveredOrCompletedAt && (
              <p>Hạn gửi yêu cầu{" "}
                <strong>{new Date(deadlineMs!).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</strong>
                {" "}(giờ Việt Nam)
              </p>
            )}
            <details className="return-policy-details">
              <summary>Chính sách đổi trả</summary>
              <ReturnPolicyNotice policy={order.return_policy_snapshot} />
            </details>
            <label htmlFor={fieldId + "-type"}>Loại yêu cầu</label>
            <select
              id={fieldId + "-type"}
              disabled={busy || !!pending}
              value={pending ? pending.type : type}
              onChange={(event) =>
                setType(event.target.value as "REFUND" | "EXCHANGE")
              }
            >
              <option value="REFUND">Trả hàng và hoàn tiền</option>
              <option value="EXCHANGE">Đổi hàng</option>
            </select>
            <fieldset disabled={busy || !!pending} className="return-reason-codes">
              <legend>Lý do</legend>
              {(Object.keys(returnReasonLabels) as ReasonCode[]).map((code) => (
                <label key={code} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name={fieldId + "-reason-code"}
                    required
                    checked={(pending?.reason_code ?? reasonCode) === code}
                    onChange={() => setReasonCode(code)}
                  />
                  {returnReasonLabels[code]}
                </label>
              ))}
            </fieldset>
            <fieldset disabled={busy || !!pending} className="return-lines">
              <legend>{type === "EXCHANGE" ? "Sản phẩm cần đổi" : "Sản phẩm trả"}</legend>
              {(order.items ?? []).filter((item) => item.id).map((item) => {
                const key = String(item.id), max = Number(item.quantity ?? 1), value = quantities[key] ?? 0;
                return (
                  <label key={key} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={value > 0}
                      onChange={(event) => setQuantities((current) => ({ ...current, [key]: event.target.checked ? max : 0 }))}
                    />
                    <span className="flex-1">{itemTitle(item)}</span>
                    {max > 1 && value > 0 && (
                      <input
                        type="number"
                        min={1}
                        max={max}
                        value={value}
                        aria-label={(type === "EXCHANGE" ? "Số lượng đổi: " : "Số lượng trả: ") + itemTitle(item)}
                        className="w-16"
                        onChange={(event) => {
                          const next = Math.min(max, Math.max(1, Number.parseInt(event.target.value, 10) || 1));
                          setQuantities((current) => ({ ...current, [key]: next }));
                        }}
                      />
                    )}
                    <span className="text-xs text-slate-500">/ {max}</span>
                  </label>
                );
              })}
              {!chosenLines.length && <p role="alert">Chọn ít nhất một sản phẩm.</p>}
              {/* D-198: the hint follows the chosen request type; an exchange never promises money. */}
              {chosenLines.length > 0 && (type === "EXCHANGE" ? (
                <p className="text-xs text-slate-600">Đổi hàng: Shop gửi hàng thay thế cho phần đã chọn, không hoàn tiền.</p>
              ) : !wholeOrder ? (
                <p className="text-xs text-slate-600">Trả một phần: hoàn tiền phần hàng đã chọn, không hoàn phí giao.</p>
              ) : null)}
            </fieldset>
            <label htmlFor={fieldId + "-reason"}>Mô tả chi tiết</label>
            <textarea
              id={fieldId + "-reason"}
              required
              rows={3}
              maxLength={2000}
              disabled={busy || !!pending}
              value={pending ? pending.reason : reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <label htmlFor={fieldId + "-evidence"}>Ảnh hàng nhận được (tối đa {MAX_EVIDENCE})</label>
            <input
              id={fieldId + "-evidence"}
              type="file"
              accept="image/*"
              multiple
              disabled={busy || !!pending || evidence.length >= MAX_EVIDENCE}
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
            {evidenceError && <p role="alert">{evidenceError}</p>}
            {evidence.length > 0 && (
              <ul className="return-evidence-list">
                {evidence.map((photo, index) => (
                  <li key={index}>
                    <img src={photo.preview} alt={"Ảnh " + (index + 1)} />
                    <button type="button" disabled={busy || !!pending} onClick={() => setEvidence((current) => current.filter((_, i) => i !== index))}>Bỏ</button>
                  </li>
                ))}
              </ul>
            )}
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>
              <button disabled={busy || (!pending && (!reason.trim() || !reasonCode || !chosenLines.length)) || (isExpired && !pending)}>
                {busy
                  ? "Đang gửi…"
                  : pending
                    ? "Gửi lại yêu cầu"
                    : (() => {
                        const count = chosenLines.reduce((sum, line) => sum + line.quantity, 0);
                        return type === "EXCHANGE"
                          ? `Yêu cầu đổi ${count} sản phẩm`
                          : `Yêu cầu hoàn tiền ${count} sản phẩm`;
                      })()}
              </button>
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
            </div>
          </form>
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
