'use client';
// Havale dekontu yükleme formu (sipariş sayfası). JavaScript varsa fetch ile gönderilir ve sonuç aynı sayfada duyurulur;
// yoksa form doğrudan gönderilir ve sunucu sipariş sayfasına geri yönlendirir. Tür/boyut denetimi sunucuda yeniden yapılır.
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
// Sınırlar lib/pay-rules.js ile aynıdır (o dosya sunucu tarafı denetimi de içerdiği için burada yeniden yazılır).
const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;
const RECEIPT_ACCEPT = '.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf';
const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

export default function ReceiptUpload({ orderNo, orderKey = '', count = 0 }) {
  const router = useRouter();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ kind: '', text: '' });

  async function submit(e) {
    e.preventDefault();
    const f = input.current?.files?.[0];
    if (!f) return setMsg({ kind: 'err', text: 'Önce dekont dosyasını seçin.' });
    if (f.size > RECEIPT_MAX_BYTES) return setMsg({ kind: 'err', text: 'Dosya en çok 5 MB olabilir. Ekran görüntüsü ya da PDF olarak yeniden kaydedip deneyin.' });
    if (f.type && !OK_TYPES.includes(f.type)) return setMsg({ kind: 'err', text: 'Yalnız JPG, PNG, WebP görsel ya da PDF dekont yüklenebilir.' });
    setBusy(true);
    setMsg({ kind: '', text: 'Dekont yükleniyor…' });
    try {
      const fd = new FormData(e.currentTarget);
      const res = await fetch('/api/shop/receipt', { method: 'POST', body: fd, headers: { accept: 'application/json', 'x-pk-fetch': '1' } });
      const r = await res.json().catch(() => ({}));
      if (r.ok) {
        setMsg({ kind: 'ok', text: 'Dekontunuz yüklendi. Ödemeniz hesabımızda görününce siparişiniz hazırlanır.' });
        e.target.reset?.();
        router.refresh();
      } else {
        setMsg({ kind: 'err', text: r.error || 'Dekont yüklenemedi. Lütfen tekrar deneyin.' });
      }
    } catch {
      setMsg({ kind: 'err', text: 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.' });
    }
    setBusy(false);
  }

  return (
    <form className="pk-receipt-form" action="/api/shop/receipt" method="post" encType="multipart/form-data" onSubmit={submit} aria-busy={busy}>
      <input type="hidden" name="orderNo" value={orderNo} />
      {orderKey && <input type="hidden" name="k" value={orderKey} />}
      <label htmlFor="pk-receipt-file" className="pk-receipt-label">{count > 0 ? 'Başka bir dekont yükleyin (isteğe bağlı)' : 'Dekont dosyası'}</label>
      <input id="pk-receipt-file" ref={input} type="file" name="file" accept={RECEIPT_ACCEPT} required aria-describedby="pk-receipt-hint" disabled={busy} />
      <p id="pk-receipt-hint" className="pk-receipt-hint">JPG, PNG, WebP ya da PDF; en çok 5 MB. Dekont yalnız satıcı tarafından görülür.</p>
      <button type="submit" className="pk-btn" disabled={busy}>{busy ? 'Yükleniyor…' : 'Dekontu yükle'}</button>
      <p className={`pk-receipt-msg${msg.kind === 'err' ? ' pk-error' : msg.kind === 'ok' ? ' pk-ok' : ''}`} role={msg.kind === 'err' ? 'alert' : 'status'} aria-live="polite">{msg.text}</p>
    </form>
  );
}
