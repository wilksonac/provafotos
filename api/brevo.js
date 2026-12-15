/**
 * Vercel Serverless Function (Raiz) - Proxy Seguro para Brevo (Envio de E-mails)
 * - E-mails arbitrários (ex.: envio de credenciais): exigem autenticação Admin (Firebase ID Token).
 * - Confirmação de seleção finalizada pelo cliente: aceita apenas template estruturado
 *   `selection_finalized` renderizado no servidor (impede abuso como open relay / phishing).
 */
const { verifyFirebaseAdmin, isAllowedOrigin, escapeHtml } = require("./_verifyAdmin.js");

const BREVO_SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL || "wilksonfotografias@gmail.com";
const BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || "WILKSON FOTOGRAFIAS";
const SUPER_ADMIN_EMAIL = process.env.SUPER_ADMIN_EMAIL || "wilkson@gmail.com";
const SITE_URL = "https://wilksonfotografias.com.br";

function isValidEmail(email) {
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) && email.length <= 200;
}

async function sendViaBrevo(apiKey, payload) {
  const brevoRes = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "content-type": "application/json"
    },
    body: JSON.stringify(payload)
  });
  const data = await brevoRes.json().catch(() => ({}));
  return { ok: brevoRes.ok, status: brevoRes.status, data };
}

function buildSelectionFinalizedTemplates({ clientName, clientEmail, galleryTitle, selectedCount, totalCount }) {
  const safeName = escapeHtml(String(clientName || "Cliente").slice(0, 120));
  const safeEmail = escapeHtml(String(clientEmail || "").slice(0, 160));
  const safeGallery = escapeHtml(String(galleryTitle || "Galeria").slice(0, 160));
  const safeSelected = Math.max(0, Math.min(100000, parseInt(selectedCount, 10) || 0));
  const safeTotal = Math.max(0, Math.min(100000, parseInt(totalCount, 10) || 0));
  const year = new Date().getFullYear();

  const adminSubject = `[FOTOS SELECIONADAS] ${String(clientName || "Cliente").slice(0, 80)} finalizou a escolha - ${String(galleryTitle || "Galeria").slice(0, 80)}`;
  const adminHtmlContent = `
    <div style="font-family: 'Georgia', serif; max-width: 600px; margin: 0 auto; padding: 40px 30px; border: 1px solid #e7e5e4; border-radius: 8px; color: #1c1917; background-color: #fafaf9;">
      <div style="text-align: center; margin-bottom: 30px;">
        <h1 style="font-weight: 300; letter-spacing: 0.15em; margin: 0; font-size: 24px; color: #1c1917;">WILKSON FOTOGRAFIAS</h1>
        <p style="font-size: 9px; text-transform: uppercase; letter-spacing: 0.25em; color: #78716c; margin-top: 5px; font-family: sans-serif;">Aviso Administrativo</p>
      </div>
      <p style="font-size: 15px; line-height: 1.6; color: #44403c;">Olá, Wilkson,</p>
      <p style="font-size: 15px; line-height: 1.6; color: #44403c;">O cliente <strong>${safeName}</strong> (${safeEmail}) acabou de finalizar a seleção de fotos da galeria <strong>${safeGallery}</strong>.</p>
      <div style="background-color: #ffffff; border: 1px solid #e7e5e4; padding: 25px; margin: 30px 0; border-radius: 6px;">
        <h4 style="margin: 0 0 15px 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.1em; color: #78716c; font-family: sans-serif; border-bottom: 1px solid #f5f5f4; padding-bottom: 8px;">Resumo da Seleção</h4>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
          <tr><td style="padding: 8px 0; font-weight: bold; width: 140px; color: #78716c; font-family: sans-serif;">Galeria:</td><td style="padding: 8px 0; font-weight: bold;">${safeGallery}</td></tr>
          <tr><td style="padding: 8px 0; font-weight: bold; color: #78716c; font-family: sans-serif;">Cliente:</td><td style="padding: 8px 0;">${safeName} (${safeEmail})</td></tr>
          <tr><td style="padding: 8px 0; font-weight: bold; color: #78716c; font-family: sans-serif;">Selecionadas:</td><td style="padding: 8px 0; color: #15803d; font-weight: bold;">${safeSelected} fotos favoritadas</td></tr>
          <tr><td style="padding: 8px 0; font-weight: bold; color: #78716c; font-family: sans-serif;">Total da Galeria:</td><td style="padding: 8px 0;">${safeTotal} fotos no total</td></tr>
        </table>
      </div>
      <p style="font-size: 15px; line-height: 1.6; color: #44403c;">Você já pode acessar o seu <a href="${SITE_URL}" style="color: #1c1917; font-weight: bold; text-decoration: underline;">Painel de Controle</a> para exportar a lista de arquivos para o Lightroom ou Windows.</p>
      <hr style="border: 0; border-top: 1px solid #e7e5e4; margin: 30px 0;" />
      <p style="font-size: 10px; color: #a8a29e; text-align: center; margin: 0; font-family: sans-serif;">Wilkson Fotografias &copy; ${year} &bull; Todos os direitos reservados.</p>
    </div>
  `;

  const clientSubject = "Sua seleção de fotos foi finalizada! - Wilkson Fotografias";
  const clientHtmlContent = `
    <div style="font-family: 'Georgia', serif; max-width: 600px; margin: 0 auto; padding: 40px 30px; border: 1px solid #e7e5e4; border-radius: 8px; color: #1c1917; background-color: #fafaf9;">
      <div style="text-align: center; margin-bottom: 30px;">
        <h1 style="font-weight: 300; letter-spacing: 0.15em; margin: 0; font-size: 24px; color: #1c1917;">WILKSON FOTOGRAFIAS</h1>
        <p style="font-size: 9px; text-transform: uppercase; letter-spacing: 0.25em; color: #78716c; margin-top: 5px; font-family: sans-serif;">Confirmação de Seleção</p>
      </div>
      <p style="font-size: 15px; line-height: 1.6; color: #44403c;">Olá, <strong>${safeName}</strong>,</p>
      <p style="font-size: 15px; line-height: 1.6; color: #44403c;">Confirmamos que a sua escolha de fotos para a galeria <strong>${safeGallery}</strong> foi finalizada com sucesso!</p>
      <div style="background-color: #ebfbee; border: 1px solid #b2f2bb; padding: 20px; margin: 35px 0; border-radius: 6px; text-align: center; color: #2b8a3e;">
        <span style="font-size: 20px; display: block; margin-bottom: 8px;">&#10003;</span>
        <h4 style="margin: 0; font-size: 16px; font-weight: bold;">Escolha Concluída</h4>
        <p style="margin: 5px 0 0 0; font-size: 13px; color: #40c057;">Selecionou um total de <strong>${safeSelected}</strong> fotos.</p>
      </div>
      <p style="font-size: 15px; line-height: 1.6; color: #44403c;">A partir de agora a sua seleção está fechada para que possamos dar início ao tratamento das imagens em alta resolução. Notificaremos você assim que o material final estiver disponível para entrega.</p>
      <p style="font-size: 15px; line-height: 1.6; color: #44403c;">Agradecemos a preferência e confiança!</p>
      <p style="font-size: 15px; line-height: 1.6; color: #44403c; margin-top: 30px;">Um abraço,</p>
      <p style="font-size: 16px; font-weight: bold; color: #1c1917; margin: 0;">Wilkson Albuquerque Carvalho</p>
      <hr style="border: 0; border-top: 1px solid #e7e5e4; margin: 30px 0;" />
      <p style="font-size: 10px; color: #a8a29e; text-align: center; margin: 0; font-family: sans-serif;">Wilkson Fotografias &copy; ${year} &bull; Todos os direitos reservados.</p>
    </div>
  `;

  return { adminSubject, adminHtmlContent, clientSubject, clientHtmlContent };
}

function buildFeatureSuggestionTemplate({
  photographerName,
  studioName,
  photographerEmail,
  planName,
  title,
  description,
  links = [],
  images = [],
  brandName = "Wilkson Fotografias"
}) {
  const safeBrand = escapeHtml(String(brandName || "Wilkson Fotografias").slice(0, 80));
  const safePhotographer = escapeHtml(String(photographerName || "Fotógrafo").slice(0, 120));
  const safeStudio = escapeHtml(String(studioName || "").slice(0, 120));
  const safeEmail = escapeHtml(String(photographerEmail || "").slice(0, 160));
  const safePlan = escapeHtml(String(planName || "").slice(0, 60));
  const safeTitle = escapeHtml(String(title || "Nova sugestão").slice(0, 200));
  const safeDescription = escapeHtml(String(description || "").slice(0, 5000)).replace(/\n/g, "<br />");
  const year = new Date().getFullYear();

  const safeLinks = (Array.isArray(links) ? links : [])
    .filter((u) => typeof u === "string" && /^https?:\/\//i.test(u.trim()))
    .slice(0, 10)
    .map((u) => {
      const clean = escapeHtml(u.trim().slice(0, 500));
      return `<li style="margin: 4px 0;"><a href="${clean}" style="color: #1c1917; text-decoration: underline;">${clean}</a></li>`;
    })
    .join("");

  const safeImages = (Array.isArray(images) ? images : [])
    .filter((img) => img && typeof img.url === "string" && /^https?:\/\//i.test(img.url.trim()))
    .slice(0, 6)
    .map((img) => {
      const cleanUrl = escapeHtml(img.url.trim().slice(0, 600));
      const cleanName = escapeHtml(String(img.name || "Imagem").slice(0, 100));
      return `<a href="${cleanUrl}" style="display:inline-block;margin:4px;text-decoration:none;"><img src="${cleanUrl}" alt="${cleanName}" style="width:120px;height:90px;object-fit:cover;border-radius:6px;border:1px solid #e7e5e4;" /></a>`;
    })
    .join("");

  const subject = `[SUGESTÃO ${String(brandName || "Wilkson Fotografias").slice(0, 30)}] ${String(title || "Nova ideia").slice(0, 110)}`;
  const htmlContent = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 640px; margin: 0 auto; padding: 32px 24px; border: 1px solid #e7e5e4; border-radius: 10px; color: #1c1917; background-color: #fafaf9;">
      <div style="margin-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 10px; border-radius: 999px; background-color: #fef3c7; color: #92400e; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;">Nova Sugestão de Melhoria</span>
        <h1 style="margin: 10px 0 4px 0; font-size: 20px; color: #1c1917;">${safeTitle}</h1>
        <p style="margin: 0; font-size: 13px; color: #78716c;">Enviada por <strong>${safePhotographer}</strong>${safeStudio ? ` (${safeStudio})` : ""}${safeEmail ? ` &bull; ${safeEmail}` : ""}${safePlan ? ` &bull; Plano ${safePlan}` : ""}</p>
      </div>
      <div style="background-color: #ffffff; border: 1px solid #e7e5e4; padding: 20px; border-radius: 8px; margin-bottom: 18px;">
        <h4 style="margin: 0 0 10px 0; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #78716c;">Detalhes da ideia</h4>
        <div style="font-size: 14px; line-height: 1.65; color: #292524;">${safeDescription}</div>
      </div>
      ${safeLinks ? `
      <div style="background-color: #ffffff; border: 1px solid #e7e5e4; padding: 16px 20px; border-radius: 8px; margin-bottom: 18px;">
        <h4 style="margin: 0 0 8px 0; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #78716c;">Links de referência</h4>
        <ul style="margin: 0; padding-left: 18px; font-size: 13px;">${safeLinks}</ul>
      </div>` : ""}
      ${safeImages ? `
      <div style="background-color: #ffffff; border: 1px solid #e7e5e4; padding: 16px 20px; border-radius: 8px; margin-bottom: 18px;">
        <h4 style="margin: 0 0 8px 0; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #78716c;">Prints anexados</h4>
        <div>${safeImages}</div>
      </div>` : ""}
      <p style="font-size: 13px; color: #57534e; margin: 16px 0 0 0;">Acesse o painel <strong>Admin &rarr; Sugestões</strong> para gerenciar o status e responder.</p>
      <hr style="border: 0; border-top: 1px solid #e7e5e4; margin: 24px 0 14px 0;" />
      <p style="font-size: 10px; color: #a8a29e; text-align: center; margin: 0;">${safeBrand} &copy; ${year}</p>
    </div>
  `;

  return { subject, htmlContent };
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = (process.env.BREVO_API_KEY || process.env.VITE_BREVO_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({
      error: "Chave da API Brevo (BREVO_API_KEY) não configurada nas variáveis de ambiente da Vercel."
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});

    // Fluxo público restrito: notificação estruturada de finalização de seleção pelo cliente
    if (body.template === "selection_finalized") {
      if (!isAllowedOrigin(req)) {
        return res.status(403).json({ error: "Origem não autorizada." });
      }

      const { clientName, clientEmail, galleryTitle, selectedCount, totalCount } = body;
      if (!clientName || !galleryTitle) {
        return res.status(400).json({ error: "Dados da seleção incompletos." });
      }

      const { adminSubject, adminHtmlContent, clientSubject, clientHtmlContent } =
        buildSelectionFinalizedTemplates({ clientName, clientEmail, galleryTitle, selectedCount, totalCount });

      const sender = { name: BREVO_SENDER_NAME, email: BREVO_SENDER_EMAIL };
      const tasks = [
        sendViaBrevo(apiKey, {
          sender,
          to: [{ email: BREVO_SENDER_EMAIL, name: BREVO_SENDER_NAME }],
          subject: adminSubject.slice(0, 200),
          htmlContent: adminHtmlContent
        })
      ];

      if (isValidEmail(clientEmail)) {
        tasks.push(
          sendViaBrevo(apiKey, {
            sender,
            to: [{ email: clientEmail.trim(), name: String(clientName).slice(0, 120) }],
            subject: clientSubject,
            htmlContent: clientHtmlContent
          })
        );
      }

      const results = await Promise.all(tasks);
      const anyOk = results.some((r) => r.ok);
      return res.status(anyOk ? 200 : 502).json({
        success: anyOk,
        messageId: results[0]?.data?.messageId || null
      });
    }

    // Qualquer envio livre (ex.: credenciais de acesso) ou sugestão exige Admin autenticado via Firebase
    const authCheck = await verifyFirebaseAdmin(req);
    if (!authCheck.ok) {
      return res.status(authCheck.status).json({ error: authCheck.error });
    }

    // Notificação estruturada de sugestão de melhoria enviada pelo painel para o Admin
    if (body.template === "feature_suggestion") {
      if (!isAllowedOrigin(req)) {
        return res.status(403).json({ error: "Origem não autorizada." });
      }
      if (!body.title || !body.description) {
        return res.status(400).json({ error: "Título e descrição da sugestão são obrigatórios." });
      }
      const { subject, htmlContent } = buildFeatureSuggestionTemplate({
        photographerName: body.photographerName,
        studioName: body.studioName,
        photographerEmail: body.photographerEmail || authCheck.email || "",
        planName: body.planName,
        title: body.title,
        description: body.description,
        links: body.links,
        images: body.images,
        brandName: body.brandName
      });

      const result = await sendViaBrevo(apiKey, {
        sender: { name: BREVO_SENDER_NAME, email: BREVO_SENDER_EMAIL },
        to: [{ email: SUPER_ADMIN_EMAIL, name: "Admin" }],
        subject: subject.slice(0, 200),
        htmlContent
      });

      return res.status(result.ok ? 200 : 502).json({
        success: result.ok,
        messageId: result.data?.messageId || null
      });
    }

    const { to, subject, htmlContent } = body;
    if (!Array.isArray(to) || to.length === 0 || to.length > 5) {
      return res.status(400).json({ error: "Destinatários inválidos." });
    }
    if (!subject || typeof subject !== "string" || !htmlContent || typeof htmlContent !== "string") {
      return res.status(400).json({ error: "Assunto e conteúdo HTML são obrigatórios." });
    }

    const sanitizedTo = to
      .filter((item) => item && isValidEmail(item.email))
      .map((item) => ({
        email: item.email.trim(),
        ...(item.name ? { name: String(item.name).slice(0, 120) } : {})
      }));

    if (sanitizedTo.length === 0) {
      return res.status(400).json({ error: "Nenhum e-mail de destinatário válido informado." });
    }

    const result = await sendViaBrevo(apiKey, {
      sender: { name: BREVO_SENDER_NAME, email: BREVO_SENDER_EMAIL },
      to: sanitizedTo,
      subject: subject.slice(0, 200),
      htmlContent
    });

    return res.status(result.status).json(result.data);
  } catch (err) {
    console.error("[API/BREVO] Erro interno:", err);
    return res.status(500).json({ error: "Erro interno ao enviar e-mail." });
  }
};
