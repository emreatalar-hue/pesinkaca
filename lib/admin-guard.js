// Yönetim sayfalarının ortak koruması: izin listesi dışındaki adres 404, tam oturum yoksa giriş sayfası.
import { notFound, redirect } from 'next/navigation';
import { adminState } from './auth.js';

export async function requireAdminPage() {
  const st = await adminState();
  if (st.state === 'blocked') notFound();
  if (st.state !== 'ok') redirect('/admin/giris');
  return st;
}

export const ADMIN_META = { robots: { index: false, follow: false } };

/** Tarih/saat (İstanbul). */
export const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }) : '-');
