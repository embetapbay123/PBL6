import { callOperation } from "../api/operations";
import type { OperationOutputs } from "../api/operations.generated";

type Voucher = OperationOutputs["createStoreVoucher"] & { readAt: number };

// Status tabs and campaign choices both need the full set, even beyond the first API page.
export async function listAllVouchers(scope: "STORE" | "PLATFORM", signal: AbortSignal) {
  const rows: Voucher[] = [];
  const seen = new Set<string>();
  for (let page = 1; ; page++) {
    const input = { query: { page, size: 100 } };
    const result = scope === "STORE"
      ? await callOperation("listStoreVouchers", input, { signal })
      : await callOperation("listPlatformVouchers", input, { signal });
    const readAt = Date.now();
    for (const item of result.items) {
      const key = item.id ?? item.code;
      if (seen.has(key)) throw new Error("Danh sách voucher vừa thay đổi. Hãy tải lại.");
      seen.add(key);
      rows.push({ ...item, readAt });
    }
    if (rows.length === result.total) return rows;
    if (!result.items.length || rows.length > result.total)
      throw new Error("Chưa đọc đủ danh sách voucher. Hãy tải lại.");
  }
}
