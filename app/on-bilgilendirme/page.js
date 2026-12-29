import { sellerInfo } from '@/lib/shop.js';
import { PAY_DAYS } from '@/lib/shop-rules.js';
import { preInfoHtml } from '@/lib/legal-docs.js';

export const metadata = { title: 'Ön bilgilendirme formu', description: 'pesinkaca.com ön bilgilendirme formu: satıcı bilgileri, ürün ve ödeme koşulları, kargo, teslimat ve 14 günlük cayma hakkı hakkında bilgiler.', alternates: { canonical: '/on-bilgilendirme' } };
export const dynamic = 'force-dynamic';

// Metnin tek kaynağı lib/legal-docs.js: ödeme adımında aynı metin siparişin bilgileriyle doldurulur.
export default function PreInfo() {
  return (
    <div className="pk-wrap pk-mid pk-legal">
      <h1>Ön bilgilendirme formu</h1>
      <div dangerouslySetInnerHTML={{ __html: preInfoHtml({ seller: sellerInfo(), payDays: PAY_DAYS }) }} />
    </div>
  );
}
