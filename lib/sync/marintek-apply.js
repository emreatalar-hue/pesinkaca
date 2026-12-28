// marintek.store taramasının eşitlemede ürünlere uygulanması (lib/sync/run.js çağırır). Sayfa okunmaz; son geçerli tarama
// (marintek_scans / marintek_pages) kullanılır.
// - Yeni tarama henüz uygulanmadıysa (fresh): fiyat, stok, içerik güncellenir ve yeni ürünler eklenir (parti parti).
// - Aksi hâlde: son taramanın döviz fiyatları günün kuruyla yeniden hesaplanır, stok son taramadaki gibi; içerik ve ekleme yok.
// - Otorite: 'marintek' satırları ve tüm X-Cape ürünleri (bugün sualtiscooter 'su' satırları da). Başka kaynaktaki bir ürünle aynı kod /
//   üretici parça no / ad / marka+model taşıyan marintek çeşidi eklenmez (o ürüne dokunulmaz) ve çakışma listesine yazılır.
// - Toplu kapatma koruması: stoktaki 'marintek' ürünlerinin çoğu (en az 50 ve %20'den fazlası) bu turda kapanacaksa hiçbiri kapanmaz.
import { query, many } from '../db.js';
import { planMarintek, toMarintekItem, marintekRate, isXCape, derivedRates, fetchTcmb, massClose, CURRENCIES } from './marintek.js';
import { placeMarintek } from './marintek-cats.js';
import { lastDoneScan, loadMarintekScan, pageData } from './marintek-store.js';
import { skuKey, nameKey, modelKey } from './dedupe.js';
import { registerImages, localUrl } from '../image-cache.js';

const CHUNK = 200;

/**
 * Başka kaynaktaki ürünlerle çakışan marintek kodları (saf). others: [{ sku, name, brand, mpn, source }] (marintek'in otorite olmadığı
 * ürünler); variants: marintek çeşitleri. Dönüş: Map(KOD → { reason, sku, source, name }). Aynı ürün kaydı birden çok çeşitle
 * eşleşebilir. Kurallar (ilk tutan): aynı ürün kodu, kod = üretici parça no (mpn), aynı ad, aynı marka + model kodu.
 */
export function findConflicts(variants, others) {
  const bySku = new Map();
  const byMpn = new Map();
  const byName = new Map();
  const byModel = new Map();
  for (const o of others) {
    const s = skuKey(o.sku);
    if (s && !bySku.has(s)) bySku.set(s, o);
    const m = skuKey(o.mpn);
    if (m && !byMpn.has(m)) byMpn.set(m, o);
    const n = nameKey(o.name);
    if (n && !byName.has(n)) byName.set(n, o);
    const k = modelKey(o.brand, o.name);
    if (k && !byModel.has(k)) byModel.set(k, o);
  }
  const out = new Map();
  for (const v of variants) {
    const s = skuKey(v.sku);
    const hit = (s && bySku.get(s) && ['aynı ürün kodu', bySku.get(s)]) || (s && byMpn.get(s) && ['kod = üretici parça no', byMpn.get(s)]) || (byName.get(nameKey(v.name)) && ['aynı ad', byName.get(nameKey(v.name))]);
    const mk = !hit && v.brand ? modelKey(v.brand, v.name) : '';
    const m = hit || (mk && byModel.get(mk) && ['aynı marka + model', byModel.get(mk)]);
    if (m) out.set(v.sku, { reason: m[0], sku: m[1].sku, source: m[1].source, name: m[1].name });
  }
  return out;
}

/**
 * Kurlar: fiyat için TCMB efektif satış (yoksa sayfa oranı); doğrulama için sayfa oranı TCMB'ye %2'den yakınsa sayfa oranı (marintek'in
 * o gün kullandığı kur; tarama 15:30'daki kur değişimine denk gelebilir), değilse TCMB. Dönüş: { rates, checkRates, source }.
 */
export function chooseRates(tcmb, page) {
  const rates = {};
  const checkRates = {};
  const source = {};
  for (const cur of CURRENCIES) {
    const t = tcmb?.[cur];
    const p = page?.[cur];
    if (t > 0) {
      rates[cur] = t;
      source[cur] = 'TCMB';
    } else if (p > 0) {
      rates[cur] = p;
      source[cur] = 'sayfa oranı';
    }
    if (p > 0 && t > 0 && Math.abs(p / t - 1) <= 0.02) checkRates[cur] = p;
    else if (t > 0 || p > 0) checkRates[cur] = t || p;
  }
  return { rates, checkRates, source };
}

/**
 * Eşitleme turunda marintek. existing: Map(BÜYÜK KOD → ürün satırı); sd / mtStock: diğer kaynakların fiyat/stok geçersiz kılma tabloları
 * (X-Cape 'su' satırları için); upsert(it, existing, stats): run.js'teki ürün yazma işlevi. Dönüş: stats.marintek'e yazılacak özet.
 */
// priceOwned: fiyatı başka bir öncelikli kaynağa ait ürünler (solarpanelim.com; BÜYÜK KOD → { price }): marintek bunların fiyatını yazmaz
// (stok ve içerik marintek'ten sürer).
export async function applyMarintek({ existing, sd, mtStock, upsert, stats, say, removed = new Set(), fetchTcmbImpl = fetchTcmb, priceOwned = new Map() }) {
  const indirim = marintekRate();
  const rawInd = process.env.MARINTEK_INDIRIM;
  if (rawInd !== undefined && String(rawInd).trim() !== '' && Number(rawInd) !== indirim) say(`UYARI marintek: MARINTEK_INDIRIM="${rawInd}" geçersiz (0 ile 50 arası bir yüzde olmalı); %${indirim} kullanıldı.`);
  const ours = (await many(
    `SELECT sku, name, brand, source, coalesce(source_price, price) AS price, coalesce(source_in_stock, in_stock) AS in_stock FROM products
      WHERE source = 'marintek' OR brand ~* '^x-?cape$' OR name ~* '^x-?cape\\M'`
  ))
    .filter(isXCape)
    .filter((r) => !removed.has(r.sku.toUpperCase()));
  // Son durumu koru: X-Cape (başka kaynaktaki) ürünlerinin fiyat/stoğu olduğu gibi kalır; marintek satırlarına dokunulmaz.
  const keepAll = (why) => {
    for (const r of ours) {
      const k = r.sku.toUpperCase();
      if (r.source === 'marintek') continue;
      if (!sd.has(k)) sd.set(k, { price: Number(r.price), listPrice: null });
      mtStock.set(k, !!r.in_stock);
    }
    say(`marintek: ${why}; ${ours.length} ürünün fiyat/stoğu olduğu gibi korundu, yeni ürün eklenmedi, ürün satıştan kaldırılmadı.`);
    return null;
  };
  const scan = await lastDoneScan();
  if (!scan) return keepAll('henüz tamamlanmış tarama yok (tarama Pzt/Çar/Cum 15:00)');
  const fresh = !scan.applied_at;
  const { variants, failedSlugs, prevMap } = await loadMarintekScan(scan.id);
  if (!variants.length) return keepAll(`tarama #${scan.id} çeşit içermiyor`);
  const tcmb = await fetchTcmbImpl();
  const page = derivedRates(variants);
  const { rates, checkRates, source } = chooseRates(tcmb, page);
  if (!Object.keys(rates).length) return keepAll('kur alınamadı (TCMB ve sayfa oranı yok)');
  if (!tcmb) say(`UYARI marintek: TCMB kuru alınamadı; sayfalardaki oranlardan türetilen kur kullanıldı (${JSON.stringify(page)}).`);

  // Çakışma: marintek kodunun başka kaynaktaki bir ürünle aynı ürün olması (otorite olmadığımız satırlar).
  const mine = new Set(ours.map((r) => r.sku.toUpperCase()));
  const others = (await many("SELECT sku, name, brand, mpn, source FROM products WHERE source <> 'marintek'")).filter((o) => !mine.has(o.sku.toUpperCase()));
  const conflicts = findConflicts(variants.filter((v) => !mine.has(v.sku)), others);
  const blocked = new Map([...conflicts].map(([k, c]) => [k, `çakışma: ${c.reason}, ${c.source} ${c.sku}`]));

  const plan = planMarintek({ ours, variants, rates, checkRates, indirim, failedSlugs, prevMap, removed, fresh, blocked });
  const own = new Map(ours.filter((r) => r.source === 'marintek').map((r) => [r.sku.toUpperCase(), r]));
  // X-Cape satırları başka kaynakta (su): fiyat/stok o kaynağın yazımını ezer (run.js take ve son döngüler).
  for (const [k, o] of plan.prices) if (!own.has(k) && !priceOwned.has(k)) sd.set(k, o);
  for (const [k, v] of plan.stock) if (!own.has(k)) mtStock.set(k, v);

  // Toplu kapatma koruması ('marintek' satırları).
  const live = [...own.values()].filter((r) => r.in_stock);
  const closing = live.filter((r) => plan.stock.get(r.sku.toUpperCase()) === false);
  const held = massClose(live.length, closing.length);
  if (held) say(`UYARI marintek: stoktaki ${live.length} ürünün ${closing.length} tanesi bu turda kapanacaktı; toplu kapatma koruması nedeniyle hiçbiri satıştan kaldırılmadı (${closing.slice(0, 8).map((r) => r.sku).join(', ')}). Kontrol edin.`);

  // 'marintek' satırlarının fiyat/stoğu: değişenler toplu güncellenir.
  const ids = [];
  const prices = [];
  const stocks = [];
  for (const [k, r] of own) {
    const p = plan.prices.get(k);
    let st = plan.stock.get(k);
    if (st === undefined) continue;
    if (held && st === false && r.in_stock) st = true;
    const price = priceOwned.get(k)?.price ?? (p && p.price > 0 ? p.price : Number(r.price));
    const inStock = st && price > 0;
    if (Number(r.price) === price && !!r.in_stock === inStock) continue;
    ids.push(k);
    prices.push(price);
    stocks.push(inStock);
  }
  let priceN = 0;
  let stockN = 0;
  for (let i = 0; i < ids.length; i += 1000) {
    const r = await query(
      `UPDATE products p SET price = u.p, in_stock = u.s, synced_at = now(), updated_at = now()
         FROM unnest($1::text[], $2::numeric[], $3::boolean[]) AS u(k, p, s)
        WHERE upper(p.sku) = u.k AND p.source = 'marintek' AND (coalesce(p.source_price, p.price) <> u.p OR coalesce(p.source_in_stock, p.in_stock) <> u.s)`,
      [ids.slice(i, i + 1000), prices.slice(i, i + 1000), stocks.slice(i, i + 1000)]
    );
    priceN += r.rowCount;
  }
  // Eşitlemenin bellek tablosu da güncellenir (aşağıdaki içerik yazımı aynı değişikliği yeniden yazmasın).
  for (const [i, k] of ids.entries()) {
    const row = existing.get(k);
    if (row && !!row.in_stock !== stocks[i]) stockN++;
    if (row) {
      row.price = prices[i];
      row.in_stock = stocks[i];
    }
  }
  stats.price += priceN;
  stats.stock += stockN;

  // Yeni tarama: içerik (ad, açıklama, fotoğraf, kategori) yenilenir ve yeni ürünler eklenir; sayfa verisi 200'er sayfa okunur.
  let created = 0;
  let refreshed = 0;
  const unplaced = new Set();
  if (fresh) {
    const before = stats.created;
    const want = new Map(); // slug → [{ sku, price, add }]
    const push = (slug, x) => (want.get(slug) || want.set(slug, []).get(slug)).push(x);
    for (const v of plan.add) push(v.slug, { sku: v.sku, price: v.price, add: true });
    const bySku = new Map(variants.map((v) => [v.sku, v]));
    for (const [k] of own) {
      const v = bySku.get(k);
      const p = plan.prices.get(k);
      if (v && p && p.price > 0) push(v.slug, { sku: k, price: p.price, add: false });
    }
    const slugs = [...want.keys()];
    for (let i = 0; i < slugs.length; i += CHUNK) {
      const data = await pageData(slugs.slice(i, i + CHUNK));
      const items = [];
      for (const slug of slugs.slice(i, i + CHUNK)) {
        const p = data.get(slug);
        if (!p) continue;
        const place = placeMarintek((p.crumbs || []).map((c) => c.mt));
        if (!place.known) unplaced.add((p.crumbs || []).map((c) => c.name).join(' › ') || 'yolu yok');
        for (const x of want.get(slug)) {
          const v = (p.variants || []).find((y) => String(y.sku).toUpperCase() === x.sku);
          if (!v) continue;
          const it = toMarintekItem(p, v, x.price, { local: localUrl, place });
          if (priceOwned.has(x.sku)) it.price = priceOwned.get(x.sku).price; // fiyat solarpanelim'den
          let st = plan.stock.get(x.sku) ?? !!v.inStock;
          const cur = own.get(x.sku);
          if (held && cur?.in_stock && st === false) st = true;
          it.inStock = !!st && it.price > 0;
          items.push(it);
          if (x.add) created++;
          else refreshed++;
        }
      }
      await registerImages(items.flatMap((it) => it.imageSources));
      for (const it of items) await upsert(it, existing, stats);
    }
    await query('UPDATE marintek_scans SET applied_at = now() WHERE id = $1', [scan.id]);
    created = stats.created - before;
  }
  const c = plan.counts;
  say(
    `marintek: tarama #${scan.id} (${new Date(scan.finished_at).toISOString()}; ${scan.ok}/${scan.total} sayfa, ${variants.length} çeşit${failedSlugs.length ? `, okunamayan sayfa ${failedSlugs.length}: ürünleri korundu` : ''}) ${fresh ? 'uygulandı' : 'son tarama: fiyatlar günün kuruyla yeniden hesaplandı'}; ` +
      `kur ${CURRENCIES.filter((k) => rates[k]).map((k) => `${k} ${rates[k]} (${source[k]}${tcmb?.date && source[k] === 'TCMB' ? ` ${tcmb.date}` : ''})`).join(', ')}, indirim %${indirim}. ` +
      `${own.size} marintek ürünü: ${priceN} satır güncellendi (${stockN} stok değişti); X-Cape (diğer kaynak) ${[...plan.prices.keys()].filter((k) => !own.has(k)).length} ürün` +
      `${fresh ? `; ${created} yeni ürün eklendi, ${refreshed} ürünün içeriği yenilendi` : ''}` +
      `; fiyatsız (teklif ile) ${c.quote}, KDV doğrulaması tutmayan ${c.checkFail}, kuru olmayan ${c.noRate}; başka kaynakla çakıştığı için eklenmeyen ${conflicts.size}` +
      `${unplaced.size ? `; kategori ağacında olmayan yol (Diğer'e yerleşti) ${unplaced.size}: ${[...unplaced].slice(0, 5).join('; ')}` : ''}` +
      `${plan.warnings.length ? `; UYARI ${plan.warnings.length}: ${plan.warnings.slice(0, 6).join('; ')}` : ''}.`
  );
  return {
    scan: scan.id,
    fresh,
    rates,
    checkRates,
    count: variants.length,
    own: own.size,
    added: created,
    conflicts: [...conflicts].slice(0, 300).map(([k, x]) => ({ marintek: k, name: variants.find((v) => v.sku === k)?.name || '', reason: x.reason, source: x.source, sku: x.sku, ours: x.name })),
    conflictCount: conflicts.size,
    held: held ? closing.length : 0,
  };
}
