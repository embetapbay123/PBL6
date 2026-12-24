import { Fragment, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { Button } from "../../../components/ui/Button";
import { byDue, carrierNames, dueGroup, filterToShip, searchFields, type ToShip, type ToShipFilter } from "./toShip";

const sorts = [
  ["", "Hạn giao hàng (Gần - Xa nhất)"],
  ["due_desc", "Hạn giao hàng (Xa - Gần nhất)"],
  ["new", "Ngày đặt (Mới - Cũ nhất)"],
  ["old", "Ngày đặt (Cũ - Mới nhất)"],
] as const;
const placed = (item: ToShip) => Date.parse(item.order.created_at ?? "") || 0;

/** Filters live in the address bar, so "Quay lại" and shared links keep them. */
export function useToShipFilters(list: ToShip[], now: number, size: number) {
  const [params, setParams] = useSearchParams();
  const value: ToShipFilter & { sort?: string } = Object.fromEntries(
    ["state", "due", "pay", "carrier", "field", "q", "sort"].map((key) => [key, params.get(key) ?? ""]),
  );
  const set = (changes: Record<string, string>) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (!("page" in changes)) next.delete("page");
      for (const [key, entry] of Object.entries(changes)) entry ? next.set(key, entry) : next.delete(key);
      return next;
    });
  const matching = filterToShip(list, value, now);
  const sorted =
    value.sort === "due_desc" ? [...matching].sort((a, b) => byDue(b, a))
      : value.sort === "new" ? [...matching].sort((a, b) => placed(b) - placed(a))
        : value.sort === "old" ? [...matching].sort((a, b) => placed(a) - placed(b))
          : matching;
  const page = Math.min(Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1), Math.max(1, Math.ceil(sorted.length / size)));
  return { value, set, list, now, matching: sorted, page, size, shown: sorted.slice((page - 1) * size, page * size) };
}
type Filters = ReturnType<typeof useToShipFilters>;

function Pills({ label, options, value, onChange }: { label: string; options: Array<readonly [string, string, number?]>; value: string; onChange: (value: string) => void }) {
  return (
    <div className="ship-pills" role="group" aria-label={label}>
      <span aria-hidden="true">{label}</span>
        {options.map(([key, text, count]) => (
          <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>
            {text}{count !== undefined && ` (${count})`}
          </button>
        ))}
    </div>
  );
}

/** `bulk` is the "Giao Hàng Loạt" page: carriers are pills and the search is folded away. */
export function ToShipFilterPanel({ filters, bulk = false }: { filters: Filters; bulk?: boolean }) {
  const { value, set, list, now } = filters;
  const [term, setTerm] = useState(value.q ?? ""),
    [field, setField] = useState(value.field || "code"),
    [carrier, setCarrier] = useState(value.carrier ?? "");
  useEffect(() => setTerm(value.q ?? ""), [value.q]);
  useEffect(() => setField(value.field || "code"), [value.field]);
  useEffect(() => setCarrier(value.carrier ?? ""), [value.carrier]);
  // Each row counts what its own choices would show with the other filters kept.
  const byState = filterToShip(list, value, now, "state"),
    byDueGroup = filterToShip(list, value, now, "due").map((item) => dueGroup(item.due, now));
  const byCarrier = filterToShip(list, value, now, "carrier");
  const [open, setOpen] = useState(!!value.q);
  const count = (group: string) => byDueGroup.filter((entry) => entry === group).length;
  const label = searchFields.find(([key]) => key === field)?.[1] ?? "";
  const active = !!(term || value.q || value.state || value.due || value.pay || value.carrier || carrier);
  return (
    <div className="ship-filters">
      <Pills label="Loại Đơn hàng" value={value.pay ?? ""} onChange={(pay) => set({ pay })} options={[["", "Tất cả"], ["COD", "COD"], ["PREPAID", "Đã trả trước"]]} />
      {!bulk && (
        <Pills
          label="Trạng thái đơn hàng"
          value={value.state ?? ""}
          onChange={(state) => set({ state })}
          options={[["", "Tất cả"], ["todo", "Chưa xử lý", byState.filter((item) => !item.processed).length], ["done", "Đã xử lý", byState.filter((item) => item.processed).length]]}
        />
      )}
      <Pills
        label="Hạn giao hàng"
        value={value.due ?? ""}
        onChange={(due) => set({ due })}
        options={[["", "Tất cả"], ["overdue", "Quá hạn giao hàng", count("overdue")], ["today", "Hạn giao hàng hôm nay", count("today")], ["tomorrow", "Hạn giao hàng ngày mai", count("tomorrow")]]}
      />
      {bulk && (
        <>
          <Pills
            label="Đơn vị vận chuyển"
            value={value.carrier ?? ""}
            onChange={(next) => set({ carrier: next })}
            options={[["", "Tất cả"], ...Object.entries(carrierNames).map(([key, text]) => [key, text, byCarrier.filter((item) => item.order.shipping_mode === key).length] as const)]}
          />
          <button type="button" className="ship-more" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Thu gọn bộ lọc" : "Mở rộng bộ lọc"} {open ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          </button>
        </>
      )}
      {(!bulk || open) && <form
        className="ship-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          set({ q: term.trim(), field: field === "code" ? "" : field, carrier });
        }}
      >
        <div className="ship-search-term">
          <select aria-label="Tìm theo" value={field} onChange={(event) => setField(event.target.value)}>
            {searchFields.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
          <input type="search" maxLength={200} aria-label={"Nhập " + label.toLowerCase()} placeholder={"Nhập " + label} value={term} onChange={(event) => setTerm(event.target.value)} />
        </div>
        {!bulk && <label className="ship-search-carrier">
          <span>Đơn vị vận chuyển</span>
          <select className="ship-select" value={carrier} onChange={(event) => setCarrier(event.target.value)}>
            <option value="">Tất cả ĐVVC</option>
            {Object.entries(carrierNames).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </label>}
        <Button type="submit" variant="secondary" className="ship-apply">Áp dụng</Button>
        <Button
          variant="secondary"
          disabled={!active}
          onClick={() => {
            setTerm("");
            setCarrier("");
            set({ q: "", field: "", carrier: "", state: "", due: "", pay: "" });
          }}
        >
          Đặt lại
        </Button>
      </form>}
    </div>
  );
}

export function SortSelect({ value, options, onChange }: { value: string; options: ReadonlyArray<readonly [string, string]>; onChange: (value: string) => void }) {
  return (
    <label className="ship-sort">
      <ArrowUpDown size={14} aria-hidden="true" />
      <span>Sắp xếp theo:</span>
      <select className="ship-select" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  );
}
export const ToShipSort = ({ filters }: { filters: Filters }) => (
  <SortSelect value={filters.value.sort ?? ""} options={sorts} onChange={(sort) => filters.set({ sort })} />
);

/** "‹ 1 2 ›" at the right end of the bar that stays at the bottom of a list. */
export function ShipPager({ page, size, total, onPage, onSize }: { page: number; size: number; total: number; onPage: (page: number) => void; onSize?: (size: number) => void }) {
  const last = Math.max(1, Math.ceil(total / size));
  if (!total) return null;
  const shown = Array.from({ length: last }, (_, i) => i + 1).filter((n) => last <= 7 || n === 1 || n === last || Math.abs(n - page) <= 2);
  return (
    <nav className="ship-pager" aria-label="Phân trang">
      <button type="button" aria-label="Trang trước" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
      {shown.map((n, i) => (
        <Fragment key={n}>
          {i > 0 && n - shown[i - 1] > 1 && <span aria-hidden="true">…</span>}
          <button type="button" aria-label={"Trang " + n} aria-current={n === page ? "page" : undefined} onClick={() => n !== page && onPage(n)}>{n}</button>
        </Fragment>
      ))}
      <button type="button" aria-label="Trang sau" disabled={page >= last} onClick={() => onPage(page + 1)}><ChevronRight size={16} aria-hidden="true" /></button>
      {onSize && (
        <select className="ship-select" aria-label="Số kiện mỗi trang" value={size} onChange={(event) => onSize(Number(event.target.value))}>
          {[20, 50, 100].map((n) => <option key={n} value={n}>{n} / Trang</option>)}
        </select>
      )}
    </nav>
  );
}
