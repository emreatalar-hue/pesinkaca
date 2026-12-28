// Feed görsel raporu (scripts/feed-gorsel-rapor.mjs): feed'deki ürünleri ana (ilk) görselinin boyutuna göre gruplar ve 500 × 500 px
// kuralının (lib/feed-image-rule.js) sonucunu sayar. Saf modül; veriyi betik okur.
import { productImageList, feedItem, baseUrl } from './merchant-feed.js';
import { feedImageRule, imageClass, localImageId } from './feed-image-rule.js';

export const GROUPS = ['ge500', 'b250_499', 'lt250', 'inmemis', 'olculmemis', 'dis', 'public'];

/** Boş rapor. */
export function emptyReport(rule = feedImageRule()) {
  return {
    kural: { min: rule.min, minLong: rule.minLong, maxUpscale: rule.maxUpscale, maxCanvas: rule.maxCanvas },
    urun: 0,
    // Ana (ilk) görsele göre: ge500 iki kenar ≥ min; b250_499 kenarı < min ama uzun kenarı ≥ minLong; lt250 uzun kenarı < minLong;
    // inmemis: yerel fotoğraf henüz inmemiş (gösterildikçe indir); olculmemis: inmiş ama boyutu kayıtlı değil; dis: dış adres;
    // public: public/ altındaki sabit dosya (/teklif-foto, /kbk ...).
    anaGorsel: Object.fromEntries(GROUPS.map((g) => [g, 0])),
    // Kuralın sonucu: olduğu gibi / ek görsel ana oldu / beslemeye özel sürüm / görsel nedeniyle feed dışı.
    sonuc: { oldugu_gibi: 0, ek_gorsel: 0, ozel_surum: 0, feed_disi: 0, baska_nedenle_disi: 0 },
    kaynak: {}, // kaynak → ana görsel grupları
  };
}

/** Ana görselin grubu. dims: Map(kimlik → { width, height }) (yalnız inmiş kayıtlar; boyut null olabilir). */
export function mainGroup(raw, dims, rule = feedImageRule()) {
  const id = localImageId(raw);
  if (!id) return String(raw).startsWith('/') && !String(raw).startsWith('//') ? 'public' : 'dis';
  if (!dims.has(id)) return 'inmemis';
  const c = imageClass(dims.get(id), rule);
  return c === 'ok' ? 'ge500' : c === 'small' ? 'b250_499' : c === 'tiny' ? 'lt250' : 'olculmemis';
}

/** Rapora bir parça ürün ekler. */
export function addToReport(rep, rows, dims, { base = baseUrl(), rule = feedImageRule() } = {}) {
  for (const r of rows) {
    const list = productImageList(r, base);
    if (!list.length) continue;
    rep.urun++;
    const g = mainGroup(list[0].raw, dims, rule);
    rep.anaGorsel[g]++;
    const src = String(r.source || '?');
    rep.kaynak[src] ||= Object.fromEntries(GROUPS.map((x) => [x, 0]));
    rep.kaynak[src][g]++;
    const stats = {};
    const it = feedItem(r, base, undefined, { dims, stats, rule });
    if (it) {
      if (stats.scaled) rep.sonuc.ozel_surum++;
      else if (stats.swapped) rep.sonuc.ek_gorsel++;
      else rep.sonuc.oldugu_gibi++;
    } else if (stats.imageExcluded) rep.sonuc.feed_disi++;
    else rep.sonuc.baska_nedenle_disi++;
  }
  return rep;
}

/** Ürün listesindeki yerel fotoğraf kimlikleri. */
export const imageIdsOf = (rows, base = baseUrl()) => rows.flatMap((r) => productImageList(r, base).map((x) => localImageId(x.raw)).filter(Boolean));
