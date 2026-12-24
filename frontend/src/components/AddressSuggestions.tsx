import { useId } from "react";
import reference from "../data/vietnam-address-suggestions.json";
/** Local reference only: never sends recipient, phone or typed addresses to another service.
 * Free text preserves historical/non-matching addresses. Suggestions never rewrite other fields. */
export function AddressSuggestions({
  city,
  ward,
  onCity,
  onWard,
  cityLabel = "Tỉnh/thành phố",
  wardLabel = "Phường/xã",
}: {
  city: string;
  ward: string;
  onCity: (value: string) => void;
  onWard: (value: string) => void;
  cityLabel?: string;
  wardLabel?: string;
}) {
  const id = useId(),
    normal = (s: string) =>
      s
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .toLowerCase()
        .replace(/^(tinh|thanh pho|phuong|xa|dac khu)\s+/, "")
        .trim();
  const province = reference.provinces.find(
    (p) => normal(p.name) === normal(city),
  );
  return (
    <div className="address-suggestions">
      <label>
        <span>{cityLabel}</span>
        <input
          required
          maxLength={200}
          autoComplete="address-level1"
          list={id + "-cities"}
          value={city}
          onChange={(e) => onCity(e.target.value)}
        />
      </label>
      <datalist id={id + "-cities"}>
        {reference.provinces.map((p) => (
          <option key={p.name} value={p.name} label={normal(p.name)} />
        ))}
      </datalist>
      <label>
        <span>{wardLabel}</span>
        <input
          required
          maxLength={200}
          autoComplete="address-level2"
          list={id + "-wards"}
          value={ward}
          onChange={(e) => onWard(e.target.value)}
        />
      </label>
      <datalist id={id + "-wards"}>
        {province?.wards.map((name) => (
          <option key={name} value={name} label={normal(name)} />
        ))}
      </datalist>
      <p className="form-hint">
        Gõ có dấu hoặc không dấu rồi chọn từ gợi ý. Địa chỉ không có trong danh sách sẽ không lưu được.
      </p>
    </div>
  );
}
