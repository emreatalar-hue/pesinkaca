// dekamarine.com ürünlerinin sitedeki yeri: marintek'in açtığı "Tekne ve Yat Malzemeleri" bölümü (lib/sync/marintek-cats.js; grup
// `tekne-<adres>`, alt gruplar marintek'teki adlarla). Yeni grup / alt grup açılmaz. Saf modül.
// - Yol: ürün sayfasındaki kategori yolu adları (Ticimax breadcrumb, kökten yaprağa; "Kategoriler" kökü hariç). Kural tablosu (RULES)
//   katlanmış (Türkçe harfsiz, küçük) yol metnine sırayla uygulanır; ilk tutan kural grup + alt grubu verir. Kategorisi açılmamış (yolu boş)
//   ürünlerde liste kaydındaki yaprak kategori adı denenir (LEAF_RULES).
// - Torqeedo motorları ve parçaları var olan "Deniz Motorları" grubuna (deniz-motoru; alt kategori başlıktan), Şişme Bot ürünleri marintek
//   gibi `sisme-bot` grubuna (römork ekipmanı `tekne-romork`), Kürek/Iskarmoz güverteye girer.
// - Kuralı tutmayan ürün üst kategorisinin grubuna 'diger' alt grubuyla, üst kategorisi de bilinmiyorsa `tekne-diger`'e girer ve günlükte
//   "eşlenmeyen kategori" sayılır (stats.deka.unmapped). Başlık kuralları deka ürünlerinin yerini değiştirmez (lib/sync/run.js).
import { MARINE, MARINE_OTHER } from './marintek-cats.js';
import { subgroupFor } from './subgroups.js';
import { text } from './ticimax.js';

const fold = (s) =>
  String(s || '')
    .replace(/İ/g, 'i')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9>]+/g, ' ')
    .replace(/\s*>\s*/g, ' > ')
    .trim();

/** Ürün sayfası yolu (lib/sync/ticimax.js parseDetail breadcrumb, kökten yaprağa) → adlar ("Kategoriler" / ana sayfa kökü atılır). */
export const dekaCrumbNames = (crumbs) => (crumbs || []).filter((c) => c && c.url !== 'anasayfa' && text(c.name) && fold(c.name) !== 'kategoriler').map((c) => text(c.name));

// [üst kategori (katlanmış yol başı), varsayılan grup, [[alt yol düzenli ifadesi, grup, alt grup], ...]]. Alt yol: üst kategoriden sonrası.
const T = (top, group, rules) => ({ top, group, rules: rules.map(([re, g, s]) => ({ re, g, s })) });
export const RULES = [
  T('demirleme baglama', 'tekne-demirleme-rihtim', [
    [/usturmaca/, 'tekne-guverte', 'usturmaca-ve-ekipmani'],
    [/^cipa/, null, 'cipa'],
    [/irgat ekipmani/, null, 'irgat-ekipmani'],
    [/^irgat/, null, 'irgat'],
    [/kurtagzi|koc boynuzu|baba|loca/, 'tekne-guverte', 'koc-boynuzu-ve-kurtagzi'],
    [/zincir/, null, 'zincir-ve-ekipmani'],
    [/bas makarasi/, null, 'bas-makarasi'],
    [/iskele halati/, null, 'iskele-halati-esnetici'],
    [/halat/, null, 'halat'],
    [/rihtim/, null, 'rihtim-ekipmani'],
    [/tonoz/, null, 'tonoz-samandirasi'],
    [/gonder|kakic/, 'tekne-guverte', 'kakic'],
  ]),
  T('elektrik elektronik', 'tekne-elektrik', [
    [/^victron energy > aku/, null, 'aku-aksesuarlari'],
    [/^victron energy > (dc dagitim|.*sigorta)/, null, 'sigorta-panel-switch-ve-aksesuarlari'],
    [/^victron energy > panel ve sistem izleme/, null, 'olcum-ekipmanlari'],
    [/^victron energy > kablo/, null, 'kablo'],
    [/^victron energy/, null, 'sarj-ekipmani-invertor'],
    [/^elektrik > aku/, null, 'aku-aksesuarlari'],
    [/^elektrik > (alternator|sarj)/, null, 'sarj-ekipmani-invertor'],
    [/^elektrik > dis aydinlatma/, null, 'dis-aydinlatma'],
    [/^elektrik > ic aydinlatma/, null, 'ic-aydinlatma'],
    [/^elektrik > kablo/, null, 'kablo'],
    [/^elektrik > korna/, null, 'korna'],
    [/^elektrik > sahil besleme/, null, 'sahil-besleme-ekipmani'],
    [/^elektrik > seyir feneri/, null, 'seyir-feneri'],
    [/^elektrik > sigorta|^elektrik > .*switch/, null, 'sigorta-panel-switch-ve-aksesuarlari'],
    [/^elektrik > cakmak/, null, 'cakmak-ve-aksesuarlari'],
    [/^elektronik > anten/, 'tekne-elektronik', 'anten'],
    [/^elektronik > radyo/, 'tekne-elektronik', 'radyo-muzik-calar'],
    [/^elektronik/, 'tekne-elektronik', 'diger'],
  ]),
  T('guverte', 'tekne-guverte', [
    [/paslanmaz malzeme > vardavela/, null, 'vardavela-parcasi'],
    [/tente/, null, 'tente-doseme-malzemesi'],
    [/paslanmaz malzeme|krom baglanti/, null, 'paslanmaz-malzeme'],
    [/^halat/, null, 'halat'],
    [/koltuk|masa|sandalye/, null, 'masa-ve-sandalye'],
    [/tahliye borusu|su giderleri/, null, 'tahliye-borusu-firar-ve-micoz'],
    [/plastik kapak/, null, 'plastik-kapak-dolap-yuva'],
    [/dolum agzi/, null, 'dolum-agzi'],
    [/amortisor/, null, 'lift-ve-amortisor'],
    [/merdiven/, null, 'merdiven'],
    [/tutamak/, null, 'kulp-ve-tutamak'],
    [/pasarella/, null, 'pasarella'],
    [/kupeste yumru/, null, 'vardavela-parcasi'],
    [/kakic/, null, 'kakic'],
    [/matafora/, null, 'matafora'],
    [/guverte aksesuar|direk sistem/, null, 'aksesuar'],
  ]),
  T('boya bakim', 'tekne-boya-bakim', [
    [/epoksi/, null, 'epoksi-fiber-tamir-kiti'],
    [/fleto/, 'tekne-guverte', 'fleto-bandi'],
    [/pasta|parlatici|cila/, null, 'pastalar-parlaticilar-ve-cilalar'],
    [/sizdirmazlik|yapistirici/, null, 'yapistiricilar-ve-sizdirmazlik-saglayicilar'],
    [/temizlik gerec/, null, 'temizlik-gerecleri'],
    [/temizlik kimyasal/, null, 'temizlik-bakim-kimyasallari'],
    [/koruma|onarim|tik bakim/, null, 'bakim-ve-onarim-urunleri'],
    [/yag|gres/, null, 'yag'],
    [/bant/, null, 'bantlar-ve-maskeleme-sistemleri'],
    [/boya uygulama/, null, 'firca-rulo'],
    [/zehirli boya|pervane ve su alti/, null, 'zehirli-boya'],
    [/vernik|tiner/, null, 'vernik'],
  ]),
  T('motor makine aksami', 'tekne-motor-aksami', [
    [/^pervane saft > .*(keceleri|halat kesici)/, null, 'saft-sistemi'],
    [/^pervane saft/, null, 'pervane'],
    [/^yakit sistemi > .*hortum/, 'tekne-yakit-sistemi', 'hortum'],
    [/^yakit sistemi > huni/, 'tekne-yakit-sistemi', 'huni'],
    [/^yakit sistemi > tank havalandirma/, 'tekne-yakit-sistemi', 'tank-havalandirma'],
    [/^yakit sistemi > tank/, 'tekne-yakit-sistemi', 'portatif-tanklar'],
    [/^yakit sistemi/, 'tekne-yakit-sistemi', 'diger'],
    [/^gosterge samandira/, null, 'gosterge'],
    [/^distan takma motor > (ayna plakasi|motor aski braketi)/, null, 'motor-braketi'],
    [/^distan takma motor > yeke/, null, 'motor-kol-uzatma-aparati'],
    [/^egzoz/, null, 'egzoz-sistemi'],
    [/^filtreli su girisi/, null, 'filtreli-su-girisi'],
    [/^yag sistem/, null, 'yag-bosaltma-pompasi'],
    [/^deniz suyu filtresi/, null, 'deniz-suyu-filtresi'],
  ]),
  T('havalandirma', 'tekne-havalandirma', [
    [/izgara|menfez|makine dairesi|hortum/, null, 'havalandirma'],
    [/hatch/, null, 'hatch'],
    [/perde/, 'tekne-kabin', 'tekstil'],
    [/lumboz|lomboz/, null, 'lomboz'],
    [/vantilator/, null, 'vantilator'],
    [/klima/, 'tekne-elektrik', 'klima'],
    [/blower/, null, 'blower'],
    [/ufo|solar/, null, 'solar-havalandirma'],
    [/manika|ruzgar tutucu/, null, 'manika'],
  ]),
  T('hirdavat', 'tekne-guverte', [
    [/kilit/, null, 'kilit'],
    [/mentese/, null, 'mentese'],
    [/kulp|tutamak/, null, 'kulp-ve-tutamak'],
    [/vida|civata/, null, 'vida-ve-civata'],
    [/stoper|citcit/, 'tekne-kabin', 'stoper'],
    [/kelepce/, null, 'paslanmaz-malzeme'],
    [/el aletleri/, 'tekne-hediyelik', 'el-aletleri'],
    [/askisi/, null, 'aksesuar'],
  ]),
  T('pis su tuvalet sintine', 'tekne-pis-su', [
    [/sintine pis su > (elektrikli|otomatik) sintine/, 'tekne-sintine', 'elektrikli-sintine-pompasi'],
    [/sintine pis su > manuel/, 'tekne-sintine', 'manuel-sintine-pompasi'],
    [/sintine pis su > sintine flatoru/, 'tekne-sintine', 'sintine-flatoru'],
    [/sintine pis su > sintine pompasi anahtari/, 'tekne-sintine', 'sintine-pompasi-anahtari'],
    [/sintine pis su > diyaframli/, null, 'pompa'],
    [/sintine pis su/, 'tekne-sintine', 'diger'],
    [/tuvalet/, null, 'tuvalet'],
    [/koku filtresi/, null, 'koku-filtresi'],
    [/pis su tanki/, null, 'plastik-tank'],
    [/dus bosaltma/, null, 'dus-bosaltma-sistemi'],
    [/gosterge samandira > samandira/, null, 'samandira'],
    [/gosterge/, null, 'gosterge'],
    [/macerator/, null, 'pompa'],
  ]),
  T('temiz su', 'tekne-tatli-su', [
    [/hidrofor|pompa/, null, 'hidrofor'],
    [/dus/, null, 'dus-ve-dus-yuvasi'],
    [/tank|bidon/, null, 'plastik-su-tanklari'],
    [/hortum/, null, 'hortum-ve-hortum-baglantilari'],
    [/boiler/, null, 'boiler'],
    [/su giris/, null, 'fitting-malzemeleri'],
    [/gosterge|samandira/, null, 'gosterge'],
  ]),
  T('kabin mutfak', 'tekne-kabin', [
    [/ocak mangal > aksesuar/, null, 'mangal-aksesuari'],
    [/ocak|mangal/, null, 'ocak'],
    [/kulluk/, null, 'kulluk'],
    [/servis/, null, 'servis-gerecleri'],
    [/isitici/, null, 'isitici'],
    [/buzdolabi/, null, 'buzdolabi'],
    [/eviye/, null, 'lavabo-eviye'],
    [/musluk|batarya/, 'tekne-tatli-su', 'musluk'],
    [/nem alici/, 'tekne-boya-bakim', 'nem-alici'],
    [/kucuk mutfak/, null, 'kucuk-mutfak-aleti'],
    [/firin/, null, 'firin'],
  ]),
  T('seyir', 'tekne-navigasyon', [
    [/bayrak|flama/, 'tekne-guverte', 'bayrak-ve-bayrak-diregi'],
    [/pusula/, null, 'pusula'],
    [/silecek/, 'tekne-elektrik', 'silecek'],
    [/uyari/, 'tekne-guvenlik', 'acil-durum-ekipmanlari'],
    [/durbun/, null, 'durbun'],
    [/navigasyon|gosterge/, null, 'navigasyon-ekipmani'],
  ]),
  T('guvenlik', 'tekne-guvenlik', [
    [/can simidi|kurtarma ipi/, null, 'can-simidi'],
    [/can yelegi/, null, 'can-yelegi'],
    [/can sali/, null, 'can-sali'],
    [/yangin/, null, 'yangin-sondurucu-ve-yuvasi'],
    [/ilk yardim/, null, 'ilk-yardim-kiti'],
    [/gaz alarmi/, null, 'gaz-alarmi'],
    [/harness|kemer|acil durum|goruntuleme/, null, 'acil-durum-ekipmanlari'],
  ]),
  T('su sporu dalis malz', 'tekne-su-sporu', [
    [/ringo|cekme ipi|\bip\b|\bipleri\b/, null, 'ringo'],
    [/wakeboard|kneeboard/, null, 'wakeboard'],
    [/paddleboard/, null, 'kurek-sorfu'],
    [/dalis/, null, 'yuzme-dalis-malzemesi'],
    [/banana/, null, 'banana'],
    [/su kayak/, null, 'su-kayagi'],
    [/kano/, null, 'tekne'],
  ]),
  T('dumen kumanda', 'tekne-dumen-kumanda', [
    [/dumen sistem/, null, 'direksiyon-sistemi'],
    [/kumanda|tel/, null, 'kumanda-teli'],
    [/havuz korugu/, null, 'havuz-korugu'],
  ]),
  T('hediyelik', 'tekne-hediyelik', [
    [/anahtarlik/, null, 'anahtarlik'],
    [/dekoratif|barometre|saat/, null, 'dekoratif-urunler'],
    [/su gecirmez/, null, 'su-gecirmez-canta'],
    [/caki|bicak/, null, 'el-aletleri'],
  ]),
  T('sisme bot', 'sisme-bot', [
    [/romork/, 'tekne-romork', 'romork-ekipmani'],
    [/kurek|iskarmoz/, 'tekne-guverte', 'kurek-iskarmoz'],
  ]),
  T('balikcilik', 'tekne-balikcilik', [
    [/kamis yuvasi/, null, 'kamis-yuvasi'],
    [/balik bulucu/, null, 'balik-bulucu'],
  ]),
  T('yelken', 'tekne-yelken', [
    [/halat yonlendirici/, null, 'makara'],
    [/kilit/, null, 'stoper-ve-kilit'],
  ]),
  T('giyim', 'tekne-giyim', [
    [/cizme/, null, 'cizme'],
    [/canta|kilif/, null, 'canta'],
  ]),
  // Torqeedo motorları ve parçaları: var olan Deniz Motorları grubu (alt kategori başlıktan; lib/sync/subgroups.js).
  T('torqeedo elektrikli motor', 'deniz-motoru', []),
];
// Kategorisi açılmamış (yolu boş) ürünlerin liste kaydındaki yaprak kategori adı (ör. Victron Orion "İzoleli" / "İzolesiz", "Multiplus").
export const LEAF_RULES = [[/^(izoleli|izolesiz|multiplus|quattro)$/, 'tekne-elektrik', 'sarj-ekipmani-invertor']];

const SUBS = new Map(MARINE.groups.map((g) => [g.slug, new Set(g.subs.map((s) => s.slug))]));
const valid = (g, s) => g === 'deniz-motoru' || g === 'sisme-bot' || (SUBS.has(g) && (s === 'diger' || SUBS.get(g).has(s)));

/** Var olmayan bir alt gruba düşen kural olmasın (testler denetler): [{ top, re, g, s }] geçersiz kurallar. */
export function invalidRules() {
  const bad = [];
  for (const t of RULES) {
    if (!valid(t.group, 'diger')) bad.push({ top: t.top, g: t.group, s: 'diger' });
    for (const r of t.rules) if (!valid(r.g || t.group, r.s)) bad.push({ top: t.top, re: String(r.re), g: r.g || t.group, s: r.s });
  }
  for (const [re, g, s] of LEAF_RULES) if (!valid(g, s)) bad.push({ re: String(re), g, s });
  return bad;
}

// Özel gruplar: Şişme Bot (alt grubu yok) ve Deniz Motorları (başlıktan; motor değilse batarya/aksesuar).
function special(group, title) {
  if (group === 'deniz-motoru') {
    const s = subgroupFor('deniz-motoru', title);
    return s === 'diger' ? 'batarya-aksesuar' : s;
  }
  return 'diger';
}

/**
 * Ürünün yeri. path: kategori yolu adları (kökten yaprağa, "Kategoriler" hariç); leaf: liste kaydındaki yaprak kategori adı (yol boşsa);
 * title: ürün adı. Dönüş: { group, subgroup, by } (by: 'kategori' | 'üst kategori' | 'varsayılan').
 */
export function placeDeka({ path = [], leaf = '', title = '' }) {
  const names = (path || []).map(fold).filter(Boolean);
  if (!names.length) {
    const l = fold(leaf);
    for (const [re, g, s] of LEAF_RULES) if (re.test(l)) return { group: g, subgroup: s, by: 'kategori' };
    return { group: MARINE_OTHER, subgroup: 'diger', by: 'varsayılan' };
  }
  const t = RULES.find((x) => x.top === names[0]);
  if (!t) return { group: MARINE_OTHER, subgroup: 'diger', by: 'varsayılan' };
  const rest = names.slice(1).join(' > ');
  for (const r of t.rules) {
    if (!rest || !r.re.test(rest)) continue;
    const g = r.g || t.group;
    return { group: g, subgroup: g === 'deniz-motoru' || g === 'sisme-bot' ? special(g, title) : r.s, by: 'kategori' };
  }
  return { group: t.group, subgroup: special(t.group, title), by: t.group === 'deniz-motoru' || t.group === 'sisme-bot' ? 'kategori' : 'üst kategori' };
}
