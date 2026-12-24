import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../api/auth-context";
import { callOperation } from "../../api/operations";

/** Vouchers a Shop offers now. Only signed-in customers can read them; pages stay complete without them. */
export function useStoreVouchers(storeId: string | undefined, ready = true) {
  const { session } = useAuth();
  const query = useQuery({
    queryKey: ["available-vouchers", storeId, 1],
    enabled: ready && !!storeId && !!session?.context?.roles.includes("CUSTOMER"),
    retry: false,
    queryFn: () => callOperation("listAvailableVouchers", { query: { store_ids: storeId!, page: 1, size: 20 } }),
  });
  return (query.data?.items ?? []).filter(voucher => voucher.scope === "STORE" && voucher.store_id === storeId);
}
