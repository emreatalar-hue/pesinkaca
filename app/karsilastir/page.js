import { CompareView } from '@/components/Compare.js';

export const metadata = { title: 'Ürün karşılaştırma', robots: { index: false, follow: true }, alternates: { canonical: '/karsilastir' } };

export default function ComparePage() {
  return (
    <div className="pk-wrap pk-cmp-page">
      <h1>Ürün karşılaştırma</h1>
      <CompareView />
    </div>
  );
}
