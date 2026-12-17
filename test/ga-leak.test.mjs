// Gerçek tarayıcı denetimi (isteğe bağlı): onay verildikten sonra Google'a giden isteklerde sipariş erişim anahtarı (k) ve
// parola yenileme belirteci (t) hiç geçmemeli; hesap/giriş/parola sayfalarında Google'a hiç istek gitmemeli; onaydan önce de.
// Çalıştırmak için: GA4_ID=G-… GOOGLE_ADS_ID=AW-… ile başlatılmış site (GA_LEAK_SITE=http://localhost:3000), Playwright
// (PLAYWRIGHT_MODULE: modül yolu, varsayılan 'playwright'), Chrome (CHROME_PATH) ve yerel gtag.js dosyaları
// (GTAG_DIR/<ID>.js; https://www.googletagmanager.com/gtag/js?id=<ID> adresinden indirilir). Ürün adresi: GA_LEAK_PRODUCT.
// Ortam verilmezse test atlanır (npm test'te kendiliğinden çalışmaz).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SITE = process.env.GA_LEAK_SITE;
test('ölçüm: Google isteklerinde k=/t= sızıntısı yok (gerçek gtag.js)', { skip: !SITE && 'GA_LEAK_SITE tanımlı değil' }, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const K = 'GIZLIANAHTARK123';
  const T = 'GIZLIBELIRTECT456';
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  try {
    const ctx = await browser.newContext();
    const reqs = [];
    let cur = '';
    await ctx.route(/google|doubleclick|googlesyndication|googleadservices/, (route) => {
      const r = route.request();
      const m = /googletagmanager\.com\/gtag\/js\?id=([A-Z0-9-]+)/.exec(r.url());
      if (m) return route.fulfill({ status: 200, contentType: 'application/javascript', body: readFileSync(`${process.env.GTAG_DIR}/${m[1]}.js`, 'utf8') });
      reqs.push({ page: cur, text: `${r.url()} ${r.postData() || ''}` });
      return route.fulfill({ status: 204, body: '' });
    });
    const page = await ctx.newPage();
    const visit = async (path, wait = 4000) => {
      cur = path;
      await page.goto(SITE + path);
      await page.waitForTimeout(wait);
    };
    await visit(`${process.env.GA_LEAK_PRODUCT || '/'}?k=${K}&t=${T}`, 1000);
    assert.equal(reqs.length, 0, 'onaydan önce Google isteği yok');
    await page.click('text=Kabul et');
    await page.waitForTimeout(4000);
    await visit(`/siparis/PK-2026-QWERTY?k=${K}&dekont=ok`);
    await visit(`/ara?q=pompa&k=${K}&t=${T}`);
    assert.ok(reqs.length > 0, 'onaydan sonra ölçüm istekleri gönderildi');
    const n = reqs.length;
    for (const p of [`/sifre-yenile?t=${T}`, `/sifremi-unuttum?t=${T}`, `/hesap?k=${K}`, `/giris?t=${T}`]) await visit(p, 2500);
    assert.equal(reqs.length, n, 'hesap/giriş/parola sayfalarında Google isteği yok');
    const bad = reqs.filter((r) => [K, T].some((x) => r.text.includes(x) || r.text.includes(encodeURIComponent(x))));
    assert.deepEqual(bad.map((r) => r.page), [], 'k/t değeri Google isteğinde geçmez');
  } finally {
    await browser.close();
  }
});
