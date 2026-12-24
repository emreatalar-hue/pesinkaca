import { NextResponse } from 'next/server';
import { clientIp } from '@/lib/ip.js';
import { sameOrigin, readJson } from '@/lib/security.js';
import { prepareMessage, streamMessage, history, support, markHuman } from '@/lib/peka-service.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Bir mesaj en çok LIMITS.toolRounds (4) × LIMITS.callTimeoutMs (45 sn) çağrı ve LIMITS.turnMs (170 sn) toplam sürer.
export const maxDuration = 180;

// PEKA yapay zekâ asistanı uçları (lib/peka-service.js):
//   POST /api/peka/mesaj   { cid?, text, path? } → text/event-stream (SSE) olaylar; hata akış açılmadan JSON döner.
//   POST /api/peka/destek  { cid, name, phone?, email?, note?, kvkk: true } → destek talebi
//   POST /api/peka/temsilci { cid } → konuşma "temsilci istendi" olarak işaretlenir
//   GET  /api/peka/gecmis?cid=…  → konuşma geçmişi (belirteç tarayıcıda; sunucuda yalnız özeti)
// POST'larda Origin denetimi (diğer formlarla aynı), gövde sınırı, IP başına hız sınırı.
const NO_STORE = { 'cache-control': 'no-store' };
const fail = (status, error) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

export async function GET(request, { params }) {
  const { action } = await params;
  if (action !== 'gecmis') return fail(404, 'Bulunamadı.');
  try {
    const r = await history(new URL(request.url).searchParams.get('cid') || '', clientIp(request.headers));
    return r.error ? fail(r.status, r.error) : NextResponse.json({ ok: true, ...r.data }, { headers: NO_STORE });
  } catch (err) {
    console.error('[peka gecmis]', err.message);
    return fail(500, 'Konuşma şu an yüklenemedi.');
  }
}

export async function POST(request, { params }) {
  const { action } = await params;
  if (!['mesaj', 'destek', 'temsilci'].includes(action)) return fail(404, 'Bulunamadı.');
  if (!sameOrigin(request)) return fail(403, 'Geçersiz istek kaynağı.');
  let body;
  try {
    body = await readJson(request, 8_000);
  } catch {
    return fail(400, 'Geçersiz istek.');
  }
  const ip = clientIp(request.headers);
  if (action === 'destek' || action === 'temsilci') {
    try {
      const r = await (action === 'destek' ? support : markHuman)(body, ip);
      return r.error ? fail(r.status, r.error) : NextResponse.json(r.data, { headers: NO_STORE });
    } catch (err) {
      console.error('[peka destek]', err.message);
      return fail(500, 'Talebiniz şu an kaydedilemedi. Lütfen biraz sonra tekrar deneyin ya da WhatsApp / telefonla bize ulaşın.');
    }
  }
  let prep;
  try {
    prep = await prepareMessage(body, ip);
  } catch (err) {
    console.error('[peka mesaj]', err.message);
    return fail(500, 'Mesajınız şu an iletilemedi. Lütfen biraz sonra tekrar deneyin.');
  }
  if (prep.error) return fail(prep.status, prep.error);
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const emit = (event, data) => {
        if (!open) return;
        try {
          controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data ?? {})}\n\n`));
        } catch {
          open = false; // tarayıcı bağlantıyı kapattı; yanıt yine de tamamlanıp kaydedilir
        }
      };
      try {
        await streamMessage(prep, emit);
      } catch (err) {
        console.error('[peka akış]', err.message);
        emit('error', { message: 'Bir sorun oluştu. Lütfen tekrar deneyin.' });
      } finally {
        if (open) controller.close();
      }
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' } });
}
