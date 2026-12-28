// karfoshop.com taramasının eşitlemede ürünlere uygulanması (lib/sync/run.js syncAll çağırır; Emre'nin kararları, 2026-12-28).
// - Liste taraması (fiyat/stok; ≈ 6 istek) zamanı geldiyse burada yapılır (lib/sync/karfo-store.js runKarfoScan); ürün sayfaları burada
//   okunmaz (scripts/sync.mjs saatlik iş; yeni ürün, sayfası okununca bir sonraki eşitlemede eklenir).
// - 'karfo' kaynaklı ürünler: fiyat = karfoshop'ta gösterilen satış fiyatı birebir (TL, KDV dahil; kâr/indirim yok), stok karfoshop'tan;
//   listeden kalkan ürün stok dışı (silinmez). 0 / okunamayan fiyat yazılmaz (ürün stok dışı); mevcut fiyatın %50'sinin altı / %200'ünün
//   üstü yazılmaz (UYARI; karfoshop'ta stok yoksa yine satıştan kalkar); toplu kapatma koruması.
// - Yeni ürün: sayfası okunmuş, fiyatı okunan, kaldırılmamış (data/removed.json), sitede başka kaynakta karşılığı olmayan (aynı barkod;
//   aynı stok kodu/mpn + aynı marka; aynı ad + aynı marka) ürün. Karşılığı olanlar eklenmez, sahibin incelemesine listelenir
//   (stats.karfo.duplicates). Açıklama: sitede yeniden yazılana kadar yalnız kısa ürün bilgisi + açıklama görselleri (karfoshop metni
//   yayınlanmaz); karfoshop metni yalnız yeniden yazım kaynağıdır (source_desc_html, lib/rewrite.js).
import { createHash } from 'node:crypto';
import { query, one, many } from '../db.js';
import { slugify } from './sources.js';
import { nameKey } from './dedupe.js';
import { registerImages, localUrl, isLocalSource } from '../image-cache.js';
import { validGtin } from '../merchant-feed.js';
import { brandName, karfoName, sourceDesc, minimalDesc, descImages, skuFor, duplicateCodes } from './karfo.js';
import { placeKarfo } from './karfo-cats.js';
import { scanDue, runKarfoScan, lastDoneScan, loadKarfoItems, karfoDetails } from './karfo-store.js';
import groups from './groups.js';
import { subgroupName } from './subgroups.js';

const LABEL = 'havale fiyatı';
const fold = (s) => String(s || '').replace(/ı/g, 'i').replace(/İ/g, 'I').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
/** Kod anahtarı (büyük harf, yalnız harf/rakam); 5 karakterden kısa kodlar eşleşmede kullanılmaz. */
export const codeKey = (s) => {
  const k = fold(s);
  return k.length >= 5 ? k : '';
};
const groupName = Object.fromEntries(groups.map((g) => [g.slug, g.name]));

/** Fiyat değişimi şüpheli mi (mevcut fiyatın yarısının altı ya da iki katının üstü). */
export const oddPrice = (cur, next) => Number(cur) > 0 && Number(next) > 0 && (next < cur * 0.5 || next > cur * 2);

/** Toplu kapatma koruması: stoktakilerin en az 20'si ve %30'undan fazlası bir turda kapanacaksa. */
export const massClose = (live, closing) => closing > Math.max(20, Math.ceil(live * 0.3));

/**
 * Sitedeki diğer kaynaklardaki ürünlerle eşleşme dizini. rows: [{ sku, mpn, gtin, name, brand, source }].
 * findDuplicate(ürün) → { sku, source, name, by } ya da null.
 */
export function makeSiteIndex(rows) {
  const byGtin = new Map();
  const byCode = new Map();
  const byName = new Map();
  const add = (m, k, r) => {
    if (!k) return;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  };
  for (const r of rows) {
    add(byGtin, validGtin(r.gtin), r);
    add(byCode, codeKey(r.sku), r);
    if (codeKey(r.mpn) !== codeKey(r.sku)) add(byCode, codeKey(r.mpn), r);
    add(byName, nameKey(r.name), r);
  }
  // Aynı marka: marka alanı aynı ya da (marka boşsa) adın içinde marka geçiyor.
  const sameBrand = (r, brand) => {
    const b = fold(brand);
    if (!b) return false;
    return fold(r.brand) === b || (!fold(r.brand) && ` ${String(r.name || '').toUpperCase()} `.replace(/[^A-Z0-9]+/g, ' ').includes(` ${b} `));
  };
  return function findDuplicate({ gtin, code, name, brand }) {
    const g = validGtin(gtin);
    const hit = (list, by) => (list && list.length ? { sku: list[0].sku, source: list[0].source, name: list[0].name, by } : null);
    if (g && byGtin.has(g)) return hit(byGtin.get(g), 'barkod');
    const ck = codeKey(code);
    if (ck && byCode.has(ck)) {
      const same = byCode.get(ck).filter((r) => sameBrand(r, brand));
      if (same.length) return hit(same, 'kod + marka');
      return hit(byCode.get(ck), 'kod (farklı marka; olası)');
    }
    const nk = nameKey(name);
    if (nk && byName.has(nk)) {
      const same = byName.get(nk).filter((r) => sameBrand(r, brand) || !fold(r.brand));
      if (same.length) return hit(same, 'ad + marka');
    }
    return null;
  };
}

/**
 * Bir karfoshop ürününün sitedeki içeriği (liste kaydı + okunmuş ürün sayfası). Saf.
 * Dönüş: { sku, name, brand, group, subgroup, by, attrs, images, imageSources, thumb, desc (yeniden yazılana kadar gösterilen),
 *          sourceDesc (yeniden yazım kaynağı), gtin, mpn, url, karfoId, hash, crumbs }.
 */
export function karfoProduct(it, d, dupCodes = new Set()) {
  const title = d?.title || it.title;
  const brand = brandName(d?.brand || it.brand, title);
  const name = karfoName(title, brand).slice(0, 250);
  const crumbs = (d?.breadcrumb || []).map((b) => b.url);
  const place = placeKarfo({ crumbs, category: it.category, title, brand });
  const photos = [...new Set([...(d?.images || []), it.image].filter((u) => u && isLocalSource(u)))].slice(0, 6);
  const descSrc = descImages(d?.descHtml || '');
  const images = photos.map(localUrl);
  const gtin = validGtin(d?.gtin || d?.barcode) || null;
  const category = [groupName[place.group], place.subgroup !== 'diger' ? subgroupName(place.group, place.subgroup) : null].filter(Boolean).join(' › ');
  const src = sourceDesc(d?.descHtml || '', name);
  const desc = minimalDesc({ name, brand, code: it.code, gtin, category, images: descSrc });
  const attrs = d?.specs && typeof d.specs === 'object' ? d.specs : {};
  const p = {
    sku: skuFor(it, dupCodes),
    name,
    brand,
    group: place.group,
    subgroup: place.subgroup,
    by: place.by,
    attrs,
    images,
    imageSources: [...photos, ...descSrc],
    thumb: images[0] || null,
    desc,
    sourceDesc: src,
    gtin,
    // Boşluk ya da parantez içeren stok kodu (ör. "CS-BM1 (PINK)") üretici parça numarası sayılmaz: mpn boş kalır.
    mpn: it.code && !/[\s()]/.test(it.code) ? it.code : null,
    url: it.url,
    karfoId: it.id,
    crumbs,
  };
  p.hash = createHash('sha256').update(JSON.stringify(['karfo1', p.name, p.brand, p.group, p.subgroup, p.attrs, p.images, p.desc, p.sourceDesc, p.gtin, p.mpn])).digest('hex');
  return p;
}

/**
 * Fiyat/stok planı (saf). items: son geçerli taramanın ürünleri; ours: sitedeki karfo ürünleri [{ id, sku, karfo_id, price, in_stock }];
 * details: Map(kimlik → sayfa). Dönüş: { updates: [{ id, sku, price, inStock }], guarded, unpriced, missing, held, closing }.
 */
export function planPrices({ items, ours, details = new Map(), removed = new Set() }) {
  const byId = new Map(items.map((i) => [Number(i.id), i]));
  const bySku = new Map(items.map((i) => [String(i.code || '').toUpperCase(), i]));
  const updates = [];
  const guarded = [];
  const unpriced = [];
  const missing = [];
  for (const r of ours) {
    // Kaldırılan ürünlere (data/removed.json) dokunulmaz (lib/removed.js gizler).
    if (removed.has(String(r.sku).toUpperCase())) continue;
    const it = (r.karfo_id && byId.get(Number(r.karfo_id))) || bySku.get(String(r.sku).toUpperCase()) || (/^KARFO-(\d+)$/i.test(r.sku) ? byId.get(Number(r.sku.slice(6))) : null);
    const cur = Number(r.price) || 0;
    let price = cur;
    let inStock;
    if (!it) {
      missing.push(r.sku);
      inStock = false;
    } else if (!(it.price > 0)) {
      unpriced.push(r.sku);
      inStock = false;
    } else if (oddPrice(cur, it.price)) {
      guarded.push(`${r.sku} (${cur} → ${it.price})`);
      inStock = it.inStock ? Boolean(r.in_stock) : false;
    } else {
      price = it.price;
      inStock = Boolean(it.inStock) && details.get(Number(it.id))?.active !== false;
    }
    if (!(price > 0)) inStock = false;
    updates.push({ id: r.id, sku: r.sku, price, inStock, was: Boolean(r.in_stock), cur });
  }
  const live = ours.filter((r) => r.in_stock && !removed.has(String(r.sku).toUpperCase())).length;
  const closing = updates.filter((u) => u.was && !u.inStock);
  const held = massClose(live, closing.length);
  if (held) for (const u of closing) u.inStock = true;
  return { updates: updates.filter((u) => u.price !== u.cur || u.inStock !== u.was), guarded, unpriced, missing, held, closing: closing.map((u) => u.sku) };
}

/**
 * Eklenecek ürünler (saf): sitede olmayan, sayfası okunmuş, fiyatı okunan, kaldırılmamış ve başka kaynakta karşılığı olmayan karfoshop
 * ürünleri. Dönüş: { add: [karfoProduct + price/inStock], duplicates, noDetail, noPrice, removedN }.
 */
export function planNew({ items, ours, details, removed = new Set(), findDuplicate = () => null, dupCodes = duplicateCodes(items) }) {
  const ownIds = new Set(ours.map((r) => Number(r.karfo_id)).filter(Boolean));
  const ownSkus = new Set(ours.map((r) => String(r.sku).toUpperCase()));
  const add = [];
  const duplicates = [];
  let noDetail = 0;
  let noPrice = 0;
  let removedN = 0;
  for (const it of items) {
    const sku = skuFor(it, dupCodes);
    if (ownIds.has(Number(it.id)) || ownSkus.has(sku.toUpperCase())) continue;
    if (removed.has(sku.toUpperCase()) || (it.code && removed.has(String(it.code).toUpperCase()))) {
      removedN++;
      continue;
    }
    if (!(it.price > 0)) {
      noPrice++;
      continue;
    }
    const d = details.get(Number(it.id));
    if (!d) {
      noDetail++;
      continue;
    }
    const p = karfoProduct(it, d, dupCodes);
    const dup = findDuplicate({ gtin: p.gtin, code: it.code, name: p.name, brand: p.brand });
    if (dup) {
      duplicates.push({ code: it.code, karfoId: it.id, name: p.name, other: dup.sku, source: dup.source, otherName: dup.name, by: dup.by });
      continue;
    }
    add.push({ ...p, price: it.price, inStock: Boolean(it.inStock) && d.active !== false });
  }
  return { add, duplicates, noDetail, noPrice, removedN };
}

const BARE = (x) => `lower(regexp_replace(regexp_replace(replace(coalesce(${x}, ''), chr(160), ' '), '<[^>]*>', '', 'g'), '\\s+', '', 'g'))`;

async function insertProduct(p) {
  const base = `${slugify(p.name)}-${slugify(p.sku)}`.replace(/^-|-$/g, '') || slugify(p.sku) || `karfo-${p.karfoId}`;
  const ins = (slug) =>
    query(
      `INSERT INTO products (sku, slug, source, name, brand, group_slug, subgroup, subcategories, description_html, short_html, source_desc_html,
                             attrs, images, thumb, price, list_price, price_label, in_stock, content_hash, source_url, pending, quote_only, gtin, mpn, meta)
       VALUES ($1,$2,'karfo',$3,$4,$5,$6,'[]',$7,'',$8,$9,$10,$11,$12,NULL,$13,$14,$15,$16,false,false,$17,$18,$19)
       ON CONFLICT DO NOTHING RETURNING id`,
      [p.sku, slug, p.name, p.brand, p.group, p.subgroup, p.desc, p.sourceDesc, JSON.stringify(p.attrs), JSON.stringify(p.images), p.thumb, p.price, LABEL, p.inStock, p.hash, p.url, p.gtin, p.mpn, JSON.stringify({ karfoId: p.karfoId })]
    );
  let r = await ins(base);
  if (!r.rowCount) r = await ins(`${base.slice(0, 150)}-${p.hash.slice(0, 6)}`);
  return r.rowCount > 0;
}

/**
 * İçerik güncellemesi (karfoshop'ta ad/açıklama/fotoğraf/kategori değiştiyse). Açıklama kaynağının düz metni değişmediyse yazılmış özgün
 * açıklama korunur; değiştiyse ürün yeniden yazım kuyruğuna döner ve o zamana kadar kısa ürün bilgisi gösterilir. Elle girilen fotoğraf
 * (photo_source 'manual') korunur.
 */
async function updateContent(id, p) {
  await query(
    `UPDATE products SET name=$2, brand=$3, group_slug=$4, subgroup=$5, attrs=$6,
            images=CASE WHEN photo_source = 'manual' THEN images ELSE $7::jsonb END, thumb=CASE WHEN photo_source = 'manual' THEN thumb ELSE $8 END,
            description_html=CASE WHEN rewritten AND ${BARE('source_desc_html')} = ${BARE('$10::text')} THEN description_html ELSE $9 END,
            short_html=CASE WHEN rewritten AND ${BARE('source_desc_html')} = ${BARE('$10::text')} THEN short_html ELSE '' END,
            rewrite_fail=CASE WHEN ${BARE('source_desc_html')} = ${BARE('$10::text')} THEN rewrite_fail ELSE 0 END,
            rewritten=(rewritten AND ${BARE('source_desc_html')} = ${BARE('$10::text')}), source_desc_html=$10,
            gtin=$11, mpn=$12, source_url=$13, content_hash=$14, meta = meta || $15::jsonb, synced_at=now(), updated_at=now()
      WHERE id=$1 AND source='karfo'`,
    [id, p.name, p.brand, p.group, p.subgroup, JSON.stringify(p.attrs), JSON.stringify(p.images), p.thumb, p.desc, p.sourceDesc, p.gtin, p.mpn, p.url, p.hash, JSON.stringify({ karfoId: p.karfoId })]
  );
}

/**
 * Eşitleme turunda karfoshop. Dönüş: stats.karfo özeti { scan, items, own, created, content, price, stock, outOfStock, duplicates,
 * unmapped, ... }. stats: eşitlemenin genel sayaçları (price / stock / created / content artırılır).
 */
export async function applyKarfo({ stats, say, removed = new Set(), env = process.env, fetchImpl = fetch, scan: doScan = true }) {
  const out = { created: 0, content: 0, price: 0, stock: 0 };
  if (doScan && (await scanDue(Date.now(), env))) {
    try {
      const r = await runKarfoScan({ fetchImpl, env, log: say });
      if (r.skipped) say(`karfo: ${r.skipped}`);
      out.scanStatus = r.status || 'skipped';
    } catch (err) {
      out.scanStatus = 'error';
      say(`HATA karfo tarama: ${err.message}. Fiyat/stok son geçerli taramadaki gibi kaldı.`);
    }
  }
  const scan = await lastDoneScan();
  if (!scan) {
    say('karfo: henüz geçerli liste taraması yok; karfo ürünlerine dokunulmadı.');
    return { ...out, scan: null };
  }
  out.scan = Number(scan.id);
  const ageDays = (Date.now() - new Date(scan.finished_at).getTime()) / 86400_000;
  // Stoklar genelde 1–3 adet: KARFO_MAX_AGE_DAYS (2) gündür geçerli tarama yoksa karfo ürünleri satıştan kalkar (fiyat korunur, silinmez).
  const maxAge = Number(env.KARFO_MAX_AGE_DAYS) > 0 ? Number(env.KARFO_MAX_AGE_DAYS) : 2;
  if (ageDays > maxAge) {
    const off = await query("UPDATE products SET in_stock = false, synced_at = now(), updated_at = now() WHERE source = 'karfo' AND coalesce(source_in_stock, in_stock)");
    stats.stock += off.rowCount;
    say(`UYARI karfo: son geçerli liste taraması #${scan.id} ${Math.floor(ageDays)} gün önce (KARFO_MAX_AGE_DAYS ${maxAge}); karfoshop stoğu doğrulanamadığı için ${off.rowCount} karfo ürünü satıştan kaldırıldı (karfo_scans notlarına bakın).`);
    return { ...out, stale: true, outOfStock: off.rowCount };
  }
  const items = await loadKarfoItems(scan.id);
  const details = await karfoDetails();
  const dupCodes = duplicateCodes(items);
  const ours = await many(
    `SELECT id, sku, (meta->>'karfoId')::bigint AS karfo_id, coalesce(source_price, price) AS price, coalesce(source_in_stock, in_stock) AS in_stock, content_hash
       FROM products WHERE source = 'karfo'`
  );
  out.items = items.length;
  out.own = ours.length;

  // 1) Fiyat / stok.
  const plan = planPrices({ items, ours, details, removed });
  if (plan.held) say(`UYARI karfo: stoktaki ${ours.filter((r) => r.in_stock).length} karfo ürününün ${plan.closing.length} tanesi bu turda kapanacaktı; toplu kapatma koruması nedeniyle hiçbiri satıştan kaldırılmadı (${plan.closing.slice(0, 8).join(', ')}).`);
  if (plan.guarded.length) say(`UYARI karfo: şüpheli fiyat değişimi nedeniyle fiyatı yazılmayan ${plan.guarded.length} ürün: ${plan.guarded.slice(0, 8).join(', ')}.`);
  for (let i = 0; i < plan.updates.length; i += 500) {
    const part = plan.updates.slice(i, i + 500);
    await query(
      `UPDATE products p SET price = u.p, in_stock = u.s, synced_at = now(), updated_at = now()
         FROM unnest($1::uuid[], $2::numeric[], $3::boolean[]) AS u(id, p, s) WHERE p.id = u.id AND p.source = 'karfo'`,
      [part.map((u) => u.id), part.map((u) => u.price), part.map((u) => u.inStock)]
    );
  }
  out.price = plan.updates.filter((u) => u.price !== u.cur).length;
  out.stock = plan.updates.filter((u) => u.inStock !== u.was).length;
  out.outOfStock = plan.updates.filter((u) => u.was && !u.inStock).length;
  out.missing = plan.missing.length;
  out.unpriced = plan.unpriced.length;
  out.guarded = plan.guarded.length;

  // 2) İçerik (okunmuş sayfası olan kendi ürünlerimiz; özet değiştiyse).
  const byId = new Map(items.map((i) => [Number(i.id), i]));
  for (const r of ours) {
    const it = r.karfo_id ? byId.get(Number(r.karfo_id)) : null;
    const d = it && details.get(Number(it.id));
    if (!d) continue;
    const p = karfoProduct(it, d, dupCodes);
    if (p.hash === r.content_hash) continue;
    await registerImages(p.imageSources);
    await updateContent(r.id, p);
    out.content++;
  }

  // 3) Yeni ürünler.
  const site = await many("SELECT sku, mpn, gtin, name, brand, source FROM products WHERE source NOT IN ('karfo', 'replaced')");
  const fresh = planNew({ items, ours, details, removed, findDuplicate: makeSiteIndex(site), dupCodes });
  const unmapped = new Map();
  for (const p of fresh.add) {
    await registerImages(p.imageSources);
    if (await insertProduct(p)) out.created++;
    if (p.by === 'varsayılan') unmapped.set(p.crumbs.join(' › ') || '(kategorisiz)', (unmapped.get(p.crumbs.join(' › ') || '(kategorisiz)') || 0) + 1);
  }
  out.duplicates = fresh.duplicates.length;
  out.duplicateList = fresh.duplicates.slice(0, 200);
  out.waitingDetail = fresh.noDetail;
  out.noPrice = fresh.noPrice;
  out.removed = fresh.removedN;
  out.unmapped = Object.fromEntries(unmapped);
  // Özgün açıklaması 3 kez yazılamamış (kısa ürün bilgisiyle kalan) ürünler.
  out.rewriteStuck = (await one("SELECT count(*)::int AS n FROM products WHERE source = 'karfo' AND NOT rewritten AND rewrite_fail >= 3"))?.n ?? 0;
  if (out.rewriteStuck) say(`UYARI karfo: ${out.rewriteStuck} ürünün özgün açıklaması 3 denemede yazılamadı; kısa ürün bilgisiyle duruyor (elle açıklama: data/descriptions.json).`);
  stats.created += out.created;
  stats.content += out.content;
  stats.price += out.price;
  stats.stock += out.stock;
  const dupText = fresh.duplicates.slice(0, 10).map((x) => `${x.code} ↔ ${x.other} (${x.source}, ${x.by})`).join('; ');
  say(
    `karfo: tarama #${scan.id} (${items.length} ürün); sitede ${ours.length} karfo ürünü, ${out.created} yeni eklendi, ${out.content} içerik, ${out.price} fiyat, ${out.stock} stok değişti` +
      `${out.outOfStock ? ` (${out.outOfStock} satıştan kalktı${plan.missing.length ? `; karfoshop'ta artık olmayan ${plan.missing.length}` : ''})` : ''}` +
      `${fresh.noDetail ? `; ürün sayfası bekleyen ${fresh.noDetail}` : ''}${fresh.noPrice ? `; fiyatsız (eklenmedi) ${fresh.noPrice}` : ''}${fresh.removedN ? `; kaldırılmış ${fresh.removedN}` : ''}` +
      `${plan.unpriced.length ? `; fiyatı okunamadığı için stok dışı ${plan.unpriced.length}` : ''}.` +
      `${fresh.duplicates.length ? ` Sitede başka kaynakta karşılığı olduğu için eklenmeyen ${fresh.duplicates.length} ürün (sahibin incelemesine): ${dupText}${fresh.duplicates.length > 10 ? ' …' : ''}.` : ''}` +
      `${unmapped.size ? ` Kategori eşlemesi bulunamayan ${[...unmapped.values()].reduce((a, b) => a + b, 0)} ürün varsayılan gruba kondu: ${[...unmapped.keys()].slice(0, 5).join('; ')}.` : ''}`
  );
  return out;
}
