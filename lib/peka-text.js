// PEKA metin yardımcıları (saf modül; hem sunucuda hem tarayıcıda kullanılır):
// - Hafif Markdown çözümleyici: yalnız paragraf, madde/numaralı liste, **kalın** ve [bağlantı](adres). Çıktı düz bir ağaçtır; tarayıcı
//   React öğeleriyle çizer (dangerouslySetInnerHTML yok), bu yüzden metindeki HTML hiçbir zaman HTML olarak işlenmez.
// - Bağlantı denetimi: site içi göreli adresler (/urun/…, /kategori/… — "//" ile başlayanlar değil) ve https adresleri; diğer her şey düz metin.
// - Modele giden metinden kişisel veri ayıklama (telefon, e-posta, T.C. kimlik no, IBAN, kart numarası).
// - "Gerçek biriyle görüşmek istiyorum" algısı, WhatsApp mesajı, görüşme no.

/** Bağlantı adresi güvenli mi? Dönüş: { href, external } ya da null. */
export function safeHref(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > 500 || /[\s"'<>\\`]/.test(s)) return null;
  if (s.startsWith('/') && !s.startsWith('//')) return { href: s, external: false };
  if (/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#][^\s]*)?$/i.test(s)) {
    try {
      const u = new URL(s);
      if (u.protocol !== 'https:' || u.username || u.password) return null;
      return { href: u.href, external: true };
    } catch {
      return null;
    }
  }
  return null;
}

/** Satır içi öğeler: [{ t: 'text', v }, { t: 'b', c: [...] }, { t: 'a', href, external, c: [...] }] */
export function parseInline(text, depth = 0) {
  const out = [];
  const s = String(text ?? '');
  const push = (v) => {
    if (!v) return;
    const last = out[out.length - 1];
    if (last && last.t === 'text') last.v += v;
    else out.push({ t: 'text', v });
  };
  let i = 0;
  while (i < s.length) {
    // **kalın**
    if (depth < 2 && s.startsWith('**', i)) {
      const end = s.indexOf('**', i + 2);
      if (end > i + 2) {
        out.push({ t: 'b', c: parseInline(s.slice(i + 2, end), depth + 1) });
        i = end + 2;
        continue;
      }
    }
    // [metin](adres)
    if (s[i] === '[' && depth < 2) {
      const close = s.indexOf('](', i + 1);
      const end = close > i ? s.indexOf(')', close + 2) : -1;
      if (close > i + 1 && end > close + 2 && !s.slice(i + 1, close).includes('[')) {
        const label = s.slice(i + 1, close);
        const link = safeHref(s.slice(close + 2, end));
        if (link) out.push({ t: 'a', href: link.href, external: link.external, c: parseInline(label, depth + 1) });
        else push(label);
        i = end + 1;
        continue;
      }
    }
    // Çıplak site içi ürün adresi (/urun/…) bağlantıya dönüşür.
    if (s.startsWith('/urun/', i) && (i === 0 || /[\s(]/.test(s[i - 1]))) {
      const m = /^\/urun\/[a-z0-9-]{1,200}/.exec(s.slice(i));
      if (m) {
        out.push({ t: 'a', href: m[0], external: false, c: [{ t: 'text', v: m[0] }] });
        i += m[0].length;
        continue;
      }
    }
    const next = s.slice(i + 1).search(/\*\*|\[|\/urun\//);
    const stop = next < 0 ? s.length : i + 1 + next;
    push(s.slice(i, stop));
    i = stop;
  }
  return out;
}

/**
 * Blok öğeler: [{ t: 'p', c }, { t: 'ul', items: [c, …] }, { t: 'ol', items }]. Başlık işaretleri (#) düz metne indirgenir,
 * kod bloğu işaretleri atılır. Boş satır paragrafı böler; tek satır sonu paragraf içinde { t: 'br' } olur.
 */
export function parseMarkdownLight(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').replace(/```[a-z]*\n?/gi, '').split('\n');
  const blocks = [];
  let para = [];
  let list = null;
  const flushPara = () => {
    if (para.length) {
      const c = [];
      para.forEach((l, n) => {
        if (n) c.push({ t: 'br' });
        c.push(...parseInline(l));
      });
      blocks.push({ t: 'p', c });
    }
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.replace(/^\s{0,3}#{1,6}\s+/, '').trimEnd();
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    const ol = /^\s*\d{1,2}[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      flushPara();
      const kind = ul ? 'ul' : 'ol';
      if (!list || list.t !== kind) {
        flushList();
        list = { t: kind, items: [] };
      }
      list.items.push(parseInline((ul || ol)[1]));
      continue;
    }
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }
    flushList();
    para.push(line.trim());
  }
  flushPara();
  flushList();
  return blocks;
}

/** Ağaçtaki düz metin (testler ve özetler için). */
export const blocksText = (blocks) =>
  blocks
    .map((b) => {
      const inl = (c) => c.map((x) => (x.t === 'text' ? x.v : x.t === 'br' ? '\n' : inl(x.c))).join('');
      return b.t === 'p' ? inl(b.c) : b.items.map(inl).join('\n');
    })
    .join('\n\n');

// ---------------------------------------------------------------- Kişisel veri ayıklama (modele gönderilen kopya)

const RX = [
  [/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, '[e-posta]'],
  [/\bTR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/gi, '[IBAN]'],
  [/\b(?:\d[ -]?){15,16}\b/g, '[kart no]'],
  [/(?<!\d)[1-9]\d{10}(?!\d)/g, '[kimlik no]'],
  [/(?:\+?90[\s-]?)?\(?0?5\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}(?!\d)/g, '[telefon]'],
  [/(?:\+?90[\s-]?)?\(?0?[2-4]\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}(?!\d)/g, '[telefon]'],
];
/** Telefon, e-posta, T.C. kimlik no, IBAN ve kart numarasını yer tutucuyla değiştirir (asıl metin şifreli saklanır). */
export function redactPii(text) {
  let s = String(text ?? '');
  for (const [re, rep] of RX) s = s.replace(re, rep);
  return s;
}

// ---------------------------------------------------------------- Temsilciye aktarma

const fold = (s) => String(s || '').toLocaleLowerCase('tr-TR').replace(/[ıi̇]/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');
const HUMAN = [
  /gercek (bir )?(biri|kisi|insan)/,
  /\b(musteri )?temsilci/,
  /\binsan(la|a)? (ile )?(gorus|konus)/,
  /\b(yetkili|satis danismani|operator)(le|yle|ya|a)? (gorus|konus|bagla)/,
  /canli destek/,
  /\bbot(la)? (degil|konusmak istemiyorum)/,
  /\b(real|human) (person|agent|human)/,
  /\btalk to (a )?(human|person|agent)/,
];
/** Müşteri gerçek bir kişiyle görüşmek istiyor mu (anahtar sözcükler; model ayrıca kendi karar verir). */
export const wantsHuman = (text) => HUMAN.some((re) => re.test(fold(text)));

/** Görüşme no: "P-" + 6 karakter (karışan harfler yok: 0/O, 1/I/L). */
const REF_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function makeRef(randomBytes) {
  const b = randomBytes(6);
  let s = 'P-';
  for (let i = 0; i < 6; i++) s += REF_ALPHABET[b[i] % REF_ALPHABET.length];
  return s;
}
export const validRef = (s) => typeof s === 'string' && /^P-[2-9A-HJKMNP-Z]{6}$/.test(s);

/** WhatsApp'a hazır mesaj: yalnız görüşme no (kişisel veri yok). */
export const handoffText = (ref) => `Merhaba, sitenizdeki PEKA yapay zekâ asistanıyla görüştüm; bir müşteri temsilcisiyle görüşmek istiyorum.${validRef(ref) ? ` Görüşme no: ${ref}` : ''}`;
