// Sipariş durumlarının TEK kaynağı (Emre'nin kararı, 2026-12-28; saf modül: veritabanına dokunmaz, istemci paketine de girer).
// Durum listesi, gruplar, panel ve müşteri adları, ödeme/kargo/teslim bayrakları, takip adımı, izinli geçişler ve hangi
// geçişte müşteriye hangi e-postanın gideceği burada tanımlanır. lib/shop-rules.js STATUS, lib/order-flow.js, lib/order-steps.js,
// e-posta kuralları (lib/customer-mail.js) ve SQL parametreleri buradan üretilir; başka yerde sabit durum listesi yazılmaz.
//
// Bayraklar:
//  paid      true: bu duruma geçiş ödemeyi alınmış yazar (payment_status 'odendi', paid_at) · false: ödeme bekleniyor'a geri alır
//            ('bekliyor') · null: ödeme durumunu değiştirmez (beklemede, onay bekleyen durumlar, iptal).
//  needsPaid bu duruma yalnız ödemesi alınmış (payment_status = 'odendi') sipariş geçebilir (kargo, teslim, mağazada hazır).
//  unpaidOnly bu duruma yalnız ödemesi alınmamış sipariş geçebilir (onay bekliyor, telefon onayı).
//  shipped   kargoya / sevke verildi · delivered teslim edildi (yorum yazılabilir, teşekkür e-postası) · closed iptal ya da iade.
//  pickup    mağazadan teslim (yalnız müşteriyle anlaşmalı elden teslimde; sepet ve sözleşme değişmez).
//  step      sipariş sayfasındaki adım (0 sipariş alındı, 1 ödeme alındı / hazırlanıyor, 2 kargoda / teslime hazır, 3 teslim);
//            null: ödemeye göre (beklemede) ya da adım yok (iptal, iade).
//  mail      bu duruma geçişte kuyruğa alınan müşteri e-postası türü (order_mails.kind). Ödemeyi ilk kez alınmış yazan geçişte
//            ayrıca 'odeme-alindi' e-postası gider (mailKindFor). Diğer ara durumlar e-posta göndermez; yalnız sipariş sayfasında görünür.
//  receipt   müşteri bu durumda havale dekontu yükleyebilir ve sayfasında ödeme bilgileri görünür.

export const STATUS_GROUPS = [
  { id: 'bekleyen', label: 'Bekleyen Siparişler' },
  { id: 'tamamlanan', label: 'Tamamlanmış Siparişler' },
  { id: 'iptal', label: 'İptal Edilmiş Siparişler' },
];

const D = (group, admin, customer, f = {}) => ({
  group,
  admin,
  customer,
  paid: f.paid ?? null,
  needsPaid: Boolean(f.needsPaid),
  unpaidOnly: Boolean(f.unpaidOnly),
  shipped: Boolean(f.shipped),
  delivered: Boolean(f.delivered),
  closed: Boolean(f.closed),
  pickup: Boolean(f.pickup),
  step: f.step ?? null,
  mail: f.mail || null,
  receipt: Boolean(f.receipt),
  note: f.note || '',
});

/** Durumlar: yönetici panelindeki sıra da budur (grup içinde). Eski beş kod (odeme-bekleniyor, odeme-alindi, kargoda, teslim-edildi, iptal) aynen korunur. */
export const ORDER_STATUSES = {
  'odeme-bekleniyor': D('bekleyen', 'Ödeme Bekleniyor', 'Ödeme bekleniyor', { paid: false, step: 0, receipt: true }),
  'onay-bekliyor': D('bekleyen', 'Onay Bekliyor', 'Onay bekliyor', { unpaidOnly: true, step: 0, receipt: true }),
  'telefon-onayi': D('bekleyen', 'Telefon Onayı Alınacak', 'Onay bekliyor', { unpaidOnly: true, step: 0, receipt: true }),
  onaylandi: D('bekleyen', 'Onaylandı', 'Onaylandı', { paid: true, step: 1 }),
  uretimde: D('bekleyen', 'Üretim Sürecinde', 'Üretim sürecinde', { paid: true, step: 1 }),
  montajda: D('bekleyen', 'Montaj Sürecinde', 'Montaj sürecinde', { paid: true, step: 1 }),
  tedarikte: D('bekleyen', 'Tedarik Sürecinde', 'Tedarik sürecinde', { paid: true, step: 1 }),
  beklemede: D('bekleyen', 'Sipariş Beklemeye Alındı', 'Beklemeye alındı', {}),
  'odeme-alindi': D('bekleyen', 'Sipariş Hazırlanıyor', 'Ödeme alındı, hazırlanıyor', { paid: true, step: 1 }),
  'magazada-hazir': D('tamamlanan', 'Mağazadan Teslime Hazır', 'Mağazadan teslime hazır', { paid: true, needsPaid: true, pickup: true, step: 2, note: 'yalnız müşteriyle anlaşmalı elden teslimde' }),
  kargoda: D('tamamlanan', 'Kargoya Verildi', 'Kargoya verildi', { paid: true, needsPaid: true, shipped: true, step: 2, mail: 'kargoda' }),
  dagitimda: D('tamamlanan', 'Dağıtıma Çıktı', 'Dağıtıma çıktı', { paid: true, needsPaid: true, shipped: true, step: 2 }),
  'sevk-edildi': D('tamamlanan', 'Sevk Edildi', 'Sevk edildi', { paid: true, needsPaid: true, shipped: true, step: 2, mail: 'kargoda' }),
  'teslim-edildi': D('tamamlanan', 'Teslim Edildi', 'Teslim edildi', { paid: true, needsPaid: true, delivered: true, step: 3, mail: 'teslim-edildi' }),
  'magazadan-teslim': D('tamamlanan', 'Mağazadan Teslim Edildi', 'Mağazadan teslim edildi', { paid: true, needsPaid: true, delivered: true, pickup: true, step: 3, mail: 'teslim-edildi', note: 'yalnız müşteriyle anlaşmalı elden teslimde' }),
  iptal: D('iptal', 'İptal Edildi', 'İptal edildi', { closed: true, mail: 'iptal' }),
  'iade-edildi': D('iptal', 'İade Edildi', 'İade edildi', { closed: true, mail: 'iade' }),
};

export const STATUS_CODES = Object.keys(ORDER_STATUSES);
export const statusDef = (s) => (Object.prototype.hasOwnProperty.call(ORDER_STATUSES, s) ? ORDER_STATUSES[s] : null);
export const isStatus = (s) => Boolean(statusDef(s));
export const isGroup = (g) => STATUS_GROUPS.some((x) => x.id === g);
/** Panel süzgeci ?grup=odeme: ödemesi alınmamış, ödeme ya da onay bekleyen siparişler (dekont yüklenebilen durumlar). */
export const PAY_WAIT_FILTER = { id: 'odeme', label: 'Ödemesi beklenenler' };
const codes = (fn) => STATUS_CODES.filter((s) => fn(ORDER_STATUSES[s], s));

/** Müşteriye görünen adlar (sipariş sayfası, Hesabım, satıcı bildirimi). */
export const CUSTOMER_LABELS = Object.fromEntries(STATUS_CODES.map((s) => [s, ORDER_STATUSES[s].customer]));
/** Yönetici panelindeki adlar. */
export const ADMIN_LABELS = Object.fromEntries(STATUS_CODES.map((s) => [s, ORDER_STATUSES[s].admin]));
export const customerLabel = (s) => statusDef(s)?.customer || String(s || '');
export const adminLabel = (s) => statusDef(s)?.admin || String(s || '');
export const groupOf = (s) => statusDef(s)?.group || null;
export const groupStatuses = (g) => codes((d) => d.group === g);

// SQL parametreleri ve denetimler için listeler (status = ANY($n)).
export const PAID_STATUSES = codes((d) => d.paid === true);
export const SHIPPED_STATUSES = codes((d) => d.shipped);
export const DELIVERED_STATUSES = codes((d) => d.delivered);
export const CLOSED_STATUSES = codes((d) => d.closed);
export const RECEIPT_STATUSES = codes((d) => d.receipt);
/** Ciro, müşteri harcaması ve popülerlik sayımına girmeyen durumlar (iptal ve iade). */
export const NOT_SOLD_STATUSES = CLOSED_STATUSES;
/** Kupon kullanım sayımına girmeyen durumlar: yalnız iptal (iade edilen siparişin kuponu kullanılmış sayılır). */
export const COUPON_FREE_STATUSES = codes((d, s) => s === 'iptal');
/** Yalnız iki teslim durumunda yorum yazılır; teslimdeki tek teşekkür e-postası türü 'teslim-edildi'dir. */
export const isDelivered = (s) => Boolean(statusDef(s)?.delivered);
export const isShipped = (s) => Boolean(statusDef(s)?.shipped);
export const isClosed = (s) => Boolean(statusDef(s)?.closed);
export const acceptsReceipt = (s) => Boolean(statusDef(s)?.receipt);
/** Ödenmiş ve iptal/iade olmayan siparişe gönderi takip bilgisi eklenebilir. */
export const canEditTracking = (s, paymentStatus) => paymentStatus === 'odendi' && isStatus(s) && !isClosed(s);

/** Müşteri e-postası türleri (order_mails.kind) ve paneldeki adları. */
export const MAIL_KINDS = ['onay', 'hatirlatma', 'odeme-alindi', 'kargoda', 'teslim-edildi', 'iptal', 'iade'];
export const MAIL_KIND_LABEL = {
  onay: 'Sipariş onayı',
  hatirlatma: 'Ödeme hatırlatma',
  'odeme-alindi': 'Ödeme alındı',
  kargoda: 'Kargoya verildi',
  'teslim-edildi': 'Teslim edildi (teşekkür)',
  iptal: 'İptal',
  iade: 'İade edildi',
};
/** Durum değişikliğinde kuyruğa alınabilen türler. */
export const STATUS_MAIL_KINDS = ['odeme-alindi', ...new Set(STATUS_CODES.map((s) => ORDER_STATUSES[s].mail).filter(Boolean))];

/**
 * Geçiş izinli mi? from → to, paymentStatus: siparişin şu anki ödeme durumu ('odendi' | 'bekliyor' | 'iade' …).
 * Kurallar:
 *  - iade-edildi son durumdur. İptalden yalnız "Yeniden aç" (odeme-bekleniyor).
 *  - Teslim edilmiş siparişten (iki teslim durumu) yalnız iade-edildi'ye.
 *  - İade yalnız kargoya verilmiş ya da teslim edilmiş siparişte; iptal teslim ve iade dışındaki her durumdan.
 *  - Kargo / teslim / mağazada hazır durumlarına yalnız ödemesi alınmış sipariş geçer (sunucu 409 verir).
 *  - Kargo teslimi (teslim-edildi) yalnız kargo durumlarından; mağazadan teslim yalnız "Mağazadan Teslime Hazır"dan.
 *  - Kargoya verilmiş sipariş hazırlık durumlarına geri alınmaz (kargo durumları arasında, teslim, iade ya da iptal).
 *  - Onay bekleyen durumlara yalnız ödemesi alınmamış sipariş geçer.
 */
export function canMove(from, to, paymentStatus) {
  const a = statusDef(from);
  const b = statusDef(to);
  if (!a || !b || from === to) return false;
  if (from === 'iade-edildi') return false;
  if (from === 'iptal') return to === 'odeme-bekleniyor';
  if (a.delivered) return to === 'iade-edildi';
  if (to === 'iade-edildi') return a.shipped && paymentStatus === 'odendi';
  if (to === 'iptal') return true;
  const paid = paymentStatus === 'odendi';
  if (b.needsPaid && !paid) return false;
  if (b.unpaidOnly && paid) return false;
  if (to === 'teslim-edildi') return a.shipped;
  if (to === 'magazadan-teslim') return from === 'magazada-hazir';
  if (a.shipped) return b.shipped;
  return true;
}

/** Geçiş neden reddedildi? (panelde ve 409 yanıtında gösterilen kısa açıklama) */
export function moveProblem(from, to, paymentStatus) {
  if (canMove(from, to, paymentStatus)) return '';
  const b = statusDef(to);
  if (b?.needsPaid && paymentStatus !== 'odendi' && !isClosed(from) && !isDelivered(from)) return 'Ödemesi alınmamış sipariş bu duruma alınamaz; önce ödemeyi alınmış olarak işaretleyin.';
  return 'Bu durum değişikliği yapılamaz. Sayfayı yenileyin.';
}

/** from durumundan gidilebilecek durumlar (panel listesi). */
export const nextStatuses = (from, paymentStatus) => STATUS_CODES.filter((s) => canMove(from, s, paymentStatus));

/**
 * Ödenmemiş siparişi ödemeyi alınmış yazan bir duruma alırken paneldeki uyarı (onay penceresinde de aynı metin).
 * mail: "Bildirim seçenekleri"ndeki E-Posta kutusu işaretli mi (kaldırılmışsa müşteriye e-posta gitmez).
 */
export const paidWarning = (mail) =>
  `Bu durum ödemeyi alınmış olarak kaydeder (${mail ? `müşteriye "${MAIL_KIND_LABEL['odeme-alindi']}" e-postası gider` : 'müşteriye e-posta gönderilmez'}, muhasebeye aktarılır).`;
/** Durum adlarını virgülle birleştirir (panel metinleri). */
export const statusListText = (list, labelOf = (s) => ORDER_STATUSES[s]?.admin || s) => list.map(labelOf).join(', ');

/** Bu geçişte (bildirim açıksa) kuyruğa alınacak müşteri e-postası; yoksa null. */
export function mailKindFor(from, to, paymentStatus) {
  const b = statusDef(to);
  if (!b || from === to) return null;
  if (b.mail) return b.mail;
  // Ödemeyi ilk kez alınmış yazan geçiş (ör. Ödeme Bekleniyor → Onaylandı / Üretim Sürecinde / Sipariş Hazırlanıyor).
  if (b.paid === true && paymentStatus !== 'odendi') return 'odeme-alindi';
  return null;
}

/** Geçişten sonraki ödeme durumu (setOrderStatus aynı kuralı SQL'de parametreyle uygular). */
export function paymentAfter(to, paymentStatus) {
  if (to === 'iade-edildi') return 'iade';
  const p = statusDef(to)?.paid;
  if (p === true) return 'odendi';
  if (p === false) return 'bekliyor';
  return paymentStatus;
}

/**
 * Müşteri e-postası kuyruktayken durum değiştiyse hâlâ geçerli mi? (lib/customer-mail.js mailDecision)
 * o: { status, payment_status }. payment_status yoksa (eski satır) durumun ödeme bayrağına bakılır.
 */
export function mailStillValid(kind, o) {
  const d = statusDef(o?.status);
  if (!d) return false;
  const paidNow = o.payment_status ? o.payment_status === 'odendi' : d.paid === true;
  if (kind === 'odeme-alindi') return paidNow && !d.closed;
  if (kind === 'kargoda') return d.shipped || d.delivered;
  if (kind === 'teslim-edildi') return d.delivered;
  if (kind === 'iptal') return o.status === 'iptal';
  if (kind === 'iade') return o.status === 'iade-edildi';
  return false;
}

// ---- Sipariş sayfasındaki adım çizelgesi ----
export const ORDER_STEPS = ['Sipariş alındı', 'Ödeme alındı', 'Kargoda', 'Teslim edildi'];
export const PICKUP_STEPS = ['Sipariş alındı', 'Ödeme alındı', 'Teslime hazır', 'Teslim edildi'];

/** Dönüş: { cancelled, refunded, steps: [{ label, state }] }. paid: beklemedeki siparişin adımını ödemeye göre belirler. */
export function orderSteps(status, { paid = false } = {}) {
  if (status === 'iptal') return { cancelled: true, steps: [] };
  if (status === 'iade-edildi') return { cancelled: false, refunded: true, steps: [] };
  const d = statusDef(status);
  const at = d?.step ?? (d && paid ? 1 : 0);
  const labels = d?.pickup ? PICKUP_STEPS : ORDER_STEPS;
  return { cancelled: false, steps: labels.map((label, i) => ({ label, state: i < at ? 'done' : i === at ? 'current' : 'todo' })) };
}

// ---- Gönderi takip bilgisi ----
export const TRACKING_URL_MAX = 300;
/** Yalnız https, boşluk/tırnak/köşeli ayraç içermeyen, en çok 300 karakterlik adres; değilse null. Boş metin '' (temizle). */
export function cleanTrackingUrl(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (s.length > TRACKING_URL_MAX || /[\s"'<>`\\]/.test(s)) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null;
    return u.href.length > TRACKING_URL_MAX ? null : u.href;
  } catch {
    return null;
  }
}
/** Takip numarası: harf, rakam, tire ve boşluk; en çok 60 karakter. */
export const cleanTrackingNo = (v) => String(v ?? '').replace(/[^\w\- ]/g, '').trim().slice(0, 60);

// ---- Operatör notları ----
export const NOTE_MAX = 1000;
/** Not metni: 1–1000 karakter (kontrol karakterleri atılır). Dönüş { value } ya da { error }. */
export function cleanOperatorNote(v) {
  const s = String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\r\n?/g, '\n').trim();
  if (!s) return { error: 'Not boş olamaz.' };
  if (s.length > NOTE_MAX) return { error: `Not en çok ${NOTE_MAX} karakter olabilir.` };
  return { value: s };
}
export const NOTE_CTX = (orderId) => `order_notes:${orderId}`;

/** Sabit SQL içine gömülecek liste ('a', 'b'); kodlar yalnız küçük harf ve tiredir (parametre kullanılamayan hazır sorgular için). */
export const sqlList = (list) => list.map((s) => { if (!/^[a-z-]+$/.test(s)) throw new Error('Geçersiz durum kodu'); return `'${s}'`; }).join(', ');
