// Arama sözlüğü (lib/search.js): eş anlamlılar, sık yazım farkları ve birleşik yazımlar. Tüm değerler katlanmış biçimdedir
// (Türkçe harfler sadeleşmiş, küçük harf: "jeneratör" → "jenerator"). Aynı satırdaki biçimler birbirinin yerine aranır.
// Kısa ya da çok genel kelimeler eklenmez (ör. "su", "motor"): eş anlamlı her biçim aramayı genişletir.
export const SYNONYMS = [
  ['makine', 'makina'],
  ['jenerator', 'jenarator', 'jeneretor', 'jenaretor', 'generator'],
  ['dalgic', 'submersible', 'daldirma'],
  ['motopomp', 'moto pomp'],
  ['kompresor', 'kompressor', 'kompreser', 'compressor'],
  ['aku', 'akumulator'],
  ['inverter', 'invertor', 'inventer', 'inverterli'],
  ['panel', 'panal'],
  ['gunes', 'solar'],
  ['pulverizator', 'pulvarizator', 'pulverizer'],
  ['karburator', 'karbirator', 'karbarator', 'karburetor', 'carburetor'],
  ['testere', 'testera'],
  ['scooter', 'skuter', 'scuter', 'skooter'],
  ['dizustu', 'laptop', 'notebook'],
  ['yazici', 'printer'],
  ['kulaklik', 'headset', 'headphone'],
  ['hidrofor', 'hydrofor'],
  ['traktor', 'tractor'],
  ['drone', 'dron'],
  ['kamera', 'camera'],
  ['regulator', 'regulatoru'],
  ['pulluk', 'pullugu'],
  ['vantilator', 'fan'],
];

// Birleşik/ayrı yazım: sorgu içinde soldaki kalıp sağdakine çevrilir (eş anlamlı tablosu ayrıca diğer biçimi de arar).
export const PHRASES = [
  [/\bmoto pomp\b/g, 'motopomp'],
  [/\bjenerator ler\b/g, 'jeneratorler'],
];

// Tek başına aranmayan bağlaçlar (sorguda başka kelime varsa atılır).
export const STOPWORDS = new Set(['ve', 'ile', 'icin', 'veya', 'de', 'da', 'en', 'cok', 'bir', 'the', 'and', 'for']);

// Kelime sonundaki çekim ekleri (uzundan kısaya). "pompası/pompaları/pompalar" → "pompa". "-lı/-li" (sıfat) atılmaz.
export const SUFFIXES = ['lerinde', 'larinda', 'lerini', 'larini', 'lerde', 'larda', 'leri', 'lari', 'ler', 'lar', 'sini', 'sunu', 'si', 'su', 'i', 'u'];

// Yedek parça grupları: sorguda parça kelimesi yoksa (ör. "pompa") makinelerin gerisinde sıralanır, listeden çıkmaz.
export const PART_GROUPS = ['yedek-parca', 'otomotiv-yedek-parca'];
export const PART_WORDS = ['parca', 'yedek', 'conta', 'kece', 'disli', 'pul', 'segman', 'rulman', 'oem'];
