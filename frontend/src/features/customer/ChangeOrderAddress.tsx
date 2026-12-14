import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";
import { ErrorView } from "../../bootstrap/components";

type Order = OperationOutputs["getOwnOrder"];

/** D-08: before the Store confirms, move the order to another saved address when the delivery fee stays the same. */
export function ChangeOrderAddress({ order, onChanged }: { order: Order; onChanged: (order: Order) => void }) {
  const [open, setOpen] = useState(false),
    [addressId, setAddressId] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>();
  const addresses = useQuery({
    queryKey: ["order-address-options"],
    queryFn: ({ signal }) => callOperation("listAddresses", { query: { page: 1, size: 50 } }, { signal }),
    enabled: open,
  });
  if (!["AWAITING_PAYMENT", "PENDING"].includes(order.status)) return null;
  if (!open)
    return (
      <button type="button" className="ui-button ui-button-secondary text-xs mt-2" onClick={() => setOpen(true)}>
        Đổi địa chỉ
      </button>
    );
  const items = addresses.data?.items ?? [];
  return (
    <form
      className="space-y-2 mt-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!addressId || busy) return;
        setBusy(true);
        setError(undefined);
        try {
          onChanged(await callOperation("changeOwnOrderAddress", { path: { id: order.id }, body: { expected_version: order.version, address_id: addressId } }));
          setOpen(false);
        } catch (cause) {
          setError(cause);
        } finally {
          setBusy(false);
        }
      }}
    >
      {addresses.error != null && <ErrorView error={addresses.error} onRetry={() => void addresses.refetch()} />}
      <label className="block text-xs">
        Giao tới
        <select required value={addressId} disabled={busy} onChange={(event) => setAddressId(event.target.value)}>
          <option value="">Chọn địa chỉ đã lưu</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {[item.recipient_name, item.line1, item.ward, item.city].filter(Boolean).join(", ")}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs text-slate-600">
        Chỉ đổi được khi phí giao không đổi. <Link to="/customer/addresses">Thêm địa chỉ mới</Link>
      </p>
      {error != null && <ErrorView error={error} />}
      <div className="flex gap-2">
        <button className="ui-button ui-button-primary text-xs" disabled={busy || !addressId}>{busy ? "Đang lưu..." : "Lưu địa chỉ"}</button>
        <button type="button" className="ui-button ui-button-secondary text-xs" disabled={busy} onClick={() => setOpen(false)}>Đóng</button>
      </div>
    </form>
  );
}
