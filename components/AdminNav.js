import { LogoutButton } from '@/components/AccountForms.js';

export const ADMIN_SECTIONS = [
  ['ozet', '/admin', 'Özet'],
  ['genel', '/admin/genel-bakis', 'Genel bakış'],
  ['siparisler', '/admin/siparisler', 'Siparişler'],
  ['urunler', '/admin/urunler', 'Ürünler'],
  ['musteriler', '/admin/musteriler', 'Müşteriler'],
  ['teklifler', '/admin/teklifler', 'Teklif talepleri'],
  ['etkilesim', '/admin/etkilesim', 'Soru, yorum, kupon'],
  ['peka', '/admin/peka', 'PEKA asistan'],
  ['esitleme', '/admin/esitleme', 'Eşitleme'],
  ['tarayicilar', '/admin/tarayicilar', 'Tarayıcılar'],
  ['eposta', '/admin/eposta', 'E-posta'],
  ['guvenlik', '/admin/guvenlik', 'Güvenlik'],
];

/** Yönetim sayfalarının üst menüsü (sunucu bileşeni). */
export default function AdminNav({ active, admin }) {
  return (
    <header className="pk-admin-head">
      <p className="pk-meta">Yönetim paneli · {admin.username} · <LogoutButton kind="admin" /></p>
      <nav className="pk-chips pk-admin-nav" aria-label="Yönetim bölümleri">
        {ADMIN_SECTIONS.map(([key, href, label]) => (
          <a key={key} href={href} className={`pk-chip ${active === key ? 'is-on' : ''}`} aria-current={active === key ? 'page' : undefined}>{label}</a>
        ))}
      </nav>
    </header>
  );
}
