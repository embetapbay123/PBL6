import { useQuery } from "@tanstack/react-query";
import { callOperation } from "../api/operations";

/** Whether the Shop takes orders now. Undefined while loading, or when it cannot be read. */
export function useStoreOpening(storeId?: string) {
  return useQuery({
    queryKey: ["store-opening", storeId],
    enabled: !!storeId,
    staleTime: 60000,
    retry: false,
    queryFn: ({ signal }) => callOperation("getStoreOpening", { path: { id: storeId! } }, { signal }),
  }).data;
}

/** Tells buyers the Shop takes no new orders for now. Shows nothing when the Shop is open or this cannot be read. */
export function StorePausedNotice({ storeId }: { storeId?: string }) {
  const data = useStoreOpening(storeId);
  if (!data?.paused) return null;
  return (
    <p className="store-paused" role="status">
      <strong>Shop đang tạm nghỉ</strong>, chưa nhận đơn mới{data.resume_on && ". Mở lại ngày " + data.resume_on.split("-").reverse().join("/")}.
      {data.pause_note && <> Lời nhắn: {data.pause_note}</>}
    </p>
  );
}
