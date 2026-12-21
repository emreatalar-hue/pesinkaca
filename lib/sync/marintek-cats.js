// marintek.store kategori ağacı → sitedeki "Tekne ve Yat Malzemeleri" bölümü (Emre'nin kararı, 2026-12-21).
// - Ağaç marintek'in "Tüm kategoriler" sayfasından (/tr/kategoriler/) okunur: üst kategoriler ve ikinci seviye. Ağaç
//   lib/sync/marintek-tree.js'te saklanır (scripts/marintek-categories.mjs yeniler); site kategorileri buradan kurulur.
// - Ürünün yeri, ürün sayfasındaki yol (breadcrumb) ile bulunur: üst kategori → bizim grup (`tekne-<marintek adresi>`), ikinci seviye →
//   alt grup; daha derin seviyeler ikinci seviyeye katlanır. Adlar marintek'teki gibidir (bariz yazım hataları NAME_FIX ile düzeltilir).
// - Var olan kategorilere eşlemeler (MAP_TOP / MAP_SUB): Şişme Bot → sisme-bot; Minn Kota Motor ve Balıkçılık › Elektrikli Dıştan
//   Takma Motor → deniz-motoru; Vetus Motor (alt kategorisi olmayan motorlar) → deniz-motoru (Vetus Motor › Yedek Parça bölümde kalır).
// - Ağaçta olmayan üst kategori → `tekne-diger` ("Diğer Tekne Malzemeleri"); ağaçta olmayan ikinci seviye → alt grup 'diger'.
// Bu modül saftır (ağ ve veritabanı yok).
import { text } from './irhal.js';
import TREE from './marintek-tree.js';

export const MARINE_DEPT = 'Tekne ve Yat Malzemeleri';
export const MARINE_PREFIX = 'tekne-';
export const MARINE_OTHER = 'tekne-diger';
// Var olan gruplarımıza eşlenen marintek kategorileri.
export const MAP_TOP = { 'sisme-bot': 'sisme-bot', 'minn-kota-motor': 'deniz-motoru' };
export const MAP_SUB = { 'elektrikli-distan-takma-motor': 'deniz-motoru' };
// Üst kategorinin kendisindeki (alt kategorisi olmayan) ürünler eşlenir, alt kategorileri bölümde kalır.
export const MAP_TOP_ONLY = { 'vetus-motor': 'deniz-motoru' };

// Bariz yazım hataları (adın geri kalanı marintek'teki gibi).
const NAME_FIX = {
  'Temizlik/Bakim Kimyasalları': 'Temizlik/Bakım Kimyasalları',
  'Livar ve Livar pompası': 'Livar ve Livar Pompası',
  'NMEA 2000 Kablo ve konnektör': 'NMEA 2000 Kablo ve Konnektör',
  'Vhf Aksesuarları': 'VHF Aksesuarları',
  'Ses İzolasyon Mlz.': 'Ses İzolasyon Malzemesi',
  'Şarj Ekipmanı/Invertor': 'Şarj Ekipmanı/İnvertör',
  'Perçin, Vida Kapağı': 'Perçin ve Vida Kapağı',
  'Tahliye Borusu, Firar, Miçoz': 'Tahliye Borusu, Firar ve Miçoz',
};
// Marintek'in katalog dizini yazımı "Tank, Esnek" → doğal Türkçe "Esnek Tank" (yalnız bu sıfatlarla).
const SWAP_ADJ = /^([^,]+), (Esnek|Plastik|Portatif|Paslanmaz|Galvaniz|Metal|Sabit|Katlanır)$/;
/** Kategori adı: boşluklar sadeleşir, Türkçe bağlaç "Ve" küçük yazılır, bariz yazım hataları düzeltilir, "Tank, Esnek" → "Esnek Tank". */
export const fixName = (s) => {
  const t = text(s).replace(/ Ve /g, ' ve ');
  const f = NAME_FIX[t] || t;
  const m = SWAP_ADJ.exec(f);
  return m ? `${m[2]} ${m[1]}` : f;
};

const SLUG = /^[a-z0-9-]{1,60}$/;

/** "Tüm kategoriler" sayfası → [{ mt, name, subs: [{ mt, name, n }] }] (sayfadaki sırayla). Okunamazsa boş dizi. */
export function parseMarintekTree(html) {
  const out = [];
  for (const m of String(html || '').matchAll(/<section>\s*<h2>\s*<a href="\/tr\/kategori\/([a-z0-9-]+)\/">([\s\S]*?)<\/a>\s*<\/h2>\s*<ul>([\s\S]*?)<\/ul>\s*<\/section>/gi)) {
    const subs = [...m[3].matchAll(/<a href="\/tr\/kategori\/([a-z0-9-]+)\/">([\s\S]*?)<span>\s*(\d+)\s*<\/span>\s*<\/a>/gi)].map((s) => ({ mt: s[1], name: fixName(s[2]), n: Number(s[3]) }));
    out.push({ mt: m[1], name: fixName(m[2]), subs });
  }
  return out;
}

const slugOf = (s) =>
  String(s || '')
    .replace(/İ/g, 'i')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

/** Alt grup adresi: adından ("Balık Bulucu" → "balik-bulucu"); 'diger' ya da grupta tekrar olursa marintek adresi. */
function subSlug(mt, name, used) {
  let s = slugOf(name);
  if (!s || s === 'diger' || used.has(s)) s = mt;
  if (s === 'diger' || used.has(s)) s = `${mt}-2`;
  used.add(s);
  return s.slice(0, 60);
}

/**
 * Ağaçtan site kategorileri: { groups: [{ slug, mt, name, subs: [{ slug, mt, name }] }] }. Eşlenen üst kategoriler (MAP_TOP) bölüme
 * girmez; MAP_SUB alt kategorileri atlanır. Sonda her zaman `tekne-diger` bulunur. taken: sitedeki diğer grup adresleri (çakışmasın).
 */
export function buildMarineTree(tree, taken = new Set()) {
  const groups = [];
  const used = new Set(taken);
  for (const t of tree || []) {
    if (!SLUG.test(t.mt) || MAP_TOP[t.mt]) continue;
    let slug = `${MARINE_PREFIX}${t.mt}`.slice(0, 60);
    if (used.has(slug) || slug === MARINE_OTHER) slug = `${slug.slice(0, 57)}-mt`;
    used.add(slug);
    const subUsed = new Set();
    const subs = (t.subs || []).filter((s) => SLUG.test(s.mt) && !MAP_SUB[s.mt]).map((s) => ({ slug: subSlug(s.mt, fixName(s.name), subUsed), mt: s.mt, name: fixName(s.name) }));
    groups.push({ slug, mt: t.mt, name: fixName(t.name), subs });
  }
  groups.push({ slug: MARINE_OTHER, mt: null, name: 'Diğer Tekne Malzemeleri', subs: [] });
  return { groups };
}

// Kayıtlı ağaç (lib/sync/marintek-tree.js): { at, tree }.
export const MARINE = buildMarineTree(TREE.tree || []);
export const MARINE_GROUPS = MARINE.groups.map((g) => g.slug);
const MARINE_SET = new Set(MARINE_GROUPS);
export const isMarineGroup = (slug) => MARINE_SET.has(slug);
const byTop = new Map(MARINE.groups.filter((g) => g.mt).map((g) => [g.mt, g]));

/**
 * Ürünün yeri. crumbs: ürün sayfasındaki yol (marintek kategori adresleri, üstten alta; "Ana sayfa" ve ürün hariç).
 * Dönüş: { group, subgroup (null: başlık kurallarıyla bulunur), known: ağaçta mı, mapped: var olan gruba eşlendi mi }.
 */
export function placeMarintek(crumbs, marine = MARINE) {
  const [top, sub] = (crumbs || []).filter((c) => SLUG.test(String(c || '')));
  if (!top) return { group: MARINE_OTHER, subgroup: 'diger', known: false, mapped: false };
  if (MAP_TOP[top]) return { group: MAP_TOP[top], subgroup: null, known: true, mapped: true };
  if (sub && MAP_SUB[sub]) return { group: MAP_SUB[sub], subgroup: null, known: true, mapped: true };
  if (!sub && MAP_TOP_ONLY[top]) return { group: MAP_TOP_ONLY[top], subgroup: null, known: true, mapped: true };
  const g = marine === MARINE ? byTop.get(top) : marine.groups.find((x) => x.mt === top);
  if (!g) return { group: MARINE_OTHER, subgroup: 'diger', known: false, mapped: false };
  if (!sub) return { group: g.slug, subgroup: 'diger', known: true, mapped: false };
  const s = g.subs.find((x) => x.mt === sub);
  return { group: g.slug, subgroup: s ? s.slug : 'diger', known: !!s, mapped: false };
}

/**
 * Ad listesi: "A, B ve C"; adlardan biri virgül içeriyorsa "A; B; C". Son iki addan biri zaten "ve" içeriyorsa ("Stoper ve Kilit", "Vinç Kolu") okunuş bozulmasın diye son
 * bağlaç da virgül olur ("…, Stoper ve Kilit, Vinç Kolu").
 */
export function joinNames(names) {
  if (names.length < 2) return names.join('');
  // Adlardan biri virgül içeriyorsa ("Sigorta, Panel, Switch ve Aksesuarları") liste noktalı virgülle ayrılır.
  if (names.some((n) => n.includes(','))) return names.join('; ');
  const [a, b] = names.slice(-2);
  const sep = / ve /.test(a) || / ve /.test(b) ? ', ' : ' ve ';
  return `${names.slice(0, -1).join(', ')}${sep}${b}`;
}

/** Grup yazısı (kategori sayfası): alt kategorilerin adları + kargo cümlesi. Teknik bilgi uydurulmaz. */
export function marineGroupText(g) {
  const names = g.subs.map((s) => s.name);
  const first = g.slug === MARINE_OTHER
    ? 'Bu kategoride tekne ve yat malzemelerinden başka bir kategoriye girmeyen ürünler listelenir.'
    : names.length
      ? `${g.name} kategorisinde ${names.length > 1 ? `${joinNames(names)} alt kategorilerindeki` : `${names[0]} alt kategorisindeki`} ürünler listelenir. Aradığınız ürünü alt kategorilerden ya da ürün koduyla arayarak bulabilirsiniz.`
      : `${g.name} kategorisindeki tekne ve yat malzemeleri bu sayfada listelenir.`;
  return [first, 'Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir.'];
}
