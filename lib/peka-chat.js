// PEKA konuşma motoru: Anthropic Messages API (akışlı, SSE) + araç döngüsü (katalog araçları bizde, web araçları Anthropic sunucusunda).
// Anahtar yalnız sunucuda (ANTHROPIC_API_KEY, lib/rewrite.js ile aynı istek biçimi). Bütçe kapısı her API çağrısından önce denetlenir;
// her çağrının maliyeti hemen günlük harcamaya yazılır. Müşteri metni modele kişisel veriler ayıklanarak gönderilir (asıl metin şifreli saklanır).
import { buildRequest } from './peka-prompt.js';
import { runTool } from './peka-tools.js';
import { redactPii } from './peka-text.js';
import { LIMITS, apiUrl, costOf, addCost, budgetReached, dailyLimitUsd, pekaModel, priceTable } from './peka-config.js';

/** Araç girdisindeki metinler de gizlenir (model gizlenmiş metni gördüğünden normalde zaten temizdir; ikinci katman). */
export const redactInput = (input) => Object.fromEntries(Object.entries(input || {}).map(([k, v]) => [k, typeof v === 'string' ? redactPii(v) : v]));

// Asistan iletisi araç döngüsünde API'nin döndürdüğü haliyle AYNEN geri gönderilir (düşünme blokları ve önek denetimi gereği;
// https://platform.claude.com/docs/en/build-with-claude/thinking). Araç girdisinin gizlenmiş kopyası yalnız araca, günlüğe ve kayda gider.

export const FALLBACK_TEXT = 'Üzgünüm, şu an yanıt veremiyorum. Sorunuz için WhatsApp ya da telefonla temsilcimize ulaşabilirsiniz.';
export const BUDGET_TEXT = 'PEKA şu an yeni sorulara yanıt veremiyor. Sorunuz için WhatsApp ya da telefonla temsilcimize ulaşabilirsiniz; size memnuniyetle yardımcı olurlar.';
export const TURNS_TEXT = 'Bu konuşma çok uzadı. Yeni bir soru için "Yeni konuşma"yı kullanabilir ya da WhatsApp / telefonla temsilcimize ulaşabilirsiniz.';
const REFUSAL_TEXT = 'Bu konuda yardımcı olamıyorum. Mağazamız, ürünlerimiz, kargo, ödeme ya da iade hakkında sorularınızı yanıtlayabilirim.';
const TOOL_RESULT_MAX = 12_000;
const STATUS = { search_products: 'Ürünlere bakıyorum…', get_product: 'Ürün bilgisine bakıyorum…', web_search: 'Webde arıyorum…', web_fetch: 'Web sayfasını okuyorum…' };

/** Web sonuçlarında geçen adreslerin alan adları (yanıttaki dış bağlantılar yalnız bunlara izin verilir; lib/peka-text.js). */
export function hostsOf(content) {
  const out = new Set();
  const add = (u) => {
    try {
      const x = new URL(String(u));
      if (x.protocol === 'https:') out.add(x.hostname.toLowerCase());
    } catch {
      /* geçersiz adres */
    }
  };
  for (const b of content || []) {
    if (b.type === 'server_tool_use' && b.name === 'web_fetch') add(b.input?.url);
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content) add(r?.url);
    if (b.type === 'web_fetch_tool_result') add(b.content?.url);
    if (b.type === 'text') for (const c of b.citations || []) add(c?.url);
  }
  return out;
}

/**
 * SSE gövdesini olay olay okur. body: ReadableStream (Uint8Array). onEvent({ event, data }) her olayda çağrılır.
 */
export async function readSse(body, onEvent) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const flush = (chunk) => {
    let event = 'message';
    const data = [];
    for (const line of chunk.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (data.length) onEvent({ event, data: data.join('\n') });
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      flush(buf.slice(0, i));
      buf = buf.slice(i + 2);
    }
  }
  buf += dec.decode();
  if (buf.trim()) flush(buf);
}

/** Anthropic akış olaylarından mesajı kurar. Dönüş: { content, stop_reason, usage }. onText(metin) her metin parçasında. */
export function messageAssembler(onText = () => {}) {
  const content = [];
  const json = new Map();
  let stop = null;
  let usage = {};
  let error = null;
  return {
    handle(ev) {
      let d;
      try {
        d = JSON.parse(ev.data);
      } catch {
        return;
      }
      const type = d.type || ev.event;
      if (type === 'message_start') usage = { ...(d.message?.usage || {}) };
      else if (type === 'content_block_start') {
        content[d.index] = { ...d.content_block };
        if (d.content_block?.type === 'tool_use' || d.content_block?.type === 'server_tool_use') json.set(d.index, '');
      } else if (type === 'content_block_delta') {
        const b = content[d.index];
        if (!b) return;
        if (d.delta?.type === 'text_delta') {
          b.text = (b.text || '') + d.delta.text;
          onText(d.delta.text, b);
        } else if (d.delta?.type === 'input_json_delta') json.set(d.index, (json.get(d.index) || '') + (d.delta.partial_json || ''));
        else if (d.delta?.type === 'citations_delta') (b.citations ||= []).push(d.delta.citation);
        // Düşünme blokları (varsayılan açık modellerde): metin ve imza akışla gelir; araç döngüsünde değiştirilmeden geri gönderilir.
        else if (d.delta?.type === 'thinking_delta') b.thinking = (b.thinking || '') + (d.delta.thinking || '');
        else if (d.delta?.type === 'signature_delta') b.signature = (b.signature || '') + (d.delta.signature || '');
      } else if (type === 'content_block_stop') {
        if (json.has(d.index)) {
          const raw = json.get(d.index);
          try {
            content[d.index].input = raw ? JSON.parse(raw) : {};
          } catch {
            content[d.index].input = {};
          }
          json.delete(d.index);
        }
      } else if (type === 'message_delta') {
        if (d.delta?.stop_reason) stop = d.delta.stop_reason;
        if (d.usage) usage = { ...usage, ...Object.fromEntries(Object.entries(d.usage).filter(([, v]) => v !== null && v !== undefined)) };
      } else if (type === 'error') error = d.error || { message: 'API hatası' };
    },
    /** Akış yarıda kesilse de o ana kadar bildirilen kullanım (maliyet hesabı için). */
    usage() {
      return usage;
    },
    result() {
      if (error) throw Object.assign(new Error(`API akış hatası: ${error.message || error.type || ''}`), { status: error.type === 'overloaded_error' ? 529 : 500, usage });
      return { content: content.filter(Boolean), stop_reason: stop, usage };
    },
  };
}

/** Tek API çağrısı (akışlı; yanıt JSON gelirse de çalışır). */
export async function callApi(body, { fetchImpl = fetch, env = process.env, onText, timeoutMs = LIMITS.callTimeoutMs } = {}) {
  const res = await fetchImpl(apiUrl(env), {
    method: 'POST',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY || '', 'anthropic-version': env.ANTHROPIC_VERSION || '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const b = await res.json().catch(() => null);
    throw Object.assign(new Error(`API ${res.status}: ${b?.error?.message || ''}`), { status: res.status });
  }
  const ct = String(res.headers.get('content-type') || '');
  if (ct.includes('application/json')) {
    const m = await res.json();
    for (const b of m.content || []) if (b.type === 'text' && b.text) onText?.(b.text, b);
    return { content: m.content || [], stop_reason: m.stop_reason, usage: m.usage || {} };
  }
  const asm = messageAssembler(onText);
  try {
    await readSse(res.body, (ev) => asm.handle(ev));
  } catch (err) {
    // Akış yarıda koptu / süre doldu: o ana kadarki kullanım hataya eklenir (harcama yine yazılsın).
    err.usage = asm.usage();
    throw err;
  }
  return asm.result();
}

/** Metin bloklarındaki web alıntıları → [{ url, title }] (tekil, en çok 6, yalnız https). */
export function sourcesOf(content) {
  const out = new Map();
  for (const b of content || []) {
    if (b.type !== 'text') continue;
    for (const c of b.citations || []) {
      const url = String(c?.url || '');
      if (!/^https:\/\/[^\s"'<>]+$/.test(url) || out.has(url) || out.size >= 6) continue;
      out.set(url, { url, title: String(c.title || '').slice(0, 120) || new URL(url).hostname });
    }
  }
  return [...out.values()];
}

/**
 * Bir müşteri mesajını yanıtlar.
 * history: [{ role, text }] (önceki mesajlar, eskiden yeniye); userText: yeni mesaj (asıl metin);
 * emit(event, data): tarayıcıya olay (delta, status, form, handoff, sources); spend: { today(), add(cost) } (veritabanı);
 * onHandoff(): temsilci istendiğinde (konuşma işaretlenir). Dönüş: { text, cost, meta }.
 */
export async function runTurn({ history = [], userText, emit = () => {}, spend, seller = {}, onHandoff = async () => {}, fetchImpl = fetch, env = process.env }) {
  const model = pekaModel(env);
  const prices = priceTable(model, env);
  const limit = dailyLimitUsd(env);
  const messages = history.slice(-LIMITS.historyMessages).filter((m) => m.text).map((m) => ({ role: m.role, content: redactPii(m.text) })); // geçmişin tamamı (asistan metni dahil) gizlenerek gönderilir
  // API ardışık aynı rol istemez: geçmiş "user" ile başlamalı ve roller sırayla gelmelidir.
  while (messages.length && messages[0].role !== 'user') messages.shift();
  const merged = [];
  for (const m of messages) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) last.content += `\n\n${m.content}`;
    else merged.push({ ...m });
  }
  // Önceki mesaj yanıtsız kaldıysa (ör. bağlantı koptu) yeni mesajla birleşir.
  if (merged.length && merged[merged.length - 1].role === 'user') merged[merged.length - 1].content += `\n\n${redactPii(userText)}`;
  else merged.push({ role: 'user', content: redactPii(userText) });

  let total = costOf({}, prices);
  let text = '';
  let roundText = false;
  const tools = [];
  const sources = new Map();
  const meta = { rounds: 0, tools, form: false, handoff: false };
  // Araç tanımları mesaj boyunca SABİT kalır (önbellek): web hakları mesaj başında max_uses ile verilir, kullanım sayılır; hak dolduysa
  // araç sonucunda modele bildirilir, aşılırsa döngü durur (bir sonraki çağrı yapılmaz).
  const used = { searches: 0, fetches: 0 };
  const hosts = new Set();
  let web = true;
  // PEKA_THINKING: none (varsayılan; parametre gönderilmez = modelin varsayılanı, Sonnet 5.6'da uyarlamalı düşünme) | adaptive | disabled
  // (düşünmeyi kapatabilen modeller için; reddedilirse ayarsız yeniden denenir).
  const th = String(env.PEKA_THINKING ?? 'none').trim();
  // PEKA_EFFORT: düşünme ve yanıt derinliği (low varsayılan: mağaza soruları için yeterli, hızlı ve ucuz). none = gönderilmez.
  const ef = String(env.PEKA_EFFORT ?? 'low').trim();
  let effort = ef && ef !== 'none' ? ef : null;
  let thinking = th && th !== 'none' ? th : null;
  const started = Date.now();
  const onText = (t) => {
    if (!roundText && text && !/\n$/.test(text)) {
      text += '\n\n';
      emit('delta', { t: '\n\n' });
    }
    roundText = true;
    text += t;
    emit('delta', { t });
  };
  const charge = async (usage) => {
    const c = costOf(usage, prices);
    total = addCost(total, c);
    used.searches += c.searches;
    used.fetches += c.fetches;
    await spend.add(c);
  };

  for (let round = 0; round < LIMITS.toolRounds; round++) {
    if (Date.now() - started > LIMITS.turnMs) break;
    if (budgetReached(await spend.today(), limit)) {
      meta.budget = true;
      if (!text) {
        emit('budget', {});
        text = BUDGET_TEXT;
        emit('delta', { t: text });
      }
      break;
    }
    roundText = false;
    // Son tur (ya da süre yalnız bir çağrıya yetiyorsa): araçsız, yazılı yanıt zorunlu.
    const final = round === LIMITS.toolRounds - 1 || Date.now() - started > LIMITS.turnMs - LIMITS.callTimeoutMs;
    const body = buildRequest({ model, messages: merged, seller, web, thinking, effort, final });
    let res;
    try {
      res = await callApi(body, { fetchImpl, env, onText });
    } catch (err) {
      // Yarıda kalan çağrının kullanımı da harcamaya yazılır.
      if (err.usage) await charge(err.usage);
      // Model düşünme ayarını reddederse ayarsız bir kez yeniden denenir.
      if (err.status === 400 && thinking && /thinking/i.test(err.message || '')) {
        console.error('[peka] düşünme ayarı reddedildi, ayarsız yeniden deneniyor:', err.message);
        thinking = null;
        round--;
        continue;
      }
      if (err.status === 400 && effort && /effort|output_config/i.test(err.message || '')) {
        console.error('[peka] effort ayarı reddedildi, ayarsız yeniden deneniyor:', err.message);
        effort = null;
        round--;
        continue;
      }
      // Web araçları reddedilirse (ör. sürüm desteklenmiyor) web araçları olmadan bir kez yeniden denenir (hangi turda olursa olsun).
      if (err.status === 400 && web) {
        console.error('[peka] web araçlarıyla istek reddedildi, web araçları kapatılarak yeniden deneniyor:', err.message);
        web = false;
        round--;
        continue;
      }
      err.partial = text;
      throw err;
    }
    meta.rounds++;
    await charge(res.usage);
    for (const h of hostsOf(res.content)) hosts.add(h);
    for (const s of sourcesOf(res.content)) if (!sources.has(s.url)) sources.set(s.url, s);
    for (const b of res.content) if (b.type === 'server_tool_use' && !tools.includes(b.name)) tools.push(b.name);
    const overLimit = used.searches > LIMITS.webSearches || used.fetches > LIMITS.webFetches;
    const atLimit = used.searches >= LIMITS.webSearches || used.fetches >= LIMITS.webFetches;

    if (res.stop_reason === 'pause_turn') {
      if (overLimit) break;
      merged.push({ role: 'assistant', content: res.content });
      continue;
    }
    if (res.stop_reason === 'tool_use') {
      if (overLimit) break;
      merged.push({ role: 'assistant', content: res.content });
      const results = [];
      for (const b of res.content.filter((x) => x.type === 'tool_use')) {
        if (!tools.includes(b.name)) tools.push(b.name);
        let out;
        try {
          if (b.name === 'show_support_form') {
            meta.form = true;
            emit('form', { note: redactPii(String(b.input?.summary || '')).slice(0, 300) });
            out = { shown: true, note: 'Form müşteriye gösterildi. Kısa bir cümleyle formu doldurmasını rica et; kişisel bilgi isteme.' };
          } else if (b.name === 'show_human_contact') {
            meta.handoff = true;
            await onHandoff();
            out = { shown: true, note: 'WhatsApp ve telefon düğmeleri müşteriye gösterildi. Kısa bir cümleyle bildir; numara yazma.' };
          } else {
            if (STATUS[b.name]) emit('status', { text: STATUS[b.name] });
            out = await runTool(b.name, redactInput(b.input || {}));
          }
        } catch (err) {
          console.error(`[peka] araç ${b.name}:`, err.message);
          out = { error: 'Araç şu an çalışmadı.' };
        }
        if (atLimit && out && typeof out === 'object' && !Array.isArray(out)) out = { ...out, web_limit: 'Bu yanıt için web arama / sayfa okuma hakkın doldu; yeniden web aracı kullanma.' };
        const s = JSON.stringify(out);
        results.push({ type: 'tool_result', tool_use_id: b.id, content: s.length > TOOL_RESULT_MAX ? `${s.slice(0, TOOL_RESULT_MAX)}…` : s, ...(out?.error ? { is_error: true } : {}) });
      }
      merged.push({ role: 'user', content: results });
      continue;
    }
    if (res.stop_reason === 'refusal' && !text) {
      text = REFUSAL_TEXT;
      emit('delta', { t: text });
    }
    break;
  }
  if (!text.trim()) {
    text = FALLBACK_TEXT;
    emit('delta', { t: text });
    meta.fallback = true;
  }
  const src = [...sources.values()];
  // hosts: bu yanıtta web sonuçlarında geçen alan adları; yanıttaki dış bağlantılar yalnız bunlara verilir (lib/peka-text.js).
  if (hosts.size) meta.hosts = [...hosts].slice(0, 20);
  if (src.length) meta.sources = src;
  if (src.length || hosts.size) emit('sources', { list: src, hosts: meta.hosts || [] });
  return { text, cost: total, meta };
}
