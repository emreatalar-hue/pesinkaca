import { productBySlug } from '@/lib/catalog.js';
import { shownCode } from '@/lib/quote-only.js';
import { validSlug } from '@/lib/engage-rules.js';
import { QuoteRequestForm } from '@/components/ProductForms.js';

export const metadata = { title: 'Kurumsal / toplu alım teklifi', robots: { index: false, follow: true } };
export const dynamic = 'force-dynamic';

export default async function QuoteRequestPage({ searchParams }) {
  const { urun } = await searchParams;
  // Yalnızca sitede gösterilen ürün (bekleyen ürün adı sızdırılmaz); bulunamazsa genel teklif formu açılır.
  const p = typeof urun === 'string' && validSlug(urun) ? await productBySlug(urun).catch(() => null) : null;
  return (
    <div className="pk-wrap pk-mid">
      <h1>Kurumsal / toplu alım için teklif isteyin</h1>
      {p ? (
        <p className="pk-note">Ürün: <a href={`/urun/${p.slug}`}><strong>{p.name}</strong></a> (Kod: {shownCode(p)})</p>
      ) : (
        <p className="pk-meta">Teklif istediğiniz ürünleri ve adetlerini not alanına yazabilirsiniz.</p>
      )}
      <p className="pk-meta">Firmanız için toplu alım, proje ya da bayi fiyatı isterseniz formu doldurun; ekibimiz size telefon ya da e-posta ile dönüş yapar.</p>
      <QuoteRequestForm slug={p?.slug || ''} />
    </div>
  );
}
