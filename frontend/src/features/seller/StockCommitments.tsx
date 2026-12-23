import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { callOperation } from "../../api/operations";
import { ErrorView, Loading, Pagination } from "../../bootstrap/components";
import { orderStatusLabel } from "../../components/OrderPresentation";
import { variantLabel } from "../../components/variant-identity";
import { useStoreAccess } from "../../live/useLiveData";
import { Alert } from "../../components/ui/Alert";

export function StockCommitments({
  filters,
}: {
  filters: { q?: string; variant_id?: string; product_id?: string };
}) {
  const access = useStoreAccess(),
    [params, setParams] = useSearchParams(),
    raw = Number(params.get("commitments_page")),
    page = Number.isSafeInteger(raw) && raw >= 1 && raw <= 1000000 ? raw : 1;
  const setPage = (value: number, options?: { replace?: boolean }) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("commitments_page", String(value));
      return next;
    }, options);
  const query = useQuery({
    queryKey: ["stock-commitments", page, filters],
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) =>
      callOperation(
        "listStockCommitments",
        { query: { page, size: 10, ...filters } },
        { signal },
      ),
  });
  useEffect(() => {
    if (
      query.data &&
      !query.isFetching &&
      !query.error &&
      page > Math.max(1, Math.ceil(query.data.total / query.data.size))
    )
      setPage(Math.max(1, Math.ceil(query.data.total / query.data.size)), {
        replace: true,
      });
  }, [query.data, query.isFetching, query.error, page]);
  return (
    <section className="boot-card mt-4" aria-label="Hàng đã trừ chưa bàn giao">
      <h2>Hàng đã trừ nhưng chưa bàn giao</h2>
      <Alert level="info">
        Kiểm tra phần hàng đã trừ trước khi kiểm kê. Không tự cộng/trừ lượng này
        vào số đếm thực tế.
      </Alert>
      <details>
        <summary>Cách tính</summary>
        <p>
          Đơn COD có thể trừ tồn trước khi lấy/giao hàng. Hàng đổi được trừ khi
          chuẩn bị và nằm ở đây đến khi hãng lấy kiện. Đơn đã bàn giao không
          nằm trong danh sách này. Đây không phải tồn vật lý hoặc tổng tồn khả
          dụng của Store.
        </p>
      </details>
      {filters.q && (
        <p>
          Từ khóa đối chiếu tên / SKU được lưu lúc đặt đơn; có thể khác tên /
          SKU hiện tại trong catalog.
        </p>
      )}
      {query.isFetching && query.data && <Loading />}
      {query.error ? (
        <ErrorView error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <Loading />
      ) : (
        query.data && (
          <>
            {/* Metric cards */}
            <div className="commitment-kpi-strip">
              <dl className="inv-metric-card">
                <dt>Đã trừ, chưa bàn giao</dt>
                <dd>{query.data.consumed_quantity.toLocaleString("vi-VN")}</dd>
              </dl>
              <dl className="inv-metric-card">
                <dt>Cần đối soát</dt>
                <dd>{query.data.uncertain_quantity.toLocaleString("vi-VN")}</dd>
              </dl>
              <dl className="inv-metric-card">
                <dt>Tổng dòng theo dõi</dt>
                <dd>{query.data.total.toLocaleString("vi-VN")}</dd>
              </dl>
            </div>
            <p className="form-hint">
              Tổng theo toàn bộ bộ lọc, không chỉ trang đang xem. Đọc lúc{" "}
              {new Date(query.data.as_of).toLocaleString("vi-VN", {
                timeZone: "Asia/Ho_Chi_Minh",
              })}{" "}
              (giờ Việt Nam). Kho và đơn là hai ảnh đọc riêng; làm mới để đối
              chiếu sau thao tác.
            </p>
            {!query.data.items.length ? (
              !query.isFetching && (
                <p>
                  Không có hàng chưa bàn giao hoặc lệnh kho cần đối soát trong
                  bộ lọc.
                </p>
              )
            ) : (
              <div
                className="market-table-scroll"
                role="region"
                aria-label="Chi tiết hàng chưa bàn giao"
                tabIndex={0}
              >
                <table className="stock-commitment-table">
                  <thead>
                    <tr>
                      <th>Món / phân loại / SKU</th>
                      <th>Đơn hàng</th>
                      <th>Lượng</th>
                      <th>Trạng thái đối soát</th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.items.map((row) => (
                      <tr key={(row.return_request_id ?? row.order_id) + ":" + row.variant_id}>
                        <td>
                          {row.product_title}
                          <span className="inventory-item-links"><Link to={'/products/'+row.product_id}>Xem sản phẩm</Link><Link to={'/seller/inventory?variant_id='+row.variant_id}>Xem tồn</Link></span>
                          <br />
                          {variantLabel(
                            row.variant_values,
                            "Chưa có thông tin phân loại",
                            row.product_title,
                          )}
                          {row.sku && (
                            <>
                              <br />
                              SKU: {row.sku}
                            </>
                          )}
                        </td>
                        <td>
                          {access.can("order.store.read_status_cancel") ? (
                            <Link
                              to={
                                "/seller/orders?q=" +
                                encodeURIComponent(row.order_id)
                              }
                            >
                              Đơn #{row.order_id.slice(-8).toUpperCase()}
                            </Link>
                          ) : (
                            <span style={{ overflowWrap: "anywhere" }}>
                              {row.order_id}
                            </span>
                          )}
                          <br />
                          {row.source === "EXCHANGE"
                            ? "Hàng đổi chờ hãng lấy"
                            : orderStatusLabel(row.order_status)}
                        </td>
                        <td>{row.quantity.toLocaleString("vi-VN")}</td>
                        <td>
                          <span
                            className={
                              "commitment-badge " +
                              (row.reconciliation === "CONSUMED_NOT_HANDED_OVER"
                                ? "is-consumed"
                                : "is-uncertain")
                            }
                          >
                            {row.reconciliation === "CONSUMED_NOT_HANDED_OVER"
                              ? "Chưa bàn giao"
                              : "Cần đối soát"}
                          </span>
                          {row.command_kind && (
                            <span className="commitment-cmd-chip">
                              {row.command_kind === "CONSUME"
                                ? "Chờ xác nhận trừ tồn"
                                : row.command_kind === "RELEASE"
                                  ? "Chờ xác nhận nhả giữ"
                                  : "Chờ xác nhận hoàn kho"}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination
              page={page}
              size={query.data.size}
              total={query.data.total}
              onPage={setPage}
            />
          </>
        )
      )}
      <button
        type="button"
        disabled={query.isFetching}
        onClick={() => void query.refetch()}
      >
        Làm mới
      </button>
    </section>
  );
}
