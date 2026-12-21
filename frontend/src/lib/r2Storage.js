import { auth } from './firebase';

let r2AvailabilityCache = null; // null = desconhecido, true = ativo, false = fallback Firebase

async function getAdminToken() {
  const user = auth?.currentUser;
  if (!user) return '';
  try {
    return await user.getIdToken();
  } catch {
    return '';
  }
}

/**
 * Verifica (com cache em memória na sessão) se o Cloudflare R2 está configurado no servidor (/api/r2).
 * Caso não esteja configurado, retorna false para manter o fallback automático no Firebase Storage.
 */
export async function isR2Available() {
  if (r2AvailabilityCache !== null) return r2AvailabilityCache;
  const idToken = await getAdminToken();
  if (!idToken) return false;

  try {
    const res = await fetch('/api/r2', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({ action: 'health' })
    });
    const data = await res.json().catch(() => ({}));
    r2AvailabilityCache = Boolean(res.ok && data?.ok);
  } catch {
    r2AvailabilityCache = false;
  }
  return r2AvailabilityCache;
}

export function resetR2AvailabilityCache() {
  r2AvailabilityCache = null;
}

function putWithProgress(uploadUrl, blob, contentType, onProgress, onRegisterCancel) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    if (contentType) {
      xhr.setRequestHeader('Content-Type', contentType);
    }

    if (onRegisterCancel) {
      onRegisterCancel(() => {
        try {
          xhr.abort();
        } catch {
          // noop
        }
      });
    }

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(e.loaded, e.total);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`Falha no upload R2 (HTTP ${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Erro de rede ao enviar arquivo para o Cloudflare R2.'));
    xhr.onabort = () => reject(new Error('Upload cancelado.'));
    xhr.send(blob);
  });
}

/**
 * Solicita URL pré-assinada ao /api/r2 e envia o blob diretamente para o Cloudflare R2.
 */
export async function uploadBlobToR2(relativePath, blob, { onProgress, onRegisterCancel } = {}) {
  const idToken = await getAdminToken();
  if (!idToken) {
    throw new Error('Sessão de administrador não encontrada para upload no R2.');
  }

  const presignRes = await fetch('/api/r2', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({ action: 'presign', relativePath })
  });

  const presignData = await presignRes.json().catch(() => ({}));
  if (!presignRes.ok || !presignData?.uploadUrl || !presignData?.publicUrl) {
    throw new Error(presignData?.error || 'Não foi possível gerar URL de upload no R2.');
  }

  await putWithProgress(
    presignData.uploadUrl,
    blob,
    blob.type || 'image/webp',
    onProgress,
    onRegisterCancel
  );

  return {
    url: presignData.publicUrl,
    key: presignData.key
  };
}

/**
 * Remove objetos do Cloudflare R2 (usado ao excluir fotos/eventos salvos no R2).
 */
export async function deleteKeysFromR2(keys = []) {
  const cleanKeys = Array.from(new Set((keys || []).map((k) => String(k || '').trim()).filter(Boolean)));
  if (cleanKeys.length === 0) return { ok: true, deleted: 0, failed: 0 };

  const idToken = await getAdminToken();
  if (!idToken) return { ok: false, deleted: 0, failed: cleanKeys.length };

  const res = await fetch('/api/r2', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({ action: 'delete', keys: cleanKeys })
  });

  return res.json().catch(() => ({ ok: false, deleted: 0, failed: cleanKeys.length }));
}

/**
 * Consulta o uso real (bytes e quantidade de arquivos) do bucket no Cloudflare R2.
 */
export async function fetchR2Usage() {
  const idToken = await getAdminToken();
  if (!idToken) return null;

  const res = await fetch('/api/r2', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({ action: 'usage' })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Não foi possível consultar o consumo do Cloudflare R2.');
  }
  return data;
}
