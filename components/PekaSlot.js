'use client';
import { lazy, Suspense } from 'react';

// PEKA düğmesinin yükleyicisi: düğme kodu (components/PekaLauncher.js) ayrı pakettir ve yalnız asistan açıkken (PEKA=1) bu bileşen
// çizildiğinde iner. Kapalıyken (varsayılan) sayfaya yalnız bu birkaç satırlık yükleyici gelir; PEKA kodu inmez. (React.lazy:
// next/dynamic'in çalışma zamanı kodu düzen paketine eklenmesin.)
const PekaLauncher = lazy(() => import('./PekaLauncher.js'));

export default function PekaSlot({ cfg }) {
  return (
    <Suspense fallback={null}>
      <PekaLauncher cfg={cfg} />
    </Suspense>
  );
}
