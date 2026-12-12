import { sellerLines } from '@/lib/legal.js';
import { PAY_DAYS } from '@/lib/shop-rules.js';
import { thresholdText, feeText } from '@/lib/shipping.js';

export const metadata = { title: 'Mesafeli satış sözleşmesi', alternates: { canonical: '/mesafeli-satis-sozlesmesi' } };
export const dynamic = 'force-dynamic';

export default function DistanceSale() {
  const { rows, complete } = sellerLines();
  return (
    <div className="pk-wrap pk-mid pk-legal">
      <h1>Mesafeli satış sözleşmesi</h1>
      <h2>Madde 1. Taraflar</h2>
      <p><strong>Satıcı:</strong></p>
      {complete ? <table className="pk-specs"><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table> : <p className="pk-error">Satıcı bilgileri güncelleniyor.</p>}
      <p><strong>Alıcı:</strong> Sipariş formunda adı, adresi ve iletişim bilgileri yer alan kişidir.</p>
      <h2>Madde 2. Konu</h2>
      <p>Bu sözleşmenin konusu, alıcının satıcıya ait internet sitesi üzerinden elektronik ortamda siparişini verdiği ürünlerin satışı ve teslimidir. Taraflar, 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği hükümlerine tabidir.</p>
      <h2>Madde 3. Ürün, fiyat ve ödeme</h2>
      <p>Ürünlerin cinsi, adedi, satış bedeli ve toplam tutarı sipariş özetinde belirtildiği gibidir. Fiyatlara KDV dahildir. Birim fiyatı {thresholdText()} ve üzerinde olan ürünlerde kargo ücreti fiyata dahildir. Birim fiyatı {thresholdText()} altında olan her ürün için (adetten bağımsız olarak ürün başına) {feeText()} kargo ücreti alınır ve sipariş özetinde ayrıca gösterilerek toplam tutara eklenir; kupon indirimleri kargo ücretine uygulanmaz. Ödeme havale / EFT ile yapılır; {PAY_DAYS} gün içinde ödemesi yapılmayan sipariş satıcı tarafından iptal edilebilir.</p>
      <h2>Madde 4. Teslimat</h2>
      <p>Ürün, ödemenin satıcının hesabına geçmesinin ardından alıcının bildirdiği adrese kargo ile gönderilir. Kargo firması, ürünün tedarikçisine göre satıcı tarafından DHL, Yurtiçi Kargo ve Aras Kargo arasından belirlenir; alıcı kargo firması seçemez. Teslimat her hâlükârda siparişin satıcıya ulaştığı tarihten itibaren 30 günü aşamaz. Ürünün stokta bulunmaması gibi nedenlerle teslimat imkânsızlaşırsa satıcı bu durumu öğrendiği tarihten itibaren 3 gün içinde alıcıya bildirir ve ödenen tutarı en geç 14 gün içinde iade eder.</p>
      <h2>Madde 5. Cayma hakkı</h2>
      <p>Alıcı, ürünü teslim aldığı tarihten itibaren 14 gün içinde gerekçe göstermeksizin sözleşmeden cayabilir; bu hakkı sözleşmenin kurulmasından teslime kadar olan sürede de kullanabilir. Cayma bildirimini satıcının iletişim bilgilerine yazılı olarak ya da kalıcı veri saklayıcısıyla yapar ve ürünü bildirimden itibaren 14 gün içinde geri gönderir. Satıcı, bildirimin ulaştığı tarihten itibaren 14 gün içinde iade edilen ürünlerin bedelini iade eder. İade kargo ücreti alıcıdan alınmaz; iade gönderiminin yapılacağı kargo firması (DHL, Yurtiçi Kargo veya Aras Kargo) cayma bildirimine yanıt olarak satıcı tarafından bildirilir. Mesafeli Sözleşmeler Yönetmeliği'nin 15. maddesindeki istisnalar saklıdır.</p>
      <h2>Madde 6. Ayıplı ürün</h2>
      <p>Teslim edilen ürünün ayıplı olması hâlinde alıcı, 6502 sayılı Kanun'un 11. maddesindeki seçimlik haklarını kullanabilir.</p>
      <h2>Madde 7. Uyuşmazlık</h2>
      <p>Uyuşmazlıklarda, Ticaret Bakanlığınca ilan edilen parasal sınırlar içinde tüketici hakem heyetleri, bu sınırları aşan durumlarda tüketici mahkemeleri yetkilidir.</p>
      <h2>Madde 8. Yürürlük</h2>
      <p>Alıcı, siparişi onaylamadan önce ön bilgilendirme formunu ve bu sözleşmeyi okuyup elektronik ortamda onaylamıştır. Sözleşme, onay anında yürürlüğe girer.</p>
    </div>
  );
}
