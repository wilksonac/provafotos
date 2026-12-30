/**
 * Vercel Serverless Function — /api/client-recovery
 * Recuperação de acesso/senha para a Área do Cliente (Seleção de Fotos).
 * - Consulta o cliente no Firestore pelo e-mail informado;
 * - Busca a galeria vinculada (id_cliente ou clientes_permitidos);
 * - Envia e-mail de recuperação via Brevo (usando BREVO_API_KEY do servidor),
 *   sem nunca retornar a senha ou dados privados na resposta HTTP.
 */
const { isAllowedOrigin, escapeHtml } = require('./_verifyAdmin.js');

const BREVO_SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL || 'wilksonfotografias@gmail.com';
const BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || 'WILKSON FOTOGRAFIAS';
const SITE_URL = 'https://wilksonfotografias.com.br';

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) && email.length <= 200;
}

function unwrapValue(val) {
  if (!val || typeof val !== 'object') return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('arrayValue' in val) return (val.arrayValue?.values || []).map(unwrapValue);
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

async function runQuery(projectId, structuredQuery) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery })
  });
  if (!res.ok) return [];
  const rows = await res.json().catch(() => []);
  return rows.filter((r) => r && r.document).map((r) => docToObj(r.document));
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ error: 'Origem não autorizada.' });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const email = String(body.email || '').trim().toLowerCase();

  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Informe um endereço de e-mail válido.' });
  }

  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();

  const brevoKey = (process.env.BREVO_API_KEY || process.env.VITE_BREVO_API_KEY || '').trim();

  if (!projectId || !brevoKey) {
    return res.status(503).json({
      error: 'Serviço de recuperação por e-mail temporariamente indisponível. Fale com o fotógrafo pelo WhatsApp.'
    });
  }

  try {
    // 1. Buscar cliente pelo e-mail
    const clients = await runQuery(projectId, {
      from: [{ collectionId: 'clientes' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'email' },
          op: 'EQUAL',
          value: { stringValue: email }
        }
      },
      limit: 1
    });

    if (clients.length === 0) {
      return res.status(404).json({
        found: false,
        error:
          'Não encontramos este e-mail cadastrado. Use o mesmo e-mail informado ao fotógrafo ou chame no WhatsApp para confirmar seu cadastro.'
      });
    }

    const client = clients[0];

    // 2. Buscar galeria vinculada
    let events = await runQuery(projectId, {
      from: [{ collectionId: 'eventos' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'id_cliente' },
          op: 'EQUAL',
          value: { stringValue: client.id }
        }
      },
      limit: 3
    });

    if (events.length === 0) {
      events = await runQuery(projectId, {
        from: [{ collectionId: 'eventos' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'clientes_permitidos' },
            op: 'ARRAY_CONTAINS',
            value: { stringValue: client.id }
          }
        },
        limit: 3
      });
    }

    const galleryLinksHtml =
      events.length > 0
        ? events
            .map((evt) => {
              const link = evt.token ? `${SITE_URL}/?gallery=${encodeURIComponent(evt.token)}` : SITE_URL;
              return `<li style="margin:6px 0;"><a href="${link}" style="color:#1c1917;font-weight:bold;">${escapeHtml(evt.titulo || 'Minha Galeria')}</a></li>`;
            })
            .join('')
        : `<li><a href="${SITE_URL}" style="color:#1c1917;font-weight:bold;">Acessar Área do Cliente</a></li>`;

    const hasPassword = Boolean(String(client.senha || '').trim());
    const passwordBlock = hasPassword
      ? `<p style="margin:12px 0;font-size:14px;"><strong>Sua senha de acesso:</strong> <code style="background:#f5f5f4;padding:4px 8px;border-radius:4px;font-size:15px;">${escapeHtml(client.senha)}</code></p>`
      : `<p style="margin:12px 0;font-size:14px;">Seu acesso <strong>não exige senha</strong> — basta entrar com seu e-mail cadastrado (<strong>${escapeHtml(email)}</strong>).</p>`;

    const year = new Date().getFullYear();
    const htmlContent = `
      <div style="font-family:'Georgia',serif;max-width:600px;margin:0 auto;padding:36px 28px;border:1px solid #e7e5e4;border-radius:8px;color:#1c1917;background:#fafaf9;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="font-weight:300;letter-spacing:0.15em;margin:0;font-size:22px;">WILKSON FOTOGRAFIAS</h1>
          <p style="font-size:9px;text-transform:uppercase;letter-spacing:0.25em;color:#78716c;margin-top:6px;font-family:sans-serif;">Recuperação de Acesso à Galeria</p>
        </div>
        <p style="font-size:15px;line-height:1.6;">Olá, <strong>${escapeHtml(client.nome || 'Cliente')}</strong>,</p>
        <p style="font-size:14px;line-height:1.6;color:#44403c;">Recebemos seu pedido de recuperação de acesso à Área do Cliente.</p>
        <div style="background:#fff;border:1px solid #e7e5e4;padding:20px;margin:24px 0;border-radius:6px;font-family:sans-serif;">
          <p style="margin:0 0 8px 0;font-size:13px;color:#57534e;"><strong>E-mail cadastrado:</strong> ${escapeHtml(email)}</p>
          ${passwordBlock}
          <p style="margin:16px 0 6px 0;font-size:13px;color:#57534e;"><strong>Links de acesso:</strong></p>
          <ul style="margin:0;padding-left:18px;font-size:13px;">${galleryLinksHtml}</ul>
        </div>
        <p style="font-size:12px;color:#78716c;font-family:sans-serif;">Se você não solicitou este e-mail, pode ignorá-lo com segurança.</p>
        <hr style="border:0;border-top:1px solid #e7e5e4;margin:24px 0;" />
        <p style="font-size:10px;color:#a8a29e;text-align:center;margin:0;font-family:sans-serif;">Wilkson Fotografias &copy; ${year}</p>
      </div>
    `;

    const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': brevoKey,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        sender: { name: BREVO_SENDER_NAME, email: BREVO_SENDER_EMAIL },
        to: [{ email, name: String(client.nome || 'Cliente').slice(0, 120) }],
        subject: 'Seus dados de acesso à galeria — Wilkson Fotografias',
        htmlContent
      })
    });

    if (!brevoRes.ok) {
      const errData = await brevoRes.json().catch(() => ({}));
      console.error('[CLIENT-RECOVERY] Erro Brevo:', errData);
      return res.status(502).json({
        error: 'Não foi possível enviar o e-mail agora. Tente novamente ou fale com o fotógrafo pelo WhatsApp.'
      });
    }

    return res.status(200).json({
      ok: true,
      message: 'Enviamos os dados de acesso e o link da sua galeria para o e-mail informado. Verifique também a caixa de spam.'
    });
  } catch (err) {
    console.error('[CLIENT-RECOVERY] Erro:', err);
    return res.status(500).json({
      error: 'Erro ao processar a recuperação de acesso. Tente novamente ou chame no WhatsApp.'
    });
  }
};
