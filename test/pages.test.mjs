import test from 'node:test';
import assert from 'node:assert/strict';

const {
  CONSENT_COOKIE, CONSENT_MAX_AGE, DEFAULT_CONSENT, serializeConsent, parseConsent, readConsentCookie, consentCookieLine, allows,
} = await import('../lib/consent.js');
const { mapsHref, waHref } = await import('../lib/contact.js');
const policy = await import('../lib/policy.js');

const NOW = Date.UTC(2026, 11, 12, 12, 0, 0);

test('çerez izni: gidiş-dönüş ve varsayılan', () => {
  assert.equal(serializeConsent({ analytics: true }, NOW), `v2.a1.m0.${NOW / 1000}`);
  assert.deepEqual(parseConsent(serializeConsent({ analytics: true }, NOW), NOW), { necessary: true, analytics: true, marketing: false, decided: true, at: NOW });
  assert.equal(parseConsent(serializeConsent({ analytics: false, marketing: true }, NOW), NOW).marketing, true);
  assert.equal(DEFAULT_CONSENT.marketing, false, 'pazarlama varsayılan olarak kapalı');
  assert.equal(parseConsent(serializeConsent({ analytics: false }, NOW), NOW).analytics, false);
  assert.equal(parseConsent('', NOW), DEFAULT_CONSENT);
  assert.equal(DEFAULT_CONSENT.analytics, false, 'analiz varsayılan olarak kapalı');
  assert.equal(DEFAULT_CONSENT.decided, false);
});

test('çerez izni: geçersiz, eski sürüm, süresi dolmuş ve gelecekteki kayıt yeniden sorulur', () => {
  for (const v of ['v2.a2.m0.1', 'v0.a1.1765540800', 'v1.a1.1765540800', 'v2.a1.1765540800', 'v3.a1.m1.1765540800', 'x', 'v2.a1.m1.', 'v2.a1.m1.12abc', 'v2.a1.m1.1765540800;']) {
    assert.equal(parseConsent(v, NOW).decided, false, v);
  }
  const old = NOW - (CONSENT_MAX_AGE + 60) * 1000;
  assert.equal(parseConsent(serializeConsent({ analytics: true }, old), NOW).decided, false, '6 aydan eski');
  const almost = NOW - (CONSENT_MAX_AGE - 60) * 1000;
  assert.equal(parseConsent(serializeConsent({ analytics: true }, almost), NOW).decided, true, '6 aydan yeni');
  assert.equal(parseConsent(serializeConsent({ analytics: true }, NOW + 3600_000), NOW).decided, false, 'gelecek tarih');
  assert.ok(CONSENT_MAX_AGE >= 180 * 86400 && CONSENT_MAX_AGE <= 186 * 86400, '~6 ay');
});

test('çerez izni: Cookie dizesinden okuma ve çerez satırı', () => {
  assert.equal(readConsentCookie(`a=1; ${CONSENT_COOKIE}=v2.a0.m0.5; b=2`), 'v2.a0.m0.5');
  assert.equal(readConsentCookie(`x${CONSENT_COOKIE}=v1.a1.5`), '', 'benzer adlı çerez karışmaz');
  assert.equal(readConsentCookie(''), '');
  assert.equal(readConsentCookie(`${CONSENT_COOKIE}=%E0%A4%A`), '', 'bozuk kodlama');
  const line = consentCookieLine({ analytics: true }, { now: NOW });
  assert.match(line, new RegExp(`^${CONSENT_COOKIE}=v2\\.a1\\.m0\\.\\d+; Max-Age=${CONSENT_MAX_AGE}; Path=/; SameSite=Lax; Secure$`));
  assert.doesNotMatch(consentCookieLine({ analytics: false }, { secure: false, now: NOW }), /Secure/);
});

test('çerez izni: kategori izinleri', () => {
  assert.equal(allows(DEFAULT_CONSENT, 'necessary'), true, 'zorunlu her zaman açık');
  assert.equal(allows(DEFAULT_CONSENT, 'analytics'), false);
  assert.equal(allows({ analytics: true, decided: false }, 'analytics'), false, 'karar verilmeden izin yok');
  assert.equal(allows(parseConsent(serializeConsent({ analytics: true }, NOW), NOW), 'analytics'), true);
  assert.equal(allows(parseConsent(serializeConsent({ analytics: false }, NOW), NOW), 'analytics'), false);
  assert.equal(allows(null, 'analytics'), false);
  assert.equal(allows(parseConsent(serializeConsent({ analytics: true }, NOW), NOW), 'marketing'), false, 'analiz onayı pazarlama sayılmaz');
  assert.equal(allows(parseConsent(serializeConsent({ analytics: true }, NOW), NOW), 'reklam'), false, 'bilinmeyen kategori kapalı');
});

test('iletişim: Google Haritalar arama bağlantısı', () => {
  const href = mapsHref('Mansuroğlu Mah. 288 Sokak 31A Bayraklı / İzmir');
  assert.ok(href.startsWith('https://www.google.com/maps/search/?api=1&query='));
  assert.equal(decodeURIComponent(href.split('query=')[1]), 'Mansuroğlu Mah. 288 Sokak 31A Bayraklı / İzmir, Türkiye');
  assert.equal(decodeURIComponent(mapsHref('Bayraklı, İzmir, Türkiye').split('query=')[1]), 'Bayraklı, İzmir, Türkiye');
  assert.equal(mapsHref(''), '');
  assert.equal(waHref('+90 532 171 48 64'), 'https://wa.me/905321714864');
});

test('politika: iade sayfasındaki süreler sözleşme metinleriyle aynı', async () => {
  const { readFile } = await import('node:fs/promises');
  // Sözleşme ve ön bilgilendirme metinlerinin tek kaynağı lib/legal-docs.js.
  const docs = await readFile(new URL('../lib/legal-docs.js', import.meta.url), 'utf8');
  assert.ok(!/\b10 gün\b/.test(docs), 'eski 10 günlük süre kalmamalı');
  // İade kargosu cümlesi tek sabittir (returnCarrierRule; PEKA da kullanır): iki metnin çıktısında da bulunur.
  const LD = await import('../lib/legal-docs.js');
  for (const html of [LD.preInfoHtml({ seller: {}, payDays: 3 }), LD.contractHtml({ seller: {}, payDays: 3 })]) assert.match(html, /İade kargo ücreti alıcıdan alınmaz/, 'iki metinde de ücretsiz iade kargosu');
  for (const [name, text] of [['sözleşme/ön bilgilendirme', docs]]) {
    assert.ok(text.includes(`teslim aldığı tarihten itibaren ${policy.WITHDRAWAL_DAYS} gün`), `${name}: cayma süresi`);
    assert.ok(text.includes(`${policy.REFUND_DAYS} gün içinde`), `${name}: geri ödeme süresi`);
    assert.ok(text.includes(`bildiriminden itibaren ${policy.RETURN_SEND_DAYS} gün`) || text.includes(`bildirimden itibaren ${policy.RETURN_SEND_DAYS} gün`), `${name}: geri gönderme süresi`);
    assert.ok(text.includes(`${policy.MAX_DELIVERY_DAYS} günü aşamaz`), `${name}: en uzun teslim süresi`);
  }
  assert.equal(policy.SHIP_WITHIN, '1–3 iş günü');
});

test('mobil menü: bölümler, kısa tarih ve CSP uyumlu işaretleme', async () => {
  const { toDepartments } = await import('../lib/departments.js');
  const { shortStamp } = await import('../lib/format.js');
  const { readFile } = await import('node:fs/promises');
  const depts = toDepartments([
    { slug: 'tarim', name: 'Tarım', n: 3 },
    { slug: 'otomotiv-yedek-parca', name: 'Otomotiv Yedek Parça', n: 9 },
    { slug: 'yeni-grup', name: 'Yeni', n: 1 },
  ]);
  assert.deepEqual(depts.map((d) => d.key), ['tarim-bahce', 'yedek', 'diger']);
  assert.equal(depts[1].items[0].slug, 'otomotiv-yedek-parca', 'otomotiv grubu Yedek Parça ve Hırdavat altında');
  assert.equal(shortStamp('2026-12-14T18:20:00Z'), '14.12 21:20', 'İstanbul saati, gün.ay saat:dakika');
  assert.equal(shortStamp('2026-01-05T06:07:00Z'), '05.01 09:07');

  const menu = await readFile(new URL('../components/MobileMenu.js', import.meta.url), 'utf8');
  assert.match(menu, /^'use client';/);
  assert.match(menu, /<details[\s\S]*<summary/, 'JavaScript olmadan da açılır (details/summary)');
  assert.match(menu, /href=\{`\/kategori\/\$\{c\.slug\}`\}/, 'kategori bağlantıları HTML içinde');
  assert.match(menu, /aria-modal/);
  assert.match(menu, /'Escape'/);
  assert.match(menu, /pk-noscroll/);
  assert.doesNotMatch(menu, /dangerouslySetInnerHTML|<script/, 'satır içi betik yok');
  const layout = await readFile(new URL('../app/layout.js', import.meta.url), 'utf8');
  assert.match(layout, /<MobileMenu depts=\{depts\} guides=\{hasGuides\} \/>/);
  assert.match(layout, /<DeptMenu depts=\{depts\} \/>/, 'masaüstü menüsü yerinde');
  const css = await readFile(new URL('../app/globals.css', import.meta.url), 'utf8');
  const z = (re) => Number(css.match(re)?.[1]);
  const header = z(/\.pk-header\{position:sticky;top:-?\d+px;z-index:(\d+)\}/);
  const headerOpen = z(/\.pk-mnav-open \.pk-header,[^{]+\{z-index:(\d+)\}/);
  const banner = z(/\.pk-cc\{position:fixed;[^}]*z-index:(\d+)/);
  assert.ok(headerOpen > banner && banner > header, `katman sırası çekmece (${headerOpen}) > çerez bandı (${banner}) > yapışkan arama (${header})`);
});

test('görünüm: dar ekran taşma ve satır kırma kuralları (ödeme, kart, süzgeç, karşılaştırma, küçük yazı)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width:800px\)\{\.pk-checkout\{grid-template-columns:minmax\(0,1fr\)\}/, 'ödeme ızgarası içerikle genişlemez');
  assert.match(css, /\.pk-checkout>\*\{min-width:0\}/);
  assert.match(css, /\.pk-coupon-row input\{flex:1 1 0;min-width:0;width:0;/);
  assert.match(css, /\.pk-receipt-form\{display:grid;grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css, /\.pk-total strong\{white-space:nowrap;/);
  assert.match(css, /\.pk-img\{position:relative;display:block;aspect-ratio:4\/3;min-height:0;overflow:hidden;/);
  assert.match(css, /\.pk-img img\{position:absolute;inset:0;/);
  assert.match(css, /@media \(max-width:430px\)\{\.pk-cmp-tg\{width:32px;/, 'dar ekranda karşılaştır düğmesi yalnız simge');
  assert.match(css, /\.pk-bar>\.pk-tools:first-child\{border-top:0;padding-top:0\}/);
  assert.match(css, /@media \(min-width:1024px\)\{\.pk-cmp\{table-layout:fixed\}\}/);
  assert.match(css, /\.pk-cmp td\{position:relative\}/);
  assert.match(css, /small\{font-size:max\(12px,\.83em\)\}/);
  assert.doesNotMatch(css, /font-size:(?:1[01]|[0-9])(?:\.\d+)?px/, 'en küçük yazı 12 px');
  assert.match(css, /body\{text-wrap:pretty\}/);
});

test('görünüm: sayfalardaki tutarlarda sayı ile TL bölünmez', async () => {
  const U = await import('../lib/ui-money.js');
  assert.equal(U.priceText(1597.16), '1.597,16\u00a0TL');
  assert.equal(U.feeText(), '300\u00a0TL');
  assert.match(U.priceNote(990), /\+300\u00a0TL kargo/);
  const S = await import('../lib/shipping.js');
  assert.equal(S.feeText(), '300 TL', 'e-posta/belge metinleri değişmez');
});
