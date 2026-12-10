// Başlığa göre kategori: ürün adında açık bir ürün türü geçiyorsa vitrin grubu buna göre düzeltilir
// (ör. "Dalle SS-80H ... Gıda Kurutma Makinesi" → Kurutma). Tutmayan ürünler kaynağın verdiği grupta kalır.
// Elektronik grupları (bilgisayar, ağ, güvenlik, yazıcı, elektronik) bu kurallarla taşınmaz.
// Sıra önemlidir: ilk tutan kural kazanır.

const KEEP = new Set(['bilgisayar', 'ag-urunleri', 'guvenlik-sistemleri', 'yazici-sarf', 'elektronik']);

export const TITLE_RULES = [
  // Parça ve aparatlar makine kurallarından önce gelir ("... Kurutma Makinası Paslanmaz Tepsi" makine değildir).
  // "+" sonrası (setle gelen ek parça, şarj cihazı) sınıflandırmaya katılmaz; "Aparatlı", "20 Tepsili" gibi sıfatlar parça sayılmaz.
  ['yedek-parca', /\byedek\b|\buyumlu\b|\btamir (seti|takimi)\b|\bconta\b|\bkarbu?rator\b|\bpiston\b|\bbobin\b|\bsegman\b|\bvida takimi\b|\bvoltaj regulator|\bavr\b|\bbalata\b/],
  ['aksesuar', /\baparati\b|\baparat\b|\baparatlari\b|\baksesuar(i|lari)?\b|\buzatma (borusu|boru|takimi|kolu|cubugu)|\bbaslik\b|\bbasligi\b|\bbicak\b|\bbicagi\b|\bmisina(si)?\b|\bzincir(i)?\b|\bkilavuz(u)?\b|\bcanta(si)?\b|\bkilif(i)?\b|\bsarj cihazi\b|\bkumanda\b|(?<!\d )\btepsi(si|leri)?\b|\braf(i|lari)?\b|\bhortum(u)?\b/],
  ['kurutma', /kurutma (makines|makinas|firin|dolab|unite|odas)|kurutucu|freeze dryer|liyofiliz|dondurarak kurutma/],
  ['ceviz-soyma', /(ceviz|badem|fistik|findik)[^,]*\bsoyma\b/],
  ['kirma', /(ceviz|findik|badem|kayisi|cekirdek)[^,]*\bkirma\b/],
  ['hayvancilik', /\byem\b|kulucka|kumes|civciv|tuy yolma|sagim|yumurta|\bhayvan|\bkopek\b|\bkedi\b/],
  ['boylama-ayiklama', /\bboylama\b|\bayiklama\b|\bayirma makines|\beleme makines|\bkalibr/],
  ['meyve-pres', /(?<!(balya|saman|hurda|atolye|kagit|hidrolik atolye) )\bpres(i|leri)?\b|uzum (ezme|sap|tane)|\bsira (makines|presi)|braumeister|zeytinyagi|meyve (ogutme|suyu)|salca/],
  ['budama', /budama|\bdal (kesme|ogutme|parcalama)|motorlu testere|zincirli testere|akulu testere|\bagac kesme|odun (kesme|yarma)|kutuk/],
  ['gida-isleme', /(patates|sogan)(?![^,]*\b(hasat|sokum|sokme|sokucu|dikim|ekim|ekme)\w*)|sebze|kiyma|et kemik|degirmen|ogutme makines|hububat|dilimleme|dograma|vakum (makines|paketleme)|hamur|soyma makines|misir (tane|kirma)|nar (tane|ayikla)/],
  ['firin-ocak', /\bfirin(i|lari)?\b|\bsoba(si|lari)?\b|mangal|barbeku|\bocak\b|\bpizza\b/],
  ['ilaclama', /ilaclama|pulverizator|atomizo?er|\bsisleme/],
  ['hasat', /hasat|silkeleme|silkme|silkici|zeytin toplama|(ceviz|findik|badem|meyve|zeytin) toplama|\byaygi/],
  ['ot-toprak', /tirpan|cim bicme|ot bicme|cim (robotu|kenar)|capa makines|\bcapa\b|toprak (frezesi|isleme|burgu)|\bburgu\b|\bfreze\b|kar kureme|kar (atma|ufleme)|yaprak (ufleme|toplama)|\bufleme\b|\bmalclama|\bsupurge makines|tirmik|\bcim\b/],
  ['su-alti-scooter', /su ?alti (sea )?scooter|sea scooter|deniz scooter/],
  ['sisme-bot', /sisme (bot|kano|sup|kayak)|\bsup board\b|\bkano\b/],
  ['deniz-motoru', /deniz motoru|tekne motoru|bot motoru|distan takma|tatli ve tuzlu|tuzlu su|(kisa|uzun) saft|dirak(li)? motor|elektrikli (tekne|deniz|bot)|\bepropulsion\b|\btorqeedo\b/],
  ['kontrol-panolari', /kontrol panosu|\bpanosu\b|\bpanolari\b|motor koruma/],
  ['enerji-sistemleri', /gunes paneli|solar (panel|inverter|invertor|pompa|sarj|aku|paket|sulama)|\binvert(e|o)r\b(?!.*klima)|lityum (aku|batarya)\b|jel aku\b|\bmppt\b|sarj kontrol|\bups\b|kesintisiz guc|\baku\b/],
  ['guc-urunleri', /jenerator|alternator|benzinli motor|dizel motor|\bmotopomp|\bsu motoru\b|kompresor|\bkaynak makines|\bmotorlu pompa|\bdalgic pompa|\bpompa(si)?\b/],
];

const ascii = (s) => String(s || '').replace(/ı/g, 'i').replace(/İ/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ,]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Başlıktan grup; tutan kural yoksa ya da ürün elektronik grubundaysa null (mevcut grup korunur). */
export function groupFromTitle(name, currentGroup) {
  // Kaynağın yedek parça dediği ürün (ör. "... Yağ Pompası") başlıktaki makine adıyla makine grubuna taşınmaz.
  if (KEEP.has(currentGroup) || currentGroup === 'yedek-parca') return null;
  const t = ascii(String(name || '').split(/\s*\+\s*/)[0]);
  for (const [group, re] of TITLE_RULES) if (re.test(t)) return group;
  return null;
}
