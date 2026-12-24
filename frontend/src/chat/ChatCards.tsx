import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Package, ShoppingBag } from 'lucide-react';
import { callOperation } from '../api/operations';
import type { OperationOutputs } from '../api/operations.generated';
import { orderStatusLabel } from '../components/OrderPresentation';
import { ProductImage } from '../components/ProductImage';
import { useProductBatch } from '../features/customer/useProductBatch';

type Scope = 'CUSTOMER' | 'STORE';
type Order = OperationOutputs['getOwnOrder'];
type Product = OperationOutputs['getProduct'];
const money = (value: number) => value.toLocaleString('vi-VN') + '₫';
export const orderCode = (id: string) => id.slice(-8).toUpperCase();
export const chatOrderPath = (scope: Scope, id: string) =>
  (scope === 'CUSTOMER' ? '/customer/orders/' : '/seller/orders?q=') + encodeURIComponent(id);

export function useChatOrder(scope: Scope, id?: string) {
  return useQuery({
    queryKey: ['chat-order', scope, id],
    enabled: !!id,
    staleTime: 30000,
    retry: false,
    queryFn: () => scope === 'CUSTOMER'
      ? callOperation('getOwnOrder', { path: { id: id! } })
      : callOperation('getStoreOrder', { path: { id: id! } }),
  });
}

function firstItem(order: Order) {
  const item = order.items?.[0] as { product_snapshot?: { title?: unknown; image_url?: unknown } } | undefined;
  const { title, image_url } = item?.product_snapshot ?? {};
  return { title: typeof title === 'string' ? title : 'Mục đơn cũ', image: typeof image_url === 'string' ? image_url : undefined };
}
const itemCount = (order: Order) => (order.items ?? []).reduce<number>((sum, item) => sum + (Number((item as { quantity?: unknown }).quantity) || 0), 0);

export function priceText(product: Product) {
  const prices = (product.variants ?? []).filter(variant => variant.status === 'ACTIVE').map(variant => variant.price_vnd);
  if (!prices.length) return 'Tạm ngừng bán';
  const low = Math.min(...prices), high = Math.max(...prices);
  return low === high ? money(low) : money(low) + ' - ' + money(high);
}

export function Thumb({ src, name, icon }: { src?: string; name: string; icon?: ReactNode }) {
  return <span className="chat-thumb">{src ? <ProductImage src={src} name={name} alt="" /> : icon ?? <ShoppingBag size={18} aria-hidden="true" />}</span>;
}

export function OrderCard({ scope, id, onOpen, children }: { scope: Scope; id: string; onOpen?: () => void; children?: ReactNode }) {
  const order = useChatOrder(scope, id).data;
  const item = order && firstItem(order);
  return <section className="chat-card" aria-label={'Đơn hàng ' + orderCode(id)}>
    <p className="chat-card-heading">Đơn hàng</p>
    <Link className="chat-card-main" to={chatOrderPath(scope, id)} onClick={onOpen} aria-label={'Xem đơn #' + orderCode(id)}>
      <Thumb src={item?.image} name={item?.title ?? 'Đơn hàng'} icon={<Package size={18} aria-hidden="true" />} />
      <span>
        <strong>{item?.title ?? 'Xem đơn hàng'}</strong>
        {order && <em>{orderStatusLabel(order.status)}</em>}
        {order && <small>{itemCount(order)} sản phẩm, Tổng cộng: {money(order.amounts.payable_vnd)}</small>}
      </span>
    </Link>
    <p className="chat-card-code"><span>Mã đơn hàng:</span><span>{orderCode(id)}</span></p>
    {children && <div className="chat-card-actions">{children}</div>}
  </section>;
}

export function ProductCard({ id, title, onOpen }: { id: string; title: string; onOpen?: () => void }) {
  const product = useProductBatch([id]).data?.[0];
  return <Link className="chat-card chat-product-mention" to={'/products/' + id} onClick={onOpen}>
    <span className="chat-card-main">
      <Thumb src={product?.images?.[0]?.image_url} name={title} />
      <span>
        <strong>{product?.title ?? title}</strong>
        {product && <em>{priceText(product)}</em>}
        <small>Xem sản phẩm</small>
      </span>
    </span>
  </Link>;
}

/** One of the buyer's orders in the picker. */
export function OrderRow({ order, onPick, onOpen }: { order: Order; onPick: (id: string, title: string) => void; onOpen?: () => void }) {
  const item = firstItem(order), code = orderCode(order.id);
  return <article className="chat-pick chat-pick-order">
    <header><span>{code}</span><strong>{orderStatusLabel(order.status)}</strong></header>
    <Thumb src={item.image} name={item.title} icon={<Package size={18} aria-hidden="true" />} />
    <div><strong>{item.title}</strong><small>{itemCount(order)} sản phẩm</small><p>Tổng cộng: <em>{money(order.amounts.payable_vnd)}</em></p></div>
    <footer>
      <Link to={chatOrderPath('CUSTOMER', order.id)} onClick={onOpen} aria-label={'Chi tiết đơn ' + code}>Chi tiết</Link>
      <button type="button" className="is-primary" onClick={() => onPick(order.id, item.title)} aria-label={'Chọn đơn ' + code}>Chọn</button>
    </footer>
  </article>;
}

export type ChatTopic = { kind: 'order'; id: string } | { kind: 'product'; id: string; title: string };

/** The order or product talked about most recently, pinned under the conversation name. */
export function TopicBar({ scope, topic, onOpen }: { scope: Scope; topic: ChatTopic; onOpen?: () => void }) {
  const [folded, setFolded] = useState(false);
  const order = useChatOrder(scope, topic.kind === 'order' ? topic.id : undefined).data;
  const product = useProductBatch(topic.kind === 'product' ? [topic.id] : []).data?.[0];
  if (topic.kind === 'order' ? !order : !product) return null;
  const item = order && firstItem(order);
  const subject = topic.kind === 'order' ? 'đơn hàng này' : 'sản phẩm này';
  return <section className="chat-topic" aria-label="Nội dung đang trao đổi">
    <header>
      <span>{scope === 'CUSTOMER' ? 'Bạn đang trao đổi với Shop về ' : 'Người mua đang trao đổi với bạn về '}{subject}</span>
      <button type="button" aria-expanded={!folded} onClick={() => setFolded(value => !value)}>
        {folded ? 'Mở rộng' : 'Thu nhỏ'}{folded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
      </button>
    </header>
    {!folded && <Link to={topic.kind === 'order' ? chatOrderPath(scope, topic.id) : '/products/' + topic.id} onClick={onOpen}>
      <Thumb src={item?.image ?? product?.images?.[0]?.image_url} name={item?.title ?? product?.title ?? ''} />
      {order ? <span>
        <span><em>{orderStatusLabel(order.status)}</em> {item?.title}</span>
        <span>{itemCount(order)} sản phẩm, Tổng đơn hàng: {money(order.amounts.payable_vnd)}</span>
      </span> : product && <span>
        <span>{product.title}</span>
        <em>{priceText(product)}</em>
      </span>}
    </Link>}
  </section>;
}
