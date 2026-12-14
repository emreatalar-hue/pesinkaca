#!/usr/bin/env python3
# KBK Makine resimli fiyat listesi (PDF) → data/kbk-products.json + satır fotoğrafları.
# Geliştirme aracıdır (sunucuda çalışmaz): pdfplumber ve poppler-utils (pdfimages, pdftoppm) gerekir.
#   python3 -I scripts/kbk-import.py <liste.pdf> <depo kökü> <fotoğraf çıktı klasörü>
#   node scripts/kbk-photos.mjs <fotoğraf çıktı klasörü>        # public/kbk/<kod>.webp üretir
# JSON'a PDF'teki her satır ham haliyle yazılır (atlanacaklar dahil); fiyat kuralları, civata/sıfır fiyat elemesi ve 4'lü paket
# kuralları lib/sync/kbk.js'tedir. Ürün kodu (sku) burada bir kez verilir ve sabittir:
#   KBK kodu olan satır     → KBK-<kod>                    (KOD.1001 → KBK-1001)
#   aynı KBK kodu iki satırda → KBK-<kod>-<OEM, boşluksuz> (ikisi de; sıraya bağlı değil)
#   KBK kodu yok            → KBK-OEM-<OEM, boşluksuz>
# Yeni liste gelince betik yeniden çalıştırılır; mevcut ürünlerin kodu aynı kalır, listeden çıkan kod eşitlemede satıştan kalkar.
import json, re, subprocess, sys, os
import pdfplumber
from PIL import Image, ImageChops, ImageStat

PDF, ROOT, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
TMP = os.path.join(OUT, '_raw')
os.makedirs(TMP, exist_ok=True)

subprocess.run(['pdfimages', '-all', '-p', PDF, os.path.join(TMP, 'img')], check=True)
subprocess.run(['pdftoppm', '-r', '200', '-png', PDF, os.path.join(TMP, 'page')], check=True)
lst = subprocess.run(['pdfimages', '-list', PDF], capture_output=True, text=True, check=True).stdout.splitlines()[2:]
by_page = {}
for line in lst:
    f = line.split()
    pg, num, w, h, enc = int(f[0]), int(f[1]), int(f[3]), int(f[4]), f[8]
    ext = 'jpg' if enc == 'jpeg' else 'png'
    by_page.setdefault(pg, []).append(dict(w=w, h=h, file=os.path.join(TMP, f'img-{pg:03d}-{num:03d}.{ext}')))

pdf = pdfplumber.open(PDF)


def page_png(pn):
    n = len(str(len(pdf.pages)))
    return os.path.join(TMP, f'page-{pn:0{n}d}.png')


def oriented(pn, page, im):
    """Gömülü fotoğraf sayfada döndürülmüş olabilir: sayfa görüntüsüyle en iyi örtüşen yön seçilir."""
    s = 200 / 72
    shot = Image.open(page_png(pn)).convert('L')
    crop = shot.crop((int(im['x0'] * s), int(max(0, im['top']) * s), int(im['x1'] * s), int(min(page.height, im['bottom']) * s)))
    src = Image.open(im['file']).convert('RGB')
    best = None
    for rot in (0, 90, 180, 270):
        r = src.rotate(rot, expand=True)
        d = ImageStat.Stat(ImageChops.difference(r.convert('L').resize(crop.size), crop)).mean[0]
        if best is None or d < best[1]:
            best = (rot, d, r)
    return best[2]


def price_of(text):
    t = (text or '').strip()
    if re.fullmatch(r'\d{1,3}(\.\d{3})*,\d{2}', t):
        return float(t.replace('.', '').replace(',', '.'))
    if re.fullmatch(r'\d+,\d{2}', t):
        return float(t.replace(',', '.'))
    if re.fullmatch(r'\d+\.\d{2}', t):  # "15.00" (listede bir kez)
        return float(t)
    return None


rows, section = [], None
for pn, page in enumerate(pdf.pages, 1):
    ims = []
    for a, b in zip(page.images, by_page.get(pn, [])):
        assert tuple(a['srcsize']) == (b['w'], b['h']), (pn, a['srcsize'], b)
        ims.append(dict(top=a['top'], bottom=a['bottom'], x0=a['x0'], x1=a['x1'], file=b['file'], used=False))
    words = page.extract_words()
    for t in page.find_tables():
        for row in t.rows:
            cells = [(page.crop(c).extract_text() or '').strip() if c else None for c in row.cells]
            pic, oem, fin, kod, desc, price = cells[:6]
            if fin is None and kod is None:
                if oem:
                    section = oem
                continue
            if oem in ('FORD OEM', 'RENAULT OEM'):
                continue
            y0, y1 = row.cells[4][1], row.cells[4][3]
            if oem is None or '\n' in oem:
                # Birleşik OEM hücresi (ör. KOD.1102-1105): satırın yüksekliğindeki sözcükler alınır.
                oem = ' '.join(w['text'] for w in words if 70 < w['x0'] < 150 and y0 <= w['top'] < y1)
            best, bo = None, 0
            for im in ims:
                if im['x0'] > 120:
                    continue
                ov = min(y1, im['bottom']) - max(y0, im['top'])
                if ov > bo:
                    bo, best = ov, im
            photo = None
            if best and not best['used'] and bo >= 0.5 * (best['bottom'] - best['top']):
                best['used'] = True
                photo = oriented(pn, page, best)
            m = re.search(r'(\d{4})', kod or '')
            rows.append(dict(
                kod=m.group(1) if m else None,
                oem=re.sub(r'\s+', ' ', oem or '').strip(),
                finish=re.sub(r'\s+', ' ', fin or '').strip(),
                desc=re.sub(r'\s+', ' ', desc or '').strip(),
                priceText=(price or '').strip(),
                pdfPrice=price_of(price),
                order=bool(re.search(r'S[İI]?[PA]+R[İI]?[ŞS]', (pic or '') + ' ' + (price or ''), re.I)),
                section=section,
                page=pn,
                _photo=photo,
            ))

compact = lambda s: re.sub(r'[^A-Z0-9]', '', s.upper())
count = {}
for r in rows:
    if r['kod']:
        count[r['kod']] = count.get(r['kod'], 0) + 1
for r in rows:
    if r['kod'] and count[r['kod']] == 1:
        r['sku'] = f"KBK-{r['kod']}"
    elif r['kod']:
        r['sku'] = f"KBK-{r['kod']}-{compact(r['oem'])}"
    else:
        r['sku'] = f"KBK-OEM-{compact(r['oem'])}"
skus = [r['sku'] for r in rows]
assert len(skus) == len(set(skus)), 'ürün kodları benzersiz değil'

for r in rows:
    photo = r.pop('_photo')
    r['image'] = None
    if photo is not None:
        name = r['sku'].lower()
        photo.save(os.path.join(OUT, f'{name}.png'))
        r['image'] = f'/kbk/{name}.webp'

data = {
    'source': 'KBK Makine Yedek Parça San. resimli fiyat listesi (PDF, 02.01.2025 / 10.01.2025)',
    'note': "Ham PDF satırları. Fiyat = pdfPrice × 1,5 × 1,2 (KDV); civata satırları (KOD.1020 hariç) ve fiyatı 0 / yazmayan satırlar alınmaz; enjektör / külbütör 4'lü paket (× 4), enjektör bakır pul / fiberi 100'lü paket (× 100). Kurallar: lib/sync/kbk.js",
    'rows': [{k: r[k] for k in ('sku', 'kod', 'oem', 'finish', 'desc', 'priceText', 'pdfPrice', 'order', 'section', 'page', 'image')} for r in rows],
}
with open(os.path.join(ROOT, 'data', 'kbk-products.json'), 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, indent=1)
    f.write('\n')
print(f"{len(rows)} satır, fotoğraflı {sum(1 for r in rows if r['image'])}")
