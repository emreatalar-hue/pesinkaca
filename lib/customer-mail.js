// Müşteriye giden sipariş e-postalarının metinleri ve gönderim kuralları (veritabanına bağlı olmayan saf işlevler).
// Türler: onay (sipariş alındı), hatirlatma (ödeme hatırlatma), odeme-alindi, kargoda, teslim-edildi (iki teslim durumunda tek
// teşekkür), iptal, iade. Ara durumlar (onay bekliyor, telefon onayı, üretim, montaj, tedarik, beklemede, dağıtımda, mağazada hazır)
// e-posta göndermez; hangi geçişte hangi türün kuyruğa alınacağı lib/order-status.js mailKindFor'dadır.
// E-postalar yalnız işlemseldir (ticari ileti değildir; İYS gerekmez): kampanya, öneri, takip pikseli ya da dış görsel yoktur.
// HTML ve düz metin aynı bloklardan üretilir; müşteriden ya da veritabanından gelen her değer HTML'de kaçışlanır.
import { esc, htmlToText } from './legal-docs.js';
import { carrierName, trackingUrl, handlingSentence, CARRIER_NOTE, shippingSplit, lineShipLabel, AUTO_SHIP_LABEL } from './shipping.js';
import { BANK_UNAVAILABLE_TEXT } from './shop-rules.js';
import { priceText } from './format.js';
import { waHref, waGeneralText } from './contact.js';
import { MAIL_KINDS, MAIL_KIND_LABEL, mailStillValid, acceptsReceipt, statusDef, cleanTrackingUrl } from './order-status.js';

// Tür listesi ve adları tek kaynaktan (lib/order-status.js).
export { MAIL_KINDS, MAIL_KIND_LABEL };
/** Kuyrukta bu süreden uzun bekleyen e-posta artık gönderilmez ('atlandi'): SMTP uzun süre kapalı kaldıysa geç ve toplu gönderim olmaz. */
export const MAX_AGE_DAYS = { onay: 7, default: 3 };

/** ODEME_HATIRLATMA_SAAT (varsayılan 24; 0 kapatır; geçersizse 24). */
export function reminderHours(env = process.env) {
  const raw = env.ODEME_HATIRLATMA_SAAT;
  if (raw === undefined || raw === null || String(raw).trim() === '') return 24;
  const n = Number(String(raw).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n <= 24 * 30 ? n : 24;
}

/** Son ödeme zamanı: sipariş zamanı + payDays gün (sipariş sayfasıyla aynı kural). */
export const payDeadline = (createdAt, payDays) => new Date(new Date(createdAt).getTime() + payDays * 86400000);

export const dateTimeText = (d) =>
  new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Kuyruktaki bir e-posta gönderilsin mi?
 * 'send' gönder · 'skip' bir daha denenmez ('atlandi', kayıt kalır) · 'drop' kayıt silinir (durum geri alındı; aynı duruma
 * yeniden geçilirse e-posta yeniden kuyruğa alınabilir).
 */
export function mailDecision(kind, o, queuedAt, now = new Date(), { payDays = 3, hours = reminderHours() } = {}) {
  const age = now.getTime() - new Date(queuedAt).getTime();
  const maxAge = (MAX_AGE_DAYS[kind] || MAX_AGE_DAYS.default) * 86400000;
  const st = o.status;
  if (kind === 'onay') {
    if (statusDef(st)?.closed) return 'skip';
    return age > maxAge ? 'skip' : 'send';
  }
  if (kind === 'hatirlatma') {
    const created = new Date(o.created_at).getTime();
    const ok = hours > 0 && acceptsReceipt(st) && o.payment_status !== 'odendi' && now.getTime() >= created + hours * 3600000 && now.getTime() < payDeadline(o.created_at, payDays).getTime();
    return ok ? 'send' : 'skip';
  }
  const valid = mailStillValid(kind, o);
  if (!valid) return 'drop';
  return age > maxAge ? 'skip' : 'send';
}

/** Sipariş sayfası bağlantısı (erişim anahtarıyla). Anahtar yoksa (eski siparişler) üye siparişinde Hesabım, değilse boş. */
export function orderUrl(base, o, key) {
  if (key) return `${base}/siparis/${encodeURIComponent(o.order_no)}?k=${encodeURIComponent(key)}`;
  return o.user_id ? `${base}/hesap` : '';
}

// ---- Bloklar: her biri { h: html, t: düz metin } ----
const S = {
  p: 'margin:0 0 12px',
  h: 'font-size:17px;margin:20px 0 8px;color:#1d1f1b',
  td: 'padding:6px 8px 6px 0;border-bottom:1px solid #e7e9e3;vertical-align:top',
  box: 'background:#f6f7f4;border:1px solid #e7e9e3;border-radius:6px;padding:12px;margin:0 0 12px',
  btn: 'display:inline-block;background:#1f5f3a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;font-weight:bold',
};
const P = (t) => ({ h: `<p style="${S.p}">${esc(t)}</p>`, t });
const Pb = (t) => ({ h: `<p style="${S.p}"><strong>${esc(t)}</strong></p>`, t });
const H = (t) => ({ h: `<h2 style="${S.h}">${esc(t)}</h2>`, t: `\n${t.toLocaleUpperCase('tr-TR')}` });
const KV = (rows) => ({
  h: `<table role="presentation" style="border-collapse:collapse;width:100%;margin:0 0 12px">${rows
    .map(([k, v, strong]) => `<tr><td style="${S.td};color:#5d6159;width:45%">${esc(k)}</td><td style="${S.td}">${strong ? `<strong>${esc(v)}</strong>` : esc(v)}</td></tr>`)
    .join('')}</table>`,
  t: rows.map(([k, v]) => `${k}: ${v}`).join('\n'),
});
const LINK = (label, url) => (url ? { h: `<p style="${S.p}"><a href="${esc(url)}" style="${S.btn}">${esc(label)}</a></p>`, t: `${label}: ${url}` } : null);

/**
 * Kargo satır(lar)ı. items'ta ürün kaynağı (source) varsa kayıtlı tutar kurala göre ayrıştırılır: otomotiv parçalarının
 * tek seferlik ücreti ayrı satırda gösterilir. Ayrıştırma kayıtlı tutarı vermezse (ayar sonradan değiştiyse) tek "Kargo" satırı.
 */
function shipRows(items, o) {
  if (!(Number(o.shipping) > 0)) return [['Kargo', 'Ücretsiz (kargo ve KDV dahil)']];
  const split = shippingSplit(items, o.shipping);
  if (!split) return [['Kargo', priceText(o.shipping)]];
  if (!split.autoFee) return [[lineShipLabel(), priceText(o.shipping)]];
  return [...(split.lineFees > 0 ? [[lineShipLabel(), priceText(split.lineFees)]] : []), [AUTO_SHIP_LABEL, priceText(split.autoFee)]];
}

function itemsBlock(items, o) {
  const rows = items.map((i) => {
    const line = (Math.round(Number(i.unit_price) * 100) * Number(i.quantity)) / 100;
    return { name: i.name, qty: Number(i.quantity), unit: Number(i.unit_price), line };
  });
  const sums = [
    ['Ara toplam (ürünler, KDV dahil)', priceText(o.subtotal ?? Number(o.total) + Number(o.discount || 0) - Number(o.shipping || 0))],
    ...(Number(o.discount) > 0 ? [[`Kupon indirimi${o.coupon_code ? ` (${o.coupon_code})` : ''}`, `-${priceText(o.discount)}`]] : []),
    ...shipRows(items, o),
  ];
  const total = ['Ödenecek tutar (KDV ve kargo dahil)', priceText(o.total)];
  const h = `<table role="presentation" style="border-collapse:collapse;width:100%;margin:0 0 12px;font-size:14px">
<tr><td style="${S.td};color:#5d6159">Ürün</td><td style="${S.td};color:#5d6159;text-align:right">Adet</td><td style="${S.td};color:#5d6159;text-align:right">Birim fiyat</td><td style="${S.td};color:#5d6159;text-align:right">Tutar</td></tr>
${rows.map((r) => `<tr><td style="${S.td}">${esc(r.name)}</td><td style="${S.td};text-align:right">${esc(r.qty)}</td><td style="${S.td};text-align:right;white-space:nowrap">${esc(priceText(r.unit))}</td><td style="${S.td};text-align:right;white-space:nowrap">${esc(priceText(r.line))}</td></tr>`).join('\n')}
${sums.map(([k, v]) => `<tr><td colspan="3" style="${S.td};text-align:right">${esc(k)}</td><td style="${S.td};text-align:right;white-space:nowrap">${esc(v)}</td></tr>`).join('\n')}
<tr><td colspan="3" style="${S.td};text-align:right"><strong>${esc(total[0])}</strong></td><td style="${S.td};text-align:right;white-space:nowrap"><strong>${esc(total[1])}</strong></td></tr>
</table>`;
  const t = [
    ...rows.map((r) => `- ${r.name} · ${r.qty} adet × ${priceText(r.unit)} = ${priceText(r.line)}`),
    ...sums.map(([k, v]) => `${k}: ${v}`),
    `${total[0]}: ${total[1]}`,
  ].join('\n');
  return { h, t };
}

function bankBlock(bank, o) {
  if (!bank || bank.missing || !bank.accounts?.length) return { h: `<p style="${S.box}">${esc(BANK_UNAVAILABLE_TEXT)}</p>`, t: BANK_UNAVAILABLE_TEXT };
  const h = bank.accounts
    .map((b) => `<div style="${S.box}"><div>${esc(b.bank)}</div><div>Alıcı: <strong>${esc(b.holder)}</strong></div><div style="font-family:Consolas,Menlo,monospace;font-size:15px;letter-spacing:.5px">IBAN: <strong>${esc(b.iban)}</strong></div></div>`)
    .join('');
  const t = bank.accounts.map((b) => `- ${b.bank}\n  Alıcı: ${b.holder}\n  IBAN: ${b.iban}`).join('\n');
  return { h: h + `<p style="${S.p}"><strong>Açıklama kısmına sipariş numaranızı (${esc(o.order_no)}) yazın.</strong></p>`, t: `${t}\nAçıklama kısmına sipariş numaranızı (${o.order_no}) yazın.` };
}

function contactBlock(seller = {}) {
  const rows = [];
  const hs = [];
  if (seller.mobile) {
    const wa = waHref(seller.mobile, waGeneralText);
    rows.push(`WhatsApp: ${seller.mobile}${wa ? ` (${wa})` : ''}`);
    hs.push(`WhatsApp: ${wa ? `<a href="${esc(wa)}">${esc(seller.mobile)}</a>` : esc(seller.mobile)}`);
  }
  if (seller.phone) {
    rows.push(`Telefon: ${seller.phone}`);
    hs.push(`Telefon: ${esc(seller.phone)}`);
  }
  if (seller.email) {
    rows.push(`E-posta: ${seller.email}`);
    hs.push(`E-posta: <a href="mailto:${esc(seller.email)}">${esc(seller.email)}</a>`);
  }
  return {
    h: `<h2 style="${S.h}">İletişim</h2><p style="${S.p}">${hs.join('<br>')}${seller.title ? `<br><span style="color:#5d6159">${esc(seller.title)}${seller.address ? ` · ${esc(seller.address)}` : ''}</span>` : ''}</p>`,
    t: `\nİLETİŞİM\n${rows.join('\n')}${seller.title ? `\n${seller.title}${seller.address ? ` · ${seller.address}` : ''}` : ''}`,
  };
}

function legalLinksBlock(base) {
  const pre = `${base}/on-bilgilendirme`;
  const ms = `${base}/mesafeli-satis-sozlesmesi`;
  return {
    h: `<p style="${S.p}">Genel metinler: <a href="${esc(pre)}">Ön bilgilendirme formu</a> · <a href="${esc(ms)}">Mesafeli satış sözleşmesi</a></p>`,
    t: `Ön bilgilendirme formu: ${pre}\nMesafeli satış sözleşmesi: ${ms}`,
  };
}

// Saklı sözleşme HTML'i (lib/legal-docs.js üretir) e-postada okunur olsun diye tablolara satır içi biçim eklenir.
const styleLegal = (html) =>
  String(html || '')
    .replace(/<table class="[^"]*"/g, '<table style="border-collapse:collapse;width:100%;font-size:13px;margin:0 0 10px"')
    .replace(/<t([hd])(?=[\s>])/g, `<t$1 style="${S.td};text-align:left"`)
    .replace(/<h2>/g, '<h3 style="font-size:15px;margin:16px 0 6px">')
    .replace(/<\/h2>/g, '</h3>')
    .replace(/<p>/g, `<p style="${S.p};font-size:13px">`)
    .replace(/<p class="pk-error">/g, `<p style="${S.p};font-size:13px">`);

function storedLegalBlock(o) {
  if (!o.pre_info_html || !o.contract_html) return null;
  const consent = o.consent_at ? dateTimeText(o.consent_at) : '';
  return {
    h: `<h2 style="${S.h}">Ön bilgilendirme formu ve mesafeli satış sözleşmeniz</h2>
<p style="${S.p}">Siparişinizi verirken${consent ? ` (${esc(consent)})` : ''} okuyup onayladığınız, siparişinize özel metinler aşağıdadır. Bu e-postayı saklamanızı öneririz: mesafeli sözleşmenin kurulduğunun kalıcı veri saklayıcısıyla teyididir.</p>
<div style="border:1px solid #e7e9e3;border-radius:6px;padding:12px;margin:0 0 12px"><h3 style="font-size:16px;margin:0 0 6px">Ön bilgilendirme formu</h3>${styleLegal(o.pre_info_html)}</div>
<div style="border:1px solid #e7e9e3;border-radius:6px;padding:12px;margin:0 0 12px"><h3 style="font-size:16px;margin:0 0 6px">Mesafeli satış sözleşmesi</h3>${styleLegal(o.contract_html)}</div>`,
    t: `\nÖN BİLGİLENDİRME FORMU VE MESAFELİ SATIŞ SÖZLEŞMENİZ\nSiparişinizi verirken${consent ? ` (${consent})` : ''} okuyup onayladığınız, siparişinize özel metinler aşağıdadır. Bu e-postayı saklamanızı öneririz: mesafeli sözleşmenin kurulduğunun kalıcı veri saklayıcısıyla teyididir.\n\n=== ÖN BİLGİLENDİRME FORMU ===\n${htmlToText(o.pre_info_html)}\n\n=== MESAFELİ SATIŞ SÖZLEŞMESİ ===\n${htmlToText(o.contract_html)}`,
  };
}

/** Teşekkür e-postasındaki değerlendirme ricasının altındaki not: ricayı yalnız bu e-postada yapıyoruz. */
export const REVIEW_ASK_ONCE_NOTE = 'Bu ricayı yalnız bu e-postada yapıyoruz; değerlendirme için size ayrıca e-posta gönderilmez.';

const FOOTER = 'Bu e-posta, pesinkaca.com üzerinden verdiğiniz siparişle ilgili bilgilendirme amacıyla gönderilmiştir; ticari elektronik ileti değildir.';

function layout(subject, blocks) {
  const list = blocks.filter(Boolean);
  const html = `<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f2">
<div style="max-width:620px;margin:0 auto;padding:12px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1d1f1b">
<div style="background:#ffffff;border-radius:8px;padding:18px">
<p style="font-size:18px;font-weight:bold;margin:0 0 14px;color:#1f5f3a">pesinkaca.com</p>
${list.map((b) => b.h).join('\n')}
</div>
<p style="font-size:12px;color:#6b6f66;margin:12px 4px">${esc(FOOTER)}</p>
</div></body></html>`;
  const text = `${list.map((b) => b.t).join('\n\n')}\n\n--\n${FOOTER}`.replace(/\n{3,}/g, '\n\n');
  return { subject, html, text };
}

/**
 * E-posta içeriği. ctx: { o (orders satırı), c (müşteri bilgisi), items (order_items), key (erişim anahtarı ya da null),
 * base (site adresi), bank (bankStatus()), seller (sellerInfo()), payDays }.
 */
export function buildCustomerMail(kind, ctx) {
  const { o, c = {}, items = [], key = null, base = 'https://pesinkaca.com', bank, seller = {}, payDays = 3 } = ctx;
  const no = o.order_no;
  const url = orderUrl(base, o, key);
  const hello = P(c?.name ? `Merhaba ${c.name},` : 'Merhaba,');
  const orderLink = LINK('Sipariş sayfanız', url);
  const linkNote = key ? P('Sipariş sayfanızın bağlantısı size özeldir; başkasıyla paylaşmayın.') : null;
  const deadline = dateTimeText(payDeadline(o.created_at, payDays));
  const contact = contactBlock(seller);

  if (kind === 'onay') {
    const subject = `Siparişiniz alındı – ${no}`;
    return layout(subject, [
      hello,
      P("pesinkaca.com'dan verdiğiniz sipariş bize ulaştı. Ödemeniz hesabımıza geçince siparişiniz hazırlanır ve kargoya verilir."),
      KV([
        ['Sipariş no', no, true],
        ['Sipariş tarihi', dateTimeText(o.created_at)],
        ['Ödeme şekli', 'Havale / EFT'],
      ]),
      H('Sipariş özeti'),
      itemsBlock(items, o),
      H('Havale / EFT bilgileri'),
      P(`Ödenecek tutar: ${priceText(o.total)}${Number(o.shipping) > 0 ? ` (${priceText(o.shipping)} kargo ücreti dahil)` : ''}`),
      bankBlock(bank, o),
      Pb(`Son ödeme: ${deadline}`),
      P('Bu tarihe kadar ödemesi yapılmayan siparişler iptal edilebilir.'),
      orderLink,
      linkNote,
      H('Kargo'),
      P(handlingSentence()),
      P(`Siparişiniz DHL, Yurtiçi Kargo, Aras Kargo ya da bir lojistik firmasıyla gönderilir. ${CARRIER_NOTE}`),
      c?.address ? P(`Teslimat adresi: ${c.address}, ${c.district} / ${c.city}`) : null,
      storedLegalBlock(o),
      legalLinksBlock(base),
      contact,
    ]);
  }

  if (kind === 'hatirlatma') {
    const subject = `Ödeme hatırlatması – ${no}`;
    return layout(subject, [
      hello,
      P(`${no} numaralı siparişinizin ödemesi henüz hesabımıza ulaşmadı. Siparişinizi tamamlamak için aşağıdaki hesaba havale / EFT yapabilirsiniz.`),
      KV([
        ['Sipariş no', no, true],
        ['Ödenecek tutar', priceText(o.total), true],
        ['Son ödeme', deadline, true],
      ]),
      bankBlock(bank, o),
      P('Bu tarihe kadar ödemesi yapılmayan siparişler iptal edilebilir. Ödemeyi yaptıysanız bu e-postayı dikkate almayın; ödemeniz hesabımıza geçince size ayrıca bilgi verilir.'),
      orderLink,
      linkNote,
      contact,
    ]);
  }

  if (kind === 'odeme-alindi') {
    return layout(`Ödemeniz alındı – ${no}`, [
      hello,
      P(`${no} numaralı siparişinizin ${priceText(o.total)} tutarındaki ödemesi alındı; siparişiniz hazırlanıyor.`),
      P(handlingSentence()),
      P('Siparişiniz kargoya verildiğinde size ayrıca bilgi vereceğiz.'),
      orderLink,
      contact,
    ]);
  }

  if (kind === 'kargoda') {
    const name = carrierName(o.carrier);
    const turl = trackingUrl(o.carrier, o.tracking) || (o.carrier === 'lojistik' ? cleanTrackingUrl(o.tracking_url) || '' : '');
    const rows = [['Sipariş no', no, true]];
    if (name) rows.push(['Kargo firması', name]);
    if (o.tracking) rows.push(['Kargo takip no', o.tracking, true]);
    return layout(`Siparişiniz kargoya verildi – ${no}`, [
      hello,
      P(`${no} numaralı siparişiniz kargoya verildi.`),
      KV(rows),
      turl ? LINK('Kargonuzu takip edin', turl) : null,
      !o.tracking && !turl ? P('Kargo takip numarası henüz eklenmedi; sipariş sayfanızdan izleyebilir ya da bize ulaşabilirsiniz.') : null,
      orderLink,
      contact,
    ]);
  }

  // Teslimde giden TEK e-posta (Emre'nin kararı, 2026-12-17): teşekkür + teslim bilgisi + değerlendirme ricası.
  // Ayrıca değerlendirme / hatırlatma e-postası gönderilmez; pazarlama, kampanya ya da öneri içermez.
  if (kind === 'teslim-edildi') {
    const reviewUrl = url && url.includes('/siparis/') ? `${url}#degerlendir` : url;
    return layout(`Teşekkür ederiz — siparişiniz teslim edildi (${no})`, [
      hello,
      P("pesinkaca.com'u tercih ettiğiniz için teşekkür ederiz."),
      P(statusDef(o.status)?.pickup ? `${no} numaralı siparişiniz sizinle anlaştığımız şekilde elden teslim edildi.` : `${no} numaralı siparişiniz kargo kayıtlarına göre teslim edildi.`),
      P('Teslimatla ya da ürünle ilgili bir sorun varsa lütfen bizimle iletişime geçin. Cayma hakkınız ve koşulları mesafeli satış sözleşmenizde yer alır (ürünü teslim aldığınız tarihten itibaren 14 gün).'),
      H('Ürünlerinizi değerlendirir misiniz?'),
      P('Ürünlerinizi kullanmaya başladığınızda deneyiminizi birkaç cümleyle paylaşırsanız seviniriz; değerlendirmeniz diğer alıcılara yol gösterir. Değerlendirmeniz onaylandıktan sonra ürün sayfasında görünen adınızla ve “Doğrulanmış alıcı” etiketiyle yayınlanır; e-posta adresiniz yayınlanmaz.'),
      reviewUrl ? LINK('Ürünlerinizi değerlendirin', reviewUrl) : P('Değerlendirmenizi sipariş sayfanızdaki “Ürünleri değerlendirin” bölümünden yazabilirsiniz.'),
      linkNote,
      P(REVIEW_ASK_ONCE_NOTE),
      legalLinksBlock(base),
      contact,
    ]);
  }

  if (kind === 'iptal') {
    return layout(`Siparişiniz iptal edildi – ${no}`, [
      hello,
      P(`${no} numaralı siparişiniz iptal edildi.`),
      P('Bu sipariş için ödeme yaptıysanız ya da bir yanlışlık olduğunu düşünüyorsanız lütfen bizimle iletişime geçin.'),
      orderLink,
      contact,
    ]);
  }
  // İade Edildi (Emre'nin kararı, 2026-12-28). Metin lib/legal-docs.js refundRule ile aynı kuralı söyler; pazarlama içermez.
  if (kind === 'iade') {
    return layout(`Siparişiniz iade edildi – ${no}`, [
      hello,
      P(`${no} numaralı siparişinizin iadesi kaydedildi; sipariş “İade edildi” olarak kapatıldı.`),
      P('Geri ödeme, cayma bildiriminizin bize ulaştığı tarihten itibaren 14 gün içinde, ödenen kargo ücreti dahil tahsil edilen tutarlarla birlikte bildirdiğiniz banka hesabına yapılır. Siparişin yalnız bir kısmı iade edildiyse iade edilen ürünlerin bedeli ve bu ürünlere düşen kargo ücreti iade edilir. İade kargo ücreti sizden alınmaz.'),
      P('Geri ödemeyle ilgili bir sorunuz varsa lütfen bizimle iletişime geçin.'),
      orderLink,
      legalLinksBlock(base),
      contact,
    ]);
  }
  throw new Error(`Bilinmeyen e-posta türü: ${kind}`);
}

