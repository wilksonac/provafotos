import { auth } from './firebase';

async function getAdminAuthHeader() {
  try {
    const user = auth?.currentUser;
    if (user && typeof user.getIdToken === 'function') {
      const idToken = await user.getIdToken();
      if (idToken) return { Authorization: `Bearer ${idToken}` };
    }
  } catch {
    // ignora
  }
  return {};
}

export function isOfficialWhatsAppReady(contato) {
  return Boolean(contato && contato.wa_oficial_ativo);
}

export async function testOfficialWhatsApp({ contato, to, templateName = 'hello_world', languageCode, bodyParams = [] }) {
  const authHeader = await getAdminAuthHeader();
  const resp = await fetch('/api/whatsapp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeader,
      'x-wa-phone-id': String(contato?.wa_oficial_phone_id || '').trim(),
      'x-wa-token': String(contato?.wa_oficial_token || '').trim(),
    },
    body: JSON.stringify({
      action: 'test',
      to,
      templateName,
      languageCode: languageCode || (templateName === 'hello_world' ? 'en_US' : 'pt_BR'),
      bodyParams: Array.isArray(bodyParams) ? bodyParams : [],
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data.ok === false) {
    throw new Error(data.error || `Erro HTTP ${resp.status}`);
  }
  return data;
}

export async function sendOfficialGalleryLink({ contato, to, clientName, galleryTitle, galleryUrl }) {
  if (!isOfficialWhatsAppReady(contato)) {
    throw new Error('WhatsApp API Oficial não está ativo nas Configurações.');
  }
  const authHeader = await getAdminAuthHeader();
  const resp = await fetch('/api/whatsapp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeader,
      'x-wa-phone-id': String(contato.wa_oficial_phone_id || '').trim(),
      'x-wa-token': String(contato.wa_oficial_token || '').trim(),
    },
    body: JSON.stringify({
      action: 'send_gallery_link',
      to,
      clientName,
      galleryTitle,
      galleryUrl,
      templateName: String(contato.wa_tpl_convite || 'convite_galeria').trim(),
      languageCode: 'pt_BR',
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data.ok === false) {
    throw new Error(data.error || `Erro HTTP ${resp.status}`);
  }
  return data;
}

export async function notifyOfficialWhatsAppEvent({
  contato,
  eventType,
  clientPhone,
  clientName,
  galleryTitle,
  selectedCount = 0,
  amountLabel = '',
}) {
  if (!isOfficialWhatsAppReady(contato)) return null;

  const isPix = eventType === 'pix_approved';
  const sendClient = isPix
    ? contato.wa_auto_cliente_pix !== false
    : contato.wa_auto_cliente_selecao !== false;
  const sendAdmin = isPix
    ? contato.wa_auto_admin_pix !== false
    : contato.wa_auto_admin_selecao !== false;

  if (!sendClient && !sendAdmin) return null;

  const clientTemplate = isPix
    ? String(contato.wa_tpl_pix_cliente || 'confirmacao_pix').trim()
    : String(contato.wa_tpl_selecao_cliente || 'selecao_finalizada').trim();
  const adminTemplate = isPix
    ? String(contato.wa_tpl_pix_admin || 'aviso_admin_pix').trim()
    : String(contato.wa_tpl_selecao_admin || 'aviso_admin_selecao').trim();

  const adminPhone = String(contato.wa_oficial_admin_phone || contato.whatsapp || '').trim();

  try {
    const resp = await fetch('/api/whatsapp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-wa-phone-id': String(contato.wa_oficial_phone_id || '').trim(),
        'x-wa-token': String(contato.wa_oficial_token || '').trim(),
      },
      body: JSON.stringify({
        action: 'notify_event',
        eventType,
        clientPhone: sendClient ? clientPhone : '',
        adminPhone: sendAdmin ? adminPhone : '',
        clientName,
        galleryTitle,
        selectedCount,
        amountLabel,
        clientTemplate,
        adminTemplate,
        languageCode: 'pt_BR',
      }),
    });
    return await resp.json().catch(() => null);
  } catch (err) {
    console.warn('[WhatsApp Oficial] Falha silenciosa ao notificar:', err);
    return null;
  }
}
