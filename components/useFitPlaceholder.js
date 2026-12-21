'use client';
import { useEffect, useState } from 'react';
import { pickFit } from '@/lib/fit-text.js';

/**
 * Yer tutucu kutuya sığacak biçimde seçilir (uzundan kısaya liste; lib/fit-text.js). Sunucuda ve ilk çizimde listenin ilki; kutu
 * boyutu değişince (dar ekran, sepet/favori sayacı) yeniden ölçülür.
 */
export default function useFitPlaceholder(ref, list) {
  const [ph, setPh] = useState(list[0]);
  const key = list.join('|');
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const cv = document.createElement('canvas').getContext('2d');
    if (!cv) return undefined;
    const fit = () => {
      const cs = getComputedStyle(el);
      cv.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const avail = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      if (avail > 0) setPh(pickFit(avail, (t) => cv.measureText(t).width, list));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    document.fonts?.ready?.then(fit).catch(() => {});
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return ph;
}
