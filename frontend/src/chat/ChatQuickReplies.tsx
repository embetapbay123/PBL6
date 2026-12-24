import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquareText, Plus, Trash2 } from 'lucide-react';
import { callOperation } from '../api/operations';
import { ApiError } from '../api/client';
import { ErrorView, Loading } from '../bootstrap/components';
import { ToolPopover } from './ChatPrimitives';

const LIMIT = 20, LENGTH = 500;

/** The Shop's saved replies. Hidden while the server does not have them yet. */
export function QuickReplies({ storeId, disabled, onPick }: { storeId: string; disabled: boolean; onPick: (text: string) => void }) {
  const replies = useQuery({
    queryKey: ['store-quick-replies', storeId],
    staleTime: 30000,
    retry: false,
    queryFn: ({ signal }) => callOperation('getStoreQuickReplies', {}, { signal }),
  });
  if (replies.isPending || (replies.error instanceof ApiError && [404, 501].includes(replies.error.status))) return null;
  return <ToolPopover label="Tin nhắn mẫu" icon={<MessageSquareText size={18} aria-hidden="true" />} disabled={disabled}>
    {close => <Panel storeId={storeId} onPick={text => { close(); onPick(text); }} />}
  </ToolPopover>;
}

function Panel({ storeId, onPick }: { storeId: string; onPick: (text: string) => void }) {
  const cache = useQueryClient();
  const key = ['store-quick-replies', storeId];
  const replies = useQuery({ queryKey: key, retry: false, queryFn: ({ signal }) => callOperation('getStoreQuickReplies', {}, { signal }) });
  const [draft, setDraft] = useState<{ items: string[]; version: number }>();
  const [busy, setBusy] = useState(false), [error, setError] = useState<unknown>();
  const filled = draft?.items.map(item => item.trim()).filter(Boolean) ?? [];
  const repeated = new Set(filled).size !== filled.length;
  async function save() {
    if (!draft || busy || repeated) return;
    setBusy(true); setError(undefined);
    try {
      cache.setQueryData(key, await callOperation('replaceStoreQuickReplies', { body: { items: filled, expected_version: draft.version } }));
      setDraft(undefined);
    } catch (reason) {
      setError(reason);
      if (reason instanceof ApiError && reason.status === 409) void replies.refetch();
    } finally { setBusy(false); }
  }
  if (!replies.data) return <div className="chat-pick-list">{replies.error ? <ErrorView error={replies.error} onRetry={() => void replies.refetch()} /> : <Loading />}</div>;
  const { items, version } = replies.data;
  if (!draft) return <>
    <header className="chat-quick-head"><strong>Tin nhắn mẫu</strong><button type="button" onClick={() => setDraft({ items: items.length ? [...items] : [''], version })}>{items.length ? 'Chỉnh sửa' : 'Thêm'}</button></header>
    <div className="chat-pick-list">
      {items.map(item => <button key={item} type="button" className="chat-quick-item" onClick={() => onPick(item)}>{item}</button>)}
      {!items.length && <p className="chat-side-empty">Lưu sẵn câu trả lời hay dùng để gửi nhanh cho khách.</p>}
    </div>
  </>;
  const change = (items: string[]) => setDraft({ ...draft, items });
  return <>
    <header className="chat-quick-head"><strong>Chỉnh sửa tin nhắn mẫu</strong><span>{filled.length}/{LIMIT}</span></header>
    <div className="chat-pick-list chat-quick-edit">
      {draft.items.map((item, index) => <div key={index}>
        <textarea rows={2} maxLength={LENGTH} value={item} disabled={busy} aria-label={'Tin nhắn mẫu ' + (index + 1)} autoFocus={index === draft.items.length - 1 && !item}
          onChange={event => change(draft.items.map((old, at) => at === index ? event.target.value : old))} />
        <button type="button" className="chat-icon-button" disabled={busy} aria-label={'Xóa tin nhắn mẫu ' + (index + 1)} title="Xóa" onClick={() => change(draft.items.filter((_, at) => at !== index))}><Trash2 size={16} aria-hidden="true" /></button>
      </div>)}
      {draft.items.length < LIMIT && <button type="button" className="chat-quick-add" disabled={busy} onClick={() => change([...draft.items, ''])}><Plus size={14} aria-hidden="true" />Thêm tin nhắn mẫu</button>}
      {repeated && <p role="alert">Có hai tin nhắn mẫu giống nhau.</p>}
      {error !== undefined && <ErrorView error={error} />}
    </div>
    <footer className="chat-quick-foot">
      {error instanceof ApiError && error.status === 409
        ? <button type="button" className="is-primary" disabled={replies.isFetching} onClick={() => { setError(undefined); setDraft(undefined); }}>Xem bản mới</button>
        : <><button type="button" disabled={busy} onClick={() => { setError(undefined); setDraft(undefined); }}>Hủy</button>
          <button type="button" className="is-primary" disabled={busy || repeated} onClick={() => void save()}>{busy ? 'Đang lưu…' : 'Lưu'}</button></>}
    </footer>
  </>;
}
