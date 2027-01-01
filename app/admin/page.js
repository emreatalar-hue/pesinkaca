import { redirect } from 'next/navigation';
import { requireAdminPage, ADMIN_META, when } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import { one } from '@/lib/db.js';
import { orderCounts } from '@/lib/shop.js';
import { bankStatus } from '@/lib/shop-rules.js';
import { STATUS_GROUPS, groupStatuses, adminLabel, PAY_WAIT_FILTER } from '@/lib/order-status.js';
import { sellerLines } from '@/lib/legal.js';
import { mailConfigured, plainAddr } from '@/lib/mailer.js';
import { pendingWithReceipt } from '@/lib/receipts.js';
import { PART_GROUPS } from '@/lib/catalog.js';
import { FEED_WHERE } from '@/lib/merchant-feed.js';
import { feedImageRule, feedImageExcludedSql } from '@/lib/feed-image-rule.js';
import { periods } from '@/lib/genel-bakis.js';
import { priceText } from '@/lib/ui-money.js';

export const metadata = { title: 'Yönetim paneli', ...ADMIN_META };

export default async function AdminPage({ searchParams }) {
  const sp = await searchParams;
  const st = await requireAdminPage();
  // Eski adres: /admin?durum=... → sipariş listesi (yetki denetiminden sonra).
  if (sp?.durum) redirect(`/admin/siparisler?durum=${encodeURIComponent(String(sp.durum))}`);
  const oc = Object.fromEntries((await orderCounts()).map((r) => [r.status, r.n]));
  const withReceipt = await pendingWithReceipt().catch(() => 0);
  const counts = await one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE in_stock AND NOT (source = 'teklif' AND coalesce(hold_pending, pending)))::int AS stock,
      count(*) FILTER (WHERE in_stock AND NOT pending AND price > 0 AND price < $1 AND NOT (group_slug = ANY($2)))::int AS home,
      count(*) FILTER (WHERE rewritten)::int AS rewritten,
      count(*) FILTER (WHERE NOT admin_hidden AND coalesce(hold_pending, pending) AND source <> 'teklif')::int AS pending,
      count(*) FILTER (WHERE NOT admin_hidden AND coalesce(hold_pending, pending) AND source = 'teklif')::int AS teklif_photo,
      count(*) FILTER (WHERE NOT admin_hidden AND coalesce(hold_pending, pending) AND source = 'teklif' AND meta->>'lowQuality' = 'true')::int AS teklif_low,
      count(*) FILTER (WHERE NOT admin_hidden AND coalesce(hold_pending, pending) AND rewrite_fail >= 3 AND source <> 'teklif')::int AS stuck,
      count(*) FILTER (WHERE admin_hidden)::int AS hidden,
      count(*) FILTER (WHERE ${FEED_WHERE} AND ${feedImageExcludedSql('products.')})::int AS feed_small,
      count(*) FILTER (WHERE admin_price IS NOT NULL OR admin_stock IS NOT NULL)::int AS manual FROM products WHERE source <> 'replaced'`, [Number(process.env.HOME_MAX_PRICE || 200000), [...PART_GROUPS]]);
  const today = await periods(new Date()).then((p) => p.today).catch(() => null);
  const imgRule = feedImageRule();
  const sync = await one('SELECT started_at, finished_at, ok FROM sync_runs ORDER BY id DESC LIMIT 1');
  const engage = await one(`SELECT (SELECT count(*)::int FROM product_questions WHERE status = 'bekliyor') AS questions,
      (SELECT count(*)::int FROM quote_requests WHERE status = 'yeni') AS quotes,
      (SELECT count(*)::int FROM order_mails WHERE status = 'hata') AS mail_errors,
      (SELECT count(*)::int FROM order_mails WHERE status = 'bekliyor') AS mail_waiting`);
  const bank = bankStatus();
  const mailReady = mailConfigured() && plainAddr(process.env.MUSTERI_EPOSTA_GONDEREN);
  return (
    <div className="pk-wrap">
      <h1>Yönetim paneli</h1>
      <AdminNav active="ozet" admin={st.admin} />
      {bank.missing && <p className="pk-error" role="alert"><strong>Banka hesabı gösterilemiyor:</strong> BANKA_HESAPLARI ortam değişkeni {bank.reason === 'yok' ? 'tanımlı değil' : 'geçerli hesap içermiyor (biçim ya da IBAN denetim hanesi hatalı)'}. Müşterilere IBAN yerine WhatsApp/telefon uyarısı gösteriliyor. Easypanel'de düzeltin. Biçim: Banka adı|Hesap sahibi|IBAN (birden fazlaysa ";" ile).</p>}
      {!bank.missing && bank.dropped > 0 && <p className="pk-error">BANKA_HESAPLARI içinde {bank.dropped} geçersiz satır atıldı; yalnız geçerli {bank.accounts.length} hesap gösteriliyor.</p>}
      {!sellerLines().complete && <p className="pk-error">Satıcı bilgileri eksik: SATICI_UNVAN, SATICI_ADRES, SATICI_TELEFON, SATICI_EPOSTA ortam değişkenlerini ekleyin.</p>}
      {!mailReady && <p className="pk-error">E-posta gönderimi kapalı: SMTP ayarları ya da gönderen adresi (MUSTERI_EPOSTA_GONDEREN) eksik. Kayıtlar saklanıyor; ayar yapılınca gönderilir. Ayrıntı: <a href="/admin/eposta">E-posta</a>.</p>}
      {withReceipt > 0 && <p className="pk-note" role="status"><strong>Dekont yüklenmiş, ödemesi bekleyen {withReceipt} sipariş var.</strong> <a href={`/admin/siparisler?grup=${PAY_WAIT_FILTER.id}`}>Siparişlere git</a></p>}

      <section className="pk-gb-home" aria-labelledby="gb-home">
        <h2 id="gb-home">Bugün</h2>
        {today ? <p><strong>{today.orders}</strong> sipariş · <strong>{priceText(today.revenue)}</strong> ciro (iptal ve iade hariç; KDV ve kargo dahil)</p> : <p>Bugünün sayıları okunamadı.</p>}
        <p><a className="pk-btn" href="/admin/genel-bakis">Genel bakış: satış, yapılacak işler, çok satanlar, eşitleme</a></p>
      </section>

      <h2>Siparişler</h2>
      {STATUS_GROUPS.map((g) => (
        <div key={g.id}>
          <h3 className="pk-admin-sub"><a href={`/admin/siparisler?grup=${g.id}`}>{g.label} ({groupStatuses(g.id).reduce((n, k) => n + (oc[k] || 0), 0)})</a></h3>
          <ul className="pk-admin-stats">
            {groupStatuses(g.id).filter((k) => oc[k] > 0).map((k) => (
              <li key={k}><a href={`/admin/siparisler?durum=${k}`}><strong>{oc[k] || 0}</strong> {adminLabel(k)}</a></li>
            ))}
          </ul>
        </div>
      ))}

      <h2>Ürünler</h2>
      <ul className="pk-admin-stats">
        <li><a href="/admin/urunler"><strong>{counts.total}</strong> ürün</a></li>
        <li><a href="/admin/urunler?stok=stokta"><strong>{counts.stock}</strong> stokta</a></li>
        <li><strong>{counts.home}</strong> ana sayfada</li>
        <li><a href="/admin/urunler?durum=elle"><strong>{counts.manual}</strong> elle fiyat/stok</a></li>
        <li><a href="/admin/urunler?durum=gizli"><strong>{counts.hidden}</strong> gizli</a></li>
      </ul>
      <p>Özgün açıklama: <strong>{counts.rewritten}</strong> ürün yazıldı, <strong>{counts.total - counts.rewritten}</strong> ürün kaynak açıklamasıyla duruyor.{process.env.ANTHROPIC_API_KEY ? '' : ' Otomatik yazım kapalı (API anahtarı tanımlı değil).'}</p>
      <p>
        {imgRule.min} px altı görsel nedeniyle Google beslemesi dışında: <strong>{counts.feed_small}</strong> ürün (Google {imgRule.min} × {imgRule.min} px altındaki görselleri reddeder; kenarı küçük görsel yerine {imgRule.min}+ ek görsel ya da beslemeye özel kare sürüm kullanılır, uzun kenarı {imgRule.minLong} px altındaki görsel büyütülmez). Sitedeki görseller değişmez.
      </p>
      {counts.pending > 0 && <p>Açıklaması yazılmayı bekleyen ve bu yüzden sitede gösterilmeyen ürün: <a href="/admin/urunler?durum=bekleyen"><strong>{counts.pending}</strong></a>{counts.stuck ? ` (${counts.stuck} tanesi 3 denemede yazılamadı)` : ''}.</p>}

      {counts.teklif_photo > 0 && (
        <p>
          Fotoğraf bekleyen teklif ürünü: <strong>{counts.teklif_photo}</strong>{counts.teklif_low > 0 && <> · Düşük kaliteli fotoğraf nedeniyle bekleyen: <strong>{counts.teklif_low}</strong> (en az 600 × 400 px ve 15 KB gerekir)</>} (dıştan takma motorlar; "stokta" sayısına dahil değildir). Distribütör fotoğrafı sunucuya inince ya da ürün koduyla adlandırılmış klasöre fotoğraf eklenince kendiliğinden sitede açılır. Örnek: <code>public/teklif-foto/SUZUKI-DF2.5S/1.webp</code> (koddaki "/" klasör adında "_" olur).
        </p>
      )}

      <h2>Bekleyen işler</h2>
      <ul className="pk-admin-stats">
        <li><a href="/admin/etkilesim"><strong>{engage.questions}</strong> cevap bekleyen soru</a></li>
        <li><a href="/admin/teklifler?durum=yeni"><strong>{engage.quotes}</strong> yeni teklif talebi</a></li>
        <li><a href="/admin/eposta"><strong>{engage.mail_waiting}</strong> gönderilmeyi bekleyen, <strong>{engage.mail_errors}</strong> gönderilemeyen müşteri e-postası</a></li>
      </ul>

      <h2>Son eşitleme</h2>
      <p>{sync ? `${when(sync.started_at)} → ${when(sync.finished_at)} · ${sync.ok ? 'başarılı' : sync.finished_at ? 'hatalı' : 'sürüyor'}` : 'Henüz yapılmadı.'} · <a href="/admin/esitleme">Ayrıntı</a></p>
    </div>
  );
}
