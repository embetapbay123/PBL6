import { Modal } from "../components/Modal";
import { Button as UiButton } from "../components/ui/Button";
import { useConfirm } from "../components/ConfirmDialog";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useUnsavedChanges } from "../components/useUnsavedChanges";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listAllVouchers } from "./listAllVouchers";
import { ApiError, isUncertainMutation } from "../api/client";
import { callOperation } from "../api/operations";
import type {
  OperationInputs,
  OperationOutputs,
} from "../api/operations.generated";
import { ErrorView, Loading, Pagination } from "../bootstrap/components";
import { formatMoney, useCommand } from "./useLiveData";
import { Ticket } from "lucide-react";
import { SellerPageHeader, SellerTabs } from "../components/seller/SellerPage";

const shortDateTime = (value: string) =>
  new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

type Voucher = OperationOutputs["createStoreVoucher"];
const localDateTime = (date: Date) =>
  new Date(date.getTime() + 7 * 3600000)
    .toISOString()
    .slice(0, 19);

async function readVoucher(
  scope: "STORE" | "PLATFORM",
  identity: { id?: string; code?: string },
): Promise<Voucher | undefined> {
  // A saved start date can move the voucher to another page. Read from the beginning.
  for (let page = 1; page <= 100; page++) {
    const input = { query: { page, size: 100 } },
      result =
        scope === "STORE"
          ? await callOperation("listStoreVouchers", input)
          : await callOperation("listPlatformVouchers", input);
    const found = result.items.find((v) =>
      identity.id
        ? v.id === identity.id
        : v.code.toUpperCase() === identity.code?.toUpperCase(),
    );
    if (found) return found;
    if (result.page * result.size >= result.total) return undefined;
    if (!result.items.length)
      throw new ApiError(
        503,
        "VOUCHER_READBACK_INCOMPLETE",
        "Danh sách thay đổi trong khi đọc. Đọc lại trước khi thao tác tiếp.",
      );
  }
  throw new ApiError(
    503,
    "VOUCHER_READBACK_LIMIT",
    "Chưa đọc hết danh sách voucher. Chưa thể kết luận kết quả; giữ nguyên yêu cầu để đối chiếu.",
  );
}

/** Store is derived by the server from the authenticated membership, never from an editable ID. */
export function VoucherPanel({ scope }: { scope: "STORE" | "PLATFORM" }) {
  const { confirm, dialog } = useConfirm();
  const [page, setPage] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Voucher>();
  const [statusReview, setStatusReview] = useState<{
    id: string;
    code: string;
    requested: "ACTIVE" | "STOPPED";
  }>();
  const client = useQueryClient();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const listKey = ["vouchers", scope, "all"] as const;
  const [stopped, setStopped] = useState<string>();
  const [usageError, setUsageError] = useState<string>();
  const command = useCommand();
  const formCommand = useCommand();
  const [formReview, setFormReview] = useState(false);
  // A ref, not state: Escape can arrive before a re-render would deliver the new value.
  const formDirty = useRef(false);
  const setFormDirty = useCallback((dirty: boolean) => { formDirty.current = dirty; }, []);
  const [voucherFilter, setVoucherFilter] = useState<'ALL' | 'ONGOING' | 'UPCOMING' | 'EXPIRED'>('ALL');
  const discardDraft = async () =>
    !formDirty.current ||
    (await confirm({
      title: "Bỏ thay đổi voucher?",
      description:
        "Các thay đổi chưa lưu sẽ bị mất. Voucher đã lưu vẫn giữ nguyên.",
      confirmLabel: "Bỏ bản nháp",
    }));
  const closeForm = async () => {
    if (controlsLocked || !(await discardDraft())) return;
    setShowForm(false);
    setEditing(undefined);
  };
  const controlsLocked = command.busy || formCommand.busy || formReview;
  const list = useQuery({
    queryKey: listKey,
    queryFn: ({signal}) => listAllVouchers(scope, signal),
  });
  const undo = stopped && list.data?.find(v => v.id === stopped && v.status === "STOPPED");
  const changeStatus = async (voucher: Voucher, status: "ACTIVE" | "STOPPED") => {
    if (
      controlsLocked ||
      !voucher.id ||
      voucher.version === undefined ||
      statusReview?.id === voucher.id ||
      (showForm && editing?.id === voucher.id)
    )
      return;
    if (status === "STOPPED") {
      const discount = voucher.discount_type === "PERCENT" ? voucher.discount_value + "%" : formatMoney(voucher.discount_value);
      if (!(await confirm({
        title: "Dừng voucher " + voucher.code + "?",
        description: "Khách đang đặt hàng sẽ mất mức giảm " + discount + " nếu chưa chốt đơn. Đơn đã chốt giữ nguyên ưu đãi.",
        confirmLabel: "Xác nhận dừng", danger: true,
      }))) return;
    }
    void command.run(async () => {
      setStopped(undefined);
      try {
        const input = {
          path: { id: voucher.id! },
          body: {
            status,
            expected_version: voucher.version!,
          },
        };
        if (scope === "STORE") await callOperation("updateStoreVoucher", input);
        else await callOperation("updatePlatformVoucher", input);
        if (status === "STOPPED") setStopped(voucher.id);
        command.setNotice(
          (status === "STOPPED" ? "Đã dừng voucher " : "Đã mở lại voucher ") +
            voucher.code +
            ". Đơn đã chốt giữ nguyên ưu đãi.",
        );
      } catch (error) {
        if (
          isUncertainMutation(error) ||
          (error instanceof ApiError && error.status === 409)
        )
          setStatusReview({
            id: voucher.id!,
            code: voucher.code,
            requested: status,
          });
        throw error;
      } finally {
        // A conflict or uncertain response requires a fresh version before another attempt.
        await list.refetch();
      }
    });
  };
  const readStatus = () =>
    void command.run(async () => {
      if (!statusReview) return;
      const current = await readVoucher(scope, { id: statusReview.id });
      if (!current || current.version === undefined)
        throw new ApiError(
          409,
          "VOUCHER_READBACK_REQUIRED",
          "Chưa tìm thấy phiên bản voucher ở trang này. Quay lại trang có mã voucher rồi đọc lại; chưa gửi quyết định mới.",
        );
      command.setNotice(
        "Đã đọc lại " +
          current.code +
          ": " +
          (current.status === "ACTIVE" ? "đang mở" : "đang dừng") +
          ". " +
          (current.status === statusReview.requested
            ? "Trạng thái đã đạt yêu cầu."
            : "Trạng thái hiện tại chưa phải yêu cầu trước; hãy kiểm tra trước khi chọn lại thao tác.") +
          " Không tự gửi lại lệnh.",
      );
      setStatusReview(undefined);
      await list.refetch();
    });
  const refreshUsage = (voucher: Voucher) =>
    void command.run(async () => {
      if (!voucher.id) return;
      setUsageError(undefined);
      const input = { path: { id: voucher.id } };
      try {
        const usage = scope === "STORE"
          ? await callOperation("getStoreVoucherUsage", input)
          : await callOperation("getPlatformVoucherUsage", input);
        client.setQueryData<Awaited<ReturnType<typeof listAllVouchers>>>(listKey, rows =>
          rows?.map(v => v.id === voucher.id ? {...v, usage_summary: usage, readAt: Date.now()} : v));
      } catch {
        setUsageError(voucher.id);
      }
    });

  return (
    <section>
      {dialog}
      <SellerPageHeader
        title={scope === "STORE" ? "Voucher của Shop" : "Voucher toàn sàn"}
        description="Theo dõi ưu đãi, giới hạn sử dụng và số lượt đã áp dụng."
        actions={
          <button
            className="ui-button ui-button-primary"
            disabled={controlsLocked || !!statusReview}
            onClick={async () => {
              if (!(await discardDraft())) return;
              formCommand.setError(undefined);
              formCommand.setNotice("");
              setEditing(undefined);
              setShowForm((v) => !v);
            }}
          >
            {showForm ? (editing ? "Đóng form sửa" : "Đóng form tạo") : "Tạo voucher mới"}
          </button>
        }
      />
      {showForm && (
        <Modal
          variant="dialog"
          label={editing ? "Sửa voucher" : "Tạo voucher mới"}
          busy={controlsLocked}
          onClose={() => void closeForm()}
        >
          <div className="voucher-modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{editing ? "Sửa voucher" : "Tạo voucher mới"}</h2>
            <button
              type="button"
              className="ui-button ui-button-secondary"
              disabled={controlsLocked}
              onClick={() => void closeForm()}
            >
              Đóng
            </button>
          </div>
          <CreateVoucher
            key={editing?.id ?? "create"}
            scope={scope}
            initial={editing}
            command={formCommand}
            onReview={setFormReview}
            onDirty={setFormDirty}
            reloadInitial={() => readVoucher(scope, { id: editing?.id })}
            done={(notice) => {
              setFormReview(false);
              setStopped(undefined);
              command.setNotice(notice);
              setShowForm(false);
              setEditing(undefined);
              void list.refetch();
            }}
          />
        </Modal>
      )}
      {command.error != null && <ErrorView error={command.error} />}
      {command.notice && <p role="status">{command.notice} {undo &&
        <button type="button" disabled={controlsLocked || list.isFetching || !!statusReview}
          onClick={() => void changeStatus(undo, "ACTIVE")}>Bật lại {undo.code}</button>}</p>}
      {statusReview && (
        <section className="boot-card" aria-label="Kiểm tra quyết định voucher">
          <h2>Cần đọc lại voucher {statusReview.code}</h2>
          <p>
            Chưa rõ kết quả. Làm mới mã trước khi sửa.
          </p>
          <button
            type="button"
            disabled={command.busy || list.isFetching}
            onClick={readStatus}
          >
            Làm mới
          </button>
        </section>
      )}

      {list.error ? (
        <ErrorView error={list.error} onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : !list.data.length ? (
        <p>Chưa có voucher.</p>
      ) : (
        <>
          {(() => {

            const allVouchers = list.data;
            const filteredVouchers = allVouchers.filter((v) => {
              if (voucherFilter === "ALL") return true;
              const start = new Date(v.starts_at).getTime();
              const end = new Date(v.ends_at).getTime();
              if (voucherFilter === "ONGOING") {
                return v.status === "ACTIVE" && start <= now && end >= now;
              }
              if (voucherFilter === "UPCOMING") {
                return v.status === "ACTIVE" && start > now;
              }
              if (voucherFilter === "EXPIRED") {
                return v.status === "STOPPED" || end < now;
              }
              return true;
            });
            const size = 20;
            const current = Math.min(page, Math.max(1, Math.ceil(filteredVouchers.length / size)));
            return (
              <>
                <details className="seller-hint">
                  <summary>Gợi ý thiết lập voucher</summary>
                  <p>
                    Chạy song song hai nhóm: <strong>giảm nhẹ</strong> cho đơn nhỏ để chốt đơn nhanh, và <strong>giảm sâu</strong> cho đơn giá trị cao để tăng giá trị trung bình mỗi đơn.
                  </p>
                </details>

                <SellerTabs
                  label="Lọc voucher theo thời hạn"
                  value={voucherFilter}
                  onChange={(value) => { setPage(1); setVoucherFilter(value); }}
                  items={[
                    { value: "ALL" as const, label: "Tất cả", count: allVouchers.length },
                    { value: "ONGOING" as const, label: "Đang diễn ra", count: allVouchers.filter(v => v.status === 'ACTIVE' && new Date(v.starts_at).getTime() <= now && new Date(v.ends_at).getTime() >= now).length },
                    { value: "UPCOMING" as const, label: "Sắp diễn ra", count: allVouchers.filter(v => v.status === 'ACTIVE' && new Date(v.starts_at).getTime() > now).length },
                    { value: "EXPIRED" as const, label: "Đã kết thúc / Đã dừng", count: allVouchers.filter(v => v.status === 'STOPPED' || new Date(v.ends_at).getTime() < now).length },
                  ]}
                />

                <div className="boot-card market-table-scroll voucher-list-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Mã voucher</th>
                        <th>Ưu đãi</th>
                        <th>Điều kiện</th>
                        <th>Thời hạn</th>
                        <th>Trạng thái</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!filteredVouchers.length ? (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                            Không có voucher nào trong mục này.
                          </td>
                        </tr>
                      ) : (
                        filteredVouchers.slice((current - 1) * size, current * size).map((v) => {
                          const start = new Date(v.starts_at).getTime();
                          const end = new Date(v.ends_at).getTime();
                          const isStopped = v.status === "STOPPED";
                          const isExpired = !isStopped && end < now;
                          const isUpcoming = !isStopped && start > now;
                          return (
                            <tr key={v.id ?? v.code}>
                              <td>
                                <div className="flex items-center gap-1.5">
                                  <Ticket size={15} className="text-orange-600 flex-shrink-0" />
                                  <strong className="font-mono text-sm whitespace-nowrap">{v.code}</strong>
                                </div>
                              </td>
                              <td>
                                <strong className="text-orange-600">
                                  {v.discount_type === "PERCENT"
                                    ? v.discount_value + "%"
                                    : formatMoney(v.discount_value)}
                                </strong>
                                {v.discount_type === "PERCENT" &&
                                  v.max_discount_vnd != null && (
                                    <p className="text-xs text-slate-500 m-0">Tối đa {formatMoney(v.max_discount_vnd)}</p>
                                  )}
                              </td>
                              <td className="voucher-conditions">
                                <strong>Đơn từ {formatMoney(v.min_goods_vnd ?? 0)}</strong>
                                <span>{v.usage_limit} lượt · {v.per_customer_limit}/khách</span>
                                {v.usage_summary && <small role="status">
                                  <span className="sr-only">Lượt dùng {v.code} · </span>
                                  <span className="voucher-remaining whitespace-nowrap">Còn {v.usage_summary.remaining_count} lượt</span><span className="voucher-usage-separator"> · </span><span className="whitespace-nowrap">Đã dùng: {v.usage_summary.redeemed_count}</span> · <span className="whitespace-nowrap">Đang giữ: {v.usage_summary.reserved_count}</span>
                                  <br />Cập nhật lúc {new Date(v.readAt).toLocaleTimeString("vi-VN")}
                                </small>}
                                {usageError && usageError === v.id && <small role="alert">Chưa cập nhật được lượt dùng. Hãy thử lại.</small>}
                                <button type="button" className="voucher-action-btn ui-button ui-button-secondary ui-button-size-sm"
                                  disabled={controlsLocked || list.isFetching || !v.id}
                                  onClick={() => refreshUsage(v)}>Làm mới lượt dùng</button>
                              </td>
                              <td>
                                <span className="text-xs">{shortDateTime(v.starts_at)}</span>
                                <p className="text-xs text-slate-500 m-0">đến {shortDateTime(v.ends_at)}</p>
                              </td>
                              <td>
                                {isStopped ? (
                                  <span className="market-badge" style={{ background: '#f1f5f9', color: '#64748b' }}>Đã dừng</span>
                                ) : isExpired ? (
                                  <span className="market-badge" style={{ background: '#fee2e2', color: '#dc2626' }}>Hết hạn</span>
                                ) : isUpcoming ? (
                                  <span className="market-badge" style={{ background: '#fef3c7', color: '#d97706' }}>Sắp diễn ra</span>
                                ) : (
                                  <span className="market-badge" style={{ background: '#ecfdf5', color: '#047857' }}>Đang diễn ra</span>
                                )}
                              </td>
                              <td>
                                <div className="voucher-table-actions">

                                  <button
                                    type="button"
                                    className="voucher-action-btn"
                                    disabled={controlsLocked || !v.id || !!statusReview}
                                    onClick={async () => {
                                      if (showForm && editing?.id === v.id) return;
                                      if (!(await discardDraft())) return;
                                      formCommand.setError(undefined);
                                      formCommand.setNotice("");
                                      setEditing(v);
                                      setShowForm(true);
                                    }}
                                  >
                                    Sửa voucher
                                  </button>
                                  {v.status === "STOPPED" && (
                                    <button
                                      type="button"
                                      className="voucher-action-btn voucher-btn-activate"
                                      disabled={
                                        controlsLocked ||
                                        list.isFetching ||
                                        !v.id ||
                                        v.version === undefined ||
                                        statusReview?.id === v.id ||
                                        (showForm && editing?.id === v.id)
                                      }
                                      onClick={() => changeStatus(v, "ACTIVE")}
                                    >
                                      Bật lại
                                    </button>
                                  )}
                                  {v.status === "ACTIVE" && (
                                    <button
                                      type="button"
                                      className="voucher-action-btn voucher-btn-stop"
                                      disabled={
                                        controlsLocked ||
                                        list.isFetching ||
                                        !v.id ||
                                        v.version === undefined ||
                                        statusReview?.id === v.id ||
                                        (showForm && editing?.id === v.id)
                                      }
                                      onClick={() => void changeStatus(v, "STOPPED")}
                                    >
                                      Dừng voucher
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {filteredVouchers.length > size && (
                  <fieldset disabled={controlsLocked || list.isFetching}>
                    <legend className="sr-only">Trang voucher</legend>
                    <Pagination page={current} size={size} total={filteredVouchers.length} onPage={setPage} />
                  </fieldset>
                )}
              </>
            );
          })()}
        </>
      )}
    </section>
  );
}

function CreateVoucher({
  scope,
  done,
  initial,
  reloadInitial,
  command,
  onReview,
  onDirty,
}: {
  initial?: Voucher;
  reloadInitial: () => Promise<Voucher | undefined>;
  scope: "STORE" | "PLATFORM";
  done: (notice: string) => void;
  command: ReturnType<typeof useCommand>;
  onReview: (value: boolean) => void;
  onDirty: (value: boolean) => void;
}) {
  const submitted = useRef<
    OperationInputs["createStoreVoucher"]["body"] | undefined
  >(undefined);
  const serverRef = useRef(initial);
  const [code, setCode] = useState(initial?.code ?? ""),
    [type, setType] = useState<"FIXED" | "PERCENT">(
      initial?.discount_type ?? "FIXED",
    );
  const [discounts, setDiscounts] = useState({
    FIXED: initial?.discount_type === "FIXED" ? initial.discount_value : 10000,
    PERCENT: initial?.discount_type === "PERCENT" ? initial.discount_value : 10,
  });
  const value = discounts[type];
  const [minimum, setMinimum] = useState(initial?.min_goods_vnd ?? 50000),
    [capInput, setCapInput] = useState(String(initial?.max_discount_vnd ?? 50000));
  const cap = Number(capInput);
  const [capped, setCapped] = useState(
      initial ? initial.max_discount_vnd != null : true,
    ),
    [notFound, setNotFound] = useState(false);
  const [limit, setLimit] = useState(initial?.usage_limit ?? 100),
    [perCustomer, setPerCustomer] = useState(initial?.per_customer_limit ?? 1);
  const [start, setStart] = useState(() =>
    localDateTime(initial ? new Date(initial.starts_at) : new Date()),
  );
  const [end, setEnd] = useState(() =>
    localDateTime(
      initial
        ? new Date(initial.ends_at)
        : new Date(Date.now() + 30 * 86400000),
    ),
  );
  const baseline = serverRef.current;
  const timeInvalid = !start || !end || Date.parse(end + "+07:00") <= Date.parse(start + "+07:00");
  const percentCap = type === "PERCENT" && capped ? cap : undefined;
  const capInvalid = percentCap !== undefined && (!Number.isSafeInteger(cap) || cap <= 0);
  const discountValid =
    Number.isSafeInteger(value) && value > 0 && (type !== "PERCENT" || value <= 100) &&
    Number.isSafeInteger(minimum) && minimum >= 0 &&
    !capInvalid;
  const [blocked, setBlocked] = useState(false),
    [version, setVersion] = useState(initial?.version),
    [server, setServer] = useState<Voucher>(),
    [message, setMessage] = useState("");
  const fields = JSON.stringify({
      code,
      type,
      discounts,
      minimum,
      capInput,
      capped,
      limit,
      perCustomer,
      start,
      end,
    }),
    original = useRef(fields),
    dirty = fields !== original.current;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  const release = useUnsavedChanges(dirty || command.busy || blocked);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (blocked || !discountValid || timeInvalid) return;
    void command.run(async () => {
      const body: OperationInputs["createStoreVoucher"]["body"] = {
        code: code.trim(),
        scope,
        discount_type: type,
        discount_value: value,
        min_goods_vnd: minimum,
        ...(type === "PERCENT" && capped ? { max_discount_vnd: cap } : {}),
        starts_at:
          baseline && start === localDateTime(new Date(baseline.starts_at))
            ? new Date(baseline.starts_at).toISOString()
            : new Date(start + "+07:00").toISOString(),
        ends_at:
          baseline && end === localDateTime(new Date(baseline.ends_at))
            ? new Date(baseline.ends_at).toISOString()
            : new Date(end + "+07:00").toISOString(),
        usage_limit: limit,
        per_customer_limit: perCustomer,
      };
      submitted.current = body;
      try {
        if (initial?.id) {
          const { code: _code, scope: _scope, ...changes } = body;
          const input = {
            path: { id: initial.id },
            body: {
              ...changes,
              max_discount_vnd: type === "PERCENT" && capped ? cap : null,
              expected_version: version!,
            },
          };
          if (scope === "STORE")
            await callOperation("updateStoreVoucher", input);
          else await callOperation("updatePlatformVoucher", input);
        } else if (scope === "STORE")
          await callOperation("createStoreVoucher", { body });
        else await callOperation("createPlatformVoucher", { body });
        release();
        done(
          (initial ? "Đã cập nhật voucher " : "Đã tạo voucher ") +
            body.code +
            ". Đơn đã chốt giữ nguyên ưu đãi.",
        );
      } catch (error) {
        if (
          isUncertainMutation(error) ||
          (!!initial && error instanceof ApiError && error.status === 409)
        ) {
          setBlocked(true);
          onReview(true);
        }
        throw error;
      }
    });
  };
  return (
    <>
    <form className="boot-card voucher-modal-form" onSubmit={submit}>
      <fieldset disabled={command.busy || blocked} className="market-form-grid">
        <label className="voucher-field-wide">
          Mã voucher
          <input
            required
            readOnly={!!initial}
            maxLength={50}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        </label>
        <label className="voucher-field-wide">
          Loại giảm
          <select
            value={type}
            onChange={(e) => {
              const v = e.target.value as typeof type;
              setType(v);
            }}
          >
            <option value="FIXED">Số tiền (VND)</option>
            <option value="PERCENT">Phần trăm (%)</option>
          </select>
        </label>
        <label>
          Mức giảm
          <input
            required
            type="number"
            min={1}
            max={type === "PERCENT" ? 100 : Number.MAX_SAFE_INTEGER}
            step={1}
            value={value}
            onChange={(e) => setDiscounts({...discounts, [type]: Number(e.target.value)})}
          />
        </label>
        <label>
          Đơn tối thiểu (VND)
          <input
            required
            type="number"
            min={0}
            max={Number.MAX_SAFE_INTEGER}
            step={1}
            value={minimum}
            onChange={(e) => setMinimum(Number(e.target.value))}
          />
        </label>
        {type === "PERCENT" && (
          <label className="voucher-field-wide flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={capped}
              onChange={(e) => setCapped(e.target.checked)}
            />
            <span>Giới hạn số tiền giảm tối đa</span>
          </label>
        )}
        {type === "PERCENT" && capped && (
          <label className="voucher-field-wide">
            Giảm tối đa (VND)
            <input
              required
              type="number"
              min={1}
              max={Number.MAX_SAFE_INTEGER}
              step={1}
              aria-invalid={capInvalid}
              aria-describedby={capInvalid ? "cap-error" : undefined}
              value={capInput}
              onChange={(e) => setCapInput(e.target.value)}
            />
          </label>
        )}
        {capInvalid && <p id="cap-error" role="alert">Nhập mức giảm tối đa lớn hơn 0 ₫ hoặc bỏ giới hạn.</p>}
        <label>
          Tổng lượt dùng
          <input
            required
            type="number"
            min={1}
            max={2147483647}
            step={1}
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
          />
        </label>
        <label>
          Lượt dùng mỗi khách
          <input
            required
            type="number"
            min={1}
            max={limit}
            step={1}
            value={perCustomer}
            onChange={(e) => setPerCustomer(Number(e.target.value))}
          />
        </label>
        <label className="voucher-field-wide">
          Bắt đầu (giờ Việt Nam)
          <input
            required
            type="datetime-local"
            step={1}
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label className="voucher-field-wide">
          Kết thúc (giờ Việt Nam)
          <input
            required
            type="datetime-local"
            step={1}
            min={start}
            aria-invalid={timeInvalid}
            aria-describedby={timeInvalid ? "time-error" : undefined}
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
        {timeInvalid && <p id="time-error" role="alert">Chọn giờ kết thúc sau giờ bắt đầu.</p>}
      </fieldset>
      {discountValid && (
        <p className="voucher-discount-summary">
          Giảm {type === "PERCENT" ? `${value}%` : formatMoney(value)}
          {minimum > 0 ? ` cho đơn từ ${formatMoney(minimum)}` : " · Không yêu cầu đơn tối thiểu"}
          {percentCap !== undefined && ` · Tối đa ${formatMoney(percentCap)}`}
        </p>
      )}
      <p className="voucher-usage-note">Lượt dùng được trả lại khi tất cả đơn dùng mã trong cùng lần đặt đều bị hủy hoặc hết hạn trước khi giao.</p>
      {command.error != null && <ErrorView error={command.error} />}
      <div className="voucher-form-submit-row">
        <UiButton
          type="submit"
          disabled={command.busy || blocked || timeInvalid || !discountValid || !code.trim()}
        >
          {initial ? "Lưu voucher" : "Tạo voucher"}
        </UiButton>
      </div>
      {blocked && initial && (
        <button
          type="button"
          disabled={command.busy}
          onClick={() =>
            void command.run(async () => {
              const fresh = await reloadInitial();
              if (!fresh || fresh.version === undefined)
                throw new Error(
                  "Chưa tìm được phiên bản voucher để đối chiếu. Chưa gửi thay đổi mới.",
                );
              // Rebase the draft on the exact revision we will submit. Server edits win conflicts.
              const previous = serverRef.current!;
              if (fresh.discount_type !== previous.discount_type || fresh.discount_value !== previous.discount_value ||
                  fresh.max_discount_vnd !== previous.max_discount_vnd) {
                setType(fresh.discount_type);
                setDiscounts(values => ({...values, [fresh.discount_type]:fresh.discount_value}));
                setCapInput(String(fresh.max_discount_vnd ?? 50000));
                setCapped(fresh.max_discount_vnd != null);
              }
              if (fresh.min_goods_vnd !== previous.min_goods_vnd) setMinimum(fresh.min_goods_vnd ?? 0);
              if (fresh.usage_limit !== previous.usage_limit) setLimit(fresh.usage_limit ?? 100);
              if (fresh.per_customer_limit !== previous.per_customer_limit) setPerCustomer(fresh.per_customer_limit ?? 1);
              if (fresh.starts_at !== previous.starts_at) setStart(localDateTime(new Date(fresh.starts_at)));
              if (fresh.ends_at !== previous.ends_at) setEnd(localDateTime(new Date(fresh.ends_at)));
              serverRef.current = fresh;
              setVersion(fresh.version);
              setServer(fresh);
              setBlocked(false);
              onReview(false);
              setMessage(
                "Đã cập nhật các trường thay đổi từ lần lưu khác. Kiểm tra lại mức giảm và thời hạn trước khi lưu.",
              );
            })
          }
        >
          Đọc lại voucher trước khi sửa tiếp
        </button>
      )}
      {blocked && !initial && (
        <button
          type="button"
          disabled={command.busy}
          onClick={() =>
            void command.run(async () => {
              const fresh = await readVoucher(scope, {
                code: submitted.current?.code,
              });
              setServer(fresh);
              setNotFound(!fresh);
              setMessage(
                fresh
                  ? "Đã tìm thấy mã voucher trong phạm vi hiện tại. Đối chiếu dữ liệu server; đây không phải lần tạo mới."
                  : "Chưa tìm thấy mã voucher. Điều này chưa khẳng định lệnh cũ không được ghi; chỉ gửi lại đúng dữ liệu và mã ban đầu nếu muốn thử lại.",
              );
            })
          }
        >
          Đọc lại kết quả tạo voucher
        </button>
      )}
      {blocked && !initial && server && (
        <button
          type="button"
          disabled={command.busy}
          onClick={() => {
            release();
            done(
              "Đã đối chiếu voucher " +
                server.code +
                " trên server; không gửi lại lệnh tạo.",
            );
          }}
        >
          Đã đối chiếu, về danh sách
        </button>
      )}
      {blocked && !initial && notFound && (
        <button
          type="button"
          disabled={command.busy}
          onClick={() =>
            void command.run(async () => {
              const body = submitted.current;
              if (!body) return;
              setNotFound(false);
              try {
                if (scope === "STORE")
                  await callOperation("createStoreVoucher", { body });
                else await callOperation("createPlatformVoucher", { body });
                release();
                done("Đã tạo voucher " + body.code + " bằng dữ liệu ban đầu.");
              } catch (error) {
                setMessage(
                  "Chưa xác định được kết quả gửi lại. Đọc lại mã voucher trước khi thao tác tiếp.",
                );
                throw error;
              }
            })
          }
        >
          Gửi lại đúng dữ liệu và mã ban đầu
        </button>
      )}
      {server && (
        <div>
          <h3>Bản hiện tại trên server</h3>
          <p>
            {server.code} ·{" "}
            {server.discount_type === "PERCENT"
              ? server.discount_value + "%"
              : formatMoney(server.discount_value)}{" "}
            · Đơn từ {formatMoney(server.min_goods_vnd ?? 0)} ·{" "}
            {server.discount_type !== "PERCENT"
              ? "Giảm số tiền cố định"
              : server.max_discount_vnd == null
                ? "Không giới hạn số tiền giảm"
                : "Tối đa " + formatMoney(server.max_discount_vnd)}{" "}
            · {server.usage_limit} lượt / {server.per_customer_limit} mỗi khách
          </p>
          <p>
            {shortDateTime(server.starts_at)} →{" "}
            {shortDateTime(server.ends_at)} · {server.status}
          </p>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {command.error != null && (
        <p>
          Kiểm tra danh sách và mã voucher trước khi gửi lại nếu kết quả chưa
          rõ.
        </p>
      )}
    </form>
    <VoucherDiscountExample type={type} value={value} minimum={minimum} cap={percentCap} discountValid={discountValid} />
    </>
  );
}

function VoucherDiscountExample({ type, value, minimum, cap, discountValid }: {
  type: "FIXED" | "PERCENT";
  value: number;
  minimum: number;
  cap?: number;
  discountValid: boolean;
}) {
  const [exampleGoods, setExampleGoods] = useState("200000");
  const goods = Number(exampleGoods);
  const exampleValid = exampleGoods !== "" && Number.isSafeInteger(goods) && goods >= 0 && goods <= 1000000000;
  const discount = type === "PERCENT" ? Math.min(Math.floor(goods * value / 100), cap ?? Infinity) : value;
  const estimated = Math.min(goods, discount);
  return (
    <details className="voucher-example">
      <summary>Thử mức giảm</summary>
      <label>
        Tiền hàng ví dụ (VND)
        <input
          type="number"
          min={0}
          max={1000000000}
          step={1}
          value={exampleGoods}
          onChange={(e) => setExampleGoods(e.target.value)}
        />
      </label>
      <p role="status">
        {!exampleValid ? "Nhập số nguyên từ 0 đến 1 tỷ đồng."
          : !discountValid ? "Kiểm tra mức giảm và điều kiện đơn."
          : goods < minimum ? "Chưa đạt tiền hàng tối thiểu."
          : `Ước tính giảm ${formatMoney(estimated)} · Tiền hàng còn ${formatMoney(goods - estimated)}.`}
      </p>
      <small>Chỉ tính mã này trên tiền hàng, chưa xét thời hạn và lượt dùng.</small>
    </details>
  );
}
