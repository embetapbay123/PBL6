/** D-70: a product question is stored as "Sản phẩm: <tên>\n<link>" and then the buyer's own words. */
const mention = /^Sản phẩm: ([^\n]{1,300})\n(?:https?:\/\/[^\s/]+)?\/products\/([A-Za-z0-9_-]{1,80})[^\S\n]*(?:\n+([\s\S]*))?$/;

export type ProductMention = { title: string; id: string; text: string };

export function productMention(content: string): ProductMention | undefined {
  const match = mention.exec(content);
  return match ? { title: match[1], id: match[2], text: (match[3] ?? '').trim() } : undefined;
}

export const productMessage = (title: string, id: string) =>
  `Sản phẩm: ${title}\n${window.location.origin}/products/${encodeURIComponent(id)}\n\n`;

/** A draft keeps the product lines in front; the text box only shows what the person types after them. */
export function splitDraft(draft: string) {
  const product = /^(Sản phẩm: [^\n]{1,300}\n(?:https?:\/\/[^\s/]+)?\/products\/[A-Za-z0-9_-]{1,80}[^\S\n]*(?:\n\n?|$))([\s\S]*)$/.exec(draft);
  return product ? { product: product[1], text: product[2] } : { product: '', text: draft };
}

/** One line for the conversation list. */
export function previewText(content?: string) {
  if (content === undefined) return 'Bắt đầu cuộc trò chuyện';
  if (!content.trim()) return '[Ảnh/Video]';
  const product = productMention(content);
  if (product) return product.text || '[Sản phẩm] ' + product.title;
  // The server may cut a long product link, so the name alone is still shown.
  const cut = /^Sản phẩm: ([^\n]{1,300})/.exec(content);
  return cut ? '[Sản phẩm] ' + cut[1] : content;
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const weekdays = ['Chủ Nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

/** "Hôm nay", "Hôm qua", the weekday within the last week, then the date. */
export function dayLabel(value?: string) {
  const date = new Date(value ?? NaN), now = new Date();
  if (Number.isNaN(date.getTime())) return '';
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
  if (days <= 0) return 'Hôm nay';
  if (days === 1) return 'Hôm qua';
  if (days < 7) return weekdays[date.getDay()];
  return `${date.getDate()} Thg ${date.getMonth() + 1}` + (date.getFullYear() === now.getFullYear() ? '' : ', ' + date.getFullYear());
}

/** Conversation list: the time for today, otherwise the day. */
export function listDate(value?: string) {
  const day = dayLabel(value), date = new Date(value ?? NaN);
  if (day === 'Hôm nay') return new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' }).format(date);
  return day.includes('Thg') ? new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit' }).format(date) : day;
}
