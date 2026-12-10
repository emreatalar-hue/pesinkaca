'use client';
import { useEffect, useRef } from 'react';
// Fotoğraf yüklenemezse (kaynak adres bozuksa) kırık simge yerine sade bir yer tutucu gösterilir.
export const NO_PHOTO =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#ECEEE8"/><text x="200" y="158" font-family="sans-serif" font-size="20" fill="#8A8F85" text-anchor="middle">Fotoğraf hazırlanıyor</text></svg>');

export default function SafeImg({ src, alt = '', ...rest }) {
  const ref = useRef(null);
  // Sayfa etkileşime hazır olmadan yüklenemeyen fotoğraflar da yakalanır.
  useEffect(() => {
    const i = ref.current;
    if (i && i.complete && i.naturalWidth === 0 && i.src !== NO_PHOTO) i.src = NO_PHOTO;
  }, []);
  return (
    <img
      ref={ref}
      {...rest}
      src={src || NO_PHOTO}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={(e) => {
        if (e.currentTarget.src !== NO_PHOTO) e.currentTarget.src = NO_PHOTO;
      }}
    />
  );
}
