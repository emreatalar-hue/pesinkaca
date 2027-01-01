// Hesaplama araçlarının adları, adresleri ve kısa metinleri (saf modül; sayfalar, site haritası, alt bilgi ve ürün sayfası kullanır).

export const TOOLS = Object.freeze([
  {
    key: 'su',
    slug: 'su-motoru-secici',
    name: 'Su motoru seçici',
    short: 'Su motoru, dalgıç pompa ya da hidrofor: kaç metre basan, ne kadar su veren pompa gerektiğini bulun.',
    lead: 'Su motoru, dalgıç pompa ya da hidrofor seçin; tarlanızı, kuyunuzu ya da musluklarınızı yazın, kaç metre basan ve ne kadar su veren pompa gerektiğini görün.',
    seoTitle: 'Su motoru, dalgıç pompa ve hidrofor seçici',
    description: 'Su motoru, dalgıç pompa ve hidrofor için gereken debiyi, basma yüksekliğini ya da basıncı hesaplayın; stokta işe yeten modelleri görün.',
    icon: '/araclar/su.webp',
    all: { href: '/kategori/guc-urunleri/su-motoru', label: 'Bütün su motorlarını görün' },
  },
  {
    key: 'jen',
    slug: 'jenerator-gucu-hesaplama',
    name: 'Jeneratör gücü hesaplama',
    short: 'Çalıştıracağınız cihazları işaretleyin, kaç kVA gerektiğini görün.',
    lead: 'Aynı anda çalıştıracağınız cihazları işaretleyin; motorların kalkış gücü dahil kaç kVA gerektiğini görün.',
    seoTitle: 'Jeneratör gücü hesaplama (kVA)',
    description: 'Evde, bağda ya da işletmede aynı anda çalışacak cihazlara göre jeneratörün kaç kVA olması gerektiğini, motor kalkış gücüyle birlikte hesaplayın.',
    icon: '/araclar/jen.webp',
    all: { href: '/kategori/guc-urunleri', label: 'Bütün jeneratörleri görün' },
  },
  {
    key: 'fidan',
    slug: 'fidan-sayisi-hesaplama',
    name: 'Fidan sayısı hesaplama',
    short: 'Dönüm ve dikim aralığından fidan ve çukur sayısını çıkarın.',
    lead: 'Arazinizi ve dikim aralığını yazın; kaç fidan alacağınızı, kaç çukur açacağınızı ve hangi burgu çapının uyduğunu görün.',
    seoTitle: 'Fidan sayısı hesaplama: dönüme kaç fidan?',
    description: 'Dönüm, hektar ya da metrekare ve dikim aralığından fidan, yedek fidan ve çukur sayısını hesaplayın; çukur için uygun burgu çapını ve makineleri görün.',
    icon: '/araclar/burgu.webp',
    all: { href: '/kategori/ot-toprak/toprak-burgu', label: 'Bütün toprak burgu makinelerini görün' },
  },
  {
    key: 'ilac',
    slug: 'ilaclama-ayari',
    name: 'İlaçlama ayarı',
    short: 'Etiketteki dozdan kaç depo su, depo başına ne kadar ilaç gerektiğini bulun.',
    lead: 'Ağaç sayısını veya alanı, depo hacmini ve etiketteki dozu yazın; kaç depo su, her depoya ne kadar ilaç gerektiğini görün.',
    seoTitle: 'İlaçlama ayarı: depo ve doz hesabı',
    description: 'Ağaç sayısı ya da dönümden toplam suyu, depo sayısını ve etiketteki doza göre her depoya konacak ilaç miktarını hesaplayın.',
    icon: '/araclar/ilac.webp',
    all: { href: '/kategori/ilaclama', label: 'Bütün ilaçlama makinelerini görün' },
  },
  {
    key: 'hasat',
    slug: 'zeytin-hasat-kazanc-hesabi',
    name: 'Zeytin hasadı kazanç hesabı',
    short: 'Elle ve makineyle toplamanın maliyetini karşılaştırın.',
    lead: 'Elle ve makineyle toplamanın maliyetini karşılaştırın; makinenin kaç hasatta kendini çıkaracağını görün.',
    seoTitle: 'Zeytin hasat makinesi kazanç hesabı',
    description: 'Ağaç sayısı, verim ve yevmiyeye göre elle ve makineyle zeytin toplamanın maliyetini karşılaştırın; hasat makinesinin kaç hasatta kendini çıkaracağını görün.',
    icon: '/araclar/hasat.webp',
    all: { href: '/kategori/hasat/zeytin-hasat', label: 'Bütün zeytin hasat makinelerini görün' },
  },
]);

export const TOOL_KEYS = TOOLS.map((t) => t.key);
export const toolByKey = (key) => TOOLS.find((t) => t.key === key) || null;
export const toolBySlug = (slug) => TOOLS.find((t) => t.slug === slug) || null;
export const TOOLS_PATH = '/araclar';
export const toolPath = (t) => `${TOOLS_PATH}/${t.slug}`;
