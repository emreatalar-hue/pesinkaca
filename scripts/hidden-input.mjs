// Konsolda gizli giriş: yazılan karakterler ekrana basılmaz (parola kabuk geçmişine ve ekrana düşmesin).
// Terminal değilse (ör. boru ile veri verildiyse) satırlar gizlemeden, sırayla okunur.
import { createInterface } from 'node:readline';

let rl = null;
const queue = [];
const waiting = [];
let closed = false;

function reader(input, output) {
  if (rl) return rl;
  rl = createInterface({ input, output, terminal: Boolean(input.isTTY) });
  if (input.isTTY) {
    // readline'ın yankısı yutulur; yalnız satır sonu yazılır.
    rl._writeToOutput = (s) => {
      if (s.includes('\n') || s.includes('\r')) output.write('\n');
    };
  }
  rl.on('line', (line) => (waiting.length ? waiting.shift().resolve(line) : queue.push(line)));
  rl.on('close', () => {
    closed = true;
    while (waiting.length) waiting.shift().reject(new Error('Giriş kapandı.'));
  });
  rl.on('SIGINT', () => {
    output.write('\n');
    rl.close();
  });
  return rl;
}

export function askHidden(question, { input = process.stdin, output = process.stdout } = {}) {
  reader(input, output);
  output.write(question);
  if (queue.length) return Promise.resolve(queue.shift());
  if (closed) return Promise.reject(new Error('Giriş kapandı.'));
  return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
}

/** Okuyucuyu kapatır (betik bitince süreç asılı kalmasın). */
export function closeInput() {
  if (rl && !closed) rl.close();
}
