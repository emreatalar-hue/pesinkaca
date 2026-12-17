// Sepet hatırlatma e-postasının metni (saf işlev). Açık rızayla gönderilen, tek seferlik ticari elektronik iletidir:
// satıcının kimliği (unvan, MERSİS), iletişim bilgisi, iletinin niteliği ve ücretsiz ret yolu (e-postayı yanıtlamak) bulunur
// (6563 sayılı Kanun m. 6; Ticari İletişim ve Ticari Elektronik İletiler Hakkında Yönetmelik m. 8–9).
// Takip pikseli, dış görsel ya da kampanya yoktur. Veritabanından gelen her değer HTML'de kaçışlanır.
import { esc } from './legal-docs.js';
import { priceText } from './format.js';

const S = {
  p: 'margin:0 0 12px',
  td: 'padding:6px 8px 6px 0;border-bottom:1px solid #e7e9e3;vertical-align:top',
  btn: 'display:inline-block;background:#1f5f3a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;font-weight:bold',
};

export const REMIND_SUBJECT = 'Sepetinizdeki ürünler – tek seferlik hatırlatma';

const dateText = (d) => new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * ctx: { lines: [{ name, qty, price }] (stoktaki satırlar, güncel fiyat), url (sepeti geri yükleyen paylaşım bağlantısı),
 * base (site adresi), consentAt, seller (sellerInfo()), replyTo (yanıt adresi; yoksa seller.email) }.
 */
export function buildCartReminderMail({ lines, url, base = 'https://pesinkaca.com', consentAt, seller = {}, replyTo = '' }) {
  const rows = lines.map((l) => ({ name: String(l.name), qty: Number(l.qty), unit: Number(l.price), line: (Math.round(Number(l.price) * 100) * Number(l.qty)) / 100 }));
  const sum = rows.reduce((s, r) => s + Math.round(r.line * 100), 0) / 100;
  const retAddr = replyTo || seller.email || '';
  const when = consentAt ? dateText(consentAt) : '';
  const p = [
    'Merhaba,',
    `Bu hatırlatmayı isteğiniz üzerine gönderiyoruz: pesinkaca.com ödeme sayfasında${when ? ` (${when})` : ''} “Siparişi tamamlamazsam sepetimi bana e-postayla hatırlatın (bir kez)” seçeneğini işaretlemiştiniz.`,
    'Sepetinizdeki ürünler aşağıdadır. Bağlantıyla sepetinizi geri yükleyip siparişinizi tamamlayabilirsiniz.',
  ];
  const after = [
    'Fiyatlar KDV dahil, bu e-postanın gönderildiği andaki fiyatlardır; güncel tutar ve kargo ücreti sepetinizde hesaplanır. Ödeme havale / EFT ile yapılır.',
    'Bu tek seferlik bir hatırlatmadır; bir daha hatırlatma gönderilmez. E-posta adresiniz hatırlatma kaydımızdan silinmiştir.',
    `Bizden ticari elektronik ileti almak istemiyorsanız bu e-postayı yanıtlayarak${retAddr ? ` ya da ${retAddr} adresine yazarak` : ''} ücretsiz bildirebilirsiniz.`,
  ];
  const ident = [
    seller.title,
    seller.mersis ? `MERSİS No: ${seller.mersis}` : '',
    seller.address,
    [seller.phone ? `Telefon: ${seller.phone}` : '', seller.email ? `E-posta: ${seller.email}` : ''].filter(Boolean).join(' · '),
  ].filter(Boolean);
  const kvkk = `${base}/kvkk`;
  const footer = 'Bu e-posta, açık rızanızla tek seferlik sepet hatırlatması (ticari elektronik ileti) olarak gönderilmiştir.';

  const html = `<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(REMIND_SUBJECT)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f2">
<div style="max-width:620px;margin:0 auto;padding:12px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1d1f1b">
<div style="background:#ffffff;border-radius:8px;padding:18px">
<p style="font-size:18px;font-weight:bold;margin:0 0 14px;color:#1f5f3a">pesinkaca.com</p>
${p.map((t) => `<p style="${S.p}">${esc(t)}</p>`).join('\n')}
<table role="presentation" style="border-collapse:collapse;width:100%;margin:0 0 12px;font-size:14px">
<tr><td style="${S.td};color:#5d6159">Ürün</td><td style="${S.td};color:#5d6159;text-align:right">Adet</td><td style="${S.td};color:#5d6159;text-align:right">Birim fiyat</td><td style="${S.td};color:#5d6159;text-align:right">Tutar</td></tr>
${rows.map((r) => `<tr><td style="${S.td}">${esc(r.name)}</td><td style="${S.td};text-align:right">${esc(r.qty)}</td><td style="${S.td};text-align:right;white-space:nowrap">${esc(priceText(r.unit))}</td><td style="${S.td};text-align:right;white-space:nowrap">${esc(priceText(r.line))}</td></tr>`).join('\n')}
<tr><td colspan="3" style="${S.td};text-align:right"><strong>Ürünler toplamı (KDV dahil)</strong></td><td style="${S.td};text-align:right;white-space:nowrap"><strong>${esc(priceText(sum))}</strong></td></tr>
</table>
<p style="${S.p}"><a href="${esc(url)}" style="${S.btn}">Sepetimi geri yükle</a></p>
${after.map((t) => `<p style="${S.p}">${esc(t)}</p>`).join('\n')}
<p style="${S.p};font-size:13px;color:#5d6159">${ident.map((t) => esc(t)).join('<br>')}</p>
<p style="${S.p};font-size:13px"><a href="${esc(kvkk)}">KVKK aydınlatma metni</a></p>
</div>
<p style="font-size:12px;color:#6b6f66;margin:12px 4px">${esc(footer)}</p>
</div></body></html>`;

  const text = [
    ...p,
    rows.map((r) => `- ${r.name} · ${r.qty} adet × ${priceText(r.unit)} = ${priceText(r.line)}`).join('\n'),
    `Ürünler toplamı (KDV dahil): ${priceText(sum)}`,
    `Sepetimi geri yükle: ${url}`,
    ...after,
    ident.join('\n'),
    `KVKK aydınlatma metni: ${kvkk}`,
    `--\n${footer}`,
  ].join('\n\n');
  return { subject: REMIND_SUBJECT, html, text };
}
