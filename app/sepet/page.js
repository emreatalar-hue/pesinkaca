import { carrierLogos } from '@/lib/carrier-logos.js';
import { CartView } from '@/components/Cart.js';

export const metadata = { title: 'Sepetim', robots: { index: false } };

export default async function CartPage({ searchParams }) {
  const { guncellendi } = await searchParams;
  return (
    <div className="pk-wrap pk-mid">
      <h1>Sepetim</h1>
      <CartView updated={guncellendi === '1'} logos={carrierLogos()} />
    </div>
  );
}
