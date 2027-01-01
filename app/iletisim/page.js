import InfoCrumbs from '@/components/InfoCrumbs.js';
import { pageOpenGraph } from '@/lib/seo.js';
import { sellerInfo } from '@/lib/shop.js';
import { sellerLines } from '@/lib/legal.js';
import { mapsHref, telHref, waHref, waGeneralText } from '@/lib/contact.js';
import { SHIP_WITHIN } from '@/lib/policy.js';

export const metadata = {
  title: 'İletişim',
  description: 'peşin kaça? müşteri hizmetleri: WhatsApp, telefon, e-posta, adres ve çalışma saatleri; şirket ve vergi bilgileri.',
  alternates: { canonical: '/iletisim' },
  openGraph: pageOpenGraph('/iletisim'),
};
export const dynamic = 'force-dynamic';

export default function ContactPage() {
  const s = sellerInfo();
  const { rows } = sellerLines();
  const map = mapsHref(s.address);
  return (
    <div className="pk-wrap pk-mid pk-legal pk-info">
      <InfoCrumbs name="İletişim" path="/iletisim" />
      <h1>İletişim</h1>
      <p>Ürün, sipariş, ödeme, kargo ya da iade ile ilgili tüm sorularınız için bize aşağıdaki kanallardan ulaşabilirsiniz.{s.hours ? <> Çalışma saatlerimiz: <strong>{s.hours}</strong>.</> : ''}</p>

      <div className="pk-contact-btns">
        {s.mobile && <a className="pk-btn" href={waHref(s.mobile, waGeneralText)} target="_blank" rel="noopener noreferrer">WhatsApp'tan yazın</a>}
        {s.phone && <a className="pk-btn is-ghost" href={telHref(s.phone)}>Arayın: {s.phone}</a>}
        {s.email && <a className="pk-btn is-ghost" href={`mailto:${s.email}`}>E-posta gönderin</a>}
      </div>

      <h2>İletişim bilgileri</h2>
      <table className="pk-specs">
        <tbody>
          {s.mobile && <tr><th scope="row">Mobil / WhatsApp</th><td><a href={waHref(s.mobile, waGeneralText)} target="_blank" rel="noopener noreferrer">{s.mobile}</a></td></tr>}
          {s.phone && <tr><th scope="row">Telefon</th><td><a href={telHref(s.phone)}>{s.phone}</a></td></tr>}
          {s.email && <tr><th scope="row">E-posta</th><td><a href={`mailto:${s.email}`}>{s.email}</a></td></tr>}
          {s.hours && <tr><th scope="row">Çalışma saatleri</th><td>{s.hours}</td></tr>}
          {s.address && (
            <tr>
              <th scope="row">Adres</th>
              <td>{s.address}{map && <><br /><a href={map} target="_blank" rel="noopener noreferrer">Google Haritalar'da aç</a></>}</td>
            </tr>
          )}
        </tbody>
      </table>

      <h2>Şirket bilgileri</h2>
      {rows.length ? <table className="pk-specs"><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{/^https?:\/\//.test(v) ? <a href={v} target="_blank" rel="noopener noreferrer">{v}</a> : v}</td></tr>)}</tbody></table> : <p className="pk-error">Şirket bilgileri güncelleniyor.</p>}

      <h2>Sık sorulan konular</h2>
      <ul>
        <li><strong>Siparişim ne zaman kargoya verilir?</strong> Siparişler, ödemeniz hesabımıza geçtikten sonra {SHIP_WITHIN} içinde kargoya verilir. Üye iseniz siparişlerinizi <a href="/hesap">hesabınızdan</a> izleyebilirsiniz.</li>
        <li><strong>Ödeme nasıl yapılır?</strong> Ödeme yalnızca havale / EFT ile alınır; banka bilgileri sipariş oluşturulduktan sonra gösterilir. Açıklamaya sipariş numaranızı yazmayı unutmayın.</li>
        <li><strong>İade ve cayma:</strong> Koşullar ve cayma formu için <a href="/iade-ve-cayma">İade ve cayma hakkı</a> sayfasına bakın.</li>
        <li><strong>Kurumsal / toplu alım:</strong> Firmanız için teklif almak isterseniz <a href="/teklif">teklif formunu</a> doldurun.</li>
      </ul>
    </div>
  );
}
