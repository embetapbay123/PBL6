import { FormEvent, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useUnsavedChanges } from "../../components/useUnsavedChanges";
import { ApiError, isUncertainMutation } from "../../api/client";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";
import { ErrorView, Loading } from "../../bootstrap/components";
import { AttributeFields, unknownAttributeKeys } from "./AttributeFields";
import { useProductTypes } from "./useProductTypes";
import { Button } from "../../components/ui/Button";
import { variantLabel } from "../../components/variant-identity";
import { parseVariantPrice } from "./variant-price";

type Product = OperationOutputs["getOwnStoreProduct"];
type Variant = NonNullable<Product["variants"]>[number];

/** The API treats the variants array as a complete replacement: always send every loaded row. */
export function VariantEditor({
  product,
  reload,
}: {
  product: Product;
  reload: () => Promise<Product>;
}) {
  const cache = useQueryClient();
  const types = useProductTypes();
  const type = types.data?.find((item) => item.id === product.product_type_id),
    axes =
      type?.attribute_definitions.filter(
        (definition) => definition.variant_axis,
      ) ?? [];
  const [variants, setVariants] = useState<Variant[]>(
    () => product.variants ?? [],
  );
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState("");
  const [bulkPrice, setBulkPrice] = useState("");
  const [baseVersion, setBaseVersion] = useState(product.version),
    [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);
  const historical = (variant: Variant) =>
    variant.status === "STOPPED" &&
    JSON.stringify(variant.variant_values) ===
      JSON.stringify(
        product.variants?.find((v) => v.id === variant.id)?.variant_values,
      );
  const invalidLegacy = variants.some(
    (v) =>
      !historical(v) && unknownAttributeKeys(axes, v.variant_values).length > 0,
  );
  const invalidPrices = variants.some(row => !Number.isSafeInteger(row.price_vnd) || row.price_vnd < 0);
  const draftBulkPrice = parseVariantPrice(bulkPrice);
  const changedPrices = variants.filter((row, index) =>
    Number.isSafeInteger(row.price_vnd) && row.price_vnd >= 0 && row.price_vnd !== product.variants?.[index]?.price_vnd,
  ).length;
  useEffect(() => {
    if (product.version === baseVersion) return;
    if (dirty) setConflict(true);
    else {
      setVariants(product.variants ?? []);
      setBaseVersion(product.version);
    }
  }, [product.version, product.variants, baseVersion, dirty]);
  function change(index: number, patch: Partial<Variant>) {
    setDirty(true);
    setNotice("");
    setVariants((current) =>
      current.map((variant, i) =>
        i === index ? { ...variant, ...patch } : variant,
      ),
    );
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (
      !product.id ||
      baseVersion === undefined ||
      !dirty ||
      busy ||
      conflict ||
      !type ||
      !!types.error ||
      types.isFetching ||
      invalidLegacy || invalidPrices
    )
      return;
    setBusy(true);
    setError(undefined);
    setNotice("");
    try {
      const updated = await callOperation("updateProduct", {
        path: { id: product.id },
        body: { expected_version: baseVersion, variants },
      });
      setBaseVersion(updated.version);
      setDirty(false);
      setVariants(updated.variants ?? []);
      cache.setQueryData(["own-store-product", product.id], updated);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["products"] }),
        cache.invalidateQueries({ queryKey: ["own-store-products"] }),
      ]);
      setNotice("Đã lưu biến thể.");
    } catch (value) {
      setError(value);
      if (
        value instanceof ApiError &&
        ["INVALID_VARIANT_ATTRIBUTES", "INVALID_PRODUCT_TYPE"].includes(
          value.code,
        )
      )
        await types.refetch();
      if (
        isUncertainMutation(value) ||
        (value instanceof ApiError && value.code === "VERSION_CONFLICT")
      )
        setConflict(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="boot-card" aria-labelledby="variant-editor-title">
      <h2 id="variant-editor-title">Chỉnh sửa biến thể</h2>
      {types.isPending && <Loading />}
      {!types.isPending && !types.error && !type && (
        <p role="alert">
          Không đọc được loại sản phẩm hiện hành. Nhờ Admin kiểm tra cấu hình;
          vẫn có thể dừng bán ở Thông tin chung.
        </p>
      )}
      {error !== undefined && <ErrorView error={error} />}
      {conflict && (
        <div>
          <p>Dữ liệu đã thay đổi. Tải lại trước khi chỉnh sửa tiếp. Các thay đổi chưa lưu sẽ bị bỏ.</p>
          <Button variant="secondary" disabled={busy} onClick={() => {
            setBusy(true);
            void reload().then(fresh => {
              setVariants(fresh.variants ?? []);
              setBaseVersion(fresh.version);
              setDirty(false);
              setBulkPrice("");
              setError(undefined);
              setConflict(false);
            }).catch(setError).finally(() => setBusy(false));
          }}>Tải lại dữ liệu</Button>
        </div>
      )}
      {types.error && <ErrorView error={types.error} onRetry={() => void types.refetch()} />}
      {notice && <p role="status">{notice}</p>}
      {!variants.length ? (
        <p>Chưa có biến thể để chỉnh sửa.</p>
      ) : (
        <form
          onSubmit={save}
          onInvalidCapture={(e) => {
            const details = (e.target as HTMLElement).closest("details");
            if (details) details.open = true;
          }}
        >
          <p>
            Thay đổi áp dụng cho toàn bộ danh sách. Biến thể dừng bán vẫn được
            giữ để bảo toàn lịch sử đơn hàng.
          </p>
          <fieldset
            className="variant-bulk-price"
            disabled={
              busy || conflict || !type || !!types.error || types.isFetching
            }
          >
            <legend>Đổi giá nhanh</legend>
            <label>
              Giá cho các phân loại đang bán (VNĐ)
              <input
                type="text"
                inputMode="numeric"
                aria-invalid={bulkPrice !== "" && draftBulkPrice === undefined ? true : undefined}
                value={bulkPrice}
                onChange={(event) => setBulkPrice(event.target.value)}
              />
              {bulkPrice !== "" && draftBulkPrice === undefined && <small>Nhập số tiền nguyên từ 0 ₫.</small>}
            </label>
            <Button
              variant="secondary"
              disabled={
                draftBulkPrice === undefined ||
                !variants.some(row => row.status !== "STOPPED" && row.price_vnd !== draftBulkPrice)
              }
              onClick={() => {
                if (draftBulkPrice === undefined) return;
                setVariants((current) =>
                  current.map((row) =>
                    row.status === "STOPPED"
                      ? row
                      : { ...row, price_vnd: draftBulkPrice },
                  ),
                );
                setDirty(true);
                setNotice("");
              }}
            >
              Áp giá vào bản nháp
            </Button>
          </fieldset>
          {dirty && (
            <div className="variant-save-toolbar">
              <p role="status">{changedPrices > 0 && `${changedPrices} phân loại đã đổi giá · `}Chưa lưu</p>
              <Button type="submit" loading={busy}
                disabled={conflict || baseVersion === undefined || !type || !!types.error || types.isFetching || invalidLegacy || invalidPrices}>
                {busy ? "Đang lưu…" : "Lưu biến thể"}
              </Button>
            </div>
          )}
          {dirty && invalidPrices && <p className="variant-inline-error">Kiểm tra giá từng phân loại. Giá phải là số nguyên từ 0 ₫.</p>}
          {variants.map((variant, index) => (
            <details className="variant-accordion" key={variant.id ?? index}>
              <summary>
                <strong>
                  {variantLabel(variant.variant_values)}
                </strong>
                <span>
                  {variant.sku} · {Number.isNaN(variant.price_vnd) ? "Chưa nhập giá" : `${variant.price_vnd.toLocaleString("vi-VN")} ₫`}
                  · {variant.status === "STOPPED" ? "Dừng bán" : "Đang bán"}
                </span>
              </summary>
              <fieldset
                disabled={
                  busy || conflict || !type || !!types.error || types.isFetching
                }
                key={variant.id ?? index}
                className="seller-variant-fields"
              >
                <legend>Biến thể {index + 1}</legend>
                <label>
                  SKU
                  <input
                    required
                    maxLength={200}
                    value={variant.sku}
                    onChange={(event) =>
                      change(index, { sku: event.target.value })
                    }
                  />
                </label>
                <label>
                  Giá bán (VNĐ)
                  <input
                    required
                    type="number"
                    min="0"
                    max={Number.MAX_SAFE_INTEGER}
                    step="1"
                    value={Number.isNaN(variant.price_vnd) ? "" : variant.price_vnd}
                    onChange={(event) => {
                      const value = event.target.value;
                      change(index, { price_vnd: value === "" ? Number.NaN : Number(value) });
                    }}
                  />
                </label>
                <label>
                  Trạng thái
                  <select
                    value={variant.status ?? "ACTIVE"}
                    onChange={(event) =>
                      change(index, { status: event.target.value })
                    }
                  >
                    <option value="ACTIVE">Đang bán</option>
                    <option value="STOPPED">Dừng bán</option>
                  </select>
                </label>
                <label>
                  <input
                    type="radio"
                    name="default-variant"
                    checked={!!variant.is_default}
                    onChange={() => {
                      setDirty(true);
                      setNotice("");
                      setVariants((current) =>
                        current.map((item, i) => ({
                          ...item,
                          is_default: i === index,
                        })),
                      );
                    }}
                  />{" "}
                  Biến thể mặc định
                </label>
                <AttributeFields
                  definitions={axes}
                  values={variant.variant_values}
                  onChange={(values) =>
                    change(index, { variant_values: values })
                  }
                  disabled={busy || conflict}
                  preserveHistorical={historical(variant)}
                />
                {!axes.length &&
                  !Object.keys(variant.variant_values).length && (
                    <p>Biến thể chưa có thuộc tính.</p>
                  )}
              </fieldset>
            </details>
          ))}
        </form>
      )}
    </section>
  );
}
