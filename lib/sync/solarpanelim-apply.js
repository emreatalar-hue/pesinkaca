// solarpanelim.com fiyatlarının eşitlemeye uygulanması (syncAll içinde; sayfa okumaz). Lexron / Soleron / Pantec / Chisage / Deye ürünlerimiz
// son geçerli taramayla eşlenir (lib/sync/solarpanelim.js matchSolarpanelim); eşlenenlerin fiyatı `sd` haritasına yazılır. `sd`'de en önce
// solardepo vardır; solarpanelim onun üzerine yazar, sonraki kaynaklar (dalle, irhaltarim, marintek, Saçar) dolu anahtarı ezmez; ayrıca
// run.js Saçar'dan sonra ve son fiyat yazımından hemen önce solarpanelim fiyatlarını yeniden koyar (owned). Stok kaynağından kalır.
// - Eşlenen ürün bu taramada yoksa (solarpanelim listeden kaldırdı) ürün kendi kaynağının fiyatına döner (solardepo eşlemesi varsa o,
//   yoksa ürünün kaynağı); günlükte listelenir.
// - Son geçerli tarama SOLARPANELIM_MAX_AGE_DAYS günden (8) eskiyse uygulanmaz: tüm ürünler kendi kaynak fiyatına döner (UYARI).
// - Eşleşme önceki turun yarısının altına düştüyse (en az 10 eşleşmeden; sayfa biçimi değişmiş olabilir) ya da uygulama hata verirse:
//   önceki turda eşlenmiş ürünlerin mevcut fiyatı sabitlenir (kaynaklar ezemez), eşleme listesi korunur.
import { many, one } from '../db.js';
import { matchSolarpanelim, planSolarpanelim, spMaxAgeDays, BRANDS } from './solarpanelim.js';
import { lastDoneScan } from './solarpanelim-store.js';

const pinOf = (row) => (Number(row?.price) > 0 ? { price: Number(row.price), listPrice: row.list_price == null ? null : Number(row.list_price) } : null);

/** Önceki eşlemenin ürünlerinde mevcut fiyatı sabitler: Map(BÜYÜK KOD → { price, listPrice }). */
export function keepLastSolarpanelim(prevMatched, existing) {
  const out = new Map();
  for (const k of Object.keys(prevMatched || {})) {
    const p = pinOf(existing.get(k.toUpperCase()));
    if (p) out.set(k.toUpperCase(), p);
  }
  return out;
}

/**
 * Karar (saf). scan: son geçerli tarama { id, finished_at, items } ya da null; ours: [{ sku, name, brand, mpn }]; existing: Map(BÜYÜK KOD →
 * { price, list_price }); prevMatched: önceki turun { BİZİM KOD: solarpanelim kodu }.
 * Dönüş: { mode: 'yok' | 'eski' | 'geçersiz' | 'uygulandı', owned: Map, matched, report, lines }.
 */
export function decideSolarpanelim({ scan, ours, existing, prevMatched = {}, now = new Date(), maxAgeDays = spMaxAgeDays(), manual } = {}) {
  const lines = [];
  const prevN = Object.keys(prevMatched || {}).length;
  if (!scan || !Array.isArray(scan.items)) {
    lines.push('solarpanelim: henüz geçerli tarama yok; fiyatlar kaynaklarından.');
    return { mode: 'yok', owned: new Map(), matched: {}, report: { scanId: null }, lines };
  }
  const ageDays = (now.getTime() - new Date(scan.finished_at).getTime()) / 86400_000;
  if (ageDays > maxAgeDays) {
    lines.push(`UYARI solarpanelim: son geçerli tarama #${scan.id} ${Math.floor(ageDays)} gün önce (${maxAgeDays} günden eski); uygulanmadı, eşlenen ${prevN} ürün kendi kaynak fiyatına döndü. Taramayı kontrol edin.`);
    return { mode: 'eski', owned: new Map(), matched: {}, report: { scanId: scan.id, stale: true }, lines };
  }
  const m = matchSolarpanelim(ours, scan.items, manual);
  if (prevN >= 10 && m.matches.size < prevN * 0.5) {
    const owned = keepLastSolarpanelim(prevMatched, existing);
    lines.push(`UYARI solarpanelim: yalnız ${m.matches.size} ürün eşlendi (önceki tur ${prevN}); sayfa biçimi değişmiş olabilir. Bu turda uygulanmadı; önceki eşlemenin ${owned.size} ürününün fiyatı olduğu gibi korundu.`);
    return { mode: 'geçersiz', owned, matched: prevMatched, report: { scanId: scan.id, invalid: true, matched: m.matches.size, prev: prevN }, lines };
  }
  const plan = planSolarpanelim({ matches: m.matches, existing });
  const unsure = new Set([...m.ambiguous, ...m.brandMismatch].map((a) => a.sku));
  const lost = Object.keys(prevMatched || {}).filter((k) => !plan.matched[k.toUpperCase()] && existing.has(k.toUpperCase()));
  // Listeden kalkanlar ile eşleşmesi belirsizleşenler ayrı yazılır (ikisi de kendi kaynak fiyatına döner).
  const delisted = lost.filter((k) => !unsure.has(k.toUpperCase()));
  const nowUnsure = lost.filter((k) => unsure.has(k.toUpperCase()));
  const perBrand = {};
  for (const t of scan.items) perBrand[String(t.brand).toLowerCase()] = (perBrand[String(t.brand).toLowerCase()] || 0) + 1;
  const report = {
    scanId: scan.id,
    scanAt: scan.finished_at,
    listed: scan.items.length,
    perBrand,
    ours: ours.length,
    matched: m.matches.size,
    ...plan.counts,
    ambiguous: m.ambiguous.slice(0, 100),
    brandMismatch: m.brandMismatch.slice(0, 100),
    unmatched: m.unmatched.slice(0, 300),
    unmatchedTheirs: m.unmatchedTheirs.length,
    delisted: delisted.slice(0, 100),
    nowUnsure: nowUnsure.slice(0, 100),
    twins: m.twins.slice(0, 100),
    warnings: plan.warnings,
  };
  const few = (a, n = 8) => a.slice(0, n).join('; ');
  lines.push(
    `solarpanelim: tarama #${scan.id} (${new Date(scan.finished_at).toISOString()}), ${scan.items.length} ürün; bizim ${ours.length} ürünümüzden ${m.matches.size} eşlendi ` +
      `(${plan.counts.byCode} kodla, ${plan.counts.byName} adla, ${plan.counts.byHand} elle); ${plan.counts.applied} ürünün fiyatı solarpanelim'den (${plan.counts.changed} değişti)` +
      `${plan.counts.unpriced ? `; fiyatı okunamayan ${plan.counts.unpriced}` : ''}${plan.counts.odd ? `; şüpheli fiyat nedeniyle yazılmayan ${plan.counts.odd}` : ''}` +
      `; eşlenmeyen ${m.unmatched.length}, solarpanelim'de karşılığı bulunmayan ${m.unmatchedTheirs.length}.`
  );
  if (m.ambiguous.length) lines.push(`solarpanelim: belirsiz olduğu için eşlenmeyen ${m.ambiguous.length} (sahibin incelemesine): ${few(m.ambiguous.map((a) => `${a.sku} — ${a.why}`))}.`);
  if (m.brandMismatch.length) lines.push(`solarpanelim: kod tutup marka tutmadığı için eşlenmeyen ${m.brandMismatch.length}: ${few(m.brandMismatch.map((a) => `${a.sku} — ${a.why}`))}.`);
  if (plan.warnings.length) lines.push(`UYARI solarpanelim: ${few(plan.warnings, 10)}.`);
  if (m.twins.length) lines.push(`solarpanelim: farklı fiyatlı ikiz listelemesi (ep_ önekli / öneksiz) olan ${m.twins.length} üründe birebir kodlu listeleme kullanıldı: ${few(m.twins.map((t) => `${t.sku}: ${t.used} ${t.prices[0]} (diğeri ${t.other} ${t.prices[1]})`))}.`);
  if (nowUnsure.length) lines.push(`solarpanelim: önceki turda eşlenip bu turda eşleşmesi belirsizleşen ${nowUnsure.length} ürün kendi kaynak fiyatına döndü: ${nowUnsure.slice(0, 10).join(', ')}.`);
  if (delisted.length) lines.push(`solarpanelim: listede artık bulunmayan ${delisted.length} ürün kendi kaynak fiyatına döndü: ${delisted.slice(0, 10).join(', ')}.`);
  return { mode: 'uygulandı', owned: plan.prices, matched: plan.matched, report, lines };
}

/** Sitedeki beş markanın ürünleri (teklif ürünleri, değiştirilmiş ve kaldırılmış ürünler hariç). */
export async function ourBrandRows(removed = new Set()) {
  const re = `(^|[^a-z])(${BRANDS.join('|')})([^a-z]|$)`;
  const rows = await many(
    `SELECT sku, name, brand, mpn FROM products WHERE source <> 'replaced' AND NOT quote_only AND (lower(coalesce(brand, '')) ~ $1 OR lower(name) ~ $1)`,
    [re]
  );
  return rows.filter((r) => !removed.has(String(r.sku).toUpperCase()));
}

/**
 * Eşitlemede çağrılır: kararı verir, `sd`'ye yazar, stats.solarpanelim / stats.solarpanelimMatched'i doldurur, günlüğe yazar.
 * Dönüş: owned (BÜYÜK KOD → { price, listPrice }); run.js bunları Saçar'dan sonra ve son fiyat yazımından önce yeniden koyar.
 */
export async function applySolarpanelim({ existing, sd, stats, say, removed = new Set() }) {
  let prevMatched = {};
  try {
    prevMatched = (await one("SELECT stats->'solarpanelimMatched' AS m FROM sync_runs WHERE stats ? 'solarpanelimMatched' ORDER BY id DESC LIMIT 1"))?.m || {};
  } catch (err) {
    say(`HATA solarpanelim: önceki eşleme okunamadı (${err.message}).`);
  }
  try {
    const scan = await lastDoneScan();
    const ours = scan ? await ourBrandRows(removed) : [];
    const d = decideSolarpanelim({ scan, ours, existing, prevMatched });
    let over = 0;
    for (const [k, o] of d.owned) {
      if (sd.has(k)) over++;
      sd.set(k, o);
    }
    stats.solarpanelim = { ...d.report, mode: d.mode, overSolardepo: over };
    stats.solarpanelimMatched = d.matched;
    for (const l of d.lines) say(l);
    if (over) say(`solarpanelim: ${over} ürünün fiyatı solardepo yerine solarpanelim'den.`);
    return d.owned;
  } catch (err) {
    const owned = keepLastSolarpanelim(prevMatched, existing);
    for (const [k, o] of owned) sd.set(k, o);
    stats.solarpanelimMatched = prevMatched;
    stats.solarpanelimErrors = 1;
    say(`HATA solarpanelim: ${err.message}. Önceki eşlemenin ${owned.size} ürününün fiyatı olduğu gibi korundu.`);
    return owned;
  }
}
