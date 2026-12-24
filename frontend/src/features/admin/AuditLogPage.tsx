import { AuditIdentityLookup } from "./AuditIdentityLookup";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../api/auth-context";
import { callOperation } from "../../api/operations";
import { ApiError } from "../../api/client";
import {
  Empty,
  ErrorView,
  Loading,
  Pagination,
} from "../../bootstrap/components";
import { AuditActor, useAuditActorLabels } from "./AuditActors";
import { useAdminParties } from "./AdminParties";
import {
  auditValueText,
  storeAuditActions,
  storeAuditTargets,
} from "../seller/store-audit-presentation";
import {
  SellerPageHeader,
  SellerRefreshButton,
  SellerTabs,
} from "../../components/seller/SellerPage";
import { ShieldAlert } from "lucide-react";
const actionLabels: Record<string, string> = {
  ...storeAuditActions,
  STORE_STATE_UPDATED: "Đổi trạng thái Shop",
  USER_STATE_UPDATED: "Đổi trạng thái tài khoản",
  ROLE_PERMISSIONS_UPDATED: "Đổi quyền vai trò",
  STORE_APPLICATION_SUBMITTED: "Nộp hồ sơ mở Shop",
  STORE_APPLICATION_REVIEWED: "Xét duyệt hồ sơ mở Shop",
  CATEGORY_CREATED: "Tạo danh mục",
  CATEGORY_UPDATED: "Sửa danh mục",
  PRODUCT_TYPE_CREATED: "Tạo loại sản phẩm",
  PRODUCT_TYPE_UPDATED: "Sửa loại sản phẩm",
  ATTRIBUTE_DEFINITION_CREATED: "Tạo thuộc tính",
  ATTRIBUTE_DEFINITION_UPDATED: "Sửa thuộc tính",
  PRODUCT_HIDDEN: "Ẩn sản phẩm",
  PRODUCT_RESTORED: "Bỏ ẩn sản phẩm",
  HIDE: "Ẩn nội dung",
  RESTORE: "Khôi phục hiển thị",
  CREATE_PLATFORM_VOUCHER: "Tạo voucher toàn sàn",
  UPDATE_PLATFORM_VOUCHER: "Sửa voucher toàn sàn",
  CONFIRM_CHECKOUT: "Xác nhận đặt đơn",
  DISPUTE: "Khách mở tranh chấp",
  RESOLVE: "Phán quyết tranh chấp",
  RETRY_REQUESTED: "Yêu cầu hoàn tiền lại",
  SAVE_PLATFORM_PICKUP: "Lưu kho lấy hàng",
  LOCK_USER: "Khóa tài khoản",
  LOCK_STORE: "Khóa Shop",
};
const targetLabels: Record<string, string> = {
  ...storeAuditTargets,
  User: "Tài khoản",
  Store: "Shop",
  Role: "Vai trò",
  StoreApplication: "Hồ sơ mở Shop",
  Category: "Danh mục",
  ProductType: "Loại sản phẩm",
  AttributeDefinition: "Thuộc tính",
  Review: "Đánh giá",
  PaymentAttempt: "Lần thanh toán",
  ShippingPickup: "Kho lấy hàng",
};
/** What each area can hold, so the filter offers only choices that can match. */
const areaTargets: Record<Source, string[]> = {
  catalog: ["Product", "Inventory", "Category", "ProductType", "AttributeDefinition", "Review"],
  commerce: ["Order", "Payment", "PaymentAttempt", "Refund", "ReturnRequest", "DeliveryReturn", "ShippingShipment", "ShippingPickup", "Voucher"],
  identity: ["User", "Store", "Role", "StoreApplication", "Storefront", "StaffInvitation", "StoreMembership"],
};
const areaActions: Record<Source, string[]> = {
  catalog: ["CREATE", "UPDATE", "ADJUST", "VARIANT_ADD", "IMAGE_ADD", "IMAGE_REMOVE", "IMAGE_REORDER", "PRODUCT_HIDDEN", "PRODUCT_RESTORED", "HIDE", "RESTORE", "CATEGORY_CREATED", "CATEGORY_UPDATED", "PRODUCT_TYPE_CREATED", "PRODUCT_TYPE_UPDATED", "ATTRIBUTE_DEFINITION_CREATED", "ATTRIBUTE_DEFINITION_UPDATED"],
  commerce: ["CREATE", "CONFIRM_CHECKOUT", "TRANSITION_ORDER", "CANCEL_ORDER", "INVENTORY_CONSUMED", "INVENTORY_RELEASED", "INVENTORY_RESTOCKED", "WALLET_PAYMENT_SUCCEEDED", "CALLBACK", "COD_COLLECT", "REQUEST", "WALLET_REFUND_SUCCEEDED", "COD_REFUND_MANUALLY_CONFIRMED", "RETRY_REQUESTED", "DISPUTE", "RESOLVE", "RETURN_AUTO_APPROVED", "DELIVERY_RETURN_CLOSED", "BOOK_SHIPMENT", "SAVE_PLATFORM_PICKUP", "CREATE_STORE_VOUCHER", "UPDATE_STORE_VOUCHER", "CREATE_PLATFORM_VOUCHER", "UPDATE_PLATFORM_VOUCHER"],
  identity: ["USER_STATE_UPDATED", "STORE_STATE_UPDATED", "ROLE_PERMISSIONS_UPDATED", "STORE_APPLICATION_SUBMITTED", "STORE_APPLICATION_REVIEWED", "STAFF_INVITATION_CREATED", "STAFF_INVITATION_ACCEPTED", "STAFF_INVITATION_REVOKED", "STAFF_INVITATION_EXPIRED", "STAFF_INVITATION_DELIVERY_FAILED", "STAFF_MEMBERSHIP_UPDATED", "STOREFRONT_DRAFT_SAVED", "STOREFRONT_PUBLISHED"],
};
/** Admin lists that can open the exact record of an event. */
const targetPages: Record<string, string> = {
  Product: "/admin?tab=catalog&section=products&q=",
  Order: "/admin?tab=orders&q=",
  Store: "/admin?tab=stores&q=",
  User: "/admin?tab=users&q=",
  StoreApplication: "/admin/store-applications?q=",
};
const sensitiveAction = (action: string) =>
  /LOCK|PERMISSION|ROLE|STAFF_MEMBERSHIP_UPDATED/.test(action);

type Source = "catalog" | "commerce" | "identity";
const fields = [
  "action",
  "target_type",
  "actor_user_id",
  "target_id",
  "store_id",
  "from",
  "to",
] as const;
type Field = (typeof fields)[number];
const uuid =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
function localInput(value: string) {
  const time = Date.parse(value);
  return Number.isFinite(time)
    ? new Date(time + 7 * 3600000).toISOString().slice(0, 19)
    : "";
}
function draftFrom(params: URLSearchParams) {
  return Object.fromEntries(
    fields.map((key) => {
      const v = params.get(key) ?? "";
      return [key, (key === "from" || key === "to") && v ? localInput(v) : v];
    }),
  ) as Record<Field, string>;
}
export function AuditLogPage() {
  const { session } = useAuth(),
    [params, setParams] = useSearchParams(),
    requested = params.get("source"),
    source: Source =
      requested === "commerce" || requested === "identity"
        ? requested
        : "catalog";
  const number = Number(params.get("page")),
    page = Number.isSafeInteger(number) && number > 0 ? number : 1;
  const [draft, setDraft] = useState(() => draftFrom(params)),
    [validation, setValidation] = useState("");
  const appliedFilters = fields
    .map((key) => params.get(key) ?? "")
    .join("\u0000");
  useEffect(() => {
    setDraft(draftFrom(params));
    setValidation("");
  }, [source,appliedFilters]);
  const filters = Object.fromEntries(
    fields.flatMap((key) => (params.get(key) ? [[key, params.get(key)!]] : [])),
  );
  const short = source==="commerce" && /^#?[0-9a-f]{8}$/i.test(draft.target_id.trim())
    ? draft.target_id.trim().replace(/^#/,"").toLowerCase() : "";
  const [lookupPage,setLookupPage] = useState(1);
  const allowed =
    !!session?.context?.roles.includes("ADMIN") &&
    !!session.context.role_permissions?.includes("platform.admin");
  const matches = useQuery({
    queryKey:["audit-order-lookup",short,lookupPage],
    enabled:allowed && !!short,
    queryFn:({signal})=>callOperation("listAllOrders",{query:{q:short,page:lookupPage,size:20}},{signal})
  });
  const query = useQuery({
    queryKey: ["admin-audit", source, page, filters],
    enabled: allowed,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => {
      const input = { query: { page, size: 20, ...filters } };
      return source === "catalog"
        ? callOperation("listCatalogAudit", input, { signal })
        : source === "commerce"
          ? callOperation("listCommerceAudit", input, { signal })
          : callOperation("listIdentityAudit", input, { signal });
    },
  });
  const actors = useAuditActorLabels(
    "ADMIN",
    allowed && !query.error
      ? (query.data?.items.map((row) => row.actor_user_id) ?? [])
      : [],
  );
  const parties = useAdminParties(
    query.data?.items.map((row) => row.store_id) ?? [],
    [],
    allowed && !query.error,
  );
  const change = (key: Field, value: string) =>
    setDraft((current) => ({ ...current, [key]: value }));
  function apply(event: FormEvent) {
    event.preventDefault();
    const next = new URLSearchParams(params);
    next.delete("page");
    if(short){setValidation("Chọn đơn theo mã đầy đủ trong kết quả tra cứu.");return;}
    const values = { ...draft };
    try {
      for (const key of ["from", "to"] as const)
        if (values[key])
          values[key] = new Date(values[key] + "+07:00").toISOString();
      if (
        values.from &&
        values.to &&
        Date.parse(values.from) >= Date.parse(values.to)
      )
        throw Error("Thời điểm kết thúc phải sau bắt đầu.");
    } catch (error) {
      setValidation(
        error instanceof Error
          ? error.message
          : "Khoảng thời gian chưa hợp lệ.",
      );
      return;
    }
    for (const key of fields) {
      next.delete(key);
      if (values[key].trim()) next.set(key, values[key].trim());
    }
    setValidation("");
    if (next.toString() === params.toString()) void query.refetch();
    else setParams(next);
  }
  const refresh = () => {
    void query.refetch();
    if (actors.accounts.size) void actors.refetch();
  };
  if (!allowed)
    return (
      <ErrorView
        error={
          new ApiError(
            403,
            "FORBIDDEN",
            "Bạn chưa có quyền đọc nhật ký quản trị.",
          )
        }
      />
    );
  const status = (value: string) => auditValueText(value, "status").replace(/ \([A-Z_]+\)$/, "");
  const options = (codes: string[], labels: Record<string, string>, value: string) => (
    <>
      <option value="">Tất cả</option>
      {codes.map((code) => <option key={code} value={code}>{labels[code]}</option>)}
      {value && !codes.includes(value) && <option value={value}>{labels[value] ?? value}</option>}
    </>
  );
  const changed = fields.some((key) => draft[key] !== draftFrom(params)[key]);
  return (
    <section>
      <SellerPageHeader
        title="Nhật ký"
        description="Ai đã làm gì trên sàn. Thời gian theo giờ Việt Nam."
        actions={<SellerRefreshButton busy={query.isFetching} onClick={refresh} />}
      />
      <div className="seller-panel admin-panel">
        <SellerTabs
          label="Khu vực nhật ký"
          value={source}
          onChange={(value) => {
            setValidation("");
            setParams((current) => {
              const next = new URLSearchParams(current);
              for (const field of fields) next.delete(field);
              next.delete("page");
              next.set("source", value);
              return next;
            });
          }}
          items={[
            { value: "catalog", label: "Sản phẩm và kho" },
            { value: "commerce", label: "Đơn hàng và thanh toán" },
            { value: "identity", label: "Tài khoản và Shop" },
          ]}
        />
        <form
          className="admin-filters admin-audit-filters"
          onSubmit={apply}
          onInvalidCapture={(event) => {
            const details = (event.target as HTMLElement).closest("details");
            if (details) details.open = true;
          }}
        >
          <label>
            Hành động
            <select value={draft.action} onChange={(e) => change("action", e.target.value)}>
              {options(areaActions[source], actionLabels, draft.action)}
            </select>
          </label>
          <label>
            Đối tượng
            <select value={draft.target_type} onChange={(e) => change("target_type", e.target.value)}>
              {options(areaTargets[source], targetLabels, draft.target_type)}
            </select>
          </label>
          <label>
            Từ thời điểm
            <input
              type="datetime-local"
              step={1}
              value={draft.from}
              onChange={(e) => change("from", e.target.value)}
            />
          </label>
          <label>
            Đến trước thời điểm
            <input
              type="datetime-local"
              step={1}
              value={draft.to}
              onChange={(e) => change("to", e.target.value)}
            />
          </label>
          <div className="admin-filter-actions">
            <button className="ui-button ui-button-primary">Áp dụng</button>
            <button
              type="button"
              className="ui-button ui-button-secondary"
              onClick={() => {
                setDraft(draftFrom(new URLSearchParams()));
                setValidation("");
                setParams((current) => {
                  const next = new URLSearchParams(current);
                  for (const field of fields) next.delete(field);
                  next.delete("page");
                  next.set("source", source);
                  return next;
                });
              }}
            >
              Đặt lại
            </button>
          </div>
          <details
            className="audit-advanced"
            open={
              draft.actor_user_id || draft.target_id || draft.store_id
                ? true
                : undefined
            }
          >
            <summary>Lọc theo người thực hiện, Shop hoặc mã</summary>
            <div className="market-form-grid">
              <AuditIdentityLookup
                kind="user"
                onPick={(id) => change("actor_user_id", id)}
              />
              <AuditIdentityLookup
                kind="store" selected={draft.store_id}
                onPick={(id) => change("store_id", id)}
              />
              <label>
                Mã người thực hiện
                <input
                  pattern={uuid}
                  maxLength={36}
                  value={draft.actor_user_id}
                  onChange={(e) => change("actor_user_id", e.target.value)}
                />
              </label>
              <label>
                Mã Shop
                <input
                  pattern={uuid}
                  maxLength={36}
                  value={draft.store_id}
                  onChange={(e) => change("store_id", e.target.value)}
                />
              </label>
              <label>
                Mã đối tượng
                <input
                  pattern={source==="commerce" ? "(?:"+uuid+"|#?[0-9a-fA-F]{8})" : uuid}
                  maxLength={37}
                  value={draft.target_id}
                  onChange={e=>{setLookupPage(1);change("target_id",e.target.value.trim().replace(/^#(?=[a-f0-9-]{36}$)/i,""));}}
                />
              </label>
            </div>
            {source==="commerce" && <p>Với đơn hàng, nhập 8 ký tự cuối của mã rồi chọn đơn cần tra.</p>}
            {!!short && (matches.error ? <ErrorView error={matches.error} onRetry={()=>void matches.refetch()} /> :
              !matches.data ? <Loading/> : <>
                {!matches.data.total && <p>Không tìm thấy đơn khớp mã.</p>}
                {matches.data.items.map(order=><button type="button" className="ui-button ui-button-secondary" key={order.id} onClick={()=>{
                  setDraft(current=>({...current,target_id:order.id,target_type:"Order"}));setValidation("");
                }}>Đơn {order.id} · Shop #{order.store_id.slice(-8)} · {order.amounts.payable_vnd.toLocaleString("vi-VN")}₫</button>)}
                {matches.data.total>matches.data.size && <Pagination page={lookupPage} size={matches.data.size} total={matches.data.total} onPage={setLookupPage}/>}
              </>)}
          </details>
          {validation && <p role="alert">{validation}</p>}
          {changed && !validation && <p className="admin-muted" role="status">Bộ lọc vừa đổi chưa được áp dụng.</p>}
        </form>
        {query.isPending && <Loading />}
        {query.error && <ErrorView error={query.error} onRetry={refresh} />}
        {query.data && !query.error && (
          <>
            {!query.data.items.length ? (
              <Empty>Không có nhật ký phù hợp.</Empty>
            ) : (
              <>
              <h2 className="admin-count">{query.data.total.toLocaleString("vi-VN")} sự kiện</h2>
              <div
                className="market-table-scroll"
                role="region"
                aria-label="Bảng nhật ký, có thể cuộn ngang"
                tabIndex={0}
              >
                <table className="admin-audit-events">
                  <thead>
                    <tr>
                      <th scope="col">Thời gian</th>
                      <th scope="col">Người thực hiện</th>
                      <th scope="col">Hành động</th>
                      <th scope="col">Đối tượng</th>
                      <th scope="col">Shop</th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.items.map((entry) => {
                      const target = targetLabels[entry.target_type] ?? entry.target_type;
                      const page = targetPages[entry.target_type];
                      const store = entry.store_id ? parties.stores.get(entry.store_id) : undefined;
                      return (
                        <tr key={entry.id}>
                          <td>
                            <time dateTime={entry.created_at}>
                              {new Date(entry.created_at).toLocaleString("vi-VN", {
                                timeZone: "Asia/Ho_Chi_Minh",
                              })}
                            </time>
                          </td>
                          <td>
                            <AuditActor
                              compact
                              id={entry.actor_user_id}
                              labels={actors.labels}
                              accounts={actors.accounts}
                              admin
                              loading={actors.isFetching}
                              error={actors.error}
                            />
                          </td>
                          <td>
                            <span className="audit-action-label">
                              {sensitiveAction(entry.action) && (
                                <ShieldAlert
                                  size={16}
                                  aria-label="Thao tác liên quan quyền hoặc khóa"
                                />
                              )}
                              {entry.previous_status && entry.next_status && entry.previous_status!==entry.next_status && ["ACTIVE","LOCKED"].includes(entry.next_status)
                                ? (entry.next_status==="LOCKED"?"Khóa ":"Mở khóa ")+(entry.target_type==="Store"?"Shop":"tài khoản")
                                : actionLabels[entry.action] ?? entry.action}
                            </span>
                            {entry.previous_status && entry.next_status && <p>{status(entry.previous_status)} → {status(entry.next_status)}</p>}
                            {entry.decision_reason && <p>Lý do: {entry.decision_reason}</p>}
                          </td>
                          <td>
                            {page
                              ? <Link to={page + encodeURIComponent(entry.target_id)}>{target} #{entry.target_id.slice(-8).toUpperCase()}</Link>
                              : <>{target} #{entry.target_id.slice(-8).toUpperCase()}</>}
                            <details className="technical-id">
                              <summary>Mã kỹ thuật</summary>
                              <small>{entry.target_type} · {entry.target_id}</small>
                              <small>Sự kiện: {entry.action}</small>
                              <small>Mã truy vết: {entry.request_id}</small>
                              {entry.actor_user_id && <small>Người thực hiện: {entry.actor_user_id}</small>}
                              {entry.store_id && <small>Shop: {entry.store_id}</small>}
                            </details>
                          </td>
                          <td>
                            {entry.store_id ? (
                              <Link to={"/admin?tab=stores&q=" + encodeURIComponent(entry.store_id)}>
                                {store?.name ?? "Shop #" + entry.store_id.slice(-8).toUpperCase()}
                              </Link>
                            ) : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}
            <Pagination
              page={page}
              size={query.data.size}
              total={query.data.total}
              showTotal={false}
              onPage={(value) =>
                setParams((current) => {
                  const next = new URLSearchParams(current);
                  next.set("page", String(value));
                  return next;
                })
              }
            />
          </>
        )}
        {actors.error && (
          <ErrorView error={actors.error} onRetry={() => void actors.refetch()} />
        )}
      </div>
    </section>
  );
}
