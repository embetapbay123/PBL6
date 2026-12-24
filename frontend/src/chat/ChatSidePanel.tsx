import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Search, ShoppingBag } from 'lucide-react';
import { callOperation } from '../api/operations';
import { ErrorView, Loading } from '../bootstrap/components';
import { orderStatusLabel } from '../components/OrderPresentation';
import { chatOrderPath, orderCode, OrderCard, priceText, Thumb, OrderRow } from './ChatCards';
import { ToolPopover } from './ChatPrimitives';
import { productMessage } from './chat-mention';

/** Shop webchat: orders and products next to the conversation, so answering needs no other tab. */
export function ChatSidePanel({ storeId, orderIds, busy, onSend, onAskOrder }: {
  storeId?: string; orderIds: string[]; busy: boolean; onSend: (content: string) => void; onAskOrder: (id: string) => void;
}) {
  const [tab, setTab] = useState<'orders' | 'products'>('orders');
  const [text, setText] = useState('');
  const q = useDeferredValue(text.trim());
  const products = useQuery({
    queryKey: ['chat-panel-products', storeId, q],
    enabled: tab === 'products' && !!storeId,
    staleTime: 30000,
    queryFn: ({ signal }) => callOperation('listStoreProducts', { path: { id: storeId! }, query: { page: 1, size: 20, ...(q ? { q } : {}) } }, { signal }),
  });
  const orders = useQuery({
    queryKey: ['chat-panel-orders', storeId, q],
    enabled: tab === 'orders' && !!q,
    staleTime: 30000,
    queryFn: ({ signal }) => callOperation('listStoreOrders', { query: { page: 1, size: 20, q } }, { signal }),
  });
  const change = (next: typeof tab) => { setTab(next); setText(''); };
  const current = tab === 'orders' ? orders : products;
  return <aside className="chat-side" aria-label="Đơn hàng và sản phẩm">
    <div className="chat-side-tabs">
      <button type="button" aria-pressed={tab === 'orders'} onClick={() => change('orders')}>Đơn hàng</button>
      <button type="button" aria-pressed={tab === 'products'} onClick={() => change('products')}>Sản phẩm</button>
    </div>
    <label className="chat-search">
      <Search size={16} aria-hidden="true" />
      <span className="chat-sr-only">{tab === 'orders' ? 'Tìm đơn hàng' : 'Tìm sản phẩm'}</span>
      <input type="search" maxLength={200} value={text} onChange={event => setText(event.target.value)} placeholder={tab === 'orders' ? 'Mã đơn, tên người nhận' : 'Tên sản phẩm'} />
    </label>
    <div className="chat-side-list">
      {current.error && <ErrorView error={current.error} onRetry={() => void current.refetch()} />}
      {current.isLoading && <Loading />}
      {tab === 'orders' && !q && (orderIds.length
        ? orderIds.map(id => <OrderCard key={id} scope="STORE" id={id}><button type="button" disabled={busy} onClick={() => onAskOrder(id)} aria-label={'Trả lời về đơn ' + orderCode(id)}>Trả lời</button></OrderCard>)
        : <p className="chat-side-empty">Hội thoại này chưa nhắc tới đơn nào.</p>)}
      {tab === 'orders' && q && orders.data?.items.map(order => <Link key={order.id} className="chat-side-order" to={chatOrderPath('STORE', order.id)}>
        <strong>{orderCode(order.id)}</strong><em>{orderStatusLabel(order.status)}</em><span>{order.amounts.payable_vnd.toLocaleString('vi-VN')}₫</span>
      </Link>)}
      {tab === 'orders' && q && orders.data?.items.length === 0 && <p className="chat-side-empty">Không tìm thấy đơn.</p>}
      {tab === 'products' && products.data?.items.map(product => {
        const stock = (product.variants ?? []).reduce((sum, variant) => sum + (variant.status === 'ACTIVE' ? variant.available_quantity ?? 0 : 0), 0);
        return <article key={product.id} className="chat-side-product">
          <Thumb src={product.images?.[0]?.image_url} name={product.title} />
          <div>
            <strong>{product.title}</strong>
            <p><em>{priceText(product)}</em><span>{stock.toLocaleString('vi-VN')} có sẵn</span>{!!product.sold_count && <span>{product.sold_count.toLocaleString('vi-VN')} đã bán</span>}</p>
          </div>
          <footer>
            <Link to={'/products/' + String(product.id)} target="_blank" rel="noopener" aria-label={'Chi tiết ' + product.title}>Chi tiết</Link>
            <button type="button" disabled={busy} onClick={() => onSend(productMessage(product.title, String(product.id)).trim())} aria-label={'Gửi ' + product.title}>Gửi</button>
          </footer>
        </article>;
      })}
      {tab === 'products' && products.data?.items.length === 0 && <p className="chat-side-empty">Không tìm thấy sản phẩm.</p>}
    </div>
  </aside>;
}

/** Composer buttons that pick a product or one of the buyer's own orders from this Shop. */
export function ProductPicker({ storeId, disabled, onSend }: { storeId: string; disabled: boolean; onSend: (content: string) => void }) {
  return <ToolPopover label="Gửi sản phẩm" icon={<ShoppingBag size={18} aria-hidden="true" />} disabled={disabled}>{close => <PickProduct storeId={storeId} onPick={content => { close(); onSend(content); }} />}</ToolPopover>;
}
function PickProduct({ storeId, onPick }: { storeId: string; onPick: (content: string) => void }) {
  const [text, setText] = useState('');
  const q = useDeferredValue(text.trim());
  const products = useQuery({
    queryKey: ['chat-panel-products', storeId, q],
    staleTime: 30000,
    queryFn: ({ signal }) => callOperation('listStoreProducts', { path: { id: storeId }, query: { page: 1, size: 20, ...(q ? { q } : {}) } }, { signal }),
  });
  return <>
    <label className="chat-search"><Search size={16} aria-hidden="true" /><span className="chat-sr-only">Tìm sản phẩm</span>
      <input type="search" maxLength={200} value={text} onChange={event => setText(event.target.value)} placeholder="Tìm kiếm" /></label>
    <div className="chat-pick-list">
      {products.error && <ErrorView error={products.error} onRetry={() => void products.refetch()} />}
      {products.isLoading && <Loading />}
      {products.data?.items.map(product => <article key={product.id} className="chat-pick">
        <Thumb src={product.images?.[0]?.image_url} name={product.title} />
        <div><strong>{product.title}</strong><em>{priceText(product)}</em></div>
        <footer><button type="button" className="is-primary" aria-label={'Gửi ' + product.title} onClick={() => onPick(productMessage(product.title, String(product.id)).trim())}>Gửi</button></footer>
      </article>)}
      {products.data?.items.length === 0 && <p className="chat-side-empty">Không tìm thấy sản phẩm.</p>}
    </div>
  </>;
}
export function OrderPicker({ storeId, disabled, onPick, onOpen }: { storeId: string; disabled: boolean; onPick: (id: string, title: string) => void; onOpen: () => void }) {
  return <ToolPopover label="Chọn đơn hàng" icon={<ClipboardList size={18} aria-hidden="true" />} disabled={disabled}>{close => <PickOrder storeId={storeId} onOpen={onOpen} onPick={(id, title) => { close(); onPick(id, title); }} />}</ToolPopover>;
}
function PickOrder({ storeId, onPick, onOpen }: { storeId: string; onPick: (id: string, title: string) => void; onOpen: () => void }) {
  const orders = useQuery({
    queryKey: ['chat-panel-own-orders'],
    staleTime: 30000,
    queryFn: ({ signal }) => callOperation('listOwnOrders', { query: { page: 1, size: 100 } }, { signal }),
  });
  const mine = orders.data?.items.filter(order => order.store_id === storeId);
  return <div className="chat-pick-list">
    {orders.error && <ErrorView error={orders.error} onRetry={() => void orders.refetch()} />}
    {orders.isLoading && <Loading />}
    {mine?.map(order => <OrderRow key={order.id} order={order} onOpen={onOpen} onPick={onPick} />)}
    {mine?.length === 0 && <p className="chat-side-empty">Bạn chưa có đơn nào ở Shop này.</p>}
  </div>;
}
