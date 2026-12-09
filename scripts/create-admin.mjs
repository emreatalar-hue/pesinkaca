// Yönetici hesabı oluşturur:  node scripts/create-admin.mjs <kullanıcı adı>
// Parola komut satırına yazılmaz (kabuk geçmişine düşmesin diye); sorulur ya da ADMIN_PASSWORD ortam değişkeninden okunur.
import { createInterface } from 'node:readline/promises';
import { pool } from '../lib/db.js';
import { createAdmin } from '../lib/accounts.js';
import { passwordProblem } from '../lib/password.js';

const username = process.argv[2];
if (!username || !/^[a-z0-9._-]{3,40}$/i.test(username)) {
  console.error('Kullanım: node scripts/create-admin.mjs <kullanıcı adı>  (3-40 karakter: harf, rakam, nokta, tire)');
  process.exit(1);
}
let password = process.env.ADMIN_PASSWORD;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question('Parola (en az 14 karakter): ');
  rl.close();
}
const problem = passwordProblem(password, { min: 14 });
if (problem) {
  console.error(problem);
  process.exit(1);
}
const id = await createAdmin({ username, password });
console.log(id ? `Yönetici oluşturuldu: ${username}. İlk girişte iki adımlı doğrulama kurulumu istenecek.` : 'Bu kullanıcı adı zaten var.');
await pool().end();
