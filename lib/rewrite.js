// Özgün ürün açıklamaları. İki kaynak:
//  1) data/descriptions.json: elle yazılmış açıklamalar (ürün koduna göre). Her zaman önceliklidir.
//  2) ANTHROPIC_API_KEY tanımlıysa: kalan ürünler kaynak açıklamalarına sadık kalınarak yeniden yazılır. Kaynağı çok kısa olanlar ayrı
//     istemle kısa yazılır ve yayından önce denetlenir (lib/rewrite-short.js).
// Her iki durumda da kaynak metin (source_desc_html) saklanır; kaynakta açıklama değişirse ürün yeniden yazılır.
import { removedSkus } from './removed.js';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
// dekamarine.com ürünlerine özgü yazım notu (lib/sync/deka.js; atalarmarine.com'daki metinlerden farklı olsun).
import { dekaRewriteNote, dekaSystem, dekaLayoutProblem } from './sync/deka.js';
import sanitizeHtml from 'sanitize-html';
import { query, many } from './db.js';
import groups from './sync/groups.js';
import { SKU_IS, SKU_IN } from './sku-alias.js';
import { SUBGROUPS } from './sync/subgroups.js';
import { copiesSource } from './sync/karfo.js';
import { ENRICH_PROSE_MAX, REDO_PATTERN, SHORT_MAX, SHORT_SYSTEM, SHORT_SYSTEM_BRIEF, proseText, shortPrompt, shortProblem, shortRequest, tidyShort } from './rewrite-short.js';

const NOTE = '<p><strong>Liman kaydı yapılmaz.</strong></p>';
// Bağlantıya yalnızca elle yazılmış açıklamalarda (data/descriptions.json, ör. üreticinin teknik veri föyü) izin verilir:
// yalnızca https adresi (göreli ve "//" ile başlayan adresler de silinir), yeni sekmede açılır. Model çıktısında bağlantı silinir.
const clean = (html, links = false) =>
  sanitizeHtml(String(html || ''), {
    allowedTags: ['p', 'h2', 'h3', 'ul', 'li', 'strong', ...(links ? ['a'] : [])],
    allowedAttributes: links ? { a: ['href', 'target', 'rel'] } : {},
    allowedSchemes: ['https'],
    allowProtocolRelative: false,
    transformTags: links ? { a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener nofollow' }) } : {},
  }).trim();
const plainText = (html) => sanitizeHtml(String(html || '').replace(/<(br|\/p|\/li|\/h\d|\/tr)\s*\/?>/gi, '\n'), { allowedTags: [], allowedAttributes: {} }).replace(/[ \t ]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
const labels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));

/** Yeni metne, kaynakta bulunan zorunlu ibareyi ve açıklama görsellerini ekler. */
function compose(product, html, short, links = false) {
  const hasNote = String(product.source_desc_html).includes('Liman kaydı yapılmaz');
  const images = (String(product.source_desc_html).match(/<img[^>]+>/gi) || []).slice(0, 30).map((i) => `<p>${i}</p>`).join('');
  return {
    html: (hasNote ? NOTE : '') + clean(html, links).replace(/<p>(?:<strong>)?\s*Liman kaydı yapılmaz\.?\s*(?:<\/strong>)?<\/p>/gi, '') + images,
    short: (hasNote ? NOTE : '') + (short ? `<p>${sanitizeHtml(String(short).slice(0, 320), { allowedTags: [], allowedAttributes: {} })}</p>` : ''),
  };
}

// Görsel adresi: tırnaklı, tek tırnaklı ya da tırnaksız src.
const SRC_RE = /\ssrc\s*=\s*["']?([^"'\s>]+)/i;
/** Eski açıklamada olup yeni metinde bulunmayan görsel paragrafları (src'ye göre, tekrarsız; eski metindeki görsellerin hepsi). */
export function keptImages(oldHtml, newHtml) {
  const have = new Set((String(newHtml).match(/<img[^>]*>/gi) || []).map((t) => (SRC_RE.exec(t) || [])[1]).filter(Boolean));
  return (String(oldHtml || '').match(/<img[^>]*>/gi) || [])
    .filter((t) => {
      const src = (SRC_RE.exec(t) || [])[1];
      if (!src || have.has(src)) return false;
      have.add(src);
      return true;
    })
    .map((t) => `<p>${t}</p>`)
    .join('');
}

/** data/images.json: ürün koduna göre elle bulunmuş fotoğraflar (kaynakta fotoğrafı olmayan ya da bozuk olan ürünler için). */
export async function applyManualImages(log = () => {}) {
  let data;
  try {
    data = JSON.parse(await readFile(new URL('../data/images.json', import.meta.url), 'utf8'));
  } catch {
    return 0;
  }
  let applied = 0;
  for (const [sku, list] of Object.entries(data)) {
    const images = [].concat(list).filter((u) => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u)).slice(0, 6);
    if (!images.length) continue;
    const r = await query(
      `UPDATE products SET images = $2::jsonb, thumb = $3, photo_source = 'manual', updated_at = now()
        WHERE ${SKU_IS('$1')} AND images IS DISTINCT FROM $2::jsonb`,
      [sku, JSON.stringify(images), images[0]]
    );
    applied += r.rowCount;
  }
  if (applied) log(`Elle bulunan fotoğraflar ${applied} ürüne uygulandı.`);
  return applied;
}

/** data/descriptions.json içindeki açıklamaları uygular. Dosya ya da ürünün kaynak metni değişmediyse dokunmaz. */
export async function applyManualDescriptions(log = () => {}) {
  let data;
  try {
    data = JSON.parse(await readFile(new URL('../data/descriptions.json', import.meta.url), 'utf8'));
  } catch {
    return 0;
  }
  let applied = 0;
  for (const [sku, entry] of Object.entries(data)) {
    if (!entry?.html) continue;
    const hash = createHash('sha256').update(JSON.stringify(entry)).digest('hex');
    // Eski kodla yazılmış girdi (kodu değişen ürün, lib/sku-alias.js) aynı ürüne uygulanır.
    // Yerine yenisi eklenen eski ürün (source 'replaced') açıklamayla yeniden görünür yapılmaz.
    const rows = await many(`SELECT id, source_desc_html FROM products WHERE ${SKU_IS('$1')} AND source <> 'replaced' AND (rewritten = false OR rewrite_hash IS DISTINCT FROM $2)`, [sku, hash]);
    if (!rows.length && !(await many(`SELECT 1 FROM products WHERE ${SKU_IS('$1')} LIMIT 1`, [sku])).length) log(`Elle yazılmış açıklama için ürün bulunamadı: ${sku}`);
    for (const p of rows) {
      const out = compose(p, entry.html, entry.short, true);
      await query('UPDATE products SET description_html = $2, short_html = $3, rewritten = true, rewrite_hash = $4, rewrite_fail = 0, pending = false, updated_at = now() WHERE id = $1', [p.id, out.html, out.short, hash]);
      applied++;
    }
  }
  if (applied) log(`Elle yazılmış ${applied} ürün açıklaması uygulandı.`);
  return applied;
}

const SYSTEM = `Sen deneyimli bir Türkçe e-ticaret metin yazarısın. Sana verilen ürün bilgisinden pesinkaca.com için ürün açıklaması yazacaksın.
Kurallar:
- Mevcut açıklamaya sadık kal: yalnızca kaynakta bulunan bilgileri kullan. Yeni özellik, ölçü, kapasite, güç, garanti süresi, kullanım alanı ya da rakam uydurma. Emin olmadığın bilgiyi yazma. Kaynaktaki rakamları ve birimleri değiştirme.
- Metin özgün ve doğal olsun: kaynak cümleleri kopyalama, kendi cümlelerinle yeniden kur. Bir insanın yazdığı gibi yalın ve akıcı yaz; abartılı reklam dili, ünlem ve boş övgü kullanma.
- Arama motorları için ürün adını ve insanların arayacağı doğal ifadeleri metne doğal biçimde yerleştir; anahtar kelime yığma.
- Fiyat, kargo, stok, kampanya, hediye, telefon, mağaza ya da başka site adı ve bağlantı yazma. Kaynaktaki bozuk karakterleri (ör. harf yerine "?") düzelt.
- Kaynak çok kısaysa uydurmadan kısa yaz.
Çıktı biçimi (başka hiçbir şey yazma):
KISA: ürünü 1-2 cümlede anlatan, en fazla 300 karakterlik özet
---
HTML gövde: bir giriş paragrafı, ardından <h2> başlıklı 2-4 bölüm (ne işe yarar, öne çıkan özellikler <ul> ile, kaynakta varsa "Teknik bilgiler" <ul> ile). En fazla 350 kelime. Yalnızca p, h2, ul, li, strong etiketlerini kullan.`;

async function callModel(user, system = SYSTEM) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(90_000),
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': process.env.ANTHROPIC_VERSION || '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.REWRITE_MODEL || 'claude-haiku-5-5', max_tokens: Math.floor(Number(process.env.REWRITE_MAX_TOKENS)) > 0 ? Math.floor(Number(process.env.REWRITE_MAX_TOKENS)) : 4096, system, messages: [{ role: 'user', content: user }] }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(`API ${res.status}: ${body?.error?.message || ''}`), { status: res.status });
  const text = (body?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  if (!text) throw new Error('API boş yanıt döndü.');
  if (body.stop_reason && body.stop_reason !== 'end_turn') throw new Error(`Yanıt yarıda kesildi (${body.stop_reason}).`);
  return text;
}

// Kaynağın düz metin uzunluğu (etiketler atılmış): kısa/uzun ayrımı buna göre yapılır (lib/sync/run.js holdNew ile aynı ölçü).
// Eskiden ham HTML uzunluğuna bakılıyordu: yalnız "Teknik bilgiler" listesi olan ya da görselli kısa kaynaklar uzun istemle yazılıyordu.
export const PLAIN_LEN = (col) => `length(btrim(regexp_replace(${col}, '<[^>]+>', '', 'g'), E' \\t\\r\\n'))`;
// Açıklamadaki düzyazının (p paragrafları; "Liman kaydı yapılmaz" notu ve görsel paragrafları hariç) uzunluğu. proseText ile aynı ölçü.
export const PROSE_LEN = (col) =>
  `length(btrim(regexp_replace(regexp_replace(array_to_string(ARRAY(SELECT m[1] FROM regexp_matches(${col}, '<p>(.*?)</p>', 'g') AS m), ' '), '<[^>]+>', '', 'g'), 'Liman kaydı yapılmaz\\.?', '', 'g'), E' \\t\\r\\n'))`;
// Yeniden yazılmayan kaynaklar: KBK (kod/uyum metni bizim), teklif kataloğu (özgün metin), yerine yenisi eklenen eski ürünler.
const SKIP_SOURCES = "source NOT IN ('kbk', 'replaced', 'teklif')";

const posInt = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 && v !== '' && v != null ? Math.floor(Number(v)) : d);
/** Yeniden deneme kuralı (Emre'nin onayı, 2026-12-30): 3 denemede yazılamayan ürün REWRITE_RETRY_DAYS gün sonra yeniden sıraya girer,
 * en çok REWRITE_RETRY_MAX kez (her biri 3 deneme; sonsuz döngü ve API harcaması olmasın). */
export const retryPolicy = (env = process.env) => ({ days: Math.max(1, posInt(env.REWRITE_RETRY_DAYS, 7)), max: posInt(env.REWRITE_RETRY_MAX, 3) });

/** Elle yazılmış (data/descriptions.json) ve kaldırılmış (data/removed.json) ürün kodları: yazım bunlara dokunmaz. */
async function manualSkus() {
  let manual = [];
  try {
    manual = Object.keys(JSON.parse(await readFile(new URL('../data/descriptions.json', import.meta.url), 'utf8'))).map((s) => s.toUpperCase());
  } catch {
    /* dosya yoksa elle yazılmış açıklama yoktur */
  }
  // Kaldırılan ürünler (data/removed.json) yeniden yazılmaz: yazım ürünü görünür yapardı (pending = false).
  manual = manual.concat(await removedSkus());
  return manual;
}

/** 3 denemede yazılamayan ürünleri, son denemeden en az `days` gün sonra sayaç sıfırlanarak yeniden sıraya alır (en çok `max` kez). */
export async function retryStuck(manual, { days, max } = retryPolicy(), log = () => {}) {
  const r = await query(
    `UPDATE products SET rewrite_fail = 0, rewrite_retries = rewrite_retries + 1
      WHERE NOT rewritten AND rewrite_fail >= 3 AND rewrite_retries < $1 AND (rewrite_failed_at IS NULL OR rewrite_failed_at < now() - make_interval(days => $2::int))
        AND ${SKIP_SOURCES} AND rewrite_hash IS NULL AND NOT ${SKU_IN('$3::text[]')}`,
    [max, days, manual]
  );
  if (r.rowCount) {
    const capped = (await many(`SELECT count(*)::int AS n FROM products WHERE NOT rewritten AND rewrite_fail >= 3 AND rewrite_retries >= $1 AND ${SKIP_SOURCES} AND rewrite_hash IS NULL AND NOT ${SKU_IN('$2::text[]')}`, [max, manual]))[0]?.n ?? 0;
    log(`${r.rowCount} ürünün açıklaması ${days} gün sonra yeniden denenmek üzere sıraya alındı (deneme sınırına ulaşan: ${capped}).`);
  }
  return r.rowCount;
}

/**
 * Zenginleştirme sırası (Emre'nin onayı, 2026-12-30): daha önce kısa kaynaktan yazılmış, düzyazısı ENRICH_PROSE_MAX karakterden kısa
 * ürünler bir kez yeni kısa istemle yeniden yazılmak üzere işaretlenir (enrich_queued_at). İşaret bir daha kalkmaz; yazılınca ya da 3
 * denemede geçemeyince enriched_at dolar, ürün bir daha sıraya girmez. Elle yazılmış (rewrite_hash dolu ya da data/descriptions.json),
 * kaldırılmış, KBK/teklif/replaced ürünler girmez; karfoshop ürünleri girer. Yazılana kadar mevcut metin yayında kalır.
 */
export async function queueEnrichment(manual, log = () => {}) {
  const r = await query(
    `UPDATE products SET enrich_queued_at = now()
      WHERE rewritten AND rewrite_hash IS NULL AND enriched_at IS NULL AND enrich_queued_at IS NULL AND ${SKIP_SOURCES} AND source <> 'deka'
        AND NOT ${SKU_IN('$1::text[]')} AND ${PLAIN_LEN('source_desc_html')} <= ${SHORT_MAX} AND ${PROSE_LEN('description_html')} < ${ENRICH_PROSE_MAX}`,
    [manual]
  );
  if (r.rowCount) log(`${r.rowCount} kısa açıklama zenginleştirilmek üzere sıraya alındı.`);
  return r.rowCount;
}
let enrichScanAt = 0;

/** Sitedeki marka adları (başka marka denetimi için); 6 saatte bir yenilenir. */
let brandCache = { at: 0, list: [] };
async function siteBrands() {
  if (Date.now() - brandCache.at < 6 * 3600_000) return brandCache.list;
  const rows = await many("SELECT DISTINCT brand FROM products WHERE brand IS NOT NULL AND brand <> '' AND source <> 'replaced'");
  brandCache = { at: Date.now(), list: rows.map((r) => r.brand) };
  return brandCache.list;
}

/**
 * Sıradaki ürünleri yeniden yazar. Sıra: uzun kaynaklılar (bekleyenler önce; REWRITE_BATCH), kısa kaynaklılar (3 katı; stoktakiler ve
 * pahalılar önce), kısa bütçede yer kalırsa zenginleştirme sırasındakiler (stoktakiler ve pahalılar önce). API anahtarı yoksa hiçbir şey
 * yapmaz.
 */
export async function rewriteBatch(limit = Math.max(1, Number(process.env.REWRITE_BATCH) || 4), log = () => {}, { call = callModel } = {}) {
  if (!process.env.ANTHROPIC_API_KEY) return 0;
  // Elle yazılmış açıklaması olan ürünler atlanır. KBK ürünlerinin
  // açıklaması zaten bizim yazdığımız kod/uyum metnidir (lib/sync/kbk.js); yeniden yazımda uyum bilgisi uydurulmasın diye atlanır.
  // Teklif kataloğunun (teklif, dıştan takma motorlar) açıklaması zaten özgün metindir (data/marine-outboards.json); yeniden yazılmaz.
  const manual = await manualSkus();
  await retryStuck(manual, retryPolicy(), log);
  if (process.env.ENRICH !== '0' && Date.now() - enrichScanAt > 6 * 3600_000) {
    enrichScanAt = Date.now();
    await queueEnrichment(manual, log);
  }
  // karfoshop ürünleri (açıklaması yazılana kadar yalnız kısa ürün bilgisi gösterir) bekleyenlerden hemen sonra sıraya girer.
  // marintek.store ürünleri (binlerce, açıklaması birebir yayında) düşük öncelikli: diğer tüm ürünlerden sonra sıraya girer
  // (Emre'nin kararı, 2026-12-21); hız mevcut düzendir (5 dakikada REWRITE_BATCH ürün).
  const COLS = `id, sku, name, brand, group_slug, subgroup, attrs, source_desc_html, source, rewrite_error, (${PLAIN_LEN('source_desc_html')} <= ${SHORT_MAX}) AS is_short`;
  const WAITING = `rewritten = false AND rewrite_fail < 3 AND NOT ${SKU_IN('$2::text[]')} AND ${SKIP_SOURCES}`;
  const rows = await many(
    `SELECT ${COLS} FROM products WHERE ${WAITING} AND (${PLAIN_LEN('source_desc_html')} > ${SHORT_MAX} OR coalesce(hold_pending, pending))
      ORDER BY coalesce(hold_pending, pending) DESC, (rewrite_retries > 0), (source = 'marintek'), (source = 'bati'), (source = 'karfo') DESC, in_stock DESC, price DESC LIMIT $1`,
    [limit, manual]
  );
  // Açıklaması yazılana kadar gizli bekleyen ürün (hold_pending; sınırda düz metni 200 olan kaynak dahil) kısa kuyruğa girmez (NOT
  // pending): bu kuyrukta alınır, istemi düz metin uzunluğuna göre seçilir (kısaysa kısa istem + denetim) ve yazılınca açılır. Yalnız
  // yönetici gizlediği (admin_hidden) ürün alınmaz. Yalnız bu kuyruktan gelen ürünler açılır (pending = false), main'deki gibi.
  for (const r of rows) r.from_rows = true;
  // Ham HTML'i de kısa olmalı (eski ölçü): ham HTML'i uzun, düz metni kısa kaynaktan uzun istemle yazılmış metinler ("Öne çıkan
  // özellikler", "yer almaktadır" geçer) desene uyar; bunlar kaynağa döndürülmez (yalnız bir kez zenginleştirilebilir).
  // Denetimin yeni kurallarına uymayan, daha önce yazılmış kısa metinler kaynak metne döner ve yeniden sıraya girer (elle yazılanlar hariç).
  // karfoshop ürünlerinde (source='karfo') kaynak metin yayınlanmaz (Emre'nin kararı, 2026-12-28: "hepsi özgün"): bu ürünler kaynağa
  // döndürülmez (eşitleme, açıklama değişince ürünü kısa ürün bilgisiyle yeniden sıraya alır; lib/sync/karfo-apply.js).
  const redo = await query(
    `UPDATE products SET rewritten = false, rewrite_fail = 0, description_html = source_desc_html, short_html = '', updated_at = now()
      WHERE rewritten AND rewrite_hash IS NULL AND length(source_desc_html) <= ${SHORT_MAX} AND ${PLAIN_LEN('source_desc_html')} <= ${SHORT_MAX} AND source NOT IN ('kbk', 'replaced', 'teklif', 'karfo') AND source <> 'deka'
        AND NOT ${SKU_IN('$2::text[]')} AND (description_html || ' ' || short_html) ~* $1 AND NOT source_desc_html ~* $1`,
    [REDO_PATTERN, manual]
  );
  if (redo.rowCount) log(`${redo.rowCount} kısa açıklama yeniden yazılmak üzere sıraya alındı.`);
  // Kaynağı kısa ürünler: metin kısa ve ucuz olduğu için turda 3 kat alınır. Yalnız sitede görünenler; stoktakiler ve pahalılar önce.
  // Kaynağı boş ya da çok kısa olan ürün de buradadır: metin ad + marka + kategori + özelliklerden yazılır.
  // Yeniden denenen ürünler (rewrite_retries > 0) yeni ürünlerden sonra gelir. Fiyatı 0 olan ürün (satılmaz, sitede fiyatsız) API
  // harcamasın diye beklenir: fiyatı gelince bu kuyruğa girer (ham HTML'i uzun, düz metni kısa olanlar dahil; eskiden kısa kaynak için
  // de böyleydi).
  const shorts = await many(
    `SELECT ${COLS} FROM products WHERE ${WAITING} AND ${PLAIN_LEN('source_desc_html')} <= ${SHORT_MAX} AND NOT pending AND price > 0
      ORDER BY (rewrite_retries > 0), in_stock DESC, price DESC LIMIT $1`,
    [limit * 3, manual]
  );
  // Zenginleştirme: yalnız kısa bütçede yer kalırsa (yeni ve bekleyen ürünleri geciktirmez); stoktakiler ve pahalılar önce.
  const room = process.env.ENRICH === '0' ? 0 : limit * 3 - shorts.length;
  const enrich = room > 0
    ? await many(
        `SELECT ${COLS}, description_html AS old_html FROM products
          WHERE rewritten AND rewrite_hash IS NULL AND enrich_queued_at IS NOT NULL AND enriched_at IS NULL AND rewrite_fail < 3
            AND ${PLAIN_LEN('source_desc_html')} <= ${SHORT_MAX} AND ${PROSE_LEN('description_html')} < ${ENRICH_PROSE_MAX}
            AND NOT ${SKU_IN('$2::text[]')} AND ${SKIP_SOURCES} AND source <> 'deka' AND NOT pending AND price > 0
          ORDER BY in_stock DESC, price DESC LIMIT $1`,
        [room, manual]
      )
    : [];
  const brands = shorts.length || enrich.length ? await siteBrands() : [];
  let done = 0;
  let enriched = 0;
  let gaveUp = 0;
  for (const p of [...rows, ...shorts, ...enrich]) {
    const isEnrich = p.old_html !== undefined;
    const specs = Object.entries(p.attrs || {}).map(([k, v]) => `- ${k}: ${[].concat(v).join(', ')}`).join('\n');
    const user = `Ürün adı: ${p.name}\nKategori: ${labels[p.group_slug] || ''}\n${specs ? `Özellikler:\n${specs}\n` : ''}Kaynak açıklama:\n${plainText(p.source_desc_html).replace(/Liman kaydı yapılmaz\.?/g, '').slice(0, 6000)}`;
    const source = plainText(p.source_desc_html).replace(/Liman kaydı yapılmaz\.?/g, '').trim();
    const isShort = isEnrich || p.is_short; // seçimle aynı ölçüt (düz metin uzunluğu, SQL'de hesaplanır)
    const facts = isShort ? shortPrompt({ name: p.name, brand: p.brand, category: labels[p.group_slug], subcategory: (SUBGROUPS[p.group_slug] || []).find((x) => x.slug === p.subgroup)?.name, specs, source }) : '';
    try {
      // dekamarine ürünleri kendi düzeniyle (lib/sync/deka.js) ve zenginleştirmesiz kısa istemle yazılır (atalarmarine metinlerinden farklı).
      const out = isShort
        ? await call(dekaRewriteNote(p, shortRequest(facts, p.rewrite_error), true), dekaSystem(p, p.source === 'deka' ? SHORT_SYSTEM_BRIEF : SHORT_SYSTEM, true))
        : await call(dekaRewriteNote(p, user), dekaSystem(p, SYSTEM));
      const parts = out.split(/^\s*---\s*$/m);
      if (parts.length < 2) throw new Error('Yanıt beklenen biçimde değil.');
      const short = plainText(parts[0]).replace(/^\s*KISA:\s*/u, '');
      const body = clean(parts.slice(1).join('\n').trim().replace(/^```[a-z]*\s*|\s*```$/gi, ''));
      const html = isShort ? tidyShort(body) : body;
      if (plainText(html).length < (isShort ? 40 : 80)) throw new Error('Yanıt beklenen biçimde değil.');
      const problem = isShort ? shortProblem({ facts, source: `${specs}\n${source}`, name: p.name, text: `${short}\n${plainText(html)}`, html: p.source === 'deka' ? undefined : html, brands: brands.filter((b) => b !== p.brand) }) : '';
      if (problem) throw new Error(`Denetimden geçmedi: ${problem}`);
      // karfoshop metni birebir yayınlanmaz ("hepsi özgün"): kaynaktan 8 kelimelik dizi taşıyan metin kaydedilmez.
      if (p.source === 'karfo' && copiesSource(`${short}\n${html}`, p.source_desc_html)) throw new Error('Denetimden geçmedi: kaynaktan birebir cümle');
      if (p.source === 'deka' && copiesSource(`${short}\n${html}`, p.source_desc_html)) throw new Error('Denetimden geçmedi: kaynaktan birebir cümle (dekamarine)');
      if (dekaLayoutProblem(p, html)) throw new Error(`Denetimden geçmedi: ${dekaLayoutProblem(p, html)}`);
      const composed = compose(p, html, short);
      // Zenginleştirme yayındaki açıklama görsellerini asla düşürmez: eski metinde olup yenisinde olmayan görseller sona eklenir.
      if (isEnrich) {
        composed.html += keptImages(p.old_html, composed.html);
        // Zenginleştirme metni kısaltamaz: yeni düzyazı en az ENRICH_PROSE_MAX karakter ve yeni düz metin (görseller hariç) eskisinden kısa
        // değil. Aksi hâlde normal başarısızlık sayılır (mevcut metin kalır).
        const prose = [...proseText(composed.html)].length;
        const now = [...plainText(composed.html)].length;
        const before = [...plainText(p.old_html)].length;
        if (prose < ENRICH_PROSE_MAX || now < before) throw new Error(`Denetimden geçmedi: zenginleştirme metni kısaltıyor (düzyazı ${prose}, metin ${now} < ${before})`);
      }
      let saved;
      if (isEnrich) {
        // Zenginleştirme: yalnız metin hâlâ aynıysa (bu arada kaynak değişip yeniden yazılmadıysa, elle yazılmadıysa) kaydedilir.
        saved = await query(
          `UPDATE products SET description_html = $2, short_html = $3, enriched_at = now(), rewrite_fail = 0, rewrite_error = NULL, updated_at = now()
            WHERE id = $1 AND rewritten AND rewrite_hash IS NULL AND enriched_at IS NULL AND description_html = $4 AND source_desc_html = $5`,
          [p.id, composed.html, composed.short, p.old_html, p.source_desc_html]
        );
        enriched += saved.rowCount;
      } else {
        // Kısa kaynaklı ürünün görünürlüğüne (pending) dokunulmaz; yalnız açıklaması beklenen (uzun kaynaklı) ürün yazılınca açılır.
        // Yazım sürerken kaynak metin değiştiyse ya da ürün başka yoldan yazıldıysa sonuç kaydedilmez. Yeni kısa istemle yazılan metin
        // zaten zenginleştirilmiştir (enriched_at); uzun istemle yazılan metin de zenginleştirmeye girmez (sırada olsa bile).
        saved = await query(
          `UPDATE products SET description_html = $2, short_html = $3, rewritten = true, rewrite_hash = NULL, rewrite_fail = 0, rewrite_error = NULL, enriched_at = now(), ${p.from_rows ? 'pending = false, ' : ''}updated_at = now() WHERE id = $1 AND rewritten = false AND source_desc_html = $4`,
          [p.id, composed.html, composed.short, p.source_desc_html]
        );
        done += saved.rowCount;
      }
    } catch (err) {
      log(`Açıklama ${isEnrich ? 'zenginleştirilemedi' : 'yazılamadı'} (${p.sku}): ${err.message}`);
      // Yalnızca ürüne bağlı hatalar (biçim hatası, 400) sayılır. Anahtar, limit, sunucu ya da ağ sorununda
      // ürün cezalandırılmaz; tur bırakılır ve sonraki turda yeniden denenir.
      const productFault = (err.status === undefined && err.name !== 'TimeoutError' && err.name !== 'AbortError' && err.name !== 'TypeError') || err.status === 400;
      if (!productFault) break;
      // Red nedeni saklanır ve sonraki denemede modele söylenir (shortRequest); son başarısız deneme zamanı yeniden deneme kuralı içindir.
      // Zenginleştirmede 3. başarısız denemeden sonra ürün bırakılır (enriched_at dolar, mevcut metin kalır; bir daha denenmez).
      const r = await query(
        isEnrich
          ? `UPDATE products SET rewrite_error = $2, rewrite_failed_at = now(), rewrite_fail = CASE WHEN rewrite_fail + 1 >= 3 THEN 0 ELSE rewrite_fail + 1 END,
                    enriched_at = CASE WHEN rewrite_fail + 1 >= 3 THEN now() ELSE enriched_at END WHERE id = $1 RETURNING enriched_at IS NOT NULL AS gave_up`
          : 'UPDATE products SET rewrite_fail = rewrite_fail + 1, rewrite_error = $2, rewrite_failed_at = now() WHERE id = $1 RETURNING false AS gave_up',
        [p.id, String(err.message).slice(0, 300)]
      );
      if (r.rows[0]?.gave_up) gaveUp++;
    }
  }
  if (done) log(`${done} ürün açıklaması yeniden yazıldı.`);
  if (enriched || gaveUp) {
    const left = (await many('SELECT count(*)::int AS n FROM products WHERE rewritten AND enrich_queued_at IS NOT NULL AND enriched_at IS NULL'))[0]?.n ?? 0;
    log(`Zenginleştirme: ${enriched} kısa açıklama genişletildi${gaveUp ? `, ${gaveUp} ürün 3 denemede geçemedi (mevcut metin kaldı)` : ''}; sırada ${left}.`);
  }
  return done + enriched;
}
