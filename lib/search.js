// Site araması: ürün adı, markası, kodu ve kategori adları üzerinde (Türkçe harfler ve büyük/küçük harf farkı gözetilmez).
// - Eş anlamlı/yazım tablosu (lib/search-words.js): makine/makina, jeneratör/jenaratör, dalgıç/dalgic, motopomp/moto pomp …
// - Basit kök toleransı: "pompası/pompalar/pompaları" → "pompa" ("pompalı" sıfat olarak kalır).
// - Alaka puanı: tüm kelimeler adda > kelime başı/tam kelime eşleşmesi > marka/kategori eşleşmesi; stokta olan öne geçer.
//   Fiyat alaka ölçütü değildir (kullanıcı fiyata göre sıralamayı seçerse o uygulanır).
// - Sonuç yoksa: yazım hatası toleransı (pg_trgm varsa) → kelimelerin bir kısmını içeren en yakın sonuçlar.
// Kullanıcı girdisi SQL metnine girmez; her değer parametredir.
import { many, one } from './db.js';
import { memoize } from './memo.js';
import { isAutoPart } from './shipping.js';
import groups from './sync/groups.js';
import { SUBGROUPS } from './sync/subgroups.js';
import { pageInfo, bandRange } from './rows.js';
import { SYNONYMS, PHRASES, STOPWORDS, SUFFIXES, PART_GROUPS, PART_WORDS } from './search-words.js';
import { codeShownOf } from './quote-only.js';

// 'I' de açıkça 'i' yapılır: veritabanı tr_TR yerel ayarındaysa lower('I') = 'ı' olur ve JS ile eşleşmez.
// db/schema.sql pk_fold() aynı eşlemeyi kullanır (testle denetlenir).
export const FOLD_FROM = 'ıİIişŞğĞüÜöÖçÇâÂîÎûÛ';
export const FOLD_TO = 'iiiissgguuoocc' + 'aaiiuu';
// Veritabanındaki translate(...) ile aynı eşleme: önce Türkçe harfler sadeleşir, sonra küçük harfe çevrilir.
export const fold = (s) => {
  let out = String(s || '');
  for (let i = 0; i < FOLD_FROM.length; i++) out = out.split(FOLD_FROM[i]).join(FOLD_TO[i]);
  return out.toLowerCase();
};

/** Arama terimleri (kategori içi arama): en fazla 6 kelime, her biri 1-40 karakter; LIKE özel karakterleri kaçırılır. */
export function searchTerms(q) {
  return fold(String(q || '').slice(0, 120))
    .split(/[^a-z0-9.,/-]+/)
    .map((t) => t.replace(/[.,/-]+$/g, '').slice(0, 40))
    .filter((t) => t.length >= 2 || /\d/.test(t))
    .slice(0, 6)
    .map((t) => t.replace(/[\\%_]/g, '\\$&'));
}

/** Kelime kökü: çekim eki atılır (kök en az 4 harf; "-sı/-su" iyelik ekinde ünlüyle biten 3 harf: akü+sü). Rakamlı kelimeye dokunulmaz. */
export function stemWord(t) {
  const w = String(t || '');
  if (/[^a-z]/.test(w) || w.length < 5) return w;
  for (const s of SUFFIXES) {
    if (!w.endsWith(s)) continue;
    let r = w.slice(0, -s.length);
    // Tek ünlü eki "-l"den sonra atılmaz: "pompalı/jeneratörlü" sıfattır (pompa/jeneratör değil).
    if ((s === 'i' || s === 'u') && r.endsWith('l')) continue;
    const ok = r.length >= 4 || (r.length === 3 && (s === 'si' || s === 'su') && /[aeiou]$/.test(r));
    if (!ok) continue;
    // Ünsüz yumuşaması: bıçağı → "bicag" → "bica" (bıçak ve bıçağı ikisi de bulunur).
    if (/[aeiou]g$/.test(r) && r.length >= 5) r = r.slice(0, -1);
    return r;
  }
  return w;
}

const SYN = new Map();
for (const row of SYNONYMS) for (const v of row) SYN.set(v, row);

/** Bir kelimenin aranacak biçimleri: kök, eş anlamlılar ve önek olarak eşleşen eş anlamlılar (jenaratorlu → jeneratorlu …). */
export function variantsOf(term) {
  const st = stemWord(term);
  const out = new Set([st]);
  for (const w of [st, term]) {
    if (SYN.has(w)) for (const v of SYN.get(w)) out.add(v);
    for (const [v, row] of SYN) {
      if (v.length >= 5 && w.startsWith(v) && w !== v) {
        const rest = stemWord(w).slice(v.length);
        for (const x of row) out.add(x + rest);
      }
    }
  }
  // Başka bir biçimin içinde geçen biçim gereksizdir ("makina" varken "makinasi" aranmaz).
  const list = [...out].filter((v) => v.length >= 2 || /\d/.test(v));
  return list.filter((v) => !list.some((o) => o !== v && v.includes(o))).slice(0, 8);
}

/** Sorguyu kelimelere ayırır: [{ term, variants, short }]. short: 3 harf ve altı, rakamsız (yalnız kelime başında eşleşir). */
export function parseQuery(q) {
  let s = fold(String(q || '').slice(0, 120)).replace(/\s+/g, ' ').trim();
  for (const [re, to] of PHRASES) s = s.replace(re, to);
  let words = s.split(/[^a-z0-9.,/-]+/).map((t) => t.replace(/^[.,/-]+|[.,/-]+$/g, '').slice(0, 40)).filter((t) => t.length >= 2 || /\d/.test(t));
  const kept = words.filter((t) => !STOPWORDS.has(t));
  if (kept.length) words = kept;
  words = [...new Set(words)].slice(0, 6);
  return words.map((term) => ({ term, variants: variantsOf(term), short: term.length <= 3 && !/\d/.test(term) }));
}

const likeEsc = (v) => v.replace(/[\\%_]/g, '\\$&');
const reEsc = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const B = '(^|[^a-z0-9])'; // kelime başı
const WORD_END = '(lari|leri|lar|ler|si|su|i|u)?([^a-z0-9]|$)'; // tam kelime (çekim ekiyle)
const HEAD_END = '(lari|leri|si|su|i|u)([^a-z0-9]|$)'; // iyelik ekli tam kelime (tamlamanın başı)

// Kategori adları (katlanmış): bir kelime kategori ya da alt kategori adında kelime başında geçiyorsa o kategorideki ürünler de bulunur.
const GROUP_NAMES = groups.map((g) => ({ slug: g.slug, name: g.name, f: fold(g.name) }));
const SUB_NAMES = Object.entries(SUBGROUPS).flatMap(([g, list]) => list.map((s) => ({ key: `${g}/${s.slug}`, f: fold(s.name) })));
export const groupName = (slug) => GROUP_NAMES.find((g) => g.slug === slug)?.name || '';

/** Kelimenin geçtiği kategoriler (grup slug'ları) ve alt kategoriler ("grup/alt"). */
export function categoryHits(variants) {
  const res = variants.map((v) => new RegExp(B + reEsc(v)));
  return {
    groups: GROUP_NAMES.filter((g) => res.some((r) => r.test(g.f))).map((g) => g.slug),
    subs: SUB_NAMES.filter((s) => res.some((r) => r.test(s.f))).map((s) => s.key),
  };
}

// Ürün metni (ad + marka + kod) ve ad: db/schema.sql'deki trigram indeksiyle aynı ifade (indeks kullanılabilsin).
const HAY_EXPR = "pk_fold(name || ' ' || coalesce(brand, '') || ' ' || sku)";
// Katlanmış metin (h) satır başına bir kez hesaplanır; ad ve marka onun parçalarıdır (translate harf sayısını değiştirmez).
const MAT = { HAY: 'h', NAME: 'left(h, length(name))', BRAND: "substr(h, length(name) + 2, length(coalesce(brand, '')))" };
const ORDERS = {
  rec: 'sc DESC, in_stock DESC, length(name), name, id',
  // Fiyatı gösterilmeyen teklif ürünleri (lib/quote-only.js) fiyat sıralamalarında en sonda.
  asc: 'quote_only, price ASC, id',
  desc: 'quote_only, price DESC, id',
  az: 'name, id',
};
export const MATCH_CAP = 2400; // bir aramada en çok bu kadar ürün sıralanır (10 sayfa)

/**
 * Eşleşme sorgusu (testler için dışa açık). mode: strict (tüm kelimeler), fuzzy (yazım hatası toleranslı, pg_trgm), loose
 * (kelimelerden en az biri). Dönen satırlar: id, g (grup), s (stok), p (fiyat), sc (puan).
 */
export function buildMatchSql(parsed, { mode = 'strict', sort = 'rec', indexed = true } = {}) {
  // Puan ve kelime sayımı katlanmış metin (h) üzerinden hesaplanır: katlama satır başına bir kez yapılır. Aday süzgeci indeks
  // varsa indeks ifadesiyle (HAY_EXPR) yazılır; böylece trigram indeksi kullanılır ve yalnız aday satırlar puanlanır.
  const { HAY, NAME, BRAND } = MAT;
  const params = [];
  const p = (v) => (params.push(v), `$${params.length}`);
  const parts = parsed.some((t) => PART_WORDS.some((w) => t.term.startsWith(w)));
  const conds = []; // h üzerinde
  const pre = []; // indeks ifadesi üzerinde (aday süzgeci)
  const score = [];
  const nameAll = [];
  const fuzzyOk = (t) => mode === 'fuzzy' && !t.short && t.term.length >= 4 && !/\d/.test(t.term);
  parsed.forEach((t) => {
    const cat = categoryHits(t.variants);
    const like = t.variants.map((v) => `%${likeEsc(v)}%`);
    const ws = t.variants.map((v) => B + reEsc(v));
    const ww = t.variants.map((v) => B + reEsc(v) + WORD_END);
    // Kategori koşulları tek tek yazılır (grup/alt grup indeksi trigram indeksiyle birlikte BitmapOr olarak kullanılabilsin).
    const catCond = [
      ...cat.groups.map((g) => `group_slug = ${p(g)}`),
      ...cat.subs.map((k) => { const [g, sub] = k.split('/'); return `(group_slug = ${p(g)} AND subgroup = ${p(sub)})`; }),
    ];
    const wsA = p(ws);
    const likeA = t.short ? '' : p(like);
    const termP = fuzzyOk(t) ? p(t.term) : '';
    // Süzgeç (h): ANY ile katlanmış metin bir kez hesaplanır.
    const cond = [t.short ? `${HAY} ~ ANY(${wsA})` : `${HAY} LIKE ANY(${likeA})`, ...catCond, ...(termP ? [`${termP} <% ${HAY}`] : [])].join(' OR ');
    conds.push(`(${cond})`);
    // Aday süzgeci (indeks): her biçim ayrı koşul (BitmapOr).
    // Parametreler yalnız kullanılırsa eklenir (kullanılmayan parametrenin türü belirlenemez).
    pre.push(() => {
      const hayPre = t.short ? ws.map((r) => `${HAY_EXPR} ~ ${p(r)}`) : like.map((l) => `${HAY_EXPR} LIKE ${p(l)}`);
      return `(${[...hayPre, ...catCond, ...(termP ? [`${termP} <% ${HAY_EXPR}`] : [])].join(' OR ')})`;
    });
    const inName = t.short ? `${NAME} ~ ANY(${wsA})` : `${NAME} LIKE ANY(${likeA})`;
    nameAll.push(inName);
    score.push(
      `(CASE WHEN ${inName} THEN 6 ELSE 0 END)`,
      `(CASE WHEN ${NAME} ~ ANY(${wsA}) THEN 5 ELSE 0 END)`,
      `(CASE WHEN ${NAME} ~ ANY(${p(ww)}) THEN 8 ELSE 0 END)`,
      // Tamlama başı: "su pompası", "ilaçlama pompası" (iyelik eki) ürünün kendisidir; "pompa invertörü"nde pompa niteleyicidir.
      `(CASE WHEN ${NAME} ~ ANY(${p(t.variants.map((v) => B + reEsc(v) + HEAD_END))}) THEN 5 ELSE 0 END)`,
      `(CASE WHEN ${BRAND} ~ ANY(${wsA}) THEN 4 ELSE 0 END)`,
      catCond.length ? `(CASE WHEN ${catCond.join(' OR ')} THEN 4 ELSE 0 END)` : '0',
    );
    if (mode === 'loose') score.push(`(CASE WHEN ${cond} THEN 25 ELSE 0 END)`);
    if (termP) score.push(`(word_similarity(${termP}, ${HAY}) * 10)`);
  });
  score.push(`(CASE WHEN ${nameAll.join(' AND ')} THEN 30 ELSE 0 END)`);
  score.push(`(CASE WHEN ${NAME} LIKE ANY(${p(parsed[0].variants.map((v) => `${likeEsc(v)}%`))}) THEN 4 ELSE 0 END)`);
  score.push('(CASE WHEN in_stock THEN 6 ELSE 0 END)');
  if (!parts) score.push(`(CASE WHEN group_slug = ANY(${p(PART_GROUPS)}) THEN -6 ELSE 0 END)`);
  // Gevşek arama: kelimelerin en az biri (3 ve daha çok kelimede en az n-1 tanesi) bulunmalı; OR ön süzgeci indeksi kullanır.
  const need = mode === 'loose' ? Math.max(1, conds.length - 1) : 0;
  // Kısa kelimeler (≤3 harf) trigram indeksiyle aranamaz: gevşek aramada aday süzgecine, sonucu değiştirmiyorsa katılmaz.
  const longIdx = parsed.map((t, i) => (t.short ? -1 : i)).filter((i) => i >= 0);
  const useIdx = mode === 'loose' && longIdx.length && parsed.length - longIdx.length < need ? longIdx : parsed.map((_, i) => i);
  const join = mode === 'loose' ? ' OR ' : ' AND ';
  const where = useIdx.map((i) => conds[i]).join(join);
  const preWhere = indexed ? useIdx.map((i) => pre[i]()).join(join) : '';
  const enough = need > 1 ? `(${conds.map((c) => `(CASE WHEN ${c} THEN 1 ELSE 0 END)`).join(' + ')}) >= ${need}` : 'true';
  const cols = `id, group_slug AS g, in_stock AS s, price::float8 AS p, quote_only AS q, (${score.join(' + ')})::float8 AS sc`;
  const tail = `ORDER BY ${ORDERS[sort] || ORDERS.rec} LIMIT ${MATCH_CAP}`;
  const base = 'SELECT id, name, brand, group_slug, subgroup, in_stock, price, quote_only, ' + HAY_EXPR + ' AS h FROM products WHERE (price > 0 OR quote_only) AND NOT pending';
  const sql = indexed
    ? `WITH f AS MATERIALIZED (${base} AND (${preWhere}))
      SELECT ${cols} FROM f WHERE ${enough}
      ${tail}`
    : `WITH f AS MATERIALIZED (${base})
      SELECT ${cols} FROM f WHERE (${where}) AND ${enough}
      ${tail}`;
  return { sql, params };
}

// pg_trgm kurulu mu (yazım hatası toleransı) ve trigram indeksi var mı? 10 dk saklanır; okunamazsa ikisi de yok sayılır.
let trgm = { at: 0, ext: false, idx: false };
async function trgmState() {
  if (Date.now() - trgm.at < 600_000) return trgm;
  const r = await one(`SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') AS ext,
      EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'products_search_trgm') AS idx`).catch(() => null);
  trgm = { at: Date.now(), ext: Boolean(r?.ext), idx: Boolean(r?.ext && r?.idx) };
  return trgm;
}

async function runMatch(key) {
  const [parsed, sort] = JSON.parse(key);
  const tg = await trgmState();
  const indexed = tg.idx;
  const strict = buildMatchSql(parsed, { mode: 'strict', sort, indexed });
  let rows = await many(strict.sql, strict.params);
  let mode = 'strict';
  if (!rows.length && tg.ext && parsed.some((t) => !t.short && t.term.length >= 4 && !/\d/.test(t.term))) {
    const f = buildMatchSql(parsed, { mode: 'fuzzy', sort, indexed });
    rows = await many(f.sql, f.params).catch(() => []);
    mode = 'fuzzy';
  }
  if (!rows.length && parsed.length > 1) {
    const l = buildMatchSql(parsed, { mode: 'loose', sort, indexed });
    rows = await many(l.sql, l.params);
    mode = 'loose';
  }
  // Saçar koduna geçmiş ürünün eski (Atalar) kodu da ürünü bulur (sku_aliases, yalnız aynı ürün kalanlar): tek parçalı arama, önek/ek
  // işaretleri yok sayılır; sonuç başa gelir.
  if (parsed.length === 1) {
    const old = await many(
      `SELECT p.id, p.group_slug AS g, p.in_stock AS s, p.price::float8 AS p, p.quote_only AS q FROM sku_aliases a JOIN products p ON p.id = a.product_id
        WHERE a.source = 'sacar' AND regexp_replace(a.old_key, '[^A-Z0-9]', '', 'g') = regexp_replace(upper($1), '[^A-Z0-9]', '', 'g') AND p.price > 0 AND NOT p.pending`,
      [parsed[0].term]
    ).catch(() => []);
    if (old.length) {
      const have = new Set(rows.map((r) => r.id));
      rows = [...old.filter((r) => !have.has(r.id)), ...rows];
      if (mode !== 'strict' && rows.length === old.length) mode = 'strict';
    }
  }
  // Bellekte küçük tutulur: yalnız kimlik, grup, stok, fiyat, teklif ürünü mü.
  return { mode: rows.length ? mode : 'strict', capped: rows.length >= MATCH_CAP, list: rows.map((r) => [r.id, r.g, r.s, Number(r.p), Boolean(r.q)]) };
}
// Aynı arama 60 sn süreç içinde saklanır (sayfalar ve kategori çipleri aynı eşleşmeyi kullanır).
const cachedMatch = memoize(runMatch, { ttlMs: 60_000, max: 60 });
const SORTS = Object.keys(ORDERS);
function match(q, sort = 'rec') {
  const parsed = parseQuery(q);
  if (!parsed.length) return Promise.resolve({ mode: 'strict', capped: false, list: [] });
  return cachedMatch(JSON.stringify([parsed, SORTS.includes(sort) ? sort : 'rec']));
}

const toRow = (r) => ({ id: r.id, sku: r.sku, name: r.name, price: Number(r.price), inStock: r.in_stock, group: r.group_slug, slug: r.slug, thumb: r.thumb, label: r.price_label, auto: isAutoPart(r), rc: Number(r.review_count) || 0, ra: r.review_avg === null || r.review_avg === undefined ? null : Number(r.review_avg), ...(r.quote_only ? { quote: true } : {}), ...(r.source === 'teklif' ? { codeShown: codeShownOf(r) } : {}) });
async function details(ids) {
  if (!ids.length) return [];
  const rows = await many('SELECT id, sku, name, price, in_stock, group_slug, slug, thumb, review_count, review_avg, price_label, source, quote_only FROM products WHERE (price > 0 OR quote_only) AND NOT pending AND id = ANY($1)', [ids]);
  const by = new Map(rows.map((r) => [r.id, r]));
  return ids.filter((id) => by.has(id)).map((id) => toRow(by.get(id)));
}

/**
 * Arama sayfası: { total, stockCount, capped, mode, groups: [{ slug, name, n }], rows, page, pages }. Sayfa yoksa null.
 * opts: { page, sirala, fiyat, grup, stok, size }. Grup çipleri fiyat/stok süzgecinden sonraki dağılımdır (grup süzgeci hariç).
 */
export async function searchPage(q, { page = 1, sirala = 'rec', fiyat = '0-0', grup = '', stok = false, size } = {}) {
  const m = await match(q, sirala);
  const [min, max] = bandRange(fiyat);
  // Fiyat aralığı seçilince teklif ürünleri (fiyatsız, r[4]) listelenmez.
  const banded = m.list.filter((r) => r[3] >= min && (!max || r[3] < max) && (!(min || max) || !r[4]) && (!stok || r[2]));
  const counts = new Map();
  for (const r of banded) counts.set(r[1], (counts.get(r[1]) || 0) + 1);
  const chips = [...counts].map(([slug, n]) => ({ slug, name: groupName(slug), n })).filter((c) => c.name).sort((a, b) => b.n - a.n);
  const list = grup ? banded.filter((r) => r[1] === grup) : banded;
  const info = pageInfo(list.length, page, size);
  if (!info.exists) return null;
  const rows = await details(list.slice(info.offset, info.offset + info.size).map((r) => r[0]));
  return { total: list.length, stockCount: list.filter((r) => r[2]).length, capped: m.capped, mode: m.mode, groups: chips, rows, page: info.page, pages: info.pages };
}

/** Eski arayüz: ilk `limit` sonuç (alaka sırasıyla). */
export async function searchProducts(q, limit = 300) {
  const m = await match(q);
  return details(m.list.slice(0, Math.max(1, Math.min(500, Number(limit) || 300))).map((r) => r[0]));
}

/** Yazarken öneri: en çok 6 ürün (ad, küçük görsel, fiyat, adres) ve sonuçların en çok dağıldığı 3 kategori. */
export async function suggest(q) {
  const m = await match(q);
  const products = (await details(m.list.slice(0, 6).map((r) => r[0]))).map((r) => ({ name: r.name, slug: r.slug, thumb: r.thumb || '', price: r.price, ...(r.quote ? { quote: true } : {}) }));
  const counts = new Map();
  for (const r of m.list) counts.set(r[1], (counts.get(r[1]) || 0) + 1);
  const categories = [...counts].map(([slug, n]) => ({ slug, name: groupName(slug), n })).filter((c) => c.name).sort((a, b) => b.n - a.n).slice(0, 3);
  return { products, categories, total: m.list.length, capped: m.capped };
}
