import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronsRight, ExternalLink, MessageCircle } from 'lucide-react';
import { MessagesWorkspace } from './ConversationWorkspace';

/** A Store-scoped inbox; drafts remain in ChatProvider while the panel is minimized. */
export function SellerChatLauncher({ unread }: { unread?: number }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const [filters,setFilters] = useState("");
  const launcher = useRef<HTMLButtonElement>(null);
  return <div className="seller-chat-launcher">
    <button aria-label="Tin nhắn khách hàng" ref={launcher} type="button" aria-expanded={open} aria-controls="seller-chat-panel" onClick={() => setOpen(value => !value)}>
      <MessageCircle size={19} aria-hidden="true" /> <span className="seller-chat-label">Tin nhắn khách hàng</span>
      {!!unread && <span className="chat-unread-badge" aria-label={`${unread} tin chưa đọc`}>{unread > 99 ? '99+' : unread}</span>}
    </button>
    <section id="seller-chat-panel" className="chat-ui seller-chat-panel" aria-label="Hộp thư Shop" hidden={!open}>
      <header className="chat-header"><strong>Chat</strong><div className="chat-header-actions"><Link to={(selected ? `/seller/messages/${selected}` : '/seller/messages') + filters} onClick={() => setOpen(false)}><ExternalLink size={14} aria-hidden="true"/>Mở toàn trang</Link><button type="button" className="chat-icon-button" title="Thu gọn" aria-label="Thu nhỏ tin nhắn" onClick={() => { setOpen(false); launcher.current?.focus(); }}><ChevronsRight size={18} aria-hidden="true"/></button></div></header>
      <MessagesWorkspace scope="STORE" id={selected || undefined} compact active={open} onSelect={setSelected} onFilters={setFilters}/>
    </section>
  </div>;
}
