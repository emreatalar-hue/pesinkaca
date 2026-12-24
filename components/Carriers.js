// Kargo firmaları bilgisi (müşteri seçim yapmaz). Hook kullanmaz: hem sunucu hem istemci bileşenlerinde kullanılabilir.
// logos: lib/carrier-logos.js'nin döndürdüğü { id: '/kargo/id.svg' } nesnesi; logosu olmayan firma ad rozetiyle gösterilir.
import { CARRIERS, CARRIER_NOTE } from '@/lib/shipping.js';

export default function Carriers({ logos = {}, className = '' }) {
  return (
    <div className={`pk-carriers ${className}`.trim()}>
      <p><strong>Kargo firmaları:</strong> DHL, Yurtiçi Kargo, Aras Kargo, Lojistik. {CARRIER_NOTE}</p>
      <ul className="pk-carrier-list" aria-label="Kargo firmaları">
        {CARRIERS.map((c) => (
          <li key={c.id}>
            {logos[c.id] ? <img src={logos[c.id]} alt={c.name} height="28" loading="lazy" decoding="async" /> : <span className="pk-carrier-badge">{c.name}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
