// Ürün açıklamalarından düz metin satırları ve meta açıklaması (veritabanına bağlanmaz; testler doğrudan kullanır).
import he from 'he';
import sanitizeHtml from 'sanitize-html';

import { priceText } from './format.js';
import { isPriced } from './price-guard.js';

export const META_MAX = 155;
export const META_MIN = 90;
const META_SHORT = 70; // bundan kısa açıklama ürün bilgileriyle tamamlanır
// batiteknoloji.com açıklamalarındaki etiketler (büyük/küçük harf duyarlı; "Alt kategori:" gibi ifadeler etiket sayılmaz).
const LABEL = /(?:Ürün\s*Adı|ÜRÜN\s*ADI|Kategori|KATEGOR[İI])\s*:/g;
const LABEL_LINE = /^(?:Ürün\s*Adı|ÜRÜN\s*ADI|Kategori|KATEGOR[İI])\s*:/;
// sanitize-html: tüm etiketler atılır, metin kaçırılır ("<" → "&lt;"); script/style/textarea/option/noscript içeriği de atılır.
const STRIP = { allowedTags: [], allowedAttributes: {} };
const NON_TEXT = /<(script|style|textarea|option|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const COMMENT = /<!--[\s\S]*?-->/g;
// Satır sonu olan etiketler (açılış ve kapanış) ve hücre etiketleri (boşluk). [^>] satır sonunu da kapsar: çok satırlı etiketler de yakalanır.
const BLOCK = /<\/?(?:p|div|li|ul|ol|dl|dt|dd|h[1-6]|tr|table|thead|tbody|tfoot|caption|blockquote|pre|section|article|header|footer|aside|nav|figure|figcaption|hr|br)\b[^>]*>/gi;
const CELL = /<\/?(?:td|th)\b[^>]*>/gi;

/**
 * Satırlara ayrılmış, etiketleri atılmış ve HTML için kaçırılmış metin. Önce tüm metin temizlenir, sonra bölünür:
 * blok etiketleri satır sonu, tablo hücreleri boşluk olur; kalan (satır içi) etiketler ve yorumlar çok satırlı olsalar da
 * bütünüyle atılır. Yalnız gerçek etiketler atılır: metindeki "<" / ">" korunur. Etiket ("Kategori:") satır başında
 * değilse ve önceki kelimeye bitişikse (satır sonu silinmiş: "…DF333Kategori:") yeni satıra alınır.
 */
function sanitizedLines(input) {
  const marked = String(input || '')
    .replace(NON_TEXT, ' ')
    .replace(COMMENT, ' ')
    .replace(BLOCK, '\n')
    .replace(CELL, ' ')
    .replace(/\r\n?/g, '\n');
  return sanitizeHtml(marked, STRIP)
    .replace(LABEL, (m, at, str) => (at > 0 && /\S/.test(str[at - 1]) ? `\n${m}` : m))
    .split('\n')
    .map((l) => l.replace(/[ \t\f\v\u00a0]+/g, ' ').trim())
    .filter(Boolean);
}

/** Düz metin satırları (HTML karakter kodları çözülmüş). */
export const htmlToLines = (input) => sanitizedLines(input).map((l) => he.decode(l));

/** Açıklamayı satır sonları <br> olarak korunmuş tek paragraf HTML'e çevirir (boşsa ''). */
export function linesToHtml(input) {
  const lines = sanitizedLines(input);
  return lines.length ? `<p>${lines.join('<br>')}</p>` : '';
}

/** Metni kelime sınırında en çok `max` karaktere kısaltır; kısaltılırsa "…" ile biter. */
export function clip(text, max = META_MAX) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const room = s.slice(0, max - 1); // "…" için bir karakter ayrılır
  const space = s[max - 1] === ' ' ? room.length : room.lastIndexOf(' ');
  const base = (space > 0 ? room.slice(0, space) : room).replace(/[\s,;:.\-–—]+$/, '');
  return `${base}…`;
}

const foldKey = (s) => String(s || '').toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]+/gu, '');
/**
 * Çok kısa açıklamalı ürünün meta açıklaması (90–155 karakter), yalnız ürünün kendi bilgilerinden: ad (ya da adı zaten geçen kısa
 * açıklama), marka, kod, kategori ve KDV dahil peşin fiyat. Sığmayan parça atlanır; önce fiyat ve kod, sonra marka ve kategori yer alır.
 */
function factsDescription(text, { name, brand, price, quote_only: quote }, { category = '', code = '' }, max) {
  const title = String(name || '').replace(/\s+/g, ' ').trim();
  const end = (s) => (/[.!?…]$/.test(s) ? s : `${s}.`);
  const named = text && foldKey(text).includes(foldKey(title));
  const lead = end(clip(named ? text : title, max - 1));
  const facts = [
    [1, text && !named ? end(text) : ''],
    [5, brand ? `Marka: ${end(String(brand).trim())}` : ''],
    [3, code ? `Kod: ${end(String(code).trim())}` : ''],
    [6, category ? `Kategori: ${end(category)}` : ''],
    [2, isPriced(price) ? `KDV dahil peşin fiyatı ${priceText(Number(price))}.` : quote ? 'Fiyat için teklif alın.' : ''],
  ].filter(([, t]) => t);
  const keep = new Set();
  const build = () => [lead, ...facts.filter((f) => keep.has(f)).map(([, t]) => t)].join(' ');
  for (const f of [...facts].sort((a, b) => a[0] - b[0])) {
    keep.add(f);
    if (build().length > max) keep.delete(f);
  }
  let out = build();
  for (const t of [quote ? '' : 'Ödeme havale/EFT ile.', 'Fiyat ve stok bilgisi düzenli olarak güncellenir.']) {
    if (t && out.length < META_MIN && `${out} ${t}`.length <= max) out += ` ${t}`;
  }
  return out;
}

/**
 * Ürün meta açıklaması (description, og, twitter): kısa açıklama, yoksa uzun açıklama; "Ürün Adı:" ve "Kategori:"
 * satırları atılır. Metin 70 karakterden kısaysa ve facts ({ category, code }) verilmişse ürün bilgileriyle tamamlanır
 * (factsDescription); facts yoksa metin olduğu gibi, metin de yoksa "{ad} – KDV dahil peşin fiyat".
 */
export function productMetaDescription(p = {}, max = META_MAX, facts = null) {
  const pick = (html) => htmlToLines(html).filter((l) => !LABEL_LINE.test(l)).join(' ');
  const text = pick(p.short_html) || pick(p.description_html);
  if (facts && text.length < META_SHORT) return factsDescription(text, p, facts, max);
  return clip(text || `${String(p.name || '').trim()} – KDV dahil peşin fiyat`, max);
}
