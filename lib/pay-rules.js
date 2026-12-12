// Havale/EFT ödeme sayfası kuralları (veritabanına ve dış pakete dokunmaz; test/pay.test.mjs doğrular):
// dekont dosyası türü denetimi, IBAN gruplama, banka logo adı (slug), FAST notu ve QR modüllerinden SVG yolu.

/** Dekont: en çok 5 MB; yalnız JPEG, PNG, WebP ve PDF (tür, istemcinin bildirdiğine değil dosyanın ilk baytlarına bakılarak belirlenir). */
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;
/** Bir siparişe yüklenebilecek en çok dekont sayısı (yanlış dosya yüklenirse yenisi eklenebilsin). */
export const RECEIPT_MAX_PER_ORDER = 5;
export const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
export const RECEIPT_ACCEPT = '.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf';

/** Dosyanın ilk baytlarına (magic bytes) göre { type, ext } ya da null. SVG/HTML gibi betik taşıyabilen türler kabul edilmez. */
export function sniffReceipt(buf) {
  if (!buf || buf.length < 12) return null;
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { type: 'image/png', ext: 'png' };
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { type: 'image/webp', ext: 'webp' };
  if (b.toString('latin1', 0, 5) === '%PDF-') return { type: 'application/pdf', ext: 'pdf' };
  return null;
}

export const extForType = (t) => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' })[t] || 'bin';

/** "TR12 0006 ..." biçimi: boşluklar atılır, büyük harfe çevrilir, 4'erli gruplanır. */
export const groupIban = (iban) => String(iban || '').replace(/\s+/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim();
export const compactIban = (iban) => String(iban || '').replace(/\s+/g, '').toUpperCase();

const TR_MAP = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
const norm = (s) =>
  String(s || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşüâîû]/g, (c) => TR_MAP[c])
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');

// Banka adından logo dosya adı. Sıra önemlidir (katılım bankaları ana bankadan önce denetlenir).
const BANK_SLUGS = [
  [/ziraat\s*katilim/, 'ziraat-katilim'],
  [/vakif\s*katilim/, 'vakif-katilim'],
  [/emlak\s*katilim/, 'emlak-katilim'],
  [/ziraat/, 'ziraat'],
  [/vakif/, 'vakifbank'],
  [/halk\s*bank/, 'halkbank'],
  [/(^|\s)(turkiye\s*)?is\s*bank|isbank/, 'isbank'],
  [/garanti/, 'garanti'],
  [/akbank/, 'akbank'],
  [/yapi\s*(ve\s*)?kredi/, 'yapikredi'],
  [/qnb|finansbank/, 'qnb'],
  [/deniz\s*bank/, 'denizbank'],
  [/(^|\s)teb(\s|$)|ekonomi\s*bank/, 'teb'],
  [/kuveyt/, 'kuveytturk'],
  [/enpara/, 'enpara'],
  [/(^|\s)ing(\s|$)/, 'ing'],
  [/albaraka/, 'albaraka'],
  [/turkiye\s*finans/, 'turkiyefinans'],
  [/seker\s*bank/, 'sekerbank'],
  [/fiba\s*bank/, 'fibabanka'],
  [/odea/, 'odeabank'],
  [/hsbc/, 'hsbc'],
  [/anadolu\s*bank/, 'anadolubank'],
  [/alternatif/, 'alternatifbank'],
];

/** "Türkiye İş Bankası" → "isbank". Tanınmayan adlar için ad sadeleştirilir ("Örnek Bank A.Ş." → "ornek-bank-a-s"). */
export function bankSlug(name) {
  const n = norm(name).replace(/[^a-z0-9]+/g, ' ').trim();
  for (const [re, slug] of BANK_SLUGS) if (re.test(n)) return slug;
  return n.replace(/\s+/g, '-').slice(0, 40) || 'banka';
}

/**
 * FAST tutar limiti (TL). Merkez Bankası limiti zaman zaman değiştirdiği için kodda sabit tutulmaz: FAST_LIMIT_TL
 * ortam değişkeninden okunur. Tanımlı değilse null döner ve metin rakamsız yazılır.
 */
export function fastLimit(raw = process.env.FAST_LIMIT_TL) {
  const n = Number(String(raw ?? '').replace(/[.\s]/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Tutar FAST limitinin üzerinde mi? Limit bilinmiyorsa null (bilinmiyor). */
export const overFastLimit = (total, limit) => (limit ? Number(total) > limit : null);

/**
 * QR modül matrisinden ({ size, data: dizi/Uint8Array, 1 = koyu }) tek bir SVG yolu üretir.
 * Her koyu modül 1x1 kare; kenarda `margin` modül boşluk bırakılır. Dönüş: { size (boşluk dahil), d }.
 */
export function qrPath({ size, data }, margin = 2) {
  const parts = [];
  for (let y = 0; y < size; y++) {
    let x = 0;
    while (x < size) {
      if (!data[y * size + x]) {
        x++;
        continue;
      }
      let w = 1;
      while (x + w < size && data[y * size + x + w]) w++; // yan yana koyu modüller tek dikdörtgen: yol kısalır
      parts.push(`M${x + margin} ${y + margin}h${w}v1h-${w}z`);
      x += w;
    }
  }
  return { size: size + margin * 2, d: parts.join('') };
}

/** Yönetici için indirilen dekontun dosya adı (müşterinin dosya adı kullanılmaz). */
export const receiptFileName = (orderNo, n, type) => `dekont-${String(orderNo).replace(/[^A-Z0-9-]/gi, '')}-${Number(n) || 1}.${extForType(type)}`;

/** Bayt cinsinden boyutu "1,2 MB" / "350 KB" biçiminde yazar. */
export function sizeText(bytes) {
  const b = Number(bytes) || 0;
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
}
