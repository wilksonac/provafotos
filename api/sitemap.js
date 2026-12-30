/**
 * Vercel Serverless Function — /sitemap.xml dinâmico
 * Consulta coleções públicas do Firestore via REST API e gera XML válido.
 */
const SITE_URL = 'https://wilksonfotografias.com.br';

function slugify(text = '') {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function getContentSlug(item = {}) {
  if (item.slug && String(item.slug).trim()) return slugify(item.slug);
  const base = slugify(item.titulo || item.nome || '');
  const shortId = String(item.id || '').replace(/^(wed_|post_)/, '').slice(-6);
  if (base && shortId) return `${base}-${shortId}`;
  return base || String(item.id || '');
}

function unwrapFirestoreValue(val) {
  if (!val || typeof val !== 'object') return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map(unwrapFirestoreValue);
  }
  if ('mapValue' in val) {
    const out = {};
    const fields = val.mapValue?.fields || {};
    Object.entries(fields).forEach(([k, v]) => {
      out[k] = unwrapFirestoreValue(v);
    });
    return out;
  }
  return null;
}

function docToObject(doc) {
  const name = String(doc?.name || '');
  const id = name.split('/').pop() || '';
  const out = { id };
  const fields = doc?.fields || {};
  Object.entries(fields).forEach(([k, v]) => {
    out[k] = unwrapFirestoreValue(v);
  });
  return out;
}

async function fetchCollection(projectId, collectionName) {
  if (!projectId) return [];
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${encodeURIComponent(collectionName)}?pageSize=200`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    return (data.documents || []).map(docToObject);
  } catch {
    return [];
  }
}

async function fetchDoc(projectId, docPath) {
  if (!projectId) return null;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${docPath}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data ? docToObject(data) : null;
  } catch {
    return null;
  }
}

function escapeXml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatLastMod(raw) {
  if (!raw) return new Date().toISOString().slice(0, 10);
  const str = String(raw).trim();
  const iso = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const br = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const d = new Date(str);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

module.exports = async function handler(req, res) {
  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();

  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    { loc: `${SITE_URL}/`, lastmod: today, changefreq: 'weekly', priority: '1.0' }
  ];

  const [aboutDoc, services, weddings, posts, vendorsDoc] = await Promise.all([
    fetchDoc(projectId, 'configuracoes/site_sobre'),
    fetchCollection(projectId, 'site_servicos'),
    fetchCollection(projectId, 'real_weddings'),
    fetchCollection(projectId, 'blog_posts'),
    fetchDoc(projectId, 'eventos/config_fornecedores')
  ]);

  if (aboutDoc && aboutDoc.ativo && (aboutDoc.titulo || aboutDoc.texto || aboutDoc.foto)) {
    urls.push({ loc: `${SITE_URL}/sobre`, lastmod: today, changefreq: 'monthly', priority: '0.8' });
  }

  const activeServices = (services || []).filter((s) => s && s.ativo !== false && s.nome);
  if (activeServices.length > 0) {
    urls.push({ loc: `${SITE_URL}/servicos`, lastmod: today, changefreq: 'monthly', priority: '0.85' });
  }

  if (weddings.length > 0) {
    urls.push({ loc: `${SITE_URL}/historias`, lastmod: today, changefreq: 'weekly', priority: '0.85' });
    weddings.forEach((w) => {
      const slug = getContentSlug(w);
      if (slug) {
        urls.push({
          loc: `${SITE_URL}/historias/${encodeURIComponent(slug)}`,
          lastmod: formatLastMod(w.data || w.createdAt),
          changefreq: 'monthly',
          priority: '0.75'
        });
      }
    });
  }

  if (posts.length > 0) {
    urls.push({ loc: `${SITE_URL}/dicas`, lastmod: today, changefreq: 'weekly', priority: '0.8' });
    posts.forEach((p) => {
      const slug = getContentSlug(p);
      if (slug) {
        urls.push({
          loc: `${SITE_URL}/dicas/${encodeURIComponent(slug)}`,
          lastmod: formatLastMod(p.createdAt),
          changefreq: 'monthly',
          priority: '0.75'
        });
      }
    });
  }

  const activeVendors = Array.isArray(vendorsDoc?.fornecedores)
    ? vendorsDoc.fornecedores.filter((v) => v && v.ativo !== false && v.nome)
    : [];
  if (activeVendors.length > 0) {
    urls.push({ loc: `${SITE_URL}/fornecedores`, lastmod: today, changefreq: 'monthly', priority: '0.7' });
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map(
      (u) =>
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
    ),
    '</urlset>'
  ].join('\n');

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  res.status(200).send(xml);
};
