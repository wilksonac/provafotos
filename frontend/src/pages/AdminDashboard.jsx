import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import SearchableClientSelect from '../components/SearchableClientSelect';
import WhatsAppOfficialSettingsCard from '../components/WhatsAppOfficialSettingsCard';
import { isOfficialWhatsAppReady, sendOfficialGalleryLink } from '../lib/whatsappApi';
import { fetchR2Usage, isR2Available } from '../lib/r2Storage';
import { checkMercadoPagoServerConfig } from '../lib/mercadopago';
import { DEFAULT_PORTFOLIO_CATEGORIES, FOCAL_POINT_OPTIONS } from '../lib/siteConfig';
import { countPendingAnnualOpportunities } from '../lib/annualEvents';
const SiteContentAdminTab = lazy(() => import('../components/SiteContentAdminTab'));
const PaymentReport = lazy(() => import('../components/PaymentReport'));
const ActivityHistory = lazy(() => import('../components/ActivityHistory'));
const HdArchiveSearch = lazy(() => import('../components/HdArchiveSearch'));
const AlbumProofsAdminTab = lazy(() => import('../components/AlbumProofsAdminTab'));
const ContractsAdminTab = lazy(() => import('../components/ContractsAdminTab'));
const EmailRemindersAdminTab = lazy(() => import('../components/EmailRemindersAdminTab'));
const TurmaManagerModal = lazy(() => import('../components/TurmaManagerModal'));
const FormaturaImportModal = lazy(() => import('../components/FormaturaImportModal'));

const WA_MODE_STORAGE_KEY = 'provafotos_wa_mode_v1';
const WA_NAMED_TAB = 'provafotos_whatsapp_web';

function getSavedWhatsAppMode() {
  try {
    return localStorage.getItem(WA_MODE_STORAGE_KEY) || 'web';
  } catch {
    return 'web';
  }
}

/**
 * Abre o WhatsApp de forma inteligente sem empilhar abas no Windows/Edge:
 * - No celular: usa api.whatsapp.com (abre o app nativo).
 * - No computador em modo 'web' (padrão): usa web.whatsapp.com em uma aba fixa reutilizável ('provafotos_whatsapp_web').
 * - No computador em modo 'app': usa whatsapp:// (abre direto no App Desktop do Windows sem abrir aba no navegador).
 */
function openWhatsAppSmart({ phone = '', text = '', mode = null } = {}) {
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  const formattedPhone = cleanPhone.length === 10 || cleanPhone.length === 11 ? `55${cleanPhone}` : cleanPhone;
  const queryParts = [];
  if (formattedPhone) queryParts.push(`phone=${formattedPhone}`);
  if (text) queryParts.push(`text=${encodeURIComponent(text)}`);
  const queryStr = queryParts.join('&');

  const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  if (isMobile) {
    window.open(`https://api.whatsapp.com/send?${queryStr}`, '_blank');
    return;
  }

  const effectiveMode = mode || getSavedWhatsAppMode();
  if (effectiveMode === 'app') {
    const link = document.createElement('a');
    link.href = `whatsapp://send?${queryStr}`;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return;
  }

  const win = window.open(`https://web.whatsapp.com/send?${queryStr}`, WA_NAMED_TAB);
  if (win && typeof win.focus === 'function') {
    try { win.focus(); } catch { /* ignore */ }
  }
}

const getEventStatus = (evento) => {
  if (evento.status === 'finalizada') return 'finalizada';
  
  // Se todos os clientes vinculados tiverem suas seleções concluídas, a galeria é considerada finalizada/concluída
  const clientIds = new Set(evento.clientes_permitidos || []);
  if (evento.id_cliente) {
    clientIds.add(evento.id_cliente);
  }
  
  if (clientIds.size > 0 && evento.selecoes_clientes) {
    const allFinalized = Array.from(clientIds).every(cid => {
      const selection = evento.selecoes_clientes[cid];
      return selection && selection.status === 'finalizada';
    });
    if (allFinalized) {
      return 'finalizada';
    }
  }
  
  if (evento.data) {
    const todayStr = new Date().toISOString().split('T')[0];
    if (evento.data < todayStr) {
      return 'expirada';
    }
  }
  return 'ativa';
};

const DEFAULT_SYSTEM_TEMPLATE = `Oi, {nome}. Tudo bem?

A galeria {titulo} já está disponível.
O prazo para a seleção das fotos é dia {prazo}.

{observacoes}Para acessar a galeria use os dados abaixo:

Link de acesso: {link}
E-mail: {email}
Senha: {senha}

Qualquer dúvida estou à disposição!`;

const DEFAULT_AUTOREGISTER_TEMPLATE = `Olá! 📸 As fotos da {titulo} já estão disponíveis!

{link}

Como acessar:
* Já tem cadastro? É só inserir seu e-mail.
* Primeiro acesso? Faça um cadastro rápido (nome, e-mail e telefone).

💡 Dica: Dentro da galeria, clique em "🤳 Encontrar minhas fotos" e envie uma selfie que o sistema separa todas as suas fotos automaticamente!

Qualquer dúvida, estou à disposição!`;

export default function AdminDashboard({
  clientes = [],
  eventos = [],
  selecoes = [],
  portfolio = [],
  realWeddings = [],
  blogPosts = [],
  onAddCliente,
  onDeleteCliente,
  onMergeDuplicateClients,
  onAddEvento,
  onUpdateEvento,
  onAssociateClientToEvent,
  onBatchImportFormaturaClients,
  onSplitMergedSiblingsInTurma,
  onMigrateTurmaVisiveisToChunks,
  onUnassociateClient,
  onUpdateClientSelectionLimit,
  onUpdateClientSelectionExtras,
  onSelectEventUpload,
  onSelectEventView,
  onConfirmPayment,
  onSyncMercadoPagoPayments,
  onDeleteEvento,
  onPurgeEventStorage,
  onMigrateEventToChunks,
  onIndexEventFaces,
  onClearEventFaces,
  onImportGalleriesIntoTurma,
  onUploadClientReferenceFace,
  onUpdateTurmaClientData,
  onUpdateTurmaGeneralPhotos,
  onSaveTurmaDistribution,
  onReopenEvento,
  onToggleClientLockedPhotos,
  onAddPortfolioPhoto,
  onDeletePortfolioPhoto,
  onLogout,
  onSetEventCover,
  onDeleteEventPhoto,
  onUpdatePhotoCategory,
  onBulkUpdatePhotosCategory,
  onSetPortfolioCover,
  onAddRealWedding,
  onDeleteRealWedding,
  onAddBlogPost,
  onDeleteBlogPost,
  onSetPortfolioBanner,
  contato,
  onSaveContato,
  onUpdatePortfolioPhoto,
  siteAbout,
  onSaveSiteAbout,
  siteServices = [],
  onSaveSiteService,
  onDeleteSiteService,
  siteTestimonials = [],
  onSaveSiteTestimonial,
  onDeleteSiteTestimonial,
  portfolioCategories = DEFAULT_PORTFOLIO_CATEGORIES,
  onSavePortfolioCategories,
  templateMensagem,
  onSaveTemplateMensagem,
  templateAutocadastro,
  onSaveTemplateAutocadastro,
  categoriasFornecedores = [],
  fornecedores = [],
  onSaveCategoryExplanation,
  onAddVendor,
  onUpdateVendor,
  onDeleteVendor,
  onAddCategoryFornecedor,
  onDeleteCategoryFornecedor,
  categoriasGaleria = ['Formaturas', 'Casamentos', 'Ensaios', 'Infantil', 'Corporativo', 'Outros'],
  onSaveCategoriasGaleria,
  activityLogs = [],
  onDeleteActivityLog,
  onClearAllActivityLogs,
  onReopenAlbum,
  onUpdateClientAlbumLimit,
  isAdminDataLoading = false,
  onEnsureEventPhotosLoaded = null
}) {
  const [activeModule, setActiveModule] = useState('prova'); // 'prova' | 'gestao' | 'site'
  const [activeSubTab, setActiveSubTab] = useState('overview'); // 'overview' | 'clients' | 'new-client' | 'new-gallery' | 'history' | 'portfolio' | 'real-weddings' | 'blog'
  const [isCategoriesOpen, setIsCategoriesOpen] = useState(false);
  const [showAutoRegisterInfo, setShowAutoRegisterInfo] = useState(false);
  const [expandedShareLinks, setExpandedShareLinks] = useState(() => new Set());
  const toggleExpandShareLink = (eventId) => {
    setExpandedShareLinks((prev) => {
      const next = new Set(prev);
      if (next.has(eventId)) next.delete(eventId);
      else next.add(eventId);
      return next;
    });
  };

  // Controle de atividades não vistas desde a última visita à aba Histórico
  const [lastSeenLogTs, setLastSeenLogTs] = useState(() => {
    try {
      const saved = localStorage.getItem('wilkson_last_seen_log_ts');
      return saved ? parseInt(saved, 10) || 0 : 0;
    } catch (e) {
      return 0;
    }
  });

  useEffect(() => {
    if (activeSubTab === 'history') {
      const now = Date.now();
      setLastSeenLogTs(now);
      try {
        localStorage.setItem('wilkson_last_seen_log_ts', String(now));
      } catch (e) {}
    }
  }, [activeSubTab, activityLogs.length]);

  const unreadLogsCount = (activityLogs || []).filter((log) => {
    const ts = typeof log.timestamp === 'number' ? log.timestamp : (log.createdAt ? Date.parse(log.createdAt) || 0 : 0);
    return ts > lastSeenLogTs && log.actorType === 'client';
  }).length;

  // Mapa retroativo de downloads já registrados no histórico (activityLogs) por evento + cliente
  const downloadLogsMap = useMemo(() => {
    const map = new Map();
    const upsert = (key, log) => {
      if (!key) return;
      const prev = map.get(key) || { vezes: 0, totalFotos: 0, lastAt: null, lastTs: 0 };
      const ts = typeof log.timestamp === 'number'
        ? log.timestamp
        : (log.createdAt ? Date.parse(log.createdAt) || 0 : 0);
      const count = Math.max(0, Number(log.meta?.count) || 0);
      map.set(key, {
        vezes: prev.vezes + 1,
        totalFotos: prev.totalFotos + count,
        lastAt: ts >= prev.lastTs ? (log.createdAt || (ts ? new Date(ts).toISOString() : prev.lastAt)) : prev.lastAt,
        lastTs: Math.max(prev.lastTs, ts)
      });
    };
    (activityLogs || []).forEach((log) => {
      if (!log || log.type !== 'gallery_download' || !log.eventId) return;
      if (log.clientId) {
        upsert(`id:${log.eventId}_${log.clientId}`, log);
      }
      const em = String(log.clientEmail || '').trim().toLowerCase();
      if (em) {
        upsert(`email:${log.eventId}_${em}`, log);
      }
    });
    return map;
  }, [activityLogs]);

  const getClientDownloadInfo = (evento, client, activeSel = null) => {
    if (!evento || !client) {
      return { hasDownloaded: false, vezes: 0, fotosCount: 0, lastAt: null };
    }
    const directSel = evento.selecoes_clientes ? evento.selecoes_clientes[client.id] : null;
    const sel = activeSel || directSel;
    const byId = downloadLogsMap.get(`id:${evento.id}_${client.id}`);
    const em = String(client.email || '').trim().toLowerCase();
    const byEmail = em ? downloadLogsMap.get(`email:${evento.id}_${em}`) : null;
    const hist = byId || byEmail || null;

    const fromSel = Boolean(sel?.download_realizado || directSel?.download_realizado);
    const hasDownloaded = fromSel || Boolean(hist);
    const vezes = Math.max(
      Number(sel?.download_vezes || directSel?.download_vezes || 0),
      hist?.vezes || 0,
      hasDownloaded ? 1 : 0
    );
    const fotosCount = Math.max(
      Number(sel?.download_fotos_count || directSel?.download_fotos_count || 0),
      hist?.totalFotos || 0
    );
    const lastAt = sel?.ultimo_download_em || directSel?.ultimo_download_em || hist?.lastAt || null;
    return { hasDownloaded, vezes, fotosCount, lastAt };
  };
  
  // Consumo real do Cloudflare R2 (cota gratuita de 10 GB)
  const [r2Usage, setR2Usage] = useState({
    loading: true,
    totalBytes: 0,
    objectCount: 0,
    quotaBytes: 10 * 1024 * 1024 * 1024,
    error: ''
  });

  const refreshR2Usage = async () => {
    setR2Usage((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const data = await fetchR2Usage();
      if (data) {
        setR2Usage({
          loading: false,
          totalBytes: Number(data.totalBytes || 0),
          objectCount: Number(data.objectCount || 0),
          quotaBytes: Number(data.quotaBytes || 10 * 1024 * 1024 * 1024),
          error: ''
        });
      } else {
        setR2Usage((prev) => ({ ...prev, loading: false }));
      }
    } catch (err) {
      setR2Usage((prev) => ({ ...prev, loading: false, error: err?.message || 'Erro R2' }));
    }
  };

  useEffect(() => {
    refreshR2Usage();
  }, []);

  const r2Percentage = Math.min(100, (r2Usage.totalBytes / (r2Usage.quotaBytes || 10 * 1024 * 1024 * 1024)) * 100).toFixed(1);

  // Calcular métricas do Firebase (Cotas Gratuitas) com memoização para evitar recálculos a cada digitação/render
  const totalStorageBytes = useMemo(() => {
    return eventos.reduce((sum, evt) => {
      const photos = evt.fotos || [];
      if (evt.fotos_em_lotes && photos.length === 0 && !evt.storage_limpo && (evt.fotos_count || 0) > 0) {
        return sum + Number(evt.fotos_count) * 150 * 1024;
      }
      return sum + photos.reduce((fSum, f) => {
        if (!f || f.storage_removido || !(f.storagePath || f.url_storage || f.url)) return fSum;
        if (f.storageProvider === 'r2' || String(f.url_storage || f.url || '').includes('.r2.dev')) return fSum;
        return fSum + (Number(f.size) || 150 * 1024);
      }, 0);
    }, 0);
  }, [eventos]);

  const storagePercentage = Math.min(100, (totalStorageBytes / (5 * 1024 * 1024 * 1024)) * 100).toFixed(1);

  const todayStr = new Date().toISOString().split('T')[0];
  const { totalDailyViews, totalBandwidthBytes } = useMemo(() => {
    let dailyViewsSum = 0;
    const bandwidthSum = eventos.reduce((sum, evt) => {
      const dailyViews = evt.ultima_visualizacao_data === todayStr ? (evt.views_diarias || 0) : 0;
      if (dailyViews <= 0) return sum;
      dailyViewsSum += dailyViews;

      const activePhotos = (evt.fotos || []).filter(
        (f) => f && !f.storage_removido && (f.storagePath || f.url_storage || f.url)
      );
      if (activePhotos.length === 0) return sum;

      // Estima o tráfego real considerando virtualização (~35% da grade rolada), miniaturas 420px (~22 KB) e cache longo em revisitas
      const avgFullBytes = activePhotos.reduce((acc, f) => acc + (Number(f.size) || 120 * 1024), 0) / activePhotos.length;
      const avgGridItemBytes = activePhotos.reduce((acc, f) => acc + (f.url_thumb ? 22 * 1024 : (Number(f.size) || 110 * 1024)), 0) / activePhotos.length;
      const viewedInGrid = Math.min(activePhotos.length, Math.max(20, Math.round(activePhotos.length * 0.35)));
      const openedInLightbox = Math.min(activePhotos.length, 12);
      const bytesPerUniqueVisit = viewedInGrid * avgGridItemBytes + openedInLightbox * avgFullBytes;
      const effectiveVisitsAfterCache = dailyViews <= 1 ? dailyViews : 1 + (dailyViews - 1) * 0.35;

      return sum + effectiveVisitsAfterCache * bytesPerUniqueVisit;
    }, 0);
    return { totalDailyViews: dailyViewsSum, totalBandwidthBytes: bandwidthSum };
  }, [eventos, todayStr]);

  const bandwidthPercentage = Math.min(100, (totalBandwidthBytes / (1 * 1024 * 1024 * 1024)) * 100).toFixed(1);
  
  // Form states
  const [clientForm, setClientForm] = useState({ nome: '', email: '', telefone: '', senha: '', cliente_coc: false });
  const [contatoForm, setContatoForm] = useState({
    ...(contato || {}),
    telefone: contato?.telefone || '',
    whatsapp: contato?.whatsapp || '',
    instagram: contato?.instagram || '',
    email: contato?.email || '',
    endereco: contato?.endereco || '',
    mercado_pago_token: contato?.mercado_pago_token || '',
    mercado_pago_ativo: contato?.mercado_pago_ativo !== undefined ? contato.mercado_pago_ativo : true
  });
  const [showMercadoPagoToken, setShowMercadoPagoToken] = useState(false);
  const [mpServerStatus, setMpServerStatus] = useState({ checked: false, configured: false, testing: false, msg: '' });
  const [r2RoutingActive, setR2RoutingActive] = useState(null);

  useEffect(() => {
    isR2Available().then((ok) => setR2RoutingActive(ok)).catch(() => setR2RoutingActive(false));
  }, []);

  const handleTestMercadoPagoConnection = async () => {
    setMpServerStatus((prev) => ({ ...prev, testing: true, msg: '' }));
    try {
      const res = await checkMercadoPagoServerConfig();
      const hasLocalToken = Boolean(String(contatoForm.mercado_pago_token || '').trim());
      if (res.configured) {
        setMpServerStatus({
          checked: true,
          configured: true,
          testing: false,
          msg: 'Conectado: token do Mercado Pago validado nas variáveis seguras do servidor (Vercel).'
        });
      } else if (hasLocalToken) {
        setMpServerStatus({
          checked: true,
          configured: true,
          testing: false,
          msg: 'Token configurado no cofre privado do painel (somente Admin).'
        });
      } else {
        setMpServerStatus({
          checked: true,
          configured: false,
          testing: false,
          msg: 'Nenhum token configurado no servidor (MERCADO_PAGO_ACCESS_TOKEN) nem no painel.'
        });
      }
    } catch (err) {
      setMpServerStatus({
        checked: true,
        configured: false,
        testing: false,
        msg: 'Erro ao testar conexão: ' + (err?.message || 'tente novamente')
      });
    }
  };

  React.useEffect(() => {
    if (contato) {
      setContatoForm({
        ...contato,
        telefone: contato.telefone || '',
        whatsapp: contato.whatsapp || '',
        instagram: contato.instagram || '',
        email: contato.email || '',
        endereco: contato.endereco || '',
        mercado_pago_token: contato.mercado_pago_token || '',
        mercado_pago_ativo: contato.mercado_pago_ativo !== undefined ? contato.mercado_pago_ativo : true
      });
    }
  }, [contato]);
  const [galleryForm, setGalleryForm] = useState({ titulo: '', id_cliente: '', data: '', limite_fotos: 25 });
  
  // Configurações avançadas da galeria
  const [clientMode, setClientMode] = useState('none'); // 'none' | 'existing' | 'new'
  const [selectionType, setSelectionType] = useState('limited'); // 'limited' | 'free'
  const [permitirExtras, setPermitirExtras] = useState(false);
  const [valorFotoExtra, setValorFotoExtra] = useState('');

  // Marca d'água
  const [marcaDaguaAtiva, setMarcaDaguaAtiva] = useState(true);
  const [marcaDaguaTexto, setMarcaDaguaTexto] = useState('WILKSON FOTOGRAFIAS');
  const [marcaDaguaOpacidade, setMarcaDaguaOpacidade] = useState(30);
  const [marcaDaguaMiniaturas, setMarcaDaguaMiniaturas] = useState(true);
  const [marcaDaguaExpandida, setMarcaDaguaExpandida] = useState(true);
  const [marcaDaguaEstilo, setMarcaDaguaEstilo] = useState('leve'); // 'leve' | 'media' | 'pesada'

  // Categoria de Galeria & Download
  const [tipoGaleria, setTipoGaleria] = useState(categoriasGaleria[0] || 'Ensaios');
  const [eventoAnual, setEventoAnual] = useState(
    String(categoriasGaleria[0] || '').toLowerCase().trim() === 'infantil'
  );
  const [eventoAnualTouched, setEventoAnualTouched] = useState(false);
  const [dataReferenciaAnual, setDataReferenciaAnual] = useState('');
  const [permitirDownload, setPermitirDownload] = useState(false);
  const [acessoRestrito, setAcessoRestrito] = useState(false);
  const [permitirAutoCadastro, setPermitirAutoCadastro] = useState(true);
  const [travarFotosFinalizadas, setTravarFotosFinalizadas] = useState(true);
  const [modoTurma, setModoTurma] = useState(false);
  const [albumHabilitado, setAlbumHabilitado] = useState(false);
  const [limiteFotosAlbum, setLimiteFotosAlbum] = useState('40');
  const [valorFotoExtraAlbum, setValorFotoExtraAlbum] = useState('');
  const [turmaModalEventId, setTurmaModalEventId] = useState(null);
  const [showFormaturaImportModal, setShowFormaturaImportModal] = useState(false);

  const [categoriasFotos, setCategoriasFotos] = useState(['Geral']);
  const [reopenModalData, setReopenModalData] = useState(null);
  const [purgeStorageModalData, setPurgeStorageModalData] = useState(null);
  const [faceIndexModalData, setFaceIndexModalData] = useState(null);
  const [followUpModalData, setFollowUpModalData] = useState(null);
  const [migratingEventId, setMigratingEventId] = useState(null);
  const [isMergingDuplicates, setIsMergingDuplicates] = useState(false);
  const [adminToast, setAdminToast] = useState(null);

  const showAdminToast = (message, tone = 'dark') => {
    setAdminToast({ message, tone, id: Date.now() });
    setTimeout(() => {
      setAdminToast((prev) => (prev && prev.message === message ? null : prev));
    }, 3000);
  };

  const [copySuccess, setCopySuccess] = useState(null);
  const [editingClientId, setEditingClientId] = useState(null);
  const [editingEventId, setEditingEventId] = useState(null);
  const [photosModalEventId, setPhotosModalEventId] = useState(null);
  const [photosModalFilter, setPhotosModalFilter] = useState('all'); // 'all' | 'selected'
  const [selectedPhotosModal, setSelectedPhotosModal] = useState(null); // { eventId, clientId: string | null }
  const [selectedPhotosCategoryFilter, setSelectedPhotosCategoryFilter] = useState('all');
  const [previewPhotoModal, setPreviewPhotoModal] = useState(null); // photo object for enlarged preview
  const [expandedEventIds, setExpandedEventIds] = useState(new Set());
  const [expandedClientKeys, setExpandedClientKeys] = useState(new Set());

  const toggleExpandClient = (key) => {
    setExpandedClientKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const [tempTemplate, setTempTemplate] = useState(templateMensagem || DEFAULT_SYSTEM_TEMPLATE);
  const [tempAutoTemplate, setTempAutoTemplate] = useState(templateAutocadastro || DEFAULT_AUTOREGISTER_TEMPLATE);
  const [templateEditorTab, setTemplateEditorTab] = useState('cliente'); // 'cliente' | 'autocadastro'
  const [galleryClientSearch, setGalleryClientSearch] = useState({}); // { [eventId]: string }
  const [galleryClientFilter, setGalleryClientFilter] = useState({}); // { [eventId]: 'all' | 'finalizada' | 'aberto' | 'pago' | 'pendente_pgto' }
  const [clientSearchQuery, setClientSearchQuery] = useState('');
  const [clientTagFilter, setClientTagFilter] = useState('all'); // 'all' | 'coc' | 'other'
  const [modalClientSearch, setModalClientSearch] = useState('');
  const [shareModalClientSearch, setShareModalClientSearch] = useState('');

  useEffect(() => {
    if (templateMensagem) {
      setTempTemplate(templateMensagem);
    }
  }, [templateMensagem]);

  useEffect(() => {
    if (templateAutocadastro) {
      setTempAutoTemplate(templateAutocadastro);
    }
  }, [templateAutocadastro]);

  const [autoOpenAssociateEvent, setAutoOpenAssociateEvent] = useState(null);

  const openAssociateClientForEvent = (eventId) => {
    setExpandedEventIds((prev) => {
      const next = new Set(prev);
      next.add(eventId);
      return next;
    });
    setAutoOpenAssociateEvent({ id: eventId, ts: Date.now() });
  };

  // Carrega fotos em lotes sob demanda apenas quando o usuário abre um modal que precisa da lista de fotos
  useEffect(() => {
    if (!onEnsureEventPhotosLoaded) return;
    if (photosModalEventId) onEnsureEventPhotosLoaded(photosModalEventId);
  }, [photosModalEventId, onEnsureEventPhotosLoaded]);

  useEffect(() => {
    if (!onEnsureEventPhotosLoaded) return;
    if (selectedPhotosModal?.eventId) onEnsureEventPhotosLoaded(selectedPhotosModal.eventId);
  }, [selectedPhotosModal?.eventId, onEnsureEventPhotosLoaded]);

  useEffect(() => {
    if (!onEnsureEventPhotosLoaded) return;
    if (turmaModalEventId) onEnsureEventPhotosLoaded(turmaModalEventId);
  }, [turmaModalEventId, onEnsureEventPhotosLoaded]);

  const toggleExpandEvent = (eventId) => {
    const willExpand = !expandedEventIds.has(eventId);
    if (willExpand && onEnsureEventPhotosLoaded) {
      const evt = eventos.find((e) => e.id === eventId);
      if (evt && (evt.modo_turma || evt.tipo_galeria === 'turma')) {
        onEnsureEventPhotosLoaded(eventId);
      }
    }
    setExpandedEventIds((prev) => {
      const next = new Set(prev);
      if (next.has(eventId)) {
        next.delete(eventId);
      } else {
        next.add(eventId);
      }
      return next;
    });
  };

  const expandAllEvents = (eventList) => {
    setExpandedEventIds(new Set(eventList.map((e) => e.id)));
  };

  const collapseAllEvents = () => {
    setExpandedEventIds(new Set());
  };

  // Helper para obter fotos selecionadas de um evento (global ou de um cliente específico)
  const getSelectedPhotosForEvent = (evento, filterClientId = null) => {
    if (!evento || !evento.fotos) return [];
    const selectionsMap = evento.selecoes_clientes || {};
    const selectedPhotoIdToClients = {};

    const clientIdsToCheck = filterClientId
      ? [filterClientId]
      : Array.from(new Set([
          ...(evento.clientes_permitidos || []),
          ...(evento.id_cliente ? [evento.id_cliente] : []),
          ...Object.keys(selectionsMap)
        ]));

    clientIdsToCheck.forEach((cid) => {
      if (filterClientId && cid !== filterClientId) return;
      const clientSel = selectionsMap[cid];
      let photoIds = clientSel?.fotos_selecionadas || [];
      if (photoIds.length === 0) {
        const s = (selecoes || []).find(
          (sel) => sel.id === `${evento.id}_${cid}` || (sel.id_evento === evento.id && sel.id_cliente === cid)
        );
        if (s && s.fotos_selecionadas) {
          photoIds = s.fotos_selecionadas;
        }
      }
      const clientObj = clientes.find((c) => c.id === cid) || { id: cid, nome: 'Cliente' };
      const commentsMap = clientSel?.comentarios_fotos || {};
      photoIds.forEach((pid) => {
        if (!selectedPhotoIdToClients[pid]) {
          selectedPhotoIdToClients[pid] = [];
        }
        if (!selectedPhotoIdToClients[pid].some((c) => c.id === cid)) {
          selectedPhotoIdToClients[pid].push({
            ...clientObj,
            comment: commentsMap[pid] || ''
          });
        }
      });
    });

    const normalizedPhotos = (evento.fotos || []).map((f, idx) => {
      if (typeof f === 'string') {
        return { id: f, url_storage: f, name: `Foto ${idx + 1}`, selecionada: false, destaque: false, cena: '' };
      }
      return {
        id: f.id || f.url_storage || `photo_${idx}`,
        url_storage: f.url_storage || f.url || '',
        url_thumb: f.url_thumb || '',
        name: f.name || `Foto ${idx + 1}`,
        destaque: !!f.destaque,
        cena: f.cena || ''
      };
    });

    return normalizedPhotos
      .filter((p) => !!selectedPhotoIdToClients[p.id])
      .map((p) => ({
        ...p,
        selectedByClients: selectedPhotoIdToClients[p.id] || []
      }));
  };

  // Estados e Handlers do Portfólio Admin
  const [portfolioCategoryAdmin, setPortfolioCategoryAdmin] = useState('casamentos');

  // Estados para Fornecedores e Dicas Admin
  const [vendorAdminTab, setVendorAdminTab] = useState('tips'); // 'tips' | 'vendors'
  const [selectedEditCategory, setSelectedEditCategory] = useState('cerimonial');
  const [categoryExplanationText, setCategoryExplanationText] = useState('');
  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryExplanation, setNewCategoryExplanation] = useState('');

  // Sincroniza a categoria selecionada para edição caso a selecionada anteriormente seja deletada
  React.useEffect(() => {
    if (categoriasFornecedores.length > 0) {
      const exists = categoriasFornecedores.some(c => c.id === selectedEditCategory);
      if (!exists) {
        const hasCerimonial = categoriasFornecedores.some(c => c.id === 'cerimonial');
        setSelectedEditCategory(hasCerimonial ? 'cerimonial' : categoriasFornecedores[0].id);
      }
    }
  }, [categoriasFornecedores, selectedEditCategory]);

  const [isVendorModalOpen, setIsVendorModalOpen] = useState(false);
  const [editingVendorId, setEditingVendorId] = useState(null);
  const [vendorForm, setVendorForm] = useState({
    nome: '',
    categoriaId: 'cerimonial',
    descricao: '',
    cidade: '',
    contato: '',
    link_instagram: '',
    link_web: '',
    destaque: false
  });
  const [filterVendorCategory, setFilterVendorCategory] = useState('all');

  // Sincroniza a explicação quando a categoria selecionada mudar
  React.useEffect(() => {
    const cat = categoriasFornecedores.find(c => c.id === selectedEditCategory);
    setCategoryExplanationText(cat ? cat.explicacao : '');
  }, [selectedEditCategory, categoriasFornecedores]);

  // Novos Estados para Casamentos Reais (Histórias)
  const [isAddingWedding, setIsAddingWedding] = useState(false);
  const [weddingForm, setWeddingForm] = useState({
    titulo: '',
    descricao: '',
    local: '',
    data: '',
    fornecedores: [{ funcao: '', nome: '', instagram: '' }]
  });
  const [weddingCoverFile, setWeddingCoverFile] = useState(null);
  const [weddingPhotosFiles, setWeddingPhotosFiles] = useState([]);
  const [uploadingWedding, setUploadingWedding] = useState(false);

  // Novos Estados para Blog / Dicas
  const [isAddingBlogPost, setIsAddingBlogPost] = useState(false);
  const [blogPostForm, setBlogPostForm] = useState({
    titulo: '',
    conteudo: '',
    categoria: 'Dicas de Planejamento'
  });
  const [blogPostCoverFile, setBlogPostCoverFile] = useState(null);
  const [uploadingBlogPost, setUploadingBlogPost] = useState(false);

  const handlePortfolioUpload = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    files.forEach((file) => {
      if (!file.type.startsWith('image/')) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const maxDim = 800;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > maxDim) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            }
          } else {
            if (height > maxDim) {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          const webpUrl = canvas.toDataURL('image/webp', 0.68);
          const dataUrl = webpUrl.startsWith('data:image/webp') ? webpUrl : canvas.toDataURL('image/jpeg', 0.6);

          if (onAddPortfolioPhoto) {
            onAddPortfolioPhoto({
              id: `port_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
              name: file.name,
              url: dataUrl,
              category: portfolioCategoryAdmin,
              size: Math.round(dataUrl.length * 0.75) // Real size of the compressed Base64 string in bytes
            });
          }
        };
        img.src = event.target.result;
      };
      reader.readAsDataURL(file);
    });

    e.target.value = null;
  };

  // Handlers para Casamentos Reais
  const handleAddFornecedorField = () => {
    setWeddingForm({
      ...weddingForm,
      fornecedores: [...weddingForm.fornecedores, { funcao: '', nome: '', instagram: '' }]
    });
  };

  const handleRemoveFornecedorField = (index) => {
    const updated = weddingForm.fornecedores.filter((_, i) => i !== index);
    setWeddingForm({ ...weddingForm, fornecedores: updated });
  };

  const handleFornecedorChange = (index, field, value) => {
    const updated = weddingForm.fornecedores.map((forn, i) => {
      if (i === index) {
        return { ...forn, [field]: value };
      }
      return forn;
    });
    setWeddingForm({ ...weddingForm, fornecedores: updated });
  };

  const handleSaveWedding = async (e) => {
    e.preventDefault();
    if (!weddingCoverFile) {
      alert("Por favor, selecione uma foto de capa para a história!");
      return;
    }
    if (weddingPhotosFiles.length === 0) {
      alert("Por favor, selecione as fotos que compõem o casamento real!");
      return;
    }

    setUploadingWedding(true);
    try {
      if (onAddRealWedding) {
        // Filtra fornecedores vazios
        const cleanFornecedores = weddingForm.fornecedores.filter(
          f => f.funcao.trim() || f.nome.trim()
        );
        
        await onAddRealWedding({
          titulo: weddingForm.titulo,
          descricao: weddingForm.descricao,
          local: weddingForm.local,
          data: weddingForm.data,
          fornecedores: cleanFornecedores
        }, weddingCoverFile, weddingPhotosFiles);
      }
      setIsAddingWedding(false);
      alert("Casamento Real publicado com sucesso!");
    } catch (err) {
      console.error(err);
      alert("Erro ao publicar casamento real: " + err.message);
    } finally {
      setUploadingWedding(false);
    }
  };

  const handleSaveBlogPost = async (e) => {
    e.preventDefault();
    if (!blogPostCoverFile) {
      alert("Por favor, selecione uma foto de capa para o artigo!");
      return;
    }

    setUploadingBlogPost(true);
    try {
      if (onAddBlogPost) {
        await onAddBlogPost({
          titulo: blogPostForm.titulo,
          conteudo: blogPostForm.conteudo,
          categoria: blogPostForm.categoria
        }, blogPostCoverFile);
      }
      setIsAddingBlogPost(false);
      alert("Artigo publicado com sucesso!");
    } catch (err) {
      console.error(err);
      alert("Erro ao publicar artigo: " + err.message);
    } finally {
      setUploadingBlogPost(false);
    }
  };

  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'aberta' | 'expirada' | 'concluida'
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [gallerySearchQuery, setGallerySearchQuery] = useState('');
  const [gallerySortBy, setGallerySortBy] = useState('data_criacao'); // 'data_criacao' | 'data_criacao_antiga' | 'data_evento' | 'data_antiga'
  const [galleryCurrentPage, setGalleryCurrentPage] = useState(1);
  const GALLERIES_PER_PAGE = 10;
  const [showGalleryCategoryModal, setShowGalleryCategoryModal] = useState(false);

  useEffect(() => {
    setGalleryCurrentPage(1);
  }, [statusFilter, categoryFilter, gallerySearchQuery, gallerySortBy]);
  const [newGalleryCategoryInput, setNewGalleryCategoryInput] = useState('');
  const [editingGalleryCategory, setEditingGalleryCategory] = useState(null); // { original: '', current: '' }

  const getGalleryCategoryLabel = (tipo) => {
    if (!tipo) return 'Ensaios';
    const lower = String(tipo).toLowerCase().trim();
    if (lower === 'casamento' || lower === 'casamentos') return 'Casamentos';
    if (lower === 'formatura' || lower === 'formaturas') return 'Formaturas';
    if (lower === 'ensaio' || lower === 'ensaios') return 'Ensaios';
    if (lower === 'festa_infantil' || lower === 'infantil') return 'Infantil';
    if (lower === 'evento_corporativo' || lower === 'corporativo') return 'Corporativo';
    if (lower === 'outros' || lower === 'outro') return 'Outros';
    const found = categoriasGaleria.find(c => c.toLowerCase() === lower);
    if (found) return found;
    return tipo;
  };

  const matchesGalleryCategory = (evento, filterCat) => {
    if (!filterCat || filterCat === 'all') return true;
    const eventCatLabel = getGalleryCategoryLabel(evento.tipo_galeria).toLowerCase();
    const targetCatLabel = filterCat.toLowerCase();
    return eventCatLabel === targetCatLabel;
  };

  const handleAddGalleryCategory = async (e) => {
    if (e) e.preventDefault();
    const trimmed = newGalleryCategoryInput.trim();
    if (!trimmed) return;
    if (categoriasGaleria.some(c => c.toLowerCase() === trimmed.toLowerCase())) {
      alert('Esta categoria já existe!');
      return;
    }
    const updated = [...categoriasGaleria, trimmed];
    if (onSaveCategoriasGaleria) {
      await onSaveCategoriasGaleria(updated);
    }
    setNewGalleryCategoryInput('');
  };

  const handleEditGalleryCategory = async (originalName, newName) => {
    const trimmed = (newName || '').trim();
    if (!trimmed || trimmed.toLowerCase() === originalName.toLowerCase()) {
      setEditingGalleryCategory(null);
      return;
    }
    if (categoriasGaleria.some(c => c.toLowerCase() === trimmed.toLowerCase() && c.toLowerCase() !== originalName.toLowerCase())) {
      alert('Já existe uma categoria com este nome!');
      return;
    }
    const updated = categoriasGaleria.map(c => c.toLowerCase() === originalName.toLowerCase() ? trimmed : c);
    if (onSaveCategoriasGaleria) {
      await onSaveCategoriasGaleria(updated);
    }
    if (categoryFilter.toLowerCase() === originalName.toLowerCase()) {
      setCategoryFilter(trimmed);
    }
    setEditingGalleryCategory(null);
  };

  const handleDeleteGalleryCategory = async (categoryToDelete) => {
    if (!window.confirm(`Tem certeza que deseja excluir a categoria "${categoryToDelete}"? As galerias existentes não serão apagadas.`)) {
      return;
    }
    const updated = categoriasGaleria.filter(c => c.toLowerCase() !== categoryToDelete.toLowerCase());
    if (onSaveCategoriasGaleria) {
      await onSaveCategoriasGaleria(updated);
    }
    if (categoryFilter.toLowerCase() === categoryToDelete.toLowerCase()) {
      setCategoryFilter('all');
    }
  };

  // Handlers
  const handleClientSubmit = (e) => {
    e.preventDefault();
    if (!clientForm.nome || !clientForm.email || !clientForm.telefone) return;
    
    onAddCliente({
      id: editingClientId || undefined,
      ...clientForm,
      cliente_coc: Boolean(clientForm.cliente_coc)
    });
    
    setClientForm({ nome: '', email: '', telefone: '', senha: '', cliente_coc: false });
    setEditingClientId(null);
    setActiveSubTab('clients'); // Redireciona para a lista de clientes para ver o cadastro!
  };

  const handleGallerySubmit = (e) => {
    e.preventDefault();
    if (!galleryForm.titulo || !galleryForm.data) return;

    let targetClientId = galleryForm.id_cliente;
    let clientObj = null;

    // Se for Sem Cliente Inicial (Apenas Autocadastro)
    if (clientMode === 'none') {
      targetClientId = null;
      clientObj = null;
    } else if (clientMode === 'new') {
      // Se for Novo Cliente cadastrado na hora
      if (!clientForm.nome || !clientForm.email || !clientForm.telefone) return;
      
      // Valida se senha foi fornecida quando o acesso restrito é ativado
      if (acessoRestrito && !clientForm.senha.trim()) {
        alert("Acesso restrito habilitado! Defina uma senha de login para o novo cliente.");
        return;
      }

      clientObj = onAddCliente(clientForm);
      targetClientId = clientObj.id;
      setClientForm({ nome: '', email: '', telefone: '', senha: '' });
    } else {
      // Se for Cliente Existente selecionado no dropdown
      if (!targetClientId) {
        alert("Por favor, selecione um cliente cadastrado ou escolha 'Sem Cliente (Autocadastro)'.");
        return;
      }

      clientObj = clientes.find((c) => c.id === targetClientId);
      const effectivePassword = clientObj?.senha || clientForm.senha;

      // Valida se senha está disponível no cadastro existente ou se foi inserida na hora
      if (acessoRestrito && !effectivePassword?.trim()) {
        alert("Acesso restrito habilitado! Informe uma senha de login para este cliente.");
        return;
      }

      // Se inseriu uma senha nova para o cliente existente, salva no banco de dados dele
      if (clientObj && clientForm.senha.trim() && clientObj.senha !== clientForm.senha) {
        clientObj = {
          ...clientObj,
          senha: clientForm.senha
        };
        onAddCliente(clientObj);
        setClientForm({ nome: '', email: '', telefone: '', senha: '' });
      }
    }

    if (editingEventId) {
      const updatedFields = {
        titulo: galleryForm.titulo,
        id_cliente: targetClientId,
        data: galleryForm.data,
        limite_fotos: selectionType === 'limited' ? (galleryForm.limite_fotos === '' ? 0 : parseInt(galleryForm.limite_fotos, 10)) : null,
        selecao_livre: selectionType === 'free',
        permitir_extras: selectionType === 'limited' ? permitirExtras : false,
        valor_foto_extra: selectionType === 'limited' && permitirExtras && valorFotoExtra ? parseFloat(valorFotoExtra) : null,
        marca_dagua_ativa: marcaDaguaAtiva,
        marca_dagua_texto: marcaDaguaTexto,
        marca_dagua_opacidade: parseInt(marcaDaguaOpacidade),
        marca_dagua_miniaturas: marcaDaguaMiniaturas,
        marca_dagua_expandida: marcaDaguaExpandida,
        marca_dagua_estilo: marcaDaguaEstilo,
        tipo_galeria: tipoGaleria,
        evento_anual: Boolean(eventoAnual),
        data_referencia_anual: eventoAnual && dataReferenciaAnual ? dataReferenciaAnual : '',
        permitir_download: permitirDownload,
        acesso_restrito: acessoRestrito,
        permitir_auto_cadastro: permitirAutoCadastro,
        travar_fotos_finalizadas: travarFotosFinalizadas,
        modo_turma: modoTurma,
        album_habilitado: albumHabilitado,
        limite_fotos_album: albumHabilitado && limiteFotosAlbum !== '' ? Math.max(0, parseInt(limiteFotosAlbum, 10) || 0) : null,
        valor_foto_extra_album: albumHabilitado && valorFotoExtraAlbum !== '' ? parseFloat(valorFotoExtraAlbum) : null,
        categorias_fotos: categoriasFotos
      };
      onUpdateEvento(editingEventId, updatedFields);
      setEditingEventId(null);
    } else {
      const newEvent = {
        titulo: galleryForm.titulo,
        id_cliente: targetClientId,
        data: galleryForm.data,
        limite_fotos: selectionType === 'limited' ? (galleryForm.limite_fotos === '' ? 0 : parseInt(galleryForm.limite_fotos, 10)) : null,
        selecao_livre: selectionType === 'free',
        permitir_extras: selectionType === 'limited' ? permitirExtras : false,
        valor_foto_extra: selectionType === 'limited' && permitirExtras && valorFotoExtra ? parseFloat(valorFotoExtra) : null,
        marca_dagua_ativa: marcaDaguaAtiva,
        marca_dagua_texto: marcaDaguaTexto,
        marca_dagua_opacidade: parseInt(marcaDaguaOpacidade),
        marca_dagua_miniaturas: marcaDaguaMiniaturas,
        marca_dagua_expandida: marcaDaguaExpandida,
        marca_dagua_estilo: marcaDaguaEstilo,
        tipo_galeria: tipoGaleria,
        evento_anual: Boolean(eventoAnual),
        data_referencia_anual: eventoAnual && dataReferenciaAnual ? dataReferenciaAnual : '',
        permitir_download: permitirDownload,
        pagamento_extras_confirmado: false,
        acesso_restrito: acessoRestrito,
        permitir_auto_cadastro: permitirAutoCadastro,
        travar_fotos_finalizadas: travarFotosFinalizadas,
        modo_turma: modoTurma,
        album_habilitado: albumHabilitado,
        limite_fotos_album: albumHabilitado && limiteFotosAlbum !== '' ? Math.max(0, parseInt(limiteFotosAlbum, 10) || 0) : null,
        valor_foto_extra_album: albumHabilitado && valorFotoExtraAlbum !== '' ? parseFloat(valorFotoExtraAlbum) : null,
        ...(modoTurma ? { fotos_gerais_turma: [] } : {}),
        clientes_permitidos: targetClientId ? [targetClientId] : [],
        categorias_fotos: categoriasFotos
      };
      onAddEvento(newEvent, clientObj);
    }
    
    setGalleryForm({ titulo: '', id_cliente: '', data: '', limite_fotos: 25 });
    setClientMode('none');
    setSelectionType('limited');
    setPermitirExtras(false);
    setValorFotoExtra('');
    setMarcaDaguaAtiva(true);
    setMarcaDaguaTexto('WILKSON FOTOGRAFIAS');
    setMarcaDaguaOpacidade(30);
    setMarcaDaguaMiniaturas(true);
    setMarcaDaguaExpandida(true);
    setMarcaDaguaEstilo('leve');
    setTipoGaleria(categoriasGaleria[0] || 'Ensaios');
    setEventoAnual(String(categoriasGaleria[0] || '').toLowerCase().trim() === 'infantil');
    setEventoAnualTouched(false);
    setDataReferenciaAnual('');
    setPermitirDownload(true);
    setAcessoRestrito(false);
    setPermitirAutoCadastro(true);
    setTravarFotosFinalizadas(true);
    setModoTurma(false);
    setAlbumHabilitado(false);
    setLimiteFotosAlbum('40');
    setValorFotoExtraAlbum('');
    setCategoriasFotos(['Geral']);
    setActiveSubTab('overview');
  };

  const handleStartEditEvento = (evento) => {
    setGalleryForm({
      titulo: evento.titulo || '',
      id_cliente: evento.id_cliente || '',
      data: evento.data || '',
      limite_fotos: evento.limite_fotos !== undefined && evento.limite_fotos !== null ? evento.limite_fotos : 25
    });

    setClientMode(evento.id_cliente ? 'existing' : 'none');
    setSelectionType(evento.selecao_livre ? 'free' : 'limited');
    setPermirExtrasState(evento);
  };

  const setPermirExtrasState = (evento) => {
    setPermitirExtras(!!evento.permitir_extras);
    setValorFotoExtra(evento.valor_foto_extra !== undefined && evento.valor_foto_extra !== null ? String(evento.valor_foto_extra) : '');
    setMarcaDaguaAtiva(evento.marca_dagua_ativa !== undefined ? !!evento.marca_dagua_ativa : true);
    setMarcaDaguaTexto(evento.marca_dagua_texto || 'WILKSON FOTOGRAFIAS');
    setMarcaDaguaOpacidade(evento.marca_dagua_opacidade !== undefined ? evento.marca_dagua_opacidade : 30);
    setMarcaDaguaMiniaturas(evento.marca_dagua_miniaturas !== undefined ? !!evento.marca_dagua_miniaturas : true);
    setMarcaDaguaExpandida(evento.marca_dagua_expandida !== undefined ? !!evento.marca_dagua_expandida : true);
    setMarcaDaguaEstilo(evento.marca_dagua_estilo || 'leve');
    setTipoGaleria(getGalleryCategoryLabel(evento.tipo_galeria));
    setEventoAnual(Boolean(evento.evento_anual));
    setEventoAnualTouched(true);
    setDataReferenciaAnual(evento.data_referencia_anual || '');
    setPermitirDownload(evento.permitir_download !== undefined ? !!evento.permitir_download : false);
    setAcessoRestrito(!!evento.acesso_restrito);
    setPermitirAutoCadastro(evento.permitir_auto_cadastro !== undefined ? !!evento.permitir_auto_cadastro : true);
    setTravarFotosFinalizadas(evento.travar_fotos_finalizadas !== undefined ? !!evento.travar_fotos_finalizadas : true);
    setModoTurma(!!evento.modo_turma);
    setAlbumHabilitado(!!evento.album_habilitado);
    setLimiteFotosAlbum(evento.limite_fotos_album !== undefined && evento.limite_fotos_album !== null ? String(evento.limite_fotos_album) : '40');
    setValorFotoExtraAlbum(evento.valor_foto_extra_album !== undefined && evento.valor_foto_extra_album !== null ? String(evento.valor_foto_extra_album) : '');
    setCategoriasFotos(evento.categorias_fotos || ['Geral']);

    setEditingEventId(evento.id);
    setActiveSubTab('new-gallery');
  };

  const getShareLink = (token, clientId = null) => {
    if (clientId) {
      return `${window.location.origin}/?gallery=${token}&c=${clientId}`;
    }
    return `${window.location.origin}/?gallery=${token}`;
  };

  const copyToClipboard = (token, clientId = null) => {
    const link = getShareLink(token, clientId);
    navigator.clipboard.writeText(link).then(() => {
      setCopySuccess(clientId ? `${token}_${clientId}` : token);
      setTimeout(() => setCopySuccess(null), 2500);
    });
  };

  // Share Modal States
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [sharingEvent, setSharingEvent] = useState(null);
  const [sharingClient, setSharingClient] = useState(null);
  const [shareForm, setShareForm] = useState({
    observacoes: '',
    emailSuporte: 'wilkson@gmail.com',
    nomeFotografo: 'Wilkson Albuquerque Carvalho',
    prazo: '',
    customMessage: ''
  });
  const [isCustomMessageEdited, setIsCustomMessageEdited] = useState(false);

  const formatEventDate = (dateStr) => {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const [year, month, day] = parts;
    
    const months = [
      'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
      'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'
    ];
    const monthName = months[parseInt(month, 10) - 1] || month;
    return `${parseInt(day, 10)} de ${monthName} de ${year}`;
  };

  const getCompiledMessage = (event, client, form, customTemplate = null) => {
    if (!event) return '';
    const link = getShareLink(event.token, client?.id);
    const dateFormatted = formatEventDate(form.prazo || event.data);
    const senhaText = event.acesso_restrito ? (client?.senha || 'Definida no autocadastro') : '(Acesso direto por link)';
    
    const isValidTpl = (t) => typeof t === 'string' && t.trim().length > 0;
    let template = isValidTpl(customTemplate)
      ? customTemplate
      : (isValidTpl(templateMensagem) ? templateMensagem : DEFAULT_SYSTEM_TEMPLATE);

    let obsText = form.observacoes?.trim() ? `${form.observacoes.trim()}\n\n` : '';

    template = template
      .replace(/{nome}/g, client?.nome || 'Cliente / Convidado')
      .replace(/{titulo}/g, event.titulo || '')
      .replace(/{prazo}/g, dateFormatted || '')
      .replace(/{link}/g, link || '')
      .replace(/{email}/g, client?.email || '(Definido no autocadastro)')
      .replace(/{senha}/g, senhaText || '')
      .replace(/{observacoes}/g, obsText);

    return template;
  };

  const getCompiledAutoRegisterMessage = (event, form = {}, customTemplate = null) => {
    if (!event) return '';
    const link = getShareLink(event.token);
    const dateFormatted = formatEventDate(form?.prazo || event.data);
    const isValidTpl = (t) => typeof t === 'string' && t.trim().length > 0;
    let template = isValidTpl(customTemplate)
      ? customTemplate
      : (isValidTpl(templateAutocadastro) ? templateAutocadastro : DEFAULT_AUTOREGISTER_TEMPLATE);

    let obsText = form?.observacoes?.trim() ? `${form.observacoes.trim()}\n\n` : '';

    template = template
      .replace(/{titulo}/g, event.titulo || '')
      .replace(/{link}/g, link || '')
      .replace(/{prazo}/g, dateFormatted || '')
      .replace(/{observacoes}/g, obsText);

    return template;
  };

  const handleOpenShareModal = (evento, targetClient = null) => {
    const selectedClient = targetClient || null;

    setSharingEvent(evento);
    setSharingClient(selectedClient);
    setIsCustomMessageEdited(false);
    setTempTemplate((typeof templateMensagem === 'string' && templateMensagem.trim()) ? templateMensagem : DEFAULT_SYSTEM_TEMPLATE);
    setTempAutoTemplate((typeof templateAutocadastro === 'string' && templateAutocadastro.trim()) ? templateAutocadastro : DEFAULT_AUTOREGISTER_TEMPLATE);
    
    const initialForm = {
      observacoes: '',
      emailSuporte: 'wilkson@gmail.com',
      nomeFotografo: 'Wilkson Albuquerque Carvalho',
      prazo: evento.data || '',
      customMessage: ''
    };
    
    initialForm.customMessage = selectedClient
      ? getCompiledMessage(evento, selectedClient, initialForm, templateMensagem || null)
      : getCompiledAutoRegisterMessage(evento, initialForm, templateAutocadastro || null);
    setShareForm(initialForm);
    setIsShareModalOpen(true);
  };

  const handleShareFormChange = (field, value) => {
    const newForm = { ...shareForm, [field]: value };
    
    if (!isCustomMessageEdited) {
      newForm.customMessage = sharingClient
        ? getCompiledMessage(sharingEvent, sharingClient, newForm, tempTemplate || null)
        : getCompiledAutoRegisterMessage(sharingEvent, newForm, tempAutoTemplate || null);
    }
    
    setShareForm(newForm);
  };

  const handleCustomMessageChange = (e) => {
    setIsCustomMessageEdited(true);
    setShareForm({ ...shareForm, customMessage: e.target.value });
  };

  const handleResetMessage = () => {
    setIsCustomMessageEdited(false);
    setShareForm({
      ...shareForm,
      customMessage: sharingClient
        ? getCompiledMessage(sharingEvent, sharingClient, shareForm, tempTemplate || null)
        : getCompiledAutoRegisterMessage(sharingEvent, shareForm, tempAutoTemplate || null)
    });
  };

  // Bloquear rolagem do fundo quando qualquer modal estiver aberto
  useEffect(() => {
    const isAnyModalOpen = isShareModalOpen || photosModalEventId || selectedPhotosModal || previewPhotoModal || showAddCategoryModal || showGalleryCategoryModal || !!reopenModalData || !!purgeStorageModalData || !!faceIndexModalData || !!followUpModalData;
    if (isAnyModalOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [isShareModalOpen, photosModalEventId, selectedPhotosModal, previewPhotoModal, showAddCategoryModal, showGalleryCategoryModal, reopenModalData, purgeStorageModalData, faceIndexModalData, followUpModalData]);

  return (
    <div className="w-full max-w-5xl mx-auto my-3 sm:my-5 p-3 sm:p-6 bg-white border border-stone-200 rounded-xl shadow-md shadow-stone-900/[0.04] text-stone-900 font-sans max-w-full">
      
      {/* Dashboard Sub Header com Seletor de Módulos */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between border-b border-stone-200 pb-5 mb-6 gap-4">
        <div>
          <h2 className="font-serif-editorial text-2xl font-medium tracking-wide text-stone-900">
            {activeModule === 'prova'
              ? '📷 Prova de Fotos'
              : activeModule === 'gestao'
              ? '💼 Gestão & Contratos'
              : '✍️ Conteúdo do Site & Blog'}
          </h2>
          <p className="text-xs text-stone-500 mt-1 uppercase tracking-wider font-semibold">
            {activeModule === 'prova'
              ? 'Gerencie seus clientes, crie galerias de fotos, provas de álbum 3D e acompanhe seleções'
              : activeModule === 'gestao'
              ? 'Contratos digitais, pagamentos, e-mails automáticos, mensagens padrão, HDs e histórico'
              : 'Gerencie o portfólio, publique casamentos reais, artigos de dicas e fornecedores'}
          </p>
        </div>

        {/* Seletor de Módulos (Tabs) */}
        <div className="flex bg-stone-100 p-0.5 rounded border border-stone-200/80 flex-wrap sm:flex-nowrap gap-0.5">
          <button
            onClick={() => {
              setActiveModule('prova');
              setActiveSubTab('overview');
            }}
            className={`px-3 py-1.5 rounded text-[9px] font-bold uppercase tracking-widest transition-all ${
              activeModule === 'prova'
                ? 'bg-stone-900 text-white shadow-xs'
                : 'text-stone-500 hover:text-stone-800'
            }`}
          >
            Prova de Fotos
          </button>
          <button
            onClick={() => {
              setActiveModule('gestao');
              setActiveSubTab('contratos');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-[9px] font-bold uppercase tracking-widest transition-all ${
              activeModule === 'gestao'
                ? 'bg-stone-900 text-white shadow-xs'
                : 'text-stone-500 hover:text-stone-800'
            }`}
          >
            <span>Gestão & Contratos</span>
            {unreadLogsCount > 0 && activeModule !== 'gestao' && (
              <span className="px-1.5 py-0.2 rounded-full bg-sky-600 text-white text-[8px] font-bold leading-tight">
                {unreadLogsCount > 99 ? '99+' : unreadLogsCount}
              </span>
            )}
          </button>
          <button
            onClick={() => {
              setActiveModule('site');
              setActiveSubTab('portfolio');
            }}
            className={`px-3 py-1.5 rounded text-[9px] font-bold uppercase tracking-widest transition-all ${
              activeModule === 'site'
                ? 'bg-stone-900 text-white shadow-xs'
                : 'text-stone-500 hover:text-stone-800'
            }`}
          >
            Conteúdo do Site
          </button>
        </div>
      </div>

      {/* Sub-tab Switchers baseados no Módulo Ativo */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 border-b border-stone-200 pb-4 mb-6">
        <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:flex-wrap sm:w-auto sm:gap-1.5">
          {activeModule === 'prova' ? (
            <>
              <button
                onClick={() => setActiveSubTab('overview')}
                className={`inline-flex items-center justify-center text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'overview'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-stone-100 hover:bg-stone-200/70 text-stone-600 hover:text-stone-900 border-stone-200/70'
                }`}
              >
                Galerias
              </button>
              <button
                onClick={() => setActiveSubTab('new-gallery')}
                className={`inline-flex items-center justify-center text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'new-gallery'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-stone-100 hover:bg-stone-200/70 text-stone-600 hover:text-stone-900 border-stone-200/70'
                }`}
              >
                + Nova Galeria
              </button>
              <button
                onClick={() => setActiveSubTab('clients')}
                className={`inline-flex items-center justify-center text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'clients'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-stone-100 hover:bg-stone-200/70 text-stone-600 hover:text-stone-900 border-stone-200/70'
                }`}
              >
                Clientes
              </button>
              <button
                onClick={() => {
                  setClientForm({ nome: '', email: '', telefone: '', senha: '' });
                  setEditingClientId(null);
                  setActiveSubTab('new-client');
                }}
                className={`inline-flex items-center justify-center text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'new-client'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-stone-100 hover:bg-stone-200/70 text-stone-600 hover:text-stone-900 border-stone-200/70'
                }`}
              >
                + Novo Cliente
              </button>
              <button
                onClick={() => setActiveSubTab('albuns')}
                className={`inline-flex items-center justify-center gap-1.5 text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'albuns'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-purple-50 hover:bg-purple-100 text-purple-900 border-purple-200/70'
                }`}
              >
                <span>📖</span> Álbuns 3D
              </button>
              <button
                onClick={() => setActiveSubTab('history')}
                className={`inline-flex items-center justify-center gap-1.5 text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'history'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200/70'
                }`}
              >
                <span>🕒</span> Histórico
                {unreadLogsCount > 0 && activeSubTab !== 'history' && (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-sky-600 text-white text-[9px] font-bold leading-tight">
                    {unreadLogsCount > 99 ? '99+' : unreadLogsCount}
                  </span>
                )}
              </button>
            </>
          ) : activeModule === 'gestao' ? (
            <>
              <button
                onClick={() => setActiveSubTab('contratos')}
                className={`inline-flex items-center justify-center gap-1.5 text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'contratos'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-sky-50 hover:bg-sky-100 text-sky-900 border-sky-200/70'
                }`}
              >
                <span>📄</span> Contratos
              </button>
              <button
                onClick={() => setActiveSubTab('pagamento')}
                className={`inline-flex items-center justify-center gap-1.5 text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'pagamento'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200/70'
                }`}
              >
                <span>💳</span> Pagamentos & Relatórios
              </button>
              <button
                onClick={() => setActiveSubTab('lembretes')}
                className={`inline-flex items-center justify-center gap-1.5 text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'lembretes'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-rose-50 hover:bg-rose-100 text-rose-900 border-rose-200/70'
                }`}
              >
                <span>✉️</span> E-mails & Promoções
                {countPendingAnnualOpportunities(eventos, 30) > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[9px] font-extrabold leading-tight">
                    {countPendingAnnualOpportunities(eventos, 30)}
                  </span>
                )}
              </button>
              <button
                onClick={() => {
                  setTempTemplate(templateMensagem || DEFAULT_SYSTEM_TEMPLATE);
                  setTempAutoTemplate(templateAutocadastro || DEFAULT_AUTOREGISTER_TEMPLATE);
                  setActiveSubTab('template');
                }}
                className={`inline-flex items-center justify-center gap-1 text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'template'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-stone-100 hover:bg-stone-200/70 text-stone-600 hover:text-stone-900 border-stone-200/70'
                }`}
              >
                <span>⚙️</span> Mensagem Padrão
              </button>
              <button
                onClick={() => setActiveSubTab('hds')}
                className={`inline-flex items-center justify-center gap-1.5 text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'hds'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-200/70'
                }`}
              >
                <span>🗄️</span> HDs & Arquivos
              </button>
              <button
                onClick={() => setActiveSubTab('history')}
                className={`inline-flex items-center justify-center gap-1.5 text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'history'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200/70'
                }`}
              >
                <span>🕒</span> Histórico
                {unreadLogsCount > 0 && activeSubTab !== 'history' && (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-sky-600 text-white text-[9px] font-bold leading-tight">
                    {unreadLogsCount > 99 ? '99+' : unreadLogsCount}
                  </span>
                )}
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => setActiveSubTab('site-content')}
                className={`inline-flex items-center justify-center text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'site-content'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-stone-100 hover:bg-stone-200/70 text-stone-600 hover:text-stone-900 border-stone-200/70'
                }`}
              >
                Conteúdo &amp; SEO
              </button>
              <button
                onClick={() => setActiveSubTab('portfolio')}
                className={`inline-flex items-center justify-center text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'portfolio'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-stone-100 hover:bg-stone-200/70 text-stone-600 hover:text-stone-900 border-stone-200/70'
                }`}
              >
                Portfólio Geral
              </button>
              <button
                onClick={() => setActiveSubTab('real-weddings')}
                className={`inline-flex items-center justify-center text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'real-weddings'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-stone-100 hover:bg-stone-200/70 text-stone-600 hover:text-stone-900 border-stone-200/70'
                }`}
              >
                Casamentos Reais
              </button>
              <button
                onClick={() => setActiveSubTab('blog')}
                className={`inline-flex items-center justify-center text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'blog'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-stone-100 hover:bg-stone-200/70 text-stone-600 hover:text-stone-900 border-stone-200/70'
                }`}
              >
                Dicas / Blog
              </button>
              <button
                onClick={() => setActiveSubTab('fornecedores')}
                className={`inline-flex items-center justify-center text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'fornecedores'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-stone-100 hover:bg-stone-200/70 text-stone-600 hover:text-stone-900 border-stone-200/70'
                }`}
              >
                Fornecedores
              </button>
              <button
                onClick={() => setActiveSubTab('contato')}
                className={`col-span-2 sm:col-span-1 inline-flex items-center justify-center text-center min-h-[38px] sm:min-h-0 px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider sm:tracking-widest transition-all rounded-lg sm:rounded border ${
                  activeSubTab === 'contato'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-stone-100 hover:bg-stone-200/70 text-stone-600 hover:text-stone-900 border-stone-200/70'
                }`}
              >
                Fale Conosco
              </button>
            </>
          )}
        </div>

        {onLogout && (
          <button
            onClick={onLogout}
            className="w-full sm:w-auto inline-flex items-center justify-center min-h-[36px] sm:min-h-0 px-3.5 py-1.5 text-[9px] font-bold uppercase tracking-widest transition-all rounded-lg sm:rounded bg-red-50 hover:bg-red-100/80 text-red-700 border border-red-200 flex-shrink-0"
          >
            Sair do Painel
          </button>
        )}
      </div>
      {/* Sub-tab 1: Overview (Galerias) */}
      {activeSubTab === 'overview' && (() => {
        const getEventStorageBytesTop = (evt) => (evt.fotos || []).reduce((acc, p) => {
          if (p && (p.storagePath || p.url_storage || p.url)) {
            return acc + (Number(p?.size) || 150 * 1024);
          }
          return acc;
        }, 0);
        const isGalleryReadyToPurgeTop = (evt) => {
          const st = getEventStatus(evt);
          return (st === 'finalizada' || st === 'expirada') && getEventStorageBytesTop(evt) > 0;
        };
        const totalStorageBytesAllTop = eventos.reduce((acc, evt) => acc + getEventStorageBytesTop(evt), 0);
        const totalStorageMBTop = totalStorageBytesAllTop / (1024 * 1024);
        const totalStorageDisplayTop = totalStorageMBTop >= 1024
          ? `${(totalStorageMBTop / 1024).toFixed(2)} GB`
          : `${totalStorageMBTop.toFixed(1)} MB`;
        const storageFreeQuotaPctTop = Math.min(100, (totalStorageMBTop / 5120) * 100);
        const readyToPurgeCountTop = eventos.filter(isGalleryReadyToPurgeTop).length;

        const formatBytesCompact = (bytes) => {
          if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
          if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
          return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
        };

        const firebaseQuotaBytes = 5 * 1024 * 1024 * 1024;
        const r2QuotaBytes = r2Usage.quotaBytes || 10 * 1024 * 1024 * 1024;
        const combinedQuotaBytes = firebaseQuotaBytes + r2QuotaBytes;
        const combinedUsedBytes = totalStorageBytes + (r2Usage.totalBytes || 0);
        const combinedPct = Math.min(100, (combinedUsedBytes / combinedQuotaBytes) * 100);

        return (
        <div className="animate-scale-in">
          {/* Painel Unificado: Cota Combinada (15 GB) + Roteamento + Firebase + Tráfego + Storage Est. + Cloudflare R2 */}
          <div className="bg-white border border-stone-200/80 rounded-xl p-2.5 sm:p-3.5 shadow-2xs mb-4 space-y-3">
            {/* Resumo da Cota Combinada e Roteamento entre Bancos */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-stone-100">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-wider text-stone-700">
                  Cota Combinada: {formatBytesCompact(combinedUsedBytes)} / 15.00 GB ({combinedPct.toFixed(1)}%)
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider border ${
                    r2RoutingActive === true
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : r2RoutingActive === false
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-stone-100 text-stone-600 border-stone-200'
                  }`}
                >
                  {r2RoutingActive === true
                    ? 'Roteamento: Novos uploads → Cloudflare R2 (10 GB)'
                    : r2RoutingActive === false
                      ? 'Roteamento: Firebase Storage (5 GB)'
                      : 'Verificando roteamento...'}
                </span>
              </div>
              <span className="text-[9px] text-stone-400">
                Galerias antigas preservadas no Firebase • Nenhuma galeria é apagada automaticamente
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:gap-y-0 sm:divide-x divide-stone-100">
              {/* 1. Armazenamento */}
              <div className="pr-2 sm:pr-3 space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[8px] sm:text-[9px] font-bold uppercase tracking-wider text-stone-500 truncate">
                    Armazen.
                  </span>
                  <span className="text-[8px] sm:text-[9px] font-mono font-bold text-stone-700">
                    {storagePercentage}%
                  </span>
                </div>
                <p className="text-xs sm:text-sm font-serif-editorial font-semibold text-stone-900 leading-tight truncate">
                  {formatBytesCompact(totalStorageBytes)}
                </p>
                <div className="w-full bg-stone-100 rounded-full h-1.5 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-700 ${
                      parseFloat(storagePercentage) > 80 ? 'bg-red-500' : parseFloat(storagePercentage) > 50 ? 'bg-amber-500' : 'bg-stone-900'
                    }`}
                    style={{ width: `${Math.max(1.5, parseFloat(storagePercentage) || 0)}%` }}
                  />
                </div>
                <span className="block text-[7.5px] sm:text-[8px] text-stone-400 truncate">
                  de 5 GB total
                </span>
              </div>

              {/* 2. Tráfego */}
              <div className="px-2 sm:px-3 space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[8px] sm:text-[9px] font-bold uppercase tracking-wider text-stone-500 truncate">
                    Tráfego
                  </span>
                  <span className="text-[8px] sm:text-[9px] font-mono font-bold text-stone-700">
                    {bandwidthPercentage}%
                  </span>
                </div>
                <p className="text-xs sm:text-sm font-serif-editorial font-semibold text-stone-900 leading-tight truncate">
                  {formatBytesCompact(totalBandwidthBytes)}
                </p>
                <div className="w-full bg-stone-100 rounded-full h-1.5 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-700 ${
                      parseFloat(bandwidthPercentage) > 80 ? 'bg-red-500' : parseFloat(bandwidthPercentage) > 50 ? 'bg-amber-500' : 'bg-stone-900'
                    }`}
                    style={{ width: `${Math.max(1.5, parseFloat(bandwidthPercentage) || 0)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-1 text-[7.5px] sm:text-[8px] text-stone-400">
                  <span className="truncate">{totalDailyViews} hoje</span>
                  <a
                    href="https://console.firebase.google.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold text-stone-500 hover:text-stone-900 underline flex-shrink-0"
                    title="Abrir Firebase Console para medição oficial"
                  >
                    Oficial↗
                  </a>
                </div>
              </div>

              {/* 3. Uso Estimado do Storage (Galerias) */}
              <div className="pr-2 sm:px-3 space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[8px] sm:text-[9px] font-bold uppercase tracking-wider text-stone-500 truncate">
                    Storage Est.
                  </span>
                  <span className="text-[8px] sm:text-[9px] font-mono font-bold text-stone-700">
                    {storageFreeQuotaPctTop.toFixed(1)}%
                  </span>
                </div>
                <p className="text-xs sm:text-sm font-serif-editorial font-semibold text-stone-900 leading-tight truncate">
                  {totalStorageDisplayTop}
                </p>
                <div className="w-full bg-stone-100 rounded-full h-1.5 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-700 ${
                      storageFreeQuotaPctTop >= 85
                        ? 'bg-red-500'
                        : storageFreeQuotaPctTop >= 65
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.max(1.5, storageFreeQuotaPctTop)}%` }}
                  />
                </div>
                <span className="block text-[7.5px] sm:text-[8px] text-stone-400 truncate">
                  de 5 GB galerias
                </span>
              </div>

              {/* 4. Cloudflare R2 (10 GB grátis) */}
              <div className="pl-2 sm:pl-3 space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[8px] sm:text-[9px] font-bold uppercase tracking-wider text-stone-500 truncate">
                    Cloudflare R2
                  </span>
                  <span className="text-[8px] sm:text-[9px] font-mono font-bold text-stone-700">
                    {r2Usage.loading ? '...' : `${r2Percentage}%`}
                  </span>
                </div>
                <p className="text-xs sm:text-sm font-serif-editorial font-semibold text-stone-900 leading-tight truncate">
                  {r2Usage.loading ? 'Medindo...' : formatBytesCompact(r2Usage.totalBytes)}
                </p>
                <div className="w-full bg-stone-100 rounded-full h-1.5 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-700 ${
                      parseFloat(r2Percentage) >= 85
                        ? 'bg-red-500'
                        : parseFloat(r2Percentage) >= 65
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.max(1.5, parseFloat(r2Percentage) || 0)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-1 text-[7.5px] sm:text-[8px] text-stone-400">
                  <span className="truncate" title={r2Usage.error || `${r2Usage.objectCount} arquivos no bucket`}>
                    {r2Usage.error ? 'Indisponível' : `de 10 GB (${r2Usage.objectCount} arqs)`}
                  </span>
                  <button
                    type="button"
                    onClick={refreshR2Usage}
                    disabled={r2Usage.loading}
                    className="font-bold text-stone-500 hover:text-stone-900 underline flex-shrink-0"
                    title="Atualizar consumo real do bucket R2"
                  >
                    ↻
                  </button>
                </div>
              </div>
            </div>
          </div>

          {eventos.length === 0 ? (
            <div className="text-center py-16 border border-dashed border-stone-300 rounded-xl bg-stone-50/60 text-stone-500 font-serif-editorial">
              <p className="text-lg">Nenhuma galeria cadastrada.</p>
              <button
                type="button"
                onClick={() => setActiveSubTab('new-gallery')}
                className="mt-4 px-5 py-2.5 bg-stone-900 text-white font-sans text-xs font-bold uppercase tracking-widest rounded-xl hover:bg-stone-800 shadow-xs transition-colors"
              >
                + Criar Primeira Galeria
              </button>
            </div>
          ) : (() => {
            const getEventCreationTime = (evt) => {
              if (!evt) return 0;
              if (evt.createdAt) {
                if (typeof evt.createdAt?.toMillis === 'function') return evt.createdAt.toMillis();
                if (evt.createdAt?.seconds) return evt.createdAt.seconds * 1000;
                const t = Date.parse(evt.createdAt);
                if (!isNaN(t)) return t;
              }
              if (evt.criado_em) {
                if (typeof evt.criado_em?.toMillis === 'function') return evt.criado_em.toMillis();
                if (evt.criado_em?.seconds) return evt.criado_em.seconds * 1000;
                const t = Date.parse(evt.criado_em);
                if (!isNaN(t)) return t;
              }
              if (evt.data_criacao) {
                if (typeof evt.data_criacao?.toMillis === 'function') return evt.data_criacao.toMillis();
                if (evt.data_criacao?.seconds) return evt.data_criacao.seconds * 1000;
                const t = Date.parse(evt.data_criacao);
                if (!isNaN(t)) return t;
              }
              if (typeof evt.id === 'string') {
                const match = evt.id.match(/\d{10,13}/);
                if (match) {
                  const num = parseInt(match[0], 10);
                  if (!isNaN(num)) return num;
                }
                if (evt.id.startsWith('evt_')) {
                  const num = parseInt(evt.id.replace('evt_', ''), 10);
                  if (!isNaN(num)) return num;
                }
              }
              return 0;
            };

            const parseTimestampMs = (val) => {
              if (!val) return 0;
              if (typeof val === 'number') return val;
              if (typeof val?.toMillis === 'function') return val.toMillis();
              if (val?.seconds) return val.seconds * 1000;
              const t = Date.parse(val);
              return !isNaN(t) ? t : 0;
            };

            const latestActivityByEventId = {};
            (activityLogs || []).forEach((log) => {
              const eid = log?.eventId || log?.eventoId;
              if (!eid) return;
              const ts = parseTimestampMs(log.timestamp || log.createdAt || log.data);
              if (ts > (latestActivityByEventId[eid] || 0)) {
                latestActivityByEventId[eid] = ts;
              }
            });

            const getEventLastModifiedTime = (evt) => {
              let latest = Math.max(
                parseTimestampMs(evt.updatedAt),
                parseTimestampMs(evt.ultima_modificacao),
                parseTimestampMs(evt.updated_at),
                parseTimestampMs(evt.ultimo_upload_em),
                parseTimestampMs(evt.data_ultima_modificacao),
                latestActivityByEventId[evt.id] || 0,
                getEventCreationTime(evt)
              );

              if (evt.selecoes_clientes && typeof evt.selecoes_clientes === 'object') {
                Object.values(evt.selecoes_clientes).forEach((sel) => {
                  if (!sel) return;
                  const selTs = Math.max(
                    parseTimestampMs(sel.updatedAt),
                    parseTimestampMs(sel.data_atualizacao),
                    parseTimestampMs(sel.data_finalizacao),
                    parseTimestampMs(sel.ultimo_acesso)
                  );
                  if (selTs > latest) latest = selTs;
                });
              }

              return latest;
            };

            const getEventStorageBytes = (evt) => {
              const photos = evt.fotos || [];
              if (evt.fotos_em_lotes && photos.length === 0 && !evt.storage_limpo && (evt.fotos_count || 0) > 0) {
                return Number(evt.fotos_count) * 150 * 1024;
              }
              return photos.reduce((acc, p) => {
                if (p && (p.storagePath || p.url_storage || p.url)) {
                  return acc + (Number(p?.size) || 150 * 1024);
                }
                return acc;
              }, 0);
            };

            const isGalleryReadyToPurge = (evt) => {
              const st = getEventStatus(evt);
              return (st === 'finalizada' || st === 'expirada') && getEventStorageBytes(evt) > 0;
            };

            const totalStorageBytesAll = eventos.reduce((acc, evt) => acc + getEventStorageBytes(evt), 0);
            const totalStorageMB = totalStorageBytesAll / (1024 * 1024);
            const totalStorageDisplay = totalStorageMB >= 1024
              ? `${(totalStorageMB / 1024).toFixed(2)} GB`
              : `${totalStorageMB.toFixed(1)} MB`;
            const storageFreeQuotaPct = Math.min(100, (totalStorageMB / 5120) * 100);
            const readyToPurgeCount = eventos.filter(isGalleryReadyToPurge).length;

            const filteredEventos = eventos
              .filter((evento) => {
                const computedStatus = getEventStatus(evento);
                let statusMatch = true;
                if (statusFilter === 'aberta') statusMatch = (computedStatus === 'ativa');
                else if (statusFilter === 'concluida') statusMatch = (computedStatus === 'finalizada');
                else if (statusFilter === 'expirada') statusMatch = (computedStatus === 'expirada');
                else if (statusFilter === 'prontas_liberar') statusMatch = isGalleryReadyToPurge(evento);

                const categoryMatch = matchesGalleryCategory(evento, categoryFilter);

                let searchMatch = true;
                const q = (gallerySearchQuery || '').trim().toLowerCase();
                if (q) {
                  const titleMatch = (evento.titulo || '').toLowerCase().includes(q);
                  const tokenMatch = (evento.token || '').toLowerCase().includes(q);
                  const idMatch = (evento.id || '').toLowerCase().includes(q);
                  // Verifica se algum cliente vinculado corresponde à busca
                  const clientIds = new Set([
                    ...(evento.clientes_permitidos || []),
                    ...(evento.id_cliente ? [evento.id_cliente] : [])
                  ]);
                  const clientMatch = Array.from(clientIds).some((cid) => {
                    const c = (clientes || []).find((cli) => cli.id === cid);
                    return c && (
                      (c.nome || '').toLowerCase().includes(q) ||
                      (c.email || '').toLowerCase().includes(q)
                    );
                  });
                  searchMatch = titleMatch || tokenMatch || idMatch || clientMatch;
                }

                return statusMatch && categoryMatch && searchMatch;
              })
              .sort((a, b) => {
                if (gallerySortBy === 'ultima_modificada') {
                  const modA = getEventLastModifiedTime(a);
                  const modB = getEventLastModifiedTime(b);
                  if (modA !== modB) return modB - modA;
                  return (b.id || '').localeCompare(a.id || '');
                }

                if (gallerySortBy === 'maior_storage') {
                  return getEventStorageBytes(b) - getEventStorageBytes(a);
                }

                if (gallerySortBy === 'data_criacao') {
                  const timeA = getEventCreationTime(a);
                  const timeB = getEventCreationTime(b);
                  if (timeA !== timeB) return timeB - timeA;
                  return (b.id || '').localeCompare(a.id || '');
                }

                if (gallerySortBy === 'data_criacao_antiga') {
                  const timeA = getEventCreationTime(a);
                  const timeB = getEventCreationTime(b);
                  if (timeA !== timeB) return timeA - timeB;
                  return (a.id || '').localeCompare(b.id || '');
                }

                if (gallerySortBy === 'data_antiga') {
                  const dateA = a.data ? String(a.data).trim() : '';
                  const dateB = b.data ? String(b.data).trim() : '';
                  if (dateA && dateB && dateA !== dateB) {
                    return dateA.localeCompare(dateB);
                  }
                  return getEventCreationTime(a) - getEventCreationTime(b);
                }

                // Padrão alternativo: 'data_evento' (data de expiração / evento)
                const dateA = a.data ? String(a.data).trim() : '';
                const dateB = b.data ? String(b.data).trim() : '';
                if (dateA && dateB && dateA !== dateB) {
                  return dateB.localeCompare(dateA);
                }
                if (dateA && !dateB) return -1;
                if (!dateA && dateB) return 1;
                return getEventCreationTime(b) - getEventCreationTime(a);
              });

            const eventosNaCategoria = categoryFilter === 'all'
              ? eventos
              : eventos.filter(e => matchesGalleryCategory(e, categoryFilter));

            const totalGalleryPages = Math.max(1, Math.ceil(filteredEventos.length / GALLERIES_PER_PAGE));
            const safeGalleryPage = Math.min(galleryCurrentPage, totalGalleryPages);
            const pageStartIndex = (safeGalleryPage - 1) * GALLERIES_PER_PAGE;
            const paginatedEventos = filteredEventos.slice(pageStartIndex, pageStartIndex + GALLERIES_PER_PAGE);

            const getVisiblePageNumbers = () => {
              if (totalGalleryPages <= 7) {
                return Array.from({ length: totalGalleryPages }, (_, i) => i + 1);
              }
              const pages = [1];
              const start = Math.max(2, safeGalleryPage - 1);
              const end = Math.min(totalGalleryPages - 1, safeGalleryPage + 1);
              if (start > 2) pages.push('ellipsis-start');
              for (let p = start; p <= end; p++) pages.push(p);
              if (end < totalGalleryPages - 1) pages.push('ellipsis-end');
              pages.push(totalGalleryPages);
              return pages;
            };

            const handleGoToGalleryPage = (page) => {
              const clamped = Math.max(1, Math.min(totalGalleryPages, page));
              setGalleryCurrentPage(clamped);
              if (typeof window !== 'undefined') {
                const listEl = document.getElementById('admin-galleries-list-top');
                if (listEl) {
                  listEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
              }
            };

            return (
              <div className="space-y-4">
                {/* Barra de Busca de Galerias por Nome */}
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 text-sm select-none">
                    🔍
                  </span>
                  <input
                    type="text"
                    placeholder={`Buscar galeria por nome, título ou cliente... (${eventos.length} galerias cadastradas)`}
                    value={gallerySearchQuery}
                    onChange={(e) => setGallerySearchQuery(e.target.value)}
                    className="w-full pl-10 pr-9 py-2.5 border border-stone-200/90 rounded-xl text-xs sm:text-sm focus:outline-none focus:border-stone-900 bg-white placeholder:text-stone-400 transition-all shadow-2xs"
                  />
                  {gallerySearchQuery && (
                    <button
                      type="button"
                      onClick={() => setGallerySearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 text-xs font-bold leading-none p-1 rounded-full hover:bg-stone-100 transition-colors"
                      title="Limpar busca"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {gallerySearchQuery.trim() && (
                  <div className="text-[10px] text-stone-500 font-medium px-1 flex items-center justify-between -mt-1">
                    <span>
                      Exibindo <strong>{filteredEventos.length}</strong> de <strong>{eventos.length}</strong> galerias para "<strong>{gallerySearchQuery}</strong>"
                    </span>
                    <button
                      type="button"
                      onClick={() => setGallerySearchQuery('')}
                      className="text-stone-400 hover:text-stone-700 underline uppercase text-[9px] font-bold"
                    >
                      Limpar busca
                    </button>
                  </div>
                )}

                {/* Filtros de Categoria Dinâmica (Expansível — inicia fechado) */}
                <div className="bg-stone-50/70 border border-stone-200/80 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setIsCategoriesOpen((prev) => !prev)}
                    aria-expanded={isCategoriesOpen}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-stone-100/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <svg className="w-3.5 h-3.5 text-stone-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
                      </svg>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-stone-600">
                        Categorias
                      </span>
                      <span
                        className={`text-[9px] font-bold uppercase px-2 py-0.5 rounded-full truncate ${
                          categoryFilter === 'all'
                            ? 'bg-stone-200/80 text-stone-700'
                            : 'bg-stone-900 text-white'
                        }`}
                      >
                        {categoryFilter === 'all' ? `Todas (${eventos.length})` : categoryFilter}
                      </span>
                    </div>
                    <svg
                      className={`w-4 h-4 text-stone-500 flex-shrink-0 transition-transform duration-200 ${isCategoriesOpen ? 'rotate-180' : ''}`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  {isCategoriesOpen && (
                    <div className="px-3 pb-3 pt-2 border-t border-stone-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex bg-stone-100 p-1 rounded-lg border border-stone-200/60 text-[9px] font-bold flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => setCategoryFilter('all')}
                          className={`px-3 py-1.5 sm:py-1 rounded transition-all uppercase ${
                            categoryFilter === 'all'
                              ? 'bg-stone-900 text-white shadow-sm'
                              : 'text-stone-600 hover:text-stone-900'
                          }`}
                        >
                          Todas ({eventos.length})
                        </button>
                        {categoriasGaleria.map((cat) => {
                          const count = eventos.filter((e) => matchesGalleryCategory(e, cat)).length;
                          const isActive = categoryFilter.toLowerCase() === cat.toLowerCase();
                          return (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => setCategoryFilter(isActive ? 'all' : cat)}
                              className={`px-2.5 py-1.5 sm:py-1 rounded transition-all uppercase flex items-center gap-1.5 ${
                                isActive
                                  ? 'bg-stone-900 text-white shadow-sm'
                                  : 'text-stone-600 hover:text-stone-900'
                              }`}
                            >
                              <span>{cat}</span>
                              <span className={`text-[8px] px-1 py-0.2 rounded font-mono ${isActive ? 'bg-stone-800 text-stone-200' : 'bg-stone-200/80 text-stone-600'}`}>
                                {count}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowGalleryCategoryModal(true)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-[9px] font-bold uppercase tracking-wider text-stone-700 bg-white border border-stone-250 rounded-lg hover:bg-stone-50 hover:border-stone-400 transition-colors shadow-2xs w-full sm:w-auto flex-shrink-0 cursor-pointer"
                        title="Adicionar, editar ou apagar categorias de galerias"
                      >
                        <svg className="w-3.5 h-3.5 text-stone-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        </svg>
                        Gerenciar Categorias
                      </button>
                    </div>
                  )}
                </div>

                {/* Filtros de Status & Controles de Expansão */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-stone-50/50 border border-stone-200/80 rounded-xl">
                  <div className="flex items-center gap-3">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Filtrar por Status:</span>
                    {filteredEventos.length > 0 && (
                      <div className="hidden sm:flex items-center gap-2 border-l border-stone-200/80 pl-3">
                        <button
                          type="button"
                          onClick={() => expandAllEvents(paginatedEventos)}
                          className="text-[9px] font-bold text-stone-500 hover:text-stone-900 uppercase tracking-wider hover:underline"
                        >
                          Expandir Todas
                        </button>
                        <span className="text-stone-300">&bull;</span>
                        <button
                          type="button"
                          onClick={collapseAllEvents}
                          className="text-[9px] font-bold text-stone-500 hover:text-stone-900 uppercase tracking-wider hover:underline"
                        >
                          Recolher Todas
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-2 w-full sm:w-auto sm:justify-end">
                    {/* Seletor de Ordenação */}
                    <div className="flex items-center justify-between sm:justify-start gap-2 bg-white px-3 sm:px-2.5 py-2 sm:py-1 rounded-lg sm:rounded border border-stone-200/90 shadow-2xs w-full sm:w-auto">
                      <span className="text-[9px] font-bold uppercase tracking-widest text-stone-500 flex-shrink-0">Ordem:</span>
                      <select
                        value={gallerySortBy}
                        onChange={(e) => setGallerySortBy(e.target.value)}
                        className="flex-1 sm:flex-initial min-w-0 bg-transparent text-[10px] sm:text-[9px] font-bold uppercase tracking-wider text-stone-800 focus:outline-none cursor-pointer"
                        title="Critério de ordenação das galerias"
                      >
                        <option value="data_criacao">🕒 Mais Recentes (Criação)</option>
                        <option value="ultima_modificada">✏️ Última Modificada</option>
                        <option value="data_criacao_antiga">🕒 Mais Antigas (Criação)</option>
                        <option value="data_evento">📅 Mais Recente (Expiração / Data)</option>
                        <option value="data_antiga">📅 Mais Antiga (Expiração / Data)</option>
                        <option value="maior_storage">💾 Maior uso de Storage</option>
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 w-full sm:w-auto sm:flex sm:bg-stone-100 sm:p-0.5 sm:rounded sm:border sm:border-stone-200/60 text-[9px] font-bold">
                      <button
                        type="button"
                        onClick={() => setStatusFilter('all')}
                        className={`inline-flex items-center justify-center text-center min-h-[36px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-lg sm:rounded transition-all uppercase border sm:border-0 ${
                          statusFilter === 'all'
                            ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                            : 'bg-white sm:bg-transparent text-stone-600 hover:text-stone-900 border-stone-200/80'
                        }`}
                      >
                        Todas ({eventosNaCategoria.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('aberta')}
                        className={`inline-flex items-center justify-center text-center min-h-[36px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-lg sm:rounded transition-all uppercase border sm:border-0 ${
                          statusFilter === 'aberta'
                            ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                            : 'bg-white sm:bg-transparent text-stone-600 hover:text-stone-900 border-stone-200/80'
                        }`}
                      >
                        Abertas ({eventosNaCategoria.filter(e => getEventStatus(e) === 'ativa').length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('expirada')}
                        className={`inline-flex items-center justify-center text-center min-h-[36px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-lg sm:rounded transition-all uppercase border sm:border-0 ${
                          statusFilter === 'expirada'
                            ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                            : 'bg-white sm:bg-transparent text-stone-600 hover:text-stone-900 border-stone-200/80'
                        }`}
                      >
                        Expiradas ({eventosNaCategoria.filter(e => getEventStatus(e) === 'expirada').length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('concluida')}
                        className={`inline-flex items-center justify-center text-center min-h-[36px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-lg sm:rounded transition-all uppercase border sm:border-0 ${
                          statusFilter === 'concluida'
                            ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                            : 'bg-white sm:bg-transparent text-stone-600 hover:text-stone-900 border-stone-200/80'
                        }`}
                      >
                        Concluídas ({eventosNaCategoria.filter(e => getEventStatus(e) === 'finalizada').length})
                      </button>
                    </div>
                  </div>
                </div>

                {isAdminDataLoading && eventos.length === 0 ? (
                  <div className="space-y-2.5">
                    {[0, 1, 2, 3].map((n) => (
                      <div key={n} className="border border-stone-200 rounded-xl bg-white p-4 flex items-center justify-between gap-4 animate-pulse">
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-stone-200/80 flex-shrink-0" />
                          <div className="space-y-2 flex-1 max-w-xs">
                            <div className="h-4 bg-stone-200/80 rounded w-3/4" />
                            <div className="h-3 bg-stone-100 rounded w-1/3" />
                          </div>
                        </div>
                        <div className="hidden md:flex items-center gap-2">
                          <div className="h-7 w-24 bg-stone-100 rounded" />
                          <div className="h-7 w-24 bg-stone-100 rounded" />
                          <div className="h-7 w-20 bg-stone-200/70 rounded" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredEventos.length === 0 ? (
                  <div className="text-center py-12 border border-dashed border-stone-200 rounded-xl bg-stone-50/20 text-stone-400 font-serif-editorial">
                    <p className="text-sm">
                      {gallerySearchQuery.trim()
                        ? `Nenhuma galeria encontrada para "${gallerySearchQuery}".`
                        : 'Nenhuma galeria encontrada para este filtro.'}
                    </p>
                    {gallerySearchQuery.trim() && (
                      <button
                        type="button"
                        onClick={() => setGallerySearchQuery('')}
                        className="mt-2 text-xs text-stone-900 font-sans font-bold uppercase underline cursor-pointer"
                      >
                        Limpar busca
                      </button>
                    )}
                  </div>
                ) : (
                  <div id="admin-galleries-list-top" className="space-y-2.5">
                    {paginatedEventos.map((evento, eventIndex) => {
                      const isStripedRow = eventIndex % 2 === 1;
                      const computedStatus = getEventStatus(evento);
                      const isExpanded = expandedEventIds.has(evento.id);
                      
                      const getClientsForEvent = (evt) => {
                        const list = [];
                        const clientIds = new Set(evt.clientes_permitidos || []);
                        if (evt.id_cliente) clientIds.add(evt.id_cliente);
                        (selecoes || []).forEach(s => {
                          if (s.id_evento === evt.id) {
                            clientIds.add(s.id_cliente);
                          }
                        });
                        clientIds.forEach(id => {
                          const c = clientes.find(client => client.id === id);
                          if (c) list.push(c);
                        });
                        return list;
                      };
                      const associatedClients = getClientsForEvent(evento);
                      const photosCount = (evento.fotos || []).length;
                      const effectivePhotosCount = Math.max(
                        photosCount,
                        Number(evento.total_fotos || evento.fotos_count || 0)
                      );

                      // Calcular total de fotos selecionadas em todos os clientes desta galeria
                      const allSelectedPhotos = getSelectedPhotosForEvent(evento);
                      const totalSelectedCount = allSelectedPhotos.length;

                      const selectedCount = (evento.fotos || []).filter((p) => p.selecionada).length;
                      const hasExtras = !evento.selecao_livre && evento.limite_fotos !== null && selectedCount > evento.limite_fotos;
                      const activeStoragePhotos = (evento.fotos || []).filter((p) => p && (p.storagePath || p.url_storage || p.url));
                      const activeStorageBytes = activeStoragePhotos.reduce((acc, p) => acc + (Number(p?.size) || 150 * 1024), 0);
                      const isStoragePurged = !!evento.storage_limpo && activeStoragePhotos.length === 0;
                      const needsInitialSetup =
                        !isStoragePurged &&
                        (effectivePhotosCount === 0 || (associatedClients.length === 0 && !evento.modo_turma));

                      return (
                        <div
                          key={evento.id}
                          className={`border rounded-xl transition-all duration-200 overflow-hidden shadow-2xs ${
                            isStripedRow ? 'bg-stone-50' : 'bg-white'
                          } ${
                            isExpanded
                              ? 'border-stone-400/80 shadow-xs ring-1 ring-stone-900/5'
                              : isStripedRow
                                ? 'border-stone-200/90 hover:border-stone-300'
                                : 'border-stone-200 hover:border-stone-300'
                          }`}
                        >
                          {/* Linha Compacta do Cabeçalho da Galeria */}
                          <div
                            onClick={() => toggleExpandEvent(evento.id)}
                            className={`p-3.5 sm:p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 cursor-pointer select-none transition-colors ${
                              isStripedRow ? 'hover:bg-stone-100/75' : 'hover:bg-stone-50/80'
                            }`}
                          >
                            {/* Lado Esquerdo: Ícone de expansão, Título, Tags e Metadados */}
                            <div className="flex items-start sm:items-center gap-3 min-w-0">
                              <div
                                className={`w-7 h-7 rounded-lg flex items-center justify-center transition-all duration-200 flex-shrink-0 mt-0.5 sm:mt-0 ${
                                  isExpanded
                                    ? 'bg-stone-900 text-white rotate-180 shadow-xs'
                                    : isStripedRow
                                      ? 'bg-white text-stone-500 border border-stone-200/80 hover:bg-stone-50'
                                      : 'bg-stone-100 text-stone-500 hover:bg-stone-200'
                                }`}
                                title={isExpanded ? 'Recolher detalhes' : 'Clique para ver detalhes'}
                              >
                                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
                                </svg>
                              </div>

                              <div className="min-w-0">
                                <div className="flex items-center flex-wrap gap-2">
                                  <h4 className="font-serif-editorial text-base text-stone-900 font-normal leading-snug">
                                    {evento.titulo}
                                  </h4>

                                  <span className={`text-[8px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                    computedStatus === 'finalizada'
                                      ? 'bg-emerald-50 border-emerald-250 text-emerald-700 font-bold'
                                      : computedStatus === 'expirada'
                                      ? 'bg-rose-50 border-rose-200 text-rose-700'
                                      : 'bg-amber-50 border-amber-250 text-amber-700'
                                  }`}>
                                    {computedStatus === 'finalizada' ? 'Finalizada' : computedStatus === 'expirada' ? 'Expirada' : 'Em Aberto'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Lado Direito: Contadores Rápidos e Botões de Ação */}
                            <div
                              className="grid grid-cols-6 gap-1.5 w-full md:w-auto md:flex md:items-center md:flex-wrap lg:flex-nowrap md:justify-end pt-2.5 md:pt-0 border-t md:border-t-0 border-stone-200/70"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {/* Botão Gerenciar Turma (Modo Formatura) */}
                              {evento.modo_turma && (
                                <button
                                  type="button"
                                  onClick={() => setTurmaModalEventId(evento.id)}
                                  className="col-span-6 md:col-span-1 inline-flex items-center justify-center gap-1 text-center min-h-[36px] md:min-h-0 px-2.5 py-1.5 bg-indigo-700 hover:bg-indigo-800 text-white rounded-lg md:rounded text-[9.5px] font-bold uppercase tracking-wider transition-colors shadow-xs cursor-pointer"
                                  title="Gerenciar alunos, fotos de referência, importar galerias existentes e distribuir fotos por reconhecimento facial"
                                >
                                  <span>🎓 Gerenciar Turma</span>
                                </button>
                              )}

                              {/* Botão Ver Fotos Selecionadas */}
                              {totalSelectedCount > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => setSelectedPhotosModal({ eventId: evento.id, clientId: null })}
                                  className="col-span-3 md:col-span-1 inline-flex items-center justify-center gap-1 text-center min-h-[36px] md:min-h-0 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-250 rounded-lg md:rounded text-[9.5px] font-bold uppercase tracking-wider transition-colors shadow-2xs"
                                  title="Ver as fotos que foram selecionadas nesta galeria"
                                >
                                  <span>👁️ Ver Seleção ({totalSelectedCount})</span>
                                </button>
                              ) : (
                                <span className="col-span-3 md:col-span-1 inline-flex items-center justify-center text-center min-h-[36px] md:min-h-0 text-[9px] text-stone-500 font-semibold px-2.5 py-1.5 bg-stone-50 rounded-lg md:rounded border border-stone-200/70">
                                  0 selecionadas
                                </span>
                              )}

                              {/* Copiar Link Geral para Autocadastro */}
                              <button
                                type="button"
                                onClick={() => copyToClipboard(evento.token)}
                                className={`col-span-3 md:col-span-1 inline-flex items-center justify-center gap-1 text-center min-h-[36px] md:min-h-0 px-2.5 py-1.5 rounded-lg md:rounded text-[9.5px] font-bold uppercase tracking-wider transition-all border shadow-2xs ${
                                  copySuccess === evento.token
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-extrabold'
                                    : 'bg-purple-50 hover:bg-purple-100 border-purple-200 text-purple-800'
                                }`}
                                title={`Copiar Link Geral da Galeria (para autocadastro):\n${getShareLink(evento.token)}`}
                              >
                                <span>{copySuccess === evento.token ? '✓ Copiado!' : '🔗 Copiar Link'}</span>
                              </button>

                              {/* Gerar / Enviar Link com Texto */}
                              <button
                                type="button"
                                onClick={() => handleOpenShareModal(evento)}
                                className="col-span-6 md:col-span-1 inline-flex items-center justify-center gap-1 text-center min-h-[36px] md:min-h-0 px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg md:rounded text-[9.5px] font-bold uppercase tracking-wider transition-colors shadow-2xs"
                                title="Gerar mensagem pronta com o link da galeria para copiar ou enviar no WhatsApp"
                              >
                                <span>💬 Gerar / Enviar Link</span>
                              </button>

                              {/* Upload Rápido — Destaque máximo quando a galeria ainda está sem fotos */}
                              <button
                                type="button"
                                onClick={() => onSelectEventUpload(evento.id)}
                                className={`col-span-3 md:col-span-1 inline-flex items-center justify-center gap-1 text-center min-h-[36px] md:min-h-0 px-3 py-1.5 rounded-lg md:rounded text-[9.5px] font-bold uppercase tracking-wider transition-all border ${
                                  effectivePhotosCount === 0 && !isStoragePurged
                                    ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600 shadow-sm ring-2 ring-blue-600/20'
                                    : 'bg-stone-100 hover:bg-stone-200 text-stone-800 border-stone-300'
                                }`}
                                title="Enviar fotos para esta galeria"
                              >
                                <span>📤</span>
                                <span>{effectivePhotosCount === 0 && !isStoragePurged ? 'Subir Fotos' : 'Upload'}</span>
                              </button>

                              {/* Atalho direto para Vincular Cliente quando ainda não há cliente vinculado */}
                              {associatedClients.length === 0 && !evento.modo_turma && (
                                <button
                                  type="button"
                                  onClick={() => openAssociateClientForEvent(evento.id)}
                                  className="col-span-3 md:col-span-1 inline-flex items-center justify-center gap-1 text-center min-h-[36px] md:min-h-0 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300 rounded-lg md:rounded text-[9.5px] font-bold uppercase tracking-wider transition-colors shadow-2xs"
                                  title="Vincular um cliente cadastrado ou criar novo cliente nesta galeria"
                                >
                                  <span>👤</span>
                                  <span>Vincular Cliente</span>
                                </button>
                              )}

                              {/* Ver Galeria */}
                              <button
                                type="button"
                                onClick={() => onSelectEventView(evento.token)}
                                className="col-span-2 md:col-span-1 inline-flex items-center justify-center text-center min-h-[36px] md:min-h-0 px-2.5 py-1.5 bg-stone-900 hover:bg-stone-850 text-white border border-stone-900 rounded-lg md:rounded text-[9.5px] font-bold uppercase tracking-wider transition-colors shadow-2xs"
                                title="Abrir visualização do cliente"
                              >
                                Ver
                              </button>

                              {/* Botão de Toggle Detalhes */}
                              <button
                                type="button"
                                onClick={() => toggleExpandEvent(evento.id)}
                                className="col-span-2 md:col-span-1 inline-flex items-center justify-center text-center min-h-[36px] md:min-h-0 px-2.5 py-1.5 border border-stone-250 hover:border-stone-400 bg-white hover:bg-stone-50 text-stone-600 rounded-lg md:rounded text-[9.5px] font-bold uppercase tracking-wider transition-colors"
                              >
                                {isExpanded ? 'Recolher' : 'Detalhes'}
                              </button>
                            </div>
                          </div>

                          {/* Faixa de Próximos Passos quando a galeria ainda não tem fotos ou cliente vinculado */}
                          {needsInitialSetup && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="border-t border-stone-200 bg-stone-50/90 px-3.5 sm:px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                            >
                              <div className="flex items-center gap-2 text-[11px] font-semibold text-stone-700">
                                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-stone-900 text-white text-[10px] font-bold shrink-0">
                                  !
                                </span>
                                <span>
                                  {effectivePhotosCount === 0 && associatedClients.length === 0
                                    ? 'Próximos passos: suba as fotos e vincule o cliente para liberar esta galeria.'
                                    : effectivePhotosCount === 0
                                    ? 'Falta subir as fotos nesta galeria.'
                                    : 'Falta vincular um cliente para acesso individual (ou use o link de autocadastro).'}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {effectivePhotosCount === 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => onSelectEventUpload(evento.id)}
                                    className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold uppercase tracking-wider shadow-xs inline-flex items-center gap-1.5 transition-colors"
                                  >
                                    <span>📤</span>
                                    <span>1. Subir Fotos</span>
                                  </button>
                                ) : (
                                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                                    ✓ {effectivePhotosCount} foto{effectivePhotosCount === 1 ? '' : 's'}
                                  </span>
                                )}

                                {!evento.modo_turma && (
                                  associatedClients.length === 0 ? (
                                    <button
                                      type="button"
                                      onClick={() => openAssociateClientForEvent(evento.id)}
                                      className="px-3.5 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-[10px] font-bold uppercase tracking-wider shadow-xs inline-flex items-center gap-1.5 transition-colors"
                                    >
                                      <span>👤</span>
                                      <span>2. Vincular Cliente</span>
                                    </button>
                                  ) : (
                                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                                      ✓ {associatedClients.length} cliente{associatedClients.length === 1 ? '' : 's'}
                                    </span>
                                  )
                                )}
                              </div>
                            </div>
                          )}

                          {/* Painel Expansível de Detalhes da Galeria */}
                          {isExpanded && (
                            <div className="border-t border-stone-200/80 p-3 sm:p-5 bg-stone-50/40 space-y-3 sm:space-y-4 animate-fade-in">
                              {/* Resumo Compacto da Galeria (Metadados e Tags em 2 linhas enxutas) */}
                              <div className="px-2.5 py-2 bg-white border border-stone-200/80 rounded-lg space-y-1.5 shadow-2xs">
                                <div className="flex items-center gap-1 overflow-x-auto scrollbar-none whitespace-nowrap">
                                  <span className="text-[8px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 border border-stone-200/70 flex-shrink-0">
                                    {getGalleryCategoryLabel(evento.tipo_galeria)}
                                  </span>

                                  {evento.evento_anual && (
                                    <span
                                      className="text-[8px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-rose-50 border-rose-200 text-rose-800 flex-shrink-0"
                                      title="Evento recorrente anual — entra nos alertas de promoção ~30 dias antes"
                                    >
                                      🔁 Anual
                                    </span>
                                  )}

                                  <span className={`text-[8px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border flex-shrink-0 ${
                                    evento.acesso_restrito
                                      ? 'bg-blue-50 border-blue-200 text-blue-700'
                                      : 'bg-stone-50 border-stone-250 text-stone-600'
                                  }`}>
                                    {evento.acesso_restrito ? 'Login + Senha' : 'Link Direto'}
                                  </span>

                                  <span className={`text-[8px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border flex-shrink-0 ${
                                    evento.permitir_auto_cadastro !== false
                                      ? 'bg-purple-50 border-purple-200 text-purple-700'
                                      : 'bg-stone-50 border-stone-200 text-stone-600'
                                  }`}>
                                    {evento.permitir_auto_cadastro !== false ? 'Auto-Cadastro' : 'Manual'}
                                  </span>

                                  {isStoragePurged && (
                                    <span
                                      className="text-[8px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-teal-50 border-teal-200 text-teal-800 flex-shrink-0"
                                      title="Imagens removidas do Firebase Storage para liberar espaço; histórico e nomes das fotos mantidos"
                                    >
                                      🧹 Storage Limpo
                                    </span>
                                  )}

                                  {evento.fotos_em_lotes ? (
                                    <span
                                      className="text-[8px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-sky-50 border-sky-200 text-sky-800 flex-shrink-0"
                                      title="Galeria otimizada em lotes no Firestore — sem limite de 1 MB para fotos ou clientes"
                                    >
                                      ⚡ Lotes
                                    </span>
                                  ) : photosCount >= 800 && (
                                    <span
                                      className="text-[8px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-amber-100 border-amber-300 text-amber-900 flex-shrink-0"
                                      title="Galeria grande no formato antigo — clique em Otimizar Galeria para liberar novos clientes"
                                    >
                                      ⚠️ Otimizar
                                    </span>
                                  )}

                                  {evento.modo_turma && (
                                    <span
                                      className="text-[8px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-indigo-50 border-indigo-200 text-indigo-800 flex-shrink-0"
                                      title="Modo Turma / Formatura: cada pai vê apenas as fotos do próprio filho + fotos gerais da turma"
                                    >
                                      🎓 Turma
                                    </span>
                                  )}

                                  {(evento.reconhecimento_facial_ativo || (evento.rostos_indexados_count || 0) > 0) && (
                                    <span
                                      className="text-[8px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-emerald-50 border-emerald-200 text-emerald-800 flex-shrink-0"
                                      title={`Busca por selfie ativa (${evento.rostos_indexados_count || 0} fotos indexadas)`}
                                    >
                                      🤳 Facial ({evento.rostos_indexados_count || 0})
                                    </span>
                                  )}
                                </div>

                                {(() => {
                                  const cTime = getEventCreationTime(evento);
                                  const cDateStr = cTime ? new Date(cTime).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—';
                                  const prazoStr = evento.data
                                    ? (evento.data.includes('-')
                                        ? evento.data.split('-').reverse().map((p, i) => (i === 2 ? p.slice(-2) : p)).join('/')
                                        : evento.data)
                                    : 'Sem prazo';
                                  return (
                                    <div className="grid grid-cols-4 divide-x divide-stone-100 pt-1.5 border-t border-stone-100 text-center font-sans">
                                      <div className="px-1" title="Data em que a galeria foi criada">
                                        <span className="block text-[7.5px] uppercase tracking-wider text-stone-400 font-bold">Criada</span>
                                        <span className="text-[10px] font-semibold text-stone-800">{cDateStr}</span>
                                      </div>
                                      <div className="px-1" title="Data de expiração da galeria">
                                        <span className="block text-[7.5px] uppercase tracking-wider text-stone-400 font-bold">Prazo</span>
                                        <span className="text-[10px] font-semibold text-stone-800">{prazoStr}</span>
                                      </div>
                                      <div className="px-1" title="Total de fotos na galeria">
                                        <span className="block text-[7.5px] uppercase tracking-wider text-stone-400 font-bold">Fotos</span>
                                        <span className="text-[10px] font-semibold text-stone-800">{effectivePhotosCount}</span>
                                      </div>
                                      <div className="px-1" title="Total de clientes vinculados">
                                        <span className="block text-[7.5px] uppercase tracking-wider text-stone-400 font-bold">Clientes</span>
                                        <span className="text-[10px] font-semibold text-stone-800">{associatedClients.length}</span>
                                      </div>
                                    </div>
                                  );
                                })()}
                              </div>

                              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                                
                                {/* Coluna 1 (7 cols): Clientes Vinculados & Suas Seleções */}
                                <div className="lg:col-span-7 space-y-3">
                                  {/* Card Expansível: Link Geral da Galeria (inicia fechado) */}
                                  {(() => {
                                    const isShareLinkOpen = expandedShareLinks.has(evento.id);
                                    return (
                                      <div className="bg-gradient-to-r from-purple-50 via-indigo-50/50 to-purple-50/30 border border-purple-200/90 rounded-xl shadow-2xs overflow-hidden">
                                        <button
                                          type="button"
                                          onClick={() => toggleExpandShareLink(evento.id)}
                                          aria-expanded={isShareLinkOpen}
                                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-purple-100/40 transition-colors cursor-pointer"
                                        >
                                          <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                            <span className="text-sm flex-shrink-0">🔗</span>
                                            <h4 className="text-[10.5px] font-extrabold uppercase tracking-wider text-purple-900">
                                              Link Geral da Galeria
                                            </h4>
                                            <span className="text-[8px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                                              {evento.permitir_auto_cadastro !== false ? '✨ Autocadastro' : '🔒 Restrito'}
                                            </span>
                                          </div>
                                          <svg
                                            className={`w-4 h-4 text-purple-700 flex-shrink-0 transition-transform duration-200 ${isShareLinkOpen ? 'rotate-180' : ''}`}
                                            fill="none"
                                            stroke="currentColor"
                                            viewBox="0 0 24 24"
                                          >
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                                          </svg>
                                        </button>

                                        {isShareLinkOpen && (
                                          <div className="px-3.5 pb-3.5 pt-2 border-t border-purple-200/70 space-y-2.5">
                                            <p className="text-[10.5px] text-purple-900/80 leading-relaxed">
                                              Envie este link direto para seus clientes ou convidados. Cada pessoa poderá se cadastrar com Nome, E-mail e WhatsApp para selecionar suas fotos:
                                            </p>
                                            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                              <input
                                                type="text"
                                                readOnly
                                                value={getShareLink(evento.token)}
                                                className="w-full sm:flex-grow px-2.5 py-2 sm:py-1.5 bg-white border border-purple-200 rounded-lg sm:rounded text-xs font-mono text-purple-950 select-all shadow-2xs"
                                                onClick={(e) => e.target.select()}
                                              />
                                              <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-1.5 flex-shrink-0">
                                                <button
                                                  type="button"
                                                  onClick={() => copyToClipboard(evento.token)}
                                                  className={`inline-flex items-center justify-center gap-1 min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-lg sm:rounded text-[10px] sm:text-xs font-bold uppercase tracking-wider transition-all cursor-pointer shadow-2xs ${
                                                    copySuccess === evento.token
                                                      ? 'bg-emerald-600 text-white'
                                                      : 'bg-purple-700 hover:bg-purple-850 text-white'
                                                  }`}
                                                >
                                                  <span>{copySuccess === evento.token ? '✓ Copiado!' : '📋 Copiar Link'}</span>
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => openWhatsAppSmart({
                                                    text: getCompiledAutoRegisterMessage(evento)
                                                  })}
                                                  className="inline-flex items-center justify-center gap-1 min-h-[36px] sm:min-h-0 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg sm:rounded text-[10px] sm:text-xs font-bold uppercase tracking-wider transition-all shadow-2xs cursor-pointer"
                                                  title="Enviar mensagem padrão de autocadastro no WhatsApp"
                                                >
                                                  <span>💬 WhatsApp</span>
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    const msg = getCompiledAutoRegisterMessage(evento);
                                                    navigator.clipboard.writeText(msg).then(() => {
                                                      showAdminToast('Mensagem de autocadastro copiada!', 'success');
                                                    });
                                                  }}
                                                  className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1 min-h-[36px] sm:min-h-0 px-3 py-1.5 bg-white hover:bg-purple-50 text-purple-900 border border-purple-300 rounded-lg sm:rounded text-[10px] sm:text-xs font-bold uppercase tracking-wider transition-all shadow-2xs cursor-pointer"
                                                  title="Copiar a mensagem completa de autocadastro pronta para colar"
                                                >
                                                  <span>📝 Copiar Mensagem</span>
                                                </button>
                                              </div>
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })()}

                                  <div className="flex items-center justify-between pb-1 border-b border-stone-200/60 pt-1">
                                    <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500">
                                      Clientes Cadastrados Nesta Galeria
                                    </span>
                                    <span className="text-[9px] text-stone-400 font-medium">
                                      {associatedClients.length} {associatedClients.length === 1 ? 'cliente' : 'clientes'}
                                    </span>
                                  </div>

                                  {/* Barra de Busca de Clientes na Galeria */}
                                  {associatedClients.length > 0 && (
                                    <div className="relative mt-2 mb-2.5">
                                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 text-xs select-none">
                                        🔍
                                      </span>
                                      <input
                                        type="text"
                                        placeholder={`Buscar cliente nesta galeria por nome... (${associatedClients.length})`}
                                        value={galleryClientSearch[evento.id] || ''}
                                        onChange={(e) =>
                                          setGalleryClientSearch((prev) => ({
                                            ...prev,
                                            [evento.id]: e.target.value
                                          }))
                                        }
                                        className="w-full pl-8 pr-7 py-1.5 border border-stone-200/90 rounded-lg text-xs focus:outline-none focus:border-stone-900 bg-white placeholder:text-stone-400 transition-colors shadow-2xs"
                                      />
                                      {galleryClientSearch[evento.id] && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setGalleryClientSearch((prev) => ({
                                              ...prev,
                                              [evento.id]: ''
                                            }))
                                          }
                                          className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 text-xs font-bold leading-none p-1"
                                          title="Limpar busca"
                                        >
                                          ✕
                                        </button>
                                      )}
                                    </div>
                                  )}

                                  {(() => {
                                    const clientQuery = (galleryClientSearch[evento.id] || '').trim().toLowerCase();
                                    const activeClientFilter = galleryClientFilter[evento.id] || 'all';

                                    const getClientMeta = (c) => {
                                      const selId = `${evento.id}_${c.id}`;
                                      const activeSel = (selecoes || []).find((s) => s.id === selId);
                                      const directSel = evento.selecoes_clientes ? evento.selecoes_clientes[c.id] : null;
                                      const status = activeSel?.status || directSel?.status || 'não_iniciou';
                                      const selectedCountCli = (activeSel?.fotos_selecionadas || directSel?.fotos_selecionadas || []).length;
                                      const limitCli = activeSel?.limite_fotos !== undefined && activeSel?.limite_fotos !== null
                                        ? activeSel.limite_fotos
                                        : (evento.limite_fotos !== undefined && evento.limite_fotos !== null ? evento.limite_fotos : null);
                                      const extrasCountCli = !evento.selecao_livre && limitCli !== null && limitCli !== undefined
                                        ? Math.max(0, selectedCountCli - limitCli)
                                        : 0;
                                      const isPaidCli = Boolean(activeSel?.pagamento_extras_confirmado || directSel?.pagamento_extras_confirmado);
                                      const downloadInfo = getClientDownloadInfo(evento, c, activeSel);
                                      return {
                                        status,
                                        selectedCountCli,
                                        extrasCountCli,
                                        isPaidCli,
                                        hasDownloaded: downloadInfo.hasDownloaded,
                                        downloadVezes: downloadInfo.vezes,
                                        downloadFotosCount: downloadInfo.fotosCount,
                                        downloadLastAt: downloadInfo.lastAt
                                      };
                                    };

                                    const countFinalizados = associatedClients.filter((c) => getClientMeta(c).status === 'finalizada').length;
                                    const countAbertos = associatedClients.filter((c) => getClientMeta(c).status !== 'finalizada').length;
                                    const countSemFotos = associatedClients.filter((c) => {
                                      const m = getClientMeta(c);
                                      return m.status !== 'finalizada' && m.selectedCountCli === 0;
                                    }).length;
                                    const countNaoConcluidos = associatedClients.filter((c) => {
                                      const m = getClientMeta(c);
                                      return m.status !== 'finalizada' && m.selectedCountCli > 0;
                                    }).length;
                                    const countPagos = associatedClients.filter((c) => getClientMeta(c).isPaidCli).length;
                                    const countPendentePgto = associatedClients.filter((c) => {
                                      const m = getClientMeta(c);
                                      return m.extrasCountCli > 0 && !m.isPaidCli;
                                    }).length;
                                    const countBaixaram = associatedClients.filter((c) => getClientMeta(c).hasDownloaded).length;
                                    const countNaoBaixaram = associatedClients.filter((c) => {
                                      const m = getClientMeta(c);
                                      return Boolean(evento.permitir_download) && m.status === 'finalizada' && !m.hasDownloaded;
                                    }).length;

                                    const filteredAssociatedClients = associatedClients.filter((c) => {
                                      const matchesText = !clientQuery ||
                                        (c.nome || '').toLowerCase().includes(clientQuery) ||
                                        (c.email || '').toLowerCase().includes(clientQuery) ||
                                        (c.telefone || '').includes(clientQuery);
                                      if (!matchesText) return false;

                                      if (activeClientFilter === 'all') return true;
                                      const m = getClientMeta(c);
                                      if (activeClientFilter === 'finalizada') return m.status === 'finalizada';
                                      if (activeClientFilter === 'aberto') return m.status !== 'finalizada';
                                      if (activeClientFilter === 'sem_fotos') return m.status !== 'finalizada' && m.selectedCountCli === 0;
                                      if (activeClientFilter === 'nao_concluido') return m.status !== 'finalizada' && m.selectedCountCli > 0;
                                      if (activeClientFilter === 'pago') return m.isPaidCli;
                                      if (activeClientFilter === 'pendente_pgto') return m.extrasCountCli > 0 && !m.isPaidCli;
                                      if (activeClientFilter === 'baixou') return m.hasDownloaded;
                                      if (activeClientFilter === 'nao_baixou') return Boolean(evento.permitir_download) && m.status === 'finalizada' && !m.hasDownloaded;
                                      return true;
                                    });

                                    const filterChips = associatedClients.length > 0 ? (
                                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
                                        <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 sm:flex-wrap w-full sm:w-auto">
                                          {[
                                            { id: 'all', label: `Todos (${associatedClients.length})`, activeCls: 'bg-stone-900 text-white border-stone-900' },
                                            { id: 'finalizada', label: `Finalizados (${countFinalizados})`, activeCls: 'bg-emerald-700 text-white border-emerald-700' },
                                            { id: 'aberto', label: `Em Aberto (${countAbertos})`, activeCls: 'bg-amber-600 text-white border-amber-600' },
                                            ...(countSemFotos > 0
                                              ? [{ id: 'sem_fotos', label: `Sem Fotos (${countSemFotos})`, activeCls: 'bg-rose-700 text-white border-rose-700' }]
                                              : []),
                                            ...(countNaoConcluidos > 0
                                              ? [{ id: 'nao_concluido', label: `Não Concluíram (${countNaoConcluidos})`, activeCls: 'bg-amber-700 text-white border-amber-700' }]
                                              : []),
                                            { id: 'pago', label: `✓ Pagos (${countPagos})`, activeCls: 'bg-teal-700 text-white border-teal-700' },
                                            ...(countPendentePgto > 0
                                              ? [{ id: 'pendente_pgto', label: `⏳ Pgto Pendente (${countPendentePgto})`, activeCls: 'bg-orange-700 text-white border-orange-700' }]
                                              : []),
                                            ...(evento.permitir_download || countBaixaram > 0
                                              ? [{ id: 'baixou', label: `⬇ Baixaram (${countBaixaram})`, activeCls: 'bg-sky-700 text-white border-sky-700' }]
                                              : []),
                                            ...(countNaoBaixaram > 0
                                              ? [{ id: 'nao_baixou', label: `⏳ Sem Download (${countNaoBaixaram})`, activeCls: 'bg-slate-700 text-white border-slate-700' }]
                                              : [])
                                          ].map((chip) => {
                                            const isActive = activeClientFilter === chip.id;
                                            return (
                                              <button
                                                key={chip.id}
                                                type="button"
                                                onClick={() =>
                                                  setGalleryClientFilter((prev) => ({
                                                    ...prev,
                                                    [evento.id]: chip.id
                                                  }))
                                                }
                                                className={`inline-flex items-center justify-center text-center min-h-[32px] sm:min-h-0 px-2 py-1 sm:py-0.5 rounded-lg sm:rounded-md text-[8.5px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                                                  isActive
                                                    ? chip.activeCls
                                                    : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400 hover:text-stone-900'
                                                }`}
                                              >
                                                {chip.label}
                                              </button>
                                            );
                                          })}
                                        </div>

                                        {(countSemFotos > 0 || countNaoConcluidos > 0) && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const semFotosList = associatedClients
                                                .filter((c) => {
                                                  const m = getClientMeta(c);
                                                  return m.status !== 'finalizada' && m.selectedCountCli === 0;
                                                })
                                                .map((c) => ({ ...c, selectedCount: 0, link: getShareLink(evento.token, c.id) }));
                                              const naoConcluidosList = associatedClients
                                                .filter((c) => {
                                                  const m = getClientMeta(c);
                                                  return m.status !== 'finalizada' && m.selectedCountCli > 0;
                                                })
                                                .map((c) => ({ ...c, selectedCount: getClientMeta(c).selectedCountCli, link: getShareLink(evento.token, c.id) }));

                                              setFollowUpModalData({
                                                eventId: evento.id,
                                                galleryTitle: evento.titulo,
                                                hasFaceRecognition: Boolean(evento.reconhecimento_facial_ativo || (evento.rostos_indexados_count || 0) > 0),
                                                prazo: evento.data || '',
                                                initialTab: countSemFotos > 0 ? 'sem_fotos' : 'nao_concluido',
                                                semFotos: semFotosList,
                                                naoConcluidos: naoConcluidosList
                                              });
                                            }}
                                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1 min-h-[34px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 rounded-lg sm:rounded-md text-[9px] font-bold uppercase tracking-wider bg-emerald-700 hover:bg-emerald-800 text-white shadow-2xs transition-colors cursor-pointer flex-shrink-0"
                                            title="Enviar mensagem de ajuda/feedback no WhatsApp para clientes que não selecionaram fotos ou não concluíram"
                                          >
                                            <span>📣 Follow-up ({countSemFotos + countNaoConcluidos})</span>
                                          </button>
                                        )}
                                      </div>
                                    ) : null;

                                    if (associatedClients.length === 0) {
                                      return (
                                        <div className="p-4 bg-white border border-dashed border-stone-250 rounded-xl text-center space-y-1">
                                          <p className="text-xs text-stone-700 font-semibold">
                                            Nenhum cliente cadastrado nesta galeria ainda.
                                          </p>
                                          <p className="text-[10.5px] text-stone-400">
                                            Compartilhe o Link Geral acima. Assim que os clientes ou convidados acessarem e fizerem o autocadastro, eles aparecerão aqui automaticamente com suas seleções individuais!
                                          </p>
                                        </div>
                                      );
                                    }

                                    if (filteredAssociatedClients.length === 0) {
                                      return (
                                        <>
                                          {filterChips}
                                          <div className="p-4 bg-white border border-stone-200/80 rounded-xl text-center text-xs text-stone-500 space-y-1.5 shadow-2xs">
                                            <p className="font-semibold text-stone-700">
                                              {clientQuery
                                                ? `Nenhum cliente encontrado para "${galleryClientSearch[evento.id]}" neste filtro.`
                                                : 'Nenhum cliente encontrado para este filtro.'}
                                            </p>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setGalleryClientSearch((prev) => ({ ...prev, [evento.id]: '' }));
                                                setGalleryClientFilter((prev) => ({ ...prev, [evento.id]: 'all' }));
                                              }}
                                              className="text-[10px] text-stone-900 font-bold uppercase underline"
                                            >
                                              Limpar filtros
                                            </button>
                                          </div>
                                        </>
                                      );
                                    }

                                    return (
                                      <div className="space-y-2">
                                        {filterChips}
                                        {(clientQuery || activeClientFilter !== 'all') && (
                                          <div className="text-[9.5px] text-stone-500 font-medium px-1 flex justify-between items-center">
                                            <span>Exibindo <strong>{filteredAssociatedClients.length}</strong> de <strong>{associatedClients.length}</strong> clientes</span>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setGalleryClientSearch((prev) => ({ ...prev, [evento.id]: '' }));
                                                setGalleryClientFilter((prev) => ({ ...prev, [evento.id]: 'all' }));
                                              }}
                                              className="text-[9px] text-stone-400 hover:text-stone-700 underline uppercase"
                                            >
                                              Ver todos
                                            </button>
                                          </div>
                                        )}
                                        {filteredAssociatedClients.map((c, clientIdx) => {
                                        const selectionId = `${evento.id}_${c.id}`;
                                        const isClientExpanded = expandedClientKeys.has(selectionId);
                                        const activeSel = (selecoes || []).find(s => s.id === selectionId);
                                        const selectedPhotoIds = activeSel ? (activeSel.fotos_selecionadas || []) : [];
                                        const selecionadasCount = selectedPhotoIds.length;
                                        const statusSel = activeSel ? activeSel.status : 'não_iniciou';

                                        const clientLimit = activeSel?.limite_fotos !== undefined && activeSel?.limite_fotos !== null
                                          ? activeSel.limite_fotos
                                          : (evento.limite_fotos !== undefined && evento.limite_fotos !== null ? evento.limite_fotos : null);
                                        const clientExtrasCount = !evento.selecao_livre && clientLimit !== null && clientLimit !== undefined
                                          ? Math.max(0, selecionadasCount - clientLimit)
                                          : 0;
                                        const rawExtrasPaid = Boolean(
                                          activeSel?.pagamento_extras_confirmado ||
                                          (evento.selecoes_clientes && evento.selecoes_clientes[c.id]?.pagamento_extras_confirmado)
                                        );
                                        const clientPaidTotalRaw =
                                          activeSel?.fotos_pagas_total ??
                                          evento.selecoes_clientes?.[c.id]?.fotos_pagas_total ??
                                          null;
                                        const clientLockedLen = (activeSel?.fotos_travadas || evento.selecoes_clientes?.[c.id]?.fotos_travadas || []).length;
                                        const clientEffectivePaidTotal =
                                          clientPaidTotalRaw !== null && clientPaidTotalRaw !== undefined
                                            ? Number(clientPaidTotalRaw) || 0
                                            : rawExtrasPaid
                                            ? (clientLockedLen > 0 ? Math.max(clientLimit || 0, clientLockedLen) : selecionadasCount)
                                            : (clientLimit || 0);
                                        const clientUnpaidExtrasCount = !evento.selecao_livre && clientLimit !== null && clientLimit !== undefined
                                          ? Math.max(0, selecionadasCount - Math.max(clientLimit, clientEffectivePaidTotal))
                                          : 0;
                                        const clientExtrasPaid = rawExtrasPaid && clientUnpaidExtrasCount === 0;
                                        const pixTx = activeSel?.transacao_pix || (evento.selecoes_clientes && evento.selecoes_clientes[c.id]?.transacao_pix);
                                        const clientDownloadInfo = getClientDownloadInfo(evento, c, activeSel);

                                        const targetPhotos = (evento.fotos || []).map((f, idx) => {
                                          if (typeof f === 'string') {
                                            return { id: f, url_storage: f, name: `Foto ${idx + 1}` };
                                          }
                                          return {
                                            id: f.id || f.url_storage || `photo_${idx}`,
                                            url_storage: f.url_storage || f.url || '',
                                            name: f.name || `Foto ${idx + 1}`
                                          };
                                        }).filter(f => selectedPhotoIds.includes(f.id));

                                        const lrNames = targetPhotos.map(f => (f.name || '').replace(/\.[^/.]+$/, "")).join(', ');
                                        const winNames = targetPhotos.map(f => f.name || '').join(' OR ');

                                        const albumPhotoIds = Array.isArray(activeSel?.fotos_album)
                                          ? activeSel.fotos_album
                                          : (Array.isArray(evento.selecoes_clientes?.[c.id]?.fotos_album) ? evento.selecoes_clientes[c.id].fotos_album : []);
                                        const albumCount = albumPhotoIds.length;
                                        const albumStatus = activeSel?.status_album || evento.selecoes_clientes?.[c.id]?.status_album || 'nao_iniciado';
                                        const albumPaid = Boolean(
                                          activeSel?.pagamento_extras_album_confirmado ||
                                          evento.selecoes_clientes?.[c.id]?.pagamento_extras_album_confirmado
                                        );
                                        const clientAlbumLimitRaw =
                                          activeSel?.limite_fotos_album !== undefined && activeSel?.limite_fotos_album !== null
                                            ? activeSel.limite_fotos_album
                                            : (evento.selecoes_clientes?.[c.id]?.limite_fotos_album !== undefined && evento.selecoes_clientes?.[c.id]?.limite_fotos_album !== null
                                              ? evento.selecoes_clientes[c.id].limite_fotos_album
                                              : null);
                                        const effectiveClientAlbumLimit = clientAlbumLimitRaw !== null
                                          ? clientAlbumLimitRaw
                                          : (evento.limite_fotos_album !== undefined && evento.limite_fotos_album !== null ? evento.limite_fotos_album : null);
                                        const isClientAlbumEnabled = clientAlbumLimitRaw !== null
                                          ? clientAlbumLimitRaw > 0
                                          : Boolean(evento.album_habilitado);
                                        const albumExtrasCount = effectiveClientAlbumLimit > 0 ? Math.max(0, albumCount - effectiveClientAlbumLimit) : 0;
                                        const albumTargetPhotos = targetPhotos.filter((f) => albumPhotoIds.includes(f.id));
                                        const albumLrNames = albumTargetPhotos.map((f) => (f.name || '').replace(/\.[^/.]+$/, "")).join(', ');
                                        const albumWinNames = albumTargetPhotos.map((f) => f.name || '').join(' OR ');

                                        return (
                                          <div
                                            key={c.id}
                                            className={`border rounded-xl text-xs shadow-2xs transition-all overflow-hidden ${
                                              clientIdx % 2 === 1 ? 'bg-stone-100/75' : 'bg-white'
                                            } ${
                                              isClientExpanded
                                                ? 'border-stone-400/80 ring-1 ring-stone-900/5'
                                                : 'border-stone-200/90 hover:border-stone-350'
                                            }`}
                                          >
                                            {/* Linha Compacta do Cliente (Clique para expandir/recolher) */}
                                            <div
                                              onClick={() => toggleExpandClient(selectionId)}
                                              className={`px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer select-none transition-colors ${
                                                clientIdx % 2 === 1 ? 'hover:bg-stone-200/50' : 'hover:bg-stone-50/80'
                                              }`}
                                            >
                                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                                <div
                                                  className={`w-5 h-5 rounded flex items-center justify-center flex-shrink-0 transition-transform duration-200 ${
                                                    isClientExpanded
                                                      ? 'bg-stone-900 text-white rotate-180'
                                                      : 'bg-stone-200/70 text-stone-600'
                                                  }`}
                                                  title={isClientExpanded ? 'Recolher detalhes' : 'Expandir detalhes do cliente'}
                                                >
                                                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
                                                  </svg>
                                                </div>

                                                <div className="min-w-0 flex-1">
                                                  <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="font-semibold text-stone-900 truncate max-w-[180px] sm:max-w-[240px]" title={c.nome}>
                                                      {c.nome}
                                                    </span>
                                                    {c.origem === 'autocadastro' && (
                                                      <span className="text-[7px] font-extrabold uppercase px-1 py-0.2 rounded bg-purple-50 text-purple-700 border border-purple-200">
                                                        Auto
                                                      </span>
                                                    )}
                                                    <span className="text-[9.5px] font-semibold text-stone-500">
                                                      &bull; {selecionadasCount}{!evento.selecao_livre && clientLimit !== null ? `/${clientLimit}` : ''} foto{selecionadasCount === 1 ? '' : 's'}
                                                    </span>
                                                    {evento.modo_turma && (
                                                      <span
                                                        className="text-[7.5px] font-extrabold uppercase px-1.5 py-0.2 rounded border bg-indigo-50 border-indigo-200 text-indigo-700"
                                                        title="Fotos liberadas exclusivamente para este aluno na galeria da turma"
                                                      >
                                                        📸 {(activeSel?.fotos_visiveis || []).length} liberadas
                                                      </span>
                                                    )}
                                                    {clientExtrasCount > 0 && (
                                                      <span className={`text-[7.5px] font-extrabold uppercase px-1.5 py-0.2 rounded border ${
                                                        clientExtrasPaid
                                                          ? 'bg-emerald-50 border-emerald-250 text-emerald-700'
                                                          : 'bg-amber-50 border-amber-250 text-amber-800'
                                                      }`}>
                                                        +{clientExtrasCount} {clientExtrasPaid ? '✓ Pago' : 'Pendente'}
                                                      </span>
                                                    )}
                                                    {(isClientAlbumEnabled || albumCount > 0) && (
                                                      <span
                                                        className={`text-[7.5px] font-extrabold uppercase px-1.5 py-0.2 rounded border ${
                                                          albumStatus === 'finalizada'
                                                            ? 'bg-amber-100 border-amber-300 text-amber-950'
                                                            : albumCount > 0
                                                            ? 'bg-amber-50 border-amber-200 text-amber-800'
                                                            : 'bg-stone-50 border-stone-200 text-stone-500'
                                                        }`}
                                                        title="Status da escolha de fotos do Álbum (individual do cliente)"
                                                      >
                                                        📖 Álbum: {albumCount}{effectiveClientAlbumLimit ? `/${effectiveClientAlbumLimit}` : ''}{albumStatus === 'finalizada' ? ' ✓' : ''}
                                                      </span>
                                                    )}
                                                    {clientDownloadInfo.hasDownloaded ? (
                                                      <span
                                                        className="text-[7.5px] font-extrabold uppercase px-1.5 py-0.2 rounded border bg-sky-50 border-sky-200 text-sky-700"
                                                        title={`Download realizado${clientDownloadInfo.lastAt ? ` em ${new Date(clientDownloadInfo.lastAt).toLocaleString('pt-BR')}` : ''}${clientDownloadInfo.vezes > 1 ? ` (${clientDownloadInfo.vezes}x)` : ''}`}
                                                      >
                                                        ⬇ Baixou{clientDownloadInfo.vezes > 1 ? ` (${clientDownloadInfo.vezes}x)` : ''}
                                                      </span>
                                                    ) : (evento.permitir_download && statusSel === 'finalizada') ? (
                                                      <span
                                                        className="text-[7.5px] font-bold uppercase px-1.5 py-0.2 rounded border bg-stone-50 border-stone-200 text-stone-500"
                                                        title="Cliente ainda não realizou o download das fotos no site"
                                                      >
                                                        Sem Download
                                                      </span>
                                                    ) : null}
                                                  </div>
                                                </div>
                                              </div>

                                              <div className="flex items-center gap-1.5 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                                                {selecionadasCount > 0 && (
                                                  <button
                                                    type="button"
                                                    onClick={() => setSelectedPhotosModal({ eventId: evento.id, clientId: c.id })}
                                                    className="px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-250 text-emerald-800 rounded text-[8px] font-bold uppercase tracking-wider transition-colors"
                                                    title={`Ver ${selecionadasCount} fotos selecionadas de ${c.nome}`}
                                                  >
                                                    👁️ {selecionadasCount}
                                                  </button>
                                                )}

                                                <span className={`inline-block text-[8px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded border ${
                                                  statusSel === 'finalizada'
                                                    ? 'bg-emerald-50 border-emerald-250 text-emerald-700'
                                                    : statusSel === 'em_progresso'
                                                    ? 'bg-amber-50 border-amber-250 text-amber-700'
                                                    : 'bg-stone-100 border-stone-200 text-stone-400'
                                                }`}>
                                                  {statusSel === 'finalizada' ? 'Finalizada' : statusSel === 'em_progresso' ? 'Em Aberto' : 'Não Iniciou'}
                                                </span>
                                              </div>
                                            </div>

                                            {/* Painel Expansível com Detalhes e Ações do Cliente */}
                                            {isClientExpanded && (
                                              <div className="px-3 pb-3 pt-2 bg-white border-t border-stone-200/70 space-y-2 animate-fade-in">
                                                {/* Contato + Desvincular */}
                                                <div className="flex items-center justify-between gap-2 text-[9.5px] text-stone-500">
                                                  <span className="truncate" title={c.email}>
                                                    ✉️ {c.email} {c.telefone && `• 📱 ${c.telefone}`}
                                                  </span>
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      if (confirm(`Deseja realmente desvincular o cliente "${c.nome}" desta galeria?`)) {
                                                        onUnassociateClient(evento.id, c.id);
                                                      }
                                                    }}
                                                    className="text-[8.5px] font-bold uppercase tracking-wider text-red-500 hover:text-red-700 flex-shrink-0"
                                                    title="Desvincular Cliente desta galeria"
                                                  >
                                                    ✕ Desvincular
                                                  </button>
                                                </div>

                                                {/* Linha de Limites e Configurações */}
                                                <div className="flex items-center justify-between text-[9px] border-t border-stone-100 pt-2 gap-2 flex-wrap">
                                                  <div className="flex items-center gap-1.5 flex-wrap">
                                                    {evento.selecao_livre ? (
                                                      <span className="text-stone-600 font-medium">
                                                        Selecionou: <strong>{selecionadasCount}</strong> fotos (Livre)
                                                      </span>
                                                    ) : (
                                                      <div className="flex items-center gap-1 text-stone-600 font-medium flex-wrap">
                                                        <span>Selecionou: <strong>{selecionadasCount}</strong> de</span>
                                                        <ClientLimitInput
                                                          eventId={evento.id}
                                                          clientId={c.id}
                                                          initialValue={activeSel?.limite_fotos}
                                                          placeholder={String(evento.limite_fotos !== undefined && evento.limite_fotos !== null ? evento.limite_fotos : 'Sem limite')}
                                                          onUpdate={onUpdateClientSelectionLimit}
                                                        />
                                                      </div>
                                                    )}

                                                    {/* Limite individual de fotos do Álbum para este cliente */}
                                                    {onUpdateClientAlbumLimit && (
                                                      <div className="ml-1 pl-1.5 border-l border-amber-200 flex items-center gap-1 text-amber-900 font-medium">
                                                        <span className="text-[9px] font-bold" title="Quantidade de fotos no álbum para este cliente (0 = desativar álbum, vazio = padrão da galeria)">📖 Álbum:</span>
                                                        <ClientLimitInput
                                                          eventId={evento.id}
                                                          clientId={c.id}
                                                          initialValue={clientAlbumLimitRaw}
                                                          placeholder={evento.album_habilitado && evento.limite_fotos_album ? String(evento.limite_fotos_album) : 'Off'}
                                                          onUpdate={onUpdateClientAlbumLimit}
                                                        />
                                                      </div>
                                                    )}

                                                    {!evento.selecao_livre && (
                                                      <div className="ml-1 pl-1 border-l border-stone-250 flex items-center">
                                                        <ClientExtrasCheckbox
                                                          eventId={evento.id}
                                                          clientId={c.id}
                                                          initialValue={activeSel?.permitir_extras !== undefined && activeSel?.permitir_extras !== null ? activeSel.permitir_extras : evento.permitir_extras}
                                                          onUpdate={onUpdateClientSelectionExtras}
                                                        />
                                                      </div>
                                                    )}
                                                    {statusSel === 'em_progresso' && selecionadasCount > 0 && (
                                                      <div className="ml-1 pl-1 border-l border-stone-250 flex items-center">
                                                        {activeSel?.fotos_travadas && activeSel.fotos_travadas.length > 0 ? (
                                                          <button
                                                            type="button"
                                                            onClick={() => {
                                                              if (confirm(`Deseja DESTRAVAR as fotos de "${c.nome}"? O cliente poderá alterar ou desmarcar qualquer foto selecionada.`)) {
                                                                onToggleClientLockedPhotos && onToggleClientLockedPhotos(evento.id, c.id, false);
                                                              }
                                                            }}
                                                            title="Fotos travadas: o cliente só pode adicionar novas fotos. Clique para destravar."
                                                            className="flex items-center gap-1 text-[9px] font-bold text-amber-850 bg-amber-50 hover:bg-amber-100 px-2 py-0.5 rounded border border-amber-300 transition-colors shadow-xs"
                                                          >
                                                            <span>🔒 {activeSel.fotos_travadas.length} travadas</span>
                                                            <span className="text-[8px] font-medium text-stone-500 underline ml-0.5 hover:text-stone-850">Destravar</span>
                                                          </button>
                                                        ) : (
                                                          <button
                                                            type="button"
                                                            onClick={() => {
                                                              if (confirm(`Deseja TRAVAR as ${selecionadasCount} fotos atuais de "${c.nome}"? O cliente não poderá desmarcá-las, apenas adicionar novas fotos.`)) {
                                                                onToggleClientLockedPhotos && onToggleClientLockedPhotos(evento.id, c.id, true);
                                                              }
                                                            }}
                                                            title="Fotos livres. Clique para travar a seleção atual do cliente."
                                                            className="flex items-center gap-1 text-[9px] font-bold text-stone-600 bg-stone-100 hover:bg-stone-200 px-2 py-0.5 rounded border border-stone-250 transition-colors shadow-xs"
                                                          >
                                                            <span>🔓 Livres</span>
                                                            <span className="text-[8px] font-medium text-stone-500 underline ml-0.5 hover:text-stone-850">Travar</span>
                                                          </button>
                                                        )}
                                                      </div>
                                                    )}
                                                  </div>

                                                  {statusSel === 'finalizada' && (
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        setReopenModalData({
                                                          eventId: evento.id,
                                                          clientId: c.id,
                                                          clientName: c.nome,
                                                          galleryTitle: evento.titulo,
                                                          selectedCount: selecionadasCount,
                                                          defaultLock: evento.travar_fotos_finalizadas !== false,
                                                          isGlobal: false
                                                        });
                                                      }}
                                                      className="text-[9px] font-bold text-amber-700 hover:text-amber-850 uppercase tracking-wider transition-colors ml-auto flex-shrink-0 flex items-center gap-1 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 rounded border border-amber-200"
                                                    >
                                                      <span>🔄 Reabrir Seleção</span>
                                                    </button>
                                                  )}
                                                </div>

                                                {/* Status de Download das Fotos */}
                                                {(clientDownloadInfo.hasDownloaded || (evento.permitir_download && statusSel === 'finalizada')) && (
                                                  <div className={`flex items-center justify-between text-[9px] px-2.5 py-1.5 rounded-lg border gap-2 flex-wrap ${
                                                    clientDownloadInfo.hasDownloaded
                                                      ? 'bg-sky-50/70 border-sky-200/80 text-sky-900'
                                                      : 'bg-stone-50/70 border-stone-200/80 text-stone-600'
                                                  }`}>
                                                    {clientDownloadInfo.hasDownloaded ? (
                                                      <>
                                                        <span className="font-bold flex items-center gap-1.5">
                                                          <span>⬇ Download realizado no site</span>
                                                          {clientDownloadInfo.vezes > 1 && (
                                                            <span className="px-1.5 py-0.2 rounded bg-sky-100 text-sky-800 text-[8px] font-extrabold">
                                                              {clientDownloadInfo.vezes}x
                                                            </span>
                                                          )}
                                                          {clientDownloadInfo.fotosCount > 0 && (
                                                            <span className="font-normal text-sky-700">
                                                              ({clientDownloadInfo.fotosCount} {clientDownloadInfo.fotosCount === 1 ? 'foto baixada' : 'fotos baixadas'})
                                                            </span>
                                                          )}
                                                        </span>
                                                        {clientDownloadInfo.lastAt && (
                                                          <span className="text-[8.5px] text-sky-700/90 font-medium">
                                                            Último: {new Date(clientDownloadInfo.lastAt).toLocaleString('pt-BR')}
                                                          </span>
                                                        )}
                                                      </>
                                                    ) : (
                                                      <span className="font-medium text-stone-500">
                                                        ⏳ Cliente ainda não baixou as fotos pelo site.
                                                      </span>
                                                    )}
                                                  </div>
                                                )}

                                                {/* Bloco de Pagamento de Fotos Extras do Cliente */}
                                                {clientExtrasCount > 0 && (
                                                  <div className="flex items-center justify-between text-[9px] p-2 rounded-lg border bg-stone-50/70 border-stone-200/80 gap-2 flex-wrap">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                      <span className="font-bold text-stone-700">
                                                        +{clientExtrasCount} {clientExtrasCount === 1 ? 'extra' : 'extras'} ({evento.valor_foto_extra ? `R$ ${(clientExtrasCount * evento.valor_foto_extra).toFixed(2).replace('.', ',')}` : 'Sem valor unitário'}):
                                                      </span>
                                                      {clientExtrasPaid ? (
                                                        <span className="text-emerald-700 bg-emerald-50 border border-emerald-250 px-1.5 py-0.5 rounded font-extrabold uppercase text-[7.5px] flex items-center gap-1">
                                                          <span>✓ Pago</span>
                                                          {pixTx?.paymentId && <span className="opacity-75 font-mono">#{pixTx.paymentId}</span>}
                                                        </span>
                                                      ) : (
                                                        <span className="text-amber-800 bg-amber-50 border border-amber-250 px-1.5 py-0.5 rounded font-extrabold uppercase text-[7.5px]">
                                                          Aguardando Pgto
                                                        </span>
                                                      )}
                                                    </div>

                                                    {!clientExtrasPaid && (
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          if (confirm(`Deseja confirmar manualmente o pagamento de fotos extras de "${c.nome}"?`)) {
                                                            onConfirmPayment(evento.id, c.id);
                                                          }
                                                        }}
                                                        className="px-2 py-0.5 bg-amber-700 hover:bg-amber-800 text-white rounded text-[8px] font-bold uppercase tracking-wider transition-colors shadow-2xs ml-auto"
                                                        title="Confirmar pagamento manualmente"
                                                      >
                                                        Confirmar Pgto Manual
                                                      </button>
                                                    )}
                                                  </div>
                                                )}

                                                {/* Ações de Compartilhamento / Link Exclusivo do Cliente */}
                                                <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 pt-2 border-t border-stone-100 sm:flex-wrap">
                                                  <button
                                                    type="button"
                                                    onClick={() => handleOpenShareModal(evento, c)}
                                                    className="inline-flex items-center justify-center gap-1 text-center min-h-[34px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 bg-stone-900 hover:bg-stone-800 text-white border border-stone-900 rounded-lg sm:rounded text-[8.5px] font-bold uppercase tracking-wider transition-colors shadow-2xs"
                                                    title={`Gerar mensagem e enviar link exclusivo para ${c.nome}`}
                                                  >
                                                    <span>🔗 Gerar / Enviar Link</span>
                                                  </button>

                                                  <button
                                                    type="button"
                                                    onClick={() => copyToClipboard(evento.token, c.id)}
                                                    className={`inline-flex items-center justify-center gap-1 text-center min-h-[34px] sm:min-h-0 px-2 py-1.5 sm:py-1 rounded-lg sm:rounded text-[8.5px] font-bold uppercase tracking-wider transition-colors border ${
                                                      copySuccess === `${evento.token}_${c.id}`
                                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-extrabold'
                                                        : 'bg-white hover:bg-stone-50 border-stone-250 text-stone-700'
                                                    }`}
                                                    title={`Copiar link direto para ${c.nome}:\n${getShareLink(evento.token, c.id)}`}
                                                  >
                                                    <span>{copySuccess === `${evento.token}_${c.id}` ? '✓ Link Copiado!' : '📋 Copiar Link'}</span>
                                                  </button>

                                                  {c.telefone && (
                                                    <>
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          const initialForm = {
                                                            observacoes: '',
                                                            emailSuporte: 'wilkson@gmail.com',
                                                            nomeFotografo: 'Wilkson Albuquerque Carvalho',
                                                            prazo: evento.data || '',
                                                            customMessage: ''
                                                          };
                                                          const msg = getCompiledMessage(evento, c, initialForm, templateMensagem || null);
                                                          openWhatsAppSmart({ phone: c.telefone, text: msg });
                                                        }}
                                                        className="inline-flex items-center justify-center gap-1 text-center min-h-[34px] sm:min-h-0 px-2 py-1.5 sm:py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-250 text-emerald-800 rounded-lg sm:rounded text-[8.5px] font-bold uppercase tracking-wider transition-colors"
                                                        title={`Enviar WhatsApp com link e credenciais para ${c.nome}`}
                                                      >
                                                        <span>💬 WhatsApp</span>
                                                      </button>

                                                      {statusSel !== 'finalizada' && (
                                                        <button
                                                          type="button"
                                                          onClick={() => {
                                                            const firstName = (c.nome || 'Cliente').split(' ')[0];
                                                            const link = getShareLink(evento.token, c.id);
                                                            const hasFace = Boolean(evento.reconhecimento_facial_ativo || (evento.rostos_indexados_count || 0) > 0);
                                                            const faceTip = hasFace
                                                              ? `\n\n💡 *Dica rápida:* dentro da galeria, clique em *"🤳 Encontrar minhas fotos"* e envie uma selfie (ou foto do rosto) que o sistema separa todas as suas fotos automaticamente em segundos!`
                                                              : '';
                                                            const reminderMsg = selecionadasCount > 0
                                                              ? `Olá, ${firstName}! Tudo bem? 😊\n\nVi que você já selecionou *${selecionadasCount} foto${selecionadasCount > 1 ? 's' : ''}* na galeria *${evento.titulo}*, mas ainda não concluiu a finalização.\n\nTeve alguma dúvida ou posso ajudar em algo? Suas fotos escolhidas já estão salvas lá!\n\n🔗 Acesse diretamente por aqui:\n${link}\n\nQualquer coisa, é só me chamar aqui!`
                                                              : `Olá, ${firstName}! Tudo bem? 😊\n\nVi que você acessou a galeria *${evento.titulo}*, mas ainda não selecionou nenhuma foto.\n\nTeve alguma dificuldade? Posso ajudar em algo?${faceTip}\n\n🔗 Acesse diretamente por aqui:\n${link}\n\nQualquer coisa, estou à disposição!`;
                                                            openWhatsAppSmart({ phone: c.telefone, text: reminderMsg });
                                                          }}
                                                          className="inline-flex items-center justify-center gap-1 text-center min-h-[34px] sm:min-h-0 px-2 py-1.5 sm:py-1 bg-amber-50 hover:bg-amber-100 border border-amber-250 text-amber-800 rounded-lg sm:rounded text-[8.5px] font-bold uppercase tracking-wider transition-colors"
                                                          title={selecionadasCount > 0 ? `Enviar mensagem no WhatsApp para ajudar ${c.nome} a concluir a seleção` : `Enviar mensagem de feedback no WhatsApp perguntando se ${c.nome} teve dificuldade`}
                                                        >
                                                          <span>{selecionadasCount > 0 ? '⏰ Concluir' : '💬 Feedback / Ajuda'}</span>
                                                        </button>
                                                      )}
                                                    </>
                                                  )}
                                                </div>

                                                {/* Ações de Seleção do Cliente (Ver Fotos e Exportação) */}
                                                {selecionadasCount > 0 && (
                                                  <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 pt-2 border-t border-stone-100 sm:flex-wrap">
                                                    <button
                                                      type="button"
                                                      onClick={() => setSelectedPhotosModal({ eventId: evento.id, clientId: c.id })}
                                                      className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1 text-center min-h-[34px] sm:min-h-0 px-2 py-1.5 sm:py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-250 text-emerald-800 rounded-lg sm:rounded text-[8.5px] font-bold uppercase tracking-wider transition-colors"
                                                    >
                                                      <span>👁️ Ver Fotos Selecionadas ({selecionadasCount})</span>
                                                    </button>
                                                    
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        navigator.clipboard.writeText(lrNames);
                                                        showAdminToast(`Lightroom para ${c.nome} copiado!`, 'success');
                                                      }}
                                                      className="inline-flex items-center justify-center text-center min-h-[34px] sm:min-h-0 px-2 py-1.5 sm:py-1 bg-white hover:bg-stone-50 border border-stone-250 rounded-lg sm:rounded text-[8.5px] font-bold text-stone-600 hover:text-stone-900 uppercase tracking-wider transition-colors"
                                                      title={`Copiar Lightroom:\n${lrNames}`}
                                                    >
                                                      Lightroom
                                                    </button>
                                                    
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        navigator.clipboard.writeText(winNames);
                                                        showAdminToast(`Windows para ${c.nome} copiado!`, 'success');
                                                      }}
                                                      className="inline-flex items-center justify-center text-center min-h-[34px] sm:min-h-0 px-2 py-1.5 sm:py-1 bg-white hover:bg-stone-50 border border-stone-250 rounded-lg sm:rounded text-[8.5px] font-bold text-stone-600 hover:text-stone-900 uppercase tracking-wider transition-colors"
                                                      title={`Copiar Windows:\n${winNames}`}
                                                    >
                                                      Windows
                                                    </button>
                                                  </div>
                                                )}

                                                {/* Ações da Escolha do Álbum (Exportar Álbum Lightroom / Windows e Reabrir Álbum) */}
                                                {(isClientAlbumEnabled || albumCount > 0) && (
                                                  <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 pt-2 border-t border-amber-100 sm:flex-wrap">
                                                    <span className="col-span-2 sm:col-span-1 text-center sm:text-left text-[8.5px] font-extrabold uppercase tracking-wider text-amber-900 bg-amber-50 border border-amber-200 px-2 py-1.5 sm:py-1 rounded-lg sm:rounded">
                                                      📖 Álbum: {albumCount}{effectiveClientAlbumLimit ? `/${effectiveClientAlbumLimit}` : ''} {albumStatus === 'finalizada' ? '(Finalizado)' : albumCount > 0 ? '(Em escolha)' : '(Aguardando)'}
                                                    </span>
                                                    {albumExtrasCount > 0 && (
                                                      <span className={`col-span-2 sm:col-span-1 text-center sm:text-left text-[8px] font-extrabold uppercase px-1.5 py-1 rounded-lg sm:rounded border ${albumPaid ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-amber-100 border-amber-300 text-amber-900'}`}>
                                                        +{albumExtrasCount} extra{albumExtrasCount === 1 ? '' : 's'} {albumPaid ? '✓ PIX Pago' : 'Pendente'}
                                                      </span>
                                                    )}
                                                    {albumCount > 0 && (
                                                      <>
                                                        <button
                                                          type="button"
                                                          onClick={() => {
                                                            navigator.clipboard.writeText(albumLrNames);
                                                            showAdminToast(`Álbum (Lightroom) de ${c.nome} copiado (${albumCount} fotos)!`, 'success');
                                                          }}
                                                          className="inline-flex items-center justify-center text-center min-h-[34px] sm:min-h-0 px-2 py-1.5 sm:py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg sm:rounded text-[8.5px] font-bold uppercase tracking-wider transition-colors"
                                                          title={`Copiar Álbum para Lightroom:\n${albumLrNames}`}
                                                        >
                                                          📖 Álbum (Lightroom)
                                                        </button>
                                                        <button
                                                          type="button"
                                                          onClick={() => {
                                                            navigator.clipboard.writeText(albumWinNames);
                                                            showAdminToast(`Álbum (Windows) de ${c.nome} copiado (${albumCount} fotos)!`, 'success');
                                                          }}
                                                          className="inline-flex items-center justify-center text-center min-h-[34px] sm:min-h-0 px-2 py-1.5 sm:py-1 bg-white hover:bg-amber-50 border border-amber-300 text-amber-900 rounded-lg sm:rounded text-[8.5px] font-bold uppercase tracking-wider transition-colors"
                                                          title={`Copiar Álbum para Windows:\n${albumWinNames}`}
                                                        >
                                                          Álbum (Windows)
                                                        </button>
                                                      </>
                                                    )}
                                                    {albumStatus === 'finalizada' && onReopenAlbum && (
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          onReopenAlbum(evento.id, c.id);
                                                          showAdminToast(`Escolha do álbum reaberta para ${c.nome}!`, 'success');
                                                        }}
                                                        className="col-span-2 sm:col-span-1 inline-flex items-center justify-center text-center min-h-[34px] sm:min-h-0 px-2 py-1.5 sm:py-1 bg-white hover:bg-stone-100 border border-stone-300 text-stone-700 rounded-lg sm:rounded text-[8.5px] font-bold uppercase tracking-wider transition-colors"
                                                      >
                                                        🔄 Reabrir Álbum
                                                      </button>
                                                    )}
                                                  </div>
                                                )}
                                              </div>
                                            )}
                                          </div>
                                        );
                                      })}
                                      </div>
                                    );
                                  })()}
                                  
                                  {/* Componente para vincular novo cliente */}
                                  <div className="pt-1">
                                    <InlineAssociateClient
                                      evento={evento}
                                      clientes={clientes}
                                      associatedClients={associatedClients}
                                      forceOpenSignal={autoOpenAssociateEvent}
                                      onAssociate={(clientId, customLimit, customExtras) => {
                                        onAssociateClientToEvent(evento.id, clientId);
                                        if (customLimit !== '' && customLimit !== null && customLimit !== undefined) {
                                          onUpdateClientSelectionLimit(evento.id, clientId, customLimit);
                                        }
                                        onUpdateClientSelectionExtras(evento.id, clientId, customExtras);
                                      }}
                                      onAddAndAssociate={(newClientData, customLimit, customExtras) => {
                                        const newClient = onAddCliente(newClientData);
                                        onAssociateClientToEvent(evento.id, newClient.id);
                                        if (customLimit !== '' && customLimit !== null && customLimit !== undefined) {
                                          onUpdateClientSelectionLimit(evento.id, newClient.id, customLimit);
                                        }
                                        onUpdateClientSelectionExtras(evento.id, newClient.id, customExtras);
                                      }}
                                    />
                                  </div>
                                </div>

                                {/* Coluna 2 (5 cols): Regras da Galeria & Ações Globais */}
                                <div className="lg:col-span-5 space-y-4">
                                  {/* Caixa de Regras */}
                                  <div className="p-3.5 bg-white border border-stone-200/80 rounded-xl space-y-2.5 text-xs">
                                    <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500 block pb-1 border-b border-stone-100">
                                      Regras e Configurações
                                    </span>
                                    
                                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                                      <div>
                                        <span className="text-stone-400 block text-[9px] uppercase font-bold">Limite Geral:</span>
                                        <span className="font-semibold text-stone-800">
                                          {evento.selecao_livre ? 'Seleção Livre' : `${evento.limite_fotos !== undefined && evento.limite_fotos !== null ? evento.limite_fotos : 25} fotos`}
                                        </span>
                                      </div>

                                      <div>
                                        <span className="text-stone-400 block text-[9px] uppercase font-bold">Fotos Extras:</span>
                                        <span className="font-semibold text-stone-800">
                                          {evento.permitir_extras
                                            ? (evento.valor_foto_extra ? `R$ ${evento.valor_foto_extra.toFixed(2).replace('.', ',')}/cada` : 'Permitido (Sem custo)')
                                            : 'Não permitido'}
                                        </span>
                                      </div>

                                      <div>
                                        <span className="text-stone-400 block text-[9px] uppercase font-bold">Download:</span>
                                        <span className="font-semibold text-stone-800">
                                          {evento.permitir_download ? 'Liberado' : 'Bloqueado'}
                                        </span>
                                      </div>

                                      <div>
                                        <span className="text-stone-400 block text-[9px] uppercase font-bold">Acesso:</span>
                                        <span className="font-semibold text-stone-800">
                                          {evento.acesso_restrito ? 'Senha individual' : 'Link Direto'}
                                        </span>
                                      </div>
                                    </div>

                                    {evento.categorias_fotos && evento.categorias_fotos.length > 0 && (
                                      <div className="pt-2 border-t border-stone-100">
                                        <span className="text-stone-400 block text-[9px] uppercase font-bold mb-1">Abas/Categorias:</span>
                                        <div className="flex flex-wrap gap-1">
                                          {evento.categorias_fotos.map((cat, idx) => (
                                            <span key={idx} className="text-[8px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">
                                              {cat}
                                            </span>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {/* Alerta de Extras Pendentes */}
                                    {computedStatus === 'finalizada' && hasExtras && (
                                      <div className="pt-2 border-t border-stone-100">
                                        {evento.pagamento_extras_confirmado ? (
                                          <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded block text-center">
                                            ✓ Fotos extras pagas
                                          </span>
                                        ) : (
                                          <div className="p-2 bg-amber-50 border border-amber-250 rounded-lg flex items-center justify-between gap-2">
                                            <span className="text-[9px] font-bold text-amber-800 uppercase tracking-wider">
                                              Fotos Extras Pendentes
                                            </span>
                                            <button
                                              onClick={() => onConfirmPayment(evento.id)}
                                              className="px-2 py-0.5 bg-amber-700 hover:bg-amber-800 text-white rounded text-[8px] font-bold uppercase tracking-widest transition-colors shadow-2xs"
                                            >
                                              Confirmar Pgto
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  {/* Painel de Ações Rápidas da Galeria */}
                                  <div className="p-3.5 bg-white border border-stone-200/80 rounded-xl space-y-2">
                                    <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500 block pb-1 border-b border-stone-100">
                                      Ações da Galeria
                                    </span>

                                    <div className="grid grid-cols-2 gap-2">
                                      {/* Ver Fotos Selecionadas da Galeria */}
                                      {totalSelectedCount > 0 && (
                                        <button
                                          type="button"
                                          onClick={() => setSelectedPhotosModal({ eventId: evento.id, clientId: null })}
                                          className="col-span-2 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-bold uppercase tracking-wider transition-colors shadow-2xs flex items-center justify-center gap-1.5"
                                        >
                                          <span>👁️ Ver Fotos Selecionadas ({totalSelectedCount})</span>
                                        </button>
                                      )}

                                      {/* Gerenciar Fotos */}
                                      <button
                                        type="button"
                                        onClick={() => setPhotosModalEventId(evento.id)}
                                        className="min-h-[38px] sm:min-h-0 py-2 sm:py-1.5 px-2.5 border border-stone-250 hover:bg-stone-50 text-stone-700 rounded-lg sm:rounded text-[10px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1"
                                      >
                                        <span>📷 Fotos ({effectivePhotosCount})</span>
                                      </button>

                                      {/* Compartilhar */}
                                      <button
                                        type="button"
                                        onClick={() => handleOpenShareModal(evento)}
                                        className="min-h-[38px] sm:min-h-0 py-2 sm:py-1.5 px-2.5 border border-stone-250 hover:bg-stone-50 text-stone-700 rounded-lg sm:rounded text-[10px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1"
                                      >
                                        <span>🔗 Compartilhar</span>
                                      </button>

                                      {/* Editar Configurações */}
                                      <button
                                        type="button"
                                        onClick={() => handleStartEditEvento(evento)}
                                        className="min-h-[38px] sm:min-h-0 py-2 sm:py-1.5 px-2.5 border border-stone-250 hover:bg-stone-50 text-stone-700 rounded-lg sm:rounded text-[10px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1"
                                      >
                                        <span>✏️ Editar</span>
                                      </button>

                                      {/* Upload */}
                                      <button
                                        type="button"
                                        onClick={() => onSelectEventUpload(evento.id)}
                                        className="min-h-[38px] sm:min-h-0 py-2 sm:py-1.5 px-2.5 border border-stone-250 bg-stone-100 hover:bg-stone-200 text-stone-800 rounded-lg sm:rounded text-[10px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1"
                                      >
                                        <span>📤 Upload</span>
                                      </button>

                                      {/* Reabrir se finalizada */}
                                      {computedStatus === 'finalizada' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setReopenModalData({
                                              eventId: evento.id,
                                              clientId: null,
                                              clientName: null,
                                              galleryTitle: evento.titulo,
                                              selectedCount: totalSelecionadas,
                                              defaultLock: evento.travar_fotos_finalizadas !== false,
                                              isGlobal: true
                                            });
                                          }}
                                          className="col-span-2 py-1.5 px-2.5 border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded text-[10px] font-bold uppercase tracking-wider transition-colors text-center"
                                        >
                                          🔄 Reabrir Galeria Completa
                                        </button>
                                      )}

                                      {/* Otimizar Galeria Grande (Migrar fotos para subcoleção em lotes - libera limite de 1 MB) */}
                                      {!evento.fotos_em_lotes && photosCount >= 250 && onMigrateEventToChunks && (
                                        <div className="col-span-2 pt-2 mt-1 border-t border-dashed border-amber-200 space-y-1">
                                          <span className="text-[9px] font-bold uppercase tracking-widest text-amber-700 block">
                                            Otimização de Galeria Grande (Limite 1 MB)
                                          </span>
                                          <button
                                            type="button"
                                            disabled={migratingEventId === evento.id}
                                            onClick={async () => {
                                              if (migratingEventId) return;
                                              setMigratingEventId(evento.id);
                                              try {
                                                const res = await onMigrateEventToChunks(evento.id);
                                                showAdminToast(
                                                  `Galeria otimizada! ${res.totalPhotos} fotos movidas para ${res.totalChunks} lotes — agora você pode adicionar quantos clientes quiser.`,
                                                  'success'
                                                );
                                              } catch (err) {
                                                console.error('[MIGRATE] Erro ao otimizar galeria:', err);
                                                showAdminToast(`Erro ao otimizar galeria: ${err?.message || 'tente novamente'}`, 'error');
                                              } finally {
                                                setMigratingEventId(null);
                                              }
                                            }}
                                            className="w-full py-2 px-2.5 border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 rounded text-[10px] font-bold uppercase tracking-wider transition-colors text-center flex items-center justify-center gap-1.5 disabled:opacity-60"
                                            title="Move as fotos para lotes no Firestore (mantendo todas as fotos e seleções intactas) para liberar o limite de 1 MB e adicionar mais clientes"
                                          >
                                            <span>
                                              {migratingEventId === evento.id
                                                ? '⏳ Otimizando galeria em lotes...'
                                                : `⚡ Otimizar Galeria (${photosCount} fotos → Lotes)`}
                                            </span>
                                          </button>
                                        </div>
                                      )}

                                      {/* Reconhecimento Facial (Busca por Selfie - 100% no Navegador) */}
                                      {activeStoragePhotos.length > 0 && onIndexEventFaces && (
                                        <div className="col-span-2 pt-2 mt-1 border-t border-dashed border-stone-200 space-y-1">
                                          <span className="text-[9px] font-bold uppercase tracking-widest text-stone-400 block">
                                            Reconhecimento Facial (Busca por Selfie)
                                          </span>
                                          <div className="flex items-stretch gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setFaceIndexModalData({
                                                  eventId: evento.id,
                                                  galleryTitle: evento.titulo,
                                                  totalPhotos: activeStoragePhotos.length,
                                                  indexedCount: evento.rostos_indexados_count || 0
                                                });
                                              }}
                                              className="flex-1 min-h-[36px] sm:min-h-0 py-1.5 px-2.5 border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 rounded-lg sm:rounded text-[10px] font-bold uppercase tracking-wider transition-colors text-center flex items-center justify-center gap-1.5"
                                              title="Analisa os rostos das fotos desta galeria no seu computador (custo zero) para liberar o botão Encontrar minhas fotos para os clientes"
                                            >
                                              <span>
                                                {(evento.rostos_indexados_count || 0) >= activeStoragePhotos.length
                                                  ? `✓ Rostos Indexados (${evento.rostos_indexados_count}/${activeStoragePhotos.length})`
                                                  : (evento.rostos_indexados_count || 0) > 0
                                                    ? `🤳 Continuar Indexação (${evento.rostos_indexados_count}/${activeStoragePhotos.length})`
                                                    : `🤳 Indexar Rostos (${activeStoragePhotos.length} fotos)`}
                                              </span>
                                            </button>
                                            {(evento.rostos_indexados_count || 0) > 0 && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setFaceIndexModalData({
                                                    eventId: evento.id,
                                                    galleryTitle: evento.titulo,
                                                    totalPhotos: activeStoragePhotos.length,
                                                    indexedCount: 0,
                                                    forceReindex: true
                                                  });
                                                }}
                                                className="min-h-[36px] sm:min-h-0 px-2.5 border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 rounded-lg sm:rounded text-[10px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center"
                                                title="Reindexar toda a galeria do zero em Alta Precisão (1920px + zoom de corpo inteiro)"
                                              >
                                                🔄
                                              </button>
                                            )}
                                            {(evento.rostos_indexados_count || 0) > 0 && onClearEventFaces && (
                                              <button
                                                type="button"
                                                onClick={async () => {
                                                  if (!confirm(`Remover o índice facial da galeria "${evento.titulo}"? O botão de busca por selfie será desativado para os clientes.`)) return;
                                                  try {
                                                    await onClearEventFaces(evento.id);
                                                    showAdminToast('Índice facial removido com sucesso.', 'success');
                                                  } catch (err) {
                                                    showAdminToast(`Erro ao limpar índice facial: ${err?.message || ''}`, 'error');
                                                  }
                                                }}
                                                className="min-h-[36px] sm:min-h-0 px-2.5 border border-stone-250 bg-white hover:bg-red-50 text-stone-500 hover:text-red-700 rounded-lg sm:rounded text-[10px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center"
                                                title="Apagar dados faciais desta galeria (LGPD)"
                                              >
                                                🗑️
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      )}

                                      {/* Excluir Galeria */}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (confirm(`Deseja realmente excluir a galeria "${evento.titulo}"? Esta ação apagará todas as fotos e seleções associadas.`)) {
                                            onDeleteEvento(evento.id);
                                          }
                                        }}
                                        className="col-span-2 py-1.5 px-2.5 border border-red-200 hover:bg-red-50 text-red-650 hover:text-red-700 rounded text-[10px] font-bold uppercase tracking-wider transition-colors text-center"
                                      >
                                        🗑️ Excluir Galeria
                                      </button>
                                    </div>
                                  </div>
                                </div>

                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Paginação das Galerias */}
                    {totalGalleryPages > 1 && (
                      <div className="pt-4 mt-2 border-t border-stone-200/80 flex flex-col sm:flex-row items-center justify-between gap-3">
                        <span className="text-[10.5px] text-stone-500 font-medium">
                          Mostrando <strong>{pageStartIndex + 1}</strong>–<strong>{Math.min(pageStartIndex + GALLERIES_PER_PAGE, filteredEventos.length)}</strong> de <strong>{filteredEventos.length}</strong> galerias
                        </span>

                        <div className="flex items-center gap-1 flex-wrap justify-center">
                          <button
                            type="button"
                            onClick={() => handleGoToGalleryPage(safeGalleryPage - 1)}
                            disabled={safeGalleryPage === 1}
                            className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-colors ${
                              safeGalleryPage === 1
                                ? 'border-stone-150 text-stone-300 bg-stone-50 cursor-not-allowed'
                                : 'border-stone-200 text-stone-700 bg-white hover:bg-stone-100 cursor-pointer'
                            }`}
                          >
                            ← Anterior
                          </button>

                          {getVisiblePageNumbers().map((item, idx) =>
                            typeof item === 'string' ? (
                              <span key={`${item}-${idx}`} className="px-1.5 text-xs text-stone-400 select-none">
                                …
                              </span>
                            ) : (
                              <button
                                key={item}
                                type="button"
                                onClick={() => handleGoToGalleryPage(item)}
                                aria-current={item === safeGalleryPage ? 'page' : undefined}
                                className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                  item === safeGalleryPage
                                    ? 'bg-stone-900 text-white shadow-sm'
                                    : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                                }`}
                              >
                                {item}
                              </button>
                            )
                          )}

                          <button
                            type="button"
                            onClick={() => handleGoToGalleryPage(safeGalleryPage + 1)}
                            disabled={safeGalleryPage === totalGalleryPages}
                            className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-colors ${
                              safeGalleryPage === totalGalleryPages
                                ? 'border-stone-150 text-stone-300 bg-stone-50 cursor-not-allowed'
                                : 'border-stone-200 text-stone-700 bg-white hover:bg-stone-100 cursor-pointer'
                            }`}
                          >
                            Próxima →
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
        );
      })()}

      {/* Sub-tab 2: Clientes */}
      {activeSubTab === 'clients' && (() => {
        const q = (clientSearchQuery || '').trim().toLowerCase();
        const cocCount = clientes.filter((c) => Boolean(c.cliente_coc)).length;
        const otherCount = clientes.length - cocCount;
        const filteredClients = clientes.filter((c) => {
          if (clientTagFilter === 'coc' && !c.cliente_coc) return false;
          if (clientTagFilter === 'other' && c.cliente_coc) return false;
          if (!q) return true;
          return (
            (c.nome || '').toLowerCase().includes(q) ||
            (c.email || '').toLowerCase().includes(q) ||
            (c.telefone || '').toLowerCase().includes(q) ||
            (c.aluno_nome || '').toLowerCase().includes(q)
          );
        });

        const handleCopyFilteredPhones = () => {
          const phones = Array.from(
            new Set(
              filteredClients
                .map((c) => String(c.telefone || c.telefone_normalizado || '').replace(/\D/g, ''))
                .filter((d) => d.length >= 10)
                .map((d) => (d.startsWith('55') && d.length >= 12 ? d : `55${d}`))
            )
          );
          if (phones.length === 0) {
            showAdminToast('Nenhum telefone válido encontrado na lista filtrada.', 'error');
            return;
          }
          navigator.clipboard.writeText(phones.join('\n')).then(() => {
            showAdminToast(`${phones.length} WhatsApp(s) copiado(s) para a área de transferência!`, 'success');
          }).catch(() => {
            showAdminToast('Não foi possível copiar para a área de transferência.', 'error');
          });
        };

        const handleExportFilteredCsv = () => {
          if (filteredClients.length === 0) return;
          const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
          const header = ['Nome', 'Responsavel', 'Aluno', 'Telefone', 'Email', 'COC'].join(';');
          const rows = filteredClients.map((c) => [
            esc(c.nome || ''),
            esc(c.responsavel_nome || ''),
            esc(c.aluno_nome || ''),
            esc(c.telefone || ''),
            esc(c.email || ''),
            esc(c.cliente_coc ? 'SIM' : 'NAO')
          ].join(';'));
          const blob = new Blob(['\uFEFF' + [header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = clientTagFilter === 'coc' ? 'clientes_coc.csv' : 'clientes.csv';
          a.click();
          URL.revokeObjectURL(url);
          showAdminToast(`Lista exportada (${filteredClients.length} clientes).`, 'success');
        };

        const handleToggleClientCoc = (cliente) => {
          if (!onAddCliente) return;
          const nextVal = !cliente.cliente_coc;
          onAddCliente({
            id: cliente.id,
            cliente_coc: nextVal
          });
          showAdminToast(
            nextVal
              ? `"${cliente.nome}" marcado como Cliente COC.`
              : `"${cliente.nome}" removido da tag COC.`,
            'success'
          );
        };

        // Identifica clientes presentes no Histórico (activityLogs) que ainda não constam na coleção `clientes`
        const existingClientIds = new Set(clientes.map((c) => c.id));
        const existingClientEmails = new Set(
          clientes.map((c) => (c.email || '').trim().toLowerCase()).filter(Boolean)
        );
        const recoverableMap = new Map();
        (activityLogs || []).forEach((log) => {
          if (!log) return;
          const cid = log.clientId || null;
          const cEmail = (log.clientEmail || '').trim().toLowerCase();
          const cName = (log.clientName || '').trim();
          if (!cid && !cEmail) return;
          if (cid && existingClientIds.has(cid)) return;
          if (cEmail && existingClientEmails.has(cEmail)) return;
          if (!cName && !cEmail) return;

          const mapKey = cid || cEmail;
          const prev = recoverableMap.get(mapKey);
          const phoneMatch = String(log.details || '').match(/Telefone:\s*(.+)$/i);
          const extractedPhone = phoneMatch ? phoneMatch[1].trim() : '';
          const eventIds = new Set(prev?.eventIds || []);
          if (log.eventId) eventIds.add(log.eventId);

          recoverableMap.set(mapKey, {
            id: cid || prev?.id || `cli_rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            nome: (cName && cName !== 'Cliente' ? cName : prev?.nome) || cName || 'Cliente',
            email: cEmail || prev?.email || '',
            telefone: extractedPhone || prev?.telefone || '',
            eventIds: Array.from(eventIds),
            createdAt: log.createdAt || prev?.createdAt || new Date().toISOString()
          });
        });
        const recoverableClients = Array.from(recoverableMap.values());

        // Detecta grupos de clientes duplicados por mesmo e-mail, mesmo telefone (com/sem 55) ou mesmo nome completo (ignorando acentos)
        const normalizeStr = (s = '') =>
          String(s || '')
            .trim()
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ');
        const normalizeDigits = (s = '') => {
          const d = String(s || '').replace(/\D/g, '');
          if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d.slice(2);
          return d;
        };
        const parentMap = new Map(clientes.map((c) => [c.id, c.id]));
        const findRoot = (id) => {
          let curr = id;
          while (parentMap.get(curr) !== curr) {
            curr = parentMap.get(curr);
          }
          return curr;
        };
        const unionIds = (a, b) => {
          const ra = findRoot(a);
          const rb = findRoot(b);
          if (ra !== rb) parentMap.set(rb, ra);
        };

        const seenByEmail = new Map();
        const seenByPhone = new Map();
        const seenByFullName = new Map();
        clientes.forEach((c) => {
          const em = String(c.email || '').trim().toLowerCase();
          const ph = normalizeDigits(c.telefone);
          const nm = normalizeStr(c.nome);
          if (em) {
            if (seenByEmail.has(em)) unionIds(seenByEmail.get(em), c.id);
            else seenByEmail.set(em, c.id);
          }
          if (ph.length >= 8) {
            const phKey = ph.length >= 10 ? ph.slice(-10) : ph;
            if (seenByPhone.has(phKey)) unionIds(seenByPhone.get(phKey), c.id);
            else seenByPhone.set(phKey, c.id);
          }
          if (nm && nm.includes(' ') && nm.length >= 5) {
            if (seenByFullName.has(nm)) unionIds(seenByFullName.get(nm), c.id);
            else seenByFullName.set(nm, c.id);
          }
        });

        const groupedByRoot = new Map();
        clientes.forEach((c) => {
          const r = findRoot(c.id);
          if (!groupedByRoot.has(r)) groupedByRoot.set(r, []);
          groupedByRoot.get(r).push(c);
        });

        const duplicateGroups = [];
        groupedByRoot.forEach((members) => {
          if (members.length <= 1) return;
          // Prioriza o cadastro mais completo e mais antigo como principal
          const sorted = [...members].sort((a, b) => {
            const scoreA = (a.email ? 2 : 0) + (a.telefone ? 2 : 0) + (a.senha ? 1 : 0);
            const scoreB = (b.email ? 2 : 0) + (b.telefone ? 2 : 0) + (b.senha ? 1 : 0);
            if (scoreA !== scoreB) return scoreB - scoreA;
            return String(a.id || '').localeCompare(String(b.id || ''));
          });
          duplicateGroups.push({
            primary: sorted[0],
            duplicates: sorted.slice(1)
          });
        });
        const totalDuplicatesToRemove = duplicateGroups.reduce((acc, g) => acc + g.duplicates.length, 0);

        const handleMergeDuplicatesClick = async () => {
          if (duplicateGroups.length === 0 || isMergingDuplicates || !onMergeDuplicateClients) return;
          const preview = duplicateGroups
            .slice(0, 6)
            .map((g) => `• ${g.primary.nome} (${1 + g.duplicates.length} cadastros → 1)`)
            .join('\n');
          const moreTxt = duplicateGroups.length > 6 ? `\n... e mais ${duplicateGroups.length - 6} grupo(s).` : '';
          if (
            !confirm(
              `Foram encontrados ${totalDuplicatesToRemove} cadastro(s) repetido(s) em ${duplicateGroups.length} cliente(s):\n\n${preview}${moreTxt}\n\nTodas as fotos selecionadas, comentários e pagamentos serão preservados e unificados no cadastro principal. Deseja mesclar agora?`
            )
          ) {
            return;
          }
          setIsMergingDuplicates(true);
          try {
            const res = await onMergeDuplicateClients(duplicateGroups);
            showAdminToast(
              `${res.removedClients} cadastro(s) duplicado(s) mesclado(s) com sucesso! Seleções e pagamentos preservados.`,
              'success'
            );
          } catch (err) {
            console.error('[MERGE DUPLICATES] Erro:', err);
            showAdminToast(`Erro ao mesclar duplicados: ${err?.message || 'tente novamente'}`, 'error');
          } finally {
            setIsMergingDuplicates(false);
          }
        };

        const handleRecoverFromHistory = () => {
          if (recoverableClients.length === 0) return;
          const previewNames = recoverableClients
            .slice(0, 6)
            .map((r) => `• ${r.nome}${r.email ? ` (${r.email})` : ''}`)
            .join('\n');
          const moreTxt = recoverableClients.length > 6 ? `\n... e mais ${recoverableClients.length - 6} cliente(s).` : '';
          if (
            !confirm(
              `Foram encontrados ${recoverableClients.length} cliente(s) no Histórico que não estão na sua lista:\n\n${previewNames}${moreTxt}\n\nDeseja recuperá-los e vinculá-los às suas galerias agora?`
            )
          ) {
            return;
          }

          let recoveredCount = 0;
          recoverableClients.forEach((rec) => {
            if (onAddCliente) {
              const saved = onAddCliente({
                id: rec.id,
                nome: rec.nome,
                email: rec.email,
                telefone: rec.telefone,
                senha: '',
                origem: 'autocadastro',
                createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : new Date().toISOString()
              });
              const finalId = saved?.id || rec.id;
              rec.eventIds.forEach((evtId) => {
                if (onAssociateClientToEvent && eventos.some((e) => e.id === evtId)) {
                  onAssociateClientToEvent(evtId, finalId);
                }
              });
              recoveredCount += 1;
            }
          });

          showAdminToast(
            `${recoveredCount} cliente${recoveredCount === 1 ? '' : 's'} recuperado${recoveredCount === 1 ? '' : 's'} do Histórico com sucesso!`,
            'success'
          );
        };

        return (
          <div className="animate-scale-in space-y-4">
            {clientes.length === 0 ? (
              <div className="text-center py-16 border border-dashed border-stone-200 rounded-xl bg-stone-50/20 text-stone-400 font-serif-editorial space-y-3">
                <p className="text-lg">Nenhum cliente cadastrado.</p>
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <button
                    onClick={() => setActiveSubTab('new-client')}
                    className="px-5 py-2 bg-stone-900 text-white font-sans text-xs font-bold uppercase tracking-widest rounded hover:bg-stone-800"
                  >
                    Cadastrar Primeiro Cliente
                  </button>
                  {onBatchImportFormaturaClients && (
                    <button
                      type="button"
                      onClick={() => setShowFormaturaImportModal(true)}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-sans text-xs font-bold uppercase tracking-wider rounded transition-colors cursor-pointer"
                    >
                      🎓 Importar do Formatura Pro
                    </button>
                  )}
                  {recoverableClients.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRecoverFromHistory}
                      className="px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-sans text-xs font-bold uppercase tracking-wider rounded transition-colors"
                    >
                      🔄 Recuperar {recoverableClients.length} do Histórico
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {/* Barra de Busca por Nome, E-mail ou Telefone + Recuperação do Histórico */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-md">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 text-sm pointer-events-none">
                      🔍
                    </span>
                    <input
                      type="text"
                      value={clientSearchQuery}
                      onChange={(e) => setClientSearchQuery(e.target.value)}
                      placeholder="Procurar cliente por nome, e-mail ou telefone..."
                      className="w-full pl-9 pr-9 py-2.5 bg-white border border-stone-200 rounded-xl text-xs text-stone-800 placeholder-stone-400 focus:outline-none focus:border-stone-900 transition-colors shadow-2xs"
                    />
                    {clientSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setClientSearchQuery('')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 text-xs font-bold"
                        title="Limpar busca"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {onBatchImportFormaturaClients && (
                      <button
                        type="button"
                        onClick={() => setShowFormaturaImportModal(true)}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5 shadow-2xs cursor-pointer"
                        title="Importar todos os pais e alunos de uma turma direto do Formatura Pro"
                      >
                        <span>🎓</span>
                        <span>Importar do Formatura Pro</span>
                      </button>
                    )}
                    {duplicateGroups.length > 0 && onMergeDuplicateClients && (
                      <button
                        type="button"
                        disabled={isMergingDuplicates}
                        onClick={handleMergeDuplicatesClick}
                        className="px-3 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-300 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-60"
                        title="Unifica cadastros repetidos do mesmo cliente mantendo todas as fotos selecionadas e pagamentos"
                      >
                        <span>
                          {isMergingDuplicates
                            ? '⏳ Mesclando...'
                            : `🧹 Mesclar Duplicados (${totalDuplicatesToRemove})`}
                        </span>
                      </button>
                    )}
                    {recoverableClients.length > 0 && (
                      <button
                        type="button"
                        onClick={handleRecoverFromHistory}
                        className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5 shadow-2xs cursor-pointer"
                        title="Recuperar clientes que aparecem no Histórico de atividades mas ainda não estão na lista de Clientes"
                      >
                        <span>🔄 Recuperar do Histórico ({recoverableClients.length})</span>
                      </button>
                    )}
                    <span className="text-[11px] text-stone-500 font-medium">
                      Exibindo <strong>{filteredClients.length}</strong> de <strong>{clientes.length}</strong> cliente{clientes.length !== 1 ? 's' : ''}
                    </span>
                  </div>
                </div>

                {/* Filtro rápido COC / Outros + Ações para Promoções */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-stone-50/80 border border-stone-200/80 rounded-xl px-3 py-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400 mr-1">
                      Filtrar:
                    </span>
                    <button
                      type="button"
                      onClick={() => setClientTagFilter('all')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        clientTagFilter === 'all'
                          ? 'bg-stone-900 text-white'
                          : 'bg-white text-stone-600 border border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      Todos ({clientes.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setClientTagFilter('coc')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        clientTagFilter === 'coc'
                          ? 'bg-emerald-700 text-white'
                          : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                      }`}
                    >
                      🏫 Somente COC ({cocCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setClientTagFilter('other')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        clientTagFilter === 'other'
                          ? 'bg-stone-800 text-white'
                          : 'bg-white text-stone-600 border border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      Outros ({otherCount})
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={handleCopyFilteredPhones}
                      className="px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                      title="Copia todos os números de WhatsApp da lista filtrada (um por linha) para enviar promoções"
                    >
                      📋 Copiar WhatsApps ({filteredClients.length})
                    </button>
                    <button
                      type="button"
                      onClick={handleExportFilteredCsv}
                      className="px-2.5 py-1 bg-white hover:bg-stone-100 text-stone-700 border border-stone-250 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                      title="Exporta a lista filtrada em CSV (Excel/planilha)"
                    >
                      📥 Exportar CSV
                    </button>
                  </div>
                </div>

                {filteredClients.length === 0 ? (
                  <div className="text-center py-12 border border-dashed border-stone-200 rounded-xl bg-stone-50/20 text-stone-400 font-serif-editorial">
                    <p className="text-sm">Nenhum cliente encontrado para "{clientSearchQuery}".</p>
                    <button
                      type="button"
                      onClick={() => setClientSearchQuery('')}
                      className="mt-2 text-xs text-stone-900 font-sans font-bold uppercase underline cursor-pointer"
                    >
                      Limpar busca
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-stone-150 rounded-xl">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-stone-50 border-b border-stone-150 text-[10px] font-bold uppercase tracking-widest text-stone-500">
                          <th className="py-4.5 px-6">Nome do Cliente</th>
                          <th className="py-4.5 px-6">E-mail</th>
                          <th className="py-4.5 px-6">Telefone</th>
                          <th className="py-4.5 px-6">Galerias Vinculadas</th>
                          <th className="py-4.5 px-6">Senha de Login</th>
                          <th className="py-4.5 px-6 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 text-sm">
                        {filteredClients.map((cliente, idx) => {
                          const linkedGalleries = eventos.filter(
                            (e) =>
                              e.id_cliente === cliente.id ||
                              (Array.isArray(e.clientes_permitidos) && e.clientes_permitidos.includes(cliente.id))
                          );
                          return (
                            <tr
                              key={cliente.id}
                              className={`${idx % 2 === 1 ? 'bg-stone-100/70' : 'bg-white'} hover:bg-stone-200/50 transition-colors`}
                            >
                              <td className="py-4 px-6 font-semibold text-stone-900">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span>{cliente.nome}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleClientCoc(cliente)}
                                    title={cliente.cliente_coc ? 'Cliente COC (clique para remover a marcação)' : 'Clique para marcar como Cliente COC'}
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                                      cliente.cliente_coc
                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                                        : 'bg-stone-50 border-stone-200 text-stone-400 hover:text-stone-700 hover:border-stone-300'
                                    }`}
                                  >
                                    {cliente.cliente_coc ? '🏫 COC' : '+ COC'}
                                  </button>
                                </div>
                                {(cliente.aluno_nome || cliente.responsavel_nome) && (
                                  <div className="mt-1 flex items-center gap-1.5 flex-wrap text-[11px] font-normal">
                                    {cliente.aluno_nome && (
                                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-semibold">
                                        🎓 Aluno: {cliente.aluno_nome}
                                      </span>
                                    )}
                                    {cliente.responsavel_nome && (
                                      <span className="text-stone-500">
                                        Resp: {cliente.responsavel_nome}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="py-4 px-6 text-stone-600">{cliente.email}</td>
                              <td className="py-4 px-6 text-stone-600">{cliente.telefone}</td>
                              <td className="py-4 px-6 font-medium text-stone-500">
                                {linkedGalleries.length === 0 ? (
                                  <span className="text-stone-400 italic text-xs">Nenhuma galeria</span>
                                ) : (
                                  <div className="flex flex-col gap-1">
                                    {linkedGalleries.map((gal) => {
                                      const dlInfo = getClientDownloadInfo(gal, cliente);
                                      return (
                                        <span key={gal.id} className="text-xs text-stone-700 font-medium flex items-center gap-1.5 flex-wrap">
                                          <span>&bull; {gal.titulo}</span>
                                          {dlInfo.hasDownloaded && (
                                            <span
                                              className="text-[8px] font-extrabold uppercase px-1.5 py-0.2 rounded border bg-sky-50 border-sky-200 text-sky-700"
                                              title={`Download realizado${dlInfo.lastAt ? ` em ${new Date(dlInfo.lastAt).toLocaleString('pt-BR')}` : ''}`}
                                            >
                                              ⬇ Baixou{dlInfo.vezes > 1 ? ` (${dlInfo.vezes}x)` : ''}
                                            </span>
                                          )}
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}
                              </td>
                              <td className="py-4 px-6 text-stone-600 font-mono text-xs">
                                {cliente.senha ? (
                                  <span className="bg-stone-100 px-2 py-1 rounded text-stone-700 border border-stone-200">{cliente.senha}</span>
                                ) : (
                                  <span className="text-stone-300 italic">Nenhuma</span>
                                )}
                              </td>
                              <td className="py-4 px-6 text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setClientForm({
                                        nome: cliente.nome,
                                        email: cliente.email || '',
                                        telefone: cliente.telefone || '',
                                        senha: cliente.senha || '',
                                        cliente_coc: Boolean(cliente.cliente_coc)
                                      });
                                      setEditingClientId(cliente.id);
                                      setActiveSubTab('new-client');
                                    }}
                                    className="px-3 py-1.5 border border-stone-250 bg-white text-stone-600 rounded text-xs font-bold uppercase tracking-wider hover:bg-stone-50 hover:text-stone-900 transition-colors"
                                  >
                                    Editar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const warnLinked = linkedGalleries.length > 0
                                        ? `\n\nAtenção: este cliente está vinculado a ${linkedGalleries.length} galeria(s) (${linkedGalleries.map((g) => g.titulo).join(', ')}).`
                                        : '';
                                      if (confirm(`Deseja realmente excluir o cliente "${cliente.nome}"?${warnLinked}`)) {
                                        if (onDeleteCliente) {
                                          onDeleteCliente(cliente.id);
                                          showAdminToast(`Cliente "${cliente.nome}" excluído.`, 'success');
                                        }
                                      }
                                    }}
                                    className="px-3 py-1.5 border border-red-200 bg-white text-red-600 rounded text-xs font-bold uppercase tracking-wider hover:bg-red-50 hover:text-red-700 transition-colors"
                                    title={`Excluir cliente ${cliente.nome}`}
                                  >
                                    Excluir
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })()}

      {/* Sub-tab 3: Register Client */}
      {activeSubTab === 'new-client' && (
        <form onSubmit={handleClientSubmit} className="max-w-md mx-auto space-y-4 animate-scale-in py-4">
          <h3 className="font-serif-editorial text-xl font-normal text-stone-900 mb-2 border-b border-stone-100 pb-2">
            {editingClientId ? 'Editar Cadastro de Cliente' : 'Cadastrar Novo Cliente'}
          </h3>
          
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-400 mb-1">
              Nome Completo
            </label>
            <input
              type="text"
              required
              value={clientForm.nome}
              onChange={(e) => setClientForm({ ...clientForm, nome: e.target.value })}
              placeholder="Ex: Carlos Silva"
              className="w-full px-4 py-2 border border-stone-200 rounded text-sm focus:outline-none focus:border-stone-900 bg-stone-50/30"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-400 mb-1">
              E-mail do Cliente
            </label>
            <input
              type="email"
              required
              value={clientForm.email}
              onChange={(e) => setClientForm({ ...clientForm, email: e.target.value })}
              placeholder="Ex: carlos@email.com"
              className="w-full px-4 py-2 border border-stone-200 rounded text-sm focus:outline-none focus:border-stone-900 bg-stone-50/30"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-400 mb-1">
              Telefone / WhatsApp
            </label>
            <input
              type="text"
              required
              value={clientForm.telefone}
              onChange={(e) => setClientForm({ ...clientForm, telefone: e.target.value })}
              placeholder="Ex: (11) 99999-9999"
              className="w-full px-4 py-2 border border-stone-200 rounded text-sm focus:outline-none focus:border-stone-900 bg-stone-50/30"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-400 mb-1">
              Senha de Login (Opcional)
            </label>
            <input
              type="text"
              value={clientForm.senha}
              onChange={(e) => setClientForm({ ...clientForm, senha: e.target.value })}
              placeholder="Digite uma senha para o cliente"
              className="w-full px-4 py-2 border border-stone-200 rounded text-sm focus:outline-none focus:border-stone-900 bg-stone-50/30"
            />
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-lg border border-emerald-200 bg-emerald-50/50 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={Boolean(clientForm.cliente_coc)}
              onChange={(e) => setClientForm({ ...clientForm, cliente_coc: e.target.checked })}
              className="w-4 h-4 accent-emerald-700 rounded cursor-pointer"
            />
            <span className="text-xs font-semibold text-emerald-900">
              🏫 Cliente Escola COC <span className="font-normal text-emerald-700">(permite filtrar para promoções exclusivas COC)</span>
            </span>
          </label>

          <div className="pt-2 flex gap-3">
            <button
              type="button"
              onClick={() => setActiveSubTab('overview')}
              className="w-1/2 py-2 border border-stone-200 text-stone-500 rounded text-xs font-bold uppercase tracking-widest hover:bg-stone-50"
            >
              Cancelar
            </button>
             <button
              type="submit"
              className="w-1/2 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded text-xs font-bold uppercase tracking-widest transition-colors shadow-sm"
            >
              {editingClientId ? 'Atualizar Cliente' : 'Salvar Cliente'}
            </button>
          </div>
        </form>
      )}

      {/* Sub-tab 4: Create Gallery */}
      {activeSubTab === 'new-gallery' && (
        <form onSubmit={handleGallerySubmit} className="max-w-lg mx-auto space-y-4 animate-scale-in py-4">
          <h3 className="font-serif-editorial text-xl font-normal text-stone-900 mb-2 border-b border-stone-100 pb-2">
            {editingEventId ? 'Editar Configurações da Galeria' : 'Criar Nova Galeria de Seleção'}
          </h3>

          {/* Dados Gerais da Galeria */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-400 mb-1">
                Título da Galeria / Ensaio
              </label>
              <input
                type="text"
                required
                value={galleryForm.titulo}
                onChange={(e) => setGalleryForm({ ...galleryForm, titulo: e.target.value })}
                placeholder="Ex: Ensaio de Família - Silva"
                className="w-full px-4 py-2 border border-stone-200 rounded text-sm focus:outline-none focus:border-stone-900 bg-stone-50/30"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-400">
                  Tipo de Galeria
                </label>
                <button
                  type="button"
                  onClick={() => setShowGalleryCategoryModal(true)}
                  className="text-[9px] text-stone-500 hover:text-stone-900 font-bold uppercase tracking-wider hover:underline cursor-pointer"
                >
                  + Gerenciar
                </button>
              </div>
              <select
                required
                value={tipoGaleria}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setTipoGaleria(nextCat);
                  if (!editingEventId && !eventoAnualTouched) {
                    setEventoAnual(String(nextCat).toLowerCase().trim() === 'infantil');
                  }
                }}
                className="w-full px-4 py-2 border border-stone-200 rounded text-sm focus:outline-none focus:border-stone-900 bg-white cursor-pointer"
              >
                {tipoGaleria && !categoriasGaleria.some(c => c.toLowerCase() === String(tipoGaleria).toLowerCase()) && (
                  <option value={tipoGaleria}>{tipoGaleria}</option>
                )}
                {categoriasGaleria.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Vínculo de Cliente Inline */}
          <div className="p-4 border border-stone-200 rounded-lg bg-stone-50/30 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-150 pb-2.5 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Vincular Cliente</span>
              
              {/* Toggle de Modo Cliente */}
              <div className="grid grid-cols-2 sm:flex bg-stone-100 p-1 sm:p-0.5 rounded-lg sm:rounded border border-stone-200/60 text-[9px] font-bold gap-1 sm:gap-0.5 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setClientMode('none')}
                  className={`col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1 min-h-[34px] sm:min-h-0 px-3 py-1.5 sm:py-1 rounded-md sm:rounded transition-all uppercase ${
                    clientMode === 'none' ? 'bg-purple-700 text-white shadow-sm' : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <span>✨ Sem Cliente (Autocadastro)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setClientMode('existing')}
                  className={`inline-flex items-center justify-center min-h-[34px] sm:min-h-0 px-3 py-1.5 sm:py-1 rounded-md sm:rounded transition-all uppercase ${
                    clientMode === 'existing' ? 'bg-stone-900 text-white shadow-sm' : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Existente
                </button>
                <button
                  type="button"
                  onClick={() => setClientMode('new')}
                  className={`inline-flex items-center justify-center min-h-[34px] sm:min-h-0 px-3 py-1.5 sm:py-1 rounded-md sm:rounded transition-all uppercase ${
                    clientMode === 'new' ? 'bg-stone-900 text-white shadow-sm' : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Novo Cadastro
                </button>
              </div>
            </div>

            {/* Modo 0: Sem Cliente Inicial (Autocadastro) — resumo compacto + popup ao passar o mouse / tocar */}
            {clientMode === 'none' && (
              <div className="relative flex items-center justify-between gap-2 px-3 py-2 bg-purple-50/70 border border-purple-200/80 rounded-lg">
                <span className="text-[11px] font-semibold text-purple-900 flex items-center gap-1.5">
                  <span>✨</span>
                  <span>Galeria aberta para autocadastro</span>
                </span>
                <div
                  className="relative group flex-shrink-0"
                  onMouseEnter={() => setShowAutoRegisterInfo(true)}
                  onMouseLeave={() => setShowAutoRegisterInfo(false)}
                >
                  <button
                    type="button"
                    onClick={() => setShowAutoRegisterInfo((prev) => !prev)}
                    aria-label="Como funciona o autocadastro"
                    className="w-5 h-5 rounded-full bg-purple-200/80 hover:bg-purple-300 text-purple-900 text-[10px] font-extrabold flex items-center justify-center transition-colors cursor-pointer"
                  >
                    ?
                  </button>
                  {showAutoRegisterInfo && (
                    <div className="absolute right-0 bottom-full mb-2 z-30 w-72 sm:w-80 p-3 bg-stone-900 text-stone-100 rounded-xl shadow-xl border border-stone-700 text-[10.5px] leading-relaxed space-y-1.5 animate-fade-in">
                      <div className="font-bold text-purple-300 text-[11px]">
                        ✨ Galeria Aberta para Autocadastro de Clientes
                      </div>
                      <p>
                        Nenhum cliente precisa ser vinculado agora. Ao salvar esta galeria, você receberá um <strong className="text-white">Link Geral da Galeria</strong> para compartilhar com seus clientes ou convidados (via WhatsApp, grupos ou redes sociais).
                      </p>
                      <p className="text-stone-300">
                        Cada pessoa que acessar o link poderá fazer um <strong className="text-white">autocadastro rápido</strong> (Nome, E-mail e WhatsApp) e escolher suas fotos de forma totalmente individual e segura.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Modo 1: Cliente Existente (Dropdown) */}
            {clientMode === 'existing' && (
              <div className="space-y-3">
                {clientes.length === 0 ? (
                  <p className="text-xs text-amber-600 bg-amber-50 p-2.5 rounded border border-amber-200">
                    Nenhum cliente cadastrado. Selecione "Novo Cadastro" para criar na hora!
                  </p>
                ) : (
                  <SearchableClientSelect
                    clients={clientes}
                    value={galleryForm.id_cliente}
                    onChange={(clientId) => setGalleryForm({ ...galleryForm, id_cliente: clientId })}
                    required={clientMode === 'existing'}
                    placeholder="Digite o nome, e-mail ou WhatsApp para procurar..."
                  />
                )}

                {(() => {
                  const selectedClientObject = clientes.find((c) => c.id === galleryForm.id_cliente);
                  const showPasswordInput = acessoRestrito && selectedClientObject && !selectedClientObject.senha;
                  
                  if (!showPasswordInput) return null;
                  
                  return (
                    <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg animate-fade-in space-y-2">
                      <span className="text-[9px] font-bold text-blue-700 uppercase tracking-widest block">Definir Senha Requerida</span>
                      <p className="text-[10px] text-stone-500 leading-normal">
                        Este cliente existente não possui senha cadastrada. Insira uma senha para habilitar o login restrito.
                      </p>
                      <input
                        type="text"
                        required
                        value={clientForm.senha}
                        onChange={(e) => setClientForm({ ...clientForm, senha: e.target.value })}
                        placeholder="Crie uma senha de acesso"
                        className="w-full px-3 py-1.5 border border-stone-250 rounded text-xs focus:outline-none focus:border-stone-900 bg-white"
                      />
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Modo 2: Criar Cliente Inline */}
            {clientMode === 'new' && (
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 animate-fade-in">
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-400 mb-0.5">Nome</label>
                  <input
                    type="text"
                    required={clientMode === 'new'}
                    value={clientForm.nome}
                    onChange={(e) => setClientForm({ ...clientForm, nome: e.target.value })}
                    placeholder="Nome"
                    className="w-full px-3 py-1.5 border border-stone-200 rounded text-xs focus:outline-none focus:border-stone-900 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-400 mb-0.5">E-mail</label>
                  <input
                    type="email"
                    required={clientMode === 'new'}
                    value={clientForm.email}
                    onChange={(e) => setClientForm({ ...clientForm, email: e.target.value })}
                    placeholder="E-mail"
                    className="w-full px-3 py-1.5 border border-stone-200 rounded text-xs focus:outline-none focus:border-stone-900 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-400 mb-0.5">Telefone</label>
                  <input
                    type="text"
                    required={clientMode === 'new'}
                    value={clientForm.telefone}
                    onChange={(e) => setClientForm({ ...clientForm, telefone: e.target.value })}
                    placeholder="WhatsApp"
                    className="w-full px-3 py-1.5 border border-stone-200 rounded text-xs focus:outline-none focus:border-stone-900 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-400 mb-0.5">
                    Senha {acessoRestrito && <span className="text-red-500 font-bold">*</span>}
                  </label>
                  <input
                    type="text"
                    required={clientMode === 'new' && acessoRestrito}
                    value={clientForm.senha}
                    onChange={(e) => setClientForm({ ...clientForm, senha: e.target.value })}
                    placeholder={acessoRestrito ? "Senha (Obrigatória)" : "Senha (Opcional)"}
                    className="w-full px-3 py-1.5 border border-stone-200 rounded text-xs focus:outline-none focus:border-stone-900 bg-white"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Configurações de Regra de Seleção */}
          <div className="p-4 border border-stone-200 rounded-lg bg-stone-50/30 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-150 pb-2">
              <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Regra de Escolha</span>
              
              {/* Toggle de Tipo de Seleção */}
              <div className="flex bg-stone-100 p-0.5 rounded border border-stone-200/60 text-[9px] font-bold">
                <button
                  type="button"
                  onClick={() => setSelectionType('limited')}
                  className={`px-3 py-1 rounded transition-all uppercase ${
                    selectionType === 'limited' ? 'bg-stone-900 text-white shadow-sm' : 'text-stone-400 hover:text-stone-700'
                  }`}
                >
                  Limitada
                </button>
                <button
                  type="button"
                  onClick={() => setSelectionType('free')}
                  className={`px-3 py-1 rounded transition-all uppercase ${
                    selectionType === 'free' ? 'bg-stone-900 text-white shadow-sm' : 'text-stone-400 hover:text-stone-700'
                  }`}
                >
                  Seleção Livre
                </button>
              </div>
            </div>

            {/* Modo Limitado */}
            {selectionType === 'limited' && (
              <div className="space-y-4 animate-fade-in">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-400 mb-1">
                      Limite de Fotos <span className="text-[9px] text-stone-400 font-normal lowercase">(0 = todas pagas)</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      onWheel={(e) => e.currentTarget.blur()}
                      required={selectionType === 'limited'}
                      value={galleryForm.limite_fotos}
                      onChange={(e) => setGalleryForm({ ...galleryForm, limite_fotos: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0) })}
                      className="w-full px-4 py-2 border border-stone-200 rounded text-sm focus:outline-none focus:border-stone-900 bg-white"
                    />
                  </div>

                  <div className="flex items-center pt-5">
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={permitirExtras}
                        onChange={(e) => setPermitirExtras(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-8 h-4 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-stone-400 after:rounded-full after:h-2.5 after:w-2.5 after:transition-all peer-checked:bg-stone-900 peer-checked:after:bg-white"></div>
                      <span className="ml-2 text-xs font-bold text-stone-750 uppercase tracking-widest">Permitir Fotos Extras</span>
                    </label>
                  </div>
                </div>

                {permitirExtras && (
                  <div className="max-w-xs animate-fade-in">
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-400 mb-1">
                      Valor por Foto Extra (R$ - Opcional)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      onWheel={(e) => e.currentTarget.blur()}
                      value={valorFotoExtra}
                      onChange={(e) => setValorFotoExtra(e.target.value)}
                      placeholder="Ex: 15.00"
                      className="w-full px-4 py-2 border border-stone-200 rounded text-sm focus:outline-none focus:border-stone-900 bg-white"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Modo Seleção Livre */}
            {selectionType === 'free' && (
              <p className="text-xs text-stone-500 italic animate-fade-in leading-relaxed">
                * O cliente poderá selecionar quantas fotos quiser da galeria, sem barreiras de limite ou avisos de excedentes.
              </p>
            )}

            {/* Permissão de Downloads e Regras de Segurança (Lista organizada e alinhada) */}
            <div className="border-t border-stone-150 pt-3.5 mt-3 space-y-2.5">
              {/* Permitir Download */}
              <label className="flex items-center justify-between gap-3 p-3 bg-white border border-stone-200/80 rounded-lg cursor-pointer hover:border-stone-300 transition-colors">
                <div className="min-w-0">
                  <span className="block text-[11px] font-bold text-stone-800 uppercase tracking-wider">Permitir Download</span>
                  <span className="block text-[10px] text-stone-500 leading-tight mt-0.5">
                    Libera o botão de baixar fotos para o cliente na galeria.
                  </span>
                </div>
                <div className="relative inline-flex items-center flex-shrink-0">
                  <input
                    type="checkbox"
                    checked={permitirDownload}
                    onChange={(e) => setPermitirDownload(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-stone-400 after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-stone-900 peer-checked:after:bg-white"></div>
                </div>
              </label>

              {/* Exigir Login e Senha */}
              <label className="flex items-center justify-between gap-3 p-3 bg-white border border-stone-200/80 rounded-lg cursor-pointer hover:border-stone-300 transition-colors">
                <div className="min-w-0">
                  <span className="block text-[11px] font-bold text-stone-800 uppercase tracking-wider">Exigir Login e Senha</span>
                  <span className="block text-[10px] text-stone-500 leading-tight mt-0.5">
                    Protege a galeria exigindo e-mail e senha para visualizar as fotos.
                  </span>
                </div>
                <div className="relative inline-flex items-center flex-shrink-0">
                  <input
                    type="checkbox"
                    checked={acessoRestrito}
                    onChange={(e) => setAcessoRestrito(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-stone-400 after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-stone-900 peer-checked:after:bg-white"></div>
                </div>
              </label>

              {/* Permitir Auto-Cadastro de Clientes */}
              <label className="flex items-center justify-between gap-3 p-3 bg-white border border-stone-200/80 rounded-lg cursor-pointer hover:border-stone-300 transition-colors">
                <div className="min-w-0">
                  <span className="block text-[11px] font-bold text-stone-800 uppercase tracking-wider">Permitir Auto-Cadastro de Clientes</span>
                  <span className="block text-[10px] text-stone-500 leading-tight mt-0.5">
                    Permite que convidados façam cadastro rápido (Nome, E-mail e Telefone) via link direto.
                  </span>
                </div>
                <div className="relative inline-flex items-center flex-shrink-0">
                  <input
                    type="checkbox"
                    checked={permitirAutoCadastro}
                    onChange={(e) => setPermitirAutoCadastro(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-stone-400 after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-stone-900 peer-checked:after:bg-white"></div>
                </div>
              </label>

              {/* Travar Fotos ao Reabrir */}
              <label className="flex items-center justify-between gap-3 p-3 bg-white border border-stone-200/80 rounded-lg cursor-pointer hover:border-stone-300 transition-colors">
                <div className="min-w-0">
                  <span className="block text-[11px] font-bold text-stone-800 uppercase tracking-wider">Travar Fotos ao Reabrir</span>
                  <span className="block text-[10px] text-stone-500 leading-tight mt-0.5">
                    Ao reabrir uma seleção finalizada, impede desmarcar fotos já escolhidas (só permite adicionar novas).
                  </span>
                </div>
                <div className="relative inline-flex items-center flex-shrink-0">
                  <input
                    type="checkbox"
                    checked={travarFotosFinalizadas}
                    onChange={(e) => setTravarFotosFinalizadas(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-stone-400 after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-stone-900 peer-checked:after:bg-white"></div>
                </div>
              </label>

              {/* Modo Turma / Formatura */}
              <label className="flex items-center justify-between gap-3 p-3 bg-indigo-50/40 border border-indigo-200/80 rounded-lg cursor-pointer hover:border-indigo-300 transition-colors">
                <div className="min-w-0">
                  <span className="block text-[11px] font-bold text-indigo-900 uppercase tracking-wider">🎓 Modo Turma / Formatura</span>
                  <span className="block text-[10px] text-stone-600 leading-tight mt-0.5">
                    Visão privada por aluno (+ fotos gerais da turma), carômetro facial e distribuição automática em lote.
                  </span>
                </div>
                <div className="relative inline-flex items-center flex-shrink-0">
                  <input
                    type="checkbox"
                    checked={modoTurma}
                    onChange={(e) => setModoTurma(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-stone-400 after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-indigo-700 peer-checked:after:bg-white"></div>
                </div>
              </label>

              {/* Incluir Escolha de Álbum */}
              <div className="p-3 bg-amber-50/40 border border-amber-200/80 rounded-lg space-y-2.5">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div className="min-w-0">
                    <span className="block text-[11px] font-bold text-amber-900 uppercase tracking-wider">📖 Incluir Escolha de Álbum (2ª Etapa)</span>
                    <span className="block text-[10px] text-stone-600 leading-tight mt-0.5">
                      Após concluir a seleção, libera a escolha das fotos do álbum com cobrança de excedentes via PIX.
                    </span>
                  </div>
                  <div className="relative inline-flex items-center flex-shrink-0">
                    <input
                      type="checkbox"
                      checked={albumHabilitado}
                      onChange={(e) => setAlbumHabilitado(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-stone-400 after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-amber-600 peer-checked:after:bg-white"></div>
                  </div>
                </label>

                {albumHabilitado && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-amber-200/70 animate-fade-in">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-500 mb-1">
                        Limite de Fotos do Álbum
                      </label>
                      <input
                        type="number"
                        min="1"
                        onWheel={(e) => e.currentTarget.blur()}
                        value={limiteFotosAlbum}
                        onChange={(e) => setLimiteFotosAlbum(e.target.value)}
                        placeholder="Ex: 60"
                        className="w-full px-3.5 py-2 border border-amber-200 rounded text-sm focus:outline-none focus:border-amber-600 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-500 mb-1">
                        Valor por Foto Extra do Álbum (R$)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        onWheel={(e) => e.currentTarget.blur()}
                        value={valorFotoExtraAlbum}
                        onChange={(e) => setValorFotoExtraAlbum(e.target.value)}
                        placeholder={valorFotoExtra ? `Padrão: R$ ${valorFotoExtra}` : 'Ex: 15.00'}
                        className="w-full px-3.5 py-2 border border-amber-200 rounded text-sm focus:outline-none focus:border-amber-600 bg-white"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Configurações de Categorias de Fotos */}
          <div className="p-4 border border-stone-200 rounded-lg bg-stone-50/30 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-150 pb-2">
              <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Categorias de Fotos</span>
              <span className="text-[9px] text-stone-400 uppercase font-semibold">Abas da Galeria</span>
            </div>

            <div className="space-y-3">
              {/* Lista de tags/categorias */}
              <div className="flex flex-wrap gap-1.5">
                {categoriasFotos.map((cat, index) => (
                  <span 
                    key={index} 
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-stone-900 text-white rounded text-[10px] font-bold uppercase tracking-wider shadow-sm"
                  >
                    {cat}
                    <button
                      type="button"
                      onClick={() => {
                        setCategoriasFotos(categoriasFotos.filter((_, i) => i !== index));
                      }}
                      className="text-stone-300 hover:text-white font-bold ml-1 focus:outline-none"
                    >
                      &times;
                    </button>
                  </span>
                ))}
              </div>

              {/* Input para adicionar nova categoria */}
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Nova Categoria (Ex: Pré-wedding)"
                  id="new-category-input"
                  className="flex-grow px-3 py-1.5 border border-stone-200 rounded text-xs focus:outline-none focus:border-stone-900 bg-white"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const val = e.target.value.trim();
                      if (val && !categoriasFotos.includes(val)) {
                        setCategoriasFotos([...categoriasFotos, val]);
                        e.target.value = '';
                      }
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const input = document.getElementById('new-category-input');
                    const val = input.value.trim();
                    if (val && !categoriasFotos.includes(val)) {
                      setCategoriasFotos([...categoriasFotos, val]);
                      input.value = '';
                    }
                  }}
                  className="px-4 py-1.5 bg-stone-900 hover:bg-stone-850 text-white rounded text-xs font-bold uppercase tracking-widest transition-colors shadow"
                >
                  Adicionar
                </button>
              </div>

              {/* Sugestões rápidas de categorias/pastas frequentes */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[9px] uppercase tracking-wider text-stone-400 font-bold">Sugestões:</span>
                {['Destaques', 'Geral', 'Preparativos', 'Cerimônia', 'Recepção', 'Ensaio'].map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onClick={() => {
                      if (!categoriasFotos.some(c => c.toLowerCase() === sug.toLowerCase())) {
                        setCategoriasFotos([...categoriasFotos, sug]);
                      }
                    }}
                    className={`text-[8.5px] uppercase tracking-wider px-2 py-0.5 rounded border transition-colors ${
                      categoriasFotos.some(c => c.toLowerCase() === sug.toLowerCase())
                        ? 'bg-stone-100 text-stone-400 border-stone-200 cursor-default opacity-60'
                        : 'bg-white hover:bg-stone-100 text-stone-700 border-stone-300 shadow-2xs cursor-pointer'
                    }`}
                  >
                    + {sug}
                  </button>
                ))}
              </div>

              <p className="text-[9.5px] text-stone-400 leading-normal">
                * Digite o nome da categoria ou clique nas sugestões acima. As fotos vinculadas a essas pastas aparecerão organizadas como filtros para os clientes selecionarem com facilidade.
              </p>
            </div>
          </div>

          {/* Configurações de Marca D'água */}
          <div className="p-4 border border-stone-200 rounded-lg bg-stone-50/30 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-150 pb-2">
              <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Proteção de Imagem</span>
              
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={marcaDaguaAtiva}
                  onChange={(e) => setMarcaDaguaAtiva(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-8 h-4 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-stone-400 after:rounded-full after:h-2.5 after:w-2.5 after:transition-all peer-checked:bg-stone-900 peer-checked:after:bg-white"></div>
                <span className="ml-2 text-xs font-bold text-stone-750 uppercase tracking-widest">Marca D'água</span>
              </label>
            </div>

            {marcaDaguaAtiva && (
              <div className="space-y-4 animate-fade-in">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-400 mb-1">
                      Texto da Marca D'água
                    </label>
                    <input
                      type="text"
                      required={marcaDaguaAtiva}
                      value={marcaDaguaTexto}
                      onChange={(e) => setMarcaDaguaTexto(e.target.value)}
                      placeholder="Ex: WILKSON FOTOGRAFIAS"
                      className="w-full px-4 py-2 border border-stone-200 rounded text-sm focus:outline-none focus:border-stone-900 bg-white"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-400">
                        Opacidade
                      </label>
                      <span className="text-xs font-bold text-stone-800">{marcaDaguaOpacidade}%</span>
                    </div>
                    <div className="flex items-center gap-3 pt-1.5">
                      <input
                        type="range"
                        min="10"
                        max="100"
                        step="5"
                        value={marcaDaguaOpacidade}
                        onChange={(e) => setMarcaDaguaOpacidade(parseInt(e.target.value))}
                        className="w-full accent-stone-900 h-1 bg-stone-200 border border-stone-300 rounded-lg appearance-none cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Seletor do Estilo da Marca D'água */}
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-400 mb-1.5">
                    Cobertura da Marca D'água
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {[
                      { id: 'leve', label: '🟢 Leve (Padrão)', desc: 'Linhas em X central + texto' },
                      { id: 'media', label: '🟡 Média', desc: 'X central + pontilhados adicionais' },
                      { id: 'pesada', label: '🔴 Pesada', desc: 'Grade em losangos (segurança máxima)' }
                    ].map((style) => (
                      <button
                        type="button"
                        key={style.id}
                        onClick={() => setMarcaDaguaEstilo(style.id)}
                        className={`p-2 border rounded-lg text-left transition-all ${
                          marcaDaguaEstilo === style.id
                            ? 'border-stone-900 bg-stone-50 ring-1 ring-stone-900'
                            : 'border-stone-200 bg-white hover:bg-stone-50/50'
                        }`}
                      >
                        <div className="text-[10px] font-bold text-stone-850">{style.label}</div>
                        <div className="text-[8.5px] text-stone-400 font-medium leading-tight mt-0.5">{style.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap gap-6 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={marcaDaguaMiniaturas}
                      onChange={(e) => setMarcaDaguaMiniaturas(e.target.checked)}
                      className="rounded border-stone-300 text-stone-900 focus:ring-stone-900"
                    />
                    <span className="text-xs text-stone-700 font-semibold uppercase tracking-wider">Aplicar nas Miniaturas</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={marcaDaguaExpandida}
                      onChange={(e) => setMarcaDaguaExpandida(e.target.checked)}
                      className="rounded border-stone-300 text-stone-900 focus:ring-stone-900"
                    />
                    <span className="text-xs text-stone-700 font-semibold uppercase tracking-wider">Aplicar na Foto Expandida</span>
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Prazo Limite */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-400 mb-1">
              Prazo Limite
            </label>
            <input
              type="date"
              required
              value={galleryForm.data}
              onChange={(e) => setGalleryForm({ ...galleryForm, data: e.target.value })}
              className="w-full px-4 py-2 border border-stone-200 rounded text-sm focus:outline-none focus:border-stone-900 bg-stone-50/30 cursor-pointer"
            />
          </div>

          {/* Evento Recorrente Anual (Promoção ~30 dias antes) */}
          <div className="p-3.5 border border-rose-200/80 rounded-lg bg-rose-50/40 space-y-2.5">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={eventoAnual}
                onChange={(e) => {
                  setEventoAnual(e.target.checked);
                  setEventoAnualTouched(true);
                }}
                className="mt-0.5 rounded border-rose-300 text-rose-700 focus:ring-rose-600"
              />
              <div>
                <span className="block text-xs font-bold text-stone-900">
                  🔁 Evento recorrente anual (avisar para promoção ~30 dias antes)
                </span>
                <span className="block text-[11px] text-stone-600 mt-0.5">
                  Ideal para festas infantis, aniversários, ensaios anuais ou eventos que se repetem todo ano. Vem marcado automaticamente na categoria Infantil.
                </span>
              </div>
            </label>

            {eventoAnual && (
              <div className="pt-1 pl-6">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-500 mb-1">
                  Data de Referência do Evento (opcional)
                </label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <input
                    type="date"
                    value={dataReferenciaAnual}
                    onChange={(e) => setDataReferenciaAnual(e.target.value)}
                    className="w-full sm:w-56 px-3 py-1.5 border border-stone-200 rounded text-sm focus:outline-none focus:border-stone-900 bg-white cursor-pointer"
                  />
                  {dataReferenciaAnual && (
                    <button
                      type="button"
                      onClick={() => setDataReferenciaAnual('')}
                      className="text-[10px] font-bold uppercase tracking-wider text-stone-500 hover:text-stone-900 underline self-start sm:self-center"
                    >
                      Usar data da galeria
                    </button>
                  )}
                </div>
                <p className="text-[10px] text-stone-500 mt-1">
                  Se deixar em branco, o sistema usa automaticamente a data da galeria ({galleryForm.data || 'não definida'}). Preencha aqui apenas se a data real da festa/aniversário for diferente.
                </p>
              </div>
            )}
          </div>

          <div className="pt-2 flex gap-3">
            <button
              type="button"
              onClick={() => {
                setEditingEventId(null);
                setGalleryForm({ titulo: '', id_cliente: '', data: '', limite_fotos: 25 });
                setClientMode('none');
                setSelectionType('limited');
                setPermitirExtras(false);
                setValorFotoExtra('');
                setMarcaDaguaAtiva(true);
                setMarcaDaguaTexto('WILKSON FOTOGRAFIAS');
                setMarcaDaguaOpacidade(30);
                setMarcaDaguaMiniaturas(true);
                setMarcaDaguaExpandida(true);
                setMarcaDaguaEstilo('leve');
                setTipoGaleria(categoriasGaleria[0] || 'Ensaios');
                setPermitirDownload(true);
                setAcessoRestrito(false);
                setAlbumHabilitado(false);
                setLimiteFotosAlbum('40');
                setValorFotoExtraAlbum('');
                setActiveSubTab('overview');
              }}
              className="w-1/2 py-2 border border-stone-200 text-stone-500 rounded text-xs font-bold uppercase tracking-widest hover:bg-stone-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={clientMode === 'existing' && clientes.length === 0}
              className={`w-1/2 py-2 text-white rounded text-xs font-bold uppercase tracking-widest transition-all shadow-sm ${
                clientMode === 'existing' && clientes.length === 0
                  ? 'bg-stone-350 cursor-not-allowed border border-stone-300'
                  : 'bg-stone-900 hover:bg-stone-850'
              }`}
            >
              {editingEventId ? 'Salvar Alterações' : 'Criar Galeria'}
            </button>
          </div>
        </form>
      )}

      {/* Sub-tab: Configuração de Mensagem Padrão */}
      {activeSubTab === 'template' && (
        <div className="animate-scale-in space-y-5">
          {/* Seletor entre Mensagem Individual e Mensagem de Autocadastro */}
          <div className="grid grid-cols-2 sm:inline-flex gap-1.5 bg-stone-100 p-1 rounded-xl border border-stone-200/80 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setTemplateEditorTab('cliente')}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
                templateEditorTab === 'cliente'
                  ? 'bg-stone-900 text-white shadow-sm'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <span>👤 Individual (Cliente)</span>
            </button>
            <button
              type="button"
              onClick={() => setTemplateEditorTab('autocadastro')}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
                templateEditorTab === 'autocadastro'
                  ? 'bg-purple-700 text-white shadow-sm'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <span>🔗 Autocadastro (Link Geral)</span>
            </button>
          </div>

          <div className="flex flex-col md:flex-row items-start md:items-center justify-between border-b border-stone-150 pb-4 gap-4">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">
                {templateEditorTab === 'autocadastro' ? 'Link Geral de Autocadastro' : 'Comunicação com Clientes'}
              </span>
              <h3 className="font-serif-editorial text-lg text-stone-900 mt-0.5">
                {templateEditorTab === 'autocadastro'
                  ? 'Mensagem Padrão — Link de Autocadastro'
                  : 'Mensagem Padrão — Cliente Individual'}
              </h3>
              <p className="text-[11px] text-stone-500 mt-1">
                {templateEditorTab === 'autocadastro'
                  ? 'Texto padrão enviado ao compartilhar o Link Geral da Galeria (grupos, convidados e autocadastro).'
                  : 'Configure o texto padrão utilizado ao compartilhar galerias de prova diretamente para um cliente.'}
              </p>
            </div>
            <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  if (templateEditorTab === 'autocadastro') {
                    setTempAutoTemplate(DEFAULT_AUTOREGISTER_TEMPLATE);
                  } else {
                    setTempTemplate(DEFAULT_SYSTEM_TEMPLATE);
                  }
                }}
                className="px-3.5 py-2 border border-stone-200 text-stone-600 hover:text-stone-900 hover:bg-stone-50 rounded-lg sm:rounded text-[9.5px] font-bold uppercase tracking-widest transition-all text-center"
                title="Restaurar o modelo original de fábrica"
              >
                Restaurar Padrão
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    if (templateEditorTab === 'autocadastro') {
                      if (onSaveTemplateAutocadastro) {
                        await onSaveTemplateAutocadastro(tempAutoTemplate);
                        showAdminToast('Mensagem de autocadastro salva na nuvem!', 'success');
                      }
                    } else if (onSaveTemplateMensagem) {
                      await onSaveTemplateMensagem(tempTemplate);
                      showAdminToast('Mensagem padrão salva na nuvem!', 'success');
                    }
                  } catch (err) {
                    alert("Erro ao salvar modelo: " + err.message);
                  }
                }}
                className="px-4 py-2 bg-stone-900 hover:bg-stone-850 text-white rounded-lg sm:rounded text-[9.5px] font-bold uppercase tracking-widest transition-all shadow-sm flex items-center justify-center gap-1.5"
              >
                <span>💾 Salvar Mensagem</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Editor de Texto e Tags */}
            <div className="lg:col-span-7 space-y-4">
              <div className="bg-white border border-stone-200 rounded-xl p-5 shadow-2xs space-y-4">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-stone-500">
                    {templateEditorTab === 'autocadastro' ? 'Texto do Modelo (Autocadastro)' : 'Texto do Modelo (Template)'}
                  </label>
                  <span className="text-[9px] text-stone-400 font-medium">
                    Salvo no Firebase e sincronizado
                  </span>
                </div>

                <textarea
                  rows="12"
                  value={templateEditorTab === 'autocadastro' ? tempAutoTemplate : tempTemplate}
                  onChange={(e) => {
                    if (templateEditorTab === 'autocadastro') {
                      setTempAutoTemplate(e.target.value);
                    } else {
                      setTempTemplate(e.target.value);
                    }
                  }}
                  placeholder="Escreva a mensagem aqui..."
                  className="w-full p-3.5 border border-stone-250 rounded-lg text-xs font-mono focus:outline-none focus:border-stone-900 bg-stone-50/20 resize-y leading-relaxed text-stone-800"
                />

                {/* Tags Disponíveis */}
                <div>
                  <span className="block text-[9px] font-bold uppercase tracking-widest text-stone-400 mb-2">
                    Clique em uma tag para inseri-la no modelo:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(templateEditorTab === 'autocadastro'
                      ? [
                          { tag: '{titulo}', desc: 'Título da Galeria' },
                          { tag: '{link}', desc: 'Link Geral (Autocadastro)' },
                          { tag: '{prazo}', desc: 'Data Limite' },
                          { tag: '{observacoes}', desc: 'Observações Opcionais' }
                        ]
                      : [
                          { tag: '{nome}', desc: 'Nome do Cliente' },
                          { tag: '{titulo}', desc: 'Título da Galeria' },
                          { tag: '{prazo}', desc: 'Data Limite' },
                          { tag: '{link}', desc: 'Link de Acesso Individual' },
                          { tag: '{email}', desc: 'E-mail do Cliente' },
                          { tag: '{senha}', desc: 'Senha de Acesso' },
                          { tag: '{observacoes}', desc: 'Observações Opcionais' }
                        ]
                    ).map(({ tag, desc }) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          const setter = templateEditorTab === 'autocadastro' ? setTempAutoTemplate : setTempTemplate;
                          setter(prev => prev + (prev.endsWith('\n') || prev.endsWith(' ') || prev.length === 0 ? '' : ' ') + tag);
                        }}
                        className="group flex items-center gap-1 px-2.5 py-1.5 bg-stone-100 hover:bg-stone-200/80 border border-stone-200 rounded text-left transition-all"
                        title={`Inserir ${tag} (${desc})`}
                      >
                        <code className="text-stone-900 font-mono text-[10px] font-bold">{tag}</code>
                        <span className="text-[9px] text-stone-500 group-hover:text-stone-700">({desc})</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-3 bg-stone-50 border border-stone-200/60 rounded-lg text-[10px] text-stone-500 space-y-1">
                  <p className="font-bold uppercase tracking-wider text-[8px] text-stone-600">
                    {templateEditorTab === 'autocadastro' ? '🔗 Link Geral (Autocadastro):' : '💡 Links Independentes de Clientes:'}
                  </p>
                  <p>
                    {templateEditorTab === 'autocadastro'
                      ? <>A tag <code className="text-stone-800 font-mono font-bold">{`{link}`}</code> gera o link geral da galeria (sem cliente fixo), ideal para grupos de WhatsApp ou envio em massa com autocadastro.</>
                      : <>A tag <code className="text-stone-800 font-mono font-bold">{`{link}`}</code> gera o link exclusivo com os parâmetros do cliente selecionado, garantindo acesso direto e independente aos clientes vinculados à mesma galeria.</>}
                  </p>
                </div>
              </div>
            </div>

            {/* Live Preview estilo WhatsApp */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-[#EFEAE2] border border-stone-300 rounded-xl p-4 shadow-sm flex flex-col h-full min-h-[420px]">
                <div className="flex items-center gap-2 pb-3 mb-3 border-b border-stone-300/60">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block animate-pulse"></span>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-stone-700">
                    {templateEditorTab === 'autocadastro' ? 'Pré-visualização (Autocadastro)' : 'Pré-visualização do Cliente'}
                  </span>
                  <span className="ml-auto text-[9px] font-semibold text-stone-500 bg-white/70 px-2 py-0.5 rounded border border-stone-200">
                    Simulação WhatsApp
                  </span>
                </div>

                <div className="flex-1 flex flex-col justify-start">
                  <div className="bg-white rounded-lg p-4 shadow-xs border border-stone-200/50 max-w-full space-y-2 relative">
                    <div className="text-xs text-stone-800 font-sans whitespace-pre-wrap leading-relaxed break-words">
                      {templateEditorTab === 'autocadastro'
                        ? getCompiledAutoRegisterMessage(
                            { titulo: 'PREMIAÇÃO COC 2026', data: '2026-12-15', token: 'premiacao-coc-2026-5098' },
                            { prazo: '2026-12-15', observacoes: '' },
                            tempAutoTemplate || null
                          )
                        : getCompiledMessage(
                            { titulo: 'Casamento Marina & Lucas', data: '2026-12-15', token: 'exemplo-galeria', acesso_restrito: true },
                            { id: 'cli_123', nome: 'Marina Silva', email: 'marina@email.com', senha: '123' },
                            { prazo: '2026-12-15', observacoes: '' },
                            tempTemplate || null
                          )}
                    </div>
                    <div className="flex justify-end pt-1">
                      <span className="text-[9px] text-stone-400 font-mono">14:30 ✓✓</span>
                    </div>
                  </div>
                </div>

                <div className="pt-3 mt-3 border-t border-stone-300/60 text-center">
                  <p className="text-[9px] text-stone-600 font-medium">
                    Esta prévia demonstra em tempo real exatamente o que o cliente verá no WhatsApp ou e-mail.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab: Pagamento PIX Automático (Mercado Pago) */}
      {activeSubTab === 'pagamento' && (
        <Suspense
          fallback={
            <div className="py-16 flex flex-col items-center justify-center text-stone-500 gap-2.5">
              <div className="w-6 h-6 border-2 border-stone-300 border-t-stone-800 rounded-full animate-spin" />
              <span className="text-[10px] uppercase tracking-widest font-semibold">Carregando módulo de pagamentos...</span>
            </div>
          }
        >
          <PaymentReport
            eventos={eventos}
            clientes={clientes}
            selecoes={selecoes}
            contatoForm={contatoForm}
            setContatoForm={setContatoForm}
            showMercadoPagoToken={showMercadoPagoToken}
            setShowMercadoPagoToken={setShowMercadoPagoToken}
            onSaveContato={onSaveContato}
            onConfirmPayment={onConfirmPayment}
            onSyncMercadoPagoPayments={onSyncMercadoPagoPayments}
          />
        </Suspense>
      )}

      {/* Sub-tab: Histórico / Log de Atividades */}
      {activeSubTab === 'history' && (
        <Suspense
          fallback={
            <div className="py-16 flex flex-col items-center justify-center text-stone-500 gap-2.5">
              <div className="w-6 h-6 border-2 border-stone-300 border-t-stone-800 rounded-full animate-spin" />
              <span className="text-[10px] uppercase tracking-widest font-semibold">Carregando histórico de atividades...</span>
            </div>
          }
        >
          <ActivityHistory
            logs={activityLogs}
            eventos={eventos}
            onDeleteLog={onDeleteActivityLog}
            onClearAllLogs={onClearAllActivityLogs}
          />
        </Suspense>
      )}

      {/* Sub-tab: HDs & Busca de Arquivos na Nuvem */}
      {activeSubTab === 'hds' && (
        <Suspense
          fallback={
            <div className="py-16 flex flex-col items-center justify-center text-stone-500 gap-2.5">
              <div className="w-6 h-6 border-2 border-stone-300 border-t-stone-800 rounded-full animate-spin" />
              <span className="text-[10px] uppercase tracking-widest font-semibold">Carregando buscador de HDs...</span>
            </div>
          }
        >
          <HdArchiveSearch onNotify={showAdminToast} />
        </Suspense>
      )}

      {/* Sub-tab: Provas 3D de Álbuns */}
      {activeSubTab === 'albuns' && (
        <Suspense
          fallback={
            <div className="py-16 flex flex-col items-center justify-center text-stone-500 gap-2.5">
              <div className="w-6 h-6 border-2 border-stone-300 border-t-stone-800 rounded-full animate-spin" />
              <span className="text-[10px] uppercase tracking-widest font-semibold">Carregando provas de álbuns...</span>
            </div>
          }
        >
          <AlbumProofsAdminTab onNotify={showAdminToast} />
        </Suspense>
      )}

      {activeSubTab === 'contratos' && (
        <Suspense
          fallback={
            <div className="py-16 flex flex-col items-center justify-center text-stone-500 gap-2.5">
              <div className="w-6 h-6 border-2 border-stone-300 border-t-stone-800 rounded-full animate-spin" />
              <span className="text-[10px] uppercase tracking-widest font-semibold">Carregando contratos...</span>
            </div>
          }
        >
          <ContractsAdminTab onNotify={showAdminToast} />
        </Suspense>
      )}

      {activeSubTab === 'lembretes' && (
        <Suspense
          fallback={
            <div className="py-16 flex flex-col items-center justify-center text-stone-500 gap-2.5">
              <div className="w-6 h-6 border-2 border-stone-300 border-t-stone-800 rounded-full animate-spin" />
              <span className="text-[10px] uppercase tracking-widest font-semibold">Carregando lembretes automáticos...</span>
            </div>
          }
        >
          <EmailRemindersAdminTab
            onNotify={showAdminToast}
            eventos={eventos}
            clientes={clientes}
            onUpdateEvento={onUpdateEvento}
            onOpenWhatsApp={openWhatsAppSmart}
          />
        </Suspense>
      )}

      {/* Sub-tab 5: Portfólio */}
      {/* Sub-tab 5.5: Conteúdo do Site & SEO (Hero, Sobre, Serviços, Depoimentos, Categorias, SEO & Medição) */}
      {activeSubTab === 'site-content' && (
        <Suspense
          fallback={
            <div className="py-12 text-center text-xs text-stone-500 uppercase tracking-widest">
              Carregando editor de conteúdo...
            </div>
          }
        >
          <SiteContentAdminTab
            contatoForm={contatoForm}
            setContatoForm={setContatoForm}
            onSaveContato={onSaveContato}
            siteAbout={siteAbout}
            onSaveSiteAbout={onSaveSiteAbout}
            siteServices={siteServices}
            onSaveSiteService={onSaveSiteService}
            onDeleteSiteService={onDeleteSiteService}
            siteTestimonials={siteTestimonials}
            onSaveSiteTestimonial={onSaveSiteTestimonial}
            onDeleteSiteTestimonial={onDeleteSiteTestimonial}
            portfolioCategories={portfolioCategories}
            onSavePortfolioCategories={onSavePortfolioCategories}
            portfolio={portfolio}
          />
        </Suspense>
      )}

      {activeSubTab === 'portfolio' && (
        <div className="animate-scale-in space-y-6">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between border-b border-stone-150 pb-4 gap-4">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Banco de Imagens</span>
              <h3 className="font-serif-editorial text-lg text-stone-900 mt-0.5">Gerenciar Portfólio</h3>
              <p className="text-[11px] text-stone-500 mt-1">Selecione uma categoria, suba novas fotos (serão otimizadas) ou remova as existentes.</p>
            </div>

            {/* Categorias Selector (dinâmico, inclui Debutantes e Eventos Escolares) */}
            <div className="flex flex-wrap bg-stone-100 p-0.5 rounded border border-stone-200/60 text-[9px] font-bold gap-0.5">
              {(portfolioCategories && portfolioCategories.length > 0
                ? portfolioCategories
                : DEFAULT_PORTFOLIO_CATEGORIES
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setPortfolioCategoryAdmin(cat.id)}
                  className={`px-3 py-1.5 rounded transition-all uppercase ${
                    portfolioCategoryAdmin === cat.id ? 'bg-stone-900 text-white shadow-sm' : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {/* Upload de Fotos de Portfólio */}
          <div className="p-5 border border-dashed border-stone-200 rounded-xl bg-stone-50/20 text-center relative group hover:bg-stone-50/50 transition-colors">
            <input
              type="file"
              multiple
              accept="image/*"
              onChange={handlePortfolioUpload}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
            <div className="py-6 space-y-3">
              <div className="w-10 h-10 bg-white border border-stone-200 rounded-full flex items-center justify-center mx-auto shadow-sm group-hover:scale-105 transition-transform">
                <svg className="w-5 h-5 text-stone-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/>
                </svg>
              </div>
              <div>
                <p className="text-xs font-bold text-stone-700 uppercase tracking-wider">Arraste ou clique para enviar fotos de Portfólio</p>
                <p className="text-[10px] text-stone-400 mt-1 uppercase tracking-widest">Categoria selecionada: {portfolioCategoryAdmin.toUpperCase()}</p>
              </div>
              <p className="text-[9px] text-stone-400/80 max-w-xs mx-auto uppercase tracking-wide">
                As fotos originais serão redimensionadas e comprimidas automaticamente no envio para manter o carregamento instantâneo.
              </p>
            </div>
          </div>

          {/* Listagem de fotos cadastradas */}
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400 block mb-3">
              Imagens Cadastradas ({portfolio.filter(p => p.category === portfolioCategoryAdmin).length})
            </span>

            {portfolio.filter(p => p.category === portfolioCategoryAdmin).length === 0 ? (
              <div className="text-center py-12 border border-stone-150 rounded-xl bg-stone-50/10 text-stone-450 font-serif-editorial">
                <p className="text-sm">Nenhuma foto cadastrada nesta categoria ainda.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {portfolio
                  .filter((p) => p.category === portfolioCategoryAdmin)
                  .map((photo) => (
                    <div 
                      key={photo.id}
                      className="group relative bg-white border border-stone-200 rounded-lg overflow-hidden shadow-xs hover:shadow-sm transition-all"
                    >
                      <div className="aspect-[4/3] w-full bg-stone-50 overflow-hidden">
                        <img
                          src={photo.url}
                          alt={photo.name}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      </div>
                      
                      {/* Botão de Destaque / Exibir na Vitrine da Home */}
                      <button
                        type="button"
                        onClick={() => {
                          if (onSetPortfolioCover) {
                            onSetPortfolioCover(photo.id);
                          }
                        }}
                        className={`absolute top-2 left-2 border rounded p-1.5 transition-all shadow-xs z-10 ${
                          photo.destaque
                            ? 'bg-amber-500 border-amber-600 text-white'
                            : 'bg-white/90 border-stone-200 text-stone-450 hover:text-amber-650'
                        }`}
                        title="Exibir esta foto na Vitrine de Destaques da Página Inicial"
                      >
                        <svg className="w-3.5 h-3.5" fill={photo.destaque ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.907c.969 0 1.371 1.24.588 1.81l-3.97 2.883a1 1 0 00-.364 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.971-2.883a1 1 0 00-1.17 0l-3.971 2.883c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.364-1.118l-3.97-2.883c-.783-.57-.38-1.81.588-1.81h4.907a1 1 0 00.95-.69l1.519-4.674z"/>
                        </svg>
                      </button>

                      {/* Botão de Banner / Capa do Topo (Hero) */}
                      <button
                        type="button"
                        onClick={() => {
                          if (onSetPortfolioBanner) {
                            onSetPortfolioBanner(photo.id);
                          }
                        }}
                        className={`absolute top-10 left-2 border rounded p-1.5 transition-all shadow-xs z-10 ${
                          photo.banner
                            ? 'bg-blue-600 border-blue-700 text-white'
                            : 'bg-white/90 border-stone-200 text-stone-450 hover:text-blue-650'
                        }`}
                        title="Definir como Imagem de Fundo (Banner) do Topo do Site"
                      >
                        <svg className="w-3.5 h-3.5" fill={photo.banner ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/>
                        </svg>
                      </button>

                      {/* Botão de Excluir */}
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Excluir "${photo.name}" do portfólio?`)) {
                            onDeletePortfolioPhoto(photo.id);
                          }
                        }}
                        className="absolute top-2 right-2 bg-white/90 hover:bg-red-500 hover:text-white border border-stone-200 text-stone-500 rounded p-1.5 transition-all shadow-xs"
                        title="Remover foto do portfólio"
                      >
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-4v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                        </svg>
                      </button>
                      
                      <div className="p-2 border-t border-stone-100 bg-stone-50/50 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] font-semibold text-stone-500 truncate max-w-[120px]">{photo.name}</span>
                          <span className="text-[8px] font-mono text-stone-400 uppercase">{(photo.size / 1024).toFixed(0)} KB</span>
                        </div>
                        <input
                          type="text"
                          defaultValue={photo.alt || ''}
                          placeholder="Texto alternativo (SEO / acessibilidade)"
                          onBlur={(e) => {
                            const nextAlt = e.target.value.trim();
                            if (nextAlt !== (photo.alt || '')) {
                              onUpdatePortfolioPhoto?.(photo.id, { alt: nextAlt });
                            }
                          }}
                          className="w-full px-2 py-1 text-[10px] bg-white border border-stone-200 rounded focus:outline-none focus:border-stone-900"
                        />
                        <select
                          value={photo.focal_point || '50% 25%'}
                          onChange={(e) => onUpdatePortfolioPhoto?.(photo.id, { focal_point: e.target.value })}
                          className="w-full px-2 py-1 text-[9px] bg-white border border-stone-200 rounded text-stone-600 focus:outline-none focus:border-stone-900"
                          title="Ponto focal da foto (evita cortar rostos)"
                        >
                          {FOCAL_POINT_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 6: Casamentos Reais (Histórias) */}
      {activeSubTab === 'real-weddings' && (
        <div className="animate-scale-in space-y-6">
          {isAddingWedding ? (
            <div className="bg-stone-50/45 p-6 rounded-xl border border-stone-200/60 space-y-5">
              <div className="flex items-center justify-between border-b border-stone-200/50 pb-3">
                <h3 className="font-serif-editorial text-lg text-stone-900">Novo Casamento Real</h3>
                <button
                  onClick={() => setIsAddingWedding(false)}
                  className="px-3 py-1.5 border border-stone-200 text-stone-600 hover:text-stone-950 text-[9px] font-bold uppercase tracking-widest rounded bg-white transition-all shadow-2xs"
                >
                  Voltar para Lista
                </button>
              </div>

              <form onSubmit={handleSaveWedding} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Título da História</label>
                    <input
                      type="text"
                      required
                      placeholder="Ex: Casamento no Campo de Amanda & Roberto"
                      value={weddingForm.titulo}
                      onChange={(e) => setWeddingForm({ ...weddingForm, titulo: e.target.value })}
                      className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Local</label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: Fazenda Vila Rica, SP"
                        value={weddingForm.local}
                        onChange={(e) => setWeddingForm({ ...weddingForm, local: e.target.value })}
                        className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Data</label>
                      <input
                        type="date"
                        required
                        value={weddingForm.data}
                        onChange={(e) => setWeddingForm({ ...weddingForm, data: e.target.value })}
                        className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">A História do Casal / Detalhes</label>
                  <textarea
                    required
                    rows="4"
                    placeholder="Conte um pouco sobre como foi o dia, a vibe do casal ou depoimentos..."
                    value={weddingForm.descricao}
                    onChange={(e) => setWeddingForm({ ...weddingForm, descricao: e.target.value })}
                    className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5 p-4 border border-stone-200 rounded-lg bg-white">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400 block">Foto de Capa do Post (1 foto)</label>
                    <input
                      type="file"
                      accept="image/*"
                      required
                      onChange={(e) => setWeddingCoverFile(e.target.files[0])}
                      className="text-xs text-stone-500 file:mr-4 file:py-1.5 file:px-3 file:rounded file:border file:border-stone-200 file:text-[9px] file:font-bold file:uppercase file:tracking-widest file:bg-stone-50 file:text-stone-700 hover:file:bg-stone-100"
                    />
                    {weddingCoverFile && (
                      <p className="text-[9px] text-emerald-600 font-mono uppercase mt-1">Capa Selecionada: {weddingCoverFile.name}</p>
                    )}
                  </div>
                  
                  <div className="space-y-1.5 p-4 border border-stone-200 rounded-lg bg-white">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400 block">Fotos da Galeria (Múltiplas)</label>
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      required
                      onChange={(e) => setWeddingPhotosFiles(Array.from(e.target.files || []))}
                      className="text-xs text-stone-500 file:mr-4 file:py-1.5 file:px-3 file:rounded file:border file:border-stone-200 file:text-[9px] file:font-bold file:uppercase file:tracking-widest file:bg-stone-50 file:text-stone-700 hover:file:bg-stone-100"
                    />
                    {weddingPhotosFiles.length > 0 && (
                      <p className="text-[9px] text-emerald-600 font-mono uppercase mt-1">{weddingPhotosFiles.length} fotos selecionadas</p>
                    )}
                  </div>
                </div>

                <div className="space-y-3 p-4 border border-stone-200 rounded-lg bg-white">
                  <div className="flex items-center justify-between border-b border-stone-100 pb-2">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Ficha Técnica / Fornecedores Parceiros</span>
                    <button
                      type="button"
                      onClick={handleAddFornecedorField}
                      className="px-2 py-1 border border-stone-200 text-stone-600 hover:text-stone-900 text-[8px] font-bold uppercase tracking-widest rounded hover:bg-stone-50 transition-all"
                    >
                      + Adicionar Fornecedor
                    </button>
                  </div>

                  <div className="space-y-2">
                    {weddingForm.fornecedores.map((forn, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="Função (ex: Vestido)"
                          value={forn.funcao}
                          onChange={(e) => handleFornecedorChange(index, 'funcao', e.target.value)}
                          className="flex-1 px-3 py-1.5 border border-stone-200 rounded text-[11px] focus:outline-none"
                        />
                        <input
                          type="text"
                          placeholder="Nome / Empresa"
                          value={forn.nome}
                          onChange={(e) => handleFornecedorChange(index, 'nome', e.target.value)}
                          className="flex-1 px-3 py-1.5 border border-stone-200 rounded text-[11px] focus:outline-none"
                        />
                        <input
                          type="text"
                          placeholder="Instagram (ex: @atelie)"
                          value={forn.instagram}
                          onChange={(e) => handleFornecedorChange(index, 'instagram', e.target.value)}
                          className="flex-1 px-3 py-1.5 border border-stone-200 rounded text-[11px] focus:outline-none"
                        />
                        {weddingForm.fornecedores.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveFornecedorField(index)}
                            className="p-1.5 border border-red-200 hover:bg-red-50 text-red-500 rounded transition-all"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-4v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                            </svg>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={uploadingWedding}
                    className="px-6 py-2.5 bg-stone-900 hover:bg-stone-850 text-white font-sans text-xs font-bold uppercase tracking-widest rounded transition-all shadow-md disabled:bg-stone-300 disabled:cursor-not-allowed flex items-center gap-2"
                  >
                    {uploadingWedding ? (
                      <>
                        <svg className="animate-spin h-3.5 w-3.5 text-white" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/>
                        </svg>
                        Publicando no Site...
                      </>
                    ) : (
                      'Salvar Casamento Real'
                    )}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-stone-200/50 pb-3">
                <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400 block">
                  Histórias Publicadas ({realWeddings.length})
                </span>
                <button
                  onClick={() => {
                    setWeddingForm({
                      titulo: '',
                      descricao: '',
                      local: '',
                      data: '',
                      fornecedores: [{ funcao: '', nome: '', instagram: '' }]
                    });
                    setWeddingCoverFile(null);
                    setWeddingPhotosFiles([]);
                    setIsAddingWedding(true);
                  }}
                  className="px-3.5 py-1.5 bg-stone-900 hover:bg-stone-850 text-white text-[9px] font-bold uppercase tracking-widest rounded transition-all shadow-sm flex items-center gap-1.5"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4"/>
                  </svg>
                  Adicionar História
                </button>
              </div>

              {realWeddings.length === 0 ? (
                <div className="text-center py-16 border border-stone-200 rounded-xl bg-stone-50/15 text-stone-450 font-serif-editorial">
                  <p className="text-sm">Nenhum casamento real publicado ainda.</p>
                  <p className="text-xs text-stone-400 mt-1">Publique histórias inspiradoras com a ficha técnica dos parceiros!</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {realWeddings.map((wed) => (
                    <div key={wed.id} className="bg-white border border-stone-200 rounded-xl overflow-hidden shadow-xs hover:shadow-sm transition-all flex flex-col md:flex-row h-auto md:h-40">
                      <div className="w-full md:w-40 h-32 md:h-full bg-stone-50 flex-shrink-0 overflow-hidden relative">
                        <img src={wed.capa} alt={wed.titulo} className="w-full h-full object-cover" />
                      </div>
                      <div className="p-4 flex-grow flex flex-col justify-between min-w-0">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-[8px] font-bold uppercase tracking-wider text-stone-400 bg-stone-100 px-1.5 py-0.5 rounded">{wed.local}</span>
                            <span className="text-[8px] text-stone-400 font-mono">{wed.data}</span>
                          </div>
                          <h4 className="font-serif-editorial text-sm text-stone-900 mt-1.5 font-light truncate" title={wed.titulo}>{wed.titulo}</h4>
                          <p className="text-[10px] text-stone-400 line-clamp-2 mt-1">{wed.descricao}</p>
                        </div>
                        <div className="flex items-center justify-between border-t border-stone-100 pt-2.5 mt-2">
                          <span className="text-[8px] font-mono uppercase text-stone-400 tracking-wider">
                            {wed.fotos?.length || 0} Fotos • {wed.fornecedores?.length || 0} Parceiros
                          </span>
                          <button
                            onClick={() => {
                              if (confirm(`Deseja excluir permanentemente a história "${wed.titulo}"?`)) {
                                if (onDeleteRealWedding) onDeleteRealWedding(wed.id);
                              }
                            }}
                            className="text-red-550 hover:text-red-700 text-[9px] font-bold uppercase tracking-widest transition-all"
                          >
                            Excluir
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Sub-tab 7: Blog / Dicas */}
      {activeSubTab === 'blog' && (
        <div className="animate-scale-in space-y-6">
          {isAddingBlogPost ? (
            <div className="bg-stone-50/45 p-6 rounded-xl border border-stone-200/60 space-y-5">
              <div className="flex items-center justify-between border-b border-stone-200/50 pb-3">
                <h3 className="font-serif-editorial text-lg text-stone-900">Novo Artigo de Dicas</h3>
                <button
                  onClick={() => setIsAddingBlogPost(false)}
                  className="px-3 py-1.5 border border-stone-200 text-stone-600 hover:text-stone-950 text-[9px] font-bold uppercase tracking-widest rounded bg-white transition-all shadow-2xs"
                >
                  Voltar para Lista
                </button>
              </div>

              <form onSubmit={handleSaveBlogPost} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2 space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Título do Artigo</label>
                    <input
                      type="text"
                      required
                      placeholder="Ex: Como escolher o look para o Ensaio Pré-Wedding"
                      value={blogPostForm.titulo}
                      onChange={(e) => setBlogPostForm({ ...blogPostForm, titulo: e.target.value })}
                      className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Categoria</label>
                    <select
                      value={blogPostForm.categoria}
                      onChange={(e) => setBlogPostForm({ ...blogPostForm, categoria: e.target.value })}
                      className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none bg-white"
                    >
                      <option value="Dicas de Planejamento">Dicas de Planejamento</option>
                      <option value="Ideias de Looks">Ideias de Looks</option>
                      <option value="Escolha do Local">Escolha do Local</option>
                      <option value="Geral">Geral</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5 p-4 border border-stone-200 rounded-lg bg-white max-w-md">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400 block">Foto de Capa do Artigo (1 foto)</label>
                  <input
                    type="file"
                    accept="image/*"
                    required
                    onChange={(e) => setBlogPostCoverFile(e.target.files[0])}
                    className="text-xs text-stone-500 file:mr-4 file:py-1.5 file:px-3 file:rounded file:border file:border-stone-200 file:text-[9px] file:font-bold file:uppercase file:tracking-widest file:bg-stone-50 file:text-stone-700 hover:file:bg-stone-100"
                  />
                  {blogPostCoverFile && (
                    <p className="text-[9px] text-emerald-600 font-mono uppercase mt-1">Capa Selecionada: {blogPostCoverFile.name}</p>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Conteúdo do Artigo</label>
                  <textarea
                    required
                    rows="8"
                    placeholder="Escreva aqui as dicas detalhadas para os noivos..."
                    value={blogPostForm.conteudo}
                    onChange={(e) => setBlogPostForm({ ...blogPostForm, conteudo: e.target.value })}
                    className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none font-mono"
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={uploadingBlogPost}
                    className="px-6 py-2.5 bg-stone-900 hover:bg-stone-850 text-white font-sans text-xs font-bold uppercase tracking-widest rounded transition-all shadow-md disabled:bg-stone-300 disabled:cursor-not-allowed flex items-center gap-2"
                  >
                    {uploadingBlogPost ? (
                      <>
                        <svg className="animate-spin h-3.5 w-3.5 text-white" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/>
                        </svg>
                        Publicando Artigo...
                      </>
                    ) : (
                      'Publicar Artigo'
                    )}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-stone-200/50 pb-3">
                <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400 block">
                  Artigos Publicados ({blogPosts.length})
                </span>
                <button
                  onClick={() => {
                    setBlogPostForm({
                      titulo: '',
                      conteudo: '',
                      categoria: 'Dicas de Planejamento'
                    });
                    setBlogPostCoverFile(null);
                    setIsAddingBlogPost(true);
                  }}
                  className="px-3.5 py-1.5 bg-stone-900 hover:bg-stone-850 text-white text-[9px] font-bold uppercase tracking-widest rounded transition-all shadow-sm flex items-center gap-1.5"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4"/>
                  </svg>
                  Escrever Artigo
                </button>
              </div>

              {blogPosts.length === 0 ? (
                <div className="text-center py-16 border border-stone-200 rounded-xl bg-stone-50/15 text-stone-450 font-serif-editorial">
                  <p className="text-sm">Nenhum artigo publicado no blog ainda.</p>
                  <p className="text-xs text-stone-400 mt-1">Compartilhe dicas interessantes e melhore seu posicionamento orgânico!</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {blogPosts.map((post) => (
                    <div key={post.id} className="bg-white border border-stone-200 rounded-xl overflow-hidden shadow-xs hover:shadow-sm transition-all flex flex-col md:flex-row h-auto md:h-36">
                      <div className="w-full md:w-36 h-28 md:h-full bg-stone-50 flex-shrink-0 overflow-hidden relative">
                        <img src={post.capa} alt={post.titulo} className="w-full h-full object-cover" />
                      </div>
                      <div className="p-4 flex-grow flex flex-col justify-between min-w-0">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-[8px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200/50 px-1.5 py-0.5 rounded">{post.categoria}</span>
                          </div>
                          <h4 className="font-serif-editorial text-sm text-stone-900 mt-2 font-light truncate" title={post.titulo}>{post.titulo}</h4>
                          <p className="text-[10px] text-stone-400 line-clamp-2 mt-1">{post.conteudo}</p>
                        </div>
                        <div className="flex items-center justify-between border-t border-stone-100 pt-2.5 mt-2">
                          <span className="text-[8px] font-mono uppercase text-stone-400">
                            {post.createdAt ? new Date(post.createdAt).toLocaleDateString('pt-BR') : 'Sem data'}
                          </span>
                          <button
                            onClick={() => {
                              if (confirm(`Deseja excluir permanentemente o artigo "${post.titulo}"?`)) {
                                if (onDeleteBlogPost) onDeleteBlogPost(post.id);
                              }
                            }}
                            className="text-red-550 hover:text-red-700 text-[9px] font-bold uppercase tracking-widest transition-all"
                          >
                            Excluir
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Sub-tab 8: Fale Conosco / Contato */}
      {activeSubTab === 'contato' && (
        <div className="animate-scale-in max-w-xl mx-auto space-y-6">
          <div className="bg-stone-50/45 p-6 rounded-xl border border-stone-200/60 space-y-5">
            <div className="border-b border-stone-200/50 pb-3">
              <h3 className="font-serif-editorial text-lg text-stone-900">Informações de Contato / Rodapé</h3>
              <p className="text-[10px] text-stone-450 uppercase tracking-widest leading-relaxed mt-0.5">
                Alimente as informações do Fale Conosco que aparecem no rodapé do seu site
              </p>
            </div>

            <form onSubmit={async (e) => {
              e.preventDefault();
              if (onSaveContato) {
                try {
                  await onSaveContato(contatoForm);
                  alert("Informações de contato salvas com sucesso!");
                } catch (err) {
                  console.error("[CONTACT SAVE ERROR]", err);
                  alert("Erro ao salvar informações de contato: " + err.message);
                }
              }
            }} className="space-y-4">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Telefone de Exibição</label>
                <input
                  type="text"
                  placeholder="Ex: (11) 98888-7777"
                  value={contatoForm.telefone}
                  onChange={(e) => setContatoForm({ ...contatoForm, telefone: e.target.value })}
                  className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">WhatsApp (Apenas números com DDD)</label>
                <input
                  type="text"
                  placeholder="Ex: 5511988887777"
                  value={contatoForm.whatsapp}
                  onChange={(e) => setContatoForm({ ...contatoForm, whatsapp: e.target.value })}
                  className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                />
                <span className="text-[9px] text-stone-400 block mt-0.5">Importante: Comece com 55 (DDI do Brasil), seguido do DDD e do número (sem espaços, traços ou parênteses) para que o botão de link direto funcione!</span>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Instagram</label>
                <input
                  type="text"
                  placeholder="Ex: @wilksonfotografia"
                  value={contatoForm.instagram}
                  onChange={(e) => setContatoForm({ ...contatoForm, instagram: e.target.value })}
                  className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">E-mail de Contato</label>
                <input
                  type="email"
                  placeholder="Ex: contato@wilksonfotografias.com.br"
                  value={contatoForm.email}
                  onChange={(e) => setContatoForm({ ...contatoForm, email: e.target.value })}
                  className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Localização / Cidade</label>
                <input
                  type="text"
                  placeholder="Ex: São Paulo - SP"
                  value={contatoForm.endereco}
                  onChange={(e) => setContatoForm({ ...contatoForm, endereco: e.target.value })}
                  className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="w-full py-3 bg-stone-900 hover:bg-stone-850 text-white font-sans text-xs font-bold uppercase tracking-widest rounded transition-all shadow-md mt-4"
              >
                Salvar Informações de Contato
              </button>
            </form>
          </div>

          {/* Card: Configuração de Pagamento Mercado Pago (PIX Automático) */}
          <div className="bg-stone-50/45 p-6 rounded-xl border border-stone-200/60 space-y-5">
            <div className="border-b border-stone-200/50 pb-3 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xl">💳</span>
                  <h3 className="font-serif-editorial text-lg text-stone-900">Mercado Pago - PIX Automático</h3>
                </div>
                <p className="text-[10px] text-stone-450 uppercase tracking-widest leading-relaxed mt-0.5">
                  Receba pagamentos de fotos extras automaticamente com baixa instantânea via PIX
                </p>
              </div>
              <span className={`px-2 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wider border ${
                contatoForm.mercado_pago_ativo === false
                  ? 'bg-stone-100 text-stone-600 border-stone-200'
                  : (mpServerStatus.configured || contatoForm.mercado_pago_token)
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-250'
                    : 'bg-amber-50 text-amber-800 border-amber-250'
              }`}>
                {contatoForm.mercado_pago_ativo === false
                  ? 'Pausado'
                  : (mpServerStatus.configured || contatoForm.mercado_pago_token)
                    ? '✓ Conectado'
                    : 'Pendente'}
              </span>
            </div>

            <div className="space-y-4">
              {/* Switch de Ativação */}
              <div className="flex items-center justify-between p-3 bg-white rounded-lg border border-stone-200/70">
                <div>
                  <span className="text-xs font-bold text-stone-850 block">Cobrança Automática via PIX</span>
                  <span className="text-[10px] text-stone-400 block">Exibir QR Code e código Copia e Cola para o cliente ao finalizar fotos extras</span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={contatoForm.mercado_pago_ativo !== false}
                    onChange={(e) => setContatoForm({ ...contatoForm, mercado_pago_ativo: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-stone-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-stone-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                </label>
              </div>

              {/* Campo Access Token */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">
                    Access Token do Mercado Pago (Produção ou Teste)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowMercadoPagoToken(!showMercadoPagoToken)}
                    className="text-[9px] font-bold text-stone-500 hover:text-stone-900 uppercase tracking-wider cursor-pointer"
                  >
                    {showMercadoPagoToken ? 'Ocultar' : 'Exibir'}
                  </button>
                </div>
                <input
                  type={showMercadoPagoToken ? 'text' : 'password'}
                  placeholder="Ex: APP_USR-1234567890123456-..."
                  value={contatoForm.mercado_pago_token || ''}
                  onChange={(e) => setContatoForm({ ...contatoForm, mercado_pago_token: e.target.value })}
                  className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs font-mono focus:ring-1 focus:ring-stone-400 focus:outline-none bg-white"
                />
              </div>

              {/* Guia explicativo */}
              <div className="p-3.5 bg-blue-50/70 border border-blue-200/80 rounded-lg space-y-1 text-xs text-blue-900">
                <span className="font-bold text-[10px] uppercase tracking-wider block">Como obter o seu Access Token:</span>
                <ol className="list-decimal list-inside text-[10.5px] space-y-1 text-blue-800 leading-relaxed">
                  <li>Acesse o portal <a href="https://www.mercadopago.com.br/developers/panel/app" target="_blank" rel="noopener noreferrer" className="underline font-bold hover:text-blue-950">Mercado Pago Developers</a>;</li>
                  <li>Clique em <strong>Suas Integrações</strong> e crie ou escolha uma aplicação;</li>
                  <li>Vá na aba <strong>Credenciais de Produção</strong> (ou Teste);</li>
                  <li>Copie o <strong>Access Token</strong> e cole no campo acima;</li>
                  <li>Clique no botão abaixo para salvar.</li>
                </ol>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={mpServerStatus.testing}
                  onClick={handleTestMercadoPagoConnection}
                  className="sm:w-1/3 py-2.5 bg-white hover:bg-stone-100 border border-stone-300 text-stone-800 font-sans text-[10px] font-bold uppercase tracking-widest rounded-lg transition-all cursor-pointer"
                >
                  {mpServerStatus.testing ? 'Testando...' : 'Testar Conexão'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (onSaveContato) {
                      try {
                        await onSaveContato(contatoForm);
                        alert("Configurações do Mercado Pago salvas no cofre privado com sucesso!");
                      } catch (err) {
                        alert("Erro ao salvar configurações do Mercado Pago: " + err.message);
                      }
                    }
                  }}
                  className="sm:w-2/3 py-2.5 bg-stone-900 hover:bg-stone-850 text-white font-sans text-xs font-bold uppercase tracking-widest rounded-lg transition-all shadow-sm cursor-pointer"
                >
                  Salvar Configurações do Mercado Pago
                </button>
              </div>
              {mpServerStatus.msg && (
                <div className={`text-[11px] p-2.5 rounded-lg border ${
                  mpServerStatus.configured
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}>
                  {mpServerStatus.msg}
                </div>
              )}
              <p className="text-[10px] text-stone-400">
                Segurança: tokens de integração são gravados exclusivamente na coleção privada do administrador e nunca ficam acessíveis a visitantes públicos.
              </p>
            </div>
          </div>

          {/* Card: Configuração WhatsApp API Oficial (Meta Cloud API) */}
          <WhatsAppOfficialSettingsCard
            contatoForm={contatoForm}
            setContatoForm={setContatoForm}
            onSaveContato={onSaveContato}
          />
        </div>
      )}

      {/* Sub-tab 7.5: Fornecedores / Recomendações */}
      {activeSubTab === 'fornecedores' && (
        <div className="animate-scale-in space-y-6">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-b border-stone-200 pb-4">
            <div>
              <h3 className="font-serif-editorial text-xl text-stone-900 font-light">Gerenciamento de Fornecedores & Guia</h3>
              <p className="text-[10px] text-stone-450 uppercase tracking-widest leading-relaxed mt-0.5">
                Crie dicas para a noiva e indique parceiros de confiança na cidade
              </p>
            </div>
            
            <div className="flex bg-stone-100 p-0.5 rounded border border-stone-200/50 flex-nowrap gap-0.5">
              <button
                onClick={() => setVendorAdminTab('tips')}
                className={`px-3 py-1.5 rounded text-[9px] font-bold uppercase tracking-widest transition-all ${
                  vendorAdminTab === 'tips'
                    ? 'bg-stone-900 text-white shadow-xs'
                    : 'text-stone-400 hover:text-stone-700'
                }`}
              >
                Dicas de Escolha
              </button>
              <button
                onClick={() => setVendorAdminTab('vendors')}
                className={`px-3 py-1.5 rounded text-[9px] font-bold uppercase tracking-widest transition-all ${
                  vendorAdminTab === 'vendors'
                    ? 'bg-stone-900 text-white shadow-xs'
                    : 'text-stone-400 hover:text-stone-700'
                }`}
              >
                Lista de Fornecedores
              </button>
            </div>
          </div>

          {/* Aba A: Dicas por Categoria */}
          {vendorAdminTab === 'tips' && (
            <div className="bg-white border border-stone-200 rounded-xl p-6 shadow-xs max-w-2xl mx-auto space-y-5">
              <div className="flex flex-col md:flex-row items-end gap-3">
                <div className="flex-grow space-y-1 w-full">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Selecione a Categoria para Editar</label>
                  <select
                    value={selectedEditCategory}
                    onChange={(e) => setSelectedEditCategory(e.target.value)}
                    className="w-full px-4 py-2.5 border border-stone-200 rounded-lg text-xs bg-white focus:ring-1 focus:ring-stone-400 focus:outline-none"
                  >
                    {categoriasFornecedores.length > 0 ? (
                      categoriasFornecedores.map(c => (
                        <option key={c.id} value={c.id}>{c.nome}</option>
                      ))
                    ) : (
                      <>
                        <option value="aliancas">Alianças</option>
                        <option value="buffet">Buffet</option>
                        <option value="local">Espaço / Local</option>
                        <option value="decoracao">Decoração</option>
                        <option value="vestido">Vestido de Noiva</option>
                        <option value="cerimonial">Cerimonial</option>
                        <option value="musica">DJ & Banda</option>
                        <option value="foto_video">Foto & Vídeo</option>
                      </>
                    )}
                  </select>
                </div>
                
                <div className="flex items-center gap-2 w-full md:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowAddCategoryModal(true)}
                    className="flex-1 md:flex-none px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5"
                    title="Criar Nova Categoria"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4"/>
                    </svg>
                    Nova Categoria
                  </button>

                  {categoriasFornecedores.length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        const targetCat = categoriasFornecedores.find(c => c.id === selectedEditCategory);
                        if (!targetCat) return;
                        if (confirm(`Tem certeza de que deseja excluir a categoria "${targetCat.nome}"? Todos os fornecedores cadastrados sob esta categoria ficarão sem categoria vinculada.`)) {
                          try {
                            if (onDeleteCategoryFornecedor) {
                              await onDeleteCategoryFornecedor(selectedEditCategory);
                              alert("Categoria excluída com sucesso!");
                            }
                          } catch (err) {
                            alert("Erro ao excluir categoria: " + err.message);
                          }
                        }
                      }}
                      className="flex-1 md:flex-none px-4 py-2.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5"
                      title="Excluir Categoria Atual"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                      </svg>
                      Excluir
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Texto Explicativo (Como escolher/Dicas)</label>
                <textarea
                  rows="8"
                  value={categoryExplanationText}
                  onChange={(e) => setCategoryExplanationText(e.target.value)}
                  placeholder="Escreva dicas e explicações detalhadas para ajudar a noiva a planejar essa categoria de fornecedores..."
                  className="w-full px-4 py-3 border border-stone-200 rounded-lg text-xs leading-relaxed focus:ring-1 focus:ring-stone-400 focus:outline-none font-light"
                />
              </div>

              <button
                onClick={async () => {
                  if (onSaveCategoryExplanation) {
                    try {
                      await onSaveCategoryExplanation(selectedEditCategory, categoryExplanationText);
                      alert("Explicação da categoria salva com sucesso!");
                    } catch (err) {
                      alert("Erro ao salvar explicação: " + err.message);
                    }
                  }
                }}
                className="w-full py-3 bg-stone-900 hover:bg-stone-855 text-white font-sans text-xs font-bold uppercase tracking-widest rounded transition-all shadow-md"
              >
                Salvar Dicas da Categoria
              </button>
            </div>
          )}

          {/* Aba B: Gerenciar Fornecedores */}
          {vendorAdminTab === 'vendors' && (
            <div className="space-y-6">
              {/* Filtros e Ação */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-stone-50/50 border border-stone-200/80 p-4 rounded-xl">
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <span className="text-[9px] font-bold uppercase tracking-widest text-stone-400 whitespace-nowrap">Filtrar Categoria:</span>
                  <select
                    value={filterVendorCategory}
                    onChange={(e) => setFilterVendorCategory(e.target.value)}
                    className="px-3 py-1.5 border border-stone-200 rounded-lg text-xs bg-white focus:outline-none w-full sm:w-auto"
                  >
                    <option value="all">Todas as Categorias</option>
                    {categoriasFornecedores.map(c => (
                      <option key={c.id} value={c.id}>{c.nome}</option>
                    ))}
                  </select>
                </div>

                <button
                  onClick={() => {
                    setEditingVendorId(null);
                    setVendorForm({
                      nome: '',
                      categoriaId: selectedEditCategory || 'cerimonial',
                      descricao: '',
                      cidade: '',
                      contato: '',
                      link_instagram: '',
                      link_web: '',
                      destaque: false
                    });
                    setIsVendorModalOpen(true);
                  }}
                  className="w-full sm:w-auto px-4 py-2 bg-stone-900 hover:bg-stone-850 text-white text-[10px] font-bold uppercase tracking-widest rounded transition-all shadow-xs flex items-center justify-center gap-1.5"
                >
                  <span>+ Adicionar Fornecedor</span>
                </button>
              </div>

              {/* Tabela de Fornecedores */}
              {(() => {
                const filtered = filterVendorCategory === 'all' 
                  ? fornecedores 
                  : fornecedores.filter(f => f.categoriaId === filterVendorCategory);

                if (filtered.length === 0) {
                  return (
                    <div className="text-center py-16 border border-dashed border-stone-200 rounded-xl bg-white text-stone-450 font-serif-editorial">
                      <p className="text-sm">Nenhum fornecedor cadastrado ou encontrado com este filtro.</p>
                    </div>
                  );
                }

                return (
                  <div className="bg-white border border-stone-200/80 rounded-xl overflow-hidden shadow-xs">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-stone-50 border-b border-stone-200 text-stone-400 font-bold uppercase tracking-widest text-[9px]">
                            <th className="py-3.5 px-4">Nome</th>
                            <th className="py-3.5 px-4">Categoria</th>
                            <th className="py-3.5 px-4">Cidade</th>
                            <th className="py-3.5 px-4">Contato</th>
                            <th className="py-3.5 px-4 text-center">Destaque</th>
                            <th className="py-3.5 px-4 text-right">Ações</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-150">
                          {filtered.map((vendor) => {
                            const cat = categoriasFornecedores.find(c => c.id === vendor.categoriaId);
                            return (
                              <tr key={vendor.id} className="hover:bg-stone-50/40 transition-colors">
                                <td className="py-3 px-4 font-medium text-stone-900">{vendor.nome}</td>
                                <td className="py-3 px-4 text-stone-500 capitalize">{cat?.nome || vendor.categoriaId}</td>
                                <td className="py-3 px-4 text-stone-500">{vendor.cidade || '-'}</td>
                                <td className="py-3 px-4 text-stone-500 font-mono text-[10px]">{vendor.contato}</td>
                                <td className="py-3 px-4 text-center">
                                  {vendor.destaque ? (
                                    <span className="text-[8px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200/50 px-2 py-0.5 rounded">Sim</span>
                                  ) : (
                                    <span className="text-[8px] font-bold uppercase tracking-wider text-stone-400 bg-stone-50 border border-stone-200/50 px-2 py-0.5 rounded">Não</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-right space-x-2">
                                  <button
                                    onClick={() => {
                                      setEditingVendorId(vendor.id);
                                      setVendorForm({
                                        nome: vendor.nome || '',
                                        categoriaId: vendor.categoriaId || 'cerimonial',
                                        descricao: vendor.descricao || '',
                                        cidade: vendor.cidade || '',
                                        contato: vendor.contato || '',
                                        link_instagram: vendor.link_instagram || '',
                                        link_web: vendor.link_web || '',
                                        destaque: !!vendor.destaque
                                      });
                                      setIsVendorModalOpen(true);
                                    }}
                                    className="px-2 py-1 text-[9px] font-bold uppercase tracking-widest text-stone-600 hover:text-stone-900 border border-stone-200 hover:bg-stone-50 rounded"
                                  >
                                    Editar
                                  </button>
                                  <button
                                    onClick={async () => {
                                      if (confirm(`Deseja realmente remover o fornecedor "${vendor.nome}"?`)) {
                                        if (onDeleteVendor) {
                                          try {
                                            await onDeleteVendor(vendor.id);
                                          } catch (err) {
                                            alert("Erro ao excluir: " + err.message);
                                          }
                                        }
                                      }
                                    }}
                                    className="px-2 py-1 text-[9px] font-bold uppercase tracking-widest text-red-650 hover:text-red-700 border border-red-200 hover:bg-red-50 rounded"
                                  >
                                    Excluir
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {/* Modal Adicionar/Editar Fornecedor */}
      {isVendorModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white border border-stone-200 rounded-xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col animate-scale-in">
            {/* Header */}
            <div className="px-6 py-4 border-b border-stone-150 flex items-center justify-between bg-stone-50">
              <div>
                <h3 className="font-serif-editorial text-base text-stone-900">
                  {editingVendorId ? 'Editar Fornecedor' : 'Adicionar Fornecedor'}
                </h3>
                <p className="text-[9px] text-stone-400 uppercase tracking-widest font-bold mt-0.5">
                  Preencha as informações do parceiro recomendado
                </p>
              </div>
              <button
                onClick={() => setIsVendorModalOpen(false)}
                className="text-stone-400 hover:text-stone-700 text-xl font-bold px-2 py-1"
              >
                &times;
              </button>
            </div>

            {/* Form */}
            <form onSubmit={async (e) => {
              e.preventDefault();
              try {
                if (editingVendorId) {
                  if (onUpdateVendor) await onUpdateVendor(editingVendorId, vendorForm);
                } else {
                  if (onAddVendor) await onAddVendor(vendorForm);
                }
                setIsVendorModalOpen(false);
              } catch (err) {
                alert("Erro ao salvar fornecedor: " + err.message);
              }
            }} className="p-6 space-y-4 overflow-y-auto max-h-[75vh]">
              <div className="space-y-1">
                <label className="text-[9px] font-bold uppercase tracking-widest text-stone-400">Nome da Empresa / Profissional</label>
                <input
                  type="text"
                  required
                  value={vendorForm.nome}
                  onChange={(e) => setVendorForm({ ...vendorForm, nome: e.target.value })}
                  placeholder="Ex: Buffet Requinte"
                  className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[9px] font-bold uppercase tracking-widest text-stone-400">Categoria</label>
                <select
                  value={vendorForm.categoriaId}
                  onChange={(e) => setVendorForm({ ...vendorForm, categoriaId: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs bg-white focus:outline-none"
                >
                  {categoriasFornecedores.map(c => (
                    <option key={c.id} value={c.id}>{c.nome}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[9px] font-bold uppercase tracking-widest text-stone-400">Cidade</label>
                <input
                  type="text"
                  value={vendorForm.cidade}
                  onChange={(e) => setVendorForm({ ...vendorForm, cidade: e.target.value })}
                  placeholder="Ex: Campina Grande - PB"
                  className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[9px] font-bold uppercase tracking-widest text-stone-400">Contato (Telefone / WhatsApp / E-mail)</label>
                <input
                  type="text"
                  required
                  value={vendorForm.contato}
                  onChange={(e) => setVendorForm({ ...vendorForm, contato: e.target.value })}
                  placeholder="Ex: (83) 99999-8888"
                  className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[9px] font-bold uppercase tracking-widest text-stone-400">Link Instagram (Perfil ou URL)</label>
                <input
                  type="text"
                  value={vendorForm.link_instagram}
                  onChange={(e) => setVendorForm({ ...vendorForm, link_instagram: e.target.value })}
                  placeholder="Ex: @buffetrequinte ou instagram.com/..."
                  className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[9px] font-bold uppercase tracking-widest text-stone-400">Link Website (URL opcional)</label>
                <input
                  type="text"
                  value={vendorForm.link_web}
                  onChange={(e) => setVendorForm({ ...vendorForm, link_web: e.target.value })}
                  placeholder="Ex: www.buffetrequinte.com.br"
                  className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[9px] font-bold uppercase tracking-widest text-stone-400">Descrição / Recomendações</label>
                <textarea
                  rows="3"
                  value={vendorForm.descricao}
                  onChange={(e) => setVendorForm({ ...vendorForm, descricao: e.target.value })}
                  placeholder="Descreva as qualidades, especialidades e o porquê você recomenda esse fornecedor..."
                  className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs focus:ring-1 focus:ring-stone-400 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="vendorDestaque"
                  checked={vendorForm.destaque}
                  onChange={(e) => setVendorForm({ ...vendorForm, destaque: e.target.checked })}
                  className="w-3.5 h-3.5 border-stone-300 text-stone-900 rounded focus:ring-stone-400"
                />
                <label htmlFor="vendorDestaque" className="text-[10px] font-bold uppercase tracking-widest text-stone-500 cursor-pointer">
                  Marcar como Destaque (Recomendação Especial)
                </label>
              </div>

              <div className="pt-4 flex items-center justify-end gap-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setIsVendorModalOpen(false)}
                  className="px-4 py-2 border border-stone-200 hover:bg-stone-50 text-[10px] font-bold uppercase tracking-widest text-stone-500 rounded"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-stone-900 hover:bg-stone-850 text-white text-[10px] font-bold uppercase tracking-widest rounded transition-all shadow-xs"
                >
                  {editingVendorId ? 'Salvar Alterações' : 'Cadastrar Fornecedor'}
                </button>
              </div>
          </form>
        </div>
      </div>
    )}

      {/* Modal para Adicionar Categoria */}
      {showAddCategoryModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-stone-950/70 z-[99999] flex items-center justify-center p-4 backdrop-blur-sm">
          <div 
            className="bg-white border border-stone-200 rounded-xl shadow-xl max-w-sm w-full p-6 animate-scale-in relative"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Botão Fechar */}
            <button
              onClick={() => {
                setShowAddCategoryModal(false);
                setNewCategoryName('');
                setNewCategoryExplanation('');
              }}
              className="absolute top-4 right-4 text-stone-400 hover:text-stone-700"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"/>
              </svg>
            </button>

            <div className="space-y-4">
              <div className="text-center">
                <span className="text-[10px] font-bold tracking-widest uppercase text-stone-400">Novo Catálogo</span>
                <h3 className="font-serif-editorial text-xl text-stone-900 mt-1">Criar Categoria</h3>
                <p className="text-[11px] text-stone-400 mt-1">Insira o nome da nova categoria de fornecedores.</p>
              </div>

              <form 
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newCategoryName.trim()) return;
                  try {
                    if (onAddCategoryFornecedor) {
                      await onAddCategoryFornecedor(newCategoryName, newCategoryExplanation);
                      alert("Categoria criada com sucesso!");
                      setNewCategoryName('');
                      setNewCategoryExplanation('');
                      setShowAddCategoryModal(false);
                    }
                  } catch (err) {
                    alert("Erro ao criar categoria: " + err.message);
                  }
                }}
                className="space-y-3.5 pt-2"
              >
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1.5">Nome da Categoria</label>
                  <input
                    type="text"
                    required
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Ex: Lembrancinhas, Convites"
                    className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs font-sans focus:outline-none focus:border-stone-900 bg-stone-50/50"
                  />
                </div>

                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1.5">Dicas de Planejamento (Opcional)</label>
                  <textarea
                    rows="3"
                    value={newCategoryExplanation}
                    onChange={(e) => setNewCategoryExplanation(e.target.value)}
                    placeholder="Dicas iniciais para ajudar a noiva a escolher esse fornecedor..."
                    className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs font-sans focus:outline-none focus:border-stone-900 bg-stone-50/50 leading-relaxed font-light"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-100 mt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddCategoryModal(false);
                      setNewCategoryName('');
                      setNewCategoryExplanation('');
                    }}
                    className="px-4 py-2 border border-stone-200 hover:bg-stone-50 text-[10px] font-bold uppercase tracking-widest text-stone-500 rounded"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-stone-900 hover:bg-stone-850 text-white text-[10px] font-bold uppercase tracking-widest rounded transition-all shadow-xs"
                  >
                    Criar Categoria
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Share Modal */}
      {isShareModalOpen && sharingEvent && typeof document !== 'undefined' && createPortal(
<div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white text-stone-900 border border-stone-200 rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col animate-scale-in">
            
            {/* Header */}
            <div className="px-6 py-4 border-b border-stone-150 flex items-center justify-between bg-stone-50">
              <div>
                <h3 className="font-serif-editorial text-lg text-stone-900">
                  Compartilhar Galeria
                </h3>
                <p className="text-[10px] text-stone-400 uppercase tracking-widest font-bold mt-0.5">
                  Configure a mensagem e envie para o cliente
                </p>
              </div>
              <button
                onClick={() => setIsShareModalOpen(false)}
                className="text-stone-400 hover:text-stone-700 text-xl font-bold px-2 py-1"
              >
                &times;
              </button>
            </div>
            
            {/* Content */}
            <div className="flex-grow p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-6">
              
              {/* Left Side: Parameters / Settings */}
              <div className="space-y-4 pr-0 md:pr-2">
                <span className="text-[11px] font-extrabold uppercase tracking-widest text-stone-500 block mb-2 border-b border-stone-100 pb-1">
                  Parâmetros da Mensagem
                </span>

                {(() => {
                  const getClientsForEvent = (evt) => {
                    const list = [];
                    const clientIds = new Set(evt.clientes_permitidos || []);
                    if (evt.id_cliente) clientIds.add(evt.id_cliente);
                    (selecoes || []).forEach(s => {
                      if (s.id_evento === evt.id) {
                        clientIds.add(s.id_cliente);
                      }
                    });
                    clientIds.forEach(id => {
                      const c = clientes.find(client => client.id === id);
                      if (c && !list.some(item => item.id === c.id)) list.push(c);
                    });
                    return list;
                  };
                  const associatedClients = getClientsForEvent(sharingEvent);

                  return (
                    <div className="space-y-3">
                      <div className="p-3 bg-amber-50/70 border border-amber-200/80 rounded-xl space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                            👥 Modo de Envio ({associatedClients.length} {associatedClients.length === 1 ? 'cliente' : 'clientes'}):
                          </span>
                          <span className="text-[8px] text-amber-700 font-bold uppercase tracking-wider">Clique para alternar</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSharingClient(null);
                              setIsCustomMessageEdited(false);
                              setShareForm(prev => ({
                                ...prev,
                                customMessage: getCompiledAutoRegisterMessage(sharingEvent, prev, tempAutoTemplate || null)
                              }));
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                              !sharingClient
                                ? 'bg-purple-700 text-white shadow-xs scale-[1.02]'
                                : 'bg-white hover:bg-purple-50 text-purple-800 border border-purple-200'
                            }`}
                          >
                            <span>🔗 Link Geral (Autocadastro)</span>
                          </button>
                          {associatedClients.map((c) => {
                            const isSelected = sharingClient?.id === c.id;
                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  setSharingClient(c);
                                  setIsCustomMessageEdited(false);
                                  setShareForm(prev => ({
                                    ...prev,
                                    customMessage: getCompiledMessage(sharingEvent, c, prev, tempTemplate || null)
                                  }));
                                }}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                  isSelected
                                    ? 'bg-stone-900 text-white shadow-xs scale-[1.02]'
                                    : 'bg-white hover:bg-stone-100 text-stone-700 border border-stone-250'
                                }`}
                              >
                                <span>👤 {c.nome}</span>
                                {c.telefone && <span className="text-[9px] opacity-75">({c.telefone})</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Box com Link Exclusivo do Cliente (quando houver cliente específico) */}
                      {sharingClient && (
                        <div className="p-3 bg-stone-50 border border-stone-200 rounded-lg space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] font-bold uppercase tracking-widest text-stone-500">
                              Link Exclusivo de {sharingClient.nome}:
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const directLink = getShareLink(sharingEvent.token, sharingClient.id);
                                navigator.clipboard.writeText(directLink).then(() => {
                                  setCopySuccess('modal_link');
                                  setTimeout(() => setCopySuccess(null), 2500);
                                });
                              }}
                              className="text-[9px] font-bold text-stone-850 hover:underline uppercase tracking-wider cursor-pointer"
                            >
                              {copySuccess === 'modal_link' ? '✓ Link Copiado!' : 'Copiar Link Exclusivo'}
                            </button>
                          </div>
                          <div className="text-[10px] font-mono text-stone-700 bg-white p-2 rounded border border-stone-200/80 truncate select-all">
                            {getShareLink(sharingEvent.token, sharingClient.id)}
                          </div>
                        </div>
                      )}

                      {/* Box com Link Geral para Autocadastro de Clientes / Convidados */}
                      <div className="p-3.5 bg-purple-50/80 border border-purple-200/90 rounded-lg space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[9.5px] font-bold uppercase tracking-widest text-purple-900 flex items-center gap-1">
                            <span>🔗</span> Link Geral da Galeria (Autocadastro):
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const generalLink = getShareLink(sharingEvent.token);
                              navigator.clipboard.writeText(generalLink).then(() => {
                                setCopySuccess('modal_general_link');
                                setTimeout(() => setCopySuccess(null), 2500);
                              });
                            }}
                            className="text-[9px] font-bold text-purple-800 hover:underline uppercase tracking-wider cursor-pointer"
                          >
                            {copySuccess === 'modal_general_link' ? '✓ Link Geral Copiado!' : 'Copiar Link Geral'}
                          </button>
                        </div>
                        <div className="text-[10.5px] font-mono text-purple-950 bg-white p-2 rounded border border-purple-200/80 truncate select-all">
                          {getShareLink(sharingEvent.token)}
                        </div>
                        <p className="text-[9.5px] text-purple-700/90 leading-tight">
                          Envie este link em grupos de WhatsApp, convites ou QR Code para que convidados/clientes façam o autocadastro e escolham suas fotos.
                        </p>
                      </div>
                    </div>
                  );
                })()}
                
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-400 mb-1">
                    Prazo de Seleção
                  </label>
                  <input
                    type="date"
                    value={shareForm.prazo}
                    onChange={(e) => handleShareFormChange('prazo', e.target.value)}
                    className="w-full px-4 py-2 border border-stone-200 rounded text-xs focus:outline-none focus:border-stone-900 bg-stone-50/20"
                  />
                </div>
                
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-400 mb-1">
                    Observações / Notas Extras
                  </label>
                  <textarea
                    rows="3"
                    value={shareForm.observacoes}
                    onChange={(e) => handleShareFormChange('observacoes', e.target.value)}
                    placeholder="Ex: Observações adicionais, orientações especiais..."
                    className="w-full px-4 py-2 border border-stone-200 rounded text-xs focus:outline-none focus:border-stone-900 bg-stone-50/20 resize-none"
                  />
                </div>
                
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-400 mb-1">
                    E-mail para Contato/Suporte
                  </label>
                  <input
                    type="email"
                    value={shareForm.emailSuporte}
                    onChange={(e) => handleShareFormChange('emailSuporte', e.target.value)}
                    className="w-full px-4 py-2 border border-stone-200 rounded text-xs focus:outline-none focus:border-stone-900 bg-stone-50/20"
                  />
                </div>
                
                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-400 mb-1">
                    Assinatura (Seu Nome)
                  </label>
                  <input
                    type="text"
                    value={shareForm.nomeFotografo}
                    onChange={(e) => handleShareFormChange('nomeFotografo', e.target.value)}
                    className="w-full px-4 py-2 border border-stone-200 rounded text-xs focus:outline-none focus:border-stone-900 bg-stone-50/20"
                  />
                </div>

                {/* Bloco: Editar Modelo Padrão (Template) */}
                <div className="border-t border-stone-150 pt-4 mt-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-widest text-stone-500">
                      {sharingClient ? 'Editar Modelo Padrão (Cliente)' : 'Editar Modelo Padrão (Autocadastro)'}
                    </span>
                  </div>
                  
                  <textarea
                    rows="5"
                    value={sharingClient ? tempTemplate : tempAutoTemplate}
                    onChange={(e) => {
                      if (sharingClient) {
                        setTempTemplate(e.target.value);
                        if (!isCustomMessageEdited) {
                          setShareForm(prev => ({
                            ...prev,
                            customMessage: getCompiledMessage(sharingEvent, sharingClient, prev, e.target.value)
                          }));
                        }
                      } else {
                        setTempAutoTemplate(e.target.value);
                        if (!isCustomMessageEdited) {
                          setShareForm(prev => ({
                            ...prev,
                            customMessage: getCompiledAutoRegisterMessage(sharingEvent, prev, e.target.value)
                          }));
                        }
                      }
                    }}
                    placeholder={sharingClient ? 'Olá {nome}, acesse {link}...' : 'Olá! As fotos da {titulo} já estão disponíveis! {link}'}
                    className="w-full p-2 border border-stone-200 rounded text-[10px] font-mono focus:outline-none focus:border-stone-900 bg-stone-50/10 resize-none leading-relaxed"
                  />
                  <div className="text-[8px] text-stone-400 font-medium leading-relaxed bg-stone-50 p-2 rounded border border-stone-150">
                    <span className="block font-bold uppercase tracking-wider text-[7px] text-stone-500 mb-0.5">Tags disponíveis (Substituídas no envio):</span>
                    <span className="block">
                      {sharingClient ? (
                        <>
                          <code className="text-stone-700 bg-white px-1 py-0.5 rounded border border-stone-150 font-bold">{`{nome}`}</code>, <code className="text-stone-700 bg-white px-1 py-0.5 rounded border border-stone-150 font-bold">{`{titulo}`}</code>, <code className="text-stone-700 bg-white px-1 py-0.5 rounded border border-stone-150 font-bold">{`{prazo}`}</code>, <code className="text-stone-700 bg-white px-1 py-0.5 rounded border border-stone-150 font-bold">{`{link}`}</code>, <code className="text-stone-700 bg-white px-1 py-0.5 rounded border border-stone-150 font-bold">{`{email}`}</code>, <code className="text-stone-700 bg-white px-1 py-0.5 rounded border border-stone-150 font-bold">{`{senha}`}</code>
                        </>
                      ) : (
                        <>
                          <code className="text-stone-700 bg-white px-1 py-0.5 rounded border border-stone-150 font-bold">{`{titulo}`}</code>, <code className="text-stone-700 bg-white px-1 py-0.5 rounded border border-stone-150 font-bold">{`{link}`}</code>, <code className="text-stone-700 bg-white px-1 py-0.5 rounded border border-stone-150 font-bold">{`{prazo}`}</code>, <code className="text-stone-700 bg-white px-1 py-0.5 rounded border border-stone-150 font-bold">{`{observacoes}`}</code>
                        </>
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        if (sharingClient) {
                          if (onSaveTemplateMensagem) {
                            await onSaveTemplateMensagem(tempTemplate);
                            showAdminToast('Modelo padrão de cliente salvo!', 'success');
                          }
                        } else if (onSaveTemplateAutocadastro) {
                          await onSaveTemplateAutocadastro(tempAutoTemplate);
                          showAdminToast('Modelo padrão de autocadastro salvo!', 'success');
                        }
                      } catch (err) {
                        alert("Erro ao salvar modelo: " + err.message);
                      }
                    }}
                    className="w-full py-2 bg-stone-850 hover:bg-stone-900 text-white rounded text-[9.5px] font-bold uppercase tracking-widest transition-all shadow-2xs"
                  >
                    {sharingClient ? 'Salvar Modelo Padrão (Cliente)' : 'Salvar Modelo Padrão (Autocadastro)'}
                  </button>
                </div>
                
                {isCustomMessageEdited && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleResetMessage}
                      className="w-full py-2 bg-stone-100 hover:bg-stone-200 text-stone-600 rounded text-[9px] font-bold uppercase tracking-widest border border-stone-200 transition-all"
                    >
                      Resetar para o Modelo Padrão
                    </button>
                  </div>
                )}
              </div>
              
              {/* Right Side: Live Compiled Message (Editable) */}
              <div className="flex flex-col space-y-4">
                <div className="flex items-center justify-between border-b border-stone-100 pb-1 mb-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-widest text-stone-500">
                    Visualização da Mensagem
                  </span>
                  {isCustomMessageEdited && (
                    <span className="text-[9px] text-amber-600 font-bold uppercase tracking-wide">
                      (Editado Manualmente)
                    </span>
                  )}
                </div>
                
                <div className="flex-grow flex flex-col">
                  <textarea
                    className="w-full flex-grow p-4 border border-stone-200 rounded-lg text-xs font-mono bg-stone-50/50 text-stone-900 focus:outline-none focus:border-stone-900 resize-none min-h-[300px]"
                    style={{ color: '#1c1917' }}
                    value={shareForm.customMessage}
                    onChange={handleCustomMessageChange}
                    placeholder="A mensagem aparecerá aqui..."
                  />
                </div>
                
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(shareForm.customMessage).then(() => {
                        alert("Mensagem copiada para a área de transferência!");
                      });
                    }}
                    className="flex-1 py-2.5 bg-stone-900 hover:bg-stone-850 text-white rounded text-xs font-bold uppercase tracking-widest shadow transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>📋 Copiar Mensagem</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const directLink = getShareLink(sharingEvent.token, sharingClient?.id);
                      navigator.clipboard.writeText(directLink).then(() => {
                        alert(sharingClient ? `Link exclusivo de ${sharingClient?.nome || 'Cliente'} copiado!` : "Link geral da galeria copiado!");
                      });
                    }}
                    className="py-2.5 px-3 bg-white hover:bg-stone-50 border border-stone-250 text-stone-700 rounded text-xs font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    title={sharingClient ? "Copiar o link exclusivo deste cliente" : "Copiar o link geral da galeria"}
                  >
                    <span>🔗 {sharingClient ? 'Copiar Link' : 'Copiar Link Geral'}</span>
                  </button>
                  
                  {(() => {
                    const client = sharingClient;
                    if (!client || !client.telefone) {
                      return (
                        <button
                          type="button"
                          onClick={() => openWhatsAppSmart({ text: shareForm.customMessage })}
                          className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-bold uppercase tracking-widest shadow transition-colors flex items-center justify-center gap-1.5 text-center cursor-pointer"
                          title="Enviar mensagem via WhatsApp (escolha o contato ou grupo)"
                        >
                          <span>💬 WhatsApp Geral</span>
                        </button>
                      );
                    }
                    
                    const canUseOfficial = isOfficialWhatsAppReady(contatoForm);
                    return (
                      <div className="flex-1 flex gap-2">
                        {canUseOfficial && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const urlMatch = String(shareForm.customMessage || '').match(/https?:\/\/\S+/);
                                const galleryUrl = urlMatch ? urlMatch[0] : 'https://wilksonfotografias.com.br';
                                await sendOfficialGalleryLink({
                                  contato: contatoForm,
                                  to: client.telefone,
                                  clientName: client.nome,
                                  galleryTitle: sharingEvent?.titulo || 'Galeria de Fotos',
                                  galleryUrl,
                                });
                                alert(`✅ Convite enviado via WhatsApp API Oficial para ${client.nome}!`);
                              } catch (err) {
                                alert(`⚠️ Erro ao enviar pela API Oficial: ${err.message}`);
                              }
                            }}
                            className="flex-1 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded text-xs font-bold uppercase tracking-widest shadow transition-colors flex items-center justify-center gap-1.5 text-center cursor-pointer"
                            title="Disparar diretamente pela API Oficial da Meta sem abrir WhatsApp Web"
                          >
                            <span>⚡ API Oficial</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openWhatsAppSmart({ phone: client.telefone, text: shareForm.customMessage })}
                          className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-bold uppercase tracking-widest shadow transition-colors flex items-center justify-center gap-1.5 text-center cursor-pointer"
                        >
                          <span>💬 Enviar WhatsApp</span>
                        </button>
                      </div>
                    );
                  })()}
                </div>
              </div>
              
            </div>
            
            {/* Footer */}
            <div className="px-6 py-4 border-t border-stone-150 bg-stone-50 flex justify-end">
              <button
                onClick={() => setIsShareModalOpen(false)}
                className="px-5 py-2 border border-stone-200 text-stone-500 rounded text-xs font-bold uppercase tracking-widest hover:bg-stone-100 transition-colors"
              >
                Fechar
              </button>
            </div>
            
          </div>
        </div>,
        document.body
      )}

      {/* Gerenciador de Fotos da Galeria Modal */}
      {photosModalEventId && (() => {
        const modalEvent = eventos.find(e => e.id === photosModalEventId);
        if (!modalEvent) return null;

        const allPhotos = modalEvent.fotos || [];
        const modalSelectedPhotos = getSelectedPhotosForEvent(modalEvent, null);
        const modalSelectedIds = new Set(modalSelectedPhotos.map(p => p.id));

        const modalCategories = (() => {
          const cats = [...(modalEvent.categorias_fotos || ['Destaques', 'Preparativos', 'Cerimônia', 'Recepção'])];
          if (!cats.some(c => c.toLowerCase() === 'destaques' || c.toLowerCase() === 'destaque')) {
            cats.unshift('Destaques');
          }
          if (!cats.some(c => c.toLowerCase() === 'geral')) {
            cats.push('Geral');
          }
          return cats;
        })();

        const photos = photosModalFilter === 'selected'
          ? allPhotos.filter(p => modalSelectedIds.has(p.id))
          : photosModalFilter === 'all'
            ? allPhotos
            : allPhotos.filter(p => {
                const norm = photosModalFilter.toLowerCase();
                if (norm === 'destaques' || norm === 'destaque') {
                  return p.destaque || String(p.cena || '').toLowerCase() === 'destaques' || String(p.cena || '').toLowerCase() === 'destaque';
                }
                if (norm === 'geral') {
                  return String(p.cena || '').toLowerCase() === 'geral' || (!p.cena && !p.destaque);
                }
                return String(p.cena || '').toLowerCase() === norm;
              });

        return typeof document !== 'undefined' && createPortal(
          <div 
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in"
            onClick={() => {
              setPhotosModalEventId(null);
              setPhotosModalFilter('all');
            }}
          >
            <div 
              className="bg-white border border-stone-200 rounded-xl shadow-2xl w-full max-w-4xl max-h-[85vh] overflow-hidden flex flex-col animate-scale-in"
              onClick={(e) => e.stopPropagation()}
            >
              
              {/* Header */}
              <div className="px-6 py-4 border-b border-stone-150 flex items-center justify-between bg-stone-50">
                <div>
                  <h3 className="font-serif-editorial text-lg text-stone-900">
                    Gerenciar Fotos da Galeria
                  </h3>
                  <p className="text-[10px] text-stone-400 uppercase tracking-widest font-bold mt-0.5">
                    {modalEvent.titulo} &bull; {allPhotos.length} fotos no total &bull; {modalSelectedPhotos.length} selecionadas
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  {/* Filtro Todas vs Selecionadas vs Pastas */}
                  <div className="flex bg-stone-200/70 p-0.5 rounded border border-stone-250 text-[9px] font-bold max-w-[50vw] overflow-x-auto scrollbar-none flex-nowrap items-center">
                    <button
                      type="button"
                      onClick={() => setPhotosModalFilter('all')}
                      className={`px-2.5 py-1 rounded transition-all uppercase whitespace-nowrap ${
                        photosModalFilter === 'all' ? 'bg-white text-stone-900 shadow-2xs' : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      Todas ({allPhotos.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhotosModalFilter('selected')}
                      className={`px-2.5 py-1 rounded transition-all uppercase whitespace-nowrap ${
                        photosModalFilter === 'selected' ? 'bg-white text-stone-900 shadow-2xs' : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      Selecionadas ({modalSelectedPhotos.length})
                    </button>
                    {modalCategories.map((cat) => {
                      const count = allPhotos.filter(p => {
                        const norm = cat.toLowerCase();
                        if (norm === 'destaques' || norm === 'destaque') {
                          return p.destaque || String(p.cena || '').toLowerCase() === 'destaques' || String(p.cena || '').toLowerCase() === 'destaque';
                        }
                        if (norm === 'geral') {
                          return String(p.cena || '').toLowerCase() === 'geral' || (!p.cena && !p.destaque);
                        }
                        return String(p.cena || '').toLowerCase() === norm;
                      }).length;
                      if (count === 0) return null;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setPhotosModalFilter(cat)}
                          className={`px-2.5 py-1 rounded transition-all uppercase whitespace-nowrap ${
                            photosModalFilter === cat ? 'bg-white text-stone-900 shadow-2xs' : 'text-stone-500 hover:text-stone-800'
                          }`}
                        >
                          {cat} ({count})
                        </button>
                      );
                    })}
                  </div>

                  <button
                    onClick={() => {
                      setPhotosModalEventId(null);
                      setPhotosModalFilter('all');
                    }}
                    className="text-stone-400 hover:text-stone-700 text-xl font-bold px-2 py-1 leading-none"
                  >
                    &times;
                  </button>
                </div>
              </div>

              {/* Photos List Grid */}
              <div className="flex-grow p-6 overflow-y-auto min-h-[300px]">
                {photos.length === 0 ? (
                  <div className="text-center py-16 text-stone-400 font-serif-editorial">
                    <p className="text-base">
                      {photosModalFilter === 'selected'
                        ? 'Nenhuma foto selecionada pelos clientes ainda nesta galeria.'
                        : 'Nenhuma foto enviada para esta galeria ainda.'}
                    </p>
                    {photosModalFilter !== 'selected' && (
                      <p className="text-xs text-stone-400/80 mt-1">Utilize o botão "Upload" no painel principal para enviar as imagens.</p>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                    {photos.map((photo) => {
                      const isSelected = modalSelectedIds.has(photo.id);
                      return (
                        <div 
                          key={photo.id}
                          className={`group relative bg-white border rounded-lg overflow-hidden shadow-xs hover:shadow-sm transition-all ${
                            isSelected ? 'ring-2 ring-emerald-500 border-emerald-500' :
                            photo.destaque ? 'border-amber-400 ring-1 ring-amber-400' : 'border-stone-200'
                          }`}
                        >
                          <div 
                            onClick={() => photo.url_storage && setPreviewPhotoModal(photo)}
                            className={`aspect-[4/3] w-full bg-stone-50 overflow-hidden relative ${photo.url_storage ? 'cursor-pointer' : 'cursor-default'}`}
                            title={photo.url_storage ? "Clique para ampliar" : "Arquivo removido do Storage (histórico mantido)"}
                          >
                            {photo.url_storage ? (
                              <img
                                src={photo.url_thumb || photo.url_storage}
                                alt={photo.name}
                                className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                                loading="lazy"
                              />
                            ) : (
                              <div className="w-full h-full flex flex-col items-center justify-center bg-stone-100 text-stone-400 p-3 text-center">
                                <span className="text-xl mb-1">🗂️</span>
                                <span className="text-[9px] font-bold uppercase tracking-wider text-stone-500">Storage Liberado</span>
                                <span className="text-[8px] text-stone-400 mt-0.5 truncate max-w-full">{photo.name}</span>
                              </div>
                            )}
                            
                            {/* Destaque Badge */}
                            {photo.destaque && (
                              <div className="absolute top-2 left-2 bg-amber-400 text-stone-950 text-[8px] font-extrabold uppercase tracking-widest px-2 py-0.5 rounded shadow-sm z-10">
                                ★ Capa
                              </div>
                            )}

                            {/* Selecionada Badge */}
                            {isSelected && (
                              <div className="absolute top-2 right-2 bg-emerald-600 text-white text-[8px] font-extrabold uppercase tracking-widest px-2 py-0.5 rounded shadow-sm z-10">
                                ✓ Escolhida
                              </div>
                            )}
                          </div>

                          <div className="p-2 border-t border-stone-100 bg-stone-50/50 flex flex-col gap-1.5">
                            <span className="text-[9px] font-semibold text-stone-600 truncate">{photo.name}</span>
                            
                            {/* Seletor de Categoria */}
                            <div className="flex items-center gap-1">
                              <span className="text-[8px] uppercase tracking-wider text-stone-400 font-bold">Aba:</span>
                              <select
                                value={photo.cena || ''}
                                onChange={(e) => onUpdatePhotoCategory && onUpdatePhotoCategory(modalEvent.id, photo.id, e.target.value)}
                                className="flex-grow px-1 py-0.5 border border-stone-200 rounded text-[9px] focus:outline-none bg-white cursor-pointer"
                              >
                                <option value="">Sem categoria (Geral)</option>
                                {modalCategories.map((cat, idx) => (
                                  <option key={idx} value={cat}>{cat}</option>
                                ))}
                              </select>
                            </div>
                            <div className="flex gap-1 pt-1 border-t border-stone-100/80 justify-between items-center">
                              {/* Toggle Destaque Button */}
                              {photo.destaque ? (
                                <span className="text-[8px] text-amber-600 font-bold uppercase tracking-wider">Capa Ativa</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onSetEventCover(modalEvent.id, photo.id)}
                                  className="px-1.5 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-700 hover:text-amber-800 rounded text-[8px] font-bold uppercase tracking-wider transition-colors border border-amber-250"
                                >
                                  Definir Capa
                                </button>
                              )}

                              {/* Delete Photo Button */}
                              <button
                                type="button"
                                onClick={() => {
                                  if (confirm(`Deseja realmente excluir a foto "${photo.name}" desta galeria?`)) {
                                    onDeleteEventPhoto(modalEvent.id, photo.id);
                                  }
                                }}
                                className="px-1.5 py-0.5 bg-red-50 hover:bg-red-100 text-red-650 hover:text-red-700 rounded text-[8px] font-bold uppercase tracking-wider transition-colors border border-red-200"
                              >
                                Excluir
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="px-6 py-4 border-t border-stone-150 bg-stone-50 flex justify-end">
                <button
                  onClick={() => {
                    setPhotosModalEventId(null);
                    setPhotosModalFilter('all');
                  }}
                  className="px-5 py-2 border border-stone-200 text-stone-500 rounded text-xs font-bold uppercase tracking-widest hover:bg-stone-100 transition-colors"
                >
                  Fechar
                </button>
              </div>

            </div>
          </div>
        ,
          document.body
        );
      })()}

      {/* Modal Dedicado para Ver Fotos Selecionadas */}
      {selectedPhotosModal && (() => {
        const modalEvent = eventos.find(e => e.id === selectedPhotosModal.eventId);
        if (!modalEvent) return null;

        const filterClientId = selectedPhotosModal.clientId;
        const filterClient = filterClientId ? clientes.find(c => c.id === filterClientId) : null;

        const allSelectedForScope = getSelectedPhotosForEvent(modalEvent, filterClientId);

        // Agrupa categorias/eventos presentes nas fotos selecionadas (ex.: Ensaio, Colação, Baile)
        const categoryCountsMap = new Map();
        allSelectedForScope.forEach((p) => {
          const catLabel = (p.cena || '').trim() || 'Sem Categoria';
          categoryCountsMap.set(catLabel, (categoryCountsMap.get(catLabel) || 0) + 1);
        });
        const availableCategories = Array.from(categoryCountsMap.entries());
        const effectiveCatFilter =
          selectedPhotosCategoryFilter !== 'all' && categoryCountsMap.has(selectedPhotosCategoryFilter)
            ? selectedPhotosCategoryFilter
            : 'all';

        const selectedPhotos = effectiveCatFilter === 'all'
          ? allSelectedForScope
          : allSelectedForScope.filter((p) => ((p.cena || '').trim() || 'Sem Categoria') === effectiveCatFilter);

        // Clientes que têm seleções nesta galeria (ordenados alfabeticamente A-Z para as abas de filtro)
        const clientsWithSelections = (modalEvent.clientes_permitidos || [])
          .concat(modalEvent.id_cliente ? [modalEvent.id_cliente] : [])
          .filter((cid, idx, arr) => arr.indexOf(cid) === idx)
          .map(cid => {
            const c = clientes.find(client => client.id === cid) || { id: cid, nome: 'Cliente' };
            const selCount = getSelectedPhotosForEvent(modalEvent, cid).length;
            return { client: c, count: selCount };
          })
          .filter(item => item.count > 0)
          .sort((a, b) => String(a.client.nome || '').localeCompare(String(b.client.nome || ''), 'pt-BR', { sensitivity: 'base' }));

        const lrNames = selectedPhotos.map(f => (f.name || '').replace(/\.[^/.]+$/, "")).join(', ');
        const winNames = selectedPhotos.map(f => f.name || '').join(' OR ');

        return typeof document !== 'undefined' && createPortal(
          <div 
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
            onClick={() => setSelectedPhotosModal(null)}
          >
            <div 
              className="bg-white border-t sm:border border-stone-200 rounded-t-2xl sm:rounded-xl shadow-2xl w-full max-w-5xl max-h-[94dvh] sm:max-h-[90vh] overflow-hidden flex flex-col animate-scale-in"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header Responsivo */}
              <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-stone-150 bg-stone-50 flex-shrink-0 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded flex-shrink-0">
                        ⭐ Selecionadas
                      </span>
                      <h3 className="font-serif-editorial text-base sm:text-lg text-stone-900 font-medium truncate">
                        {modalEvent.titulo}
                      </h3>
                    </div>
                    <p className="text-[10px] text-stone-500 uppercase tracking-wider font-bold mt-1 truncate">
                      {filterClient ? `${filterClient.nome}` : 'Todos os Clientes'} &bull; {selectedPhotos.length} foto{selectedPhotos.length === 1 ? '' : 's'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedPhotosModal(null)}
                    className="text-stone-400 hover:text-stone-700 text-2xl font-light w-8 h-8 rounded-full hover:bg-stone-200/60 flex items-center justify-center leading-none flex-shrink-0"
                    title="Fechar"
                  >
                    &times;
                  </button>
                </div>

                {selectedPhotos.length > 0 && (
                  <div className="grid grid-cols-3 sm:flex sm:items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(lrNames);
                        showAdminToast('Lista Lightroom copiada para a área de transferência!', 'success');
                      }}
                      className="px-2.5 py-1.5 sm:py-1 bg-white hover:bg-stone-100 border border-stone-250 text-stone-700 rounded-lg sm:rounded text-[9px] font-bold uppercase tracking-wider transition-colors shadow-2xs text-center whitespace-nowrap"
                      title="Copiar lista de nomes para Lightroom"
                    >
                      📋 Lightroom
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(winNames);
                        showAdminToast('Lista Windows copiada para a área de transferência!', 'success');
                      }}
                      className="px-2.5 py-1.5 sm:py-1 bg-white hover:bg-stone-100 border border-stone-250 text-stone-700 rounded-lg sm:rounded text-[9px] font-bold uppercase tracking-wider transition-colors shadow-2xs text-center whitespace-nowrap"
                      title="Copiar lista de nomes para pesquisa no Windows"
                    >
                      📋 Windows
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const clientLabel = filterClientId
                          ? (clientes.find((c) => c.id === filterClientId)?.nome || 'Cliente')
                          : (clientsWithSelections.map((item) => item.client.nome).join(', ') || 'Todos os clientes');
                        const rowsHtml = selectedPhotos.map((p, idx) => {
                          const notes = (p.selectedByClients || [])
                            .filter((c) => c.comment)
                            .map((c) => `<strong>${c.nome}:</strong> ${c.comment}`)
                            .join(' | ');
                          return `
                            <tr>
                              <td style="padding:7px 10px;border-bottom:1px solid #e7e5e4;color:#78716c;font-family:monospace;">${String(idx + 1).padStart(3, '0')}</td>
                              <td style="padding:7px 10px;border-bottom:1px solid #e7e5e4;font-family:monospace;font-weight:600;color:#1c1917;">${p.name}</td>
                              <td style="padding:7px 10px;border-bottom:1px solid #e7e5e4;color:#57534e;">${p.cena || 'Geral'}</td>
                              <td style="padding:7px 10px;border-bottom:1px solid #e7e5e4;color:#92400e;">${notes || '—'}</td>
                            </tr>`;
                        }).join('');

                        const printWin = window.open('', '_blank', 'width=900,height=700');
                        if (!printWin) {
                          showAdminToast('Permita pop-ups para gerar o comprovante PDF.', 'error');
                          return;
                        }
                        printWin.document.write(`
                          <!DOCTYPE html>
                          <html lang="pt-BR">
                          <head>
                            <meta charset="UTF-8" />
                            <title>Comprovante de Seleção - ${modalEvent.titulo}</title>
                            <style>
                              body { font-family: Georgia, serif; color: #1c1917; margin: 32px; background: #fff; }
                              .header { border-bottom: 2px solid #1c1917; padding-bottom: 16px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-end; }
                              .brand { font-size: 20px; letter-spacing: 0.16em; text-transform: uppercase; margin: 0; }
                              .sub { font-family: sans-serif; font-size: 10px; text-transform: uppercase; letter-spacing: 0.2em; color: #78716c; margin-top: 4px; }
                              .meta { font-family: sans-serif; font-size: 12px; background: #fafaf9; border: 1px solid #e7e5e4; border-radius: 6px; padding: 14px 16px; margin-bottom: 20px; line-height: 1.7; }
                              table { width: 100%; border-collapse: collapse; font-family: sans-serif; font-size: 11.5px; }
                              th { text-align: left; padding: 8px 10px; background: #f5f5f4; border-bottom: 2px solid #d6d3d1; font-size: 10px; text-transform: uppercase; letter-spacing: 0.1em; color: #57534e; }
                              @media print { body { margin: 16px; } }
                            </style>
                          </head>
                          <body>
                            <div class="header">
                              <div>
                                <h1 class="brand">WILKSON FOTOGRAFIAS</h1>
                                <div class="sub">Comprovante de Seleção de Fotos</div>
                              </div>
                              <div style="font-family:sans-serif;font-size:11px;color:#78716c;">
                                Emitido em ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                              </div>
                            </div>
                            <div class="meta">
                              <div><strong>Galeria:</strong> ${modalEvent.titulo}</div>
                              <div><strong>Cliente(s):</strong> ${clientLabel}</div>
                              <div><strong>Total de fotos escolhidas:</strong> ${selectedPhotos.length} foto${selectedPhotos.length > 1 ? 's' : ''}</div>
                            </div>
                            <table>
                              <thead>
                                <tr>
                                  <th style="width:55px;">#</th>
                                  <th>Arquivo</th>
                                  <th style="width:130px;">Pasta / Cena</th>
                                  <th>Observações / Notas do Cliente</th>
                                </tr>
                              </thead>
                              <tbody>${rowsHtml}</tbody>
                            </table>
                            <script>window.onload = function() { window.print(); };</script>
                          </body>
                          </html>
                        `);
                        printWin.document.close();
                      }}
                      className="px-2.5 py-1.5 sm:py-1 bg-stone-900 hover:bg-stone-800 text-white rounded-lg sm:rounded text-[9px] font-bold uppercase tracking-wider transition-colors shadow-2xs text-center whitespace-nowrap"
                      title="Gerar comprovante imprimível / PDF com lista de fotos e comentários"
                    >
                      🖨️ PDF
                    </button>
                  </div>
                )}
              </div>

              {/* Abas por Cliente (se houver mais de 1 cliente com fotos selecionadas) */}
              {clientsWithSelections.length > 1 && (
                <div className="px-4 sm:px-6 py-2.5 bg-stone-100/70 border-b border-stone-200/80 flex-shrink-0 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-stone-500 whitespace-nowrap">
                      👤 Cliente:
                    </span>
                    <div className="relative flex-1 sm:max-w-xs">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 text-[10px] pointer-events-none">🔍</span>
                      <input
                        type="text"
                        placeholder="Buscar cliente..."
                        value={modalClientSearch}
                        onChange={(e) => setModalClientSearch(e.target.value)}
                        className="w-full pl-7 pr-6 py-1 text-[11px] sm:text-[10px] border border-stone-250 rounded-lg focus:outline-none focus:border-stone-900 bg-white"
                      />
                      {modalClientSearch && (
                        <button
                          type="button"
                          onClick={() => setModalClientSearch('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 text-[10px] font-bold"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto scrollbar-none pb-0.5">
                    <button
                      type="button"
                      onClick={() => setSelectedPhotosModal({ eventId: modalEvent.id, clientId: null })}
                      className={`px-2.5 py-1 rounded-full text-[9px] font-bold uppercase tracking-wider transition-all whitespace-nowrap flex-shrink-0 ${
                        filterClientId === null ? 'bg-stone-900 text-white shadow-2xs' : 'bg-white text-stone-600 hover:bg-stone-200 border border-stone-200'
                      }`}
                    >
                      Todos ({getSelectedPhotosForEvent(modalEvent, null).length})
                    </button>
                    {clientsWithSelections
                      .filter(item => !modalClientSearch.trim() || (item.client.nome || "").toLowerCase().includes(modalClientSearch.trim().toLowerCase()))
                      .map(item => (
                        <button
                          key={item.client.id}
                          type="button"
                          onClick={() => setSelectedPhotosModal({ eventId: modalEvent.id, clientId: item.client.id })}
                          className={`px-2.5 py-1 rounded-full text-[9px] font-bold uppercase tracking-wider transition-all whitespace-nowrap flex-shrink-0 ${
                            filterClientId === item.client.id ? 'bg-stone-900 text-white shadow-2xs' : 'bg-white text-stone-600 hover:bg-stone-200 border border-stone-200'
                          }`}
                        >
                          {item.client.nome} ({item.count})
                        </button>
                      ))}
                  </div>
                </div>
              )}

              {/* Filtro por Pasta / Evento (ex.: Ensaio, Colação, Baile) */}
              {availableCategories.length > 0 && (availableCategories.length > 1 || availableCategories[0][0] !== 'Sem Categoria') && (
                <div className="px-4 sm:px-6 py-2 bg-indigo-50/50 border-b border-indigo-100 flex items-center gap-1.5 flex-nowrap overflow-x-auto scrollbar-none flex-shrink-0">
                  <span className="text-[9px] font-bold uppercase tracking-wider text-indigo-800 whitespace-nowrap mr-1 flex-shrink-0">
                    📁 Pasta:
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedPhotosCategoryFilter('all')}
                    className={`px-2.5 py-1 rounded-full text-[9px] font-bold uppercase tracking-wider transition-all whitespace-nowrap flex-shrink-0 cursor-pointer ${
                      effectiveCatFilter === 'all'
                        ? 'bg-indigo-700 text-white shadow-2xs'
                        : 'bg-white text-indigo-800 hover:bg-indigo-100 border border-indigo-200'
                    }`}
                  >
                    Todos ({allSelectedForScope.length})
                  </button>
                  {[...availableCategories]
                    .sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'pt-BR', { sensitivity: 'base' }))
                    .map(([catName, catCount]) => (
                      <button
                        key={catName}
                        type="button"
                        onClick={() => setSelectedPhotosCategoryFilter(catName)}
                        className={`px-2.5 py-1 rounded-full text-[9px] font-bold uppercase tracking-wider transition-all whitespace-nowrap flex-shrink-0 cursor-pointer ${
                          effectiveCatFilter === catName
                            ? 'bg-indigo-700 text-white shadow-2xs'
                            : 'bg-white text-indigo-800 hover:bg-indigo-100 border border-indigo-200'
                        }`}
                      >
                        {catName} ({catCount})
                      </button>
                    ))}
                </div>
              )}

              {/* Photos Grid */}
              <div className="flex-1 min-h-0 p-3 sm:p-6 overflow-y-auto overscroll-contain">
                {selectedPhotos.length === 0 ? (
                  <div className="text-center py-16 text-stone-400 font-serif-editorial">
                    <p className="text-base">Nenhuma foto selecionada {filterClient ? `por ${filterClient.nome}` : 'nesta galeria'} ainda.</p>
                    <p className="text-xs text-stone-400/80 mt-1">Quando o cliente selecionar e favoritar fotos, elas aparecerão aqui instantaneamente.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                    {selectedPhotos.map((photo, index) => (
                      <div
                        key={photo.id}
                        className="group relative bg-white border border-stone-200 rounded-lg overflow-hidden shadow-2xs hover:shadow-md transition-all flex flex-col"
                      >
                        <div 
                          onClick={() => photo.url_storage && setPreviewPhotoModal(photo)}
                          className={`aspect-[4/3] w-full bg-stone-100 overflow-hidden relative ${photo.url_storage ? 'cursor-pointer' : 'cursor-default'}`}
                        >
                          {photo.url_storage ? (
                            <>
                              <img
                                src={photo.url_thumb || photo.url_storage}
                                alt={photo.name}
                                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                                loading="lazy"
                              />
                              <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <span className="bg-black/70 text-white text-[9px] px-2 py-1 rounded font-bold uppercase tracking-wider backdrop-blur-xs">
                                  🔍 Ampliar
                                </span>
                              </div>
                            </>
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center bg-stone-100 text-stone-400 p-3 text-center">
                              <span className="text-xl mb-1">🗂️</span>
                              <span className="text-[9px] font-bold uppercase tracking-wider text-stone-500">Storage Liberado</span>
                              <span className="text-[8px] text-stone-400 mt-0.5">Nome salvo no histórico</span>
                            </div>
                          )}
                          <div className="absolute bottom-1.5 left-1.5 bg-black/60 text-white text-[8px] font-mono px-1.5 py-0.5 rounded backdrop-blur-xs">
                            #{index + 1}
                          </div>
                        </div>

                        <div className="p-2 border-t border-stone-100 bg-stone-50/50 flex flex-col gap-1">
                          <span className="text-[9px] font-semibold text-stone-700 truncate" title={photo.name}>
                            {photo.name}
                          </span>
                          <div className="flex items-center justify-between gap-1 flex-wrap">
                            {photo.selectedByClients && photo.selectedByClients.length > 0 && (
                              <div className="flex gap-1 flex-wrap">
                                {photo.selectedByClients.map(c => (
                                  <span key={c.id} className="text-[7.5px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 border border-emerald-200 px-1 py-0.2 rounded truncate max-w-[100px]" title={`Selecionado por ${c.nome}`}>
                                    👤 {c.nome}
                                  </span>
                                ))}
                              </div>
                            )}
                            {photo.cena && (
                              <span className="text-[7.5px] font-extrabold uppercase tracking-wider text-indigo-800 bg-indigo-50 border border-indigo-200 px-1.5 py-0.2 rounded">
                                📁 {photo.cena}
                              </span>
                            )}
                          </div>
                          {photo.selectedByClients && photo.selectedByClients.some((c) => c.comment) && (
                            <div className="mt-1 space-y-1">
                              {photo.selectedByClients.filter((c) => c.comment).map((c) => (
                                <div
                                  key={`comment_${c.id}`}
                                  className="text-[9px] bg-amber-50 border border-amber-200/80 text-amber-950 rounded px-1.5 py-1 leading-snug"
                                  title={`${c.nome}: ${c.comment}`}
                                >
                                  <span className="font-bold">💬 {c.nome.split(' ')[0]}:</span> {c.comment}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="px-6 py-4 border-t border-stone-150 bg-stone-50 flex items-center justify-between">
                <span className="text-xs text-stone-500 font-medium">
                  Total exibido: <strong className="text-stone-900">{selectedPhotos.length} fotos</strong>
                </span>
                <button
                  onClick={() => setSelectedPhotosModal(null)}
                  className="px-5 py-2 border border-stone-200 text-stone-600 rounded text-xs font-bold uppercase tracking-widest hover:bg-stone-100 transition-colors"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        ,
          document.body
        );
      })()}

      {/* Preview Ampliado em Alta Resolução (Lightbox) */}
      {/* Modal de Gerenciamento de Categorias de Galeria */}
      {showGalleryCategoryModal && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => {
            setShowGalleryCategoryModal(false);
            setEditingGalleryCategory(null);
          }}
        >
          <div 
            className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-stone-200 overflow-hidden animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-5 border-b border-stone-150 flex items-center justify-between bg-stone-50/50">
              <div>
                <h3 className="font-serif-editorial text-lg text-stone-900 font-normal">
                  Gerenciar Categorias
                </h3>
                <p className="text-[10px] text-stone-400 uppercase tracking-widest mt-0.5">
                  Categorias de Galerias de Fotos
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowGalleryCategoryModal(false);
                  setEditingGalleryCategory(null);
                }}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors text-lg"
              >
                &times;
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 max-h-[65vh] overflow-y-auto">
              {/* Form de Inserção de Nova Categoria */}
              <form onSubmit={handleAddGalleryCategory} className="flex gap-2">
                <input
                  type="text"
                  placeholder="Nova categoria (Ex: Gestantes...)"
                  value={newGalleryCategoryInput}
                  onChange={(e) => setNewGalleryCategoryInput(e.target.value)}
                  className="flex-grow px-3 py-2 border border-stone-250 rounded-lg text-xs focus:outline-none focus:border-stone-900 bg-white placeholder:text-stone-400"
                />
                <button
                  type="submit"
                  disabled={!newGalleryCategoryInput.trim()}
                  className="px-3.5 py-2 bg-stone-900 hover:bg-stone-800 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[9px] font-bold uppercase tracking-widest rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  + Inserir
                </button>
              </form>

              {/* Lista de Categorias Cadastradas */}
              <div className="space-y-1.5 pt-1">
                <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400 block mb-1.5">
                  Categorias Ativas ({categoriasGaleria.length})
                </span>

                {categoriasGaleria.length === 0 ? (
                  <div className="text-center py-6 border border-dashed border-stone-200 rounded-lg text-stone-400 text-xs font-serif-editorial">
                    Nenhuma categoria cadastrada.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {categoriasGaleria.map((cat) => {
                      const count = eventos.filter((e) => matchesGalleryCategory(e, cat)).length;
                      const isEditing = editingGalleryCategory?.original === cat;

                      return (
                        <div
                          key={cat}
                          className="flex items-center justify-between p-2.5 bg-stone-50/70 border border-stone-200/80 rounded-xl hover:border-stone-300 transition-colors gap-2"
                        >
                          {isEditing ? (
                            <div className="flex items-center gap-1.5 flex-grow">
                              <input
                                type="text"
                                autoFocus
                                value={editingGalleryCategory.current}
                                onChange={(e) =>
                                  setEditingGalleryCategory({ ...editingGalleryCategory, current: e.target.value })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    handleEditGalleryCategory(cat, editingGalleryCategory.current);
                                  } else if (e.key === 'Escape') {
                                    setEditingGalleryCategory(null);
                                  }
                                }}
                                className="flex-grow px-2 py-1 text-xs border border-stone-300 rounded focus:outline-none focus:border-stone-900 bg-white"
                              />
                              <button
                                type="button"
                                onClick={() => handleEditGalleryCategory(cat, editingGalleryCategory.current)}
                                className="px-2 py-1 bg-stone-900 text-white rounded text-[8px] font-bold uppercase tracking-wider hover:bg-stone-800 cursor-pointer"
                              >
                                Salvar
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingGalleryCategory(null)}
                                className="px-2 py-1 border border-stone-200 text-stone-600 rounded text-[8px] font-bold uppercase tracking-wider hover:bg-stone-100 cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs font-semibold text-stone-800 truncate">
                                  {cat}
                                </span>
                                <span className="text-[9px] font-mono text-stone-400 bg-stone-100 border border-stone-200/50 px-1.5 py-0.2 rounded whitespace-nowrap">
                                  {count} {count === 1 ? 'galeria' : 'galerias'}
                                </span>
                              </div>

                              <div className="flex items-center gap-1 flex-shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setEditingGalleryCategory({ original: cat, current: cat })}
                                  className="p-1.5 text-stone-400 hover:text-stone-800 hover:bg-white rounded-lg transition-colors border border-transparent hover:border-stone-200 cursor-pointer"
                                  title="Editar / Renomear"
                                >
                                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                  </svg>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteGalleryCategory(cat)}
                                  className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors border border-transparent hover:border-red-200 cursor-pointer"
                                  title="Excluir categoria"
                                >
                                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                  </svg>
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-stone-150 bg-stone-50/50 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setShowGalleryCategoryModal(false);
                  setEditingGalleryCategory(null);
                }}
                className="px-4 py-1.5 bg-stone-900 text-white rounded-lg text-xs font-bold uppercase tracking-wider hover:bg-stone-800 transition-colors cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Preview Ampliado em Alta Resolução (Lightbox) */}
      {previewPhotoModal && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-stone-950/90 backdrop-blur-md z-[60] flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setPreviewPhotoModal(null)}
        >
          <div 
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setPreviewPhotoModal(null)}
              className="absolute -top-10 right-0 text-white hover:text-stone-300 text-3xl font-bold p-1 focus:outline-none"
              title="Fechar (ESC)"
            >
              &times;
            </button>
            <img
              src={previewPhotoModal.url_storage}
              alt={previewPhotoModal.name}
              className="max-w-full max-h-[82vh] object-contain rounded-lg shadow-2xl"
            />
            <div className="mt-3 text-center">
              <span className="text-white text-xs font-semibold tracking-wider font-mono bg-black/40 px-3 py-1 rounded-full">
                {previewPhotoModal.name}
              </span>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal de Reabertura com Opção de Travar Fotos */}
      {turmaModalEventId && (() => {
        const targetTurmaEvento = eventos.find((e) => e.id === turmaModalEventId);
        if (!targetTurmaEvento) return null;
        return (
          <Suspense fallback={null}>
            <TurmaManagerModal
              evento={targetTurmaEvento}
              allEventos={eventos}
              clientes={clientes}
              onClose={() => setTurmaModalEventId(null)}
              onImportGalleriesIntoTurma={onImportGalleriesIntoTurma}
              onUploadClientReferenceFace={onUploadClientReferenceFace}
              onUpdateTurmaClientData={onUpdateTurmaClientData}
              onUpdateTurmaGeneralPhotos={onUpdateTurmaGeneralPhotos}
              onSaveTurmaDistribution={onSaveTurmaDistribution}
              onBulkUpdatePhotosCategory={onBulkUpdatePhotosCategory}
              onUpdateClientSelectionLimit={onUpdateClientSelectionLimit}
              onAssociateClientToEvent={onAssociateClientToEvent}
              onBatchImportFormaturaClients={onBatchImportFormaturaClients}
              onSplitMergedSiblingsInTurma={onSplitMergedSiblingsInTurma}
              onMigrateTurmaVisiveisToChunks={onMigrateTurmaVisiveisToChunks}
              onIndexEventFaces={onIndexEventFaces}
              showToast={showAdminToast}
            />
          </Suspense>
        );
      })()}

      {showFormaturaImportModal && onBatchImportFormaturaClients && (
        <Suspense fallback={null}>
          <FormaturaImportModal
            evento={null}
            allEventos={eventos}
            clientes={clientes}
            onClose={() => setShowFormaturaImportModal(false)}
            onBatchImportFormaturaClients={onBatchImportFormaturaClients}
            showToast={showAdminToast}
          />
        </Suspense>
      )}

      {reopenModalData && typeof document !== 'undefined' && createPortal(
        <ReopenSelectionModal
          data={reopenModalData}
          onClose={() => setReopenModalData(null)}
          onConfirm={(lockPhotos) => {
            onReopenEvento(reopenModalData.eventId, reopenModalData.clientId, lockPhotos);
            setReopenModalData(null);
          }}
        />,
        document.body
      )}

      {/* Modal Seguro para Liberar Espaço no Firebase Storage */}
      {purgeStorageModalData && typeof document !== 'undefined' && createPortal(
        <PurgeStorageModal
          data={purgeStorageModalData}
          onClose={() => setPurgeStorageModalData(null)}
          onConfirm={async (onProgress) => {
            if (!onPurgeEventStorage) return { deleted: 0, total: 0, errors: 0 };
            return await onPurgeEventStorage(purgeStorageModalData.eventId, onProgress);
          }}
        />,
        document.body
      )}

      {/* Modal de Indexação de Reconhecimento Facial */}
      {faceIndexModalData && typeof document !== 'undefined' && createPortal(
        <FaceIndexingModal
          data={faceIndexModalData}
          onClose={() => setFaceIndexModalData(null)}
          onStart={(opts) => onIndexEventFaces(faceIndexModalData.eventId, opts)}
        />,
        document.body
      )}

      {/* Modal de Follow-up / Feedback WhatsApp */}
      {followUpModalData && typeof document !== 'undefined' && createPortal(
        <FollowUpModal
          data={followUpModalData}
          onClose={() => setFollowUpModalData(null)}
        />,
        document.body
      )}

      {/* Toast de Feedback Elegante do Painel Admin */}
      {adminToast && typeof document !== 'undefined' && createPortal(
        <div className="fixed bottom-5 right-5 z-[130] animate-fade-in">
          <div
            className={`px-4 py-3 rounded-xl shadow-2xl border text-xs font-semibold flex items-center gap-2.5 backdrop-blur-md ${
              adminToast.tone === 'success'
                ? 'bg-emerald-950/95 text-emerald-50 border-emerald-700/60'
                : adminToast.tone === 'error'
                  ? 'bg-red-950/95 text-red-50 border-red-700/60'
                  : 'bg-stone-900/95 text-white border-stone-700/60'
            }`}
          >
            <span>{adminToast.tone === 'success' ? '✓' : adminToast.tone === 'error' ? '⚠️' : 'ℹ️'}</span>
            <span>{adminToast.message}</span>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}

function FollowUpModal({ data, onClose }) {
  const STORAGE_KEY = 'provafotos_followup_sent_v1';

  const getDefaultTemplate = (tab) => {
    if (tab === 'sem_fotos') {
      const faceTip = data?.hasFaceRecognition
        ? `\n\n💡 *Dica rápida:* dentro da galeria, clique em *"🤳 Encontrar minhas fotos"* e envie uma selfie (ou foto do rosto) que o sistema encontra todas as suas fotos automaticamente em segundos!`
        : '';
      return `Olá, {nome}! Tudo bem? 😊\n\nVi que você acessou a galeria *{galeria}*, mas ainda não selecionou nenhuma foto.\n\nTeve alguma dificuldade? Posso ajudar em algo?${faceTip}\n\n🔗 Acesse diretamente por aqui:\n{link}\n\nQualquer coisa, estou à disposição!`;
    }
    return `Olá, {nome}! Tudo bem? 😊\n\nVi que você já selecionou *{qtd_fotos}* na galeria *{galeria}*, mas ainda não clicou em finalizar.\n\nFicou com alguma dúvida ou posso ajudar em algo para concluir? Suas escolhas já estão salvas lá!\n\n🔗 Acesse diretamente por aqui:\n{link}\n\nQualquer coisa, é só me chamar aqui!`;
  };

  const [activeTab, setActiveTab] = useState(data?.initialTab || 'sem_fotos');
  const [waMode, setWaMode] = useState(() => getSavedWhatsAppMode());
  const handleToggleWaMode = (nextMode) => {
    setWaMode(nextMode);
    try {
      localStorage.setItem(WA_MODE_STORAGE_KEY, nextMode);
    } catch {
      // ignore
    }
  };
  const [templates, setTemplates] = useState(() => ({
    sem_fotos: getDefaultTemplate('sem_fotos'),
    nao_concluido: getDefaultTemplate('nao_concluido')
  }));
  const [sentMap, setSentMap] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  if (!data) return null;

  const list = activeTab === 'sem_fotos' ? (data.semFotos || []) : (data.naoConcluidos || []);
  const currentTemplate = templates[activeTab] || '';

  const compileMessage = (client) => {
    const firstName = (client.nome || 'Cliente').trim().split(' ')[0];
    const qtdLabel = `${client.selectedCount} foto${client.selectedCount === 1 ? '' : 's'}`;
    return currentTemplate
      .replace(/\{nome\}/g, firstName)
      .replace(/\{galeria\}/g, data.galleryTitle || '')
      .replace(/\{qtd_fotos\}/g, qtdLabel)
      .replace(/\{link\}/g, client.link || '');
  };

  const markAsSent = (clientId) => {
    const key = `${data.eventId}_${activeTab}_${clientId}`;
    setSentMap((prev) => {
      const next = { ...prev, [key]: new Date().toISOString() };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignora erro de quota
      }
      return next;
    });
  };

  const clearSentMarksForTab = () => {
    const prefix = `${data.eventId}_${activeTab}_`;
    setSentMap((prev) => {
      const next = {};
      Object.entries(prev).forEach(([k, v]) => {
        if (!k.startsWith(prefix)) next[k] = v;
      });
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignora erro de quota
      }
      return next;
    });
  };

  const sentCountInTab = list.filter((c) => Boolean(sentMap[`${data.eventId}_${activeTab}_${c.id}`])).length;

  return (
    <div
      className="fixed inset-0 bg-black/75 z-[115] flex items-center justify-center p-3 sm:p-4 animate-fade-in backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl max-w-2xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl border border-stone-200 animate-reveal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-emerald-950 text-white p-4 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-xl">📣</span>
            <div className="min-w-0">
              <h3 className="font-serif-editorial text-lg leading-tight tracking-wide truncate">
                Follow-up / Feedback no WhatsApp
              </h3>
              <p className="text-[10px] text-emerald-200 font-mono tracking-wider truncate">
                {data.galleryTitle}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-emerald-200 hover:text-white text-2xl leading-none px-1">
            &times;
          </button>
        </div>

        {/* Abas dos 2 cenários */}
        <div className="px-4 pt-3 pb-2 bg-stone-50 border-b border-stone-200 flex items-center gap-2 flex-wrap flex-shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('sem_fotos')}
            className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
              activeTab === 'sem_fotos'
                ? 'bg-rose-700 text-white border-rose-700 shadow-2xs'
                : 'bg-white text-stone-600 border-stone-250 hover:border-stone-400'
            }`}
          >
            Sem Fotos ({(data.semFotos || []).length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('nao_concluido')}
            className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
              activeTab === 'nao_concluido'
                ? 'bg-amber-700 text-white border-amber-700 shadow-2xs'
                : 'bg-white text-stone-600 border-stone-250 hover:border-stone-400'
            }`}
          >
            Selecionaram e Não Concluíram ({(data.naoConcluidos || []).length})
          </button>

          {sentCountInTab > 0 && (
            <button
              type="button"
              onClick={clearSentMarksForTab}
              className="ml-auto text-[9.5px] font-bold uppercase tracking-wider text-stone-400 hover:text-stone-700 underline cursor-pointer"
              title="Desmarcar os selos de enviado desta aba"
            >
              Limpar marcações ({sentCountInTab})
            </button>
          )}
        </div>

        <div className="p-4 overflow-y-auto space-y-4 flex-1">
          {/* Mensagem Editável */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[10px] font-bold uppercase tracking-widest text-stone-600">
                Mensagem personalizada (pode editar livremente)
              </label>
              <button
                type="button"
                onClick={() => setTemplates((prev) => ({ ...prev, [activeTab]: getDefaultTemplate(activeTab) }))}
                className="text-[9.5px] font-bold uppercase tracking-wider text-stone-500 hover:text-stone-900 underline cursor-pointer"
              >
                ↺ Restaurar padrão
              </button>
            </div>
            <textarea
              rows={5}
              value={currentTemplate}
              onChange={(e) => setTemplates((prev) => ({ ...prev, [activeTab]: e.target.value }))}
              className="w-full p-2.5 text-xs bg-stone-50 border border-stone-250 rounded-lg focus:outline-none focus:border-emerald-600 focus:bg-white leading-relaxed text-stone-800"
            />
            <p className="text-[10px] text-stone-400">
              Variáveis automáticas: <code className="bg-stone-100 px-1 rounded text-stone-600">{'{nome}'}</code>{' '}
              <code className="bg-stone-100 px-1 rounded text-stone-600">{'{galeria}'}</code>{' '}
              <code className="bg-stone-100 px-1 rounded text-stone-600">{'{qtd_fotos}'}</code>{' '}
              <code className="bg-stone-100 px-1 rounded text-stone-600">{'{link}'}</code>
            </p>
          </div>

          {/* Lista de Clientes do Cenário */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-stone-500">
              <span>Clientes neste grupo ({list.length})</span>
              <span>{sentCountInTab} de {list.length} enviados</span>
            </div>

            {list.length === 0 ? (
              <div className="p-6 text-center bg-stone-50 border border-dashed border-stone-250 rounded-xl text-xs text-stone-500">
                Nenhum cliente pendente neste grupo. 🎉
              </div>
            ) : (
              <div className="divide-y divide-stone-150 border border-stone-200 rounded-xl overflow-hidden bg-white">
                {list.map((c) => {
                  const isSent = Boolean(sentMap[`${data.eventId}_${activeTab}_${c.id}`]);
                  const cleanPhone = (c.telefone || '').replace(/\D/g, '');
                  const hasPhone = cleanPhone.length >= 10;
                  return (
                    <div
                      key={c.id}
                      className={`px-3 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                        isSent ? 'bg-emerald-50/40' : 'bg-white'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-xs text-stone-900 truncate max-w-[200px]">
                            {c.nome}
                          </span>
                          {c.selectedCount > 0 && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                              {c.selectedCount} foto{c.selectedCount === 1 ? '' : 's'}
                            </span>
                          )}
                          {isSent && (
                            <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                              ✓ Enviado
                            </span>
                          )}
                        </div>
                        <p className="text-[10.5px] text-stone-500 truncate">
                          {c.telefone || 'Sem WhatsApp cadastrado'} {c.email ? `• ${c.email}` : ''}
                        </p>
                      </div>

                      {hasPhone ? (
                        <button
                          type="button"
                          onClick={() => {
                            const msg = compileMessage(c);
                            openWhatsAppSmart({ phone: c.telefone, text: msg, mode: waMode });
                            markAsSent(c.id);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors flex items-center gap-1 flex-shrink-0 cursor-pointer ${
                            isSent
                              ? 'bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                              : 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-2xs'
                          }`}
                        >
                          <span>{isSent ? '↻ Reenviar' : '💬 Enviar WhatsApp'}</span>
                        </button>
                      ) : (
                        <span className="text-[9.5px] text-stone-400 italic flex-shrink-0">Sem telefone</span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="p-3.5 bg-stone-50 border-t border-stone-200 flex items-center justify-between gap-2 flex-wrap flex-shrink-0">
          <div className="flex items-center gap-1.5 text-[10px]">
            <span className="font-bold uppercase tracking-wider text-stone-500">Abrir em:</span>
            <button
              type="button"
              onClick={() => handleToggleWaMode('web')}
              className={`px-2 py-1 rounded font-bold border transition-colors cursor-pointer ${
                waMode === 'web'
                  ? 'bg-stone-900 text-white border-stone-900'
                  : 'bg-white text-stone-600 border-stone-250 hover:border-stone-400'
              }`}
              title="Abre no WhatsApp Web reutilizando sempre a mesma aba do Edge/Chrome"
            >
              🌐 Web (aba única)
            </button>
            <button
              type="button"
              onClick={() => handleToggleWaMode('app')}
              className={`px-2 py-1 rounded font-bold border transition-colors cursor-pointer ${
                waMode === 'app'
                  ? 'bg-stone-900 text-white border-stone-900'
                  : 'bg-white text-stone-600 border-stone-250 hover:border-stone-400'
              }`}
              title="Abre direto no App WhatsApp Desktop do Windows sem abrir aba no navegador"
            >
              💻 App Windows
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

function FaceIndexingModal({ data, onClose, onStart }) {
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState({
    processed: data?.indexedCount || 0,
    total: data?.totalPhotos || 0,
    facesFound: 0,
    statusText: 'Pronto para iniciar a análise facial no seu computador (custo R$ 0,00).'
  });
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const cancelRef = React.useRef(false);

  if (!data) return null;

  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : 0;

  const handleStart = async () => {
    if (isRunning) return;
    cancelRef.current = false;
    setIsRunning(true);
    setErrorMsg('');
    setResult(null);
    try {
      const res = await onStart({
        onProgress: (p) => setProgress(p),
        shouldCancelRef: cancelRef,
        forceReindex: Boolean(data?.forceReindex)
      });
      setResult(res);
    } catch (err) {
      console.error('[FACE MODAL] Erro na indexação:', err);
      setErrorMsg(err?.message || 'Erro inesperado ao indexar rostos.');
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/75 z-[115] flex items-center justify-center p-4 animate-fade-in backdrop-blur-xs"
      onClick={() => { if (!isRunning) onClose(); }}
    >
      <div
        className="bg-white rounded-xl max-w-md w-full overflow-hidden shadow-2xl border border-stone-200 animate-reveal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-emerald-950 text-white p-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="text-xl">🤳</span>
            <div>
              <h3 className="font-serif-editorial text-lg leading-tight tracking-wide">
                {data?.forceReindex ? 'Reindexar via AWS Rekognition' : 'Indexar Rostos (AWS Rekognition)'}
              </h3>
              <p className="text-[10px] text-emerald-200 font-mono tracking-wider truncate max-w-xs">
                {data.galleryTitle} • {data.totalPhotos} fotos
              </p>
            </div>
          </div>
          {!isRunning && (
            <button type="button" onClick={onClose} className="text-emerald-200 hover:text-white text-xl leading-none">
              &times;
            </button>
          )}
        </div>

        <div className="p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              ⚠️ {errorMsg}
            </div>
          )}

          {result ? (
            <div className="text-center space-y-3 py-2">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-2xl">
                {result.cancelled ? '⏸️' : '✓'}
              </div>
              <h4 className="font-bold text-stone-900 text-sm">
                {result.cancelled ? 'Indexação pausada com progresso salvo!' : 'Reconhecimento facial ativado!'}
              </h4>
              <p className="text-xs text-stone-600 leading-relaxed">
                <strong>{result.indexed}</strong> de <strong>{result.total}</strong> fotos indexadas (<strong>{result.facesFound}</strong> rostos detectados).
              </p>
              <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">
                O botão <strong>🤳 Encontrar minhas fotos</strong> já está disponível para os clientes desta galeria!
                {result.cancelled && ' Você pode clicar em Continuar Indexação depois para completar o restante.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="bg-stone-50 border border-stone-200 rounded-lg p-3 text-xs text-stone-700 space-y-1">
                <p className="font-semibold text-stone-900">Como funciona:</p>
                <p className="text-[11px] leading-relaxed text-stone-600">
                  As fotos são indexadas via <strong>AWS Rekognition</strong> (alta precisão para crianças, corpo inteiro e grupos) em paralelo, salvando o progresso a cada 24 fotos. Você pode <strong>pausar e retomar</strong> quando quiser.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-stone-700">
                  <span className="truncate pr-2">{progress.statusText}</span>
                  <span className="font-mono flex-shrink-0">{pct}%</span>
                </div>
                <div className="w-full h-2.5 bg-stone-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="text-[10.5px] text-stone-500 text-center font-mono">
                  {progress.processed} / {progress.total} fotos • {progress.facesFound} rostos detectados
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="p-4 bg-stone-50 border-t border-stone-200 flex items-center justify-end gap-2.5">
          {result ? (
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
            >
              Concluir
            </button>
          ) : isRunning ? (
            <button
              type="button"
              onClick={() => { cancelRef.current = true; }}
              className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
            >
              ⏸️ Pausar e Salvar Progresso
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-stone-300 rounded text-xs font-bold text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleStart}
                className="px-5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-xs font-bold uppercase tracking-wider transition-colors shadow-sm cursor-pointer"
              >
                🤳 Iniciar Indexação
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function PurgeStorageModal({ data, onClose, onConfirm }) {
  const [confirmed, setConfirmed] = useState(false);
  const [isPurging, setIsPurging] = useState(false);
  const [progress, setProgress] = useState({ processed: 0, total: data?.activeFilesCount || 0, deleted: 0, errors: 0 });
  const [result, setResult] = useState(null);

  if (!data) return null;

  const handleRunPurge = async () => {
    if (!confirmed || isPurging) return;
    setIsPurging(true);
    try {
      const res = await onConfirm((p) => setProgress(p));
      setResult(res || { deleted: data.activeFilesCount, total: data.activeFilesCount, errors: 0 });
    } catch (err) {
      console.error('[STORAGE] Erro ao liberar Storage:', err);
      setResult({ deleted: progress.deleted, total: data.activeFilesCount, errors: 1, errorMessage: err?.message });
    } finally {
      setIsPurging(false);
    }
  };

  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 bg-black/75 z-[110] flex items-center justify-center p-4 animate-fade-in backdrop-blur-xs"
      onClick={() => { if (!isPurging) onClose(); }}
    >
      <div
        className="bg-white rounded-xl max-w-md w-full overflow-hidden shadow-2xl border border-stone-200 animate-reveal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-orange-950 text-white p-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="text-xl">🧹</span>
            <div>
              <h3 className="font-serif-editorial text-lg leading-tight tracking-wide">
                Liberar Espaço no Storage
              </h3>
              <p className="text-[10px] text-orange-200 font-mono tracking-wider truncate max-w-xs">
                {data.galleryTitle} • {data.activeFilesCount} imagens (~{data.totalSizeMB} MB)
              </p>
            </div>
          </div>
          {!isPurging && (
            <button
              type="button"
              onClick={onClose}
              className="text-orange-200 hover:text-white text-xl leading-none"
            >
              &times;
            </button>
          )}
        </div>

        <div className="p-5 space-y-4">
          {result ? (
            <div className="space-y-3 text-center py-2">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-2xl">
                ✓
              </div>
              <h4 className="font-bold text-stone-900 text-sm">
                Storage liberado com sucesso!
              </h4>
              <p className="text-xs text-stone-600 leading-relaxed">
                <strong>{result.deleted}</strong> de <strong>{result.total}</strong> imagens foram removidas do Firebase Storage.
                {result.errors > 0 && ` (${result.errors} erro(s) durante a remoção)`}
              </p>
              <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">
                Todo o histórico da galeria, clientes e os <strong>nomes das {data.selectedCount} fotos selecionadas</strong> continuam salvos no painel (incluindo copiar para Lightroom/Windows).
              </p>
            </div>
          ) : isPurging ? (
            <div className="space-y-3 py-3">
              <div className="flex items-center justify-between text-xs font-semibold text-stone-700">
                <span>Removendo imagens do Firebase Storage...</span>
                <span className="font-mono">{pct}%</span>
              </div>
              <div className="w-full h-2.5 bg-stone-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-orange-600 transition-all duration-200"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="text-[11px] text-stone-500 text-center font-mono">
                {progress.processed} / {progress.total} arquivos processados
              </p>
            </div>
          ) : (
            <>
              <div className="bg-red-50 border border-red-200/90 rounded-lg p-3 text-xs text-red-900 space-y-1">
                <p className="font-bold text-red-950 uppercase tracking-wider text-[10px]">
                  ⚠️ O que será apagado permanentemente
                </p>
                <p className="text-[11.5px] leading-snug">
                  Os <strong>{data.activeFilesCount} arquivos de imagem (~{data.totalSizeMB} MB)</strong> serão excluídos do Firebase Storage para liberar espaço. O cliente não conseguirá mais visualizar as fotos online nesta galeria.
                </p>
              </div>

              <div className="bg-emerald-50 border border-emerald-200/90 rounded-lg p-3 text-xs text-emerald-900 space-y-1">
                <p className="font-bold text-emerald-950 uppercase tracking-wider text-[10px]">
                  ✅ O que será mantido no banco de dados
                </p>
                <p className="text-[11.5px] leading-snug">
                  A galeria, os clientes vinculados, todo o histórico e os <strong>nomes das {data.selectedCount} fotos selecionadas</strong> (botões de copiar para Lightroom e Windows continuam funcionando normalmente).
                </p>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-stone-200 bg-stone-50 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="mt-0.5 rounded border-stone-300 text-orange-700 focus:ring-orange-600"
                />
                <span className="text-[11.5px] text-stone-700 leading-snug">
                  Confirmo que já finalizei o uso online destas fotos e desejo <strong>apagar os arquivos do Storage</strong> mantendo o histórico.
                </span>
              </label>
            </>
          )}
        </div>

        <div className="p-4 bg-stone-50 border-t border-stone-200 flex items-center justify-end gap-2.5">
          {result ? (
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
            >
              Concluir
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={isPurging}
                onClick={onClose}
                className="px-4 py-2 border border-stone-300 rounded text-xs font-bold text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!confirmed || isPurging}
                onClick={handleRunPurge}
                className="px-5 py-2 bg-orange-700 hover:bg-orange-800 disabled:bg-stone-300 disabled:text-stone-500 text-white rounded text-xs font-bold uppercase tracking-wider transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                <span>🧹 Apagar Imagens do Storage</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ReopenSelectionModal({ data, onClose, onConfirm }) {
  const [lockPhotos, setLockPhotos] = useState(data.defaultLock !== false);

  if (!data) return null;

  return (
    <div 
      className="fixed inset-0 bg-stone-950/70 backdrop-blur-sm z-[70] flex items-center justify-center p-4 animate-fade-in"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-xl shadow-2xl border border-stone-200 max-w-md w-full overflow-hidden animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-stone-900 text-white p-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="text-xl">🔄</span>
            <div>
              <h3 className="font-serif-editorial text-base font-semibold tracking-wide text-white">
                Reabrir Seleção de Fotos
              </h3>
              <p className="text-[10px] text-stone-300 font-mono tracking-wider truncate max-w-xs">
                {data.galleryTitle} {data.clientName ? `• ${data.clientName}` : ''}
              </p>
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose}
            className="text-stone-400 hover:text-white text-xl leading-none"
          >
            &times;
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="bg-amber-50 border border-amber-200/80 rounded-lg p-3 text-xs text-amber-900 flex items-start gap-2.5">
            <span className="text-base flex-shrink-0">📸</span>
            <div>
              <p className="font-semibold text-amber-950">
                {data.selectedCount > 0 
                  ? `${data.clientName ? `${data.clientName} possui` : 'A galeria possui'} ${data.selectedCount} foto${data.selectedCount > 1 ? 's' : ''} selecionada${data.selectedCount > 1 ? 's' : ''}.` 
                  : 'Nenhuma foto selecionada ainda.'}
              </p>
              <p className="text-[11px] text-amber-800/90 mt-0.5">
                Escolha abaixo como as fotos já escolhidas devem ser tratadas ao reabrir:
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <label 
              onClick={() => setLockPhotos(true)}
              className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                lockPhotos 
                  ? 'border-stone-900 bg-stone-50 ring-1 ring-stone-900' 
                  : 'border-stone-200 hover:border-stone-300 bg-white'
              }`}
            >
              <input 
                type="radio" 
                name="reopen_lock_option" 
                checked={lockPhotos} 
                onChange={() => setLockPhotos(true)}
                className="mt-1 text-stone-900 focus:ring-stone-900"
              />
              <div className="flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-stone-900 uppercase tracking-wide">
                    🔒 Travar fotos anteriores
                  </span>
                  <span className="text-[9px] bg-emerald-100 text-emerald-800 font-extrabold px-1.5 py-0.2 rounded">
                    Recomendado
                  </span>
                </div>
                <p className="text-[11px] text-stone-600 mt-1 leading-snug">
                  O cliente <strong>não poderá desmarcar nem trocar</strong> as fotos que já havia selecionado, podendo apenas <strong>adicionar fotos novas</strong>.
                </p>
              </div>
            </label>

            <label 
              onClick={() => setLockPhotos(false)}
              className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                !lockPhotos 
                  ? 'border-stone-900 bg-stone-50 ring-1 ring-stone-900' 
                  : 'border-stone-200 hover:border-stone-300 bg-white'
              }`}
            >
              <input 
                type="radio" 
                name="reopen_lock_option" 
                checked={!lockPhotos} 
                onChange={() => setLockPhotos(false)}
                className="mt-1 text-stone-900 focus:ring-stone-900"
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-stone-900 uppercase tracking-wide">
                  🔓 Reabrir totalmente liberado
                </span>
                <p className="text-[11px] text-stone-600 mt-1 leading-snug">
                  O cliente terá <strong>liberdade total</strong> para alterar tudo: desmarcar fotos anteriores, trocar ou escolher outras fotos.
                </p>
              </div>
            </label>
          </div>
        </div>

        <div className="p-4 bg-stone-50 border-t border-stone-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-stone-300 rounded text-xs font-bold text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onConfirm(lockPhotos)}
            className="px-5 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded text-xs font-bold uppercase tracking-wider transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer"
          >
            <span>{lockPhotos ? '🔒 Reabrir com Travas' : '🔓 Reabrir Liberado'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function ClientLimitInput({ eventId, clientId, initialValue, placeholder, onUpdate }) {
  const [val, setVal] = useState(initialValue !== undefined && initialValue !== null ? initialValue : '');

  useEffect(() => {
    setVal(initialValue !== undefined && initialValue !== null ? initialValue : '');
  }, [initialValue]);

  const handleChange = (e) => {
    setVal(e.target.value);
  };

  const handleBlurOrEnter = () => {
    onUpdate(eventId, clientId, val);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.target.blur();
    }
  };

  return (
    <input
      type="number"
      min="0"
      onWheel={(e) => e.currentTarget.blur()}
      value={val}
      onChange={handleChange}
      onBlur={handleBlurOrEnter}
      onKeyDown={handleKeyDown}
      placeholder={placeholder}
      className="w-10 px-1 border border-stone-250 rounded text-center text-[9px] font-bold focus:outline-none focus:border-stone-900 bg-white"
      title="Limite individual (deixe em branco para usar o limite geral. Pressione Enter ou clique fora para salvar)"
    />
  );
}

function ClientExtrasCheckbox({ eventId, clientId, initialValue, onUpdate }) {
  const [checked, setChecked] = useState(!!initialValue);

  useEffect(() => {
    setChecked(!!initialValue);
  }, [initialValue]);

  const handleChange = (e) => {
    const newVal = e.target.checked;
    setChecked(newVal);
    onUpdate(eventId, clientId, newVal);
  };

  return (
    <label className="relative inline-flex items-center cursor-pointer select-none" title="Permitir fotos extras para este cliente">
      <input
        type="checkbox"
        checked={checked}
        onChange={handleChange}
        className="sr-only peer"
      />
      <div className="w-6 h-3 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-stone-400 after:rounded-full after:h-2 after:w-2 after:transition-all peer-checked:bg-stone-900 peer-checked:after:bg-white font-sans"></div>
      <span className="ml-1 text-[8px] font-extrabold text-stone-500 uppercase tracking-widest font-sans">Extras</span>
    </label>
  );
}

function InlineAssociateClient({ evento, clientes, associatedClients, forceOpenSignal = null, onAssociate, onAddAndAssociate }) {
  const [showForm, setShowForm] = useState(false);
  const [mode, setMode] = useState('select'); // 'select' | 'new'
  const [selectedId, setSelectedId] = useState('');
  const [newClient, setNewClient] = useState({ nome: '', email: '', telefone: '', senha: '' });
  const [limiteFotos, setLimiteFotos] = useState('');
  const [permitirExtras, setPermitirExtras] = useState(true);

  useEffect(() => {
    if (forceOpenSignal?.id && forceOpenSignal.id === evento?.id) {
      setShowForm(true);
    }
  }, [forceOpenSignal, evento?.id]);

  const unassociated = clientes.filter(c => !associatedClients.some(ac => ac.id === c.id));

  const handleAssociateClick = () => {
    if (mode === 'select') {
      if (!selectedId) return;
      onAssociate(selectedId, limiteFotos, permitirExtras);
      setSelectedId('');
      setLimiteFotos('');
      setPermitirExtras(true);
      setShowForm(false);
    } else {
      if (!newClient.nome || !newClient.email || !newClient.telefone) {
        alert("Preencha todos os dados!");
        return;
      }
      onAddAndAssociate(newClient, limiteFotos, permitirExtras);
      setNewClient({ nome: '', email: '', telefone: '', senha: '' });
      setLimiteFotos('');
      setPermitirExtras(true);
      setShowForm(false);
    }
  };

  const hasNoClients = associatedClients.length === 0;

  if (!showForm) {
    if (hasNoClients) {
      return (
        <div className="mt-2 p-4 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 flex items-center justify-center text-sm shrink-0">
              👤
            </span>
            <div>
              <div className="text-xs font-bold text-stone-900">
                Nenhum cliente vinculado ainda
              </div>
              <p className="text-[11px] text-stone-600 mt-0.5 leading-snug">
                Vincule um cliente já cadastrado ou cadastre um novo agora para liberar o acesso individual.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="px-4 py-2 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-[10px] font-bold uppercase tracking-widest shadow-xs shrink-0 transition-colors"
          >
            + Vincular Cliente
          </button>
        </div>
      );
    }

    return (
      <button
        type="button"
        onClick={() => setShowForm(true)}
        className="w-full py-2.5 px-4 bg-amber-50/70 hover:bg-stone-900 text-stone-900 hover:text-white border-2 border-dashed border-amber-300 hover:border-stone-900 rounded-xl text-[10px] font-bold uppercase tracking-widest inline-flex items-center justify-center gap-2 transition-all shadow-2xs mt-2"
      >
        <span className="text-sm leading-none">👤</span>
        <span>+ Vincular Novo Cliente a esta Galeria</span>
      </button>
    );
  }

  return (
    <div className="p-4 bg-white border-2 border-stone-900/20 rounded-xl shadow-md space-y-3 mt-2 animate-reveal">
      <div className="flex justify-between items-center border-b border-stone-200 pb-2">
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-lg bg-stone-900 text-white text-xs flex items-center justify-center">
            👤
          </span>
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-900">
            Vincular Cliente à Galeria
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(false)}
          className="px-2 py-1 rounded-md text-[10px] font-bold text-red-600 hover:bg-red-50 uppercase transition-colors"
        >
          Cancelar
        </button>
      </div>

      <div className="flex bg-stone-100 p-1 rounded-lg border border-stone-200 text-[10px] font-bold uppercase">
        <button
          type="button"
          onClick={() => setMode('select')}
          className={`flex-1 py-1.5 rounded-md transition-all ${mode === 'select' ? 'bg-stone-900 text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'}`}
        >
          Cliente Existente
        </button>
        <button
          type="button"
          onClick={() => setMode('new')}
          className={`flex-1 py-1.5 rounded-md transition-all ${mode === 'new' ? 'bg-stone-900 text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'}`}
        >
          + Cadastrar Novo
        </button>
      </div>

      {mode === 'select' ? (
        <div>
          <SearchableClientSelect
            clients={unassociated}
            value={selectedId}
            onChange={setSelectedId}
            compact
            placeholder="Digite o nome ou e-mail do cliente..."
          />
        </div>
      ) : (
        <div className="space-y-2 text-xs">
          <input
            type="text"
            placeholder="Nome Completo"
            value={newClient.nome}
            onChange={(e) => setNewClient({ ...newClient, nome: e.target.value })}
            className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:outline-none focus:border-stone-900 bg-white"
          />
          <input
            type="email"
            placeholder="E-mail"
            value={newClient.email}
            onChange={(e) => setNewClient({ ...newClient, email: e.target.value })}
            className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:outline-none focus:border-stone-900 bg-white"
          />
          <input
            type="text"
            placeholder="Telefone / WhatsApp"
            value={newClient.telefone}
            onChange={(e) => setNewClient({ ...newClient, telefone: e.target.value })}
            className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:outline-none focus:border-stone-900 bg-white"
          />
          {evento.acesso_restrito && (
            <input
              type="password"
              placeholder="Senha de Acesso"
              value={newClient.senha}
              onChange={(e) => setNewClient({ ...newClient, senha: e.target.value })}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:outline-none focus:border-stone-900 bg-white"
            />
          )}
        </div>
      )}

      {!evento.selecao_livre && (
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="space-y-1">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-600">Limite de Fotos</label>
            <input
              type="number"
              min="0"
              onWheel={(e) => e.currentTarget.blur()}
              placeholder={`Geral (${evento.limite_fotos !== undefined && evento.limite_fotos !== null ? evento.limite_fotos : 'Sem limite'})`}
              value={limiteFotos}
              onChange={(e) => setLimiteFotos(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-stone-300 rounded-lg focus:outline-none focus:border-stone-900 bg-white"
            />
          </div>
          <div className="flex flex-col justify-end pb-2">
            <label className="relative inline-flex items-center cursor-pointer select-none">
              <input
                type="checkbox"
                checked={permitirExtras}
                onChange={(e) => setPermitirExtras(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-8 h-4 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-stone-500 after:rounded-full after:h-2.5 after:w-2.5 after:transition-all peer-checked:bg-stone-900 peer-checked:after:bg-white font-sans"></div>
              <span className="ml-1.5 text-[10px] font-bold text-stone-800 uppercase tracking-wider font-sans">Fotos Extras</span>
            </label>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={handleAssociateClick}
        className="w-full py-2.5 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-[11px] font-bold uppercase tracking-widest transition-all shadow-sm"
      >
        ✓ Vincular Acesso à Galeria
      </button>
    </div>
  );
}
