import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { ApiError } from "../../../api/client";
import { callOperation } from "../../../api/operations";
import { ErrorView, Loading } from "../../../bootstrap/components";
import { Modal } from "../../../components/Modal";
import { Button } from "../../../components/ui/Button";
import { formatMoney } from "../../../live/useLiveData";
import { COD_LIMIT_VND } from "../../shipping/policy";
import { parcelPresets, prepareOrder, type Attempt, type Parcel, type Pickup } from "./prepare";
import { orderCode, type Order } from "./toShip";

/** Pickup locations are the same for every order of the Shop, so one order is enough to read them. */
export function usePickup(order?: Order) {
  return useQuery({
    queryKey: ["store-pickup", order?.store_id],
    enabled: !!order,
    staleTime: 0,
    queryFn: ({ signal }) => callOperation("getStoreShipping", { path: { id: order!.id } }, { signal }),
  });
}

export function PickupAddress({ location, tag }: { location: Pickup; tag?: ReactNode }) {
  const a = location.address;
  return (
    <div className="ship-address">
      <p>
        <strong className="ship-strong">{a.recipient_name}</strong> {a.phone} {tag}
      </p>
      {[a.line1, a.ward, a.district, a.city].filter(Boolean).map((part) => <p key={part}>{part}</p>)}
    </div>
  );
}

/** "T5", "CN": the short day name under the date. */
const weekday = (day: string) => ["CN", "T2", "T3", "T4", "T5", "T6", "T7"][new Date(day + "T00:00:00Z").getUTCDay()];

type Result = { done: number };
const codOf = (order: Order) => (order.payment_method === "COD" ? order.amounts.payable_vnd : 0);
const reason = (error: unknown) =>
  error instanceof ApiError ? error.message : "Chưa rõ kết quả do mất kết nối. Bấm thử lại để kiểm tra, đơn không bị gọi hai lần.";

/** "Chuẩn bị hàng": accept the orders and call the carrier, for one order or many. */
export function PrepareDialog({ orders, due, onClose }: { orders: Order[]; due?: number; onClose: (result: Result) => void }) {
  const cache = useQueryClient();
  // Orders are fixed when the dialog opens; the list behind it keeps refreshing.
  const [list] = useState(() => orders);
  const overLimit = list.filter((order) => codOf(order) > COD_LIMIT_VND);
  const usable = list.filter((order) => codOf(order) <= COD_LIMIT_VND);
  const shipping = usePickup(list[0]);
  const locations = shipping.data?.locations ?? [];
  const [locationId, setLocationId] = useState(""),
    [size, setSize] = useState<Parcel["size"]>(),
    [note, setNote] = useState(""),
    [chosenDate, setDate] = useState(""),
    [choosing, setChoosing] = useState(false),
    [progress, setProgress] = useState<number>(),
    [failed, setFailed] = useState<Array<{ order: Order; accepted: boolean; error: unknown }>>([]);
  const attempts = useRef(new Map<string, Attempt>()),
    done = useRef(0),
    touched = useRef(false);
  const pickup = locations.find((location) => location.id === locationId) ?? locations[0];
  const lastDay = due === undefined ? undefined : new Date(due).toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
  const dates = (shipping.data?.pickup_dates ?? []).filter((day, index) => index === 0 || !lastDay || day < lastDay);
  const date = dates.includes(chosenDate) ? chosenDate : dates[0];
  const busy = progress !== undefined;
  const pending = failed.length ? failed.map((entry) => entry.order) : usable;
  const cod = usable.reduce((sum, order) => sum + codOf(order), 0);

  function close() {
    if (busy) return;
    if (touched.current) refresh();
    onClose({ done: done.current });
  }
  function refresh() {
    for (const key of ["store-orders", "store-order", "store-orders-pending-count", "seller-overview", "store-shipping", "store-shipping-awb"])
      void cache.invalidateQueries({ queryKey: [key] });
  }
  async function submit() {
    if (busy || !size || !pickup || !pending.length) return;
    touched.current = true;
    const parcel = { size, note, date, pickup };
    const next: typeof failed = [];
    for (const [index, order] of pending.entries()) {
      setProgress(index + 1);
      const attempt = attempts.current.get(order.id) ?? { order, accepted: false };
      attempts.current.set(order.id, attempt);
      try {
        await prepareOrder(attempt, parcel);
        done.current++;
      } catch (error) {
        next.push({ order, accepted: attempt.accepted, error });
        // The pickup address changed: every following order would fail the same way.
        if (error instanceof ApiError && ["PICKUP_CHANGED", "PICKUP_NOT_AVAILABLE", "PICKUP_DATE_NOT_AVAILABLE"].includes(error.code)) {
          next.push(...pending.slice(index + 1).map((rest) => ({ order: rest, accepted: !!attempts.current.get(rest.id)?.accepted, error })));
          await shipping.refetch();
          break;
        }
      }
    }
    setProgress(undefined);
    setFailed(next);
    if (!next.length) {
      refresh();
      onClose({ done: done.current });
    }
  }

  return (
    <Modal labelledBy="prepare-title" busy={busy} onClose={close}>
      <form
        className="ship-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <header>
          <h2 id="prepare-title" tabIndex={-1}>Chuẩn bị hàng</h2>
          <button type="button" className="ship-close" aria-label="Đóng" disabled={busy} onClick={close}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className="ship-dialog-body">
          <dl className="ship-facts">
            <div>
              <dt>Vận chuyển</dt>
              <dd>PBL6 Delivery</dd>
            </div>
            <div>
              <dt>{list.length === 1 ? "Mã đơn hàng" : "Số đơn"}</dt>
              <dd>{list.length === 1 ? orderCode(list[0].id) : usable.length + " đơn"}</dd>
            </div>
            {cod > 0 && (
              <div>
                <dt>Thu hộ khi giao (COD)</dt>
                <dd>{formatMoney(cod)}</dd>
              </div>
            )}
          </dl>
          {overLimit.length > 0 && (
            <p role="alert" className="ship-alert">
              {overLimit.map((order) => orderCode(order.id)).join(", ")}: tiền thu hộ vượt {formatMoney(COD_LIMIT_VND)} nên không gọi lấy hàng được. Liên hệ quản trị sàn.
            </p>
          )}
          {shipping.error ? (
            <ErrorView error={shipping.error} onRetry={() => void shipping.refetch()} />
          ) : !shipping.data ? (
            <Loading />
          ) : !shipping.data.booking_enabled || !pickup ? (
            <p role="alert" className="ship-alert">
              Shop chưa có địa chỉ lấy hàng hoạt động. Liên hệ quản trị sàn để bật, đơn chưa thay đổi gì.
            </p>
          ) : (
            <>
              {dates.length > 0 && (
                <fieldset className="ship-field" disabled={busy}>
                  <legend className="ship-legend">Ngày lấy hàng</legend>
                  <div className="ship-tiles ship-days">
                    {dates.map((value) => (
                      <label key={value}>
                        <input type="radio" name="pickup-date" checked={date === value} onChange={() => setDate(value)} />
                        <span>{value.split("-").reverse().join("-")}</span>
                        <span>{weekday(value)}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <fieldset className="ship-field" disabled={busy}>
                <legend className="ship-legend">Cỡ kiện{usable.length > 1 && " (dùng chung cho các đơn đã chọn)"}</legend>
                <div className="ship-tiles">
                  {(Object.keys(parcelPresets) as Array<Parcel["size"]>).map((value) => {
                    const preset = parcelPresets[value];
                    return (
                      <label key={value}>
                        <input type="radio" name="parcel-size" required checked={size === value} onChange={() => setSize(value)} />
                        <span>{preset.label}</span>
                        <small>
                          {preset.weight.toLocaleString("vi-VN")} g · {preset.length}×{preset.width}×{preset.height} cm
                        </small>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <label className="ship-field">
                <span className="ship-label">Lưu ý</span>
                <input type="text" maxLength={400} value={note} disabled={busy} placeholder="Ví dụ: Hàng dễ vỡ" onChange={(event) => setNote(event.target.value)} />
              </label>
              <div className="ship-field">
                <span className="ship-label">Địa chỉ lấy hàng</span>
                {choosing && (
                  <select aria-label="Địa chỉ lấy hàng" value={pickup.id} disabled={busy} onChange={(event) => setLocationId(event.target.value)}>
                    {locations.map((location) => (
                      <option key={location.id} value={location.id}>{location.name}</option>
                    ))}
                  </select>
                )}
                <PickupAddress
                  location={pickup}
                  tag={<>
                    {pickup.id === locations[0].id && <span className="ship-tag is-teal">Mặc định</span>}
                    {locations.length > 1 && !choosing && <button type="button" className="ship-link" aria-label="Đổi địa chỉ lấy hàng" disabled={busy} onClick={() => setChoosing(true)}>Đổi</button>}
                  </>}
                />
              </div>
            </>
          )}
          {failed.length > 0 && !busy && (
            <div role="alert" className="ship-alert">
              <p>
                {done.current > 0 && `Đã chuẩn bị ${done.current} đơn. `}Còn {failed.length} đơn chưa gọi lấy hàng được:
              </p>
              <ul>
                {failed.map(({ order, accepted, error }) => (
                  <li key={order.id}>
                    <Link to={"/seller/orders/" + order.id} target="_blank" rel="noopener">{orderCode(order.id)}</Link>: {accepted && "Đơn đã nhận, chưa gọi lấy hàng. "}
                    {reason(error)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <footer>
          <span role="status">{busy && pending.length > 1 && `Đang xử lý ${progress}/${pending.length} đơn…`}</span>
          <Button variant="secondary" disabled={busy} onClick={close}>{failed.length ? "Đóng" : "Hủy"}</Button>
          <Button type="submit" loading={busy} disabled={!size || !pickup || !shipping.data?.booking_enabled || !pending.length}>
            {failed.length ? `Thử lại ${failed.length} đơn` : "Xác nhận"}
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
