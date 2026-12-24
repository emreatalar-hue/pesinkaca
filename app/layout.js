import './globals.css';
import { autoFeeText, feeText, thresholdText } from '@/lib/ui-money.js';
import { lastSyncTime, menuGroups } from '@/lib/catalog.js';
import { currentCustomer } from '@/lib/auth.js';
import { CartLink } from '@/components/Cart.js';
import { FavLink } from '@/components/Favorites.js';
import { favoriteCount } from '@/lib/favorites.js';
import { CompareTray } from '@/components/Compare.js';
import CookieConsent, { CookieSettingsLink } from '@/components/CookieConsent.js';
import AddedDialog from '@/components/AddedDialog.js';
import Analytics from '@/components/Analytics.js';
import { analyticsConfig } from '@/lib/analytics.js';
import DeptMenu from '@/components/DeptMenu.js';
import MobileMenu from '@/components/MobileMenu.js';
import SearchBox from '@/components/SearchBox.js';
import { toDepartments } from '@/lib/departments.js';
import { shortStamp } from '@/lib/format.js';
import { sellerInfo } from '@/lib/shop.js';
import { headers } from 'next/headers';
import { waHref } from '@/lib/contact.js';
import PekaSlot from '@/components/PekaSlot.js';
import { widgetConfig } from '@/lib/peka-service.js';
import { quoteWhatsapp } from '@/lib/quote-only.js';
import { SITE_NAME, SITE_ALT_NAMES, HOME_TITLE, HOME_DESCRIPTION } from '@/lib/brand.js';

export const metadata = {
  metadataBase: new URL(process.env.APP_URL || 'https://pesinkaca.com'),
  title: { default: HOME_TITLE, template: '%s | pesinkaca.com' },
  description: HOME_DESCRIPTION,
  applicationName: SITE_NAME,
  appleWebApp: { title: SITE_NAME },
  openGraph: { type: 'website', siteName: SITE_NAME, locale: 'tr_TR' },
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
  const favCount = customer ? await favoriteCount(customer.id).catch(() => 0) : 0;
  const depts = toDepartments(menu);
  const seller = sellerInfo();
  const tel = seller.phone.replace(/[^\d+]/g, '');
  const nonce = (await headers()).get('x-nonce') || undefined;
  // GA4 / Google Ads: ortam değişkenleri boşsa hiçbir Google kodu eklenmez; doluysa yalnız çerez onayıyla yüklenir.
  const ga = analyticsConfig();
  const base = process.env.APP_URL || 'https://pesinkaca.com';
  // Mağaza bilgisi (arama motorları için): şirket unvanı, adres, telefon ve e-posta.
  const orgLd = {
    '@context': 'https://schema.org',
    '@type': 'OnlineStore',
    name: SITE_NAME,
    alternateName: [...SITE_ALT_NAMES],
    url: base,
    logo: `${base}/logo.png`,
    image: `${base}/icon-512.png`,
    legalName: seller.title || undefined,
    telephone: seller.phone || seller.mobile || undefined,
    email: seller.email || undefined,
    address: seller.address ? { '@type': 'PostalAddress', streetAddress: seller.address, addressCountry: 'TR' } : undefined,
  };
  // PEKA yapay zekâ asistanı (yalnız PEKA=1 ve ANTHROPIC_API_KEY varken eklenir; varsayılan kapalı). Panel paketi tıklanınca yüklenir.
  const peka = widgetConfig();
  const pekaCfg = peka.enabled ? { welcome: peka.welcome, maxChars: peka.maxChars, waNumber: quoteWhatsapp(seller), phone: seller.phone || '', hours: seller.hours || '' } : null;
  const firstName = customer ? String(customer.name || customer.email || '').trim().split(/[\s@]/)[0].slice(0, 24) : '';
  return (
    <html lang="tr">
      <body>
        <div className="pk-strip">
          <span>
            <span className="pk-strip-full">Tüm fiyatlara KDV dahildir · {thresholdText()} ve üzeri ürünlerde kargo ücretsiz</span>
            <span className="pk-strip-short">KDV dahil · {thresholdText()} ve üzeri kargo ücretsiz</span>
          </span>
          {/* Mobilde iletişim ve güncelleme tek satırda: numaralar simgeye dönüşür, erişilebilir adda kalır. */}
          <span className="pk-strip-row">
            {(seller.mobile || seller.phone) && (
              <span className="pk-strip-contact">
                Sorunuz mu var?{' '}
                {seller.mobile && (
                  <a className="pk-strip-wa" href={waHref(seller.mobile)} target="_blank" rel="noopener noreferrer">
                    <svg className="pk-strip-ico" aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.3.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" /></svg>
                    <span className="pk-strip-num">WhatsApp {seller.mobile}</span>
                  </a>
                )}
                {seller.mobile && seller.phone && <span className="pk-strip-sep"> · </span>}
                {seller.phone && (
                  <a className="pk-strip-tel" href={`tel:${tel}`}>
                    <svg className="pk-strip-ico" aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2Z" /></svg>
                    <span className="pk-strip-num"><span className="pk-strip-lbl">Telefon </span>{seller.phone}</span>
                  </a>
                )}
              </span>
            )}
            {updated && (
              <span className="pk-strip-hi">
                <span className="pk-strip-full">Fiyatlar {new Date(updated).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' })} tarihinde güncellendi</span>
                <span className="pk-strip-short">Fiyatlar güncel: {shortStamp(updated)}</span>
              </span>
            )}
          </span>
        </div>
        <header className="pk-header">
          <div className="pk-wrap pk-header-in">
            {depts.length > 0 && <MobileMenu depts={depts} />}
            <a className="pk-logo" href="/">peşin<span>kaça?</span></a>
            <SearchBox />
            <nav aria-label="Ana menü">
              <a href="/siparis-takip" className="pk-track-link">Sipariş takibi</a>
              <a href="/hesap" className="pk-acct">
                <svg className="pk-hdr-ico" aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.4 0-8 2.5-8 5.5V21h16v-1.5c0-3-3.6-5.5-8-5.5Z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" /></svg>
                <span className="pk-hdr-lbl">{firstName ? `Merhaba, ${firstName}` : 'Giriş yap'}</span>
              </a>
              <FavLink member={Boolean(customer)} initial={favCount} />
              <CartLink />
            </nav>
          </div>
          {menu.length > 0 && (
            <nav className="pk-catnav" aria-label="Kategoriler">
              <DeptMenu depts={depts} />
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
                {(seller.mersis || seller.kep) && <span>{[seller.mersis && `MERSİS ${seller.mersis}`, seller.kep && `KEP ${seller.kep}`].filter(Boolean).join(' · ')}</span>}
                {seller.chamber && <span>Meslek odası: {seller.chamberUrl ? <a href={seller.chamberUrl} target="_blank" rel="noopener noreferrer">{seller.chamber}</a> : seller.chamber}</span>}
              </address>
            )}
            <nav className="pk-footlinks" aria-label="Kurumsal bilgiler">
              <ul>
                <li><a href="/hakkimizda">Hakkımızda</a></li>
                <li><a href="/iletisim">İletişim</a></li>
                <li><a href="/iade-ve-cayma">İade ve cayma</a></li>
                <li><a href="/siparis-takip">Sipariş takibi</a></li>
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
        <AddedDialog />
        {/* PEKA düğmesi ayrı paket (components/PekaSlot.js): kapalıyken sayfaya PEKA kodu inmez. */}
        {pekaCfg && <PekaSlot cfg={pekaCfg} />}
        <CookieConsent tracking={Boolean(ga)} />
        {ga && <Analytics cfg={ga} nonce={nonce} />}
      </body>
    </html>
  );
}
