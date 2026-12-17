'use client';
import { useState } from 'react';
import Stars from './Stars.js';
import { REVIEW_TITLE_MAX, REVIEW_BODY_MIN, REVIEW_BODY_MAX, REVIEW_NAME_MAX } from '@/lib/review-rules.js';

// Doğrulanmış alıcı yorumları: sipariş sayfasında "Değerlendir" formu, ürün sayfasında yorum listesi ("daha fazla").
// Tüm metinler React ile düz metin olarak basılır (HTML olarak yorumlanmaz).

const dateText = (d) => (d ? new Date(d).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric' }) : '');
const STATUS_TEXT = { bekliyor: 'Onay bekliyor', yayinda: 'Yayında', reddedildi: 'Yayınlanmadı' };

async function post(data) {
  try {
    const res = await fetch('/api/yorum', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    return await res.json();
  } catch {
    return { ok: false, error: 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.' };
  }
}

/** Sipariş sayfası: ürün başına değerlendirme. item: reviewableItems satırı; orderNo, orderKey: erişim. */
export function ReviewForm({ item, orderNo, orderKey, defaultName }) {
  const has = Boolean(item.review_id);
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(item.rating || 0);
  const [state, setState] = useState({ busy: false, error: '', done: '' });
  const [status, setStatus] = useState(item.status || null);
  const idp = `pk-rv-${item.product_id}`;
  async function onSubmit(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    if (!rating) return setState({ busy: false, error: 'Puan verin (1–5 yıldız).', done: '' });
    setState({ busy: true, error: '', done: '' });
    const r = await post({ orderNo, k: orderKey || '', productId: item.product_id, rating, title: f.title, body: f.body, name: f.name, website: f.website || '' });
    if (r.ok) {
      setStatus('bekliyor');
      setOpen(false);
      setState({ busy: false, error: '', done: 'Teşekkürler! Değerlendirmeniz alındı; onaylandıktan sonra ürün sayfasında yayınlanır.' });
    } else setState({ busy: false, error: r.error || 'Gönderilemedi.', done: '' });
  }
  const canWrite = !has || item.editable;
  return (
    <div className="pk-rv-item">
      <div className="pk-rv-head">
        <strong>{item.slug && !item.pending ? <a href={`/urun/${item.slug}`}>{item.name}</a> : item.name}</strong>
        {status && <span className={`pk-st ${status === 'yayinda' ? 'pk-st-teslim-edildi' : status === 'reddedildi' ? 'pk-st-iptal' : 'pk-st-odeme-bekleniyor'}`}>{STATUS_TEXT[status]}</span>}
      </div>
      {state.done && <p className="pk-ok" role="status">{state.done}</p>}
      {!open && canWrite && (
        <button type="button" className="pk-btn is-ghost pk-rv-open" aria-expanded="false" aria-controls={idp} onClick={() => setOpen(true)}>
          {has || status ? 'Değerlendirmenizi düzenle' : 'Değerlendir'}
        </button>
      )}
      {!open && has && !item.editable && <p className="pk-meta">Değerlendirmeler yazıldıktan sonra 30 gün içinde düzenlenebilir.</p>}
      {open && (
        <form id={idp} className="pk-form pk-rv-form" onSubmit={onSubmit}>
          <div className="pk-hp" aria-hidden="true"><label>Web siteniz<input name="website" tabIndex={-1} autoComplete="off" defaultValue="" /></label></div>
          <fieldset className="pk-rv-rate">
            <legend>Puanınız (zorunlu)</legend>
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className={n <= rating ? 'is-on' : ''}>
                <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} required />
                <span aria-hidden="true">★</span>
                <span className="pk-sr">{n} yıldız</span>
              </label>
            ))}
          </fieldset>
          <label>Başlık (isteğe bağlı)<input name="title" maxLength={REVIEW_TITLE_MAX} defaultValue={item.title || ''} /></label>
          <label>Yorumunuz ({REVIEW_BODY_MIN}–{REVIEW_BODY_MAX} karakter)<textarea name="body" required minLength={REVIEW_BODY_MIN} maxLength={REVIEW_BODY_MAX} rows={5} defaultValue={item.body || ''} /></label>
          <label>Görünecek adınız<input name="name" maxLength={REVIEW_NAME_MAX} defaultValue={item.display_name || defaultName} autoComplete="off" /></label>
          <p className="pk-meta">Yorumunuz ve görünen adınız onaylandıktan sonra ürün sayfasında “Doğrulanmış alıcı” etiketiyle yayınlanır; e-posta adresiniz ve diğer bilgileriniz yayınlanmaz. Web adresi, e-posta ya da telefon içeren yorumlar yayınlanmaz.{has ? ' Düzenlenen yorum yeniden onaya gönderilir.' : ''} <a href="/kvkk" target="_blank">KVKK aydınlatma metni</a></p>
          {state.error && <p className="pk-error" role="alert">{state.error}</p>}
          <div className="pk-actions">
            <button disabled={state.busy}>{state.busy ? 'Gönderiliyor…' : 'Gönder'}</button>
            <button type="button" className="pk-btn is-ghost" onClick={() => setOpen(false)}>Vazgeç</button>
          </div>
        </form>
      )}
    </div>
  );
}

function ReviewItem({ r }) {
  return (
    <li className="pk-rv">
      <div className="pk-rv-top">
        <Stars value={r.rating} size="sm" />
        {r.title && <strong className="pk-rv-title">{r.title}</strong>}
      </div>
      <p className="pk-rv-meta">
        {r.name} · <span className="pk-rv-badge">Doğrulanmış alıcı</span> · {dateText(r.date)}{r.edited ? ' (düzenlendi)' : ''}
      </p>
      <p className="pk-rv-body">{r.body}</p>
      {r.reply && (
        <div className="pk-rv-reply">
          <strong>Satıcı yanıtı:</strong> {r.reply}
        </div>
      )}
    </li>
  );
}

/** Ürün sayfası yorum listesi. İlk sayfa sunucuda basılır; "Daha fazla yorum" sonrakileri getirir. */
export function ReviewList({ slug, initial, total }) {
  const [rows, setRows] = useState(initial);
  const [more, setMore] = useState(initial.length < total);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function loadMore() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/yorum?urun=${encodeURIComponent(slug)}&ofs=${rows.length}`);
      const j = await res.json();
      if (!j.ok) throw new Error();
      const seen = new Set(rows.map((r) => r.id));
      const next = [...rows, ...j.rows.filter((r) => !seen.has(r.id))];
      setRows(next);
      setMore(j.more && next.length < j.total);
    } catch {
      setError('Yorumlar yüklenemedi. Tekrar deneyin.');
    }
    setBusy(false);
  }
  return (
    <>
      <ul className="pk-rv-list">{rows.map((r) => <ReviewItem key={r.id} r={r} />)}</ul>
      {error && <p className="pk-error" role="alert">{error}</p>}
      {more && (
        <div className="pk-actions">
          <button type="button" className="pk-btn is-ghost" disabled={busy} onClick={loadMore}>{busy ? 'Yükleniyor…' : 'Daha fazla yorum'}</button>
        </div>
      )}
    </>
  );
}
