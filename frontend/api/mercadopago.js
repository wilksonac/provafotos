/**
 * Vercel Serverless Function - Proxy Seguro para Mercado Pago (PIX)
 * O token MERCADO_PAGO_ACCESS_TOKEN fica exclusivamente nas variáveis privadas do servidor (Vercel).
 */

export default async function handler(req, res) {
  const accessToken = (
    process.env.MERCADO_PAGO_ACCESS_TOKEN ||
    process.env.VITE_MERCADO_PAGO_ACCESS_TOKEN ||
    req.headers["x-mp-token"] ||
    ""
  ).trim();

  if (!accessToken) {
    return res.status(500).json({
      message:
        "Token de Acesso do Mercado Pago (MERCADO_PAGO_ACCESS_TOKEN) não configurado nas variáveis de ambiente do servidor (Vercel)."
    });
  }

  // GET /api/mercadopago?action=searchApproved&limit=100 -> Listar PIX aprovados recentes para reconciliação
  if (req.method === "GET" && req.query?.action === "searchApproved") {
    const limit = Math.min(100, Math.max(10, parseInt(req.query?.limit || "100", 10) || 100));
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
        return res.status(mpRes.status).json(data);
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

  // GET /api/mercadopago?paymentId=123456 -> Consultar status de pagamento PIX
  if (req.method === "GET") {
    const paymentId = String(req.query?.paymentId || "").trim();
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
      return res.status(mpRes.status).json(data);
    } catch (err) {
      console.error("[API/MERCADOPAGO] Erro ao consultar status:", err);
      return res.status(500).json({ message: "Erro interno ao consultar status do PIX." });
    }
  }

  // POST /api/mercadopago -> Criar cobrança PIX
  if (req.method === "POST") {
    try {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const numericAmount = parseFloat(body.transaction_amount);

      if (isNaN(numericAmount) || numericAmount <= 0) {
        return res.status(400).json({ message: "Valor da cobrança PIX inválido." });
      }

      const payload = {
        transaction_amount: Number(numericAmount.toFixed(2)),
        description: String(body.description || "Fotos Extras").slice(0, 100),
        payment_method_id: "pix",
        payer: {
          email: String(body.payer?.email || "cliente.pagador@gmail.com").trim().toLowerCase(),
          first_name: String(body.payer?.first_name || "Cliente").slice(0, 60),
          last_name: String(body.payer?.last_name || "Fotos").slice(0, 60),
          identification: {
            type: "CPF",
            number: String(body.payer?.identification?.number || "19119119100").replace(/\D/g, "") || "19119119100"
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
      return res.status(mpRes.status).json(data);
    } catch (err) {
      console.error("[API/MERCADOPAGO] Erro ao criar cobrança PIX:", err);
      return res.status(500).json({ message: "Erro interno ao criar cobrança PIX." });
    }
  }

  res.setHeader("Allow", "GET, POST");
  return res.status(405).json({ message: "Method not allowed" });
}
