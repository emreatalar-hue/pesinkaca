import { sellerLines } from '@/lib/legal.js';
import { PAY_DAYS } from '@/lib/shop-rules.js';

export const metadata = { title: 'Ön bilgilendirme formu' };
export const dynamic = 'force-dynamic';

export default function PreInfo() {
  const { rows, complete } = sellerLines();
  return (
    <div className="pk-wrap pk-mid pk-legal">
      <h1>Ön bilgilendirme formu</h1>
      <h2>1. Satıcı</h2>
      {complete ? <table className="pk-specs"><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table> : <p className="pk-error">Satıcı bilgileri güncelleniyor.</p>}
      <h2>2. Ürün ve fiyat</h2>
      <p>Satın alınan ürünlerin adı, adedi, birim fiyatı ve toplam tutarı sipariş özetinde ve sipariş sayfasında yer alır. Sitede gösterilen tüm fiyatlara KDV ve kargo ücreti dahildir; alıcıdan ayrıca kargo ücreti alınmaz.</p>
      <h2>3. Ödeme</h2>
      <p>Ödeme yalnızca havale / EFT ile yapılır. Sipariş oluşturulduktan sonra satıcının banka hesap bilgileri gösterilir. Ödeme açıklamasına sipariş numarası yazılmalıdır. {PAY_DAYS} gün içinde ödemesi yapılmayan siparişler satıcı tarafından iptal edilebilir.</p>
      <h2>4. Teslimat</h2>
      <p>Ürün, ödemenin satıcının hesabına geçmesinin ardından alıcının bildirdiği teslimat adresine kargo ile gönderilir. Teslimat, her hâlükârda siparişin satıcıya ulaştığı tarihten itibaren 30 günü aşamaz.</p>
      <h2>5. Cayma hakkı</h2>
      <p>Alıcı, ürünü teslim aldığı tarihten itibaren 14 gün içinde herhangi bir gerekçe göstermeden ve cezai şart ödemeden sözleşmeden cayabilir. Cayma bildirimi satıcının yukarıdaki iletişim bilgilerine yazılı olarak ya da kalıcı veri saklayıcısıyla yapılır. Cayma hakkı, sözleşmenin kurulduğu andan ürünün teslimine kadar olan sürede de kullanılabilir. Satıcı, cayma bildiriminin kendisine ulaştığı tarihten itibaren 14 gün içinde ödenen tutarı alıcının bildireceği banka hesabına iade eder. Alıcı, ürünü cayma bildiriminden itibaren 10 gün içinde geri gönderir. Ürün satıcının bildirdiği anlaşmalı kargo firmasıyla gönderilirse iade kargo ücreti satıcıya aittir. Mesafeli Sözleşmeler Yönetmeliği'nin 15. maddesinde sayılan istisnalar saklıdır.</p>
      <h2>6. Şikâyet ve itiraz</h2>
      <p>Alıcı, şikâyet ve itirazlarını satıcıya iletebilir; ayrıca yasal parasal sınırlar içinde tüketici hakem heyetine ya da tüketici mahkemesine başvurabilir.</p>
    </div>
  );
}
