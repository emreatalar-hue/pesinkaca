import { ResetForm } from '@/components/AccountRecovery.js';
import { resetTokenUsable, RESET_BAD_LINK_TEXT } from '@/lib/password-reset.js';

// Belirteç adres satırında olduğundan sayfa başka sitelere yönlendiren (Referer) bilgi göndermez ve dizinlenmez.
export const metadata = { title: 'Parola yenile', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

export default async function ResetPage({ searchParams }) {
  const { t } = await searchParams;
  const token = typeof t === 'string' ? t : '';
  const usable = await resetTokenUsable(token).catch(() => false);
  return (
    <div className="pk-wrap pk-narrow">
      <h1>Parola yenile</h1>
      {usable ? (
        <ResetForm token={token} />
      ) : (
        <p className="pk-error" role="alert">{RESET_BAD_LINK_TEXT} <a href="/sifremi-unuttum">Yeni bağlantı iste</a></p>
      )}
    </div>
  );
}
