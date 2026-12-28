// Vitrin grupları ve kategori sayfası yazıları. `pattern`: nutmec.com kategori adreslerinden grup bulmak için; sıra önemlidir.
// En sonda "Tekne ve Yat Malzemeleri" bölümünün grupları (marintek.store kategori ağacı; lib/sync/marintek-cats.js) eklenir: pattern
// yoktur (yalnız marintek ürünleri bu gruplara girer).
import { MARINE, marineGroupText } from './marintek-cats.js';
import { KARFO_GROUPS } from './karfo-groups.js';

const BASE = [
  {
    "slug": "yedek-parca",
    "name": "Yedek Parça",
    "pattern": "spare-parts",
    "text": [
      "Yedek parça kategorisinde motorlu tırpan, testere, ilaçlama makinesi ve hasat makineleri için uyumlu yedek parçalar ve sarf malzemeleri listelenir. Aradığınız parçayı ürün koduyla ya da makine markasıyla arayarak hızlıca bulabilirsiniz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    // KBK Makine otomotiv parçaları (lib/sync/kbk.js, source='kbk'). Başka kaynaktan ürün bu gruba alınmaz: kaynak eşlemeleri
    // (pattern yok) ve başlık kuralları (lib/sync/title-groups.js) bu grubu hiç döndürmez.
    "slug": "otomotiv-yedek-parca",
    "name": "Otomotiv Yedek Parça",
    "pattern": null,
    "text": [
      "Otomotiv yedek parça kategorisinde Ford Transit, Connect, Ranger, Focus, Fiesta ve Escort ile Renault Master ve Dacia araçlar için keçeler, şanzıman ve aks parçaları, turbo yağ boruları, termostat gövdeleri, enjektör ve külbütör parçaları ile kasa kapak kilit ve menteşeleri listelenir. Aracınızın modeline göre alt kategorileri kullanabilir ya da OEM numarasıyla arama yapabilirsiniz.",
      "Bu kategorideki tüm parçalar KBK Makine tarafından tedarik edilen 1. kalite muadil parçalardır; orijinal üretici parçası değildir. Ürün adındaki OEM numarası, parçanın yerine kullanıldığı orijinal parçayı gösterir. Siparişten önce bu kodu aracınızdaki parçanın ya da servis kaydınızın koduyla karşılaştırmanızı öneririz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. Otomotiv parçalarında sepete tek kargo uygulanır: sepetteki otomotiv parçalarının toplamı 1.500 TL altındaysa bir kez 300 TL kargo ücreti eklenir, 1.500 TL ve üzerindeyse kargo ücretsizdir."
    ]
  },
  {
    "slug": "kontrol-panolari",
    "name": "Kontrol Panoları",
    "pattern": "motor-control",
    "text": [
      "Motor kontrol panoları, elektrik motorlu makinelerde çalıştırma, durdurma, yön değiştirme ve devir ayarını güvenli biçimde yapmanızı sağlar. Monofaze ve trifaze girişli, sürücülü (invertörlü) ve açma kapama tipi panolar farklı motor güçleri için bu kategoride listelenir.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "ceviz-soyma",
    "name": "Ceviz Soyma Makineleri",
    "pattern": "huller|hulling|husker",
    "text": [
      "Ceviz soyma makineleri, hasat sonrası yeşil kabuğun cevizden hızlı ve temiz biçimde ayrılmasını sağlar. Bu kategoride küçük bahçeler için kompakt modellerden yoğun sezon temposuna uygun yüksek hacimli makinelere kadar farklı kazan hacimlerinde, rendeli ve bıçaklı tip ceviz soyma makinelerini bulabilirsiniz. Kazan hacmi, enerji kaynağı ve devir ayarı gibi özellikleri karşılaştırarak işletmenize uygun modeli seçebilirsiniz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "kirma",
    "name": "Kırma Makineleri",
    "pattern": "crack",
    "text": [
      "Ceviz, fındık, badem ve kayısı çekirdeği kırma makineleri, sert kabuklu ürünlerde iç verimini korurken iş gücünü azaltır. El tipi kırma aletlerinden motorlu makinelere ve kabuk ayırma özellikli setlere kadar farklı kapasitelerdeki modeller bu kategoride yer alır. Ürünün cinsine ve günlük işleme miktarınıza göre seçim yapabilirsiniz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "kurutma",
    "name": "Kurutma Makineleri",
    "pattern": "dry",
    "text": [
      "Ceviz, fındık ve badem kurutma makineleri, hasat edilen ürünün nemini kontrollü biçimde düşürerek küflenmeyi önler ve depolama ömrünü uzatır. Bu kategoride elektrik ve dizel ısıtmalı, katlı ve kazan tipi kurutma makineleri farklı litre kapasiteleriyle listelenir. Kurutmanın ne zaman bittiğini ve ürünün depolamaya hazır olup olmadığını görmek için ceviz, fındık, badem ve tahıl nem ölçüm cihazları da bu kategoridedir.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "boylama-ayiklama",
    "name": "Boylama ve Ayıklama",
    "pattern": "sizing|sorting|seperator|separat",
    "text": [
      "Boylama ve ayıklama makineleri, cevizi ve fındığı iriliğine göre sınıflandırır, boş ve çürük taneleri sağlam üründen ayırır. Kalibre makineleri ve boş ceviz ayırma makineleri, satışa hazır ve standart bir ürün elde etmek isteyen üreticiler için bu kategoride bir aradadır.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "ilaclama",
    "name": "İlaçlama",
    "pattern": "spray|elektrojet|nano|plant-protection",
    "text": [
      "İlaçlama makineleri ve aparatları, bağ, bahçe ve tarla uygulamalarında ilacın bitkiye dengeli ulaşmasını sağlar. Traktöre bağlanan ilaçlama cihazları, ot ilaçlama aparatları, nozul setleri ve ilaç tasarrufu sağlayan sensörler bu kategoride listelenir.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "hasat",
    "name": "Hasat",
    "pattern": "harvest|shaker",
    "text": [
      "Hasat makineleri, zeytin, ceviz, badem ve benzeri ağaç ürünlerinin kısa sürede ve daha az iş gücüyle toplanmasına yardımcı olur. Halatlı ağaç silkme makineleri, dal silkeleme makineleri ve bunların taşıma askısı, halat takımı gibi tamamlayıcı ürünleri bu kategoride bulabilirsiniz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "budama",
    "name": "Budama",
    "pattern": "prun|branch",
    "text": [
      "Budama ve budama sonrası makineleri, bağ ve meyve bahçelerinde filiz kesme, budama ve kesilen dalların sıra arasından toplanması işlerini hızlandırır. Traktöre bağlanan budama makineleri ile dal süpürme makineleri bu kategoride yer alır.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "ot-toprak",
    "name": "Ot ve Toprak İşleme",
    "pattern": "weed|hoe|harrow|trimmer|kadioglu-frames|soil",
    "text": [
      "Ot mücadelesi ve toprak işleme makineleri, sıra arası ve sıra üzeri bakım işlerini ilaç kullanımını azaltarak yapmanızı sağlar. Duyargalı çapa makineleri, diskaro ve bıçak ataşmanları, traktör tırpanları ve bu makinelerle uyumlu parçalar bu kategoride listelenir.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "meyve-pres",
    "name": "Meyve, Zeytin ve Pres",
    "pattern": "press|grind|desemm|olive|tomato|grape",
    "text": [
      "Meyve, zeytin ve üzüm işleme makineleri, evde ve küçük işletmelerde meyve suyu, salça, sirke ve sofralık zeytin hazırlığını kolaylaştırır. Meyve presleri, öğütücüler, üzüm sapı ayırma ve patlatma makineleri, zeytin kırma ve çizme aletleri bu kategoride bir aradadır. Üzüm makinelerinin tahliye sehpaları ve hazne büyütme kasaları ile şarap ve sirke yapımında kullanılan fermantasyon tankları, hava kilitleri ve şişe tıpalama aletleri de burada yer alır.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "firin-ocak",
    "name": "Soba ve Mangal",
    "pattern": "oven|stove",
    "text": [
      "Kamp sobaları, kuzineler ve mangallar, bahçede, çadırda ve karavanda ısınma ve pişirme ihtiyacını tek üründe karşılar. Taşınabilir odunlu sobalar, fırınlı kuzine modelleri ve çanta tipi mangallar bu kategoride yer alır.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "tesis",
    "name": "Konveyör ve Tesis",
    "pattern": "plant|konveyor|facility",
    "text": [
      "Konveyörler ve tesis ekipmanları, ceviz, badem ve fındık işleme hatlarında ürünün makineler arasında kesintisiz taşınmasını sağlar. Açılı ve yatay konveyör bantlar ile besleme konveyörleri, işleme hattı kurmak ya da mevcut hattını büyütmek isteyenler için bu kategoride listelenir.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "su-alti-scooter",
    "name": "Su Altı Scooter",
    "pattern": null,
    "text": [
      "Su altı scooterları, yüzme, şnorkelli yüzme ve dalışta sizi su içinde çekerek daha az eforla daha uzun mesafe kat etmenizi sağlar. Bu kategoride farklı hız ve kullanım sürelerine sahip su altı scooterlarını, elektrikli yüzme tahtalarını ve yedek batarya gibi aksesuarlarını bulabilirsiniz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "deniz-motoru",
    "name": "Deniz Motorları",
    "pattern": null,
    "text": [
      "Deniz motorları kategorisinde şişme botlar, küçük tekneler ve yelkenliler için elektrikli ve benzinli dıştan takma motorlar listelenir. Motor gücü, şaft boyu ve kullanım amacına göre modelleri karşılaştırabilir; batarya, şarj cihazı ve kumanda kolu gibi tamamlayıcı ürünlere de bu sayfadan ulaşabilirsiniz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "sisme-bot",
    "name": "Şişme Bot",
    "pattern": null,
    "text": [
      "Şişme botlar, balık avı, gezi ve servis teknesi kullanımı için taşıması ve saklaması kolay bir çözümdür. Bu kategoride ahşap, alüminyum ve katlanır tabanlı şişme botlar farklı boy seçenekleriyle yer alır.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "su-alti-kamera",
    "name": "Su Altı Kamera ve Drone",
    "pattern": null,
    "text": [
      "Su altı kamera ve drone ürünleri, dalış yapmadan su altını görüntülemenizi ve kayıt almanızı sağlar. Su altı dronları ile bunların aksesuarları bu kategoride listelenir.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "tarim",
    "name": "Tarım Makineleri",
    "pattern": null,
    "text": [
      "Tarım makineleri kategorisinde toprak burgu makineleri, motorlu testereler, tırpanlar, budama makasları, üfleme makineleri ve ilaçlama makineleri gibi bağ, bahçe ve arazi işlerinde kullanılan ürünler yer alır. Akülü, elektrikli ve benzinli modelleri iş yükünüze göre karşılaştırabilirsiniz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "bahce",
    "name": "Bahçe Makineleri",
    "pattern": null,
    "text": [
      "Bahçe makineleri kategorisinde çim biçme makineleri, çim biçme traktörleri ve çim robotları listelenir. Bahçenizin büyüklüğüne ve eğimine uygun kesim genişliği ile motor tipini seçerek çim bakımını daha kısa sürede yapabilirsiniz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "guc-urunleri",
    "name": "Motor, Jeneratör ve Güç Ürünleri",
    "pattern": null,
    "text": [
      "Motor, jeneratör ve güç ürünleri kategorisinde benzinli ve dizel motorlar, portatif jeneratörler, su motorları, alternatörler ve kar küreme makineleri yer alır. İhtiyacınız olan gücü ve çalışma şeklini belirleyerek modeller arasında karşılaştırma yapabilirsiniz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "gida-isleme",
    "name": "Gıda İşleme",
    "pattern": null,
    "text": [
      "Gıda işleme makineleri kategorisinde meyve ve sebze kurutma makineleri, sıkım presleri, öğütücüler, salça ve makarna makineleri listelenir. Ev tipi ürünlerden küçük işletmelere uygun endüstriyel modellere kadar farklı kapasiteler bu sayfada bir aradadır.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "enerji-sistemleri",
    "name": "Enerji Sistemleri",
    "pattern": "",
    "text": [
      "Güneş paneli, invertör, solar sürücü, akü ve kesintisiz güç kaynağı (UPS) gibi enerji üretim ve depolama ürünleri bu kategoride listelenir. Ürünleri güç, kapasite ve gerilim değerlerine göre karşılaştırarak ihtiyacınıza uygun sistemi oluşturabilirsiniz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "hayvancilik",
    "name": "Hayvancılık",
    "pattern": "",
    "text": [
      "Elektrikli çit sistemleri, yem kırıcılar, kırkma makineleri ve kuluçka makineleri gibi hayvancılık işletmelerinde kullanılan ekipmanlar bu kategoride yer alır.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "yapi-market",
    "name": "Yapı ve Hırdavat",
    "pattern": "",
    "text": [
      "Hırdavat ve nalburiye ürünleri, atölye ve şantiye işlerinde kullanılan el aletleri ve yardımcı malzemeler bu kategoride listelenir.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "bilgisayar",
    "name": "Bilgisayar ve Bileşenler",
    "pattern": "",
    "text": [
      "Dizüstü ve masaüstü bilgisayarlar, sunucular, işlemci, bellek, depolama ve ekran kartı gibi bileşenler, monitör, projeksiyon cihazı, çevre birimleri ve yazılımlar bu kategoride yer alır. Ürünleri marka, model ve teknik özelliklerine göre arayarak bulabilirsiniz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "ag-urunleri",
    "name": "Ağ Ürünleri",
    "pattern": "",
    "text": [
      "Modem, router, switch, erişim noktası, ağ kartı ve kablolama ürünleri gibi ev ve işyeri ağlarının kurulumunda kullanılan ürünler bu kategoride listelenir.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "guvenlik-sistemleri",
    "name": "Güvenlik ve Kamera Sistemleri",
    "pattern": "",
    "text": [
      "Güvenlik kameraları, kayıt cihazları (NVR/DVR), geçiş kontrol ve interkom sistemleri gibi ev ve işyeri güvenliği için kullanılan ürünler bu kategoride yer alır.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "yazici-sarf",
    "name": "Yazıcı, Barkod ve Sarf Malzemeleri",
    "pattern": "",
    "text": [
      "Yazıcılar, barkod okuyucu ve barkod yazıcılar ile toner, kartuş ve etiket gibi sarf malzemeleri bu kategoride listelenir. Sarf malzemesi alırken yazıcınızın modeliyle uyumunu kontrol etmenizi öneririz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "elektronik",
    "name": "Elektronik ve Aksesuar",
    "pattern": "",
    "text": [
      "Telefon, ses ve görüntü ürünleri, tüketici elektroniği, kurumsal elektronik ürünler ve elektronik aksesuarlar bu kategoride yer alır.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    // Saçar Makina model uçak ürünleri (lib/sync/sacar-cats.js, source='sacar'; Emre'nin kararı, 2026-12-22: uygun kategori yoksa Saçar'ın
    // kendi adıyla). Başlık kuralları bu gruba ürün almaz.
    "slug": "model-ucaklar",
    "name": "Model Uçaklar",
    "pattern": null,
    "text": [
      "Model uçaklar kategorisinde model uçak ve insansız hava aracı (İHA) projelerinde kullanılan benzinli ve türbin (jet) model uçak motorları, model uçak gövdeleri, servo motorlar, kumandalar ve görüntü aktarım (FPV) ürünleri listelenir. Aradığınız ürünü alt kategorilerden ya da ürün koduyla arayarak bulabilirsiniz.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  },
  {
    "slug": "aksesuar",
    "name": "Aksesuar ve Diğer",
    "pattern": ".*",
    "text": [
      "Aksesuar ve diğer ürünler kategorisinde makinelerinizle birlikte kullanabileceğiniz ataşmanlar, taşıma ve bakım ürünleri ile diğer kategorilere girmeyen bahçe ve tarım ürünleri yer alır.",
      "Sayfadaki tüm fiyatlara KDV dahildir. 1.500 TL ve üzeri ürünlerde kargo da dahildir; 1.500 TL altındaki her ürün için 300 TL kargo ücreti eklenir."
    ]
  }
];

// karfoshop.com ürünleri için "Fotoğraf, Kamera ve Drone" bölümünün grupları (lib/sync/karfo-groups.js): pattern yoktur (yalnız karfo ürünleri).
export default [
  ...BASE,
  ...KARFO_GROUPS.map((g) => ({ slug: g.slug, name: g.name, pattern: null, text: g.text })),
  ...MARINE.groups.map((g) => ({ slug: g.slug, name: g.name, pattern: null, text: marineGroupText(g) })),
];
