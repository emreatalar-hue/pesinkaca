import InfoCrumbs from '@/components/InfoCrumbs.js';
import { pageOpenGraph } from '@/lib/seo.js';
import { sellerInfo } from '@/lib/shop.js';
import { PAY_DAYS } from '@/lib/shop-rules.js';
import { contractHtml } from '@/lib/legal-docs.js';

export const metadata = { title: 'Mesafeli satış sözleşmesi', description: 'pesinkaca.com mesafeli satış sözleşmesi: tarafların hak ve yükümlülükleri, havale/EFT ile ödeme, teslimat, cayma hakkı ve iade koşulları.', alternates: { canonical: '/mesafeli-satis-sozlesmesi' }, openGraph: pageOpenGraph('/mesafeli-satis-sozlesmesi') };
export const dynamic = 'force-dynamic';

// Metnin tek kaynağı lib/legal-docs.js: ödeme adımında aynı metin siparişin bilgileriyle doldurulur.
export default function DistanceSale() {
  return (
    <div className="pk-wrap pk-mid pk-legal">
      <InfoCrumbs name="Mesafeli satış sözleşmesi" path="/mesafeli-satis-sozlesmesi" />
      <h1>Mesafeli satış sözleşmesi</h1>
      <div dangerouslySetInnerHTML={{ __html: contractHtml({ seller: sellerInfo(), payDays: PAY_DAYS }) }} />
    </div>
  );
}
