// www.sacarmakina.com.tr (Saçar Makina, IdeaSoft mağazası): GoldMoto, GM Power, Honda, DLE ... ana ürünlerin bayi fiyatı, stok ve
// yeni ürün kaynağı (Emre'nin kararları, 2026-12-22). Kapatmak için SACAR=0; SACAR_EPOSTA / SACAR_SIFRE yoksa kaynak kapalıdır.
// - Bayi girişi zorunludur: girişsiz sayfalar liste fiyatı gösterir. Giriş yapılamazsa tarama durur, hiçbir fiyat yazılmaz.
// - Kapsam yalnız ana ürünler: MAIN_CATEGORIES (motor, su motoru, jeneratör, alternatör, model uçak, spot ürünler); 22.000+ yedek
//   parçalık /kategori/tum-yedek-parca-urunleri okunmaz. Ana kategorilerdeki yedek parçalar (conta, piston, SM- kodlu parçalar ...)
//   isSparePart ile ayıklanır (eklenmez).
// - robots.txt: Crawl-delay 30 → her istek (yönlendirme adımları dahil) arasında en az 30 sn (SACAR_DELAY_MS, en az 30000).
// - Fiyat (Emre'nin kararı): site fiyatı = Saçar net alış fiyatı (TL, KDV dahil; giriş yapılmış liste sayfasındaki fiyat) × 1,22, kuruşa
//   yuvarlanır (diğer kaynaklar gibi). 0 / okunamayan fiyat yazılmaz, ürün stok dışı olur.
// - Stok: "STOK SORUNUZ" (a.no-stock-button) → yok; "SEPETE EKLE" (a.add-to-cart-button) → var.
// Ayrıştırıcılar, eşleme ve karar (planSacar) saftır; tarayıcı ağ işlevini (fetchImpl) ve bekleme kapısını (gate) dışarıdan alır.
// Birim testleri: test/sacar.test.mjs.
import { parseTrPrice, text } from './irhal.js';
import { baseName } from './marintek.js';
import { modelKey, nameKey } from './dedupe.js';
import { feedTitleCase } from '../feed-title.js';

export const SACAR_BASE = 'https://www.sacarmakina.com.tr';
export const SACAR_HOST = 'www.sacarmakina.com.tr';
export const LOGIN_PATH = '/uye-girisi';
export const MARKUP = 1.22;
export const MIN_DELAY_MS = 30_000;
export const SACAR_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 pesinkaca-sync/1.0 (+https://pesinkaca.com)';
// Taranan ana kategoriler (Saçar adresi ve adı). Sıra yerleştirme önceliğidir (lib/sync/sacar-cats.js): ürün birden çok kategoride
// görünürse ilk sıradaki kullanılır. /kategori/urunler (/kombinler'e yönlenir) ve yedek parça kategorisi taranmaz.
export const MAIN_CATEGORIES = Object.freeze([
  { slug: 'goldmoto-benzinli-dizel-motor-modelleri-fiyatlari', name: 'Motor Modelleri' },
  { slug: 'benzinli-dizel-su-motoru-pompasi-modelleri-fiyatlari', name: 'Su Motoru Modelleri' },
  { slug: 'jenerator-modelleri-benzinli-dizel-monofaze-trifaze-canta-portatif', name: 'Jeneratör Modelleri' },
  { slug: 'cift-yatakli-kayis-kasnakli-alternatorler-1500-devir', name: 'Çift Yataklı Kayış Kasnaklı Alternatörler - 1500 Devir' },
  { slug: 'model-ucaklar', name: 'Model Uçaklar' },
  { slug: 'spot-urunler', name: 'Spot Ürünler' },
]);
const round2 = (n) => Math.round(n * 100) / 100;

/** Bayi giriş bilgileri (yalnız ortam değişkenlerinden): { email, pass } ya da ikisinden biri yoksa null. Değerler hiçbir yere yazılmaz. */
export function sacarCredentials(env = process.env) {
  const email = String(env.SACAR_EPOSTA || '').trim();
  const pass = String(env.SACAR_SIFRE || '');
  return email && pass ? { email, pass } : null;
}

/** Bekleme süresi: SACAR_DELAY_MS (robots.txt Crawl-delay 30 nedeniyle en az 30 sn). */
export function sacarDelay(env = process.env) {
  const v = Number(env.SACAR_DELAY_MS);
  return Number.isFinite(v) && v >= MIN_DELAY_MS ? v : MIN_DELAY_MS;
}

/** "5.370,44 TL" → 5370.44; yalnız TL (ya da ₺) fiyat: "0,00 TL", "86,00 USD", "€ 5", para birimsiz, boş → null (yazılmaz). */
export function parsePrice(s) {
  const t = text(s);
  if (!/(?:^|[\s\d])(?:TL|TRY)\b|₺/i.test(t) || /USD|EUR|GBP|\$|€|£/i.test(t)) return null;
  return parseTrPrice(t);
}
/** Sayfanın para birimi (IdeaSoft `siteCurrency = 'TL'`); yazmıyorsa null. */
export const pageCurrency = (html) => String(html || '').match(/\bsiteCurrency\s*=\s*'([A-Z]{2,3})'/)?.[1] || null;

/** Site fiyatı: net alış (TL, KDV dahil) × 1,22, kuruşa yuvarlı. Geçersiz ya da 0 → null (0 asla yazılmaz). */
export function sacarPrice(net) {
  const n = Number(net);
  if (!Number.isFinite(n) || !(n > 0)) return null;
  const p = round2(n * MARKUP);
  return p > 0 ? p : null;
}

/**
 * Sayfa bayi girişi yapılmış hâlde mi: IdeaSoft `isMember = 1` VE çıkış bağlantısı / "Çıkış Yap" birlikte olmalı; `isMember = 0` varsa
 * hiçbir metin giriş sayılmaz. ("Hoş Geldiniz" ve "Net Alış Fiyatınız" girişsiz sayfada da var.)
 */
export function isLoggedIn(html) {
  const h = String(html || '');
  if (/\bisMember\s*=\s*0\b/.test(h)) return false;
  const member = /\bisMember\s*=\s*1\b/.test(h);
  const logout = /Çıkış Yap|ÇIKIŞ YAP/.test(h) || /href="[^"]*\/(?:uye-cikisi|uye-cikis|cikis-yap|logout)\b/i.test(h);
  return member && logout;
}

/**
 * Giriş formu (form[name="login-form"]): { action, hidden: { ad: değer } } ya da form yoksa null. Gizli alanlar (belirteç vb.)
 * gönderimde aynen geri yollanır.
 */
export function parseLoginForm(html) {
  const h = String(html || '');
  const m = h.match(/<form\b[^>]*name="login-form"[^>]*>([\s\S]*?)<\/form>/i);
  if (!m) return null;
  const tag = m[0].slice(0, m[0].indexOf('>') + 1);
  const action = tag.match(/\baction="([^"]*)"/i)?.[1] || '';
  const hidden = {};
  for (const i of m[1].matchAll(/<input\b[^>]*>/gi)) {
    if (!/\btype="hidden"/i.test(i[0])) continue;
    const name = i[0].match(/\bname="([^"]+)"/i)?.[1];
    if (name) hidden[name] = text(i[0].match(/\bvalue="([^"]*)"/i)?.[1] || '');
  }
  if (!/name="email"/i.test(m[1]) || !/name="pass"/i.test(m[1])) return null;
  return { action, hidden };
}

/** Saçar stok kodu: boşluksuz, büyük harf (ör. GM200F20, DLE130-21080009, MU-EXTNGP-67E-SW-PNP). Geçersizse ''. */
export function cleanCode(s) {
  const c = text(s).toUpperCase().replace(/\s+/g, '');
  return /^[0-9A-Z][0-9A-Z./_+-]{1,59}$/.test(c) ? c : '';
}

/** Ürün adresi /urun/<ad> → { slug, url } (kombin ve başka adresler null). */
export function productPath(href) {
  try {
    const u = new URL(text(href), SACAR_BASE);
    if (u.hostname !== SACAR_HOST) return null;
    const m = /^\/urun\/([a-z0-9-]{1,200})$/.exec(u.pathname);
    return m ? { slug: m[1], url: `${SACAR_BASE}/urun/${m[1]}` } : null;
  } catch {
    return null;
  }
}

// Ürün fotoğrafı: //www.sacarmakina.com.tr/idea/<xx>/<n>/myassets/products/<n>/<ad>(_min).<uzantı>?revision=... → tam boy, sorgusuz.
const IMG = /^\/idea\/[a-z0-9]{1,8}\/\d{1,6}\/myassets\/products\/\d{1,8}\/[^/?#]{1,200}\.(?:jpe?g|png|webp|gif)$/i;
export function imageUrl(src) {
  try {
    const u = new URL(text(src).replace(/^\/\//, 'https://'), SACAR_BASE);
    if (u.hostname !== SACAR_HOST) return null;
    const p = u.pathname.replace(/_min(\.[a-z]{3,4})$/i, '$1');
    return IMG.test(p) ? `${SACAR_BASE}${p}` : null;
  } catch {
    return null;
  }
}

/** Kategori sayfası numarası N için adres (?tp=N; 1. sayfa sorgusuz). */
export const categoryUrl = (slug, page = 1) => `${SACAR_BASE}/kategori/${slug}${page > 1 ? `?tp=${page}` : ''}`;

/**
 * Kategori (liste) sayfası: { total ("Toplam N ürün"; yoksa null), hasNext (rel=next ya da data-is-page-finish="false"), loggedIn, items: [{ code, slug, url, title,
 * net (TL KDV dahil ya da null), inStock, image }] }. Her ürün div.showcase'dir; kombin / tanımsız adresli kartlar atlanır.
 */
export function parseListing(html) {
  const h = String(html || '');
  const total = Number(text(h.match(/Toplam\s*([\d.]+)\s*ürün/i)?.[1] || '').replace(/\./g, '')) || null;
  const items = [];
  for (const card of h.split(/<div\b[^>]*class="showcase"[^>]*>/i).slice(1)) {
    const c = card.split(/<div\b[^>]*class="[^"]*showcase-page-product/i)[0];
    const a = c.match(/class="showcase-title"[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/i);
    const path = productPath(a?.[1].match(/\bhref="([^"]+)"/i)?.[1]);
    if (!path) continue;
    const title = text(a[1].match(/\btitle="([^"]*)"/i)?.[1] || a[2]);
    // Stok kodu kutusu: <div>Stok Kodu</div><span>:</span><div>KOD</div> (son div).
    const codeBlock = c.match(/class="showcase-stock-code"[^>]*>([\s\S]*?)(?:class="showcase-title"|$)/i)?.[1] || '';
    const divs = [...codeBlock.matchAll(/<div\b[^>]*>([^<]*)<\/div>/gi)].map((m) => text(m[1])).filter(Boolean);
    const code = cleanCode(divs.length >= 2 ? divs[divs.length - 1] : '');
    if (!code || !title) continue;
    const net = parsePrice(c.match(/class="showcase-price-new"[^>]*>([\s\S]*?)<\/div>/i)?.[1]);
    const noStock = /class="[^"]*\bno-stock-button\b/i.test(c);
    const cart = /class="[^"]*\badd-to-cart-button\b[^"]*"[^>]*data-product-id="\d+"/i.test(c);
    const image = imageUrl(c.match(/<img\b[^>]*\bdata-src="([^"]+)"/i)?.[1] || '');
    items.push({ code, slug: path.slug, url: path.url, title, net, inStock: cart && !noStock, image });
  }
  // Sonraki sayfa: rel="next" ya da vitrinin data-is-page-finish="false" işareti (rel="next" her sayfada yazılmıyor).
  const finish = h.match(/data-is-page-finish="(true|false)"/i)?.[1];
  return { total, hasNext: /<link\b[^>]*rel="next"/i.test(h) || finish === 'false', loggedIn: isLoggedIn(h), currency: pageCurrency(h), items };
}

/** `<div class="product-detail">` içeriği (iç içe div'ler dahil, dengeli). Yoksa ''. */
function detailBlock(h) {
  const start = h.search(/<div\b[^>]*class="product-detail"[^>]*>/i);
  if (start < 0) return '';
  const open = h.indexOf('>', start) + 1;
  const re = /<(\/?)div\b[^>]*>/gi;
  re.lastIndex = open;
  let depth = 1;
  for (let m; (m = re.exec(h)); ) {
    depth += m[1] ? -1 : 1;
    if (!depth) return h.slice(open, m.index).trim();
  }
  return '';
}

/**
 * Ürün sayfası: { slug, url, title, code, brand, categories: [{ slug, name }], descHtml (birebir, temizlenmemiş), images: [tam boy] }
 * ya da ürün sayfası değilse null. Fiyat burada okunmaz (fiyat yalnız giriş yapılmış liste sayfasından).
 */
export function parseProduct(html, url) {
  const h = String(html || '');
  const title = text(h.match(/<div\b[^>]*class="product-title"[^>]*>\s*<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]);
  const codeBlock = h.match(/class="product-stock-code"[^>]*>([\s\S]*?)(?:class="product-list-container"|class="product-list-row|$)/i)?.[1] || '';
  const divs = [...codeBlock.matchAll(/<div\b[^>]*>([^<]*)<\/div>/gi)].map((m) => text(m[1])).filter(Boolean);
  const code = cleanCode(divs.length >= 2 ? divs[divs.length - 1] : '');
  if (!title || !code) return null;
  const catBlock = h.match(/class="product-list-row product-categories"[\s\S]*?<\/span>/i)?.[0] || '';
  const categories = [...catBlock.matchAll(/<a\b[^>]*href=['"]\/kategori\/([a-z0-9-]+)['"][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ slug: m[1], name: text(m[2]) }));
  const brandBlock = h.match(/class="product-list-row product-brands"[\s\S]*?<\/a>/i)?.[0] || '';
  const desc = detailBlock(h);
  const tableBrand = text(desc.match(/<td\b[^>]*>\s*Marka\s*<\/td>\s*<td\b[^>]*>([\s\S]*?)<\/td>/i)?.[1] || '');
  const brand = text(brandBlock.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i)?.[1] || '') || tableBrand;
  const imgs = [
    h.match(/<img\b[^>]*id="primary-image"[^>]*\bsrc="([^"]+)"/i)?.[1],
    ...[...h.matchAll(/class="thumb-item[^"]*"[\s\S]*?<a\b[^>]*\bdata-image="([^"]+)"/gi)].map((m) => m[1]),
  ].map((s) => (s ? imageUrl(s) : null)).filter(Boolean);
  const p = productPath(url);
  return { slug: p?.slug || null, url: p?.url || String(url || ''), title, code, brand, tableBrand, categories, descHtml: desc, images: [...new Set(imgs)].slice(0, 8) };
}

// Marka yazımı (Saçar "GOLDMOTO", "GMPOWER" yazar). Tabloda olmayan marka: 3 harf ve altı büyük kalır (DLE, NSM), diğerleri baş harfi büyük.
const BRAND_CASE = {
  goldmoto: 'GoldMoto',
  godmoto: 'GoldMoto',
  gmpower: 'GM Power',
  'gm power': 'GM Power',
  honda: 'Honda',
  dle: 'DLE',
  xicoy: 'Xicoy',
  'stinger engines': 'Stinger Engines',
  stinger: 'Stinger',
  'briggs & stratton': 'Briggs & Stratton',
  'briggs stratton': 'Briggs & Stratton',
  nsm: 'NSM',
  kale: 'Kale',
  antor: 'Antor',
  atimax: 'Atimax',
  wisconsin: 'Wisconsin',
  radiomaster: 'RadioMaster',
  hawkeye: 'Hawkeye',
  stanley: 'Stanley',
  palmera: 'Palmera',
};
const fold = (s) => text(s).replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Marka adı: "GOLDMOTO" → "GoldMoto", "GMPOWER" → "GM Power", "DLE" → "DLE", "XICOY" → "Xicoy". Boşsa null. */
export function brandName(raw) {
  const t = text(raw).replace(/\s+/g, ' ');
  if (!t) return null;
  const k = fold(t).replace(/\s+/g, ' ');
  if (BRAND_CASE[k]) return BRAND_CASE[k];
  if (t !== t.toLocaleUpperCase('tr-TR')) return t; // zaten karışık yazılmış ("Stinger Engines")
  return t
    .split(' ')
    // Türkçe harf yoksa (HEEWING, XICOY) İngilizce küçük harf: I → i (Türkçe kural "ı" yapardı).
    .map((w) => (w.length <= 3 && /^[A-ZÇĞİÖŞÜ0-9&-]+$/.test(w) ? w : w[0] + (/[ÇĞİÖŞÜ]/.test(w) ? w.slice(1).toLocaleLowerCase('tr-TR') : w.slice(1).toLowerCase())))
    .join(' ');
}

// Saçar başlıklarındaki bariz yazım hataları.
const TITLE_FIX = [[/(\d)\s?gp\b/gi, '$1hp'], [/\bGodMoto\b/g, 'GoldMoto'], [/\bGoldmoto\b/g, 'GoldMoto'], [/\bGMPOWER\b/g, 'GM Power'], [/\bGM POWER\b/g, 'GM Power']];
/**
 * Çoğu BÜYÜK harfli başlık ("BENZİNLİ MOTOR 20cc 2.8hp", "SERVO MOTOR 48kg - 93gr"): küçük harf içeren birim/model parçaları korunarak
 * Türkçe başlık düzeni (lib/feed-title.js) uygulanır. Karışık yazılmış başlık olduğu gibi kalır.
 */
export function caseTitle(t) {
  const words = String(t || '').split(' ');
  const letters = words.filter((w) => (w.match(/\p{L}/gu) || []).length >= 3);
  const caps = letters.filter((w) => w === w.toLocaleUpperCase('tr-TR'));
  if (!letters.length || caps.length / letters.length < 0.6) return t;
  const cased = feedTitleCase(words.map((w) => w.toLocaleUpperCase('tr-TR')).join(' ')).split(' ');
  if (cased.length !== words.length) return t;
  return words.map((w, i) => (/\p{Ll}/u.test(w) ? w : cased[i])).join(' ');
}
const compact = (s) => fold(s).replace(/[^a-z0-9]/g, '');

// Başlık düzeninden sonra büyük harfle kalması gereken kısaltmalar.
const ACRONYMS = new Set(['VTOL', 'PNP', 'ARF', 'FPV', 'AVR', 'OHV', 'UAV', 'İHA', 'RTF', 'BNF', 'ELRS', 'LED', 'DC', 'AC']);
// Birimler sitedeki yazımla ("Hp": Atalar adlarında çoğunluk; "kVA", "mAh"); başlık düzeninden kalan tamamen büyük harfli düz sözcükler
// ("DIESEL") baş harfi büyük yazılır (kısaltmalar ve kodlar hariç).
const lowerWord = (w) => (/[ÇĞİÖŞÜ]/.test(w) ? w.toLocaleLowerCase('tr-TR') : w.toLowerCase());
const tidyUnits = (s) =>
  String(s)
    .replace(/(\d(?:\s?gross)?\s?)hp\b/gi, (m, a) => `${a.replace(/gross/i, 'Gross')}Hp`)
    .replace(/(\d\s?)kva\b/gi, '$1kVA')
    .replace(/(\d\s?)mah\b/gi, '$1mAh')
    .replace(/(^|[\s(/-])([A-ZÇĞİÖŞÜ]{4,})(?=$|[\s),/-])/g, (m, pre, w) => (ACRONYMS.has(w) ? m : `${pre}${w[0]}${lowerWord(w.slice(1))}`));
const keepAcronyms = (s) => String(s).replace(/\p{L}+/gu, (w) => (ACRONYMS.has(w.toLocaleUpperCase('tr-TR')) ? w.toLocaleUpperCase('tr-TR') : w));

/**
 * Ürünün sitedeki adı: başlık (yazım düzeltmeli; tamamen BÜYÜK harfliyse Türkçe başlık düzeni, lib/sync/marintek.js baseName), marka
 * başlıkta yoksa başa eklenir; stok kodu başlıkta geçmiyorsa sona eklenir (arama ve tekillik için: "Stinger Engines Benzinli Motor 20cc
 * 2.8hp STN-20RE").
 */
export function displayName(p) {
  let t = caseTitle(text(p.title).replace(/\s+/g, ' '));
  for (const [re, to] of TITLE_FIX) t = t.replace(re, to);
  const brand = brandName(p.brand) || '';
  // Başlık düzeninden sonra: kısaltmalar büyük, "3,5 KVA" → "3,5 kVA".
  const name = tidyUnits(keepAcronyms(baseName({ title: t, brand })));
  const code = String(p.code || '');
  return (code && !compact(name).includes(compact(code)) ? `${name} ${code}` : name).slice(0, 250);
}

// Ana kategorilerde görünen yedek parçalar (eklenmez). Sadeleştirilmiş başlıkta (Türkçe harfsiz, küçük harf) aranır.
// - PART: her zaman parça ("Kaynak Jeneratör Beyni", "Gösterge Paneli Komple", "Yağ Pompası", "GM200F20 Karbüratör", "Ana Yatak").
// - MAYBE: makine başlığında özellik olarak da geçen sözcükler ("AVR'li jeneratör", "Tek Silindir ... Motor", "Elektrik Starter ile",
//   "25 Lt Depo", "Krank Mili Kamalı", "Teker Kitli"): yalnız başlık bir ana ürün değilse parça sayılır. Ana ürün: makine adı (motor,
//   jeneratör, pompa, alternatör, uçak ...) + güç/boyut değeri (hp, kVA, cc, parmak ...) ya da model uçak motoru ("uçak" + "motor").
// - Makine kategorileri (motor, su motoru, jeneratör, alternatör; MACHINE_CATS): yalnız bu kategorilerde görünen ürünün başlığında makine
//   adı yoksa parça sayılır (ör. Lombardini "KOL YATAK 0,25 RY103 ...", "ANA YATAK 1,00MM").
const PART = /\b(?:takim )?conta(?:si|lari)?\b|\bconta takimi\b|\bvalf(?:i)?\b|\bsupap(?:i)?\b|\bkarburator(?:u)?\b|\bsegman(?:i)?\b|\bbobin(?:i)?\b|\bc[iı]vata\b|\bvida(?:si|lari)?\b|\bpiston(?:u|un)?\b|\bbiyel(?:i)?\b|\byatak(?:lari)?\b|\bburc(?:u)?\b|\bsusturucu(?:su)?\b|\begzoz(?:u)?\b|\bigne(?:si)?\b|\bbuji(?:si)?\b|\bkece(?:si)?\b|\brulman(?:i)?\b|\bmanyeto\b|\bates(?:e)?leme\b|\bsoket\b|\byag pompasi\b|\byakit pompasi\b|\benjektor(?:u)?\b|\bgosterge paneli\b|\bbeyni\b|\banahtar(?:i)?\b|\bbalata(?:si)?\b|\bip sarici\b|\bip makarasi\b|\bip cekme\b|\bkasnag?(?:i)?\b|\bkasnak\b|\byedek parca\b|\bfiltre(?:si)?\b|\bhortum(?:u)?\b|\bkapak(?:i)?\b|\bkapag?i\b|\bpervane adaptoru\b|\bgobeg?i\b|\bdiyot\b|\bkomur(?:u)?\b|\bsalmastra\b|\bmil(?:i)? keces|\bjikle(?:si)?\b|\bmusluk\b|\bmuslugu\b|\bmars motoru\b|\bmars disli(?:si)?\b|\bgaz teli\b|\bgaz kolu\b|\bservo kolu\b|\bayak takimi\b|\bvoltmetre\b|\bampermetre\b|\btakoz(?:u)?\b|\buzatma kablosu\b/;
// Makine başlığında özellik olarak da geçen sözcükler: yalnız başlık bir ana ürün değilse parça.
const MAYBE_WORDS = String.raw`avr|silindir(?:i)?|starter|depo(?:su)?|krank mili|kamali mil|volan(?:i)?|karter(?:i)?|firca(?:si|lari)?|disli(?:si)?|sensor(?:u)?|regulator(?:u)?|rotor(?:u)?|stator(?:u)?|kit(?:i)?|teker(?:i|legi)?|fan(?:i)?|kafa(?:si)?|priz(?:i)?|cark(?:i)?|pervane(?:si)?|yakit tanki|tanki|kumanda paneli|govdesi`;
const MAYBE = new RegExp(String.raw`\b(?:${MAYBE_WORDS})\b`);
// Makine adının hemen ardından (araya en çok bir sözcük) gelen parça adı her zaman parçadır: "Su Pompası Çarkı", "Jeneratör Yakıt
// Tankı", "Motor Silindir Kafa", "Jeneratör Rotor Stator", "Model Uçak Pervanesi", "Motor Krank Mili" (makine adı + güç/boyut değeri
// olsa da). "Dizel Motor 7 Hp Çift Kafa", "Benzinli Jeneratör 2 kVA Alüminyum Gövdesi" gibi özellikler araya değer girdiği için parça değildir.
// "Krank Mili Kamalı/Konik" motor başlıklarında makine adının hemen ardından gelir; kit/teker de; bu kurala girmez (güç değeri yoksa MAYBE yakalar).
const AFTER_WORDS = MAYBE_WORDS.replace('|krank mili|kamali mil', '').replace('|kit(?:i)?|teker(?:i|legi)?', ''); // "Uçak Gövde Kiti", "Jeneratör Teker Kitli" ana ürün olabilir
const AFTER_MACHINE = new RegExp(String.raw`\b(?:motor(?:u)?|jenerator(?:u)?|pompa(?:si)?|motopomp|alternator(?:u)?|ucak|ucagi)\s+(?:[a-z]+\s+)?(?:${AFTER_WORDS})\b`);
const MAIN = /\b(?:motor(?:u)?|jenerator(?:u)?|pompa(?:si)?|motopomp|alternator(?:u)?|ucak|ucagi|makines?i|motoru)\b/;
const SIZE = /\b\d+(?:[.,]\d+)?\s?(?:gross |net )?(?:hp|bg|kva|kw|cc)\b|\bparmak\b|\d\s?''|\bmonofaze\b|\btrifaze\b/;
const MACHINE_WORD = /motor|pompa|motopomp|jenerator|alternator/;
export const MACHINE_CATS = Object.freeze([
  'goldmoto-benzinli-dizel-motor-modelleri-fiyatlari',
  'benzinli-dizel-su-motoru-pompasi-modelleri-fiyatlari',
  'jenerator-modelleri-benzinli-dizel-monofaze-trifaze-canta-portatif',
  'cift-yatakli-kayis-kasnakli-alternatorler-1500-devir',
]);
const foldTitle = (s) => fold(s).replace(/[^a-z0-9 .,']+/g, ' ').replace(/\s+/g, ' ');
/**
 * Yedek parça mı (eklenmez): SM- kodlu Saçar yedek parçası, ürün sayfası kategorisinde "yedek parça", başlıkta parça adı ya da yalnız
 * makine kategorilerinde görünüp başlığında makine adı olmayan ürün. cats: ürünün göründüğü Saçar ana kategorileri (liste taraması).
 */
export function isSparePart({ title = '', code = '', categories = [], cats = [] } = {}) {
  // SM- (Saçar yedek parça) ve ED<rakam>-S (Lombardini yedek parça numaraları) kodları.
  if (/^SM-/i.test(String(code)) || /^ED\d{8,12}-S$/i.test(String(code))) return true;
  if ((categories || []).some((c) => /yedek-parca|yedek parca/.test(fold(`${c.slug || ''} ${c.name || ''}`)))) return true;
  const t = foldTitle(title);
  if (PART.test(t)) return true;
  if (cats && cats.length && cats.every((c) => MACHINE_CATS.includes(c)) && !MACHINE_WORD.test(t)) return true;
  if (!MAYBE.test(t)) return false;
  if (AFTER_MACHINE.test(t)) return true;
  // Ana ürün: makine adı + güç/boyut değeri ya da model uçak (uçak + motor / gövde / kanat / PNP / ARF / VTOL).
  const main = (MAIN.test(t) && SIZE.test(t)) || (/\bucak|\bucagi\b/.test(t) && /\bmotor|\bgovde|\bkanat|\bpnp\b|\barf\b|\bvtol\b/.test(t));
  return !main;
}

// --- Eşleme (sitedeki ürünlerle) -------------------------------------------------------------------------------------------
// Tedarikçi önek/sonekleri (ATALARGM4DEP, GM4BPT-atalar, GM13BJI-zentra, BATIxxx) atılır; büyük/küçük harf, boşluk, tire, nokta
// yok sayılır.
const AFFIX_HEAD = /^(?:BATI|ZENTRA|ATALAR|PRS|ARN)+/;
const AFFIX_TAIL = /(?:ATALAR|ZENTRA|BATI)+$/;
export function codeKey(s) {
  const k = fold(s).replace(/[^a-z0-9]/g, '').toUpperCase().replace(AFFIX_HEAD, '').replace(AFFIX_TAIL, '');
  return k.length >= 3 ? k : '';
}
// Addaki model kodu sayılan parçalar: harf ve rakam birlikte, en az 4 karakter, yalnız birim değil (15hp, 200mm, 3.5kva).
const UNIT = /^\d+(?:[.,]\d+)?(?:hp|bg|kw|kva|w|v|mm|cm|m|lt|l|kg|gr|g|cc|inc|inch|parmak|rpm|hz|dd|ah)$/i;
export function nameCodes(name) {
  const out = new Set();
  for (const raw of text(name).split(/[\s,;()/'"’]+/)) {
    const t = raw.replace(/[.\-–]+$/, '');
    if (!/[a-z]/i.test(t) || !/\d/.test(t) || UNIT.test(t)) continue;
    const k = codeKey(t);
    if (k.length >= 4) out.add(k);
  }
  return out;
}
// Marka ailesi (eşleme için): GoldMoto, GM Power ve GoldMoto'nun dağıttığı Honda pompaları tek aile sayılır.
const FAMILY = { goldmoto: 'goldmoto', godmoto: 'goldmoto', gmpower: 'goldmoto', honda: 'goldmoto' };
const family = (brand, name) => {
  const b = compact(brand) || compact(String(text(name)).split(/\s+/)[0]);
  return FAMILY[b] || b;
};

/**
 * Saçar ürünlerinin sitedeki karşılıkları (saf). items: Saçar ürünleri [{ code, title, brand? }]; site: başka kaynaklardaki ürünler
 * [{ sku, name, brand, mpn, source }]; manual: { SİTE KODU: SAÇAR KODU } elle eşleme (önce uygulanır).
 * Kesin kurallar (fiyat/stok önceliği verilebilir; iki yönde de tekil olmalı): 'elle' ve 'kod' (stok kodu = site kodu ya da mpn,
 *   önek/sonek, büyük/küçük harf, tire, nokta yok sayılır) + aynı marka ailesi (Saçar markası ürün sayfasından; it.brand).
 * Olası kurallar (yalnız eklemeyi engeller; ürüne dokunulmaz, sahibin onayına listelenir): aynı kod farklı marka, 'addaki kod' (Saçar
 *   kodu sitedeki adda ya da site kodu Saçar başlığında), 'aynı ad', aynı marka ailesi + aynı model kodları (dedupe.js modelKey).
 * Dönüş: { matches: Map(KOD → { row, by }), blocked: Map(KOD → { row, by }), ambiguous: [{ code, why }], pending: Set(KOD) (kod
 *   eşleşiyor, Saçar markası için ürün sayfası okunmalı) }.
 */
export function matchSacar(items, site, manual = {}) {
  const idx = { sku: new Map(), mpn: new Map(), nameCode: new Map(), name: new Map(), model: new Map() };
  const put = (m, k, r) => k && (m.get(k) || m.set(k, new Set()).get(k)).add(r);
  for (const r of site) {
    put(idx.sku, codeKey(r.sku), r);
    put(idx.mpn, codeKey(r.mpn), r);
    for (const c of nameCodes(r.name)) put(idx.nameCode, c, r);
    put(idx.name, nameKey(r.name), r);
    const fam = family(r.brand, r.name);
    const mk = modelKey(fam, r.name);
    if (mk) put(idx.model, mk, r);
  }
  const bySiteSku = new Map(site.map((r) => [String(r.sku).toUpperCase(), r]));
  const manualByCode = new Map(Object.entries(manual).map(([s, c]) => [String(c).toUpperCase(), bySiteSku.get(String(s).toUpperCase())]).filter(([, r]) => r));
  const found = new Map(); // code → { row, by } (aday)
  const blocked = new Map();
  const ambiguous = [];
  const pending = new Set();
  for (const it of items) {
    const code = String(it.code).toUpperCase();
    if (manualByCode.has(code)) {
      found.set(code, { row: manualByCode.get(code), by: 'elle' });
      continue;
    }
    const k = codeKey(code);
    // Olası eşleşme: eklenmez, ürüne dokunulmaz (sahibi SACAR_MANUAL_MATCH ile onaylar).
    const maybe = (by, set) => {
      if (!set || !set.size) return false;
      if (set.size > 1) ambiguous.push({ code, why: `${by}: ${[...set].map((r) => r.sku).slice(0, 4).join(', ')}` });
      blocked.set(code, { row: [...set][0], by: `olası: ${by}${set.size > 1 ? ' (birden çok)' : ''}` });
      return true;
    };
    // Kesin kural yalnız stok kodu (kod ya da mpn) eşitliği ve aynı marka ailesi. Saçar markası ürün sayfasından gelir; henüz okunmadıysa
    // eşleşme bekler (pending; ürün sayfası okunur), o zamana kadar eklenmez, ürüne dokunulmaz.
    const bySku = new Set([...(idx.sku.get(k) || []), ...(idx.mpn.get(k) || [])]);
    if (bySku.size) {
      if (bySku.size > 1) {
        maybe('aynı kod', bySku);
        continue;
      }
      const row = [...bySku][0];
      const fam = it.brand ? family(it.brand, '') : '';
      if (!fam) {
        pending.add(code);
        blocked.set(code, { row, by: 'kod (Saçar markası bekleniyor)' });
      } else if (fam === family(row.brand, row.name)) found.set(code, { row, by: 'kod' });
      else maybe(`aynı kod, farklı marka (${text(it.brand)} / ${text(row.brand) || '-'})`, bySku);
      continue;
    }
    const inName = new Set(k.length >= 4 ? idx.nameCode.get(k) || [] : []);
    for (const c of nameCodes(it.title)) for (const r of idx.sku.get(c) || []) if (c.length >= 4) inName.add(r);
    if (maybe('addaki kod', inName)) continue;
    if (maybe('aynı ad', idx.name.get(nameKey(it.title)))) continue;
    const mk = modelKey(family(it.brand, it.title), it.title);
    const m = mk && idx.model.get(mk);
    if (m && m.size) blocked.set(code, { row: [...m][0], by: 'olası: aynı marka + model' });
  }
  // İki Saçar ürünü aynı site ürününe düştüyse hiçbiri kesin sayılmaz (ikisi de eklenmez, ürüne dokunulmaz).
  const perRow = new Map();
  for (const [code, x] of found) (perRow.get(x.row) || perRow.set(x.row, []).get(x.row)).push(code);
  const matches = new Map();
  for (const [code, x] of found) {
    const same = perRow.get(x.row);
    if (same.length > 1 && x.by !== 'elle') {
      ambiguous.push({ code, why: `aynı site ürünü (${x.row.sku}) birden çok Saçar koduna düştü: ${same.join(', ')}` });
      blocked.set(code, { row: x.row, by: `${x.by} (birden çok Saçar kodu)` });
    } else matches.set(code, x);
  }
  return { matches, blocked, ambiguous, pending };
}

/** Mevcut fiyata göre şüpheli mi (yarısının altı ya da iki katının üstü). Mevcut fiyat yoksa false. */
export const oddPrice = (cur, next) => Number(cur) > 0 && (next < Number(cur) * 0.5 || next > Number(cur) * 2);
/** Toplu kapatma koruması: stoktaki `live` üründen `closing` tanesi kapanacaksa ve bu en az 20 ve %20'den fazlaysa true. */
export const massClose = (live, closing) => closing > Math.max(20, Math.ceil(live * 0.2));

/**
 * Karar (saf). items: son geçerli taramanın Saçar ürünleri [{ code, title, net, inStock, ... }]; ours: 'sacar' kaynaklı site ürünleri
 * [{ sku, price, in_stock }]; matches: matchSacar'ın kesin eşleşmeleri; override: fiyat/stok önceliği verilen kaynaklar (varsayılan 'at');
 * prevMatched: önceki turda eşlenmiş { SİTE KODU: SAÇAR KODU }; removed: kaldırılan kodlar (data/removed.json).
 * - Kendi ürünleri: fiyat = net × 1,22 (0 / okunamayan → yazılmaz, stok dışı); %50/%200 dışı fiyat yazılmaz (UYARI, ürün korunur);
 *   listede olmayan ürün stok dışı.
 * - Öncelikli eşleşme (Atalar ürünü): fiyat/stok Saçar'dan (aynı korumalar); önceki turda eşlenmiş ama Saçar kodu artık listede yoksa
 *   stok dışı (fiyatı korunur; Atalar yazamaz).
 * Dönüş: { own: Map(KOD → { price|null, inStock }), over: Map(SİTE KODU → { price, inStock }), matched: { SİTE KODU: SAÇAR KODU },
 *   warnings, counts }.
 */
export function planSacar({ items, ours, matches = new Map(), override = ['at'], prevMatched = {}, removed = new Set(), maxWarnings = 200 }) {
  const byCode = new Map(items.map((i) => [String(i.code).toUpperCase(), i]));
  const own = new Map();
  const over = new Map();
  const matched = {};
  const warnings = [];
  const counts = { unpriced: 0, odd: 0, unlisted: 0, overridden: 0, lost: 0 };
  const warn = (m) => warnings.length < maxWarnings && warnings.push(m);
  for (const r of ours) {
    const k = String(r.sku).toUpperCase();
    if (removed.has(k)) continue;
    const it = byCode.get(k);
    if (!it) {
      own.set(k, { price: null, inStock: false });
      counts.unlisted++;
      continue;
    }
    const price = sacarPrice(it.net);
    if (!price) {
      counts.unpriced++;
      own.set(k, { price: null, inStock: false });
      continue;
    }
    if (oddPrice(r.price, price)) {
      counts.odd++;
      warn(`${k}: şüpheli fiyat (${r.price} → ${price}); fiyat yazılmadı (Saçar'da stok yoksa satıştan kalkar)`);
      own.set(k, { price: Number(r.price), inStock: !!r.in_stock && !!it.inStock, pinned: true });
      continue;
    }
    own.set(k, { price, inStock: !!it.inStock });
  }
  const seenSite = new Set();
  for (const [code, { row }] of matches) {
    if (!override.includes(row.source)) continue;
    const sk = String(row.sku).toUpperCase();
    if (removed.has(sk)) continue;
    const it = byCode.get(code);
    if (!it) continue;
    seenSite.add(sk);
    matched[sk] = code;
    const price = sacarPrice(it.net);
    const cur = Number(row.price);
    if (!price) {
      counts.unpriced++;
      over.set(sk, { price: cur > 0 ? cur : null, inStock: false });
      continue;
    }
    if (oddPrice(cur, price)) {
      counts.odd++;
      warn(`${sk} (${row.source}) ↔ Saçar ${code}: şüpheli fiyat (${cur} → ${price}); fiyat yazılmadı (Saçar'da stok yoksa satıştan kalkar)`);
      over.set(sk, { price: cur > 0 ? cur : null, inStock: !!row.in_stock && !!it.inStock, pinned: true });
      continue;
    }
    counts.overridden++;
    over.set(sk, { price, inStock: !!it.inStock });
  }
  // Önceki turda eşlenmiş, Saçar kodu artık listede olmayan öncelikli ürünler: stok dışı (Saçar otoritedir; Atalar geri yazamaz).
  for (const [sk, code] of Object.entries(prevMatched || {})) {
    const k = String(sk).toUpperCase();
    if (seenSite.has(k) || removed.has(k) || byCode.has(String(code).toUpperCase())) continue;
    over.set(k, { price: null, inStock: false, lost: true });
    matched[k] = String(code).toUpperCase();
    counts.lost++;
  }
  return { own, over, matched, warnings, counts };
}

// --- Oturum ve tarayıcı -----------------------------------------------------------------------------------------------------
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** Bellekte bekleme kapısı: iki istek arasında en az ms. (Süreçler arası kapı: lib/sync/sacar-store.js dbGate.) */
export function memoryGate(ms = sacarDelay(), sleep = sleepMs, now = () => Date.now()) {
  let last = null;
  return async () => {
    const wait = last === null ? 0 : last + ms - now();
    if (wait > 0) await sleep(wait);
    last = now();
  };
}

/**
 * Oturum (çerezler bellekte; yalnız bu tur). Her istek (yönlendirme adımları dahil) gate() ile aralıklıdır; yalnız www.sacarmakina.com.tr.
 * Dönüş: { get(url), post(url, form) } → { status, url, html }.
 */
export function makeSession({ fetchImpl = fetch, gate = memoryGate(), timeoutMs = 60_000, maxRedirects = 5 } = {}) {
  const jar = new Map();
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const keep = (res) => {
    const list = typeof res.headers?.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers?.get?.('set-cookie')].filter(Boolean);
    for (const c of list) {
      const m = /^\s*([^=;\s]+)=([^;]*)/.exec(c);
      if (!m) continue;
      if (/;\s*max-age=0\b/i.test(c) || /;\s*expires=Thu, 01 Jan 1970/i.test(c) || m[2] === 'deleted') jar.delete(m[1]);
      else jar.set(m[1], m[2]);
    }
  };
  const request = async (url, { method = 'GET', body = null } = {}) => {
    let u = String(url);
    let m = method;
    let b = body;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const host = new URL(u).hostname;
      if (host !== SACAR_HOST) throw new Error(`başka adrese yönlendi (${host})`);
      await gate();
      const headers = { 'user-agent': SACAR_UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'tr-TR,tr;q=0.9' };
      if (jar.size) headers.cookie = cookieHeader();
      if (b) {
        headers['content-type'] = 'application/x-www-form-urlencoded';
        headers.origin = SACAR_BASE;
        headers.referer = `${SACAR_BASE}${LOGIN_PATH}`;
      }
      const res = await fetchImpl(u, { method: m, headers, body: b, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
      keep(res);
      const loc = res.headers?.get?.('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        await res.body?.cancel?.().catch(() => {});
        u = new URL(loc, u).toString();
        m = 'GET';
        b = null;
        continue;
      }
      return { status: res.status, url: u, html: res.status === 404 || res.status === 410 ? '' : await res.text(), retryAfter: Number(res.headers?.get?.('retry-after')) || 0 };
    }
    throw new Error('çok fazla yönlendirme');
  };
  return { get: (url) => request(url), post: (url, form) => request(url, { method: 'POST', body: new URLSearchParams(form).toString() }), cookies: () => jar.size };
}

/**
 * Bayi girişi: giriş sayfası okunur, form (gizli alanlarıyla) e-posta + şifre ile gönderilir, sonuç sayfası giriş yapılmış olmalı.
 * Başarısızsa hata atar (mesajda giriş bilgisi yoktur).
 */
export async function login(session, creds) {
  if (!creds) throw new Error('SACAR_EPOSTA / SACAR_SIFRE tanımlı değil');
  const page = await session.get(`${SACAR_BASE}${LOGIN_PATH}`);
  if (page.status !== 200) throw new Error(`giriş sayfası HTTP ${page.status}`);
  if (isLoggedIn(page.html)) return true;
  const form = parseLoginForm(page.html);
  if (!form) throw new Error('giriş formu bulunamadı (sayfa biçimi değişmiş olabilir)');
  const action = new URL(form.action || LOGIN_PATH, `${SACAR_BASE}${LOGIN_PATH}`).toString();
  const res = await session.post(action, { ...form.hidden, email: creds.email, pass: creds.pass, remember: '1' });
  if (res.status >= 400) throw new Error(`giriş HTTP ${res.status}`);
  if (!isLoggedIn(res.html)) throw new Error('bayi girişi yapılamadı (e-posta/şifre hatalı ya da doğrulama istendi)');
  return true;
}

/**
 * Fiyat/stok taraması (yalnız liste sayfaları, ~30 sayfa): giriş → her ana kategori ?tp=1..N. Ürünler kodla tekilleşir (birden çok
 * kategoride görünen ürünün kategorileri birikir). Her sayfa giriş yapılmış olmalı; oturum düşerse bir kez yeniden giriş yapılır.
 * Geçersiz tur (throw): giriş yok, kategori sayfası okunamadı, kategori "Toplam N"inden belirgin eksik, liste önceki taramanın
 * %70'inden kısa, ürünlerin yarısından çoğunun fiyatı okunamadı.
 * Dönüş: { items: [{ code, slug, url, title, net, inStock, image, cats: [slug] }], pages, totals: { slug: N } }.
 */
const want0 = (n) => Number(n) > 0;
export async function crawlListings({ session, creds, categories = MAIN_CATEGORIES, prevTotal = 0, retries = 2, maxPages = 40, sleep = sleepMs, log = () => {} } = {}) {
  await login(session, creds);
  const items = new Map();
  const totals = {};
  let pages = 0;
  let relogged = false;
  const fetchPage = async (url) => {
    let last = '';
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const r = await session.get(url);
        if (r.status === 429 || r.status === 503) {
          last = `HTTP ${r.status}`;
          await sleep(Math.min(300_000, (r.retryAfter || 60) * 1000));
          continue;
        }
        if (r.status !== 200) {
          last = `HTTP ${r.status}`;
          continue;
        }
        const parsed = parseListing(r.html);
        if (!parsed.loggedIn) {
          if (relogged) throw new Error('oturum düştü; yeniden girişten sonra da liste girişsiz görünüyor (liste fiyatı yazılmaz)');
          relogged = true;
          log('saçar: oturum düştü, yeniden giriş yapılıyor.');
          await login(session, creds);
          continue;
        }
        // Sayfa TL dışında bir para birimiyle gösteriliyorsa fiyatlar yanlış okunur: tur geçersiz.
        if (parsed.currency && parsed.currency !== 'TL' && parsed.currency !== 'TRY') throw new Error(`sayfa para birimi ${parsed.currency} (TL bekleniyor)`);
        return parsed;
      } catch (err) {
        if (/oturum düştü|bayi girişi|para birimi/.test(err.message)) throw err;
        last = err.message;
      }
    }
    throw new Error(`liste sayfası okunamadı (${url}): ${last}`);
  };
  for (const cat of categories) {
    let got = 0;
    const codes = new Set();
    for (let page = 1; page <= maxPages; page++) {
      const r = await fetchPage(categoryUrl(cat.slug, page));
      pages++;
      if (page === 1) totals[cat.slug] = r.total;
      for (const it of r.items) {
        codes.add(it.code);
        const prev = items.get(it.code);
        if (prev) {
          if (!prev.cats.includes(cat.slug)) prev.cats.push(cat.slug);
          // Aynı ürün iki kategoride farklı görünürse (önbellek): stoksuz ve fiyatsız olan kazanır (fazla satış olmasın).
          prev.inStock = prev.inStock && it.inStock;
          if (!(it.net > 0)) prev.net = null;
        } else items.set(it.code, { ...it, cats: [cat.slug] });
      }
      got += r.items.length;
      if (!r.items.length || (want0(totals[cat.slug]) && codes.size >= totals[cat.slug]) || !r.hasNext) break;
    }
    const want = totals[cat.slug];
    if (want && codes.size < want - Math.max(2, Math.ceil(want * 0.02))) throw new Error(`${cat.name}: ${want} ürünün yalnız ${codes.size} tanesi okundu`);
    log(`saçar: ${cat.name}: ${codes.size} ürün (${got} kart).`);
  }
  const list = [...items.values()];
  if (!list.length) throw new Error('hiç ürün okunamadı');
  if (prevTotal >= 100 && list.length < prevTotal * 0.7) throw new Error(`yalnız ${list.length} ürün okundu (önceki tarama ${prevTotal})`);
  const unpriced = list.filter((i) => !(i.net > 0)).length;
  if (list.length >= 20 && unpriced > list.length / 2) throw new Error(`${list.length} ürünün ${unpriced} tanesinin fiyatı okunamadı (sayfa biçimi değişmiş olabilir)`);
  return { items: list, pages, totals };
}

/**
 * Yeni ürünlerin ürün sayfaları (her biri bir istek, 30 sn arayla). want: [{ code, url }]; onDetail({ code, url, status: 'ok' | 'gone' |
 * 'failed', product?, error? }) her sayfadan hemen sonra çağrılır (kalınan yerden sürdürülebilsin). deadline: bu andan sonra durur.
 * Dönüş: { ok, gone, failed }.
 */
export async function crawlDetails({ session, want, onDetail = async () => {}, deadline = Infinity, retries = 1, now = () => Date.now(), log = () => {} } = {}) {
  const out = { ok: 0, gone: 0, failed: 0, stopped: false };
  for (const [i, w] of want.entries()) {
    if (now() >= deadline) {
      out.stopped = true;
      break;
    }
    let done = false;
    let last = '';
    for (let attempt = 0; attempt <= retries && !done; attempt++) {
      try {
        const r = await session.get(w.url);
        if (r.status === 404 || r.status === 410 || (r.status === 200 && !productPath(r.url))) {
          out.gone++;
          await onDetail({ code: w.code, url: w.url, status: 'gone' });
          done = true;
          break;
        }
        if (r.status !== 200) {
          last = `HTTP ${r.status}`;
          continue;
        }
        const p = parseProduct(r.html, w.url);
        if (!p) {
          last = 'sayfa ayrıştırılamadı';
          continue;
        }
        if (p.code !== w.code) {
          last = `kod tutmadı (${p.code})`;
          continue;
        }
        out.ok++;
        await onDetail({ code: w.code, url: w.url, status: 'ok', product: p });
        done = true;
      } catch (err) {
        last = err.message;
      }
    }
    if (!done) {
      out.failed++;
      await onDetail({ code: w.code, url: w.url, status: 'failed', error: last });
    }
    if ((i + 1) % 50 === 0) log(`saçar ürün sayfaları: ${i + 1}/${want.length} (okunan ${out.ok}, kaldırılmış ${out.gone}, okunamayan ${out.failed})`);
  }
  return out;
}

/**
 * Saçar ürününü kaynak ürününe çevirir ('sacar' kaynağı; ürün kodu Saçar'ın gerçek stok kodu). d: ürün sayfası (parseProduct), it: liste
 * kaydı, price: site fiyatı, place: { group, subgroup } (lib/sync/sacar-cats.js), clean: açıklama temizleyici (lib/sync/sources.js
 * cleanHtml), local: fotoğraf adresini yerel adrese çevirir.
 */
export function toSacarItem(d, it, price, { clean = (x) => x, local = (x) => x, place } = {}) {
  const sources = [...new Set([...(d.images || []), it.image].filter(Boolean))].slice(0, 6);
  const images = sources.map(local);
  const brand = brandName(d.brand) || null;
  const desc = clean(d.descHtml || '');
  return {
    source: 'sacar',
    imageSources: sources,
    sku: it.code,
    name: displayName({ title: d.title || it.title, brand, code: it.code }),
    desc,
    short: '',
    price: price > 0 ? price : 0,
    listPrice: null,
    label: 'havale fiyatı',
    inStock: !!it.inStock && price > 0,
    images,
    thumb: images[0] || null,
    attrs: brand ? { Marka: [brand] } : {},
    brand,
    // Saçar ana kategori adları (ürünün göründüğü; MAIN_CATEGORIES sırasıyla).
    subcategories: MAIN_CATEGORIES.filter((c) => (it.cats || []).includes(c.slug)).map((c) => c.name),
    group: place.group,
    subgroup: place.subgroup || null,
    url: it.url,
  };
}
