import { Card } from './Vitrin.js';
import RailNav from './RailNav.js';
import groups from '@/lib/sync/groups.js';

const labels = Object.fromEntries(groups.map((g) => [g.slug, g.name]));

/** Ana sayfa vitrinleri: başlık, "Tümünü gör" bağlantısı ve ürün kartları (her ekranda tek satır, yatay kaydırılır). */
export default function Rails({ rails }) {
  if (!rails?.length) return null;
  return (
    <div className="pk-wrap pk-rails">
      {rails.map((r, ri) => (
        <section key={r.key} className="pk-rail" aria-labelledby={`pk-rail-${r.key}`}>
          <div className="pk-rail-head">
            <h2 id={`pk-rail-${r.key}`}>{r.title}</h2>
            <span className="pk-rail-tools">
              <a href={r.href}>Tümünü gör<span className="pk-sr"> ({r.title})</span></a>
              <RailNav target={`pk-rail-list-${r.key}`} title={r.title} />
            </span>
          </div>
          <ul id={`pk-rail-list-${r.key}`} className="pk-rail-list">
            {/* İlk rayın ilk kartları ilk ekrandadır: hemen yüklenir, ilki öncelikli (LCP). */}
            {r.items.map((p, i) => <Card key={p.id} p={p} label={labels[p.group] || ''} priority={ri === 0 && i < 4 ? (i === 0 ? 'high' : 'eager') : undefined} />)}
          </ul>
        </section>
      ))}
      <h2 id="tum-urunler" className="pk-rails-all">Tüm ürünler</h2>
    </div>
  );
}
