// "Ürünlerinizi değerlendirin" e-postasının metni (saf işlev). İşlem e-postasıdır: kampanya, indirim, öneri ya da takip
// pikseli içermez; yalnız sipariş sayfasındaki değerlendirme bölümüne (?k= erişim anahtarıyla) bağlantı verir.
import { mailParts, orderUrl } from './customer-mail.js';

const { layout, P, LINK, contactBlock } = mailParts;

export const REVIEW_MAIL_ONCE_NOTE = 'Bu e-postayı siparişiniz için yalnız bir kez gönderiyoruz; değerlendirme yazmasanız da tekrar hatırlatma yapılmaz.';

/** ctx: { o (orders satırı), c (müşteri bilgisi), items ([{ name }]), key, base, seller } */
export function buildReviewMail({ o, c = {}, items = [], key = null, base = 'https://pesinkaca.com', seller = {} }) {
  const no = o.order_no;
  const url = orderUrl(base, o, key);
  const link = url ? (url.includes('/siparis/') ? `${url}#degerlendir` : url) : '';
  const names = items.map((i) => i.name).filter(Boolean);
  return layout(`Ürünlerinizi değerlendirin – ${no}`, [
    P(c?.name ? `Merhaba ${c.name},` : 'Merhaba,'),
    P(`${no} numaralı siparişiniz teslim edileli bir hafta oldu. Ürünlerinizi kullanmaya başladıysanız deneyiminizi paylaşabilirsiniz; değerlendirmeniz diğer alıcılara yol gösterir.`),
    names.length ? P(`Siparişinizdeki ürünler: ${names.join(', ')}`) : null,
    LINK('Ürünleri değerlendirin', link),
    key ? P('Bağlantı sipariş sayfanıza açılır ve size özeldir; başkasıyla paylaşmayın.') : null,
    P('Değerlendirmeniz onaylandıktan sonra ürün sayfasında görünen adınızla ve “Doğrulanmış alıcı” etiketiyle yayınlanır; e-posta adresiniz yayınlanmaz.'),
    P(REVIEW_MAIL_ONCE_NOTE),
    contactBlock(seller),
  ]);
}
