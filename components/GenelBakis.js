// Yönetim "Genel bakış" görünümü (sunucu bileşeni; istemci kodu yok). Veri lib/genel-bakis.js overview()'dan gelir.
// Kişisel veri yoktur: yalnız sayılar, ürün adları ve panel bağlantıları.
import { when } from '@/lib/admin-guard.js';

const TZ = 'Europe/Istanbul';
const tl = (n) => `${Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: Number(n) % 1 ? 2 : 0 })}\u00a0TL`;
const tlRound = (n) => `${Math.round(Number(n || 0)).toLocaleString('tr-TR')}\u00a0TL`;
const usd = (n) => `${Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0USD`;
const dayLabel = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', timeZone: TZ });
const Err = ({ part }) => (part?.error ? <p className="pk-error">Bu bölüm okunamadı. Sayfayı yenileyin; sürerse eşitleme ve veritabanı durumuna bakın.</p> : null);

const PERIODS = [
  ['today', 'Bugün'],
  ['week', 'Bu hafta'],
  ['month', 'Bu ay'],
];

function Periods({ data }) {
  if (data?.error) return <Err part={data} />;
  return (
    <ul className="pk-gb-periods">
      {PERIODS.map(([k, label]) => {
        const p = data[k];
        return (
          <li key={k}>
            <h3>{label}</h3>
            <p className="pk-gb-big">{tl(p.revenue)}</p>
            <p><strong>{p.orders}</strong> sipariş · sepet ortalaması <strong>{p.orders ? tlRound(p.avg) : '-'}</strong></p>
            <p className="pk-meta">Tahsil edilen: {tl(p.paid)}</p>
          </li>
        );
      })}
    </ul>
  );
}

function Chart({ rows }) {
  if (rows?.error) return <Err part={rows} />;
  const max = Math.max(0, ...rows.map((r) => r.revenue));
  const total = rows.reduce((s, r) => s + r.revenue, 0);
  const orders = rows.reduce((s, r) => s + r.orders, 0);
  const W = 600;
  const H = 140;
  const bw = W / rows.length;
  const best = rows.reduce((b, r) => (r.revenue > (b?.revenue ?? -1) ? r : b), null);
  return (
    <figure className="pk-gb-chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Son 30 günde ${orders} sipariş, toplam ${tl(total)}`}>
        <line x1="0" y1={H - 0.5} x2={W} y2={H - 0.5} className="pk-gb-axis" />
        {rows.map((r, i) => {
          const h = max > 0 ? Math.max(r.revenue > 0 ? 2 : 0, (r.revenue / max) * (H - 8)) : 0;
          return (
            <rect key={r.day} x={i * bw + bw * 0.15} y={H - h} width={bw * 0.7} height={h} rx="2" className={i === rows.length - 1 ? 'is-today' : ''}>
              <title>{`${dayLabel(r.day)}: ${r.orders} sipariş, ${tl(r.revenue)}`}</title>
            </rect>
          );
        })}
      </svg>
      <figcaption>
        <span>{dayLabel(rows[0].day)}</span>
        <span>{dayLabel(rows[rows.length - 1].day)} (bugün)</span>
      </figcaption>
      <p className="pk-meta">Son 30 gün: <strong>{orders}</strong> sipariş, <strong>{tl(total)}</strong>. {max > 0 ? `En yüksek gün: ${dayLabel(best.day)}, ${tl(best.revenue)}.` : 'Bu dönemde sipariş yok.'}</p>
    </figure>
  );
}

function Actions({ data }) {
  if (data?.error) return <Err part={data} />;
  return (
    <ul className="pk-admin-stats pk-gb-actions">
      <li className={data.payWait.n ? 'is-hot' : ''}>
        <a href={data.payWait.href}><strong>{data.payWait.n}</strong> ödemesi (havale) bekleyen</a>
        {data.payWait.receipt > 0 && <span className="pk-meta">{data.payWait.receipt} tanesinde dekont yüklendi</span>}
      </li>
      <li className={data.toShip.n ? 'is-hot' : ''}><a href={data.toShip.href}><strong>{data.toShip.n}</strong> kargoya verilecek</a></li>
      {data.cancelled.map((c) => (
        <li key={c.key}><a href={c.href}><strong>{c.n}</strong> {c.label} (son 30 gün)</a></li>
      ))}
    </ul>
  );
}

function ProductList({ items, empty }) {
  if (!items.length) return <p>{empty}</p>;
  return (
    <ol className="pk-gb-list">
      {items.map((p, i) => (
        <li key={`${p.sku}-${i}`}>
          <span className="pk-gb-name">{p.slug ? <a href={`/urun/${p.slug}`}>{p.name}</a> : p.name}</span>
          <span className="pk-meta">
            {p.qty} adet · {tl(p.revenue)} · {p.orders} sipariş · <a href={`/admin/urunler?q=${encodeURIComponent(p.sku)}`}>{p.sku}</a> ·{' '}
            {p.gone ? <span className="pk-gb-bad">sitede yok</span> : p.inStock ? 'stokta' : <span className="pk-gb-bad">stokta yok</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Sync({ data }) {
  if (data?.error) return <Err part={data} />;
  const l = data.last;
  return (
    <>
      <ul className="pk-admin-stats">
        <li>
          <span className="pk-meta">Son eşitleme</span>
          <strong className={l && l.ok === false && l.finishedAt ? 'pk-gb-bad' : ''}>{l ? (l.ok ? 'başarılı' : l.finishedAt ? 'hatalı' : 'sürüyor') : 'yok'}</strong>
          {l && <span className="pk-meta">{when(l.startedAt)}</span>}
        </li>
        <li><span className="pk-meta">Son başarılı eşitleme</span><strong className="pk-gb-date">{data.lastOk ? when(data.lastOk) : '-'}</strong></li>
        <li><span className="pk-meta">Son turdaki uyarı</span><strong>{l?.warnings ?? 0}</strong><span className="pk-meta">hata satırı: {l?.errors ?? 0}</span></li>
      </ul>
      {data.failed.length > 0 && (
        <p className="pk-error">
          Son turda okunamayan kaynak: {data.failed.map((f, i) => <span key={f.source}>{i ? ', ' : ''}<strong>{f.source}</strong> (son başarılı: {f.lastOk ? when(f.lastOk) : 'hiç'})</span>)}
        </p>
      )}
      {data.scans.length > 0 && (
        <ul className="pk-gb-list">
          {data.scans.map((s) => (
            <li key={s.key}>
              <span className="pk-gb-name">{s.label} taraması</span>
              <span className="pk-meta">
                son geçerli: {s.lastDone ? when(s.lastDone) : 'yok'} · son deneme: {s.lastStatus === 'done' ? 'geçerli' : s.lastStatus === 'running' ? 'sürüyor' : s.lastStatus ? <span className="pk-gb-bad">geçersiz</span> : 'yok'}
                {s.lastAt && s.lastStatus !== 'done' ? ` (${when(s.lastAt)})` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p><a href="/admin/esitleme">Eşitleme ayrıntısı</a></p>
    </>
  );
}

function Assistant({ data }) {
  if (data?.error) return <Err part={data} />;
  return (
    <>
      <ul className="pk-admin-stats">
        <li><span className="pk-meta">Durum</span><strong>{data.enabled ? 'açık' : 'kapalı'}</strong></li>
        <li><span className="pk-meta">Bugün başlayan konuşma</span><strong>{data.conversations}</strong><span className="pk-meta">mesaj yazılan: {data.active}</span></li>
        <li><span className="pk-meta">Bugünkü harcama</span><strong>{usd(data.todayUsd)}</strong><span className="pk-meta">günlük tavan {usd(data.limitUsd)}</span></li>
        <li><span className="pk-meta">Bu ay</span><strong>{usd(data.monthUsd)}</strong></li>
        {data.openSupport > 0 && <li className="is-hot"><a href={`${data.href}?bolum=destek`}><strong>{data.openSupport}</strong> yeni destek talebi</a></li>}
      </ul>
      <p><a href={data.href}>{data.name} ayrıntısı</a></p>
    </>
  );
}

export default function GenelBakis({ data }) {
  return (
    <div className="pk-gb">
      <p className="pk-meta">Güncel: {when(data.at)} (İstanbul saati). Tutarlar KDV ve kargo dahil, kupon indirimi düşülmüş sipariş toplamıdır. {data.soldText} Hafta pazartesi başlar.</p>
      <Periods data={data.periods} />

      <h2>Yapılacak işler</h2>
      <Actions data={data.actions} />

      <h2>Son 30 günün cirosu</h2>
      <Chart rows={data.chart} />

      <h2>En çok satanlar (son 30 gün)</h2>
      {data.products?.error ? <Err part={data.products} /> : <ProductList items={data.products.top} empty="Son 30 günde satış yok." />}

      <h2>Satılıp stokta kalmayanlar (son 30 gün)</h2>
      {data.products?.error ? null : <ProductList items={data.products.outOfStock} empty="Son 30 günde satılan ürünlerin hepsi stokta." />}
      <p className="pk-meta">Kaynaklar stok adedi vermediği için "az stok" gösterilemiyor; yalnız stokta olup olmadığı bilinir.</p>

      <h2>Eşitleme</h2>
      <Sync data={data.sync} />

      <h2>Yapay zekâ asistanı</h2>
      <Assistant data={data.assistant} />
    </div>
  );
}
