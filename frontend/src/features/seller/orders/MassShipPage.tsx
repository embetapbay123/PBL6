import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Info, Printer } from "lucide-react";
import { ErrorView, Loading } from "../../../bootstrap/components";
import { ApiError } from "../../../api/client";
import { ProductImage } from "../../../components/ProductImage";
import { printPackingSlips } from "../../../components/PrintPackingSlip";
import { SellerPageHeader } from "../../../components/seller/SellerPage";
import { Button } from "../../../components/ui/Button";
import { useOrderImages } from "../../../live/seller/StoreOrderQueue";
import { formatMoney, useStoreAccess } from "../../../live/useLiveData";
import { PickupAddress, PrepareDialog, usePickup } from "./PrepareDialog";
import { slipOf, ToShipCarrier, ToShipStatus } from "./ToShipCells";
import { ShipPager, ToShipFilterPanel, ToShipSort, useToShipFilters } from "./ToShipFilters";
import { useShopSetting } from "./shopSetting";
import { awaitingCode, byDue, fullTime, orderCode, recipientName, useNow, useToShip, type Order, type ToShip } from "./toShip";

function Thumb({ order, images }: { order: Order; images: Map<string, string> }) {
  const items = order.items ?? [], first = items[0];
  const snapshot = (first?.product_snapshot ?? {}) as Record<string, unknown>;
  const title = typeof snapshot.title === "string" ? snapshot.title : "Sản phẩm";
  const image = typeof snapshot.image_url === "string" && snapshot.image_url.trim() ? snapshot.image_url : images.get(String(first?.product_id));
  const units = items.reduce((sum, item) => sum + (typeof item.quantity === "number" ? item.quantity : 1), 0);
  return (
    <span className="ship-thumb" title={title}>
      <ProductImage src={image} name={title} alt={title} />
      <small className="ship-units">x{units}</small>
    </span>
  );
}

/** "Giao Hàng Loạt": call the carrier for many orders at once, then print their slips together. */
export function MassShipPage() {
  const access = useStoreAccess(), now = useNow();
  const canRead = access.can("order.store.read_status_cancel");
  const [params, setParams] = useSearchParams();
  const print = params.get("tab") === "print";
  const toShip = useToShip(canRead);
  const ready = (item: ToShip) => (print ? !!slipOf(item) : item.canPrepare);
  const [size, setSize] = useState(50);
  const filters = useToShipFilters((toShip.data ?? []).filter(ready), now, size);
  const setting = useShopSetting(canRead).query.data;
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set()),
    [preparing, setPreparing] = useState<Order[]>(),
    [notice, setNotice] = useState(0),
    [error, setError] = useState<string>();
  // Only orders in the current result count; one that left the list is dropped with it.
  const chosen = filters.matching.filter((item) => picked.has(item.order.id));
  const images = useOrderImages(filters.shown.map((item) => item.order));
  const pickup = usePickup(print ? undefined : (filters.list[0]?.order));
  const location = pickup.data?.locations[0];
  if (!canRead) return <ErrorView error={new ApiError(403, "FORBIDDEN", "Bạn chưa có quyền xem và xử lý đơn hàng.")} />;
  const allShown = filters.shown.length > 0 && filters.shown.every((item) => picked.has(item.order.id));
  const pick = (ids: string[], on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      for (const id of ids) on ? next.add(id) : next.delete(id);
      return next;
    });
  const tab = (value: string) => {
    setPicked(new Set());
    setError(undefined);
    setParams(value ? { tab: value } : {});
  };
  // A new order gets its hand-over time when it is accepted, so only accepted ones limit the pickup days.
  const earliest = chosen.filter((item) => item.order.status !== "PENDING").sort(byDue)[0]?.due;
  const cod = chosen.reduce((sum, { order }) => sum + (order.payment_method === "COD" ? order.amounts.payable_vnd : 0), 0);
  const others = print ? 0 : (toShip.data ?? []).filter((item) => !item.processed && !item.canPrepare).length;
  const waiting = print ? (toShip.data ?? []).filter(awaitingCode).length : 0;
  return (
    <section className="mass-ship">
      <SellerPageHeader title="Giao Hàng Loạt" />
      {others > 0 && (
        <p className="ship-banner">
          <Info size={16} aria-hidden="true" />
          <span>{others} đơn cần mở riêng, ví dụ người mua đang yêu cầu hủy.</span>
          <Link to="/seller/orders?status=TO_SHIP&state=todo">Kiểm tra ngay</Link>
        </p>
      )}
      <nav className="mass-ship-tabs" aria-label="Các bước giao hàng loạt">
        <button type="button" aria-pressed={!print} onClick={() => tab("")}>Chờ giao hàng</button>
        <button type="button" aria-pressed={print} onClick={() => tab("print")}>Tạo phiếu</button>
      </nav>
      {toShip.error ? (
        <ErrorView error={toShip.error} onRetry={() => void toShip.refetch()} />
      ) : !toShip.data ? (
        <Loading />
      ) : (
        <div className="mass-ship-layout">
          <div className="mass-ship-list">
            <ToShipFilterPanel filters={filters} bulk />
            {notice > 0 && !print && (
              <p role="status" className="store-order-bulk-result">
                Đã gọi lấy hàng cho {notice} đơn. Phiếu có trong "Tạo phiếu" ngay khi có mã vận đơn.
              </p>
            )}
            {waiting > 0 && (
              <p role="status" className="ship-banner">
                <Info size={16} aria-hidden="true" />
                <span>{waiting} kiện đang chờ mã vận đơn. Kiện tự hiện ở đây khi có mã.</span>
              </p>
            )}
            <div className="seller-result-row">
              <h2 className="table-result-note">{filters.matching.length} Kiện hàng</h2>
              {cod > 0 && <span className="ship-result-note">(Thu hộ {formatMoney(cod)} trong {chosen.length} kiện đã chọn)</span>}
              <ToShipSort filters={filters} />
            </div>
            <div className="market-table-scroll mass-ship-table" role="region" aria-label="Kiện hàng để chọn" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th>
                      <input type="checkbox" aria-label="Chọn tất cả kiện trên trang này" disabled={!filters.shown.length} checked={allShown} onChange={(event) => pick(filters.shown.map((item) => item.order.id), event.target.checked)} />
                    </th>
                    <th>Sản Phẩm</th>
                    <th>Mã đơn hàng</th>
                    <th>Người mua</th>
                    <th>Đơn vị vận chuyển</th>
                    <th>Thời gian đặt đơn</th>
                    <th>Trạng thái Đơn hàng</th>
                  </tr>
                </thead>
                <tbody>
                  {filters.shown.map((item) => {
                    const { order } = item, code = orderCode(order.id);
                    return (
                      <tr key={order.id} className={picked.has(order.id) ? "is-picked" : undefined}>
                        <td><input type="checkbox" aria-label={"Chọn đơn " + code} checked={picked.has(order.id)} onChange={(event) => pick([order.id], event.target.checked)} /></td>
                        <td><Thumb order={order} images={images} /></td>
                        <td>
                          <Link to={"/seller/orders/" + order.id}>{code}</Link>
                          <small>{order.payment_method === "COD" ? "COD " : "Trả trước "}{formatMoney(order.amounts.payable_vnd)}</small>
                        </td>
                        <td>{recipientName(order) || "Chưa lưu"}</td>
                        <td><ToShipCarrier item={item} /></td>
                        <td>{order.created_at ? fullTime(order.created_at) : "—"}</td>
                        <td><ToShipStatus item={item} now={now} /></td>
                      </tr>
                    );
                  })}
                  {!filters.shown.length && (
                    <tr><td colSpan={7} className="ship-empty">{print ? "Chưa có kiện nào có mã vận đơn để in phiếu." : "Không có đơn nào chờ gọi lấy hàng."}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <ShipPager page={filters.page} size={filters.size} total={filters.matching.length} onPage={(page) => filters.set({ page: String(page) })} onSize={(next) => { setSize(next); filters.set({}); }} />
          </div>
          <aside className="mass-ship-side" aria-labelledby="mass-ship-side-title">
            <h2 id="mass-ship-side-title">{print ? "In phiếu giao hàng loạt" : pickup.data?.pickup_dates?.length ? "Chọn ngày giao hàng loạt" : "Gọi lấy hàng loạt"}</h2>
            <p role="status"><strong className="ship-strong">{chosen.length}</strong> kiện hàng đã chọn</p>
            <div className="mass-ship-card">
              {print ? (
                <>
                  <h3>Phiếu giao hàng</h3>
                  <p>Khổ A5, mỗi kiện một trang. Dán phiếu lên kiện trước khi giao cho đơn vị vận chuyển.</p>
                  <Button disabled={!chosen.length} onClick={() => setError(printPackingSlips(chosen.flatMap((item) => slipOf(item) ?? [])))}>
                    <Printer size={16} aria-hidden="true" /> In phiếu giao
                  </Button>
                  {error && <p role="alert">{error}</p>}
                </>
              ) : (
                <>
                  <h3>Đến lấy hàng</h3>
                  <p className="ship-muted">Địa chỉ lấy hàng</p>
                  {location ? <PickupAddress location={location} tag={<span className="ship-tag">Đến Lấy Hàng</span>} /> : (
                    <p>{!filters.list.length ? "Hiện khi có đơn chờ giao." : pickup.isPending ? "Đang đọc địa chỉ…" : "Shop chưa có địa chỉ lấy hàng hoạt động. Liên hệ quản trị sàn để bật."}</p>
                  )}
                  {setting && <p>Đơn vị vận chuyển đến lấy trong khung giờ {setting.pickup_from} - {setting.pickup_to}.{access.owner && <> <Link to="/seller/shipping-settings">Thay đổi</Link></>}</p>}
                  <Button disabled={!chosen.length} onClick={() => { setNotice(0); setPreparing(chosen.map((item) => item.order)); }}>
                    Yêu cầu đơn vị vận chuyển đến lấy hàng
                  </Button>
                </>
              )}
            </div>
          </aside>
        </div>
      )}
      {preparing && (
        <PrepareDialog
          orders={preparing}
          due={earliest}
          onClose={({ done }) => {
            setPreparing(undefined);
            if (done) {
              setPicked(new Set());
              setNotice(done);
            }
          }}
        />
      )}
    </section>
  );
}
