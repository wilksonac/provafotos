/**
 * Vercel Serverless Function - Proxy Seguro para Brevo (Envio de E-mails)
 * A chave BREVO_API_KEY fica exclusivamente nas variáveis privadas do servidor (Vercel).
 */

const BREVO_SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL || "wilksonfotografias@gmail.com";
const BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || "WILKSON FOTOGRAFIAS";

export default async function handler(req, res) {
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
    const { to, subject, htmlContent } = body;

    if (!Array.isArray(to) || to.length === 0 || to.length > 5) {
      return res.status(400).json({ error: "Destinatários inválidos." });
    }
    if (!subject || typeof subject !== "string" || !htmlContent || typeof htmlContent !== "string") {
      return res.status(400).json({ error: "Assunto e conteúdo HTML são obrigatórios." });
    }

    const sanitizedTo = to
      .filter((item) => item && typeof item.email === "string" && item.email.includes("@"))
      .map((item) => ({
        email: item.email.trim(),
        ...(item.name ? { name: String(item.name).slice(0, 120) } : {})
      }));

    if (sanitizedTo.length === 0) {
      return res.status(400).json({ error: "Nenhum e-mail de destinatário válido informado." });
    }

    const payload = {
      sender: {
        name: BREVO_SENDER_NAME,
        email: BREVO_SENDER_EMAIL
      },
      to: sanitizedTo,
      subject: subject.slice(0, 200),
      htmlContent
    };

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
    return res.status(brevoRes.status).json(data);
  } catch (err) {
    console.error("[API/BREVO] Erro interno:", err);
    return res.status(500).json({ error: "Erro interno ao enviar e-mail." });
  }
}
