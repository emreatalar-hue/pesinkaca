// "Fotoğraf, Kamera ve Drone" bölümünün grupları ve alt kategorileri (karfoshop.com ürünleri; lib/sync/karfo-cats.js yerleştirir). Saf veri
// modülü (hiçbir şey içe aktarmaz): lib/sync/groups.js, lib/sync/subgroups.js ve lib/departments.js döngüsüz kullanır.
export const KARFO_DEPT = 'Fotoğraf, Kamera ve Drone';
const FEE = 'Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir.';

/** Yeni bölümün grupları: { slug, name, text, subs: [{ slug, name }] } (alt kategori sırası gösterim sırasıdır). */
export const KARFO_GROUPS = Object.freeze([
  {
    slug: 'fotograf-makineleri',
    name: 'Fotoğraf Makineleri',
    text: ['Fotoğraf makineleri kategorisinde aynasız, DSLR ve kompakt fotoğraf makineleri ile objektifli kit seçenekleri listelenir. Gövde ya da kit olarak sunulan modelleri alt kategorilerden inceleyebilirsiniz.', FEE],
    subs: [{ slug: 'aynasiz', name: 'Aynasız fotoğraf makinesi' }, { slug: 'dslr', name: 'DSLR fotoğraf makinesi' }, { slug: 'kompakt', name: 'Kompakt fotoğraf makinesi' }],
  },
  {
    slug: 'objektifler',
    name: 'Objektifler',
    text: ['Objektifler kategorisinde aynasız ve DSLR fotoğraf makineleriyle kullanılan sabit ve zoom objektifler yer alır. Objektifin uyumlu olduğu yuva tipini ürün adından ve açıklamasından kontrol edebilirsiniz.', FEE],
    subs: [{ slug: 'aynasiz-objektif', name: 'Aynasız objektif' }, { slug: 'dslr-objektif', name: 'DSLR objektif' }],
  },
  {
    slug: 'fotograf-aksesuarlari',
    name: 'Fotoğraf Makinesi Aksesuarları',
    text: ['Fotoğraf makinesi aksesuarları kategorisinde yedek bataryalar, şarj cihazları ve fotoğraf makinenizle birlikte kullanabileceğiniz diğer aksesuarlar listelenir.', FEE],
    subs: [{ slug: 'batarya-sarj', name: 'Batarya ve şarj cihazı' }],
  },
  {
    slug: 'durbunler',
    name: 'Dürbünler',
    text: ['Dürbünler kategorisinde doğa gözlemi, seyahat, spor ve outdoor kullanım için farklı büyütme ve objektif çaplarında dürbünler listelenir. Büyütme ve objektif çapı ürün adında (ör. 8x42) yazar.', FEE],
    subs: [],
  },
  {
    slug: 'anlik-fotograf',
    name: 'Anlık Fotoğraf Makineleri',
    text: ['Anlık fotoğraf makineleri kategorisinde çektiğiniz kareyi saniyeler içinde basan instant fotoğraf makineleri, uyumlu filmler, cep fotoğraf yazıcıları ve aksesuarlar yer alır. Film seçerken makinenizin film tipini (i-Type, 600, Go) kontrol edin.', FEE],
    subs: [
      { slug: 'kamera', name: 'Anlık fotoğraf makinesi' },
      { slug: 'film', name: 'Film ve baskı kâğıdı' },
      { slug: 'yazici', name: 'Fotoğraf yazıcısı' },
      { slug: 'aksesuar', name: 'Kılıf, askı ve aksesuar' },
    ],
  },
  {
    slug: 'drone',
    name: 'Drone',
    text: ['Drone kategorisinde hobi ve içerik üretimi için kameralı dronelar, FPV dronelar ile haritalama, inceleme ve endüstriyel kullanım için profesyonel drone modelleri listelenir. Combo paketlerin içeriğini ürün açıklamasından kontrol edebilirsiniz.', FEE],
    subs: [{ slug: 'kamerali', name: 'Kameralı drone' }, { slug: 'fpv', name: 'FPV drone' }, { slug: 'profesyonel', name: 'Profesyonel ve endüstriyel drone' }],
  },
  {
    slug: 'drone-aksesuarlari',
    name: 'Drone Parça ve Aksesuarları',
    text: ['Drone parça ve aksesuarları kategorisinde akıllı uçuş bataryaları, şarj cihazları, kumandalar, pervaneler, filtreler, çantalar, faydalı yükler ve RTK istasyonları yer alır. Uyumlu olduğu drone modeli ürün adında yazar.', FEE],
    subs: [
      { slug: 'batarya-sarj', name: 'Batarya ve şarj' },
      { slug: 'kumanda', name: 'Kumanda ve gözlük' },
      { slug: 'pervane-parca', name: 'Pervane ve yedek parça' },
      { slug: 'filtre', name: 'Filtre ve lens' },
      { slug: 'canta-koruma', name: 'Çanta, kılıf ve koruma' },
      { slug: 'faydali-yuk', name: 'Faydalı yük ve kamera' },
      { slug: 'rtk-istasyon', name: 'RTK, Dock ve istasyon' },
      { slug: 'yazilim', name: 'Yazılım ve lisans' },
    ],
  },
  {
    slug: 'aksiyon-kamera',
    name: 'Aksiyon ve Vlog Kameraları',
    text: ['Aksiyon ve vlog kameraları kategorisinde su geçirmez aksiyon kameraları, 360 derece kameralar, cep tipi gimbal kameralar, araç kameraları, çocuklar için fotoğraf makineleri ve bu kameraların aksesuarları listelenir.', FEE],
    subs: [
      { slug: 'aksiyon', name: 'Aksiyon kamerası' },
      { slug: 'kamera-360', name: '360 derece kamera' },
      { slug: 'cep-kamera', name: 'Cep gimbal kamerası' },
      { slug: 'arac-kamerasi', name: 'Araç kamerası' },
      { slug: 'cocuk-kamerasi', name: 'Çocuk fotoğraf makinesi' },
      { slug: 'aksesuar', name: 'Kamera aksesuarı' },
    ],
  },
  {
    slug: 'gimbal',
    name: 'Gimbal ve Stabilizatör',
    text: ['Gimbal ve stabilizatör kategorisinde fotoğraf makineleri ve akıllı telefonlar için titreşimsiz çekim sağlayan gimballar ile bunların batarya, tutucu ve bağlantı aksesuarları yer alır.', FEE],
    subs: [{ slug: 'kamera-gimbal', name: 'Kamera gimbalı' }, { slug: 'telefon-gimbal', name: 'Telefon gimbalı' }, { slug: 'aksesuar', name: 'Gimbal aksesuarı' }],
  },
  {
    slug: 'kablosuz-mikrofon',
    name: 'Kablosuz Mikrofon',
    text: ['Kablosuz mikrofon kategorisinde vlog, röportaj ve video çekimleri için verici-alıcı mikrofon setleri, tekli vericiler, alıcılar ve telefon/kamera bağlantı aksesuarları listelenir.', FEE],
    subs: [{ slug: 'mikrofon-seti', name: 'Mikrofon seti ve verici' }, { slug: 'aksesuar', name: 'Mikrofon aksesuarı' }],
  },
]);
export const KARFO_GROUP_SLUGS = Object.freeze(KARFO_GROUPS.map((g) => g.slug));
