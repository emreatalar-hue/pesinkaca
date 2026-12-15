// Ek paket gerektirmeyen küçük SMTP istemcisi: SSL (465) ya da STARTTLS (587), AUTH LOGIN, UTF-8 düz metin e-posta
// (html verilirse multipart/alternative: düz metin + HTML).
// Ayarlar ortamdan: SMTP_HOST, SMTP_PORT (465), SMTP_USER, SMTP_PASS, SMTP_FROM (varsayılan SMTP_USER),
// SMTP_FROM_NAME (gönderenin görünen adı, varsayılan "Peşinkaça"; boş bırakılırsa yalnız adres yazılır).
// Müşteri e-postaları gönderen adresini `from` ile verir (MUSTERI_EPOSTA_GONDEREN, bkz. lib/customer-mail-tasks.js).
import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';

export const mailConfigured = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64');
// RFC 2047: kodlanmış her parça en fazla 75 karakter olmalı; konu 20'şer karakterlik parçalara bölünür (UTF-8 karakter ortasından bölünmez).
const encodeHeader = (s) => {
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const chars = Array.from(s);
  const parts = [];
  for (let i = 0; i < chars.length; i += 20) parts.push(`=?UTF-8?B?${b64(chars.slice(i, i + 20).join(''))}?=`);
  return parts.join('\r\n ');
};
const cleanAddr = (s) => String(s || '').replace(/[\r\n<>]/g, '').trim();
// Yanıt adresi müşteriden gelir: yalnızca tek ve düz bir e-posta adresiyse başlığa yazılır.
export const plainAddr = (s) => {
  const a = String(s || '').trim();
  return /^[^\s@,;:"<>()[\]\\]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/i.test(a) ? a : null;
};

/** Görünen ad: satır sonu, tırnak ve köşeli ayraç atılır, en çok 60 karakter. */
export const cleanName = (s) => String(s ?? '').replace(/[\r\n"<>\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
export const senderName = (env = process.env) => cleanName(env.SMTP_FROM_NAME ?? 'Peşinkaça');
/** From başlığı: görünen ad varsa `Ad <adres>` (Türkçe karakterli ad RFC 2047 ile kodlanır). */
export function fromHeader(addr, name) {
  const a = cleanAddr(addr);
  const n = cleanName(name);
  if (!n) return a;
  return `${/^[\x20-\x7e]*$/.test(n) ? `"${n}"` : encodeHeader(n)} <${a}>`;
}

const b64body = (s) => b64(s).replace(/.{1,76}/g, '$&\r\n');

/** RFC 5322 ileti metni (gövde base64, 76 karakterlik satırlar). html verilirse multipart/alternative. */
export function buildMessage({ from, fromName, to, subject, text, html, replyTo, date = new Date() }) {
  const boundary = html ? `pk-${randomBytes(12).toString('hex')}` : '';
  const body = html
    ? [
        `--${boundary}`,
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        b64body(text),
        `--${boundary}`,
        'Content-Type: text/html; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        b64body(html),
        `--${boundary}--`,
        '',
      ].join('\r\n')
    : b64body(text);
  const host = cleanAddr(from).split('@')[1] || 'localhost';
  replyTo = plainAddr(replyTo);
  const headers = [
    `From: ${fromHeader(from, fromName)}`,
    `To: ${[].concat(to).map(cleanAddr).join(', ')}`,
    replyTo ? `Reply-To: ${cleanAddr(replyTo)}` : null,
    `Subject: ${encodeHeader(String(subject).replace(/[\r\n]/g, ' '))}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomBytes(12).toString('hex')}@${host}>`,
    'MIME-Version: 1.0',
    ...(html ? [`Content-Type: multipart/alternative; boundary="${boundary}"`] : ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64']),
  ].filter(Boolean);
  return `${headers.join('\r\n')}\r\n\r\n${body}`;
}

function session(socket) {
  let buf = '';
  let waiter = null;
  let failed = null;
  const pump = () => {
    if (!waiter) return;
    // Çok satırlı yanıt "250-..." satırlarıyla sürer, "250 ..." ile biter.
    const lines = buf.split('\r\n');
    for (let i = 0; i < lines.length - 1; i++) {
      if (/^\d{3} /.test(lines[i]) || /^\d{3}$/.test(lines[i])) {
        const reply = lines.slice(0, i + 1).join('\n');
        buf = lines.slice(i + 1).join('\r\n');
        const w = waiter;
        waiter = null;
        w.resolve({ code: Number(lines[i].slice(0, 3)), text: reply });
        return;
      }
    }
  };
  const onData = (d) => {
    buf += d.toString('utf8');
    pump();
  };
  const onErr = (e) => {
    failed = e;
    if (waiter) waiter.reject(e);
  };
  socket.on('data', onData);
  socket.on('error', onErr);
  socket.on('close', () => onErr(new Error('SMTP bağlantısı kapandı.')));
  const read = () =>
    new Promise((resolve, reject) => {
      if (failed) return reject(failed);
      waiter = { resolve, reject };
      pump();
    });
  const cmd = async (line, ok) => {
    if (line !== null) socket.write(`${line}\r\n`);
    const r = await read();
    if (!ok.includes(r.code)) throw new Error(`SMTP ${r.code}: ${r.text.split('\n').pop().slice(4, 160)}`);
    return r;
  };
  const detach = () => {
    socket.off('data', onData);
    socket.off('error', onErr);
    socket.removeAllListeners('close');
  };
  return { cmd, detach };
}

/** E-posta gönderir. Hata olursa istisna fırlatır. */
export async function sendMail({ to, subject, text, html, replyTo, from: fromOverride }) {
  const e = process.env;
  if (!mailConfigured()) throw new Error('SMTP ayarları eksik (SMTP_HOST, SMTP_USER, SMTP_PASS).');
  const host = e.SMTP_HOST;
  const port = Number(e.SMTP_PORT || 465);
  const from = plainAddr(fromOverride) || e.SMTP_FROM || e.SMTP_USER;
  const timeout = 30_000;
  const connect = () =>
    new Promise((resolve, reject) => {
      const s = port === 465 ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
      s.setTimeout(timeout, () => s.destroy(new Error('SMTP zaman aşımı.')));
      s.once(port === 465 ? 'secureConnect' : 'connect', () => resolve(s));
      s.once('error', reject);
    });
  let socket = await connect();
  try {
    let s = session(socket);
    await s.cmd(null, [220]);
    let ehlo = await s.cmd('EHLO pesinkaca.com', [250]);
    if (port !== 465) {
      if (!/STARTTLS/i.test(ehlo.text)) throw new Error('SMTP sunucusu STARTTLS desteklemiyor; şifresiz gönderilmez.');
      await s.cmd('STARTTLS', [220]);
      s.detach();
      socket.on('error', () => {}); // TLS katmanı kendi hatasını bildirir; alttaki soket hatası işçiyi düşürmesin
      socket = await new Promise((resolve, reject) => {
        const t = tls.connect({ socket, servername: host }, () => resolve(t));
        t.once('error', reject);
      });
      socket.setTimeout(timeout, () => socket.destroy(new Error('SMTP zaman aşımı.')));
      s = session(socket);
      ehlo = await s.cmd('EHLO pesinkaca.com', [250]);
    }
    // Kullanıcı adı ve parola hiçbir zaman günlüğe ya da hata iletisine yazılmaz (hata metni yalnızca sunucu yanıtıdır).
    if (/^250[ -]AUTH\b(?!.*\bLOGIN\b).*\bPLAIN\b/im.test(ehlo.text)) {
      await s.cmd(`AUTH PLAIN ${b64(`\0${e.SMTP_USER}\0${e.SMTP_PASS}`)}`, [235]);
    } else {
      await s.cmd('AUTH LOGIN', [334]);
      await s.cmd(b64(e.SMTP_USER), [334]);
      await s.cmd(b64(e.SMTP_PASS), [235]);
    }
    await s.cmd(`MAIL FROM:<${cleanAddr(from)}>`, [250]);
    for (const r of [].concat(to)) await s.cmd(`RCPT TO:<${cleanAddr(r)}>`, [250, 251]);
    await s.cmd('DATA', [354]);
    // Nokta ile başlayan satırlar çiftlenir (base64 gövdede olmaz, başlıklar için güvence).
    const msg = buildMessage({ from, fromName: senderName(e), to, subject, text, html, replyTo }).replace(/\r\n\./g, '\r\n..');
    await s.cmd(`${msg}\r\n.`, [250]);
    await s.cmd('QUIT', [221]).catch(() => {});
  } finally {
    socket.destroy();
  }
}
