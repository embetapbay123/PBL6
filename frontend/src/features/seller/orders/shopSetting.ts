import { useQuery } from "@tanstack/react-query";
import { callOperation } from "../../../api/operations";
import { ApiError } from "../../../api/client";

export const shopSettingKey = ["store-shipping-setting"] as const;
/**
 * Pickup hours and holiday mode. `supported` is false on a server that does not have this feature yet;
 * the pages then leave out everything that came with it.
 */
export function useShopSetting(enabled: boolean) {
  const query = useQuery({
    queryKey: shopSettingKey,
    enabled,
    staleTime: 60000,
    retry: false,
    queryFn: ({ signal }) => callOperation("getStoreShippingSetting", {}, { signal }),
  });
  const missing = query.error instanceof ApiError && [404, 501].includes(query.error.status);
  return { query, supported: !missing && !!(query.data || query.error), missing };
}
