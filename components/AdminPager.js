/** Yönetim listelerinde sayfa bağlantıları (sunucu bileşeni). params: korunacak süzgeçler. */
export default function AdminPager({ base, params = {}, page, pages }) {
  if (pages <= 1) return null;
  const href = (p) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, String(v));
    if (p > 1) q.set('sayfa', String(p));
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  return (
    <nav className="pk-pager" aria-label="Sayfalar">
      {page > 1 && <a className="pk-chip" href={href(page - 1)} rel="prev">Önceki</a>}
      <span>Sayfa {page} / {pages}</span>
      {page < pages && <a className="pk-chip" href={href(page + 1)} rel="next">Sonraki</a>}
    </nav>
  );
}
