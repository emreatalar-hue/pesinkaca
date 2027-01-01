import InfoCrumbs from '@/components/InfoCrumbs.js';
import { pageOpenGraph } from '@/lib/seo.js';
import { sellerInfo } from '@/lib/shop.js';
import { PAY_DAYS } from '@/lib/shop-rules.js';
import { telHref, waHref } from '@/lib/contact.js';
import { PrintButton } from '@/components/PrintButton.js';
import { MAX_DELIVERY_DAYS, REFUND_DAYS, RETURN_SEND_DAYS, SHIP_WITHIN, WITHDRAWAL_DAYS, WITHDRAWAL_EXCEPTIONS } from '@/lib/policy.js';

export const metadata = {
  title: 'İade ve cayma hakkı',
  description: '14 gün içinde gerekçe göstermeden cayma hakkı, ücretsiz iade kargosu, ödenen kargo ücreti dahil 14 gün içinde IBAN\'a geri ödeme ve cayma formu.',
  alternates: { canonical: '/iade-ve-cayma' },
  openGraph: pageOpenGraph('/iade-ve-cayma'),
};
export const dynamic = 'force-dynamic';

// Metin, ön bilgilendirme formu (madde 5) ve mesafeli satış sözleşmesi (madde 4–6) ile birebir uyumlu tutulur.
// Süre veya kargo kuralı değişirse üç sayfa birlikte güncellenmelidir.
const FORM_FIELDS = [
  ['cf-no', 'Sipariş numarası', 'text'],
  ['cf-date', 'Sipariş tarihi / teslim tarihi', 'text'],
  ['cf-items', 'Cayma hakkına konu ürün(ler) ve adet', 'textarea'],
  ['cf-price', 'Ürün(ler)in bedeli', 'text'],
  ['cf-name', 'Alıcının adı soyadı', 'text'],
  ['cf-addr', 'Alıcının adresi', 'textarea'],
  ['cf-contact', 'Telefon / e-posta', 'text'],
  ['cf-iban', 'Geri ödemenin yapılacağı IBAN ve hesap sahibinin adı', 'text'],
  ['cf-day', 'Tarih', 'text'],
  ['cf-sign', 'İmza (yalnız kâğıt üzerinde gönderilen formlarda)', 'text'],
];

export default function ReturnsPage() {
  const s = sellerInfo();
  return (
    <div className="pk-wrap pk-mid pk-legal pk-info">
      <InfoCrumbs name="İade ve cayma hakkı" path="/iade-ve-cayma" />
      <h1>İade ve cayma hakkı</h1>
      <ul className="pk-keypoints">
        <li><strong>{WITHDRAWAL_DAYS} gün</strong> içinde gerekçe göstermeden cayabilirsiniz.</li>
        <li><strong>Ücretsiz iade:</strong> iade kargo ücreti sizden alınmaz.</li>
        <li><strong>{REFUND_DAYS} gün içinde geri ödeme:</strong> ödediğiniz kargo ücreti dahil, bildiriminiz bize ulaştıktan sonra bildirdiğiniz IBAN'a.</li>
      </ul>

      <h2 id="cayma-hakki">Cayma hakkı</h2>
      <p>6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği uyarınca, ürünü teslim aldığınız tarihten itibaren <strong>{WITHDRAWAL_DAYS} gün</strong> içinde herhangi bir gerekçe göstermeden ve cezai şart ödemeden sözleşmeden cayabilirsiniz. Cayma hakkını, siparişin verildiği andan ürünün teslimine kadar olan sürede de kullanabilirsiniz. Siparişinizdeki ürünler ayrı ayrı teslim edilirse cayma süresi son ürünün, birden fazla parçadan oluşan üründe ise son parçanın teslim alındığı tarihten itibaren başlar.</p>
      <p>Siparişler, ödemeniz hesabımıza geçtikten sonra {SHIP_WITHIN} içinde kargoya verilir; teslimat her hâlükârda siparişin bize ulaştığı tarihten itibaren {MAX_DELIVERY_DAYS} günü aşmaz. Henüz ödemesini yapmadığınız bir siparişten vazgeçtiyseniz ödeme yapmamanız yeterlidir: {PAY_DAYS} gün içinde ödemesi yapılmayan siparişler iptal edilebilir. Dilerseniz bize yazarak hemen iptal ettirebilirsiniz.</p>

      <h2 id="nasil">Cayma hakkı nasıl kullanılır?</h2>
      <ol className="pk-steps">
        <li>
          <strong>Bize bildirin.</strong> Cayma bildiriminizi yazılı olarak ya da kalıcı veri saklayıcısıyla (ör. e-posta) iletin{s.email ? <>: <a href={`mailto:${s.email}?subject=${encodeURIComponent('Cayma bildirimi')}`}>{s.email}</a></> : ''}{s.address ? <> ya da posta yoluyla {s.address} adresine</> : ''}. Bildirimde sipariş numaranızı, cayma hakkını kullandığınız ürünleri, adınızı soyadınızı ve geri ödemenin yapılacağı IBAN'ı belirtin. Aşağıdaki <a href="#cayma-formu">cayma formunu</a> kullanabilirsiniz; form zorunlu değildir, açık bir yazılı beyan da yeterlidir.
        </li>
        <li>
          <strong>Ürünü geri gönderin.</strong> Bildiriminize yanıt olarak iade gönderiminin yapılacağı anlaşmalı kargo firmasını size bildiririz. Ürünü, cayma bildiriminizden itibaren {RETURN_SEND_DAYS} gün içinde geri gönderin. <strong>İade kargo ücreti sizden alınmaz.</strong>
        </li>
        <li>
          <strong>Paketleyin.</strong> Ürünü varsa aksesuarları, kullanım kılavuzu ve garanti belgesiyle birlikte, taşıma sırasında zarar görmeyecek şekilde (mümkünse kendi kutusunda) paketleyin. Pakete sipariş numaranızı yazmanız işlemi hızlandırır.
        </li>
        <li>
          <strong>Geri ödeme.</strong> Cayma bildiriminizin bize ulaştığı tarihten itibaren <strong>{REFUND_DAYS} gün</strong> içinde, ürünün size teslim masrafları (ödediğiniz kargo ücreti) dahil olmak üzere bizden yaptığınız tüm ödemeleri bildirdiğiniz banka hesabına (IBAN) havale / EFT ile iade ederiz. Siparişteki ürünlerin yalnız bir kısmını iade ederseniz, iade ettiğiniz ürünlerin bedeli ile bu ürünlere düşen kargo ücreti iade edilir. Ödemeler yalnızca havale / EFT ile alındığı için geri ödeme de banka hesabına yapılır; IBAN'ın alıcı adına olması işlemi kolaylaştırır.
        </li>
      </ol>
      <p>Cayma süresi içinde ürünü işleyişine, teknik özelliklerine ve kullanım talimatlarına uygun şekilde kullanmanız hâlinde meydana gelen değişiklik ve bozulmalardan sorumlu değilsiniz. Ürünün bu kapsamın dışında kullanılmasından doğan değer kaybı için mevzuat hükümleri uygulanır.</p>

      <h2 id="istisnalar">Cayma hakkının kullanılamadığı durumlar</h2>
      <p>Mesafeli Sözleşmeler Yönetmeliği'nin 15. maddesinde sayılan istisnalar saklıdır. Sitemizdeki ürünler açısından öne çıkanlar şunlardır:</p>
      <ul>
        {WITHDRAWAL_EXCEPTIONS.map((x) => <li key={x}>{x}</li>)}
      </ul>
      <p>Bir ürünün istisna kapsamında olup olmadığından emin değilseniz siparişten önce bize sorun.</p>

      <h2 id="ayipli">Hasarlı veya ayıplı ürün</h2>
      <p><strong>Teslim alırken:</strong> Paketi kargo görevlisinin yanında kontrol edin. Pakette ezilme, yırtılma, ıslanma gibi bir hasar varsa kargo görevlisine hasar tespit tutanağı düzenletin ve fotoğraflarla birlikte en kısa sürede bize bildirin; çözüm sürecini (değişim ya da iade) birlikte başlatalım.</p>
      <p><strong>Ayıplı ürün:</strong> Teslim edilen ürün ayıplıysa 6502 sayılı Kanun'un 11. maddesi uyarınca şu seçimlik haklardan birini kullanabilirsiniz: satılanı geri vermeye hazır olduğunuzu bildirerek sözleşmeden dönme, satılanı alıkoyup ayıp oranında satış bedelinden indirim isteme, aşırı bir masraf gerektirmediği takdirde ücretsiz onarılmasını isteme ya da imkân varsa satılanın ayıpsız bir misli ile değiştirilmesini isteme. Ayıplı ürünün iade gönderim masrafı alıcıdan istenmez.</p>
      <p><strong>Garanti:</strong> Garanti kapsamındaki ürünlerde arıza durumunda garanti belgesindeki koşullar ve yetkili servisler geçerlidir; süreci birlikte yürütmek için bize ulaşabilirsiniz.</p>

      <h2 id="iletisim">Bize ulaşın</h2>
      <p>
        {s.email && <>E-posta: <a href={`mailto:${s.email}`}>{s.email}</a><br /></>}
        {s.mobile && <>WhatsApp: <a href={waHref(s.mobile, 'Merhaba Peşinkaça! İade / cayma hakkında bilgi alabilir miyim?')} target="_blank" rel="noopener noreferrer">{s.mobile}</a><br /></>}
        {s.phone && <>Telefon: <a href={telHref(s.phone)}>{s.phone}</a>{s.hours ? ` (${s.hours})` : ''}<br /></>}
        Tüm iletişim bilgileri: <a href="/iletisim">İletişim</a> · Ayrıntılı koşullar: <a href="/on-bilgilendirme">Ön bilgilendirme formu</a>, <a href="/mesafeli-satis-sozlesmesi">Mesafeli satış sözleşmesi</a>
      </p>

      <section id="cayma-formu" className="pk-cayma" aria-labelledby="cf-title">
        <h2 id="cf-title">Cayma formu</h2>
        <p className="pk-cayma-note pk-no-print">Formu ekranda doldurup yazdırabilir ya da PDF olarak kaydedip e-postayla gönderebilirsiniz. Girdiğiniz bilgiler hiçbir yere gönderilmez ve kaydedilmez.</p>
        <p><em>(Bu form, yalnızca sözleşmeden cayma hakkı kullanılmak istendiğinde doldurulup gönderilir.)</em></p>
        <p>
          <strong>Kime:</strong> {s.title}
          {s.address && <>, {s.address}</>}
          {s.email && <>, {s.email}</>}
        </p>
        <p>Bu formla aşağıdaki ürünlerin satışına ilişkin sözleşmeden cayma hakkımı kullandığımı beyan ederim.</p>
        <div className="pk-cayma-fields" role="group" aria-label="Cayma formu alanları">
          {FORM_FIELDS.map(([id, label, type]) => (
            <label key={id} htmlFor={id}>
              <span>{label}</span>
              {type === 'textarea' ? <textarea id={id} rows={2} maxLength={600} /> : <input id={id} type="text" maxLength={200} autoComplete="off" />}
            </label>
          ))}
        </div>
        <div className="pk-no-print"><PrintButton label="Formu yazdır" /></div>
      </section>
    </div>
  );
}
