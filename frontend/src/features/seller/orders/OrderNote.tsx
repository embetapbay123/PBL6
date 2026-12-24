import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { NotebookPen } from "lucide-react";
import { callOperation } from "../../../api/operations";
import { ErrorView } from "../../../bootstrap/components";
import { Button } from "../../../components/ui/Button";
import { useCommand } from "../../../live/useLiveData";
import { useShopSetting } from "./shopSetting";

/** The Shop's own note on an order. The buyer never sees it. */
export function OrderNote({ orderId }: { orderId: string }) {
  const { supported } = useShopSetting(true);
  const cache = useQueryClient(), command = useCommand();
  const key = ["store-order-note", orderId];
  const note = useQuery({
    queryKey: key,
    enabled: supported,
    retry: false,
    queryFn: ({ signal }) => callOperation("getStoreOrderNote", { path: { id: orderId } }, { signal }),
  });
  const [draft, setDraft] = useState<string>();
  if (!supported) return null;
  const text = note.data?.note ?? "";
  const save = () =>
    void command.run(async () => {
      try {
        cache.setQueryData(key, await callOperation("saveStoreOrderNote", {
          path: { id: orderId },
          body: { note: (draft ?? "").trim(), expected_version: note.data?.version ?? 0 },
        }));
        setDraft(undefined);
      } catch (error) {
        // Someone else may have changed the note; the draft stays so nothing typed is lost.
        void note.refetch();
        throw error;
      }
    });
  return (
    <section className="ship-note" aria-label="Ghi chú của Shop">
      <NotebookPen size={16} aria-hidden="true" />
      <div>
        {note.error ? (
          <ErrorView error={note.error} onRetry={() => void note.refetch()} />
        ) : draft === undefined ? (
          <button type="button" className={text ? "is-filled" : undefined} disabled={!note.data} aria-label={text ? "Sửa ghi chú: " + text : undefined} onClick={() => setDraft(text)}>
            {text || "Thêm 1 ghi chú"}
          </button>
        ) : (
          <form onSubmit={(event) => { event.preventDefault(); save(); }}>
            <textarea autoFocus rows={3} maxLength={500} aria-label="Ghi chú của Shop" placeholder="Chỉ Shop thấy ghi chú này" value={draft} disabled={command.busy} onChange={(event) => setDraft(event.target.value)} />
            <span>
              <small>{draft.length}/500</small>
              <Button variant="secondary" disabled={command.busy} onClick={() => { setDraft(undefined); command.setError(undefined); }}>Hủy</Button>
              <Button type="submit" loading={command.busy} disabled={draft.trim() === text}>Lưu</Button>
            </span>
          </form>
        )}
        {command.error != null && <ErrorView error={command.error} />}
      </div>
    </section>
  );
}
