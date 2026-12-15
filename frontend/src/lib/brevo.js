import { getAdminAuthHeaders } from "./authHeader";

/**
 * Sends a transactional email via secure Vercel Serverless Function (/api/brevo).
 * A chave BREVO_API_KEY fica protegida exclusivamente no servidor.
 * Envios livres exigem token Firebase de administrador.
 */
async function sendEmailRaw({ to, subject, htmlContent }) {
  try {
    const authHeaders = await getAdminAuthHeaders();
    const payload = {
      to,
      subject,
      htmlContent,
    };

    const response = await fetch("/api/brevo", {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        ...authHeaders,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Brevo API Error (${response.status}): ${errorText}`);
    }

    const result = await response.json();
    return { success: true, messageId: result.messageId };
  } catch (error) {
    console.error("Failed to send email via Brevo:", error);
    return { success: false, error: error.message };
  }
}

/**
 * Sends an email to the client with their access credentials.
 */
export async function sendClientCredentialsEmail({ email, name, galleryTitle, galleryToken, password }) {
  const subject = `Sua galeria de fotos já está disponível - Wilkson Fotografias`;
  const link = `${window.location.origin}/?gallery=${galleryToken}`;
  
  const htmlContent = `
    <div style="font-family: 'Georgia', serif; max-width: 600px; margin: 0 auto; padding: 40px 30px; border: 1px solid #e7e5e4; border-radius: 8px; color: #1c1917; background-color: #fafaf9;">
      <div style="text-align: center; margin-bottom: 30px;">
        <h1 style="font-weight: 300; letter-spacing: 0.15em; margin: 0; font-size: 24px; color: #1c1917;">WILKSON FOTOGRAFIAS</h1>
        <p style="font-size: 9px; text-transform: uppercase; letter-spacing: 0.25em; color: #78716c; margin-top: 5px; font-family: sans-serif;">Plataforma de Seleção</p>
      </div>
      
      <p style="font-size: 15px; line-height: 1.6; color: #44403c;">Olá, <strong>${name}</strong>,</p>
      <p style="font-size: 15px; line-height: 1.6; color: #44403c;">Tudo bem? A sua galeria de fotos <strong>${galleryTitle}</strong> já está pronta e disponível para escolha das suas fotos favoritas.</p>
      
      <div style="background-color: #ffffff; border: 1px solid #e7e5e4; padding: 25px; margin: 30px 0; border-radius: 6px; box-shadow: 0 1px 3px rgba(0,0,0,0.02);">
        <h4 style="margin: 0 0 15px 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.1em; color: #78716c; font-family: sans-serif; border-bottom: 1px solid #f5f5f4; padding-bottom: 8px;">Credenciais de Acesso</h4>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
          <tr>
            <td style="padding: 8px 0; font-weight: bold; width: 120px; color: #78716c; font-family: sans-serif;">Link:</td>
            <td style="padding: 8px 0;"><a href="${link}" style="color: #1c1917; font-weight: bold; text-decoration: underline;">Clique aqui para acessar a galeria</a></td>
          </tr>
          <tr>
            <td style="padding: 8px 0; font-weight: bold; color: #78716c; font-family: sans-serif;">E-mail:</td>
            <td style="padding: 8px 0; font-family: monospace;">${email}</td>
          </tr>
          ${password ? `
          <tr>
            <td style="padding: 8px 0; font-weight: bold; color: #78716c; font-family: sans-serif;">Senha:</td>
            <td style="padding: 8px 0; font-family: monospace; background: #f5f5f4; padding: 4px 8px; border-radius: 4px; display: inline-block;">${password}</td>
          </tr>` : ''}
        </table>
      </div>
      
      <p style="font-size: 15px; line-height: 1.6; color: #44403c;">Caso tenha qualquer dúvida no processo de seleção, basta responder a este e-mail ou entrar em contato pelo e-mail: <a href="mailto:wilkson@gmail.com" style="color: #1c1917; text-decoration: none; border-bottom: 1px dashed #78716c;">wilkson@gmail.com</a>.</p>
      
      <p style="font-size: 15px; line-height: 1.6; color: #44403c; margin-top: 30px;">Um abraço,</p>
      <p style="font-size: 16px; font-weight: bold; color: #1c1917; margin: 0;">Wilkson Albuquerque Carvalho</p>
      
      <hr style="border: 0; border-top: 1px solid #e7e5e4; margin: 30px 0;" />
      <p style="font-size: 10px; color: #a8a29e; text-align: center; margin: 0; font-family: sans-serif; letter-spacing: 0.05em;">Wilkson Fotografias &copy; ${new Date().getFullYear()} &bull; Todos os direitos reservados.</p>
    </div>
  `;

  return sendEmailRaw({
    to: [{ email, name }],
    subject,
    htmlContent
  });
}

/**
 * Sends notification emails when a client finalizes their selection.
 * Usa template estruturado renderizado no servidor (/api/brevo) para impedir open relay.
 */
export async function sendSelectionFinalizedEmails({ clientName, clientEmail, galleryTitle, selectedCount, totalCount }) {
  try {
    const response = await fetch("/api/brevo", {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        template: "selection_finalized",
        clientName,
        clientEmail,
        galleryTitle,
        selectedCount,
        totalCount,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Brevo API Error (${response.status}): ${errorText}`);
    }

    const result = await response.json();
    return [{ success: Boolean(result.success), messageId: result.messageId || null }];
  } catch (error) {
    console.error("Failed to send selection finalized emails via Brevo:", error);
    return [{ success: false, error: error.message }];
  }
}

/**
 * Notifies the Admin when a feature suggestion is submitted.
 */
export async function sendFeatureSuggestionNotification({
  photographerName,
  studioName,
  photographerEmail,
  planName = "",
  title,
  description,
  links = [],
  images = [],
  brandName = "Wilkson Fotografias"
}) {
  try {
    const authHeaders = await getAdminAuthHeaders();
    const response = await fetch("/api/brevo", {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        ...authHeaders,
      },
      body: JSON.stringify({
        template: "feature_suggestion",
        photographerName,
        studioName,
        photographerEmail,
        planName,
        title,
        description,
        links,
        images,
        brandName,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Brevo API Error (${response.status}): ${errorText}`);
    }

    const result = await response.json();
    return { success: true, messageId: result.messageId };
  } catch (error) {
    console.warn("Feature suggestion email notification skipped/failed:", error?.message || error);
    return { success: false, error: error.message };
  }
}
