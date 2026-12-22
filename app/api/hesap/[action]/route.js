// Üye hesabı uçları: favoriler, kayıtlı adresler, fatura bilgisi ve misafir siparişlerin hesaba bağlanması.
// Durum değiştiren her istek Origin denetiminden (CSRF) ve hız sınırından geçer. Hesap işlemleri yalnız oturumdaki kullanıcının
// kendi kayıtlarına uygulanır: istekten kullanıcı kimliği alınmaz, adres/ürün kimlikleri sorguda kullanıcı kimliğiyle birlikte aranır.
import { NextResponse, after } from 'next/server';
import { currentCustomer } from '@/lib/auth.js';
import { clientIp } from '@/lib/ip.js';
import { sameOrigin, readJson, rateLimit, audit } from '@/lib/security.js';
import { listFavorites, addFavorites, removeFavorite, favoriteProductsResolved } from '@/lib/favorites.js';
import { listAddresses, saveAddress, deleteAddress, makeDefaultAddress, getInvoice, saveInvoice, deleteInvoice } from '@/lib/saved-info.js';
import { requestOrderLink, confirmOrderLink, linkFeatureReady, LINK_SENT_TEXT } from '@/lib/guest-orders.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };
const fail = (status, error, extra = {}) => NextResponse.json({ ok: false, error, ...extra }, { status, headers: NO_STORE });
const okJson = (data = {}) => NextResponse.json({ ok: true, ...data }, { headers: NO_STORE });
const SLOW = 'Çok fazla istek. Lütfen biraz sonra tekrar deneyin.';
const LOGIN = 'Önce giriş yapın.';

// Favori listesi (üye): okumadır, Origin gerekmez; yanıt yalnız oturum sahibinin listesidir.
export async function GET(request, { params }) {
  const { action } = await params;
  if (action !== 'favori') return fail(404, 'Bulunamadı.');
  const me = await currentCustomer();
  if (!me) return okJson({ member: false, ids: null });
  return okJson({ member: true, ids: await listFavorites(me.id) });
}

const MEMBER_ACTIONS = new Set(['favori-ekle', 'favori-cikar', 'adres-kaydet', 'adres-sil', 'adres-varsayilan', 'fatura-kaydet', 'fatura-sil', 'siparis-bagla-iste', 'siparis-bagla-onay']);

export async function POST(request, { params }) {
  const { action } = await params;
  if (action !== 'favori-urunler' && !MEMBER_ACTIONS.has(action)) return fail(404, 'Bulunamadı.');
  if (!sameOrigin(request)) return fail(403, 'Geçersiz istek kaynağı.');
  const ip = clientIp(request.headers);
  let body;
  try {
    body = await readJson(request, 12_000);
  } catch {
    return fail(400, 'Geçersiz istek.');
  }

  try {
    // Favoriler sayfası ürün bilgisi (misafir ve üye): herkese açık ürün bilgisi; adres başına dakikada 60.
    if (action === 'favori-urunler') {
      if (!(await rateLimit(`fav-products:${ip}`, 60, 60))) return fail(429, SLOW);
      const fav = await favoriteProductsResolved(body.ids);
      return okJson({ products: fav.products, renamed: fav.renamed });
    }

    const me = await currentCustomer();
    if (!me) return fail(401, LOGIN, { login: true });
    if (!(await rateLimit(`hesap:${me.id}`, 120, 600)) || !(await rateLimit(`hesap-ip:${ip}`, 300, 600))) return fail(429, SLOW);

    switch (action) {
      case 'favori-ekle':
        return okJson({ ids: await addFavorites(me.id, Array.isArray(body.ids) ? body.ids : [body.id]) });
      case 'favori-cikar':
        return okJson({ ids: await removeFavorite(me.id, body.id) });

      case 'adres-kaydet': {
        const id = body.id == null || body.id === '' ? null : String(body.id);
        const r = await saveAddress(me.id, body.address && typeof body.address === 'object' ? body.address : {}, { id, makeDefault: body.makeDefault === true });
        if (r.error) return fail(400, r.error);
        return okJson({ id: r.id, addresses: await listAddresses(me.id) });
      }
      case 'adres-sil':
      case 'adres-varsayilan': {
        const r = action === 'adres-sil' ? await deleteAddress(me.id, String(body.id ?? '')) : await makeDefaultAddress(me.id, String(body.id ?? ''));
        if (r.error) return fail(404, r.error);
        return okJson({ addresses: await listAddresses(me.id) });
      }
      case 'fatura-kaydet': {
        const r = await saveInvoice(me.id, body.invoice && typeof body.invoice === 'object' ? body.invoice : {});
        if (r.error) return fail(400, r.error);
        return okJson({ invoice: await getInvoice(me.id) });
      }
      case 'fatura-sil':
        await deleteInvoice(me.id);
        return okJson({ invoice: null });

      case 'siparis-bagla-iste': {
        if (!linkFeatureReady()) return fail(404, 'Bulunamadı.');
        // Hesap başına saatte 3 e-posta.
        if (!(await rateLimit(`order-link:${me.id}`, 3, 3600))) return fail(429, 'Çok fazla istek yapıldı. Lütfen bir saat sonra tekrar deneyin.');
        // Yanıt misafir sipariş olup olmadığını belli etmez: sayım, belirteç ve gönderim yanıttan sonra yapılır; sipariş yoksa
        // e-posta gönderilmez (lib/password-reset.js düzeni).
        after(() => requestOrderLink(me).catch((err) => console.error('[order link]', String(err.message).replace(/[^\s<>@]+@[^\s<>]+/g, '<adres>'))));
        audit('order_link_request', { kind: 'customer', id: me.id, ip });
        return okJson({ message: LINK_SENT_TEXT });
      }
      case 'siparis-bagla-onay': {
        if (!(await rateLimit(`order-link-do:${ip}`, 10, 3600))) return fail(429, SLOW);
        const r = await confirmOrderLink(String(body.token || ''), me);
        if (r.error) return fail(400, r.error);
        audit('order_link', { kind: 'customer', id: me.id, ip, meta: { linked: r.linked } });
        return okJson({ linked: r.linked });
      }
      default:
        return fail(404, 'Bulunamadı.');
    }
  } catch (err) {
    console.error(`[hesap ${action}]`, err.message);
    return fail(500, 'İşlem şu an yapılamadı. Lütfen biraz sonra tekrar deneyin.');
  }
}
