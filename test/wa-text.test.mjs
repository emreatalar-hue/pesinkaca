import test from 'node:test';
import assert from 'node:assert/strict';
import { waHref, waProductText, waGeneralText } from '../lib/contact.js';

test('WhatsApp açılış metni: Emre\'nin kalıbı', () => {
  assert.equal(waProductText({ name: 'Osculati Firar 5/8"' }), 'Merhaba Pesinkaça! Osculati Firar 5/8" hakkında bilgi alabilir miyim?');
  assert.equal(waGeneralText, 'Merhaba Pesinkaça! Bilgi alabilir miyim?');
  const u = new URL(waHref('0532 171 48 64', waProductText({ name: 'Çapa Makinesi' })));
  assert.equal(u.pathname, '/905321714864');
  assert.equal(u.searchParams.get('text'), 'Merhaba Pesinkaça! Çapa Makinesi hakkında bilgi alabilir miyim?');
});
