import { redirect } from 'next/navigation';
import LoginForm from '@/components/LoginForm.js';
import { currentCustomer } from '@/lib/auth.js';

export const metadata = { title: 'Giriş yap', robots: { index: false } };

export default async function LoginPage() {
  if (await currentCustomer()) redirect('/hesap');
  return (
    <div className="pk-wrap pk-narrow">
      <h1>Giriş yap</h1>
      <LoginForm kind="customer" />
      <p><a href="/sifremi-unuttum">Şifremi unuttum</a></p>
      <p>Hesabınız yok mu? <a href="/kayit">Hesap oluşturun</a></p>
      <p>Üye olmadan sipariş verdiyseniz: <a href="/siparis-takip">Sipariş takibi</a></p>
    </div>
  );
}
