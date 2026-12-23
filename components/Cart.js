'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { feeText, nbspTL, priceNote, priceText, thresholdText } from '@/lib/ui-money.js';
import SafeImg from './SafeImg.js';
import { shownCode } from '@/lib/quote-only.js';
import Carriers from './Carriers.js';
import SafePay from './SafePay.js';
import { showAdded } from './AddedDialog.js';
import { trackItems } from './Analytics.js';
import { gaItem } from '@/lib/analytics.js';
import { AUTO_SHIP_LABEL } from '@/lib/shipping.js';
import ShareCart from './ShareCart.js';
import CartRemind from './CartRemind.js';
import { renameCart } from '@/lib/rename-rules.js';

// Sepet tarayıcıda (localStorage) yalnızca ürün kodu ve adet olarak tutulur; fiyat ve stok her seferinde sunucudan alınır.
const KEY = 'pk_cart_v1';
const EVT = 'pk-cart';
const MAX_QTY = 10;

function read() {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x.sku === 'string' && x.qty > 0) : [];
  } catch {
    return [];
  }
}
function write(items) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* gizli sekme vb.: sepet bu oturumda tutulamaz */
  }
  window.dispatchEvent(new Event(EVT));
}
export function clearCart() {
  write([]);
}

export function useCart() {
  const [items, setItems] = useState([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const sync = () => setItems(read());
    sync();
    setReady(true);
    window.addEventListener(EVT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const setQty = useCallback((sku, qty) => {
    const cur = read();
    const n = Math.max(0, Math.min(MAX_QTY, Math.floor(qty)));
    const next = n ? (cur.some((x) => x.sku === sku) ? cur.map((x) => (x.sku === sku ? { sku, qty: n } : x)) : [...cur, { sku, qty: n }]) : cur.filter((x) => x.sku !== sku);
    write(next);
  }, []);
  const add = useCallback((sku, qty = 1) => {
    const cur = read();
    const have = cur.find((x) => x.sku === sku)?.qty || 0;
    setQty(sku, have + qty);
  }, [setQty]);
  // Kodu değişen ürün (sunucu "renamed" döner): sepetteki eski kod yeni koda taşınır, adet korunur (aynı ürün iki satır olmaz).
  const rename = useCallback((pairs) => {
    // Yerinde: satır sırası korunur, aynı ürüne düşen satırlar ilk satırda toplanır (lib/rename-rules.js).
    const r = renameCart(read(), pairs, MAX_QTY);
    if (r.changed) write(r.items);
  }, []);
  return { items, ready, add, setQty, rename, count: items.reduce((s, x) => s + x.qty, 0) };
}

async function post(url, data) {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    return await res.json();
  } catch {
    return { ok: false, error: 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.' };
  }
}

/** Sepetteki ürünleri sunucudaki güncel fiyat ve stokla getirir. Kupon kodu verilirse indirimi de sunucu hesaplar. */
export function useQuote(items, ready, coupon = '') {
  const [q, setQ] = useState(null);
  const sig = JSON.stringify(items);
  useEffect(() => {
    if (!ready) return;
    if (!items.length) {
      setQ({ ok: true, lines: [], subtotal: 0, discount: 0, shipping: 0, total: 0, missing: [] });
      return;
    }
    let live = true;
    // forCoupon: yanıtın hangi kupon koduyla hesaplandığı (yanıt gelene kadar eski tutarla sipariş verilmesin).
    post('/api/shop/quote', coupon ? { items, coupon } : { items }).then((r) => live && setQ({ ...r, forCoupon: coupon }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, ready, coupon]);
  return q;
}

/**
 * Toplam satırları: ara toplam, kupon indirimi, kargo ve ödenecek toplam. Tutarları sunucu hesaplar.
 * Kargo iki parçadır: satır başı kargo (otomotiv dışı, 1.500 TL altı her ürün) ve otomotiv parçalarının sepete tek kargosu.
 */
function Totals({ q }) {
  const shipping = Number(q.shipping || 0);
  const inStock = (q.lines || []).filter((l) => l.inStock);
  const shipLines = inStock.filter((l) => l.shippingFee > 0);
  const autoLines = inStock.filter((l) => l.auto);
  const auto = q.shippingAuto || { fee: 0, remaining: 0 };
  const autoFee = Number(auto.fee || 0);
  const lineFees = Math.round((shipping - autoFee) * 100) / 100;
  const otherFree = shipLines.length + autoLines.length < inStock.length;
  return (
    <>
      <div className="pk-subtotal"><span>Ara toplam (ürünler, KDV dahil)</span><span>{priceText(q.subtotal)}</span></div>
      {q.discount > 0 && <div className="pk-subtotal pk-discount"><span>Kupon indirimi ({q.coupon})</span><span>-{priceText(q.discount)}</span></div>}
      {autoLines.length > 0 ? (
        <>
          {(lineFees > 0 || autoLines.length < inStock.length) && <div className="pk-subtotal pk-shipline"><span>Kargo</span><span>{lineFees > 0 ? priceText(lineFees) : 'Ücretsiz'}</span></div>}
          <div className="pk-subtotal pk-shipline"><span>{AUTO_SHIP_LABEL}</span><span>{autoFee > 0 ? priceText(autoFee) : 'Ücretsiz'}</span></div>
        </>
      ) : (
        <div className="pk-subtotal pk-shipline"><span>Kargo</span><span>{shipping > 0 ? priceText(shipping) : 'Ücretsiz'}</span></div>
      )}
      <p className="pk-shipnote">
        {shipLines.length > 0 && <>{thresholdText()} altındaki her ürün için {feeText()} kargo ücreti eklenir (aynı üründen birden fazla adet tek kargo sayılır): {shipLines.map((l) => l.name).join(', ')}. </>}
        {autoLines.length > 0 && (autoFee > 0
          ? <>Otomotiv parçalarına sepete tek kargo: {autoLines.length > 1 ? `${autoLines.length} otomotiv parçası için` : 'otomotiv parçası için'} yalnız bir kez {priceText(autoFee)} kargo eklenir; {priceText(auto.remaining)} daha otomotiv parçası eklerseniz ({thresholdText()} ve üzeri) otomotiv kargosu ücretsiz olur. </>
          : <>Otomotiv parçalarınızın toplamı {thresholdText()} ve üzerinde olduğu için kargo ücretsizdir. </>)}
        {shipLines.length === 0 && autoLines.length === 0
          ? <>{thresholdText()} ve üzeri ürünlerde kargo ücretsizdir.</>
          : otherFree && shipLines.length > 0 ? <>Diğer ürünlerde kargo ücretsizdir.</> : null}
      </p>
      <div className="pk-total"><span>Toplam (KDV ve kargo&nbsp;dahil)</span><strong>{priceText(q.total)}</strong></div>
    </>
  );
}

export function CartLink() {
  const { count } = useCart();
  return (
    <a href="/sepet" className="pk-cartlink">
      <svg className="pk-hdr-ico" aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><path d="M3 4h2l2.2 10.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L20.5 8H6.1M9.5 20.5a1 1 0 1 0 0-.01M17 20.5a1 1 0 1 0 0-.01" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <span className="pk-hdr-lbl">Sepet</span>{count > 0 && <span className="pk-badge" aria-label={`${count} ürün`}>{count}</span>}
    </a>
  );
}

/**
 * info verilirse (ad, fotoğraf, fiyat, öneriler) eklemeden sonra "Ürün sepetinizde" penceresi açılır (components/AddedDialog.js).
 * ga verilirse ({ sku, name, price, brand, category }) onay varsa add_to_cart ölçüm olayı gönderilir (components/Analytics.js).
 */
export function AddToCart({ sku, inStock, info = null, ga = null }) {
  const { add } = useCart();
  const [qty, setQty] = useState(1);
  const [done, setDone] = useState(false);
  if (!inStock) return <button className="pk-btn" disabled>Stokta yok</button>;
  return (
    <div className="pk-addcart">
      <label className="pk-qty">
        <span className="pk-sr">Adet</span>
        <select value={qty} onChange={(e) => setQty(Number(e.target.value))}>
          {Array.from({ length: MAX_QTY }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
        </select>
      </label>
      <button
        type="button"
        className="pk-btn"
        onClick={() => {
          add(sku, qty);
          setDone(true);
          if (info) showAdded({ ...info, qty });
          if (ga) trackItems('add_to_cart', [gaItem({ ...ga, qty })]);
        }}
      >
        Sepete ekle
      </button>
      {done && (
        <p className="pk-added" role="status">
          Ürün sepetinize eklendi. <a href="/sepet">Sepete git</a>
        </p>
      )}
    </div>
  );
}

function Lines({ q, setQty, editable }) {
  return (
    <ul className="pk-lines">
      {q.lines.map((l) => (
        <li key={l.sku} className={l.inStock ? '' : 'is-out'}>
          <SafeImg src={l.thumb} alt="" width="72" height="54" widths={[240]} sizes="72px" decoding="async" />
          <div className="pk-line-main">
            <a href={`/urun/${l.slug}`}>{l.name}</a>
            <small>Kod: {shownCode(l)} · {l.unpriced ? (l.quote ? <>Fiyatı teklifle verilir; sepetten çıkarıp <a href={`/urun/${l.slug}#teklif`}>fiyat teklifi alın</a></> : 'Fiyat bilgisi için bize ulaşın') : <>{priceText(l.price)} · {l.shippingFee > 0 ? `KDV dahil, +${priceText(l.shippingFee)} kargo` : l.auto ? (Number(q.shippingAuto?.fee) > 0 ? 'KDV dahil · otomotiv parçası (sepete tek kargo)' : 'KDV dahil · otomotiv parçası, kargo ücretsiz') : priceNote(l.price)}</>}</small>
            {!l.inStock && !l.quote && <strong className="pk-warn">Bu ürün şu an stokta yok; siparişe eklenemez.</strong>}
          </div>
          {editable ? (
            <div className="pk-line-qty">
              <label>
                <span className="pk-sr">{l.name} adedi</span>
                <select value={l.qty} onChange={(e) => setQty(l.sku, Number(e.target.value))}>
                  {Array.from({ length: MAX_QTY }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                </select>
              </label>
              <button type="button" className="pk-link" onClick={() => setQty(l.sku, 0)}>Kaldır</button>
            </div>
          ) : (
            <span className="pk-line-qty">{l.qty} adet</span>
          )}
          {l.unpriced ? <span className="pk-line-sum">—</span> : <strong className="pk-line-sum">{priceText(l.price * l.qty)}</strong>}
        </li>
      ))}
    </ul>
  );
}

export function CartView({ updated = false, logos = {} }) {
  const { items, ready, setQty, rename } = useCart();
  const q = useQuote(items, ready);
  // Artık bulunmayan ürünleri sepetten sessizce çıkar; kodu değişen ürünleri yeni koduna taşı.
  useEffect(() => {
    if (q?.missing?.length) q.missing.forEach((sku) => setQty(sku, 0));
    if (q?.renamed?.length) rename(q.renamed);
  }, [q, setQty, rename]);
  if (!ready || !q) return <p className="pk-meta">Sepetiniz yükleniyor…</p>;
  if (!q.ok) return <p className="pk-error" role="alert">{q.error}</p>;
  if (!q.lines.length) return <div className="pk-empty"><p>Sepetiniz boş.</p><a className="pk-btn" href="/">Ürünlere göz atın</a><p className="pk-meta">Aradığınızı bulamadıysanız sayfanın üstündeki arama kutusuna ürün adını ya da kodunu yazın.</p></div>;
  const blocked = q.lines.some((l) => !l.inStock);
  return (
    <>
      {updated && <p className="pk-error" role="alert">Sepetinizdeki fiyat ya da stok bilgisi güncellendi. Lütfen yeni tutarı kontrol edip siparişi yeniden tamamlayın.</p>}
      <Lines q={q} setQty={setQty} editable />
      {q.lines.some((l) => l.inStock) && <Totals q={q} />}
      <p className="pk-meta">Ödeme yalnızca havale / EFT ile alınır. Gösterilen fiyatlar havale fiyatıdır; {thresholdText()} ve üzeri ürünlerde kargo ücretsizdir.</p>
      <Carriers logos={logos} />
      {blocked ? (
        <>
          {/* Teklif ürünü (fiyatsız) ve stokta olmayan ürün ayrı uyarılır; ikisi de varsa iki satır. */}
          {q.lines.some((l) => l.quote) && <p className="pk-error">Fiyatı teklifle verilen ürünleri sepetten çıkarın; fiyat teklifini ürün sayfasından alabilirsiniz.</p>}
          {q.lines.some((l) => !l.inStock && !l.quote) && <p className="pk-error">Stokta olmayan ürünleri sepetten çıkarın.</p>}
        </>
      ) : <a className="pk-btn" href="/odeme">Siparişi tamamla</a>}
      <ShareCart items={items} />
      <ol className="pk-steps" aria-label="Havale ile sipariş nasıl tamamlanır">
        <li><strong>Siparişi oluşturun.</strong> Sipariş numaranız ve şirket banka hesaplarımız gösterilir.</li>
        <li><strong>Havale / EFT yapın.</strong> Açıklamaya sipariş numaranızı yazın.</li>
        <li><strong>Kargoya verilir.</strong> Ödeme hesabımıza geçince siparişiniz hazırlanır; durumunu sipariş sayfanızdan izlersiniz.</li>
      </ol>
    </>
  );
}

export const CITIES = ['Adana','Adıyaman','Afyonkarahisar','Ağrı','Aksaray','Amasya','Ankara','Antalya','Ardahan','Artvin','Aydın','Balıkesir','Bartın','Batman','Bayburt','Bilecik','Bingöl','Bitlis','Bolu','Burdur','Bursa','Çanakkale','Çankırı','Çorum','Denizli','Diyarbakır','Düzce','Edirne','Elazığ','Erzincan','Erzurum','Eskişehir','Gaziantep','Giresun','Gümüşhane','Hakkari','Hatay','Iğdır','Isparta','İstanbul','İzmir','Kahramanmaraş','Karabük','Karaman','Kars','Kastamonu','Kayseri','Kilis','Kırıkkale','Kırklareli','Kırşehir','Kocaeli','Konya','Kütahya','Malatya','Manisa','Mardin','Mersin','Muğla','Muş','Nevşehir','Niğde','Ordu','Osmaniye','Rize','Sakarya','Samsun','Şanlıurfa','Siirt','Sinop','Şırnak','Sivas','Tekirdağ','Tokat','Trabzon','Tunceli','Uşak','Van','Yalova','Yozgat','Zonguldak'];

// saved (yalnız üye): { addresses: [{ id, isDefault, name, phone, city, district, address }], invoice: { invoice, company, taxOffice, taxNo } | null }
export function CheckoutForm({ me, open = true, logos = {}, seller, saved = null, remind = false }) {
  const { items, ready, rename } = useCart();
  const [coupon, setCoupon] = useState(''); // sunucuya gönderilen kod; indirimi sunucu hesaplar
  const [code, setCode] = useState('');
  const q = useQuote(items, ready, coupon);
  // Kodu değişen ürün: tarayıcıdaki sepet ödeme sayfasında da yeni koda taşınır (satırları sunucu zaten tek satırda birleştirir).
  useEffect(() => {
    if (q?.renamed?.length) rename(q.renamed);
  }, [q, rename]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [invoice, setInvoice] = useState('bireysel');
  // Siparişe özel ön bilgilendirme formu ve mesafeli satış sözleşmesi: form bilgileri değiştikçe sunucu yeniden doldurur.
  const [form, setForm] = useState({ name: me?.name || '', email: me?.email || '' });
  const [legal, setLegal] = useState(null); // { sig, preInfo, contract, hash } ya da { sig, error }
  const [legalTick, setLegalTick] = useState(0);
  const [consent, setConsent] = useState(false);
  const [consentReset, setConsentReset] = useState(false);
  const consentRef = useRef(false);
  consentRef.current = consent;
  const lastHash = useRef(null);
  const [openDoc, setOpenDoc] = useState({ pre: false, contract: false });
  // Üye: kayıtlı adres / fatura bilgisiyle tek tıkla doldurma ve "Bu adresi kaydet" (varsayılan işaretsiz).
  const formRef = useRef(null);
  const pendingFill = useRef(null);
  const autoFilled = useRef(false);
  const [fillTick, setFillTick] = useState(0);
  const [pickedAddr, setPickedAddr] = useState('');
  const [saveAddr, setSaveAddr] = useState(false);
  const [saveInv, setSaveInv] = useState(false);
  const addresses = (me && saved?.addresses) || [];
  const savedInvoice = (me && saved?.invoice) || null;
  const fillFrom = useCallback((values, inv) => {
    pendingFill.current = { ...(pendingFill.current || {}), ...values };
    if (inv) setInvoice(inv);
    setFillTick((n) => n + 1);
  }, []);
  const pickAddress = useCallback((a) => {
    setPickedAddr(a.id);
    fillFrom({ name: a.name, phone: a.phone, city: a.city, district: a.district, address: a.address });
  }, [fillFrom]);
  const pickInvoice = useCallback((v) => fillFrom(v.invoice === 'kurumsal' ? { company: v.company, taxOffice: v.taxOffice, taxNo: v.taxNo } : {}, v.invoice), [fillFrom]);
  // Alanlar denetimsizdir (defaultValue): değerler forma doğrudan yazılır; kurumsal alanlar türü seçildikten sonra çizildiği
  // için yazma işi bir sonraki çizimden sonra yapılır. Ardından sözleşme önizlemesi için form durumu güncellenir.
  useEffect(() => {
    const el = formRef.current;
    const values = pendingFill.current;
    if (!el || !values) return;
    pendingFill.current = null;
    for (const [k, v] of Object.entries(values)) {
      const f = el.elements.namedItem(k);
      if (f && 'value' in f) f.value = v ?? '';
    }
    setForm(Object.fromEntries(new FormData(el)));
  }, [fillTick, invoice]);
  const legalCustomer = { name: form.name || '', phone: form.phone || '', email: form.email || '', city: form.city || '', district: form.district || '', address: form.address || '', invoice, company: form.company || '', taxOffice: form.taxOffice || '', taxNo: form.taxNo || '' };
  const legalSig = JSON.stringify({ items, coupon: q?.coupon || '', c: legalCustomer, t: legalTick });
  const legalReady = Boolean(ready && q?.ok && q.lines?.length && (q.forCoupon ?? '') === coupon);
  useEffect(() => {
    if (!legalReady) return;
    let live = true;
    const sig = legalSig;
    const t = setTimeout(() => {
      post('/api/shop/legal', { items, coupon: q.coupon || undefined, customer: legalCustomer }).then((r) => {
        if (!live) return;
        if (!r.ok) {
          setLegal({ sig, error: r.error || 'Sözleşme metni yüklenemedi.' });
          return;
        }
        // Müşteri onay verdikten sonra metin değiştiyse onay kaldırılır; güncel metni yeniden onaylaması gerekir.
        if (lastHash.current && lastHash.current !== r.hash && consentRef.current) {
          setConsent(false);
          setConsentReset(true);
        }
        lastHash.current = r.hash;
        setLegal({ sig, preInfo: r.preInfo, contract: r.contract, hash: r.hash });
      });
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [legalSig, legalReady]);
  const legalCurrent = legal && !legal.error && legal.sig === legalSig;
  // Form ilk kez çizildiğinde varsayılan kayıtlı adres ve kayıtlı fatura bilgisi doldurulur.
  const formShown = Boolean(open && ready && q?.ok && q.lines?.length && !q.lines.some((l) => !l.inStock));
  useEffect(() => {
    if (!formShown || autoFilled.current || !formRef.current) return;
    autoFilled.current = true;
    const def = addresses.find((a) => a.isDefault) || addresses[0];
    if (def) pickAddress(def);
    if (savedInvoice) pickInvoice(savedInvoice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formShown]);
  // Ölçüm: ödeme sayfası sepet tutarıyla açıldığında bir kez begin_checkout (onay yoksa gönderilmez).
  const checkoutTracked = useRef(false);
  useEffect(() => {
    if (checkoutTracked.current || !q?.ok || !q.lines?.length || q.lines.some((l) => !l.inStock)) return;
    checkoutTracked.current = true;
    trackItems('begin_checkout', q.lines.map((l) => gaItem({ sku: l.sku, name: l.name, price: l.price, qty: l.qty })), q.coupon ? { coupon: q.coupon } : {});
  }, [q]);
  if (!open) return <p className="pk-error" role="alert">Sipariş alımı şu an geçici olarak kapalı. Lütfen daha sonra tekrar deneyin.</p>;
  if (!ready || !q) return <p className="pk-meta">Sepetiniz yükleniyor…</p>;
  if (!q.ok) return <p className="pk-error" role="alert">{q.error}</p>;
  if (!q.lines.length) return <div className="pk-empty"><p>Sepetiniz boş.</p><a className="pk-btn" href="/">Ürünlere göz atın</a></div>;
  if (q.lines.some((l) => !l.inStock)) return <p className="pk-error">{q.lines.some((l) => l.quote) ? 'Sepetinizde fiyatı teklifle verilen ürün var.' : 'Sepetinizde stokta olmayan ürün var.'} <a href="/sepet">Sepete dönün</a>.</p>;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = Object.fromEntries(new FormData(e.currentTarget));
    if (!legalCurrent) {
      setBusy(false);
      setError('Sözleşme metni güncelleniyor; lütfen birkaç saniye sonra tekrar deneyin.');
      return;
    }
    const extra = me ? { saveAddress: saveAddr === true, saveInvoice: saveInv === true && invoice === 'kurumsal' } : {};
    const r = await post('/api/shop/order', { items, expectedTotal: q.total, coupon: q.coupon || undefined, legalHash: legal.hash, customer: { ...f, invoice, consent: consent === true }, ...extra });
    if (r.ok) {
      clearCart();
      window.location.href = r.url;
      return;
    }
    if (r.coupon) {
      // Kupon bu arada geçersizleşti: kupon kaldırılır, tutar yeniden hesaplanır, müşteri yeni tutarı görüp tekrar onaylar.
      setCoupon('');
      setBusy(false);
      setError(r.error);
      return;
    }
    if (r.legal) {
      // Metin bu arada değişti (ör. satıcı bilgisi ya da fiyat güncellendi): yeniden yüklenir, müşteri tekrar onaylar.
      setConsent(false);
      setForm(f);
      setLegalTick((n) => n + 1);
      setBusy(false);
      setError(r.error);
      return;
    }
    if (r.refresh) {
      window.location.href = '/sepet?guncellendi=1';
      return;
    }
    setBusy(false);
    setError(r.error || 'Sipariş oluşturulamadı.');
  }

  const submitOff = busy || (q.forCoupon ?? '') !== coupon || !legalCurrent;
  return (
    <div className="pk-checkout">
      <form
        id="pk-checkout-form"
        ref={formRef}
        className="pk-form"
        onSubmit={submit}
        onInput={(e) => setForm(Object.fromEntries(new FormData(e.currentTarget)))}
        onChange={(e) => setForm(Object.fromEntries(new FormData(e.currentTarget)))}
      >
        <h2>Teslimat bilgileri</h2>
        {addresses.length > 0 && (
          <fieldset className="pk-savedaddr">
            <legend>Kayıtlı adreslerim</legend>
            <ul>
              {addresses.map((a) => (
                <li key={a.id}>
                  <button type="button" className={`pk-savedaddr-btn ${pickedAddr === a.id ? 'is-on' : ''}`} aria-pressed={pickedAddr === a.id} onClick={() => pickAddress(a)}>
                    <strong>{a.name}</strong>{a.isDefault && <small> · Varsayılan</small>}
                    <span>{a.district} / {a.city} · {a.address.length > 60 ? `${a.address.slice(0, 60)}…` : a.address}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="pk-meta">Seçtiğiniz adres aşağıdaki alanlara yazılır; değiştirebilirsiniz. <a href="/hesap#adreslerim">Adreslerimi düzenle</a></p>
          </fieldset>
        )}
        <label>Ad soyad<input name="name" autoComplete="name" required minLength={3} maxLength={120} defaultValue={me?.name || ''} /></label>
        <label>Cep telefonu<input name="phone" type="tel" autoComplete="tel" inputMode="tel" required placeholder="05XX XXX XX XX" /></label>
        <label>E-posta<input name="email" type="email" autoComplete="email" required defaultValue={me?.email || ''} /></label>
        <CartRemind enabled={remind} email={form.email} items={items} />
        <label>İl
          <select name="city" required defaultValue="">
            <option value="" disabled>Seçin</option>
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>İlçe<input name="district" autoComplete="address-level2" required maxLength={60} /></label>
        <label>Açık adres<textarea name="address" autoComplete="street-address" required minLength={10} maxLength={400} rows={3} placeholder="Mahalle, cadde/sokak, bina ve daire numarası" /></label>
        {me && (
          <label className="pk-check"><input type="checkbox" checked={saveAddr} onChange={(e) => setSaveAddr(e.target.checked)} /> Bu adresi hesabıma kaydet</label>
        )}
        <label>Sipariş notu (isteğe bağlı)<textarea name="note" maxLength={500} rows={2} /></label>

        <h2>Fatura</h2>
        {savedInvoice && <p className="pk-meta"><button type="button" className="pk-link" onClick={() => pickInvoice(savedInvoice)}>Kayıtlı fatura bilgimi kullan</button> ({savedInvoice.invoice === 'kurumsal' ? savedInvoice.company : 'Bireysel'})</p>}
        <div className="pk-radios" role="radiogroup" aria-label="Fatura türü">
          <label className="pk-check"><input type="radio" name="invoiceType" checked={invoice === 'bireysel'} onChange={() => setInvoice('bireysel')} /> Bireysel (teslimat adresine)</label>
          <label className="pk-check"><input type="radio" name="invoiceType" checked={invoice === 'kurumsal'} onChange={() => setInvoice('kurumsal')} /> Kurumsal</label>
        </div>
        {invoice === 'kurumsal' && (
          <>
            <label>Firma unvanı<input name="company" required maxLength={160} /></label>
            <label>Vergi dairesi<input name="taxOffice" required maxLength={80} /></label>
            <label>Vergi numarası<input name="taxNo" inputMode="numeric" required pattern="[0-9]{10,11}" /></label>
            {me && <label className="pk-check"><input type="checkbox" checked={saveInv} onChange={(e) => setSaveInv(e.target.checked)} /> Bu fatura bilgisini hesabıma kaydet</label>}
          </>
        )}

        <h2>Ödeme</h2>
        <p className="pk-paynote"><strong>Havale / EFT.</strong> Siparişiniz oluşunca banka hesap bilgilerimiz ve sipariş numaranız gösterilir. Ödemeyi yaparken açıklamaya sipariş numarasını yazmanız yeterlidir.</p>
        <SafePay seller={seller || undefined} />
        <ol className="pk-steps" aria-label="Havale ile sipariş nasıl tamamlanır">
          <li><strong>Siparişi oluşturun.</strong> Sipariş numaranız ve şirket banka hesaplarımız gösterilir.</li>
          <li><strong>Havale / EFT yapın.</strong> Açıklamaya sipariş numaranızı yazın.</li>
          <li><strong>Kargoya verilir.</strong> Ödeme hesabımıza geçince siparişiniz hazırlanır; durumunu sipariş sayfanızdan izlersiniz.</li>
        </ol>
        <h2>Ön bilgilendirme ve sözleşme</h2>
        <p className="pk-meta">Aşağıdaki metinler bu siparişin satıcı, alıcı, ürün, kargo ve tutar bilgileriyle doldurulmuştur; bilgilerinizi değiştirdiğinizde güncellenir. Onayladığınız metin siparişinizle birlikte saklanır ve sipariş onayı e-postanızla size gönderilir.</p>
        {legal?.error && <p className="pk-error" role="alert">{legal.error}</p>}
        {!legal && <p className="pk-meta">Sözleşme metni hazırlanıyor…</p>}
        {legal && !legal.error && (
          <div className={`pk-legal-docs ${legalCurrent ? '' : 'is-stale'}`} aria-busy={!legalCurrent}>
            <details id="pk-doc-pre" className="pk-legal-panel" open={openDoc.pre} onToggle={(e) => { const v = e.currentTarget.open; setOpenDoc((d) => (d.pre === v ? d : { ...d, pre: v })); }}>
              <summary>Ön bilgilendirme formu (siparişinize özel)</summary>
              <div className="pk-legal" dangerouslySetInnerHTML={{ __html: nbspTL(legal.preInfo) }} />
            </details>
            <details id="pk-doc-contract" className="pk-legal-panel" open={openDoc.contract} onToggle={(e) => { const v = e.currentTarget.open; setOpenDoc((d) => (d.contract === v ? d : { ...d, contract: v })); }}>
              <summary>Mesafeli satış sözleşmesi (siparişinize özel)</summary>
              <div className="pk-legal" dangerouslySetInnerHTML={{ __html: nbspTL(legal.contract) }} />
            </details>
          </div>
        )}
        {consentReset && !consent && <p className="pk-error" role="alert">Bilgileriniz değiştiği için sözleşme metni güncellendi; lütfen güncel metni kontrol edip yeniden onaylayın.</p>}
        <label className="pk-check pk-consent">
          <input type="checkbox" name="consent" required checked={consent} disabled={!legalCurrent && !consent} onChange={(e) => { setConsent(e.target.checked); if (e.target.checked) setConsentReset(false); }} />
          <span>
            Yukarıdaki, siparişime özel{' '}
            <a href="#pk-doc-pre" onClick={() => setOpenDoc((d) => ({ ...d, pre: true }))}>ön bilgilendirme formunu</a> ve{' '}
            <a href="#pk-doc-contract" onClick={() => setOpenDoc((d) => ({ ...d, contract: true }))}>mesafeli satış sözleşmesini</a> okudum, onaylıyorum. Siparişi tamamladığımda ödeme yükümlülüğü altına girdiğimi biliyorum.
          </span>
        </label>
        <p className="pk-meta">Kişisel verileriniz siparişinizin teslimi ve faturalandırılması için işlenir. Ayrıntılar: <a href="/kvkk" target="_blank">KVKK aydınlatma metni</a>.</p>
        {error && <p className="pk-error" role="alert">{error}</p>}
        <button disabled={submitOff}>{busy ? 'Sipariş oluşturuluyor…' : 'Siparişi tamamla'}</button>
      </form>
      <aside className="pk-summary-box">
        <h2>Sipariş özeti</h2>
        <Lines q={q} editable={false} />
        <form
          className="pk-coupon"
          onSubmit={(e) => {
            e.preventDefault();
            setError('');
            setCoupon(code.trim());
          }}
        >
          <label htmlFor="pk-coupon-code">Kupon kodu</label>
          <div className="pk-coupon-row">
            <input id="pk-coupon-code" value={code} maxLength={30} autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => setCode(e.target.value)} />
            <button type="submit" disabled={!code.trim()}>Uygula</button>
          </div>
          {coupon && q.coupon && <p className="pk-coupon-ok" role="status">{q.coupon} kodu uygulandı. <button type="button" className="pk-link" onClick={() => { setCoupon(''); setCode(''); }}>Kaldır</button></p>}
          {coupon && q.couponError && <p className="pk-error" role="alert">{q.couponError} Kupon uygulanmadı; aşağıdaki toplam indirimsizdir. <button type="button" className="pk-link" onClick={() => { setCoupon(''); setCode(''); }}>Temizle</button></p>}
        </form>
        <Totals q={q} />
        {/* Özetteki düğme soldaki sipariş formunu gönderir (form özniteliği): eksik alan ya da onay varsa tarayıcı o alana götürür. */}
        {error && <p className="pk-error pk-summary-error">{error}</p>}
        <button type="submit" form="pk-checkout-form" className="pk-btn pk-summary-submit" disabled={submitOff}>{busy ? 'Sipariş oluşturuluyor…' : 'Siparişi tamamla'}</button>
        <Carriers logos={logos} />
        <a href="/sepet" className="pk-link">Sepeti düzenle</a>
      </aside>
    </div>
  );
}
