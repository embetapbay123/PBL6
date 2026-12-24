import { FormEvent, Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../api/auth-context";
import { ApiError } from "../api/client";
import { callOperation } from "../api/operations";
import { ErrorView, Loading } from "../bootstrap/components";
import { useConfirm } from "../components/ConfirmDialog";
import {
  ArrowDown,
  ArrowLeft,
  BellOff,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  ChatAvatar,
  ChatComposer,
  ChatMessageContent,
  ChatPages,
  ToolPopover,
  chatDate,
} from "./ChatPrimitives";

import { useChat, conversationEntry } from "./ChatProvider";
import {mediaCapabilities} from './chat-media';
import {ChatAttachButton,ChatAttachmentView,ChatUploadTray} from './ChatMedia';
import { chatOrderPath, OrderCard, orderCode, ProductCard, TopicBar, type ChatTopic } from './ChatCards';
import { ChatSidePanel, OrderPicker, ProductPicker } from './ChatSidePanel';
import { QuickReplies } from './ChatQuickReplies';
import { dayLabel, listDate, previewText, productMention, splitDraft } from './chat-mention';
import { SellerPageHeader } from "../components/seller/SellerPage";

type Scope = "CUSTOMER" | "STORE";
export function MessagesWorkspace({
  scope,
  id,
  onSelect,
  active = true,
  compact = false,
  onFilters,
}: {
  scope: Scope;
  id?: string;
  onSelect?: (id: string) => void;
  active?: boolean;
  compact?: boolean;
  onFilters?: (params: string) => void;
}) {
  const { session } = useAuth();
  const member = session?.context?.store_membership;
  const allowed =
    scope === "CUSTOMER"
      ? !!session?.context?.roles.includes("CUSTOMER")
      : !!member &&
        member.status === "ACTIVE" &&
        (member.role === "OWNER" ||
          !!member.permissions?.includes("order.store.read_status_cancel"));
  const [urlParams,setUrlParams]=useSearchParams();
  const searchInputId=useId();
  const routeSearch=compact?'':(urlParams.get('q')??'').slice(0,200);
  const routePage=compact?1:Math.max(1,Math.min(1000000,Math.floor(Number(urlParams.get('page'))||1)));
  const [listPage, setListPage] = useState(routePage),
    [searchDraft,setSearchDraft]=useState(routeSearch),[search,setSearch]=useState(routeSearch),
    [onlyUnread,setOnlyUnread]=useState(false),[compactArchived,setCompactArchived]=useState(false),[archiveBusy,setArchiveBusy]=useState(false),[archiveBlocked,setArchiveBlocked]=useState(false),[archiveError,setArchiveError]=useState<unknown>(),[readError,setReadError]=useState<unknown>(),[readRetry,setReadRetry]=useState(0),[visible,setVisible]=useState(()=>document.visibilityState==='visible'),
    [messagePages, setMessagePages] = useState<Record<string, number>>({});
  const cache=useQueryClient(),navigate=useNavigate(),marked=useRef('');
  const { confirm, dialog: deleteDialog } = useConfirm();
  const deleteFlight = useRef(false);
  const currentConversation = useRef(id);
  useLayoutEffect(() => {
    currentConversation.current = id;
    return () => { currentConversation.current = undefined; };
  }, [id]);
  const [deletingId, setDeletingId] = useState<string>();
  const [deleteError, setDeleteError] = useState<unknown>();
  useEffect(()=>{
    if(compact)return;
    // A delayed router update must not replace text typed since the last submit.
    if(routeSearch!==search) setSearchDraft(routeSearch);
    setSearch(routeSearch);setListPage(routePage);
  },[compact,routeSearch,routePage]);
  function applySearch(value:string){
    const q=value.trim();setSearch(q);setListPage(1);
    if(!compact)setUrlParams(previous=>{const next=new URLSearchParams(previous);if(q)next.set('q',q);else next.delete('q');next.delete('page');return next;},{replace:true});
  }
  useEffect(()=>{
    if(searchDraft.trim()===search)return;
    const timer=setTimeout(()=>applySearch(searchDraft),300);
    return()=>clearTimeout(timer);
  },[searchDraft,search,compact,setUrlParams]);
  function changeListPage(page:number){
    setListPage(page);
    if(!compact)setUrlParams(previous=>{const next=new URLSearchParams(previous);if(page>1)next.set('page',String(page));else next.delete('page');return next;});
  }
  const showArchived=scope==='STORE' && (compact ? compactArchived : urlParams.get('archived')==='true');
  useEffect(() => {
    if (!onFilters) return;
    const next = new URLSearchParams();
    const draft = searchDraft.trim();
    if (draft) next.set('q',draft);
    if (showArchived) next.set('archived','true');
    if (draft === search && listPage > 1) next.set('page',String(listPage));
    onFilters(next.size ? '?' + next.toString() : '');
  },[onFilters,searchDraft,search,showArchived,listPage]);
  useEffect(()=>{const update=()=>setVisible(document.visibilityState==='visible');document.addEventListener('visibilitychange',update);return()=>document.removeEventListener('visibilitychange',update);},[]);
  const conversationKey = scope + ":" + id,
    messagePage = messagePages[conversationKey] ?? 1;
  const setMessagePage = (page: number) =>
    setMessagePages((current) => ({ ...current, [conversationKey]: page }));
  const chat = useChat(),
    entry = conversationEntry(chat.entries, scope, id),
    { draft, busy, error, notice, pending, order } = entry;
  const setDraft = (draft: string) => chat.patch(scope + ":" + id, { draft });
  const uploads=chat.uploads.entries[conversationKey]??[];
  const capability=useQuery({queryKey:['chat-media-capabilities',scope,id],enabled:allowed&&active&&!!id,retry:false,staleTime:60000,queryFn:({signal})=>mediaCapabilities(scope,id!,signal)});
  const base = scope === "CUSTOMER" ? "/customer/messages" : "/seller/messages";
  const threads = useQuery({
    queryKey: ["conversations", scope, listPage, search, showArchived, ...(onlyUnread ? ["unread"] : [])],
    enabled: allowed && active,
    refetchInterval: active ? 10000 : false,
    queryFn: ({signal}) =>
      scope === "CUSTOMER"
        ? callOperation("listOwnConversations", {
            query: { page: listPage, size: 20, ...(search?{q:search}:{}),...(onlyUnread?{unread:true}:{}) },
          }, {signal})
        : callOperation("listStoreConversations", {
            query: { page: listPage, size: 20, ...(search?{q:search}:{}),...(showArchived?{archived:true}:{}),...(onlyUnread?{unread:true}:{}) },
          }, {signal}),
  });
  const messages = useQuery({
    queryKey: ["conversation-messages", scope, id, messagePage],
    enabled: allowed && active && !!id,
    refetchInterval: active && messagePage === 1 ? 10000 : false,
    refetchOnWindowFocus: messagePage === 1,
    queryFn: async () => {
      const result =
        scope === "CUSTOMER"
          ? await callOperation("listOwnConversationMessages", {
              path: { id: id! },
              query: { page: messagePage, size: 20 },
            })
          : await callOperation("listStoreConversationMessages", {
              path: { id: id! },
              query: { page: messagePage, size: 20 },
            });
      if (
        result.conversation_id !== id ||
        (result.conversation && result.conversation.id !== id)
      )
        throw new ApiError(
          503,
          "CONVERSATION_CONTEXT_INVALID",
          "Kết quả không khớp hội thoại đã chọn. Hãy đọc lại trước khi gửi.",
        );
      // D-67: reading the newest page clears the customer's unread marker.
      if (scope === "CUSTOMER" && messagePage === 1) void cache.invalidateQueries({ queryKey: ["conversations", "CUSTOMER"] });
      return result;
    },
  });
  const log = useRef<HTMLDivElement>(null),
    following = useRef(true),
    position = useRef<{ key: string; latest?: string }>(undefined);
  const [side, setSide] = useState(true);
  const [away, setAway] = useState(false);
  const [newMessages, setNewMessages] = useState(false),
    historyKey = conversationKey + ":" + messagePage;
  useLayoutEffect(() => {
    const element = log.current;
    if (!element || !messages.data) return;
    const latest = messages.data.items[0]?.id,
      changed = position.current?.key !== historyKey;
    if (changed || following.current) {
      element.scrollTop = element.scrollHeight;
      following.current = true;
      setNewMessages(false);
    } else if (position.current?.latest !== latest) setNewMessages(true);
    position.current = { key: historyKey, latest };
  }, [historyKey, messages.data]);
  // Order and product cards load after the text: stay on the last message while they grow.
  useEffect(() => {
    const element = log.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (following.current) element.scrollTop = element.scrollHeight; });
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [historyKey, messages.data]);
  useEffect(()=>{
    const newest=messages.data?.items[0]?.id;
    if(scope!=='STORE'||!id||!active||!visible||messagePage!==1||!newest||messages.error||!following.current||threads.data?.unread_total===undefined)return;
    const key=id+':'+newest+':'+readRetry;if(marked.current===key)return;marked.current=key;let alive=true;
    callOperation('markStoreConversationRead',{path:{id},body:{message_id:newest}}).then(()=>{if(!alive)return;setReadError(undefined);void cache.invalidateQueries({queryKey:['conversations','STORE']});void cache.invalidateQueries({queryKey:['store-unread']});}).catch(error=>{if(alive)setReadError(error);});
    return()=>{alive=false;};
  },[scope,id,active,visible,messagePage,messages.data,messages.error,threads.data?.unread_total,readRetry,newMessages,cache]);
  useEffect(()=>{setArchiveError(undefined);setArchiveBlocked(false);setReadError(undefined);},[id]);
  function followLatest() {
    const element = log.current;
    if (element) {
      element.scrollTop = element.scrollHeight;
      following.current = true;
      setNewMessages(false);
      setAway(false);
    }
  }
  function send(event: FormEvent) {
    event.preventDefault();
    if (id && deletingId !== id && !messages.error && !messages.isLoading) {
      setMessagePage(1);
      void chat.send(scope, id);
    }
  }
  if (!allowed)
    return (
      <ErrorView
        error={
          new ApiError(
            403,
            "FORBIDDEN",
            "Bạn chưa có quyền truy cập tin nhắn của gian hàng.",
          )
        }
      />
    );
  const selected =
      (!messages.error ? messages.data?.conversation : undefined) ??
      threads.data?.items?.find((thread) => thread.id === id),
    rememberedName =
      scope === "CUSTOMER" && chat.ui.conversationId === id
        ? chat.ui.conversationName
        : undefined;
  const shown = messages.error ? [] : (messages.data?.items ?? []);
  // What the two sides are talking about: the newest order or product in view, else the last linked order.
  const topic = ((): ChatTopic | undefined => {
    for (const message of shown) {
      if (message.order_id) return { kind: "order", id: message.order_id };
      const product = message.sender_side === "CUSTOMER" && productMention(message.content);
      if (product) return { kind: "product", id: product.id, title: product.title };
    }
    const last = threads.data?.items?.find((thread) => thread.id === id)?.last_order_id;
    return last ? { kind: "order", id: last } : undefined;
  })();
  const mentionedOrders = [...new Set([...shown.flatMap((message) => message.order_id ?? []), ...(topic?.kind === "order" ? [topic.id] : [])])];
  const leave = () => chat.closeChat();
  const written = splitDraft(pending?.content ?? draft), draftProduct = productMention(written.product.trim());
  function sendNow(content: string) {
    if (!id) return;
    setMessagePage(1);
    following.current = true;
    void chat.send(scope, id, content);
  }
  const uploadsLocked = busy || !!pending || !!messages.error || messages.isLoading || deletingId === id;
  const name = selected
    ? scope === "CUSTOMER"
      ? selected.store_name
      : selected.customer_name
    : (rememberedName ?? "Hội thoại");
  const listed=threads.data?.items?.find(thread=>thread.id===id);
  // Reading a conversation takes it out of "Chưa đọc"; keep its row until another one is opened.
  const lastListed=useRef(listed);
  useEffect(()=>{if(listed)lastListed.current=listed;},[listed]);
  const kept=onlyUnread&&!!id&&!listed&&lastListed.current?.id===id?{...lastListed.current!,unread_count:0}:undefined;
  const selectedThread=listed??kept;
  const rows=[...(kept?[kept]:[]),...(threads.data?.items??[])];
  // An older server sends no pin or mute state and rejects the unread filter.
  const [extras,setExtras]=useState(false);
  useEffect(()=>{if(threads.data?.items?.some(thread=>thread.pinned!==undefined))setExtras(true);},[threads.data]);
  const [preferenceBusy,setPreferenceBusy]=useState(false),[preferenceError,setPreferenceError]=useState<unknown>();
  useEffect(()=>setPreferenceError(undefined),[id]);
  async function setPreference(body:{pinned?:boolean;muted?:boolean}){
    if(!id||preferenceBusy)return;
    setPreferenceBusy(true);setPreferenceError(undefined);
    try{
      const saved=await callOperation(scope==='CUSTOMER'?'updateOwnConversationPreferences':'updateStoreConversationPreferences',{path:{id},body});
      if(lastListed.current?.id===saved.id)lastListed.current={...lastListed.current!,...saved};
      await Promise.all([cache.invalidateQueries({queryKey:['conversations',scope]}),...(scope==='STORE'?[cache.invalidateQueries({queryKey:['store-unread']})]:[])]);
    }catch(error){if(currentConversation.current===id)setPreferenceError(error);}
    finally{setPreferenceBusy(false);}
  }
  function chooseFilter(value:string){
    const archived=value==='archived';
    setOnlyUnread(value==='unread');setListPage(1);
    if(archived===showArchived)return;
    if(compact){setCompactArchived(archived);onSelect?.('');return;}
    const next=new URLSearchParams(urlParams);if(archived)next.set('archived','true');else next.delete('archived');setUrlParams(next);
  }
  const filter=onlyUnread?'unread':showArchived?'archived':'all';
  const standalone = scope === "CUSTOMER" && !id && !search && !searchDraft.trim() && !onlyUnread && (!threads.data || threads.data.total === 0);
  async function archiveThread(){
    if(!id||!selectedThread||archiveBusy||archiveBlocked)return;setArchiveBusy(true);setArchiveError(undefined);
    try{await callOperation('archiveStoreConversation',{path:{id},body:{archived:!selectedThread.archived}});await Promise.all([cache.invalidateQueries({queryKey:['conversations','STORE']}),cache.invalidateQueries({queryKey:['store-unread']})]);onSelect?onSelect(''):navigate(base);}
    catch(error){setArchiveError(error);setArchiveBlocked(true);}finally{setArchiveBusy(false);}
  }
  async function deleteThread(targetId: string, storeName: string) {
    const target = conversationEntry(chat.entries, "CUSTOMER", targetId);
    if (deleteFlight.current || target.busy || target.pending) return;
    deleteFlight.current = true;
    setDeletingId(targetId);
    setDeleteError(undefined);
    try {
      if (!await confirm({
        title: "Xóa hội thoại?",
        description: `Tin nhắn với ${storeName} sẽ bị xóa khỏi lịch sử của bạn. Tin nhắn mới sẽ mở lại hội thoại.`,
        confirmLabel: "Xóa hội thoại",
        danger: true,
      })) return;

      await callOperation("deleteOwnConversation", { path: { id: targetId } });
      void chat.uploads.discard("CUSTOMER", targetId);
      chat.patch("CUSTOMER:" + targetId, { draft: "", order: undefined, error: undefined, notice: undefined });
      if (currentConversation.current === targetId) {
        if (onSelect) onSelect("");
        else navigate({ pathname: base, search: urlParams.toString() }, { replace: true });
      }
      await cache.invalidateQueries({ queryKey: ["conversations", "CUSTOMER"] });
    } catch (error) {
      setDeleteError(error);
    } finally {
      deleteFlight.current = false;
      setDeletingId(undefined);
    }
  }
  return (
    <section
      className={
        "chat-ui conversation-workspace" +
        (compact ? " conversation-compact" : "") +
        (id ? " has-selection" : "")
      }
    >
      {deleteDialog}
      {deleteError != null && <ErrorView error={deleteError} />}
      {!compact && scope === "STORE" && <SellerPageHeader title="Chat" />}
      {!compact && scope !== "STORE" && (
        <div className="chat-page-heading">
          <div>
            <h1>Chat</h1>
          </div>
        </div>
      )}
      <div className={"chat-shell" + (standalone ? " chat-shell-standalone" : "") + (scope === "STORE" && !compact && id && side ? " has-side" : "")}>
        {standalone ? (
          <div className="chat-welcome chat-standalone">
            {threads.error ? (
              <ErrorView error={threads.error} onRetry={() => void threads.refetch()} retryBusy={threads.isFetching} />
            ) : !threads.data ? (
              <Loading label="Đang tải hội thoại…" />
            ) : (
              <>
                <span className="chat-welcome-icon"><MessageSquare size={26} aria-hidden="true" /></span>
                <h2>Chưa có hội thoại</h2>
                <p>Mở một sản phẩm và bấm Chat ngay để hỏi Shop.</p>
                <Link className="ui-button ui-button-primary" to="/" onClick={() => chat.closeChat()}>
                  Khám phá sản phẩm
                </Link>
              </>
            )}
          </div>
        ) : <>
        <aside className="chat-sidebar" aria-label="Danh sách hội thoại">
          <h2 className="chat-sr-only">Hội thoại</h2>
          <form className="chat-contact-search" onSubmit={event=>{event.preventDefault();applySearch(searchDraft);}}>
            <label className="chat-sr-only" htmlFor={searchInputId}>{scope==='STORE'?'Tìm khách hàng':'Tìm hội thoại'}</label>
            <div className="chat-search"><button type="submit" aria-label="Tìm"><Search size={16} aria-hidden="true"/></button><input id={searchInputId} type="search" maxLength={200} value={searchDraft} onChange={event=>setSearchDraft(event.target.value)} placeholder={compact?'Tìm theo tên':scope==='STORE'?'Tìm theo tên, email, tin nhắn':'Tìm theo tên Shop, tin nhắn'}/>{searchDraft&&<button type="button" aria-label="Xóa tìm kiếm" onClick={()=>{setSearchDraft('');applySearch('');}}><X size={14} aria-hidden="true"/></button>}</div>
            {scope==='CUSTOMER'&&extras&&<select className="chat-filter-select" aria-label="Lọc hội thoại" value={filter} onChange={event=>chooseFilter(event.target.value)}><option value="all">Tất cả</option><option value="unread">Chưa đọc</option></select>}
          </form>
          {scope==='STORE'&&(threads.data?.unread_total!==undefined||extras)&&<div className="chat-filter" role="group" aria-label="Lọc hội thoại">{[['all','Tất cả'],...(extras?[['unread','Chưa đọc']]:[]),['archived','Đã lưu trữ']].map(([value,label])=><button key={value} type="button" aria-pressed={filter===value} onClick={()=>{if(filter!==value)chooseFilter(value);}}>{label}</button>)}</div>}
          <div className="chat-thread-list">
            {threads.isLoading && <Loading />}
            {threads.error && (
              <ErrorView
                error={threads.error}
                onRetry={() => void threads.refetch()}
              />
            )}
            {threads.data &&
              (!rows.length ? (
                <div className="chat-sidebar-empty">
                  <MessageSquare size={24} />
                  <p>{search?'Không tìm thấy hội thoại phù hợp.':onlyUnread?'Bạn đã đọc hết tin nhắn.':'Chưa có hội thoại.'}</p>
                </div>
              ) : (
                <nav aria-label="Hội thoại">
                  {rows.map((thread) => {
                    const title =
                      scope === "CUSTOMER"
                        ? thread.store_name
                        : thread.customer_name;
                    const threadEntry = conversationEntry(chat.entries, scope, thread.id);
                    return (
                      <div key={thread.id} className={scope === "CUSTOMER" ? "chat-contact-entry" : undefined}>
                        <Link
                          className="chat-contact-row"
                          onClick={(event) => {
                            if (onSelect) {
                              event.preventDefault();
                              onSelect(thread.id);
                              setMessagePage(1);
                            }
                          }}
                          to={base + "/" + thread.id + (compact ? '' : urlParams.toString() ? '?'+urlParams.toString() : '')}
                          aria-current={thread.id === id ? "page" : undefined}
                        >
                          <ChatAvatar name={title} />
                          <span>
                            <span className="chat-contact-top">
                              <strong>{title}</strong>
                              <time
                                dateTime={thread.updated_at}
                                title={
                                  thread.updated_at
                                    ? new Date(thread.updated_at).toLocaleString(
                                        "vi-VN",
                                      )
                                    : undefined
                                }
                              >
                                {listDate(thread.updated_at)}
                              </time>
                            </span>
                            <span className="chat-contact-bottom">
                              <span className="chat-contact-preview">{previewText(thread.last_message)}</span>
                              {thread.muted&&<BellOff size={14} role="img" aria-label="Đã tắt thông báo"/>}
                              {thread.pinned&&<Pin size={14} role="img" aria-label="Đã ghim"/>}
                              {!!thread.unread_count&&<span className={"chat-unread-badge"+(thread.muted?" is-muted":"")} aria-label={thread.unread_count+' tin nhắn chưa đọc'}>{thread.unread_count>99?'99+':thread.unread_count}</span>}
                            </span>
                          </span>
                        </Link>
                        {scope === "CUSTOMER" && (
                          <button type="button" className="chat-contact-delete"
                            aria-label={`Xóa hội thoại với ${title}`} title="Xóa hội thoại"
                            disabled={!!deletingId || threadEntry.busy || !!threadEntry.pending}
                            onClick={() => void deleteThread(thread.id, title)}>
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </nav>
              ))}
          </div>
          {threads.data && (
            <ChatPages
              page={listPage}
              size={threads.data.size}
              total={threads.data.total}
              onPage={changeListPage}
            />
          )}
        </aside>
        <div className="chat-thread">
          {!id ? (
            <div className="chat-welcome">
              <span className="chat-welcome-icon">
                <MessageSquare size={36} aria-hidden="true" />
              </span>
              <h2>{scope === "CUSTOMER" ? "Chào mừng bạn đến với PBL6 Chat" : threads.data?.items?.length ? "Chọn một hội thoại" : "Chưa có hội thoại"}</h2>
              {scope === "CUSTOMER" ? <p>{threads.data?.items.length ? "Chọn một Shop để xem tin nhắn." : "Bấm Chat ở trang sản phẩm để hỏi Shop."}</p> : !!threads.data?.items.length && <p>Tin nhắn sẽ hiện ở đây.</p>}
            </div>
          ) : (
            <>
              <header className="chat-thread-header">
                {compact ? (
                  <button
                    type="button"
                    className="chat-back-button chat-icon-button"
                    aria-label="Quay lại hội thoại"
                    onClick={() => onSelect?.("")}
                  >
                    <ArrowLeft size={18} />
                  </button>
                ) : (
                  <Link
                    to={scope === "STORE" ? "/seller/messages" : "/customer/messages"}
                    className="chat-back-button chat-icon-button"
                    aria-label="Quay lại danh sách hội thoại"
                  >
                    <ArrowLeft size={18} />
                  </Link>
                )}
                <h2 title={name}>{name}</h2>
                {selected && (scope === "CUSTOMER" || selectedThread?.pinned !== undefined) && (
                  <ToolPopover label={"Tùy chọn với " + name} icon={<ChevronDown size={14} aria-hidden="true" />}>{(close) => <>
                    <p className="chat-menu-name"><ChatAvatar name={name} />{name}</p>
                    {selectedThread?.pinned !== undefined && <>
                      <button type="button" role="switch" aria-checked={selectedThread.pinned} className="chat-menu-item" disabled={preferenceBusy}
                        onClick={() => void setPreference({ pinned: !selectedThread.pinned })}>Ghim lên đầu</button>
                      <button type="button" role="switch" aria-checked={!!selectedThread.muted} className="chat-menu-item" disabled={preferenceBusy}
                        onClick={() => void setPreference({ muted: !selectedThread.muted })}>Tắt thông báo</button>
                      {selectedThread.muted && <small className="chat-menu-note">Tin mới ở đây không tính vào số tin chưa đọc.</small>}
                    </>}
                    {scope === "CUSTOMER" && <Link className="chat-menu-item" to={"/stores/" + selected.store_id} onClick={leave}>Xem Shop<ChevronRight size={16} aria-hidden="true" /></Link>}
                    {scope === "CUSTOMER" && <button type="button" className="chat-menu-item is-danger" disabled={busy || !!pending || !!deletingId}
                      onClick={() => { close(); void deleteThread(id!, name); }}>Xóa hội thoại</button>}
                  </>}</ToolPopover>
                )}
                {scope==='STORE'&&selectedThread?.archived!==undefined&&<button type="button" className="chat-outline-button" disabled={archiveBusy||archiveBlocked} onClick={()=>void archiveThread()}>{archiveBusy?'Đang cập nhật…':selectedThread.archived?'Mở lại hội thoại':'Lưu trữ hội thoại'}</button>}
                {scope==='STORE'&&!compact&&<button type="button" className="chat-icon-button chat-side-toggle" aria-pressed={side} aria-label={side?'Ẩn đơn hàng và sản phẩm':'Hiện đơn hàng và sản phẩm'} title={side?'Ẩn đơn hàng và sản phẩm':'Hiện đơn hàng và sản phẩm'} onClick={()=>setSide(value=>!value)}>{side?<PanelRightClose size={20} aria-hidden="true"/>:<PanelRightOpen size={20} aria-hidden="true"/>}</button>}
              </header>
              {archiveError!=null&&<ErrorView error={archiveError}/>}
              {preferenceError!==undefined&&<ErrorView error={preferenceError}/>}
              {archiveBlocked&&<button type="button" disabled={archiveBusy} onClick={()=>{setArchiveBusy(true);void threads.refetch().then(result=>{if(result.error)throw result.error;setArchiveBlocked(false);setArchiveError(undefined);}).catch(setArchiveError).finally(()=>setArchiveBusy(false));}}>Đọc lại hội thoại trước khi tiếp tục</button>}
              {readError!=null&&<div className="chat-read-error" role="status">Chưa cập nhật trạng thái đã đọc. <button type="button" onClick={()=>setReadRetry(value=>value+1)}>Thử lại</button></div>}
              {messages.isLoading && <Loading />}
              {messages.error && (
                <ErrorView
                  error={messages.error}
                  onRetry={() => void messages.refetch()}
                />
              )}
              {scope === "STORE" && !compact && topic && <TopicBar key={topic.id} scope={scope} topic={topic} onOpen={leave} />}
              {messages.data && (
                <>
                  <div
                    ref={log}
                    tabIndex={0}
                    role="log"
                    aria-label="Nội dung hội thoại"
                    aria-live="polite"
                    className="chat-transcript"
                    onScroll={(event) => {
                      const element = event.currentTarget;
                      following.current =
                        element.scrollHeight -
                          element.clientHeight -
                          element.scrollTop <=
                        32;
                      setAway(!following.current);
                      if (following.current) setNewMessages(false);
                    }}
                  >
                    {messages.data.total > messagePage * messages.data.size && (
                      <button type="button" className="chat-older" onClick={() => setMessagePage(messagePage + 1)}>Xem tin nhắn cũ hơn</button>
                    )}
                    {!(messages.data.items?.length) && (
                      <div className="chat-conversation-empty">
                        <MessageSquare size={28} />
                        <h3>Bắt đầu lời chào</h3>
                        <p>Chưa có tin nhắn. Hãy bắt đầu cuộc trò chuyện.</p>
                      </div>
                    )}
                    {[...(messages.data.items ?? [])].reverse().map((message, index, list) => {
                      const own = message.sender_side === scope, before = list[index - 1];
                      const day = dayLabel(message.created_at), product = productMention(message.content);
                      const text = product ? product.text : message.content;
                      const newDay = !before || dayLabel(before.created_at) !== day;
                      const time = (
                        <time dateTime={message.created_at} title={new Date(message.created_at).toLocaleString("vi-VN")}>
                          {chatDate(message.created_at)}
                        </time>
                      );
                      const bubble = !!text.trim() || !!message.attachments?.length;
                      return <Fragment key={message.id}>
                        {newDay && <p className="chat-day">{day}</p>}
                        <article className={"chat-message" + (own ? " chat-message-own" : "") + (!newDay && before?.sender_side === message.sender_side ? " is-next" : "")}>
                          <span className="chat-sr-only">{own ? "Bạn" : name}</span>
                          {message.order_id && (
                            <OrderCard scope={scope} id={message.order_id} onOpen={leave}>
                              <button type="button" disabled={busy || !!pending} aria-label={"Trả lời về đơn " + orderCode(message.order_id)}
                                onClick={() => chat.chooseOrder(scope, id!, { order_id: message.order_id! }, true)}>Trả lời về đơn này</button>
                            </OrderCard>
                          )}
                          {product && <ProductCard id={product.id} title={product.title} onOpen={leave} />}
                          {bubble ? <div className="chat-bubble">
                            {!!message.attachments?.length&&<div className="chat-private-media-list">{message.attachments.map(asset=><ChatAttachmentView key={asset.id} scope={scope} id={id!} asset={asset}/>)}</div>}
                            <ChatMessageContent content={text} />
                            {time}
                          </div> : time}
                        </article>
                      </Fragment>;
                    })}
                    {messagePage > 1 && (
                      <button type="button" className="chat-older" onClick={() => setMessagePage(messagePage - 1)}>Xem tin nhắn mới hơn</button>
                    )}
                  </div>
                  {(away || newMessages) && (
                    <div className="chat-latest">
                      <button type="button" aria-label={newMessages ? "Có tin nhắn mới, xem cuối hội thoại" : "Xem cuối hội thoại"} onClick={followLatest}>
                        {newMessages && <span role="status">Tin mới</span>}
                        <ArrowDown size={20} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </>
              )}
              <ChatComposer
                label="Nội dung tin nhắn"
                draft={written.text}
                limit={2000 - written.product.length}
                onChange={(text) => setDraft(written.product + text)}
                onSubmit={send}
                busy={busy}
                hasAttachments={!!uploads.length || !!written.product}
                tools={<>{(capability.data?.enabled||uploads.length>0)&&<ChatAttachButton items={uploads} locked={uploadsLocked} onSelect={files=>{try{chat.uploads.select(scope,id!,files);chat.patch(conversationKey,{error:undefined});}catch(error){chat.patch(conversationKey,{error});}}}/>}
                  {selected && (scope === "CUSTOMER" || compact) && <ProductPicker storeId={selected.store_id} disabled={uploadsLocked} onSend={sendNow} />}
                  {selected && scope === "CUSTOMER" && <OrderPicker storeId={selected.store_id} disabled={uploadsLocked} onOpen={leave} onPick={(orderId, title) => chat.chooseOrder(scope, id!, { order_id: orderId, title }, true)} />}
                  {scope === "STORE" && member?.store_id && <QuickReplies storeId={member.store_id} disabled={uploadsLocked} onPick={text => setDraft(written.product + (written.text.trim() ? written.text.trimEnd() + "\n" : "") + text)} />}
                </>}
                mediaSlot={<>
                  {order && <div className="chat-attached" role="group" aria-label="Đơn hàng gửi kèm">
                    <span>Gửi kèm đơn <Link to={chatOrderPath(scope, order.order_id)} onClick={leave}>#{orderCode(order.order_id)}</Link>{order.title && <> · {order.title}</>}</span>
                    <button type="button" className="chat-icon-button" aria-label="Bỏ liên kết đơn" title="Bỏ liên kết đơn" disabled={busy || !!pending} onClick={() => chat.chooseOrder(scope, id!, undefined, true)}><X size={16} aria-hidden="true" /></button>
                  </div>}
                  {draftProduct && <div className="chat-attached" role="group" aria-label="Sản phẩm gửi kèm">
                    <ProductCard id={draftProduct.id} title={draftProduct.title} onOpen={leave} />
                    <button type="button" className="chat-icon-button" aria-label="Bỏ sản phẩm" title="Bỏ sản phẩm" disabled={busy || !!pending} onClick={() => setDraft(written.text)}><X size={16} aria-hidden="true" /></button>
                  </div>}
                  <ChatUploadTray items={uploads} locked={uploadsLocked} onRemove={item=>{void chat.uploads.remove(scope,id!,item).catch(error=>chat.patch(conversationKey,{error}));}} onRetry={item=>void chat.uploads.retry(scope,id!,item)}/>
                </>}
                retry={!!pending}
                locked={!!pending || !!messages.error || messages.isLoading || deletingId === id}
                disabled={
                  !!messages.error ||
                  messages.isLoading ||
                  (!pending && ((!draft.trim()&&!uploads.length)||uploads.some(item=>item.stage!=='READY')))
                }
                buttonText={
                  busy ? "Đang gửi…" : pending ? "Thử gửi" : "Gửi"
                }
                placeholder="Nhập nội dung tin nhắn"
              />
              {pending && !busy && error !== undefined && (
                <p className="chat-send-note" role="note">
                  Chưa rõ kết quả. Thử gửi lại tin này.
                </p>
              )}
              {error !== undefined && <ErrorView error={error} />}{" "}
              {notice && (
                <p className={notice === "Đã gửi tin nhắn." ? "chat-sr-only" : "chat-send-note"} role="status">
                  {notice}
                </p>
              )}
            </>
          )}
        </div>
        {scope === "STORE" && !compact && id && side && (
          <ChatSidePanel key={id} storeId={member?.store_id} orderIds={mentionedOrders}
            busy={busy || !!pending || !!messages.error || messages.isLoading}
            onSend={sendNow}
            onAskOrder={(orderId) => chat.chooseOrder(scope, id, { order_id: orderId }, true)} />
        )}
        </>}
      </div>
    </section>
  );
}
