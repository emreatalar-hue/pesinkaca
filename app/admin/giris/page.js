import { notFound, redirect } from 'next/navigation';
import LoginForm from '@/components/LoginForm.js';
import { adminState } from '@/lib/auth.js';

export const metadata = { title: 'Yönetim girişi', robots: { index: false, follow: false } };

export default async function AdminLoginPage() {
  const st = await adminState();
  if (st.state === 'blocked') notFound();
  if (st.state === 'ok') redirect('/admin');
  const step = st.state === 'verify' ? '2fa' : st.state === 'enroll' ? 'enroll' : 'login';
  return (
    <div className="pk-wrap pk-narrow">
      <h1>Yönetim girişi</h1>
      <LoginForm kind="admin" initialStep={step} />
    </div>
  );
}
