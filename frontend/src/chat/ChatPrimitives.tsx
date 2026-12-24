import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Bot,
  LoaderCircle,
  SendHorizontal,
  Smile,
  UserRound,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";


export function ChatAvatar({
  name,
  ai = false,
}: {
  name?: string;
  ai?: boolean;
}) {
  const initials = (name ?? "")
    .replace(/^(?:\[[^\]]+\]\s*)+/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  return (
    <span
      className={"chat-avatar" + (ai ? " chat-avatar-ai" : "")}
      aria-hidden="true"
    >
      {ai ? (
        <Bot size={20} />
      ) : (
        initials || <UserRound size={20} />
      )}
    </span>
  );
}

export function chatDate(value?: string, withTime = false) {
  if (!value || Number.isNaN(new Date(value).getTime())) return "";
  return new Intl.DateTimeFormat(
    "vi-VN",
    withTime
      ? { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }
      : { hour: "2-digit", minute: "2-digit" },
  ).format(new Date(value));
}

export function ChatPages({
  page,
  size,
  total,
  onPage,
  disabled = false,
}: {
  page: number;
  size: number;
  total: number;
  onPage: (p: number) => void;
  disabled?: boolean;
  showTotal?: boolean;
}) {
  const totalPages = Math.ceil(total / size);
  if (totalPages <= 1) return null;

  const getPages = () => {
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: (number | "...")[] = [];
    if (page <= 3) {
      pages.push(1, 2, 3, "...", totalPages);
    } else if (page >= totalPages - 2) {
      pages.push(1, "...", totalPages - 2, totalPages - 1, totalPages);
    } else {
      pages.push(1, "...", page - 1, page, page + 1, "...", totalPages);
    }
    return pages;
  };

  const pages = getPages();

  return (
    <nav className="chat-numbered-pagination" aria-label="Phân trang danh sách">
      <button
        type="button"
        className="chat-page-nav-btn"
        disabled={disabled || page <= 1}
        onClick={() => onPage(page - 1)}
        title="Trang trước"
        aria-label="Trang trước"
      >
        <ChevronLeft size={14} />
      </button>

      {pages.map((p, idx) =>
        p === "..." ? (
          <span key={`dots-${idx}`} className="chat-page-dots">
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            className={`chat-page-num-btn ${p === page ? "is-active" : ""}`}
            disabled={disabled || p === page}
            onClick={() => onPage(p)}
            aria-current={p === page ? "page" : undefined}
          >
            {p}
          </button>
        ),
      )}

      <button
        type="button"
        className="chat-page-nav-btn"
        disabled={disabled || page >= totalPages}
        onClick={() => onPage(page + 1)}
        title="Trang sau"
        aria-label="Trang sau"
      >
        <ChevronRight size={14} />
      </button>
    </nav>
  );
}

/** Only server-owned attachments are rendered as media. Text never fetches arbitrary URLs. */
export function ChatMessageContent({content,markdown=false}:{content:string;markdown?:boolean}) {
  if(!content)return null;
  if(!markdown){
    return <div className="chat-message-content"><p className="chat-text-line whitespace-pre-wrap">{content}</p></div>;
  }
  return <div className="chat-message-content chat-markdown">{markdownBlocks(content)}</div>;
}

/** D-63: a small, safe Markdown subset for assistant replies — lists, bold and paragraphs, built as React nodes (no HTML). */
function inline(text:string):ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part,i)=>part.startsWith('**')&&part.endsWith('**')&&part.length>4?<strong key={i}>{part.slice(2,-2)}</strong>:part);
}
function markdownBlocks(content:string):ReactNode[] {
  const blocks:ReactNode[]=[];let list:{ordered:boolean;items:string[]}|null=null;let paragraph:string[]=[];
  const flushParagraph=()=>{if(paragraph.length){blocks.push(<p key={blocks.length} className="chat-text-line">{paragraph.flatMap((line,i)=>i?[<br key={'b'+i}/>,...inline(line)]:inline(line))}</p>);paragraph=[];}};
  const flushList=()=>{if(list){const items=list.items.map((item,i)=><li key={i}>{inline(item)}</li>);blocks.push(list.ordered?<ol key={blocks.length}>{items}</ol>:<ul key={blocks.length}>{items}</ul>);list=null;}};
  for(const raw of content.split(/\r?\n/)){
    const line=raw.trimEnd();
    const bullet=/^\s*[-*•]\s+(.*)$/.exec(line),numbered=/^\s*\d+[.)]\s+(.*)$/.exec(line),heading=/^\s*#{1,6}\s+(.*)$/.exec(line);
    if(bullet||numbered){flushParagraph();const ordered=!!numbered;if(list&&list.ordered!==ordered)flushList();list??={ordered,items:[]};list.items.push((bullet??numbered)![1]);continue;}
    flushList();
    if(!line.trim()){flushParagraph();continue;}
    if(heading){flushParagraph();blocks.push(<p key={blocks.length} className="chat-text-line"><strong>{heading[1].replace(/\*\*/g,'')}</strong></p>);continue;}
    paragraph.push(line);
  }
  flushParagraph();flushList();
  return blocks;
}

const emojis = "😀 😄 😊 😍 😘 😂 🤣 😉 😎 🤔 😅 😢 😭 😡 😴 🤗 👍 👎 👌 🙏 👏 💪 🤝 ✌️ ❤️ 💕 🎉 🎁 🔥 ⭐ ✅ 📦".split(" ");
/** A composer icon that opens a small panel above it; Escape or a press outside closes the panel, not the chat. */
export function ToolPopover({ label, icon, disabled, children }: { label: string; icon: ReactNode; disabled?: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false), root = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); root.current?.querySelector("button")?.focus(); };
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return <div ref={root} className="chat-popover" onKeyDown={event => {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation(); event.preventDefault(); close();
  }}>
    <button type="button" className="chat-tool" aria-label={label} title={label} aria-expanded={open} disabled={disabled} onClick={() => setOpen(value => !value)}>{icon}</button>
    {open && <div className="chat-popover-panel" role="group" aria-label={label}>{children(close)}</div>}
  </div>;
}
function EmojiButton({ disabled, onPick }: { disabled: boolean; onPick: (emoji: string) => void }) {
  return <ToolPopover label="Biểu tượng cảm xúc" icon={<Smile size={18} aria-hidden="true" />} disabled={disabled}>
    {close => <div className="chat-emoji">{emojis.map(emoji =>
      <button key={emoji} type="button" aria-label={"Chèn " + emoji} onClick={() => { close(); onPick(emoji); }}>{emoji}</button>)}</div>}
  </ToolPopover>;
}

export function ChatComposer({
  label, draft, onChange, onSubmit, busy, locked = false, retry = false, disabled = false, hasAttachments = false, mediaSlot, tools, buttonText, placeholder, limit = 2000,
}: {
  label: string; draft: string; onChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void; busy: boolean; locked?: boolean; retry?: boolean; disabled?: boolean;
  buttonText: string; placeholder: string; hasAttachments?: boolean; mediaSlot?: ReactNode; tools?: ReactNode; limit?: number;
}) {
  const inputId = useId(), limitId = useId(), input = useRef<HTMLTextAreaElement>(null);
  const tooLong = draft.length > limit;
  const cannotSend = busy || (locked && !retry) || disabled || tooLong || (!draft.trim() && !hasAttachments);
  function insert(emoji: string) {
    const element = input.current, start = element?.selectionStart ?? draft.length, end = element?.selectionEnd ?? start;
    const next = draft.slice(0, start) + emoji + draft.slice(end);
    if (next.length > limit) return;
    onChange(next);
    requestAnimationFrame(() => { element?.focus(); element?.setSelectionRange(start + emoji.length, start + emoji.length); });
  }
  return (
    <form className="chat-composer" onSubmit={event => {
      if (cannotSend) { event.preventDefault(); return; }
      onSubmit(event);
    }}>
      {mediaSlot && <div className="chat-composer-media">{mediaSlot}</div>}
      <label className="chat-sr-only" htmlFor={inputId}>{label}</label>
      <textarea ref={input} id={inputId} rows={2} maxLength={limit} value={draft} placeholder={placeholder}
        disabled={busy || locked} aria-invalid={tooLong || undefined} aria-describedby={tooLong ? limitId : undefined}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (!cannotSend) event.currentTarget.form?.requestSubmit();
          }
        }} />
      <div className="chat-tools"><EmojiButton disabled={busy || locked} onPick={insert} />{tools}</div>
      {tooLong && <p id={limitId} role="alert">Tin nhắn tối đa {limit.toLocaleString("vi-VN")} ký tự.</p>}
      <div className="chat-composer-end">
        <small>{draft.length > limit - 200 ? draft.length.toLocaleString("vi-VN") + "/" + limit.toLocaleString("vi-VN") : "Shift + Enter để xuống dòng"}</small>
        <button type="submit" className="chat-send" aria-label={buttonText} title={buttonText} disabled={cannotSend}>
          {busy ? <LoaderCircle size={20} className="chat-spinner" /> : <SendHorizontal size={22} aria-hidden="true" />}
        </button>
      </div>
    </form>
  );
}
