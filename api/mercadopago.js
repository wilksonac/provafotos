/**
 * Vercel Serverless Function (Raiz) - Proxy Seguro para Mercado Pago (PIX)
 */
const { verifyFirebaseAdmin, isAllowedOrigin } = require("./_verifyAdmin.js");

function pickPublicPaymentStatus(data) {
  return {
    id: data.id,
    status: data.status,
    status_detail: data.status_detail,
    date_approved: data.date_approved || null,
    date_of_expiration: data.date_of_expiration || null,
    transaction_amount: data.transaction_amount
  };
}

function pickPublicPixCreate(data) {
  const tx = (data.point_of_interaction && data.point_of_interaction.transaction_data) || {};
  return {
    id: data.id,
    status: data.status,
    status_detail: data.status_detail,
    date_of_expiration: data.date_of_expiration || null,
    transaction_amount: data.transaction_amount,
    point_of_interaction: {
      transaction_data: {
        qr_code_base64: tx.qr_code_base64 || null,
        qr_code: tx.qr_code || "",
        ticket_url: tx.ticket_url || null
      }
    }
  };
}

module.exports = async function handler(req, res) {
  const isStatusCheck = req.method === "GET" && req.query && req.query.action === "status";
  const isSearchApproved = req.method === "GET" && req.query && req.query.action === "searchApproved";

  let adminCheck = { ok: false };
  if (isStatusCheck || isSearchApproved) {
    adminCheck = await verifyFirebaseAdmin(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.status).json({ message: adminCheck.error });
    }
  } else {
    if (!isAllowedOrigin(req)) {
      return res.status(403).json({ message: "Origem não autorizada." });
    }
    // Se um header Authorization estiver presente, verifica se é Admin (ex.: teste de token no painel)
    if (req.headers && (req.headers.authorization || req.headers.Authorization)) {
      adminCheck = await verifyFirebaseAdmin(req);
    }
  }

  const envToken = (
    process.env.MERCADO_PAGO_ACCESS_TOKEN ||
    process.env.VITE_MERCADO_PAGO_ACCESS_TOKEN ||
    ""
  ).trim();

  if (isStatusCheck) {
    return res.status(200).json({
      configured: Boolean(envToken),
      source: envToken ? "env" : null
    });
  }

  // Fallback de token via header somente para Admin autenticado (visitante público usa exclusivamente envToken)
  const headerToken = adminCheck.ok ? String(req.headers["x-mp-token"] || "").trim() : "";
  const accessToken = envToken || headerToken;

  if (!accessToken) {
    return res.status(500).json({
      message:
        "Token de Acesso do Mercado Pago (MERCADO_PAGO_ACCESS_TOKEN) não configurado nas variáveis de ambiente do servidor (Vercel)."
    });
  }

  if (isSearchApproved) {
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit || "100", 10) || 100));
    try {
      const mpRes = await fetch(
        `https://api.mercadopago.com/v1/payments/search?sort=date_approved&criteria=desc&status=approved&limit=${limit}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json"
          }
        }
      );
      const data = await mpRes.json().catch(() => ({}));
      if (!mpRes.ok) {
        return res.status(mpRes.status).json({ message: data.message || "Erro ao buscar pagamentos PIX." });
      }
      const results = (Array.isArray(data.results) ? data.results : []).map((p) => ({
        paymentId: p.id,
        status: p.status,
        paymentMethodId: p.payment_method_id,
        externalReference: p.external_reference || "",
        amount: p.transaction_amount,
        dateApproved: p.date_approved || p.date_last_updated || p.date_created || null,
        payerEmail: p.payer?.email || ""
      }));
      return res.status(200).json({ results });
    } catch (err) {
      console.error("[API/MERCADOPAGO] Erro ao buscar PIX aprovados:", err);
      return res.status(500).json({ message: "Erro interno ao sincronizar pagamentos PIX." });
    }
  }

  if (req.method === "GET") {
    const paymentId = String((req.query && req.query.paymentId) || "").trim();
    if (!paymentId || !/^\d+$/.test(paymentId)) {
      return res.status(400).json({ message: "paymentId inválido ou não informado." });
    }

    try {
      const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        }
      });

      const data = await mpRes.json().catch(() => ({}));
      if (!mpRes.ok) {
        return res.status(mpRes.status).json({ message: data.message || "Erro ao consultar pagamento." });
      }
      return res.status(200).json(pickPublicPaymentStatus(data));
    } catch (err) {
      console.error("[API/MERCADOPAGO] Erro ao consultar status:", err);
      return res.status(500).json({ message: "Erro interno ao consultar status do PIX." });
    }
  }

  if (req.method === "POST") {
    try {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const numericAmount = parseFloat(body.transaction_amount);

      if (isNaN(numericAmount) || numericAmount <= 0 || numericAmount > 50000) {
        return res.status(400).json({ message: "Valor da cobrança PIX inválido." });
      }

      const payer = body.payer || {};
      const identification = payer.identification || {};

      const payload = {
        transaction_amount: Number(numericAmount.toFixed(2)),
        description: String(body.description || "Fotos Extras").slice(0, 100),
        payment_method_id: "pix",
        payer: {
          email: String(payer.email || "cliente.pagador@gmail.com").trim().toLowerCase(),
          first_name: String(payer.first_name || "Cliente").slice(0, 60),
          last_name: String(payer.last_name || "Fotos").slice(0, 60),
          identification: {
            type: "CPF",
            number: String(identification.number || "19119119100").replace(/\D/g, "") || "19119119100"
          }
        },
        external_reference: String(body.external_reference || `extra_${Date.now()}`).slice(0, 120)
      };

      const idempotencyKey =
        req.headers["x-idempotency-key"] ||
        `pix_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

      const mpRes = await fetch("https://api.mercadopago.com/v1/payments", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          "X-Idempotency-Key": String(idempotencyKey)
        },
        body: JSON.stringify(payload)
      });

      const data = await mpRes.json().catch(() => ({}));
      if (!mpRes.ok) {
        return res.status(mpRes.status).json({
          message: data.message || "Erro ao criar cobrança PIX.",
          cause: Array.isArray(data.cause) ? data.cause.slice(0, 2) : undefined
        });
      }
      return res.status(200).json(pickPublicPixCreate(data));
    } catch (err) {
      console.error("[API/MERCADOPAGO] Erro ao criar cobrança PIX:", err);
      return res.status(500).json({ message: "Erro interno ao criar cobrança PIX." });
    }
  }

  res.setHeader("Allow", "GET, POST");
  return res.status(405).json({ message: "Method not allowed" });
};
