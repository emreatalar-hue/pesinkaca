// Eşitleme: kaynaklardan gelen ürünleri veritabanına işler. Kaynakta olmayan ürün silinmez, satışa kapatılır.
import { createHash } from 'node:crypto';
import { query, one, many, pool } from '../db.js';
import { fetchNutmecSkus, fetchKadmec, fetchSu, fetchAtalar, fetchBati, slugify, cleanHtml } from './sources.js';
import { makeDeduper, nameKey } from './dedupe.js';
import { keepLastSuca } from './suca.js';
import { fetchIrhalProducts, matchIrhal, toIrhalItem, irhalRate, oddPrice, IRHAL_NO_ADD } from './irhal.js';
import { fetchMarintek, fetchTcmbUsd, derivedRate, planMarintek, toMarintekItem, marintekRate, isXCape } from './marintek.js';
import { removedSkus } from '../removed.js';
import { fetchSolardepoPrices } from './solardepo.js';
import { fetchDalleProducts, matchDalle, havaleRate } from './dalle.js';
import { fetchKbk, KBK_GROUP } from './kbk.js';
import { groupFromTitle } from './title-groups.js';
import { registerImages, localPhotos, localUrl } from '../image-cache.js';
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
// marintek.store'dan eklenen X-Cape ürünleri (marintek) de aynı kuralla bekletilir; MARINTEK_HOLD=0 bekletmez.
if (process.env.MARINTEK_HOLD === '0') HOLD.delete('marintek');
else HOLD.add('marintek');
// Otomatik yazım kapalıysa (API anahtarı yok) ürün hiç açılamayacağı için bekletilmez.
const holdNew = (it) => HOLD.has(it.source) && String(it.desc || '').replace(/<[^>]+>/g, '').trim().length > 200;

// Açıklamanın düz metni (etiketler ve tüm boşluklar atılmış): kaynak yalnızca biçim değiştirdiyse (HTML → düz metin) ya da
// yalnızca fotoğraf/kategori gibi alanlar değiştiyse yazılmış özgün açıklama korunur.
const BARE = (x) => `lower(regexp_replace(regexp_replace(replace(coalesce(${x}, ''), chr(160), ' '), '<[^>]*>', '', 'g'), '\\s+', '', 'g'))`;

const hashOf = (it) => createHash('sha256').update(JSON.stringify([it.name, it.desc, it.short, it.attrs, it.subcategories, it.images, it.group, it.brand, it.label])).digest('hex');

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
  if (guardPrice(it)) stats.unpriced = (stats.unpriced || 0) + 1;
  const hash = hashOf(it);
  if (!current) {
    const base = `${slugify(it.name)}-${slugify(it.sku)}`.replace(/^-|-$/g, '') || slugify(it.sku);
    const insert = (slug) => query(
      `INSERT INTO products (sku, slug, source, name, brand, group_slug, subcategories, description_html, short_html, source_desc_html,
                             attrs, images, thumb, price, list_price, price_label, in_stock, content_hash, source_url, pending, subgroup)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$8,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       ON CONFLICT DO NOTHING RETURNING id`,
      [it.sku, slug, it.source, it.name, it.brand, it.group, JSON.stringify(it.subcategories), it.desc, it.short, JSON.stringify(it.attrs), JSON.stringify(it.images), it.thumb, it.price, it.listPrice, it.label, it.inStock, hash, it.url, holdNew(it), subgroupFor(it.group, it.name)]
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
      `UPDATE products SET name=$2, brand=$3, group_slug=$4, subcategories=$5, subgroup=CASE WHEN group_slug = $4 THEN subgroup ELSE $16 END,
                           description_html=CASE WHEN rewritten AND ${BARE('source_desc_html')} = ${BARE('$6::text')} THEN description_html ELSE $6 END,
                           short_html=CASE WHEN rewritten AND ${BARE('source_desc_html')} = ${BARE('$6::text')} THEN short_html ELSE $7 END,
                           rewritten=(rewritten AND ${BARE('source_desc_html')} = ${BARE('$6::text')}), rewrite_fail=0, source_desc_html=$6,
                           pending=(coalesce(hold_pending, pending) AND $15::boolean),
                           attrs=$8, images=CASE WHEN $11 THEN images ELSE $9::jsonb END, thumb=CASE WHEN $11 THEN thumb ELSE $10 END,
                           price_label=$12, content_hash=$13, source_url=$14, synced_at=now(), updated_at=now()
        WHERE id=$1`,
      [current.id, it.name, it.brand, it.group, JSON.stringify(it.subcategories), it.desc, it.short, JSON.stringify(it.attrs), JSON.stringify(it.images), it.thumb, keepPhotos, it.label, hash, it.url, holdNew(it), subgroupFor(it.group, it.name)]
    );
    stats.content++;
  }
  if (Number(current.price) !== it.price || current.in_stock !== it.inStock || Number(current.list_price ?? 0) !== Number(it.listPrice ?? 0)) {
    await query('UPDATE products SET price=$2, list_price=$3, in_stock=$4, synced_at=now(), updated_at=now() WHERE id=$1', [current.id, it.price, it.listPrice, it.inStock]);
    if (Number(current.price) !== it.price) stats.price++;
    if (current.in_stock !== it.inStock) stats.stock++;
  }
}

/** Tüm ürünlere başlık kurallarını uygular; değişen ürün sayısını döner. */
export async function regroupByTitle() {
  // Önce başlığa göre ana grup, ardından o grubun içinde başlığa göre alt kategori.
  const rows = await many('SELECT id, name, group_slug, subgroup, source FROM products');
  const known = new Set((await many('SELECT slug FROM categories')).map((c) => c.slug));
  const ids = [];
  const groupsTo = [];
  const subsTo = [];
  let moved = 0;
  for (const r of rows) {
    // KBK (source='kbk') ürünleri her zaman Otomotiv Yedek Parça grubundadır (eşitleme bu turda KBK'yı okumasa da; KBK=0);
    // başka kaynaktan hiçbir ürün bu gruba başlıkla alınmaz.
    const t = r.source === 'kbk' ? KBK_GROUP : groupFromTitle(r.name, r.group_slug);
    const g = t && known.has(t) ? t : r.group_slug;
    const sub = subgroupFor(g, r.name);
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
    const existing = new Map((await many('SELECT id, sku, source, content_hash, coalesce(source_price, price) AS price, list_price, coalesce(source_in_stock, in_stock) AS in_stock, photo_source FROM products')).map((r) => [r.sku.toUpperCase(), r]));
    // nutmec.com ürün kodları kadmec ve atalarmakina ürünlerini ayırmak için gerekir. Okunamazsa yalnız bu iki kaynak bu turda
    // atlanır (ürünleri olduğu gibi kalır); diğer kaynaklar (su, bati, Suca/irhaltarim, solardepo, dalle) eşitlenmeye devam eder.
    let skus = null;
    try {
      skus = await fetchNutmecSkus();
    } catch (err) {
      say(`HATA nutmec: ${err.message}. kadmec ve atalarmakina bu turda atlandı; ürünleri olduğu gibi kaldı.`);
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

    // marintek.store (X-Cape şişme botları; lib/sync/marintek.js; Emre'nin kararı, 2026-12-18): sitedeki X-Cape ürünleri (hangi
    // kaynaktan gelirse gelsin; bugün sualtiscooter 'su') marintek çeşit koduyla eşlenir. Fiyat = USD × 1,20 × TCMB efektif satış ×
    // (1 − %MARINTEK_INDIRIM) ve diğer kaynakların (solardepo / dalle / irhaltarim / su) fiyatını ezer; stok marintek'ten ("Stokta"),
    // marintek kategorisinde olmayan X-Cape kodu satıştan kalkar. Sayfalar en sık MARINTEK_INTERVAL_HOURS saatte bir okunur; arada
    // kalan turlarda son çekimin USD fiyatları günün kuruyla yeniden hesaplanır. Okunamazsa / sayfa eksik okunursa son durum korunur.
    const mtStock = new Map(); // BÜYÜK KOD → marintek stok durumu (X-Cape)
    let mt = null; // { add: [{ p, v, price }] } yalnız sayfalar bu turda tam okunduysa
    if (process.env.MARINTEK !== '0') {
      const prev = (await one("SELECT stats->'marintek' AS m FROM sync_runs WHERE stats ? 'marintek' ORDER BY id DESC LIMIT 1").catch(() => null))?.m || null;
      const removed = new Set(await removedSkus());
      const ours = (await many('SELECT sku, name, brand, source, coalesce(source_price, price) AS price, coalesce(source_in_stock, in_stock) AS in_stock FROM products'))
        .filter(isXCape)
        .filter((r) => !removed.has(r.sku.toUpperCase()));
      const indirim = marintekRate();
      const rawInd = process.env.MARINTEK_INDIRIM;
      if (rawInd !== undefined && String(rawInd).trim() !== '' && Number(rawInd) !== indirim) say(`UYARI marintek: MARINTEK_INDIRIM="${rawInd}" geçersiz (0 ile 50 arası bir yüzde olmalı); %${indirim} kullanıldı.`);
      // Son durumu koru: tüm X-Cape ürünlerinin fiyat ve stoğu olduğu gibi kalır (kaynakları bu turda değiştiremez).
      const keepAll = (why) => {
        keepLastSuca(ours.map((r) => r.sku), existing, sd, mtStock);
        if (prev) stats.marintek = prev;
        say(`marintek: ${why}; ${ours.length} X-Cape ürününün fiyat/stoğu olduğu gibi korundu, yeni ürün eklenmedi, ürün satıştan kaldırılmadı.`);
      };
      const apply = (plan, note) => {
        for (const [k, o] of plan.prices) sd.set(k, o); // X-Cape'te marintek fiyatı diğer kaynakları ezer
        for (const [k, v] of plan.stock) mtStock.set(k, v);
        const open = [...plan.stock.values()].filter(Boolean).length;
        say(`marintek: ${note}; ${plan.prices.size} X-Cape ürününün fiyatı, ${plan.stock.size} ürünün stoğu marintek'ten (${open} stokta, ${plan.stock.size - open} stok dışı)${plan.warnings.length ? `; UYARI ${plan.warnings.length}: ${plan.warnings.slice(0, 6).join('; ')}` : ''}.`);
      };
      const tcmb = await fetchTcmbUsd();
      const hours = Math.max(1, Number(process.env.MARINTEK_INTERVAL_HOURS) || 2);
      const lastAt = prev?.at ? new Date(prev.at).getTime() : 0;
      if (lastAt && Date.now() - lastAt < (hours - 0.5) * 3600_000 && Array.isArray(prev.variants)) {
        // Sayfalar okunmaz: son çekimin USD fiyatları bu turun kuruyla yeniden hesaplanır (doğrulama, çekimdeki kurla yapılmıştır).
        const rate = tcmb?.rate || prev.pageRate || null;
        if (!rate) keepAll(`son tarama ${prev.at}; kur alınamadı`);
        else {
          const plan = planMarintek({ ours, variants: prev.variants, rate, checkRate: prev.checkRate || rate, indirim, failedSlugs: prev.failedSlugs || [], prevMap: prev.map || {}, removed, fresh: false });
          apply(plan, `son tarama ${prev.at} (${hours} saat dolmadı, sayfalar okunmadı); kur ${rate} (${tcmb ? `TCMB ${tcmb.date}` : 'son çekimdeki sayfa oranı'})`);
          stats.marintek = { ...prev, rate };
        }
      } else {
        try {
          const got = await fetchMarintek();
          const prevCount = Number(prev?.count) || 0;
          if (prevCount >= 6 && got.variants.length < prevCount * 0.5) throw new Error(`yalnızca ${got.variants.length} çeşit okundu (önceki tarama ${prevCount})`);
          const pageRate = derivedRate(got.variants);
          const rate = tcmb?.rate || pageRate;
          if (!rate) throw new Error('kur alınamadı (TCMB ve sayfa oranı yok)');
          if (!tcmb) say(`UYARI marintek: TCMB kuru alınamadı; sayfalardaki TL/USD oranından türetilen kur ${pageRate} kullanıldı.`);
          const plan = planMarintek({ ours, variants: got.variants, rate, indirim, failedSlugs: got.failedSlugs, prevMap: prev?.map || {}, removed, fresh: true });
          apply(
            plan,
            `${got.products.length}/${got.total} ürün sayfası, ${got.variants.length} çeşit okundu${got.gone.length ? ` (kaldırılmış ${got.gone.length}: ${got.gone.join(', ')})` : ''}${got.failed.length ? `; okunamayan ${got.failed.length}: ${got.failed.join(', ')} (bu sayfalardaki ürünler korundu, marintek'te bulunmayan ürünler bu turda kapatılmadı)` : ''}; kur ${rate} (${tcmb ? `TCMB efektif satış ${tcmb.date}` : 'sayfa oranı'}), indirim %${indirim}`
          );
          const bySlug = new Map(got.products.map((p) => [p.slug, p]));
          // Daha önce eklenmiş 'marintek' satırları da (sayfası okunduysa) içerikleriyle yeniden yazılır; fiyat/stok plandan gelir.
          const ownRows = new Set(ours.filter((r) => r.source === 'marintek').map((r) => r.sku.toUpperCase()));
          const refresh = got.variants.filter((v) => ownRows.has(v.sku) && plan.prices.has(v.sku)).map((v) => ({ p: bySlug.get(v.slug), v, price: plan.prices.get(v.sku).price }));
          mt = { add: [...plan.add.map((v) => ({ p: bySlug.get(v.slug), v, price: v.price })), ...refresh].filter((x) => x.p) };
          stats.marintek = {
            at: new Date().toISOString(),
            count: got.variants.length,
            rate,
            checkRate: rate,
            pageRate,
            failedSlugs: got.failedSlugs,
            map: plan.map,
            variants: got.variants.map(({ sku, slug, usd, tl, inStock, brand, name }) => ({ sku, slug, usd, tl, inStock, brand, name })),
          };
          // Eksik okumada zaman damgası yazılmaz: bir sonraki turda yeniden denenir.
          if (got.failed.length) stats.marintek.at = prev?.at || null;
        } catch (err) {
          stats.marintekErrors = 1;
          keepAll(`HATA marintek okunamadı (${err.message})`);
        }
      }
    }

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
          const o = sd.get(it.sku.toUpperCase());
          if (o) {
            it.price = o.price;
            it.listPrice = o.listPrice;
          }
          const st = sucaStock.get(it.sku.toUpperCase()) ?? mtStock.get(it.sku.toUpperCase());
          if (st !== undefined) it.inStock = st;
          await upsert(it, existing, stats);
          seen.add(it.sku.toUpperCase());
        }
        await writeIdentifiers(name, items).catch((err) => say(`UYARI ${name}: barkod/parça no yazılamadı (${err.message}).`));
        okSources.add(name);
        say(`${name}: ${items.length} ürün işlendi.`);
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
      const at = await fetchAtalar(skus, saved);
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

    // marintek.store'da olup sitede bulunmayan X-Cape çeşitleri 'marintek' kaynağıyla eklenir (fotoğraflar sunucuya bir kez indirilir,
    // hotlink yok); daha önce eklenmiş 'marintek' satırları her tam okunan turda güncellenir, marintek'ten kalkanlar satıştan kalkar.
    // Sayfalar bu turda tam okunmadıysa bu kaynağa dokunulmaz (stoğu yukarıda korunur).
    if (mt) {
      await take('marintek', async () => {
        const items = mt.add.map(({ p, v, price }) => toMarintekItem(p, v, price, { local: localUrl }));
        await registerImages(items.flatMap((it) => it.imageSources));
        return items;
      });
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

    // Bu turda kaynağı çekilmemiş olsa da eşlenen ürünlerin fiyatı solardepo.com / dalle.com.tr / irhaltarim.com.tr'ye göre güncellenir.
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
      if (okSources.has(row.source) && !seen.has(key) && row.in_stock && !sucaStock.has(key) && !mtStock.has(key)) {
        await query('UPDATE products SET in_stock=false, synced_at=now(), updated_at=now() WHERE id=$1', [row.id]);
        stats.gone++;
      }
    }
    // Eşlenen Suca ürünlerinde stok irhaltarim.com.tr'deki durumdur (ürünün kaynağı bu turda çekilmemiş olsa da).
    for (const [sku, inStock] of [...sucaStock, ...mtStock]) {
      const r = await query('UPDATE products SET in_stock=$2, synced_at=now(), updated_at=now() WHERE upper(sku)=$1 AND coalesce(source_in_stock, in_stock) <> $2 AND (NOT $2 OR price > 0)', [sku, inStock]);
      stats.stock += r.rowCount;
    }
    // Son koruma: fiyatı 0 ya da negatif olup (kaynak, eski kayıt ya da elle düzenleme nedeniyle) stokta görünen ürün kalmaz.
    const zero = await query('UPDATE products SET in_stock=false, updated_at=now() WHERE in_stock AND price <= 0');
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
