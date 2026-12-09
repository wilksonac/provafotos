import { auth } from "./firebase";

/**
 * Retorna header Authorization com Firebase ID Token quando o administrador está autenticado.
 * Para clientes finais (não logados no Firebase Auth), retorna objeto vazio.
 */
export async function getAdminAuthHeaders() {
  try {
    const user = auth?.currentUser;
    if (!user) return {};
    const token = await user.getIdToken();
    if (!token) return {};
    return { Authorization: `Bearer ${token}` };
  } catch (err) {
    console.warn("[AUTH] Não foi possível obter ID token do administrador:", err);
    return {};
  }
}
