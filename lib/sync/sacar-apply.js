// Saçar taramasının eşitlemede ürünlere uygulanması (lib/sync/run.js çağırır; sayfa okunmaz, son geçerli tarama kullanılır).
// - 'sacar' kaynaklı ürünler: fiyat = net × 1,22, stok Saçar'dan; listede olmayan stok dışı (silinmez); toplu kapatma koruması.
// - Öncelik (Emre'nin kararı, 2026-12-22, "Saçar esas alınsın"): Atalar Makina ('at') ürünü bir Saçar ürünüyle kesin eşleşirse fiyat ve
//   stok Saçar'dan gelir (sd / sacarStock tabloları; Atalar bu ürüne fiyat/stok yazamaz); ürünün sayfası, adresi, kategorisi, fotoğrafı ve
//   açıklaması olduğu gibi kalır. Diğer kaynaklardaki ürünlerle eşleşen ya da olası eşleşen Saçar ürünü eklenmez, o ürüne dokunulmaz.
// - Yeni ürün: sitede karşılığı olmayan, yedek parça olmayan, fiyatı okunan Saçar ürünü, ürün sayfası okunduysa eklenir (SKU = Saçar stok
//   kodu, açıklama birebir ve yeniden yazma kuyruğunda, fotoğraflar gösterildikçe iner, yer lib/sync/sacar-cats.js).
import { pool, query, one, many } from '../db.js';
import { matchSacar, planSacar, toSacarItem, isSparePart, sacarPrice, massClose, sacarCredentials, codeKey } from './sacar.js';
import { placeSacar } from './sacar-cats.js';
import { lastDoneScan, loadSacarItems, detailData } from './sacar-store.js';
import { removedSkus } from '../removed.js';
import { refreshReviewStats } from '../reviews.js';
import { cleanHtml } from './sources.js';
import { registerImages, localUrl } from '../image-cache.js';

// Fiyat/stok önceliği verilen kaynaklar (Atalar Makina). Diğer kaynaklarla eşleşme yalnız eklemeyi engeller.
export const OVERRIDE_SOURCES = Object.freeze(['at']);
// Elle eşleme: { SİTE ÜRÜN KODU: SAÇAR STOK KODU } (kurallarla bulunamayan / belirsiz eşleşmeler için; sahibin onayıyla doldurulur).
export const SACAR_MANUAL_MATCH = Object.freeze({});
// Kaldırılıp Saçar'dan sıfırdan eklenecek ürünler (Emre'nin kararı, 2026-12-22; yalnız bu dört olası eşleşme): { SİTE (ATALAR) KODU:
// SAÇAR STOK KODU }. Saçar ürünü olası eşleşme engeline takılmadan yeni ürün olarak eklenir; geçerli TL fiyatıyla sitede görünür olduktan
// sonra (boşluk olmasın) eski ürün kaldırılır: gizlenir (source 'replaced', pending; katalog, arama, site haritası, feed dışı), siparişleri
// ve sipariş satırları olduğu gibi kalır, eski adresi yeni ürüne kalıcı yönlenir (slug_redirects), favoriler yeni ürüne taşınır, eski
// koduyla tutulan sepet yeni ürüne çözülür (sku_aliases 'replace'), Atalar o kodu bir daha eklemez/yazmaz. Her turda güvenle çalışır.
export const SACAR_REPLACE = Object.freeze({
  C132XSB: 'NSMC132XSB',
  S64480c94dd080: 'GM10TBJ',
  ATALARGM17BG: 'GM17BJG',
  'HondaWB30-atalar': 'WB30XT',
});
const STALE_DAYS = 8;

async function siteRows() {
  return many(
    `SELECT id, sku, name, brand, mpn, source, coalesce(source_price, price) AS price, coalesce(source_in_stock, in_stock) AS in_stock FROM products WHERE source <> 'sacar'`
  );
}
async function ownRows() {
  return many("SELECT sku, name, coalesce(source_price, price) AS price, coalesce(source_in_stock, in_stock) AS in_stock FROM products WHERE source = 'sacar'");
}

/**
 * Taramadaki ürünlerin sınıflandırması (saf): { own: Set(KOD), match, removedCodes, spare: Set(KOD), candidates: [ürün] } — candidates:
 * sitede olmayan, eşleşmeyen, yedek parça olmayan, fiyatı okunan ürünler (eklenebilir; ürün sayfası gerekir).
 */
export function classify({ items, ours, site, details = new Map(), removed = new Set(), manual = SACAR_MANUAL_MATCH, replace = SACAR_REPLACE }) {
  const replaceOld = new Set(Object.keys(replace).map((k) => k.toUpperCase()));
  // Yerine geçilecek eski ürünler eşlemeye girmez (Saçar ürünü onlarla eşleşip engellenmesin).
  site = site.filter((r) => !replaceOld.has(String(r.sku).toUpperCase()));
  const own = new Set(ours.map((r) => String(r.sku).toUpperCase()));
  const spare = new Set();
  // Yedek parçalar eşlemeye hiç girmez (ör. "GM200F20 Karbüratör" asıl motorun eşleşmesini bozmasın), eklenmez.
  const foreign = [];
  for (const i of items) {
    if (own.has(i.code)) continue;
    const d = details.get(i.code);
    if (isSparePart({ title: d?.title || i.title, code: i.code, categories: d?.categories || [], cats: i.cats || [] })) spare.add(i.code);
    else foreign.push({ ...i, brand: d?.brand || '' });
  }
  const match = matchSacar(foreign, site, manual);
  const candidates = [];
  for (const it of foreign) {
    if (removed.has(it.code)) continue;
    // SACAR_REPLACE ürünlerinin eski kaydı eşlemeye girmediği için (yukarıda) bu kodlar onunla engellenmez; başka bir ürünle olası
    // eşleşme varsa yine eklenmez.
    if (match.matches.has(it.code) || match.blocked.has(it.code)) continue;
    if (!(sacarPrice(it.net) > 0)) continue;
    candidates.push(it);
  }
  // Kodu sitedeki bir ürünle aynı ama Saçar markası henüz bilinmeyenler: ürün sayfası okunur (marka ailesi doğrulanınca eşleşir).
  const pending = foreign.filter((it) => match.pending.has(it.code) && !removed.has(it.code));
  return { own, match, spare, candidates, pending };
}

/**
 * Kesin eşleşen (elle ya da aynı kod + aynı marka ailesi) Atalar ürünlerini Saçar'a geçirir (Emre'nin kararı, 2026-12-22: "saçarın kendi
 * kodlarını eşleşen ürünlerde sacardaki olarak değiştir"). Ürünün kimliği, adresi (slug), kategorisi, fotoğrafları, açıklaması, yorumları,
 * favorileri ve sipariş bağlantıları (product_id) değişmez; yalnız:
 *   sku = Saçar stok kodu, source = 'sacar' (fiyat/stok/kod bundan sonra Saçar'dan), mpn = Saçar kodu (feed g:mpn), feed_id = eski kod
 *   (feed g:id değişmesin; zaten doluysa korunur), source_url = Saçar ürün adresi; eski kod sku_aliases'a yazılır (Atalar onu bir daha
 *   eklemez/yazmaz; eski kodlu sepet ve data/*.json girdileri aynı ürüne yönlenir). Sipariş satırlarındaki kod geçmiştir, değişmez.
 * Saçar kodu başka bir üründe kullanılıyorsa değiştirilmez (collisions). Her turda güvenle çalışır (zaten geçmiş ürün eşleşmede çıkmaz).
 */
export async function adoptMatches({ match, items, existing = new Map(), removed = new Set() }) {
  const byCode = new Map(items.map((i) => [i.code, i]));
  const done = [];
  const collisions = [];
  for (const [code, x] of match.matches) {
    const row = x.row;
    if (!OVERRIDE_SOURCES.includes(row.source) || !['kod', 'elle'].includes(x.by) || !row.id) continue;
    if (removed.has(String(row.sku).toUpperCase())) continue;
    const other = await one('SELECT sku FROM products WHERE upper(sku) = upper($1) AND id <> $2', [code, row.id]);
    if (other) {
      collisions.push({ code, sku: row.sku, other: other.sku, name: row.name });
      continue;
    }
    const it = byCode.get(code);
    const c = await pool().connect();
    try {
      await c.query('BEGIN');
      const u = await c.query(
        `UPDATE products SET sku = $2, source = 'sacar', mpn = $2, feed_id = coalesce(feed_id, sku), source_url = coalesce($3, source_url), synced_at = now(), updated_at = now()
          WHERE id = $1 AND source = $4 RETURNING id`,
        [row.id, code, it?.url || null, row.source]
      );
      if (!u.rowCount) {
        await c.query('ROLLBACK');
        continue;
      }
      await c.query(
        `INSERT INTO sku_aliases (old_key, old_sku, product_id, new_sku, code_key, source) VALUES ($1, $2, $3, $4, $5, 'sacar')
         ON CONFLICT (old_key) DO UPDATE SET product_id = EXCLUDED.product_id, new_sku = EXCLUDED.new_sku, code_key = EXCLUDED.code_key`,
        [String(row.sku).toUpperCase(), row.sku, row.id, code, codeKey(row.sku)]
      );
      // Ürünün önceki eski kodları (zincir) da yeni koda bağlanır.
      await c.query('UPDATE sku_aliases SET new_sku = $2 WHERE product_id = $1', [row.id, code]);
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {});
      if (err.code === '23505') {
        collisions.push({ code, sku: row.sku, other: '(aynı anda)', name: row.name });
        continue;
      }
      throw err;
    } finally {
      c.release();
    }
    // Eşitlemenin bellek tablosu: eski anahtar kalkar, ürün yeni koduyla 'sacar' satırıdır.
    const mem = existing.get(String(row.sku).toUpperCase());
    existing.delete(String(row.sku).toUpperCase());
    if (mem) existing.set(code.toUpperCase(), { ...mem, sku: code, source: 'sacar' });
    done.push({ from: row.sku, to: code, by: x.by, id: row.id });
  }
  return { done, collisions };
}

/**
 * SACAR_REPLACE: yeni Saçar ürünü (kod = Saçar kodu, kaynak 'sacar', fiyat > 0, görünür) varsa eski ürünü kaldırır (bkz. SACAR_REPLACE).
 * Zaten kaldırılmışsa (source 'replaced') yalnız yönlendirme ve takma ad tazelenir. Dönüş: { done: [{ from, to, fromSlug, toSlug }],
 * waiting: [eski kod] }.
 */
export async function applyReplacements({ existing = new Map(), replace = SACAR_REPLACE } = {}) {
  const done = [];
  const waiting = [];
  for (const [oldSku, code] of Object.entries(replace)) {
    const old = await one("SELECT id, sku, slug, source FROM products WHERE upper(sku) = upper($1) AND source NOT IN ('sacar')", [oldSku]);
    if (!old) continue; // sitede yok (ya da hiç olmadı)
    const fresh = await one("SELECT id, sku, slug FROM products WHERE upper(sku) = upper($1) AND source = 'sacar' AND price > 0 AND NOT pending", [code]);
    if (!fresh) {
      if (old.source !== 'replaced') waiting.push(old.sku);
      continue;
    }
    const c = await pool().connect();
    try {
      await c.query('BEGIN');
      await c.query("UPDATE products SET source = 'replaced', pending = true, in_stock = false, synced_at = now(), updated_at = now() WHERE id = $1", [old.id]);
      await c.query(
        `INSERT INTO slug_redirects (old_slug, new_slug, reason) VALUES ($1, $2, $3)
         ON CONFLICT (old_slug) DO UPDATE SET new_slug = EXCLUDED.new_slug, reason = EXCLUDED.reason`,
        [old.slug, fresh.slug, `Saçar ${fresh.sku} yerine geçti`]
      );
      await c.query(
        `INSERT INTO sku_aliases (old_key, old_sku, product_id, new_sku, code_key, source, old_product_id) VALUES ($1, $2, $3, $4, $5, 'replace', $6)
         ON CONFLICT (old_key) DO UPDATE SET product_id = EXCLUDED.product_id, new_sku = EXCLUDED.new_sku, source = 'replace', old_product_id = EXCLUDED.old_product_id`,
        [String(old.sku).toUpperCase(), old.sku, fresh.id, fresh.sku, codeKey(old.sku), old.id]
      );
      // Yorumlar, sorular ve stok/fiyat bildirim istekleri yeni ürüne taşınır (aynı bildirim yeni üründe varsa eski kalır, eski ürün gizli).
      await c.query('UPDATE product_reviews r SET product_id = $2 WHERE product_id = $1 AND NOT EXISTS (SELECT 1 FROM product_reviews x WHERE x.order_id = r.order_id AND x.product_id = $2)', [old.id, fresh.id]);
      await c.query('UPDATE product_questions SET product_id = $2 WHERE product_id = $1', [old.id, fresh.id]);
      await c.query('UPDATE product_alerts a SET product_id = $2 WHERE product_id = $1 AND NOT EXISTS (SELECT 1 FROM product_alerts x WHERE x.product_id = $2 AND x.kind = a.kind AND x.email_bidx = a.email_bidx)', [old.id, fresh.id]);
      await refreshReviewStats(c, fresh.id);
      await refreshReviewStats(c, old.id);
      // Favoriler yeni ürüne taşınır (aynı kullanıcıda ikisi de varsa tek kayıt kalır).
      await c.query('INSERT INTO favorites (user_id, product_id, created_at) SELECT user_id, $2, created_at FROM favorites WHERE product_id = $1 ON CONFLICT DO NOTHING', [old.id, fresh.id]);
      await c.query('DELETE FROM favorites WHERE product_id = $1', [old.id]);
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      c.release();
    }
    const mem = existing.get(String(old.sku).toUpperCase());
    if (mem) Object.assign(mem, { source: 'replaced', in_stock: false });
    if (old.source !== 'replaced') done.push({ from: old.sku, to: fresh.sku, fromSlug: old.slug, toSlug: fresh.slug });
  }
  return { done, waiting };
}

/** Ürün sayfası okunacak yeni ürünler [{ code, url }] (stoktakiler önce; okunmuş, kaldırılmış ya da 5 kez okunamamışlar hariç). */
export async function detailWanted(scanId) {
  const items = await loadSacarItems(scanId);
  const removed = new Set(await removedSkus());
  const { candidates, pending } = classify({ items, ours: await ownRows(), site: await siteRows(), details: await detailData(), removed });
  const tried = new Map((await many('SELECT code, status, fail, tried_at FROM sacar_details')).map((r) => [r.code, r]));
  const fresh = (r) => !r || (r.status === 'failed' && r.fail < 5) || (r.status === 'gone' && Date.now() - new Date(r.tried_at).getTime() > 7 * 86400_000);
  // Önce kodu eşleşen (marka doğrulanacak) ürünler, sonra stoktakiler.
  return [...pending.map((c) => ({ ...c, first: 1 })), ...candidates.map((c) => ({ ...c, first: 0 }))]
    .filter((c) => fresh(tried.get(c.code)))
    .sort((a, b) => b.first - a.first || Number(b.inStock) - Number(a.inStock))
    .map((c) => ({ code: c.code, url: c.url }));
}

/**
 * Eşitleme turunda Saçar. existing: Map(BÜYÜK KOD → ürün satırı); sd / sacarStock: diğer kaynakların fiyat/stok geçersiz kılma tabloları
 * (Atalar satırları için); upsert(it, existing, stats): run.js ürün yazma işlevi. Dönüş: stats.sacar'a yazılacak özet.
 */
export async function applySacar({ existing, sd, sacarStock, upsert, stats, say, removed = new Set(), env = process.env }) {
  if (!sacarCredentials(env)) {
    say('saçar: kapalı (SACAR_EPOSTA / SACAR_SIFRE tanımlı değil); Saçar ürünlerine dokunulmadı.');
    return { disabled: true };
  }
  const scan = await lastDoneScan();
  if (!scan) {
    say('saçar: henüz tamamlanmış tarama yok (tarama Pzt/Çar/Cum 15:00); ürünlere dokunulmadı.');
    return { scan: null };
  }
  const items = await loadSacarItems(scan.id);
  const ageDays = (Date.now() - new Date(scan.finished_at).getTime()) / 86400_000;
  if (ageDays > STALE_DAYS) say(`UYARI saçar: son geçerli tarama #${scan.id} ${Math.floor(ageDays)} gün önce; yeni taramalar geçersiz (giriş / sayfa sorunu). sacar_scans notlarına bakın.`);
  // Kaldırılan eski kodlar (data/removed.json) Saçar'a geçmiş ürünün yeni koduna da uygulanır.
  for (const r of await many("SELECT new_sku FROM sku_aliases WHERE source = 'sacar' AND old_key = ANY($1::text[])", [[...removed]])) removed.add(String(r.new_sku).toUpperCase());
  let ours = (await ownRows()).filter((r) => !removed.has(String(r.sku).toUpperCase()));
  let site = await siteRows();
  const details = await detailData();
  let prevMatched = {};
  try {
    prevMatched = (await one("SELECT stats->'sacarMatched' AS m FROM sync_runs WHERE stats ? 'sacarMatched' ORDER BY id DESC LIMIT 1"))?.m || {};
  } catch {
    prevMatched = {};
  }
  let { match, spare, candidates } = classify({ items, ours, site, details, removed });
  // Kesin eşleşen Atalar ürünleri Saçar'a geçer (Emre'nin kararı, 2026-12-22): kod Saçar stok kodu olur, kaynak 'sacar'; eski kod
  // sku_aliases'ta kalır. Sonra sınıflandırma yeniden yapılır (bu ürünler artık kendi ürünümüz).
  const adopted = await adoptMatches({ match, items, existing, removed });
  if (adopted.done.length) {
    ours = (await ownRows()).filter((r) => !removed.has(String(r.sku).toUpperCase()));
    site = await siteRows();
    ({ match, spare, candidates } = classify({ items, ours, site, details, removed }));
  }
  const plan = planSacar({ items, ours, matches: match.matches, override: OVERRIDE_SOURCES, prevMatched, removed });

  // Toplu kapatma koruması ('sacar' satırları).
  const live = ours.filter((r) => r.in_stock);
  const closing = live.filter((r) => plan.own.get(String(r.sku).toUpperCase())?.inStock === false);
  const held = massClose(live.length, closing.length);
  if (held) say(`UYARI saçar: stoktaki ${live.length} Saçar ürününün ${closing.length} tanesi bu turda kapanacaktı; toplu kapatma koruması nedeniyle hiçbiri satıştan kaldırılmadı (${closing.slice(0, 8).map((r) => r.sku).join(', ')}).`);

  const ids = [];
  const prices = [];
  const stocks = [];
  for (const r of ours) {
    const k = String(r.sku).toUpperCase();
    const p = plan.own.get(k);
    if (!p) continue;
    const price = p.price > 0 ? p.price : Number(r.price);
    let st = p.inStock;
    if (held && !st && r.in_stock) st = true;
    const inStock = !!st && price > 0;
    if (Number(r.price) === price && !!r.in_stock === inStock) continue;
    ids.push(r.sku);
    prices.push(price);
    stocks.push(inStock);
  }
  let priceN = 0;
  for (let i = 0; i < ids.length; i += 1000) {
    const r = await query(
      `UPDATE products p SET price = u.p, in_stock = u.s, synced_at = now(), updated_at = now()
         FROM unnest($1::text[], $2::numeric[], $3::boolean[]) AS u(k, p, s)
        WHERE p.sku = u.k AND p.source = 'sacar' AND (coalesce(p.source_price, p.price) <> u.p OR coalesce(p.source_in_stock, p.in_stock) <> u.s)`,
      [ids.slice(i, i + 1000), prices.slice(i, i + 1000), stocks.slice(i, i + 1000)]
    );
    priceN += r.rowCount;
  }
  let stockN = 0;
  for (const [i, k] of ids.entries()) {
    const row = existing.get(String(k).toUpperCase());
    if (row && !!row.in_stock !== stocks[i]) stockN++;
    if (row) {
      row.price = prices[i];
      row.in_stock = stocks[i];
    }
  }
  stats.price += priceN;
  stats.stock += stockN;

  // Öncelikli eşleşmeler (Atalar): fiyat/stok Saçar'dan; fiyat okunamadıysa mevcut fiyat korunur (Atalar yazamaz), stok dışı.
  const liveOver = [...plan.over].filter(([k]) => existing.get(k)?.in_stock);
  const closingOver = liveOver.filter(([, o]) => !o.inStock);
  const heldOver = massClose(liveOver.length, closingOver.length);
  for (const [k, o] of plan.over) {
    const cur = Number(existing.get(k)?.price);
    const price = o.price > 0 ? o.price : cur > 0 ? cur : null;
    if (price > 0) sd.set(k, { price, listPrice: null });
    sacarStock.set(k, heldOver && !o.inStock && existing.get(k)?.in_stock ? true : !!o.inStock);
  }
  if (heldOver) say(`UYARI saçar: Saçar'a eşlenmiş stoktaki ${liveOver.length} üründen ${closingOver.length} tanesi kapanacaktı; toplu kapatma koruması nedeniyle stokları değişmedi.`);

  // Yeni ürünler (ürün sayfası okunmuş olanlar).
  const known = new Set((await many('SELECT slug FROM categories')).map((c) => c.slug));
  const before = stats.created;
  const add = [];
  let waiting = 0;
  for (const it of candidates) {
    const d = details.get(it.code);
    if (!d) {
      waiting++;
      continue;
    }
    const price = sacarPrice(it.net);
    const place = placeSacar(it.cats, d.title || it.title, known);
    add.push(toSacarItem(d, it, price, { clean: cleanHtml, local: localUrl, place: { group: place.group, subgroup: null } }));
  }
  if (add.length) {
    await registerImages(add.flatMap((x) => x.imageSources));
    for (const x of add) await upsert(x, existing, stats);
  }
  const created = stats.created - before;
  const replaced = await applyReplacements({ existing });
  // SACAR_REPLACE kodu başka bir ürünle olası eşleşmeye takıldıysa yeni ürün eklenmez; eski ürün de kalır (sahibin bakması gerekir).
  const replaceBlocked = Object.entries(SACAR_REPLACE).filter(([, code]) => match.blocked.has(String(code).toUpperCase())).map(([oldSku, code]) => `${oldSku} → ${code} (${match.blocked.get(String(code).toUpperCase()).row.sku}: ${match.blocked.get(String(code).toUpperCase()).by})`);
  if (replaceBlocked.length) say(`UYARI saçar: SACAR_REPLACE ürünü başka bir ürünle olası eşleşmeye takıldı; yeni ürün eklenmedi, eski ürün kaldırılmadı (bekliyor): ${replaceBlocked.join('; ')}. SACAR_MANUAL_MATCH ya da SACAR_REPLACE ile karar verin.`);
  if (!scan.applied_at) await query('UPDATE sacar_scans SET applied_at = now() WHERE id = $1', [scan.id]);
  stats.sacarMatched = plan.matched;

  // Yedek parça sayılıp eklenmeyenler (kod + başlık): sahibi gözden geçirebilsin.
  const byCode = new Map(items.map((i) => [i.code, i]));
  const spareList = [...spare].map((code) => ({ code, title: details.get(code)?.title || byCode.get(code)?.title || '' }));
  const adoptConflicts = adopted.collisions.map((x) => ({ sacar: x.code, sku: x.sku, source: 'at', by: `kod değiştirilemedi: ${x.code} başka üründe (${x.other})`, ours: x.name }));
  const matchList = [...match.matches].map(([code, x]) => ({ sacar: code, sku: x.row.sku, source: x.row.source, by: x.by, ours: x.row.name, override: OVERRIDE_SOURCES.includes(x.row.source) }));
  const blockedList = [...match.blocked].map(([code, x]) => ({ sacar: code, sku: x.row.sku, source: x.row.source, by: x.by, ours: x.row.name }));
  const c = plan.counts;
  say(
    `saçar: tarama #${scan.id} (${new Date(scan.finished_at).toISOString()}; ${items.length} ürün, fiyat = net × 1,22) uygulandı. ` +
      `${ours.length} Saçar ürünü: ${priceN} satır güncellendi (${stockN} stok değişti), listede olmayan ${c.unlisted}, fiyatı okunamayan ${c.unpriced}; ` +
      `Atalar ürünlerinden ${c.overridden} tanesinde fiyat/stok Saçar'dan${c.lost ? `, Saçar listesinden kalkan ${c.lost} eşlenmiş ürün stok dışı` : ''}; ` +
      `başka kaynakla çakıştığı ya da çakışabileceği için eklenmeyen ${matchList.filter((m) => !m.override).length + blockedList.length} (onay için stats.sacar.conflicts; SACAR_MANUAL_MATCH)` +
      `${match.pending.size ? `, markası doğrulanacak ${match.pending.size}` : ''}, yedek parça olduğu için eklenmeyen ${spare.size}` +
      `${spare.size ? ` (${spareList.slice(0, 10).map((x) => `${x.code} ${x.title}`).join('; ')}${spare.size > 10 ? '; … tamamı stats.sacar.spare' : ''})` : ''}; ` +
      `${adopted.done.length ? `Saçar'a geçen (kodu Saçar koduna çevrilen) Atalar ürünü ${adopted.done.length}: ${adopted.done.slice(0, 6).map((x) => `${x.from} → ${x.to}`).join(', ')}; ` : ''}` +
      `${adopted.collisions.length ? `kodu başka üründe olduğu için geçirilemeyen ${adopted.collisions.length}; ` : ''}` +
      `${replaced.done.length ? `yerine Saçar ürünü eklenip kaldırılan eski ürün ${replaced.done.length}: ${replaced.done.map((x) => `${x.from} → ${x.to}`).join(', ')}; ` : ''}` +
      `${replaced.waiting.length ? `Saçar ürünü henüz hazır olmadığı için kaldırılmayan eski ürün ${replaced.waiting.length}: ${replaced.waiting.join(', ')}; ` : ''}` +
      `${created} yeni ürün eklendi${waiting ? `, ürün sayfası henüz okunmamış ${waiting} ürün sonraki turda` : ''}` +
      `${plan.warnings.length ? `; UYARI ${plan.warnings.length}: ${plan.warnings.slice(0, 6).join('; ')}` : ''}.`
  );
  return {
    scan: scan.id,
    count: items.length,
    own: ours.length,
    updated: priceN,
    added: created,
    waiting,
    spareCount: spare.size,
    spare: spareList.slice(0, 500),
    counts: c,
    matches: matchList.slice(0, 300),
    matchCount: matchList.length,
    conflicts: [...adoptConflicts, ...matchList.filter((m) => !m.override), ...blockedList].slice(0, 300),
    adopted: adopted.done.slice(0, 300),
    replaced: replaced.done,
    replaceWaiting: replaced.waiting,
    ambiguous: match.ambiguous.slice(0, 100),
    held: held ? closing.length : 0,
    warnings: plan.warnings.slice(0, 50),
  };
}
