import { useQuery } from "@tanstack/react-query";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";

type ReturnRequest = OperationOutputs["listOwnReturnRequests"]["items"][number];
type Scope = "CUSTOMER" | "STORE" | "ADMIN";
const operation = { CUSTOMER: "getOwnReturnEvidence", STORE: "getStoreReturnEvidence", ADMIN: "getAdminReturnEvidence" } as const;

function Photo({ requestId, evidenceId, scope, index }: { requestId: string; evidenceId: string; scope: Scope; index: number }) {
  const photo = useQuery({
    queryKey: ["return-evidence", scope, requestId, evidenceId],
    staleTime: Infinity,
    queryFn: ({ signal }) =>
      callOperation(operation[scope], { path: { id: requestId, evidence_id: evidenceId } }, { signal }),
  });
  if (photo.error) return <li>Không tải được ảnh {index + 1}.</li>;
  if (!photo.data) return <li aria-busy="true">Đang tải ảnh {index + 1}…</li>;
  const src = `data:${photo.data.content_type};base64,${photo.data.data_base64}`;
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
