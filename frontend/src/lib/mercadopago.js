/**
 * Serviço de Integração Mercado Pago - PIX Instantâneo
 * WILKSON FOTOGRAFIAS
 *
 * Todas as requisições passam pela função serverless segura (/api/mercadopago),
 * mantendo o MERCADO_PAGO_ACCESS_TOKEN protegido exclusivamente no servidor.
 */

import { getAdminAuthHeaders } from "./authHeader";

const MERCADO_PAGO_ENDPOINT = "/api/mercadopago";

/**
 * Cria uma cobrança PIX no Mercado Pago via função serverless segura
 * @param {Object} params
 * @param {number} params.amount - Valor da transação em Reais (ex: 50.00)
 * @param {string} params.description - Descrição do pagamento (ex: "Fotos Extras - Galeria Casamento")
 * @param {string} params.payerEmail - E-mail do pagador
 * @param {string} [params.payerName] - Nome completo do pagador
 * @param {string} [params.payerCpf] - CPF do pagador
 * @param {string} [params.externalReference] - Referência externa (ex: id_evento_id_cliente)
 */
export async function createPixPayment({
  amount,
  description,
  payerEmail,
  payerName = "Cliente",
  payerCpf = "",
  accessToken = "",
  externalReference = ""
}) {
  // Validação mínima do valor
  const numericAmount = parseFloat(amount);
  if (isNaN(numericAmount) || numericAmount <= 0) {
    return {
      success: false,
      error: `Valor de cobrança inválido: R$ ${amount}`
    };
  }

  // Divide nome e sobrenome
  const nameParts = (payerName || "Cliente").trim().split(" ");
  const firstName = nameParts[0] || "Cliente";
  const lastName = nameParts.slice(1).join(" ") || "Fotos";

  // Limpa o e-mail (Mercado Pago exige formato válido e rejeita e-mails fictícios com domínios desconhecidos)
  let cleanEmail = (payerEmail || "").trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@") || cleanEmail.includes("@fotografia.com") || cleanEmail.includes("@exemplo.com")) {
    cleanEmail = "cliente.pagador@gmail.com";
  }

  const payload = {
    transaction_amount: Number(numericAmount.toFixed(2)),
    description: (description || "Fotos Extras").substring(0, 100),
    payment_method_id: "pix",
    payer: {
      email: cleanEmail,
      first_name: firstName,
      last_name: lastName,
      identification: {
        type: "CPF",
        number: (payerCpf || "").replace(/\D/g, '') || "19119119100"
      }
    },
    external_reference: externalReference || `extra_${Date.now()}`
  };

  const authHeaders = await getAdminAuthHeaders();
  const headers = {
    "Content-Type": "application/json",
    "X-Idempotency-Key": `pix_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    ...authHeaders,
    ...(accessToken && String(accessToken).trim() ? { "x-mp-token": String(accessToken).trim() } : {})
  };

  try {
    const response = await fetch(MERCADO_PAGO_ENDPOINT, {
      method: "POST",
      headers,
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error("[MERCADO PAGO] Erro na criação do PIX:", errorData);
      let errorMsg =
        errorData.message ||
        (errorData.cause && errorData.cause[0] && errorData.cause[0].description) ||
        `Erro HTTP ${response.status} ao conectar com Mercado Pago.`;

      if (typeof errorMsg === 'string' && errorMsg.toLowerCase().includes("unauthorized use of live credentials")) {
        errorMsg = "As credenciais de produção (APP_USR-...) ainda não foram homologadas no Mercado Pago Developers. Acesse sua aplicação e preencha 'Ativar credenciais de produção', ou use o Access Token de teste (TEST-...) para simular pagamentos.";
      } else if (typeof errorMsg === 'string' && (errorMsg.toLowerCase().includes("collector user without key enabled") || errorMsg.toLowerCase().includes("without key enabled"))) {
        errorMsg = "Sua conta do Mercado Pago ainda não tem uma Chave PIX cadastrada. Abra o aplicativo do Mercado Pago no celular, vá em 'Área Pix' > 'Minhas chaves' e cadastre pelo menos uma chave (pode ser Chave Aleatória).";
      } else if (typeof errorMsg === 'string' && (errorMsg.toLowerCase().includes("collector_id cannot be the same as payer_id") || errorMsg.toLowerCase().includes("same as collector"))) {
        errorMsg = "O e-mail do cliente não pode ser o mesmo e-mail da sua conta Mercado Pago (o vendedor não pode pagar a si mesmo). Use um e-mail de cliente diferente para o teste.";
      }
      return { success: false, error: errorMsg, raw: errorData };
    }

    const data = await response.json();
    console.log("[MERCADO PAGO] Cobrança PIX gerada com sucesso:", data.id);

    const pointOfInteraction = data.point_of_interaction || {};
    const transactionData = pointOfInteraction.transaction_data || {};

    return {
      success: true,
      paymentId: data.id,
      status: data.status, // 'pending'
      statusDetail: data.status_detail,
      qrCodeBase64: transactionData.qr_code_base64 || null,
      qrCode: transactionData.qr_code || "",
      ticketUrl: transactionData.ticket_url || null,
      expirationDate: data.date_of_expiration || null,
      amount: data.transaction_amount,
      raw: data
    };
  } catch (err) {
    console.error("[MERCADO PAGO] Exceção na requisição PIX:", err);
    return {
      success: false,
      error: `Falha na conexão: ${err.message}`
    };
  }
}

/**
 * Consulta o status atualizado de uma cobrança no Mercado Pago via função serverless segura
 * @param {Object} params
 * @param {string|number} params.paymentId - ID do pagamento no Mercado Pago
 */
export async function checkPixPaymentStatus({ paymentId, accessToken = "" }) {
  if (!paymentId) {
    return { success: false, error: "paymentId é obrigatório." };
  }

  try {
    const authHeaders = await getAdminAuthHeaders();
    const headers = {
      ...authHeaders,
      ...(accessToken && String(accessToken).trim() ? { "x-mp-token": String(accessToken).trim() } : {})
    };
    const response = await fetch(
      `${MERCADO_PAGO_ENDPOINT}?paymentId=${encodeURIComponent(paymentId)}`,
      { method: "GET", headers }
    );

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        success: false,
        error: errorData.message || `Erro HTTP ${response.status} ao consultar status.`,
        raw: errorData
      };
    }

    const data = await response.json();
    const isApproved = data.status === "approved";

    return {
      success: true,
      paymentId: data.id,
      status: data.status, // 'approved' | 'pending' | 'in_process' | 'rejected' | 'cancelled'
      statusDetail: data.status_detail,
      isApproved,
      dateApproved: data.date_approved,
      amount: data.transaction_amount,
      raw: data
    };
  } catch (err) {
    console.error("[MERCADO PAGO] Erro ao consultar status do PIX:", err);
    return { success: false, error: err.message };
  }
}

/**
 * Busca os últimos pagamentos PIX aprovados no Mercado Pago para reconciliação automática
 * (recupera pagamentos em que o cliente fechou a aba/saiu do navegador após pagar no app do banco).
 */
export async function searchApprovedPixPayments({ accessToken = "", limit = 100 } = {}) {
  try {
    const authHeaders = await getAdminAuthHeaders();
    const headers = {
      ...authHeaders,
      ...(accessToken && String(accessToken).trim() ? { "x-mp-token": String(accessToken).trim() } : {})
    };
    const response = await fetch(
      `${MERCADO_PAGO_ENDPOINT}?action=searchApproved&limit=${encodeURIComponent(limit)}`,
      { method: "GET", headers }
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { success: false, error: data.message || `Erro HTTP ${response.status}`, results: [] };
    }
    return { success: true, results: Array.isArray(data.results) ? data.results : [] };
  } catch (err) {
    console.error("[MERCADO PAGO] Erro ao buscar PIX aprovados:", err);
    return { success: false, error: err.message, results: [] };
  }
}

/**
 * Verifica se o Access Token do Mercado Pago está configurado nas variáveis de ambiente do servidor (Vercel).
 */
export async function checkMercadoPagoServerConfig() {
  try {
    const authHeaders = await getAdminAuthHeaders();
    const response = await fetch(`${MERCADO_PAGO_ENDPOINT}?action=status`, {
      method: "GET",
      headers: { ...authHeaders }
    });
    if (!response.ok) return { configured: false };
    const data = await response.json().catch(() => ({}));
    return { configured: Boolean(data.configured), source: data.source || null };
  } catch {
    return { configured: false };
  }
}
