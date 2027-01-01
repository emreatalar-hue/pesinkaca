// Hesaplama aracı sayfalarının açıklama metinleri: hesabın nasıl yapıldığı, örnek ve sık sorulan sorular (sunucu bileşeni).
// Örneklerdeki sayılar lib/araclar/hesap.js ile aynıdır (test/araclar.test.mjs denetler).

const Ext = ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;

export const FAQ = {
  su: [
    ['Su motoru kaç metre derinlikten su çeker?', 'Etiketlerde 7-8 metre yazar; güvenli çalışma için 7 metreyi aşmayın. Bu sınırı motorun gücü değil, hava basıncı belirler. Su daha derindeyse dalgıç pompa gerekir.'],
    ['Damla sulama için kaç bar gerekir?', 'Çoğu damla hattı 1 bar civarında çalışır. Filtre ve hat kaybı için araçta 1,5 bar hazır gelir. Kendi hattınızın etiketindeki değeri yazarsanız sonuç daha doğru olur.'],
    ['Boru çapını büyütmek işe yarar mı?', 'Evet. Aynı debide çap büyüyünce sürtünme hızla düşer. Uzun hatlarda bir büyük boru, bir büyük motordan daha ucuza gelebilir. Araçta iki çapı deneyip farkı görebilirsiniz.'],
    ['Hidrofor seçerken neye bakmalıyım?', 'Aynı anda açık kalacak musluk ve duşların toplam akışına (litre/dakika) ve pompanın bu akışta verdiği basınca. Bu basınç, çıkışta istediğiniz basınçla en yüksek musluğa kadar olan yüksekliğin toplamını karşılamalı; her 10 metre yükseklik yaklaşık 1 bar eder. En yüksek akışın sınırında çalışan pompa basınç veremez; biraz büyük seçin.'],
  ],
  jen: [
    ['kVA ile kW aynı şey mi?', 'Değil. Jeneratörlerde kW çoğunlukla kVA değerinin 0,8 katıdır. 10 kVA jeneratör yaklaşık 8 kW verir. Etikette hangisinin yazdığına bakın.'],
    ['En yüksek güç mü, sürekli güç mü önemli?', 'Sürekli güç. En yüksek güç yalnız kısa süre verilir. Araç bu yüzden modelleri sürekli güce göre karşılaştırır.'],
    ['Pompa etiketinde watt yerine HP yazıyor, ne yapmalıyım?', 'HP değerini 750 ile çarpın. 1,5 HP pompa için 1.125 W yazabilirsiniz. Etikette çekilen güç (P1) ayrıca yazıyorsa onu kullanın.'],
  ],
  fidan: [
    ['Ceviz fidanı kaç metre arayla dikilir?', 'Çeşide, anaca ve toprağa göre değişir; önerilen aralıklar 6 x 4 metreden 10 x 10 metreye kadar uzanır. Fidanı aldığınız yerin çeşit önerisine uyun.'],
    ['Fidan çukuru için burgu çapı kaç olmalı?', 'Tüplü fidanda 200 mm çoğunlukla yeter. Açık köklü fidanda köklerin bükülmeden yayılması için 250-300 mm seçin. Bağ ve çit direğinde 100-150 mm uygundur.'],
    ['Yüzde kaç yedek fidan almalıyım?', 'Araçta %5 hazır gelir. Sulama imkânı azsa veya dikim geç kaldıysa payı artırın. Yedekleri aynı çeşitten ve aynı anda alın ki bahçe bir örnek olsun.'],
  ],
  ilac: [
    ['Etiketteki “dekara” ne demek?', '1 dekar 1.000 metrekaredir, yani 1 dönümle aynıdır. Etiket hektara doz veriyorsa 10’a bölüp dönüme çevirin.'],
    ['Depoda ilaç artarsa ne yapmalıyım?', 'En iyisi artırmamaktır: önce ne kadar su attığınızı ölçün, son depoyu eksik doldurun. Artan karışımı kanala, dereye veya kuyu yakınına dökmeyin. Ne yapılacağı ilacın etiketinde yazar.'],
    ['İki ilacı aynı depoda karıştırabilir miyim?', 'Yalnız iki etiket de izin veriyorsa. Emin değilseniz ilçe tarım müdürlüğüne veya bitki koruma ürünü bayinize danışın.'],
  ],
  hasat: [
    ['Akülü mü, benzinli mi daha çabuk kendini çıkarır?', 'Ürün miktarına bağlıdır. Az üründe fiyatı düşük akülü makine, çok üründe günlük kapasitesi büyük benzinli makine öne geçer. Yüksek ve kalın dallı ağaçlar da benzinli makine ister. Araçta iki tipi de seçip karşılaştırın.'],
    ['Makineyle kaç kişi gerekir?', 'Bir kişi makineyi kullanır, en az bir iki kişi yaygı serip ürünü toplar. Yaygı işi aksarsa makine bekler; bu yüzden çoğu bahçede üç kişilik ekip dengelidir.'],
    ['Motorlu tırpanım var, ayrı makine almalı mıyım?', 'Tırpanınız uygun modelse yalnız silkme başlığı (şanzıman) alabilirsiniz. Bu araç yalnız motoruyla birlikte satılan makineleri karşılaştırır.'],
  ],
};

const HOW = {
  su: (
    <>
      <p>Su motorunun yenmesi gereken yük dört parçadır. Araç bunları toplar, üzerine %15 pay koyar:</p>
      <ol>
        <li>Su yüzeyinden pompaya olan yükseklik</li>
        <li>Pompadan suyun çıkacağı yere olan yükseklik</li>
        <li>Boru sürtünmesi (Hazen-Williams formülü, plastik boru; dirsek ve vanalar için %10 ek)</li>
        <li>Çıkış basıncı: her 1 bar yaklaşık 10 metreye denktir</li>
      </ol>
      <p className="pk-tool-example"><strong>Örnek:</strong> 5 dönümün her birine 20 ton suyu 6 saatte vermek için saatte 16,7 ton gerekir. Su 4 metre aşağıda, tarla 8 metre yukarıda, boru 75 mm ve 100 metreyse toplam yük yaklaşık 18 metre çıkar.</p>
      <p>Etiketteki en yüksek debi ve en yüksek basma yüksekliği aynı anda elde edilmez. Bu yüzden araç, her motorun sizin debinizde kaç metre basacağını iki etiket değerinden tahmin eder. Sonuç ön seçim içindir; üreticinin pompa eğrisi varsa onu esas alın. Önerilerde yalnız debisi ve basma yüksekliği ürün bilgisinde yazan stoktaki modeller çıkar; diğerleri kategori sayfasındadır.</p>
      <p><strong>Dalgıç pompa:</strong> Aynı hesap yapılır, ama emiş sınırı yoktur; yük, pompa çalışırken ölçülen (dinamik) su seviyesinden çıkış yerine kadar sayılır. Boru uzunluğuna kuyunun içindeki boru da girer.</p>
      <p><strong>Hidrofor:</strong> Aynı anda açık çıkışların akışı toplanır. Pompanın bu akışta vermesi gereken basınç = (çıkışta istenen basınç + yükseklik ÷ 10,2) × 1,15. Katalogdaki en yüksek akış ile kapanma basıncı aynı anda elde edilmez; araç, pompanın sizin akışınızdaki basıncını bu iki değerden tahmin eder. 12/24 V diyaframlı (tekne, karavan) pompada basınç en yüksek akışın %60'ına kadar kapanma basıncında kalır, sonra en yüksek akışta yarısına doğrusal iner; 220 V santrifüj hidroforda basınç = kapanma basıncı × (1 − (akış ÷ en yüksek akış)²). Ürün sayfasında açık %30'un içindeyse sonuç “sınırda” olarak gösterilir. Su deposu pompanın altındaysa pompanın kendinden emiş yüksekliği de yetmeli (yazmıyorsa 1,5 metre sayılır).</p>
    </>
  ),
  jen: (
    <>
      <ol>
        <li>Aynı anda çalışacak cihazların watt değerleri toplanır.</li>
        <li>Motorlu cihazların en büyüğü kalkışta yaklaşık üç kat güç çeker; aradaki fark eklenir.</li>
        <li>380 V cihaz varsa 220 V cihazlar üç faza dağıtılır; her faza 380 V yükün üçte biri de eklenir. En yüklü fazın üç katı toplamdan büyükse hesap ona göre yapılır.</li>
        <li>Toplam 800’e bölünür. Bu, 0,8 güç katsayısıyla kVA karşılığını verir.</li>
        <li>Üzerine %20 pay konur.</li>
      </ol>
      <p className="pk-tool-example"><strong>Örnek:</strong> 750 W hidrofor, 150 W buzdolabı, 100 W lamba ve 150 W televizyon ile modem birlikte 1.150 W çeker. Hidroforun kalkışı 1.500 W ekler. 2.650 W, 800’e bölününce 3,3; payla birlikte yaklaşık 4 kVA eder.</p>
      <p>Önerilerde yalnız sürekli gücü ürün bilgisinde yazan modeller çıkar; diğerleri kategori sayfasındadır. Sürekli güç yalnız kW olarak yazılmışsa güvenli tarafta kalmak için aynı sayı kVA kabul edilir. Trifaze jeneratörün 220 V çıkışından toplam gücün yaklaşık üçte biri alınır.</p>
      <p><strong>Güvenlik:</strong> Jeneratörü ev, garaj, balkon ve bodrumda çalıştırmayın; egzoz gazı kokusuzdur ve öldürür. Ev tesisatına prizden bağlamayın, elektrikçiye transfer şalteri taktırın.</p>
    </>
  ),
  fidan: (
    <>
      <p>1 dönüm 1.000 metrekaredir. Sıra arası ile sıra üzerini çarparsanız bir fidanın kapladığı alanı bulursunuz; 1.000’i bu sayıya bölün.</p>
      <p className="pk-tool-example"><strong>Örnek:</strong> 5 x 5 metre aralıkta bir fidan 25 metrekare yer kaplar. 1.000 ÷ 25 = 40 fidan. 10 dönüme 400 fidan gerekir.</p>
      <div className="pk-guide-table" tabIndex={0} role="region" aria-label="Dikim aralığına göre fidan sayısı">
        <table>
          <caption className="pk-sr">Dikim aralığına göre fidan sayısı</caption>
          <thead><tr><th scope="col">Aralık (metre)</th><th scope="col">1 dönümde</th><th scope="col">10 dönümde</th></tr></thead>
          <tbody>
            {[['3 x 1,5', 222, '2.222'], ['4 x 4', 62, 625], ['5 x 5', 40, 400], ['6 x 5', 33, 333], ['6 x 6', 27, 277], ['7 x 7', 20, 204], ['8 x 8', 15, 156], ['10 x 10', 10, 100]].map(([a, b, c]) => (
              <tr key={a}><td>{a}</td><td>{b}</td><td>{c}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>Sonuç, düz ve dikdörtgen arazi içindir. Eğimli, girintili çıkıntılı veya parçalı arazide gerçek sayı biraz düşer. Önerilerde yalnız burgu çapı ürün adında yazan stoktaki motorlu makineler çıkar.</p>
    </>
  ),
  ilac: (
    <>
      <ol>
        <li>Ağaç sayısı ile ağaç başına su veya alan ile dönüme atılan su çarpılır. Bu, toplam sudur.</li>
        <li>Toplam su depo hacmine bölünür. Artan kısım son depoya konacak sudur.</li>
        <li>Etiketteki doz, her depodaki suya göre paylaştırılır. Son depoya daha az ilaç konur.</li>
      </ol>
      <p className="pk-tool-example"><strong>Örnek:</strong> 100 ağaca 5’er litre için 500 litre su gerekir. 200 litrelik depo iki kez tam, bir kez 100 litre doldurulur. Etiket 100 litre suya 50 ml diyorsa tam depoya 100 ml, son depoya 50 ml konur.</p>
      <p>Tarlada dönüme atılan suyu şu işlemle bulursunuz: 60 x dakikadaki su (litre) ÷ hız (km/saat) ÷ iş genişliği (metre). Hızlandıkça atılan su azalır; bu yüzden ölçtüğünüz hızla çalışın.</p>
      <p><strong>Güvenlik:</strong> Bu araç doz önermez, yalnız etiketteki dozu depolara böler. Ruhsatlı ilaçları Tarım ve Orman Bakanlığı’nın <Ext href="https://bku.tarimorman.gov.tr">bitki koruma ürünleri veri tabanından</Ext> denetleyin. Çiçek döneminde arıya zararlı ilaç atmayın.</p>
    </>
  ),
  hasat: (
    <>
      <ol>
        <li>Ağaç sayısı ile ağaç başına ürün çarpılır.</li>
        <li>Elle toplamada ürün, ekibin günlük topladığına bölünür. Gün sayısı yukarı yuvarlanır, çünkü yevmiye tam gün ödenir.</li>
        <li>Makinede üreticinin verdiği kapasite, yazdığınız yüzdeyle düşürülür. Aralık verilmişse ortası alınır.</li>
        <li>İki maliyetin farkı hasat başına kazancınızdır. Makine fiyatı bu farka bölünür.</li>
      </ol>
      <p className="pk-tool-example"><strong>Örnek:</strong> 200 ağaçtan 25’er kg ile 5 ton zeytin çıkar. Dört kişi elle 8 günde toplar; kişi başı örnek 2.000 TL yevmiyeyle 64.000 TL tutar. Günde 3 ton kapasiteli benzinli makine yarı verimle çalışırsa üç kişi işi 4 günde bitirir ve yakıtla birlikte 25.200 TL tutar. Fark 38.800 TL’dir.</p>
      <p>Bursa’da yapılan <Ext href="https://dergipark.org.tr/en/download/article-file/153990">bir araştırmada</Ext> elle toplamada kişi başı saatte ortalama 22 kg, makineyle saatte ortalama 148 kg ölçülmüş. Çeşit, ağaç boyu, eğim ve ürün yükü bu değerleri değiştirir.</p>
      <p>Araç yalnız işçiliği karşılaştırır. Zeytinin değeri, makinenin ömrü ve ikinci el fiyatı hesaba girmez. Listede yalnız kapasitesi ürün bilgisinde yazan stoktaki makineler çıkar; diğerleri için “Başka bir makine”yi seçip değerleri yazın.</p>
    </>
  ),
};

export default function Metin({ tool }) {
  return (
    <div className="pk-tool-text">
      <section>
        <h2>Hesap nasıl yapılıyor?</h2>
        <div className="pk-prose">{HOW[tool]}</div>
      </section>
      <section>
        <h2>Sık sorulan sorular</h2>
        {FAQ[tool].map(([q, a], i) => (
          <details key={q} className="pk-tool-faq" open={i === 0}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
    </div>
  );
}
