'use client';
import { useEffect, useRef } from 'react';
import { responsive } from '@/lib/img-src.js';
// Fotoğraf yüklenemezse (kaynak adres bozuksa) kırık simge yerine sade bir yer tutucu gösterilir.
export const NO_PHOTO =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#ECEEE8"/><text x="200" y="158" font-family="sans-serif" font-size="20" fill="#8A8F85" text-anchor="middle">Fotoğraf hazırlanıyor</text></svg>');

// Hata zinciri: küçültülmüş varyant yüklenemezse asıl adres denenir, o da olmazsa yer tutucu gösterilir.
function recover(img, original) {
  if (img.dataset.pkOrig !== undefined && original && img.getAttribute('src') !== original) {
    delete img.dataset.pkOrig;
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    img.src = original;
    return;
  }
  if (img.src !== NO_PHOTO) {
    img.removeAttribute('srcset');
    img.src = NO_PHOTO;
  }
}

/**
 * widths verilirse (ör. [240, 400]) yerel / izinli tedarikçi fotoğrafları için WebP varyantlarından srcset üretilir;
 * sizes ile birlikte kullanılır. Varyantı olmayan adres olduğu gibi gösterilir.
 */
export default function SafeImg({ src, alt = '', widths, sizes, ...rest }) {
  const ref = useRef(null);
  const r = widths && src ? responsive(src, widths) : { src, srcSet: undefined };
  const variant = Boolean(r.srcSet);
  // Sayfa etkileşime hazır olmadan yüklenemeyen fotoğraflar da yakalanır.
  useEffect(() => {
    const i = ref.current;
    if (i && i.complete && i.naturalWidth === 0 && i.src !== NO_PHOTO) recover(i, src);
  }, [src]);
  return (
    <img
      ref={ref}
      {...rest}
      sizes={variant ? sizes : undefined}
      srcSet={r.srcSet}
      src={r.src || NO_PHOTO}
      alt={alt}
      data-pk-orig={variant ? '' : undefined}
      referrerPolicy="no-referrer"
      onError={(e) => recover(e.currentTarget, src)}
    />
  );
}
