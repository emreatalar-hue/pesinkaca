// PEKA (peşin kaça? yapay zekâ alışveriş asistanı) ayarları ve maliyet hesabı. Saf modül: veritabanına ve ağa dokunmaz.
// Emre'nin isteği (2026-12-24): sitenin sağ altında, Claude Sonnet ile çalışan, müşteriye yapay zekâ olduğunu açıkça söyleyen asistan.
//
// Ortam değişkenleri (değerleri yalnız Easypanel'de):
//   PEKA=1                    asistanı AÇAR (isteğe bağlı; varsayılan kapalı). Tanımsız / başka değer → düğme yok, uçlar 404, KVKK
//                             metninde PEKA bölümü yok. ANTHROPIC_API_KEY de gerekir. Yurt dışı aktarım dayanağı sağlanmadan açılmaz.
//   PEKA_MODEL                model kimliği (varsayılan claude-sonnet-5-6, en yeni Sonnet; 5-5 ile aynı fiyat).
//   PEKA_GUNLUK_LIMIT_USD     günlük harcama tavanı, ABD doları (varsayılan 5). Dolunca API çağrılmaz; WhatsApp / telefon gösterilir.
//   PEKA_SAKLAMA_GUN          yazışmaların saklanma süresi, gün (varsayılan 90; 1–365). Süre dolan yazışmalar kendiliğinden silinir.
//   PEKA_FIYAT_GIRDI / PEKA_FIYAT_CIKTI / PEKA_FIYAT_ONBELLEK_YAZ / PEKA_FIYAT_ONBELLEK_OKU   milyon token başına USD (fiyat tablosunu ezer)
//   PEKA_FIYAT_ARAMA          web araması başına USD (varsayılan 0,01)
//   PEKA_API_URL              YALNIZ testler / ekran görüntüleri için sahte API adresi (üretimde tanımlanmaz).

export const DEFAULT_MODEL = 'claude-sonnet-5-6';
export const BOT_NAME = 'PEKA';
export const BOT_TITLE = 'PEKA, peşin kaça? yapay zekâ asistanı';

// Sınırlar (Emre'nin isteğiyle maliyet ve kötüye kullanım için).
export const LIMITS = Object.freeze({
  messageChars: 1000, // müşteri mesajı en çok
  turns: 30, // bir konuşmada en çok müşteri mesajı
  maxTokens: 2000, // bir API çağrısında en çok çıktı token'ı (düşünme dahil; yanıt uzunluğu istemde kısa tutulur)
  historyMessages: 24, // modele gönderilen önceki mesaj sayısı (son N)
  toolRounds: 4, // bir müşteri mesajında en çok API çağrısı (araç döngüsü)
  callTimeoutMs: 45_000, // tek API çağrısı en çok (web araması dahil)
  turnMs: 170_000, // bir müşteri mesajının toplam süresi (uç maxDuration 180 sn)
  webSearches: 2, // bir müşteri mesajında en çok web araması
  webFetches: 3, // bir müşteri mesajında en çok sayfa okuma
  ipMessages10m: [20, 600], // IP başına 10 dakikada 20 mesaj
  ipMessagesDay: [60, 86400], // IP başına günde 60 mesaj
  ipSupportHour: [5, 3600], // IP başına saatte 5 destek talebi
  ipHistory10m: [120, 600], // geçmiş okuma
});

// Model fiyatları (milyon token başına USD; https://platform.claude.com/docs/en/about-claude/pricing, 2026-12-24).
// cacheWrite: 5 dakikalık önbellek yazımı; cacheRead: önbellekten okuma. Tabloda olmayan model için Sonnet fiyatı varsayılır.
export const PRICES = Object.freeze({
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-opus-5-6': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
});
export const WEB_SEARCH_USD = 0.01; // 1.000 arama 10 USD

const num = (v, def, { min = 0, max = 1e9 } = {}) => {
  if (v === undefined || v === null || String(v).trim() === '') return def;
  const n = Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? n : def;
};

/** Asistan açık mı: yalnız PEKA=1 VE API anahtarı varsa (varsayılan kapalı; sahibin açıkça açması gerekir). */
export const pekaEnabled = (env = process.env) => String(env.PEKA ?? '').trim() === '1' && Boolean(String(env.ANTHROPIC_API_KEY || '').trim());

export const pekaModel = (env = process.env) => {
  const m = String(env.PEKA_MODEL || '').trim();
  return /^[a-z0-9][a-z0-9.-]{2,80}$/.test(m) ? m : DEFAULT_MODEL;
};

export const dailyLimitUsd = (env = process.env) => num(env.PEKA_GUNLUK_LIMIT_USD, 5, { min: 0, max: 10_000 });
export const retentionDays = (env = process.env) => Math.round(num(env.PEKA_SAKLAMA_GUN, 90, { min: 1, max: 365 }));

/** Sahte API adresi yalnız üretim dışında ya da açıkça http(s) verildiyse; varsayılan Anthropic Messages API. */
export const apiUrl = (env = process.env) => {
  const u = String(env.PEKA_API_URL || '').trim();
  return /^https?:\/\/[^\s"'<>]+$/.test(u) ? u : 'https://api.anthropic.com/v1/messages';
};

/** Fiyat tablosu (ortamdaki değerler tabloyu ezer). */
export function priceTable(model = pekaModel(), env = process.env) {
  const base = PRICES[model] || PRICES[DEFAULT_MODEL];
  return {
    input: num(env.PEKA_FIYAT_GIRDI, base.input, { max: 1000 }),
    output: num(env.PEKA_FIYAT_CIKTI, base.output, { max: 1000 }),
    cacheWrite: num(env.PEKA_FIYAT_ONBELLEK_YAZ, base.cacheWrite, { max: 1000 }),
    cacheRead: num(env.PEKA_FIYAT_ONBELLEK_OKU, base.cacheRead, { max: 1000 }),
    search: num(env.PEKA_FIYAT_ARAMA, WEB_SEARCH_USD, { max: 10 }),
  };
}

const int = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);

/**
 * API yanıtının `usage` alanından maliyet (USD). usage: { input_tokens, output_tokens, cache_creation_input_tokens,
 * cache_read_input_tokens, server_tool_use: { web_search_requests, web_fetch_requests } }. Web okuma ayrıca ücretlenmez (içerik
 * girdi token'ı sayılır). Dönüş: { usd, input, output, cacheWrite, cacheRead, searches, fetches }.
 */
export function costOf(usage, prices = priceTable()) {
  const u = usage || {};
  const input = int(u.input_tokens);
  const output = int(u.output_tokens);
  const cacheWrite = int(u.cache_creation_input_tokens);
  const cacheRead = int(u.cache_read_input_tokens);
  const searches = int(u.server_tool_use?.web_search_requests);
  const fetches = int(u.server_tool_use?.web_fetch_requests);
  const usd = (input * prices.input + output * prices.output + cacheWrite * prices.cacheWrite + cacheRead * prices.cacheRead) / 1e6 + searches * prices.search;
  return { usd: Math.round(usd * 1e6) / 1e6, input, output, cacheWrite, cacheRead, searches, fetches };
}

/** İki maliyet kaydını toplar. */
export const addCost = (a, b) => ({
  usd: Math.round(((a?.usd || 0) + (b?.usd || 0)) * 1e6) / 1e6,
  input: (a?.input || 0) + (b?.input || 0),
  output: (a?.output || 0) + (b?.output || 0),
  cacheWrite: (a?.cacheWrite || 0) + (b?.cacheWrite || 0),
  cacheRead: (a?.cacheRead || 0) + (b?.cacheRead || 0),
  searches: (a?.searches || 0) + (b?.searches || 0),
  fetches: (a?.fetches || 0) + (b?.fetches || 0),
});

/** Bütçe kapısı: bugünkü harcama tavana ulaştıysa true (tavan 0 ise asistan API çağırmaz). */
export const budgetReached = (spentUsd, limitUsd = dailyLimitUsd()) => !(Number(spentUsd || 0) < Number(limitUsd));

/** İstanbul takvim günü (YYYY-MM-DD). */
export const istanbulDate = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
/** İstanbul saati (SS:DD). */
export const istanbulHHMM = (d = new Date()) => d.toLocaleTimeString('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hour12: false });

export const usdText = (n) => `${Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} USD`;
