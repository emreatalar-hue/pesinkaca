// Ürün karşılaştırma: en fazla 4 ürünün fiyat, stok, marka, kategori ve özellik bilgisi (onay bekleyen ürünler hariç).
import { NextResponse } from 'next/server';
import { comparePayload } from '@/lib/catalog.js';
import { parseSlugParam } from '@/lib/compare-rules.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'cache-control': 'no-store' };

export async function GET(request) {
  const slugs = parseSlugParam(new URL(request.url).searchParams.get('s'));
  if (!slugs) return NextResponse.json({ ok: false, error: 'Geçersiz istek.' }, { status: 400, headers });
  try {
    // Eski adres (yerine yeni ürün eklenmiş ürün) yeni ürüne çözülür; renamed tarayıcıdaki listeyi yerinde günceller.
    return NextResponse.json({ ok: true, ...(await comparePayload(slugs)) }, { headers });
  } catch (err) {
    console.error('[compare]', err.message);
    return NextResponse.json({ ok: false, error: 'Ürünler şu an yüklenemedi.' }, { status: 500, headers });
  }
}
