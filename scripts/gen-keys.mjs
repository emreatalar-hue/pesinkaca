// Şifreleme anahtarlarını üretir. Çıktıyı Easypanel ortam değişkenlerine yapıştırın; başka hiçbir yere kaydetmeyin.
import { randomBytes } from 'node:crypto';
console.log(`DATA_KEYS=k1:${randomBytes(32).toString('base64')}`);
console.log(`INDEX_KEY=${randomBytes(32).toString('base64')}`);
