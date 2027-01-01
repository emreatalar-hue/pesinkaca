// Hesaplama araçlarının sayı okuma ve yazma yardımcıları (saf modül; tarayıcıda ve sunucuda çalışır).

/**
 * Kullanıcının yazdığı sayıyı okur: "2,5", "2.5", "1.500", "1.500,75", " 12 ". Okunamazsa NaN.
 * Binlik ayırıcı yalnız "1.500" / "12.000,5" biçiminde (üçlü gruplar) nokta olarak kabul edilir.
 */
export function sayi(t) {
  let s = String(t ?? '').trim().replace(/\s/g, '');
  if (!s) return NaN;
  if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  return /^\d*\.?\d+$|^\d+\.$/.test(s) ? parseFloat(s) : NaN;
}

/** Türkçe sayı yazımı: tr(1234.5, 1) → "1.234,5"; ondalık en çok d basamak, gereksiz sıfır yok. */
export const tr = (n, d = 0) => Number(n).toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: d });

/** Tutar: en yakın TL'ye yuvarlanır ("12.300 TL"; sayı ile TL arasında bölünmeyen boşluk). */
export const tl = (n) => `${tr(Math.round(n))}\u00a0TL`;

/**
 * Bir form alanını denetler. f: { min, max, int }. Dönüş: { v, err } (err: gösterilecek kısa uyarı ya da '').
 * Boş bırakılabilen alanlarda (optional) boş değer { v: null, err: '' } döner.
 */
export function check(raw, f) {
  if (f.optional && String(raw ?? '').trim() === '') return { v: null, err: '' };
  const v = sayi(raw);
  const bad = !(v >= f.min && v <= f.max) || (f.int && v % 1 !== 0);
  return bad ? { v: NaN, err: `${tr(f.min, 2)} ile ${tr(f.max, 2)} arasında ${f.int ? 'tam ' : 'bir '}sayı yazın.` } : { v, err: '' };
}

/** Yukarı yuvarlama (kayan nokta hatasına dayanıklı): 8.0000000001 → 8 değil 9 olmasın. */
export const yukari = (x) => Math.ceil(x - 1e-9);
/** Aşağı yuvarlama (kayan nokta hatasına dayanıklı): 399.99999999 → 400. */
export const asagi = (x) => Math.floor(x + 1e-9);
