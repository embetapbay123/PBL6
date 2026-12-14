export type ReasonCode = "MISSING_ITEMS" | "WRONG_ITEM" | "DAMAGED" | "NOT_AS_DESCRIBED" | "CHANGE_OF_MIND";
export const returnReasonLabels: Record<ReasonCode, string> = {
  MISSING_ITEMS: "Thiếu hàng, thiếu phụ kiện",
  WRONG_ITEM: "Giao sai sản phẩm, sai phân loại",
  DAMAGED: "Hàng hỏng, vỡ, lỗi",
  NOT_AS_DESCRIBED: "Không đúng mô tả",
  CHANGE_OF_MIND: "Đổi ý, không vừa (không hoàn phí giao)",
};
/** Suggested fault for the Store decision; the Store still confirms it (BR-46). */
export const suggestedFault = (code?: string): "STORE" | "CUSTOMER" | undefined =>
  code === "CHANGE_OF_MIND" ? "CUSTOMER" : code ? "STORE" : undefined;
export const reasonText = (request: { reason: string; reason_code?: string }) =>
  request.reason_code && request.reason_code in returnReasonLabels
    ? returnReasonLabels[request.reason_code as ReasonCode] + " — " + request.reason
    : request.reason;
