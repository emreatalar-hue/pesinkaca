// kadmec.com (Kadıoğlu) kategori adlarından vitrin grubu. Sıra önemlidir: ilk eşleşen kural kazanır.
const RULES = [
  ['yedek-parca', /yedek-parca|parcalari|-parcalar(\s|$)|esnek-saft|benzin-hortum/],
  ['aksesuar', /aksesuar|basliklari|bicaklari|maske|askilari|cuval/],
  ['kontrol-panolari', /pano/],
  ['hayvancilik', /(^|[\s-])yem-|kumes|civciv|kulucka|tuy-yolma/],
  ['gida-isleme', /et-kemik|salca|sogan|(^|[\s-])un-|taneleme|hububat|pelet(?!-?(soba|kazan))/],
  ['ceviz-soyma', /soyma/],
  // Dal/odun kırma-öğütme makineleri ceviz kırma grubuna düşmesin.
  ['budama', /(^|[\s-])(dal|odun|kutuk)-(kirma|ogutme|parcalama|yarma)/],
  ['kirma', /kirma/],
  ['kurutma', /kurutma/],
  // 'pres' başta olmalı (kompresor yakalanmasın); kuru meyve, meyve toplama/hasat buraya düşmez.
  ['meyve-pres', /(^|[\s-])pres|uzum|(?<!kuru-)meyve(?!-(toplama|hasat|budama|agac))|fermantasyon|filtre|braumeister|zeytinyagi/],
  ['boylama-ayiklama', /boylama|ayirma|ayiklama/],
  ['tesis', /tesis|konveyor|bigbag/],
  ['firin-ocak', /firin|soba|mangal|isitici|(^|[\s-])ocak/],
  ['ilaclama', /ilaclama|pulverizator|atomizer|bitki-koruma|elektrojet|tuzak|herbisit/],
  ['hasat', /hasat|silkme|zeytin|yaygi|spedo|toplama/],
  ['budama', /budama|(^|[\s-])dal-|filiz|testere|odun|agac-isleri/],
  ['ot-toprak', /(^|[\s-])ot-|otla|(^|[\s-])cim-|capa|diskaro|tirpan|toprak|fidan|gubre|tirmik|malc|(^|[\s-])kar-/],
  ['guc-urunleri', /motor|jenerator|kompresor/],
  ['bahce', /bahce|yikama|peyzaj|kamp|karavan/],
];

/** kadmec.com kategori adreslerinden (slug) vitrin grubu. Hiçbiri tutmazsa "tarim". */
export function kadmecGroup(slugs) {
  const hay = (slugs || []).filter((s) => s && s !== 'yeni-eklenen-urunler').join(' ');
  for (const [group, re] of RULES) if (re.test(hay)) return group;
  return 'tarim';
}

/** Merchant listesindeki kategori yolu (slug'a çevrilmiş, üstten alta): en alt kategoriden başlanarak ilk tutan kural kazanır. */
export function kadmecGroupForPath(path) {
  for (const seg of [...(path || [])].reverse()) {
    for (const [group, re] of RULES) if (re.test(seg)) return group;
  }
  return 'tarim';
}
