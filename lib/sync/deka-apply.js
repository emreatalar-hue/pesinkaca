// dekamarine.com taramasının eşitlemede ürünlere uygulanması (lib/sync/run.js syncAll çağırır; Emre'nin kararı, 2026-12-30). Sayfa okumaz;
// son geçerli liste taraması (deka_scans / deka_items) ve okunmuş ürün sayfaları (deka_details) kullanılır (marintek gibi; tarama
// scripts/sync.mjs'te ayrı iş).
// - 'deka' kaynaklı ürünler: fiyat = dekamarine KDV dahil TL fiyatı × 0,95 (DEKA_INDIRIM); liste fiyatı yazılmaz. Stok marintek kuralıyla:
//   yalnız dekamarine'de satın alınabilir + stok > 0 + fiyatı okunan + sayfası etkin ürün stoktadır; dekamarine'de stok dışı ya da listeden
//   kalkan ürün satıştan kalkar (silinmez); geçersiz/okunamayan tarama son geçerli durumu korur; toplu kapatma koruması (stoktakilerin en az
//   50 ve %20'den fazlası kapanacaksa hiçbiri kapanmaz). 0 / okunamayan fiyat yazılmaz (ürün stok dışı); %50/%200 koruması (fiyat yazılmaz,
//   dekamarine'de stok yoksa yine satıştan kalkar). DEKA_MAX_AGE_DAYS (3) gündür geçerli tarama yoksa deka ürünleri satıştan kalkar.
// - Yeni ürün: sayfası okunmuş, fiyatı okunan, kaldırılmamış (data/removed.json), sitede başka kaynakta karşılığı olmayan ürün (aynı barkod;
//   aynı stok kodu/mpn; aynı ad + marka; aynı marka + model kodu). Karşılığı olanlar (çoğu marintek) eklenmez, o ürüne dokunulmaz, iki fiyatla
//   sahibin incelemesine listelenir (stats.deka.duplicateList). Ürünler bekletilmez (marintek gibi hemen görünür); açıklama karfoshop gibi:
//   yeniden yazılana kadar yalnız kısa ürün bilgisi + açıklama görselleri, dekamarine metni yalnız yeniden yazım kaynağı (source_desc_html).
import { createHash } from 'node:crypto';
import { query, one, many } from '../db.js';
import { slugify } from './sources.js';
import { makeSiteIndex } from './karfo-apply.js';
import { modelKey } from './dedupe.js';
import { massClose, oddPrice } from './marintek.js';
import { registerImages, localUrl, isLocalSource } from '../image-cache.js';
import { dekaBrand, dekaName, dekaPrice, dekaRate, dekaGtin, sourceDesc, minimalDesc, descImages, skuFor, duplicateCodes, brandKey } from './deka.js';
import { placeDeka, dekaCrumbNames } from './deka-cats.js';
import { lastDoneScan, loadDekaItems, dekaDetails } from './deka-store.js';
import groups from './groups.js';
import { subgroupName } from './subgroups.js';

const LABEL = 'havale fiyatı';
const groupName = Object.fromEntries(groups.map((g) => [g.slug, g.name]));
export { massClose, oddPrice };

/**
 * Bir dekamarine ürününün sitedeki içeriği (liste kaydı + okunmuş ürün sayfası). Saf.
 * Dönüş: { sku, name, brand, group, subgroup, by, path, attrs, images, imageSources, thumb, desc, sourceDesc, gtin, mpn, url, dekaId, hash }.
 */
export function dekaProduct(it, d, { dupCodes = new Set(), taken = new Set(), siteBrands = new Map(), pathByCat = new Map() } = {}) {
  const title = d?.title || it.title;
  const brand = dekaBrand(d?.brand || it.brand, siteBrands);
  const name = dekaName(title, brand);
  // Kategori yolu ürün sayfasından; sayfada yol yoksa aynı kategorideki başka ürünün yolu (pathByCat), o da yoksa yaprak kategori adı.
  let path = dekaCrumbNames(d?.breadcrumb || []);
  if (!path.length && pathByCat.has(Number(it.categoryId))) path = pathByCat.get(Number(it.categoryId));
  const place = placeDeka({ path, leaf: it.category, title });
  const photos = [...new Set([...(d?.images || []), it.image].filter((u) => u && isLocalSource(u)))].slice(0, 6);
  const descSrc = descImages(d?.descHtml || '');
  const images = photos.map(localUrl);
  const gtin = dekaGtin(it, d);
  const category = [groupName[place.group], place.subgroup && place.subgroup !== 'diger' ? subgroupName(place.group, place.subgroup) : null].filter(Boolean).join(' › ');
  const sku = skuFor(it, dupCodes, taken);
  const p = {
    sku,
    name,
    brand,
    group: place.group,
    subgroup: place.subgroup || 'diger',
    by: place.by,
    path,
    attrs: d?.specs && typeof d.specs === 'object' ? d.specs : {},
    images,
    imageSources: [...photos, ...descSrc],
    thumb: images[0] || null,
    desc: minimalDesc({ name, brand, code: it.code, gtin, category, images: descSrc }),
    sourceDesc: sourceDesc(d?.descHtml || '', name),
    gtin,
    // Boşluk ya da parantez içeren stok kodu üretici parça numarası sayılmaz.
    mpn: it.code && !/[\s()]/.test(it.code) ? it.code : null,
    url: it.url,
    dekaId: it.id,
  };
  p.hash = createHash('sha256').update(JSON.stringify(['deka1', p.name, p.brand, p.group, p.subgroup, p.path, p.attrs, p.images, p.desc, p.sourceDesc, p.gtin, p.mpn])).digest('hex');
  return p;
}

/** Kategori kimliği → yol (okunmuş ürün sayfalarından; yolu boş sayfalar atlanır). items: liste kayıtları, details: Map(kimlik → sayfa). */
export function pathsByCategory(items, details) {
  const m = new Map();
  for (const it of items) {
    const d = details.get(Number(it.id));
    const p = d ? dekaCrumbNames(d.breadcrumb || []) : [];
    if (p.length && Number(it.categoryId) && !m.has(Number(it.categoryId))) m.set(Number(it.categoryId), p);
  }
  return m;
}

/**
 * Fiyat/stok planı (saf; marintek stok kuralı). items: son geçerli taramanın ürünleri; ours: sitedeki deka ürünleri [{ id, sku, deka_id,
 * price, in_stock }]; details: Map(kimlik → sayfa). Dönüş: { updates: [{ id, sku, price, inStock, was, cur }], guarded, unpriced, missing,
 * held, closing, kept }. reported: taramada Ticimax'ın bildirdiği ürün sayısı; seen / keepSince: eksik okunan taramada korunacak ürünler.
 */
export function planPrices({ items, ours, details = new Map(), removed = new Set(), indirim = dekaRate(), reported = 0, seen = new Map(), keepSince = 0 }) {
  // Ticimax bildirdiğinden az ürün okunduysa (geçerlilik ±%2'ye izin verir) listede görünmeyen ürün, yakın zamanda (bir önceki geçerli
  // taramada; ilk taramada DEKA_MAX_AGE_DAYS içinde) görülmüşse o turda kalkmış sayılmaz: durumu korunur (stok açılıp kapanmasın). Daha önce
  // de görünmemişse (art arda iki tarama) ya da tarama tam okunduysa satıştan kalkar. seen: Map(dekamarine kimliği → son görülme ms).
  const partial = Number(reported) > items.length;
  const recent = (r) => Number(seen.get(Number(r.deka_id)) || 0) >= Number(keepSince || 0) && seen.has(Number(r.deka_id));
  const byId = new Map(items.map((i) => [Number(i.id), i]));
  const updates = [];
  const guarded = [];
  const unpriced = [];
  const missing = [];
  const kept = [];
  for (const r of ours) {
    if (removed.has(String(r.sku).toUpperCase())) continue; // kaldırılan ürünlere dokunulmaz (lib/removed.js gizler)
    const it = (r.deka_id && byId.get(Number(r.deka_id))) || (/^DEKA-(\d+)$/i.test(r.sku) ? byId.get(Number(r.sku.slice(5))) : null);
    const cur = Number(r.price) || 0;
    const next = it ? dekaPrice(it.price, indirim) : null;
    let price = cur;
    let inStock;
    if (!it && partial && recent(r)) {
      kept.push(r.sku);
      continue;
    } else if (!it) {
      missing.push(r.sku);
      inStock = false;
    } else if (!(next > 0)) {
      unpriced.push(r.sku);
      inStock = false;
    } else if (oddPrice(cur, next)) {
      guarded.push(`${r.sku} (${cur} → ${next})`);
      inStock = it.inStock ? Boolean(r.in_stock) : false;
    } else {
      price = next;
      inStock = Boolean(it.inStock) && details.get(Number(it.id))?.active !== false;
    }
    if (!(price > 0)) inStock = false;
    updates.push({ id: r.id, sku: r.sku, price, inStock, was: Boolean(r.in_stock), cur });
  }
  const live = ours.filter((r) => r.in_stock && !removed.has(String(r.sku).toUpperCase())).length;
  const closing = updates.filter((u) => u.was && !u.inStock);
  const held = massClose(live, closing.length);
  if (held) for (const u of closing) u.inStock = true;
  return { updates: updates.filter((u) => u.price !== u.cur || u.inStock !== u.was), guarded, unpriced, missing, held, closing: closing.map((u) => u.sku), kept };
}

/**
 * Sitedeki diğer kaynaklarla mükerrer dizini: karfoshop kuralları (barkod, kod/mpn, ad + marka; lib/sync/karfo-apply.js makeSiteIndex) +
 * marintek kuralı "aynı marka + model kodu" (lib/sync/dedupe.js modelKey). rows: [{ sku, mpn, gtin, name, brand, source, price }].
 * findDuplicate({ gtin, code, name, brand, price }) → { sku, source, name, by, price (sitedeki) } ya da null.
 */
export function makeDupIndex(rows) {
  const base = makeSiteIndex(rows);
  const price = new Map(rows.map((r) => [String(r.sku).toUpperCase(), Number(r.price) || null]));
  const byModel = new Map();
  for (const r of rows) {
    if (!r.brand) continue;
    const k = modelKey(r.brand, r.name);
    if (k && !byModel.has(k)) byModel.set(k, r);
  }
  // Ad ve model kodu eşleşmesi yalnız fiyatlar yakınsa (en çok 1,5 kat) mükerrer sayılır: dekamarine'de aynı adla farklı kodlu çeşitler var
  // ("Trem Radar reflektörü" 3343141 / 3343142). Barkod ve kod eşleşmesi fiyattan bağımsızdır.
  const close = (a, b) => !(a > 0 && b > 0) || (a / b <= 1.5 && b / a <= 1.5);
  return ({ gtin, code, name, brand, price: own }) => {
    let hit = base({ gtin, code, name, brand });
    if (hit && hit.by === 'ad + marka' && !close(own, price.get(String(hit.sku).toUpperCase()))) hit = null;
    if (!hit && brand) {
      const m = byModel.get(modelKey(brand, name));
      if (m && close(own, price.get(String(m.sku).toUpperCase()))) hit = { sku: m.sku, source: m.source, name: m.name, by: 'marka + model kodu' };
    }
    return hit ? { ...hit, price: price.get(String(hit.sku).toUpperCase()) ?? null } : null;
  };
}

/**
 * Eklenecek ürünler (saf). Dönüş: { add: [dekaProduct + price/inStock], duplicates: [{ code, dekaId, name, price, other, source, otherName,
 * otherPrice, by }], noDetail, noPrice, removedN }.
 */
export function planNew({ items, ours, details, removed = new Set(), findDuplicate = () => null, taken = new Set(), siteBrands = new Map(), indirim = dekaRate(), dupCodes = duplicateCodes(items), pathByCat = pathsByCategory(items, details) }) {
  const ownIds = new Set(ours.map((r) => Number(r.deka_id)).filter(Boolean));
  const ownSkus = new Set(ours.map((r) => String(r.sku).toUpperCase()));
  const add = [];
  const duplicates = [];
  let noDetail = 0;
  let noPrice = 0;
  let removedN = 0;
  for (const it of items) {
    if (ownIds.has(Number(it.id))) continue;
    const sku = skuFor(it, dupCodes, taken);
    if (ownSkus.has(sku.toUpperCase())) continue;
    if (removed.has(sku.toUpperCase()) || (it.code && removed.has(String(it.code).toUpperCase()))) {
      removedN++;
      continue;
    }
    const price = dekaPrice(it.price, indirim);
    if (!(price > 0)) {
      noPrice++;
      continue;
    }
    const d = details.get(Number(it.id));
    if (!d) {
      noDetail++;
      continue;
    }
    const p = dekaProduct(it, d, { dupCodes, taken, siteBrands, pathByCat });
    const dup = findDuplicate({ gtin: p.gtin, code: it.code, name: p.name, brand: p.brand, price });
    if (dup) {
      duplicates.push({ code: it.code, dekaId: it.id, name: p.name, price, dekaPrice: it.price, other: dup.sku, source: dup.source, otherName: dup.name, otherPrice: dup.price, by: dup.by });
      continue;
    }
    add.push({ ...p, price, inStock: Boolean(it.inStock) && d.active !== false });
  }
  return { add, duplicates, noDetail, noPrice, removedN };
}

const BARE = (x) => `lower(regexp_replace(regexp_replace(replace(coalesce(${x}, ''), chr(160), ' '), '<[^>]*>', '', 'g'), '\\s+', '', 'g'))`;

async function insertProduct(p) {
  const base = `${slugify(p.name)}-${slugify(p.sku)}`.replace(/^-|-$/g, '') || slugify(p.sku) || `deka-${p.dekaId}`;
  const ins = (slug) =>
    query(
      `INSERT INTO products (sku, slug, source, name, brand, group_slug, subgroup, subcategories, description_html, short_html, source_desc_html,
                             attrs, images, thumb, price, list_price, price_label, in_stock, content_hash, source_url, pending, quote_only, gtin, mpn, meta)
       VALUES ($1,$2,'deka',$3,$4,$5,$6,$7,$8,'',$9,$10,$11,$12,$13,NULL,$14,$15,$16,$17,false,false,$18,$19,$20)
       ON CONFLICT DO NOTHING RETURNING id`,
      [p.sku, slug, p.name, p.brand || null, p.group, p.subgroup, JSON.stringify(p.path), p.desc, p.sourceDesc, JSON.stringify(p.attrs), JSON.stringify(p.images), p.thumb, p.price, LABEL, p.inStock, p.hash, p.url, p.gtin, p.mpn, JSON.stringify({ dekaId: p.dekaId })]
    );
  let r = await ins(base);
  if (!r.rowCount) r = await ins(`${base.slice(0, 150)}-${p.hash.slice(0, 6)}`);
  return r.rowCount > 0;
}

/**
 * İçerik güncellemesi (dekamarine'de ad/açıklama/fotoğraf/kategori değiştiyse). Açıklama kaynağının düz metni değişmediyse yazılmış özgün
 * açıklama korunur; değiştiyse ürün yeniden yazım kuyruğuna döner ve o zamana kadar kısa ürün bilgisi gösterilir (dekamarine metni asla).
 * Elle girilen fotoğraf (photo_source 'manual') korunur.
 */
async function updateContent(id, p) {
  await query(
    `UPDATE products SET name=$2, brand=$3, group_slug=$4, subgroup=$5, attrs=$6, subcategories=$16,
            images=CASE WHEN photo_source = 'manual' THEN images ELSE $7::jsonb END, thumb=CASE WHEN photo_source = 'manual' THEN thumb ELSE $8 END,
            description_html=CASE WHEN rewritten AND ${BARE('source_desc_html')} = ${BARE('$10::text')} THEN description_html ELSE $9 END,
            short_html=CASE WHEN rewritten AND ${BARE('source_desc_html')} = ${BARE('$10::text')} THEN short_html ELSE '' END,
            rewrite_fail=CASE WHEN ${BARE('source_desc_html')} = ${BARE('$10::text')} THEN rewrite_fail ELSE 0 END,
            rewritten=(rewritten AND ${BARE('source_desc_html')} = ${BARE('$10::text')}), source_desc_html=$10,
            gtin=$11, mpn=$12, source_url=$13, content_hash=$14, meta = meta || $15::jsonb, synced_at=now(), updated_at=now()
      WHERE id=$1 AND source='deka'`,
    [id, p.name, p.brand || null, p.group, p.subgroup, JSON.stringify(p.attrs), JSON.stringify(p.images), p.thumb, p.desc, p.sourceDesc, p.gtin, p.mpn, p.url, p.hash, JSON.stringify({ dekaId: p.dekaId }), JSON.stringify(p.path)]
  );
}

/** Sitedeki marintek markaları: Map(brandKey → yazım) (dekamarine markası aynı yazılsın; marka süzgeci bölünmesin). */
async function marineBrands() {
  const rows = await many("SELECT brand, count(*)::int AS n FROM products WHERE source = 'marintek' AND coalesce(brand, '') <> '' GROUP BY brand ORDER BY n DESC");
  const m = new Map();
  for (const r of rows) if (!m.has(brandKey(r.brand))) m.set(brandKey(r.brand), r.brand);
  return m;
}

/**
 * Eşitleme turunda dekamarine. Dönüş: stats.deka özeti { scan, items, own, created, content, price, stock, outOfStock, duplicates,
 * duplicateList, unmapped, ... }. stats: eşitlemenin genel sayaçları (price / stock / created / content artırılır).
 */
export async function applyDeka({ stats, say, removed = new Set(), env = process.env }) {
  const out = { created: 0, content: 0, price: 0, stock: 0 };
  const indirim = dekaRate(env);
  if (env.DEKA_INDIRIM !== undefined && String(env.DEKA_INDIRIM).trim() !== '' && Number(env.DEKA_INDIRIM) !== indirim) say(`UYARI deka: DEKA_INDIRIM="${env.DEKA_INDIRIM}" geçersiz (0 ile 50 arası bir yüzde olmalı); %${indirim} kullanıldı.`);
  const scan = await lastDoneScan();
  if (!scan) {
    say('deka: henüz geçerli liste taraması yok (tarama işçide ayrı çalışır); deka ürünlerine dokunulmadı.');
    return { ...out, scan: null };
  }
  out.scan = Number(scan.id);
  const ageDays = (Date.now() - new Date(scan.finished_at).getTime()) / 86400_000;
  const maxAge = Number(env.DEKA_MAX_AGE_DAYS) > 0 ? Number(env.DEKA_MAX_AGE_DAYS) : 3;
  if (ageDays > maxAge) {
    const off = await query("UPDATE products SET in_stock = false, synced_at = now(), updated_at = now() WHERE source = 'deka' AND coalesce(source_in_stock, in_stock)");
    stats.stock += off.rowCount;
    say(`UYARI deka: son geçerli liste taraması #${scan.id} ${Math.floor(ageDays)} gün önce (DEKA_MAX_AGE_DAYS ${maxAge}); dekamarine stoğu doğrulanamadığı için ${off.rowCount} deka ürünü satıştan kaldırıldı (deka_scans notlarına bakın).`);
    return { ...out, stale: true, outOfStock: off.rowCount };
  }
  const items = await loadDekaItems(scan.id);
  const details = await dekaDetails();
  const dupCodes = duplicateCodes(items);
  const ours = await many(
    `SELECT id, sku, (meta->>'dekaId')::bigint AS deka_id, coalesce(source_price, price) AS price, coalesce(source_in_stock, in_stock) AS in_stock, content_hash
       FROM products WHERE source = 'deka'`
  );
  out.items = items.length;
  out.own = ours.length;

  // 1) Fiyat / stok.
  // Eksik okunan taramada korunacaklar: bir önceki geçerli taramada (yoksa DEKA_MAX_AGE_DAYS içinde) görülmüş ürünler.
  const prevScan = await one("SELECT started_at FROM deka_scans WHERE status = 'done' AND id < $1 ORDER BY id DESC LIMIT 1", [scan.id]);
  const keepSince = prevScan ? new Date(prevScan.started_at).getTime() : Date.now() - maxAge * 86400_000;
  const seen = new Map((await many('SELECT id, seen_at FROM deka_items WHERE id = ANY($1::bigint[])', [ours.map((r) => r.deka_id).filter(Boolean)])).map((x) => [Number(x.id), new Date(x.seen_at).getTime()]));
  const plan = planPrices({ items, ours, details, removed, indirim, reported: Number(scan.total) || 0, seen, keepSince });
  if (plan.kept.length) say(`deka: tarama #${scan.id} ${items.length}/${scan.total} ürün okudu; listede görünmeyen ${plan.kept.length} ürünün durumu korundu (${plan.kept.slice(0, 8).join(', ')}).`);
  if (plan.held) say(`UYARI deka: stoktaki ${ours.filter((r) => r.in_stock).length} deka ürününün ${plan.closing.length} tanesi bu turda kapanacaktı; toplu kapatma koruması nedeniyle hiçbiri satıştan kaldırılmadı (${plan.closing.slice(0, 8).join(', ')}). Kontrol edin.`);
  if (plan.guarded.length) say(`UYARI deka: şüpheli fiyat değişimi nedeniyle fiyatı yazılmayan ${plan.guarded.length} ürün: ${plan.guarded.slice(0, 8).join(', ')}.`);
  for (let i = 0; i < plan.updates.length; i += 500) {
    const part = plan.updates.slice(i, i + 500);
    await query(
      `UPDATE products p SET price = u.p, in_stock = u.s, synced_at = now(), updated_at = now()
         FROM unnest($1::uuid[], $2::numeric[], $3::boolean[]) AS u(id, p, s) WHERE p.id = u.id AND p.source = 'deka'`,
      [part.map((u) => u.id), part.map((u) => u.price), part.map((u) => u.inStock)]
    );
  }
  out.price = plan.updates.filter((u) => u.price !== u.cur).length;
  out.stock = plan.updates.filter((u) => u.inStock !== u.was).length;
  out.outOfStock = plan.updates.filter((u) => u.was && !u.inStock).length;
  out.missing = plan.missing.length;
  out.unpriced = plan.unpriced.length;
  out.guarded = plan.guarded.length;
  out.held = plan.held ? plan.closing.length : 0;

  // 2) İçerik (okunmuş sayfası olan kendi ürünlerimiz; özet değiştiyse).
  const siteBrands = await marineBrands();
  const site = await many("SELECT sku, mpn, gtin, name, brand, source, price FROM products WHERE source NOT IN ('deka', 'replaced')");
  const taken = new Set(site.map((r) => String(r.sku).toUpperCase()));
  const byId = new Map(items.map((i) => [Number(i.id), i]));
  const pathByCat = pathsByCategory(items, details);
  for (const r of ours) {
    const it = r.deka_id ? byId.get(Number(r.deka_id)) : null;
    const d = it && details.get(Number(it.id));
    if (!d) continue;
    // Ürünün kodu (sku) değişmez (updateContent kodu yazmaz).
    const p = dekaProduct(it, d, { dupCodes, taken, siteBrands, pathByCat });
    if (p.hash === r.content_hash) continue;
    await registerImages(p.imageSources);
    await updateContent(r.id, p);
    out.content++;
  }

  // 3) Yeni ürünler.
  const fresh = planNew({ items, ours, details, removed, findDuplicate: makeDupIndex(site), taken, siteBrands, indirim, dupCodes, pathByCat });
  const unmapped = new Map();
  const perGroup = {};
  for (const p of fresh.add) {
    await registerImages(p.imageSources);
    if (await insertProduct(p)) {
      out.created++;
      perGroup[p.group] = (perGroup[p.group] || 0) + 1;
    }
    if (p.by === 'varsayılan') unmapped.set(p.path.join(' › ') || '(kategorisiz)', (unmapped.get(p.path.join(' › ') || '(kategorisiz)') || 0) + 1);
  }
  out.createdByGroup = perGroup;
  out.duplicates = fresh.duplicates.length;
  out.duplicateBySource = fresh.duplicates.reduce((m, x) => ((m[x.source] = (m[x.source] || 0) + 1), m), {});
  out.duplicateList = fresh.duplicates.slice(0, 300);
  out.waitingDetail = fresh.noDetail;
  out.noPrice = fresh.noPrice;
  out.removed = fresh.removedN;
  out.unmapped = Object.fromEntries([...unmapped].sort((a, b) => b[1] - a[1]).slice(0, 100));
  out.rewriteStuck = (await one("SELECT count(*)::int AS n FROM products WHERE source = 'deka' AND NOT rewritten AND rewrite_fail >= 3"))?.n ?? 0;
  if (out.rewriteStuck) say(`UYARI deka: ${out.rewriteStuck} ürünün özgün açıklaması 3 denemede yazılamadı; kısa ürün bilgisiyle duruyor (elle açıklama: data/descriptions.json).`);
  stats.created += out.created;
  stats.content += out.content;
  stats.price += out.price;
  stats.stock += out.stock;
  const dupText = fresh.duplicates.slice(0, 10).map((x) => `${x.code} ↔ ${x.other} (${x.source}, ${x.by}; ${x.price} / ${x.otherPrice ?? '?'} TL)`).join('; ');
  say(
    `deka: tarama #${scan.id} (${items.length} ürün; indirim %${indirim}); sitede ${ours.length} deka ürünü, ${out.created} yeni eklendi, ${out.content} içerik, ${out.price} fiyat, ${out.stock} stok değişti` +
      `${out.outOfStock ? ` (${out.outOfStock} satıştan kalktı${plan.missing.length ? `; dekamarine'de artık olmayan ${plan.missing.length}` : ''})` : ''}` +
      `${fresh.noDetail ? `; ürün sayfası bekleyen ${fresh.noDetail}` : ''}${fresh.noPrice ? `; fiyatsız ${fresh.noPrice}` : ''}${fresh.removedN ? `; kaldırılmış ${fresh.removedN}` : ''}` +
      `${fresh.duplicates.length ? `; başka kaynakta karşılığı olduğu için eklenmeyen ${fresh.duplicates.length} (${Object.entries(out.duplicateBySource).map(([k, v]) => `${k} ${v}`).join(', ')}): ${dupText}` : ''}` +
      `${unmapped.size ? `; kategorisi eşlenmeyen (Diğer'e yerleşti) ${[...unmapped.values()].reduce((a, b) => a + b, 0)}: ${[...unmapped.keys()].slice(0, 5).join('; ')}` : ''}.`
  );
  return out;
}
