import { redirect } from 'next/navigation';
import { currentCustomer } from '@/lib/auth.js';
import { LogoutButton, TwoFactorSettings } from '@/components/AccountForms.js';

export const metadata = { title: 'Hesabım', robots: { index: false } };

export default async function AccountPage() {
  const me = await currentCustomer();
  if (!me) redirect('/giris');
  return (
    <div className="pk-wrap pk-narrow">
      <h1>Hesabım</h1>
      <p>{me.name} · {me.email} · <LogoutButton /></p>
      <h2>Hesap güvenliği</h2>
      <TwoFactorSettings enabled={me.totpEnabled} />
    </div>
  );
}
