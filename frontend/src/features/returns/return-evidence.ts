export type EvidenceUpload = { content_type: "image/jpeg"; data_base64: string; preview: string };
export const MAX_EVIDENCE = 3;
const MAX_BYTES = 900_000;

/** D-85: shrink a photo in the browser to a JPEG under 1 MB before it is sent with the request. */
export async function compressEvidence(file: File): Promise<EvidenceUpload> {
  if (!file.type.startsWith("image/")) throw new Error("Chỉ gửi được ảnh.");
  const bitmap = await createImageBitmap(file);
  let side = 1600, quality = 0.82;
  for (let attempt = 0; attempt < 6; attempt++) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", quality);
    const data = url.slice(url.indexOf(",") + 1);
    if (data.length * 0.75 <= MAX_BYTES) return { content_type: "image/jpeg", data_base64: data, preview: url };
    side = Math.round(side * 0.8);
    quality = Math.max(0.5, quality - 0.08);
  }
  throw new Error("Ảnh quá lớn. Chọn ảnh khác.");
}
