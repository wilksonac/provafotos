/**
 * Vercel Serverless Function (Raiz) - Proxy Seguro para WhatsApp Cloud API Oficial (Meta)
 * - `test` e `send_gallery_link`: exigem autenticação Admin (Firebase ID Token).
 * - `notify_event` (`selection_finalized` / `pix_approved`): aceita apenas templates estruturados
 *   da origem autorizada (wilksonfotografias.com.br), impedindo abuso como open relay.
 */
const { verifyFirebaseAdmin, isAllowedOrigin } = require("./_verifyAdmin.js");

const GRAPH_VERSION = process.env.META_WHATSAPP_API_VERSION || "v25.0";

function normalizeBrPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function cleanParam(val, maxLen = 200) {
  return String(val ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maxLen) || "-";
}

async function sendMetaTemplate({ token, phoneId, to, templateName, languageCode = "pt_BR", bodyParams = [] }) {
  const normalizedTo = normalizeBrPhone(to);
  if (!normalizedTo || normalizedTo.length < 10) {
    return { ok: false, status: 400, error: "Número de telefone inválido." };
  }

  const template = {
    name: String(templateName || "hello_world").trim(),
    language: { code: String(languageCode || "pt_BR").trim() },
  };

  if (Array.isArray(bodyParams) && bodyParams.length > 0) {
    template.components = [
      {
        type: "body",
        parameters: bodyParams.map((p) => ({ type: "text", text: cleanParam(p) })),
      },
    ];
  }

  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneId)}/messages`;
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: normalizedTo,
      type: "template",
      template,
    }),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const metaErr = data?.error || {};
    return {
      ok: false,
      status: resp.status,
      code: metaErr.code,
      error: metaErr.message || "Falha ao enviar mensagem pela Meta API.",
      details: metaErr,
    };
  }

  return { ok: true, status: resp.status, data };
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const allowedOrigin = isAllowedOrigin(req);
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const action = String(body.action || "").trim();

  // Credenciais: prioriza env vars da Vercel; fallback via header permitido apenas para ações autenticadas de Admin
  const isAdminAction = action === "test" || action === "send_gallery_link";
  const headerToken = isAdminAction && allowedOrigin ? String(req.headers["x-wa-token"] || "").trim() : "";
  const headerPhoneId = isAdminAction && allowedOrigin ? String(req.headers["x-wa-phone-id"] || "").trim() : "";
  const token = (process.env.META_WHATSAPP_TOKEN || headerToken).trim();
  const phoneId = (process.env.META_WHATSAPP_PHONE_ID || headerPhoneId).trim();

  if (!token || !phoneId) {
    return res.status(400).json({
      error: "WhatsApp API Oficial não configurado (faltam Phone Number ID e Access Token).",
    });
  }

  try {
    // 1) Ações exclusivas do Admin: teste e disparo manual de link da galeria
    if (action === "test" || action === "send_gallery_link") {
      const auth = await verifyFirebaseAdmin(req);
      if (!auth.ok) {
        return res.status(auth.status).json({ error: auth.error });
      }

      if (action === "test") {
        const to = body.to;
        const templateName = String(body.templateName || "hello_world").trim();
        const languageCode = String(body.languageCode || (templateName === "hello_world" ? "en_US" : "pt_BR")).trim();
        const result = await sendMetaTemplate({
          token,
          phoneId,
          to,
          templateName,
          languageCode,
          bodyParams: Array.isArray(body.bodyParams) ? body.bodyParams : [],
        });
        return res.status(result.ok ? 200 : result.status || 400).json(result);
      }

      if (action === "send_gallery_link") {
        const { to, clientName, galleryTitle, galleryUrl, templateName, languageCode } = body;
        const tpl = String(templateName || "convite_galeria").trim();
        const result = await sendMetaTemplate({
          token,
          phoneId,
          to,
          templateName: tpl,
          languageCode: String(languageCode || "pt_BR").trim(),
          bodyParams: [
            cleanParam(clientName || "Cliente", 80),
            cleanParam(galleryTitle || "Galeria de Fotos", 120),
            cleanParam(galleryUrl || "https://wilksonfotografias.com.br", 240),
          ],
        });
        return res.status(result.ok ? 200 : result.status || 400).json(result);
      }
    }

    // 2) Fluxo estruturado seguro disparado pelo navegador do cliente na origem oficial
    if (action === "notify_event") {
      if (!allowedOrigin) {
        return res.status(403).json({ error: "Origem não autorizada." });
      }

      const {
        eventType,
        clientPhone,
        adminPhone,
        clientName,
        galleryTitle,
        selectedCount,
        amountLabel,
        clientTemplate,
        adminTemplate,
        languageCode = "pt_BR",
      } = body;

      if (eventType !== "selection_finalized" && eventType !== "pix_approved") {
        return res.status(400).json({ error: "Tipo de evento inválido." });
      }

      const results = {};
      const safeName = cleanParam(clientName || "Cliente", 80);
      const safeGallery = cleanParam(galleryTitle || "Galeria", 120);
      const safeMetric =
        eventType === "pix_approved"
          ? cleanParam(amountLabel || "Pagamento confirmado", 60)
          : `${Math.max(0, parseInt(selectedCount, 10) || 0)} fotos`;

      if (clientPhone && clientTemplate) {
        results.client = await sendMetaTemplate({
          token,
          phoneId,
          to: clientPhone,
          templateName: clientTemplate,
          languageCode,
          bodyParams: [safeName, safeGallery, safeMetric],
        });
      }

      if (adminPhone && adminTemplate) {
        results.admin = await sendMetaTemplate({
          token,
          phoneId,
          to: adminPhone,
          templateName: adminTemplate,
          languageCode,
          bodyParams: [safeName, safeGallery, safeMetric],
        });
      }

      return res.status(200).json({ ok: true, results });
    }

    return res.status(400).json({ error: "Ação WhatsApp não reconhecida." });
  } catch (err) {
    console.error("[WhatsApp API] Erro:", err);
    return res.status(500).json({ error: "Erro interno ao comunicar com a API do WhatsApp." });
  }
};
