import { CopyButton } from "../../components/CopyButton";
import { Button as UiButton } from "../../components/ui/Button";
import { useConfirm } from "../../components/ConfirmDialog";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RouteObject } from "react-router-dom";
import { useNavigationType, useSearchParams } from "react-router-dom";
import {
  ProtectedRoute,
  Empty,
  ErrorView,
  Loading,
  Pagination,
} from "../../bootstrap/components";
import {
  listStoreApplications,
  reviewStoreApplication,
} from "../../api/store-applications";
import { dataMode } from "../../api/operations";
import type {
  PageStoreApplications,
  StoreApplication,
} from "../../api/store-application.mock";
import { ApiError, isUncertainMutation } from "../../api/client";
import { Modal } from "../../components/Modal";
import { useUnsavedChanges } from "../../components/useUnsavedChanges";
import { SellerPageHeader, SellerRefreshButton, SellerTabs } from "../../components/seller/SellerPage";

type Filter = "ALL" | "PENDING" | "APPROVED" | "REJECTED";
const labels: Record<string, string> = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Từ chối",
};
function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={"market-badge " + (status === "APPROVED" ? "is-success" : status === "REJECTED" ? "is-danger" : "is-warning")}
    >
      {labels[status] ?? status}
    </span>
  );
}

function ReviewDialog({
  app,
  decision,
  busy,
  error,
  blocked,
  onReload,
  onCancel,
  onConfirm,
}: {
  error?: unknown;
  blocked: boolean;
  onReload: () => void;
  app: StoreApplication;
  decision: "APPROVED" | "REJECTED";
  busy: boolean;
  onCancel: () => void;
  onConfirm: (reason?: string) => void;
}) {
  const { confirm, dialog } = useConfirm();
  const [reason, setReason] = useState("");
  const release = useUnsavedChanges(!!reason.trim() || busy || blocked);
  const cancel = async () => {
    if (busy || blocked) return;
    if (
      reason.trim() &&
      !(await confirm({
        title: "Bỏ lý do chưa gửi?",
        description:
          "Lý do từ chối chưa được lưu. Bạn có muốn bỏ bản nháp và đóng hồ sơ?",
        confirmLabel: "Bỏ bản nháp",
      }))
    )
      return;
    release();
    onCancel();
  };
  const approve = decision === "APPROVED";
  return (
    <>
      {dialog}
      <Modal labelledBy="review-title" onClose={cancel} busy={busy}>
        <section className="shop-dialog seller-dialog">
          <h2 id="review-title">
            {approve ? "Duyệt hồ sơ mở Shop?" : "Từ chối hồ sơ mở Shop?"}
          </h2>
          <div className="shop-dialog-body">
          <p>
            {approve
              ? "Tạo Shop và cấp quyền chủ Shop cho người nộp hồ sơ. Việc này không mở khóa tài khoản đang bị khóa."
              : "Người nộp nhận lý do để sửa và gửi lại hồ sơ."}
          </p>
          <dl className="admin-facts">
            <div><dt>Tên Shop</dt><dd>{app.proposed_name}</dd></div>
            <div><dt>Người nộp</dt><dd>{app.applicant_display_name ?? "Chưa có tên"} · {app.applicant_email ?? app.contact}</dd></div>
            <div><dt>Tài khoản</dt><dd>{app.applicant_status === "LOCKED" ? "Đã khóa" : app.applicant_status === "ACTIVE" ? "Đang hoạt động" : (app.applicant_status ?? "Chưa rõ trạng thái")}</dd></div>
          </dl>
          <details className="technical-id"><summary>Mã kỹ thuật</summary>
            <small>Hồ sơ: {app.id}</small>
            <small>Tài khoản: {app.applicant_user_id ?? "dữ liệu cũ chưa có mã"}</small>
          </details>
          {error != null && <ErrorView error={error} />}
          {blocked && (
            <>
              <p role="alert">
                Hồ sơ đã thay đổi. Làm mới trước khi quyết định.
              </p>
              <button type="button" className="ui-button ui-button-secondary" disabled={busy} onClick={onReload}>
                Làm mới
              </button>
            </>
          )}

          {!approve && (
            <>
              <div
                className="review-reason-presets"
                aria-label="Gợi ý lý do từ chối"
              >
                <p>Chọn gợi ý rồi sửa theo hồ sơ thực tế:</p>
                {[
                  "Tên Shop cần điều chỉnh để phân biệt rõ với Shop khác. Vui lòng cập nhật và gửi lại.",
                  "Thông tin liên hệ chưa đầy đủ hoặc chưa rõ. Vui lòng bổ sung để có thể xác minh hồ sơ.",
                  // D-243: only ask for what the application form lets the applicant change (name and contact).
                ].map((value, index) => (
                  <UiButton
                    key={value}
                    variant="secondary"
                    size="sm"
                    disabled={busy || blocked}
                    onClick={() => setReason(previous => previous.includes(value)
                      ? previous : [previous.trimEnd(), value].filter(Boolean).join("\n"))}
                  >
                    {
                      ["Tên Shop", "Thông tin liên hệ"][
                        index
                      ]
                    }
                  </UiButton>
                ))}
              </div>
              <label>
                Lý do từ chối <span aria-hidden="true">*</span>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={busy || blocked}
                  required
                  maxLength={200}
                  rows={4}
                  placeholder="Nêu rõ thông tin cần bổ sung…"
                />
              </label>
              <p className="form-hint">Người nộp chỉ sửa được tên Shop và thông tin liên hệ.</p>
            </>
          )}
          </div>
          <footer>
            <UiButton
              type="button"
              variant="secondary"
              onClick={cancel}
              disabled={busy || blocked}
            >
              Quay lại
            </UiButton>
            <UiButton
              type="button"
              variant={approve ? "primary" : "danger"}
              disabled={
                busy ||
                blocked ||
                (approve && app.applicant_status === "LOCKED") ||
                app.version === undefined ||
                (!approve && !reason.trim())
              }
              onClick={() => onConfirm(reason.trim() || undefined)}
            >
              {busy
                ? "Đang cập nhật…"
                : approve
                  ? "Duyệt hồ sơ"
                  : "Từ chối hồ sơ"}
            </UiButton>
          </footer>
        </section>
      </Modal>
    </>
  );
}

function AdminStoreApplicationPage() {
  const [data, setData] = useState<PageStoreApplications>();
  const [params, setParams] = useSearchParams(),
    generation = useRef(0);
  const rawPage = Number(params.get("page")),
    page = Number.isSafeInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const status = params.get("status"),
    filter: Filter =
      status === "PENDING" || status === "APPROVED" || status === "REJECTED"
        ? status
        : "ALL",
    q = params.get("q") ?? "";
  const setPage = (value: number) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("page", String(value));
      return next;
    });
  const setFilter = (value: Filter) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("page");
      if (value === "ALL") next.delete("status");
      else next.set("status", value);
      return next;
    });
  const setSearch = (value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("page");
        if (value) next.set("q", value);
        else next.delete("q");
        return next;
      },
      { replace: true },
    );
  // The box keeps its own text: the address updates later than typing does.
  const [text, setText] = useState(q);
  const navigation = useNavigationType();
  useEffect(() => {
    if (navigation !== "REPLACE") setText(q);
  }, [q, navigation]);
  const [reviewBlocked, setReviewBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const decisionInFlight = useRef(false);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<StoreApplication>();
  const [review, setReview] = useState<{
    fromDetails?: boolean;
    app: StoreApplication;
    decision: "APPROVED" | "REJECTED";
  }>();
  const load = useCallback(
    async (requestedPage: number) => {
      const epoch = ++generation.current;
      setLoading(true);
      setError(undefined);
      setData(undefined);
      try {
        const value = await listStoreApplications(
          requestedPage,
          10,
          filter === "ALL" ? undefined : filter,
          q,
        );
        if (epoch !== generation.current) return;
        setData(value);
        const last = Math.max(1, Math.ceil(value.total / value.size));
        if (requestedPage > last) setPage(last);
      } catch (cause) {
        if (epoch === generation.current) setError(cause);
      } finally {
        if (epoch === generation.current) setLoading(false);
      }
    },
    [filter, q],
  );
  useEffect(() => {
    void load(page);
    return () => {
      generation.current++;
    };
  }, [load, page]);
  useEffect(() => setReviewBlocked(false), [review?.app.id, review?.decision]);
  const counts = data?.status_counts ?? {
    ALL: filter === "ALL" ? data?.total : undefined,
    PENDING: undefined,
    APPROVED: undefined,
    REJECTED: undefined,
  };
  const visibleItems = data?.items ?? [];
  async function reloadReview() {
    if (!review || decisionInFlight.current) return;
    decisionInFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const result = await listStoreApplications(
        1,
        10,
        undefined,
        review.app.id,
      );
      const fresh = result.items.find((app) => app.id === review.app.id);
      if (!fresh)
        throw new Error(
          "Chưa đọc được đúng hồ sơ. Giữ quyết định dừng và đọc lại trước khi tiếp tục.",
        );
      if (fresh.status !== "PENDING") {
        setReview(undefined);
        setNotice(
          "Hồ sơ đã được xử lý: " +
            (labels[fresh.status ?? ""] ?? fresh.status),
        );
        await load(page);
      } else {
        setReview({ ...review, app: fresh });
        setReviewBlocked(false);
      }
    } catch (cause) {
      setError(cause);
    } finally {
      decisionInFlight.current = false;
      setBusy(false);
    }
  }
  const submitReview = async (reason?: string) => {
    if (!review || decisionInFlight.current || reviewBlocked || (review.decision === "APPROVED" && review.app.applicant_status === "LOCKED")) return;
    decisionInFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      if (!review.app.id || review.app.version === undefined)
        throw new Error(
          "Thiếu mã hoặc phiên bản hồ sơ. Đọc lại trước khi quyết định.",
        );
      await reviewStoreApplication(review.app.id, {
        status: review.decision,
        expected_version: review.app.version,
        ...(review.decision === "REJECTED" && reason
          ? { decision_reason: reason }
          : {}),
      });
      setNotice(
        dataMode === "fixture"
          ? `Updated fixture ${review.app.proposed_name}. No real Store or membership was created.`
          : (review.decision === "APPROVED"
              ? "Đã duyệt hồ sơ "
              : "Đã từ chối hồ sơ ") +
              review.app.proposed_name +
              ".",
      );
      setReview(undefined);
      setSelected(undefined);
      await load(page);
    } catch (cause) {
      if (
        isUncertainMutation(cause) ||
        (cause instanceof ApiError && cause.status === 409)
      )
        setReviewBlocked(true);
      setError(cause);
    } finally {
      decisionInFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <section>
      <SellerPageHeader
        title="Hồ sơ mở Shop"
        actions={<SellerRefreshButton busy={loading} onClick={() => void load(page)} />}
      />
      {dataMode === "fixture" && (
        <div className="store-app-demo-banner">
          <strong>DỮ LIỆU MẪU</strong>
          <span>
            Đang hiển thị dữ liệu mẫu trên trình duyệt; thao tác duyệt không tạo Shop thật.
          </span>
        </div>
      )}
      {notice && (
        <p role="status">
          {notice}
        </p>
      )}
      {error !== undefined && (
        <ErrorView
          error={error}
          onRetry={() => void load(page)}
          retryBusy={loading || busy}
        />
      )}
      <div className="seller-panel admin-panel">
        <SellerTabs
          label="Lọc hồ sơ theo trạng thái"
          value={filter}
          onChange={setFilter}
          items={(["ALL", "PENDING", "APPROVED", "REJECTED"] as Filter[]).map((value) => ({
            value,
            label: value === "ALL" ? "Tất cả" : labels[value],
            count: counts[value],
          }))}
        />
        <div className="admin-filters">
          <label className="inset-field">
            <span>Tìm hồ sơ</span>
            <input
              type="search"
              maxLength={200}
              placeholder="Tên Shop, người nộp hoặc mã hồ sơ"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setSearch(e.target.value);
              }}
            />
          </label>
        </div>
        {loading ? (
          <Loading />
        ) : !error && visibleItems.length === 0 ? (
          <Empty>Không có hồ sơ phù hợp.</Empty>
        ) : (
          !error && (
            <>
              <h2 className="admin-count">{(data?.total ?? 0).toLocaleString("vi-VN")} hồ sơ</h2>
              <div className="market-table-scroll" role="region" aria-label="Danh sách hồ sơ, cuộn ngang để xem đủ cột" tabIndex={0}>
                <table className="admin-applications">
                  <thead>
                    <tr>
                      <th>Tên Shop</th>
                      <th>Liên hệ</th>
                      <th>Trạng thái</th>
                      <th>Lý do từ chối</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleItems.map((app) => (
                      <tr key={app.id}>
                        <td>
                          {app.proposed_name}
                          <details className="technical-id">
                            <summary>Mã hồ sơ</summary>
                            <small>{app.id}</small>
                          </details>
                        </td>
                        <td>{app.contact}</td>
                        <td>
                          <StatusBadge status={app.status ?? "PENDING"} />
                          {app.applicant_status === "LOCKED" && <p>Tài khoản bị khóa, chưa thể duyệt.</p>}
                        </td>
                        <td>{app.decision_reason || "—"}</td>
                        <td>
                          <div className="admin-row-actions">
                            <button
                              type="button"
                              className="ui-button ui-button-secondary"
                              onClick={() => setSelected(app)}
                              aria-label={`Xem hồ sơ ${app.proposed_name}`}
                            >
                              Xem chi tiết
                            </button>
                            {app.status === "PENDING" && (
                              <>
                                <button
                                  type="button"
                                  className="ui-button ui-button-secondary"
                                  aria-label={`Từ chối hồ sơ ${app.proposed_name}`}
                                  onClick={() => setReview({ app, decision: "REJECTED" })}
                                  disabled={busy}
                                >
                                  Từ chối
                                </button>
                                <button
                                  type="button"
                                  className="ui-button ui-button-secondary"
                                  aria-label={`Duyệt hồ sơ ${app.proposed_name}`}
                                  onClick={() => setReview({ app, decision: "APPROVED" })}
                                  disabled={busy || app.applicant_status === "LOCKED"}
                                >
                                  Duyệt
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        )}
        {data && !loading && (
          <Pagination
            page={data.page}
            size={data.size}
            total={data.total}
            showTotal={false}
            onPage={setPage}
          />
        )}
      </div>
      {selected && (
        <Modal
          labelledBy="detail-title"
          onClose={() => setSelected(undefined)}
        >
          <section className="shop-dialog seller-dialog">
            <h2 id="detail-title">{selected.proposed_name}</h2>
            <div className="shop-dialog-body">
              <dl className="admin-facts">
                <div><dt>Người nộp</dt><dd>{selected.applicant_display_name ?? "Chưa có tên"}</dd></div>
                <div><dt>Email</dt><dd>{selected.applicant_email ?? selected.contact}</dd></div>
                <div><dt>Liên hệ</dt><dd>{selected.contact}</dd></div>
                <div><dt>Trạng thái</dt><dd><StatusBadge status={selected.status ?? "PENDING"} />{selected.applicant_status === "LOCKED" && " Tài khoản bị khóa, chưa thể duyệt."}</dd></div>
                {selected.decision_reason && <div><dt>Lý do từ chối</dt><dd>{selected.decision_reason}</dd></div>}
              </dl>
              <details className="technical-id"><summary>Mã kỹ thuật</summary>
                <small>Hồ sơ: {selected.id} {selected.id && <CopyButton value={selected.id} compact label="Chép mã hồ sơ"/>}</small>
                <small>Tài khoản: {selected.applicant_user_id ?? "chưa rõ"} {selected.applicant_user_id && <CopyButton value={selected.applicant_user_id} compact label="Chép mã tài khoản"/>}</small>
              </details>
            </div>
            <footer>
              <UiButton type="button" variant="secondary" onClick={() => setSelected(undefined)}>
                Đóng
              </UiButton>
              {selected.status === "PENDING" && (
                <>
                  <UiButton
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setReview({ app: selected, decision: "REJECTED", fromDetails:true });
                      setSelected(undefined);
                    }}
                  >
                    Từ chối
                  </UiButton>
                  <UiButton
                    type="button"
                    variant="primary"
                    disabled={selected.applicant_status === "LOCKED"}
                    onClick={() => {
                      setReview({ app: selected, decision: "APPROVED", fromDetails:true });
                      setSelected(undefined);
                    }}
                  >
                    Duyệt hồ sơ
                  </UiButton>
                </>
              )}
            </footer>
          </section>
        </Modal>
      )}
      {review && (
        <ReviewDialog
          app={review.app}
          decision={review.decision}
          busy={busy}
          error={error}
          blocked={reviewBlocked}
          onReload={() => void reloadReview()}
          onCancel={() => { if (review.fromDetails) setSelected(review.app); setReview(undefined); }}
          onConfirm={(reason) => void submitReview(reason)}
        />
      )}
    </section>
  );
}

export const storeApplicationAdminRoutes: RouteObject[] = [
  {
    path: "/admin/store-applications",
    element: (
      <ProtectedRoute roles={["ADMIN"]}>
        <AdminStoreApplicationPage />
      </ProtectedRoute>
    ),
  },
];
