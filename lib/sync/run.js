// Eşitleme: kaynaklardan gelen ürünleri veritabanına işler. Kaynakta olmayan ürün silinmez, satışa kapatılır.
import { createHash } from 'node:crypto';
import { query, one, many, pool } from '../db.js';
import { fetchNutmecSkus, fetchKadmec, fetchSu, fetchAtalar, fetchBati, slugify, cleanHtml } from './sources.js';
import { savedKadmecGroups } from './nutmec.js';
import { makeDeduper, nameKey } from './dedupe.js';
import { keepLastSuca } from './suca.js';
import { fetchIrhalProducts, matchIrhal, toIrhalItem, irhalRate, oddPrice, IRHAL_NO_ADD } from './irhal.js';
import { applyMarintek } from './marintek-apply.js';
import { applySacar } from './sacar-apply.js';
import { applyKarfo } from './karfo-apply.js';
import { applyDeka } from './deka-apply.js';
import { codeKey as sacarCodeKey } from './sacar.js';
import { isMarineGroup } from './marintek-cats.js';
import { removedSkus } from '../removed.js';
import { fetchSolardepoPrices } from './solardepo.js';
import { applySolarpanelim } from './solarpanelim-apply.js';
import { fetchDalleProducts, matchDalle, havaleRate } from './dalle.js';
import { fetchKbk, KBK_GROUP } from './kbk.js';
import { fetchTeklif, TEKLIF_GROUP } from './teklif.js';
import { groupFromTitle } from './title-groups.js';
import { registerImages, localPhotos, localUrl, storedDims } from '../image-cache.js';
import { goodPhoto } from '../image-size.js';
import { subgroupFor } from './subgroups.js';
import groups from './groups.js';
import { guardPrice } from '../price-guard.js';
import { validGtin } from '../merchant-feed.js';

const LOCK_KEY = 772001; // aynı anda tek eşitleme çalışsın diye PostgreSQL danışma kilidi

export async function seedCategories() {
  for (const [i, g] of groups.entries()) {
    const html = g.text.map((p) => `<p>${p}</p>`).join('');
    // Yönetim panelinden değiştirilmiş bir kategori yazısının üzerine yazılmaz.
    await query(
      `INSERT INTO categories (slug, name, description_html, position) VALUES ($1, $2, $3, $4)
       ON CONFLICT (slug) DO UPDATE SET position = EXCLUDED.position,
         description_html = CASE WHEN categories.description_html = '' THEN EXCLUDED.description_html ELSE categories.description_html END`,
      [g.slug, g.name, html, i]
    );
  }
}

// Bu kaynaklardan gelen yeni ürünler, açıklamaları yeniden yazılana kadar sitede gösterilmez (HOLD_UNTIL_REWRITTEN, varsayılan
// kadmec,suca). irhaltarim.com.tr'den eklenen Suca ürünleri (suca) HOLD_UNTIL_REWRITTEN'da yazmasa da bekletilir; SUCA_HOLD=0
// suca'yı bekletmez.
// Kaynak metni yeniden yazılamayacak kadar kısa olan (200 karakter altı) ürünler bekletilmez.
const HOLD = new Set(String(process.env.HOLD_UNTIL_REWRITTEN ?? 'kadmec,suca').split(',').map((s) => s.trim()).filter(Boolean));
if (process.env.SUCA_HOLD === '0') HOLD.delete('suca');
else HOLD.add('suca');
// marintek.store'dan eklenen ürünler (marintek) bekletilmez: açıklama birebir hemen yayında, sonra yeniden yazma kuyruğuna girer
// (Emre'nin kararı, 2026-12-21). MARINTEK_HOLD=1 eski davranışa döner (yeniden yazılana kadar gizli).
if (process.env.MARINTEK_HOLD === '1') HOLD.add('marintek');
else HOLD.delete('marintek');
// Otomatik yazım kapalıysa (API anahtarı yok) ürün hiç açılamayacağı için bekletilmez.
const holdNew = (it) => it.holdPhoto === true || (HOLD.has(it.source) && String(it.desc || '').replace(/<[^>]+>/g, '').trim().length > 200);

// Açıklamanın düz metni (etiketler ve tüm boşluklar atılmış): kaynak yalnızca biçim değiştirdiyse (HTML → düz metin) ya da
// yalnızca fotoğraf/kategori gibi alanlar değiştiyse yazılmış özgün açıklama korunur.
const BARE = (x) => `lower(regexp_replace(regexp_replace(replace(coalesce(${x}, ''), chr(160), ' '), '<[^>]*>', '', 'g'), '\\s+', '', 'g'))`;

// Kaynağın verdiği alt kategori (yalnız marintek) özete eklenir; vermeyen kaynakların özeti değişmez.
const hashOf = (it) => createHash('sha256').update(JSON.stringify([it.name, it.desc, it.short, it.attrs, it.subcategories, it.images, it.group, it.brand, it.label, ...(it.subgroup ? [it.subgroup] : [])])).digest('hex');
// Ürünün alt kategorisi: kaynak verdiyse o (marintek), yoksa başlık kuralları.
const subOf = (it) => it.subgroup || subgroupFor(it.group, it.name);

/**
 * Kaynağın barkod (GTIN, yalnız denetim basamağı doğruysa) ve üretici parça no (mpn) bilgisini products.gtin / products.mpn'e
 * yazar (Merchant feed). İçerik özetine girmez; yalnız değişen satırlar güncellenir. Kaynakta olmayan değer silinir (uydurulmaz).
 */
async function writeIdentifiers(source, items) {
  const skus = [];
  const gtins = [];
  const mpns = [];
  for (const it of items) {
    if (!it || (it.gtin === undefined && it.mpn === undefined)) continue;
    skus.push(it.sku);
    const g = validGtin(it.gtin);
    // batiteknoloji'de gtin alanı çoğunlukla stok kodudur: stok kodu / mpn ile aynı değer barkod sayılmaz.
    gtins.push(g && ![it.sku, it.mpn].some((c) => String(c ?? '').replace(/[\s-]/g, '') === g) ? g : null);
    mpns.push(it.mpn ? String(it.mpn).trim().slice(0, 70) || null : null);
  }
  for (let i = 0; i < skus.length; i += 1000) {
    await query(
      `UPDATE products p SET gtin = u.g, mpn = u.m FROM unnest($1::text[], $2::text[], $3::text[]) AS u(s, g, m)
        WHERE p.sku = u.s AND p.source = $4 AND (p.gtin IS DISTINCT FROM u.g OR p.mpn IS DISTINCT FROM u.m)`,
      [skus.slice(i, i + 1000), gtins.slice(i, i + 1000), mpns.slice(i, i + 1000), source]
    );
  }
}

async function upsert(it, existing, stats) {
  const current = existing.get(it.sku.toUpperCase());
  // batiteknoloji.com'dan gelen bir ürünü diğer kaynaklardan biri de listelerse kayıt o kaynağa geçer
  // (silinmez; siparişlerdeki ürün bağlantısı korunur). İçerik ve fiyat aşağıda yeni kaynaktan yazılır.
  if (current && current.source === 'bati' && it.source !== 'bati') {
    await query("UPDATE products SET source=$2, content_hash='', photo_source=NULL WHERE id=$1", [current.id, it.source]);
    current.source = it.source;
    current.content_hash = '';
    current.photo_source = null;
    stats.takenOver = (stats.takenOver || 0) + 1;
  }
  if (current && current.source !== it.source) {
    stats.skipped++; // aynı kod başka bir kaynaktan gelmiş; dokunulmaz
    return;
  }
  // Teklif ürünü (lib/quote-only.js): fiyat 0 ama satışta; fiyat koruması stok dışı yapmaz.
  const quote = Boolean(it.quote);
  if (quote) it.price = 0;
  else if (guardPrice(it)) stats.unpriced = (stats.unpriced || 0) + 1;
  const hash = hashOf(it);
  if (!current) {
    // slugName: ad ürün kodunu zaten içeriyor (teklif kataloğu) → adres yalnız addan; kod iki kez yazılmaz.
    const base = (it.slugName ? slugify(it.name) : `${slugify(it.name)}-${slugify(it.sku)}`.replace(/^-|-$/g, '')) || slugify(it.sku);
    const insert = (slug) => query(
      `INSERT INTO products (sku, slug, source, name, brand, group_slug, subcategories, description_html, short_html, source_desc_html,
                             attrs, images, thumb, price, list_price, price_label, in_stock, content_hash, source_url, pending, subgroup, quote_only)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$8,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       ON CONFLICT DO NOTHING RETURNING id`,
      [it.sku, slug, it.source, it.name, it.brand, it.group, JSON.stringify(it.subcategories), it.desc, it.short, JSON.stringify(it.attrs), JSON.stringify(it.images), it.thumb, it.price, it.listPrice, it.label, it.inStock, hash, it.url, holdNew(it), subOf(it), quote]
    );
    // Alt kategori eklenirken yazılır (eskiden turun sonundaki regroupByTitle'a kadar 'diger' kalıyordu); grubu değişen üründe
    // de yeni grubun alt kategorisi yazılır. Başlığa göre grup düzeltmesi yine turun sonunda regroupByTitle'dadır.
    // Adres (slug) başka bir ürünle çakışırsa kısa bir ek ile yeniden denenir.
    let r = await insert(base);
    if (!r.rowCount) r = await insert(`${base.slice(0, 150)}-${hash.slice(0, 6)}`);
    if (r.rowCount) stats.created++;
    else stats.skipped++;
    return;
  }
  if (current.content_hash !== hash) {
    // Fotoğrafı magaza.atalarmakina.com'dan (at), irhaltarim.com.tr'den (irhal), eski sucagarden.com.tr döneminden (suca) gelen ya da
    // elle girilen ürünlerde kaynak fotoğrafları kullanılmaz.
    const keepPhotos = ['at', 'manual', 'suca', 'irhal'].includes(current.photo_source);
    await query(
      `UPDATE products SET name=$2, brand=$3, group_slug=$4, subcategories=$5, subgroup=CASE WHEN group_slug = $4 AND NOT $17::boolean THEN subgroup ELSE $16 END,
                           description_html=CASE WHEN rewritten AND ${BARE('source_desc_html')} = ${BARE('$6::text')} THEN description_html ELSE $6 END,
                           short_html=CASE WHEN rewritten AND ${BARE('source_desc_html')} = ${BARE('$6::text')} THEN short_html ELSE $7 END,
                           rewritten=(rewritten AND ${BARE('source_desc_html')} = ${BARE('$6::text')}), rewrite_fail=0, source_desc_html=$6,
                           pending=CASE WHEN $18::boolean THEN pending ELSE (coalesce(hold_pending, pending) AND $15::boolean) END,
                           attrs=$8, images=CASE WHEN $11 THEN images ELSE $9::jsonb END, thumb=CASE WHEN $11 THEN thumb ELSE $10 END,
                           price_label=$12, content_hash=$13, source_url=$14, synced_at=now(), updated_at=now()
        WHERE id=$1`,
      [current.id, it.name, it.brand, it.group, JSON.stringify(it.subcategories), it.desc, it.short, JSON.stringify(it.attrs), JSON.stringify(it.images), it.thumb, keepPhotos, it.label, hash, it.url, holdNew(it), subOf(it), Boolean(it.subgroup), it.source === 'teklif']
    );
    stats.content++;
  }
  if (Number(current.price) !== it.price || current.in_stock !== it.inStock || Number(current.list_price ?? 0) !== Number(it.listPrice ?? 0) || Boolean(current.quote_only) !== quote) {
    // Teklife dönen üründe elle fiyat kalmaz (ayrı komut: aynı komutta admin_price ve price yazılırsa tetikleyici eski kaynak fiyatını alır).
    if (quote && !current.quote_only) await query('UPDATE products SET admin_price=NULL WHERE id=$1 AND admin_price IS NOT NULL', [current.id]);
    await query('UPDATE products SET price=$2, list_price=$3, in_stock=$4, quote_only=$5, synced_at=now(), updated_at=now() WHERE id=$1', [current.id, it.price, it.listPrice, it.inStock, quote]);
    if (Number(current.price) !== it.price) stats.price++;
    if (current.in_stock !== it.inStock) stats.stock++;
  }
}

/** Tüm ürünlere başlık kurallarını uygular; değişen ürün sayısını döner. */
export async function regroupByTitle() {
  // Önce başlığa göre ana grup, ardından o grubun içinde başlığa göre alt kategori.
  const rows = await many('SELECT id, name, group_slug, subgroup, source FROM products');
  // marintek ürünleri (source='marintek') marintek'teki yerinde kalır (başlık kuralı grubunu değiştirmez); "Tekne ve Yat Malzemeleri"
  // gruplarında alt kategori de marintek'tendir. Başlık kuralları başka kaynaktan ürünü bu gruplara almaz (title-groups bu adresleri
  // döndürmez).
  const known = new Set((await many('SELECT slug FROM categories')).map((c) => c.slug));
  const ids = [];
  const groupsTo = [];
  const subsTo = [];
  let moved = 0;
  for (const r of rows) {
    // KBK (source='kbk') ürünleri her zaman Otomotiv Yedek Parça grubundadır (eşitleme bu turda KBK'yı okumasa da; KBK=0);
    // başka kaynaktan hiçbir ürün bu gruba başlıkla alınmaz.
    // Saçar (source='sacar') ürünleri lib/sync/sacar-cats.js'in yerleştirdiği grupta kalır; başlık kuralları başka ürünü model-ucaklar'a almaz.
    // Teklif kataloğu (source='teklif', dıştan takma motorlar) her zaman deniz-motoru'nda, alt kategorisi katalogdan (benzinli/elektrikli).
    // karfoshop (source='karfo') ürünlerinin grubu ve alt kategorisi lib/sync/karfo-cats.js'in yerleştirdiği gibi kalır.
    // dekamarine (source='deka') ürünleri lib/sync/deka-cats.js'in yerleştirdiği yerde kalır.
    const t = r.source === 'kbk' ? KBK_GROUP : r.source === 'teklif' ? TEKLIF_GROUP : r.source === 'marintek' || r.source === 'sacar' ? r.group_slug : r.source === 'karfo' || r.source === 'deka' ? r.group_slug : groupFromTitle(r.name, r.group_slug);
    const g = t && known.has(t) ? t : r.group_slug;
    const sub = isMarineGroup(g) || r.source === 'teklif' || r.source === 'karfo' || r.source === 'deka' ? r.subgroup || 'diger' : subgroupFor(g, r.name);
    if (g !== r.group_slug || sub !== r.subgroup) {
      ids.push(r.id);
      groupsTo.push(g);
      subsTo.push(sub);
      if (g !== r.group_slug) moved++;
    }
  }
  for (let i = 0; i < ids.length; i += 500) {
    await query(
      `UPDATE products p SET group_slug = u.g, subgroup = u.s FROM unnest($1::uuid[], $2::text[], $3::text[]) AS u(id, g, s)
        WHERE p.id = u.id`,
      [ids.slice(i, i + 500), groupsTo.slice(i, i + 500), subsTo.slice(i, i + 500)]
    );
  }
  return moved;
}

/**
 * Teklif ürünlerinin fotoğraf kapısı (Emre'nin kararları, 2026-12-23): kullanılabilir en az bir fotoğrafı olmayan teklif ürünü gizli bekler
 * (pending); fotoğraf inince kendiliğinden açılır. Kullanılabilir fotoğraf: sahibin fotoğrafı (public/teklif-foto, kuraldan muaf) ya da
 * sunucuya inmiş ve kaliteli distribütör fotoğrafı ("kaliteli ise al": en az 600 × 400 px ve 15 KB; lib/image-size.js). Düşük kaliteli
 * fotoğraflar gösterilmez; yalnız onları olan ürün meta.lowQuality ile işaretlenir. images = kullanılabilir fotoğraflar (sıra korunur; tam
 * liste meta.images'ta), thumb = ilki. Elle fotoğraf girilen ürün (data/images.json, photo_source 'manual') hazır sayılır, fotoğraflarına
 * dokunulmaz. Kaldırılan ürünler (data/removed.json, eski kod takma adlarıyla da) asla açılmaz. Eşitlemede ve fotoğraf turundan sonra
 * çalışır (scripts/sync.mjs). Dönüş: { shown, hidden, waiting, lowQuality: [SKU] } (bekleyen = fotoğrafı olmadığı için gizli, elle
 * gizlenenler ve kaldırılanlar hariç).
 */
export async function releaseTeklifPhotos() {
  const removed = await removedSkus();
  const rows = await many(
    `SELECT p.id, p.sku, p.images, p.thumb, p.meta, p.photo_source, coalesce(p.hold_pending, p.pending) AS held, p.admin_hidden FROM products p
      WHERE p.source = 'teklif' AND NOT (upper(p.sku) = ANY($1::text[]) OR p.id IN (SELECT product_id FROM sku_aliases WHERE old_key = ANY($1::text[])))`,
    [removed]
  );
  const listOf = (r) => (Array.isArray(r.meta?.images) ? r.meta.images : Array.isArray(r.images) ? r.images : []).map(String);
  const ids = rows.flatMap((r) => listOf(r).filter((u) => u.startsWith('/img/')).map((u) => u.slice(5)));
  const dims = await storedDims(ids);
  const upd = { id: [], pending: [], images: [], thumb: [], low: [] };
  const lowQuality = [];
  let shown = 0;
  let hidden = 0;
  let waiting = 0;
  for (const r of rows) {
    const manual = r.photo_source === 'manual' && Array.isArray(r.images) && r.images.length > 0;
    const list = listOf(r);
    const fetched = list.filter((u) => u.startsWith('/img/') && dims.has(u.slice(5)));
    const ok = manual ? r.images : list.filter((u) => u.startsWith('/teklif-foto/') || (u.startsWith('/img/') && dims.has(u.slice(5)) && goodPhoto(dims.get(u.slice(5)))));
    const low = !manual && ok.length === 0 && fetched.length > 0;
    if (low) lowQuality.push(r.sku);
    const pending = ok.length === 0;
    if (pending && !r.admin_hidden) waiting++;
    const images = ok.length ? ok : r.images;
    const thumb = ok.length ? ok[0] : r.thumb;
    if (Boolean(r.held) === pending && JSON.stringify(images) === JSON.stringify(r.images) && thumb === r.thumb && Boolean(r.meta?.lowQuality) === low) continue;
    upd.id.push(r.id);
    upd.pending.push(pending);
    upd.images.push(JSON.stringify(images));
    upd.thumb.push(thumb ?? null);
    upd.low.push(low);
    if (Boolean(r.held) !== pending) pending ? hidden++ : shown++;
  }
  for (let i = 0; i < upd.id.length; i += 500) {
    const sl = (a) => a.slice(i, i + 500);
    await query(
      `UPDATE products p SET pending = u.pe, images = u.im::jsonb, thumb = u.th, updated_at = now(),
              meta = CASE WHEN u.lo THEN p.meta || '{"lowQuality": true}'::jsonb ELSE p.meta - 'lowQuality' END
         FROM unnest($1::uuid[], $2::boolean[], $3::text[], $4::text[], $5::boolean[]) AS u(id, pe, im, th, lo)
        WHERE p.id = u.id`,
      [sl(upd.id), sl(upd.pending), sl(upd.images), sl(upd.thumb), sl(upd.low)]
    );
  }
  return { shown, hidden, waiting, lowQuality };
}

export async function syncAll(log = console.log) {
  // Danışma kilidi bağlantıya bağlıdır; bu yüzden eşitleme boyunca aynı bağlantı elde tutulur.
  const locker = await pool().connect();
  const lock = (await locker.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK_KEY])).rows[0];
  if (!lock.ok) {
    locker.release();
    return { skipped: 'Başka bir eşitleme sürüyor.' };
  }
  locker.on('error', () => {});
  let run = null;
  const stats = { created: 0, content: 0, price: 0, stock: 0, skipped: 0, gone: 0, photos: 0, failed: [] };
  const lines = [];
  const say = (m) => {
    lines.push(m);
    log(m);
  };
  try {
    run = await one('INSERT INTO sync_runs DEFAULT VALUES RETURNING id');
    await seedCategories();
    const existing = new Map((await many('SELECT id, sku, source, group_slug, content_hash, coalesce(source_price, price) AS price, list_price, coalesce(source_in_stock, in_stock) AS in_stock, photo_source, quote_only FROM products')).map((r) => [r.sku.toUpperCase(), r]));
    // nutmec.com listesi yalnız kadmec ürünlerinin vitrin grubu ve Atalar fotoğraf eşleşmesi içindir. Okunamazsa (Emre'nin kararı,
    // 2026-12-30) kadmec ve atalarmakina yine eşitlenir: mevcut kadmec ürünü sitedeki grubunda kalır, yeni ürün listedeki kategori
    // yoluyla gruplanır, Atalar fotoğrafı eşleştirilmez (mevcut fotoğraflar kalır). Tur başarılı sayılır, durum stats.nutmec'te ve
    // günlükte UYARI olarak durur; işçi NUTMEC_RETRY_HOURS sonra yeniden dener. Kayıtlı ürün yeterli değilse iki kaynak atlanır.
    let skus = null;
    let nutmecOk = true;
    try {
      skus = await fetchNutmecSkus();
      stats.nutmec = { ok: true, count: skus.size };
    } catch (err) {
      nutmecOk = false;
      skus = savedKadmecGroups(existing.values());
      stats.nutmec = { ok: false, error: String(err.message).slice(0, 200), fallback: skus?.size || 0 };
      if (skus) say(`UYARI nutmec: ${err.message}. Fiyat ve stok etkilenmedi: kadmec ürünlerinin sitede kayıtlı grupları kullanıldı (${skus.size} ürün), Atalar fotoğrafları eşleştirilmedi.`);
      else say(`HATA nutmec: ${err.message}. kadmec ve atalarmakina bu turda atlandı; ürünleri olduğu gibi kaldı.`);
    }
    const needSkus = () => {
      if (!skus) throw new Error('nutmec.com ürün kodları okunamadı');
    };
    const seen = new Set();
    const okSources = new Set();

    // solardepo.com fiyatları (Soleron, Pantec): eşlenen ürünlerin fiyatı kaynağı ne olursa olsun buradan yazılır.
    let sd = new Map();
    if (process.env.SOLARDEPO !== '0') {
      try {
        const r = await fetchSolardepoPrices();
        sd = r.prices;
        // Mevcut fiyatın yarısının altına inen ya da iki katını aşan fiyat hatalı okuma sayılır; o ürünün fiyatı kaynağından kalır.
        const odd = [];
        for (const [sku, o] of sd) {
          const cur = Number(existing.get(sku)?.price);
          if (cur > 0 && (o.price < cur * 0.5 || o.price > cur * 2)) {
            odd.push(`${sku} (${cur} → ${o.price})`);
            sd.delete(sku);
          }
        }
        stats.solardepoErrors = r.errors.length + odd.length;
        stats.solardepo = sd.size;
        say(`solardepo: ${sd.size} ürünün fiyatı okundu (%${r.rate} indirimli)${r.errors.length ? `; okunamayan ${r.errors.length}: ${r.errors.slice(0, 5).join(', ')}` : ''}${odd.length ? `; şüpheli fiyat nedeniyle atlanan ${odd.length}: ${odd.slice(0, 5).join(', ')}` : ''}.`);
      } catch (err) {
        say(`HATA solardepo: ${err.message}. Fiyatlar kaynaklarından kaldı.`);
      }
    }

    // www.solarpanelim.com (Lexron, Soleron, Pantec, Chisage, Deye; lib/sync/solarpanelim*.js; Emre'nin kararları 2026-12-28): yalnız FİYAT.
    // Sayfalar burada okunmaz (tarama her gün 05:40'ta ayrı çalışır, scripts/sync.mjs). Son geçerli taramayla eşlenen ürünlerin fiyatı
    // solarpanelim'de gösterilen KDV dahil fiyattır; solardepo dahil her kaynağın önündedir (solardepo fiyatının üzerine yazılır, sonraki
    // kaynaklar dolu anahtarı ezmez, Saçar'dan sonra ve son yazımdan önce yeniden konur). Stok ürünün kendi kaynağından.
    let spOwned = new Map();
    const reassertSolarpanelim = () => {
      for (const [k, o] of spOwned) sd.set(k, o);
    };
    if (process.env.SOLARPANELIM !== '0') spOwned = await applySolarpanelim({ existing, sd, stats, say, removed: new Set(await removedSkus()) });

    // dalle.com.tr havale fiyatları (Dalle ürünleri): eşlenen ürünlerin fiyatı kaynağı ne olursa olsun buradan yazılır.
    if (process.env.DALLE !== '0') {
      try {
        const theirs = await fetchDalleProducts();
        const ours = await many("SELECT sku, name FROM products WHERE name ILIKE 'dalle %'");
        const { prices, unmatched } = matchDalle(ours, theirs);
        const odd = [];
        let used = 0;
        for (const [sku, o] of prices) {
          const cur = Number(existing.get(sku)?.price);
          // Mevcut fiyatın yarısının altı ya da iki katının üstü hatalı eşleşme sayılır; o ürünün fiyatı kaynağından kalır.
          if (cur > 0 && (o.price < cur * 0.5 || o.price > cur * 2)) {
            odd.push(`${sku} (${cur} → ${o.price})`);
            continue;
          }
          if (!sd.has(sku)) {
            sd.set(sku, o);
            used++;
          }
        }
        stats.dalle = used;
        stats.dalleErrors = odd.length;
        say(`dalle: ${stats.dalle} ürünün fiyatı dalle.com.tr havale fiyatından alındı (%${havaleRate()} havale indirimi); eşleşmeyen ${unmatched.length}${odd.length ? `; şüpheli fiyat nedeniyle atlanan ${odd.length}: ${odd.slice(0, 5).join(', ')}` : ''}.`);
      } catch (err) {
        say(`HATA dalle: ${err.message}. Dalle fiyatları kaynaklarından kaldı.`);
      }
    }

    // irhaltarim.com.tr (Suca; lib/sync/irhal.js): sitedeki Suca ürünleri (başka kaynaklardan gelenler ve daha önce sucagarden.com.tr'den
    // eklenmiş 'suca' satırları) irhaltarim ürünleriyle eşlenir. Eşlenenlerde fiyat = havale fiyatı (gösterilen fiyattan düşükse) ya da
    // gösterilen fiyat - %IRHAL_INDIRIM, liste fiyatı yok; stok irhaltarim'den; fotoğraf yalnızca ürünün hiç fotoğrafı yoksa.
    // Eşlenmeyen irhaltarim ürünleri aşağıda 'suca' kaynağıyla (kod IRHAL-<kimlik>) eklenir. Okunamazsa / bu turda çekilmezse son
    // eşlenen ürünlerin fiyat ve stoğu korunur, yeni ürün eklenmez, hiçbir Suca ürünü satıştan kalkmaz.
    let suca = null;
    const sucaStock = new Map(); // BÜYÜK KOD → irhaltarim stok durumu
    const sucaPhotos = new Map(); // BÜYÜK KOD → irhaltarim fotoğraf adresleri (fotoğrafı olmayan ürünlere yazılır)
    const sucaGuarded = new Set(); // fiyat korumasına takılan eşlenmiş ürünler (bu turda dokunulmaz, satıştan kalkmaz)
    if (process.env.SUCA !== '0') {
      const last = await one("SELECT stats->>'irhalAt' AS at, stats->>'irhalCount' AS n FROM sync_runs WHERE stats ? 'irhalAt' ORDER BY id DESC LIMIT 1");
      let saved = [];
      try {
        saved = (await one("SELECT stats->'sucaSkus' AS s FROM sync_runs WHERE stats ? 'sucaSkus' ORDER BY id DESC LIMIT 1"))?.s || [];
      } catch (e) {
        say(`HATA suca: son eşleme listesi okunamadı (${e.message}).`);
      }
      // Son başarılı turun eşleme haritası (BÜYÜK site kodu → irhaltarim kimliği): sayfası okunamayan ürünleri bulmak için.
      let prevMap = {};
      try {
        prevMap = (await one("SELECT stats->'irhalMap' AS m FROM sync_runs WHERE stats ? 'irhalMap' ORDER BY id DESC LIMIT 1"))?.m || {};
      } catch (e) {
        say(`HATA suca: son eşleme haritası okunamadı (${e.message}).`);
      }
      // Son başarılı turda eşlenen ürünlerin mevcut fiyatı ve stoğu sabitlenir; kaynakları bu turda bunları geri yazamaz.
      const keepLast = (why) => {
        const kept = keepLastSuca(saved, existing, sd, sucaStock);
        stats.sucaSkus = saved;
        stats.irhalMap = prevMap;
        say(`suca: ${why}; eşlenen ${kept} ürünün fiyat/stoğu son çekimdeki gibi korundu, yeni Suca ürünü eklenmedi, Suca ürünü satıştan kaldırılmadı.`);
      };
      const rate = irhalRate();
      const rawRate = process.env.IRHAL_INDIRIM;
      if (rawRate !== undefined && String(rawRate).trim() !== '' && Number(rawRate) !== rate) say(`UYARI suca: IRHAL_INDIRIM="${rawRate}" geçersiz (0 ile 50 arası bir yüzde olmalı); %${rate} kullanıldı.`);
      if (process.env.SUCA_INDIRIM !== undefined && String(process.env.SUCA_INDIRIM).trim() !== '') say('UYARI suca: SUCA_INDIRIM artık kullanılmıyor (Suca fiyatları irhaltarim.com.tr\'den, indirim IRHAL_INDIRIM); Easypanel\'den silinebilir.');
      // irhaltarim'e saygı: ürün sayfaları en sık IRHAL_INTERVAL_HOURS saatte bir (varsayılan 2) taranır; dağıtım sonrası açılış
      // eşitlemeleri ya da elle eşitlemeler arka arkaya gelirse tarama tekrarlanmaz.
      const hours = Math.max(1, Number(process.env.IRHAL_INTERVAL_HOURS) || 2);
      if (last?.at && Date.now() - new Date(last.at).getTime() < (hours - 0.5) * 3600_000) {
        stats.irhalAt = last.at;
        stats.irhalCount = Number(last.n) || 0;
        keepLast(`irhaltarim son tarama ${new Date(last.at).toISOString()}; ${hours} saat dolmadığı için bu turda taranmadı`);
      } else {
        try {
          const got = await fetchIrhalProducts({ rate });
          const lastN = Number(last?.n) || 0;
          // Yarım liste "ürün kalktı" sayılmasın: önceki taramanın %70'inden azı okunduysa tur geçersiz.
          if (lastN >= 100 && got.products.length < lastN * 0.7) throw new Error(`yalnızca ${got.products.length} ürün okundu (önceki tarama ${lastN})`);
          // Kaldırılan (data/removed.json) ürünler eşlemeye girmez; IRHAL-* satırları aşağıda 'suca' kaynağı olarak işlenir.
          const removed = new Set(await removedSkus());
          const rows = (
            await many(
              `SELECT sku, name, source FROM products
                WHERE (source <> 'suca' AND (name ILIKE '%suca%' OR brand ILIKE 'suca')) OR (source = 'suca' AND sku NOT ILIKE 'IRHAL-%')`
            )
          ).filter((x) => !removed.has(x.sku.toUpperCase()));
          const r = matchIrhal(rows, got.products);
          // Sayfa biçimi değişip başlıklar bozulursa eşlenenlerin hepsi kaynak fiyatına dönerdi: önceki eşlemenin yarısından azı
          // eşlendiyse tur geçersiz.
          if (saved.length >= 50 && r.matches.size < saved.length * 0.5) throw new Error(`yalnızca ${r.matches.size} ürün eşlendi (önceki tur ${saved.length})`);
          const srcOf = new Map(rows.map((x) => [x.sku.toUpperCase(), x.source]));
          // Sayfası bu turda okunamayan (geçici hata) irhaltarim ürününe son turda eşlenmiş ürünler: fiyat/stok son çekimdeki gibi
          // sabitlenir, fotoğrafa dokunulmaz, satıştan kalkmaz (eksik sayfa yüzünden başka bir adaya da eşlenmez).
          const failedIds = new Set((got.failedIds || []).map(String));
          const pinned = Object.entries(prevMap).filter(([, id]) => failedIds.has(String(id))).map(([k]) => k.toUpperCase());
          // Harita henüz yoksa (irhaltarim'e geçişten sonraki ilk tur) okunamayan sayfa varken hangi ürünün etkilendiği bilinemez: bu
          // turda eşlenmeyen, son turda eşlenmiş tüm ürünler korunur; eski 'suca' satırları satıştan kaldırılmaz (aşağıda).
          const noMap = failedIds.size > 0 && Object.keys(prevMap).length === 0;
          if (noMap) for (const k of saved) if (!r.matches.has(String(k).toUpperCase())) pinned.push(String(k).toUpperCase());
          const pinnedSet = new Set(pinned);
          keepLastSuca(pinned, existing, sd, sucaStock);
          for (const k of pinned) sucaGuarded.add(k);
          const prevUp = Object.fromEntries(Object.entries(prevMap).map(([k, v]) => [k.toUpperCase(), String(v)]));
          const irhalMap = Object.fromEntries(pinned.filter((k) => existing.has(k) && prevUp[k]).map((k) => [k, prevUp[k]]));
          // Başka kaynaktaki bir ürünle eşlenen irhaltarim ürünü bir 'suca' satırına verilmez (o satır mükerrerdir, satıştan kalkar).
          const otherItems = new Set([...r.matches].filter(([k]) => srcOf.get(k) !== 'suca').map(([, v]) => v.item));
          const claimed = new Set(); // eşlenen irhaltarim ürünleri: yeni ürün olarak eklenmez
          const rowItems = new Set();
          const links = new Map(); // yeniden bağlanan 'suca' satırı → irhaltarim adresi
          const dupRows = [];
          const odd = [];
          let used = 0;
          let byHand = 0;
          let noPrice = 0;
          for (const [sku, { item, by }] of r.matches) {
            if (pinnedSet.has(sku)) continue;
            const isRow = srcOf.get(sku) === 'suca';
            if (isRow && (otherItems.has(item) || rowItems.has(item))) {
              dupRows.push(sku);
              continue;
            }
            if (isRow) rowItems.add(item);
            claimed.add(item);
            if (!(item.ourPrice > 0)) {
              // Fiyat okunamadı: fiyat yazılmaz (0 asla yazılmaz), ürün bu turda stok dışı.
              noPrice++;
              sucaStock.set(sku, false);
              irhalMap[sku] = item.id;
              continue;
            }
            const cur = Number(existing.get(sku)?.price);
            // Mevcut fiyatın yarısının altı ya da iki katının üstü hatalı eşleşme sayılır: ürüne bu turda dokunulmaz.
            if (oddPrice(cur, item.ourPrice)) {
              odd.push(`${sku} (${cur} → ${item.ourPrice})`);
              sucaGuarded.add(sku);
              irhalMap[sku] = item.id;
              continue;
            }
            irhalMap[sku] = item.id;
            if (by === 'elle') byHand++;
            if (isRow) links.set(sku, item.url);
            sucaStock.set(sku, item.inStock);
            if (item.images.length) sucaPhotos.set(sku, item.images);
            if (!sd.has(sku)) {
              sd.set(sku, { price: item.ourPrice, listPrice: null });
              used++;
            }
          }
          suca = { products: got.products, claimed, blocked: r.blockedTheirs, links, rate, failedIds: [...failedIds], noMap };
          stats.irhalMap = irhalMap;
          stats.suca = sucaStock.size;
          stats.sucaErrors = odd.length;
          stats.sucaSkus = [...sucaStock.keys(), ...sucaGuarded];
          stats.irhalAt = new Date().toISOString();
          stats.irhalCount = got.products.length;
          say(
            `suca: irhaltarim.com.tr'den ${got.products.length}/${got.total} Suca ürünü okundu${got.gone.length ? ` (kaldırılmış ${got.gone.length})` : ''}${got.failed.length ? `; okunamayan ${got.failed.length}: ${got.failed.slice(0, 5).join(', ')} (bu sayfalara eşlenmiş ${pinned.length} ürün son çekimdeki gibi korundu)` : ''}. ` +
              `${sucaStock.size} ürünümüz eşlendi (${links.size} eski 'suca' satırı yeniden bağlandı, ${byHand} elle); ${used} ürünün fiyatı irhaltarim'den alındı (havale fiyatı ya da %${rate} indirimli), stokları irhaltarim'den` +
              `${noPrice ? `; fiyatı okunamayan ${noPrice} ürün stok dışı` : ''}; belirsiz olduğu için eşlenmeyen ${r.ambiguous.length}${r.ambiguous.length ? `: ${r.ambiguous.slice(0, 5).join(', ')}` : ''}` +
              `${dupRows.length ? `; başka bir ürünle aynı olduğu için satıştan kalkacak 'suca' satırı ${dupRows.length}: ${dupRows.slice(0, 5).join(', ')}` : ''}${odd.length ? `; şüpheli fiyat nedeniyle atlanan ${odd.length}: ${odd.slice(0, 5).join(', ')}` : ''}.`
          );
        } catch (err) {
          // irhalAt yazılmaz: aralık yalnızca başarılı taramadan sayılır, bir sonraki turda yeniden denenir.
          stats.sucaErrors = 1;
          keepLast(`HATA irhaltarim okunamadı (${err.message})`);
        }
      }
    }

    // marintek.store (tüm katalog; lib/sync/marintek*.js; Emre'nin kararları 2026-12-18 / 2026-12-21): sayfalar burada okunmaz; tam
    // tarama Pzt/Çar/Cum 15:00'te ayrı çalışır (scripts/sync.mjs) ve sonucu marintek_pages'te durur. Son geçerli tarama henüz
    // uygulanmadıysa fiyat/stok/içerik yazılır ve yeni ürünler eklenir; aksi hâlde son taramanın döviz fiyatları günün kuruyla yeniden
    // hesaplanır. X-Cape ürünlerinde (bugün sualtiscooter 'su') marintek fiyatı diğer kaynakları ezer, stok marintek'ten. Hiç geçerli
    // tarama yoksa ya da kur alınamazsa son durum korunur.
    const mtStock = new Map(); // BÜYÜK KOD → marintek stok durumu (X-Cape, diğer kaynaktaki satırlar)
    if (process.env.MARINTEK !== '0') {
      try {
        stats.marintek = await applyMarintek({ existing, sd, mtStock, upsert, stats, say, removed: new Set(await removedSkus()), priceOwned: spOwned });
      } catch (err) {
        stats.marintekErrors = 1;
        say(`HATA marintek: ${err.message}. marintek ürünlerine bu turda dokunulmadı.`);
      }
    }

    // www.sacarmakina.com.tr (Saçar Makina; lib/sync/sacar*.js; Emre'nin kararları 2026-12-22): sayfalar burada okunmaz; tarama Pzt/Çar/Cum
    // 15:00'te ayrı çalışır (scripts/sync.mjs). Son geçerli taramanın fiyat (net × 1,22) ve stoğu 'sacar' ürünlerine yazılır; Saçar'la
    // eşleşen Atalar ('at') ürünlerinde fiyat/stok Saçar'dan gelir (sd / sacarStock; Atalar yazamaz); yeni ürünler eklenir.
    const sacarStock = new Map(); // BÜYÜK KOD → Saçar stok durumu (Saçar'a eşlenen Atalar satırları)
    if (process.env.SACAR !== '0') {
      try {
        stats.sacar = await applySacar({ existing, sd, sacarStock, upsert, stats, say, removed: new Set(await removedSkus()) });
      } catch (err) {
        stats.sacarErrors = 1;
        say(`HATA saçar: ${err.message}. Saçar ürünlerine bu turda dokunulmadı.`);
        // Önceki turun eşlemesi korunur; eşlenmiş Atalar ürünlerinin fiyat/stoğu olduğu gibi kalır (Atalar bu turda da yazamaz).
        try {
          stats.sacarMatched = (await one("SELECT stats->'sacarMatched' AS m FROM sync_runs WHERE stats ? 'sacarMatched' ORDER BY id DESC LIMIT 1"))?.m || {};
          for (const k of Object.keys(stats.sacarMatched)) {
            const row = existing.get(k.toUpperCase());
            if (!row) continue;
            if (Number(row.price) > 0 && !sd.has(k.toUpperCase())) sd.set(k.toUpperCase(), { price: Number(row.price), listPrice: null });
            sacarStock.set(k.toUpperCase(), !!row.in_stock);
          }
        } catch {
          /* yok */
        }
      }
    }

    reassertSolarpanelim(); // marintek / Saçar eşlemesi solarpanelim fiyatını ezemez

    // Sitede 'sacar' kaynağıyla bulunan ürün kodları (önek/soneksiz): Atalar listesine sonradan aynı ürün gelirse yeni kayıt açılmaz.
    const sacarKeys = new Set((await many("SELECT sku FROM products WHERE source = 'sacar'")).map((r) => sacarCodeKey(r.sku)).filter(Boolean));
    // Saçar'a geçmiş ve yerine Saçar ürünü eklenmiş ürünlerin eski Atalar kodları (sku_aliases): Atalar bu kodlarla bir daha ürün eklemez, yazmaz.
    const aliasRows = await many('SELECT old_key, code_key FROM sku_aliases');
    const aliasKeys = new Set(aliasRows.map((r) => r.old_key));
    for (const r of aliasRows) if (r.code_key) sacarKeys.add(r.code_key);
    let sacarDup = 0;

    const take = async (name, load, { minOverlap = 0 } = {}) => {
      try {
        const items = await load();
        // Kaynağın ürün kodu biçimi değişirse (ör. kod yerine sayısal kimlik) mevcut ürünlerin hepsi satıştan kalkıp kopyaları
        // eklenirdi; kodların çoğu eşleşmiyorsa kaynak bu turda işlenmez.
        if (minOverlap) {
          const prev = [...existing.values()].filter((r) => r.source === name);
          const got = new Set(items.map((it) => it.sku.toUpperCase()));
          const hit = prev.filter((r) => got.has(r.sku.toUpperCase())).length;
          if (prev.length >= 100 && hit < prev.length * minOverlap) throw new Error(`ürün kodlarının yalnızca ${hit}/${prev.length} tanesi listede bulundu; kod biçimi değişmiş olabilir, ürünlere dokunulmadı`);
        }
        for (const it of items) {
          if (name === 'at' && (aliasKeys.has(it.sku.toUpperCase()) || (!existing.has(it.sku.toUpperCase()) && sacarKeys.has(sacarCodeKey(it.sku))))) {
            sacarDup++; // Saçar ürünü zaten sitede: Atalar kopyası eklenmez
            continue;
          }
          const o = sd.get(it.sku.toUpperCase());
          if (o) {
            it.price = o.price;
            it.listPrice = o.listPrice;
          }
          const st = sucaStock.get(it.sku.toUpperCase()) ?? mtStock.get(it.sku.toUpperCase()) ?? sacarStock.get(it.sku.toUpperCase());
          if (st !== undefined) it.inStock = st;
          await upsert(it, existing, stats);
          seen.add(it.sku.toUpperCase());
        }
        await writeIdentifiers(name, items).catch((err) => say(`UYARI ${name}: barkod/parça no yazılamadı (${err.message}).`));
        okSources.add(name);
        say(`${name}: ${items.length} ürün işlendi.${name === 'at' && sacarDup ? ` Saçar'da zaten bulunan ${sacarDup} ürün yeniden eklenmedi.` : ''}`);
      } catch (err) {
        stats.failed.push(name);
        say(`HATA ${name}: ${err.message}. Bu kaynağın ürünleri olduğu gibi bırakıldı.`);
      }
    };

    await take(
      'kadmec',
      async () => {
        needSkus();
        const items = await fetchKadmec(skus);
        await registerImages(items.flatMap((it) => it.imageSources || []));
        return items;
      },
      { minOverlap: 0.5 }
    );
    await take('su', () => fetchSu());
    let photos = new Map();
    await take('at', async () => {
      needSkus();
      const saved = (await one("SELECT stats->'rates' AS rates FROM sync_runs WHERE stats ? 'rates' ORDER BY id DESC LIMIT 1"))?.rates || {};
      const at = await fetchAtalar(nutmecOk ? skus : null, saved);
      stats.rates = at.rates;
      photos = at.photos;
      for (const s of at.skippedSkus || []) seen.add(s.toUpperCase());
      if (at.skippedFx) say(`Döviz kuru okunamadığı için ${at.skippedFx} dövizli ürün bu turda atlandı.`);
      return at.items;
    });

    // KBK Makine otomotiv yedek parçaları (lib/sync/kbk.js): sabit liste data/kbk-products.json (PDF fiyat listesinden), fotoğraflar
    // public/kbk/. Listeden çıkan ürün satıştan kalkar; liste okunamazsa bu kaynağın ürünlerine dokunulmaz. Kapatmak için KBK=0
    // (ürünler olduğu gibi kalır).
    if (process.env.KBK !== '0') await take('kbk', () => fetchKbk());

    // batiteknoloji.com: her eşitleme saatinde çekilir (en sık BATI_INTERVAL_HOURS saatte bir, varsayılan 2). Diğer kaynaklarda zaten
    // bulunan ürünler ve listenin kendi içindeki tekrarları alınmaz. Atlanan turda bu kaynağın ürünlerine dokunulmaz.
    const batiHours = Math.max(1, Number(process.env.BATI_INTERVAL_HOURS || 2));
    const lastBati = (await one("SELECT stats->>'batiAt' AS at FROM sync_runs WHERE stats ? 'batiAt' ORDER BY id DESC LIMIT 1"))?.at;
    if (process.env.BATI_FEED === '') {
      const off = await query("UPDATE products SET in_stock=false, synced_at=now(), updated_at=now() WHERE source='bati' AND coalesce(source_in_stock, in_stock)");
      say(`bati: kapalı (BATI_FEED boş); ${off.rowCount} ürün satıştan kaldırıldı.`);
    } else if (lastBati && Date.now() - new Date(lastBati).getTime() < (batiHours - 0.5) * 3600_000) {
      stats.batiAt = lastBati;
      say(`bati: son çekim ${new Date(lastBati).toISOString()}; ${batiHours} saat dolmadığı için bu turda çekilmedi.`);
    } else {
      await take('bati', async () => {
        const others = await many("SELECT sku, name, brand, price FROM products WHERE source <> 'bati'");
        const known = new Set((await many("SELECT upper(sku) AS s FROM products WHERE source = 'bati'")).map((r) => r.s));
        const { kept, dupOthers, dupSelf } = makeDeduper(others, known)(await fetchBati());
        say(`bati: ${dupOthers} ürün diğer kaynaklarda zaten olduğu için, ${dupSelf} ürün listede tekrarlandığı için alınmadı.`);
        return kept;
      });
      // Zaman damgası yalnızca ürünler başarıyla yazıldıysa güncellenir; yarıda kalırsa bir sonraki turda yeniden denenir.
      if (okSources.has('bati')) stats.batiAt = new Date().toISOString();
      else if (lastBati) stats.batiAt = lastBati;
    }

    // irhaltarim.com.tr'de olup sitede eşleşmesi bulunmayan Suca ürünleri 'suca' kaynağıyla (kod IRHAL-<kimlik>) eklenir; daha önce
    // eklenmiş IRHAL-* satırları her turda güncellenir. Eşlenmeyen eski (sucagarden) 'suca' satırları, sonradan başka bir ürünle eşlenen
    // ya da irhaltarim'den kalkan IRHAL-* satırları listede olmadığı için satıştan kalkar (silinmez, mükerrer olmaz). Yeni ürün; markası
    // SUCA değilse, adı başka kaynaktaki bir ürünle aynıysa ya da sitedeki eşlenemeyen bir Suca ürünüyle aynı ürün olabilirse
    // (matchSuca → blockedTheirs) eklenmez.
    if (suca) {
      const before = stats.created;
      await take('suca', async () => {
        // Ad karşılaştırması: başka kaynaklardaki ürünler ve eski (sucagarden) 'suca' satırları; IRHAL-* satırları hariç.
        const names = new Set((await many("SELECT name FROM products WHERE NOT (source = 'suca' AND sku ILIKE 'IRHAL-%')")).map((o) => nameKey(o.name)));
        const own = new Set();
        const items = [];
        const blocked = [];
        const odd = [];
        let dup = 0;
        let foreign = 0;
        let unpriced = 0;
        for (const p of suca.products) {
          if (suca.claimed.has(p)) continue;
          const cur = existing.get(p.sku.toUpperCase());
          const known = cur?.source === 'suca';
          if (!known) {
            if (!p.isSuca) {
              foreign++;
              continue;
            }
            if (suca.blocked.has(p) || IRHAL_NO_ADD[p.id]) {
              // IRHAL_NO_ADD: sahibine sorusu açık olası mükerrer (lib/sync/irhal.js); karar verilene kadar eklenmez.
              blocked.push(p.id);
              continue;
            }
            if (names.has(nameKey(p.title)) || own.has(nameKey(p.title))) {
              dup++;
              continue;
            }
            if (!(p.ourPrice > 0)) {
              unpriced++;
              continue;
            }
          }
          const it = toIrhalItem(p, { clean: cleanHtml, local: localUrl });
          if (known) {
            // Fiyat okunamadıysa mevcut fiyat kalır, ürün stok dışı; şüpheli fiyat (yarısının altı / iki katının üstü) yazılmaz.
            if (!(it.price > 0)) {
              it.price = Number(cur.price);
              it.inStock = false;
            } else if (oddPrice(cur.price, it.price)) {
              odd.push(`${it.sku} (${cur.price} → ${it.price})`);
              it.price = Number(cur.price);
            }
          }
          own.add(nameKey(p.title));
          items.push(it);
        }
        await registerImages(items.flatMap((it) => it.imageSources));
        say(
          `suca: ${items.length} irhaltarim ürünü 'suca' kaynağından işleniyor; aynı adlı ürün sitede zaten olduğu için alınmayan ${dup}, sitedeki eşlenemeyen bir Suca ürünüyle aynı olabileceği için eklenmeyen ${blocked.length}${blocked.length ? `: ${blocked.slice(0, 8).join(', ')}` : ''}` +
            `${foreign ? `, markası SUCA olmadığı için eklenmeyen ${foreign}` : ''}${unpriced ? `, fiyatı okunamadığı için eklenmeyen ${unpriced}` : ''}${odd.length ? `; şüpheli fiyat nedeniyle fiyatı değiştirilmeyen ${odd.length}: ${odd.slice(0, 5).join(', ')}` : ''}.`
        );
        return items;
      });
      // Sayfası bu turda okunamayan IRHAL-* ürünleri satıştan kaldırılmaz (fiyat/stok olduğu gibi kalır).
      for (const id of suca.failedIds) seen.add(`IRHAL-${id}`);
      if (suca.noMap) for (const [k, row] of existing) if (row.source === 'suca') seen.add(k);
      if (okSources.has('suca')) {
        // Yeniden bağlanan eski 'suca' satırlarının kaynak adresi irhaltarim adresine çevrilir (ürün adresi/slug değişmez).
        for (const [sku, url] of suca.links) await query("UPDATE products SET source_url=$2 WHERE upper(sku)=$1 AND source='suca' AND source_url IS DISTINCT FROM $2", [sku, url]);
        const held = (await one("SELECT count(*)::int AS n FROM products WHERE source = 'suca' AND pending"))?.n ?? 0;
        stats.sucaNew = stats.created - before;
        say(`suca: ${stats.sucaNew} yeni Suca ürünü eklendi; açıklaması yeniden yazılana kadar gizli bekleyen ${held} ürün var.`);
      }
    }

    // Teklif kataloğu (lib/sync/teklif.js; Emre'nin kararı, 2026-12-23): Honda / Yamaha / Tohatsu / Parsun / Suzuki dıştan takma motorları,
    // data/marine-outboards.json'dan. Fiyat gösterilmez (fiyat teklifi al); data/marine-outboard-prices.json'da fiyatı olan model fiyatlı
    // ürüne döner. Başka kaynakta aynı model varsa eklenmez (stats.teklif.conflicts). Katalog dosyası yoksa kaynak atlanır.
    if (process.env.TEKLIF !== '0') {
      let r = null;
      try {
        const others = await many("SELECT sku, name, brand, mpn, source, group_slug FROM products WHERE source NOT IN ('teklif', 'replaced')");
        const known = new Set([...existing.values()].filter((x) => x.source === 'teklif').map((x) => x.sku.toUpperCase()));
        r = await fetchTeklif({ others, known, removed: new Set(await removedSkus()), local: localUrl });
      } catch (err) {
        stats.failed.push('teklif');
        say(`HATA teklif: ${err.message}. Bu kaynağın ürünleri olduğu gibi bırakıldı.`);
      }
      if (r?.missing) say('teklif: katalog dosyası (data/marine-outboards.json) yok; kaynak atlandı.');
      else if (r) {
        stats.teklif = r.report;
        await take('teklif', async () => {
          // Fotoğraflar kaydedilir; eşitlemeden sonra toplu iner (warmImages), ürün ilk fotoğrafı inene kadar gizli (releaseTeklifPhotos).
          await registerImages(r.items.flatMap((it) => it.imageSources));
          const c = r.report;
          say(
            `teklif: katalogda ${c.catalog} model; ${c.items} ürün işleniyor (${c.quote} fiyat teklifiyle, ${c.priced} fiyat listesinden fiyatlı)` +
              `${c.conflicts.length ? `; başka kaynakta aynı model olduğu için eklenmeyen ${c.conflicts.length}: ${c.conflicts.slice(0, 8).map((x) => `${x.teklif} = ${x.source} ${x.sku} (${x.reason})`).join(', ')}` : ''}` +
              `${c.unknownPrices.length ? `; fiyat listesinde olup katalogda olmayan ${c.unknownPrices.length} kod: ${c.unknownPrices.slice(0, 15).join(', ')}` : ''}` +
              `${c.invalidPrices.length ? `; fiyatı okunamayan ${c.invalidPrices.length}: ${c.invalidPrices.slice(0, 8).join(', ')}` : ''}` +
              `${c.removed.length ? `; kaldırıldığı için eklenmeyen ${c.removed.length}` : ''}` +
              `${c.rejected.length ? `; geçersiz satır ${c.rejected.length}: ${c.rejected.slice(0, 5).join('; ')}` : ''}${c.duplicates.length ? `; katalogda tekrar eden ${c.duplicates.length}` : ''}` +
              `${c.badImages ? `; izinli olmayan adresten ${c.badImages} fotoğraf atlandı` : ''}.`
          );
          return r.items;
        });
        if (okSources.has('teklif')) {
          // Katalog bilgisi (temsili görsel, SEO başlığı, tüm fotoğraf listesi) products.meta'ya; ardından fotoğraf kapısı.
          const skus = r.items.map((it) => it.sku);
          const metas = r.items.map((it) => JSON.stringify({ ...it.meta, images: it.images }));
          for (let i = 0; i < skus.length; i += 500) {
            await query(
              `UPDATE products p SET meta = u.m::jsonb FROM unnest($1::text[], $2::text[]) AS u(s, m)
                WHERE p.sku = u.s AND p.source = 'teklif' AND p.meta IS DISTINCT FROM u.m::jsonb`,
              [skus.slice(i, i + 500), metas.slice(i, i + 500)]
            );
          }
          const g = await releaseTeklifPhotos();
          r.report.photoWaiting = g.waiting;
          r.report.lowQuality = g.lowQuality.slice(0, 300);
          say(`teklif: kullanılabilir fotoğrafı olmadığı için gizli bekleyen ${g.waiting} ürün${g.lowQuality.length ? ` (${g.lowQuality.length} tanesi düşük kaliteli fotoğraf nedeniyle: ${g.lowQuality.slice(0, 10).join(', ')})` : ''}${g.shown ? `; fotoğrafı inen ${g.shown} ürün açıldı` : ''}${r.report.ownPhotos ? `; sahibin fotoğrafı olan ${r.report.ownPhotos} ürün` : ''}${r.report.alsoElsewhere.length ? `; sitede teklif ürünü olup başka kaynakta da listelenen ${r.report.alsoElsewhere.length}: ${r.report.alsoElsewhere.slice(0, 8).map((x) => `${x.teklif} = ${x.source} ${x.sku}`).join(', ')}` : ''}.`);
        }
      }
    }

    reassertSolarpanelim();
    // Bu turda kaynağı çekilmemiş olsa da eşlenen ürünlerin fiyatı solarpanelim.com / solardepo.com / dalle.com.tr / irhaltarim.com.tr'ye göre güncellenir.
    for (const [sku, o] of sd) {
      if (!(Number(o.price) > 0)) continue; // 0 / geçersiz fiyat yazılmaz (aşağıdaki koruma da stok dışı tutar)
      const r = await query(
        `UPDATE products SET price=$2, list_price=$3, synced_at=now(), updated_at=now()
          WHERE upper(sku)=$1 AND (coalesce(source_price, price) <> $2 OR list_price IS DISTINCT FROM $3::numeric)`,
        [sku, o.price, o.listPrice]
      );
      stats.price += r.rowCount;
    }
    stats.solardepo ??= 0;

    // Kadıoğlu / Kadmec / Nutmec ürünlerinin fotoğrafları magaza.atalarmakina.com fotoğraflarıyla değiştirilir. Fotoğraflar
    // kadmec.com fotoğrafları gibi sunucuya bir kez indirilir (yalnız yeni adresler; warmImages) ve /img/... adresinden sunulur.
    for (const [sku, list] of photos) {
      const { sources, images } = localPhotos(list);
      if (!images.length) continue;
      await registerImages(sources);
      const r = await query(
        `UPDATE products SET images=$2::jsonb, thumb=$3, photo_source='at', updated_at=now()
          WHERE upper(sku)=$1 AND source='kadmec' AND coalesce(photo_source, '') <> 'manual' AND images IS DISTINCT FROM $2::jsonb`,
        [sku, JSON.stringify(images), images[0]]
      );
      stats.photos += r.rowCount;
    }
    // Eşlenen Suca ürünlerinin mevcut fotoğrafları korunur; yalnızca hiç fotoğrafı olmayanlara irhaltarim.com.tr fotoğrafları yazılır
    // (sunucuya bir kez indirilir, /img/... adresinden sunulur; hotlink yok). Elle girilmiş fotoğraflara dokunulmaz. Eski sucagarden
    // döneminden kalan fotoğraflar (photo_source='suca') yerinde kalır.
    if (suca) {
      let sucaPhotoCount = 0;
      for (const [sku, list] of sucaPhotos) {
        const { sources, images } = localPhotos(list);
        if (!images.length) continue;
        const r = await query(
          `UPDATE products SET images=$2::jsonb, thumb=$3, photo_source='irhal', updated_at=now()
            WHERE upper(sku)=$1 AND coalesce(photo_source, '') <> 'manual' AND jsonb_array_length(images) = 0`,
          [sku, JSON.stringify(images), images[0]]
        );
        if (r.rowCount) await registerImages(sources);
        sucaPhotoCount += r.rowCount;
      }
      // Artık eşlenmeyen ürünlerde irhaltarim fotoğrafı bırakılır, kaynağın kendi fotoğraflarına dönülür (içerik bir sonraki turda
      // kaynaktan yeniden yazılır). Fiyat korumasına takılanların fotoğrafı olduğu gibi kalır.
      const back = await query(
        `UPDATE products SET photo_source=NULL, content_hash='' WHERE photo_source='irhal' AND source <> 'suca' AND NOT (upper(sku) = ANY($1::text[]))`,
        [[...sucaStock.keys(), ...sucaGuarded]]
      );
      stats.photos += sucaPhotoCount;
      if (sucaPhotoCount || back.rowCount) say(`suca: fotoğrafı olmayan ${sucaPhotoCount} ürüne irhaltarim.com.tr fotoğrafı eklendi${back.rowCount ? `; artık eşlenmeyen ${back.rowCount} ürün kaynak fotoğraflarına döndü` : ''}.`);
    }
    // Önceki sürümden kalan dış adresli fotoğraflar (bu turda listede olmasa da) yerel adrese çevrilir.
    for (const p of await many(`SELECT id, images FROM products WHERE source='kadmec' AND photo_source='at' AND images::text LIKE '%"https://%'`)) {
      const { sources, images } = localPhotos(p.images);
      if (!images.length) continue;
      await registerImages(sources);
      await query('UPDATE products SET images=$2::jsonb, thumb=$3, updated_at=now() WHERE id=$1', [p.id, JSON.stringify(images), images[0]]);
      stats.photos++;
    }

    // karfoshop.com (lib/sync/karfo*.js; Emre'nin kararları 2026-12-28): liste taraması (fiyat/stok, ≈ 6 istek) en sık KARFO_INTERVAL_HOURS
    // saatte bir burada yapılır; 'karfo' ürünlerinin fiyat/stoğu yazılır, sayfası okunmuş yeni ürünler eklenir. KARFO=0 kapatır.
    if (process.env.KARFO !== '0') {
      try {
        stats.karfo = await applyKarfo({ stats, say, removed: new Set(await removedSkus()) });
      } catch (err) {
        stats.karfoErrors = 1;
        say(`HATA karfo: ${err.message}. karfo ürünlerine bu turda dokunulmadı.`);
      }
    }

    // dekamarine.com (lib/sync/deka*.js; Emre'nin kararı 2026-12-30): liste taraması ve ürün sayfaları işçide ayrı iş (scripts/sync.mjs);
    // burada son geçerli taramadan 'deka' ürünlerinin fiyat (× 0,95)/stoğu yazılır, sayfası okunmuş yeni ürünler eklenir. DEKA=0 kapatır.
    if (process.env.DEKA !== '0') {
      try {
        stats.deka = await applyDeka({ stats, say, removed: new Set(await removedSkus()) });
      } catch (err) {
        stats.dekaErrors = 1;
        say(`HATA deka: ${err.message}. deka ürünlerine bu turda dokunulmadı.`);
      }
    }

    // Başlığa göre kategori: ürün adında açık bir ürün türü geçiyorsa (ör. "kurutma makinesi") grubu buna göre düzeltilir.
    // Kaynak bir sonraki içerik güncellemesinde kendi grubunu yazsa da bu adım her turda yeniden uygular.
    stats.regrouped = await regroupByTitle();

    // Fiyat korumasına takılan eşlenmiş 'suca' satırları bu turda satıştan kaldırılmaz.
    for (const k of sucaGuarded) if (existing.get(k)?.source === 'suca') seen.add(k);
    // Toplu kaldırma koruması: irhaltarim okunduğu hâlde stoktaki 'suca' ürünlerinin çoğu (en az 10 ve %30'dan fazlası) listede
    // yoksa (ör. sayfa biçimi değişti, eşleme bozuldu) bu turda hiçbiri satıştan kaldırılmaz; kayıtta uyarı çıkar.
    if (okSources.has('suca')) {
      const live = [...existing].filter(([, r]) => r.source === 'suca' && r.in_stock);
      const going = live.filter(([k]) => !seen.has(k) && !sucaStock.has(k));
      if (going.length > Math.max(10, Math.ceil(live.length * 0.3))) {
        for (const [k] of going) seen.add(k);
        stats.sucaGoneHeld = going.length;
        say(`UYARI suca: stoktaki ${live.length} Suca ürününden ${going.length} tanesi irhaltarim listesinde yok; toplu kaldırma koruması nedeniyle bu turda satıştan kaldırılmadı (${going.slice(0, 8).map(([k]) => k).join(', ')}). Kontrol edin.`);
      } else if (going.length) {
        say(`suca: irhaltarim'de karşılığı olmayan ${going.length} Suca ürünü satıştan kalkıyor: ${going.slice(0, 10).map(([k]) => k).join(', ')}.`);
      }
    }
    // Başarıyla okunan kaynaklarda artık bulunmayan ürünler satışa kapatılır.
    for (const [key, row] of existing) {
      if (okSources.has(row.source) && !seen.has(key) && row.in_stock && !sucaStock.has(key) && !mtStock.has(key) && !sacarStock.has(key)) {
        await query('UPDATE products SET in_stock=false, synced_at=now(), updated_at=now() WHERE id=$1', [row.id]);
        stats.gone++;
      }
    }
    // Eşlenen Suca ürünlerinde stok irhaltarim.com.tr'deki durumdur (ürünün kaynağı bu turda çekilmemiş olsa da).
    for (const [sku, inStock] of [...sucaStock, ...mtStock, ...sacarStock]) {
      const r = await query('UPDATE products SET in_stock=$2, synced_at=now(), updated_at=now() WHERE upper(sku)=$1 AND coalesce(source_in_stock, in_stock) <> $2 AND (NOT $2 OR price > 0)', [sku, inStock]);
      stats.stock += r.rowCount;
    }
    // Son koruma: fiyatı 0 ya da negatif olup (kaynak, eski kayıt ya da elle düzenleme nedeniyle) stokta görünen ürün kalmaz.
    const zero = await query('UPDATE products SET in_stock=false, updated_at=now() WHERE in_stock AND price <= 0 AND NOT quote_only');
    stats.unpricedOff = zero.rowCount;
    if (stats.unpriced || zero.rowCount) say(`Fiyat koruması: kaynakta fiyatı 0 / geçersiz ${stats.unpriced || 0} ürün stok dışı işlendi${zero.rowCount ? `; ayrıca ${zero.rowCount} ürün stoktan kaldırıldı` : ''}.`);
    say(`Bitti: ${stats.created} yeni, ${stats.content} içerik, ${stats.price} fiyat, ${stats.stock} stok değişti; ${stats.gone} satıştan kalktı; ${stats.photos} ürünün fotoğrafı değişti; ${stats.takenOver || 0} ürün başka kaynağa geçti; ${stats.regrouped} ürünün kategorisi başlığına göre düzeltildi.`);
    await query('UPDATE sync_runs SET finished_at=now(), ok=$2, stats=$3, log=$4 WHERE id=$1', [run.id, stats.failed.length === 0, JSON.stringify(stats), lines.join('\n')]);
    return stats;
  } catch (err) {
    say(`HATA: ${err.message}`);
    if (run) await query('UPDATE sync_runs SET finished_at=now(), ok=false, stats=$2, log=$3 WHERE id=$1', [run.id, JSON.stringify(stats), lines.join('\n')]).catch(() => {});
    throw err;
  } finally {
    await locker.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
    locker.release();
  }
}
