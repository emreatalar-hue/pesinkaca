import InfoCrumbs from '@/components/InfoCrumbs.js';
import { pageOpenGraph } from '@/lib/seo.js';
import { menuGroups } from '@/lib/catalog.js';
import { autoRuleSentence, feeText, thresholdText } from '@/lib/ui-money.js';
import { DEPARTMENTS, toDepartments } from '@/lib/departments.js';
import { sellerInfo } from '@/lib/shop.js';
import { CARRIERS } from '@/lib/shipping.js';
import { SHIP_WITHIN, WITHDRAWAL_DAYS } from '@/lib/policy.js';

export const metadata = {
  title: 'Hakkımızda',
  description: 'peşin kaça? fiyat sormadan alışveriş için kuruldu: KDV dahil peşin fiyat, havale/EFT ile ödeme, tarım, gıda işleme, enerji, deniz ve elektronik ürünleri.',
  alternates: { canonical: '/hakkimizda' },
  openGraph: pageOpenGraph('/hakkimizda'),
};
export const dynamic = 'force-dynamic';

export default async function AboutPage() {
  const s = sellerInfo();
  // Kategoriler veritabanından (yalnız ürünü olanlar); veritabanına ulaşılamazsa yalnız ana başlıklar gösterilir.
  const menu = await menuGroups().catch(() => []);
  const depts = menu.length ? toDepartments(menu) : DEPARTMENTS.map((d) => ({ key: d.key, name: d.name, items: [] }));
  const carriers = CARRIERS.filter((c) => c.id !== 'lojistik').map((c) => c.name);
  const carrierText = `${carriers.join(', ')} ya da bir lojistik firması`;
  return (
    <div className="pk-wrap pk-mid pk-legal pk-info">
      <InfoCrumbs name="Hakkımızda" path="/hakkimizda" />
      <h1>Hakkımızda</h1>
      <p className="pk-lead">Bir ürünün fiyatını sorduğunuzda çoğu zaman önce liste fiyatı, sonra “peşin olursa ne kadar?” sorusunun cevabı gelir. <strong>peşin kaça?</strong> bu soruyu ortadan kaldırmak için kuruldu: sitede gördüğünüz fiyat, o ürünün KDV dahil güncel peşin fiyatıdır.</p>

      <h2>Biz kimiz?</h2>
      <p>pesinkaca.com{s.title ? <>, {s.title}</> : ''}{s.address ? <> ({s.address})</> : ''} tarafından işletilen bir çevrim içi mağazadır. Çalıştığımız tedarikçi ve dağıtıcıların ürünlerini tek bir yerde, karşılaştırılabilir ve açık fiyatlarla sunuyoruz. Fiyat ve stok bilgileri tedarikçi kataloglarından düzenli olarak güncellenir; güncelleme zamanı sayfanın üst kısmında yazar.</p>

      <h2>Peşin fiyat ne demek?</h2>
      <ul>
        <li><strong>Ödeme yalnızca havale / EFT ile alınır.</strong> Kartla ödeme ve taksit seçeneği yoktur; bu yüzden gösterilen fiyat doğrudan peşin fiyattır.</li>
        <li><strong>Tüm fiyatlara KDV dahildir.</strong> Ödeme adımında vergi ya da gizli ücret çıkmaz; varsa kargo ücreti sepette ayrı gösterilir.</li>
        <li><strong>Kargo:</strong> Birim fiyatı {thresholdText()} ve üzeri olan ürünlerde kargo ücretsizdir. {thresholdText()} altındaki her ürün için (adetten bağımsız) {feeText()} kargo ücreti eklenir ve sepette ayrı satırda gösterilir. {autoRuleSentence()}</li>
        <li><strong>Gönderim:</strong> Siparişler, ödemeniz hesabımıza geçtikten sonra {SHIP_WITHIN} içinde kargoya verilir. Ürünler, tedarikçisine göre {carrierText} ile gönderilir; kargo firmasını biz belirleriz.</li>
        <li><strong>İade:</strong> Teslimden itibaren {WITHDRAWAL_DAYS} gün içinde cayma hakkınızı kullanabilirsiniz. Ayrıntılar: <a href="/iade-ve-cayma">İade ve cayma hakkı</a>.</li>
      </ul>

      <h2>Ürün yelpazemiz</h2>
      <div className="pk-about-depts">
        {depts.map((d) => (
          <section key={d.key} className="pk-about-dept">
            <h3>{d.name}</h3>
            {d.items.length > 0 && (
              <ul>
                {d.items.map((c) => <li key={c.slug}><a href={`/kategori/${c.slug}`}>{c.name}</a></li>)}
              </ul>
            )}
          </section>
        ))}
      </div>

      <h2>Nasıl alışveriş yapılır?</h2>
      <ol className="pk-steps">
        <li>Ürünü sepete ekleyin; isterseniz benzer ürünleri karşılaştırın.</li>
        <li>Teslimat bilgilerinizi girip siparişi oluşturun. Üye olmanız gerekmez.</li>
        <li>Sipariş sonrası gösterilen banka hesabına, açıklamaya sipariş numaranızı yazarak havale / EFT yapın.</li>
        <li>Ödemeniz hesabımıza geçince siparişiniz hazırlanır ve kargoya verilir.</li>
      </ol>
      <p>Firmanız için toplu alım ya da proje fiyatı isterseniz <a href="/teklif">teklif formunu</a> kullanabilirsiniz. Her türlü sorunuz için <a href="/iletisim">iletişim</a> sayfamızdaki kanallardan bize ulaşın.</p>
    </div>
  );
}
