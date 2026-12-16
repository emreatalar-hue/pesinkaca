// Yönetici hesabı oluşturur:  node scripts/create-admin.mjs <kullanıcı adı>
// Parola komut satırına yazılmaz (kabuk geçmişine düşmesin diye); sorulur ya da ADMIN_PASSWORD ortam değişkeninden okunur.
import { pool } from '../lib/db.js';
import { createAdmin } from '../lib/accounts.js';
import { passwordProblem } from '../lib/password.js';
import { askHidden, closeInput } from './hidden-input.mjs';

const username = process.argv[2];
if (!username || !/^[a-z0-9._-]{3,40}$/i.test(username)) {
  console.error('Kullanım: node scripts/create-admin.mjs <kullanıcı adı>  (3-40 karakter: harf, rakam, nokta, tire)');
  process.exit(1);
}
let password = process.env.ADMIN_PASSWORD;
if (!password) {
  let again;
  try {
    password = await askHidden('Parola (en az 14 karakter, ekranda görünmez): ');
    again = await askHidden('Parola (tekrar): ');
  } catch (e) {
    console.error(`${e.message} Hesap oluşturulmadı.`);
    await pool().end();
    process.exit(1);
  }
  closeInput();
  if (password !== again) {
    console.error('Parolalar aynı değil. Hesap oluşturulmadı.');
    await pool().end();
    process.exit(1);
  }
}
const problem = passwordProblem(password, { min: 14 });
if (problem) {
  console.error(problem);
  process.exit(1);
}
const id = await createAdmin({ username, password });
console.log(id ? `Yönetici oluşturuldu: ${username}. https://pesinkaca.com/admin/giris adresinden girin.` : 'Bu kullanıcı adı zaten var. Parolasını yenilemek için: node scripts/admin-password.mjs ' + username.toLowerCase());
await pool().end();
