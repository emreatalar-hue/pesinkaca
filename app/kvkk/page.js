import { sellerLines } from '@/lib/legal.js';

export const metadata = { title: 'KVKK aydınlatma metni' };
export const dynamic = 'force-dynamic';

export default function Kvkk() {
  const { rows, complete } = sellerLines();
  return (
    <div className="pk-wrap pk-mid pk-legal">
      <h1>Kişisel verilerin işlenmesine ilişkin aydınlatma metni</h1>
      <p>6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) uyarınca, veri sorumlusu sıfatıyla aşağıda bilgileri yer alan satıcı tarafından kişisel verileriniz aşağıda açıklanan şekilde işlenir.</p>
      <h2>Veri sorumlusu</h2>
      {complete ? <table className="pk-specs"><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table> : <p className="pk-error">Veri sorumlusu bilgileri güncelleniyor.</p>}
      <h2>İşlenen veriler ve amaç</h2>
      <p>Sipariş sırasında verdiğiniz ad soyad, telefon, e-posta, teslimat adresi, varsa fatura bilgileri ve sipariş notu; siparişinizin alınması, ödemenin eşleştirilmesi, ürünün teslimi, faturalandırma, yasal saklama yükümlülükleri ve sizinle siparişiniz hakkında iletişim amaçlarıyla işlenir. Üye olmanız hâlinde ayrıca hesap bilgileriniz hesabınızın yönetimi için işlenir.</p>
      <h2>Hukuki sebep</h2>
      <p>Verileriniz, KVKK'nın 5. maddesinin 2. fıkrasındaki sözleşmenin kurulması ve ifası, hukuki yükümlülüğün yerine getirilmesi ve meşru menfaat hukuki sebeplerine dayanılarak işlenir.</p>
      <h2>Aktarım</h2>
      <p>Verileriniz yalnızca siparişinizin teslimi için kargo firmasıyla, faturalandırma ve yasal yükümlülükler için yetkili kamu kurumlarıyla ve hizmet aldığımız barındırma sağlayıcısıyla, amaçla sınırlı olarak paylaşılır.</p>
      <h2>Saklama ve güvenlik</h2>
      <p>Sipariş bilgileriniz veritabanında şifrelenmiş olarak saklanır ve ilgili mevzuatta öngörülen süreler boyunca tutulur.</p>
      <h2>Haklarınız</h2>
      <p>KVKK'nın 11. maddesi uyarınca verilerinizin işlenip işlenmediğini öğrenme, bilgi talep etme, düzeltilmesini ya da silinmesini isteme ve itiraz etme haklarına sahipsiniz. Başvurularınızı yukarıdaki iletişim bilgileri üzerinden iletebilirsiniz.</p>
    </div>
  );
}
