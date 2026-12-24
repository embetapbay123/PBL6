import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleX, Info, TicketX } from "lucide-react";
import { ApiError } from "../../api/client";
import { callOperation } from "../../api/operations";
import { Modal } from "../../components/Modal";
import { ErrorView, Loading, Pagination } from "../../bootstrap/components";
import { VoucherTicket } from "../../components/VoucherTicket";
import type {OperationInputs, OperationOutputs} from "../../api/operations.generated";

const money = (n: number) => n.toLocaleString("vi-VN") + "₫";

export interface SelectedVouchers {
  platform_voucher_code?: string;
  store_vouchers?: Record<string, string>; // store_id -> voucher_code
}

export function VoucherPicker({
  storeIds,
  onPick,
  onClose,
  initialVouchers,
  selection,
  storeId,
}: {
  storeIds: string[];
  onPick: (vouchers: SelectedVouchers, result: OperationOutputs['suggestCheckoutVouchers']) => void | boolean | Promise<void | boolean>;
  onClose: () => void;
  initialVouchers?: SelectedVouchers;
  selection: OperationInputs['suggestCheckoutVouchers']['body'];
  /** Set to choose the voucher of one Shop. Without it the dialog lists the marketplace vouchers. */
  storeId?: string;
}) {
  const [page, setPage] = useState(1);
  const shop = useQuery({
    queryKey: ["public-store", storeId], enabled: !!storeId, retry: false,
    queryFn: () => callOperation("getPublicStore", { path: { id: storeId! } }),
  });
  const title = storeId ? (shop.data?.name?.trim() || "Shop") + " Voucher" : "Chọn PBL6 Voucher";
  const [inputCode, setInputCode] = useState("");
  const [selectedPlatformCode, setSelectedPlatformCode] = useState<string>(
    initialVouchers?.platform_voucher_code ?? ""
  );
  const [selectedStoreVouchers, setSelectedStoreVouchers] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(initialVouchers?.store_vouchers ?? {}).filter(([id]) => storeIds.includes(id)))
  );
  const [inputNotice, setInputNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [resolvedContext, setResolvedContext] = useState('');
  const [result, setResult] = useState<OperationOutputs['suggestCheckoutVouchers'] | null>(null);
  const currentSelection = {platform_voucher_code: selectedPlatformCode || undefined, store_vouchers: selectedStoreVouchers};
  /** Goods total from the last answer; it does not depend on the picked vouchers, so tickets keep their order while a pick is checked. */
  const [goods, setGoods] = useState<{context: string; total: number}>();
  const chosen = useRef(currentSelection);
  chosen.current = currentSelection;
  const dirty = useRef(selection.mode === 'MANUAL' || Boolean(selectedPlatformCode || Object.keys(selectedStoreVouchers).length));
  const {mode: _mode, code: _code, store_vouchers: _stores, platform_voucher_code: _platform, ...baseSelection} = selection;
  const contextKey = JSON.stringify(baseSelection);
  const latestContext = useRef(contextKey);
  latestContext.current = contextKey;
  const flight = useRef<AbortController | null>(null);
  const lastRequest = useRef<{mode: 'AUTO' | 'MANUAL'; vouchers: SelectedVouchers; code?: string}>({mode: 'AUTO', vouchers: {}});
  const run = useCallback(async (mode: 'AUTO' | 'MANUAL', vouchers: SelectedVouchers, code?: string) => {
    lastRequest.current = {mode, vouchers, code};
    flight.current?.abort();
    const controller = new AbortController();
    flight.current = controller;
    setPending(true);
    setError(null);
    setCodeError(null);
    // A rejected code leaves the current pick and its saving as they were.
    if (!code) setResult(null);
    try {
      const response = await callOperation('suggestCheckoutVouchers', {
        body: {...JSON.parse(contextKey), ...vouchers, mode, ...(code ? {code} : {})},
      }, {signal: controller.signal});
      if (controller.signal.aborted || latestContext.current !== contextKey) return null;
      setSelectedPlatformCode(response.selected.platform_voucher_code ?? '');
      setSelectedStoreVouchers(response.selected.store_vouchers ?? {});
      chosen.current = {platform_voucher_code: response.selected.platform_voucher_code, store_vouchers: response.selected.store_vouchers ?? {}};
      setResult(response);
      setGoods({context: contextKey, total: response.goods_total_vnd});
      setResolvedContext(contextKey);
      return response;
    } catch (cause) {
      if (!controller.signal.aborted && latestContext.current === contextKey)
        (code && cause instanceof ApiError && cause.status >= 400 && cause.status < 500 && cause.status !== 429 ? setCodeError : setError)(cause instanceof Error ? cause.message : 'Chưa kiểm tra được mã. Hãy thử lại.');
      return null;
    } finally {
      if (flight.current === controller) setPending(false);
    }
  }, [contextKey]);

  useEffect(() => {
    // A discarded mount must not submit a second suggestion request.
    let active = true;
    queueMicrotask(() => {
      if (active) void run(dirty.current ? 'MANUAL' : 'AUTO', dirty.current ? chosen.current : {});
    });
    return () => { active = false; flight.current?.abort(); };
  }, [run]);

  const ids = storeId ?? [...storeIds].sort().join(",");
  const list = useQuery({
    queryKey: ["available-vouchers", ids, page, 100],
    queryFn: () =>
      callOperation("listAvailableVouchers", {
        query: { store_ids: ids, page, size: 100 },
      }),
  });

  const handleApplyInput = async () => {
    const trimmed = inputCode.trim().toUpperCase();
    if (!trimmed) return;
    dirty.current = true;
    const response = await run('MANUAL', chosen.current, trimmed);
    if (response) {
      setInputCode(value => value.trim().toUpperCase() === trimmed ? '' : value);
      setInputNotice(`Đã chọn mã ${trimmed}.`);
    }
  };

  const handleConfirm = async () => {
    if (pending || committing || inputCode.trim()) return;
    setCommitting(true);
    try {
      const response = await run('MANUAL', chosen.current);
      if (response && latestContext.current === contextKey) {
        const accepted = await onPick(response.selected, response);
        if (accepted !== false) onClose();
        else setError('Thông tin đặt hàng vừa thay đổi. Kiểm tra lại rồi áp dụng mã lần nữa.');
      }
    } finally {setCommitting(false);}
  };

  const total = goods?.context === contextKey ? goods.total : undefined;
  // The cart total is an upper bound for any voucher's base, so a shortfall here is certain.
  const shortfall = (v: { min_goods_vnd?: number }) => total === undefined ? 0 : Math.max(0, (v.min_goods_vnd ?? 0) - total);
  type Offer = NonNullable<typeof list.data>["items"][number];
  const saving = (v: Offer) => total === undefined || shortfall(v) > 0 ? 0
    : v.discount_type === "PERCENT" ? Math.min(total * v.discount_value / 100, v.max_discount_vnd ?? Infinity) : v.discount_value;
  // Usable vouchers first, the largest saving on top.
  const offers = [...(list.data?.items ?? [])].sort((a, b) => saving(b) - saving(a) || shortfall(a) - shortfall(b));
  const shown = offers.filter((v) => storeId ? v.scope === "STORE" && v.store_id === storeId : v.scope === "PLATFORM");
  const usable = shown.filter((v) => !shortfall(v)), unusable = shown.filter((v) => shortfall(v) > 0);

  const reason = (v: { min_goods_vnd?: number }) => shortfall(v) > 0 && `Mua thêm ${money(shortfall(v))} để sử dụng Voucher`;
  const best = result?.optimality === 'OPTIMAL' && resolvedContext === contextKey;
  const isSelected = (v: Offer) => (storeId ? selectedStoreVouchers[storeId] : selectedPlatformCode) === v.code;
  const toggle = (v: Offer) => {
    dirty.current = true;
    setInputNotice(null);
    const code = isSelected(v) ? undefined : v.code;
    if (!storeId) return void run('MANUAL', {...chosen.current, platform_voucher_code: code});
    const next = {...chosen.current.store_vouchers};
    if (code) next[storeId] = code; else delete next[storeId];
    void run('MANUAL', {...chosen.current, store_vouchers: next});
  };
  const ticket = (v: Offer) => <VoucherTicket key={v.id ?? v.code} voucher={v} shop={!!storeId} selected={isSelected(v)}
    best={isSelected(v) && best} disabled={pending || committing} reason={reason(v)} onToggle={() => toggle(v)} />;
  const totalSelectedCount =
    (selectedPlatformCode ? 1 : 0) + Object.keys(selectedStoreVouchers).filter((k) => !!selectedStoreVouchers[k]).length;

  const elsewhere = totalSelectedCount > Number(!!(storeId ? selectedStoreVouchers[storeId] : selectedPlatformCode));

  return (
    <Modal label={title} onClose={onClose}>
      <div className="shopee-voucher-dialog" aria-busy={pending || committing}>
        {/* Modal Header */}
        <header className="shopee-voucher-header">
          <h2 className="shopee-voucher-title">{title}</h2>
          <button type="button" className="voucher-dialog-link" disabled={pending || committing}
            onClick={() => {dirty.current = true; void run('AUTO', {});}}>Tự chọn lại</button>
        </header>

        {/* Voucher Input Bar */}
        <div className="shopee-voucher-input-bar">
          <label htmlFor="shopee-voucher-code-input" className="shopee-voucher-input-label">
            Mã Voucher
          </label>
          <div className="shopee-voucher-input-wrap">
            <input
              id="shopee-voucher-code-input"
              type="text"
              placeholder={storeId ? "Nhập mã voucher của Shop" : "Mã PBL6 Voucher"}
              aria-invalid={!!codeError}
              aria-describedby={codeError ? "voucher-code-error" : undefined}
              value={inputCode}
              disabled={committing}
              maxLength={200}
              onChange={(e) => {
                setInputCode(e.target.value);
                setInputNotice(null);
                setCodeError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !pending) {
                  e.preventDefault();
                  handleApplyInput();
                }
              }}
              className="shopee-voucher-text-input"
            />
            {codeError && <button type="button" className="voucher-code-clear" aria-label="Xóa mã đang nhập"
              onClick={() => { setInputCode(""); setCodeError(null); document.getElementById("shopee-voucher-code-input")?.focus(); }}><CircleX size={16} aria-hidden="true" /></button>}
            {codeError && <p id="voucher-code-error" role="alert" className="voucher-code-error"><Info size={14} aria-hidden="true" />{codeError}</p>}
            <button
              type="button"
              disabled={!inputCode.trim() || pending || committing}
              onClick={handleApplyInput}
              className="ui-button ui-button-secondary whitespace-nowrap"
            >
              Áp dụng
            </button>
          </div>
        </div>

        {inputNotice && (
          <p role="status" className="text-xs text-emerald-700 px-4 py-1 m-0 font-medium">{inputNotice}</p>
        )}
        {/* Scrollable Voucher List Body */}
        <div className="shopee-voucher-body">
          {list.isPending ? (
            <Loading />
          ) : list.error ? (
            <ErrorView error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <>
              {!shown.length && (
                <div className="voucher-dialog-empty">
                  <TicketX size={56} strokeWidth={1} aria-hidden="true" />
                  <strong>{storeId ? "Chưa có mã giảm giá nào của Shop" : "Chưa có PBL6 Voucher nào"}</strong>
                  <span>Nhập mã giảm giá có thể sử dụng vào thanh bên trên</span>
                </div>
              )}
              {usable.length > 0 && (
                <section className="voucher-dialog-section">
                  <h3>{storeId ? "Mã Giảm Giá Của Shop" : "Mã Giảm Giá"}</h3>
                  <p>Có thể chọn 1 Voucher</p>
                  {usable.map(ticket)}
                </section>
              )}
              {unusable.length > 0 && (
                <section className="voucher-dialog-section">
                  <h3>Voucher không khả dụng</h3>
                  {unusable.map(ticket)}
                </section>
              )}

              {list.data && list.data.total > list.data.size && (
                <div className="pt-2">
                  <Pagination
                    page={page}
                    size={list.data.size}
                    total={list.data.total}
                    onPage={setPage}
                  />
                </div>
              )}
              <details className="voucher-dialog-rules"><summary>Quy định dùng mã</summary><p>Tối đa một mã sàn và một mã mỗi gian hàng. Mã sàn tính trên tiền hàng sau giảm của gian hàng. Lượt dùng được kiểm tra lại khi đặt hàng.</p></details>
            </>
          )}
        </div>

        <div className="voucher-suggestion-summary" aria-live="polite" aria-busy={pending}>
          {pending ? <p>Đang tính ưu đãi…</p> : result && resolvedContext === contextKey && <>
            <p>{totalSelectedCount ? <>{totalSelectedCount} Voucher đã được chọn{elsewhere && (storeId ? " (gồm mã khác)" : " (gồm mã của Shop)")}. <strong>Tiết kiệm {money(result.discount_total_vnd)}</strong></> : 'Chưa chọn voucher nào'}</p>
            <p>{result.quote ? 'Tổng thanh toán' : 'Tiền hàng sau giảm'}: {money(result.quote?.payable_total_vnd ?? result.net_goods_total_vnd)}{!result.quote && ' (chưa gồm phí giao hàng)'}</p>
          </>}
          {error && <p role="alert">{error} <button type="button" disabled={pending || committing} onClick={() => {const retry = lastRequest.current; if (inputCode.trim()) void handleApplyInput(); else void run(retry.mode, retry.vouchers);}}>Thử lại</button></p>}
          {totalSelectedCount > 0 && <button type="button" className="voucher-dialog-link" disabled={pending || committing} onClick={() => {dirty.current = true; setInputCode(''); setInputNotice(null); void run('MANUAL', {});}}>Bỏ tất cả</button>}
        </div>

        {/* Modal Footer */}
        <footer className="shopee-voucher-footer">
          {inputCode.trim() && <p role="status">Kiểm tra mã đang nhập hoặc xóa mã trước khi bấm Đồng ý.</p>}
          <button
            type="button"
            className="ui-button ui-button-secondary"
            onClick={onClose}
          >
            Trở lại
          </button>
          <button
            type="button"
            className="ui-button ui-button-primary"
            disabled={!!inputCode.trim() || pending || committing || !result || resolvedContext !== contextKey || Boolean(error)}
            onClick={handleConfirm}
          >
            Đồng ý
          </button>
        </footer>
      </div>
    </Modal>
  );
}
