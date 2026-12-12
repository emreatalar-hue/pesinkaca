// Eşitleme: kaynaklardan gelen ürünleri veritabanına işler. Kaynakta olmayan ürün silinmez, satışa kapatılır.
import { createHash } from 'node:crypto';
import { query, one, many, pool } from '../db.js';
import { fetchNutmecSkus, fetchKadmec, fetchSu, fetchAtalar, fetchBati, slugify, cleanHtml } from './sources.js';
import { makeDeduper, skuKey, nameKey } from './dedupe.js';
import { fetchSucaProducts, matchSuca, toSucaItem, sucaRate, sucaPrice, keepLastSuca } from './suca.js';
import { fetchSolardepoPrices } from './solardepo.js';
import { fetchDalleProducts, matchDalle, havaleRate } from './dalle.js';
import { groupFromTitle } from './title-groups.js';
import { registerImages, localPhotos, localUrl } from '../image-cache.js';
import { subgroupFor } from './subgroups.js';
import groups from './groups.js';
import { guardPrice } from '../price-guard.js';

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
// kadmec,suca). sucagarden.com.tr ürünleri (suca) HOLD_UNTIL_REWRITTEN'da yazmasa da bekletilir; SUCA_HOLD=0 suca'yı bekletmez.
// Kaynak metni yeniden yazılamayacak kadar kısa olan (200 karakter altı) ürünler bekletilmez.
const HOLD = new Set(String(process.env.HOLD_UNTIL_REWRITTEN ?? 'kadmec,suca').split(',').map((s) => s.trim()).filter(Boolean));
if (process.env.SUCA_HOLD === '0') HOLD.delete('suca');
else HOLD.add('suca');
// Otomatik yazım kapalıysa (API anahtarı yok) ürün hiç açılamayacağı için bekletilmez.
const holdNew = (it) => HOLD.has(it.source) && String(it.desc || '').replace(/<[^>]+>/g, '').trim().length > 200;

// Açıklamanın düz metni (etiketler ve tüm boşluklar atılmış): kaynak yalnızca biçim değiştirdiyse (HTML → düz metin) ya da
// yalnızca fotoğraf/kategori gibi alanlar değiştiyse yazılmış özgün açıklama korunur.
const BARE = (x) => `lower(regexp_replace(regexp_replace(replace(coalesce(${x}, ''), chr(160), ' '), '<[^>]*>', '', 'g'), '\\s+', '', 'g'))`;

const hashOf = (it) => createHash('sha256').update(JSON.stringify([it.name, it.desc, it.short, it.attrs, it.subcategories, it.images, it.group, it.brand, it.label])).digest('hex');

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
                             attrs, images, thumb, price, list_price, price_label, in_stock, content_hash, source_url, pending)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$8,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
       ON CONFLICT DO NOTHING RETURNING id`,
      [it.sku, slug, it.source, it.name, it.brand, it.group, JSON.stringify(it.subcategories), it.desc, it.short, JSON.stringify(it.attrs), JSON.stringify(it.images), it.thumb, it.price, it.listPrice, it.label, it.inStock, hash, it.url, holdNew(it)]
    );
    // Adres (slug) başka bir ürünle çakışırsa kısa bir ek ile yeniden denenir.
    let r = await insert(base);
    if (!r.rowCount) r = await insert(`${base.slice(0, 150)}-${hash.slice(0, 6)}`);
    if (r.rowCount) stats.created++;
    else stats.skipped++;
    return;
  }
  if (current.content_hash !== hash) {
    // Fotoğrafı magaza.atalarmakina.com'dan (at), sucagarden.com.tr'den (suca) gelen ya da elle girilen ürünlerde kaynak fotoğrafları kullanılmaz.
    const keepPhotos = current.photo_source === 'at' || current.photo_source === 'manual' || current.photo_source === 'suca';
    await query(
      `UPDATE products SET name=$2, brand=$3, group_slug=$4, subcategories=$5,
                           description_html=CASE WHEN rewritten AND ${BARE('source_desc_html')} = ${BARE('$6::text')} THEN description_html ELSE $6 END,
                           short_html=CASE WHEN rewritten AND ${BARE('source_desc_html')} = ${BARE('$6::text')} THEN short_html ELSE $7 END,
                           rewritten=(rewritten AND ${BARE('source_desc_html')} = ${BARE('$6::text')}), rewrite_fail=0, source_desc_html=$6,
                           pending=(pending AND $15::boolean),
                           attrs=$8, images=CASE WHEN $11 THEN images ELSE $9::jsonb END, thumb=CASE WHEN $11 THEN thumb ELSE $10 END,
                           price_label=$12, content_hash=$13, source_url=$14, synced_at=now(), updated_at=now()
        WHERE id=$1`,
      [current.id, it.name, it.brand, it.group, JSON.stringify(it.subcategories), it.desc, it.short, JSON.stringify(it.attrs), JSON.stringify(it.images), it.thumb, keepPhotos, it.label, hash, it.url, holdNew(it)]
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
  const rows = await many('SELECT id, name, group_slug, subgroup FROM products');
  const known = new Set((await many('SELECT slug FROM categories')).map((c) => c.slug));
  const ids = [];
  const groupsTo = [];
  const subsTo = [];
  let moved = 0;
  for (const r of rows) {
    const t = groupFromTitle(r.name, r.group_slug);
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
    const existing = new Map((await many('SELECT id, sku, source, content_hash, price, list_price, in_stock, photo_source FROM products')).map((r) => [r.sku.toUpperCase(), r]));
    const skus = await fetchNutmecSkus(); // okunamazsa eşitleme hiç başlamaz; mevcut ürünler korunur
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

    // sucagarden.com.tr (Suca): sitedeki Suca ürünleri (başka kaynaklardan gelenler) sucagarden ürünleriyle eşlenir (lib/sync/suca.js).
    // Eşlenenlerde fiyat = sucagarden fiyatı - %SUCA_INDIRIM, stok ve fotoğraflar sucagarden'dan. Eşlenmeyen sucagarden ürünleri
    // aşağıda 'suca' kaynağıyla yeni ürün olarak eklenir. Okunamazsa Suca ürünlerinin fiyat, stok ve fotoğrafı kaynaklarından kalır.
    let suca = null;
    const sucaStock = new Map(); // BÜYÜK KOD → sucagarden stok durumu
    const sucaPhotos = new Map(); // BÜYÜK KOD → sucagarden fotoğraf adresleri
    const sucaGuarded = new Set(); // fiyat korumasına takılan eşlenmiş ürünler (fotoğrafları kaynağa döndürülmez)
    if (process.env.SUCA !== '0') {
      try {
        const theirs = await fetchSucaProducts();
        const ours = await many("SELECT sku, name FROM products WHERE source <> 'suca' AND (name ILIKE '%suca%' OR brand ILIKE 'suca')");
        const r = matchSuca(ours, theirs);
        const rate = sucaRate();
        const rawRate = process.env.SUCA_INDIRIM;
        if (rawRate !== undefined && String(rawRate).trim() !== '' && Number(rawRate) !== rate) say(`UYARI suca: SUCA_INDIRIM="${rawRate}" geçersiz (0 ile 50 arası bir yüzde olmalı); %${rate} kullanıldı.`);
        const odd = [];
        let used = 0;
        let bySku = 0;
        let byHand = 0;
        for (const [sku, { item, by }] of r.matches) {
          const o = sucaPrice(item.price, rate);
          const cur = Number(existing.get(sku)?.price);
          // Mevcut fiyatın yarısının altı ya da iki katının üstü hatalı eşleşme sayılır: o ürünün fiyat, stok ve fotoğrafı kaynağından kalır.
          if (cur > 0 && (o.price < cur * 0.5 || o.price > cur * 2)) {
            odd.push(`${sku} (${cur} → ${o.price})`);
            sucaGuarded.add(sku);
            continue;
          }
          if (by === 'sku') bySku++;
          if (by === 'elle') byHand++;
          sucaStock.set(sku, item.inStock);
          if (item.images.length) sucaPhotos.set(sku, item.images);
          if (!sd.has(sku)) {
            sd.set(sku, o);
            used++;
          }
        }
        suca = { theirs, rate, ...r };
        stats.suca = sucaStock.size;
        stats.sucaErrors = odd.length;
        // sucagarden okunamayan bir turda bu ürünlerin fiyat/stok/fotoğrafı korunur (aşağıdaki catch).
        stats.sucaSkus = [...sucaStock.keys(), ...sucaGuarded];
        say(`suca: sucagarden.com.tr'den ${theirs.length} ürün okundu; ${sucaStock.size} ürünümüz eşlendi (${bySku} ürün koduyla, ${sucaStock.size - bySku - byHand} başlıkla, ${byHand} elle); ${used} ürünün fiyatı sucagarden fiyatından alındı (%${rate} indirimli), stok ve fotoğrafları sucagarden'dan; belirsiz olduğu için eşlenmeyen ${r.ambiguous.length}${r.ambiguous.length ? `: ${r.ambiguous.slice(0, 5).join(', ')}` : ''}${odd.length ? `; şüpheli fiyat nedeniyle atlanan ${odd.length}: ${odd.slice(0, 5).join(', ')}` : ''}.`);
      } catch (err) {
        // Son başarılı turda eşlenen ürünlerin mevcut fiyatı ve stoğu sabitlenir; kaynakları bu turda bunları geri yazamaz.
        // Fotoğraflara dokunulmaz (suca=null: fotoğraf değiştirme/sıfırlama adımları çalışmaz), yeni Suca ürünü eklenmez.
        let saved = [];
        try {
          saved = (await one("SELECT stats->'sucaSkus' AS s FROM sync_runs WHERE stats ? 'sucaSkus' ORDER BY id DESC LIMIT 1"))?.s || [];
        } catch (e) {
          say(`HATA suca: son eşleme listesi okunamadı (${e.message}).`);
        }
        const kept = keepLastSuca(saved, existing, sd, sucaStock);
        stats.sucaSkus = saved;
        stats.sucaErrors = 1;
        say(`HATA suca: sucagarden okunamadı (${err.message}); eşlenen ${kept} ürünün fiyat/stok/fotoğrafı son çekimdeki gibi korundu, yeni Suca ürünü eklenmedi.`);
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
          const st = sucaStock.get(it.sku.toUpperCase());
          if (st !== undefined) it.inStock = st;
          await upsert(it, existing, stats);
          seen.add(it.sku.toUpperCase());
        }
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
        const items = await fetchKadmec(skus);
        await registerImages(items.flatMap((it) => it.imageSources || []));
        return items;
      },
      { minOverlap: 0.5 }
    );
    await take('su', () => fetchSu());
    let photos = new Map();
    await take('at', async () => {
      const saved = (await one("SELECT stats->'rates' AS rates FROM sync_runs WHERE stats ? 'rates' ORDER BY id DESC LIMIT 1"))?.rates || {};
      const at = await fetchAtalar(skus, saved);
      stats.rates = at.rates;
      photos = at.photos;
      for (const s of at.skippedSkus || []) seen.add(s.toUpperCase());
      if (at.skippedFx) say(`Döviz kuru okunamadığı için ${at.skippedFx} dövizli ürün bu turda atlandı.`);
      return at.items;
    });

    // batiteknoloji.com: her eşitleme saatinde çekilir (en sık BATI_INTERVAL_HOURS saatte bir, varsayılan 2). Diğer kaynaklarda zaten
    // bulunan ürünler ve listenin kendi içindeki tekrarları alınmaz. Atlanan turda bu kaynağın ürünlerine dokunulmaz.
    const batiHours = Math.max(1, Number(process.env.BATI_INTERVAL_HOURS || 2));
    const lastBati = (await one("SELECT stats->>'batiAt' AS at FROM sync_runs WHERE stats ? 'batiAt' ORDER BY id DESC LIMIT 1"))?.at;
    if (process.env.BATI_FEED === '') {
      const off = await query("UPDATE products SET in_stock=false, synced_at=now(), updated_at=now() WHERE source='bati' AND in_stock");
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

    // sucagarden.com.tr'de olup sitede eşleşmesi bulunmayan Suca ürünleri 'suca' kaynağıyla eklenir. Daha önce eklenmiş 'suca'
    // ürünleri her turda güncellenir; sonradan başka bir kaynaktaki ürünle eşlenen ya da sucagarden'dan kalkan 'suca' ürünü satıştan
    // kalkar (mükerrer olmaz). Yeni ürün; ürün kodu (önek/sonek atılmış) ya da adı başka kaynaktaki bir ürünle aynıysa veya sitedeki
    // eşlenemeyen bir Suca ürünüyle aynı ürün olabilirse (matchSuca → blockedTheirs) eklenmez.
    if (suca) {
      const before = stats.created;
      await take('suca', async () => {
        const others = await many("SELECT sku, name FROM products WHERE source <> 'suca'");
        const known = new Set((await many("SELECT upper(sku) AS s FROM products WHERE source = 'suca'")).map((r) => r.s));
        const skus = new Set(others.map((o) => skuKey(o.sku)).filter(Boolean));
        const names = new Set(others.map((o) => nameKey(o.name)));
        const own = new Set();
        const items = [];
        let dup = 0;
        const blocked = [];
        for (const t of suca.theirs) {
          if (suca.matchedTheirs.has(t)) continue;
          const it = toSucaItem(t, { clean: cleanHtml, local: localUrl, rate: suca.rate });
          const s = skuKey(it.sku);
          if (!known.has(it.sku.toUpperCase())) {
            if (suca.blockedTheirs.has(t)) {
              blocked.push(it.sku);
              continue;
            }
            if ((s && (skus.has(s) || own.has(s))) || names.has(nameKey(it.name))) {
              dup++;
              continue;
            }
          }
          if (s) own.add(s);
          items.push(it);
        }
        await registerImages(items.flatMap((it) => it.imageSources));
        say(`suca: ${items.length} sucagarden ürünü 'suca' kaynağından işleniyor; diğer kaynaklarda zaten olduğu için alınmayan ${dup}, sitedeki eşlenemeyen bir Suca ürünüyle aynı olabileceği için eklenmeyen ${blocked.length}${blocked.length ? `: ${blocked.slice(0, 5).join(', ')}` : ''}.`);
        return items;
      });
      if (okSources.has('suca')) {
        const held = (await one("SELECT count(*)::int AS n FROM products WHERE source = 'suca' AND pending"))?.n ?? 0;
        stats.sucaNew = stats.created - before;
        say(`suca: ${stats.sucaNew} yeni Suca ürünü eklendi; açıklaması yeniden yazılana kadar gizli bekleyen ${held} ürün var.`);
      }
    }

    // Bu turda kaynağı çekilmemiş olsa da eşlenen ürünlerin fiyatı solardepo.com / dalle.com.tr'ye göre güncellenir.
    for (const [sku, o] of sd) {
      if (!(Number(o.price) > 0)) continue; // 0 / geçersiz fiyat yazılmaz (aşağıdaki koruma da stok dışı tutar)
      const r = await query(
        `UPDATE products SET price=$2, list_price=$3, synced_at=now(), updated_at=now()
          WHERE upper(sku)=$1 AND (price <> $2 OR list_price IS DISTINCT FROM $3::numeric)`,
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
    // Eşlenen Suca ürünlerinin fotoğrafları sucagarden.com.tr fotoğraflarıyla değiştirilir (sunucuya bir kez indirilir, /img/...
    // adresinden sunulur; hotlink yok). Elle girilmiş fotoğraflara (photo_source='manual') dokunulmaz.
    if (suca) {
      let sucaPhotoCount = 0;
      for (const [sku, list] of sucaPhotos) {
        const { sources, images } = localPhotos(list);
        if (!images.length) continue;
        await registerImages(sources);
        const r = await query(
          `UPDATE products SET images=$2::jsonb, thumb=$3, photo_source='suca', updated_at=now()
            WHERE upper(sku)=$1 AND source <> 'suca' AND coalesce(photo_source, '') <> 'manual'
              AND (images IS DISTINCT FROM $2::jsonb OR photo_source IS DISTINCT FROM 'suca')`,
          [sku, JSON.stringify(images), images[0]]
        );
        sucaPhotoCount += r.rowCount;
      }
      // Artık eşlenmeyen ürünlerde kaynağın kendi fotoğraflarına dönülür (içerik bir sonraki turda kaynaktan yeniden yazılır).
      // Fiyat korumasına takılanların fotoğrafı olduğu gibi kalır (bir turluk takılmada fotoğraf gidip gelmesin).
      const back = await query(
        `UPDATE products SET photo_source=NULL, content_hash='' WHERE photo_source='suca' AND source <> 'suca' AND NOT (upper(sku) = ANY($1::text[]))`,
        [[...sucaPhotos.keys(), ...sucaGuarded]]
      );
      stats.photos += sucaPhotoCount;
      say(`suca: ${sucaPhotoCount} ürünün fotoğrafı sucagarden.com.tr fotoğraflarıyla değiştirildi${back.rowCount ? `; artık eşlenmeyen ${back.rowCount} ürün kaynak fotoğraflarına döndü` : ''}.`);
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

    // Başarıyla okunan kaynaklarda artık bulunmayan ürünler satışa kapatılır.
    for (const [key, row] of existing) {
      if (okSources.has(row.source) && !seen.has(key) && row.in_stock && !sucaStock.has(key)) {
        await query('UPDATE products SET in_stock=false, synced_at=now(), updated_at=now() WHERE id=$1', [row.id]);
        stats.gone++;
      }
    }
    // Eşlenen Suca ürünlerinde stok sucagarden.com.tr'deki durumdur (ürünün kaynağı bu turda çekilmemiş olsa da).
    for (const [sku, inStock] of sucaStock) {
      const r = await query('UPDATE products SET in_stock=$2, synced_at=now(), updated_at=now() WHERE upper(sku)=$1 AND in_stock <> $2 AND (NOT $2 OR price > 0)', [sku, inStock]);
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
