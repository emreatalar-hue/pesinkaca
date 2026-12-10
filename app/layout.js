import './globals.css';
import { lastSyncTime, menuGroups } from '@/lib/catalog.js';
import { currentCustomer } from '@/lib/auth.js';
import { CartLink } from '@/components/Cart.js';

export const metadata = {
  metadataBase: new URL(process.env.APP_URL || 'https://pesinkaca.com'),
  title: { default: 'Peşin Kaça? | Kargo ve KDV dahil peşin fiyatlar', template: '%s | pesinkaca.com' },
  description: 'Tarım, bahçe ve deniz ürünlerinde fiyat sormaya gerek yok: gördüğünüz fiyat kargo ve KDV dahil güncel peşin fiyattır.',
};

export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }) {
  // Her parça bağımsız: biri hata verirse (ör. veritabanı henüz hazır değilse) diğerleri ve sayfa yine açılır.
  const [updated, menu, customer] = await Promise.all([
    lastSyncTime().catch(() => null),
    menuGroups().catch(() => []),
    currentCustomer().catch(() => null),
  ]);
  const firstName = customer ? String(customer.name || customer.email || '').trim().split(/[\s@]/)[0].slice(0, 24) : '';
  return (
    <html lang="tr">
      <body>
        <div className="pk-strip">
          <span>Tüm fiyatlara kargo ve KDV dahildir</span>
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
              <div className="pk-wrap pk-catnav-in">
                <a href="/">Tüm ürünler</a>
                {menu.map((g) => <a key={g.slug} href={`/kategori/${g.slug}`}>{g.name}</a>)}
              </div>
            </nav>
          )}
        </header>
        <main>{children}</main>
        <footer className="pk-footer">
          <div className="pk-wrap">
            <strong>peşinkaça?</strong>
            <span>Tüm fiyatlara kargo ve KDV dahildir. Ödeme havale / EFT ile alınır.</span>
            <span><a href="/on-bilgilendirme">Ön bilgilendirme formu</a> · <a href="/mesafeli-satis-sozlesmesi">Mesafeli satış sözleşmesi</a> · <a href="/kvkk">KVKK aydınlatma metni</a></span>
          </div>
        </footer>
      </body>
    </html>
  );
}
