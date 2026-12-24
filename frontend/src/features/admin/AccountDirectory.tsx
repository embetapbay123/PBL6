import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../api/auth-context";
import { ApiError, isUncertainMutation } from "../../api/client";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";
import {
  Empty,
  ErrorView,
  Loading,
  Pagination,
} from "../../bootstrap/components";
import { Modal } from "../../components/Modal";
import {
  SellerPageHeader,
  SellerRefreshButton,
  SellerTabs,
} from "../../components/seller/SellerPage";

type User = OperationOutputs["listUsers"]["items"][number];
type Store = OperationOutputs["listStores"]["items"][number];
type Entry = User | Store;
type State = "ACTIVE" | "LOCKED";
const statusLabel = (status: string) =>
  status === "ACTIVE"
    ? "Đang hoạt động"
    : status === "LOCKED"
      ? "Đã khóa"
      : status === "PENDING_VERIFICATION"
        ? "Chờ xác minh email"
        : status;
const label = (entry: Entry) =>
  "email" in entry ? entry.display_name || entry.email : entry.name;
const directoryQuery = (q:string) => q.trim().replace(/^#\s*(?=(?:[a-f0-9]{8}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$)/i,"");
function Status({ status }: { status: string }) {
  return (
    <span
      className={
        "market-badge" +
        (status === "ACTIVE" ? " is-success" : status === "LOCKED" ? " is-danger" : " is-warning")
      }
    >
      {statusLabel(status)}
    </span>
  );
}
/** Full ids stay one click away for matching against logs and support requests. */
function References({ entry }: { entry: Entry }) {
  return (
    <details className="technical-id">
      <summary>Mã #{entry.id.slice(-8).toUpperCase()}</summary>
      <small>{entry.id}</small>
      {"name" in entry && entry.owner_user_id && (
        <small>Chủ Shop: {entry.owner_user_id}</small>
      )}
    </details>
  );
}
function Contact({ entry }: { entry: Entry }) {
  if ("email" in entry) return <>{entry.email}</>;
  const owner = entry.owner_display_name || entry.owner_email;
  return entry.owner_user_id ? (
    <Link to={"/admin?tab=users&q=" + entry.owner_user_id}>
      {owner || "Xem tài khoản"}
    </Link>
  ) : (
    <>{owner || "Chưa rõ"}</>
  );
}

/** The same identified, versioned decision applies to both account and Store directories. */
export function AccountDirectory({ kind }: { kind: "users" | "stores" }) {
  const { session } = useAuth(),
    [params, setParams] = useSearchParams();
  const allowed =
    !!session?.context?.roles.includes("ADMIN") &&
    !!session?.context?.role_permissions?.includes("platform.admin");
  const rawPage = Number(params.get("page")),
    page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const q = directoryQuery(params.get("q") ?? ""),
    status: State | "" =
      params.get("status") === "ACTIVE"
        ? "ACTIVE"
        : params.get("status") === "LOCKED"
          ? "LOCKED"
          : "";
  const [search, setSearch] = useState(q),
    [selected, setSelected] = useState<{ entry: Entry; next: State }>(),
    [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false),
    [decisionError, setDecisionError] = useState<unknown>(),
    [notice, setNotice] = useState(""),
    [readback, setReadback] = useState("");
  const inFlight = useRef(false);
  useEffect(() => setSearch(q), [q]);
  const query = useQuery<{
    items: Entry[];
    total: number;
    page: number;
    size: number;
  }>({
    queryKey: ["admin-directory", kind, page, q, status],
    staleTime: 0,
    enabled: allowed,
    queryFn: async ({ signal }) => {
      const input = {
        query: {
          page,
          size: 20,
          ...(q ? { q } : {}),
          ...(status ? { status } : {}),
        },
      };
      return kind === "users"
        ? callOperation("listUsers", input, { signal })
        : callOperation("listStores", input, { signal });
    },
  });
  useEffect(() => {
    if (
      query.data &&
      !query.isFetching &&
      !query.error &&
      page > Math.max(1, Math.ceil(query.data.total / query.data.size))
    )
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set(
            "page",
            String(
              Math.max(1, Math.ceil(query.data!.total / query.data!.size)),
            ),
          );
          return next;
        },
        { replace: true },
      );
  }, [query.data, query.isFetching, query.error, page]);
  const filters = (key: string, value: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("page");
      const text = directoryQuery(search);
      text ? next.set("q", text) : next.delete("q");
      if (key !== "q") value ? next.set(key, value) : next.delete(key);
      return next;
    });
  function choose(entry: Entry) {
    setSelected({
      entry,
      next: entry.status === "ACTIVE" ? "LOCKED" : "ACTIVE",
    });
    setReason("");
    setDecisionError(undefined);
    setBlocked(false);
    setReadback("");
    setNotice("");
  }
  function close() {
    if (!busy) setSelected(undefined);
  }
  async function reconcile() {
    if (!selected || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setDecisionError(undefined);
    try {
      const input = { query: { page: 1, size: 10, q: selected.entry.id } };
      const result =
        kind === "users"
          ? await callOperation("listUsers", input)
          : await callOperation("listStores", input);
      const entry = result.items.find((row) => row.id === selected.entry.id);
      if (!entry || !Number.isSafeInteger(entry.version))
        throw new Error(
          "Chưa đọc được đúng dữ liệu mới nhất nên thao tác vẫn dừng. Kiểm tra nhật ký hoặc liên hệ hỗ trợ.",
        );
      if (entry.status === selected.next) {
        setSelected(undefined);
        setNotice(
          "Đã đối chiếu: " +
            label(entry) +
            " hiện " +
            statusLabel(entry.status).toLowerCase() +
            ". Không gửi lại thay đổi. Có thể tra nhật ký để xác định người thực hiện.",
        );
        void query.refetch();
      } else {
        setSelected({ ...selected, entry });
        setReadback(
          "Đã đọc lại: " +
            statusLabel(entry.status).toLowerCase() +
            ". Kiểm tra lý do và xác nhận lại nếu vẫn cần thay đổi.",
        );
        setBlocked(false);
      }
    } catch (error) {
      setDecisionError(error);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function submit() {
    if (
      !selected ||
      inFlight.current ||
      blocked ||
      !reason.trim() ||
      !Number.isSafeInteger(selected.entry.version)
    )
      return;
    inFlight.current = true;
    setBusy(true);
    setDecisionError(undefined);
    try {
      const input = {
        path: { id: selected.entry.id },
        body: {
          status: selected.next,
          reason: reason.trim(),
          expected_version: selected.entry.version!,
        },
      };
      // An account that never verified its email is unlocked back to waiting for verification.
      const saved: { status: string } =
        kind === "users"
          ? await callOperation("updateUserState", input)
          : await callOperation("updateStoreState", input);
      setNotice(
        "Đã cập nhật " +
          label(selected.entry) +
          ": " +
          statusLabel(saved.status) +
          ".",
      );
      setSelected(undefined);
      void query.refetch();
    } catch (error) {
      setDecisionError(error);
      if (
        isUncertainMutation(error) ||
        (error instanceof ApiError && error.status === 409)
      )
        setBlocked(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  if (!allowed)
    return (
      <ErrorView
        error={
          new ApiError(
            403,
            "FORBIDDEN",
            "Bạn chưa có quyền quản trị tài khoản và Shop.",
          )
        }
      />
    );
  const subject = kind === "users" ? "tài khoản" : "Shop";
  const own = (entry: Entry) =>
    kind === "users" && entry.id === session?.context?.user_id;
  const action = (entry: Entry) =>
    own(entry) ? (
      <span className="admin-muted" title="Không thể tự khóa tài khoản đang đăng nhập">
        Tài khoản của bạn
      </span>
    ) : (
      <button
        type="button"
        className="ui-button ui-button-secondary"
        aria-label={
          (entry.status === "ACTIVE" ? "Khóa " : "Mở khóa ") + subject + " " + label(entry)
        }
        disabled={
          busy ||
          query.isFetching ||
          !Number.isSafeInteger(entry.version) ||
          !["ACTIVE", "LOCKED"].includes(entry.status)
        }
        onClick={() => choose(entry)}
      >
        {entry.status === "ACTIVE" ? "Khóa" : "Mở khóa"}
      </button>
    );
  return (
    <section>
      <SellerPageHeader
        title={kind === "users" ? "Tài khoản" : "Shop"}
        actions={
          <SellerRefreshButton
            busy={query.isFetching}
            onClick={() => void query.refetch()}
          />
        }
      />
      {notice && <p role="status">{notice}</p>}
      <div className="seller-panel admin-panel">
        <SellerTabs
          label={"Trạng thái " + subject}
          value={status}
          onChange={(value) => filters("status", value)}
          items={[
            { value: "", label: "Tất cả" },
            { value: "ACTIVE", label: "Đang hoạt động" },
            { value: "LOCKED", label: "Đã khóa" },
          ]}
        />
        <form
          className="admin-filters"
          onSubmit={(event) => {
            event.preventDefault();
            filters("q", search.trim());
          }}
        >
          <label className="inset-field">
            <span>Tìm {subject}</span>
            <input
              type="search"
              maxLength={200}
              placeholder={
                kind === "users" ? "Tên, email hoặc mã tài khoản" : "Tên Shop, chủ Shop hoặc mã Shop"
              }
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <button className="ui-button ui-button-secondary">Tìm kiếm</button>
          <button
            type="button"
            className="ui-button ui-button-secondary"
            disabled={!q && !search}
            onClick={() => {
              setSearch("");
              setParams((current) => {
                const next = new URLSearchParams(current);
                next.delete("q");
                next.delete("page");
                return next;
              });
            }}
          >
            Đặt lại
          </button>
        </form>
        {query.isPending && <Loading />}
        {query.error && (
          <ErrorView error={query.error} onRetry={() => void query.refetch()} />
        )}
        {query.data && !query.error && (
          <>
            {!query.data.items.length ? (
              <Empty>{q || status ? <>Không có {subject} phù hợp bộ lọc.</> : <>Chưa có {subject} trong hệ thống.</>}</Empty>
            ) : (
              <>
                <h2 className="admin-count">
                  {query.data.total.toLocaleString("vi-VN")} {subject}
                </h2>
                <div
                  className="market-table-scroll admin-directory-table"
                  role="region"
                  aria-label={"Danh sách " + subject + ", cuộn ngang để xem đủ cột"}
                  tabIndex={0}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>{kind === "users" ? "Tên" : "Tên Shop"}</th>
                        <th>{kind === "users" ? "Email" : "Chủ Shop"}</th>
                        <th>Trạng thái</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {query.data.items.map((entry) => (
                        <tr key={entry.id}>
                          <td>
                            {label(entry)}
                            <References entry={entry} />
                          </td>
                          <td><Contact entry={entry} /></td>
                          <td><Status status={entry.status} /></td>
                          <td>{action(entry)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div
                  className="admin-directory-cards"
                  role="list"
                  aria-label={"Các " + subject + " phù hợp"}
                >
                  {query.data.items.map((entry) => (
                    <article
                      role="listitem"
                      className="store-audit-card"
                      key={entry.id}
                    >
                      <h3>{label(entry)}</h3>
                      <p>{kind === "stores" && "Chủ Shop: "}<Contact entry={entry} /></p>
                      <p><Status status={entry.status} /></p>
                      <References entry={entry} />
                      {action(entry)}
                    </article>
                  ))}
                </div>
              </>
            )}
            <Pagination
              page={page}
              size={query.data.size}
              total={query.data.total}
              showTotal={false}
              onPage={(value) =>
                setParams((current) => {
                  const next = new URLSearchParams(current);
                  next.set("page", String(value));
                  return next;
                })
              }
            />
          </>
        )}
      </div>
      {selected && (
        <Modal
          label={(selected.next === "LOCKED" ? "Khóa " : "Mở khóa ") + subject}
          busy={busy}
          onClose={()=>{if (!reason.trim()) close();}}
        >
          <form
            className="shop-dialog seller-dialog"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <h2>
              {selected.next === "LOCKED" ? "Khóa" : "Mở khóa"} {subject}
            </h2>
            <div className="shop-dialog-body">
              <dl className="admin-facts">
                <div><dt>{kind === "users" ? "Tài khoản" : "Shop"}</dt><dd>{label(selected.entry)}</dd></div>
                <div><dt>{kind === "users" ? "Email" : "Chủ Shop"}</dt><dd><Contact entry={selected.entry} /></dd></div>
                <div><dt>Hiện tại</dt><dd>{statusLabel(selected.entry.status)}</dd></div>
              </dl>
              <References entry={selected.entry} />
              <p>
                {kind === "users"
                  ? selected.next === "LOCKED"
                    ? "Tài khoản ngừng đăng nhập và các phiên hiện hành bị từ chối. Việc này không tự khóa Shop hoặc hủy đơn, hoàn tiền."
                    : "Tài khoản được hoạt động lại. Các phiên đã thu hồi không được phục hồi; người dùng cần đăng nhập lại."
                  : selected.next === "LOCKED"
                    ? "Shop ngừng bán. Việc này không khóa tài khoản chủ Shop và không tự hủy đơn hoặc hoàn tiền các đơn đã có."
                    : "Shop được hoạt động lại. Trạng thái bán và kiểm duyệt từng sản phẩm được giữ nguyên."}
              </p>
              {own(selected.entry) && selected.next === "LOCKED" && (
                <p role="note">
                  Đây là tài khoản đang dùng. Khóa sẽ khiến bạn không thể tiếp tục
                  phiên quản trị này.
                </p>
              )}
              <label>
                Lý do quyết định
                <textarea
                  required
                  rows={3}
                  maxLength={200}
                  value={reason}
                  disabled={busy || blocked}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              {readback && <p role="status">{readback}</p>}
              {decisionError !== undefined && <ErrorView error={decisionError} />}
              {blocked && (
                <p role="alert">
                  Chưa gửi lại. Bấm Làm mới để xem trạng thái hiện tại trước khi
                  tiếp tục.
                </p>
              )}
            </div>
            <footer>
              <button className="ui-button ui-button-secondary" disabled={busy} type="button" onClick={close}>
                Hủy
              </button>
              {blocked ? (
                <button
                  className="ui-button ui-button-primary"
                  disabled={busy}
                  type="button"
                  onClick={() => void reconcile()}
                >
                  Làm mới
                </button>
              ) : (
                <button
                  className={"ui-button " + (selected.next === "LOCKED" ? "ui-button-danger" : "ui-button-primary")}
                  disabled={busy || !reason.trim()}
                >
                  {busy
                    ? "Đang xử lý…"
                    : (selected.next === "LOCKED" ? "Khóa " : "Mở khóa ") + subject}
                </button>
              )}
            </footer>
          </form>
        </Modal>
      )}
    </section>
  );
}
