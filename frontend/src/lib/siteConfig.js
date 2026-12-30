/**
 * Configurações públicas, helpers de conversão (WhatsApp), SEO, datas,
 * categorias do portfólio e sanitização de segredos de integrações.
 *
 * Regra de segurança: nenhum token/segredo de integração deve ser salvo
 * no documento público `configuracoes/contato`.
 */

export const SITE_DOMAIN = 'https://wilksonfotografias.com.br';

export const DEFAULT_PORTFOLIO_CATEGORIES = [
  { id: 'casamentos', label: 'Casamentos', active: true, order: 1 },
  { id: 'debutantes', label: 'Debutantes', active: true, order: 2 },
  { id: 'formatura', label: 'Formaturas', active: true, order: 3 },
  { id: 'eventos_escolares', label: 'Eventos Escolares', active: true, order: 4 },
  { id: 'ensaios', label: 'Ensaios', active: true, order: 5 },
  { id: 'infantil', label: 'Infantil', active: true, order: 6 },
  { id: 'corporativo', label: 'Corporativo', active: true, order: 7 }
];

export const DEFAULT_HERO_CONFIG = {
  titulo: 'Wilkson Fotografias',
  subtitulo: 'Fotógrafo de casamentos, debutantes e formaturas em Imperatriz/MA',
  frase: '',
  cta_texto: 'Pedir orçamento no WhatsApp',
  whatsapp_mensagem:
    'Olá, Wilkson! Gostaria de pedir um orçamento de fotografia.\n\n• Tipo de evento:\n• Data prevista:\n• Local / Cidade:',
  focal_point: '50% 25%'
};

export const DEFAULT_SEO_CONFIG = {
  site_title: 'Wilkson Fotografias | Fotógrafo de Casamentos, Debutantes e Formaturas em Imperatriz/MA',
  meta_description:
    'Fotografia de casamentos, debutantes, formaturas e ensaios em Imperatriz/MA. Conheça o portfólio, histórias reais e peça seu orçamento pelo WhatsApp.',
  cidade: 'Imperatriz',
  estado: 'MA',
  og_image: '',
  ga4_id: '',
  gtm_id: '',
  meta_pixel_id: '',
  gsc_verification: ''
};

export const DEFAULT_ABOUT_CONFIG = {
  ativo: false,
  titulo: '',
  texto: '',
  foto: '',
  focal_point: '50% 20%',
  indicadores: [] // [{ valor: '', rotulo: '' }]
};

export const SECRET_INTEGRATION_KEYS = [
  'mercado_pago_token',
  'wa_oficial_token',
  'wa_oficial_phone_id'
];

/**
 * Separa dados públicos de contato/site dos campos sensíveis de integrações.
 * Garante que tokens nunca sejam gravados no documento público `configuracoes/contato`.
 */
export function splitContactAndSecrets(data = {}) {
  const publicData = {};
  const secretData = {};

  Object.entries(data || {}).forEach(([key, value]) => {
    if (SECRET_INTEGRATION_KEYS.includes(key)) {
      secretData[key] = value ?? '';
    } else {
      publicData[key] = value;
    }
  });

  return { publicData, secretData };
}

/**
 * Remove qualquer campo sensível de um objeto de contato público.
 */
export function stripSecretsFromPublicContact(data = {}) {
  const { publicData } = splitContactAndSecrets(data);
  return publicData;
}

/**
 * Normaliza telefone brasileiro para uso em `https://wa.me/...`.
 */
export function normalizeWhatsAppDigits(raw = '') {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

/**
 * Monta URL de orçamento no WhatsApp usando o número configurado no rodapé/contato
 * e a mensagem pré-preenchida editável no painel.
 */
export function buildWhatsAppQuoteUrl(contato = {}, customMessage = '') {
  const phone = normalizeWhatsAppDigits(contato?.whatsapp || contato?.telefone || '');
  if (!phone) return '';
  const msg = String(
    customMessage ||
      contato?.hero_whatsapp_mensagem ||
      DEFAULT_HERO_CONFIG.whatsapp_mensagem
  ).trim();
  return `https://wa.me/${phone}${msg ? `?text=${encodeURIComponent(msg)}` : ''}`;
}

/**
 * Formata datas ISO (`2026-05-14` ou `2026-05-14T10:00:00.000Z`) para `dd/mm/aaaa`.
 * Mantém datas já em formato `dd/mm/aaaa` intactas.
 */
export function formatDateBR(rawDate) {
  if (!rawDate) return '';
  if (typeof rawDate?.toDate === 'function') {
    const d = rawDate.toDate();
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('pt-BR');
    }
  }
  if (typeof rawDate === 'object' && typeof rawDate.seconds === 'number') {
    const d = new Date(rawDate.seconds * 1000);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('pt-BR');
    }
  }

  const str = String(rawDate).trim();
  if (!str) return '';

  // Já está em dd/mm/aaaa
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
    return str;
  }

  // ISO date-only YYYY-MM-DD (evita deslocamento de fuso horário)
  const isoDateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateOnly) {
    return `${isoDateOnly[3]}/${isoDateOnly[2]}/${isoDateOnly[1]}`;
  }

  // ISO datetime YYYY-MM-DDTHH:mm...
  const isoDateTime = str.match(/^(\d{4})-(\d{2})-(\d{2})T/);
  if (isoDateTime) {
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('pt-BR');
    }
    return `${isoDateTime[3]}/${isoDateTime[2]}/${isoDateTime[1]}`;
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString('pt-BR');
  }

  return str;
}

/**
 * Converte data de história/artigo em timestamp numérico para ordenação (mais recente primeiro).
 */
export function parseSortableDate(item = {}) {
  const candidates = [item.data, item.createdAt, item.updatedAt];
  for (const raw of candidates) {
    if (!raw) continue;
    if (typeof raw?.toMillis === 'function') return raw.toMillis();
    if (typeof raw === 'object' && typeof raw.seconds === 'number') return raw.seconds * 1000;
    const str = String(raw).trim();
    if (!str) continue;

    // dd/mm/aaaa
    const br = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (br) {
      const ts = Date.UTC(Number(br[3]), Number(br[2]) - 1, Number(br[1]));
      if (!Number.isNaN(ts)) return ts;
    }

    // YYYY-MM-DD
    const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) {
      const ts = Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
      if (!Number.isNaN(ts)) return ts;
    }

    const ts = Date.parse(str);
    if (!Number.isNaN(ts)) return ts;
  }
  return 0;
}

/**
 * Gera slug limpo para URLs indexáveis.
 */
export function slugify(text = '') {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/**
 * Retorna slug estável para história ou artigo (usa slug salvo, ou gera a partir do título + sufixo do id).
 */
export function getContentSlug(item = {}) {
  if (!item) return '';
  if (item.slug && String(item.slug).trim()) {
    return slugify(item.slug);
  }
  const base = slugify(item.titulo || item.nome || '');
  const shortId = String(item.id || '')
    .replace(/^(wed_|post_)/, '')
    .slice(-6);
  if (base && shortId) return `${base}-${shortId}`;
  return base || String(item.id || '');
}

/**
 * Detecta se um texto parece ser um nome de arquivo de câmera/computador (ex: IMG_1234.jpg, DSC0982.webp).
 */
export function looksLikeFilename(str = '') {
  const s = String(str || '').trim();
  if (!s) return true;
  if (/\.(jpe?g|png|webp|avif|gif|heic|raw|cr2|nef|arw)$/i.test(s)) return true;
  if (/^(img|dsc|pxl|whatsapp|photo|foto|dcim|wa|snap|port)[_\-\s]?\d+/i.test(s)) return true;
  if (/^[a-z0-9_\-]{1,20}\d{3,}$/i.test(s)) return true;
  return false;
}

const CATEGORY_ALT_MAP = {
  casamentos: 'Fotografia de casamento em Imperatriz/MA — Wilkson Fotografias',
  debutantes: 'Fotografia de festa de debutante 15 anos em Imperatriz/MA — Wilkson Fotografias',
  formatura: 'Fotografia de formatura em Imperatriz/MA — Wilkson Fotografias',
  eventos_escolares: 'Fotografia de evento escolar em Imperatriz/MA — Wilkson Fotografias',
  ensaios: 'Ensaio fotográfico em Imperatriz/MA — Wilkson Fotografias',
  infantil: 'Fotografia infantil em Imperatriz/MA — Wilkson Fotografias',
  corporativo: 'Fotografia corporativa em Imperatriz/MA — Wilkson Fotografias'
};

/**
 * Retorna texto alternativo descritivo para foto do portfólio:
 * 1) Usa `photo.alt` editado no painel;
 * 2) Se vazio, usa fallback descritivo pela categoria (nunca nome de arquivo!).
 */
export function getPortfolioPhotoAlt(photo = {}, categories = DEFAULT_PORTFOLIO_CATEGORIES) {
  const customAlt = String(photo?.alt || '').trim();
  if (customAlt && !looksLikeFilename(customAlt)) {
    return customAlt;
  }

  const catId = String(photo?.category || '').toLowerCase();
  if (CATEGORY_ALT_MAP[catId]) {
    return CATEGORY_ALT_MAP[catId];
  }

  const matchedCat = (categories || []).find((c) => c.id === catId);
  if (matchedCat?.label) {
    return `Fotografia de ${matchedCat.label.toLowerCase()} em Imperatriz/MA — Wilkson Fotografias`;
  }

  return 'Portfólio fotográfico em Imperatriz/MA — Wilkson Fotografias';
}

/**
 * Trata descrições vazias ou repetidas (ex: descrição igual ao título) sem inventar texto.
 */
export function getCleanDescription(descricao = '', titulo = '') {
  const desc = String(descricao || '').trim();
  if (!desc) return '';
  const normDesc = desc.toLowerCase().replace(/\s+/g, ' ');
  const normTitle = String(titulo || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (normTitle && normDesc === normTitle) return '';
  return desc;
}

/**
 * Verifica se a seção Sobre possui conteúdo cadastrado e ativo para exibição pública.
 */
export function hasActiveAboutContent(about = {}) {
  if (!about || !about.ativo) return false;
  const hasText = Boolean(String(about.titulo || '').trim() || String(about.texto || '').trim());
  const hasPhoto = Boolean(String(about.foto || '').trim());
  const hasStats = Array.isArray(about.indicadores) && about.indicadores.some(
    (i) => String(i?.valor || '').trim() && String(i?.rotulo || '').trim()
  );
  return hasText || hasPhoto || hasStats;
}

/**
 * Filtra e ordena itens ativos (Serviços ou Depoimentos) para exibição pública.
 */
export function getActiveOrderedItems(items = []) {
  return (Array.isArray(items) ? items : [])
    .filter((item) => item && item.ativo !== false)
    .sort((a, b) => (Number(a.ordem) || 999) - (Number(b.ordem) || 999));
}

/**
 * Opções amigáveis de ponto focal (`object-position`) para evitar cortes de rosto.
 */
export const FOCAL_POINT_OPTIONS = [
  { value: '50% 15%', label: 'Topo (ideal para retratos)' },
  { value: '50% 25%', label: 'Centro-Topo (padrão seguro)' },
  { value: '50% 50%', label: 'Centro' },
  { value: '50% 75%', label: 'Centro-Inferior' },
  { value: '25% 25%', label: 'Esquerda-Topo' },
  { value: '75% 25%', label: 'Direita-Topo' }
];
