import './globals.css';
import { lastSyncTime } from '@/lib/catalog.js';
import { CartLink } from '@/components/Cart.js';

export const metadata = {
  metadataBase: new URL(process.env.APP_URL || 'https://pesinkaca.com'),
  title: { default: 'Peşin Kaça? | Kargo ve KDV dahil peşin fiyatlar', template: '%s | pesinkaca.com' },
  description: 'Tarım, bahçe ve deniz ürünlerinde fiyat sormaya gerek yok: gördüğünüz fiyat kargo ve KDV dahil güncel peşin fiyattır.',
};

export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }) {
  let updated = null;
  try {
    updated = await lastSyncTime();
  } catch {
    /* veritabanı henüz hazır değilse sayfa yine açılır */
  }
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
            <nav aria-label="Ana menü">
              <a href="/">Tüm ürünler</a>
              <a href="/hesap">Hesabım</a>
              <CartLink />
            </nav>
          </div>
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
