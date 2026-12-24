// PEKA uç işlemleri (app/api/peka/[action]/route.js ince bir kabuktur; testler bu modülü doğrudan çağırır).
// Sıra: doğrulama → hız sınırı → konuşma → (sınır / bütçe kapısı) → model. IP adresi yalnız hız sınırı anahtarında kullanılır, saklanmaz.
import { rateLimit } from './security.js';
import { sellerInfo } from './shop.js';
import { waHref, telHref } from './contact.js';
import { quoteWhatsapp } from './quote-only.js';
import { handoffText, wantsHuman, redactInfo, REDACTED_NOTICE, setNeverNames } from './peka-text.js';
import { validateMessage, validateSupport, validConvToken } from './peka-rules.js';
import { LIMITS, budgetReached, dailyLimitUsd, pekaEnabled } from './peka-config.js';
import { WELCOME } from './peka-prompt.js';
import { runTurn, BUDGET_TEXT, TURNS_TEXT, FALLBACK_TEXT } from './peka-chat.js';
import * as S from './peka-store.js';

const SLOW = 'Çok sık mesaj gönderdiniz. Lütfen biraz bekleyip tekrar deneyin; acil sorularınız için WhatsApp ya da telefonla bize ulaşabilirsiniz.';

/** Temsilci düğmeleri: WhatsApp (WHATSAPP_NUMARA, yoksa SATICI_GSM; teklif düğmeleriyle aynı yardımcı) + telefon (SATICI_TELEFON). */
export function contacts(ref = '', seller = sellerInfo(), env = process.env) {
  const wa = waHref(quoteWhatsapp(seller, env), handoffText(ref));
  const tel = seller.phone ? telHref(seller.phone) : '';
  return { wa, tel, phone: seller.phone || '', hours: seller.hours || '' };
}

/** Tarayıcının panel için ihtiyaç duyduğu ayarlar (sayfa düzeni sunucuda verir). */
export const widgetConfig = (env = process.env) => (pekaEnabled(env) ? { enabled: true, welcome: WELCOME, maxChars: LIMITS.messageChars } : { enabled: false });

// Katalog markaları gizlemede ad sayılmaz ("Merhaba Stihl,"): saatte bir veritabanından yenilenir; okunamazsa yedek liste geçerli.
let brandsAt = 0;
export async function ensureBrandNames(now = Date.now()) {
  if (now - brandsAt < 3600_000) return;
  brandsAt = now;
  try {
    setNeverNames(await S.catalogBrands());
  } catch (err) {
    console.error('[peka] marka listesi okunamadı:', err.message);
  }
}

const spendApi = { today: () => S.spendOn(), add: (c) => S.addSpend(c) };

/**
 * Müşteri mesajı. emit(event, data) olayları tarayıcıya iletir. Dönüş: { status, error? } (hata, akış açılmadan önce JSON döner).
 * Olaylar: meta { cid?, ref }, delta { t }, status { text }, form { note }, handoff { wa, tel, phone }, budget, sources { list }, done, error { message }.
 */
export async function prepareMessage(body, ip) {
  if (!pekaEnabled()) return { status: 404, error: 'Asistan şu an kapalı.' };
  const v = validateMessage(body);
  if (v.error) return { status: 400, error: v.error };
  if (!(await rateLimit(`peka-msg10:${ip}`, ...LIMITS.ipMessages10m)) || !(await rateLimit(`peka-msgday:${ip}`, ...LIMITS.ipMessagesDay))) return { status: 429, error: SLOW };
  let conv = v.value.cid ? await S.findConversation(v.value.cid) : null;
  let token = null;
  if (!conv) ({ conv, token } = await S.createConversation(v.value.path));
  return { status: 200, value: v.value, conv, token };
}

export async function streamMessage({ value, conv, token }, emit, { fetchImpl = fetch, env = process.env } = {}) {
  await ensureBrandNames();
  emit('meta', { ...(token ? { cid: token } : {}), ref: conv.ref });
  const seller = sellerInfo();
  const c = contacts(conv.ref, seller, env);
  const handoff = async () => {
    await S.markHandoff(conv);
    emit('handoff', c);
  };
  if (conv.user_turns >= LIMITS.turns) {
    emit('handoff', c);
    emit('delta', { t: TURNS_TEXT });
    emit('done', { limit: 'turns' });
    return;
  }
  const history = (await S.messagesOf(conv, LIMITS.historyMessages)).filter((m) => !m.meta?.canned);
  // Kişisel veri gizlendiyse müşteriye not gösterilir; asıl metin (Türkiye'deki sunucumuzda) şifreli saklanır, modele gizlenmiş kopya gider.
  const red = redactInfo(value.text);
  if (red.changed) emit('redacted', { notice: REDACTED_NOTICE });
  await S.addMessage(conv, 'user', value.text, { meta: { ...(value.path ? { path: value.path } : {}), ...(red.changed ? { redacted: red.kinds } : {}) } });
  if (wantsHuman(value.text)) await handoff();
  // Bütçe kapısı: bugünkü harcama tavana ulaştıysa API çağrılmaz.
  if (budgetReached(await S.spendOn(), dailyLimitUsd(env))) {
    await S.markBudgetHit(conv);
    emit('budget', c);
    emit('delta', { t: BUDGET_TEXT });
    await S.addMessage(conv, 'assistant', BUDGET_TEXT, { meta: { canned: true, budget: true } });
    emit('done', { budget: true });
    return;
  }
  try {
    const r = await runTurn({ history, userText: value.text, emit: (e, d) => (e === 'budget' ? emit('budget', c) : emit(e, d)), spend: spendApi, seller, onHandoff: handoff, fetchImpl, env });
    await S.addMessage(conv, 'assistant', r.text, { meta: { ...r.meta, ...(r.meta.budget || r.meta.fallback ? { canned: true } : {}) }, cost: r.cost });
    if (r.meta.budget) await S.markBudgetHit(conv);
    emit('done', {});
  } catch (err) {
    console.error('[peka] yanıt üretilemedi:', err.message);
    // Yarıda kalan yanıt + hazır metin kaydedilir; tarayıcı da aynısını gösterir (akan metnin ardına hata metni).
    const partial = String(err.partial || '').trim();
    const text = partial ? `${partial}\n\n${FALLBACK_TEXT}` : FALLBACK_TEXT;
    await S.addMessage(conv, 'assistant', text, { meta: { canned: true, error: String(err.status || 'ag') } }).catch(() => {});
    emit('handoff', c);
    emit('error', { message: FALLBACK_TEXT });
  }
}

/** Konuşma geçmişi (sayfa değişince panel kaldığı yerden sürer). */
export async function history(cid, ip) {
  if (!pekaEnabled()) return { status: 404, error: 'Asistan şu an kapalı.' };
  if (!validConvToken(cid)) return { status: 400, error: 'Konuşma bulunamadı.' };
  if (!(await rateLimit(`peka-hist:${ip}`, ...LIMITS.ipHistory10m))) return { status: 429, error: SLOW };
  const conv = await S.findConversation(cid);
  if (!conv) return { status: 404, error: 'Konuşma bulunamadı.' };
  const msgs = await S.messagesOf(conv, 100);
  const budget = budgetReached(await S.spendOn(), dailyLimitUsd());
  return {
    status: 200,
    data: {
      ref: conv.ref,
      messages: msgs.map((m) => ({ role: m.role, text: m.text, ...(m.meta?.redacted ? { redacted: true } : {}), ...(m.meta?.sources ? { sources: m.meta.sources } : {}), ...(m.meta?.hosts ? { hosts: m.meta.hosts } : {}) })),
      handoff: Boolean(conv.handoff_at) || budget,
      support: Boolean(conv.support_at),
      budget,
      contacts: contacts(conv.ref),
      turnsLeft: Math.max(0, LIMITS.turns - conv.user_turns),
    },
  };
}

/** Sohbet içi destek formu: KVKK onayı zorunlu; kişisel veriler şifreli saklanır; satıcıya kişisel verisiz bildirim (lib/peka-tasks.js). */
export async function support(body, ip) {
  if (!pekaEnabled()) return { status: 404, error: 'Asistan şu an kapalı.' };
  if (typeof body.website === 'string' && body.website.trim() !== '') return { status: 200, data: { ok: true } };
  const v = validateSupport(body);
  if (v.error) return { status: 400, error: v.error };
  if (!(await rateLimit(`peka-destek:${ip}`, ...LIMITS.ipSupportHour))) return { status: 429, error: 'Çok fazla deneme yapıldı. Lütfen daha sonra tekrar deneyin.' };
  // Destek formu konuşma başlamadan da açılabilir ("Destek formu" düğmesi): konuşma yoksa yeni konuşma açılır, belirteci döner.
  let conv = v.value.cid ? await S.findConversation(v.value.cid) : null;
  let token = null;
  if (v.value.cid && !conv) return { status: 404, error: 'Konuşma bulunamadı. Sayfayı yenileyip tekrar deneyin.' };
  if (!conv) {
    const p = String(body.path || '').split(/[?#]/)[0];
    ({ conv, token } = await S.createConversation(/^\/[A-Za-z0-9/_.-]{0,200}$/.test(p) && !p.startsWith('//') ? p : ''));
  }
  const r = await S.createSupport(conv, v.value);
  const text = `Destek talebiniz alındı (talep no: ${r.id}). Ekibimiz en kısa sürede size dönüş yapacak. Teşekkür ederiz.`;
  await S.addMessage(conv, 'assistant', text, { meta: { canned: true, support: r.id } });
  return { status: 200, data: { ok: true, id: r.id, text, ...(token ? { cid: token, ref: conv.ref } : {}) } };
}

/** Panelde "Temsilciyle görüş" düğmesi: konuşma "temsilci istendi" olarak işaretlenir (yönetim listesi için). */
export async function markHuman(body, ip) {
  if (!pekaEnabled()) return { status: 404, error: 'Asistan şu an kapalı.' };
  if (!validConvToken(body?.cid)) return { status: 400, error: 'Konuşma bulunamadı.' };
  if (!(await rateLimit(`peka-hist:${ip}`, ...LIMITS.ipHistory10m))) return { status: 429, error: SLOW };
  const conv = await S.findConversation(body.cid);
  if (!conv) return { status: 404, error: 'Konuşma bulunamadı.' };
  await S.markHandoff(conv);
  return { status: 200, data: { ok: true } };
}
