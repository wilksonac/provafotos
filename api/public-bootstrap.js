/**
 * Vercel Serverless Function — /api/public-bootstrap
 * Entrega rapidamente (via CDN Edge Cache) os dados públicos iniciais da Home
 * (contato sanitizado sem segredos, banner do Hero e destaques do portfólio)
 * para acelerar drasticamente o LCP mobile antes mesmo do SDK do Firebase conectar.
 */
const SECRET_KEYS = new Set([
  'mercado_pago_token',
  'wa_oficial_token',
  'wa_oficial_phone_id'
]);

function unwrapValue(val) {
  if (!val || typeof val !== 'object') return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) return (val.arrayValue?.values || []).map(unwrapValue);
  if ('mapValue' in val) {
    const out = {};
    Object.entries(val.mapValue?.fields || {}).forEach(([k, v]) => {
      out[k] = unwrapValue(v);
    });
    return out;
  }
  return null;
}

function docToObj(doc) {
  if (!doc) return null;
  const id = String(doc.name || '').split('/').pop() || '';
  const out = { id };
  Object.entries(doc.fields || {}).forEach(([k, v]) => {
    out[k] = unwrapValue(v);
  });
  return out;
}

function sanitizePublicContact(raw = {}) {
  const clean = {};
  Object.entries(raw || {}).forEach(([k, v]) => {
    if (!SECRET_KEYS.has(k)) clean[k] = v;
  });
  return clean;
}

async function fetchDoc(projectId, docPath) {
  if (!projectId) return null;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${docPath}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return docToObj(data);
  } catch {
    return null;
  }
}

async function fetchHighlights(projectId) {
  if (!projectId) return [];
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents:runQuery`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'portfolio' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'destaque' },
              op: 'EQUAL',
              value: { booleanValue: true }
            }
          },
          limit: 18
        }
      })
    });
    if (!res.ok) return [];
    const rows = await res.json().catch(() => []);
    return rows
      .filter((r) => r && r.document)
      .map((r) => {
        const d = docToObj(r.document);
        return {
          id: d.id,
          name: d.name || '',
          alt: d.alt || '',
          url: d.url || '',
          category: d.category || '',
          destaque: Boolean(d.destaque),
          banner: Boolean(d.banner),
          focal_point: d.focal_point || ''
        };
      });
  } catch {
    return [];
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();

  if (!projectId) {
    return res.status(200).json({ ok: false, contato: null, portfolio: [] });
  }

  const [contatoDoc, portfolio, aboutDoc, catsDoc] = await Promise.all([
    fetchDoc(projectId, 'configuracoes/contato'),
    fetchHighlights(projectId),
    fetchDoc(projectId, 'configuracoes/site_sobre'),
    fetchDoc(projectId, 'configuracoes/categorias_portfolio')
  ]);

  res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
  return res.status(200).json({
    ok: true,
    contato: contatoDoc ? sanitizePublicContact(contatoDoc) : null,
    portfolio,
    about: aboutDoc || null,
    portfolioCategories: Array.isArray(catsDoc?.categorias) ? catsDoc.categorias : null
  });
};
