// Hesaplama aracının önerdiği ürünler (ürün sayfasındaki araç kutusu açılınca istenir; components/araclar/ToolSlot.js).
// Liste sunucuda 10 dk saklanır (lib/araclar/katalog.js); yanıt tarayıcıda/ara bellekte 5 dk önbelleklenir. Yalnız vitrinde de görünen
// bilgiler döner (ad, fiyat, fotoğraf, adres, okunan teknik değerler).
import { NextResponse } from 'next/server';
import { toolProducts } from '@/lib/araclar/katalog.js';
import { TOOL_KEYS } from '@/lib/araclar/tools.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CACHE = { 'cache-control': 'public, max-age=300, stale-while-revalidate=300' };

export async function GET(_request, { params }) {
  const { arac } = await params;
  if (!TOOL_KEYS.includes(arac)) return NextResponse.json({ products: [] }, { status: 404, headers: { 'cache-control': 'no-store' } });
  try {
    return NextResponse.json({ products: await toolProducts(arac) }, { headers: CACHE });
  } catch (err) {
    console.error('[araclar]', err.message);
    return NextResponse.json({ products: [], error: 'server' }, { status: 500, headers: { 'cache-control': 'no-store' } });
  }
}
