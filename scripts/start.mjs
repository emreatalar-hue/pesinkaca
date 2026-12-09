// Kapsayıcı başlangıcı: şemayı uygular, eşitleme işçisini ve web sunucusunu başlatır.
import { spawn } from 'node:child_process';
import { migrate } from './migrate.mjs';
import { pool } from '../lib/db.js';
import { encrypt, blindIndex } from '../lib/crypto.js';

for (const name of ['DATABASE_URL', 'DATA_KEYS', 'INDEX_KEY', 'APP_URL']) {
  if (!process.env[name]) {
    console.error(`Eksik ortam değişkeni: ${name}`);
    process.exit(1);
  }
}
// Anahtarlar hatalıysa site yarım çalışmasın: açılışta denenir.
try {
  encrypt('x', 'selftest');
  blindIndex('x', 'selftest');
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
try {
  new URL(process.env.APP_URL);
} catch {
  console.error('APP_URL "https://alanadi.com" biçiminde olmalı.');
  process.exit(1);
}
// Veritabanı kapsayıcısı henüz hazır değilse bir süre beklenir.
for (let i = 0; ; i++) {
  try {
    await migrate();
    break;
  } catch (err) {
    if (i >= 10) throw err;
    console.error(`Veritabanı bekleniyor: ${err.message}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}
await pool().end();

const children = [];
const start = (args, restart) => {
  const child = spawn(process.execPath, args, { stdio: 'inherit', env: process.env });
  children.push(child);
  child.on('exit', (code) => {
    if (restart) setTimeout(() => start(args, true), 30_000); // işçi düşerse yeniden başlar; site etkilenmez
    else process.exit(code ?? 1);
  });
};
if (process.env.SYNC_DISABLED !== '1') start(['scripts/sync.mjs'], true);
start(['node_modules/next/dist/bin/next', 'start', '-p', process.env.PORT || '3000', '-H', '0.0.0.0'], false);
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => children.forEach((c) => c.kill(sig)));
