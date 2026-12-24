// PEKA'nın bizim sunucuda çalışan araçları: katalog araması ve ürün ayrıntısı. Yalnız veritabanını okur (dış adrese istek yok).
// Fiyat / kargo / stok metinleri sitedeki ürün sayfasıyla aynı kaynaklardan üretilir (lib/shipping.js priceNote, lib/quote-only.js,
// lib/warranty.js, lib/ship-date.js); model bu metinleri olduğu gibi aktarır. Sitede görünmeyen (bekleyen, gizli, fiyatsız) ürünler dönmez.
import { one, many } from './db.js';
import { searchPage } from './search.js';
import { priceText } from './format.js';
import { priceNote, isAutoPart } from './shipping.js';
import { isQuoteOnly, shownCode, QUOTE_LABEL } from './quote-only.js';
import { warrantyLine } from './warranty.js';
import { shipBySentence } from './ship-date.js';
import { isPriced } from './price-guard.js';
import { CATEGORY_SLUGS } from './peka-prompt.js';
import groups from './sync/groups.js';
import { subgroupName } from './sync/subgroups.js';

const GROUP_NAMES = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const plain = (html) =>
  String(html || '')
    .replace(/<(br|\/p|\/li|\/h\d|\/tr)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();

/** Sitede gösterilen fiyat ve kargo metni (ürün sayfasıyla aynı). */
export function priceInfo(p) {
  if (isQuoteOnly(p)) return { price: QUOTE_LABEL, shipping: 'Fiyat teklifle verilir; sepete eklenemez. Ürün sayfasındaki "Fiyat teklifi al" formu, WhatsApp ya da telefonla teklif alınır.' };
  if (!isPriced(p.price)) return { price: 'Fiyat bilgisi yok (satışta değil)', shipping: '' };
  const n = Number(p.price);
  return { price: `${priceText(n)}${p.price_label ? ` (${p.price_label})` : ''}`, shipping: priceNote(n, { auto: isAutoPart(p) }) };
}

/** Stok metni (ürün sayfasıyla aynı). */
export function stockInfo(p) {
  if (isQuoteOnly(p)) return p.in_stock ? 'Satışta' : 'Şu an satışta değil';
  return p.in_stock && isPriced(p.price) ? 'Stokta' : 'Stokta yok';
}

/** Arama sonucu satırı (modele gönderilen kısa biçim). */
export function summaryOf(p) {
  const pi = priceInfo(p);
  return {
    name: p.name,
    brand: p.brand || undefined,
    code: shownCode(p),
    price: pi.price,
    shipping: pi.shipping || undefined,
    stock: stockInfo(p),
    category: GROUP_NAMES[p.group_slug] || undefined,
    slug: p.slug,
    url: `/urun/${p.slug}`,
  };
}

/** Ürün ayrıntısı (modele gönderilen biçim). now: kargoya veriliş tarihi hesabı için. */
export function detailOf(p, now = new Date()) {
  const s = summaryOf(p);
  const w = warrantyLine(p);
  const ship = p.in_stock && isPriced(p.price) && !isQuoteOnly(p) ? shipBySentence(now) : null;
  const specs = {};
  let n = 0;
  for (const [k, v] of Object.entries(p.attrs || {})) {
    if (n++ >= 40) break;
    specs[clip(k, 60)] = clip([].concat(v).join(', '), 200);
  }
  const desc = plain(p.short_html) || '';
  const body = plain(p.description_html);
  return {
    ...s,
    subcategory: p.subgroup ? subgroupName(p.group_slug, p.subgroup) || undefined : undefined,
    warranty: w ? `${w.strong} ${w.rest}` : undefined,
    ship_by: ship ? `${ship.lead} ${ship.date} ${ship.tail}` : undefined,
    specs,
    summary: desc ? clip(desc, 400) : undefined,
    description: clip(body, 1800),
  };
}

const COLS = 'id, sku, slug, source, name, brand, group_slug, subgroup, price, price_label, in_stock, quote_only, attrs, short_html, description_html';
const VISIBLE = `NOT pending AND (price > 0 OR quote_only) AND source <> 'replaced'`;

const SORT = { alaka: 'rec', ucuz: 'asc', pahali: 'desc' };
const priceArg = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(100_000_000, Math.floor(Number(v))) : 0);

/** search_products girdisi doğrulaması (saf). Dönüş: { q, opts } ya da { error }. */
export function searchArgs(input) {
  const q = clip(input?.query, 120);
  if (q.length < 2) return { error: 'Arama sözcüğü en az 2 karakter olmalı.' };
  const category = CATEGORY_SLUGS.includes(input?.category) ? input.category : '';
  const min = priceArg(input?.min_price);
  const max = priceArg(input?.max_price);
  return { q, opts: { page: 1, size: 8, sirala: SORT[input?.sort] || 'rec', grup: category, stok: input?.in_stock_only === true, fiyat: min || max ? `${min}-${max && max > min ? max : 0}` : '0-0' } };
}

export async function searchProductsTool(input) {
  const a = searchArgs(input);
  if (a.error) return { error: a.error };
  const page = await searchPage(a.q, a.opts).catch(() => null);
  const ids = (page?.rows || []).map((r) => r.id);
  if (!ids.length) return { total: 0, products: [], note: 'Bu aramayla sitede ürün bulunamadı. Farklı sözcükler deneyebilir ya da müşteriye sitede bulunmadığını söyleyebilirsin.' };
  const rows = await many(`SELECT ${COLS} FROM products WHERE id = ANY($1) AND ${VISIBLE}`, [ids]);
  const by = new Map(rows.map((r) => [r.id, r]));
  return { total: page.total, products: ids.filter((id) => by.has(id)).map((id) => summaryOf(by.get(id))) };
}

export async function getProductTool(input) {
  const slug = String(input?.slug || '').trim().replace(/^\/?urun\//, '').slice(0, 200);
  const code = String(input?.code || '').trim().slice(0, 80);
  let p = null;
  if (/^[a-z0-9-]{1,200}$/.test(slug)) p = await one(`SELECT ${COLS} FROM products WHERE slug = $1 AND ${VISIBLE}`, [slug]);
  if (!p && code) {
    // Teklif ürünlerinde müşteriye gösterilen kod "Marka MODEL" biçimindedir (lib/quote-only.js shownCode); iki biçim de bulunur.
    const alt = code.replace(/^(Honda|Yamaha|Tohatsu|Parsun|Suzuki)\s+/i, (m, b) => `${b.toUpperCase()}-`);
    p = await one(`SELECT ${COLS} FROM products WHERE (upper(sku) = upper($1) OR upper(sku) = upper($2)) AND ${VISIBLE} LIMIT 1`, [code, alt]);
  }
  if (!p) return { error: 'Ürün bulunamadı (sitede görünmüyor olabilir). search_products ile arayın.' };
  return detailOf(p);
}

/** Araç çağrısını çalıştırır. Dönüş: araç sonucu (JSON'a çevrilebilir nesne). */
export async function runTool(name, input) {
  if (name === 'search_products') return searchProductsTool(input);
  if (name === 'get_product') return getProductTool(input);
  return { error: 'Bilinmeyen araç.' };
}
