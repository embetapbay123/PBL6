import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";

type ReturnRequest = OperationOutputs["listOwnReturnRequests"]["items"][number];
type Scope = "CUSTOMER" | "STORE" | "ADMIN";
const operation = { CUSTOMER: "getOwnReturnEvidence", STORE: "getStoreReturnEvidence", ADMIN: "getAdminReturnEvidence" } as const;

/** Browsers refuse to open a data: URL in a new tab, so the photo is served from a blob: URL. */
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
function usePhotoUrl(photo?: { content_type: string; data_base64: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!photo || !PHOTO_TYPES.includes(photo.content_type)) return;
    const bytes = Uint8Array.from(atob(photo.data_base64), (char) => char.charCodeAt(0));
    const next = URL.createObjectURL(new Blob([bytes], { type: photo.content_type }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [photo]);
  return url;
}

function Photo({ requestId, evidenceId, scope, index }: { requestId: string; evidenceId: string; scope: Scope; index: number }) {
  const photo = useQuery({
    queryKey: ["return-evidence", scope, requestId, evidenceId],
    staleTime: Infinity,
    queryFn: ({ signal }) =>
      callOperation(operation[scope], { path: { id: requestId, evidence_id: evidenceId } }, { signal }),
  });
  const src = usePhotoUrl(photo.data);
  if (photo.error || (photo.data && !PHOTO_TYPES.includes(photo.data.content_type))) return <li>Không tải được ảnh {index + 1}.</li>;
  if (!src) return <li aria-busy="true">Đang tải ảnh {index + 1}…</li>;
  return (
    <li>
      <a href={src} target="_blank" rel="noopener noreferrer">
        <img src={src} alt={"Ảnh bằng chứng " + (index + 1)} />
      </a>
    </li>
  );
}

/** D-85: the customer's photos and, for a partial return, which lines it covers. */
export function ReturnEvidence({ request, scope }: { request: ReturnRequest; scope: Scope }) {
  const photos = request.evidence ?? [];
  return (
    <>
      {request.requested_lines && (
        <p className="return-partial-note">
          <strong>Trả một phần:</strong>{" "}
          {(request.items ?? [])
            .map((item) => String((item.product_snapshot as Record<string, unknown> | undefined)?.title ?? "Sản phẩm") + " × " + item.quantity)
            .join(", ")}
          . Không hoàn phí giao.
        </p>
      )}
      {photos.length > 0 && (
        <section aria-label="Ảnh bằng chứng">
          <h4>Ảnh khách gửi</h4>
          <ul className="return-evidence-list">
            {photos.map((photo, index) => (
              <Photo key={photo.id} requestId={request.id} evidenceId={photo.id} scope={scope} index={index} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
