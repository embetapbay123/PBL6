import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CircleHelp } from "lucide-react";
import { ApiError } from "../../../api/client";
import { callOperation } from "../../../api/operations";
import { ErrorView, Loading } from "../../../bootstrap/components";
import { escapeHtml, printPage } from "../../../components/PrintPackingSlip";
import { SellerPageHeader } from "../../../components/seller/SellerPage";
import { formatMoney, useStoreAccess } from "../../../live/useLiveData";
import { saveCsv } from "./exportOrders";
import { useShopSetting } from "./shopSetting";
import { carrierNames, fullTime, orderCode, showDay, type Shipment } from "./toShip";

const DAY = 86400000,
  SHOWN_DAYS = 3,
  // Pickup is booked at most a few days ahead, so a parcel taken lately was created within this time.
  READ_DAYS = 14;
const dayOf = (at: string | number) => new Date(at).toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
const sent = (item: Shipment) => item.leg !== "CUSTOMER_RETURN";

async function read(picked: boolean, signal: AbortSignal) {
  const found: Shipment[] = [];
  const oldest = Date.now() - READ_DAYS * DAY;
  for (let page = 1; ; page++) {
    const batch = await callOperation("storeShippingShipments", { query: { page, size: 100, ...(picked ? {} : { status: "READY_FOR_PICKUP" }) } }, { signal });
    found.push(...batch.items);
    const last = batch.items.at(-1);
    if (!last || page * batch.size >= batch.total || (picked && Date.parse(last.created_at) < oldest)) break;
  }
  const first = dayOf(Date.now() - (SHOWN_DAYS - 1) * DAY);
  return found.filter((item) => sent(item) && (!picked || (!!item.picked_up_at && dayOf(item.picked_up_at) >= first)));
}

type Batch = { key: string; day: string; provider: string; items: Shipment[] };
/** One row per pickup day and carrier, as the driver's visits go. */
function batches(items: Shipment[], picked: boolean) {
  const found = new Map<string, Batch>();
  for (const item of items) {
    const day = picked ? dayOf(item.picked_up_at!) : item.pickup_date ?? "", key = day + item.provider;
    const batch = found.get(key) ?? { key, day, provider: item.provider, items: [] };
    batch.items.push(item);
    found.set(key, batch);
  }
  return [...found.values()].sort((a, b) => (picked ? b.day.localeCompare(a.day) : (a.day || "9").localeCompare(b.day || "9")));
}

const dayName = (batch: Batch) => (batch.day ? showDay(batch.day) : "Chưa chọn ngày");
const report = (batch: Batch) =>
  saveCsv("don-da-lay-" + batch.day, [
    ["Mã vận đơn", "Mã đơn hàng", "Đơn vị vận chuyển", "Lấy hàng lúc", "Thu hộ (COD)"],
    ...batch.items.map((item) => [item.tracking_code ?? "", orderCode(item.order_id), carrierNames[item.provider] ?? item.provider, item.picked_up_at ? fullTime(item.picked_up_at) : "", item.cod_vnd]),
  ]);
const record = (batch: Batch) => {
  const cod = batch.items.reduce((sum, item) => sum + item.cod_vnd, 0);
  return printPage(
    "Biên bản bàn giao · " + dayName(batch),
    `@page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #111; font: 12px/1.4 Arial, sans-serif; }
    h1 { margin: 0 0 8px; font-size: 18px; text-align: center; }
    table { width: 100%; margin: 12px 0; border-collapse: collapse; }
    thead { display: table-header-group; }
    tr, .sign { break-inside: avoid; }
    th, td { padding: 4px 6px; border: 1px solid #555; text-align: left; }
    td:last-child, th:last-child { text-align: right; }
    .sign { display: grid; grid-template-columns: 1fr 1fr; margin-top: 20px; text-align: center; }
    .sign small { display: block; }`,
    `<h1>Biên bản bàn giao đơn hàng</h1>
    <p>Ngày lấy hàng: <strong>${escapeHtml(dayName(batch))}</strong> · Đơn vị vận chuyển: <strong>${escapeHtml(carrierNames[batch.provider] ?? batch.provider)}</strong><br />Tổng <strong>${batch.items.length}</strong> kiện · Thu hộ <strong>${escapeHtml(formatMoney(cod))}</strong></p>
    <table><thead><tr><th>STT</th><th>Mã vận đơn</th><th>Mã đơn hàng</th><th>Thu hộ</th></tr></thead><tbody>${batch.items
      .map((item, index) => `<tr><td>${index + 1}</td><td>${escapeHtml(item.tracking_code ?? "Đang cấp mã")}</td><td>${escapeHtml(orderCode(item.order_id))}</td><td>${escapeHtml(formatMoney(item.cod_vnd))}</td></tr>`)
      .join("")}</tbody></table>
    <div class="sign"><div><strong>Đại diện Shop</strong><small>(Ký, ghi rõ họ tên)</small></div><div><strong>Tài xế lấy hàng</strong><small>(Ký, ghi rõ họ tên, giờ lấy)</small></div></div>`,
  );
};

/** "Bàn Giao Đơn Hàng": what the carrier still has to take, and what it took in the last three days. */
export function HandoverPage() {
  const access = useStoreAccess();
  const canRead = access.can("order.store.read_status_cancel");
  const [params, setParams] = useSearchParams();
  const picked = params.get("tab") === "picked";
  const [error, setError] = useState<string>();
  const setting = useShopSetting(canRead).query.data;
  const parcels = useQuery({
    queryKey: ["store-shipping", "handover", access.userId, picked],
    enabled: canRead,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    queryFn: ({ signal }) => read(picked, signal),
  });
  if (!canRead) return <ErrorView error={new ApiError(403, "FORBIDDEN", "Bạn chưa có quyền xem và xử lý đơn hàng.")} />;
  const rows = batches(parcels.data ?? [], picked);
  const help = (text: string) => <span className="ship-head-help" role="img" aria-label={text} title={text}><CircleHelp size={14} aria-hidden="true" /></span>;
  return (
    <section className="handover">
      <SellerPageHeader title="Bàn Giao Đơn Hàng" />
      <div className="seller-panel handover-panel">
        <div className="handover-tabs">
          <button type="button" aria-pressed={!picked} onClick={() => setParams({})}>Chờ lấy hàng</button>
          <button type="button" aria-pressed={picked} onClick={() => setParams({ tab: "picked" })}>Đã Lấy hàng</button>
          <span>
            {setting && <>Khung giờ lấy hàng {setting.pickup_from} - {setting.pickup_to} {access.owner && <Link to="/seller/shipping-settings">Thay đổi</Link>}</>}
            <Link to="/seller/shipping">Tất cả vận đơn</Link>
          </span>
        </div>
        <p>{picked ? "Các đợt lấy hàng trong 3 ngày gần nhất" : "Các đợt đơn vị vận chuyển sắp đến lấy"}</p>
        {error && <p role="alert" className="ship-alert">{error}</p>}
        {parcels.error ? (
          <ErrorView error={parcels.error} onRetry={() => void parcels.refetch()} />
        ) : !parcels.data ? (
          <Loading />
        ) : (
          <div className="market-table-scroll handover-table" role="region" aria-label="Các đợt lấy hàng" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>Ngày Lấy hàng</th>
                  <th>Đơn vị vận chuyển</th>
                  <th>Tài xế lấy đơn</th>
                  <th>{picked ? <>Lấy hàng thành công {help("Số kiện đơn vị vận chuyển đã quét nhận trong ngày")}</> : <>Số kiện chờ lấy {help("Kiện đã có mã vận đơn, đơn vị vận chuyển chưa quét nhận")}</>}</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((batch) => {
                  const drivers = [...new Set(batch.items.flatMap((item) => item.courier_name ?? []))];
                  return (
                    <tr key={batch.key}>
                      <td>{dayName(batch)}</td>
                      <td>{carrierNames[batch.provider] ?? batch.provider}</td>
                      <td>{drivers.join(", ") || "Thông tin tài xế chưa được hiển thị"}</td>
                      <td>{batch.items.length}</td>
                      <td>
                        <button type="button" className="ship-link" aria-label={(picked ? "Tải báo cáo đơn hàng đã lấy ngày " : "In biên bản bàn giao ngày ") + dayName(batch)} onClick={() => (picked ? report(batch) : setError(record(batch)))}>
                          {picked ? "Tải báo cáo đơn hàng đã lấy" : "In biên bản bàn giao"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {!rows.length && (
                  <tr><td colSpan={5} className="ship-empty">{picked ? "Chưa có kiện nào được lấy trong 3 ngày gần nhất." : <>Không có kiện nào chờ lấy. <Link to="/seller/mass-ship">Chuẩn bị hàng</Link></>}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
