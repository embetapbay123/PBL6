import { useId } from "react";
import { Star } from "lucide-react";
export function StarRating({
  rating,
  count,
  compact = false,
  split = false,
}: {
  rating: number;
  count?: number;
  /** One star and the number, for product cards. */
  compact?: boolean;
  /** Number, stars, then the review count, for the product page. */
  split?: boolean;
}) {
  const value = Number.isFinite(rating) ? Math.max(0, Math.min(5, rating)) : 0;
  return (
    <span
      className="star-rating"
      role="img"
      aria-label={`${value.toLocaleString("vi-VN", { maximumFractionDigits: 1 })} trên 5 sao${count !== undefined ? `, ${count} đánh giá` : ""}`}
    >
      {split && <strong aria-hidden="true">{value.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}</strong>}
      <span aria-hidden="true">
        {(compact ? [1] : [1, 2, 3, 4, 5]).map((n) => (
          <Star
            key={n}
            size={17}
            fill={n <= Math.round(value) ? "currentColor" : "none"}
          />
        ))}
      </span>
      {split ? <span className="star-rating-count" aria-hidden="true"><strong>{count?.toLocaleString("vi-VN")}</strong> đánh giá</span> : <span aria-hidden="true">
        {value.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}
        {compact
          ? count !== undefined ? ` (${count})` : ""
          : "/5" + (count !== undefined ? ` · ${count} đánh giá` : "")}
      </span>}
    </span>
  );
}
const words = ["Chọn số sao", "Tệ", "Không hài lòng", "Bình thường", "Hài lòng", "Tuyệt vời"];
export function StarPicker({
  value,
  legend = "Số sao",
  onChange,
  disabled,
}: {
  value: number;
  legend?: string;
  onChange: (rating: number) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <fieldset className="star-picker" disabled={disabled}>
      <legend>{legend}</legend>
      <div>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n}>
            <input
              type="radio"
              name={id}
              value={n}
              checked={value === n}
              onChange={() => onChange(n)}
              aria-label={`${n} sao`}
            />
            <Star
              aria-hidden="true"
              size={27}
              fill={n <= value ? "currentColor" : "none"}
            />
          </label>
        ))}
        <span aria-hidden="true">{words[value]}</span>
      </div>
    </fieldset>
  );
}
