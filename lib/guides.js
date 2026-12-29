// Seçim rehberleri (/rehber): data/guides/<slug>.json dosyaları. Veritabanına dokunmaz; testler doğrudan kullanır.
// Biçim: { slug, title, seoTitle (≤48), description (120–155), topic, published, updated ("YYYY-MM-DD"), answer (düz metin),
//   sections: [{ h2, html }], faq: [{ q, a }], related: [{ group, sub?, label }], sources?: [{ title, url }] }
// Bozuk dosya siteyi düşürmez: atlanır ve günlüğe yazılır. Küçük kusurlar (uzunluk, izinsiz etiket, tanımsız kategori) sayfayı
// kapatmaz, temizlenir; ikisini de test/rehber.test.mjs yayından önce yakalar.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import sanitizeHtml from 'sanitize-html';
import groups from './sync/groups.js';
import { SUBGROUPS } from './sync/subgroups.js';
import { brandKey } from './rows.js';

export const GUIDE_TAGS = ['p', 'ul', 'ol', 'li', 'strong', 'h3', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a'];
export const GUIDE_SEO_TITLE_MAX = 48;
export const GUIDE_DESC = [120, 155];
const GROUP_SLUGS = new Set(groups.map((g) => g.slug));
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Yalnız site içi göreli adres ("//alan.com" ve "/\alan.com" dış adrestir).
const INTERNAL = /^\/(?![/\\])[^\s\\]*$/;

const isText = (v) => typeof v === 'string' && v.trim().length > 0;
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const isHttps = (v) => typeof v === 'string' && /^https:\/\/[^\s/]+\.[^\s]+$/.test(v);
const knownCategory = (group, sub) => GROUP_SLUGS.has(group) && (!sub || (SUBGROUPS[group] || []).some((s) => s.slug === sub));

/** Bölüm HTML'i: yalnız izinli etiketler; bağlantı yalnız site içi. Tablolar mobilde yatay kayan sarmalayıcıya alınır. */
export function guideHtml(html) {
  return sanitizeHtml(String(html || ''), {
    allowedTags: GUIDE_TAGS,
    allowedAttributes: { a: ['href'] },
    allowedSchemes: [],
    allowProtocolRelative: false,
    transformTags: { a: (tag, attribs) => ({ tagName: 'a', attribs: INTERNAL.test(attribs.href || '') ? { href: attribs.href } : {} }) },
  })
    .replace(/<thead>[\s\S]*?<\/thead>/g, (h) => h.replace(/<th>/g, '<th scope="col">'))
    .replace(/<table>/g, '<div class="pk-guide-table" role="region" aria-label="Tablo" tabindex="0"><table>')
    .replace(/<\/table>/g, '</table></div>');
}

/** Dosya içeriğini denetler. errors: rehber gösterilemez; warnings: gösterilir ama yayından önce düzeltilmelidir. */
export function checkGuide(raw, fileSlug = raw?.slug) {
  if (!isObj(raw)) return { errors: ['JSON nesnesi değil'], warnings: [] };
  const errors = [];
  const warnings = [];
  if (!SLUG.test(String(raw.slug || '')) || raw.slug !== fileSlug) errors.push('slug geçersiz ya da dosya adıyla aynı değil');
  for (const k of ['title', 'seoTitle', 'description', 'topic', 'answer']) if (!isText(raw[k])) errors.push(`${k} yok`);
  for (const k of ['published', 'updated']) if (!isDate(raw[k])) errors.push(`${k} YYYY-MM-DD değil`);
  if (!Array.isArray(raw.sections) || !raw.sections.length || !raw.sections.every((s) => isObj(s) && isText(s.h2) && isText(s.html))) errors.push('sections geçersiz');
  if (!Array.isArray(raw.faq) || !raw.faq.every((f) => isObj(f) && isText(f.q) && isText(f.a))) errors.push('faq geçersiz');
  if (!Array.isArray(raw.related) || !raw.related.every((r) => isObj(r) && isText(r.group) && isText(r.label) && (r.sub == null || typeof r.sub === 'string'))) errors.push('related geçersiz');
  if (raw.sources != null && (!Array.isArray(raw.sources) || !raw.sources.every((s) => isObj(s) && isText(s.title) && isText(s.url)))) errors.push('sources geçersiz');
  if (errors.length) return { errors, warnings };

  if (raw.updated < raw.published) warnings.push('updated, published tarihinden önce');
  if (raw.seoTitle.length > GUIDE_SEO_TITLE_MAX) warnings.push(`seoTitle ${raw.seoTitle.length} karakter (en çok ${GUIDE_SEO_TITLE_MAX})`);
  if (raw.description.length < GUIDE_DESC[0] || raw.description.length > GUIDE_DESC[1]) warnings.push(`description ${raw.description.length} karakter (${GUIDE_DESC.join('–')})`);
  for (const r of raw.related) if (!knownCategory(r.group, r.sub)) warnings.push(`tanımsız kategori: ${r.group}${r.sub ? `/${r.sub}` : ''}`);
  for (const s of raw.sources || []) if (!isHttps(s.url)) warnings.push(`kaynak adresi https değil: ${s.url}`);
  for (const t of [raw.title, raw.answer, ...raw.sections.map((s) => s.h2), ...raw.faq.flatMap((f) => [f.q, f.a])]) if (/<\/?[a-z][^>]*>/i.test(t)) warnings.push(`düz metin alanında HTML: ${t.slice(0, 40)}`);
  for (const { html } of raw.sections) {
    for (const [, tag, attrs] of html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/gi)) {
      if (!GUIDE_TAGS.includes(tag.toLowerCase())) warnings.push(`izinsiz etiket: ${tag}`);
      else if (tag.toLowerCase() !== 'a') { if (attrs.trim()) warnings.push(`izinsiz öznitelik: <${tag}${attrs}>`); } else {
        const href = attrs.match(/^\s+href="([^"]*)"\s*$/)?.[1];
        const cat = href?.match(/^\/kategori\/([^/?#]+)(?:\/([^/?#]+))?/);
        if (!href || !INTERNAL.test(href)) warnings.push(`izinsiz bağlantı: <a${attrs}>`);
        else if (cat && !knownCategory(cat[1], cat[2])) warnings.push(`tanımsız kategori bağlantısı: ${href}`);
      }
    }
  }
  return { errors, warnings };
}

/** Başlıktan sayfa içi bağlantı kimliği (Türkçe harfsiz); aynı kimlik ikinci kez gelirse "-2" eklenir. */
function anchor(text, used) {
  const s = brandKey(text).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'bolum';
  let id = s;
  for (let i = 2; used.has(id); i++) id = `${s}-${i}`;
  used.add(id);
  return id;
}

function buildGuide(raw) {
  const used = new Set(['kisa-cevap', 'sik-sorulanlar', 'urunler']); // sayfanın kendi bölümleri
  const { slug, title, seoTitle, description, topic, published, updated, answer, faq } = raw;
  return Object.freeze({
    slug, title, seoTitle, description, topic, published, updated, answer, faq,
    sections: raw.sections.map((s) => ({ id: anchor(s.h2, used), h2: s.h2, html: guideHtml(s.html) })),
    related: raw.related.filter((r) => knownCategory(r.group, r.sub)).map((r) => ({ group: r.group, sub: r.sub || null, label: r.label })),
    sources: (raw.sources || []).filter((s) => isHttps(s.url)),
  });
}

/** Klasördeki rehberleri okur. issues: [{ file, errors, warnings }] (yalnız sorunlu dosyalar). */
export function loadGuides(dir) {
  const guides = [];
  const issues = [];
  let files = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  } catch (err) {
    if (err.code !== 'ENOENT') issues.push({ file: dir, errors: [err.message], warnings: [] });
  }
  for (const file of files) {
    try {
      const raw = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      const { errors, warnings } = checkGuide(raw, file.slice(0, -5));
      if (errors.length || warnings.length) issues.push({ file, errors, warnings });
      if (!errors.length) guides.push(buildGuide(raw));
    } catch (err) {
      issues.push({ file, errors: [err.message], warnings: [] });
    }
  }
  guides.sort((a, b) => b.published.localeCompare(a.published) || a.slug.localeCompare(b.slug));
  return { guides, issues };
}

/** Bugünün tarihi (İstanbul), "YYYY-MM-DD". */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
/** Yayın tarihi gelmiş rehberler (gelecek tarihli rehber hiçbir yerde görünmez). */
export const publishedOnly = (guides, day = today()) => guides.filter((g) => g.published <= day);

// Dosyalar süreç boyunca bellekte kalır (yeni rehber dağıtımla gelir); yayın tarihi her çağrıda denetlenir.
let cache = null;
export function allGuides() {
  if (!cache) {
    const { guides, issues } = loadGuides(join(process.cwd(), 'data', 'guides'));
    for (const i of issues) console.error(`Rehber ${i.file}: ${[...i.errors, ...i.warnings].join('; ')}`);
    cache = guides;
  }
  return publishedOnly(cache);
}
export const guideBySlug = (slug) => allGuides().find((g) => g.slug === slug) || null;

/**
 * Kategori sayfasındaki "Seçim rehberi" bağlantıları (en çok 2). Alt kategoride önce o alt kategoriye, sonra kategorinin tamamına
 * bağlı rehberler; kategoride o gruba (ya da alt kategorisine) bağlı rehberler.
 */
export function guidesFor(guides, group, sub = null) {
  const has = (g, test) => g.related.some((r) => r.group === group && test(r));
  const first = guides.filter((g) => has(g, (r) => (sub ? r.sub === sub : !r.sub)));
  const rest = guides.filter((g) => !first.includes(g) && has(g, (r) => (sub ? !r.sub : true)));
  return [...first, ...rest].slice(0, 2);
}

const LONG_DATE = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
export const guideDate = (d) => LONG_DATE.format(new Date(d));

const crumbs = (items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map((x, i) => ({ '@type': 'ListItem', position: i + 1, ...x })) });
export const guideListLd = (base) => crumbs([{ name: 'Ana sayfa', item: `${base}/` }, { name: 'Rehberler', item: `${base}/rehber` }]);
/** Rehber sayfasının yapılandırılmış verisi: Article + BreadcrumbList. org: sitenin kuruluş verisi (lib/seo.js organizationLd). */
export function guideLd(base, g, org) {
  const url = `${base}/rehber/${g.slug}`;
  const { '@context': _, ...who } = org;
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: g.title,
      description: g.description,
      image: `${base}/opengraph-image.png`,
      datePublished: g.published,
      dateModified: g.updated,
      inLanguage: 'tr-TR',
      author: who,
      publisher: who,
      mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    },
    crumbs([{ name: 'Ana sayfa', item: `${base}/` }, { name: 'Rehberler', item: `${base}/rehber` }, { name: g.title, item: url }]),
  ];
}
