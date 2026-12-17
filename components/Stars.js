import { ratingValue, ratingLabel } from '@/lib/review-rules.js';

/**
 * Yıldız gösterimi (süs katmanı ekran okuyucudan gizli; erişilebilir ad "5 üzerinden 4,6").
 * Sunucu ve istemci bileşenlerinde kullanılabilir (durum tutmaz).
 */
export default function Stars({ value, size }) {
  const v = ratingValue(value);
  if (v === null) return null;
  const pct = Math.max(0, Math.min(100, (v / 5) * 100));
  return (
    <span className={`pk-stars${size === 'sm' ? ' is-sm' : ''}`} role="img" aria-label={ratingLabel(v)}>
      <span className="pk-stars-bg" aria-hidden="true">★★★★★</span>
      <span className="pk-stars-fg" aria-hidden="true" style={{ width: `${pct}%` }}>★★★★★</span>
    </span>
  );
}
