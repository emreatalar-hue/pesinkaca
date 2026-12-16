import { TrackForm } from '@/components/AccountRecovery.js';

export const metadata = {
  title: 'Sipariş takibi',
  description: 'Sipariş numaranız ve siparişte kullandığınız e-posta adresiyle siparişinizin durumunu görün.',
  robots: { index: false, follow: true },
};

export default function TrackPage() {
  return (
    <div className="pk-wrap pk-narrow">
      <h1>Sipariş takibi</h1>
      <p>Sipariş numaranızı (ör. PK-261216-01234) ve siparişte kullandığınız e-posta adresini yazın. Bilgiler eşleşirse sipariş sayfanız açılır; ödeme ve kargo durumunu oradan görebilirsiniz.</p>
      <TrackForm />
      <p className="pk-meta">Sipariş numaranız, sipariş onayı e-postasında ve havale açıklamasında yazar. Üyeyseniz siparişlerinizi <a href="/hesap">Hesabım</a> sayfasında da görebilirsiniz.</p>
    </div>
  );
}
