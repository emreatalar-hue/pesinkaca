// Fotoğraf boyutu (genişlik × yükseklik) dosya başlığından: PNG, JPEG, WebP (VP8 / VP8L / VP8X), GIF. Görüntü çözülmez; saf modül.
// Teklif ürünlerinin fotoğraf kalite kuralı bunu kullanır (lib/sync/run.js releaseTeklifPhotos).

/** buf: Buffer / Uint8Array. Dönüş: { width, height } ya da null (tanınmayan / bozuk başlık). */
export function imageSize(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || []);
  if (b.length < 24) return null;
  // PNG: imza + IHDR (genişlik 16, yükseklik 20; büyük uçlu)
  if (b.readUInt32BE(0) === 0x89504e47 && b.toString('ascii', 12, 16) === 'IHDR') return ok(b.readUInt32BE(16), b.readUInt32BE(20));
  // GIF: GIF87a / GIF89a (küçük uçlu)
  if (b.toString('ascii', 0, 3) === 'GIF') return ok(b.readUInt16LE(6), b.readUInt16LE(8));
  // WebP
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8 ' && b.length >= 30) return ok(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
    if (kind === 'VP8L' && b.length >= 25) {
      const v = b.readUInt32LE(21);
      return ok((v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1);
    }
    if (kind === 'VP8X' && b.length >= 30) return ok(1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3));
    return null;
  }
  // JPEG: SOFn işaretçisi (C4 / C8 / CC hariç)
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return ok(b.readUInt16BE(i + 7), b.readUInt16BE(i + 5));
      i += 2 + len;
    }
  }
  return null;
}
const ok = (width, height) => (width > 0 && height > 0 ? { width, height } : null);

/** Teklif fotoğrafı kalite kuralı (Emre'nin kararı, 2026-12-23: "kaliteli ise al"): en az 600 × 400 px ve en az 15 KB. */
export const MIN_WIDTH = 600;
export const MIN_HEIGHT = 400;
export const MIN_BYTES = 15 * 1024;
export const goodPhoto = ({ width, height, size } = {}) => Number(width) >= MIN_WIDTH && Number(height) >= MIN_HEIGHT && Number(size) >= MIN_BYTES;
