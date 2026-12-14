import './globals.css';
import { lastSyncTime, menuGroups } from '@/lib/catalog.js';
import { currentCustomer } from '@/lib/auth.js';
import { CartLink } from '@/components/Cart.js';
import { CompareTray } from '@/components/Compare.js';
import CookieConsent, { CookieSettingsLink } from '@/components/CookieConsent.js';
import DeptMenu from '@/components/DeptMenu.js';
import { toDepartments } from '@/lib/departments.js';
import { sellerInfo } from '@/lib/shop.js';
import { headers } from 'next/headers';
import { waHref } from '@/lib/contact.js';
import { thresholdText, feeText, autoFeeText } from '@/lib/shipping.js';

export const metadata = {
  metadataBase: new URL(process.env.APP_URL || 'https://pesinkaca.com'),
  title: { default: 'Peşin Kaça? | KDV dahil peşin fiyatlar', template: '%s | pesinkaca.com' },
  description: `Tarım, bahçe ve deniz ürünlerinde fiyat sormaya gerek yok: gördüğünüz fiyat KDV dahil güncel peşin fiyattır; ${thresholdText()} ve üzeri ürünlerde kargo da dahildir.`,
  applicationName: 'peşin kaça?',
  appleWebApp: { title: 'peşin kaça?' },
  openGraph: { type: 'website', siteName: 'peşin kaça?', locale: 'tr_TR' },
  twitter: { card: 'summary_large_image' },
};

export const viewport = { themeColor: '#14181A' };

export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }) {
  // Her parça bağımsız: biri hata verirse (ör. veritabanı henüz hazır değilse) diğerleri ve sayfa yine açılır.
  const [updated, menu, customer] = await Promise.all([
    lastSyncTime().catch(() => null),
    menuGroups().catch(() => []),
    currentCustomer().catch(() => null),
  ]);
  const seller = sellerInfo();
  const tel = seller.phone.replace(/[^\d+]/g, '');
  const nonce = (await headers()).get('x-nonce') || undefined;
  const base = process.env.APP_URL || 'https://pesinkaca.com';
  // Mağaza bilgisi (arama motorları için): şirket unvanı, adres, telefon ve e-posta.
  const orgLd = {
    '@context': 'https://schema.org',
    '@type': 'OnlineStore',
    name: 'peşinkaça?',
    url: base,
    logo: `${base}/logo.png`,
    image: `${base}/icon-512.png`,
    legalName: seller.title || undefined,
    telephone: seller.phone || seller.mobile || undefined,
    email: seller.email || undefined,
    address: seller.address ? { '@type': 'PostalAddress', streetAddress: seller.address, addressCountry: 'TR' } : undefined,
  };
  const firstName = customer ? String(customer.name || customer.email || '').trim().split(/[\s@]/)[0].slice(0, 24) : '';
  return (
    <html lang="tr">
      <body>
        <div className="pk-strip">
          <span>Tüm fiyatlara KDV dahildir · {thresholdText()} ve üzeri ürünlerde kargo ücretsiz</span>
          {(seller.mobile || seller.phone) && (
            <span>
              Sorunuz mu var?{' '}
              {seller.mobile && <a href={waHref(seller.mobile)} target="_blank" rel="noopener noreferrer">WhatsApp {seller.mobile}</a>}
              {seller.mobile && seller.phone && ' · '}
              {seller.phone && <a className="pk-strip-tel" href={`tel:${tel}`}>{seller.phone}</a>}
            </span>
          )}
          {updated && <span className="pk-strip-hi">Fiyatlar {new Date(updated).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' })} tarihinde güncellendi</span>}
        </div>
        <header className="pk-header">
          <div className="pk-wrap pk-header-in">
            <a className="pk-logo" href="/">peşin<span>kaça?</span></a>
            <form className="pk-topsearch" action="/ara" method="get" role="search">
              <label htmlFor="pk-q" className="sr-only">Sitede ara</label>
              <input id="pk-q" name="q" type="search" placeholder="Ürün, marka ya da ürün kodu ara" maxLength={120} autoComplete="off" />
              <button type="submit">Ara</button>
            </form>
            <nav aria-label="Ana menü">
              <a href="/hesap">{firstName ? `Merhaba, ${firstName}` : 'Giriş yap'}</a>
              <CartLink />
            </nav>
          </div>
          {menu.length > 0 && (
            <nav className="pk-catnav" aria-label="Kategoriler">
              <DeptMenu depts={toDepartments(menu)} />
            </nav>
          )}
        </header>
        <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(orgLd).replace(/</g, '\\u003c') }} />
        <main>{children}</main>
        <footer className="pk-footer">
          <div className="pk-wrap">
            <a className="pk-logo pk-logo-foot" href="/" aria-label="peşin kaça? ana sayfa">peşin<span>kaça?</span></a>
            <span>Tüm fiyatlara KDV dahildir. {thresholdText()} ve üzeri ürünlerde kargo ücretsizdir; {thresholdText()} altındaki her ürün için {feeText()} kargo ücreti eklenir; otomotiv yedek parçalarında sepete tek kargo ({thresholdText()} altı otomotiv siparişine bir kez {autoFeeText()}). Ödeme havale / EFT ile alınır.</span>
            {seller.title && (
              <address className="pk-seller">
                <span>{seller.title}</span>
                {seller.address && <span>{seller.address}</span>}
                <span>
                  {seller.mobile && <><a href={waHref(seller.mobile)} target="_blank" rel="noopener noreferrer">WhatsApp {seller.mobile}</a>{(seller.phone || seller.email) && ' · '}</>}
                  {seller.phone && <a href={`tel:${tel}`}>{seller.phone}</a>}
                  {seller.phone && seller.email && ' · '}
                  {seller.email && <a href={`mailto:${seller.email}`}>{seller.email}</a>}
                </span>
                {seller.taxOffice && seller.taxNo && <span>{seller.taxOffice} V.D. · {seller.taxNo}</span>}
              </address>
            )}
            <nav className="pk-footlinks" aria-label="Kurumsal bilgiler">
              <ul>
                <li><a href="/hakkimizda">Hakkımızda</a></li>
                <li><a href="/iletisim">İletişim</a></li>
                <li><a href="/iade-ve-cayma">İade ve cayma</a></li>
              </ul>
              <ul>
                <li><a href="/on-bilgilendirme">Ön bilgilendirme formu</a></li>
                <li><a href="/mesafeli-satis-sozlesmesi">Mesafeli satış sözleşmesi</a></li>
                <li><a href="/kvkk">KVKK aydınlatma metni</a></li>
                <li><a href="/cerez-politikasi">Çerez politikası</a></li>
                <li><CookieSettingsLink /></li>
              </ul>
            </nav>
          </div>
        </footer>
        <CompareTray />
        <CookieConsent />
      </body>
    </html>
  );
}
