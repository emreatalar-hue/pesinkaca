import InfoCrumbs from '@/components/InfoCrumbs.js';
import { pageOpenGraph } from '@/lib/seo.js';
import { pekaEnabled } from '@/lib/peka-config.js';
import { sellerInfo } from '@/lib/shop.js';
import { CONSENT_COOKIE, CONSENT_MAX_AGE } from '@/lib/consent.js';
import { CookieSettingsLink } from '@/components/CookieConsent.js';
import { analyticsConfig } from '@/lib/analytics.js';

export const metadata = {
  title: 'Çerez politikası',
  description: 'pesinkaca.com\'da kullanılan çerezler ve tarayıcı kayıtları: oturum, sepet, karşılaştırma ve çerez tercihi. Analiz ve pazarlama çerezleri yalnız onayınızla.',
  alternates: { canonical: '/cerez-politikasi' },
  openGraph: pageOpenGraph('/cerez-politikasi'),
};
export const dynamic = 'force-dynamic';

// Liste koddan çıkarılmıştır: lib/security.js (oturum çerezleri), lib/consent.js (izin çerezi),
// components/Cart.js, components/Compare.js, components/Vitrin.js (localStorage). Yeni bir çerez/kayıt eklenirse burası da güncellenir.
const COOKIES = [
  ['__Host-pk_s', 'Zorunlu', 'Müşteri oturumu: giriş yaptığınızda hesabınızın açık kalmasını sağlar. Yalnız giriş yapan ziyaretçilere yazılır; içeriği rastgele bir oturum anahtarıdır.', 'En çok 30 gün (doğrulama adımında 10 dakika) ya da çıkış yapana kadar'],
  ['__Host-pk_a', 'Zorunlu', 'Yönetici oturumu: yalnız site yöneticilerinin paneline giriş için kullanılır; müşterilere yazılmaz.', 'En çok 12 saat; 30 dakika hareketsizlikte sona erer'],
  [CONSENT_COOKIE, 'Zorunlu', 'Çerez tercihiniz (analiz ve pazarlama çerezlerine izin verip vermediğiniz) ve tercihin tarihi.', `${Math.round(CONSENT_MAX_AGE / 86400 / 30.5)} ay`],
];
// PEKA yapay zekâ asistanı (components/PekaPanel.js, components/PekaLauncher.js): yalnız PEKA=1 ile açıkken listelenir; yalnız asistanı
// kullanırsanız yazılır; izleme/reklam amacı yoktur.
const PEKA_STORAGE = [
  ['pk_peka_cid', 'Yalnız PEKA yapay zekâ asistanına mesaj yazdıysanız: konuşmanızın rastgele belirteci. Sayfa değiştirdiğinizde konuşmanın kaldığı yerden sürmesi için sunucuya gönderilir (sunucuda belirtecin kendisi değil, tek yönlü şifrelenmiş karşılığı tutulur). "Yeni konuşma" ile silinir; konuşma sunucuda saklama süresi sonunda silinir.'],
  ['pk_peka_open (oturum deposu)', 'PEKA penceresinin açık olup olmadığı; sekme kapanınca silinir.'],
];
const STORAGE = [
  ['pk_cart_v1', 'Sepetinizdeki ürünlerin kodları ve adetleri. Fiyat ve stok her seferinde sunucudan alınır.'],
  ['pk_compare_v1', 'Karşılaştırma listenize eklediğiniz ürünlerin adresleri.'],
  ['pk_chips_open', 'Ana sayfadaki kategori düğmelerinin açık ya da kapalı görünme tercihi.'],
  ['pk_remind_v1', 'Yalnız ödeme sayfasında sepet hatırlatması kutusunu işaretlediyseniz: rastgele bir belirteç ve kaydın tarihi (hatırlatma kaydınızı güncellemek ya da kutuyu kaldırınca silmek için). E-posta adresiniz burada tutulmaz.'],
];

// Google ölçüm çerezleri (yalnız GA4_ID / GOOGLE_ADS_ID tanımlıysa ve yalnız onayla yazılır; components/Analytics.js).
const GOOGLE_COOKIES = [
  ['_ga, _ga_*', 'Analiz (onaya bağlı)', 'Google Analytics 4: ziyaretleri ve sayfa görüntülemelerini ayırt etmek için rastgele bir ziyaretçi kimliği.', '2 yıla kadar'],
  ['_gcl_au, _gcl_aw', 'Pazarlama (onaya bağlı)', 'Google Ads dönüşüm ölçümü: bir reklam tıklamasından sonra sipariş verilip verilmediğini ölçmek için.', '90 güne kadar'],
];

export default function CookiePolicy() {
  const s = sellerInfo();
  const ga = analyticsConfig();
  const peka = pekaEnabled();
  const gaCookies = GOOGLE_COOKIES.filter(([, kind]) => (kind.startsWith('Analiz') ? ga?.ga4 : ga?.ads));
  return (
    <div className="pk-wrap pk-mid pk-legal pk-info">
      <InfoCrumbs name="Çerez politikası" path="/cerez-politikasi" />
      <h1>Çerez politikası</h1>
      <p>Bu politika, {s.title || 'satıcı'} tarafından işletilen pesinkaca.com'da hangi çerezlerin ve tarayıcı kayıtlarının kullanıldığını açıklar. Kişisel verilerinizin işlenmesine ilişkin ayrıntılar için <a href="/kvkk">KVKK aydınlatma metnine</a> bakabilirsiniz.</p>

      <h2>Çerez nedir?</h2>
      <p>Çerezler, ziyaret ettiğiniz sitenin tarayıcınıza kaydettiği küçük metin dosyalarıdır. Bazı bilgiler ise çerez yerine tarayıcının yerel depolama alanında (localStorage) tutulur; bu kayıtlar{peka ? ' (aşağıda belirtilen PEKA konuşma belirteci dışında)' : ''} sunucumuza gönderilmez, yalnız sizin tarayıcınızda kalır.</p>

      <h2>Şu an kullanılan çerezler</h2>
      {gaCookies.length
        ? <p>Sitenin çalışması için gerekli (zorunlu) çerezler her zaman kullanılır. Google Analytics (analiz) ve Google Ads (pazarlama) çerezleri yalnız çerez penceresinde ilgili kategoriye onay verirseniz yazılır; onay vermezseniz bu hizmetlerin kodu hiç yüklenmez ve Google&apos;a istek gönderilmez.</p>
        : <p>Sitemizde şu an yalnız sitenin çalışması için gerekli (zorunlu) çerezler kullanılır. Reklam, pazarlama ya da analiz çerezi ve üçüncü taraf çerezi kullanılmamaktadır.</p>}
      <div className="pk-table-scroll">
        <table className="pk-specs pk-cookie-table">
          <thead><tr><th scope="col">Ad</th><th scope="col">Tür</th><th scope="col">Amaç</th><th scope="col">Süre</th></tr></thead>
          <tbody>{[...COOKIES, ...gaCookies].map(([name, kind, why, ttl]) => <tr key={name}><td><code>{name}</code></td><td>{kind}</td><td>{why}</td><td>{ttl}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="pk-meta">Oturum çerezleri yalnız HTTPS üzerinden gönderilir ve sayfadaki betiklerce okunamaz (HttpOnly).</p>

      <h2>Tarayıcıda tutulan kayıtlar (localStorage)</h2>
      <div className="pk-table-scroll">
        <table className="pk-specs pk-cookie-table">
          <thead><tr><th scope="col">Ad</th><th scope="col">Amaç</th></tr></thead>
          <tbody>{[...STORAGE, ...(peka ? PEKA_STORAGE : []), ...(ga ? [['pk_ga_tx_<sipariş no>', 'Yalnız ölçüme onay verdiyseniz: siparişinizin ölçüm olayının (satın alma) bir kez gönderildiği bilgisi; aynı sipariş iki kez sayılmaz.']] : []), ...(ga?.ads ? [['_gcl_ls', 'Yalnız pazarlama çerezlerine onay verdiyseniz: Google Ads reklam tıklaması bilgisi (dönüşüm ölçümü için). Onayı geri alınca silinir.']] : [])].map(([name, why]) => <tr key={name}><td><code>{name}</code></td><td>{why}</td></tr>)}</tbody>
        </table>
      </div>
      <p>Bu kayıtlar{peka ? ' (oturum deposundaki kayıt hariç)' : ''} siz silene kadar tarayıcınızda kalır; tarayıcınızın site verilerini temizleyerek silebilirsiniz. Adınız, e-postanız gibi kişisel verileriniz bu kayıtlarda tutulmaz.</p>

      <h2>Analiz ve pazarlama çerezleri</h2>
      <p><strong>Analiz çerezleri</strong> sitenin nasıl kullanıldığını anlamak için ziyaret istatistikleri tutar (Google Analytics 4). <strong>Pazarlama çerezleri</strong> reklamlarımızın sonuçlarını ölçmek için kullanılır (Google Ads dönüşüm ölçümü: reklam tıklamasından sonra sipariş oluşup oluşmadığı). İki kategori de <strong>yalnız açık onayınızla</strong> ve birbirinden bağımsız etkinleştirilir: analiz onayı reklam ölçümü için kullanılmaz. Onay vermezseniz ilgili kod hiç yüklenmez. Bu hizmetler kullanıldığında veriler Google tarafından işlenir (Google LLC; ayrıntılar: Google gizlilik politikası).{ga ? '' : ' Bu hizmetler şu an devrede değildir; devreye alındığında kullanılan çerezler yukarıdaki tabloda listelenir.'}</p>

      <h2>Tercihlerinizi yönetme</h2>
      <p>Çerez tercihinizi dilediğiniz zaman değiştirebilir ya da verdiğiniz onayı geri alabilirsiniz: <CookieSettingsLink />. Tercihiniz 6 ay saklanır; bu sürenin sonunda yeniden sorulur. Zorunlu çerezler sitenin çalışması için gerekli olduğundan kapatılamaz; tarayıcı ayarlarınızdan tüm çerezleri engellerseniz giriş yapma gibi bazı özellikler çalışmayabilir.</p>

      <h2 id="sepet-hatirlatma">Sepet hatırlatması (izin)</h2>
      <p>Ödeme sayfasındaki “Siparişi tamamlamazsam sepetimi bana e-postayla hatırlatın (bir kez)” kutusu varsayılan olarak işaretsizdir ve çerez değildir; işaretlerseniz e-posta adresiniz ve sepetiniz tek bir hatırlatma için en çok 7 gün saklanır. İzninizi kutuyu kaldırarak ya da aynı tarayıcıda “Hatırlatmayı iptal et” bağlantısıyla dilediğiniz an geri alabilirsiniz; o tarayıcıdan verdiğiniz rızanın kaydı hemen silinir (başka cihazdan da verdiyseniz orada da kutuyu kaldırın ya da bize yazın). Hatırlatma e-postasını yanıtlayarak{s.email ? <> ya da <a href={`mailto:${s.email}`}>{s.email}</a> adresine yazarak</> : ''} da ret bildirebilirsiniz. Ayrıntılar: <a href="/kvkk#sepet-hatirlatma">KVKK aydınlatma metni</a>.</p>

      <h2>Dış bağlantılar ve ürün görselleri</h2>
      <p>WhatsApp, Google Haritalar gibi dış hizmetlere verilen bağlantılara tıkladığınızda ilgili hizmetin kendi çerez ve gizlilik politikası geçerlidir. Bazı ürün görselleri tedarikçilerin sunucularından yüklenebilir; bu sunucular görseli iletirken IP adresi gibi teknik bilgileri kendi kayıtlarında tutabilir.</p>

      <h2>İletişim</h2>
      <p>Sorularınız için {s.email ? <a href={`mailto:${s.email}`}>{s.email}</a> : 'iletişim sayfamızdaki kanallar'} üzerinden bize ulaşabilirsiniz. Diğer iletişim bilgileri: <a href="/iletisim">İletişim</a>.</p>
    </div>
  );
}
