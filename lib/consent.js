// Çerez izni (KVKK / çerez politikası): saf modül, hem tarayıcıda hem testlerde kullanılır.
// Zorunlu çerezler her zaman açıktır; analiz çerezleri varsayılan olarak KAPALIDIR ve yalnız açık onayla açılır.
// Tercih birinci taraf bir çerezde ("pk_consent") 6 ay saklanır. Biçim: "v1.a<0|1>.<unix saniye>" (ör. v1.a0.1765500000).
// Politika değişirse CONSENT_VERSION artırılır: eski sürümle verilen tercih geçersiz sayılır ve bant yeniden sorulur.

export const CONSENT_COOKIE = 'pk_consent';
export const CONSENT_VERSION = 1;
export const CONSENT_MAX_AGE = 183 * 24 * 3600; // ~6 ay (saniye)
export const CONSENT_EVENT = 'pk-consent';
export const CONSENT_OPEN_EVENT = 'pk-consent-open';

/** Varsayılan (tercih verilmemiş): yalnız zorunlu çerezler. */
export const DEFAULT_CONSENT = Object.freeze({ necessary: true, analytics: false, decided: false, at: 0 });

/** Çerez değerini üretir. */
export function serializeConsent({ analytics }, now = Date.now()) {
  return `v${CONSENT_VERSION}.a${analytics ? 1 : 0}.${Math.floor(now / 1000)}`;
}

/**
 * Çerez değerini çözer. Geçersiz, eski sürüm, gelecekteki ya da 6 aydan eski kayıt → DEFAULT_CONSENT (yeniden sorulur).
 * Dönüş: { necessary: true, analytics, decided, at } (at: milisaniye).
 */
export function parseConsent(value, now = Date.now()) {
  const m = /^v(\d+)\.a([01])\.(\d{1,12})$/.exec(String(value || '').trim());
  if (!m || Number(m[1]) !== CONSENT_VERSION) return DEFAULT_CONSENT;
  const at = Number(m[3]) * 1000;
  if (at > now + 5 * 60_000 || now - at > CONSENT_MAX_AGE * 1000) return DEFAULT_CONSENT;
  return { necessary: true, analytics: m[2] === '1', decided: true, at };
}

/** "a=1; pk_consent=v1...; b=2" gibi bir Cookie başlığından/document.cookie'den izin değerini okur. */
export function readConsentCookie(cookieString) {
  for (const part of String(cookieString || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === CONSENT_COOKIE) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return '';
      }
    }
  }
  return '';
}

/** document.cookie'ye yazılacak tam satır. secure: HTTPS'te true. */
export function consentCookieLine(choice, { secure = true, now = Date.now() } = {}) {
  return `${CONSENT_COOKIE}=${serializeConsent(choice, now)}; Max-Age=${CONSENT_MAX_AGE}; Path=/; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/** Bir kategori için izin var mı? Zorunlu çerezler her zaman, diğerleri yalnız açık onayla. */
export function allows(consent, category) {
  if (category === 'necessary') return true;
  return Boolean(consent && consent.decided && consent[category] === true);
}
