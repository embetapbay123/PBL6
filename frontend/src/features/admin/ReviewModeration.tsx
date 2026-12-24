import { Modal } from "../../components/Modal";
import { SellerRefreshButton, SellerTabs } from "../../components/seller/SellerPage";
import { StarRating } from "../../components/StarRating";
import { useAdminParties, AdminStoreIdentity } from "./AdminParties";
import { useConfirm } from "../../components/ConfirmDialog";
import { useUnsavedChanges } from "../../components/useUnsavedChanges";
import { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { callOperation } from "../../api/operations";
import { ApiError, isUncertainMutation } from "../../api/client";
import type { OperationOutputs } from "../../api/operations.generated";
import {
  ErrorView,
  Loading,
  Pagination,
  Empty,
} from "../../bootstrap/components";
type Review = OperationOutputs["listAdminReviews"]["items"][number];
export function ReviewModeration() {
  const [status, setStatus] = useState<"" | "VISIBLE" | "HIDDEN">(""),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0),
    [selectedId, setSelectedId] = useState("");
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ["admin-reviews", status, page],
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: () =>
      callOperation("listAdminReviews", {
        query: { page, size: 20, ...(status ? { status } : {}) },
      }),
  });
  useEffect(() => {
    if (!query.data || query.error || query.isFetching) return;
    const last = Math.max(1, Math.ceil(query.data.total / query.data.size));
    if (page > last) setPage(last);
  }, [page, query.data, query.error, query.isFetching]);
  const parties = useAdminParties(query.data?.items.map(item=>item.store_id) ?? []);
  const [drafts,setDrafts] = useState<Record<string,string>>({});
  const [pending,setPending] = useState(false);
  useUnsavedChanges(pending || Object.values(drafts).some(text=>text.trim()));
  async function reload() {
    cache.removeQueries({queryKey:["admin-reviews"], type:"inactive"});
    const result = await query.refetch();
    if (result.error) throw result.error;
    setRevision((n) => n + 1);
  }
  const selected = query.error ? undefined : query.data?.items.find((review) => review.id === selectedId);
  const draftKey = selected ? selected.id + ":" + selected.version : "";
  return (
    <section
      id="moderation-reviews"
      className="seller-panel admin-panel"
      aria-label="Kiểm duyệt đánh giá"
    >
      <div className="admin-panel-title">
        <SellerTabs
          variant="chips"
          label="Trạng thái đánh giá"
          value={status}
          onChange={(value) => {
            if (pending) return;
            setStatus(value);
            setPage(1);
          }}
          items={[
            { value: "", label: "Tất cả" },
            { value: "VISIBLE", label: "Đang hiển thị" },
            { value: "HIDDEN", label: "Đã ẩn" },
          ]}
        />
        <SellerRefreshButton busy={query.isFetching} onClick={() => void reload().catch(() => {})} />
      </div>
      {query.isLoading && <Loading />}
      {query.error && (
        <ErrorView error={query.error} onRetry={() => void query.refetch()} />
      )}
      {query.data && !query.error && (
        <>
          {!query.data.items.length ? (
            <Empty>Không có đánh giá trong bộ lọc này.</Empty>
          ) : (
            <>
              <h2 className="admin-count">{query.data.total.toLocaleString("vi-VN")} đánh giá</h2>
              <div className="market-table-scroll" role="region" aria-label="Danh sách đánh giá, cuộn ngang để xem đủ cột" tabIndex={0}>
                <table className="admin-moderation-table">
                  <thead>
                    <tr>
                      <th>Đánh giá</th>
                      <th>Sản phẩm</th>
                      <th>Shop</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.items.map((review) => (
                      <tr key={review.id}>
                        <td>
                          <StarRating rating={review.rating} />
                          <p>{review.body || "Không có nội dung chữ."}</p>
                          <small className="admin-muted">{review.created_at && new Date(review.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) + " · "}Mã #{review.id.slice(-8).toUpperCase()}</small>
                        </td>
                        <td>
                          <Link to={"/products/" + review.product_id} target="_blank" rel="noopener noreferrer">
                            {review.product_title ?? "Xem sản phẩm"} <span className="sr-only">(mở tab mới)</span>
                          </Link>
                        </td>
                        <td><AdminStoreIdentity compact id={review.store_id} parties={parties}/></td>
                        <td>
                          <span className={"market-badge " + (review.status === "HIDDEN" ? "is-warning" : "is-success")}>{review.status === "HIDDEN" ? "Đã ẩn" : "Đang hiển thị"}</span>
                          {review.status === "HIDDEN" && <p>Lý do: {review.hidden_reason ?? "chưa có trong lịch sử"}</p>}
                        </td>
                        <td>
                          <button type="button" className="ui-button ui-button-secondary" disabled={pending}
                            aria-label={(review.status === "HIDDEN" ? "Hiện lại" : "Ẩn") + " đánh giá #" + review.id.slice(-8).toUpperCase()}
                            onClick={() => setSelectedId(review.id)}>
                            {review.status === "HIDDEN" ? "Hiện lại" : "Ẩn"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <Pagination
            page={page}
            size={query.data.size}
            total={query.data.total}
            showTotal={false}
            onPage={next=>{if(!pending)setPage(next);}}
          />
        </>
      )}
      {selected && (
        <Moderate
          key={draftKey + ":" + revision}
          review={selected}
          reason={drafts[draftKey] ?? ""}
          setReason={value=>setDrafts(all=>({...all,[draftKey]:value}))}
          onPending={setPending}
          onClose={() => setSelectedId("")}
          reload={reload}
        />
      )}
    </section>
  );
}
function Moderate({
  review, reason, setReason, onPending, onClose,
  reload,
}: {
  review: Review;
  onClose: () => void;
  reason:string;
  setReason:(value:string)=>void;
  onPending:(value:boolean)=>void;
  reload: () => Promise<void>;
}) {
  const { confirm, dialog } = useConfirm();
  const [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false),
    [error, setError] = useState<unknown>();

  async function closeDecision() {
    if (busy) return;
    if (
      !blocked && reason.trim() &&
      !(await confirm({
        title: "Bỏ lý do chưa gửi?",
        description:
          "Nội dung chưa lưu sẽ bị bỏ. Chưa có quyết định kiểm duyệt nào được gửi.",
        confirmLabel: "Bỏ bản nháp",
      }))
    )
      return;
    setReason("");
    onClose();
    // The result was unclear: show the current state before anyone decides again.
    if (blocked) void reload().catch(() => {});
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || blocked || !reason.trim()) return;
    setBusy(true);
    onPending(true);
    setError(undefined);
    const input = {
      path: { id: review.id },
      body: { expected_version: review.version, reason: reason.trim() },
    };
    try {
      if (review.status === "HIDDEN")
        await callOperation("restoreReview", input);
      else await callOperation("hideReview", input);
      setReason("");
      onClose();
      await reload();
    } catch (e) {
      setError(e);
      if (isUncertainMutation(e) || (e instanceof ApiError && e.status === 409))
        setBlocked(true);
    } finally {
      setBusy(false);
      onPending(false);
    }
  }
  const hidden = review.status === "HIDDEN", action = hidden ? "Hiện lại đánh giá" : "Ẩn đánh giá";
  return (
    <>
      {dialog}
      <Modal label={action} busy={busy} onClose={() => void closeDecision()}>
        <form className="shop-dialog seller-dialog" onSubmit={submit}>
          <h2>{action}</h2>
          <div className="shop-dialog-body">
            <StarRating rating={review.rating} />
            <p>{review.body || "Không có nội dung chữ."}</p>
            <label>
              Lý do kiểm duyệt
              <textarea
                autoFocus
                required
                rows={3}
                maxLength={200}
                disabled={busy || blocked}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            {error !== undefined && <ErrorView error={error} />}
          </div>
          <footer>
            <button type="button" className="ui-button ui-button-secondary" disabled={busy} onClick={() => void closeDecision()}>Hủy</button>
            {blocked ? (
              <button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={() => void reload().catch(setError)}>
                Làm mới
              </button>
            ) : (
              <button className={"ui-button " + (hidden ? "ui-button-primary" : "ui-button-danger")} disabled={busy || !reason.trim()}>
                {busy ? "Đang lưu…" : action}
              </button>
            )}
          </footer>
        </form>
      </Modal>
    </>
  );
}
