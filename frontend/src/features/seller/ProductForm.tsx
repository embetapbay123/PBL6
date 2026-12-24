import { CheckCircle2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate, useParams, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";
import { ApiError, isUncertainMutation } from "../../api/client";
import { ErrorView, Loading } from "../../bootstrap/components";
import { useUnsavedChanges } from "../../components/useUnsavedChanges";
import { useConfirm } from "../../components/ConfirmDialog";
import { Button } from "../../components/ui/Button";
import { SellerPageHeader, SellerSaveBar } from "../../components/seller/SellerPage";
import { useStoreAccess } from "../../live/useLiveData";
import { AttributeFields, attributeProblemCodes, type AttributeDefinition } from "./AttributeFields";
import { useProductTypes } from "./useProductTypes";
import { parseVariantPrice } from "./variant-price";
import { ProductModerationNotice } from "./ProductModerationNotice";
import { COLOR_SUGGESTIONS, SAMPLE_IMAGE_PRESETS, SIZE_SUGGESTIONS, generateCleanSku, isSizeAxis } from "./product-create-helpers";
import "./product-form.css";

type Product = OperationOutputs["getOwnStoreProduct"];
type Variant = NonNullable<Product["variants"]>[number];
type SaleStatus = "DRAFT" | "ACTIVE" | "STOPPED";

/** One row of the classification table: a sellable SKU. */
type Row = {
  key: string;
  id?: string;
  /** Values on the type's classification axes, as strings. */
  values: Record<string, string>;
  /** The saved variant_values of an existing row (keeps _display_name and old keys). */
  saved?: Record<string, unknown>;
  sku: string;
  skuAuto: boolean;
  price: string;
  stock: string;
  status: "ACTIVE" | "STOPPED";
  isDefault: boolean;
  /** D-152/D-154: the stock this row was loaded with; a change is sent as typed − seen, guarded by its version. */
  stockSeen?: { quantity: number; version: number };
};

type Inventory = OperationOutputs["listStoreInventory"]["items"][number];

const signature = (axes: AttributeDefinition[], values: Record<string, unknown>) =>
  axes.map((axis) => String(values[axis.code] ?? "")).join("\u0001");
const rowLabel = (axes: AttributeDefinition[], row: Row) =>
  axes.map((axis) => row.values[axis.code]).filter(Boolean).join(" / ") ||
  String(row.saved?._display_name ?? "") ||
  "Mặc định";
/** Chips hold text; a NUMBER axis is sent as a number, like the saved rows. */
const typedValues = (axes: AttributeDefinition[], values: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(values).map(([code, value]) => {
      const axis = axes.find((item) => item.code === code);
      return [code, axis?.data_type.toUpperCase() === "NUMBER" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : value];
    }),
  );
const isStock = (value: string) => value === "" || /^\d{1,9}$/.test(value);
const stockNumber = (value: string) => (value.trim() === "" ? 0 : Number(value.trim()));

/** Rows for every combination of the chosen options; rows that already exist are kept as they are. */
function syncRows(
  axes: AttributeDefinition[],
  options: Record<string, string[]>,
  rows: Row[],
  title: string,
  /** D-227: unsaved rows taken out by unticking an option, kept by combination until the form is saved or left. */
  stash?: Map<string, Row>,
): Row[] {
  let combos: Record<string, string>[] = [{}];
  for (const axis of axes) {
    const values = options[axis.code] ?? [];
    // An optional axis with nothing chosen does not split the product.
    if (!values.length) continue;
    combos = combos.flatMap((combo) => values.map((value) => ({ ...combo, [axis.code]: value })));
  }
  const bySignature = new Map(rows.map((row) => [signature(axes, row.values), row]));
  const price = rows.find((row) => row.price)?.price ?? "";
  const next: Row[] = combos.map(
    (combo) =>
      bySignature.get(signature(axes, combo)) ?? stash?.get(signature(axes, combo)) ?? {
        key: crypto.randomUUID(),
        values: combo,
        sku: generateCleanSku(title || "SP", ...axes.map((axis) => combo[axis.code] ?? "")),
        skuAuto: true,
        price,
        stock: "",
        status: "ACTIVE",
        isDefault: false,
      },
  );
  // Saved rows never disappear here: a seller stops selling them instead.
  for (const row of rows) if (row.id && !next.includes(row)) next.push(row);
  if (stash) {
    for (const row of next) stash.delete(signature(axes, row.values));
    for (const row of rows) if (!row.id && !next.includes(row)) stash.set(signature(axes, row.values), row);
  }
  // Restoring a stashed row must not reintroduce a second default.
  const preferred = next.find(row => row.isDefault && rows.includes(row)) ?? next.find(row => row.isDefault) ?? next[0];
  return next.map(row => row.isDefault === (row === preferred) ? row : { ...row, isDefault: row === preferred });
}

function rowsFromProduct(axes: AttributeDefinition[], product: Product, inventory: Inventory[] | undefined): Row[] {
  return (product.variants ?? []).map((variant: Variant) => {
    const stock = inventory?.find((item) => item.variant_id === variant.id);
    return {
      key: variant.id ?? crypto.randomUUID(),
      id: variant.id,
      values: Object.fromEntries(
        axes
          .filter((axis) => variant.variant_values[axis.code] !== undefined)
          .map((axis) => [axis.code, String(variant.variant_values[axis.code])]),
      ),
      saved: variant.variant_values,
      sku: variant.sku,
      skuAuto: false,
      price: Number.isFinite(variant.price_vnd) ? String(variant.price_vnd) : "",
      stock: stock ? String(stock.quantity) : "",
      ...(stock ? { stockSeen: { quantity: stock.quantity, version: stock.version ?? 0 } } : {}),
      status: variant.status === "STOPPED" ? "STOPPED" : "ACTIVE",
      isDefault: !!variant.is_default,
    };
  });
}

function optionsFromRows(axes: AttributeDefinition[], rows: Row[]) {
  return Object.fromEntries(
    axes.map((axis) => [
      axis.code,
      [...new Set(rows.map((row) => row.values[axis.code]).filter((value): value is string => !!value))],
    ]),
  );
}

/** What still blocks saving, in the seller's words. */
function missingParts(input: {
  typeId: string;
  title: string;
  attributeDefinitions: AttributeDefinition[];
  attributes: Record<string, unknown>;
  axes: AttributeDefinition[];
  options: Record<string, string[]>;
  rows: Row[];
  status?: string;
}) {
  const missing: string[] = [];
  if (!input.typeId) missing.push("ngành hàng");
  if (!input.title.trim()) missing.push("tên sản phẩm");
  const bad = attributeProblemCodes(input.attributeDefinitions, input.attributes);
  for (const code of bad) {
    const definition = input.attributeDefinitions.find((d) => d.code === code);
    if (definition) missing.push(definition.name.toLowerCase());
  }
  for (const axis of input.axes)
    if (axis.required && !(input.options[axis.code] ?? []).length) missing.push(axis.name.toLowerCase());
  if (input.rows.some(row => row.status === "ACTIVE" &&
    attributeProblemCodes(input.axes, typedValues(input.axes, row.values)).length > 0))
    missing.push("thuộc tính phân loại hợp lệ");
  if (input.rows.some((row) => parseVariantPrice(row.price) === undefined)) missing.push("giá từng phân loại");
  if (input.rows.some((row) => !row.sku.trim())) missing.push("SKU");
  const skus = input.rows.map((row) => row.sku.trim().toUpperCase()).filter(Boolean);
  if (new Set(skus).size !== skus.length) missing.push("SKU không được trùng");
  if (input.rows.some((row) => !isStock(row.stock))) missing.push("số lượng kho");
  // D-154: clearing the stock of an existing SKU is not "0"; the Shop types 0 to empty it.
  if (input.rows.some((row) => row.stockSeen && row.stock.trim() === "")) missing.push("kho của phân loại đã có (nhập 0 nếu hết hàng)");
  // D-155: a product on sale needs a default classification that is itself on sale.
  if (input.status === "ACTIVE") {
    if (!input.rows.some((row) => row.status === "ACTIVE")) missing.push("ít nhất một phân loại đang bán");
    else if (input.rows.some((row) => row.isDefault && row.status !== "ACTIVE")) missing.push("chọn phân loại mặc định đang bán");
  }
  return missing;
}

/* ------------------------------------------------------------------ */
/* Guide and section tabs (desktop only)                               */
/* ------------------------------------------------------------------ */

function goToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ block: "start" });
}

/** What the product still needs, beside the form. Each line jumps to its section. */
function ProductFormGuide({ items }: { items: { done: boolean; label: string; target: string; optional?: boolean }[] }) {
  return (
    <aside className="pf-guide" aria-label="Gợi ý điền thông tin">
      <h2>Gợi ý điền thông tin</h2>
      <ul>
        {items.map((item) => (
          <li key={item.label} className={item.done ? "is-done" : undefined}>
            <button type="button" onClick={() => goToSection(item.target)}>
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{item.label}{item.optional && <small> · nên có</small>}{item.done && <span className="sr-only"> (đã xong)</span>}</span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

const formSections = [["product-general", "Thông tin cơ bản"], ["product-attributes", "Thông tin chi tiết"], ["product-variants", "Thông tin bán hàng"]] as const;
function ProductFormTabs({ details }: { details: boolean }) {
  const sections = formSections.filter(([id]) => details || id !== "product-attributes");
  const [active, setActive] = useState<string>(formSections[0][0]);
  useEffect(() => {
    const sync = () => {
      const passed = formSections.filter(([id]) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < 180);
      setActive(passed.at(-1)?.[0] ?? formSections[0][0]);
    };
    window.addEventListener("scroll", sync, { passive: true });
    return () => window.removeEventListener("scroll", sync);
  }, []);
  return (
    <nav className="pf-tabs" aria-label="Các phần của sản phẩm">
      {sections.map(([id, label]) => (
        <button key={id} type="button" aria-current={active === id || undefined} onClick={() => goToSection(id)}>{label}</button>
      ))}
    </nav>
  );
}

/* ------------------------------------------------------------------ */
/* Cards                                                               */
/* ------------------------------------------------------------------ */

function InfoCard(props: {
  typeId: string;
  onType?: (id: string) => void;
  typeName?: string;
  types: OperationOutputs["listProductTypes"]["items"] | undefined;
  title: string;
  onTitle: (value: string) => void;
  description: string;
  onDescription: (value: string) => void;
  attributeDefinitions: AttributeDefinition[];
  attributes: Record<string, unknown>;
  onAttributes: (value: Record<string, unknown>) => void;
  status?: SaleStatus;
  onStatus?: (value: SaleStatus) => void;
  disabled: boolean;
  /** Picture field, shown first in this section. */
  images: ReactNode;
}) {
  const [showDescription, setShowDescription] = useState(!!props.description);
  useEffect(() => {
    if (props.description) setShowDescription(true);
  }, [props.description]);
  return (<>
    <section className="pf-card" id="product-general" aria-labelledby="pf-info-title">
      <header className="pf-card-head">
        <h2 id="pf-info-title">Thông tin cơ bản</h2>
        {props.status && props.onStatus && (
          <label className="pf-status">
            Trạng thái bán
            <select
              value={props.status}
              disabled={props.disabled}
              onChange={(event) => props.onStatus!(event.target.value as SaleStatus)}
            >
              <option value="ACTIVE">Đang bán</option>
              <option value="DRAFT">Nháp</option>
              <option value="STOPPED">Dừng bán</option>
            </select>
          </label>
        )}
      </header>
      {props.images}
      <div className="pf-grid-2">
        {props.onType ? (
          <label>
            Ngành hàng *
            <select
              required
              value={props.typeId}
              disabled={props.disabled}
              onChange={(event) => props.onType!(event.target.value)}
            >
              <option value="">Chọn ngành hàng</option>
              {props.types
                ?.filter((type) => type.status !== "STOPPED")
                .map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name}
                  </option>
                ))}
            </select>
          </label>
        ) : (
          <div className="pf-readonly">
            <span>Ngành hàng</span>
            <strong>{props.typeName ?? "—"}</strong>
          </div>
        )}
        <label>
          <span className="pf-label-row">
            Tên sản phẩm *<small>{props.title.length}/200</small>
          </span>
          <input
            required
            aria-label="Tên sản phẩm"
            maxLength={200}
            value={props.title}
            disabled={props.disabled}
            placeholder="Tên sản phẩm + Thương hiệu + Model + Thông số kỹ thuật"
            onChange={(event) => props.onTitle(event.target.value)}
          />
        </label>
      </div>
      {showDescription ? (
        <label className="pf-description">
          Mô tả sản phẩm
          <textarea
            rows={3}
            maxLength={10000}
            value={props.description}
            disabled={props.disabled}
            placeholder="Chất liệu, cách chọn size, bảo quản"
            onChange={(event) => props.onDescription(event.target.value)}
          />
        </label>
      ) : (
        <button type="button" className="pf-link" disabled={props.disabled} onClick={() => setShowDescription(true)}>
          + Thêm mô tả
        </button>
      )}
    </section>
      {props.attributeDefinitions.length > 0 && (
        <section className="pf-card" id="product-attributes" aria-labelledby="pf-attributes-title">
          <header className="pf-card-head"><h2 id="pf-attributes-title">Thông tin chi tiết</h2></header>
          <div className="pf-attributes">
          <AttributeFields
            definitions={props.attributeDefinitions}
            values={props.attributes}
            onChange={props.onAttributes}
            disabled={props.disabled}
          />
          </div>
        </section>
      )}
  </>);
}

function ImagesCard(props: {
  images: { key: string; url: string }[];
  onAdd: (url: string) => Promise<boolean> | boolean;
  onRemove: (index: number) => void;
  onCover: (index: number) => void;
  disabled: boolean;
  note?: string;
}) {
  const [url, setUrl] = useState("");
  useUnsavedChanges(!!url.trim());
  const [problem, setProblem] = useState("");
  const [adding, setAdding] = useState(false);
  async function add(sample?: string) {
    if (adding || props.disabled) return;
    const lines = (sample ?? url).split(/\r?\n/).map(line => line.trim());
    const seen = new Set(props.images.map(image => image.url));
    for (const [i, line] of lines.entries()) {
      if (!line) continue;
      const prefix = "Dòng " + (i + 1) + " · ";
      if (!/^https?:\/\/\S+$/i.test(line) || !URL.canParse(line)) return setProblem(prefix + "Link ảnh không hợp lệ.");
      if (seen.has(line)) return setProblem(prefix + "Ảnh bị trùng.");
      if (seen.size >= 9) return setProblem(prefix + "Tối đa 9 ảnh.");
      seen.add(line);
    }
    setProblem("");
    setAdding(true);
    try {
      for (const [i, line] of lines.entries()) {
        if (!line) continue;
        if (!(await props.onAdd(line))) return;
        if (!sample) setUrl(lines.slice(i + 1).join("\n"));
      }
    } finally { setAdding(false); }
  }
  return (
    <div className="pf-field" id="product-images" role="group" aria-labelledby="pf-images-title">
      <span className="pf-field-label" id="pf-images-title">Hình ảnh sản phẩm</span>
      <div className="pf-field-body">
      <div className="pf-images">
        {props.images.map((image, index) => (
          <figure key={image.key} className={index === 0 ? "pf-image is-cover" : "pf-image"}>
            <img src={image.url} alt={`Ảnh sản phẩm ${index + 1}`} loading="lazy" />
            {index === 0 && <figcaption>Ảnh bìa</figcaption>}
            <div className="pf-image-actions">
              {index > 0 && (
                <button type="button" disabled={props.disabled} onClick={() => props.onCover(index)}>
                  Làm ảnh bìa
                </button>
              )}
              <button
                type="button"
                aria-label={`Bỏ ảnh sản phẩm ${index + 1}`}
                disabled={props.disabled}
                onClick={() => props.onRemove(index)}
              >
                Bỏ ảnh
              </button>
            </div>
          </figure>
        ))}
        {props.images.length === 0 && <p className="pf-empty">Chưa có ảnh. Thêm ít nhất một ảnh để khách nhận ra sản phẩm.</p>}
      </div>
      {props.images.length < 9 && (
        <div className="pf-image-add">
          <textarea rows={2}
            aria-label="Link ảnh"
            placeholder="Mỗi dòng một link ảnh https://…"
            value={url}
            disabled={adding || props.disabled}
            onChange={(event) => {
              setUrl(event.target.value);
              setProblem("");
            }}
          />
          <Button variant="secondary" disabled={adding || props.disabled || !url.trim()} onClick={() => void add()}>
            Thêm ảnh
          </Button>
          <details className="pf-samples">
            <summary>Ảnh mẫu</summary>
            <div className="pf-sample-options">
              {SAMPLE_IMAGE_PRESETS.map((preset) => (
                <Button key={preset.url} variant="secondary" size="sm" disabled={props.disabled || adding || props.images.some(i => i.url === preset.url)} onClick={() => void add(preset.url)}>
                  {props.images.some(i => i.url === preset.url) && "Đã chọn · "}
                  {preset.label.replace("Mẫu ", "")}
                </Button>
              ))}
            </div>
          </details>
        </div>
      )}
      {problem && <p className="pf-field-error" role="alert">{problem}</p>}
      {props.note && <p className="pf-note" role="status">{props.note}</p>}
      <p className="pf-image-count">Đã thêm {props.images.length}/9 ảnh. Ảnh đầu là ảnh bìa.</p>
      </div>
    </div>
  );
}

function OptionPicker(props: {
  axis: AttributeDefinition;
  selected: string[];
  locked: string[];
  onChange: (values: string[]) => void;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState("");
  const allowed = props.axis.allowed_values ?? [];
  const invalidNumber = props.axis.data_type.toUpperCase() === "NUMBER" && !!draft.trim() && !Number.isFinite(Number(draft));
  const toggle = (value: string) =>
    props.onChange(
      props.selected.includes(value)
        ? props.selected.filter((item) => item !== value)
        : allowed.length
          ? allowed.filter((item) => item === value || props.selected.includes(item))
          : [...props.selected, value],
    );
  const add = () => {
    if (invalidNumber) return;
    const value = draft.trim();
    if (value && !props.selected.includes(value)) props.onChange([...props.selected, value]);
    setDraft("");
  };
  return (
    <div className="pf-options" role="group" aria-label={`Chọn ${props.axis.name}`}>
      <span className="pf-options-name">{props.axis.name}</span>
      {allowed.length
        ? allowed.map((value) => {
            const on = props.selected.includes(value);
            const locked = on && props.locked.includes(value);
            return (
              <button
                key={value}
                type="button"
                className="pf-chip"
                aria-pressed={on}
                title={locked ? "Phân loại đã lưu: đổi sang Dừng bán trong bảng" : undefined}
                disabled={props.disabled || locked}
                onClick={() => toggle(value)}
              >
                {value}
              </button>
            );
          })
        : (
          <>
            {props.selected.map((value) => (
              <span key={value} className="pf-chip" aria-pressed="true">
                {value}
                {!props.locked.includes(value) && (
                  <button type="button" aria-label={`Bỏ ${value}`} disabled={props.disabled} onClick={() => toggle(value)}>
                    ×
                  </button>
                )}
              </span>
            ))}
            {(isSizeAxis(props.axis.name) ? SIZE_SUGGESTIONS : /màu/i.test(props.axis.name) ? COLOR_SUGGESTIONS : [])
              .filter((value) => !props.selected.includes(value))
              .slice(0, 6)
              .map((value) => (
                <button key={value} type="button" className="pf-chip" aria-pressed="false" disabled={props.disabled}
                  onClick={() => props.onChange([...props.selected, value])}>
                  {value}
                </button>
              ))}
            <input
              aria-invalid={invalidNumber || undefined}
              className="pf-chip-input"
              aria-label={`Thêm ${props.axis.name}`}
              placeholder="+ Thêm"
              value={draft}
              disabled={props.disabled}
              maxLength={60}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={add}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  add();
                }
              }}
            />
            {invalidNumber && <span role="alert" className="pf-field-error">{props.axis.name} phải là số.</span>}
          </>
        )}
    </div>
  );
}

function SkuField({row, label, rows, disabled, error, onChange}: {
  row: Row; rows: Row[]; label: string; disabled: boolean; error: unknown; onChange: (sku: string) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [suggestion, setSuggestion] = useState("");
  const conflict = error instanceof ApiError && error.code === "SKU_CONFLICT" &&
    error.details.some(item => (item as {field?:string} | null)?.field === "sku:" + row.sku.trim());
  useEffect(() => {
    setSuggestion("");
    if (!conflict || disabled) return;
    field.current?.focus();
    field.current?.select();
    const controller = new AbortController();
    async function suggest() {
      const prefix = row.sku.trim().slice(0, 196);
      const taken = new Set(rows.map(item => item.sku.trim().toUpperCase()));
      for (let page = 1; ; page++) {
        const result = await callOperation("listOwnStoreProducts", {query:{q:prefix,page,size:100}}, {signal:controller.signal});
        result.items.forEach(item => item.variants?.forEach(v => taken.add(v.sku.toUpperCase())));
        if (!result.items.length || result.page * result.size >= result.total) break;
      }
      for (let i = 2; i < 1000; i++) {
        if (!taken.has(prefix.toUpperCase() + "-" + i)) {
          if (!controller.signal.aborted) setSuggestion(prefix + "-" + i);
          break;
        }
      }
    }
    void suggest().catch(() => {});
    return () => controller.abort();
  }, [conflict, disabled, error, row.sku]);
  return <>
    <input aria-label={`SKU ${label}`} ref={field} maxLength={200} value={row.sku} disabled={disabled}
      aria-invalid={conflict} onChange={event => onChange(event.target.value)} />
    {conflict && <div role="alert" className="pf-field-error">SKU đã tồn tại. {suggestion &&
      !rows.some(item => item.sku.trim().toUpperCase() === suggestion.toUpperCase()) &&
      <button type="button" className="pf-link" onClick={() => onChange(suggestion)}>Dùng {suggestion}</button>}</div>}
  </>;
}

function SalesCard(props: {
  error: unknown;
  axes: AttributeDefinition[];
  options: Record<string, string[]>;
  lockedOptions: Record<string, string[]>;
  onOptions: (code: string, values: string[]) => void;
  rows: Row[];
  onRow: (key: string, patch: Partial<Row>) => void;
  onApplyAll: (price: string, stock: string) => void;
  canStock: boolean;
  stockNote: string;
  showStatus: boolean;
  onDefault?: (key: string) => void;
  stashed?: number;
  inventory?: Inventory[];
  disabled: boolean;
  typeChosen: boolean;
}) {
  const [allPrice, setAllPrice] = useState("");
  const [allStock, setAllStock] = useState("");
  const invalidPrice = allPrice !== "" && parseVariantPrice(allPrice) === undefined;
  const invalidStock = props.canStock && !isStock(allStock);
  if (!props.typeChosen)
    return (
      <section className="pf-card" id="product-variants" aria-labelledby="pf-sales-title">
        <header className="pf-card-head"><h2 id="pf-sales-title">Thông tin bán hàng</h2></header>
        <p className="pf-empty">Chọn ngành hàng để nhập giá, kho và phân loại.</p>
      </section>
    );
  return (
    <section className="pf-card" id="product-variants" aria-labelledby="pf-sales-title">
      <header className="pf-card-head">
        <h2 id="pf-sales-title">Thông tin bán hàng</h2>
        <small>{props.rows.length} phân loại</small>
      </header>
      {props.axes.map((axis) => (
        <OptionPicker
          key={axis.code}
          axis={axis}
          selected={props.options[axis.code] ?? []}
          locked={props.lockedOptions[axis.code] ?? []}
          disabled={props.disabled}
          onChange={(values) => props.onOptions(axis.code, values)}
        />
      ))}
      {props.rows.length > 1 && (
        <div className="pf-apply-all">

          <input aria-label="Giá cho tất cả phân loại" inputMode="numeric" placeholder="Giá (₫)" value={allPrice} aria-invalid={invalidPrice}
            disabled={props.disabled} onChange={(event) => setAllPrice(event.target.value)} />
          {invalidPrice && <small className="pf-field-error">Giá phải là số nguyên từ 0.</small>}
          {props.canStock && (
            <input aria-label="Kho cho tất cả phân loại" inputMode="numeric" placeholder="Kho" value={allStock} aria-invalid={invalidStock}
              disabled={props.disabled} onChange={(event) => setAllStock(event.target.value)} />
          )}
          {invalidStock && <small className="pf-field-error">Kho chỉ nhận 1 đến 9 chữ số.</small>}
          <Button
            variant="secondary"
            size="sm"
            disabled={props.disabled || invalidPrice || invalidStock || (!allPrice && (!props.canStock || !allStock))}
            onClick={() => {
              props.onApplyAll(allPrice, props.canStock ? allStock : "");
              setAllPrice("");
              setAllStock("");
            }}
          >
            Áp dụng cho {props.rows.length} phân loại
          </Button>
        </div>
      )}
      <div className="pf-table-wrap">
        <table className="pf-table" aria-label="Bảng phân loại">
          <thead>
            <tr>
              <th>Phân loại</th>
              <th>Giá (₫) *</th>
              <th>Kho</th>
              <th>SKU *</th>
              {props.showStatus && <th>Bán</th>}
              {props.showStatus && props.rows.length > 1 && <th>Mặc định</th>}
            </tr>
          </thead>
          <tbody>
            {props.rows.map((row) => {
              const label = rowLabel(props.axes, row);
              const inv = row.id ? props.inventory?.find((item) => item.variant_id === row.id) : undefined;
              const priceBad = row.price !== "" && parseVariantPrice(row.price) === undefined;
              return (
                <tr key={row.key} className={row.status === "STOPPED" ? "is-stopped" : undefined}>
                  <td>
                    {label}
                    {!row.id && props.showStatus && <small className="pf-new">Mới</small>}
                  </td>
                  <td>
                    <input aria-label={`Giá ${label}`} inputMode="numeric" value={row.price} disabled={props.disabled}
                      aria-invalid={priceBad || undefined}
                      onChange={(event) => props.onRow(row.key, { price: event.target.value })} />
                  </td>
                  <td>
                    {props.canStock ? (
                      <input aria-label={`Kho ${label}`} inputMode="numeric" placeholder="0" value={row.stock} disabled={props.disabled}
                        aria-invalid={!isStock(row.stock) || undefined}
                        onChange={(event) => props.onRow(row.key, { stock: event.target.value })} />
                    ) : (
                      <span>{inv ? inv.available_quantity : "—"}</span>
                    )}
                    {inv && inv.reserved_quantity > 0 && <small className="pf-cell-note">{inv.reserved_quantity} đang giữ cho đơn</small>}
                  </td>
                  <td>
                    <SkuField row={row} label={label} rows={props.rows} disabled={props.disabled} error={props.error}
                      onChange={sku => props.onRow(row.key, {sku, skuAuto:false})} />
                  </td>
                  {props.showStatus && (
                    <td>
                      <input type="checkbox" aria-label={`Đang bán ${label}`} checked={row.status === "ACTIVE"} disabled={props.disabled}
                        onChange={(event) => props.onRow(row.key, { status: event.target.checked ? "ACTIVE" : "STOPPED" })} />
                    </td>
                  )}
                  {props.showStatus && props.rows.length > 1 && (
                    <td>
                      <input type="radio" name="pf-default-variant" aria-label={`Mặc định ${label}`} checked={row.isDefault}
                        disabled={props.disabled || row.status !== "ACTIVE"}
                        onChange={() => props.onDefault?.(row.key)} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!!props.stashed && (
        <p className="pf-note">{props.stashed} dòng tạm bỏ. Chọn lại tùy chọn để khôi phục giá, kho và SKU đã nhập.</p>
      )}
      {props.stockNote && <p className="pf-note">{props.stockNote}</p>}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Stock writes                                                        */
/* ------------------------------------------------------------------ */

/** Sets each SKU's on-hand stock; returns how many writes failed. */
export async function writeStock(
  changes: { variantId: string; delta: number; version: number }[],
): Promise<number> {
  let failed = 0;
  for (const change of changes) {
    if (!change.delta) continue;
    try {
      await callOperation("adjustInventory", {
        body: {
          variant_id: change.variantId,
          delta_quantity: change.delta,
          // D-152: the reason follows the direction of the change.
          reason: change.delta > 0 ? "Nhập kho từ trang sản phẩm" : "Giảm kho từ trang sản phẩm",
          operation_id: crypto.randomUUID(),
          expected_version: change.version,
        },
      });
    } catch {
      failed++;
    }
  }
  return failed;
}

/* ------------------------------------------------------------------ */
/* Create                                                              */
/* ------------------------------------------------------------------ */

export function ProductCreatePage() {
  const {confirm,dialog} = useConfirm();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const access = useStoreAccess();
  const canStock = access.can("inventory.store.read_adjust");
  const types = useProductTypes();
  const [typeId, setTypeId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [attributes, setAttributes] = useState<Record<string, unknown>>({});
  const [images, setImages] = useState<{ key: string; url: string }[]>([]);
  const [options, setOptions] = useState<Record<string, string[]>>({});
  const latestOptions = useRef(options);
  latestOptions.current = options;
  const [rows, setRows] = useState<Row[]>([]);
  const stash = useRef(new Map<string, Row>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [uncertain, setUncertain] = useState(false);
  const [createdId, setCreatedId] = useState("");
  const [warning, setWarning] = useState("");
  const type = types.data?.find((item) => item.id === typeId);
  const axes = useMemo(() => type?.attribute_definitions.filter((d) => d.variant_axis) ?? [], [type]);
  const attributeDefinitions = useMemo(() => type?.attribute_definitions.filter((d) => !d.variant_axis) ?? [], [type]);

  function chooseType(id: string) {
    setTypeId(id);
    setAttributes({});
    const next = types.data?.find((item) => item.id === id);
    const nextAxes = next?.attribute_definitions.filter((d) => d.variant_axis) ?? [];
    // Start with one option per axis: a single-SKU product until the seller adds more.
    const nextOptions = Object.fromEntries(
      nextAxes.map((axis) => [axis.code, axis.allowed_values?.length ? [axis.allowed_values[0]] : []]),
    );
    setOptions(nextOptions);
    stash.current.clear();
    setRows(next ? syncRows(nextAxes, nextOptions, [], title) : []);
  }
  const initialized = useRef(false);
  useEffect(() => {
    if (initialized.current || !types.data?.length) return;
    initialized.current = true;
    const available = types.data.filter(item => item.status !== "STOPPED");
    if (!typeId && available.length === 1) chooseType(available[0].id!);
  }, [types.data, typeId]);
  // SKUs the seller has not typed follow the product name.
  useEffect(() => {
    setRows((current) =>
      current.map((row) =>
        row.skuAuto ? { ...row, sku: generateCleanSku(title || "SP", ...axes.map((axis) => row.values[axis.code] ?? "")) } : row,
      ),
    );
  }, [title, axes]);

  const dirty = !!(title || description || images.length || Object.keys(attributes).length || rows.length > 1 || rows.some(r => r.price || r.stock || !r.skuAuto));
  const release = useUnsavedChanges(dirty && !createdId && !uncertain);
  const missing = missingParts({ typeId, title, attributeDefinitions, attributes, axes, options, rows });
  const locked = busy || uncertain || !!createdId;

  async function save(status: "DRAFT" | "ACTIVE") {
    if (locked || missing.length || !type) return;
    setBusy(true);
    setError(undefined);
    try {
      const variants = rows.map((row) => ({
        sku: row.sku.trim(),
        price_vnd: parseVariantPrice(row.price)!,
        variant_values: { ...typedValues(axes, row.values), _display_name: rowLabel(axes, row) === "Mặc định" ? title.trim() : rowLabel(axes, row) },
        is_default: row.isDefault,
      }));
      const defaultRow = rows.find((row) => row.isDefault) ?? rows[0];
      const product = await callOperation("createProduct", {
        body: {
          product_type_id: typeId,
          title: title.trim(),
          description: description.trim() || undefined,
          attributes: { ...attributes, ...typedValues(axes, defaultRow?.values ?? {}) },
          variants,
          status,
        },
      });
      if (!product.id) throw new Error("Máy chủ không trả về mã sản phẩm. Kiểm tra lại danh sách sản phẩm.");
      setCreatedId(product.id);
      release();
      const problems: string[] = [];
      let failedImages = 0;
      for (const [position, image] of images.entries()) {
        try {
          await callOperation("addProductImage", { path: { id: product.id }, body: { image_url: image.url, position } });
        } catch {
          failedImages++;
        }
      }
      if (failedImages) problems.push(`${failedImages}/${images.length} ảnh chưa lưu được`);
      if (canStock) {
        const changes = rows.flatMap((row) => {
          const variant = product.variants?.find((item) => item.sku === row.sku.trim());
          return variant?.id ? [{ variantId: variant.id, delta: stockNumber(row.stock), version: 0 }] : [];
        });
        const failedStock = await writeStock(changes);
        if (failedStock) problems.push(`kho của ${failedStock} phân loại chưa nhập được`);
      }
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["products"] }),
        cache.invalidateQueries({ queryKey: ["own-store-products"] }),
        cache.invalidateQueries({ queryKey: ["store-inventory"] }),
        cache.invalidateQueries({ queryKey: ["seller-overview"] }),
      ]);
      if (problems.length) {
        setWarning(`Đã tạo “${title.trim()}”, nhưng ${problems.join(" và ")}. Mở trang sửa để làm lại phần này.`);
        return;
      }
      navigate("/seller/products", { replace: true, state: { notice: `Đã tạo sản phẩm “${title.trim()}”.` } });
    } catch (value) {
      if (value instanceof ApiError && ["INVALID_VARIANT_ATTRIBUTES", "INVALID_ATTRIBUTES", "INVALID_PRODUCT_TYPE"].includes(value.code))
        await types.refetch();
      if (isUncertainMutation(value)) setUncertain(true);
      setError(value);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pf-page">
      {dialog}
      <SellerPageHeader title="Thêm sản phẩm" back={{ to: "/seller/products", label: "Tất cả sản phẩm" }} />
      {types.isLoading && <Loading />}
      {types.error && <ErrorView error={types.error} onRetry={() => void types.refetch()} />}
      {error !== undefined && <ErrorView error={error} />}
      {uncertain && (
        <p role="alert" className="pf-alert">
          Chưa rõ sản phẩm đã được tạo hay chưa. Kiểm tra danh sách sản phẩm trước khi lưu lại để tránh tạo trùng.
        </p>
      )}
      {warning && createdId && (
        <div role="alert" className="pf-alert">
          <span>{warning}</span>
          <Link className="ui-button ui-button-primary" to={`/seller/products/${createdId}/edit`}>Mở trang sửa</Link>
        </div>
      )}
      <div className="pf-layout">
      <ProductFormGuide items={[
        { done: !!typeId, label: "Chọn ngành hàng", target: "product-general" },
        { done: !!title.trim(), label: "Nhập tên sản phẩm", target: "product-general" },
        { done: !!description.trim(), label: "Thêm mô tả", target: "product-general", optional: true },
        { done: images.length > 0, label: "Thêm ít nhất 1 ảnh", target: "product-images", optional: true },
        { done: rows.length > 0 && rows.every((row) => parseVariantPrice(row.price) !== undefined && isStock(row.stock)), label: "Nhập giá và kho", target: "product-variants" },
      ]} />
      <form onSubmit={(event) => { event.preventDefault(); void save("ACTIVE"); }}>
        <ProductFormTabs details={attributeDefinitions.length > 0} />
        <InfoCard
          images={<ImagesCard
          images={images}
          disabled={locked}
          onAdd={(url) => {
            setImages((current) => [...current, { key: crypto.randomUUID(), url }]);
            return true;
          }}
          onRemove={async index => {
            if (await confirm({title:"Bỏ ảnh sản phẩm?",description:"Ảnh sẽ được gỡ khỏi bản nháp.",confirmLabel:"Bỏ ảnh",danger:true}))
              setImages(current => current.filter((_, i) => i !== index));
          }}
          onCover={(index) => setImages((current) => [current[index], ...current.filter((_, i) => i !== index)])}
        />}
          typeId={typeId}
          onType={chooseType}
          types={types.data}
          title={title}
          onTitle={setTitle}
          description={description}
          onDescription={setDescription}
          attributeDefinitions={attributeDefinitions}
          attributes={attributes}
          onAttributes={setAttributes}
          disabled={locked}
        />
        <SalesCard error={error}
          axes={axes}
          options={options}
          lockedOptions={{}}
          onOptions={(code, values) => {
            const next = { ...latestOptions.current, [code]: values };
            latestOptions.current = next;
            setOptions(next);
            setRows(syncRows(axes, next, rows, title, stash.current));
          }}
          rows={rows}
          onRow={(key, patch) => setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)))}
          stashed={stash.current.size}
          onApplyAll={(price, stock) =>
            setRows((current) => current.map((row) => ({ ...row, ...(price ? { price } : {}), ...(stock ? { stock } : {}) })))
          }
          canStock={canStock}
          stockNote={canStock ? "" : "Bạn chưa có quyền nhập kho. Nhờ chủ Shop nhập kho sau khi tạo."}
          showStatus={false}
          disabled={locked}
          typeChosen={!!type}
        />
        <SellerSaveBar
          note={
            missing.length ? (
              <span className="pf-missing">Còn thiếu: {missing.join(", ")}</span>
            ) : (
              `${rows.length} phân loại · ${rows.reduce((sum, row) => sum + (isStock(row.stock) ? stockNumber(row.stock) : 0), 0)} sản phẩm trong kho`
            )
          }
        >
          <Link className="ui-button ui-button-secondary" to="/seller/products">Hủy</Link>
          <Button variant="secondary" disabled={locked || missing.length > 0} onClick={() => void save("DRAFT")}>
            Lưu nháp
          </Button>
          <Button type="submit" loading={busy} disabled={locked || missing.length > 0}>
            Lưu & Hiển thị
          </Button>
        </SellerSaveBar>
      </form>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Edit                                                                */
/* ------------------------------------------------------------------ */

function SavedStock({ product, axes, stock, canRead, error, retry }: {
  product: Product; axes: AttributeDefinition[]; stock?: Inventory[];
  canRead: boolean; error: unknown; retry: () => void;
}) {
  const active = (product.variants ?? []).filter(variant => variant.status === "ACTIVE");
  if (!active.length) return null;
  const byId = new Map(stock?.map(item => [item.variant_id, item]));
  const known = active.every(v => v.id && byId.has(v.id));
  const available = active.filter(v => (byId.get(v.id ?? "")?.available_quantity ?? 0) > 0);
  const invalid = active.filter(v => attributeProblemCodes(axes, v.variant_values ?? {}).length);
  return <section aria-label="Tình trạng phân loại đã lưu" className="pf-note">
    {invalid.map(v => <p role="alert" key={v.id}>Cần sửa thuộc tính phân loại của {v.sku}.</p>)}
    {!canRead ? <p>Nhờ chủ Shop hoặc nhân viên kho kiểm tra tồn theo SKU.</p>
      : error ? <ErrorView error={error} onRetry={retry} />
      : stock && <details>
          <summary>{known ? available.length + "/" + active.length + " phân loại đang bán còn tồn khả dụng" : "Chưa đủ số liệu kho"} · Xem theo SKU</summary>
          <ul>{active.map(v => {
            const label = axes.map(axis => v.variant_values?.[axis.code]).filter(value => value != null).join(" / ");
            return <li key={v.id}>
              <strong>{label || "Mặc định"}</strong> · SKU {v.sku} · Còn {byId.get(v.id ?? "")?.available_quantity ?? "chưa rõ"}{" "}
              {v.id && <Link className="underline" to={"/seller/inventory?variant_id="+v.id}>Kiểm kho</Link>}
            </li>;
          })}</ul>
        </details>}
  </section>;
}

export function ProductEditPage() {
  const { id = "" } = useParams();
  const location = useLocation();
  const cache = useQueryClient();
  const access = useStoreAccess();
  const canStock = access.can("inventory.store.read_adjust");
  const { confirm, dialog } = useConfirm();
  const candidate = location.state?.returnTo;
  const returnTo = typeof candidate === "string" && /^\/seller\/products(?:\?|$)/.test(candidate) ? candidate : "/seller/products";
  const product = useQuery({
    queryKey: ["own-store-product", id],
    queryFn: () => callOperation("getOwnStoreProduct", { path: { id } }),
    enabled: !!id,
    refetchOnWindowFocus: false,
  });
  const inventory = useQuery({
    queryKey: ["store-inventory", "product-form", id],
    queryFn: () => callOperation("listStoreInventory", { query: { product_id: id, size: 100 } }),
    enabled: !!id && access.can("inventory.store.read_adjust"),
    refetchOnWindowFocus: false,
  });
  const types = useProductTypes();
  const type = types.data?.find((item) => item.id === product.data?.product_type_id);
  const axes = useMemo(() => type?.attribute_definitions.filter((d) => d.variant_axis) ?? [], [type]);
  const attributeDefinitions = useMemo(() => type?.attribute_definitions.filter((d) => !d.variant_axis) ?? [], [type]);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<SaleStatus>("DRAFT");
  const [attributes, setAttributes] = useState<Record<string, unknown>>({});
  const [options, setOptions] = useState<Record<string, string[]>>({});
  const latestOptions = useRef(options);
  latestOptions.current = options;
  const [rows, setRows] = useState<Row[]>([]);
  const stash = useRef(new Map<string, Row>());
  const [baseline, setBaseline] = useState("");
  const [loadedVersion, setLoadedVersion] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [imageNote, setImageNote] = useState("");
  const [notice, setNotice] = useState("");
  const [needsReload, setNeedsReload] = useState(false);
  const snapshot = (value: unknown) => JSON.stringify(value);
  const formState = { title, description, status, attributes, rows: rows.map(({ key: _key, skuAuto: _auto, ...rest }) => rest) };
  const dirty = !!baseline && snapshot(formState) !== baseline;
  const release = useUnsavedChanges(dirty);

  function load(fresh: Product, stock: Inventory[] | undefined) {
    stash.current.clear();
    const freshRows = rowsFromProduct(axes, fresh, stock);
    const freshAttributes = Object.fromEntries(
      Object.entries(fresh.attributes ?? {}).filter(([code]) => !axes.some((axis) => axis.code === code)),
    );
    setTitle(fresh.title);
    setDescription(fresh.description ?? "");
    setStatus((fresh.status ?? "DRAFT") as SaleStatus);
    setAttributes(freshAttributes);
    setRows(freshRows);
    setOptions(optionsFromRows(axes, freshRows));
    setLoadedVersion(fresh.version);
    setBaseline(
      snapshot({
        title: fresh.title,
        description: fresh.description ?? "",
        status: (fresh.status ?? "DRAFT") as SaleStatus,
        attributes: freshAttributes,
        rows: freshRows.map(({ key: _key, skuAuto: _auto, ...rest }) => rest),
      }),
    );
    setNeedsReload(false);
  }
  const ready = !!product.data && !!type && (!canStock || !!inventory.data || !!inventory.error);
  useEffect(() => {
    // A successful PATCH updates the cache before reload restores the form baseline.
    if (busy || !ready || !product.data) return;
    if (loadedVersion === undefined) load(product.data, inventory.data?.items);
    else if (product.data.version !== loadedVersion && dirty) setNeedsReload(true);
    else if (product.data.version !== loadedVersion) load(product.data, inventory.data?.items);
    else if (inventory.data && rows.some(row => row.id && !row.stockSeen && inventory.data.items.some(item => item.variant_id === row.id))) {
      // A retry can supply stock after the form was initialized without it.
      if (!dirty) load(product.data, inventory.data.items);
      else setRows(current => current.map(row => {
        const item = inventory.data.items.find(stock => stock.variant_id === row.id);
        if (!item || row.stockSeen || row.stock.trim()) return row;
        return {...row, stock: String(item.quantity), stockSeen: {quantity: item.quantity, version: item.version ?? 0}};
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, ready, product.data?.version, inventory.data]);
  // Links like #product-images jump to that card.
  const jumped = useRef(false);
  useEffect(() => {
    if (!ready || jumped.current || !location.hash.startsWith("#product-")) return;
    jumped.current = true;
    requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" }));
  }, [ready, location.hash]);

  const savedOptions = useMemo(
    () => optionsFromRows(axes, rows.filter((row) => row.id)),
    [axes, rows],
  );
  const missing = missingParts({ typeId: product.data?.product_type_id ?? "", title, attributeDefinitions, attributes, axes, options, rows, status });

  async function reload() {
    const [fresh, stock] = await Promise.all([product.refetch(), canStock ? inventory.refetch() : Promise.resolve(undefined)]);
    if (fresh.data) load(fresh.data, stock?.data?.items);
    setError(undefined);
  }

  async function save() {
    if (!product.data || busy || needsReload || missing.length || loadedVersion === undefined) return;
    setBusy(true);
    setError(undefined);
    setNotice("");
    try {
      const variants = rows.map((row) => ({
        ...(row.id ? { id: row.id } : {}),
        sku: row.sku.trim(),
        price_vnd: parseVariantPrice(row.price)!,
        // Saved rows keep their values exactly as stored; only new rows are built from chips.
        variant_values: row.id ? (row.saved ?? {}) : { ...typedValues(axes, row.values), _display_name: rowLabel(axes, row) },
        is_default: row.isDefault,
        status: row.status,
      }));
      const updated = await callOperation("updateProduct", {
        path: { id },
        body: {
          title: title.trim(),
          description,
          status,
          attributes: { ...(product.data.attributes ?? {}), ...attributes },
          variants,
          expected_version: loadedVersion,
        },
      });
      release();
      let failedStock = 0;
      if (canStock) {
        const changes = rows.flatMap((row) => {
          const variant = updated.variants?.find((item) => item.sku === row.sku.trim());
          if (!variant?.id || (row.id && !row.stockSeen && !row.stock.trim())) return [];
          if (row.stockSeen) {
            // Unchanged text never writes, even if stock moved meanwhile (an order, a return).
            if (row.stock.trim() === String(row.stockSeen.quantity)) return [];
            return [{ variantId: variant.id, delta: stockNumber(row.stock) - row.stockSeen.quantity, version: row.stockSeen.version }];
          }
          const current = inventory.data?.items.find((item) => item.variant_id === variant.id);
          const before = current?.quantity ?? 0;
          return [{ variantId: variant.id, delta: stockNumber(row.stock) - before, version: current?.version ?? 0 }];
        });
        failedStock = await writeStock(changes);
      }
      cache.setQueryData(["own-store-product", id], updated);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["products"] }),
        cache.invalidateQueries({ queryKey: ["own-store-products"] }),
        cache.invalidateQueries({ queryKey: ["store-inventory"] }),
      ]);
      await reload();
      setNotice(failedStock ? `Đã lưu sản phẩm, nhưng kho của ${failedStock} phân loại chưa cập nhật được. Kiểm tra lại cột Kho.` : "Đã lưu sản phẩm.");
    } catch (value) {
      if (value instanceof ApiError && ["INVALID_VARIANT_ATTRIBUTES", "INVALID_ATTRIBUTES", "INVALID_PRODUCT_TYPE"].includes(value.code))
        await types.refetch();
      if (isUncertainMutation(value) || (value instanceof ApiError && value.code === "VERSION_CONFLICT")) setNeedsReload(true);
      setError(value);
    } finally {
      setBusy(false);
    }
  }

  async function imageAction(run: () => Promise<unknown>, done: string) {
    setImageBusy(true);
    setImageNote("");
    setError(undefined);
    try {
      await run();
      const fresh = await product.refetch();
      if (fresh.error) throw fresh.error;
      await cache.invalidateQueries({ queryKey: ["products"] });
      setImageNote(done);
      return true;
    } catch (value) {
      if (value instanceof ApiError && value.code === "IMAGE_ORDER_CONFLICT") await product.refetch();
      setError(value);
      return false;
    } finally {
      setImageBusy(false);
    }
  }

  if (product.isLoading || types.isLoading) return <Loading />;
  if (product.error || !product.data)
    return (
      <div className="pf-page">
        <SellerPageHeader title="Sửa sản phẩm" back={{ to: returnTo, label: "Tất cả sản phẩm" }} />
        <ErrorView error={product.error ?? new Error("Không tải được sản phẩm.")} onRetry={() => void product.refetch()} />
      </div>
    );
  const data = product.data;
  const images = (data.images ?? []).map((image) => ({ key: image.id, url: image.image_url }));
  const locked = busy || imageBusy;

  return (
    <div className="pf-page seller-product-editor">
      <SellerPageHeader
        title="Sửa sản phẩm"
        description={data.title}
        back={{ to: returnTo, label: "Tất cả sản phẩm" }}
        actions={data.status === "ACTIVE" && data.moderation_status !== "HIDDEN" ? (
          <a className="ui-button ui-button-secondary" href={`/products/${data.id}`} target="_blank" rel="noreferrer">Xem trên trang Shop</a>
        ) : undefined}
      />
      <ProductModerationNotice product={data} />
      {type && <SavedStock product={data} axes={axes} stock={inventory.data?.items} canRead={canStock}
        error={inventory.error} retry={() => void inventory.refetch()} />}
      {!type && !types.isLoading && (
        <p role="alert" className="pf-alert">Không đọc được ngành hàng của sản phẩm. Nhờ Admin kiểm tra cấu hình; vẫn đổi được trạng thái bán.</p>
      )}
      {error !== undefined && <ErrorView error={error} />}
      {needsReload && (
        <p role="alert" className="pf-alert">
          Sản phẩm vừa được thay đổi ở nơi khác hoặc chưa rõ kết quả lưu. Tải lại để xem bản mới nhất; thay đổi chưa lưu ở đây sẽ bị bỏ.{" "}
          <Button variant="secondary" size="sm" onClick={() => void reload()}>Tải lại sản phẩm</Button>
        </p>
      )}
      <div className="pf-layout">
      <ProductFormGuide items={[
        { done: !!data.product_type_id, label: "Chọn ngành hàng", target: "product-general" },
        { done: !!title.trim(), label: "Nhập tên sản phẩm", target: "product-general" },
        { done: !!description.trim(), label: "Thêm mô tả", target: "product-general", optional: true },
        { done: images.length > 0, label: "Thêm ít nhất 1 ảnh", target: "product-images", optional: true },
        { done: rows.length > 0 && rows.every((row) => parseVariantPrice(row.price) !== undefined && isStock(row.stock)), label: "Nhập giá và kho", target: "product-variants" },
      ]} />
      <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <ProductFormTabs details={attributeDefinitions.length > 0} />
        <InfoCard
          images={<ImagesCard
          images={images}
          disabled={locked}
          note={imageNote}
          onAdd={(url) => imageAction(() => callOperation("addProductImage", { path: { id }, body: { image_url: url } }), "Đã thêm ảnh.")}
          onRemove={(index) => {
            void (async () => {
              const ok = await confirm({ title: "Bỏ ảnh sản phẩm?", description: `Ảnh ${index + 1} sẽ được gỡ khỏi sản phẩm.`, confirmLabel: "Bỏ ảnh", danger: true });
              if (ok) await imageAction(() => callOperation("removeProductImage", { path: { id, image_id: data.images![index].id } }), "Đã bỏ ảnh.");
            })();
          }}
          onCover={(index) => {
            const ids = (data.images ?? []).map((image) => image.id);
            const order = [ids[index], ...ids.filter((_, i) => i !== index)];
            void imageAction(() => callOperation("reorderProductImages", { path: { id }, body: { expected_image_ids: ids, image_ids: order } }), "Đã đổi ảnh bìa.");
          }}
        />}
          typeId={data.product_type_id}
          typeName={type?.name}
          types={types.data}
          title={title}
          onTitle={setTitle}
          description={description}
          onDescription={setDescription}
          attributeDefinitions={attributeDefinitions}
          attributes={attributes}
          onAttributes={setAttributes}
          status={status}
          onStatus={setStatus}
          disabled={locked || !ready}
        />
        <SalesCard error={error}
          axes={axes}
          options={options}
          lockedOptions={savedOptions}
          onOptions={(code, values) => {
            const next = { ...latestOptions.current, [code]: values };
            latestOptions.current = next;
            setOptions(next);
            setRows(syncRows(axes, next, rows, title, stash.current));
          }}
          rows={rows}
          onRow={(key, patch) => setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)))}
          stashed={stash.current.size}
          onApplyAll={(price, stock) =>
            setRows((current) => current.map((row) => ({ ...row, ...(price ? { price } : {}), ...(stock ? { stock } : {}) })))
          }
          canStock={canStock && !inventory.error}
          stockNote={
            canStock
              ? inventory.error
                ? "Chưa đọc được kho. Cột Kho chỉ để xem; nhập kho ở trang Tồn kho."
                : "Kho là số hàng đang có; lưu sẽ ghi phần chênh lệch vào lịch sử kho."
              : "Bạn chưa có quyền nhập kho."
          }
          showStatus
          onDefault={(key) => setRows((current) => current.map((row) => ({ ...row, isDefault: row.key === key })))}
          inventory={inventory.data?.items}
          disabled={locked || !ready || needsReload}
          typeChosen={!!type}
        />
        <SellerSaveBar
          note={
            missing.length ? (
              <span className="pf-missing">Còn thiếu: {missing.join(", ")}</span>
            ) : notice ? (
              <span role="status">{notice}</span>
            ) : dirty ? (
              "Có thay đổi chưa lưu"
            ) : (
              "Không có thay đổi"
            )
          }
        >
          <Button variant="secondary" disabled={!dirty || locked} onClick={() => product.data && load(product.data, inventory.data?.items)}>
            Bỏ thay đổi
          </Button>
          <Button type="submit" loading={busy} disabled={!dirty || locked || needsReload || missing.length > 0}>
            Lưu thay đổi
          </Button>
        </SellerSaveBar>
      </form>
      </div>
      {dialog}
    </div>
  );
}

