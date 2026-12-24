import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Maximize2, MessageSquare, Minimize2, X } from "lucide-react";
import { useChat } from "./ChatProvider";
import { useAuth } from "../api/auth-context";
import { callOperation } from "../api/operations";
import { AiChatPanel } from "../features/customer/CustomerChatWidget";
import { MessagesWorkspace } from "./ConversationWorkspace";

/** Two overlapping speech bubbles, drawn for PBL6. */
function ChatGlyph({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M4 3h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H8l-4 3.2V14a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2.2 3.6v1.4h6.6V6.600Zm0 3v1.400h4.400V9.600Z" fillRule="evenodd" />
      <path d="M18.600 7.500H20a2 2 0 0 1 2 2V16a2 2 0 0 1-2 2v3l-3.800-3H10a2 2 0 0 1-1.900-1.400l.6-.6h7.900a2 2 0 0 0 2-2Z" />
    </svg>
  );
}

export function ChatCenter() {
  const chat = useChat(),
    { ui } = chat,
    { session, restoring } = useAuth(),
    location = useLocation(),
    dialog = useRef<HTMLDialogElement>(null),
    opener = useRef<HTMLElement | null>(null),
    wasOpen = useRef(false);
  const [mobile, setMobile] = useState(
    () => matchMedia("(max-width:767px)").matches,
  );
  const [expanded, setExpanded] = useState(false);
  const [visible, setVisible] = useState(
    () => document.visibilityState === "visible",
  );
  const customer = !!session?.context?.roles.includes("CUSTOMER"),
    excluded =
      /^\/(seller|admin|customer\/messages)(\/|$)/.test(location.pathname) ||
      (!!session && !customer);
  const open = ui.status === "open" && !excluded;

  const conversationsQuery = useQuery({
    queryKey: ["conversations", "CUSTOMER", 1, "", false],
    enabled: customer && !excluded,
    refetchInterval: open ? 10000 : 30000,
    queryFn: () => callOperation("listOwnConversations", { query: { page: 1, size: 20 } }),
  });
  const unreadTotal = conversationsQuery.data?.unread_total ?? 0;

  useEffect(() => {
    const media = matchMedia("(max-width:767px)"),
      change = () => setMobile(media.matches),
      visibility = () => setVisible(document.visibilityState === "visible");
    media.addEventListener("change", change);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      media.removeEventListener("change", change);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (element.open) element.close();
    if (open) {
      wasOpen.current = true;
      if (!opener.current)
        opener.current =
          document.activeElement instanceof HTMLElement &&
          document.activeElement !== document.body
            ? document.activeElement
            : (Array.from(
                document.querySelectorAll<HTMLElement>("[data-chat-opener]"),
              ).find((element) => element.getClientRects().length > 0) ?? null);
      if (mobile) element.showModal();
      else element.show();
    } else if (wasOpen.current) {
      wasOpen.current = false;
      const target =
        opener.current?.isConnected && opener.current.getClientRects().length > 0
          ? opener.current
          : Array.from(
              document.querySelectorAll<HTMLElement>("[data-chat-opener]"),
            ).find((element) => element.getClientRects().length > 0);
      target?.focus();
      opener.current = null;
    }
  }, [open, mobile]);
  useEffect(() => {
    if (!mobile || !window.visualViewport) return;
    const viewport = window.visualViewport,
      update = () => {
        dialog.current?.style.setProperty(
          "--chat-viewport-height",
          viewport.height + "px",
        );
        dialog.current?.style.setProperty(
          "--chat-viewport-top",
          viewport.offsetTop + "px",
        );
      };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      dialog.current?.style.removeProperty("--chat-viewport-height");
      dialog.current?.style.removeProperty("--chat-viewport-top");
    };
  }, [mobile]);
  const close = () => { setExpanded(false); chat.closeChat(); };
  return (
    <div
      className={
        "chat-center" +
        (/^\/(cart|checkout|products)(\/|$)/.test(location.pathname)
          ? " chat-center-purchase"
          : "")
      }
      hidden={excluded}
    >
      {!open && (
        <button
          type="button"
          disabled={restoring}
          className={"shopee-chat-dock" + (/^\/customer\/(orders|reviews|notifications)(\/|$)/.test(location.pathname) ? " is-desktop-only" : "")}
          onClick={() => chat.openChat(!session ? { tab: "ai" } : unreadTotal > 0 ? { tab: "store" } : {})}
          aria-label="Mở cửa sổ Chat"
          title={restoring ? "Đang khôi phục phiên đăng nhập…" : "Chat với Shop và Trợ lý AI"}
          data-chat-opener
        >
          <ChatGlyph />
          <span>Chat</span>
          {unreadTotal > 0 && <b>{unreadTotal > 99 ? "99+" : unreadTotal}</b>}
        </button>
      )}

      <dialog
        id="chat-center-dialog"
        ref={dialog}
        className={"chat-ui chat-dialog" + (expanded ? " chat-dialog-expanded" : "")}
        aria-label="Trung tâm chat"
        aria-modal={open && mobile ? true : undefined}
        onCancel={(event) => {
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          close();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && event.target instanceof HTMLElement &&
              event.target.closest("dialog") === event.currentTarget) {
            event.preventDefault();
            close();
          }
        }}
      >
        <header className="chat-header">
          <strong>Chat{unreadTotal > 0 && <small>({unreadTotal > 99 ? "99+" : unreadTotal})</small>}</strong>
        <div
          className="chat-tabs"
          role="tablist"
          aria-label="Kênh trò chuyện"
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
              return;
            event.preventDefault();
            const tab =
              event.key === "Home"
                ? "store"
                : event.key === "End"
                  ? "ai"
                  : ui.tab === "ai"
                    ? "store"
                    : "ai";
            chat.openChat({ tab });
            document.getElementById("chat-tab-" + tab)?.focus();
          }}
        >
          <button
            id="chat-tab-store"
            role="tab"
            tabIndex={ui.tab === "store" ? 0 : -1}
            aria-controls="chat-store"
            aria-selected={ui.tab === "store"}
            onClick={() => chat.openChat({ tab: "store" })}
          >
            <span>Shop</span>
          </button>
          <button
            id="chat-tab-ai"
            role="tab"
            tabIndex={ui.tab === "ai" ? 0 : -1}
            aria-controls="chat-ai"
            aria-selected={ui.tab === "ai"}
            onClick={() => chat.openChat({ tab: "ai" })}
          >
            <span>Trợ lý AI</span>
          </button>
        </div>
          <div className="chat-header-actions">
            {customer && ui.tab === "store" && (
              <Link
                to={ui.conversationId ? `/customer/messages/${ui.conversationId}` : "/customer/messages"}
                onClick={close}
                className="chat-icon-button"
                title="Mở toàn trang"
                aria-label="Mở toàn trang"
              >
                <ExternalLink size={16} />
              </Link>
            )}
            <button
              type="button"
              className="chat-icon-button"
              aria-label={expanded ? "Thu gọn kích thước" : "Mở rộng kích thước"}
              title={expanded ? "Thu gọn kích thước" : "Mở rộng kích thước"}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            <button
              type="button"
              className="chat-icon-button"
              aria-label="Đóng chat"
              title="Đóng"
              onClick={close}
            >
              <X size={18} />
            </button>
          </div>
        </header>
        <section
          role="tabpanel"
          id="chat-ai"
          aria-labelledby="chat-tab-ai"
          hidden={ui.tab !== "ai"}
        >
          <AiChatPanel key={session?.context?.user_id ?? 'guest'} active={open && visible && ui.tab === "ai"} />
        </section>
        <section
          role="tabpanel"
          id="chat-store"
          aria-labelledby="chat-tab-store"
          hidden={ui.tab !== "store"}
        >
          {customer ? (
            <MessagesWorkspace
              scope="CUSTOMER"
              id={ui.conversationId}
              compact
              active={open && visible && ui.tab === "store"}
              onSelect={(conversationId) =>
                chat.openChat({ tab: "store", conversationId })
              }
            />
          ) : (
            <div className="chat-signin">
              <MessageSquare size={36} aria-hidden="true" />
              <h2>Chat với Shop</h2>
              <p>Đăng nhập để hỏi về sản phẩm và xem các hội thoại của bạn.</p>
              <Link
                className="ui-button ui-button-primary"
                to="/login"
                onClick={close}
              >
                Đăng nhập để nhắn tin
              </Link>
            </div>
          )}
        </section>
      </dialog>
    </div>
  );
}
