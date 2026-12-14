import { sameProvince } from '../../../shared/src/vietnam-address';

/** BR-50: the Store's flat fee, plus a surcharge when the buyer is in another province than its return address. */
export function deliveryFeeVnd(storeFeeVnd: bigint | number | string, storeCity: string | undefined, buyerCity: string | undefined): bigint {
  const surcharge = sameProvince(buyerCity, storeCity)
    ? 0n
    : BigInt(Math.max(0, Number(process.env.SHIPPING_INTERPROVINCE_SURCHARGE_VND ?? 15000) || 0));
  return BigInt(storeFeeVnd) + surcharge;
}
