// Ön bilgilendirme formu ve mesafeli satış sözleşmesi metinlerinin TEK kaynağı.
// - Genel sayfalar (/on-bilgilendirme, /mesafeli-satis-sozlesmesi) bu metni sipariş bilgisi olmadan gösterir.
// - Ödeme adımında aynı metin o siparişin alıcı, ürün, kargo ve toplam bilgileriyle doldurulup müşteriye gösterilir;
//   müşterinin onayladığı doldurulmuş metin siparişle birlikte saklanır (orders.pre_info_html / contract_html) ve
//   sipariş onay e-postasına eklenir.
// Saf modül: veritabanına, React'e ve Node'a özgü API'lere dokunmaz. Çıktı HTML'dir; tüm değişken değerler kaçışlanır.
// Metin belirlenimcidir (tarih/saat içermez): aynı girdi her zaman aynı metni üretir; sipariş anında yeniden üretilip
// müşterinin gördüğü metinle (özet değeriyle) karşılaştırılır. Metin değiştirilirse eski siparişlerin saklı metni değişmez.
import { thresholdText, feeText, lineShipLabel, autoRuleSentence, AUTO_SHIP_LABEL, handlingText } from './shipping.js';
import { shownCode } from './quote-only.js';
import { WITHDRAWAL_EXCEPTIONS } from './policy.js';

export const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const tl = (n) => Number(n).toLocaleString('tr-TR', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' TL';
const table = (rows) =>
  `<table class="pk-specs" cellpadding="6"><tbody>${rows.map(([k, v]) => `<tr><th scope="row" align="left">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`;

/** Satıcı satırları (lib/legal.js sellerLines ile aynı). seller: sellerInfo() çıktısı. */
export function sellerRows(s = {}) {
  const rows = [
    ['Unvan', s.title],
    ['Adres', s.address],
    ['Telefon', s.phone],
    ['Mobil / WhatsApp', s.mobile],
    ['E-posta', s.email],
    ['Vergi dairesi / no', [s.taxOffice, s.taxNo].filter(Boolean).join(' / ')],
    ['Ticaret sicil no', s.tradeRegistry],
    ['MERSİS no', s.mersis],
    ['KEP adresi', s.kep],
    ['Meslek odası', s.chamber],
    // Davranış kuralları bağlantısı yalnız oda adı da yazılmışsa gösterilir.
    ['Meslek davranış kuralları', s.chamber ? s.chamberUrl : ''],
  ].filter(([, v]) => v);
  return { rows, complete: Boolean(s.title && s.address && s.phone && s.email) };
}

const sellerBlock = (seller) => {
  const { rows, complete } = sellerRows(seller);
  return complete ? table(rows) : '<p class="pk-error">Satıcı bilgileri güncelleniyor.</p>';
};

function buyerRows(c = {}) {
  return [
    ['Ad soyad', c.name],
    ['Adres', [c.address, [c.district, c.city].filter(Boolean).join(' / ')].filter(Boolean).join(', ')],
    ['Telefon', c.phone],
    ['E-posta', c.email],
    ['Fatura', c.invoice === 'kurumsal' ? `Kurumsal · ${c.company || ''} · ${c.taxOffice || ''} VD · ${c.taxNo || ''}` : 'Bireysel (teslimat adresine)'],
  ].map(([k, v]) => [k, v || '(henüz yazılmadı)']);
}

/**
 * Siparişin ürün ve tutar tablosu. order.lines: [{ name, sku, price, qty, shippingFee, auto? }]; order.shippingAuto: otomotiv
 * parçalarının sepete bir kez eklenen kargo ücreti (order.shipping'in içindedir). Otomotiv ücreti yoksa tablo eskisiyle aynıdır.
 */
function itemsTable(order) {
  const autoFee = Number(order.shippingAuto) > 0 ? Number(order.shippingAuto) : 0;
  const lineFees = Math.round((Number(order.shipping) - autoFee) * 100) / 100;
  const shipRows = !(Number(order.shipping) > 0)
    ? [['Kargo', 'Ücretsiz']]
    : autoFee
      ? [...(lineFees > 0 ? [[lineShipLabel(), tl(lineFees)]] : []), [AUTO_SHIP_LABEL, tl(autoFee)]]
      : [[lineShipLabel(), tl(order.shipping)]];
  const head = '<tr><th align="left">Ürün</th><th align="right">Adet</th><th align="right">Birim fiyat (KDV dahil)</th><th align="right">Tutar</th></tr>';
  const body = order.lines
    .map(
      (l) =>
        `<tr><td>${esc(l.name)}${l.sku ? ` <small>(Kod: ${esc(shownCode(l))})</small>` : ''}${Number(l.shippingFee) > 0 ? ` <small>(+${esc(tl(l.shippingFee))} kargo)</small>` : ''}${autoFee && l.auto ? ' <small>(otomotiv parçası, sepete tek kargo)</small>' : ''}</td><td align="right">${esc(l.qty)}</td><td align="right">${esc(tl(l.price))}</td><td align="right">${esc(tl(Math.round(Number(l.price) * 100) * Number(l.qty) / 100))}</td></tr>`
    )
    .join('');
  const sum = [
    ['Ara toplam (ürünler, KDV dahil)', tl(order.subtotal)],
    ...(Number(order.discount) > 0 ? [[`Kupon indirimi${order.coupon ? ` (${order.coupon})` : ''}`, `-${tl(order.discount)}`]] : []),
    ...shipRows,
    ['Toplam (KDV ve kargo dahil)', tl(order.total)],
  ]
    .map(([k, v], i, a) => `<tr><td colspan="3" align="right">${i === a.length - 1 ? `<strong>${esc(k)}</strong>` : esc(k)}</td><td align="right">${i === a.length - 1 ? `<strong>${esc(v)}</strong>` : esc(v)}</td></tr>`)
    .join('');
  return `<table class="pk-specs pk-doc-items" cellpadding="6"><thead>${head}</thead><tbody>${body}${sum}</tbody></table>`;
}

const priceRule = () =>
  `Sitede gösterilen tüm fiyatlara KDV dahildir. Birim fiyatı ${esc(thresholdText())} ve üzerinde olan ürünlerde kargo ücreti fiyata dahildir; alıcıdan ayrıca kargo ücreti alınmaz. Birim fiyatı ${esc(thresholdText())} altında olan her ürün için (otomotiv yedek parçaları hariç; aynı üründen alınan adet sayısından bağımsız olarak) ${esc(feeText())} kargo ücreti alınır; bu ücret sepette, sipariş özetinde ve sipariş sayfasında ayrı satır olarak gösterilir ve ödenecek toplam tutara eklenir. ${esc(autoRuleSentence())} Kupon indirimleri kargo ücretine uygulanmaz.`;
const deliveryRule = 'Kargo firması, ürünün tedarikçisine göre satıcı tarafından DHL, Yurtiçi Kargo, Aras Kargo ve lojistik firmaları arasından belirlenir; alıcı kargo firması seçemez.';
// Kargoya veriliş süresi (lib/shipping.js handlingText; sitede ve e-postalarda verilen söz) ve yasal üst sınır.
const shipWithinRule = () =>
  `Ürün, ödemenin satıcının hesabına geçmesinin (ödeme onayının) ardından ${esc(handlingText())} içinde kargoya verilir ve alıcının bildirdiği teslimat adresine gönderilir.`;
// Cayma halinde geri ödeme (Emre'nin kararı, 2026-12-16; Yönetmelik m. 12): teslim masrafları (ödenen kargo ücreti) dahil tüm ödemeler.
const refundRule = 'Satıcı, cayma bildiriminin kendisine ulaştığı tarihten itibaren 14 gün içinde, ürünün alıcıya teslim masrafları (ödenen kargo ücreti) dahil olmak üzere tahsil ettiği tüm ödemeleri alıcının bildireceği banka hesabına iade eder. Cayma hakkı siparişteki ürünlerin yalnız bir kısmı için kullanılırsa, iade edilen ürünlerin bedeli ile bu ürünlere düşen kargo ücreti iade edilir.';
// İade gönderimi: kargo ücreti alıcıdan alınmaz, firma satıcı tarafından bildirilir.
const returnCarrierRule = 'İade kargo ücreti alıcıdan alınmaz; iade gönderiminin yapılacağı kargo firması (DHL, Yurtiçi Kargo veya Aras Kargo) cayma bildirimine yanıt olarak satıcı tarafından bildirilir.';
// Birden çok parça hâlinde teslim (Yönetmelik m. 9/2).
const partialDeliveryRule = 'Tek siparişteki ürünler ayrı ayrı teslim edilirse cayma süresi son ürünün, birden fazla parçadan oluşan üründe ise son parçanın teslim alındığı tarihten itibaren başlar.';
const exceptionsList = () =>
  `<p>Mesafeli Sözleşmeler Yönetmeliği'nin 15. maddesinde sayılan istisnalar saklıdır. Sitedeki ürünler açısından öne çıkanlar şunlardır:</p><ul>${WITHDRAWAL_EXCEPTIONS.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
// Uyuşmazlık (Yönetmelik m. 5/1-k; 6502 sayılı Kanun m. 68 ve 73/A).
const disputeRule =
  "Uyuşmazlık hâlinde alıcı, Ticaret Bakanlığınca her yıl ilan edilen parasal sınırlar içinde yerleşim yerinin bulunduğu ya da tüketici işlemini yaptığı yerdeki il veya ilçe tüketici hakem heyetine başvurabilir. Bu sınırları aşan uyuşmazlıklarda, 6502 sayılı Kanun'un 73/A maddesi uyarınca dava açılmadan önce arabulucuya başvurulması şartıyla tüketici mahkemesinde dava açılabilir.";
const addressOf = (c = {}) => [c.address, [c.district, c.city].filter(Boolean).join(' / ')].filter(Boolean).join(', ') || '(henüz yazılmadı)';

/**
 * Ön bilgilendirme formu (h2'den başlayan gövde; sayfa başlığı çağırana aittir).
 * @param {{ seller: object, payDays: number, order?: { customer, lines, subtotal, discount, coupon, shipping, total } | null }} a
 */
export function preInfoHtml({ seller, payDays, order = null }) {
  const p = [];
  p.push('<h2>1. Satıcı</h2>', sellerBlock(seller));
  p.push('<h2>2. Alıcı</h2>', order ? table(buyerRows(order.customer)) : '<p>Sipariş formunda adı, adresi ve iletişim bilgileri yer alan kişidir.</p>');
  p.push('<h2>3. Ürün ve fiyat</h2>');
  if (order) p.push('<p>Satın alınan ürünler, adetleri, KDV dahil birim fiyatları, kargo ücreti ve ödenecek toplam tutar:</p>', itemsTable(order), `<p>${priceRule()}</p>`);
  else p.push(`<p>Satın alınan ürünlerin adı, adedi, birim fiyatı ve toplam tutarı sipariş özetinde ve sipariş sayfasında yer alır. ${priceRule()}</p>`);
  p.push(
    '<h2>4. Ödeme</h2>',
    `<p>${order ? `<strong>Ödeme şekli: Havale / EFT.</strong> Ödenecek toplam tutar: <strong>${esc(tl(order.total))}</strong>. ` : ''}Ödeme yalnızca havale / EFT ile yapılır. Sipariş oluşturulduktan sonra satıcının banka hesap bilgileri gösterilir. Ödeme açıklamasına sipariş numarası yazılmalıdır. ${esc(payDays)} gün içinde ödemesi yapılmayan siparişler satıcı tarafından iptal edilebilir.</p>`
  );
  p.push(
    '<h2>5. Teslimat</h2>',
    `<p>${order ? `<strong>Teslim şekli: kargo ile adrese teslim.</strong> Teslimat adresi: ${esc(addressOf(order.customer))}. ` : ''}${shipWithinRule()} ${deliveryRule} Teslimat, her hâlükârda siparişin satıcıya ulaştığı tarihten itibaren 30 günü aşamaz.</p>`
  );
  p.push(
    '<h2>6. Cayma hakkı</h2>',
    `<p>Alıcı, ürünü teslim aldığı tarihten itibaren 14 gün içinde herhangi bir gerekçe göstermeden ve cezai şart ödemeden sözleşmeden cayabilir. ${partialDeliveryRule} Cayma bildirimi satıcının yukarıdaki iletişim bilgilerine yazılı olarak ya da kalıcı veri saklayıcısıyla yapılır. Cayma hakkı, sözleşmenin kurulduğu andan ürünün teslimine kadar olan sürede de kullanılabilir. ${refundRule} Alıcı, ürünü cayma bildiriminden itibaren 14 gün içinde geri gönderir. ${returnCarrierRule}</p>`,
    exceptionsList()
  );
  p.push('<h2>7. Şikâyet ve itiraz</h2>', `<p>Alıcı, şikâyet ve itirazlarını satıcının yukarıdaki iletişim bilgilerine iletebilir. ${disputeRule}</p>`);
  return p.join('\n');
}

/** Mesafeli satış sözleşmesi (h2'den başlayan gövde). Parametreler preInfoHtml ile aynı. */
export function contractHtml({ seller, payDays, order = null }) {
  const p = [];
  p.push('<h2>Madde 1. Taraflar</h2>', '<p><strong>Satıcı:</strong></p>', sellerBlock(seller));
  p.push('<p><strong>Alıcı:</strong></p>', order ? table(buyerRows(order.customer)) : '<p>Sipariş formunda adı, adresi ve iletişim bilgileri yer alan kişidir.</p>');
  p.push(
    '<h2>Madde 2. Konu</h2>',
    '<p>Bu sözleşmenin konusu, alıcının satıcıya ait internet sitesi üzerinden elektronik ortamda siparişini verdiği ürünlerin satışı ve teslimidir. Taraflar, 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği hükümlerine tabidir.</p>'
  );
  p.push('<h2>Madde 3. Ürün, fiyat ve ödeme</h2>');
  if (order) p.push(itemsTable(order));
  p.push(
    `<p>${order ? '' : 'Ürünlerin cinsi, adedi, satış bedeli ve toplam tutarı sipariş özetinde belirtildiği gibidir. '}Fiyatlara KDV dahildir. Birim fiyatı ${esc(thresholdText())} ve üzerinde olan ürünlerde kargo ücreti fiyata dahildir. Birim fiyatı ${esc(thresholdText())} altında olan her ürün için (otomotiv yedek parçaları hariç; adetten bağımsız olarak ürün başına) ${esc(feeText())} kargo ücreti alınır ve sipariş özetinde ayrıca gösterilerek toplam tutara eklenir. ${esc(autoRuleSentence())} Kupon indirimleri kargo ücretine uygulanmaz. ${order ? `<strong>Ödeme şekli: Havale / EFT.</strong> Ödenecek toplam tutar: <strong>${esc(tl(order.total))}</strong>. ` : 'Ödeme havale / EFT ile yapılır; '}${esc(payDays)} gün içinde ödemesi yapılmayan sipariş satıcı tarafından iptal edilebilir.</p>`
  );
  p.push(
    '<h2>Madde 4. Teslimat</h2>',
    `<p>${order ? `<strong>Teslim şekli: kargo ile adrese teslim.</strong> Teslimat adresi: ${esc(addressOf(order.customer))}. ` : ''}${shipWithinRule()} ${deliveryRule} Teslimat her hâlükârda siparişin satıcıya ulaştığı tarihten itibaren 30 günü aşamaz. Ürünün stokta bulunmaması gibi nedenlerle teslimat imkânsızlaşırsa satıcı bu durumu öğrendiği tarihten itibaren 3 gün içinde alıcıya bildirir ve ödenen tutarı en geç 14 gün içinde iade eder.</p>`
  );
  p.push(
    '<h2>Madde 5. Cayma hakkı</h2>',
    `<p>Alıcı, ürünü teslim aldığı tarihten itibaren 14 gün içinde gerekçe göstermeksizin sözleşmeden cayabilir; bu hakkı sözleşmenin kurulmasından teslime kadar olan sürede de kullanabilir. ${partialDeliveryRule} Cayma bildirimini satıcının iletişim bilgilerine yazılı olarak ya da kalıcı veri saklayıcısıyla yapar ve ürünü bildirimden itibaren 14 gün içinde geri gönderir. ${refundRule} ${returnCarrierRule}</p>`,
    exceptionsList()
  );
  p.push('<h2>Madde 6. Ayıplı ürün</h2>', "<p>Teslim edilen ürünün ayıplı olması hâlinde alıcı, 6502 sayılı Kanun'un 11. maddesindeki seçimlik haklarını kullanabilir.</p>");
  p.push('<h2>Madde 7. Uyuşmazlık</h2>', `<p>${disputeRule}</p>`);
  p.push('<h2>Madde 8. Yürürlük</h2>', '<p>Alıcı, siparişi onaylamadan önce ön bilgilendirme formunu ve bu sözleşmeyi okuyup elektronik ortamda onaylamıştır. Sözleşme, onay anında yürürlüğe girer.</p>');
  return p.join('\n');
}

/** Sipariş için doldurulmuş iki metin. Özet (hash) çağıran tarafta (sunucu) hesaplanır. */
export function orderDocs({ seller, payDays, order }) {
  return { preInfo: preInfoHtml({ seller, payDays, order }), contract: contractHtml({ seller, payDays, order }) };
}

/** HTML metni düz metne çevirir (e-postanın düz metin bölümü için; yalnız bu modülün ürettiği basit HTML için). */
export function htmlToText(html) {
  return String(html || '')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/(h2|p|tr|table|thead|tbody|li|ul)>/gi, '\n')
    .replace(/<h2[^>]*>/gi, '\n')
    .replace(/<\/t[hd]>/gi, ' | ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/ \| \n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Sözleşme metinlerindeki mağaza kuralları düz metin olarak (PEKA asistanının sistem metni, lib/peka-prompt.js). Asistan kuralları
 * elle kopyalanmış metinden değil buradan okur; sözleşme değişirse asistanın bildiği kural da değişir.
 */
export const policyTexts = () => ({
  price: htmlToText(`<p>${priceRule()}</p>`),
  delivery: deliveryRule,
  shipWithin: htmlToText(`<p>${shipWithinRule()}</p>`),
  refund: refundRule,
  returnCarrier: returnCarrierRule,
  partialDelivery: partialDeliveryRule,
});
