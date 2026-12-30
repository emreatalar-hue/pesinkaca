import test from 'node:test';
import assert from 'node:assert/strict';
import robots from '../app/robots.js';

test('robots: noindex teklif/filtre adresleri kapalı, teklif görselleri ve sayfalama açık', () => {
  const d = robots().rules[0].disallow;
  for (const p of ['/teklif?', '/favoriler', '/karsilastir', '/*?fiyat=', '/*&fiyat=', '/*?sirala=', '/*&marka=']) assert.ok(d.includes(p), p);
  assert.ok(!d.includes('/teklif'), '/teklif-foto/ görselleri engellenmemeli');
  assert.ok(!d.some((x) => x.includes('sayfa')), 'sayfalama açık kalmalı');
});
