/**
 * Verificação de Firebase ID Token (Admin) sem dependências externas (CommonJS - raiz).
 * Valida assinatura e expiração diretamente no Google Identity Toolkit.
 */
async function verifyFirebaseAdmin(req) {
  const authHeader = String((req.headers && (req.headers.authorization || req.headers.Authorization)) || "").trim();
  if (!authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Autenticação de administrador obrigatória." };
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length < 20) {
    return { ok: false, status: 401, error: "Token de administrador inválido." };
  }

  const firebaseApiKey = (
    process.env.FIREBASE_API_KEY ||
    process.env.VITE_FIREBASE_API_KEY ||
    ""
  ).trim();

  if (!firebaseApiKey) {
    return { ok: false, status: 500, error: "FIREBASE_API_KEY não configurada no servidor." };
  }

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken })
      }
    );

    if (!res.ok) {
      return { ok: false, status: 401, error: "Sessão de administrador inválida ou expirada." };
    }

    const data = await res.json().catch(() => ({}));
    const user = Array.isArray(data.users) ? data.users[0] : null;
    if (!user || !user.localId) {
      return { ok: false, status: 401, error: "Usuário administrador não encontrado." };
    }

    // Allowlist estrita de administradores (usa ADMIN_EMAILS na Vercel ou fallback oficial do admin)
    const allowedEmailsRaw = (
      process.env.ADMIN_EMAILS ||
      process.env.VITE_ADMIN_EMAILS ||
      "wilksonfotografias@gmail.com"
    ).trim();
    if (allowedEmailsRaw) {
      const allowedSet = new Set(
        allowedEmailsRaw.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)
      );
      if (!allowedSet.has(String(user.email || "").toLowerCase())) {
        return { ok: false, status: 403, error: "Acesso negado para este usuário." };
      }
    }

    return { ok: true, uid: user.localId, email: user.email || "" };
  } catch (err) {
    console.error("[AUTH] Erro ao validar token Firebase:", err);
    return { ok: false, status: 500, error: "Erro ao validar autenticação." };
  }
}

function isAllowedOrigin(req) {
  const origin = String((req.headers && req.headers.origin) || "").trim().toLowerCase();
  const referer = String((req.headers && req.headers.referer) || "").trim().toLowerCase();
  const check = origin || referer;
  if (!check) return true;
  return (
    check.startsWith("https://wilksonfotografias.com.br") ||
    check.startsWith("https://www.wilksonfotografias.com.br") ||
    check.includes(".vercel.app") ||
    check.startsWith("http://localhost:") ||
    check.startsWith("http://127.0.0.1:")
  );
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

module.exports = { verifyFirebaseAdmin, isAllowedOrigin, escapeHtml };
