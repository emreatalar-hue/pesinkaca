// PEKA konuşma motoru: Anthropic Messages API (akışlı, SSE) + araç döngüsü (katalog araçları bizde, web araçları Anthropic sunucusunda).
// Anahtar yalnız sunucuda (ANTHROPIC_API_KEY, lib/rewrite.js ile aynı istek biçimi). Bütçe kapısı her API çağrısından önce denetlenir;
// her çağrının maliyeti hemen günlük harcamaya yazılır. Müşteri metni modele kişisel veriler ayıklanarak gönderilir (asıl metin şifreli saklanır).
import { buildRequest } from './peka-prompt.js';
import { runTool } from './peka-tools.js';
import { redactPii } from './peka-text.js';
import { LIMITS, apiUrl, costOf, addCost, budgetReached, dailyLimitUsd, pekaModel, priceTable } from './peka-config.js';

export const FALLBACK_TEXT = 'Üzgünüm, şu an yanıt veremiyorum. Sorunuz için WhatsApp ya da telefonla temsilcimize ulaşabilirsiniz.';
export const BUDGET_TEXT = 'Şu an çok yoğunum ve yeni sorulara yanıt veremiyorum. Sorunuz için WhatsApp ya da telefonla temsilcimize ulaşabilirsiniz; size memnuniyetle yardımcı olurlar.';
export const TURNS_TEXT = 'Bu konuşma çok uzadı. Yeni bir soru için "Yeni konuşma"yı kullanabilir ya da WhatsApp / telefonla temsilcimize ulaşabilirsiniz.';
const REFUSAL_TEXT = 'Bu konuda yardımcı olamıyorum. Mağazamız, ürünlerimiz, kargo, ödeme ya da iade hakkında sorularınızı yanıtlayabilirim.';
const TOOL_RESULT_MAX = 12_000;
const STATUS = { search_products: 'Ürünlere bakıyorum…', get_product: 'Ürün bilgisine bakıyorum…', web_search: 'Webde arıyorum…', web_fetch: 'Üreticinin sayfasını okuyorum…' };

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
    result() {
      if (error) throw Object.assign(new Error(`API akış hatası: ${error.message || error.type || ''}`), { status: error.type === 'overloaded_error' ? 529 : 500 });
      return { content: content.filter(Boolean), stop_reason: stop, usage };
    },
  };
}

/** Tek API çağrısı (akışlı; yanıt JSON gelirse de çalışır). */
export async function callApi(body, { fetchImpl = fetch, env = process.env, onText, timeoutMs = 60_000 } = {}) {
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
  await readSse(res.body, (ev) => asm.handle(ev));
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
  const messages = history.slice(-LIMITS.historyMessages).filter((m) => m.text).map((m) => ({ role: m.role, content: m.role === 'user' ? redactPii(m.text) : m.text }));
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
  let left = { searches: LIMITS.webSearches, fetches: LIMITS.webFetches };
  let web = true;
  const onText = (t) => {
    if (!roundText && text && !/\n$/.test(text)) {
      text += '\n\n';
      emit('delta', { t: '\n\n' });
    }
    roundText = true;
    text += t;
    emit('delta', { t });
  };

  for (let round = 0; round < LIMITS.toolRounds; round++) {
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
    const body = buildRequest({ model, messages: merged, seller, web, remaining: left });
    let res;
    try {
      res = await callApi(body, { fetchImpl, env, onText });
    } catch (err) {
      // Web araçları reddedilirse (ör. sürüm desteklenmiyor) bir kez web araçları olmadan denenir.
      if (err.status === 400 && web && round === 0 && !text) {
        console.error('[peka] web araçlarıyla istek reddedildi, web araçları kapatılarak yeniden deneniyor:', err.message);
        web = false;
        round--;
        continue;
      }
      throw err;
    }
    meta.rounds++;
    const c = costOf(res.usage, prices);
    total = addCost(total, c);
    await spend.add(c);
    left = { searches: Math.max(0, left.searches - c.searches), fetches: Math.max(0, left.fetches - c.fetches) };
    for (const s of sourcesOf(res.content)) if (!sources.has(s.url)) sources.set(s.url, s);
    for (const b of res.content) if (b.type === 'server_tool_use' && !tools.includes(b.name)) tools.push(b.name);

    if (res.stop_reason === 'pause_turn') {
      merged.push({ role: 'assistant', content: res.content });
      continue;
    }
    if (res.stop_reason === 'tool_use') {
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
            out = await runTool(b.name, b.input || {});
          }
        } catch (err) {
          console.error(`[peka] araç ${b.name}:`, err.message);
          out = { error: 'Araç şu an çalışmadı.' };
        }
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
  if (src.length) {
    meta.sources = src;
    emit('sources', { list: src });
  }
  return { text, cost: total, meta };
}
