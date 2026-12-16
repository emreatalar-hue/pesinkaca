import { redirect } from 'next/navigation';
import { ForgotForm } from '@/components/AccountRecovery.js';
import { currentCustomer } from '@/lib/auth.js';
import { resetMailReady, RESET_UNAVAILABLE_TEXT } from '@/lib/password-reset.js';

export const metadata = { title: 'Şifremi unuttum', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function ForgotPage() {
  if (await currentCustomer()) redirect('/hesap');
  const ready = resetMailReady();
  return (
    <div className="pk-wrap pk-narrow">
      <h1>Şifremi unuttum</h1>
      {ready ? (
        <>
          <p>Hesabınızın e-posta adresini yazın. Kayıtlıysa parolanızı yenilemeniz için 30 dakika geçerli bir bağlantı göndeririz.</p>
          <ForgotForm />
        </>
      ) : (
        <p className="pk-error" role="alert">{RESET_UNAVAILABLE_TEXT} <a href="/iletisim">İletişim</a></p>
      )}
      <p><a href="/giris">Giriş sayfasına dön</a></p>
    </div>
  );
}
