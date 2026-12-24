import { isOpenDispute } from "./dispute";
import { OrderListIdentity } from "../../components/OrderListTools";
import {Link,useLocation,useNavigate,useSearchParams,useParams} from "react-router-dom";
import { AfterSaleList } from "./AfterSaleList";
import { ReturnActions } from "./ReturnActions";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../api/auth-context";
import { ApiError } from "../../api/client";
import { callOperation } from "../../api/operations";
import {
  Empty,
  ErrorView,
  Loading,
  Pagination,
} from "../../bootstrap/components";
import { canInspectReturn, customerReturnUrl, ReturnRequestView, requestLabel, refundAmount, confirmedRefund, type ReturnRequest } from "./ReturnRequestView";
import { useAdminParties } from "../admin/AdminParties";
import { AdminReturnContext } from "./AdminReturnContext";
import { CustomerOrderCard } from "../customer/CustomerOrderCard";
import { useProductBatch } from "../customer/useProductBatch";
import type {OperationInputs, OperationOutputs} from '../../api/operations.generated';
import { SellerPageHeader, SellerRefreshButton, AdminReturnNav, SellerTabs } from "../../components/seller/SellerPage";
import { useCurrentOrderImages } from "../../components/useCurrentOrderImages";
import { ProductImage } from "../../components/ProductImage";
import { variantLabel } from "../../components/variant-identity";
import { shipmentStatusLabel } from "../shipping/ShippingPanel";
const returnStatusTabs = [["", "Tất cả"], ["REQUESTED", "Chờ duyệt"], ["APPROVED", "Đã duyệt"], ["RECEIVED", "Đã nhận hàng"], ["EXCHANGE_SENT", "Hàng đổi đã gửi"], ["COMPLETED", "Hoàn tất"], ["REJECTED", "Đã từ chối"]] as const;
type Scope = "CUSTOMER" | "STORE" | "ADMIN";
type ReturnListView = { search: string; keyboard: boolean };

function CustomerReturnCards({ requests }: { requests: ReturnRequest[] }) {
  const { search } = useLocation();
  const products = useProductBatch(requests.flatMap(request => request.items ?? []).map(item => item.product_id));
  const images = new Map<string, string>();
  if (!products.error) for (const product of products.data ?? []) {
    const image = product.images?.[0]?.image_url;
    if (product.id && image) images.set(product.id, image);
  }
  return (
    <>
      {requests.map(request => {
        const orderNumber = request.order_id.slice(-8).toUpperCase();
        const exchange = request.type === "EXCHANGE";
        return (
          <CustomerOrderCard
            key={request.id}
            heading={<><strong>{exchange ? "Đổi hàng" : "Trả hàng"}</strong><span>Đơn #{orderNumber}</span></>}
            status={requestLabel(request)}
            statusCode={request.status}
            amount={refundAmount(request)}
            amountLabel={exchange ? "Giá trị yêu cầu" : request.refund_status==='SUCCEEDED'?'Đã hoàn':request.fee_payer?'Dự kiến hoàn':"Số tiền yêu cầu hoàn"}
            note={<>
              <p>Ngày gửi <time dateTime={request.created_at}>
                {new Date(request.created_at).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
              </time></p>
              {request.refund_status==='SUCCEEDED'&&<p>{confirmedRefund(request)}</p>}
              {refundAmount(request)<request.amount_vnd&&<details><summary>Cách tính tiền hoàn</summary>{request.amount_vnd.toLocaleString('vi-VN')}₫ trừ {(request.amount_vnd-refundAmount(request)).toLocaleString('vi-VN')}₫ {request.amount_vnd-refundAmount(request)===request.shipping_vnd?'phí giao hàng':''}</details>}
              {!isOpenDispute(request)&&exchange&&request.conversion_status === "PROPOSED" && <p className="order-microcopy-refund">Chờ bạn phản hồi</p>}
            </>}
            actions={<Link className="ui-button ui-button-secondary" to={customerReturnUrl(request)}
              state={{ customerReturnsSearch: search }} aria-label={`Xem chi tiết đơn ${orderNumber}`}>
              Xem chi tiết
            </Link>}
          >
            {!!request.items?.length && <OrderListIdentity compact showPrice showCreated={false} currentImages={images}
              order={{ items: request.items.map(item => ({ ...item, id: item.order_item_id })) }} />}
          </CustomerOrderCard>
        );
      })}
    </>
  );
}

export function ReturnsPage({ scope }: { scope: Scope }) {
  const { session } = useAuth(),
    cache = useQueryClient(),
    [ruling, setRuling] = useState<ReturnRequest>();
  const member = session?.context?.store_membership;
  const allowed =
    scope === "CUSTOMER"
      ? !!session?.context?.roles.includes("CUSTOMER")
      : scope === "ADMIN"
        ? !!session?.context?.role_permissions?.includes("platform.admin")
        : !!member &&
          (member.role === "OWNER" ||
            !!member.permissions?.includes("order.store.read_status_cancel"));
  const [polling, setPolling] = useState(scope !== "ADMIN");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [params,setParams]=useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const backLink = useRef<HTMLAnchorElement>(null);
  const origin = location.state?.returnList as ReturnListView | undefined;
  const urlPage = Number(params.get("page"));
  const page = Number.isSafeInteger(urlPage) && urlPage > 0 ? urlPage : 1;
  function setPage(nextPage: number) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (nextPage > 1) next.set("page", String(nextPage));
      else next.delete("page");
      return next;
    });
  }
  const { id: routeReturnId } = useParams();
  const returnIdFromUrl = routeReturnId ?? params.get("return_id");
  const customerOrderId = scope === "CUSTOMER" ? (params.get("order_id") ?? null) : null;
  const storeReturnId = scope === "STORE" ? returnIdFromUrl : null;
  const storeOrderId = storeReturnId ? params.get("order_id") : null;
  const adminSearch = scope === "ADMIN" ? (params.get("q") ?? "").trim().toLowerCase() : "";
  const adminOrderId = scope === "ADMIN" ? params.get("order_id") : null;
  // D-88: Admin queue of open disputes.
  const disputeFilter = scope === "ADMIN" && params.get("dispute") === "1";
  const statuses=['REQUESTED','APPROVED','REJECTED','RECEIVED','EXCHANGE_SENT','COMPLETED'] as const;
  const statusFilter:NonNullable<OperationInputs['listStoreReturnRequests']['query']['status']>|''=scope==='ADMIN'?statuses.find(status=>status===params.get('status'))??'':'';
  useEffect(() => {
    if (!polling) return;
    const timer = setTimeout(() => setPolling(false), 60000);
    return () => clearTimeout(timer);
  }, [polling]);
  const query = useQuery<OperationOutputs["listOwnReturnRequests"]>({
    refetchInterval: (q) =>
      scope !== "ADMIN" &&
      polling &&
      q.state.data?.items.some(
        (row) =>
          row.status === "RECEIVED" ||
          (row.status === "APPROVED" && row.conversion_status === "PROPOSED"),
      )
        ? 3000
        : false,
    queryKey: storeReturnId
      ? ["return-requests", "STORE", "detail", member?.store_id, storeReturnId, storeOrderId]
      : ["return-requests", scope, customerOrderId ? 1 : page, statusFilter, customerOrderId, adminSearch, adminOrderId, disputeFilter],
    enabled: allowed && (scope !== "STORE" || !!storeReturnId),
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      if (storeReturnId) {
        for (let lookupPage = 1; ; lookupPage++) {
          const result = await callOperation("listStoreReturnRequests", {
            query: { page: lookupPage, size: 20, ...(storeOrderId ? { order_id: storeOrderId } : {}) },
          }, { signal });
          const request = result.items.find((row) => row.id === storeReturnId);
          if (request || !result.items.length || lookupPage * result.size >= result.total) {
            return { ...result, items: request ? [request] : [] };
          }
        }
      }
      if (scope === "CUSTOMER")
        return callOperation("listOwnReturnRequests", {
          query: customerOrderId ? { order_id: customerOrderId, page: 1, size: 20 } : { page, size: 20 },
        }, { signal });
      if (scope === "ADMIN") {
        if (statusFilter || adminSearch || adminOrderId || disputeFilter) {
          let allItems: OperationOutputs["listAdminReturnRequests"]["items"] = [];
          for (let lookupPage = 1; ; lookupPage++) {
            const result = await callOperation("listAdminReturnRequests", { query: { page: lookupPage, size: 50, ...(adminOrderId ? { order_id: adminOrderId } : {}) } }, { signal });
            allItems.push(...result.items);
            if (lookupPage * result.size >= result.total || result.items.length === 0) break;
          }

          // D-182: a failed name lookup must not look like "no matching request".
          let lookupFailed = false;
          let storeNameById = new Map<string, string>();
          let userTextById = new Map<string, string>();
          if (adminSearch) {
            const uniqueStoreIds = [...new Set(allItems.map((r) => r.admin_context?.store_id).filter((id): id is string => !!id))];
            const uniqueUserIds = [...new Set(allItems.map((r) => r.admin_context?.customer_user_id).filter((id): id is string => !!id))];

            const storePromises: Promise<any>[] = [];
            for (let i = 0; i < uniqueStoreIds.length; i += 100) {
              const chunk = uniqueStoreIds.slice(i, i + 100);
              storePromises.push(
                callOperation("listStores", { query: { page: 1, size: 100, ids: chunk.join(",") } }, { signal }).catch(() => { lookupFailed = true; return { items: [] }; })
              );
            }
            const userPromises: Promise<any>[] = [];
            for (let i = 0; i < uniqueUserIds.length; i += 100) {
              const chunk = uniqueUserIds.slice(i, i + 100);
              userPromises.push(
                callOperation("listUsers", { query: { page: 1, size: 100, ids: chunk.join(",") } }, { signal }).catch(() => { lookupFailed = true; return { items: [] }; })
              );
            }

            const [storeResults, userResults] = await Promise.all([
              Promise.all(storePromises),
              Promise.all(userPromises),
            ]);

            for (const res of storeResults) {
              for (const s of (res?.items ?? [])) {
                if (s.id && s.name) storeNameById.set(s.id, s.name);
              }
            }
            for (const res of userResults) {
              for (const u of (res?.items ?? [])) {
                if (u.id) {
                  const text = [u.email, u.display_name].filter(Boolean).join(" ");
                  userTextById.set(u.id, text);
                }
              }
            }
          }

          const normalize = (str: string) =>
            str.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

          const queryClean = adminSearch.toLowerCase().trim();
          const queryWithoutHash = queryClean.replace(/^#/, "").trim();
          const queryNorm = normalize(queryClean);
          const queryNormWithoutHash = normalize(queryWithoutHash);

          const filtered = allItems.filter((r) => {
            if (adminOrderId && r.order_id !== adminOrderId) return false;
            if (statusFilter && r.status !== statusFilter) return false;
            if (disputeFilter && !isOpenDispute(r)) return false;
            if (adminSearch) {
              const rId = r.id.toLowerCase();
              const rIdShort = r.id.slice(0, 8).toLowerCase();
              const rIdEnd = r.id.slice(-8).toLowerCase();
              const orderId = r.order_id.toLowerCase();
              const orderIdShort = r.order_id.slice(-8).toLowerCase();

              const matchesId =
                rId.includes(queryWithoutHash) ||
                ("#" + rId).includes(queryClean) ||
                rIdShort.includes(queryWithoutHash) ||
                ("#" + rIdShort).includes(queryClean) ||
                rIdEnd.includes(queryWithoutHash) ||
                ("#" + rIdEnd).includes(queryClean);

              const matchesOrder =
                orderId.includes(queryWithoutHash) ||
                ("#" + orderId).includes(queryClean) ||
                orderIdShort.includes(queryWithoutHash) ||
                ("#" + orderIdShort).includes(queryClean);

              const storeId = (r.admin_context?.store_id ?? "").toLowerCase();
              const storeName = storeNameById.get(r.admin_context?.store_id ?? "") ?? "";
              const matchesStore =
                (storeId && (storeId.includes(queryWithoutHash) || storeId.includes(queryClean))) ||
                (storeName && (
                  storeName.toLowerCase().includes(queryClean) ||
                  storeName.toLowerCase().includes(queryWithoutHash) ||
                  normalize(storeName).includes(queryNorm) ||
                  normalize(storeName).includes(queryNormWithoutHash)
                ));

              const customerId = (r.admin_context?.customer_user_id ?? "").toLowerCase();
              const userText = userTextById.get(r.admin_context?.customer_user_id ?? "") ?? "";
              const matchesCustomer =
                (customerId && (customerId.includes(queryWithoutHash) || customerId.includes(queryClean))) ||
                (userText && (
                  userText.toLowerCase().includes(queryClean) ||
                  userText.toLowerCase().includes(queryWithoutHash) ||
                  normalize(userText).includes(queryNorm) ||
                  normalize(userText).includes(queryNormWithoutHash)
                ));

              if (!matchesId && !matchesOrder && !matchesStore && !matchesCustomer) return false;
            }
            return true;
          });
          const pageSize = 20;
          const startIndex = (page - 1) * pageSize;
          return {
            items: filtered.slice(startIndex, startIndex + pageSize),
            total: filtered.length,
            page,
            size: pageSize,
            lookup_incomplete: lookupFailed,
          };
        }
        return callOperation("listAdminReturnRequests", { query: { page, size: 20 } }, { signal });
      }
      return { items: [], total: 0, page: 1, size: 20 };
    },
  });
  const returnImages = useCurrentOrderImages(scope === "ADMIN" ? query.data?.items.flatMap((r) => r.items ?? []) ?? [] : []);
  useLayoutEffect(() => {
    if (scope !== "STORE" || !storeReturnId || !origin) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    if (origin.keyboard) backLink.current?.focus({ preventScroll: true });
  }, [scope, storeReturnId, origin]);
  const parties = useAdminParties(
    query.data?.items.map((r) => r.admin_context?.store_id) ?? [],
    query.data?.items.map((r) => r.admin_context?.customer_user_id) ?? [],
    scope === "ADMIN" && allowed && !query.error,
  );
  if (!allowed)
    return (
      <ErrorView
        error={
          new ApiError(403, "FORBIDDEN", "Bạn chưa có quyền xử lý đổi trả.")
        }
      />
    );
  if (scope === "STORE" && returnIdFromUrl) {
    const activeRequest = query.error ? undefined : query.data?.items.find((r) => r.id === returnIdFromUrl);
    return (
      <section className="seller-return-detail-page">
        <header className="seller-page-header">
          <Link
            ref={backLink}
            className="seller-page-back"
            to={{ pathname: "/seller/returns", search: origin?.search ?? "" }}
            onClick={(event) => {
              if (!origin || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              navigate(-1);
            }}
          >
            ← Danh sách trả hàng / hoàn tiền
          </Link>
          <div className="seller-page-title-row">
            <div className="seller-page-title">
              <h1>
                {activeRequest ? `${activeRequest.type === "EXCHANGE" ? "Đổi hàng" : "Hoàn tiền"} #${activeRequest.id.slice(-8).toUpperCase()}` : "Yêu cầu trả hàng"}
              </h1>
              {activeRequest && (
                <p>
                  Đơn{" "}
                  <Link to={`/seller/orders/${activeRequest.order_id}`}>#{activeRequest.order_id.slice(-8).toUpperCase()}</Link>
                  {" · "}Gửi lúc {new Date(activeRequest.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" })}
                </p>
              )}
            </div>
            <div className="seller-page-actions">
              <SellerRefreshButton onClick={() => void query.refetch()} busy={query.isFetching} />
            </div>
          </div>
        </header>

        {query.isLoading && <Loading />}
        {query.error && <ErrorView error={query.error} onRetry={() => void query.refetch()} />}
        {activeRequest ? (
          <div
            id="seller-return-detail-card"
            className="seller-return-detail-section seller-panel"
          >
            <ReturnRequestView
              key={activeRequest.id}
              request={activeRequest}
              scope={scope}
              detail
              showOrderLink={false}
            >
              <ReturnActions
                key={activeRequest.id}
                request={activeRequest}
                scope={scope}
                refresh={async () => {
                  await cache.invalidateQueries(
                    { queryKey: ["return-requests"] },
                    { throwOnError: true },
                  );
                }}
              />
            </ReturnRequestView>
          </div>
        ) : (
          query.isSuccess && <Empty>Không tìm thấy thông tin yêu cầu đổi trả này.</Empty>
        )}
        {!polling && (
          <p>Đã dừng tự làm mới sau 60 giây. Bấm Làm mới để kiểm tra.</p>
        )}
      </section>
    );
  }

  if (scope === "STORE") return <AfterSaleList group="returns" />;

  const rulingNotice = scope==='ADMIN'&&ruling&&<p className="ui-alert" role="status">
    Đã lưu phán quyết #{ruling.id.slice(-8).toUpperCase()} · {requestLabel(ruling)}.
    {ruling.status==='REJECTED'?' Không hoàn tiền.':ruling.status==='APPROVED'?' Chờ nhận và kiểm hàng.':ruling.type==='EXCHANGE'?' Tiếp tục xử lý đổi hàng.':' Chờ xử lý hoàn tiền.'}
    {' '}<Link to={'/admin?tab=returns&order_id='+ruling.order_id+'&return_id='+ruling.id}>Xem hồ sơ</Link>
  </p>;
  const partyError = scope === "ADMIN" && parties.error && (
    <ErrorView error={parties.error} onRetry={() => void parties.refetch()} />
  );
  // An order with a single request opens it straight away; otherwise the request comes from the list.
  const adminReturnId = scope === "ADMIN" ? returnIdFromUrl ?? (adminOrderId && query.data?.items.length === 1 ? query.data.items[0].id : null) : null;
  if (adminReturnId) {
    const request = query.error ? undefined : query.data?.items.find((row) => row.id === adminReturnId);
    const context = request?.admin_context;
    const known = !!context && parties.stores.has(context.store_id) && parties.users.has(context.customer_user_id) && !parties.isFetching;
    const list = new URLSearchParams(params);
    list.delete("return_id");
    if (!returnIdFromUrl || (query.data?.items.length ?? 0) < 2) list.delete("order_id");
    return (
      <section className="seller-return-detail-page">
        <header className="seller-page-header">
          <Link className="seller-page-back" to={{ pathname: "/admin", search: "?" + list }}>
            ← Danh sách trả hàng / hoàn tiền
          </Link>
          <div className="seller-page-title-row">
            <div className="seller-page-title">
              <h1>{request ? `${request.type === "EXCHANGE" ? "Đổi hàng" : "Hoàn tiền"} #${request.id.slice(-8).toUpperCase()}` : "Yêu cầu trả hàng"}</h1>
              {request && (
                <p>
                  Đơn <Link to={"/admin?tab=orders&q=" + request.order_id}>#{request.order_id.slice(-8).toUpperCase()}</Link>
                  {" · "}Shop {(context && parties.stores.get(context.store_id)?.name) || "chưa rõ"}
                  {" · "}Người mua {(context && parties.users.get(context.customer_user_id)?.email) || "chưa rõ"}
                  {" · "}Gửi lúc {new Date(request.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" })}
                </p>
              )}
            </div>
            <div className="seller-page-actions">
              <SellerRefreshButton onClick={() => void query.refetch()} busy={query.isFetching} />
            </div>
          </div>
        </header>
        {rulingNotice}
        {partyError}
        {query.isLoading && <Loading />}
        {query.error && <ErrorView error={query.error} onRetry={() => void query.refetch()} />}
        {request ? (
          <div className="seller-return-detail-section seller-panel">
            <ReturnRequestView
              key={request.id}
              request={request}
              scope={scope}
              showOrderLink={false}
              context={<AdminReturnContext request={request} parties={parties} />}
            >
              {known && (
                <ReturnActions
                  key={request.id}
                  request={request}
                  onRuling={setRuling}
                  scope={scope}
                  refresh={async () => {
                    await cache.invalidateQueries(
                      { queryKey: ["return-requests"] },
                      { throwOnError: true },
                    );
                  }}
                />
              )}
            </ReturnRequestView>
          </div>
        ) : (
          query.isSuccess && <Empty>Yêu cầu này không còn trong danh sách đang lọc.</Empty>
        )}
      </section>
    );
  }

  const customerDetail =
    scope === "CUSTOMER" &&
    (!!returnIdFromUrl ||
      (!!customerOrderId && (query.data?.items?.length ?? 0) === 1));
  const activeCustomerRequest = customerDetail
    ? (returnIdFromUrl
        ? query.data?.items.find((request) => request.id === returnIdFromUrl)
        : query.data?.items?.[0])
    : undefined;

  return (
    <section>
      {scope === "CUSTOMER" ? (
        <>
          {customerDetail && <Link to={{ pathname: "/customer/returns", search: location.state?.customerReturnsSearch ?? "" }}>
            ← Quay lại danh sách đổi trả
          </Link>}
          <div className="order-inline-search-bar customer-returns-toolbar">
            <h2>{customerDetail ? "Chi tiết yêu cầu đổi trả" : "Yêu cầu đổi trả"}</h2>
            <button type="button" className="ui-button ui-button-secondary" disabled={query.isFetching}
              onClick={() => { setPolling(true); void query.refetch(); }}>Làm mới</button>
          </div>
        </>
      ) : (
        <>
            <>
            <SellerPageHeader
              title="Trả hàng/Hoàn tiền/Hủy"
              actions={<SellerRefreshButton busy={query.isFetching} onClick={() => void query.refetch()} />}
            />
            <AdminReturnNav />
            </>
        </>
      )}
      {scope === "ADMIN" && <div className="seller-panel admin-panel admin-returns-tools">
        <SellerTabs
          variant="chips"
          label="Lọc trạng thái đổi trả"
          value={disputeFilter ? "DISPUTE" : statusFilter ?? ""}
          onChange={(value) => setParams((current) => {
            const next = new URLSearchParams(current);
            for (const key of ["page", "status", "dispute"]) next.delete(key);
            if (value === "DISPUTE") next.set("dispute", "1");
            else if (value) next.set("status", value);
            return next;
          })}
          items={[...returnStatusTabs.map(([value, label]) => ({ value: value as string, label: value ? label : "Tất cả yêu cầu" })), { value: "DISPUTE", label: "Tranh chấp" }]}
        />
        <form
          className="admin-filters"
          onSubmit={(e) => {
            e.preventDefault();
            const val = (searchInputRef.current?.value ?? "").trim();
            setParams((current) => {
              const next = new URLSearchParams(current);
              next.delete("page");
              val ? next.set("q", val) : next.delete("q");
              return next;
            });
          }}
        >
          <label className="inset-field">
            <span>Tìm yêu cầu</span>
            <input
              ref={searchInputRef}
              key={params.get("q") ?? ""}
              name="q"
              type="search"
              placeholder="Mã yêu cầu, mã đơn hàng, tên Shop hoặc người mua"
              defaultValue={params.get("q") ?? ""}
            />
          </label>
          <button type="submit" className="ui-button ui-button-secondary">Tìm kiếm</button>
          <button
            type="button"
            className="ui-button ui-button-secondary"
            onClick={() => {
              if (searchInputRef.current) searchInputRef.current.value = "";
              setParams((current) => {
                const next = new URLSearchParams(current);
                for (const key of ["q", "page", "order_id"]) next.delete(key);
                return next;
              });
            }}
          >
            Đặt lại
          </button>
          {adminOrderId && <p role="status">Đang lọc theo đơn #{adminOrderId.slice(-8).toUpperCase()}. Bấm Đặt lại để xem tất cả.</p>}
        </form>
      </div>}
      {query.isLoading && <Loading />}
      {query.error && (
        <ErrorView error={query.error} onRetry={() => void query.refetch()} />
      )}
      {rulingNotice}
      {partyError}
      {query.data && !query.error && (
        <>
          {"lookup_incomplete" in query.data && query.data.lookup_incomplete && (
            <div className="ui-alert" role="alert">
              <p>Chưa tra được tên Shop hoặc người mua. Kết quả dưới đây chỉ khớp theo mã và có thể thiếu.</p>
              <button type="button" className="ui-button ui-button-secondary" onClick={() => void query.refetch()}>Thử tra lại</button>
            </div>
          )}
          {customerDetail && !activeCustomerRequest && <Empty>Không tìm thấy yêu cầu đổi trả này.</Empty>}
          {!customerDetail && !query.data.items.length && (
            <Empty>
              {scope === "CUSTOMER" ? (
                <>
                  <p>Bạn chưa có yêu cầu đổi trả.</p>
                  <Link className="ui-button ui-button-secondary" to="/customer/orders?status=COMPLETED">
                    Xem đơn đã hoàn tất
                  </Link>
                </>
              ) : scope === "ADMIN" && "lookup_incomplete" in query.data && query.data.lookup_incomplete ? "Chưa đủ dữ liệu để kết luận. Thử tra lại tên Shop." : scope === "ADMIN" && (statusFilter || adminSearch || adminOrderId) ? "Không có yêu cầu đổi trả nào phù hợp với bộ lọc." : "Chưa có yêu cầu đổi trả ở trang này."}
            </Empty>
          )}
          {scope === "ADMIN" && query.data.items.length > 0 && (
            <>
            <h2 className="seller-return-count">{query.data.total.toLocaleString("vi-VN")} yêu cầu</h2>
            <div className="market-table-scroll seller-return-table" role="region" aria-label="Danh sách yêu cầu, cuộn ngang để xem đủ cột" tabIndex={0}>
              <table aria-label="Bảng tóm tắt yêu cầu đổi trả">
                <thead>
                  <tr>
                    <th>Sản phẩm</th>
                    <th>Số tiền</th>
                    <th>Lý do</th>
                    <th>Phương án cho Người mua</th>
                    <th>Trạng thái</th>
                    <th>Vận chuyển hàng hoàn</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                {query.data.items.map((r) => {
                  const lines = r.items ?? [];
                  const first = lines[0];
                  const snapshot = (first?.product_snapshot ?? {}) as { title?: string; image_url?: string; variant_values?: Record<string, unknown> };
                  const title = snapshot.title ?? "Sản phẩm chưa có tên";
                  const variant = variantLabel(snapshot.variant_values ?? {}, "", title);
                  const admin = r.admin_context;
                  return (
                    <tbody key={r.id}>
                      <tr className="seller-return-head">
                        <td colSpan={7}>
                          <span>Mã yêu cầu trả hàng <strong title={r.id}>#{r.id.slice(-8).toUpperCase()}</strong></span>
                          <span>Mã đơn hàng <Link to={"/admin?tab=orders&q=" + r.order_id} title={r.order_id}>#{r.order_id.slice(-8).toUpperCase()}</Link></span>
                          <span>Gửi lúc <time dateTime={r.created_at}>{new Date(r.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" })}</time></span>
                          {admin && <span>Shop <Link to={"/admin?tab=stores&q=" + admin.store_id}>{parties.stores.get(admin.store_id)?.name ?? (parties.isFetching ? "…" : "#" + admin.store_id.slice(-8).toUpperCase())}</Link></span>}
                          {admin && <span>Người mua <Link to={"/admin?tab=users&q=" + admin.customer_user_id}>{parties.users.get(admin.customer_user_id)?.email ?? (parties.isFetching ? "…" : "#" + admin.customer_user_id.slice(-8).toUpperCase())}</Link></span>}
                        </td>
                      </tr>
                      <tr>
                        <td>
                          {first ? (
                            <div className="order-items-product">
                              <ProductImage src={snapshot.image_url ?? returnImages.get(String(first.variant_id ?? first.product_id))} name={title} alt="" />
                              <div>
                                <span className="seller-return-title">{title}</span>
                                {variant && variant !== title && <small>Phân loại: {variant}</small>}
                                <small>x{first.quantity}{lines.length > 1 ? ` · và ${lines.length - 1} sản phẩm khác` : ""}</small>
                              </div>
                            </div>
                          ) : "Chưa có dữ liệu sản phẩm"}
                        </td>
                        <td>
                          <small>{r.type === "EXCHANGE" ? "Giá trị hàng" : r.refund_status === "SUCCEEDED" ? "Đã hoàn" : r.status === "REJECTED" ? "Giá trị yêu cầu" : "Dự kiến hoàn tiền"}</small>
                          <span className="seller-return-amount">{(r.status === "REJECTED" ? r.amount_vnd : refundAmount(r)).toLocaleString("vi-VN")}₫</span>
                        </td>
                        <td>{r.reason}</td>
                        <td>{r.type === "EXCHANGE" ? "Đổi hàng" : "Trả hàng & Hoàn tiền"}</td>
                        <td>{requestLabel(r)}</td>
                        <td>
                          {r.return_shipment_status
                            ? <span className={"seller-return-parcel" + (r.return_shipment_status === "DELIVERED" ? " is-done" : "")}>{shipmentStatusLabel("CUSTOMER_RETURN", r.return_shipment_status)}</span>
                            : "—"}
                        </td>
                        <td>
                            <Link
                              className="seller-return-open"
                              to={{ pathname: "/admin", search: "?" + (() => { const next = new URLSearchParams(params); next.set("return_id", r.id); return next; })() }}
                              onClick={() => window.scrollTo({ top: 0, behavior: "instant" })}
                            >
                              {isOpenDispute(r) ? "Phán quyết" : "Xem chi tiết"}
                            </Link>
                        </td>
                      </tr>
                    </tbody>
                  );
                })}
              </table>
            </div>
            </>
          )}
          {scope !== "CUSTOMER" ? null : !customerDetail ? (
            <CustomerReturnCards requests={query.data.items} />
          ) : (
            (activeCustomerRequest ? [activeCustomerRequest] : []).map((request) => (
              <ReturnRequestView
                key={request.id}
                request={request}
                scope={scope}
                showOrderLink={true}
              >
                <ReturnActions
                  key={request.id}
                  request={request}
                  scope={scope}
                  refresh={async () => {
                    await cache.invalidateQueries(
                      { queryKey: ["return-requests"] },
                      { throwOnError: true },
                    );
                  }}
                />
              </ReturnRequestView>
            ))
          )}
          {!customerDetail && <Pagination
            page={page}
            size={query.data.size}
            total={query.data.total}
            onPage={setPage}
          />}
        </>
      )}
      {scope !== "ADMIN" && !polling && (
        <p>Đã dừng tự làm mới sau 60 giây. Bấm Làm mới để kiểm tra.</p>
      )}
    </section>
  );
}
