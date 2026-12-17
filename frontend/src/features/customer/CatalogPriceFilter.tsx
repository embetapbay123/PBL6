import { useId, useState, type FormEvent } from 'react';

type Props = { min?: number; max?: number; onApply: (min: string, max: string) => void };
const valid = (s: string) => !s || (/^\d+$/.test(s) && Number.isSafeInteger(Number(s)));

export function CatalogPriceFilter({ min, max, onApply }: Props) {
  const [error, setError] = useState('');
  const [prices, setPrices] = useState({ min: String(min ?? ''), max: String(max ?? '') });
  const [focused, setFocused] = useState('');
  const id = useId();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid(prices.min) || !valid(prices.max)) {
      setError('Nhập giá bằng chữ số từ 0 đến 9, tối đa 9.007.199.254.740.991 ₫.');
      return;
    }
    if (prices.min && prices.max && Number(prices.min) > Number(prices.max)) {
      setError('Giá từ không được lớn hơn giá đến.');
      return;
    }
    setError('');
    onApply(prices.min, prices.max);
  }
  return <form className="catalog-price-filter" onSubmit={submit}>
    <h3>Khoảng giá <span>₫</span></h3>
    <div>{(['min', 'max'] as const).map(key => {
      const raw = prices[key];
      const formatted = raw && valid(raw) && focused !== key ? Number(raw).toLocaleString('vi-VN') : raw;
      return <label key={key}>{key === 'min' ? 'Giá từ' : 'Giá đến'}
        <input name={key} inputMode="numeric" value={formatted} placeholder={key === 'min' ? '0' : 'Tối đa'}
          onFocus={e => {
            // Preserve the selection when editing a grouped amount.
            if (formatted !== raw) { e.currentTarget.value = raw; e.currentTarget.select(); }
            setFocused(key);
          }} onBlur={() => setFocused('')}
          onChange={e => { setPrices({ ...prices, [key]: e.target.value }); setError(''); }}
          aria-describedby={error ? id : undefined} aria-invalid={error ? true : undefined} />
      </label>;
    })}</div>
    {error && <p role="alert" id={id}>{error}</p>}
    <button type="submit">Áp dụng</button>
  </form>;
}
