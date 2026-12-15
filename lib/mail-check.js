// E-posta ayar denetimi (yönetim paneli /admin/eposta): ortam değişkenlerinin tanımlı olup olmadığı (değerler gösterilmez),
// gönderen alan adının DNS kayıtları (MX, SPF, DMARC, isteğe bağlı DKIM), kuyruk özeti ve deneme e-postası.
import { promises as dns } from 'node:dns';
import { many } from './db.js';
import { mailConfigured, sendMail, plainAddr, senderName } from './mailer.js';
import { customerSender } from './customer-mail-tasks.js';

export const MAIL_ENV = [
  ['SMTP_HOST', 'Posta sunucusu adresi', true],
  ['SMTP_PORT', 'Port: 465 (SSL) ya da 587 (STARTTLS); boşsa 465', false],
  ['SMTP_USER', 'Posta kutusu kullanıcı adı (genellikle tam adres)', true],
  ['SMTP_PASS', 'Posta kutusu parolası', true],
  ['SMTP_FROM', 'Bildirim e-postalarının gönderen adresi; boşsa SMTP_USER', false],
  ['SMTP_FROM_NAME', 'Gönderenin görünen adı; boşsa "Peşinkaça"', false],
  ['MUSTERI_EPOSTA_GONDEREN', 'Müşteri e-postalarının gönderen adresi (tanımlı değilse müşteri e-postaları bekler)', true],
  ['MUSTERI_EPOSTA_YANIT', 'Müşterinin "yanıtla" dediğinde gidecek adres (isteğe bağlı)', false],
  ['SIPARIS_BILDIRIM_EPOSTA', 'Yeni sipariş, soru ve teklif bildirimlerinin gideceği adres(ler)', false],
  ['MAIL_DKIM_SELECTOR', 'DKIM seçicisi (DNS denetimi için, isteğe bağlı; posta sağlayıcınız söyler)', false],
];

/** Hangi değişkenin tanımlı olduğu; parola gibi değerler hiçbir zaman döndürülmez. */
export function envStatus(env = process.env) {
  return MAIL_ENV.map(([name, help, required]) => ({ name, help, required, set: Boolean(String(env[name] ?? '').trim()) }));
}

/** Müşteri e-postalarının gönderen adresi ve alan adı (DNS denetimi formdan değil, buradan alan adını alır). */
export function senderInfo(env = process.env) {
  const addr = plainAddr(env.MUSTERI_EPOSTA_GONDEREN) || plainAddr(env.SMTP_FROM) || plainAddr(env.SMTP_USER) || null;
  return { address: addr, domain: addr ? addr.split('@')[1].toLowerCase() : null, name: senderName(env) };
}

const withTimeout = (p, ms = 5000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('zaman aşımı')), ms))]);
const txt = async (name) => (await withTimeout(dns.resolveTxt(name))).map((parts) => parts.join(''));

/** Saf: TXT kayıtlarından SPF / DMARC / DKIM durumunu çıkarır. */
export function judgeDns({ mx = [], rootTxt = [], dmarcTxt = [], dkimTxt = null }) {
  const spf = rootTxt.filter((t) => /^v=spf1\b/i.test(t));
  const dmarc = dmarcTxt.filter((t) => /^v=DMARC1\b/i.test(t));
  return {
    mx: { ok: mx.length > 0, value: mx.map((m) => `${m.priority} ${m.exchange}`).join(', ') },
    spf: { ok: spf.length === 1, value: spf.join(' | '), note: spf.length > 1 ? 'Birden fazla SPF kaydı var; tek kayıtta birleştirilmeli.' : '' },
    dmarc: { ok: dmarc.length === 1, value: dmarc.join(' | ') },
    dkim: dkimTxt === null ? null : { ok: dkimTxt.some((t) => /p=[A-Za-z0-9+/=]{20,}/.test(t)), value: dkimTxt.join(' ').slice(0, 120) },
  };
}

export async function dnsReport(domain, selector = process.env.MAIL_DKIM_SELECTOR) {
  if (!domain || !/^[a-z0-9.-]{3,190}$/i.test(domain)) return null;
  const safe = async (fn) => {
    try {
      return await fn();
    } catch {
      return [];
    }
  };
  const sel = /^[a-z0-9._-]{1,63}$/i.test(String(selector || '')) ? selector : null;
  const [mx, rootTxt, dmarcTxt, dkimTxt] = await Promise.all([
    safe(() => withTimeout(dns.resolveMx(domain))),
    safe(() => txt(domain)),
    safe(() => txt(`_dmarc.${domain}`)),
    sel ? safe(() => txt(`${sel}._domainkey.${domain}`)) : Promise.resolve(null),
  ]);
  return { domain, selector: sel, ...judgeDns({ mx, rootTxt, dmarcTxt, dkimTxt }) };
}

/** Müşteri e-posta kuyruğu: türe ve duruma göre sayılar, son hatalar (adresler gizli). */
export async function mailQueueSummary() {
  const [byKind, errors] = await Promise.all([
    many("SELECT kind, status, count(*)::int AS n FROM order_mails WHERE created_at > now() - interval '30 days' GROUP BY kind, status ORDER BY kind, status"),
    many("SELECT m.kind, m.status, m.tries, m.last_error, m.created_at, o.order_no FROM order_mails m JOIN orders o ON o.id = m.order_id WHERE m.last_error IS NOT NULL ORDER BY m.id DESC LIMIT 10"),
  ]);
  return { byKind, errors };
}

const maskAddr = (msg) => String(msg ?? '').replace(/[^\s<>@]+@[^\s<>]+/g, '<adres>');

/** Deneme e-postası; müşteri e-postalarıyla aynı gönderen adresinden. */
export async function sendTestMail(to) {
  const addr = plainAddr(to);
  if (!addr) return { ok: false, error: 'Geçerli bir e-posta adresi yazın.' };
  if (!mailConfigured()) return { ok: false, error: 'SMTP ayarları eksik (SMTP_HOST, SMTP_USER, SMTP_PASS). Önce Easypanel\'de tanımlayın ve yeniden dağıtın.' };
  const { from, replyTo } = customerSender();
  const when = new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });
  try {
    await sendMail({
      to: addr,
      from,
      replyTo,
      subject: 'Peşinkaça deneme e-postası',
      text: `Bu ileti pesinkaca.com yönetim panelinden ${when} tarihinde gönderilen bir deneme e-postasıdır. Ulaştıysa e-posta ayarları çalışıyor.\n\nSpam klasörüne düştüyse alan adının SPF, DKIM ve DMARC kayıtlarını denetleyin.`,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `Gönderilemedi: ${maskAddr(err.message).slice(0, 200)}` };
  }
}
