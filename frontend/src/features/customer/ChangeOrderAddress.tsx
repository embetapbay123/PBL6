import { readAddressBook } from "./address-book";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ApiError, isUncertainMutation } from "../../api/client";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";
import { ErrorView } from "../../bootstrap/components";

type Order = OperationOutputs["getOwnOrder"];

/** D-08: before the Store confirms, move the order to another saved address when the delivery fee stays the same. */
export function ChangeOrderAddress({ order, onChanged }: { order: Order; onChanged: (order: Order, notice?: string) => void }) {
  const [open, setOpen] = useState(false),
    [addressId, setAddressId] = useState(""),
    [busy, setBusy] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [error, setError] = useState<unknown>();
  const addresses = useQuery({
    queryKey: ["order-address-options"],
    queryFn: readAddressBook,
    enabled: ["AWAITING_PAYMENT", "PENDING"].includes(order.status),
  });
  if (!["AWAITING_PAYMENT", "PENDING"].includes(order.status)) return null;
  const current = order.address_snapshot;
  const normalize = (value:unknown) => String(value ?? "").trim().toLocaleLowerCase("vi").replace(/\s+/g," ");
  const items = (addresses.data ?? []).filter(item => !current ||
    (["recipient_name","phone","line1","ward","district","city"] as const).some(key => normalize(item[key]) !== normalize(current[key])));
  const choice = items.find(item => item.id === addressId);
  const canSave = !uncertain && !busy && !addresses.isFetching && !addresses.error && items.some(item => item.id === addressId);
  async function reconcile() {
    setBusy(true);
    setUncertain(true);
    try {
      const fresh = await callOperation("getOwnOrder", { path: { id: order.id } });
      const fields = ["recipient_name","phone","line1","ward","district","city"] as const;
      const matches = choice && fields.every(field => normalize(choice[field]) === normalize(fresh.address_snapshot?.[field]));
      if (fresh.version !== order.version) {
        onChanged(fresh, matches ? "Đã đổi địa chỉ giao hàng." : "Đơn đã thay đổi. Hãy kiểm tra lại người nhận.");
        setOpen(false);
      } else {
        setError(new Error("Đơn vẫn dùng địa chỉ cũ. Kiểm tra lại người nhận trước khi lưu."));
      }
      setUncertain(false);
    } catch {
      setError(new Error("Chưa kiểm tra được kết quả. Tải lại đơn trước khi đổi lại địa chỉ."));
    } finally { setBusy(false); }
  }
  const add = <Link to={"/customer/addresses?add=1&returnTo="+encodeURIComponent("/customer/orders/"+order.id)}>Thêm địa chỉ mới</Link>;
  if (!busy && addresses.isSuccess && !addresses.isFetching && !items.length)
    return <p>{add} · Chỉ đổi được khi phí giao không đổi.</p>;
  if (!open)
    return (
      <button type="button" className="ui-button ui-button-secondary text-xs mt-2" onClick={() => setOpen(true)}>
        Đổi địa chỉ
      </button>
    );
  return (
    <form
      className="space-y-2 mt-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!canSave || !choice) return;
        setBusy(true);
        setError(undefined);
        try {
          onChanged(await callOperation("changeOwnOrderAddress", { path: { id: order.id }, body: { expected_version: order.version, address_id: addressId, expected_address: choice } }));
          setOpen(false);
        } catch (cause) {
          if (cause instanceof ApiError && ["ADDRESS_CHANGED", "ADDRESS_NOT_FOUND"].includes(cause.code)) {
            setAddressId("");
            await addresses.refetch();
          } else if (isUncertainMutation(cause)) {
            await reconcile();
            return;
          }
          setError(cause);
        } finally {
          setBusy(false);
        }
      }}
    >
      {addresses.error != null && <ErrorView error={addresses.error} onRetry={() => void addresses.refetch()} />}
      <label className="block text-xs">
        Giao tới
        <select required value={addressId} disabled={busy || uncertain} onChange={(event) => {setError(undefined); setAddressId(event.target.value);}}>
          <option value="">Chọn địa chỉ đã lưu</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {[item.recipient_name, item.phone, item.line1, item.ward, item.district, item.city].filter(Boolean).join(", ")}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs text-slate-600">
        Chỉ đổi được khi phí giao không đổi. {add}
      </p>
      {error != null && <ErrorView error={error} onRetry={uncertain ? () => void reconcile() : undefined} />}
      <div className="flex gap-2">
        <button className="ui-button ui-button-primary text-xs" disabled={!canSave}>{busy ? "Đang lưu..." : "Lưu địa chỉ"}</button>
        <button type="button" className="ui-button ui-button-secondary text-xs" disabled={busy} onClick={() => setOpen(false)}>Đóng</button>
      </div>
    </form>
  );
}
