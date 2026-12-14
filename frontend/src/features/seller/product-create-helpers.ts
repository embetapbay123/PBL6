/** Pure helpers and constants for ProductCreatePage (no React state). */
export const SAMPLE_IMAGE_PRESETS = [
  { label: "Mẫu Áo thun", url: "https://images.unsplash.com/photo-1521572267360-ee0c2909d518?w=800&auto=format&fit=crop&q=80" },
  { label: "Mẫu Giày thể thao", url: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=800&auto=format&fit=crop&q=80" },
  { label: "Mẫu Ba lô", url: "https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=800&auto=format&fit=crop&q=80" },
  { label: "Mẫu Đồng hồ", url: "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=800&auto=format&fit=crop&q=80" },
];

// Helper to generate clean e-commerce SKU codes
export function generateCleanSku(title: string, ...variations: string[]): string {
  const sanitize = (str: string) =>
    str
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");

  const titlePrefix = sanitize(title).split("-").slice(0, 3).join("-") || "SKU";
  const varPart = variations.map(sanitize).filter(Boolean).join("-");
  return varPart ? `${titlePrefix}-${varPart}`.slice(0, 60) : `${titlePrefix}-01`.slice(0, 60);
}

export interface SkuRowItem {
  id: string;
  name1: string;
  name2?: string;
  sku: string;
  price: string;
  variant_values: Record<string, unknown>;
}

export const COLOR_SUGGESTIONS = ["Đen", "Trắng", "Xám", "Xanh Navy", "Be", "Đỏ", "Vàng"];
export const SIZE_SUGGESTIONS = ["S", "M", "L", "XL", "XXL", "Free Size"];
export const isSizeAxis = (name: string) => /kích|size/i.test(name);
