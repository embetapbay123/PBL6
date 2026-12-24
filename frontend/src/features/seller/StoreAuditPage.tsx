import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../api/auth-context";
import { ApiError } from "../../api/client";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";
import {
  auditFieldLabels as labels,
  storeAuditActions as actions,
  storeAuditTargets as targets,
  auditValueText as text,
} from "./store-audit-presentation";
import {
  Empty,
  ErrorView,
  Loading,
  Pagination,
} from "../../bootstrap/components";
import { AuditActor, useAuditActorLabels } from "../admin/AuditActors";
import { SellerPageHeader, SellerTabs } from "../../components/seller/SellerPage";
type Source = "catalog" | "commerce" | "identity";
const calendarDay = (value: string | null) => {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date(value))
      .map((part) => [part.type, part.value]),
  );
  return parts.year + "-" + parts.month + "-" + parts.day;
};
const shiftDay = (value: string, delta: number) => {
  const date = new Date(value + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
};
type Entry = OperationOutputs["listStoreCatalogAudit"]["items"][number];
function EntryActor({
  entry,
  labels,
  loading,
  error,
}: {
  entry: Entry;
  labels: Map<string, string>;
  loading: boolean;
  error: unknown;
}) {
  return entry.actor_kind === "UNKNOWN" ||
    (!entry.actor_user_id && entry.actor_kind !== "SYSTEM") ? (
    <span>Chưa có thông tin người thao tác trong lịch sử</span>
  ) : entry.actor_user_id && labels.get(entry.actor_user_id) ? (
    <span title={entry.actor_user_id}>{labels.get(entry.actor_user_id)}</span>
  ) : (
    <AuditActor
      id={entry.actor_user_id}
      labels={labels}
      loading={loading}
      error={error}
    />
  );
}
function EntryDestination({ entry }: { entry: Entry }) {
  if (entry.target_type === "Product")
    return (
      <p>
        <Link to={"/seller/products/" + entry.target_id + "/edit"}>
          Xem sản phẩm
        </Link>
      </p>
    );
  if (entry.target_type === "Order")
    return (
      <p>
        <Link to={"/seller/orders?q=" + encodeURIComponent(entry.target_id)}>
          Xem đơn hàng
        </Link>
      </p>
    );
  const variant = entry.after.variant_id ?? entry.before.variant_id;
  if (
    entry.target_type === "Inventory" &&
    typeof variant === "string" &&
    /^[0-9a-f-]{36}$/i.test(variant)
  )
    return (
      <p>
        <Link to={"/seller/inventory?variant_id=" + variant}>
          Xem phân loại trong kho
        </Link>
      </p>
    );
  return null;
}
function QuantityChange({entry}:{entry:Entry}) {
  const before=entry.before.quantity, after=entry.after.quantity;
  if(entry.target_type!=="Inventory" || typeof before!=="number" || typeof after!=="number") return null;
  const delta=after-before;
  return <strong> · {before} → {after} ({delta>0?"+":""}{delta})</strong>;
}

function Changes({entry}:{entry:Entry}) {
  const keys=Array.from(new Set([...Object.keys(entry.before),...Object.keys(entry.after)]));
  const technical=keys.filter(key=>key==="id" || key.endsWith("_id") || key==="version");
  const business=keys.filter(key=>!technical.includes(key));
  function values(fields:string[]) {
    return <table><thead><tr><th>Trường</th><th>Trước</th><th>Sau</th></tr></thead>
      <tbody>{fields.map(key=><tr key={key}>
        <th scope="row">{labels[key] ?? key}</th>
        <td>{key in entry.before ? text(entry.before[key],key) : "—"}</td>
        <td>{key in entry.after ? text(entry.after[key],key) : "—"}</td>
      </tr>)}</tbody></table>;
  }
  return <>
    {business.length ? values(business) : <p>Không có trường nghiệp vụ trong bản đọc này.</p>}
    <details><summary>Mã kỹ thuật</summary>{entry.target_type} · {entry.target_id} · Mã truy vết {entry.request_id}{entry.actor_user_id && <> · Tài khoản {entry.actor_user_id}</>}
      {!!technical.length && values(technical)}
    </details>
  </>;
}
export function StoreAuditPage() {
  const { session } = useAuth(),
    [params, setParams] = useSearchParams();
  const source: Source =
    params.get("source") === "commerce"
      ? "commerce"
      : params.get("source") === "identity"
        ? "identity"
        : "catalog";
  const raw = Number(params.get("page")),
    page = Number.isSafeInteger(raw) && raw >= 1 ? raw : 1;
  const allowed =
    session?.context?.store_membership?.role === "OWNER" &&
    session.context.store_membership.status === "ACTIVE" &&
    session.context.roles.includes("STORE_OWNER");
  const [action, setAction] = useState(params.get("action") ?? ""),
    [target, setTarget] = useState(params.get("target_type") ?? ""),
    [fromDate, setFromDate] = useState(calendarDay(params.get("from"))),
    [toDate, setToDate] = useState(() => {
      const day = calendarDay(params.get("to"));
      return day ? shiftDay(day, -1) : "";
    });
  useEffect(() => {
    setAction(params.get("action") ?? "");
    setTarget(params.get("target_type") ?? "");
    setFromDate(calendarDay(params.get("from")));
    const to = calendarDay(params.get("to"));
    setToDate(to ? shiftDay(to, -1) : "");
  }, [params.toString()]);
  const filters = {
    ...(params.get("action") ? { action: params.get("action")! } : {}),
    ...(params.get("target_type")
      ? { target_type: params.get("target_type")! }
      : {}),
    ...(params.get("actor_user_id")
      ? { actor_user_id: params.get("actor_user_id")! }
      : {}),
    ...(params.get("target_id") ? { target_id: params.get("target_id")! } : {}),
    ...(params.get("from") ? { from: params.get("from")! } : {}),
    ...(params.get("to") ? { to: params.get("to")! } : {}),
  };
  const query = useQuery({
    queryKey: ["store-audit", source, page, filters],
    staleTime: 0,
    enabled: !!allowed,
    queryFn: ({ signal }) => {
      const input = { query: { page, size: 20, ...filters } };
      return source === "catalog"
        ? callOperation("listStoreCatalogAudit", input, { signal })
        : source === "commerce"
          ? callOperation("listStoreCommerceAudit", input, { signal })
          : callOperation("listStoreIdentityAudit", input, { signal });
    },
  });
  const actors = useAuditActorLabels(
    "STORE",
    allowed ? (query.data?.items.map((row) => row.actor_user_id) ?? []) : [],
  );
  const patch = (key: string, value: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("page");
      value ? next.set(key, value) : next.delete(key);
      return next;
    });
  useEffect(() => {
    if (
      query.data &&
      !query.isFetching &&
      !query.error &&
      page > Math.max(1, Math.ceil(query.data.total / query.data.size))
    )
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set(
            "page",
            String(
              Math.max(1, Math.ceil(query.data!.total / query.data!.size)),
            ),
          );
          return next;
        },
        { replace: true },
      );
  }, [query.data, query.isFetching, query.error, page]);
  if (!allowed)
    return (
      <ErrorView
        error={
          new ApiError(
            403,
            "OWNER_REQUIRED",
            "Chỉ chủ Shop xem được nhật ký hoạt động.",
          )
        }
      />
    );
  return (
    <section>
      <SellerPageHeader
        title="Nhật ký hoạt động"
        description="Ai đã làm gì với sản phẩm, kho, đơn hàng và nhân viên của Shop."
      />
      <SellerTabs
        label="Khu vực nhật ký"
        value={source}
        onChange={(value) => patch("source", value)}
        items={[
          { value: "catalog", label: "Sản phẩm và kho" },
          { value: "commerce", label: "Đơn hàng và thanh toán" },
          { value: "identity", label: "Shop và nhân viên" },
        ]}
      />
      <form
        className="audit-filter-panel"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: '10px',
          alignItems: 'end',
          padding: '12px 14px',
          background: '#ffffff',
          borderRadius: '10px',
          border: '1px solid #e2e8f0',
          margin: '10px 0 14px',
        }}
        onSubmit={(e) => {
          e.preventDefault();
          setParams((current) => {
            const next = new URLSearchParams(current);
            next.delete("page");
            action.trim()
              ? next.set("action", action.trim())
              : next.delete("action");
            target.trim()
              ? next.set("target_type", target.trim())
              : next.delete("target_type");
            fromDate
              ? next.set("from", fromDate + "T00:00:00+07:00")
              : next.delete("from");
            toDate
              ? next.set("to", shiftDay(toDate, 1) + "T00:00:00+07:00")
              : next.delete("to");
            return next;
          });
        }}
      >
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '13px', fontWeight: 600, color: '#475569' }}>
          Hành động
          <select value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">Tất cả</option>
            {Object.entries(actions).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            {action && !actions[action] && <option value={action}>{action}</option>}
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '13px', fontWeight: 600, color: '#475569' }}>
          Đối tượng
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Tất cả</option>
            {Object.entries(targets).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            {target && !targets[target] && <option value={target}>{target}</option>}
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '13px', fontWeight: 600, color: '#475569' }}>
          Từ ngày
          <input
            type="date"
            max={toDate || undefined}
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            style={{ height: 38, borderRadius: 6, border: '1px solid #cbd5e1', padding: '0 10px', background: '#fff' }}
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '13px', fontWeight: 600, color: '#475569' }}>
          Đến hết ngày
          <input
            type="date"
            min={fromDate || undefined}
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            style={{ height: 38, borderRadius: 6, border: '1px solid #cbd5e1', padding: '0 10px', background: '#fff' }}
          />
        </label>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button style={{ height: 38, padding: '0 14px', borderRadius: 6, background: 'var(--ui-accent)', color: '#fff', border: 'none', fontWeight: 600, cursor: 'pointer' }}>Áp dụng</button>
          <button type="button" onClick={() => setParams({ source })} style={{ height: 38, padding: '0 12px', borderRadius: 6, background: '#fff', color: '#475569', border: '1px solid #cbd5e1', fontWeight: 500, cursor: 'pointer' }}>
            Xóa lọc
          </button>
        </div>
      </form>
      {filters.action && <button onClick={()=>patch("action","")}>{actions[filters.action] ?? filters.action} ×</button>}
      {params.get("actor_user_id") && (
        <p>
          Đang lọc người thao tác · {actors.labels.get(params.get("actor_user_id")!) || params.get("actor_user_id")}{" "}
          <button onClick={() => patch("actor_user_id", "")}>
            Bỏ lọc
          </button>
        </p>
      )}
      {query.isFetching && query.data && <Loading />}
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <ErrorView error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {!query.data?.items.length ? (
            !query.isFetching && (
              <Empty>Không có nhật ký phù hợp trong phạm vi này.</Empty>
            )
          ) : (
            <div
              className="market-table-scroll store-audit-table"
              role="region"
              aria-label="Bảng nhật ký Store, cuộn ngang để xem đủ cột"
              tabIndex={0}
            >
              <table>
                <caption>Thời gian theo giờ Việt Nam</caption>
                <thead>
                  <tr>
                    <th>Thời gian</th>
                    <th>Người thực hiện</th>
                    <th>Hành động / đối tượng</th>
                    <th>Thay đổi</th>
                  </tr>
                </thead>
                <tbody>
                  {query.data?.items.map((entry) => (
                    <tr key={entry.id}>
                      <td>
                        <time dateTime={entry.created_at} style={{ fontWeight: 600, color: '#0f172a' }}>
                          {new Date(entry.created_at).toLocaleString("vi-VN", {
                            timeZone: "Asia/Ho_Chi_Minh",
                          })}
                        </time>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <EntryActor
                            entry={entry}
                            labels={actors.labels}
                            loading={actors.isFetching}
                            error={actors.error}
                          />
                          {entry.actor_kind === "ACCOUNT" &&
                            entry.actor_user_id && entry.actor_user_id !== filters.actor_user_id && (
                              <button
                                type="button"
                                className="audit-sub-btn"
                                onClick={() =>
                                  patch("actor_user_id", entry.actor_user_id!)
                                }
                              >
                                Lọc theo người
                              </button>
                            )}
                        </div>
                      </td>
                      <td>
                        <div className="audit-subject">
                          <strong>{actions[entry.action] ?? entry.action}</strong>
                          <span>{entry.target_label || targets[entry.target_type] || entry.target_type}<QuantityChange entry={entry}/></span>
                          <EntryDestination entry={entry} />
                        </div>
                      </td>
                      <td>
                        <details
                          className="audit-change-details"
                          style={{ maxWidth: 360, overflowWrap: "anywhere", background: '#f8fafc', padding: '6px 10px', borderRadius: 6, border: '1px solid #e2e8f0' }}
                        >
                          <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#0369a1', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 6, padding: '4px 10px', display: 'inline-block' }}>Xem thay đổi</summary>
                          <Changes entry={entry} />
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!!query.data?.items.length && (
            <div
              className="store-audit-cards"
              role="list"
              aria-label="Các sự kiện nhật ký Store"
            >
              {query.data.items.map((entry) => (
                <article
                  className="store-audit-card"
                  role="listitem"
                  key={entry.id}
                >
                  <time dateTime={entry.created_at}>
                    {new Date(entry.created_at).toLocaleString("vi-VN", {
                      timeZone: "Asia/Ho_Chi_Minh",
                    })}
                  </time>
                  <h3>
                    {actions[entry.action] ?? entry.action} ·{" "}
                    {entry.target_label}<QuantityChange entry={entry}/>
                  </h3>
                  <p>
                    <EntryActor
                      entry={entry}
                      labels={actors.labels}
                      loading={actors.isFetching}
                      error={actors.error}
                    />
                  </p>
                  {entry.actor_kind === "ACCOUNT" && entry.actor_user_id && entry.actor_user_id !== filters.actor_user_id && (
                    <button
                      type="button"
                      className="audit-sub-btn"
                      onClick={() =>
                        patch("actor_user_id", entry.actor_user_id!)
                      }
                    >
                      Lọc theo người
                    </button>
                  )}
                  <EntryDestination entry={entry} />
                  <details>
                    <summary>Xem thay đổi</summary>
                    <Changes entry={entry} />
                  </details>
                </article>
              ))}
            </div>
          )}
          {query.data && (
            <Pagination
              page={page}
              size={query.data.size}
              total={query.data.total}
              onPage={(value) =>
                setParams((current) => {
                  const next = new URLSearchParams(current);
                  next.set("page", String(value));
                  return next;
                })
              }
            />
          )}
        </>
      )}
      {actors.error && (
        <ErrorView error={actors.error} onRetry={() => void actors.refetch()} />
      )}
    </section>
  );
}
