import { redirect } from 'next/navigation';
import { RegisterForm } from '@/components/AccountForms.js';
import { currentCustomer } from '@/lib/auth.js';

export const metadata = { title: 'Hesap oluştur', robots: { index: false } };

export default async function RegisterPage() {
  if (await currentCustomer()) redirect('/hesap');
  return (
    <div className="pk-wrap pk-narrow">
      <h1>Hesap oluştur</h1>
      <RegisterForm />
      <p>Hesabınız var mı? <a href="/giris">Giriş yapın</a></p>
    </div>
  );
}
