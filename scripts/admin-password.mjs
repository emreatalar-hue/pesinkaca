// Yönetici hesapları (servis konsolunda):
//   node scripts/admin-password.mjs liste               → yönetici kullanıcı adlarını listeler
//   node scripts/admin-password.mjs <kullanıcı adı>     → o yöneticinin parolasını yeniler
// Parola komut satırına yazılmaz; gizli sorulur (ekranda görünmez) ve iki kez istenir.
// Yenilemede o yöneticinin tüm oturumları kapanır ve giriş kilitleri temizlenir.
import { pool, many, one, query } from '../lib/db.js';
import { hashPassword, passwordProblem } from '../lib/password.js';
import { askHidden, closeInput } from './hidden-input.mjs';

const arg = String(process.argv[2] || '').trim().toLowerCase();
const done = async (code = 0) => {
  closeInput();
  await pool().end();
  process.exit(code);
};

if (!arg) {
  console.error('Kullanım: node scripts/admin-password.mjs liste | <kullanıcı adı>');
  process.exit(1);
}

if (arg === 'liste') {
  const rows = await many('SELECT username, created_at FROM admins ORDER BY created_at');
  if (!rows.length) console.log('Yönetici hesabı yok. Oluşturmak için: node scripts/create-admin.mjs <kullanıcı adı>');
  for (const r of rows) console.log(`${r.username}  (oluşturulma: ${new Date(r.created_at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })})`);
  await done();
}

const admin = await one('SELECT id FROM admins WHERE username = $1', [arg]);
if (!admin) {
  console.error(`"${arg}" adında yönetici yok. Listelemek için: node scripts/admin-password.mjs liste`);
  await done(1);
}

let password;
try {
  password = await askHidden('Yeni parola (en az 14 karakter, ekranda görünmez): ');
  const again = await askHidden('Yeni parola (tekrar): ');
  if (password !== again) {
    console.error('Parolalar aynı değil. Değişiklik yapılmadı.');
    await done(1);
  }
} catch (e) {
  console.error(e.message);
  await done(1);
}
const problem = passwordProblem(password, { min: 14 });
if (problem) {
  console.error(`${problem} Değişiklik yapılmadı.`);
  await done(1);
}
await query('UPDATE admins SET password_hash = $2 WHERE id = $1', [admin.id, await hashPassword(password)]);
const closed = await query("DELETE FROM sessions WHERE kind = 'admin' AND subject_id = $1", [admin.id]);
await query('DELETE FROM login_locks WHERE key LIKE $1', [`admin:${admin.id}:%`]);
console.log(`Parola yenilendi: ${arg}. Kapatılan oturum: ${closed.rowCount}. https://pesinkaca.com/admin/giris adresinden yeni parolayla girin.`);
await done();
