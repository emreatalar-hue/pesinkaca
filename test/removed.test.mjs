// Kaldırılan (gizlenen) ürünler: data/removed.json ve lib/removed.js. Çalıştırma: node --test test/removed.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('data/removed.json geçerli; kodlar büyük harfe çevrilir', async () => {
  const data = JSON.parse(readFileSync(new URL('../data/removed.json', import.meta.url), 'utf8'));
  assert.equal(typeof data, 'object');
  for (const [k, v] of Object.entries(data)) {
    assert.match(k, /^[A-Za-z0-9._-]{2,64}$/, k);
    assert.ok(typeof v === 'string' && v.length > 5, `${k}: neden yazılmalı`);
  }
  const { removedSkus } = await import('../lib/removed.js');
  const skus = await removedSkus();
  assert.equal(skus.length, Object.keys(data).length);
  assert.ok(skus.includes('49906990') && skus.includes('PRS89690304') && skus.includes('PRS875141275') && !skus.includes('ATALAR8611-5803'));
  assert.ok(skus.every((s) => s === s.toUpperCase()));
});

test('gizleme eşitlemenin sonunda çalışır, yeniden yazım kaldırılanları atlar', () => {
  const sync = readFileSync(new URL('../scripts/sync.mjs', import.meta.url), 'utf8');
  const i = sync.indexOf('applyRemovedProducts(');
  assert.ok(i > sync.indexOf('applyManualImages(') && i > sync.indexOf('applyManualDescriptions('), 'elle uygulamalardan sonra');
  const rw = readFileSync(new URL('../lib/rewrite.js', import.meta.url), 'utf8');
  assert.match(rw, /manual = manual\.concat\(await removedSkus\(\)\)/);
  const lib = readFileSync(new URL('../lib/removed.js', import.meta.url), 'utf8');
  assert.match(lib, /SET pending = true, in_stock = false/);
});
