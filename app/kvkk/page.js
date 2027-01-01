import InfoCrumbs from '@/components/InfoCrumbs.js';
import { pageOpenGraph } from '@/lib/seo.js';
import { sellerLines } from '@/lib/legal.js';
import { sellerInfo } from '@/lib/shop.js';
import { CARRIERS } from '@/lib/shipping.js';
import { retentionDays, pekaEnabled } from '@/lib/peka-config.js';
import { PRIVACY_RULE } from '@/lib/peka-text.js';

export const metadata = {
  title: 'KVKK aydınlatma metni',
  description: 'Kişisel verilerinizin hangi amaçlarla ve hangi hukuki sebeplerle işlendiği, kimlere aktarıldığı, çerezler ve KVKK 11. madde kapsamındaki haklarınız.',
  alternates: { canonical: '/kvkk' },
  openGraph: pageOpenGraph('/kvkk'),
};
export const dynamic = 'force-dynamic';

export default function Kvkk() {
  const { rows, complete } = sellerLines();
  const s = sellerInfo();
  // PEKA yapay zekâ asistanı yalnız PEKA=1 ile açıktır; kapalıyken metinde PEKA'ya ilişkin hiçbir bölüm ve ibare gösterilmez.
  const peka = pekaEnabled();
  const pekaDays = retentionDays();
  const carriers = CARRIERS.map((c) => (c.id === 'lojistik' ? 'lojistik firmaları' : c.name)).join(', ');
  return (
    <div className="pk-wrap pk-mid pk-legal">
      <InfoCrumbs name="KVKK aydınlatma metni" path="/kvkk" />
      <h1>Kişisel verilerin işlenmesine ilişkin aydınlatma metni</h1>
      <p>6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) uyarınca, veri sorumlusu sıfatıyla aşağıda bilgileri yer alan şirket tarafından, pesinkaca.com üzerinden elde edilen kişisel verileriniz bu metinde açıklanan şekilde işlenir.</p>

      <h2>1. Veri sorumlusu</h2>
      {complete ? <table className="pk-specs"><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{/^https?:\/\//.test(v) ? <a href={v} target="_blank" rel="noopener noreferrer">{v}</a> : v}</td></tr>)}</tbody></table> : <p className="pk-error">Veri sorumlusu bilgileri güncelleniyor.</p>}

      <h2>2. İşlenen kişisel veriler</h2>
      <ul>
        <li><strong>Kimlik ve iletişim:</strong> ad soyad, telefon, e-posta, teslimat adresi; kurumsal fatura istediğinizde fatura unvanı, vergi dairesi ve vergi numarası (şahıs işletmelerinde vergi numarası alanına yazılan T.C. kimlik numarası). Bireysel faturada T.C. kimlik numarası istenmez.</li>
        <li><strong>Müşteri işlem:</strong> sipariş içeriği, tutarı, sipariş notu, ödeme eşleştirme bilgisi, sipariş ve kargo durumu; üyelik hâlinde hesap bilgileri.</li>
        <li><strong>İşlem güvenliği:</strong> IP adresi, tarayıcı bilgisi, oturum kayıtları ve giriş denemeleri; yönetici hesaplarında iki adımlı doğrulama kayıtları.</li>
        <li><strong>Talep ve form verileri:</strong> ürün sorusu, stok / fiyat bildirimi, ürün fiyat teklifi ve kurumsal teklif formlarında verdiğiniz bilgiler; teslim aldığınız ürünler için yazdığınız değerlendirmeler (puan, başlık, yorum ve görünen ad).</li>
        {peka && <li><strong>Yapay zekâ asistanı (PEKA) yazışmaları:</strong> sohbet penceresine yazdığınız mesajlar (yazmamanızı rica ettiğimiz kişisel bilgiler yapay zekâya gönderilmeden gizlenir; asıl mesaj Türkiye'deki sunucularımızda şifreli saklanır), asistanın yanıtları, yazışmanın tarihi ve başladığı sayfa; destek formunu doldurursanız ad soyad, telefon ve/veya e-posta ile kısa notunuz (ayrıntılar <a href="#peka">11. bölümde</a>).</li>}
        <li><strong>Çerez ve tarayıcı kayıtları:</strong> oturum ve çerez tercihi çerezleri; tarayıcınızda tutulan sepet ve karşılaştırma listesi. Ayrıntılar <a href="/cerez-politikasi">çerez politikasında</a> yer alır.</li>
      </ul>

      <h2>3. İşleme amaçları</h2>
      <p>Sipariş sırasında verdiğiniz bilgiler; siparişinizin alınması, ödemenin eşleştirilmesi, ürünün teslimi, faturalandırma, yasal saklama yükümlülükleri ve sizinle siparişiniz hakkında iletişim amaçlarıyla işlenir. Üye olmanız hâlinde hesap bilgileriniz hesabınızın yönetimi için; işlem güvenliği verileri sitenin ve hesabınızın güvenliğinin sağlanması, kötüye kullanımın önlenmesi için işlenir. İade, cayma ve şikâyet başvurularınız mevzuattan doğan yükümlülüklerin yerine getirilmesi için işlenir.</p>
      <p>Ürün sorusu sorduğunuzda yazdığınız soru ve isteğe bağlı görünen adınız, cevaplanıp onaylandıktan sonra ürün sayfasında yayınlanır; e-posta adresiniz yayınlanmaz, yalnızca cevabı size bildirmek için şifreli tutulur ve bildirim gönderilince silinir. Stok ya da fiyat bildirimi için verdiğiniz e-posta adresi yalnızca bu bildirimi bir kez göndermek için şifreli tutulur; bildirim gönderilince silinir, kayıt en geç 180 gün sonra kendiliğinden silinir ve e-postadaki bağlantıyla dilediğiniz an silebilirsiniz. Kurumsal teklif formunda verdiğiniz firma adı, yetkili adı, telefon, e-posta ve not, teklif hazırlanması ve sizinle iletişime geçilmesi için şifreli olarak işlenir. Fiyatı sayfada gösterilmeyen ürünlerde "Fiyat teklifi al" formuna yazdığınız ad, telefon, e-posta ve mesaj da yalnız size fiyat teklifi iletmek ve sizinle iletişime geçmek için şifreli olarak işlenir; bu formda aydınlatma metnini okuyup onayladığınızı onay kutusuyla belirtirsiniz ve onay zamanı talebinizle birlikte saklanır.</p>
      {peka && <p>Yapay zekâ asistanına ilişkin amaçlar <a href="#peka">11. bölümde</a> yer alır.</p>}
      <p>Teslim edilen siparişinizdeki bir ürünü değerlendirdiğinizde verdiğiniz puan, isteğe bağlı başlık, yorum metni ve görünen adınız (varsayılan olarak adınız ve soyadınızın baş harfi; dilerseniz değiştirebilirsiniz), onaylandıktan sonra ürün sayfasında “Doğrulanmış alıcı” etiketiyle herkese açık olarak yayınlanır ve arama motorlarınca görüntülenebilir. E-posta adresiniz, telefonunuz, adresiniz ve sipariş bilgileriniz yayınlanmaz. Değerlendirmeniz, siparişinizle eşleştirilerek yalnız ürünü gerçekten satın alıp teslim aldığınızın doğrulanması için siparişinize bağlı tutulur. Yayınlanan değerlendirmenizin kaldırılmasını dilediğiniz an aşağıdaki başvuru yollarıyla isteyebilirsiniz. Siparişiniz teslim edildiğinde sipariş e-posta adresinize bir kez gönderilen teşekkür e-postasında ürünlerinizi değerlendirmeniz rica edilir; bu e-posta ticari elektronik ileti değildir ve değerlendirme için ayrıca e-posta gönderilmez.</p>

      <h2>4. Çerezler ve analiz</h2>
      <p>Sitede şu an yalnız sitenin çalışması için zorunlu çerezler (oturum ve çerez tercihi) kullanılır; bu çerezler, hizmetin sunulması için zorunlu olduğundan izninize bağlı değildir. İleride ziyaret istatistikleri için analiz çerezleri kullanılabilir; bu çerezler <strong>yalnız çerez bandından vereceğiniz açık rızaya dayanılarak</strong> etkinleştirilir, rıza vermezseniz analiz kodu yüklenmez. Rızanızı alt bilgideki “Çerez tercihleri” bağlantısından dilediğiniz an geri alabilirsiniz. Analiz hizmeti devreye alındığında, verilerin yurt dışına aktarılması söz konusu olursa bu metin ve çerez politikası KVKK'nın 9. maddesine uygun olarak güncellenir.</p>

      <h2>5. Toplama yöntemi ve hukuki sebepler</h2>
      <p>Kişisel verileriniz, sitedeki sipariş, üyelik ve iletişim formları ile çerezler aracılığıyla elektronik ortamda, kısmen otomatik yollarla toplanır. Verileriniz KVKK'nın 5. maddesinin 2. fıkrası uyarınca:</p>
      <ul>
        <li>bir sözleşmenin kurulması veya ifasıyla doğrudan ilgili olması (sipariş, teslimat, üyelik; ürün sorusu, stok / fiyat bildirimi, ürün fiyat teklifi ve kurumsal teklif formlarında talebinizin yanıtlanması; m. 5/2-c),</li>
        {peka && <li>yapay zekâ asistanı yazışmalarında ve destek taleplerinde: sorunuzun yanıtlanması ve talebinizin sonuçlandırılması için sözleşmenin kurulmasıyla doğrudan ilgili olması (m. 5/2-c); yanıt kalitesinin denetlenmesi ve kötüye kullanımın önlenmesi için meşru menfaat (m. 5/2-f),</li>}
        <li>ilgili kişinin kendisi tarafından alenileştirilmiş olması (yayınlanmasını isteyerek gönderdiğiniz ürün değerlendirmesi ve görünen adınız; m. 5/2-d),</li>
        <li>veri sorumlusunun hukuki yükümlülüğünü yerine getirebilmesi (faturalandırma, vergi ve tüketici mevzuatı kapsamındaki saklama; m. 5/2-ç),</li>
        <li>temel hak ve özgürlüklerinize zarar vermemek kaydıyla veri sorumlusunun meşru menfaati (işlem güvenliği, kötüye kullanımın önlenmesi; m. 5/2-f)</li>
      </ul>
      <p>hukuki sebeplerine; analiz çerezlerinde ise açık rızanıza (m. 5/1) dayanılarak işlenir.</p>

      <h2>6. Aktarım</h2>
      <p>Verileriniz yalnızca amaçla sınırlı ve ölçülü olarak şu alıcılarla paylaşılır: siparişinizin teslimi için kargo firmaları ({carriers}); faturalandırma ve muhasebe kayıtları için muhasebe ve e-fatura hizmet sağlayıcısı (Bizimhesap); hizmet aldığımız barındırma ve e-posta gönderim hizmeti sağlayıcıları;{peka ? <> yapay zekâ asistanının yanıt üretmesi için, kişisel bilgiler gizlendikten sonra yalnız yazışma metni, hizmet sağlayıcımız Anthropic PBC'ye (ABD; metindeki kişisel bilgilerin iletilmemesi için otomatik gizleme uygulanır, ayrıntılar <a href="#peka">11. bölümde</a>);</> : null} talep hâlinde ve mevzuat gereği yetkili kamu kurum ve kuruluşları ile yargı mercileri. Verileriniz pazarlama amacıyla üçüncü kişilerle paylaşılmaz.</p>

      <h2>7. Saklama ve güvenlik</h2>
      <p>Sipariş, iletişim ve form bilgileriniz (yayınlanan değerlendirmeler — puan, başlık, yorum metni ve görünen ad — hariç; bunlar herkese açık yayınlandığından şifrelenmez) veritabanında şifrelenmiş olarak saklanır ve ilgili mevzuatta öngörülen süreler boyunca tutulur; süre sonunda silinir, yok edilir ya da anonim hâle getirilir. Bağlantılar HTTPS ile şifrelenir.</p>

      <h2>8. Haklarınız (KVKK m. 11)</h2>
      <p>Veri sorumlusuna başvurarak:</p>
      <ul>
        <li>kişisel verilerinizin işlenip işlenmediğini öğrenme,</li>
        <li>işlenmişse buna ilişkin bilgi talep etme,</li>
        <li>işlenme amacını ve bunların amacına uygun kullanılıp kullanılmadığını öğrenme,</li>
        <li>yurt içinde veya yurt dışında aktarıldığı üçüncü kişileri bilme,</li>
        <li>eksik veya yanlış işlenmişse düzeltilmesini isteme,</li>
        <li>KVKK'nın 7. maddesindeki şartlar çerçevesinde silinmesini veya yok edilmesini isteme,</li>
        <li>düzeltme, silme ve yok etme işlemlerinin verilerin aktarıldığı üçüncü kişilere bildirilmesini isteme,</li>
        <li>işlenen verilerin münhasıran otomatik sistemler vasıtasıyla analiz edilmesi suretiyle aleyhinize bir sonucun ortaya çıkmasına itiraz etme,</li>
        <li>kanuna aykırı olarak işlenmesi sebebiyle zarara uğramanız hâlinde zararın giderilmesini talep etme</li>
      </ul>
      <p>haklarına sahipsiniz.</p>

      <h2>9. Başvuru yolu</h2>
      <p>Haklarınıza ilişkin taleplerinizi, Veri Sorumlusuna Başvuru Usul ve Esasları Hakkında Tebliğ'e uygun olarak; kimliğinizi tespit edici bilgilerle birlikte yazılı olarak{s.address ? <> {s.address} adresine</> : ''} iletebilir ya da sistemimizde kayıtlı e-posta adresinizden{s.email ? <> <a href={`mailto:${s.email}?subject=${encodeURIComponent('KVKK başvurusu')}`}>{s.email}</a> adresine</> : ''} gönderebilirsiniz. Başvurunuz, niteliğine göre en kısa sürede ve en geç 30 gün içinde ücretsiz olarak sonuçlandırılır; işlemin ayrıca bir maliyet gerektirmesi hâlinde Kişisel Verileri Koruma Kurulunca belirlenen tarifedeki ücret alınabilir. Başvurunuzun reddedilmesi, verilen cevabı yetersiz bulmanız veya süresinde cevap verilmemesi hâlinde Kişisel Verileri Koruma Kurulu'na şikâyette bulunabilirsiniz.</p>

      <h2 id="sepet-hatirlatma">10. Sepet hatırlatması (açık rıza) ve sepet paylaşımı</h2>
      <p><strong>Amaç:</strong> Ödeme sayfasındaki “Siparişi tamamlamazsam sepetimi bana e-postayla hatırlatın (bir kez)” kutusunu işaretlerseniz, siparişi tamamlamamanız hâlinde sepetinizi size bir kez e-postayla hatırlatmak. Kutu varsayılan olarak işaretsizdir; işaretlemezseniz e-posta adresiniz ve sepetiniz bu amaçla sunucumuza gönderilmez. Sepet hatırlatması bir ticari elektronik iletidir ve yalnız onayınızla, tek bir kez gönderilir.</p>
      <p><strong>İşlenen veriler:</strong> e-posta adresiniz (şifreli; arama için tek yönlü anahtarlı özeti), sepetinizdeki ürün kodları ve adetleri, rızanızın zamanı ve onayladığınız metnin sürümü. Ad, telefon ya da adres bu amaçla kaydedilmez.</p>
      <p><strong>Hukuki sebep:</strong> açık rızanız (KVKK m. 5/1) ve ticari elektronik ileti için 6563 sayılı Elektronik Ticaretin Düzenlenmesi Hakkında Kanun m. 6 kapsamında verdiğiniz onay.</p>
      <p><strong>Saklama süresi:</strong> hatırlatma gönderilmezse en çok 7 gün; gönderilirse aşağıdaki sınırlı alanlar gönderimden 7 gün sonra silinir. Siparişi tamamlarsanız kayıt hemen silinir. Hatırlatma, kutuyu işaretlemenizden yaklaşık 3 saat sonra gönderilir; gönderildiği anda e-posta adresiniz ve sepetiniz kayıttan silinir. Gönderimden sonra kayıtta yalnız e-posta adresinizin tek yönlü anahtarlı özeti (kör indeks; adresinizi geri vermez, aynı adrese 7 gün içinde ikinci hatırlatma gönderilmemesi için), tarayıcınızın rastgele belirtecinin özeti, rızanızın tarihi, onayladığınız metnin sürümü ve özeti ile kayıt ve gönderim tarihleri kalır; bunlar da gönderimden 7 gün sonra silinir.</p>
      <p><strong>Rızanın geri alınması ve ret:</strong> Ödeme sayfasındaki kutuyu kaldırarak (ya da aynı tarayıcıda “Hatırlatmayı iptal et” bağlantısıyla) rızanızı dilediğiniz an geri alabilirsiniz; o tarayıcıdan verdiğiniz rızanın kaydı hemen silinir. Rızayı birden fazla cihazdan verdiyseniz her birinde kutuyu kaldırabilir ya da bize yazarak tüm kayıtların silinmesini isteyebilirsiniz. Hatırlatma e-postasını yanıtlayarak{s.email ? <> ya da <a href={`mailto:${s.email}`}>{s.email}</a> adresine yazarak</> : ''} ticari elektronik ileti almayı ücretsiz olarak reddedebilir, kaydın silinmesini isteyebilirsiniz. Hatırlatma tek seferlik olduğundan e-postada ayrıca iptal bağlantısı bulunmaz.</p>
      <p><strong>Aktarım:</strong> hatırlatma e-postası, hizmet aldığımız e-posta gönderim sağlayıcısı üzerinden iletilir; veriler başka kimseyle paylaşılmaz.</p>
      <p><strong>Sepet paylaşımı:</strong> Sepet sayfasındaki “Sepeti paylaş” ile oluşturulan bağlantı yalnız ürün kodlarını ve adetlerini içerir; adınız, e-postanız ya da başka bir kişisel veriniz bağlantıya ve sunucudaki paylaşım kaydına yazılmaz. Paylaşım kaydı 30 gün sonra silinir. Bağlantıyı WhatsApp ya da e-postayla paylaştığınızda bu hizmetler kendi cihazınız ve hesabınız üzerinden çalışır; sunucumuz e-posta göndermez.</p>

      {peka && (
        <>
          <h2 id="peka">11. Yapay zekâ alışveriş asistanı (PEKA) — anonim kullanım</h2>
          <p><strong>Ne olduğu:</strong> Sitenin sağ alt köşesindeki PEKA, bir <strong>yapay zekâ asistanıdır</strong>; gerçek bir kişi değildir. Ürünler, fiyat, stok, kargo, ödeme ve iade kuralları hakkındaki sorularınızı yanıtlar. Yanıtlar otomatik üretilir ve hatalı olabilir; fiyat ve stok bilgisinin esası ürün sayfasıdır. Asistan hakkınızda hukuki ya da benzeri önemli bir karar vermez ve sipariş, hesap ya da ödeme bilgilerinize erişmez. Pencerede “Temsilciyle görüş” ile dilediğiniz an temsilcimizin WhatsApp ve telefon bilgilerine ulaşabilirsiniz.</p>
          <p><strong>Kişisel bilgi yazmayın:</strong> {PRIVACY_RULE} Asistan sizden sohbette kişisel bilgi istemez.</p>
          <p><strong>Yapay zekâya ne gönderilir:</strong> Yanıt üretilmesi için yalnız yazışma metni, içindeki kişisel bilgi biçimindeki kısımlar (ad soyad, telefon, e-posta, adres, T.C. kimlik no, IBAN, kart no, plaka, doğum tarihi) otomatik olarak gizlendikten sonra hizmet sağlayıcımız Anthropic PBC'nin (ABD) yapay zekâ hizmetine iletilir. Bu isteklerde IP adresiniz, tarayıcı bilginiz, görüşme numaranız ya da sizi tanımlayan başka bir bilgi bulunmaz. Ürün sorularında asistan, üreticinin sitesi gibi herkese açık web sayfalarında yalnız ürün ve teknik terimlerle arama yapabilir. Sipariş numaranızı yazabilirsiniz: sipariş numarası yapay zekâya yalnız sorunuzun parçası olan bir başvuru metni olarak, adınız, iletişim bilgileriniz ya da sipariş içeriği gibi başka bir bilginizle eşleştirilmeden iletilir; asistan sipariş bilgilerinize erişmez ve sipariş durumunu göremez (sipariş takibi için <a href="/siparis-takip">sipariş takibi sayfasını</a> kullanabilirsiniz). Bu tasarımla, asistan kullanımında kişisel verilerinizin yapay zekâ hizmet sağlayıcısına ve yurt dışına aktarılmaması amaçlanmış ve bunun için gerekli teknik ve idari tedbirler alınmıştır. Otomatik gizleme sisteminin her durumu yakalayamayabileceğini dikkate alarak lütfen kişisel bilgi yazmayın; gizleme yapıldığında mesajınızın altında bildirim gösterilir.</p>
          <p><strong>Bizde işlenen veriler:</strong> pencereye yazdığınız mesajın asıl hâli ve asistanın yanıtları, yazışmanın tarihi, başladığı sayfa ve rastgele bir görüşme numarası; sorularınızın yanıtlanması, kalite denetimi ve kötüye kullanımın önlenmesi amacıyla, Türkiye'deki sunucularımızda şifrelenmiş olarak saklanır. Destek formunu doldurursanız ad soyad, telefon ve/veya e-posta ile kısa notunuz ve onay kutusunu işaretlediğiniz tarih ve saat kaydedilir; destek formu bilgileri yalnız sunucularımızda kalır, yapay zekâya hiçbir zaman gönderilmez ve yalnız ekibimiz görür. IP adresiniz yazışmayla birlikte saklanmaz; yalnız kötüye kullanımı önlemek amacıyla mesaj sayısını sınırlamak için en çok iki gün tutulur ve ardından silinir.</p>
          <p><strong>Amaç ve hukuki sebep:</strong> sorunuzun yanıtlanması ve sizin isteğinizle destek talebinizin sonuçlandırılması için sözleşmenin kurulmasıyla doğrudan ilgili olması (m. 5/2-c); yanıt kalitesinin denetlenmesi ve kötüye kullanımın önlenmesi için temel hak ve özgürlüklerinize zarar vermemek kaydıyla meşru menfaatimiz (m. 5/2-f).</p>
          <p><strong>Saklama süresi:</strong> yazışmalar son mesajdan itibaren {pekaDays} gün saklanır ve süre sonunda kendiliğinden silinir. Destek talepleri sonuçlanana kadar ve sonuçlandıktan sonra {pekaDays} gün daha saklanır, ardından silinir. Tarayıcınızda yalnız konuşmanızın rastgele belirteci tutulur (<a href="/cerez-politikasi">çerez politikası</a>); “Yeni konuşma” düğmesi bu belirteci siler. Yazışmanızın daha önce silinmesini yukarıdaki başvuru yollarıyla, görüşme numaranızı belirterek isteyebilirsiniz.</p>
        </>
      )}
    </div>
  );
}
