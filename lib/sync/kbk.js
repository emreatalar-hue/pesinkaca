// KBK Makine (Bornova / İzmir) otomotiv yedek parçaları: Ford Transit / Connect / Ranger / Focus / Fiesta / Escort ve
// Renault / Dacia parçaları. Kaynak, tedarikçinin resimli PDF fiyat listesinden üretilen data/kbk-products.json dosyasıdır
// (scripts/kbk-import.py; fotoğraflar public/kbk/<kod>.webp). Eşitlemede 'kbk' kaynağı olarak işlenir: JSON'dan çıkan ürün
// satıştan kalkar (silinmez), fiyat değişikliği JSON güncellenip dağıtılınca yazılır.
// Emre'nin kuralları (2026-12-14):
//   - Fiyat = PDF fiyatı × 1,5 × 1,2 (KDV), 2 haneye yuvarlanır.
//   - Açıklamasında "civata" (cıvata, civatası, cıvatası...) geçen satırlar eklenmez; istisna KOD.1020 (Silindir Kapak Cıvata
//     Yatak Keçesi: keçedir, eklenir; BOLT_EXCEPTIONS).
//   - Fiyatı 0 olan ya da fiyatı yazmayan satırlar eklenmez. "SİPARİŞ AL" damgalı ama fiyatı olan satırlar eklenir
//     (KOD.7004, BK3Q 8K520 B2B).
//   - "enjektör" ya da "külbütör" geçen ürünler 4'lü paket olarak satılır: fiyat × 4, adın sonuna " (4'lü Paket)".
//     Açıklama zaten birden çok adet diyorsa ("(DÖRT ADET)") yeniden çarpılmaz.
//   - İstisna: "Enjektör Bakır Pul" ve "Enjektör Fiberi" ürünleri 100'lü paket: fiyat × 100, " (100'lü Paket)".
//   - Ürün adı "KBK " ile başlar; kategori: kendi ana kategorisi Otomotiv Yedek Parça (otomotiv-yedek-parca; menüde "Yedek Parça ve
//     Hırdavat" başlığı altında, Emre'nin kararı 2026-12-14). Alt kategori araca göre (ford-transit, ford-connect, ford-ranger,
//     ford-focus-fiesta, renault-dacia; lib/sync/subgroups.js). Eski adres /kategori/yedek-parca/otomotiv yeni kategoriye yönlenir.
import { readFile } from 'node:fs/promises';

export const KBK_BRAND = 'KBK Makine';
export const KBK_GROUP = 'otomotiv-yedek-parca';
export const KBK_FACTOR = 1.5;
export const KBK_KDV = 1.2;
export const PACK = 4;
export const BIG_PACK = 100;

const fold = (s) =>
  String(s || '')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

// Adında "cıvata" geçse de cıvata olmayan ürünler (Emre'nin kararı, 2026-12-14): KOD.1020 bir keçedir.
export const BOLT_EXCEPTIONS = new Set(['KBK-1020']);
/** Açıklamada civata / cıvata (her yazımıyla) geçiyor mu (istisnalar hariç). */
export const isBolt = (desc, sku = '') => !BOLT_EXCEPTIONS.has(String(sku).toUpperCase()) && /civata/.test(fold(desc));
/** Enjektör / külbütör ürünü (4'lü paket kuralı). */
export const isPackPart = (desc) => /enjektor|kulbutor/.test(fold(desc));
/** Ucuz enjektör sarf parçaları (bakır pul, fiber): 100'lü paket. */
export const isBigPack = (desc) => /enjektor (bakir pul|fiberi?)\b/.test(fold(desc));
/** Paket adedi: 100 (bakır pul / fiber), 4 (diğer enjektör / külbütör), 1 (diğerleri ve zaten çoklu yazanlar). */
export function packSize(desc) {
  if (!isPackPart(desc) || alreadyMulti(desc)) return 1;
  return isBigPack(desc) ? BIG_PACK : PACK;
}
/** Açıklama zaten birden çok adet diyor ("(DÖRT ADET)", "4 ADET", "4'LÜ"). */
export const alreadyMulti = (desc) => /\b(dort|4) ?adet\b|\b4 ?'? ?lu\b/.test(fold(desc));

/** Kuruş hassasiyetinde çarpım (kayan nokta hatası olmadan). */
const cents = (x) => Math.round(x * 100);
/** PDF fiyatından satış fiyatı: × 1,5 × 1,2 (2 haneye yuvarlanır), paketli üründe ayrıca × paket adedi (true = 4). */
export function kbkPrice(pdfPrice, pack = 1) {
  const n = pack === true ? PACK : Number(pack) > 1 ? Number(pack) : 1;
  const unit = cents(Number(pdfPrice) * KBK_FACTOR * KBK_KDV) / 100;
  return n > 1 ? cents(unit * n) / 100 : unit;
}

// Elle düzeltilen başlıklar (PDF'te araç adı eksik / tamamı büyük harf).
const NAME_FIX = {
  'KBK-OEM-1C1Q6K677AE': 'Ford Transit V184 Turbo Yağlama Boru',
};

/** PDF açıklamasını temizler: boşluklar, tırnaklar ve yalnız açık yazım hataları. */
export function cleanDesc(desc, sku) {
  let s = NAME_FIX[sku] || String(desc || '');
  s = s
    .replace(/''\s*([^']+?)\s*''/g, '"$1"')
    .replace(/TDC[İI](?![\wÇĞİÖŞÜçğıöşü])/g, 'TDCi')
    .replace(/\bDC[İI](?![\wÇĞİÖŞÜçğıöşü])/g, 'dCi')
    .replace(/\bDiferensiyel\b/g, 'Diferansiyel')
    .replace(/\bMotocraft\b/g, 'Motorcraft')
    .replace(/\b(\d{3}) ?ps\b/gi, '$1PS')
    .replace(/\bC ?- ?Max\b/g, 'C-Max')
    .replace(/\bSiera\b/g, 'Sierra')
    .replace(/\bTanus\b/g, 'Taunus')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

// Uyumlu araç: açıklamanın başındaki marka, model ve kasa kodu (ör. "Ford Transit V347", "Renault / Dacia").
const VEHICLE = /^((?:Ford|Renault)(?: \/ Dacia)?(?: (?:Transit|Connect|Ranger|Focus|Fiesta|Escort|Mondeo|C-Max|Courier|Sierra|Taunus|Master))*(?: \/ (?:Transit|Connect|Ranger|Focus|Fiesta|Escort|Mondeo|C-Max|Courier|Dacia))*(?: (?:V\d{3}|T\d{2}(?: - (?:T)?\d{2})?|MK\d|III|II)(?: \/ (?:V\d{3}|T\d{2}))*)?(?: \d{3}(?: ?PS)\b)?)/;
export function vehicleOf(desc) {
  return (VEHICLE.exec(desc)?.[1] || '').trim() || null;
}

/** Satır neden alınmıyor; alınıyorsa null. */
export function skipReason(r) {
  if (isBolt(r.desc, r.sku)) return 'civata';
  if (r.pdfPrice === null || r.pdfPrice === undefined || !Number.isFinite(Number(r.pdfPrice))) return 'fiyat-yok';
  if (!(Number(r.pdfPrice) > 0)) return 'fiyat-0';
  return null;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Ham PDF satırından eşitleme ürünü (lib/sync/run.js upsert biçimi). Alınmayacak satırda null. */
export function toKbkItem(r) {
  if (skipReason(r)) return null;
  const desc = cleanDesc(r.desc, r.sku);
  const n = packSize(desc);
  const pack = n > 1;
  const multi = isPackPart(desc) && alreadyMulti(desc);
  const name = `KBK ${desc}${pack ? ` (${n}'lü Paket)` : ''}${r.oem ? ` - OEM No ${r.oem}` : ''}`;
  const vehicle = vehicleOf(desc);
  const renault = /^Renault/.test(desc);
  const oemKey = renault ? 'Renault OEM kodu' : 'Ford OEM kodu';
  const attrs = { Marka: [KBK_BRAND], 'KBK kodu': [r.kod ? `KOD.${r.kod}` : '-'] };
  if (r.oem) attrs[oemKey] = [r.oem];
  if (r.finish) attrs['Ford Finish kodu'] = [r.finish];
  if (vehicle) attrs['Uyumlu araç'] = [vehicle];
  attrs['Parça tipi'] = ['Muadil (1. kalite)'];
  if (pack) attrs['Paket içeriği'] = [`${n} adet`];
  else if (multi) attrs['Paket içeriği'] = ['4 adet'];
  const codes = [
    r.kod ? `<li>KBK kodu: KOD.${esc(r.kod)}</li>` : '',
    r.oem ? `<li>${oemKey}: ${esc(r.oem)}</li>` : '',
    r.finish ? `<li>Ford Finish kodu: ${esc(r.finish)}</li>` : '',
    vehicle ? `<li>Uyumlu araç: ${esc(vehicle)}</li>` : '',
  ].join('');
  const packText = pack
    ? `<p>Bu parça ${n} adetlik paket hâlinde gönderilir; gösterilen fiyat ${n} adedin toplam fiyatıdır.</p>`
    : multi
      ? '<p>Pakette 4 adet bulunur; gösterilen fiyat paketin fiyatıdır.</p>'
      : '';
  const html =
    `<p>${esc(desc)}, KBK Makine tarafından tedarik edilen 1. kalite muadil (orijinal üretici parçası olmayan) bir otomotiv yedek parçasıdır.${r.oem ? ' OEM numarası, parçanın hangi orijinal parçanın yerine kullanıldığını gösterir.' : ''}${vehicle ? ` ${esc(vehicle)} araçlarda kullanılır.` : ''}</p>` +
    packText +
    `<h2>Parça kodları</h2><ul>${codes}</ul>` +
    `<p>Siparişten önce ${r.finish ? 'OEM ya da Finish kodunu' : r.oem ? 'OEM kodunu' : 'parça kodunu'} aracınızdaki parçanın ya da servis kaydınızın koduyla karşılaştırın. Emin olamadığınız durumda kodu bize iletin, uyumu birlikte kontrol edelim.</p>`;
  const short = `<p>${esc(desc)}${pack ? ` (${n}'lü paket)` : ''}. 1. kalite muadil parça${r.oem ? `; OEM No: ${esc(r.oem)}` : ''}. KBK Makine.</p>`;
  const images = r.image ? [r.image] : [];
  return {
    source: 'kbk',
    sku: r.sku,
    name,
    desc: html,
    short,
    price: kbkPrice(r.pdfPrice, n),
    listPrice: null,
    label: 'havale fiyatı',
    inStock: true,
    images,
    thumb: images[0] || null,
    attrs,
    brand: KBK_BRAND,
    subcategories: ['Otomotiv yedek parça'],
    group: KBK_GROUP,
    url: null,
  };
}

/** data/kbk-products.json satırları (ham). */
export async function loadKbkRows(file = new URL('../../data/kbk-products.json', import.meta.url)) {
  const data = JSON.parse(await readFile(file, 'utf8'));
  const rows = Array.isArray(data?.rows) ? data.rows : [];
  const seen = new Set();
  for (const r of rows) {
    const k = String(r.sku || '').toUpperCase();
    if (!/^KBK-[A-Z0-9-]+$/.test(k) || seen.has(k)) throw new Error(`kbk-products.json: geçersiz ya da tekrarlanan ürün kodu (${r.sku})`);
    seen.add(k);
  }
  return rows;
}

/** Eşitlemeye girecek KBK ürünleri. */
export async function fetchKbk(file) {
  const rows = await loadKbkRows(file);
  const items = rows.map(toKbkItem).filter(Boolean);
  if (!items.length) throw new Error('kbk-products.json boş; ürünlere dokunulmadı');
  return items;
}
