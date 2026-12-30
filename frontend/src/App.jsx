import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
const loadAdminDashboardModule = () => import('./pages/AdminDashboard');
const AdminDashboard = lazy(loadAdminDashboardModule);
const UploadQueue = lazy(() => import('./components/UploadQueue'));
const PhotoVirtualGrid = lazy(() => import('./components/PhotoVirtualGrid'));
const AlbumProof3DViewer = lazy(() => import('./components/AlbumProof3DViewer'));
const ContractSignViewer = lazy(() => import('./components/ContractSignViewer'));
import { sendClientCredentialsEmail, sendSelectionFinalizedEmails } from './lib/brevo';
import { notifyOfficialWhatsAppEvent } from './lib/whatsappApi';
import { logActivity, deleteActivityLog, ACTIVITY_TYPES } from './lib/activityLog';
import { db, auth, storage } from './lib/firebase';
import {
  normalizePhotoItem,
  loadEventChunkedPhotos,
  loadEventChunkedPhotosWithVisiveis,
  mergeVisiveisIntoSelecoes,
  saveClientVisiveisChunk,
  appendClientVisiveisChunk,
  saveEventChunkedPhotos,
  appendPhotoToChunkedEvent,
  migrateEventToChunks,
  deleteEventChunkedPhotos
} from './lib/photoChunks';
import { collection, onSnapshot, doc, setDoc, updateDoc, deleteDoc, arrayUnion, deleteField, query, where, getDocs, orderBy, limit } from 'firebase/firestore';
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'firebase/auth';
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'firebase/storage';
import {
  DEFAULT_ABOUT_CONFIG,
  DEFAULT_HERO_CONFIG,
  DEFAULT_PORTFOLIO_CATEGORIES,
  buildWhatsAppQuoteUrl,
  formatDateBR,
  parseSortableDate,
  getContentSlug,
  getPortfolioPhotoAlt,
  getCleanDescription,
  hasActiveAboutContent,
  getActiveOrderedItems,
  splitContactAndSecrets,
  stripSecretsFromPublicContact
} from './lib/siteConfig';
import { applySeoMetadata, applyTrackingTags } from './lib/seo';
import {
  WhatsAppCtaBanner,
  FloatingWhatsAppButton,
  AboutSection,
  ServicesSection,
  TestimonialsSection,
  NotFoundPage
} from './components/PublicSiteSections';

// Allowlist de contas administradoras autorizadas no painel
const ADMIN_ALLOWLIST = String(
  import.meta.env.VITE_ADMIN_EMAILS || 'wilksonfotografias@gmail.com'
)
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

function isAllowedAdminEmail(email) {
  if (!email) return false;
  if (ADMIN_ALLOWLIST.length === 0) return true;
  return ADMIN_ALLOWLIST.includes(String(email).trim().toLowerCase());
}

// Dados iniciais de fallback
const defaultClientes = [
  { id: 'cli_1', nome: 'Rafaela & Augusto', email: 'rafaela.augusto@email.com', telefone: '(11) 98888-7777', senha: '123456' },
  { id: 'cli_2', nome: 'Beatriz Costa', email: 'beatriz@email.com', telefone: '(21) 97777-6666', senha: '123456' }
];

const defaultEventos = [
  {
    id: 'evt_1',
    id_cliente: 'cli_1',
    titulo: 'Casamento Rafaela & Augusto',
    data: '2026-06-18',
    limite_fotos: 25,
    status: 'ativa',
    token: 'casamento-rafaela-augusto',
    selecao_livre: false,
    permitir_extras: true,
    valor_foto_extra: 20.0,
    marca_dagua_ativa: true,
    marca_dagua_texto: 'WILKSON FOTOGRAFIAS',
    marca_dagua_opacidade: 30,
    marca_dagua_miniaturas: true,
    marca_dagua_expandida: true,
    tipo_galeria: 'casamento',
    permitir_download: true,
    pagamento_extras_confirmado: false,
    fotos: [] // Vazio inicialmente; aciona o gerador de 10.000 fotos na demo.
  }
];

const defaultPortfolio = [
  // Casamentos
  { id: 'p1', name: 'Casamento 1', url: 'https://images.unsplash.com/photo-1519741497674-611481863552?w=800&auto=format&fit=crop&q=80', category: 'casamentos', size: 180 * 1024 },
  { id: 'p2', name: 'Casamento 2', url: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=800&auto=format&fit=crop&q=80', category: 'casamentos', size: 190 * 1024 },
  { id: 'p3', name: 'Casamento 3', url: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=800&auto=format&fit=crop&q=80', category: 'casamentos', size: 210 * 1024 },
  
  // Infantil
  { id: 'p4', name: 'Infantil 1', url: 'https://images.unsplash.com/photo-1502086223501-7ea6ecd79368?w=800&auto=format&fit=crop&q=80', category: 'infantil', size: 150 * 1024 },
  { id: 'p5', name: 'Infantil 2', url: 'https://images.unsplash.com/photo-1519689680058-324335c77ebe?w=800&auto=format&fit=crop&q=80', category: 'infantil', size: 170 * 1024 },
  
  // Formatura
  { id: 'p6', name: 'Formatura 1', url: 'https://images.unsplash.com/photo-1523050854058-8df90110c9f1?w=800&auto=format&fit=crop&q=80', category: 'formatura', size: 220 * 1024 },
  { id: 'p7', name: 'Formatura 2', url: 'https://images.unsplash.com/photo-1541339907198-e08756dedf3f?w=800&auto=format&fit=crop&q=80', category: 'formatura', size: 200 * 1024 },
  
  // Corporativo
  { id: 'p8', name: 'Corporativo 1', url: 'https://images.unsplash.com/photo-1560250097-0b93528c311a?w=800&auto=format&fit=crop&q=80', category: 'corporativo', size: 160 * 1024 },
  { id: 'p9', name: 'Corporativo 2', url: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=800&auto=format&fit=crop&q=80', category: 'corporativo', size: 180 * 1024 }
];

export default function App() {
  // Firestore é a única fonte de dados — estados iniciam vazios ou com cache local leve para renderização instantânea
  const [clientes, setClientes] = useState(() => {
    try {
      const cached = localStorage.getItem('wilkson_admin_clientes_v1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [eventos, setEventos] = useState(() => {
    try {
      const cached = localStorage.getItem('wilkson_admin_eventos_v1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [isAdminDataLoading, setIsAdminDataLoading] = useState(false);
  const loadedChunkEventsRef = React.useRef(new Set());
  const [portfolio, setPortfolio] = useState(() => {
    try {
      const cached = localStorage.getItem('wilkson_portfolio_destaques_v1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [realWeddings, setRealWeddings] = useState([]);
  const [blogPosts, setBlogPosts] = useState([]);
  const [categoriasFornecedores, setCategoriasFornecedores] = useState([]);
  const [fornecedores, setFornecedores] = useState([]);
  const [activityLogs, setActivityLogs] = useState([]);
  const [magicEvent, setMagicEvent] = useState(null);
  const [magicClient, setMagicClient] = useState(null);

  // Helper centralizado para registrar eventos no histórico de atividades
  const recordActivity = (payload) => {
    logActivity(db, payload).then((entry) => {
      if (!db && entry) {
        setActivityLogs((prev) => [entry, ...prev].slice(0, 300));
      }
    });
  };

  const handleDeleteActivityLog = async (logId) => {
    if (!logId) return;
    if (db) {
      await deleteActivityLog(db, logId);
    } else {
      setActivityLogs((prev) => prev.filter((item) => item.id !== logId));
    }
  };

  const handleClearAllActivityLogs = async () => {
    if (db) {
      try {
        await Promise.all((activityLogs || []).map((item) => deleteActivityLog(db, item.id)));
      } catch (err) {
        console.error('[ACTIVITY LOG] Erro ao limpar histórico:', err);
      }
    } else {
      setActivityLogs([]);
    }
  };

  // Derivar selecoes de eventos em tempo real
  const selecoes = useMemo(() => {
    const list = [];
    (eventos || []).forEach(evt => {
      if (evt.selecoes_clientes) {
        Object.entries(evt.selecoes_clientes).forEach(([clientId, selData]) => {
          list.push({
            id: `${evt.id}_${clientId}`,
            id_evento: evt.id,
            id_cliente: clientId,
            ...selData
          });
        });
      }
    });
    // Adiciona as seleções do evento mágico atual (clientes) se ele não estiver na lista global de eventos (o que ocorre com não-admins)
    if (magicEvent && !(eventos || []).some(e => e.id === magicEvent.id)) {
      if (magicEvent.selecoes_clientes) {
        Object.entries(magicEvent.selecoes_clientes).forEach(([clientId, selData]) => {
          list.push({
            id: `${magicEvent.id}_${clientId}`,
            id_evento: magicEvent.id,
            id_cliente: clientId,
            ...selData
          });
        });
      }
    }
    return list;
  }, [eventos, magicEvent]);
  const [activeClient, setActiveClient] = useState(null);

  // Navegação e Controle de Rotas
  const [activeTab, setActiveTab] = useState('client'); // 'client' | 'admin' | 'uploader' | 'magic-client' | 'album-proof'
  const [activeEventId, setActiveEventId] = useState(null);
  const [selectedGalleryToken, setSelectedGalleryToken] = useState(null);
  const [selectedGalleryClientParam, setSelectedGalleryClientParam] = useState(null);
  const [selectedAlbumSlug, setSelectedAlbumSlug] = useState(null);
  const [selectedContractSlug, setSelectedContractSlug] = useState(null);

  // Estados do Portfólio Público
  const [portfolioCategory, setPortfolioCategory] = useState('todos');
  const [lightboxIndex, setLightboxIndex] = useState(null);
  const [showClientLogin, setShowClientLogin] = useState(false);
  const [clientModalTab, setClientModalTab] = useState('login'); // 'login' | 'register'
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [registerNome, setRegisterNome] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [registerTelefone, setRegisterTelefone] = useState('');
  const [registerGalleryToken, setRegisterGalleryToken] = useState('');

  // Estados de Exibição de Blog e Histórias
  const [selectedWeddingId, setSelectedWeddingId] = useState(null);
  const [selectedBlogPostId, setSelectedBlogPostId] = useState(null);
  const [selectedVendorCategory, setSelectedVendorCategory] = useState('cerimonial');

  // Sincroniza a categoria de fornecedores selecionada na parte pública caso ela seja removida
  useEffect(() => {
    if (categoriasFornecedores.length > 0) {
      const exists = categoriasFornecedores.some(c => c.id === selectedVendorCategory);
      if (!exists) {
        const hasCerimonial = categoriasFornecedores.some(c => c.id === 'cerimonial');
        setSelectedVendorCategory(hasCerimonial ? 'cerimonial' : categoriasFornecedores[0].id);
      }
    }
  }, [categoriasFornecedores, selectedVendorCategory]);
  const [showAllPortfolio, setShowAllPortfolio] = useState(false);
  const [loadFullPortfolio, setLoadFullPortfolio] = useState(false);
  const [loadPreviews, setLoadPreviews] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingStorySlug, setPendingStorySlug] = useState(null);
  const [pendingBlogSlug, setPendingBlogSlug] = useState(null);

  // Recuperação de acesso/senha da Área do Cliente
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryFeedback, setRecoveryFeedback] = useState(null);

  // Seções editáveis do site público (ocultas quando vazias/inativas)
  const [siteAbout, setSiteAbout] = useState(DEFAULT_ABOUT_CONFIG);
  const [siteServices, setSiteServices] = useState([]);
  const [siteTestimonials, setSiteTestimonials] = useState([]);
  const [portfolioCategories, setPortfolioCategories] = useState(DEFAULT_PORTFOLIO_CATEGORIES);
  // Segredos de integrações (lidos APENAS quando o admin está autenticado)
  const [privateIntegrations, setPrivateIntegrations] = useState({});

  const [contato, setContato] = useState({
    telefone: '',
    whatsapp: '',
    instagram: '',
    email: '',
    endereco: 'Imperatriz - MA',
    mercado_pago_ativo: true
  });
  const [templateMensagem, setTemplateMensagem] = useState(
    "Oi, {nome}. Tudo bem?\n\nA galeria {titulo} já está disponível.\nO prazo para a seleção das fotos é dia {prazo}.\n\n{observacoes}Para acessar a galeria use os dados abaixo:\n\nLink de acesso: {link}\nE-mail: {email}\nSenha: {senha}\n\nQualquer dúvida estou à disposição!"
  );
  const [templateAutocadastro, setTemplateAutocadastro] = useState(
    'Olá! 📸 As fotos da {titulo} já estão disponíveis!\n\n{link}\n\nComo acessar:\n* Já tem cadastro? É só inserir seu e-mail.\n* Primeiro acesso? Faça um cadastro rápido (nome, e-mail e telefone).\n\n💡 Dica: Dentro da galeria, clique em "🤳 Encontrar minhas fotos" e envie uma selfie que o sistema separa todas as suas fotos automaticamente!\n\nQualquer dúvida, estou à disposição!'
  );
  const [categoriasGaleria, setCategoriasGaleria] = useState([
    'Formaturas',
    'Casamentos',
    'Ensaios',
    'Infantil',
    'Corporativo',
    'Outros'
  ]);

  // Estados de Autenticação do Administrador (Firebase Auth)
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [isAdminAuthChecked, setIsAdminAuthChecked] = useState(!auth);
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminLoginError, setAdminLoginError] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  // Controle de autenticação para galerias restritas (Login + Senha)
  const [authenticatedGalleries, setAuthenticatedGalleries] = useState(() => {
    try {
      const saved = sessionStorage.getItem('wilkson_auth_galleries');
      return saved ? JSON.parse(saved) : {};
    } catch (e) {
      return {};
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('wilkson_auth_galleries', JSON.stringify(authenticatedGalleries));
    } catch (e) {}
  }, [authenticatedGalleries]);

  // Bootstrap rápido via Edge Cache (/api/public-bootstrap) para acelerar LCP mobile
  useEffect(() => {
    let cancelled = false;
    const promise =
      typeof window !== 'undefined' && window.__WILKSON_BOOTSTRAP_PROMISE__
        ? window.__WILKSON_BOOTSTRAP_PROMISE__
        : fetch('/api/public-bootstrap').then((r) => (r.ok ? r.json() : null)).catch(() => null);

    Promise.resolve(promise).then((data) => {
      if (cancelled || !data || !data.ok) return;
      if (data.contato) {
        setContato((prev) => ({ ...prev, ...stripSecretsFromPublicContact(data.contato) }));
      }
      if (Array.isArray(data.portfolio) && data.portfolio.length > 0) {
        setPortfolio((prev) => (prev && prev.length > 0 ? prev : data.portfolio));
        setIsLoading(false);
      }
      if (data.about) {
        setSiteAbout((prev) => ({ ...prev, ...data.about }));
      }
      if (Array.isArray(data.portfolioCategories) && data.portfolioCategories.length > 0) {
        setPortfolioCategories(data.portfolioCategories);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Dispara o carregamento dos previews em segundo plano após o carregamento principal (evita competir com o Hero/LCP)
  useEffect(() => {
    const timer = setTimeout(() => {
      setLoadPreviews(true);
    }, 1800);
    return () => clearTimeout(timer);
  }, []);

  // Sincronizar dados públicos do Firestore em tempo real com controle de Loading inicial leve
  useEffect(() => {
    if (!db) {
      setIsLoading(false);
      return;
    }

    console.log("[FIREBASE] Ativando ouvinte de portfólio destacado para carregamento inicial...");

    let loadedCollections = {
      portfolioDestaques: false
    };

    const checkAllLoaded = (collectionName) => {
      loadedCollections[collectionName] = true;
      if (Object.values(loadedCollections).every(val => val === true)) {
        setIsLoading(false);
      }
    };

    // Buscando apenas as fotos destacadas (destaque === true) se o portfólio completo não for requisitado
    const qPortfolioDestaques = query(collection(db, "portfolio"), where("destaque", "==", true));
    
    const unsubscribePortfolioDestaques = onSnapshot(qPortfolioDestaques, (snapshot) => {
      if (loadFullPortfolio) {
        checkAllLoaded('portfolioDestaques');
        return;
      }
      const docs = [];
      snapshot.forEach((doc) => {
        docs.push({ id: doc.id, ...doc.data() });
      });
      setPortfolio(docs);
      try {
        const lightweight = docs.slice(0, 24).map(({ id, name, url, category, destaque, banner }) => ({
          id, name, url, category, destaque, banner
        }));
        localStorage.setItem('wilkson_portfolio_destaques_v1', JSON.stringify(lightweight));
      } catch (e) {}
      checkAllLoaded('portfolioDestaques');
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar portfólio destacado:", error);
      checkAllLoaded('portfolioDestaques');
    });

    const unsubscribeContato = onSnapshot(doc(db, "configuracoes", "contato"), (docSnap) => {
      if (docSnap.exists()) {
        setContato(stripSecretsFromPublicContact(docSnap.data()));
      }
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar contatos:", error);
    });

    const unsubscribeSiteAbout = onSnapshot(doc(db, "configuracoes", "site_sobre"), (docSnap) => {
      if (docSnap.exists()) {
        setSiteAbout({ ...DEFAULT_ABOUT_CONFIG, ...docSnap.data() });
      }
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar Sobre:", error);
    });

    const unsubscribePortfolioCats = onSnapshot(doc(db, "configuracoes", "categorias_portfolio"), (docSnap) => {
      if (docSnap.exists() && Array.isArray(docSnap.data().categorias) && docSnap.data().categorias.length > 0) {
        setPortfolioCategories(docSnap.data().categorias);
      } else {
        setPortfolioCategories(DEFAULT_PORTFOLIO_CATEGORIES);
      }
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar categorias do portfólio:", error);
    });

    const unsubscribeTemplate = onSnapshot(doc(db, "configuracoes", "template_mensagem"), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (typeof data.texto === 'string' && data.texto.trim()) {
          setTemplateMensagem(data.texto);
        }
        if (typeof data.texto_autocadastro === 'string' && data.texto_autocadastro.trim()) {
          setTemplateAutocadastro(data.texto_autocadastro);
        }
      }
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar template de mensagem:", error);
    });

    const defaultCategoriasGaleria = ['Formaturas', 'Casamentos', 'Ensaios', 'Infantil', 'Corporativo', 'Outros'];
    const unsubscribeCategoriasGaleria = onSnapshot(doc(db, "configuracoes", "categorias_galeria"), (docSnap) => {
      if (docSnap.exists() && docSnap.data().categorias) {
        setCategoriasGaleria(docSnap.data().categorias);
      } else {
        setCategoriasGaleria(defaultCategoriasGaleria);
      }
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar categorias de galeria:", error);
    });

    return () => {
      unsubscribePortfolioDestaques();
      unsubscribeContato();
      unsubscribeSiteAbout();
      unsubscribePortfolioCats();
      unsubscribeTemplate();
      unsubscribeCategoriasGaleria();
    };
  }, [db, loadFullPortfolio]);

  // Ouvintes para Serviços e Depoimentos públicos (carregados sob demanda / após boot inicial)
  useEffect(() => {
    if (!db || (!isAdminAuthenticated && activeTab !== 'servicos' && !loadPreviews)) return;
    const unsubServices = onSnapshot(collection(db, "site_servicos"), (snapshot) => {
      const docs = [];
      snapshot.forEach((d) => docs.push({ id: d.id, ...d.data() }));
      setSiteServices(docs);
    }, (err) => console.error("[FIREBASE] Erro ao sincronizar serviços:", err));

    const unsubTestimonials = onSnapshot(collection(db, "site_depoimentos"), (snapshot) => {
      const docs = [];
      snapshot.forEach((d) => docs.push({ id: d.id, ...d.data() }));
      setSiteTestimonials(docs);
    }, (err) => console.error("[FIREBASE] Erro ao sincronizar depoimentos:", err));

    return () => {
      unsubServices();
      unsubTestimonials();
    };
  }, [db, activeTab, loadPreviews, isAdminAuthenticated]);

  // Segredos de integrações: lidos EXCLUSIVAMENTE quando o administrador está autenticado
  useEffect(() => {
    if (!db || !isAdminAuthenticated) {
      setPrivateIntegrations({});
      return;
    }
    const unsubPrivate = onSnapshot(doc(db, "configuracoes_privadas", "integracoes"), (docSnap) => {
      if (docSnap.exists()) {
        setPrivateIntegrations(docSnap.data() || {});
      } else {
        setPrivateIntegrations({});
      }
    }, (err) => {
      console.warn("[FIREBASE] Não foi possível ler configuracoes_privadas/integracoes:", err?.message || err);
    });
    return () => unsubPrivate();
  }, [db, isAdminAuthenticated]);

  // Ouvinte para o Portfólio completo quando solicitado (ou para Administradores)
  useEffect(() => {
    if (!db || (!loadFullPortfolio && !isAdminAuthenticated)) return;

    console.log("[FIREBASE] Ativando ouvinte de portfólio COMPLETO...");
    const unsubscribe = onSnapshot(collection(db, "portfolio"), (snapshot) => {
      const docs = [];
      snapshot.forEach((doc) => {
        docs.push({ id: doc.id, ...doc.data() });
      });
      setPortfolio(docs);
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar portfólio completo:", error);
    });

    return () => unsubscribe();
  }, [db, loadFullPortfolio, isAdminAuthenticated]);

  // Ouvinte para o Casamentos Reais (Histórias) carregado sob demanda
  useEffect(() => {
    if (!db || (!isAdminAuthenticated && activeTab !== 'real-weddings' && !selectedWeddingId && !loadPreviews)) return;

    console.log("[FIREBASE] Ativando ouvinte de Casamentos Reais (Histórias) sob demanda...");
    const unsubscribe = onSnapshot(collection(db, "real_weddings"), (snapshot) => {
      const docs = [];
      snapshot.forEach((doc) => {
        docs.push({ id: doc.id, ...doc.data() });
      });
      setRealWeddings(docs);
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar casamentos reais:", error);
    });

    return () => unsubscribe();
  }, [db, activeTab, selectedWeddingId, loadPreviews, isAdminAuthenticated]);

  // Ouvinte para o Blog carregado sob demanda
  useEffect(() => {
    if (!db || (!isAdminAuthenticated && activeTab !== 'blog' && !selectedBlogPostId && !loadPreviews)) return;

    console.log("[FIREBASE] Ativando ouvinte de posts do Blog sob demanda...");
    const unsubscribe = onSnapshot(collection(db, "blog_posts"), (snapshot) => {
      const docs = [];
      snapshot.forEach((doc) => {
        docs.push({ id: doc.id, ...doc.data() });
      });
      setBlogPosts(docs);
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar posts do blog:", error);
    });

    return () => unsubscribe();
  }, [db, activeTab, selectedBlogPostId, loadPreviews, isAdminAuthenticated]);

  // Ouvinte para o Guia de Fornecedores carregado sob demanda (ou em background para saber se há parceiro ativo)
  useEffect(() => {
    if (!db || (!isAdminAuthenticated && activeTab !== 'fornecedores' && !loadPreviews)) return;

    console.log("[FIREBASE] Ativando ouvinte de Fornecedores sob demanda...");
    
    const defaultCats = [
      { id: 'aliancas', nome: 'Alianças', explicacao: 'As alianças são o símbolo material da união. Ao escolher, considerem o conforto para o dia a dia, a qualidade do metal (geralmente ouro 18k) e o estilo que combine com a personalidade de ambos. É recomendável encomendar com pelo menos 3 meses de antecedência.' },
      { id: 'buffet', nome: 'Buffet', explicacao: 'O buffet é um dos pilares do casamento. Avaliem o estilo do serviço (americano, franco-americano ou empratado) de acordo com o perfil dos convidados. Lembrem-se de realizar degustações completas e atentar para restrições alimentares (vegetarianos, intolerantes, etc.).' },
      { id: 'local', nome: 'Espaço / Local', explicacao: 'A escolha do espaço define toda a logística do evento. Considerem a capacidade de convidados, plano B para casamentos ao ar livre (em caso de chuva), restrições de horário e ruído, e se a infraestrutura de banheiros e cozinha atende aos fornecedores contratados.' },
      { id: 'decoracao', nome: 'Decoração', explicacao: 'A decoração expressa a identidade visual e o clima do casamento. Reúnam referências de paletas de cores e estilos (clássico, boho, rústico ou minimalista). Definam prioridades de destaque, como o altar e a mesa de doces.' },
      { id: 'vestido', nome: 'Vestido de Noiva', explicacao: 'O vestido ideal é aquele que faz você se sentir confiante e confortável. Comecem a busca com 8 a 10 meses de antecedência. Considerem o local e o horário da cerimônia na escolha do tecido e corte.' },
      { id: 'cerimonial', nome: 'Cerimonial', explicacao: 'O cerimonial é o anjo da guarda do casal. Eles organizam o cronograma, coordenam os fornecedores no dia e garantem que tudo corra perfeitamente. Contratar uma assessoria completa desde o início economiza tempo e previne surpresas.' },
      { id: 'musica', nome: 'DJ & Banda', explicacao: 'A música dita a energia da festa. Escolham profissionais que saibam ler a pista e adaptar o repertório em tempo real. Alinhem previamente a lista de músicas indispensáveis e aquelas que não devem tocar de jeito nenhum.' },
      { id: 'foto_video', nome: 'Foto & Vídeo', explicacao: 'A fotografia e o vídeo são as lembranças eternas do seu dia. Analisem o portfólio completo dos profissionais para entender seu estilo (documental, posado, fine art). A sintonia pessoal com a equipe é essencial, pois eles estarão ao seu lado o dia todo.' }
    ];

    const unsubscribe = onSnapshot(doc(db, "eventos", "config_fornecedores"), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setCategoriasFornecedores(data.categorias || defaultCats);
        setFornecedores(data.fornecedores || []);
      } else {
        console.log("[FIREBASE] Inicializando documento config_fornecedores no Firestore...");
        setDoc(doc(db, "eventos", "config_fornecedores"), {
          categorias: defaultCats,
          fornecedores: []
        }).catch(err => console.error("[FIREBASE] Erro ao criar config_fornecedores:", err));

        setCategoriasFornecedores(defaultCats);
        setFornecedores([]);
      }
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar config_fornecedores:", error);
    });

    return () => unsubscribe();
  }, [db, activeTab, loadPreviews, isAdminAuthenticated]);

  // Helper de navegação com URLs próprias e indexáveis
  const navigateToPath = (path, tab, { weddingId = null, blogPostId = null } = {}) => {
    setActiveTab(tab);
    setSelectedGalleryToken(null);
    setSelectedGalleryClientParam(null);
    setLightboxIndex(null);
    setSelectedWeddingId(weddingId);
    setSelectedBlogPostId(blogPostId);
    setPendingStorySlug(null);
    setPendingBlogSlug(null);
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Monitora URLs próprias (/sobre, /servicos, /historias/:slug, /dicas/:slug, /fornecedores, /admin, 404)
  // e mantém total compatibilidade com Links Mágicos (?gallery=, ?album=, ?contrato=)
  useEffect(() => {
    const handleUrlRoute = () => {
      const params = new URLSearchParams(window.location.search);
      const albumSlug = params.get('album');
      const contractSlug = params.get('contrato');
      const galleryToken = params.get('gallery');
      const clientParam = params.get('c') || params.get('client') || params.get('cliente');
      if (contractSlug) {
        setSelectedContractSlug(contractSlug);
        setActiveTab('contract-sign');
        return;
      }
      if (albumSlug) {
        setSelectedAlbumSlug(albumSlug);
        setActiveTab('album-proof');
        return;
      }
      if (galleryToken) {
        console.log(`[ROUTE] Link mágico detectado para a galeria: ${galleryToken}, cliente: ${clientParam || 'geral'}`);
        setSelectedGalleryToken(galleryToken);
        setSelectedGalleryClientParam(clientParam || null);
        setActiveTab('magic-client');
        return;
      }

      const rawPath = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
      if (rawPath === '/') {
        setActiveTab('client');
        setSelectedWeddingId(null);
        setSelectedBlogPostId(null);
        return;
      }
      if (rawPath === '/sobre') {
        setActiveTab('sobre');
        return;
      }
      if (rawPath === '/servicos') {
        setActiveTab('servicos');
        return;
      }
      if (rawPath === '/historias' || rawPath === '/casamentos') {
        setActiveTab('real-weddings');
        setSelectedWeddingId(null);
        setPendingStorySlug(null);
        return;
      }
      if (rawPath.startsWith('/historias/')) {
        const slug = decodeURIComponent(rawPath.slice('/historias/'.length));
        setActiveTab('real-weddings');
        setPendingStorySlug(slug);
        return;
      }
      if (rawPath === '/dicas' || rawPath === '/blog') {
        setActiveTab('blog');
        setSelectedBlogPostId(null);
        setPendingBlogSlug(null);
        return;
      }
      if (rawPath.startsWith('/dicas/') || rawPath.startsWith('/blog/')) {
        const prefix = rawPath.startsWith('/dicas/') ? '/dicas/' : '/blog/';
        const slug = decodeURIComponent(rawPath.slice(prefix.length));
        setActiveTab('blog');
        setPendingBlogSlug(slug);
        return;
      }
      if (rawPath === '/fornecedores') {
        setActiveTab('fornecedores');
        return;
      }
      if (rawPath === '/admin') {
        loadAdminDashboardModule();
        setActiveTab('admin');
        return;
      }
      setActiveTab('not-found');
    };

    handleUrlRoute();
    window.addEventListener('popstate', handleUrlRoute);
    return () => window.removeEventListener('popstate', handleUrlRoute);
  }, []);

  // Resolve slug individual de história quando realWeddings carrega
  useEffect(() => {
    if (!pendingStorySlug || realWeddings.length === 0) return;
    const match = realWeddings.find(
      (w) => w.id === pendingStorySlug || getContentSlug(w) === pendingStorySlug
    );
    if (match) {
      setSelectedWeddingId(match.id);
      setPendingStorySlug(null);
    }
  }, [pendingStorySlug, realWeddings]);

  // Resolve slug individual de artigo quando blogPosts carrega
  useEffect(() => {
    if (!pendingBlogSlug || blogPosts.length === 0) return;
    const match = blogPosts.find(
      (p) => p.id === pendingBlogSlug || getContentSlug(p) === pendingBlogSlug
    );
    if (match) {
      setSelectedBlogPostId(match.id);
      setPendingBlogSlug(null);
    }
  }, [pendingBlogSlug, blogPosts]);

  // Sincroniza Clientes e Eventos apenas para Administradores autenticados (com cache local e lotes sob demanda)
  useEffect(() => {
    if (!db || !isAdminAuthenticated) {
      if (isAdminAuthChecked && !isAdminAuthenticated) {
        setClientes([]);
        setEventos([]);
        setActivityLogs([]);
        setIsAdminDataLoading(false);
        loadedChunkEventsRef.current.clear();
        try {
          localStorage.removeItem('wilkson_admin_clientes_v1');
          localStorage.removeItem('wilkson_admin_eventos_v1');
        } catch (e) {}
      }
      return;
    }

    console.log("[FIREBASE] Administrador autenticado: Iniciando carregamento leve de clientes e eventos...");
    let clientesLoaded = false;
    let eventosLoaded = false;
    setIsAdminDataLoading(true);
    const markAdminSectionLoaded = (section) => {
      if (section === 'clientes') clientesLoaded = true;
      if (section === 'eventos') eventosLoaded = true;
      if (clientesLoaded && eventosLoaded) {
        setIsAdminDataLoading(false);
      }
    };

    const unsubscribeClientes = onSnapshot(collection(db, "clientes"), (snapshot) => {
      const docs = [];
      snapshot.forEach((docSnap) => {
        docs.push({ id: docSnap.id, ...docSnap.data() });
      });
      setClientes(docs);
      try {
        const lightweightClients = docs.map(({ id, nome, email, telefone, telefone_normalizado, origem, createdAt }) => ({
          id, nome, email, telefone, telefone_normalizado, origem, createdAt
        }));
        localStorage.setItem('wilkson_admin_clientes_v1', JSON.stringify(lightweightClients));
      } catch (e) {}
      markAdminSectionLoaded('clientes');
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar clientes para o admin:", error);
      markAdminSectionLoaded('clientes');
    });

    const defaultCats = [
      { id: 'aliancas', nome: 'Alianças', explicacao: 'As alianças são o símbolo material da união. Ao escolher, considerem o conforto para o dia a dia, a qualidade do metal (geralmente ouro 18k) e o estilo que combine com a personalidade de ambos. É recomendável encomendar com pelo menos 3 meses de antecedência.' },
      { id: 'buffet', nome: 'Buffet', explicacao: 'O buffet é um dos pilares do casamento. Avaliem o estilo do serviço (americano, franco-americano ou empratado) de acordo com o perfil dos convidados. Lembrem-se de realizar degustações completas e atentar para restrições alimentares (vegetarianos, intolerantes, etc.).' },
      { id: 'local', nome: 'Espaço / Local', explicacao: 'A escolha do espaço define toda a logística do evento. Considerem a capacidade de convidados, plano B para casamentos ao ar livre (em caso de chuva), restrições de horário e ruído, e se a infraestrutura de banheiros e cozinha atende aos fornecedores contratados.' },
      { id: 'decoracao', nome: 'Decoração', explicacao: 'A decoração expressa a identidade visual e o clima do casamento. Reúnam referências de paletas de cores e estilos (clássico, boho, rústico ou minimalista). Definam prioridades de destaque, como o altar e a mesa de doces.' },
      { id: 'vestido', nome: 'Vestido de Noiva', explicacao: 'O vestido ideal é aquele que faz você se sentir confiante e confortável. Comecem a busca com 8 a 10 meses de antecedência. Considerem o local e o horário da cerimônia na escolha do tecido e corte.' },
      { id: 'cerimonial', nome: 'Cerimonial', explicacao: 'O cerimonial é o anjo da guarda do casal. Eles organizam o cronograma, coordenam os fornecedores no dia e garantem que tudo corra perfeitamente. Contratar uma assessoria completa desde o início economiza tempo e previne surpresas.' },
      { id: 'musica', nome: 'DJ & Banda', explicacao: 'A música dita a energia da festa. Escolham profissionais que saibam ler a pista e adaptar o repertório em tempo real. Alinhem previamente a lista de músicas indispensáveis e aquelas que não devem tocar de jeito nenhum.' },
      { id: 'foto_video', nome: 'Foto & Vídeo', explicacao: 'A fotografia e o vídeo são as lembranças eternas do seu dia. Analisem o portfólio completo dos profissionais para entender seu estilo (documental, posado, fine art). A sintonia pessoal com a equipe é essencial, pois eles estarão ao seu lado o dia todo.' }
    ];

    const unsubscribeEventos = onSnapshot(collection(db, "eventos"), (snapshot) => {
      const docs = [];
      const chunkedEventIdsToLoad = [];
      snapshot.forEach((docSnap) => {
        if (docSnap.id !== "config_fornecedores") {
          const data = docSnap.data();
          const normalizedPhotos = (data.fotos || []).map((p, idx) => normalizePhotoItem(p, idx));
          if (data.fotos_em_lotes) {
            chunkedEventIdsToLoad.push(docSnap.id);
          }
          docs.push({ id: docSnap.id, ...data, fotos: normalizedPhotos });
        }
      });

      // Ordenar da mais recente para a mais antiga pela data de criação
      const getCreationTime = (evt) => {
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

      docs.sort((a, b) => {
        const timeA = getCreationTime(a);
        const timeB = getCreationTime(b);
        if (timeA !== timeB) return timeB - timeA;
        return (b.id || '').localeCompare(a.id || '');
      });

      setEventos((prev) => {
        const prevMap = new Map(prev.map((e) => [e.id, e]));
        const nextList = docs.map((d) => {
          const existing = prevMap.get(d.id);
          const mergedSelecoes = existing?._visiveisFromChunks
            ? mergeVisiveisIntoSelecoes(d.selecoes_clientes, existing._visiveisFromChunks)
            : d.selecoes_clientes;
          const keptFotos =
            d.fotos_em_lotes && existing && Array.isArray(existing.fotos) && existing.fotos.length > 0
              ? existing.fotos
              : d.fotos;
          return {
            ...d,
            fotos: keptFotos,
            selecoes_clientes: mergedSelecoes,
            ...(existing?._visiveisFromChunks ? { _visiveisFromChunks: existing._visiveisFromChunks } : {})
          };
        });
        try {
          const lightweightEvents = nextList.map(({ fotos, _visiveisFromChunks, ...rest }) => ({
            ...rest,
            fotos: rest.fotos_em_lotes ? [] : (Array.isArray(fotos) ? fotos.slice(0, 12) : [])
          }));
          localStorage.setItem('wilkson_admin_eventos_v1', JSON.stringify(lightweightEvents));
        } catch (e) {}
        return nextList;
      });
      markAdminSectionLoaded('eventos');
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar eventos para o admin:", error);
      markAdminSectionLoaded('eventos');
    });

    const qLogs = query(
      collection(db, "activity_logs"),
      orderBy("timestamp", "desc"),
      limit(300)
    );
    const unsubscribeLogs = onSnapshot(qLogs, (snapshot) => {
      const docs = [];
      snapshot.forEach((docSnap) => {
        docs.push({ id: docSnap.id, ...docSnap.data() });
      });
      setActivityLogs(docs);
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar histórico de atividades:", error);
    });

    return () => {
      unsubscribeClientes();
      unsubscribeEventos();
      unsubscribeLogs();
    };
  }, [db, isAdminAuthenticated, isAdminAuthChecked]);

  // Carrega fotos em lotes e visíveis de uma galeria específica sob demanda (ao abrir fotos, turma ou upload)
  const ensureEventPhotosLoaded = async (eventId, force = false) => {
    if (!db || !eventId) return;
    if (!force && loadedChunkEventsRef.current.has(eventId)) return;
    const target = eventos.find((e) => e.id === eventId);
    if (!target) return;
    const needsChunks = Boolean(target.fotos_em_lotes || target.modo_turma || target.tipo_galeria === 'turma');
    if (!needsChunks) return;

    loadedChunkEventsRef.current.add(eventId);
    try {
      const { photos: chunkPhotos, visiveisByClient } = await loadEventChunkedPhotosWithVisiveis(db, eventId);
      setEventos((prev) =>
        prev.map((e) => {
          if (e.id !== eventId) return e;
          return {
            ...e,
            fotos: e.fotos_em_lotes ? chunkPhotos : e.fotos,
            selecoes_clientes: mergeVisiveisIntoSelecoes(e.selecoes_clientes, visiveisByClient),
            _visiveisFromChunks: visiveisByClient
          };
        })
      );
    } catch (err) {
      loadedChunkEventsRef.current.delete(eventId);
      console.error(`[FIREBASE] Erro ao carregar lotes da galeria ${eventId}:`, err);
    }
  };

  // Registra acesso do cliente à galeria (uma vez por sessão por galeria/cliente)
  useEffect(() => {
    if (activeTab !== 'magic-client' || !magicEvent || !magicClient) return;
    if (magicEvent.acesso_restrito && !authenticatedGalleries[magicEvent.id]) return;

    const sessionKey = `logged_access_${magicEvent.id}_${magicClient.id}`;
    try {
      if (sessionStorage.getItem(sessionKey)) return;
      sessionStorage.setItem(sessionKey, String(Date.now()));
    } catch (e) {}

    recordActivity({
      type: ACTIVITY_TYPES.GALLERY_ACCESS,
      actorType: 'client',
      clientId: magicClient.id,
      clientName: magicClient.nome,
      clientEmail: magicClient.email,
      eventId: magicEvent.id,
      eventTitle: magicEvent.titulo,
      message: `${magicClient.nome} acessou a galeria ${magicEvent.titulo}`
    });
  }, [activeTab, magicEvent?.id, magicClient?.id, authenticatedGalleries]);

  // Sincroniza activeClient com sessionStorage de acordo com a galeria ativa
  useEffect(() => {
    if (selectedGalleryToken && magicEvent) {
      const savedClientId = sessionStorage.getItem(`active_client_${magicEvent.id}`);
      if (savedClientId && magicClient) {
        setActiveClient(magicClient);
        return;
      }
    }
    setActiveClient(null);
  }, [selectedGalleryToken, magicEvent, magicClient]);
  // Sincroniza dados da Galeria e Cliente ativos via Link Mágico (?gallery=token)
  useEffect(() => {
    if (!selectedGalleryToken || !db) {
      setMagicEvent(null);
      setMagicClient(null);
      return;
    }

    console.log(`[FIREBASE] Buscando galeria do link mágico: ${selectedGalleryToken}`);
    const q = query(collection(db, "eventos"), where("token", "==", selectedGalleryToken));
    
    const unsubscribeEvent = onSnapshot(q, (snapshot) => {
      if (!snapshot.empty) {
        const docSnap = snapshot.docs[0];
        const data = docSnap.data();
        const normalizedPhotos = (data.fotos || []).map((p, idx) => normalizePhotoItem(p, idx));
        const eventObj = { id: docSnap.id, ...data, fotos: normalizedPhotos };

        if (data.fotos_em_lotes) {
          setMagicEvent((prev) => {
            const keptFotos =
              prev && prev.id === docSnap.id && Array.isArray(prev.fotos) && prev.fotos.length > 0
                ? prev.fotos
                : eventObj.fotos;
            const mergedSelecoes =
              prev && prev.id === docSnap.id && prev._visiveisFromChunks
                ? mergeVisiveisIntoSelecoes(eventObj.selecoes_clientes, prev._visiveisFromChunks)
                : eventObj.selecoes_clientes;
            return {
              ...eventObj,
              fotos: keptFotos,
              selecoes_clientes: mergedSelecoes,
              ...(prev?._visiveisFromChunks ? { _visiveisFromChunks: prev._visiveisFromChunks } : {})
            };
          });
          loadEventChunkedPhotosWithVisiveis(db, docSnap.id)
            .then(({ photos: chunkPhotos, visiveisByClient }) => {
              setMagicEvent((prev) => {
                if (!prev || prev.id !== docSnap.id) return prev;
                return {
                  ...prev,
                  fotos: prev.fotos_em_lotes ? chunkPhotos : prev.fotos,
                  selecoes_clientes: mergeVisiveisIntoSelecoes(prev.selecoes_clientes, visiveisByClient),
                  _visiveisFromChunks: visiveisByClient
                };
              });
            })
            .catch((err) => console.error("[FIREBASE] Erro ao carregar lotes da galeria mágica:", err));
        } else {
          setMagicEvent(eventObj);
        }
      } else {
        setMagicEvent(null);
      }
    }, (error) => {
      console.error("[FIREBASE] Erro ao sincronizar galeria mágica:", error);
    });

    return () => unsubscribeEvent();
  }, [selectedGalleryToken, db]);

  // Sincroniza o cliente da galeria ativa caso ele já tenha se identificado anteriormente ou venha via URL (?c=id)
  useEffect(() => {
    if (!magicEvent || !db) {
      setMagicClient(null);
      return;
    }

    const clientIdsSet = new Set(magicEvent.clientes_permitidos || []);
    if (magicEvent.id_cliente) {
      clientIdsSet.add(magicEvent.id_cliente);
    }
    const hasMultipleClients = clientIdsSet.size > 1;

    let targetClientId = null;

    // 1. Se veio parâmetro de cliente na URL (?c=ID ou ?cliente=ID) e é permitido para esta galeria
    if (selectedGalleryClientParam && clientIdsSet.has(selectedGalleryClientParam)) {
      targetClientId = selectedGalleryClientParam;
      sessionStorage.setItem(`active_client_${magicEvent.id}`, targetClientId);
    }

    // 2. Se não veio na URL, tenta recuperar da sessão ativa salva no navegador
    if (!targetClientId) {
      const savedClientId = sessionStorage.getItem(`active_client_${magicEvent.id}`);
      const allowAutoRegister = magicEvent.permitir_auto_cadastro !== false;
      targetClientId = savedClientId || ((hasMultipleClients || allowAutoRegister) ? null : magicEvent.id_cliente);
    }

    if (!targetClientId) {
      setMagicClient(null);
      return;
    }

    console.log(`[FIREBASE] Buscando dados do cliente da galeria: ${targetClientId}`);
    const unsubscribeClient = onSnapshot(doc(db, "clientes", targetClientId), (docSnap) => {
      if (docSnap.exists()) {
        const clientData = { id: docSnap.id, ...docSnap.data() };
        setMagicClient(clientData);
        // Se a galeria NÃO for restrita por senha, autentica o acesso imediatamente
        if (!magicEvent.acesso_restrito) {
          setAuthenticatedGalleries((prev) => ({ ...prev, [magicEvent.id]: true }));
        }
      } else {
        // Evita expulsar cliente recém-cadastrado (autocadastro) enquanto o setDoc ainda propaga no Firestore
        setMagicClient((prev) => (prev && prev.id === targetClientId ? prev : null));
      }
    }, (error) => {
      console.error("[FIREBASE] Erro ao carregar cliente da galeria:", error);
    });

    return () => unsubscribeClient();
  }, [
    magicEvent?.id,
    magicEvent?.id_cliente,
    magicEvent?.permitir_auto_cadastro,
    magicEvent?.acesso_restrito,
    (magicEvent?.clientes_permitidos || []).length,
    selectedGalleryClientParam,
    db
  ]);

  // Controla contagem de visualizações do evento para estimativa de banda de tráfego
  useEffect(() => {
    if (activeTab === 'magic-client' && selectedGalleryToken && magicEvent) {
      // Se acesso for restrito, conta apenas quando estiver autenticado
      const isAuth = !magicEvent.acesso_restrito || authenticatedGalleries[magicEvent.id];
      if (isAuth) {
        const viewedSessionKey = `viewed_${magicEvent.id}`;
        if (!sessionStorage.getItem(viewedSessionKey)) {
          sessionStorage.setItem(viewedSessionKey, 'true');
          if (db) {
            const todayStr = new Date().toISOString().split('T')[0];
            const currentViews = magicEvent.views || 0;
            let currentViewsDiarias = magicEvent.views_diarias || 0;
            if (magicEvent.ultima_visualizacao_data !== todayStr) {
              currentViewsDiarias = 0;
            }
            updateDoc(doc(db, "eventos", magicEvent.id), { 
              views: currentViews + 1,
              views_diarias: currentViewsDiarias + 1,
              ultima_visualizacao_data: todayStr
            })
              .then(() => console.log("[FIREBASE] Visualização diária incrementada:", magicEvent.id))
              .catch(err => console.error("[FIREBASE] Erro ao incrementar views:", err));
          }
        }
      }
    }
  }, [activeTab, selectedGalleryToken, authenticatedGalleries, magicEvent, db]);

  // Helper para normalizar telefone (apenas dígitos, removendo DDI 55 para comparação consistente)
  const normalizePhoneDigits = (phone = '') => {
    const digits = String(phone || '').replace(/\D/g, '');
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
      return digits.slice(2);
    }
    return digits;
  };

  // Função auxiliar para verificar cliente existente por e-mail (case-insensitive) ou telefone
  const handleCheckClientEmail = async (email, phone = '') => {
    const normEmail = String(email || '').trim().toLowerCase();
    const normPhone = normalizePhoneDigits(phone);

    // 1. Tenta primeiro no estado local se já estiver carregado
    if (clientes && clientes.length > 0) {
      const localMatch = clientes.find((c) => {
        const cEmail = String(c.email || '').trim().toLowerCase();
        const cPhone = normalizePhoneDigits(c.telefone);
        if (normEmail && cEmail && cEmail === normEmail) return true;
        if (normPhone.length >= 10 && cPhone.length >= 10 && cPhone === normPhone) return true;
        return false;
      });
      if (localMatch) return localMatch;
    }

    if (!db) return null;
    try {
      // 2. Busca direta por e-mail exato normalizado (mais rápida)
      if (normEmail) {
        console.log(`[FIREBASE] Verificando e-mail do cliente: ${normEmail}`);
        const q = query(collection(db, "clientes"), where("email", "==", normEmail));
        const snap = await getDocs(q);
        if (!snap.empty) {
          const docSnap = snap.docs[0];
          return { id: docSnap.id, ...docSnap.data() };
        }
      }

      // 3. Fallback case-insensitive + checagem por telefone (evita duplicados antigos com maiúsculas ou outro e-mail)
      if (normEmail || normPhone.length >= 10) {
        const allSnap = await getDocs(collection(db, "clientes"));
        let found = null;
        allSnap.forEach((docSnap) => {
          if (found) return;
          const data = docSnap.data() || {};
          const cEmail = String(data.email || '').trim().toLowerCase();
          const cPhone = normalizePhoneDigits(data.telefone);
          if ((normEmail && cEmail && cEmail === normEmail) || (normPhone.length >= 10 && cPhone.length >= 10 && cPhone === normPhone)) {
            found = { id: docSnap.id, ...data };
          }
        });
        if (found) return found;
      }
    } catch (err) {
      console.error("[FIREBASE] Erro ao buscar cliente existente:", err);
    }
    return null;
  };

  // Handlers para Clientes (Retorna o cliente recém criado ou reaproveita existente se já cadastrado)
  const handleAddCliente = (newClientData) => {
    const normEmail = (newClientData.email || '').trim().toLowerCase();
    const normPhone = normalizePhoneDigits(newClientData.telefone);

    // Se for cadastro novo (sem id explícito), evita duplicar cliente já existente por e-mail ou telefone
    if (!newClientData.id && (normEmail || normPhone.length >= 10)) {
      const existing = (clientes || []).find((c) => {
        const cEmail = (c.email || '').trim().toLowerCase();
        const cPhone = normalizePhoneDigits(c.telefone);
        if (normEmail && cEmail && cEmail === normEmail) return true;
        if (normPhone.length >= 10 && cPhone.length >= 10 && cPhone === normPhone) return true;
        return false;
      });
      if (existing) {
        const mergedExisting = {
          ...existing,
          nome: existing.nome || (newClientData.nome || '').trim(),
          email: existing.email ? existing.email.trim().toLowerCase() : normEmail,
          telefone: existing.telefone || (newClientData.telefone || '').trim(),
          telefone_normalizado: normalizePhoneDigits(existing.telefone || newClientData.telefone)
        };
        if (db) {
          setDoc(doc(db, "clientes", mergedExisting.id), mergedExisting, { merge: true })
            .catch(err => console.error("[FIREBASE] Erro ao atualizar cliente existente:", err));
        }
        console.log("[ADMIN] Cliente já existente reaproveitado (evitou duplicado):", mergedExisting.id);
        return mergedExisting;
      }
    }

    const existingById = newClientData.id
      ? (clientes || []).find((c) => c.id === newClientData.id)
      : null;

    const newClient = {
      ...(existingById || {}),
      id: newClientData.id || `cli_${Date.now()}`,
      origem: newClientData.origem || existingById?.origem || 'admin',
      createdAt: newClientData.createdAt || existingById?.createdAt || new Date().toISOString(),
      ...newClientData,
      email: newClientData.email !== undefined ? normEmail : (existingById?.email || ''),
      telefone_normalizado: newClientData.telefone !== undefined ? normPhone : (existingById?.telefone_normalizado || '')
    };
    
    if (db) {
      setDoc(doc(db, "clientes", newClient.id), newClient, { merge: true })
        .then(() => console.log("[FIREBASE] Cliente salvo:", newClient.id))
        .catch(err => console.error("[FIREBASE] Erro ao salvar cliente:", err));
    }
    
    setClientes((prev) => {
      const exists = prev.some((c) => c.id === newClient.id);
      if (exists) {
        return prev.map((c) => (c.id === newClient.id ? newClient : c));
      }
      return [...prev, newClient];
    });
    
    console.log("[ADMIN] Cadastro de cliente processado:", newClient);
    return newClient;
  };

  // Excluir cliente
  const handleDeleteCliente = (clientId) => {
    if (!clientId) return;
    if (db) {
      deleteDoc(doc(db, "clientes", clientId))
        .then(() => console.log("[FIREBASE] Cliente excluído:", clientId))
        .catch(err => console.error("[FIREBASE] Erro ao excluir cliente:", err));
    }
    setClientes((prev) => prev.filter((c) => c.id !== clientId));
  };

  // Mesclar grupos de clientes duplicados preservando todas as seleções, comentários e pagamentos
  const handleMergeDuplicateClients = async (duplicateGroups = []) => {
    if (!Array.isArray(duplicateGroups) || duplicateGroups.length === 0) {
      return { mergedGroups: 0, removedClients: 0 };
    }

    let removedClients = 0;

    for (const group of duplicateGroups) {
      if (!group || !group.primary || !Array.isArray(group.duplicates) || group.duplicates.length === 0) continue;

      const primary = group.primary;
      const dupList = group.duplicates;
      const dupIds = dupList.map((d) => d.id);

      // 1. Consolida os melhores dados cadastrais no cliente principal
      const bestEmail =
        (primary.email || '').trim().toLowerCase() ||
        dupList.map((d) => (d.email || '').trim().toLowerCase()).find(Boolean) ||
        '';
      const bestPhone =
        (primary.telefone || '').trim() ||
        dupList.map((d) => (d.telefone || '').trim()).find(Boolean) ||
        '';
      const bestPass =
        (primary.senha || '').trim() ||
        dupList.map((d) => (d.senha || '').trim()).find(Boolean) ||
        '';

      const mergedPrimary = {
        ...primary,
        email: bestEmail,
        telefone: bestPhone,
        telefone_normalizado: normalizePhoneDigits(bestPhone),
        ...(bestPass ? { senha: bestPass } : {})
      };

      if (db) {
        await setDoc(doc(db, "clientes", primary.id), mergedPrimary, { merge: true });
      }

      // 2. Atualiza todos os eventos que referenciam algum dos IDs duplicados
      for (const evt of eventos) {
        const permitted = Array.isArray(evt.clientes_permitidos) ? evt.clientes_permitidos : [];
        const sc = evt.selecoes_clientes || {};
        const hasDupInPermitted = dupIds.some((id) => permitted.includes(id));
        const hasDupInSelections = dupIds.some((id) => !!sc[id]);
        const isPrimaryOwnerDup = dupIds.includes(evt.id_cliente);

        if (!hasDupInPermitted && !hasDupInSelections && !isPrimaryOwnerDup) continue;

        // Mescla seleções de primary + todos os duplicados nesta galeria
        const allIdsInGroup = [primary.id, ...dupIds];
        const selectionsToMerge = allIdsInGroup.map((id) => sc[id]).filter(Boolean);

        const mergedFotos = Array.from(
          new Set(selectionsToMerge.flatMap((s) => s.fotos_selecionadas || []))
        );
        const mergedTravadas = Array.from(
          new Set(selectionsToMerge.flatMap((s) => s.fotos_travadas || []))
        );
        const mergedTalvez = Array.from(
          new Set(selectionsToMerge.flatMap((s) => s.fotos_talvez || []))
        );
        const mergedComments = Object.assign(
          {},
          ...selectionsToMerge.map((s) => s.comentarios_fotos || {})
        );
        const anyFinalized = selectionsToMerge.some((s) => s.status === 'finalizada');
        const anyPaid = selectionsToMerge.some((s) => !!s.pagamento_extras_confirmado);
        const anyDownloaded = selectionsToMerge.some((s) => !!s.download_realizado);
        const totalDownloadVezes = selectionsToMerge.reduce((sum, s) => sum + (Number(s.download_vezes) || (s.download_realizado ? 1 : 0)), 0);
        const totalDownloadFotos = selectionsToMerge.reduce((sum, s) => sum + (Number(s.download_fotos_count) || 0), 0);
        const latestDownloadAt = selectionsToMerge
          .map((s) => s.ultimo_download_em)
          .filter(Boolean)
          .sort()
          .pop() || null;
        const mergedVisiveis = Array.from(
          new Set(selectionsToMerge.flatMap((s) => s.fotos_visiveis || []))
        );
        const firstRefFace = selectionsToMerge.map((s) => s.foto_referencia_url).find(Boolean) || null;
        const firstPixTx = selectionsToMerge.map((s) => s.transacao_pix).find(Boolean) || null;
        const firstDateFin = selectionsToMerge.map((s) => s.data_finalizacao).find(Boolean) || null;
        const customLimit = selectionsToMerge
          .map((s) => s.limite_fotos)
          .find((v) => v !== undefined && v !== null);
        const customExtras = selectionsToMerge
          .map((s) => s.permitir_extras)
          .find((v) => v !== undefined && v !== null);

        const mergedSelection = {
          fotos_selecionadas: mergedFotos,
          fotos_travadas: mergedTravadas,
          ...(mergedTalvez.length > 0 ? { fotos_talvez: mergedTalvez } : {}),
          ...(Object.keys(mergedComments).length > 0 ? { comentarios_fotos: mergedComments } : {}),
          ...(mergedVisiveis.length > 0 ? { fotos_visiveis: mergedVisiveis } : {}),
          ...(firstRefFace ? { foto_referencia_url: firstRefFace } : {}),
          status: anyFinalized ? 'finalizada' : (mergedFotos.length > 0 ? 'em_progresso' : 'em_progresso'),
          data_finalizacao: firstDateFin,
          ...(anyPaid ? { pagamento_extras_confirmado: true } : {}),
          ...(anyDownloaded ? {
            download_realizado: true,
            download_vezes: totalDownloadVezes || 1,
            download_fotos_count: totalDownloadFotos,
            ...(latestDownloadAt ? { ultimo_download_em: latestDownloadAt } : {})
          } : {}),
          ...(firstPixTx ? { transacao_pix: firstPixTx } : {}),
          ...(customLimit !== undefined ? { limite_fotos: customLimit } : {}),
          ...(customExtras !== undefined ? { permitir_extras: customExtras } : {})
        };

        const cleanedPermitted = Array.from(
          new Set([
            ...permitted.filter((id) => !dupIds.includes(id)),
            primary.id
          ])
        );

        const eventUpdate = {
          clientes_permitidos: cleanedPermitted,
          ...(isPrimaryOwnerDup ? { id_cliente: primary.id } : {})
        };

        if (selectionsToMerge.length > 0) {
          eventUpdate[`selecoes_clientes.${primary.id}`] = mergedSelection;
        }
        dupIds.forEach((dupId) => {
          if (sc[dupId]) {
            eventUpdate[`selecoes_clientes.${dupId}`] = deleteField();
          }
        });

        if (db) {
          await updateDoc(doc(db, "eventos", evt.id), eventUpdate);
        }
      }

      // 3. Remove os documentos duplicados da coleção `clientes`
      for (const dupId of dupIds) {
        if (db) {
          await deleteDoc(doc(db, "clientes", dupId));
        }
        removedClients += 1;
      }
    }

    return { mergedGroups: duplicateGroups.length, removedClients };
  };

  // Handlers para Eventos/Galerias
  const handleAddEvento = (newEventData, clientObj = null) => {
    const slug = newEventData.titulo
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // remove acentos
      .replace(/[^a-z0-9\s-]/g, '') // remove caracteres especiais
      .replace(/\s+/g, '-') // substitui espaços por hifens
      .replace(/-+/g, '-'); // colapsa hifens repetidos

    const newEvent = {
      id: `evt_${Date.now()}`,
      status: 'ativa',
      token: `${slug}-${Math.floor(1000 + Math.random() * 9000)}`, // token único de URL
      fotos: [],
      fotos_em_lotes: true,
      fotos_count: 0,
      fotos_lotes_count: 0,
      createdAt: new Date().toISOString(),
      ...newEventData
    };
    
    if (db) {
      setDoc(doc(db, "eventos", newEvent.id), newEvent)
        .then(() => console.log("[FIREBASE] Evento salvo:", newEvent.id))
        .catch(err => console.error("[FIREBASE] Erro ao salvar evento:", err));
    } else {
      setEventos((prev) => [newEvent, ...prev]);
    }
    console.log("[ADMIN] Nova galeria de evento criada:", newEvent);

    // Enviar e-mail de credenciais ao cliente
    const client = clientObj || clientes.find((c) => c.id === newEvent.id_cliente);

    recordActivity({
      type: ACTIVITY_TYPES.GALLERY_CREATED,
      actorType: 'admin',
      clientId: client?.id || null,
      clientName: client?.nome || null,
      clientEmail: client?.email || null,
      eventId: newEvent.id,
      eventTitle: newEvent.titulo,
      message: `Nova galeria criada: ${newEvent.titulo}`,
      details: client ? `Cliente vinculado: ${client.nome}` : 'Sem cliente vinculado inicialmente'
    });
    if (client) {
      sendClientCredentialsEmail({
        email: client.email,
        name: client.nome,
        galleryTitle: newEvent.titulo,
        galleryToken: newEvent.token,
        password: client.senha
      }).then((res) => {
        if (res.success) {
          console.log(`[EMAIL] E-mail de credenciais enviado com sucesso para ${client.email}`);
        } else {
          console.error(`[EMAIL] Falha ao enviar e-mail de credenciais: ${res.error}`);
        }
      });
    }
  };

  const handleUpdateEvento = (eventId, updatedEventData) => {
    const payloadWithTimestamp = {
      ...updatedEventData,
      updatedAt: new Date().toISOString()
    };
    if (db) {
      updateDoc(doc(db, "eventos", eventId), payloadWithTimestamp)
        .then(() => console.log("[FIREBASE] Evento atualizado com sucesso:", eventId))
        .catch(err => console.error("[FIREBASE] Erro ao atualizar evento no Firebase:", err));
    } else {
      setEventos((prev) =>
        prev.map((evt) => (evt.id === eventId ? { ...evt, ...payloadWithTimestamp } : evt))
      );
    }
    console.log("[ADMIN] Galeria de evento atualizada:", eventId, payloadWithTimestamp);
  };

  // Vincular upload de fotos ao evento selecionado no painel
  const handleUploadSuccess = (uploadedFileData) => {
    console.log(`[UPLOAD] Vinculando foto enviada (${uploadedFileData.name}) ao evento: ${activeEventId}`);
    
    const targetEvent = eventos.find(e => e.id === activeEventId);
    if (!targetEvent) return;

    if (!uploadedFileData.forceDuplicate) {
      const normalizedNewName = (uploadedFileData.name || '').trim().toLowerCase();
      const normalizedNewCat = (uploadedFileData.cena || '').trim().toLowerCase();
      const isAlreadyInGallery = (targetEvent.fotos || []).some((p) => {
        // Se ambas têm hash SHA-256, decide exclusivamente pelo conteúdo real do arquivo (permite fotos diferentes de outros dias com mesmo nome!)
        if (uploadedFileData.hash && p.hash) {
          return p.hash === uploadedFileData.hash;
        }
        // Fallback apenas para fotos antigas sem hash: só bloqueia se for mesmo nome NA MESMA categoria
        if (
          normalizedNewName &&
          (p.name || '').trim().toLowerCase() === normalizedNewName &&
          (p.cena || '').trim().toLowerCase() === normalizedNewCat
        ) {
          return true;
        }
        return false;
      });
      if (isAlreadyInGallery) {
        console.warn(`[UPLOAD] Foto duplicada ignorada ao salvar na galeria: ${uploadedFileData.name}`);
        return;
      }
    }

    const newPhoto = {
      id: uploadedFileData.id,
      name: uploadedFileData.name,
      url_storage: uploadedFileData.url,
      ...(uploadedFileData.thumbUrl ? { url_thumb: uploadedFileData.thumbUrl } : {}),
      ...(uploadedFileData.storagePath ? { storagePath: uploadedFileData.storagePath } : {}),
      ...(uploadedFileData.thumbStoragePath ? { thumbStoragePath: uploadedFileData.thumbStoragePath } : {}),
      size: uploadedFileData.size || 150 * 1024, // 150KB default fallback
      ...(uploadedFileData.originalSize ? { originalSize: uploadedFileData.originalSize } : {}),
      ...(uploadedFileData.hash ? { hash: uploadedFileData.hash } : {}),
      selecionada: false,
      cena: uploadedFileData.cena || '',
      destaque: !!uploadedFileData.destaque
    };

    if (db) {
      if (targetEvent.fotos_em_lotes) {
        const currentCount = (targetEvent.fotos || []).length;
        appendPhotoToChunkedEvent(db, activeEventId, newPhoto, currentCount)
          .then(() => console.log("[FIREBASE] Foto salva em lote na subcoleção:", activeEventId))
          .catch(err => console.error("[FIREBASE] Erro ao salvar foto em lote:", err));
        setEventos((prevEventos) =>
          prevEventos.map((evt) =>
            evt.id === activeEventId
              ? { ...evt, fotos: [...(evt.fotos || []), newPhoto], fotos_count: currentCount + 1 }
              : evt
          )
        );
      } else {
        updateDoc(doc(db, "eventos", activeEventId), { fotos: arrayUnion(newPhoto) })
          .then(() => console.log("[FIREBASE] Foto vinculada ao evento via arrayUnion:", activeEventId))
          .catch(err => console.error("[FIREBASE] Erro ao vincular foto:", err));
      }
    } else {
      setEventos((prevEventos) =>
        prevEventos.map((evt) => {
          if (evt.id === activeEventId) {
            return {
              ...evt,
              fotos: [...(evt.fotos || []), newPhoto]
            };
          }
          return evt;
        })
      );
    }
  };

  // Toggles de seleção na galeria do cliente
  const handleToggleSelection = (eventId, photoId, isSelected, clientId) => {
    if (!clientId) return;
    let targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent && magicEvent && magicEvent.id === eventId) {
      targetEvent = magicEvent;
    }
    if (!targetEvent) return;

    const eventSelections = targetEvent.selecoes_clientes || {};
    const clientSelection = eventSelections[clientId] || {
      fotos_selecionadas: [],
      status: 'em_progresso',
      data_finalizacao: null
    };

    let currentSelected = clientSelection.fotos_selecionadas || [];
    let updatedSelected = [];
    if (isSelected) {
      if (!currentSelected.includes(photoId)) {
        updatedSelected = [...currentSelected, photoId];
      } else {
        updatedSelected = currentSelected;
      }
    } else {
      // GUARD: Se a foto estiver travada, impede o cliente de desmarcar
      const lockedPhotos = clientSelection.fotos_travadas || [];
      if (lockedPhotos.includes(photoId)) {
        console.warn(`[SELECAO] Tentativa de desmarcar foto travada ignorada: ${photoId}`);
        return;
      }
      updatedSelected = currentSelected.filter(id => id !== photoId);
    }

    // Registra quando o cliente inicia a seleção (primeira foto selecionada)
    if (isSelected && currentSelected.length === 0 && updatedSelected.length === 1) {
      let clientObj = clientes.find((c) => c.id === clientId);
      if (!clientObj && magicClient && magicClient.id === clientId) {
        clientObj = magicClient;
      }
      recordActivity({
        type: ACTIVITY_TYPES.SELECTION_STARTED,
        actorType: 'client',
        clientId: clientId,
        clientName: clientObj?.nome || 'Cliente',
        clientEmail: clientObj?.email || null,
        eventId: targetEvent.id,
        eventTitle: targetEvent.titulo,
        message: `${clientObj?.nome || 'Cliente'} iniciou a seleção de fotos na galeria ${targetEvent.titulo}`
      });
    }

    const updatedClientSelection = {
      ...clientSelection,
      fotos_selecionadas: updatedSelected,
      status: clientSelection.status || 'em_progresso',
      data_finalizacao: clientSelection.data_finalizacao || null
    };

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}.fotos_selecionadas`]: updatedSelected,
        [`selecoes_clientes.${clientId}.status`]: clientSelection.status || 'em_progresso'
      })
        .then(() => console.log("[FIREBASE] Seleção individual atualizada para o cliente:", clientId))
        .catch(err => console.error("[FIREBASE] Erro ao atualizar seleção:", err));
    } else {
      setEventos(prev => prev.map(e => {
        if (e.id === eventId) {
          return {
            ...e,
            selecoes_clientes: {
              ...(e.selecoes_clientes || {}),
              [clientId]: updatedClientSelection
            }
          };
        }
        return e;
      }));
      if (magicEvent && magicEvent.id === eventId) {
        setMagicEvent(prev => {
          if (!prev) return null;
          return {
            ...prev,
            selecoes_clientes: {
              ...(prev.selecoes_clientes || {}),
              [clientId]: updatedClientSelection
            }
          };
        });
      }
    }
  };

  // Alternar marcação "Talvez" (pré-seleção / triagem) de uma foto para um cliente
  const handleToggleMaybe = (eventId, photoId, isMaybe, clientId) => {
    if (!clientId) return;
    let targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent && magicEvent && magicEvent.id === eventId) {
      targetEvent = magicEvent;
    }
    if (!targetEvent) return;

    const eventSelections = targetEvent.selecoes_clientes || {};
    const clientSelection = eventSelections[clientId] || {
      fotos_selecionadas: [],
      status: 'em_progresso',
      data_finalizacao: null
    };

    const currentMaybe = clientSelection.fotos_talvez || [];
    const updatedMaybe = isMaybe
      ? (currentMaybe.includes(photoId) ? currentMaybe : [...currentMaybe, photoId])
      : currentMaybe.filter(id => id !== photoId);

    const updatedClientSelection = {
      ...clientSelection,
      fotos_talvez: updatedMaybe
    };

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}.fotos_talvez`]: updatedMaybe
      }).catch(err => console.error("[FIREBASE] Erro ao atualizar fotos Talvez:", err));
    } else {
      setEventos(prev => prev.map(e => e.id === eventId ? {
        ...e,
        selecoes_clientes: { ...(e.selecoes_clientes || {}), [clientId]: updatedClientSelection }
      } : e));
      if (magicEvent && magicEvent.id === eventId) {
        setMagicEvent(prev => prev ? {
          ...prev,
          selecoes_clientes: { ...(prev.selecoes_clientes || {}), [clientId]: updatedClientSelection }
        } : null);
      }
    }
  };

  // Salvar comentário / observação do cliente em uma foto específica
  const handleSavePhotoComment = (eventId, photoId, commentText, clientId) => {
    if (!clientId) return;
    let targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent && magicEvent && magicEvent.id === eventId) {
      targetEvent = magicEvent;
    }
    if (!targetEvent) return;

    const eventSelections = targetEvent.selecoes_clientes || {};
    const clientSelection = eventSelections[clientId] || {
      fotos_selecionadas: [],
      status: 'em_progresso',
      data_finalizacao: null
    };

    const trimmed = String(commentText || '').trim().slice(0, 300);
    const updatedComments = { ...(clientSelection.comentarios_fotos || {}) };
    if (trimmed) {
      updatedComments[photoId] = trimmed;
    } else {
      delete updatedComments[photoId];
    }

    const updatedClientSelection = {
      ...clientSelection,
      comentarios_fotos: updatedComments
    };

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}.comentarios_fotos`]: updatedComments
      }).catch(err => console.error("[FIREBASE] Erro ao salvar comentário da foto:", err));
    } else {
      setEventos(prev => prev.map(e => e.id === eventId ? {
        ...e,
        selecoes_clientes: { ...(e.selecoes_clientes || {}), [clientId]: updatedClientSelection }
      } : e));
      if (magicEvent && magicEvent.id === eventId) {
        setMagicEvent(prev => prev ? {
          ...prev,
          selecoes_clientes: { ...(prev.selecoes_clientes || {}), [clientId]: updatedClientSelection }
        } : null);
      }
    }
  };

  // Marcar / desmarcar foto para o Álbum (apenas dentro das fotos selecionadas após finalização)
  const handleToggleAlbumPhoto = (eventId, photoId, isInAlbum, clientId) => {
    if (!clientId || !eventId || !photoId) return;
    let targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent && magicEvent && magicEvent.id === eventId) {
      targetEvent = magicEvent;
    }
    if (!targetEvent) return;

    const eventSelections = targetEvent.selecoes_clientes || {};
    const clientSelection = eventSelections[clientId] || {};
    const currentAlbum = Array.isArray(clientSelection.fotos_album) ? clientSelection.fotos_album : [];
    const updatedAlbum = isInAlbum
      ? (currentAlbum.includes(photoId) ? currentAlbum : [...currentAlbum, photoId])
      : currentAlbum.filter((id) => id !== photoId);

    const nextStatusAlbum = clientSelection.status_album === 'finalizada' ? 'finalizada' : 'em_progresso';

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}.fotos_album`]: updatedAlbum,
        [`selecoes_clientes.${clientId}.status_album`]: nextStatusAlbum
      }).catch((err) => console.error("[FIREBASE] Erro ao atualizar fotos do álbum:", err));
    } else {
      const applyLocal = (e) => {
        if (e.id !== eventId) return e;
        return {
          ...e,
          selecoes_clientes: {
            ...(e.selecoes_clientes || {}),
            [clientId]: {
              ...(e.selecoes_clientes?.[clientId] || {}),
              fotos_album: updatedAlbum,
              status_album: nextStatusAlbum
            }
          }
        };
      };
      setEventos((prev) => prev.map(applyLocal));
      if (magicEvent && magicEvent.id === eventId) {
        setMagicEvent((prev) => (prev ? applyLocal(prev) : null));
      }
    }
  };

  // Finalizar escolha de fotos do Álbum
  const handleFinalizeAlbum = (eventId, clientId) => {
    if (!clientId || !eventId) return;
    let targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent && magicEvent && magicEvent.id === eventId) {
      targetEvent = magicEvent;
    }
    if (!targetEvent) return;

    const dateStr = new Date().toISOString();
    const clientSelection = (targetEvent.selecoes_clientes || {})[clientId] || {};
    const albumCount = (clientSelection.fotos_album || []).length;

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}.status_album`]: 'finalizada',
        [`selecoes_clientes.${clientId}.data_finalizacao_album`]: dateStr
      }).catch((err) => console.error("[FIREBASE] Erro ao finalizar escolha do álbum:", err));
    } else {
      const applyLocal = (e) => {
        if (e.id !== eventId) return e;
        return {
          ...e,
          selecoes_clientes: {
            ...(e.selecoes_clientes || {}),
            [clientId]: {
              ...(e.selecoes_clientes?.[clientId] || {}),
              status_album: 'finalizada',
              data_finalizacao_album: dateStr
            }
          }
        };
      };
      setEventos((prev) => prev.map(applyLocal));
      if (magicEvent && magicEvent.id === eventId) {
        setMagicEvent((prev) => (prev ? applyLocal(prev) : null));
      }
    }

    let finalizedClient = clientes.find((c) => c.id === clientId);
    if (!finalizedClient && magicClient && magicClient.id === clientId) {
      finalizedClient = magicClient;
    }
    recordActivity({
      type: ACTIVITY_TYPES.GALLERY_FINALIZED,
      actorType: 'client',
      clientId,
      clientName: finalizedClient?.nome || 'Cliente',
      clientEmail: finalizedClient?.email || null,
      eventId: targetEvent.id,
      eventTitle: targetEvent.titulo,
      message: `${finalizedClient?.nome || 'Cliente'} finalizou a escolha do ÁLBUM na galeria ${targetEvent.titulo}`,
      details: `${albumCount} fotos escolhidas para o álbum`,
      meta: { albumCount }
    });
  };

  // Reabrir apenas a escolha de fotos do Álbum (Admin)
  const handleReopenAlbum = (eventId, clientId) => {
    if (!eventId || !clientId) return;
    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}.status_album`]: 'em_progresso',
        [`selecoes_clientes.${clientId}.data_finalizacao_album`]: null
      }).catch((err) => console.error("[FIREBASE] Erro ao reabrir escolha do álbum:", err));
    } else {
      setEventos((prev) =>
        prev.map((e) => {
          if (e.id !== eventId) return e;
          return {
            ...e,
            selecoes_clientes: {
              ...(e.selecoes_clientes || {}),
              [clientId]: {
                ...(e.selecoes_clientes?.[clientId] || {}),
                status_album: 'em_progresso',
                data_finalizacao_album: null
              }
            }
          };
        })
      );
    }
  };

  // Registrar pagamento PIX aprovado para fotos extras do Álbum
  const handleAlbumPaymentSuccess = (eventId, clientId, paymentData) => {
    if (!eventId || !clientId) return;
    const evtObj = eventos.find((e) => e.id === eventId) || (magicEvent && magicEvent.id === eventId ? magicEvent : null);
    const cliObj = clientes.find((c) => c.id === clientId) || (magicClient && magicClient.id === clientId ? magicClient : null);
    const amountVal = Number(paymentData?.amount || 0);
    const amountStr = amountVal > 0 ? `R$ ${amountVal.toFixed(2).replace('.', ',')}` : '';

    recordActivity({
      type: ACTIVITY_TYPES.PAYMENT_PIX,
      actorType: 'client',
      clientId,
      clientName: cliObj?.nome || 'Cliente',
      clientEmail: cliObj?.email || null,
      eventId,
      eventTitle: evtObj?.titulo || null,
      message: `${cliObj?.nome || 'Cliente'} pagou fotos extras do ÁLBUM via PIX${amountStr ? ` (${amountStr})` : ''} na galeria ${evtObj?.titulo || ''}`,
      details: paymentData?.paymentId ? `PIX Álbum ID: ${paymentData.paymentId}` : 'Mercado Pago PIX Álbum aprovado',
      meta: { amount: amountVal, paymentId: paymentData?.paymentId || null, isAlbum: true }
    });

    const pixPayload = {
      paymentId: paymentData?.paymentId || null,
      amount: paymentData?.amount || null,
      dateApproved: paymentData?.dateApproved || new Date().toISOString(),
      metodo: 'pix_album'
    };

    const applyLocal = (e) => {
      if (e.id !== eventId) return e;
      const sc = { ...(e.selecoes_clientes || {}) };
      sc[clientId] = {
        ...(sc[clientId] || {}),
        pagamento_extras_album_confirmado: true,
        transacao_pix_album: pixPayload
      };
      return { ...e, selecoes_clientes: sc };
    };
    setEventos((prev) => prev.map(applyLocal));
    if (magicEvent && magicEvent.id === eventId) {
      setMagicEvent((prev) => (prev ? applyLocal(prev) : null));
    }

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}.pagamento_extras_album_confirmado`]: true,
        [`selecoes_clientes.${clientId}.transacao_pix_album`]: pixPayload
      }).catch((err) => console.error("[FIREBASE] Erro ao salvar PIX do álbum:", err));
    }
  };

  // Finalizar evento / seleção
  const handleFinalizeEvent = (eventId, clientId) => {
    if (!clientId) return;
    let targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent && magicEvent && magicEvent.id === eventId) {
      targetEvent = magicEvent;
    }
    if (!targetEvent) return;

    const eventSelections = targetEvent.selecoes_clientes || {};
    const clientSelection = eventSelections[clientId] || {
      fotos_selecionadas: [],
      status: 'em_progresso',
      data_finalizacao: null
    };
    const dateStr = new Date().toISOString();
    const shouldLock = targetEvent.travar_fotos_finalizadas !== false;
    const lockedPhotos = shouldLock
      ? [...(clientSelection.fotos_selecionadas || [])]
      : (clientSelection.fotos_travadas || []);

    const updatedClientSelection = {
      ...clientSelection,
      status: "finalizada",
      data_finalizacao: dateStr,
      fotos_travadas: lockedPhotos
    };

    if (db) {
      // Usa dot-notation para não sobrescrever pagamento_extras_confirmado / transacao_pix gravados em paralelo
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}.status`]: "finalizada",
        [`selecoes_clientes.${clientId}.data_finalizacao`]: dateStr,
        [`selecoes_clientes.${clientId}.fotos_travadas`]: lockedPhotos
      })
        .then(() => {
          console.log("[FIREBASE] Seleção finalizada para o cliente:", clientId);
          let client = clientes.find((c) => c.id === clientId);
          if (!client && magicClient && magicClient.id === clientId) {
            client = magicClient;
          }
          if (client && targetEvent) {
            const selectedCount = updatedClientSelection.fotos_selecionadas.length;
            const totalCount = (targetEvent.fotos || []).length;

            sendSelectionFinalizedEmails({
              clientName: client.nome,
              clientEmail: client.email,
              galleryTitle: targetEvent.titulo,
              selectedCount: selectedCount,
              totalCount: totalCount
            }).then((res) => {
              console.log(`[EMAIL] Notificações de finalização enviadas para ${client.email}`);
            });

            notifyOfficialWhatsAppEvent({
              contato,
              eventType: 'selection_finalized',
              clientPhone: client.telefone,
              clientName: client.nome,
              galleryTitle: targetEvent.titulo,
              selectedCount,
            });
          }
        })
        .catch((err) => console.error("[FIREBASE] Erro ao finalizar seleção:", err));
    } else {
      setEventos(prev => prev.map(e => {
        if (e.id === eventId) {
          return {
            ...e,
            selecoes_clientes: {
              ...(e.selecoes_clientes || {}),
              [clientId]: updatedClientSelection
            }
          };
        }
        return e;
      }));
      if (magicEvent && magicEvent.id === eventId) {
        setMagicEvent(prev => {
          if (!prev) return null;
          return {
            ...prev,
            selecoes_clientes: {
              ...(prev.selecoes_clientes || {}),
              [clientId]: updatedClientSelection
            }
          };
        });
      }

      let client = clientes.find((c) => c.id === clientId);
      if (!client && magicClient && magicClient.id === clientId) {
        client = magicClient;
      }
      if (client && targetEvent) {
        const selectedCount = updatedClientSelection.fotos_selecionadas.length;
        const totalCount = (targetEvent.fotos || []).length;
        sendSelectionFinalizedEmails({
          clientName: client.nome,
          clientEmail: client.email,
          galleryTitle: targetEvent.titulo,
          selectedCount: selectedCount,
          totalCount: totalCount
        });

        notifyOfficialWhatsAppEvent({
          contato,
          eventType: 'selection_finalized',
          clientPhone: client.telefone,
          clientName: client.nome,
          galleryTitle: targetEvent.titulo,
          selectedCount,
        });
      }
    }
    console.log(`[EVENT] Seleção do cliente ${clientId} finalizada e travada.`);

    let finalizedClient = clientes.find((c) => c.id === clientId);
    if (!finalizedClient && magicClient && magicClient.id === clientId) {
      finalizedClient = magicClient;
    }
    const selCount = (updatedClientSelection.fotos_selecionadas || []).length;
    const effLimit = (updatedClientSelection.limite_fotos !== undefined && updatedClientSelection.limite_fotos !== null)
      ? updatedClientSelection.limite_fotos
      : targetEvent.limite_fotos;
    const extrasCount = (!targetEvent.selecao_livre && effLimit !== null && effLimit !== undefined)
      ? Math.max(0, selCount - effLimit)
      : 0;

    recordActivity({
      type: ACTIVITY_TYPES.GALLERY_FINALIZED,
      actorType: 'client',
      clientId: clientId,
      clientName: finalizedClient?.nome || 'Cliente',
      clientEmail: finalizedClient?.email || null,
      eventId: targetEvent.id,
      eventTitle: targetEvent.titulo,
      message: `${finalizedClient?.nome || 'Cliente'} finalizou a galeria ${targetEvent.titulo}`,
      details: extrasCount > 0
        ? `${selCount} fotos selecionadas (${extrasCount} extras)`
        : `${selCount} fotos selecionadas`,
      meta: { selectedCount: selCount, extrasCount }
    });
  };

  // Reabrir evento / seleção
  const handleReopenEvento = (eventId, clientId = null, lockPreviousPhotos = true) => {
    if (clientId) {
      const targetEvent = eventos.find(e => e.id === eventId);
      if (!targetEvent) return;

      const eventSelections = targetEvent.selecoes_clientes || {};
      const clientSelection = eventSelections[clientId] || {
        fotos_selecionadas: [],
        status: 'em_progresso',
        data_finalizacao: null
      };

      const lockedPhotos = lockPreviousPhotos
        ? (clientSelection.fotos_travadas && clientSelection.fotos_travadas.length > 0
            ? clientSelection.fotos_travadas
            : [...(clientSelection.fotos_selecionadas || [])])
        : [];

      const updatedClientSelection = {
        ...clientSelection,
        status: "em_progresso",
        data_finalizacao: null,
        fotos_travadas: lockedPhotos
      };

      if (db) {
        updateDoc(doc(db, "eventos", eventId), {
          [`selecoes_clientes.${clientId}`]: updatedClientSelection
        })
          .then(() => console.log("[FIREBASE] Seleção reaberta para cliente:", clientId, "Fotos travadas:", lockedPhotos.length))
          .catch(err => console.error("[FIREBASE] Erro ao reabrir seleção:", err));
      } else {
        setEventos(prev => prev.map(e => {
          if (e.id === eventId) {
            return {
              ...e,
              selecoes_clientes: {
                ...(e.selecoes_clientes || {}),
                [clientId]: updatedClientSelection
              }
            };
          }
          return e;
        }));
      }

      const reopenedClient = clientes.find((c) => c.id === clientId);
      recordActivity({
        type: ACTIVITY_TYPES.GALLERY_REOPENED,
        actorType: 'admin',
        clientId: clientId,
        clientName: reopenedClient?.nome || null,
        clientEmail: reopenedClient?.email || null,
        eventId: targetEvent.id,
        eventTitle: targetEvent.titulo,
        message: `Seleção de ${reopenedClient?.nome || 'Cliente'} reaberta na galeria ${targetEvent.titulo} (${lockedPhotos.length} fotos travadas)`
      });
    } else {
      if (db) {
        updateDoc(doc(db, "eventos", eventId), { status: "ativa" })
          .then(() => console.log("[FIREBASE] Evento reaberto globalmente:", eventId))
          .catch(err => console.error("[FIREBASE] Erro ao reabrir evento:", err));
      } else {
        setEventos((prev) =>
          prev.map(evt => evt.id === eventId ? { ...evt, status: 'ativa' } : evt)
        );
      }

      const targetEvent = eventos.find(e => e.id === eventId);
      recordActivity({
        type: ACTIVITY_TYPES.GALLERY_REOPENED,
        actorType: 'admin',
        eventId: eventId,
        eventTitle: targetEvent?.titulo || null,
        message: `Galeria ${targetEvent?.titulo || ''} reaberta pelo fotógrafo`
      });
    }
  };

  // Travar ou destravar diretamente as fotos selecionadas de um cliente
  const handleToggleClientLockedPhotos = (eventId, clientId, shouldLock) => {
    if (!eventId || !clientId) return;
    let targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent && magicEvent && magicEvent.id === eventId) {
      targetEvent = magicEvent;
    }
    if (!targetEvent) return;

    const eventSelections = targetEvent.selecoes_clientes || {};
    const clientSelection = eventSelections[clientId] || {
      fotos_selecionadas: [],
      status: 'em_progresso',
      data_finalizacao: null
    };

    const lockedPhotos = shouldLock ? [...(clientSelection.fotos_selecionadas || [])] : [];

    const updatedClientSelection = {
      ...clientSelection,
      fotos_travadas: lockedPhotos
    };

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}`]: updatedClientSelection
      })
        .then(() => console.log(`[FIREBASE] Fotos ${shouldLock ? 'travadas' : 'destravadas'} para cliente:`, clientId))
        .catch(err => console.error("[FIREBASE] Erro ao alterar trava de fotos:", err));
    } else {
      setEventos(prev => prev.map(e => {
        if (e.id === eventId) {
          return {
            ...e,
            selecoes_clientes: {
              ...(e.selecoes_clientes || {}),
              [clientId]: updatedClientSelection
            }
          };
        }
        return e;
      }));
      if (magicEvent && magicEvent.id === eventId) {
        setMagicEvent(prev => {
          if (!prev) return null;
          return {
            ...prev,
            selecoes_clientes: {
              ...(prev.selecoes_clientes || {}),
              [clientId]: updatedClientSelection
            }
          };
        });
      }
    }
  };

  // Vincular cliente à lista de clientes_permitidos do evento
  const handleAssociateClientToEvent = (eventId, clientId) => {
    if (!eventId || !clientId) return;

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        clientes_permitidos: arrayUnion(clientId)
      })
        .then(() => console.log("[FIREBASE] Cliente associado ao evento com arrayUnion:", clientId))
        .catch(err => console.error("[FIREBASE] Erro ao associar cliente ao evento:", err));
    }

    if (magicEvent && magicEvent.id === eventId) {
      setMagicEvent(prev => {
        if (!prev) return null;
        const currentPermitted = prev.clientes_permitidos || [];
        if (!currentPermitted.includes(clientId)) {
          return { ...prev, clientes_permitidos: [...currentPermitted, clientId] };
        }
        return prev;
      });
    }

    setEventos(prev => prev.map(e => {
      if (e.id === eventId) {
        const currentPermitted = e.clientes_permitidos || [];
        if (!currentPermitted.includes(clientId)) {
          return { ...e, clientes_permitidos: [...currentPermitted, clientId] };
        }
      }
      return e;
    }));
  };

  // Importação em lote de pais/alunos vindos do Formatura Pro (cria/reaproveita sem duplicar e vincula à turma)
  const handleBatchImportFormaturaClients = async (eventId, studentsList = [], options = {}) => {
    if (!Array.isArray(studentsList) || studentsList.length === 0) {
      return { createdCount: 0, reusedCount: 0, linkedCount: 0, clientIds: [] };
    }
    const { updateExistingName = true } = options || {};

    const normName = (s) =>
      String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');

    const phoneKeys = (val) => {
      let d = normalizePhoneDigits(val);
      if ((d.length === 13 || d.length === 12) && d.startsWith('55')) d = d.slice(2);
      const keys = [];
      if (d.length >= 10) {
        keys.push(d);
        if (d.length === 11 && d[2] === '9') keys.push(d.slice(0, 2) + d.slice(3));
        else if (d.length === 10) keys.push(d.slice(0, 2) + '9' + d.slice(2));
      }
      return keys;
    };

    const workingClients = [...(clientes || [])];
    const upsertedClients = [];
    const targetClientIds = [];
    const limitByClientId = {};
    let createdCount = 0;
    let reusedCount = 0;

    const baseTs = Date.now();

    for (let idx = 0; idx < studentsList.length; idx += 1) {
      const item = studentsList[idx];
      const normEmail = String(item.email || '').trim().toLowerCase();
      const normPhone = normalizePhoneDigits(item.telefone);
      const itemPhoneKeys = phoneKeys(item.telefone);
      const itemNormName = normName(item.nome);
      const itemAlunoNormName = normName(item.aluno_nome);
      const itemRespNormName = normName(item.responsavel_nome);

      const existing = workingClients.find((c) => {
        if (item.formatura_aluno_id && c.formatura_aluno_id === item.formatura_aluno_id) return true;

        // Se o cliente já tem outro aluno_nome diferente (caso de irmãos com mesmo WhatsApp), NÃO mescla!
        const cNormAluno = normName(c.aluno_nome);
        const isDifferentSibling =
          Boolean(itemAlunoNormName) &&
          Boolean(cNormAluno) &&
          cNormAluno !== itemAlunoNormName &&
          !cNormAluno.includes(itemAlunoNormName) &&
          !itemAlunoNormName.includes(cNormAluno);
        if (isDifferentSibling) return false;

        const cEmail = String(c.email || '').trim().toLowerCase();
        if (normEmail && cEmail && cEmail === normEmail) return true;
        if (itemPhoneKeys.length > 0) {
          const cKeys = phoneKeys(c.telefone || c.telefone_normalizado);
          if (cKeys.some((ck) => itemPhoneKeys.includes(ck))) return true;
        }
        const cNormName = normName(c.nome);
        const cNormResp = normName(c.responsavel_nome);
        if (itemRespNormName && (cNormName === itemRespNormName || cNormResp === itemRespNormName)) return true;
        if (itemNormName && cNormName === itemNormName) return true;
        if (itemAlunoNormName && (cNormName === itemAlunoNormName || cNormAluno === itemAlunoNormName)) return true;
        return false;
      });

      if (existing) {
        const incomingAluno = String(item.aluno_nome || '').trim();
        const incomingResp = String(item.responsavel_nome || '').trim();
        const prevAluno = String(existing.aluno_nome || '').trim();
        let mergedAluno = prevAluno || incomingAluno;
        if (
          prevAluno &&
          incomingAluno &&
          !normName(prevAluno).includes(normName(incomingAluno))
        ) {
          mergedAluno = `${prevAluno} / ${incomingAluno}`;
        }
        const mergedResp = incomingResp || String(existing.responsavel_nome || '').trim();
        const desiredName = String(item.nome || '').trim();
        const merged = {
          ...existing,
          nome: updateExistingName && desiredName ? desiredName : (existing.nome || desiredName),
          email: existing.email ? existing.email.trim().toLowerCase() : normEmail,
          telefone: existing.telefone || String(item.telefone || '').trim(),
          telefone_normalizado: normalizePhoneDigits(existing.telefone || item.telefone),
          aluno_nome: mergedAluno,
          responsavel_nome: mergedResp,
          formatura_aluno_id: existing.formatura_aluno_id || item.formatura_aluno_id || '',
          formatura_turma_id: item.formatura_turma_id || existing.formatura_turma_id || '',
          formatura_turma_nome: item.formatura_turma_nome || existing.formatura_turma_nome || ''
        };
        const existingIdx = workingClients.findIndex((c) => c.id === existing.id);
        if (existingIdx >= 0) workingClients[existingIdx] = merged;
        upsertedClients.push(merged);
        targetClientIds.push(merged.id);
        reusedCount += 1;
        if (item.limite_fotos !== null && item.limite_fotos !== undefined) {
          limitByClientId[merged.id] = Number(item.limite_fotos);
        }
      } else {
        const uniqueId = `cli_${baseTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
        const newClient = {
          id: uniqueId,
          nome: String(item.nome || '').trim() || 'Aluno Formatura',
          email: normEmail,
          telefone: String(item.telefone || '').trim(),
          telefone_normalizado: normPhone,
          senha: '',
          origem: 'formatura_pro',
          aluno_nome: String(item.aluno_nome || '').trim(),
          responsavel_nome: String(item.responsavel_nome || '').trim(),
          formatura_aluno_id: item.formatura_aluno_id || '',
          formatura_turma_id: item.formatura_turma_id || '',
          formatura_turma_nome: item.formatura_turma_nome || '',
          tem_contrato_formatura: Boolean(item.tem_contrato_formatura),
          createdAt: new Date().toISOString()
        };
        workingClients.push(newClient);
        upsertedClients.push(newClient);
        targetClientIds.push(newClient.id);
        createdCount += 1;
        if (item.limite_fotos !== null && item.limite_fotos !== undefined) {
          limitByClientId[newClient.id] = Number(item.limite_fotos);
        }
      }
    }

    if (db) {
      await Promise.all(
        upsertedClients.map((cli) =>
          setDoc(doc(db, "clientes", cli.id), cli, { merge: true }).catch((err) =>
            console.error("[FIREBASE] Erro ao salvar cliente do Formatura Pro:", cli.id, err)
          )
        )
      );
    }

    setClientes((prev) => {
      const map = new Map(prev.map((c) => [c.id, c]));
      upsertedClients.forEach((cli) => map.set(cli.id, cli));
      return Array.from(map.values());
    });

    let linkedCount = 0;
    const uniqueTargetIds = Array.from(new Set(targetClientIds));

    if (eventId && uniqueTargetIds.length > 0) {
      const evtObj = (eventos || []).find((e) => e.id === eventId);
      const currentPermitted = new Set(evtObj?.clientes_permitidos || []);
      const newlyLinkedIds = uniqueTargetIds.filter((id) => !currentPermitted.has(id));
      linkedCount = newlyLinkedIds.length;

      const eventUpdatePayload = {
        clientes_permitidos: arrayUnion(...uniqueTargetIds)
      };

      Object.entries(limitByClientId).forEach(([cid, lim]) => {
        if (!Number.isNaN(lim) && lim > 0) {
          eventUpdatePayload[`selecoes_clientes.${cid}.limite_fotos`] = lim;
        }
      });

      if (db) {
        await updateDoc(doc(db, "eventos", eventId), eventUpdatePayload).catch((err) =>
          console.error("[FIREBASE] Erro ao vincular turma do Formatura Pro:", err)
        );
      }

      setEventos((prev) =>
        prev.map((e) => {
          if (e.id !== eventId) return e;
          const mergedPermitted = Array.from(
            new Set([...(e.clientes_permitidos || []), ...uniqueTargetIds])
          );
          const nextSelecoes = { ...(e.selecoes_clientes || {}) };
          Object.entries(limitByClientId).forEach(([cid, lim]) => {
            if (!Number.isNaN(lim) && lim > 0) {
              nextSelecoes[cid] = { ...(nextSelecoes[cid] || {}), limite_fotos: lim };
            }
          });
          return {
            ...e,
            clientes_permitidos: mergedPermitted,
            selecoes_clientes: nextSelecoes
          };
        })
      );
    }

    return { createdCount, reusedCount, linkedCount, clientIds: uniqueTargetIds };
  };

  // Separar cadastros que tiveram irmãos mesclados (aluno_nome com " / ") em 1 cadastro por filho
  const handleSplitMergedSiblingsInTurma = async (eventId, mergedClientsList = []) => {
    if (!eventId || !Array.isArray(mergedClientsList) || mergedClientsList.length === 0) {
      return { splitCount: 0, createdCount: 0 };
    }

    const updatedClients = [];
    const newClientIds = [];
    const baseTs = Date.now();
    let splitCount = 0;

    for (let i = 0; i < mergedClientsList.length; i += 1) {
      const cli = mergedClientsList[i];
      const parts = String(cli.aluno_nome || '')
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length < 2) continue;

      let respLabel = String(cli.responsavel_nome || '').trim();
      if (respLabel.toLowerCase().includes('mariana') && respLabel.toLowerCase().includes('milhomem')) {
        respLabel = 'Mariana Milhomem';
      }

      // Mantém o cadastro original para o último filho (ou o que já aparece no nome atual)
      const currentNameLower = String(cli.nome || '').toLowerCase();
      let keepIdx = parts.findIndex((p) => currentNameLower.includes(p.toLowerCase()));
      if (keepIdx < 0) keepIdx = 0;

      const keepAluno = parts[keepIdx];
      const keepNome = respLabel ? `${respLabel} — ${keepAluno}` : keepAluno;

      const updatedOrig = {
        ...cli,
        nome: keepNome,
        aluno_nome: keepAluno,
        responsavel_nome: respLabel || cli.responsavel_nome || ''
      };
      updatedClients.push(updatedOrig);

      for (let j = 0; j < parts.length; j += 1) {
        if (j === keepIdx) continue;
        const sibAluno = parts[j];
        const sibId = `cli_${baseTs}_${i}_${j}_${Math.random().toString(36).slice(2, 6)}`;
        const sibNome = respLabel ? `${respLabel} — ${sibAluno}` : sibAluno;
        const sibClient = {
          ...cli,
          id: sibId,
          nome: sibNome,
          aluno_nome: sibAluno,
          responsavel_nome: respLabel || cli.responsavel_nome || '',
          formatura_aluno_id: '',
          createdAt: new Date().toISOString()
        };
        delete sibClient.sel;
        delete sibClient.visibleIds;
        delete sibClient.selectedIds;
        delete sibClient.refUrl;
        delete sibClient.limite;

        updatedClients.push(sibClient);
        newClientIds.push(sibId);
      }

      // Limpa campos derivados do TurmaManagerModal antes de salvar o original
      delete updatedOrig.sel;
      delete updatedOrig.visibleIds;
      delete updatedOrig.selectedIds;
      delete updatedOrig.refUrl;
      delete updatedOrig.limite;

      splitCount += 1;
    }

    if (db && updatedClients.length > 0) {
      await Promise.all(
        updatedClients.map((c) =>
          setDoc(doc(db, "clientes", c.id), c, { merge: true }).catch((err) =>
            console.error("[FIREBASE] Erro ao separar irmãos:", c.id, err)
          )
        )
      );
    }

    setClientes((prev) => {
      const map = new Map(prev.map((c) => [c.id, c]));
      updatedClients.forEach((c) => map.set(c.id, c));
      return Array.from(map.values());
    });

    if (newClientIds.length > 0) {
      if (db) {
        await updateDoc(doc(db, "eventos", eventId), {
          clientes_permitidos: arrayUnion(...newClientIds)
        }).catch((err) => console.error("[FIREBASE] Erro ao vincular irmãos separados:", err));
      }
      setEventos((prev) =>
        prev.map((e) => {
          if (e.id !== eventId) return e;
          return {
            ...e,
            clientes_permitidos: Array.from(
              new Set([...(e.clientes_permitidos || []), ...newClientIds])
            )
          };
        })
      );
    }

    return { splitCount, createdCount: newClientIds.length };
  };

  // Desvincular cliente da lista de clientes_permitidos do evento e remover a seleção correspondente
  const handleUnassociateClient = (eventId, clientId) => {
    const targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent) return;

    const updatedPermitted = (targetEvent.clientes_permitidos || []).filter(id => id !== clientId);
    const updatedIdCliente = targetEvent.id_cliente === clientId ? null : targetEvent.id_cliente;

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        clientes_permitidos: updatedPermitted,
        id_cliente: updatedIdCliente,
        [`selecoes_clientes.${clientId}`]: deleteField()
      })
        .then(() => console.log(`[FIREBASE] Cliente ${clientId} desvinculado do evento ${eventId}`))
        .catch(err => console.error("[FIREBASE] Erro ao desvincular cliente:", err));
    } else {
      setEventos(prev => prev.map(e => {
        if (e.id === eventId) {
          const updatedSelections = { ...(e.selecoes_clientes || {}) };
          delete updatedSelections[clientId];
          return {
            ...e,
            clientes_permitidos: updatedPermitted,
            id_cliente: updatedIdCliente,
            selecoes_clientes: updatedSelections
          };
        }
        return e;
      }));
    }
  };

  // Atualizar o limite de fotos individual de um cliente na coleção de seleções
  const handleUpdateClientSelectionLimit = (eventId, clientId, limit) => {
    const targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent) return;

    const eventSelections = targetEvent.selecoes_clientes || {};
    const clientSelection = eventSelections[clientId] || {
      fotos_selecionadas: [],
      status: 'em_progresso',
      data_finalizacao: null
    };
    const numericLimit = limit === '' || limit === null ? null : parseInt(limit, 10);

    const updatedClientSelection = {
      ...clientSelection,
      limite_fotos: numericLimit
    };

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}`]: updatedClientSelection
      })
        .then(() => console.log(`[FIREBASE] Limite de fotos atualizado para o cliente ${clientId}`))
        .catch(err => console.error("[FIREBASE] Erro ao atualizar limite:", err));
    } else {
      setEventos(prev => prev.map(e => {
        if (e.id === eventId) {
          return {
            ...e,
            selecoes_clientes: {
              ...(e.selecoes_clientes || {}),
              [clientId]: updatedClientSelection
            }
          };
        }
        return e;
      }));
    }
  };

  // Atualizar o limite de fotos do ÁLBUM individual de um cliente (null = herda padrão da galeria, 0 = sem álbum, >0 = limite individual)
  const handleUpdateClientAlbumLimit = (eventId, clientId, limit) => {
    const targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent || !clientId) return;
    const numericLimit = (limit === '' || limit === null || limit === undefined) ? null : Math.max(0, parseInt(limit, 10) || 0);

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}.limite_fotos_album`]: numericLimit
      })
        .then(() => console.log(`[FIREBASE] Limite de álbum atualizado para o cliente ${clientId}:`, numericLimit))
        .catch(err => console.error("[FIREBASE] Erro ao atualizar limite de álbum:", err));
    }
    setEventos(prev => prev.map(e => {
      if (e.id !== eventId) return e;
      const curSel = (e.selecoes_clientes && e.selecoes_clientes[clientId]) || { fotos_selecionadas: [], status: 'em_progresso' };
      return {
        ...e,
        selecoes_clientes: {
          ...(e.selecoes_clientes || {}),
          [clientId]: {
            ...curSel,
            limite_fotos_album: numericLimit
          }
        }
      };
    }));
  };

  // Atualizar a permissão de fotos extras individual de um cliente na coleção de seleções
  const handleUpdateClientSelectionExtras = (eventId, clientId, permitirExtrasVal) => {
    const targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent) return;

    const eventSelections = targetEvent.selecoes_clientes || {};
    const clientSelection = eventSelections[clientId] || {
      fotos_selecionadas: [],
      status: 'em_progresso',
      data_finalizacao: null
    };

    const updatedClientSelection = {
      ...clientSelection,
      permitir_extras: permitirExtrasVal
    };

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}`]: updatedClientSelection
      })
        .then(() => console.log(`[FIREBASE] Fotos extras atualizadas para o cliente ${clientId}:`, permitirExtrasVal))
        .catch(err => console.error("[FIREBASE] Erro ao atualizar permitir_extras:", err));
    } else {
      setEventos(prev => prev.map(e => {
        if (e.id === eventId) {
          return {
            ...e,
            selecoes_clientes: {
              ...(e.selecoes_clientes || {}),
              [clientId]: updatedClientSelection
            }
          };
        }
        return e;
      }));
    }
  };

  // Confirmar pagamento das fotos extras (manual pelo fotógrafo ou automático via PIX)
  const handleConfirmPayment = (eventId, clientId = null, source = 'manual') => {
    const evtObjRef = eventos.find((e) => e.id === eventId) || (magicEvent?.id === eventId ? magicEvent : null);
    const curSelRef = clientId && evtObjRef?.selecoes_clientes ? evtObjRef.selecoes_clientes[clientId] : null;
    const curSelCount = (curSelRef?.fotos_selecionadas || []).length;
    const prevPaidTotal = Number(curSelRef?.fotos_pagas_total || 0);
    const nextPaidTotal = Math.max(prevPaidTotal, curSelCount);

    const updatePayload = {};
    if (clientId) {
      updatePayload[`selecoes_clientes.${clientId}.pagamento_extras_confirmado`] = true;
      updatePayload[`selecoes_clientes.${clientId}.fotos_pagas_total`] = nextPaidTotal;
      updatePayload[`selecoes_clientes.${clientId}.transacao_pix`] = { metodo: 'manual', dateApproved: new Date().toISOString(), confirmado_por: 'fotografo', fotosPagasTotal: nextPaidTotal };
    } else {
      updatePayload.pagamento_extras_confirmado = true;
    }

    if (db) {
      updateDoc(doc(db, "eventos", eventId), updatePayload)
        .then(() => console.log("[FIREBASE] Pagamento extras confirmado:", eventId, clientId, "fotos_pagas_total:", nextPaidTotal))
        .catch(err => console.error("[FIREBASE] Erro ao confirmar pagamento:", err));
    }

    setEventos((prevEventos) =>
      prevEventos.map((evt) => {
        if (evt.id === eventId) {
          const updatedSelections = { ...(evt.selecoes_clientes || {}) };
          if (clientId && updatedSelections[clientId]) {
            updatedSelections[clientId] = {
              ...updatedSelections[clientId],
              pagamento_extras_confirmado: true,
              fotos_pagas_total: nextPaidTotal,
              transacao_pix: updatedSelections[clientId].transacao_pix || { metodo: 'manual', dateApproved: new Date().toISOString(), confirmado_por: 'fotografo', fotosPagasTotal: nextPaidTotal }
            };
          }
          return {
            ...evt,
            ...(clientId ? {} : { pagamento_extras_confirmado: true }),
            selecoes_clientes: updatedSelections
          };
        }
        return evt;
      })
    );

    if (magicEvent && magicEvent.id === eventId) {
      setMagicEvent((prev) => {
        if (!prev) return null;
        const updatedSelections = { ...(prev.selecoes_clientes || {}) };
        if (clientId && updatedSelections[clientId]) {
          updatedSelections[clientId] = {
            ...updatedSelections[clientId],
            pagamento_extras_confirmado: true,
            fotos_pagas_total: nextPaidTotal
          };
        }
        return {
          ...prev,
          ...(clientId ? {} : { pagamento_extras_confirmado: true }),
          selecoes_clientes: updatedSelections
        };
      });
    }

    console.log(`[PAYMENT] Pagamento das fotos extras confirmado para o evento: ${eventId}, cliente: ${clientId}`);

    if (source === 'manual') {
      const evtObj = eventos.find((e) => e.id === eventId) || (magicEvent?.id === eventId ? magicEvent : null);
      const cliObj = clientes.find((c) => c.id === clientId) || (magicClient?.id === clientId ? magicClient : null);
      recordActivity({
        type: ACTIVITY_TYPES.PAYMENT_MANUAL,
        actorType: 'admin',
        clientId: clientId || null,
        clientName: cliObj?.nome || null,
        clientEmail: cliObj?.email || null,
        eventId: eventId,
        eventTitle: evtObj?.titulo || null,
        message: `Pagamento manual confirmado${cliObj?.nome ? ` para ${cliObj.nome}` : ''} na galeria ${evtObj?.titulo || ''}`,
        details: 'Confirmado pelo fotógrafo'
      });
    }
  };

  // Callback acionado quando o Mercado Pago confirma o PIX em tempo real
  const handlePaymentSuccess = (eventId, clientId, paymentData) => {
    console.log("[PAYMENT] Pagamento PIX aprovado via Mercado Pago:", paymentData);
    const evtObj = eventos.find((e) => e.id === eventId) || (magicEvent?.id === eventId ? magicEvent : null);
    const cliObj = clientes.find((c) => c.id === clientId) || (magicClient?.id === clientId ? magicClient : null);
    const amountVal = paymentData?.amount ? Number(paymentData.amount) : null;
    const amountStr = amountVal && !isNaN(amountVal)
      ? amountVal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
      : '';
    recordActivity({
      type: ACTIVITY_TYPES.PAYMENT_PIX,
      actorType: 'client',
      clientId: clientId || null,
      clientName: cliObj?.nome || 'Cliente',
      clientEmail: cliObj?.email || null,
      eventId: eventId,
      eventTitle: evtObj?.titulo || null,
      message: `${cliObj?.nome || 'Cliente'} pagou fotos extras via PIX${amountStr ? ` (${amountStr})` : ''} na galeria ${evtObj?.titulo || ''}`,
      details: paymentData?.paymentId ? `PIX ID: ${paymentData.paymentId}` : 'Mercado Pago PIX aprovado',
      meta: { amount: amountVal, paymentId: paymentData?.paymentId || null }
    });
    notifyOfficialWhatsAppEvent({
      contato,
      eventType: 'pix_approved',
      clientPhone: cliObj?.telefone || '',
      clientName: cliObj?.nome || 'Cliente',
      galleryTitle: evtObj?.titulo || 'Galeria',
      amountLabel: amountStr || 'PIX aprovado',
    });
    const curSelObj = clientId && evtObj?.selecoes_clientes ? evtObj.selecoes_clientes[clientId] : null;
    const curSelectedCount = (curSelObj?.fotos_selecionadas || []).length;
    const prevPaidTotal = Number(curSelObj?.fotos_pagas_total || 0);
    const nextPaidTotal = Math.max(prevPaidTotal, curSelectedCount);
    const pixPayload = {
      paymentId: paymentData?.paymentId || null,
      amount: paymentData?.amount || null,
      dateApproved: paymentData?.dateApproved || new Date().toISOString(),
      metodo: 'pix',
      fotosPagasTotal: nextPaidTotal
    };
    setEventos((prev) =>
      prev.map((e) => {
        if (e.id === eventId) {
          const sc = { ...(e.selecoes_clientes || {}) };
          if (clientId) {
            sc[clientId] = { ...(sc[clientId] || {}), pagamento_extras_confirmado: true, fotos_pagas_total: nextPaidTotal, transacao_pix: pixPayload, pix_pendente: null };
          }
          return {
            ...e,
            ...(clientId ? {} : { pagamento_extras_confirmado: true, transacao_pix: pixPayload }),
            selecoes_clientes: sc
          };
        }
        return e;
      })
    );

    if (magicEvent && magicEvent.id === eventId) {
      setMagicEvent((prev) => {
        if (!prev) return null;
        const sc = { ...(prev.selecoes_clientes || {}) };
        if (clientId) {
          sc[clientId] = { ...(sc[clientId] || {}), pagamento_extras_confirmado: true, fotos_pagas_total: nextPaidTotal, transacao_pix: pixPayload, pix_pendente: null };
        }
        return {
          ...prev,
          ...(clientId ? {} : { pagamento_extras_confirmado: true, transacao_pix: pixPayload }),
          selecoes_clientes: sc
        };
      });
    }

    if (db && clientId) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}.pagamento_extras_confirmado`]: true,
        [`selecoes_clientes.${clientId}.fotos_pagas_total`]: nextPaidTotal,
        [`selecoes_clientes.${clientId}.transacao_pix`]: pixPayload,
        [`selecoes_clientes.${clientId}.pix_pendente`]: null
      })
        .then(() => console.log("[FIREBASE] Transação PIX salva com sucesso:", eventId, "fotos_pagas_total:", nextPaidTotal))
        .catch((err) => console.error("[FIREBASE] Erro ao salvar dados do PIX:", err));
    }
  };

  // Salva o ID do PIX pendente assim que o QR Code é gerado (garante recuperação mesmo se o cliente sair do navegador no celular)
  const handlePixCreated = (eventId, clientId, pixRes) => {
    if (!eventId || !clientId || !pixRes?.paymentId) return;
    const pendingPayload = {
      paymentId: pixRes.paymentId,
      amount: pixRes.amount || null,
      createdAt: new Date().toISOString()
    };
    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}.pix_pendente`]: pendingPayload
      }).catch((err) => console.warn("[FIREBASE] Aviso ao salvar PIX pendente:", err));
    }
  };

  // Registra no Firestore e no estado local que o cliente realizou download das fotos no site
  const handleDownloadPhotos = (eventId, clientId, count = 1, clientObj = null, eventObj = null) => {
    const safeCount = Math.max(1, Number(count) || 1);
    const nowIso = new Date().toISOString();
    const targetEvent = eventObj || eventos.find((e) => e.id === eventId) || (magicEvent?.id === eventId ? magicEvent : null);
    const targetClient = clientObj || clientes.find((c) => c.id === clientId) || (magicClient?.id === clientId ? magicClient : null);

    recordActivity({
      type: ACTIVITY_TYPES.GALLERY_DOWNLOAD,
      actorType: 'client',
      clientId: clientId || null,
      clientName: targetClient?.nome || 'Cliente',
      clientEmail: targetClient?.email || null,
      eventId,
      eventTitle: targetEvent?.titulo || '',
      message: `${targetClient?.nome || 'Cliente'} baixou ${safeCount} ${safeCount === 1 ? 'foto' : 'fotos'} da galeria ${targetEvent?.titulo || ''}`,
      meta: { count: safeCount }
    });

    if (!eventId || !clientId) return;

    const prevSel = targetEvent?.selecoes_clientes?.[clientId] || {};
    const nextVezes = (Number(prevSel.download_vezes) || (prevSel.download_realizado ? 1 : 0)) + 1;
    const nextFotosCount = (Number(prevSel.download_fotos_count) || 0) + safeCount;

    const applyDownloadUpdate = (evt) => {
      if (!evt || evt.id !== eventId) return evt;
      const sc = { ...(evt.selecoes_clientes || {}) };
      const cur = sc[clientId] || {};
      sc[clientId] = {
        ...cur,
        download_realizado: true,
        download_vezes: (Number(cur.download_vezes) || (cur.download_realizado ? 1 : 0)) + 1,
        download_fotos_count: (Number(cur.download_fotos_count) || 0) + safeCount,
        ultimo_download_em: nowIso
      };
      return { ...evt, selecoes_clientes: sc };
    };

    setEventos((prev) => prev.map(applyDownloadUpdate));
    if (magicEvent && magicEvent.id === eventId) {
      setMagicEvent((prev) => applyDownloadUpdate(prev));
    }

    if (db) {
      updateDoc(doc(db, "eventos", eventId), {
        [`selecoes_clientes.${clientId}.download_realizado`]: true,
        [`selecoes_clientes.${clientId}.download_vezes`]: nextVezes,
        [`selecoes_clientes.${clientId}.download_fotos_count`]: nextFotosCount,
        [`selecoes_clientes.${clientId}.ultimo_download_em`]: nowIso
      }).catch((err) => console.warn("[FIREBASE] Aviso ao registrar download do cliente:", err));
    }
  };

  // ================= MODO TURMA / FORMATURA (FASE 2) =================

  // Sobe a foto de referência recortada do rosto do aluno para o Firebase Storage (JPEG leve) e salva a URL no aluno
  const handleUploadClientReferenceFace = async (eventId, clientId, imageDataUrl) => {
    if (!eventId || !clientId || !imageDataUrl) return null;
    let finalUrl = imageDataUrl;

    if (storage && typeof imageDataUrl === 'string' && imageDataUrl.startsWith('data:')) {
      const resp = await fetch(imageDataUrl);
      const blob = await resp.blob();
      const refPath = `referencias_turma/${eventId}/${clientId}_${Date.now()}.jpg`;
      const storageRef = ref(storage, refPath);
      await new Promise((resolve, reject) => {
        const uploadTask = uploadBytesResumable(storageRef, blob, { contentType: 'image/jpeg' });
        uploadTask.on('state_changed', null, reject, resolve);
      });
      finalUrl = await getDownloadURL(storageRef);
    }

    await handleUpdateTurmaClientData(eventId, clientId, { foto_referencia_url: finalUrl });
    return finalUrl;
  };

  // Atualiza dados de turma de um aluno específico (foto_referencia_url, fotos_visiveis, etc.)
  const handleUpdateTurmaClientData = async (eventId, clientId, patch = {}) => {
    if (!eventId || !clientId) return;
    const hasVisiveisPatch = Object.prototype.hasOwnProperty.call(patch, 'fotos_visiveis');
    const cleanVisiveis = hasVisiveisPatch ? Array.from(new Set((patch.fotos_visiveis || []).filter(Boolean))) : null;

    setEventos((prev) =>
      prev.map((evt) => {
        if (evt.id !== eventId) return evt;
        const sc = { ...(evt.selecoes_clientes || {}) };
        sc[clientId] = {
          ...(sc[clientId] || {}),
          ...patch,
          ...(hasVisiveisPatch ? { fotos_visiveis: cleanVisiveis } : {})
        };
        const nextVisMap = hasVisiveisPatch
          ? { ...(evt._visiveisFromChunks || {}), [clientId]: cleanVisiveis }
          : evt._visiveisFromChunks;
        return {
          ...evt,
          selecoes_clientes: sc,
          ...(nextVisMap ? { _visiveisFromChunks: nextVisMap } : {})
        };
      })
    );
    if (magicEvent && magicEvent.id === eventId) {
      setMagicEvent((prev) => {
        if (!prev) return null;
        const sc = { ...(prev.selecoes_clientes || {}) };
        sc[clientId] = {
          ...(sc[clientId] || {}),
          ...patch,
          ...(hasVisiveisPatch ? { fotos_visiveis: cleanVisiveis } : {})
        };
        const nextVisMap = hasVisiveisPatch
          ? { ...(prev._visiveisFromChunks || {}), [clientId]: cleanVisiveis }
          : prev._visiveisFromChunks;
        return {
          ...prev,
          selecoes_clientes: sc,
          ...(nextVisMap ? { _visiveisFromChunks: nextVisMap } : {})
        };
      });
    }
    if (db) {
      if (hasVisiveisPatch) {
        await saveClientVisiveisChunk(db, eventId, clientId, cleanVisiveis);
      }
      const updatePayload = {};
      Object.entries(patch).forEach(([k, v]) => {
        if (k === 'fotos_visiveis') {
          // Limpa campo inline antigo do doc principal para nunca bater no limite de 1 MB
          updatePayload[`selecoes_clientes.${clientId}.fotos_visiveis`] = deleteField();
        } else {
          updatePayload[`selecoes_clientes.${clientId}.${k}`] = v;
        }
      });
      if (Object.keys(updatePayload).length > 0) {
        await updateDoc(doc(db, 'eventos', eventId), updatePayload);
      }
    }
  };

  // Atualiza a lista de fotos gerais da turma (visíveis para todos os alunos da turma)
  const handleUpdateTurmaGeneralPhotos = async (eventId, generalPhotoIds = []) => {
    if (!eventId) return;
    const uniqueIds = Array.from(new Set(generalPhotoIds));
    setEventos((prev) =>
      prev.map((evt) => (evt.id === eventId ? { ...evt, fotos_gerais_turma: uniqueIds } : evt))
    );
    if (magicEvent && magicEvent.id === eventId) {
      setMagicEvent((prev) => (prev ? { ...prev, fotos_gerais_turma: uniqueIds } : null));
    }
    if (db) {
      await updateDoc(doc(db, 'eventos', eventId), { fotos_gerais_turma: uniqueIds });
    }
  };

  // Salva em lote a distribuição de fotos por aluno (usado após reconhecimento facial em lote ou conferência manual)
  const handleSaveTurmaDistribution = async (eventId, clientPhotoIdsMap = {}, generalPhotoIds = null) => {
    if (!eventId) return;
    const updatePayload = {};
    const normalizedEntries = Object.entries(clientPhotoIdsMap).map(([cid, ids]) => [
      cid,
      Array.from(new Set((ids || []).filter(Boolean)))
    ]);

    normalizedEntries.forEach(([cid]) => {
      updatePayload[`selecoes_clientes.${cid}.fotos_visiveis`] = deleteField();
    });
    if (Array.isArray(generalPhotoIds)) {
      updatePayload.fotos_gerais_turma = Array.from(new Set(generalPhotoIds));
    }

    setEventos((prev) =>
      prev.map((evt) => {
        if (evt.id !== eventId) return evt;
        const sc = { ...(evt.selecoes_clientes || {}) };
        const nextVisMap = { ...(evt._visiveisFromChunks || {}) };
        normalizedEntries.forEach(([cid, uniqueIds]) => {
          sc[cid] = { ...(sc[cid] || {}), fotos_visiveis: uniqueIds };
          nextVisMap[cid] = uniqueIds;
        });
        return {
          ...evt,
          selecoes_clientes: sc,
          _visiveisFromChunks: nextVisMap,
          ...(Array.isArray(generalPhotoIds) ? { fotos_gerais_turma: Array.from(new Set(generalPhotoIds)) } : {})
        };
      })
    );

    if (db) {
      await Promise.all(
        normalizedEntries.map(([cid, uniqueIds]) =>
          saveClientVisiveisChunk(db, eventId, cid, uniqueIds)
        )
      );
      if (Object.keys(updatePayload).length > 0) {
        await updateDoc(doc(db, 'eventos', eventId), updatePayload);
      }
    }
  };

  // Acrescenta em lote (sem sobrescrever) vínculos de alunos, fotos_visiveis e fotos_gerais_turma durante upload por pasta
  // Se resetClientIds for passado (Modo Verificação/Espelho), limpa antes as fotos individuais antigas daqueles alunos (preservando ❤️ fotos_selecionadas e fotos_gerais_turma!)
  const handleAssignTurmaPhotosBatch = async (
    eventId,
    { clientPhotoIdsMap = {}, generalPhotoIds = [], linkClientIds = [], resetClientIds = [] } = {}
  ) => {
    if (!eventId) return;

    const cleanResetIds = Array.from(new Set((Array.isArray(resetClientIds) ? resetClientIds : []).filter(Boolean)));
    const cleanLinkIds = Array.from(
      new Set([
        ...(Array.isArray(linkClientIds) ? linkClientIds : []),
        ...cleanResetIds,
        ...Object.keys(clientPhotoIdsMap || {})
      ].filter(Boolean))
    );
    const cleanGeneralIds = Array.from(new Set((generalPhotoIds || []).filter(Boolean)));
    const cleanClientEntries = Object.entries(clientPhotoIdsMap || {})
      .map(([cid, ids]) => [cid, Array.from(new Set((ids || []).filter(Boolean)))])
      .filter(([cid, ids]) => Boolean(cid) && ids.length > 0);

    if (
      cleanResetIds.length === 0 &&
      cleanLinkIds.length === 0 &&
      cleanGeneralIds.length === 0 &&
      cleanClientEntries.length === 0
    ) {
      return;
    }

    const currentEvt = (eventos || []).find((e) => e.id === eventId);
    const preservedSelectedByResetId = {};
    cleanResetIds.forEach((cid) => {
      const selObj = currentEvt?.selecoes_clientes?.[cid] || {};
      preservedSelectedByResetId[cid] = Array.from(
        new Set((Array.isArray(selObj.fotos_selecionadas) ? selObj.fotos_selecionadas : []).filter(Boolean))
      );
    });

    const applyPatchToEvent = (evt) => {
      if (!evt || evt.id !== eventId) return evt;
      const nextPermitted = Array.from(
        new Set([...(evt.clientes_permitidos || []), ...cleanLinkIds])
      );
      const nextSelections = { ...(evt.selecoes_clientes || {}) };
      const nextVisFromChunks = { ...(evt._visiveisFromChunks || {}) };

      cleanResetIds.forEach((cid) => {
        const prevClient = nextSelections[cid] || {};
        const preserved = preservedSelectedByResetId[cid] || [];
        nextSelections[cid] = {
          ...prevClient,
          fotos_visiveis: preserved
        };
        nextVisFromChunks[cid] = preserved;
      });

      cleanClientEntries.forEach(([cid, ids]) => {
        const prevClient = nextSelections[cid] || {};
        const mergedVis = Array.from(new Set([...(prevClient.fotos_visiveis || []), ...ids]));
        nextSelections[cid] = {
          ...prevClient,
          fotos_visiveis: mergedVis
        };
        nextVisFromChunks[cid] = mergedVis;
      });
      const nextGeneral =
        cleanGeneralIds.length > 0
          ? Array.from(new Set([...(evt.fotos_gerais_turma || []), ...cleanGeneralIds]))
          : evt.fotos_gerais_turma;

      return {
        ...evt,
        clientes_permitidos: nextPermitted,
        selecoes_clientes: nextSelections,
        _visiveisFromChunks: nextVisFromChunks,
        ...(cleanGeneralIds.length > 0 ? { fotos_gerais_turma: nextGeneral } : {})
      };
    };

    setEventos((prev) => prev.map(applyPatchToEvent));
    if (magicEvent && magicEvent.id === eventId) {
      setMagicEvent((prev) => applyPatchToEvent(prev));
    }

    if (db) {
      // 1. Se Modo Verificação/Espelho: substitui visiveis_{cid} mantendo apenas fotos já escolhidas ❤️
      if (cleanResetIds.length > 0) {
        await Promise.all(
          cleanResetIds.map((cid) =>
            saveClientVisiveisChunk(db, eventId, cid, preservedSelectedByResetId[cid] || [])
          )
        );
      }
      // 2. Grava fotos_visiveis novas de cada aluno na subcoleção dedicada (nunca estoura limite de 1 MB do doc pai!)
      if (cleanClientEntries.length > 0) {
        await Promise.all(
          cleanClientEntries.map(([cid, ids]) =>
            appendClientVisiveisChunk(db, eventId, cid, ids)
          )
        );
      }
      const firestorePayload = {};
      if (cleanLinkIds.length > 0) {
        firestorePayload.clientes_permitidos = arrayUnion(...cleanLinkIds);
      }
      cleanResetIds.forEach((cid) => {
        firestorePayload[`selecoes_clientes.${cid}.fotos_visiveis`] = deleteField();
      });
      if (cleanGeneralIds.length > 0) {
        firestorePayload.fotos_gerais_turma = arrayUnion(...cleanGeneralIds);
      }
      if (Object.keys(firestorePayload).length > 0) {
        await updateDoc(doc(db, 'eventos', eventId), firestorePayload);
      }
    }
  };

  // Migra fotos_visiveis inline do doc principal da turma para a subcoleção fotos_lotes/visiveis_{cid} (desbloqueia limite de 1 MB!)
  const handleMigrateTurmaVisiveisToChunks = async (eventId) => {
    if (!db || !eventId) return { migratedClients: 0, totalPhotoRefs: 0 };
    const evt = eventos.find((e) => e.id === eventId);
    if (!evt) return { migratedClients: 0, totalPhotoRefs: 0 };

    const sel = evt.selecoes_clientes || {};
    const entries = Object.entries(sel).filter(
      ([, s]) => Array.isArray(s?.fotos_visiveis) && s.fotos_visiveis.length > 0
    );
    if (entries.length === 0) return { migratedClients: 0, totalPhotoRefs: 0 };

    let totalPhotoRefs = 0;
    const nextVisMap = { ...(evt._visiveisFromChunks || {}) };
    const deletePayload = {};

    for (const [cid, s] of entries) {
      const mergedIds = Array.from(
        new Set([...(nextVisMap[cid] || []), ...(s.fotos_visiveis || [])].filter(Boolean))
      );
      await saveClientVisiveisChunk(db, eventId, cid, mergedIds);
      nextVisMap[cid] = mergedIds;
      totalPhotoRefs += mergedIds.length;
      deletePayload[`selecoes_clientes.${cid}.fotos_visiveis`] = deleteField();
    }

    if (Object.keys(deletePayload).length > 0) {
      await updateDoc(doc(db, 'eventos', eventId), deletePayload);
    }

    setEventos((prev) =>
      prev.map((e) =>
        e.id === eventId
          ? {
              ...e,
              _visiveisFromChunks: nextVisMap,
              selecoes_clientes: mergeVisiveisIntoSelecoes(e.selecoes_clientes, nextVisMap)
            }
          : e
      )
    );

    return { migratedClients: entries.length, totalPhotoRefs };
  };

  // Importa/Agrega galerias individuais existentes para dentro da Galeria da Turma SEM apagar nem modificar as galerias originais (backup intacto)
  const handleImportGalleriesIntoTurma = async (targetEventId, sourceEventIds = [], targetCategory = '') => {
    const targetEvent = eventos.find((e) => e.id === targetEventId);
    if (!targetEvent || !Array.isArray(sourceEventIds) || sourceEventIds.length === 0) {
      return { importedGalleries: 0, importedPhotos: 0, importedClients: 0, preservedSelections: 0 };
    }

    // 1. Carrega todas as fotos atuais da galeria da turma (suportando fotos_em_lotes)
    let existingTargetPhotos = [];
    if (db && targetEvent.fotos_em_lotes) {
      existingTargetPhotos = await loadEventChunkedPhotos(db, targetEventId);
    } else {
      existingTargetPhotos = (targetEvent.fotos || []).map((p, idx) => normalizePhotoItem(p, idx));
    }

    const photoMapById = new Map();
    const photoMapByUrl = new Map();
    existingTargetPhotos.forEach((p) => {
      photoMapById.set(p.id, p);
      if (p.url_storage) photoMapByUrl.set(p.url_storage, p);
    });

    const mergedPhotos = [...existingTargetPhotos];
    const nextPermitted = new Set(targetEvent.clientes_permitidos || []);
    if (targetEvent.id_cliente) nextPermitted.add(targetEvent.id_cliente);

    const nextSelections = {};
    Object.entries(targetEvent.selecoes_clientes || {}).forEach(([cid, sel]) => {
      nextSelections[cid] = { ...sel };
    });

    const nextCategories = new Set(targetEvent.categorias_fotos || []);
    const cleanCat = String(targetCategory || '').trim();
    if (cleanCat) nextCategories.add(cleanCat);

    let importedGalleries = 0;
    let importedPhotos = 0;
    let importedClients = 0;
    let preservedSelections = 0;

    for (const srcId of sourceEventIds) {
      if (!srcId || srcId === targetEventId) continue;
      const srcEvt = eventos.find((e) => e.id === srcId);
      if (!srcEvt) continue;

      // Leitura SOMENTE (nunca altera nem apaga srcEvt!)
      let srcPhotos = [];
      if (db && srcEvt.fotos_em_lotes) {
        srcPhotos = await loadEventChunkedPhotos(db, srcId);
      } else {
        srcPhotos = (srcEvt.fotos || []).map((p, idx) => normalizePhotoItem(p, idx));
      }

      const importedPhotoIdsForSource = [];
      const idRemap = new Map(); // Mapeia oldId -> finalId caso haja colisão de ID ou deduplicação por URL

      srcPhotos.forEach((p, idx) => {
        const norm = normalizePhotoItem(p, idx);
        const existingById = photoMapById.get(norm.id);
        const existingByUrl = norm.url_storage ? photoMapByUrl.get(norm.url_storage) : null;

        // Só considera o mesmo ID como duplicata se for realmente a mesma foto (mesma URL)
        const samePhotoById = existingById && (!norm.url_storage || existingById.url_storage === norm.url_storage);
        const already = samePhotoById ? existingById : existingByUrl;

        if (already) {
          idRemap.set(norm.id, already.id);
          importedPhotoIdsForSource.push(already.id);
        } else {
          // Se o ID já existia com OUTRA URL (ex.: photo_0 em duas galerias diferentes), gera ID único e remapeia seleções
          const finalId = existingById ? `${srcId}_${norm.id}` : norm.id;
          idRemap.set(norm.id, finalId);

          const importedPhotoObj = {
            id: finalId,
            url_storage: norm.url_storage,
            url_thumb: norm.url_thumb || '',
            name: norm.name,
            size: norm.size || 150 * 1024,
            ...(norm.hash ? { hash: norm.hash } : {}),
            selecionada: false,
            destaque: !!norm.destaque,
            cena: cleanCat || norm.cena || ''
          };
          if (importedPhotoObj.cena) nextCategories.add(importedPhotoObj.cena);
          mergedPhotos.push(importedPhotoObj);
          photoMapById.set(importedPhotoObj.id, importedPhotoObj);
          if (importedPhotoObj.url_storage) photoMapByUrl.set(importedPhotoObj.url_storage, importedPhotoObj);
          importedPhotoIdsForSource.push(importedPhotoObj.id);
          importedPhotos += 1;
        }
      });

      const remapId = (pid) => idRemap.get(pid) || pid;

      // Identifica todos os clientes vinculados à galeria de origem
      const srcClientIds = new Set(srcEvt.clientes_permitidos || []);
      if (srcEvt.id_cliente) srcClientIds.add(srcEvt.id_cliente);
      if (srcEvt.selecoes_clientes) {
        Object.keys(srcEvt.selecoes_clientes).forEach((cid) => srcClientIds.add(cid));
      }

      srcClientIds.forEach((cid) => {
        if (!cid) return;
        const wasAlreadyInTurma = nextPermitted.has(cid);
        nextPermitted.add(cid);
        if (!wasAlreadyInTurma) importedClients += 1;

        const srcSel = (srcEvt.selecoes_clientes && srcEvt.selecoes_clientes[cid]) || {};
        const prevSel = nextSelections[cid] || {};

        const remappedSrcSelected = (srcSel.fotos_selecionadas || []).map(remapId);
        const remappedSrcLocked = (srcSel.fotos_travadas || []).map(remapId);
        const remappedSrcMaybe = (srcSel.fotos_talvez || []).map(remapId);
        const remappedSrcComments = {};
        Object.entries(srcSel.comentarios_fotos || {}).forEach(([pid, comment]) => {
          remappedSrcComments[remapId(pid)] = comment;
        });

        const mergedSelected = Array.from(
          new Set([...(prevSel.fotos_selecionadas || []), ...remappedSrcSelected])
        );
        const mergedLocked = Array.from(
          new Set([...(prevSel.fotos_travadas || []), ...remappedSrcLocked])
        );
        const mergedMaybe = Array.from(
          new Set([...(prevSel.fotos_talvez || []), ...remappedSrcMaybe])
        );
        const mergedComments = {
          ...remappedSrcComments,
          ...(prevSel.comentarios_fotos || {})
        };
        const mergedVisible = Array.from(
          new Set([...(prevSel.fotos_visiveis || []), ...importedPhotoIdsForSource, ...mergedSelected])
        );

        const effectiveLimit =
          prevSel.limite_fotos !== undefined && prevSel.limite_fotos !== null
            ? prevSel.limite_fotos
            : (srcSel.limite_fotos !== undefined && srcSel.limite_fotos !== null
                ? srcSel.limite_fotos
                : (srcEvt.limite_fotos !== undefined && srcEvt.limite_fotos !== null ? srcEvt.limite_fotos : undefined));

        const effectiveExtras =
          prevSel.permitir_extras !== undefined && prevSel.permitir_extras !== null
            ? prevSel.permitir_extras
            : (srcSel.permitir_extras !== undefined && srcSel.permitir_extras !== null
                ? srcSel.permitir_extras
                : (srcEvt.permitir_extras !== undefined ? srcEvt.permitir_extras : undefined));

        const isFinalized = prevSel.status === 'finalizada' || srcSel.status === 'finalizada';
        const hasPaid = Boolean(prevSel.pagamento_extras_confirmado || srcSel.pagamento_extras_confirmado);
        const hasDownloaded = Boolean(prevSel.download_realizado || srcSel.download_realizado);

        preservedSelections += (srcSel.fotos_selecionadas || []).length;

        nextSelections[cid] = {
          ...prevSel,
          fotos_selecionadas: mergedSelected,
          fotos_travadas: mergedLocked,
          ...(mergedMaybe.length > 0 ? { fotos_talvez: mergedMaybe } : {}),
          ...(Object.keys(mergedComments).length > 0 ? { comentarios_fotos: mergedComments } : {}),
          fotos_visiveis: mergedVisible,
          status: isFinalized ? 'finalizada' : (mergedSelected.length > 0 ? 'em_progresso' : (prevSel.status || srcSel.status || 'em_progresso')),
          ...(prevSel.data_finalizacao || srcSel.data_finalizacao ? { data_finalizacao: prevSel.data_finalizacao || srcSel.data_finalizacao } : {}),
          ...(effectiveLimit !== undefined ? { limite_fotos: effectiveLimit } : {}),
          ...(effectiveExtras !== undefined ? { permitir_extras: effectiveExtras } : {}),
          ...(hasPaid ? { pagamento_extras_confirmado: true } : {}),
          ...(prevSel.transacao_pix || srcSel.transacao_pix ? { transacao_pix: prevSel.transacao_pix || srcSel.transacao_pix } : {}),
          ...(hasDownloaded ? {
            download_realizado: true,
            download_vezes: Math.max(Number(prevSel.download_vezes || 0), Number(srcSel.download_vezes || 0), 1),
            download_fotos_count: Math.max(Number(prevSel.download_fotos_count || 0), Number(srcSel.download_fotos_count || 0)),
            ...(prevSel.ultimo_download_em || srcSel.ultimo_download_em ? { ultimo_download_em: prevSel.ultimo_download_em || srcSel.ultimo_download_em } : {})
          } : {})
        };
      });

      importedGalleries += 1;
    }

    const finalPermittedArr = Array.from(nextPermitted);
    const finalCategoriesArr = Array.from(nextCategories);

    if (db) {
      const totalChunks = await saveEventChunkedPhotos(db, targetEventId, mergedPhotos);
      await updateDoc(doc(db, 'eventos', targetEventId), {
        fotos: [],
        fotos_em_lotes: true,
        fotos_count: mergedPhotos.length,
        fotos_lotes_count: totalChunks,
        modo_turma: true,
        clientes_permitidos: finalPermittedArr,
        selecoes_clientes: nextSelections,
        categorias_fotos: finalCategoriesArr
      });
    }

    setEventos((prev) =>
      prev.map((evt) =>
        evt.id === targetEventId
          ? {
              ...evt,
              fotos: mergedPhotos,
              fotos_em_lotes: true,
              fotos_count: mergedPhotos.length,
              modo_turma: true,
              clientes_permitidos: finalPermittedArr,
              selecoes_clientes: nextSelections,
              categorias_fotos: finalCategoriesArr
            }
          : evt
      )
    );

    return { importedGalleries, importedPhotos, importedClients, preservedSelections };
  };

  // Reconciliação automática de pagamentos PIX aprovados direto na API do Mercado Pago
  const handleSyncMercadoPagoPayments = async () => {
    if (!db) return { synced: 0, checked: 0 };
    const { searchApprovedPixPayments } = await import('./lib/mercadopago');
    const mpToken = (contato?.mercado_pago_token || (typeof window !== 'undefined' ? localStorage.getItem('mercado_pago_token') : '') || '').trim();
    const res = await searchApprovedPixPayments({ accessToken: mpToken, limit: 100 });
    if (!res.success) {
      throw new Error(res.error || 'Não foi possível consultar o Mercado Pago.');
    }

    const approvedList = res.results || [];
    let synced = 0;

    for (const p of approvedList) {
      const extRef = String(p.externalReference || '');
      if (!extRef) continue;

      const matchedEvt = eventos.find((e) => e?.id && extRef.startsWith(`${e.id}_`));
      if (!matchedEvt) continue;

      const rest = extRef.slice(matchedEvt.id.length + 1);
      let matchedClientId = rest.replace(/_\d{10,14}$/, '');
      if (!matchedClientId || matchedClientId === 'cli') continue;

      // Verifica se este paymentId específico já foi contabilizado
      const existingSel = matchedEvt.selecoes_clientes?.[matchedClientId];
      if (existingSel?.transacao_pix?.paymentId && String(existingSel.transacao_pix.paymentId) === String(p.paymentId)) continue;
      if (existingSel?.pagamento_extras_confirmado && !existingSel?.pix_pendente) {
        const curSelLen = (existingSel?.fotos_selecionadas || []).length;
        const paidTot = Number(existingSel?.fotos_pagas_total || 0);
        if (paidTot >= curSelLen) continue;
      }

      const curSelLen = (existingSel?.fotos_selecionadas || []).length;
      const nextPaidTot = Math.max(Number(existingSel?.fotos_pagas_total || 0), curSelLen);

      const pixPayload = {
        paymentId: p.paymentId || null,
        amount: p.amount || null,
        dateApproved: p.dateApproved || new Date().toISOString(),
        metodo: 'pix',
        fotosPagasTotal: nextPaidTot
      };

      const updateFields = {
        [`selecoes_clientes.${matchedClientId}.pagamento_extras_confirmado`]: true,
        [`selecoes_clientes.${matchedClientId}.fotos_pagas_total`]: nextPaidTot,
        [`selecoes_clientes.${matchedClientId}.transacao_pix`]: pixPayload,
        [`selecoes_clientes.${matchedClientId}.pix_pendente`]: null
      };
      if (existingSel?.status !== 'finalizada') {
        updateFields[`selecoes_clientes.${matchedClientId}.status`] = 'finalizada';
        updateFields[`selecoes_clientes.${matchedClientId}.data_finalizacao`] = p.dateApproved || new Date().toISOString();
      }

      try {
        await updateDoc(doc(db, "eventos", matchedEvt.id), updateFields);
        synced += 1;
      } catch (err) {
        console.warn(`[SYNC PIX] Falha ao atualizar ${matchedEvt.id} / ${matchedClientId}:`, err);
      }
    }

    return { synced, checked: approvedList.length };
  };

  // Dispara 1 sincronização silenciosa de PIX ao abrir o Painel Admin
  const didAutoSyncPixRef = React.useRef(false);
  useEffect(() => {
    if (!isAdminAuthenticated || !db || eventos.length === 0 || didAutoSyncPixRef.current) return;
    didAutoSyncPixRef.current = true;
    handleSyncMercadoPagoPayments()
      .then(({ synced }) => {
        if (synced > 0) {
          console.log(`[SYNC PIX] ${synced} pagamento(s) PIX reconciliado(s) automaticamente do Mercado Pago!`);
        }
      })
      .catch((err) => console.warn('[SYNC PIX] Sincronização silenciosa ignorada:', err?.message || err));
  }, [isAdminAuthenticated, eventos.length]);

  // Se o cliente voltar/recarregar a galeria com um PIX pendente salvo, verifica automaticamente no Mercado Pago
  const checkedPendingPixKeyRef = React.useRef('');
  useEffect(() => {
    if (!magicEvent?.id || !magicClient?.id || !db) return;
    const sel = magicEvent.selecoes_clientes?.[magicClient.id];
    const pendingId = sel?.pix_pendente?.paymentId;
    if (!pendingId) return;
    const checkKey = `${magicEvent.id}_${magicClient.id}_${pendingId}`;
    if (checkedPendingPixKeyRef.current === checkKey) return;
    checkedPendingPixKeyRef.current = checkKey;

    (async () => {
      try {
        const { checkPixPaymentStatus } = await import('./lib/mercadopago');
        const mpToken = (contato?.mercado_pago_token || '').trim();
        const res = await checkPixPaymentStatus({ paymentId: pendingId, accessToken: mpToken });
        if (res.success && res.isApproved) {
          handlePaymentSuccess(magicEvent.id, magicClient.id, res);
          handleFinalizeEvent(magicEvent.id, magicClient.id);
        }
      } catch (err) {
        console.warn('[PIX RECOVERY] Falha ao checar PIX pendente:', err);
      }
    })();
  }, [magicEvent?.id, magicClient?.id, magicEvent?.selecoes_clientes]);

  // Helper para extrair o caminho interno do Firebase Storage a partir da URL
  const extractStoragePathFromUrl = (url) => {
    if (!url || typeof url !== 'string') return null;
    try {
      const match = url.match(/\/o\/([^?]+)/);
      if (match && match[1]) {
        return decodeURIComponent(match[1]);
      }
    } catch (e) {
      console.warn('[STORAGE] Erro ao extrair caminho da URL:', e);
    }
    return null;
  };

  const deletePhotoFileFromStorage = async (photo) => {
    if (!storage || !photo) return { status: 'skipped' };
    const paths = [];
    const mainPath = photo.storagePath || extractStoragePathFromUrl(photo.url_storage || photo.url);
    const thumbPath = photo.thumbStoragePath || extractStoragePathFromUrl(photo.url_thumb);
    if (mainPath) paths.push(mainPath);
    if (thumbPath && thumbPath !== mainPath) paths.push(thumbPath);

    if (paths.length === 0) return { status: 'skipped' };

    let anyDeleted = false;
    let anyError = null;

    await Promise.all(
      paths.map(async (path) => {
        try {
          await deleteObject(ref(storage, path));
          anyDeleted = true;
        } catch (err) {
          if (err?.code === 'storage/object-not-found') {
            anyDeleted = true;
          } else {
            console.error(`[STORAGE] Erro ao deletar arquivo ${path}:`, err);
            anyError = err;
          }
        }
      })
    );

    if (anyError && !anyDeleted) return { status: 'error', error: anyError };
    return { status: 'deleted' };
  };

  // Liberar Storage da galeria: apaga os arquivos de imagem do Firebase Storage mantendo todo o histórico e nomes das fotos no banco
  const handlePurgeEventStorage = async (eventId, onProgress = null) => {
    const targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent) return { deleted: 0, total: 0, errors: 0 };

    const photos = targetEvent.fotos || [];
    const photosWithStorage = photos.filter(p => p && (p.storagePath || p.url_storage || p.url));
    const total = photosWithStorage.length;

    let deleted = 0;
    let errors = 0;
    let processed = 0;

    // Deleta em lotes de 10 para ser rápido sem sobrecarregar
    const BATCH_SIZE = 10;
    for (let i = 0; i < photosWithStorage.length; i += BATCH_SIZE) {
      const batch = photosWithStorage.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(batch.map((photo) => deletePhotoFileFromStorage(photo)));
      results.forEach((res) => {
        if (res.status === 'deleted' || res.status === 'not_found') {
          deleted += 1;
        } else if (res.status === 'error') {
          errors += 1;
        }
        processed += 1;
      });
      if (onProgress) {
        onProgress({ processed, total, deleted, errors });
      }
    }

    // Mantém todos os metadados das fotos (id, name, cena, selecionada, destaque, hash), removendo apenas o link do Storage
    const updatedPhotos = photos.map((p) => {
      if (!p || typeof p === 'string') {
        return {
          id: p || `photo_${Date.now()}`,
          name: 'Foto arquivada',
          url_storage: '',
          storage_removido: true
        };
      }
      return {
        ...p,
        url_storage: '',
        ...(p.url !== undefined ? { url: '' } : {}),
        ...(p.url_thumb !== undefined ? { url_thumb: '' } : {}),
        storagePath: '',
        ...(p.thumbStoragePath !== undefined ? { thumbStoragePath: '' } : {}),
        storage_removido: true
      };
    });

    const cleanedAt = new Date().toISOString();

    if (db) {
      if (targetEvent.fotos_em_lotes) {
        await saveEventChunkedPhotos(db, eventId, updatedPhotos);
        await updateDoc(doc(db, "eventos", eventId), {
          storage_limpo: true,
          storage_limpo_em: cleanedAt
        });
        setEventos((prevEventos) =>
          prevEventos.map((evt) =>
            evt.id === eventId
              ? { ...evt, fotos: updatedPhotos, storage_limpo: true, storage_limpo_em: cleanedAt }
              : evt
          )
        );
      } else {
        await updateDoc(doc(db, "eventos", eventId), {
          fotos: updatedPhotos,
          storage_limpo: true,
          storage_limpo_em: cleanedAt
        });
      }
    } else {
      setEventos((prevEventos) =>
        prevEventos.map((evt) =>
          evt.id === eventId
            ? { ...evt, fotos: updatedPhotos, storage_limpo: true, storage_limpo_em: cleanedAt }
            : evt
        )
      );
    }

    // Remove também eventuais vetores faciais (LGPD) ao liberar o Storage
    if (db && (targetEvent.reconhecimento_facial_ativo || (targetEvent.rostos_indexados_count || 0) > 0)) {
      import('./lib/faceRecognition')
        .then((m) => m.clearEventFaceIndex(db, eventId))
        .catch((err) => console.warn('[FACE] Erro ao limpar índice facial na purga:', err));
    }

    logActivity({
      type: ACTIVITY_TYPES.GALLERY_UPDATED || 'gallery_updated',
      eventId: targetEvent.id,
      eventTitle: targetEvent.titulo,
      message: `Storage liberado na galeria ${targetEvent.titulo} (${deleted} imagens removidas; histórico e nomes mantidos)`
    });

    return { deleted, total, errors };
  };

  // Salvar lote de contagens de rostos indexados na AWS Rekognition durante o upload
  const handleSaveFaceDescriptorsBatch = async (eventId, newCountsMap = {}) => {
    if (!db || !eventId || !newCountsMap || Object.keys(newCountsMap).length === 0) return;
    try {
      const faceMod = await import('./lib/faceRecognition');
      const existing = await faceMod.loadIndexedFaceMeta(db, eventId);
      const merged = { ...existing, ...newCountsMap };
      await faceMod.saveIndexedFaceMeta(db, eventId, merged);
    } catch (err) {
      console.warn('[FACE AWS] Erro ao salvar resumo de indexação do upload:', err);
    }
  };

  // Indexar rostos de uma galeria já existente via AWS Rekognition (paralelo 4x, retomável, checkpoint a cada 24 fotos)
  const handleIndexEventFaces = async (eventId, { onProgress, shouldCancelRef, forceReindex = false } = {}) => {
    const targetEvent = eventos.find((e) => e.id === eventId);
    if (!targetEvent || !db) return { indexed: 0, total: 0, facesFound: 0, cancelled: false };

    const faceMod = await import('./lib/faceRecognition');
    if (onProgress) onProgress({ processed: 0, total: 0, facesFound: 0, statusText: 'Verificando conexão com AWS Rekognition...' });

    const status = await faceMod.checkRekognitionStatus();
    if (!status?.configured) {
      throw new Error(
        'AWS Rekognition ainda não configurado na Vercel. Adicione as variáveis AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY e AWS_REGION (ex.: us-east-1) nas configurações do projeto na Vercel e faça Redeploy.'
      );
    }

    if (forceReindex) {
      if (onProgress) onProgress({ processed: 0, total: 0, facesFound: 0, statusText: 'Limpando índice anterior na AWS...' });
      await faceMod.clearEventFaceIndex(db, eventId);
    }

    if (onProgress) onProgress({ processed: 0, total: 0, facesFound: 0, statusText: 'Preparando coleção na AWS Rekognition...' });
    await faceMod.ensureEventCollection(eventId);

    const existingMap = forceReindex ? {} : await faceMod.loadIndexedFaceMeta(db, eventId);
    const activePhotos = (targetEvent.fotos || []).filter((p) => p && p.url_storage && !p.storage_removido);
    const total = activePhotos.length;

    let processed = Object.keys(existingMap).filter((pid) => activePhotos.some((p) => p.id === pid)).length;
    let facesFound = Object.values(existingMap).reduce((acc, count) => acc + (Number(count) || 0), 0);
    const pendingPhotos = activePhotos.filter((p) => existingMap[p.id] === undefined);

    if (onProgress) {
      onProgress({
        processed,
        total,
        facesFound,
        statusText: pendingPhotos.length === 0 ? 'Todas as fotos já estão indexadas na AWS!' : `Indexando ${pendingPhotos.length} fotos via AWS Rekognition...`
      });
    }

    const updatedMap = { ...existingMap };
    let unsavedCount = 0;
    let cancelled = false;
    let nextIdx = 0;
    let fatalError = null;
    const CONCURRENCY = 4;

    const worker = async () => {
      while (nextIdx < pendingPhotos.length) {
        if (fatalError || (shouldCancelRef && shouldCancelRef.current)) {
          if (shouldCancelRef && shouldCancelRef.current) cancelled = true;
          break;
        }
        const photo = pendingPhotos[nextIdx++];
        try {
          const res = await faceMod.indexPhotoFaceAws(eventId, photo.id, photo.url_storage, { maxDim: 1600 });
          updatedMap[photo.id] = res.facesCount;
          facesFound += res.facesCount;
        } catch (err) {
          if (err?.code === 'AWS_NOT_CONFIGURED' || err?.status === 403 || err?.status === 401) {
            fatalError = err;
            break;
          }
          console.warn(`[FACE AWS] Falha ao indexar foto ${photo.name}:`, err);
          updatedMap[photo.id] = 0;
        }

        processed += 1;
        unsavedCount += 1;

        if (onProgress) {
          onProgress({
            processed,
            total,
            facesFound,
            statusText: `AWS Rekognition: ${processed} de ${total} fotos (${facesFound} rostos encontrados)...`
          });
        }

        if (unsavedCount >= 24) {
          unsavedCount = 0;
          await faceMod.saveIndexedFaceMeta(db, eventId, updatedMap);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, pendingPhotos.length)) }, () => worker()));

    if (Object.keys(updatedMap).length > 0) {
      await faceMod.saveIndexedFaceMeta(db, eventId, updatedMap);
    }

    if (fatalError) {
      throw fatalError;
    }

    return { indexed: processed, total, facesFound, cancelled };
  };

  // Limpar índice facial de uma galeria (LGPD)
  const handleClearEventFaces = async (eventId) => {
    if (!db || !eventId) return;
    const faceMod = await import('./lib/faceRecognition');
    await faceMod.clearEventFaceIndex(db, eventId);
  };

  // Migrar galeria grande para subcoleção de lotes (libera limite de 1 MB do Firestore)
  const handleMigrateEventToChunks = async (eventId) => {
    const targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent) return { totalPhotos: 0, totalChunks: 0 };
    if (!db) return { totalPhotos: (targetEvent.fotos || []).length, totalChunks: 1 };

    const photosToMigrate = targetEvent.fotos || [];
    const result = await migrateEventToChunks(db, eventId, photosToMigrate);
    setEventos((prev) =>
      prev.map((evt) =>
        evt.id === eventId
          ? {
              ...evt,
              fotos: photosToMigrate,
              fotos_em_lotes: true,
              fotos_count: result.totalPhotos,
              fotos_lotes_count: result.totalChunks
            }
          : evt
      )
    );
    return result;
  };

  // Excluir galeria/evento
  const handleDeleteEvento = (eventId) => {
    const targetEvent = eventos.find(e => e.id === eventId);
    if (db) {
      if (targetEvent?.fotos_em_lotes) {
        deleteEventChunkedPhotos(db, eventId).catch((err) =>
          console.error("[FIREBASE] Erro ao excluir lotes da galeria:", err)
        );
      }
      deleteDoc(doc(db, "eventos", eventId))
        .then(() => console.log("[FIREBASE] Evento deletado:", eventId))
        .catch(err => console.error("[FIREBASE] Erro ao deletar evento:", err));
    } else {
      setEventos((prevEventos) => prevEventos.filter((evt) => evt.id !== eventId));
    }
    console.log(`[EVENT] Evento ${eventId} excluído com sucesso.`);
  };

  // Adicionar foto ao portfólio
  const handleAddPortfolioPhoto = (photoData) => {
    const newPhoto = {
      id: photoData.id || `port_${Date.now()}`,
      name: photoData.name,
      url: photoData.url,
      category: photoData.category,
      size: photoData.size || 150 * 1024
    };

    if (db) {
      setDoc(doc(db, "portfolio", newPhoto.id), newPhoto)
        .then(() => console.log("[FIREBASE] Foto do portfólio salva:", newPhoto.id))
        .catch(err => console.error("[FIREBASE] Erro ao salvar foto no portfólio:", err));
    } else {
      setPortfolio((prev) => [...prev, newPhoto]);
    }
  };

  // Atualizar metadados da foto do portfólio (alt text e ponto focal)
  const handleUpdatePortfolioPhoto = (photoId, updates = {}) => {
    const cleanUpdates = {};
    if ('alt' in updates) cleanUpdates.alt = String(updates.alt || '').trim();
    if ('focal_point' in updates) cleanUpdates.focal_point = String(updates.focal_point || '50% 25%');
    if (Object.keys(cleanUpdates).length === 0) return;

    if (db) {
      updateDoc(doc(db, "portfolio", photoId), cleanUpdates)
        .catch((err) => console.error("[FIREBASE] Erro ao atualizar foto do portfólio:", err));
    } else {
      setPortfolio((prev) => prev.map((p) => (p.id === photoId ? { ...p, ...cleanUpdates } : p)));
    }
  };

  // Excluir foto do portfólio
  const handleDeletePortfolioPhoto = (photoId) => {
    console.log("[PORTFOLIO] Tentando excluir foto do banco de dados com ID:", photoId);
    if (db) {
      deleteDoc(doc(db, "portfolio", photoId))
        .then(() => {
          console.log("[FIREBASE] Foto do portfólio deletada do Firestore:", photoId);
        })
        .catch(err => {
          console.error("[FIREBASE] Erro ao deletar foto do portfólio no Firestore:", err);
          alert(`Erro ao excluir foto do Firestore: ${err.message}`);
        });
    } else {
      setPortfolio((prev) => prev.filter((p) => p.id !== photoId));
    }
  };

  // Alternar destaque da foto do portfólio na página principal (Toggle)
  const handleSetPortfolioCover = (photoId) => {
    console.log("[PORTFOLIO] Alternando destaque da foto:", photoId);
    const targetPhoto = portfolio.find(p => p.id === photoId);
    if (!targetPhoto) return;

    const newDestaque = !targetPhoto.destaque;

    if (db) {
      updateDoc(doc(db, "portfolio", photoId), { destaque: newDestaque })
        .then(() => console.log(`[FIREBASE] Foto do portfólio ${photoId} destaque = ${newDestaque}`))
        .catch(err => console.error("[FIREBASE] Erro ao alternar destaque no Firestore:", err));
    } else {
      setPortfolio((prev) => prev.map(p => p.id === photoId ? { ...p, destaque: newDestaque } : p));
    }
  };

  // Definir foto como banner principal do topo (Hero)
  const handleSetPortfolioBanner = (photoId) => {
    console.log("[PORTFOLIO] Definindo foto de banner principal:", photoId);
    if (db) {
      portfolio.forEach((photo) => {
        const isTarget = photo.id === photoId;
        if (photo.banner !== isTarget) {
          updateDoc(doc(db, "portfolio", photo.id), { banner: isTarget })
            .then(() => console.log(`[FIREBASE] Foto do portfólio ${photo.id} banner = ${isTarget}`))
            .catch(err => console.error("[FIREBASE] Erro ao atualizar banner no Firestore:", err));
        }
      });
    } else {
      setPortfolio((prev) => prev.map(p => ({ ...p, banner: p.id === photoId })));
    }
  };

  // Helper de compressão de imagens para Casamentos e Blog
  const compressImageToBlob = (file, maxDimension = 1200, quality = 0.75) => {
    return new Promise((resolve) => {
      if (!file.type.startsWith('image/')) {
        resolve(file);
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > maxDimension) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            }
          } else {
            if (height > maxDimension) {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          canvas.toBlob((blob) => {
            if (blob) {
              resolve(new File([blob], file.name, { type: 'image/jpeg' }));
            } else {
              resolve(file);
            }
          }, 'image/jpeg', quality);
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  };

  // Callback para adicionar Casamento Real (História)
  const handleAddRealWedding = async (weddingData, coverFile, photosFiles) => {
    console.log("[FIREBASE] Iniciando publicação de Casamento Real:", weddingData.titulo);
    
    let coverUrl = "";
    if (coverFile) {
      const compressedCover = await compressImageToBlob(coverFile, 1200, 0.7);
      const coverRef = ref(storage, `casamentos_reais/wed_${Date.now()}_capa_${coverFile.name}`);
      await uploadBytesResumable(coverRef, compressedCover);
      coverUrl = await getDownloadURL(coverRef);
    }

    const photosUrls = [];
    for (let i = 0; i < photosFiles.length; i++) {
      const file = photosFiles[i];
      const compressedPhoto = await compressImageToBlob(file, 1200, 0.7);
      const photoRef = ref(storage, `casamentos_reais/wed_${Date.now()}_photo_${i}_${file.name}`);
      await uploadBytesResumable(photoRef, compressedPhoto);
      const url = await getDownloadURL(photoRef);
      photosUrls.push(url);
    }

    const newWedding = {
      id: `wed_${Date.now()}`,
      titulo: weddingData.titulo,
      descricao: weddingData.descricao,
      local: weddingData.local,
      data: weddingData.data,
      fornecedores: weddingData.fornecedores,
      capa: coverUrl,
      fotos: photosUrls,
      createdAt: new Date().toISOString()
    };

    if (db) {
      await setDoc(doc(db, "real_weddings", newWedding.id), newWedding);
    } else {
      setRealWeddings((prev) => [...prev, newWedding]);
    }
    console.log("[FIREBASE] Casamento Real publicado com sucesso!");
  };

  // Callback para excluir Casamento Real
  const handleDeleteRealWedding = async (weddingId) => {
    console.log("[FIREBASE] Deletando Casamento Real:", weddingId);
    if (db) {
      await deleteDoc(doc(db, "real_weddings", weddingId));
    } else {
      setRealWeddings((prev) => prev.filter(w => w.id !== weddingId));
    }
  };

  // Callback para adicionar Post no Blog/Dicas
  const handleAddBlogPost = async (postData, coverFile) => {
    console.log("[FIREBASE] Iniciando publicação de Artigo de Blog:", postData.titulo);

    let coverUrl = "";
    if (coverFile) {
      const compressedCover = await compressImageToBlob(coverFile, 1200, 0.7);
      const coverRef = ref(storage, `blog_posts/post_${Date.now()}_capa_${coverFile.name}`);
      await uploadBytesResumable(coverRef, compressedCover);
      coverUrl = await getDownloadURL(coverRef);
    }

    const newPost = {
      id: `post_${Date.now()}`,
      titulo: postData.titulo,
      conteudo: postData.conteudo,
      categoria: postData.categoria,
      capa: coverUrl,
      createdAt: new Date().toISOString()
    };

    if (db) {
      await setDoc(doc(db, "blog_posts", newPost.id), newPost);
    } else {
      setBlogPosts((prev) => [...prev, newPost]);
    }
    console.log("[FIREBASE] Artigo de blog publicado com sucesso!");
  };

  // Callback para excluir Post no Blog
  const handleDeleteBlogPost = async (postId) => {
    console.log("[FIREBASE] Deletando Artigo de Blog:", postId);
    if (db) {
      await deleteDoc(doc(db, "blog_posts", postId));
    } else {
      setBlogPosts((prev) => prev.filter(p => p.id !== postId));
    }
  };

  // Adicionar Categoria de Fornecedores
  const handleAddCategoryFornecedor = async (nome, explicacao) => {
    const cleanId = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "");
    const newCat = {
      id: `${cleanId}_${Date.now()}`,
      nome: nome.trim(),
      explicacao: explicacao ? explicacao.trim() : ''
    };
    console.log("[FIREBASE] Adicionando nova categoria de fornecedores:", newCat.nome);
    const updatedCats = [...categoriasFornecedores, newCat];

    if (db) {
      await setDoc(doc(db, "eventos", "config_fornecedores"), {
        categorias: updatedCats,
        fornecedores: fornecedores
      }, { merge: true });
    } else {
      setCategoriasFornecedores(updatedCats);
    }
  };

  // Excluir Categoria de Fornecedores
  const handleDeleteCategoryFornecedor = async (categoryId) => {
    console.log("[FIREBASE] Excluindo categoria de fornecedores:", categoryId);
    const updatedCats = categoriasFornecedores.filter(c => c.id !== categoryId);

    if (db) {
      await setDoc(doc(db, "eventos", "config_fornecedores"), {
        categorias: updatedCats,
        fornecedores: fornecedores
      }, { merge: true });
    } else {
      setCategoriasFornecedores(updatedCats);
    }
  };

  // Salvar/Editar texto explicativo da Categoria
  const handleSaveCategoryExplanation = async (categoryId, explanationText) => {
    console.log("[FIREBASE] Salvando explicação da categoria:", categoryId);
    const updatedCats = categoriasFornecedores.map(c => {
      if (c.id === categoryId) {
        return { ...c, explicacao: explanationText };
      }
      return c;
    });

    if (db) {
      await setDoc(doc(db, "eventos", "config_fornecedores"), {
        categorias: updatedCats,
        fornecedores: fornecedores
      }, { merge: true });
    } else {
      setCategoriasFornecedores(updatedCats);
    }
  };

  // Cadastrar/Adicionar Fornecedor
  const handleAddVendor = async (vendorData) => {
    const newVendor = {
      id: `forn_${Date.now()}`,
      ...vendorData
    };
    console.log("[FIREBASE] Cadastrando novo fornecedor:", newVendor.nome);
    const updatedFornecedores = [...fornecedores, newVendor];

    if (db) {
      await setDoc(doc(db, "eventos", "config_fornecedores"), {
        categorias: categoriasFornecedores,
        fornecedores: updatedFornecedores
      }, { merge: true });
    } else {
      setFornecedores(updatedFornecedores);
    }
  };

  // Editar/Atualizar Fornecedor
  const handleUpdateVendor = async (vendorId, vendorData) => {
    console.log("[FIREBASE] Atualizando fornecedor:", vendorId);
    const updatedVendor = {
      id: vendorId,
      ...vendorData
    };
    const updatedFornecedores = fornecedores.map(f => f.id === vendorId ? updatedVendor : f);

    if (db) {
      await setDoc(doc(db, "eventos", "config_fornecedores"), {
        categorias: categoriasFornecedores,
        fornecedores: updatedFornecedores
      }, { merge: true });
    } else {
      setFornecedores(updatedFornecedores);
    }
  };

  // Excluir/Deletar Fornecedor
  const handleDeleteVendor = async (vendorId) => {
    console.log("[FIREBASE] Excluindo fornecedor:", vendorId);
    const updatedFornecedores = fornecedores.filter(f => f.id !== vendorId);

    if (db) {
      await setDoc(doc(db, "eventos", "config_fornecedores"), {
        categorias: categoriasFornecedores,
        fornecedores: updatedFornecedores
      }, { merge: true });
    } else {
      setFornecedores(updatedFornecedores);
    }
  };

  // Callback para salvar dados de Contato (separa automaticamente segredos de integrações do documento público!)
  const handleSaveContato = async (contatoData) => {
    const { publicData, secretData } = splitContactAndSecrets(contatoData || {});
    setContato(publicData);
    setPrivateIntegrations((prev) => ({ ...prev, ...secretData }));

    try {
      // Remove eventual token legado do localStorage (nunca manter segredos no browser)
      localStorage.removeItem('mercado_pago_token');
      localStorage.setItem('mercado_pago_ativo', JSON.stringify(publicData.mercado_pago_ativo !== false));
    } catch (e) {}

    if (db) {
      try {
        // Grava SOMENTE campos públicos em configuracoes/contato (remove tokens legados se existirem)
        await setDoc(doc(db, "configuracoes", "contato"), {
          ...publicData,
          mercado_pago_token: deleteField(),
          wa_oficial_token: deleteField(),
          wa_oficial_phone_id: deleteField()
        }, { merge: true });

        // Grava tokens/segredos exclusivamente na coleção privada (acesso somente Admin nas Firestore Rules)
        if (Object.keys(secretData).length > 0 && isAdminAuthenticated) {
          await setDoc(doc(db, "configuracoes_privadas", "integracoes"), secretData, { merge: true });
        }
      } catch (err) {
        console.error("[FIREBASE] Erro ao sincronizar contato com Firebase:", err);
        throw err;
      }
    }
  };

  // CRUD das seções editáveis do site: Sobre, Serviços, Depoimentos e Categorias do Portfólio
  const handleSaveSiteAbout = async (aboutData) => {
    setSiteAbout(aboutData);
    if (db) {
      await setDoc(doc(db, "configuracoes", "site_sobre"), {
        ...aboutData,
        updatedAt: new Date().toISOString()
      });
    }
  };

  const handleSaveSiteService = async (serviceData) => {
    const id = serviceData.id || `srv_${Date.now()}`;
    const payload = { ...serviceData, id, updatedAt: new Date().toISOString() };
    if (db) {
      await setDoc(doc(db, "site_servicos", id), payload);
    } else {
      setSiteServices((prev) => {
        const exists = prev.some((s) => s.id === id);
        return exists ? prev.map((s) => (s.id === id ? payload : s)) : [...prev, payload];
      });
    }
  };

  const handleDeleteSiteService = async (serviceId) => {
    if (db) {
      await deleteDoc(doc(db, "site_servicos", serviceId));
    } else {
      setSiteServices((prev) => prev.filter((s) => s.id !== serviceId));
    }
  };

  const handleSaveSiteTestimonial = async (testimonialData) => {
    const id = testimonialData.id || `dep_${Date.now()}`;
    const payload = { ...testimonialData, id, updatedAt: new Date().toISOString() };
    if (db) {
      await setDoc(doc(db, "site_depoimentos", id), payload);
    } else {
      setSiteTestimonials((prev) => {
        const exists = prev.some((d) => d.id === id);
        return exists ? prev.map((d) => (d.id === id ? payload : d)) : [...prev, payload];
      });
    }
  };

  const handleDeleteSiteTestimonial = async (testimonialId) => {
    if (db) {
      await deleteDoc(doc(db, "site_depoimentos", testimonialId));
    } else {
      setSiteTestimonials((prev) => prev.filter((d) => d.id !== testimonialId));
    }
  };

  const handleSavePortfolioCategories = async (cats) => {
    setPortfolioCategories(cats);
    if (db) {
      await setDoc(doc(db, "configuracoes", "categorias_portfolio"), { categorias: cats });
    }
  };

  // Callback para salvar o template de mensagem personalizada para clientes
  const handleSaveTemplateMensagem = async (novoTexto) => {
    console.log("[FIREBASE] Salvando template de mensagem:", novoTexto);
    if (db) {
      await setDoc(doc(db, "configuracoes", "template_mensagem"), { texto: novoTexto }, { merge: true });
    } else {
      setTemplateMensagem(novoTexto);
    }
  };

  // Callback para salvar o template de mensagem padrão do link de autocadastro
  const handleSaveTemplateAutocadastro = async (novoTexto) => {
    console.log("[FIREBASE] Salvando template de autocadastro:", novoTexto);
    if (db) {
      await setDoc(doc(db, "configuracoes", "template_mensagem"), { texto_autocadastro: novoTexto }, { merge: true });
    } else {
      setTemplateAutocadastro(novoTexto);
    }
  };

  // Callback para salvar a lista dinâmica de categorias de galeria
  const handleSaveCategoriasGaleria = async (novasCategorias) => {
    console.log("[FIREBASE] Salvando categorias de galeria:", novasCategorias);
    if (db) {
      await setDoc(doc(db, "configuracoes", "categorias_galeria"), { categorias: novasCategorias });
    } else {
      setCategoriasGaleria(novasCategorias);
    }
  };

  // Definir foto como capa/destaque da galeria do cliente
  const handleSetEventCover = (eventId, photoId) => {
    const targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent) return;

    const updatedPhotos = (targetEvent.fotos || []).map(p => ({
      ...p,
      destaque: p.id === photoId
    }));

    if (db) {
      if (targetEvent.fotos_em_lotes) {
        saveEventChunkedPhotos(db, eventId, updatedPhotos)
          .then(() => console.log("[FIREBASE] Capa atualizada nos lotes:", eventId))
          .catch(err => console.error("[FIREBASE] Erro ao definir capa nos lotes:", err));
        setEventos((prev) => prev.map(evt => evt.id === eventId ? { ...evt, fotos: updatedPhotos } : evt));
      } else {
        updateDoc(doc(db, "eventos", eventId), { fotos: updatedPhotos })
          .then(() => console.log("[FIREBASE] Foto de destaque definida para o evento:", eventId))
          .catch(err => console.error("[FIREBASE] Erro ao definir foto de destaque:", err));
      }
    } else {
      setEventos((prev) => prev.map(evt => evt.id === eventId ? { ...evt, fotos: updatedPhotos } : evt));
    }
  };

  // Excluir foto individual de uma galeria do cliente
  const handleDeleteEventPhoto = (eventId, photoId) => {
    const targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent) return;

    const photoToDelete = (targetEvent.fotos || []).find(p => p.id === photoId);
    if (photoToDelete) {
      deletePhotoFileFromStorage(photoToDelete);
    }

    const updatedPhotos = (targetEvent.fotos || []).filter(p => p.id !== photoId);

    if (db) {
      if (targetEvent.fotos_em_lotes) {
        saveEventChunkedPhotos(db, eventId, updatedPhotos)
          .then((chunksCount) => updateDoc(doc(db, "eventos", eventId), { fotos_count: updatedPhotos.length, fotos_lotes_count: chunksCount }))
          .then(() => console.log("[FIREBASE] Foto removida dos lotes:", eventId))
          .catch(err => console.error("[FIREBASE] Erro ao remover foto dos lotes:", err));
        setEventos((prev) => prev.map(evt => evt.id === eventId ? { ...evt, fotos: updatedPhotos, fotos_count: updatedPhotos.length } : evt));
      } else {
        updateDoc(doc(db, "eventos", eventId), { fotos: updatedPhotos })
          .then(() => console.log("[FIREBASE] Foto removida do evento:", eventId))
          .catch(err => console.error("[FIREBASE] Erro ao remover foto:", err));
      }
    } else {
      setEventos((prev) => prev.map(evt => evt.id === eventId ? { ...evt, fotos: updatedPhotos } : evt));
    }
  };

  // Atualizar a categoria de uma foto específica da galeria
  const handleUpdatePhotoCategory = (eventId, photoId, newCategory) => {
    const targetEvent = eventos.find(e => e.id === eventId);
    if (!targetEvent) return;

    const updatedPhotos = (targetEvent.fotos || []).map(p => {
      if (p.id === photoId) {
        return { ...p, cena: newCategory };
      }
      return p;
    });

    if (db) {
      if (targetEvent.fotos_em_lotes) {
        saveEventChunkedPhotos(db, eventId, updatedPhotos)
          .then(() => console.log("[FIREBASE] Categoria atualizada nos lotes:", eventId))
          .catch(err => console.error("[FIREBASE] Erro ao atualizar categoria nos lotes:", err));
        setEventos((prev) => prev.map(evt => evt.id === eventId ? { ...evt, fotos: updatedPhotos } : evt));
      } else {
        updateDoc(doc(db, "eventos", eventId), { fotos: updatedPhotos })
          .then(() => console.log("[FIREBASE] Categoria da foto atualizada no evento:", eventId))
          .catch(err => console.error("[FIREBASE] Erro ao atualizar categoria da foto:", err));
      }
    } else {
      setEventos((prev) => prev.map(evt => evt.id === eventId ? { ...evt, fotos: updatedPhotos } : evt));
    }
  };

  // Atualiza a categoria (cena) de várias fotos em lote preservando 100% os IDs e seleções dos pais
  const handleBulkUpdatePhotosCategory = async (eventId, photoIds = [], newCategory = '') => {
    const targetEvent = eventos.find((e) => e.id === eventId);
    if (!targetEvent || !Array.isArray(photoIds) || photoIds.length === 0) return;

    const idSet = new Set(photoIds);
    const cleanCat = String(newCategory || '').trim();
    const updatedPhotos = (targetEvent.fotos || []).map((p) => {
      if (idSet.has(p.id)) {
        return { ...p, cena: cleanCat };
      }
      return p;
    });

    const nextCategories = Array.from(
      new Set([
        ...(targetEvent.categorias_fotos || []),
        ...(cleanCat ? [cleanCat] : [])
      ])
    );

    if (db) {
      if (targetEvent.fotos_em_lotes) {
        await saveEventChunkedPhotos(db, eventId, updatedPhotos);
        await updateDoc(doc(db, 'eventos', eventId), { categorias_fotos: nextCategories });
      } else {
        await updateDoc(doc(db, 'eventos', eventId), {
          fotos: updatedPhotos,
          categorias_fotos: nextCategories
        });
      }
    }

    setEventos((prev) =>
      prev.map((evt) =>
        evt.id === eventId
          ? { ...evt, fotos: updatedPhotos, categorias_fotos: nextCategories }
          : evt
      )
    );
    if (magicEvent && magicEvent.id === eventId) {
      setMagicEvent((prev) =>
        prev ? { ...prev, fotos: updatedPhotos, categorias_fotos: nextCategories } : null
      );
    }
  };

  // Redirecionamento da ação "Fazer Upload" no Dashboard
  const triggerEventUpload = (eventId) => {
    ensureEventPhotosLoaded(eventId);
    setActiveEventId(eventId);
    setActiveTab('uploader');
  };

  // Redirecionamento da ação "Ver Galeria" no Dashboard (Simula clique no link)
  const triggerEventView = (token) => {
    setSelectedGalleryToken(token);
    setActiveTab('magic-client');
    window.history.pushState({}, '', `/?gallery=${token}`);
  };

  // Autenticação geral na área do cliente (quando não usam link mágico)
  const handleGeneralLogin = async (e) => {
    e.preventDefault();
    setLoginError('');

    try {
      // 1. Procurar o cliente pelo e-mail usando uma query no Firestore
      const clientQuery = query(
        collection(db, "clientes"), 
        where("email", "==", loginEmail.toLowerCase().trim())
      );
      const clientSnap = await getDocs(clientQuery);
      
      if (clientSnap.empty) {
        setLoginError(
          'Não encontramos este e-mail cadastrado. Use o mesmo e-mail informado ao fotógrafo ou fale conosco pelo WhatsApp para confirmar seu acesso.'
        );
        return;
      }
      
      const clientDoc = clientSnap.docs[0];
      const client = { id: clientDoc.id, ...clientDoc.data() };
      
      // 2. Verificar a senha (apenas quando o cadastro do cliente possui senha definida)
      const clientHasPassword = Boolean(String(client.senha || '').trim());
      if (clientHasPassword) {
        if (!String(loginPassword || '').trim()) {
          setLoginError('Esta galeria exige senha de acesso. Informe sua senha ou clique em "Esqueci minha senha".');
          return;
        }
        if (String(client.senha || '').trim() !== String(loginPassword || '').trim()) {
          setLoginError('Senha incorreta para este e-mail. Verifique e tente novamente ou use "Esqueci minha senha".');
          return;
        }
      }
      
      // 3. Procurar a galeria vinculada a este cliente usando uma query no Firestore
      const eventQuery = query(
        collection(db, "eventos"),
        where("id_cliente", "==", client.id)
      );
      let eventSnap = await getDocs(eventQuery);

      if (eventSnap.empty) {
        // Tenta buscar onde o cliente está na lista de clientes_permitidos (autocadastrado)
        const eventQueryPermitted = query(
          collection(db, "eventos"),
          where("clientes_permitidos", "array-contains", client.id)
        );
        eventSnap = await getDocs(eventQueryPermitted);
      }
      
      if (eventSnap.empty) {
        setLoginError('Nenhuma galeria ativa vinculada a este e-mail. Solicite o link ao fotógrafo.');
        return;
      }
      
      const eventDoc = eventSnap.docs[0];
      const matchedEvent = { id: eventDoc.id, ...eventDoc.data() };
      
      // 4. Autenticar e redirecionar
      setAuthenticatedGalleries((prev) => ({ ...prev, [matchedEvent.id]: true }));
      
      // Salva o ID do cliente logado no sessionStorage para persistência
      sessionStorage.setItem(`active_client_${matchedEvent.id}`, client.id);
      
      // Preencher os estados locais de visualização mágica
      setMagicEvent({
        ...matchedEvent,
        fotos: (matchedEvent.fotos || []).map((p, idx) => {
          if (typeof p === 'string') {
            return {
              id: p,
              url_storage: p,
              name: `Foto ${idx + 1}`,
              selecionada: false,
              destaque: false,
              cena: ''
            };
          }
          return {
            id: p.id || p.url_storage || `photo_${idx}`,
            url_storage: p.url_storage || p.url || '',
            name: p.name || `Foto ${idx + 1}`,
            selecionada: !!p.selecionada,
            destaque: !!p.destaque,
            cena: p.cena || ''
          };
        })
      });
      setMagicClient(client);
      
      setSelectedGalleryToken(matchedEvent.token);
      setActiveTab('magic-client');
      window.history.pushState({}, '', `/?gallery=${matchedEvent.token}`);
      setShowClientLogin(false);
      setLoginEmail('');
      setLoginPassword('');
      console.log(`[CLIENT LOGIN] Sucesso para o cliente ${client.nome}. Acessando galeria: ${matchedEvent.titulo}`);
    } catch (err) {
      console.error("[CLIENT LOGIN ERROR]", err);
      setLoginError('Erro ao realizar o acesso: ' + err.message);
    }
  };

  // Autocadastro a partir da modal geral "Área do Cliente"
  const handleGeneralRegister = async (e) => {
    e.preventDefault();
    setLoginError('');

    if (!registerNome.trim() || !registerEmail.trim() || !registerTelefone.trim() || !registerGalleryToken.trim()) {
      setLoginError('Por favor, preencha todos os campos obrigatórios.');
      return;
    }

    try {
      const cleanToken = registerGalleryToken.trim().toLowerCase();
      // 1. Procurar a galeria pelo token ou ID
      const eventQ = query(collection(db, "eventos"), where("token", "==", cleanToken));
      let eventSnap = await getDocs(eventQ);

      let eventDoc = null;
      if (!eventSnap.empty) {
        eventDoc = eventSnap.docs[0];
      } else {
        const idQ = query(collection(db, "eventos"), where("__name__", "==", registerGalleryToken.trim()));
        const idSnap = await getDocs(idQ);
        if (!idSnap.empty) {
          eventDoc = idSnap.docs[0];
        }
      }

      if (!eventDoc) {
        setLoginError('Galeria/Evento não encontrado. Verifique o código fornecido.');
        return;
      }

      const matchedEvent = { id: eventDoc.id, ...eventDoc.data() };

      if (matchedEvent.permitir_auto_cadastro === false) {
        setLoginError('Esta galeria não permite autocadastro de clientes. Solicite acesso ao fotógrafo.');
        return;
      }

      const trimmedEmail = registerEmail.trim().toLowerCase();

      // 2. Verificar se o cliente já existe pelo e-mail
      const clientQ = query(collection(db, "clientes"), where("email", "==", trimmedEmail));
      const clientSnap = await getDocs(clientQ);

      let targetClient = null;
      if (!clientSnap.empty) {
        const cDoc = clientSnap.docs[0];
        targetClient = { id: cDoc.id, ...cDoc.data() };
      } else {
        targetClient = handleAddCliente({
          nome: registerNome.trim(),
          email: trimmedEmail,
          telefone: registerTelefone.trim(),
          origem: 'autocadastro',
          createdAt: new Date().toISOString()
        });
        recordActivity({
          type: ACTIVITY_TYPES.CLIENT_REGISTER,
          actorType: 'client',
          clientId: targetClient?.id || null,
          clientName: targetClient?.nome || registerNome.trim(),
          clientEmail: trimmedEmail,
          eventId: matchedEvent.id,
          eventTitle: matchedEvent.titulo,
          message: `${targetClient?.nome || registerNome.trim()} realizou autocadastro na galeria ${matchedEvent.titulo}`,
          details: registerTelefone.trim() ? `Telefone: ${registerTelefone.trim()}` : ''
        });
      }

      // 3. Associar cliente ao evento via arrayUnion
      handleAssociateClientToEvent(matchedEvent.id, targetClient.id);

      // 4. Salvar sessão e entrar na galeria
      sessionStorage.setItem(`active_client_${matchedEvent.id}`, targetClient.id);
      setAuthenticatedGalleries((prev) => ({ ...prev, [matchedEvent.id]: true }));

      setMagicEvent({
        ...matchedEvent,
        fotos: (matchedEvent.fotos || []).map((p, idx) => {
          if (typeof p === 'string') {
            return {
              id: p,
              url_storage: p,
              name: `Foto ${idx + 1}`,
              selecionada: false,
              destaque: false,
              cena: ''
            };
          }
          return {
            id: p.id || p.url_storage || `photo_${idx}`,
            url_storage: p.url_storage || p.url || '',
            name: p.name || `Foto ${idx + 1}`,
            selecionada: !!p.selecionada,
            destaque: !!p.destaque,
            cena: p.cena || ''
          };
        })
      });
      setMagicClient(targetClient);

      setSelectedGalleryToken(matchedEvent.token);
      setActiveTab('magic-client');
      window.history.pushState({}, '', `/?gallery=${matchedEvent.token}`);
      setShowClientLogin(false);
      setRegisterNome('');
      setRegisterEmail('');
      setRegisterTelefone('');
      setRegisterGalleryToken('');
      console.log(`[CLIENT AUTOCADASTRO] Sucesso para o cliente ${targetClient.nome}. Acessando galeria: ${matchedEvent.titulo}`);
    } catch (err) {
      console.error("[GENERAL REGISTER ERROR]", err);
      setLoginError('Erro ao realizar autocadastro: ' + err.message);
    }
  };

  // Reseta a rota de volta para o ambiente de testes
  const handleBackToWorkspace = () => {
    setSelectedGalleryToken(null);
    setSelectedGalleryClientParam(null);
    setActiveTab('admin');
    window.history.pushState({}, '', '/');
  };

  // Recuperação de senha/acesso na Área do Cliente via /api/client-recovery
  const handleClientPasswordRecovery = async (e) => {
    e.preventDefault();
    setRecoveryFeedback(null);
    const cleanEmail = String(recoveryEmail || '').trim().toLowerCase();
    if (!cleanEmail) {
      setRecoveryFeedback({ ok: false, message: 'Informe o e-mail cadastrado pelo fotógrafo.' });
      return;
    }
    setRecoveryLoading(true);
    try {
      const resp = await fetch('/api/client-recovery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        setRecoveryFeedback({
          ok: false,
          message:
            data.error ||
            'Não foi possível enviar a recuperação agora. Fale com o fotógrafo pelo WhatsApp.'
        });
      } else {
        setRecoveryFeedback({
          ok: true,
          message:
            data.message ||
            'Enviamos seus dados de acesso para o e-mail informado. Verifique também a caixa de spam.'
        });
      }
    } catch {
      setRecoveryFeedback({
        ok: false,
        message: 'Erro de conexão ao solicitar recuperação. Tente novamente ou chame no WhatsApp.'
      });
    } finally {
      setRecoveryLoading(false);
    }
  };

  // Autenticação do Administrador via Firebase Auth + Allowlist estrita
  useEffect(() => {
    if (!auth) {
      setIsAdminAuthChecked(true);
      return;
    }
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user && !isAllowedAdminEmail(user.email)) {
        console.warn('[AUTH] Conta sem permissão de administrador bloqueada:', user.email);
        setAdminLoginError('Esta conta não tem permissão de acesso ao painel administrativo.');
        try {
          await signOut(auth);
        } catch {}
        setIsAdminAuthenticated(false);
        setIsAdminAuthChecked(true);
        return;
      }
      setIsAdminAuthenticated(!!user);
      setIsAdminAuthChecked(true);
    });
    return () => unsubscribe();
  }, []);

  const handleAdminLoginSubmit = async (e) => {
    e.preventDefault();
    setAdminLoginError('');
    if (!auth) {
      setAdminLoginError('Firebase Auth não configurado.');
      return;
    }
    const emailTrim = adminEmail.trim().toLowerCase();
    if (!isAllowedAdminEmail(emailTrim)) {
      setAdminLoginError('Acesso restrito exclusivamente à conta administradora autorizada.');
      return;
    }
    try {
      await signInWithEmailAndPassword(auth, emailTrim, adminPassword.trim());
      setAdminEmail('');
      setAdminPassword('');
    } catch (err) {
      console.error('[AUTH] Erro ao fazer login:', err.code);
      if (err.code === 'auth/invalid-credential' || err.code === 'auth/user-not-found' || err.code === 'auth/wrong-password') {
        setAdminLoginError('E-mail ou senha incorretos.');
      } else if (err.code === 'auth/too-many-requests') {
        setAdminLoginError('Muitas tentativas. Aguarde alguns minutos.');
      } else {
        setAdminLoginError('Erro ao autenticar. Tente novamente.');
      }
    }
  };

  const handleAdminLogout = async () => {
    if (auth) await signOut(auth);
    try {
      localStorage.removeItem('wilkson_admin_clientes_v1');
      localStorage.removeItem('wilkson_admin_eventos_v1');
    } catch (e) {}
    loadedChunkEventsRef.current.clear();
    setActiveTab('client');
  };

  const activeEvent = eventos.find((e) => e.id === activeEventId);

  // Histórias ordenadas da mais recente para a mais antiga
  const sortedRealWeddings = useMemo(() => {
    return [...realWeddings].sort((a, b) => parseSortableDate(b) - parseSortableDate(a));
  }, [realWeddings]);

  // Artigos ordenados do mais recente para o mais antigo
  const sortedBlogPosts = useMemo(() => {
    return [...blogPosts].sort((a, b) => parseSortableDate(b) - parseSortableDate(a));
  }, [blogPosts]);

  // Visibilidade condicional no menu público: seções sem registro ativo ficam ocultas
  const showAboutNav = useMemo(() => hasActiveAboutContent(siteAbout), [siteAbout]);
  const activeSiteServices = useMemo(() => getActiveOrderedItems(siteServices), [siteServices]);
  const showServicesNav = activeSiteServices.length > 0;
  const activeFornecedores = useMemo(
    () => (Array.isArray(fornecedores) ? fornecedores.filter((f) => f && f.ativo !== false) : []),
    [fornecedores]
  );
  const showVendorsNav = activeFornecedores.length > 0;

  // Categorias públicas do portfólio: categoria sem foto ativa não aparece no filtro público
  const publicPortfolioCategories = useMemo(() => {
    const baseCats = (portfolioCategories && portfolioCategories.length > 0
      ? portfolioCategories
      : DEFAULT_PORTFOLIO_CATEGORIES
    )
      .filter((c) => c && c.active !== false)
      .sort((a, b) => (Number(a.order) || 999) - (Number(b.order) || 999));

    const catsWithPhotos = baseCats.filter((cat) =>
      portfolio.some((p) => p && p.category === cat.id && p.ativo !== false)
    );
    return [{ id: 'todos', label: 'Todos' }, ...catsWithPhotos];
  }, [portfolioCategories, portfolio]);

  // Filtrar fotos do portfólio pela categoria
  const filteredPortfolio = portfolioCategory === 'todos'
    ? (showAllPortfolio ? portfolio : (portfolio.filter(p => p.destaque === true).length > 0 ? portfolio.filter(p => p.destaque === true) : portfolio.slice(0, 6)))
    : portfolio.filter((p) => p.category === portfolioCategory);

  const coverPortfolioPhoto = portfolio.find((p) => p.banner === true) || portfolio.find((p) => p.destaque === true) || portfolio[0];
  const coverPortfolioUrl = coverPortfolioPhoto
    ? coverPortfolioPhoto.url
    : '';

  // Preload imediato da imagem do Hero quando disponível (acelera LCP)
  useEffect(() => {
    if (!coverPortfolioUrl || !/^https?:\/\//i.test(coverPortfolioUrl)) return;
    let link = document.head.querySelector('link[data-wilkson-hero-preload="true"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'image';
      link.setAttribute('fetchpriority', 'high');
      link.setAttribute('data-wilkson-hero-preload', 'true');
      document.head.appendChild(link);
    }
    link.href = coverPortfolioUrl;
  }, [coverPortfolioUrl]);

  // Aplica SEO dinâmico, canonical, OG/Twitter e LocalBusiness JSON-LD por rota
  useEffect(() => {
    if (activeTab === 'admin' || activeTab === 'uploader') {
      applySeoMetadata({
        title: 'Painel Administrativo | Wilkson Fotografias',
        description: 'Área administrativa restrita.',
        path: '/admin',
        noindex: true,
        contato
      });
      return;
    }
    if (activeTab === 'magic-client' || activeTab === 'album-proof' || activeTab === 'contract-sign') {
      applySeoMetadata({
        title: 'Área do Cliente | Wilkson Fotografias',
        description: 'Galeria privada de seleção de fotos — Wilkson Fotografias.',
        path: '/',
        noindex: true,
        contato
      });
      return;
    }
    if (activeTab === 'not-found') {
      applySeoMetadata({
        title: 'Página não encontrada (404) | Wilkson Fotografias',
        description: 'A página solicitada não foi encontrada.',
        path: window.location.pathname || '/404',
        noindex: true,
        contato
      });
      return;
    }
    if (activeTab === 'sobre') {
      applySeoMetadata({
        title: `${siteAbout?.titulo || 'Sobre'} | Wilkson Fotografias — Imperatriz/MA`,
        description: siteAbout?.texto ? String(siteAbout.texto).slice(0, 155) : undefined,
        path: '/sobre',
        ogImage: siteAbout?.foto || contato?.seo_og_image || coverPortfolioUrl || '',
        contato
      });
      return;
    }
    if (activeTab === 'servicos') {
      applySeoMetadata({
        title: 'Serviços de Fotografia em Imperatriz/MA | Wilkson Fotografias',
        description: 'Conheça os serviços de fotografia de casamentos, debutantes, formaturas e eventos em Imperatriz/MA.',
        path: '/servicos',
        ogImage: contato?.seo_og_image || coverPortfolioUrl || '',
        contato
      });
      return;
    }
    if (activeTab === 'real-weddings') {
      const wed = selectedWeddingId ? realWeddings.find((w) => w.id === selectedWeddingId) : null;
      if (wed) {
        const cleanDesc = getCleanDescription(wed.descricao, wed.titulo);
        applySeoMetadata({
          title: `${wed.titulo} | Histórias — Wilkson Fotografias`,
          description: cleanDesc ? cleanDesc.slice(0, 155) : `História fotográfica: ${wed.titulo} por Wilkson Fotografias em Imperatriz/MA.`,
          path: `/historias/${getContentSlug(wed)}`,
          ogImage: wed.capa || contato?.seo_og_image || '',
          ogType: 'article',
          contato
        });
      } else {
        applySeoMetadata({
          title: 'Histórias de Casamentos e Ensaios em Imperatriz/MA | Wilkson Fotografias',
          description: 'Histórias reais de casamentos, debutantes, formaturas e ensaios fotografados por Wilkson Fotografias em Imperatriz/MA.',
          path: '/historias',
          ogImage: contato?.seo_og_image || coverPortfolioUrl || '',
          contato
        });
      }
      return;
    }
    if (activeTab === 'blog') {
      const post = selectedBlogPostId ? blogPosts.find((p) => p.id === selectedBlogPostId) : null;
      if (post) {
        applySeoMetadata({
          title: `${post.titulo} | Dicas — Wilkson Fotografias`,
          description: post.conteudo ? String(post.conteudo).slice(0, 155) : undefined,
          path: `/dicas/${getContentSlug(post)}`,
          ogImage: post.capa || contato?.seo_og_image || '',
          ogType: 'article',
          contato
        });
      } else {
        applySeoMetadata({
          title: 'Dicas de Fotografia e Eventos em Imperatriz/MA | Wilkson Fotografias',
          description: 'Artigos e dicas para planejar seu casamento, festa de 15 anos, formatura ou ensaio em Imperatriz/MA.',
          path: '/dicas',
          ogImage: contato?.seo_og_image || coverPortfolioUrl || '',
          contato
        });
      }
      return;
    }
    if (activeTab === 'fornecedores') {
      applySeoMetadata({
        title: 'Guia de Fornecedores em Imperatriz/MA | Wilkson Fotografias',
        description: 'Fornecedores parceiros recomendados para eventos e casamentos em Imperatriz/MA.',
        path: '/fornecedores',
        ogImage: contato?.seo_og_image || coverPortfolioUrl || '',
        contato
      });
      return;
    }
    applySeoMetadata({
      path: '/',
      ogImage: contato?.seo_og_image || coverPortfolioUrl || '',
      contato
    });
  }, [activeTab, selectedWeddingId, selectedBlogPostId, realWeddings, blogPosts, siteAbout, contato, coverPortfolioUrl]);

  // Injeta tags de medição (GA4, GTM, Meta Pixel, Search Console) SOMENTE se preenchidas no painel
  useEffect(() => {
    if (activeTab === 'admin' || activeTab === 'uploader') return;
    applyTrackingTags(contato);
  }, [contato, activeTab]);

  // Carregamento inicial do portfólio destacado não bloqueia mais outras rotas (Admin, Histórias, Dicas, etc.)
  // Cada rota possui seu próprio carregamento leve ou skeleton/cache local.

  // Renderização específica para Assinatura Digital de Contrato (?contrato=slug)
  if (activeTab === 'contract-sign' && selectedContractSlug) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-stone-100 flex flex-col items-center justify-center text-stone-700">
            <div className="w-10 h-10 rounded-full border-2 border-stone-300 border-t-stone-800 animate-spin mb-3" />
            <p className="text-xs font-semibold uppercase tracking-widest">Carregando Contrato...</p>
          </div>
        }
      >
        <ContractSignViewer slug={selectedContractSlug} />
      </Suspense>
    );
  }

  // Renderização específica para Prova 3D de Álbum (?album=slug)
  if (activeTab === 'album-proof' && selectedAlbumSlug) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#efeae0] flex flex-col items-center justify-center text-stone-800">
            <div className="w-10 h-10 rounded-full border-2 border-stone-300 border-t-amber-600 animate-spin mb-3" />
            <p className="text-xs font-semibold uppercase tracking-widest">Carregando Álbum 3D...</p>
          </div>
        }
      >
        <AlbumProof3DViewer
          slug={selectedAlbumSlug}
          studioWhatsApp={contato?.whatsapp || contato?.telefone || ''}
        />
      </Suspense>
    );
  }

  // Renderização específica para link mágico (?gallery=token)
  if (activeTab === 'magic-client' && selectedGalleryToken) {
    if (!magicEvent) {
      return (
        <div className="min-h-screen bg-[#FAF9F6] flex flex-col items-center justify-center font-sans text-stone-900 animate-fade-in">
          <div className="text-center space-y-4">
            <div className="w-12 h-12 bg-stone-900 text-white rounded flex items-center justify-center font-serif text-lg tracking-widest shadow-sm mx-auto animate-spin" style={{ animationDuration: '3s' }}>
              W
            </div>
            <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-stone-400">Wilkson Fotografias</p>
            <p className="text-[9px] text-stone-400">Carregando galeria...</p>
          </div>
        </div>
      );
    }

    const matchedEvent = magicEvent;
    const currentClient = magicClient;

    // Se o cliente ainda não se identificou para esta galeria, exibimos a tela de identificação/auto-cadastro
    if (!currentClient) {
      return (
        <ClientAccessPortal
          event={matchedEvent}
          onCheckEmail={handleCheckClientEmail}
          onAccessSuccess={(client) => {
            sessionStorage.setItem(`active_client_${matchedEvent.id}`, client.id);
            setMagicClient(client);
            setAuthenticatedGalleries((prev) => ({ ...prev, [matchedEvent.id]: true }));
          }}
          onBack={handleBackToWorkspace}
          onAddCliente={handleAddCliente}
          onAssociateClientToEvent={handleAssociateClientToEvent}
          onLogRegister={(newCli) => {
            recordActivity({
              type: ACTIVITY_TYPES.CLIENT_REGISTER,
              actorType: 'client',
              clientId: newCli?.id || null,
              clientName: newCli?.nome || 'Cliente',
              clientEmail: newCli?.email || null,
              eventId: matchedEvent.id,
              eventTitle: matchedEvent.titulo,
              message: `${newCli?.nome || 'Cliente'} realizou autocadastro na galeria ${matchedEvent.titulo}`,
              details: newCli?.telefone ? `Telefone: ${newCli.telefone}` : ''
            });
          }}
        />
      );
    }

    // Portão de segurança extra: se for acesso restrito e por algum motivo não estiver autenticado na sessão
    if (matchedEvent.acesso_restrito && !authenticatedGalleries[matchedEvent.id]) {
      return (
        <ClientAccessPortal
          event={matchedEvent}
          initialClient={currentClient}
          onCheckEmail={handleCheckClientEmail}
          onAccessSuccess={(client) => {
            setMagicClient(client);
            sessionStorage.setItem(`active_client_${matchedEvent.id}`, client.id);
            setAuthenticatedGalleries((prev) => ({ ...prev, [matchedEvent.id]: true }));
          }}
          onBack={handleBackToWorkspace}
          onAddCliente={handleAddCliente}
          onAssociateClientToEvent={handleAssociateClientToEvent}
          onLogRegister={(newCli) => {
            recordActivity({
              type: ACTIVITY_TYPES.CLIENT_REGISTER,
              actorType: 'client',
              clientId: newCli?.id || null,
              clientName: newCli?.nome || 'Cliente',
              clientEmail: newCli?.email || null,
              eventId: matchedEvent.id,
              eventTitle: matchedEvent.titulo,
              message: `${newCli?.nome || 'Cliente'} realizou autocadastro na galeria ${matchedEvent.titulo}`,
              details: newCli?.telefone ? `Telefone: ${newCli.telefone}` : ''
            });
          }}
        />
      );
    }

    // Buscar a seleção deste cliente para este evento
    const selectionId = `${matchedEvent.id}_${currentClient.id}`;
    const activeSelection = selecoes.find(s => s.id === selectionId);
    const directClientSel = matchedEvent.selecoes_clientes ? matchedEvent.selecoes_clientes[currentClient.id] : null;
    const selectedPhotoIds = activeSelection ? (activeSelection.fotos_selecionadas || []) : (directClientSel?.fotos_selecionadas || []);
    const lockedPhotoIds = activeSelection ? (activeSelection.fotos_travadas || []) : (directClientSel?.fotos_travadas || []);
    const albumPhotoIds = directClientSel?.fotos_album || activeSelection?.fotos_album || [];
    const statusAlbum = directClientSel?.status_album || activeSelection?.status_album || 'nao_iniciado';
    const pagamentoExtrasAlbumConfirmado = Boolean(
      directClientSel?.pagamento_extras_album_confirmado || activeSelection?.pagamento_extras_album_confirmado
    );
    const clientAlbumLimit =
      directClientSel?.limite_fotos_album !== undefined && directClientSel?.limite_fotos_album !== null
        ? directClientSel.limite_fotos_album
        : (activeSelection?.limite_fotos_album !== undefined && activeSelection?.limite_fotos_album !== null
          ? activeSelection.limite_fotos_album
          : null);
    const effectiveAlbumLimit = clientAlbumLimit !== null
      ? clientAlbumLimit
      : (matchedEvent.limite_fotos_album !== undefined && matchedEvent.limite_fotos_album !== null ? matchedEvent.limite_fotos_album : null);
    const effectiveAlbumEnabled = clientAlbumLimit !== null
      ? clientAlbumLimit > 0
      : Boolean(matchedEvent.album_habilitado);
    const maybePhotoIds = (directClientSel?.fotos_talvez || activeSelection?.fotos_talvez || []);
    const photoCommentsMap = (directClientSel?.comentarios_fotos || activeSelection?.comentarios_fotos || {});

    // Mesclar a propriedade selecionada para cada foto a partir das escolhas deste cliente específico
    const isPrivateTurmaMode = Boolean(matchedEvent.modo_turma);
    const clientVisibleIds = directClientSel?.fotos_visiveis || activeSelection?.fotos_visiveis || [];
    const generalTurmaIds = matchedEvent.fotos_gerais_turma || [];
    const clientVisibleSet = new Set(clientVisibleIds);
    const generalTurmaSet = new Set(generalTurmaIds);
    const allowedTurmaSet = isPrivateTurmaMode
      ? new Set([...clientVisibleIds, ...generalTurmaIds, ...selectedPhotoIds])
      : null;

    const photosWithClientSelection = (matchedEvent.fotos || [])
      .map((p, idx) => {
        let photoObj = typeof p === 'string' ? {
          id: p,
          url_storage: p,
          url_thumb: '',
          name: `Foto ${idx + 1}`,
          destaque: false,
          cena: ''
        } : {
          id: p.id || p.url_storage || `photo_${idx}`,
          url_storage: p.url_storage || p.url || '',
          url_thumb: p.url_thumb || '',
          name: p.name || `Foto ${idx + 1}`,
          destaque: !!p.destaque,
          cena: p.cena || ''
        };
        const isSelected = selectedPhotoIds.includes(photoObj.id);
        return {
          ...photoObj,
          selecionada: isSelected,
          travada: isSelected && lockedPhotoIds.includes(photoObj.id),
          noAlbum: isSelected && albumPhotoIds.includes(photoObj.id),
          talvez: maybePhotoIds.includes(photoObj.id),
          comentario: photoCommentsMap[photoObj.id] || '',
          isTurmaIndividual: isPrivateTurmaMode ? clientVisibleSet.has(photoObj.id) : false,
          isTurmaGeral: isPrivateTurmaMode ? generalTurmaSet.has(photoObj.id) : false
        };
      })
      .filter((photoObj) => !allowedTurmaSet || allowedTurmaSet.has(photoObj.id));

    const visibleCategoriasFotos = isPrivateTurmaMode && Array.isArray(matchedEvent.categorias_fotos)
      ? matchedEvent.categorias_fotos.filter((cat) =>
          photosWithClientSelection.some((p) => p.cena === cat)
        )
      : matchedEvent.categorias_fotos;

    const isFinalized = activeSelection && activeSelection.status === 'finalizada';
    const effectiveLimit = (activeSelection && activeSelection.limite_fotos !== undefined && activeSelection.limite_fotos !== null)
      ? activeSelection.limite_fotos
      : matchedEvent.limite_fotos;

    const effectivePermitirExtras = (activeSelection && activeSelection.permitir_extras !== undefined && activeSelection.permitir_extras !== null)
      ? activeSelection.permitir_extras
      : matchedEvent.permitir_extras;

    console.log("[DEBUG CLIENT LIMIT]", {
      selectionId,
      activeSelectionExists: !!activeSelection,
      activeSelectionLimit: activeSelection?.limite_fotos,
      eventLimit: matchedEvent.limite_fotos,
      effectiveLimit,
      effectivePermitirExtras
    });

    return (
      <div 
        onContextMenu={(e) => e.preventDefault()}
        className="h-screen overflow-hidden flex flex-col bg-[#FAF9F6] select-none"
        style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
      >
        <div className="flex bg-stone-100 border-b border-stone-200 px-6 py-2 flex items-center justify-between text-xs text-stone-500 font-sans flex-shrink-0">
          <span>Identificado como: <strong className="text-stone-850">{currentClient.nome}</strong> ({currentClient.email})</span>
          <button 
            onClick={() => {
              try {
                sessionStorage.removeItem(`logged_access_${matchedEvent.id}_${currentClient.id}`);
              } catch (e) {}
              setActiveClient(null);
              setMagicClient(null);
              sessionStorage.removeItem(`active_client_${matchedEvent.id}`);
              setAuthenticatedGalleries((prev) => ({ ...prev, [matchedEvent.id]: false }));
            }} 
            className="underline hover:text-stone-900 font-bold uppercase tracking-wider text-[9px]"
          >
            [ Trocar de Cliente / Sair ]
          </button>
        </div>
        <div className="flex-grow flex flex-col min-h-0 relative">
          {isPrivateTurmaMode && photosWithClientSelection.length === 0 ? (
            <div className="flex-grow flex flex-col items-center justify-center p-8 text-center">
              {matchedEvent.fotos_em_lotes && (matchedEvent.fotos_count || 0) > 0 && (!matchedEvent.fotos || matchedEvent.fotos.length === 0) ? (
                <div className="flex flex-col items-center gap-3 text-stone-500">
                  <div className="w-7 h-7 border-2 border-stone-300 border-t-stone-800 rounded-full animate-spin" />
                  <span className="text-xs uppercase tracking-widest font-semibold">Carregando fotos...</span>
                </div>
              ) : (
                <div className="max-w-md bg-white border border-stone-200 rounded-2xl p-6 shadow-sm space-y-2">
                  <div className="text-2xl">🎓</div>
                  <h3 className="text-base font-bold text-stone-900">
                    Fotos em organização
                  </h3>
                  <p className="text-xs text-stone-500 leading-relaxed">
                    As fotos de <strong>{currentClient.nome}</strong> na galeria <strong>{matchedEvent.titulo}</strong> ainda estão sendo separadas pelo fotógrafo. Assim que forem liberadas, elas aparecerão automaticamente aqui!
                  </p>
                </div>
              )}
            </div>
          ) : (
          <Suspense
            fallback={
              <div className="flex-grow flex flex-col items-center justify-center py-20 text-stone-500 gap-3">
                <div className="w-7 h-7 border-2 border-stone-300 border-t-stone-800 rounded-full animate-spin" />
                <span className="text-[11px] uppercase tracking-widest font-semibold">Carregando galeria...</span>
              </div>
            }
          >
            <PhotoVirtualGrid
              key={`${matchedEvent.id}_${currentClient.id}`}
              eventId={matchedEvent.id}
              initialPhotos={photosWithClientSelection}
              categoriasFotos={visibleCategoriasFotos}
              limiteFotos={effectiveLimit}
              statusEvento={isFinalized ? 'finalizada' : matchedEvent.status}
              permitirExtras={effectivePermitirExtras}
              selecaoLivre={matchedEvent.selecao_livre}
              valorFotoExtra={matchedEvent.valor_foto_extra}
              marcaDaguaAtiva={matchedEvent.marca_dagua_ativa}
              marcaDaguaTexto={matchedEvent.marca_dagua_texto}
              marcaDaguaOpacidade={matchedEvent.marca_dagua_opacidade}
              marcaDaguaMiniaturas={matchedEvent.marca_dagua_miniaturas}
              marcaDaguaExpandida={matchedEvent.marca_dagua_expandida}
              marcaDaguaEstilo={matchedEvent.marca_dagua_estilo || 'leve'}
              tipoGaleria={matchedEvent.tipo_galeria}
              permitirDownload={matchedEvent.permitir_download}
              pagamentoExtrasConfirmado={Boolean(
                (matchedEvent.selecoes_clientes && matchedEvent.selecoes_clientes[currentClient.id]?.pagamento_extras_confirmado) ||
                (activeSelection && activeSelection.pagamento_extras_confirmado)
              )}
              fotosPagasTotal={
                matchedEvent.selecoes_clientes?.[currentClient.id]?.fotos_pagas_total ??
                activeSelection?.fotos_pagas_total ??
                null
              }
              tituloEvent={matchedEvent.titulo}
              dataEvent={matchedEvent.data}
              onToggleSelection={(photoId, isSelected) => handleToggleSelection(matchedEvent.id, photoId, isSelected, currentClient.id)}
              onToggleMaybe={(photoId, isMaybe) => handleToggleMaybe(matchedEvent.id, photoId, isMaybe, currentClient.id)}
              onSavePhotoComment={(photoId, commentText) => handleSavePhotoComment(matchedEvent.id, photoId, commentText, currentClient.id)}
              onFinalizeEvent={(eventId) => handleFinalizeEvent(eventId, currentClient.id)}
              onPaymentSuccess={(paymentData) => handlePaymentSuccess(matchedEvent.id, currentClient.id, paymentData)}
              onPixCreated={(pixRes) => handlePixCreated(matchedEvent.id, currentClient.id, pixRes)}
              albumHabilitado={effectiveAlbumEnabled}
              limiteFotosAlbum={effectiveAlbumLimit}
              valorFotoExtraAlbum={
                matchedEvent.valor_foto_extra_album !== undefined && matchedEvent.valor_foto_extra_album !== null
                  ? matchedEvent.valor_foto_extra_album
                  : matchedEvent.valor_foto_extra
              }
              statusAlbum={statusAlbum}
              pagamentoExtrasAlbumConfirmado={pagamentoExtrasAlbumConfirmado}
              onToggleAlbumPhoto={(photoId, isInAlbum) => handleToggleAlbumPhoto(matchedEvent.id, photoId, isInAlbum, currentClient.id)}
              onFinalizeAlbum={(eventId) => handleFinalizeAlbum(eventId, currentClient.id)}
              onAlbumPaymentSuccess={(paymentData) => handleAlbumPaymentSuccess(matchedEvent.id, currentClient.id, paymentData)}
              onDownloadPhotos={(count) => {
                handleDownloadPhotos(matchedEvent.id, currentClient.id, count, currentClient, matchedEvent);
              }}
              clienteObj={currentClient}
              eventoObj={matchedEvent}
              mercadoPagoToken={contato?.mercado_pago_token || ''}
              photographerWhatsapp={contato?.whatsapp || contato?.telefone || ''}
              reconhecimentoFacialAtivo={
                Boolean(
                  matchedEvent.reconhecimento_facial_ativo ||
                  (matchedEvent.rostos_indexados_count || 0) > 0 ||
                  (isPrivateTurmaMode && generalTurmaIds.length > 0)
                )
              }
              isTurmaMode={isPrivateTurmaMode}
              onSearchFacesByImage={async (faceImageDataUrl, threshold) => {
                const faceMod = await import('./lib/faceRecognition');
                return faceMod.searchEventFacesAws(matchedEvent.id, faceImageDataUrl, threshold);
              }}
              isDemo={!isPrivateTurmaMode && (!matchedEvent.fotos || matchedEvent.fotos.length === 0)}
              isAdmin={false}
            />
          </Suspense>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F1EFEA] text-stone-800 flex flex-col font-sans selection:bg-stone-200">
      
      {/* Cabeçalho Fixo Translúcido com Menu Mobile Real (Hambúrguer) */}
      <header className="sticky top-0 z-[50] bg-white/95 backdrop-blur-md border-b border-stone-200 px-4 sm:px-6 py-3 shadow-sm">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setPortfolioCategory('todos');
              setShowAllPortfolio(false);
              navigateToPath('/', 'client');
            }}
            className="flex items-center gap-2.5 cursor-pointer hover:opacity-80 transition-opacity select-none min-w-0"
          >
            <div className="w-7 h-7 bg-stone-900 rounded flex items-center justify-center font-serif text-white font-light text-xs tracking-widest shadow-xs flex-shrink-0">
              W
            </div>
            <div className="min-w-0">
              <span className="font-sans text-[11px] font-light tracking-[0.28em] text-stone-900 uppercase truncate block">
                WILKSON FOTOGRAFIAS
              </span>
            </div>
          </a>

          {/* Navegação Desktop (md+) */}
          <nav aria-label="Navegação principal" className="hidden md:flex items-center flex-shrink-0">
            <div className="flex items-center bg-stone-100 p-1 rounded-lg border border-stone-200/60 gap-0.5">
              <button
                type="button"
                onClick={() => navigateToPath('/', 'client')}
                className={`px-3 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-widest whitespace-nowrap transition-all ${
                  activeTab === 'client' ? 'bg-stone-900 text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Portfólio
              </button>
              {showAboutNav && (
                <button
                  type="button"
                  onClick={() => navigateToPath('/sobre', 'sobre')}
                  className={`px-3 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-widest whitespace-nowrap transition-all ${
                    activeTab === 'sobre' ? 'bg-stone-900 text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Sobre
                </button>
              )}
              {showServicesNav && (
                <button
                  type="button"
                  onClick={() => navigateToPath('/servicos', 'servicos')}
                  className={`px-3 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-widest whitespace-nowrap transition-all ${
                    activeTab === 'servicos' ? 'bg-stone-900 text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Serviços
                </button>
              )}
              <button
                type="button"
                onClick={() => navigateToPath('/historias', 'real-weddings')}
                className={`px-3 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-widest whitespace-nowrap transition-all ${
                  activeTab === 'real-weddings' ? 'bg-stone-900 text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Histórias
              </button>
              <button
                type="button"
                onClick={() => navigateToPath('/dicas', 'blog')}
                className={`px-3 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-widest whitespace-nowrap transition-all ${
                  activeTab === 'blog' ? 'bg-stone-900 text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Dicas
              </button>
              {showVendorsNav && (
                <button
                  type="button"
                  onClick={() => navigateToPath('/fornecedores', 'fornecedores')}
                  className={`px-3 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-widest whitespace-nowrap transition-all ${
                    activeTab === 'fornecedores' ? 'bg-stone-900 text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Fornecedores
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowClientLogin(true)}
                className={`px-3 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-widest whitespace-nowrap transition-all ${
                  activeTab === 'magic-client' || showClientLogin
                    ? 'bg-stone-900 text-white shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Seleção
              </button>
              <button
                type="button"
                onMouseEnter={loadAdminDashboardModule}
                onFocus={loadAdminDashboardModule}
                onClick={() => {
                  loadAdminDashboardModule();
                  navigateToPath('/admin', 'admin');
                }}
                className={`px-3 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-widest whitespace-nowrap transition-all ${
                  activeTab === 'admin' || activeTab === 'uploader'
                    ? 'bg-stone-900 text-white shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Admin
              </button>
            </div>
          </nav>

          {/* Botão Hambúrguer Mobile (< md) */}
          <div className="flex items-center gap-2 md:hidden flex-shrink-0">
            <button
              type="button"
              onClick={() => setShowClientLogin(true)}
              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-stone-300 text-stone-800 text-[10px] font-bold uppercase tracking-wider hover:bg-stone-100"
            >
              Seleção
            </button>
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu de navegação'}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-drawer"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border border-stone-200 bg-stone-50 text-stone-900 hover:bg-stone-100 transition-colors"
            >
              {mobileMenuOpen ? (
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              ) : (
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {/* Drawer Mobile (< md) com alvos de toque confortáveis (>= 44px) */}
        {mobileMenuOpen && (
          <nav
            id="mobile-nav-drawer"
            aria-label="Menu mobile"
            className="md:hidden mt-3 pt-3 border-t border-stone-200 flex flex-col gap-1.5 animate-fade-in"
          >
            <button
              type="button"
              onClick={() => navigateToPath('/', 'client')}
              className={`w-full text-left min-h-[44px] px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest ${
                activeTab === 'client' ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-stone-100'
              }`}
            >
              Portfólio
            </button>
            {showAboutNav && (
              <button
                type="button"
                onClick={() => navigateToPath('/sobre', 'sobre')}
                className={`w-full text-left min-h-[44px] px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest ${
                  activeTab === 'sobre' ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                Sobre
              </button>
            )}
            {showServicesNav && (
              <button
                type="button"
                onClick={() => navigateToPath('/servicos', 'servicos')}
                className={`w-full text-left min-h-[44px] px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest ${
                  activeTab === 'servicos' ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                Serviços
              </button>
            )}
            <button
              type="button"
              onClick={() => navigateToPath('/historias', 'real-weddings')}
              className={`w-full text-left min-h-[44px] px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest ${
                activeTab === 'real-weddings' ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-stone-100'
              }`}
            >
              Histórias
            </button>
            <button
              type="button"
              onClick={() => navigateToPath('/dicas', 'blog')}
              className={`w-full text-left min-h-[44px] px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest ${
                activeTab === 'blog' ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-stone-100'
              }`}
            >
              Dicas
            </button>
            {showVendorsNav && (
              <button
                type="button"
                onClick={() => navigateToPath('/fornecedores', 'fornecedores')}
                className={`w-full text-left min-h-[44px] px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest ${
                  activeTab === 'fornecedores' ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                Fornecedores
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setShowClientLogin(true);
              }}
              className="w-full text-left min-h-[44px] px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest text-stone-700 hover:bg-stone-100"
            >
              Área do Cliente (Seleção)
            </button>
            <button
              type="button"
              onClick={() => {
                loadAdminDashboardModule();
                navigateToPath('/admin', 'admin');
              }}
              className={`w-full text-left min-h-[44px] px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest ${
                activeTab === 'admin' || activeTab === 'uploader' ? 'bg-stone-900 text-white' : 'text-stone-500 hover:bg-stone-100'
              }`}
            >
              Admin
            </button>
            {buildWhatsAppQuoteUrl(contato) && (
              <a
                href={buildWhatsAppQuoteUrl(contato)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMobileMenuOpen(false)}
                className="w-full text-center min-h-[46px] px-4 py-3 mt-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold uppercase tracking-widest flex items-center justify-center"
              >
                {contato?.hero_cta_texto || DEFAULT_HERO_CONFIG.cta_texto}
              </a>
            )}
          </nav>
        )}
      </header>

      {/* Main Content Render */}
      <main className="flex-grow flex flex-col p-3 sm:p-6 max-w-full overflow-x-hidden">
        
        {/* Aba 1: Área do Cliente - Portfólio de Fotos */}
        {activeTab === 'client' && (
          <div className="flex-grow flex flex-col space-y-8 animate-fade-in pb-12">
            
            {/* Seção de Destaque - Hero Portfolio (otimizado para LCP e conversão) */}
            <section className="text-center py-12 sm:py-20 px-4 sm:px-8 rounded-2xl shadow-sm relative overflow-hidden bg-stone-950 min-h-[280px] sm:min-h-[360px] flex items-center justify-center">
              {coverPortfolioUrl && (
                <img
                  src={coverPortfolioUrl}
                  alt={getPortfolioPhotoAlt(coverPortfolioPhoto, portfolioCategories)}
                  width={1200}
                  height={675}
                  fetchPriority="high"
                  loading="eager"
                  decoding="async"
                  style={{
                    objectPosition:
                      contato?.hero_focal_point ||
                      coverPortfolioPhoto?.focal_point ||
                      DEFAULT_HERO_CONFIG.focal_point
                  }}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/60 to-black/75"></div>
              <div className="relative z-10 max-w-2xl mx-auto space-y-4">
                <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.28em] text-stone-300">
                  Imperatriz/MA e Região
                </p>
                <h1 className="font-serif-editorial text-3xl sm:text-5xl text-white font-light tracking-wide px-2 leading-tight">
                  {contato?.hero_titulo || DEFAULT_HERO_CONFIG.titulo}
                </h1>
                <div className="h-px w-12 bg-white/35 mx-auto"></div>
                <p className="text-stone-100 font-sans text-sm sm:text-base max-w-xl mx-auto font-light leading-relaxed px-2">
                  {contato?.hero_subtitulo || DEFAULT_HERO_CONFIG.subtitulo}
                </p>
                {contato?.hero_frase && (
                  <p className="text-stone-300 font-serif-editorial italic text-xs sm:text-sm max-w-lg mx-auto font-light leading-relaxed px-4">
                    {contato.hero_frase}
                  </p>
                )}
                {buildWhatsAppQuoteUrl(contato) && (
                  <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                    <a
                      href={buildWhatsAppQuoteUrl(contato)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold uppercase tracking-widest rounded-xl shadow-lg transition-all w-full sm:w-auto"
                    >
                      <span>{contato?.hero_cta_texto || DEFAULT_HERO_CONFIG.cta_texto}</span>
                    </a>
                  </div>
                )}
              </div>
            </section>

            {/* Filtros de Categoria Dinâmicos (categoria sem foto ativa não aparece no filtro público) */}
            {publicPortfolioCategories.length > 1 && (
              <div className="flex justify-center border-b border-stone-200 pb-3">
                <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
                  {publicPortfolioCategories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setPortfolioCategory(cat.id);
                        setLightboxIndex(null);
                        setShowAllPortfolio(false);
                        setLoadFullPortfolio(true);
                      }}
                      className={`min-h-[40px] px-3.5 py-2 text-[10px] font-bold uppercase tracking-widest transition-all rounded-lg ${
                        portfolioCategory === cat.id
                          ? 'bg-stone-900 text-white shadow-sm'
                          : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Grid de Portfólio */}
            {isLoading && filteredPortfolio.length === 0 ? (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-6">
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <div key={n} className="w-full aspect-[4/3] bg-stone-200/70 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : filteredPortfolio.length === 0 ? (
              <div className="text-center py-20 border border-dashed border-stone-200 rounded-xl bg-white text-stone-600 font-serif-editorial">
                <p className="text-sm">Nenhuma foto cadastrada nesta categoria de portfólio.</p>
              </div>
            ) : (
              <div className="columns-2 md:columns-3 gap-4 sm:gap-6 space-y-4 sm:space-y-6">
                {filteredPortfolio.map((photo, index) => (
                  <div
                    key={photo.id}
                    onClick={() => setLightboxIndex(index)}
                    className={`break-inside-avoid inline-block w-full group cursor-pointer bg-white border border-stone-200/60 rounded-xl overflow-hidden shadow-xs hover:shadow-md transition-all duration-300 ${index >= 4 ? 'animate-reveal' : ''}`}
                    style={index >= 4 ? { animationDelay: `${Math.min((index - 4) * 60, 300)}ms` } : undefined}
                  >
                    <div className="w-full bg-stone-50 overflow-hidden relative">
                      <img
                        src={photo.url}
                        alt={getPortfolioPhotoAlt(photo, portfolioCategories)}
                        width={800}
                        height={600}
                        style={{ objectPosition: photo.focal_point || '50% 25%' }}
                        className="w-full h-auto object-cover group-hover:scale-[1.02] transition-all duration-500 ease-out"
                        loading={index < 2 ? 'eager' : 'lazy'}
                        decoding="async"
                      />
                      <div className="absolute inset-0 bg-black/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Botão Ver Mais Fotos (Apenas na aba Todos e se não estiver mostrando tudo) */}
            {portfolioCategory === 'todos' && !showAllPortfolio && portfolio.length > filteredPortfolio.length && (
              <div className="text-center pt-6 pb-2 animate-reveal">
                <button
                  onClick={() => {
                    setShowAllPortfolio(true);
                    setLoadFullPortfolio(true);
                  }}
                  className="px-6 py-2.5 border border-stone-900 text-stone-900 font-sans text-[10px] sm:text-xs font-bold uppercase tracking-widest rounded hover:bg-stone-900 hover:text-white transition-all shadow-2xs"
                >
                  Ver Mais Fotos
                </button>
              </div>
            )}

            {/* CTA de Orçamento após o Portfólio */}
            <WhatsAppCtaBanner
              contato={contato}
              heading="Gostou do nosso trabalho? Peça seu orçamento em Imperatriz/MA"
              subheading="Envie o tipo de evento, a data prevista e o local pelo WhatsApp para verificarmos disponibilidade."
            />

            {/* Seções Editáveis (somente renderizam quando ativas e com conteúdo cadastrado no painel) */}
            <AboutSection about={siteAbout} contato={contato} />
            <ServicesSection services={siteServices} contato={contato} />
            <TestimonialsSection testimonials={siteTestimonials} />

            {/* Seção de Casamentos Reais na Página Principal (abaixo do portfólio) */}
            {sortedRealWeddings.length > 0 && (
              <div className="pt-12 border-t border-stone-200/60 mt-12 space-y-8 animate-reveal">
                <div className="text-center space-y-1">
                  <span className="text-[9px] font-extrabold tracking-widest uppercase text-stone-600">Histórias Reais • Imperatriz/MA</span>
                  <h2 className="font-serif-editorial text-2xl sm:text-4xl text-stone-900 font-light tracking-wide mt-1">Casamentos &amp; Ensaios Reais</h2>
                  <p className="text-[10px] text-stone-600 uppercase tracking-widest leading-relaxed">Nossos últimos trabalhos contados em histórias e fotos</p>
                </div>
                
                <div className="columns-1 md:columns-3 gap-6 space-y-6">
                  {sortedRealWeddings.slice(0, 3).map((wed) => {
                    const cleanDesc = getCleanDescription(wed.descricao, wed.titulo);
                    const formattedDate = formatDateBR(wed.data || wed.createdAt);
                    return (
                      <div
                        key={wed.id}
                        onClick={() => navigateToPath(`/historias/${getContentSlug(wed)}`, 'real-weddings', { weddingId: wed.id })}
                        className="break-inside-avoid inline-block w-full group cursor-pointer bg-white border border-stone-200/80 rounded-xl overflow-hidden shadow-2xs hover:shadow-sm transition-all duration-300 flex flex-col mb-4"
                      >
                        <div className="w-full bg-stone-50 overflow-hidden relative">
                          <img
                            src={wed.capa}
                            alt={`${wed.titulo} — Wilkson Fotografias`}
                            width={800}
                            height={600}
                            style={{ objectPosition: '50% 25%' }}
                            className="w-full h-auto object-cover group-hover:scale-[1.02] transition-all duration-500"
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <div className="p-5 space-y-3 flex-grow flex flex-col justify-between">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              {wed.local && (
                                <span className="text-[8px] font-bold uppercase tracking-wider text-stone-600 bg-stone-100 px-1.5 py-0.5 rounded">{wed.local}</span>
                              )}
                              {formattedDate && (
                                <span className="text-[8px] text-stone-600 font-mono">{formattedDate}</span>
                              )}
                            </div>
                            <h3 className="font-serif-editorial text-base text-stone-900 mt-2 font-light leading-snug group-hover:text-stone-700 transition-colors line-clamp-2">
                              {wed.titulo}
                            </h3>
                            {cleanDesc && (
                              <p className="text-stone-600 text-[11px] line-clamp-2 mt-1 leading-relaxed font-light">{cleanDesc}</p>
                            )}
                          </div>
                          <span className="text-[8.5px] font-bold uppercase tracking-widest text-stone-900 group-hover:translate-x-1 transition-transform inline-flex items-center gap-1 pt-3 border-t border-stone-100 mt-2">
                            Ler História Completa →
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Seção de Blog/Dicas na Página Principal (Home Feed) */}
            {sortedBlogPosts.length > 0 && (
              <div className="pt-12 border-t border-stone-200/60 mt-12 space-y-8 animate-reveal">
                <div className="text-center space-y-1">
                  <span className="text-[9px] font-extrabold tracking-widest uppercase text-stone-600">Dicas &amp; Conteúdo</span>
                  <h2 className="font-serif-editorial text-2xl sm:text-4xl text-stone-900 font-light tracking-wide mt-1">Dicas &amp; Inspirações Recentes</h2>
                  <p className="text-[10px] text-stone-600 uppercase tracking-widest leading-relaxed">Guia completo para ajudar no planejamento do seu grande dia</p>
                </div>

                <div className="columns-1 md:columns-3 gap-6 space-y-6">
                  {sortedBlogPosts.slice(0, 3).map((post) => {
                    const cleanSnippet = getCleanDescription(post.conteudo, post.titulo);
                    return (
                      <div
                        key={post.id}
                        onClick={() => navigateToPath(`/dicas/${getContentSlug(post)}`, 'blog', { blogPostId: post.id })}
                        className="break-inside-avoid inline-block w-full group cursor-pointer bg-white border border-stone-200/80 rounded-xl overflow-hidden shadow-2xs hover:shadow-sm transition-all duration-300 flex flex-col justify-between mb-4"
                      >
                        <div className="w-full bg-stone-50 overflow-hidden relative">
                          <img
                            src={post.capa}
                            alt={`${post.titulo} — Wilkson Fotografias`}
                            width={800}
                            height={600}
                            style={{ objectPosition: '50% 25%' }}
                            className="w-full h-auto object-cover group-hover:scale-[1.02] transition-all duration-500"
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <div className="p-5 space-y-3 flex-grow flex flex-col justify-between">
                          <div>
                            {post.categoria && (
                              <span className="text-[8px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200/50 px-1.5 py-0.5 rounded inline-block">{post.categoria}</span>
                            )}
                            <h3 className="font-serif-editorial text-base text-stone-900 mt-2.5 font-light leading-snug group-hover:text-stone-700 transition-colors line-clamp-2">
                              {post.titulo}
                            </h3>
                            {cleanSnippet && (
                              <p className="text-stone-600 text-[11px] line-clamp-2 mt-1 leading-relaxed font-light">{cleanSnippet}</p>
                            )}
                          </div>
                          <span className="text-[8.5px] font-bold uppercase tracking-widest text-stone-900 group-hover:translate-x-1 transition-transform inline-flex items-center gap-1 pt-3 border-t border-stone-100 mt-2">
                            Ler Artigo Completo →
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          </div>
        )}

        {/* Rota dedicada: /sobre */}
        {activeTab === 'sobre' && (
          showAboutNav ? (
            <AboutSection about={siteAbout} contato={contato} standalone />
          ) : (
            <NotFoundPage onGoHome={() => navigateToPath('/', 'client')} contato={contato} />
          )
        )}

        {/* Rota dedicada: /servicos */}
        {activeTab === 'servicos' && (
          showServicesNav ? (
            <ServicesSection services={siteServices} contato={contato} standalone />
          ) : (
            <NotFoundPage onGoHome={() => navigateToPath('/', 'client')} contato={contato} />
          )
        )}

        {/* Página 404 personalizada */}
        {activeTab === 'not-found' && (
          <NotFoundPage onGoHome={() => navigateToPath('/', 'client')} contato={contato} />
        )}

        {/* Aba 1.2: Casamentos Reais (Público) */}
        {activeTab === 'real-weddings' && (
          <div className="flex-grow flex flex-col space-y-8 animate-fade-in pb-12">
            {selectedWeddingId ? (
              // Detalhes do Casamento Real Selecionado
              (() => {
                const wed = realWeddings.find(w => w.id === selectedWeddingId);
                if (!wed) return <p className="text-stone-450">Casamento não encontrado.</p>;
                return (
                  <div className="space-y-8 max-w-4xl mx-auto w-full">
                    {/* Header */}
                    <div className="text-center space-y-4">
                      <button
                        onClick={() => navigateToPath('/historias', 'real-weddings')}
                        className="px-3.5 py-1.5 border border-stone-200 text-stone-600 hover:text-stone-950 text-[9px] font-bold uppercase tracking-widest rounded bg-white transition-all shadow-2xs"
                      >
                        ← Voltar para Histórias
                      </button>
                      <div className="flex items-center justify-center gap-3">
                        {wed.local && (
                          <span className="text-[9px] font-bold uppercase tracking-wider text-stone-500 bg-stone-100 px-2 py-0.5 rounded">{wed.local}</span>
                        )}
                        {formatDateBR(wed.data || wed.createdAt) && (
                          <span className="text-[9px] text-stone-500 font-mono">{formatDateBR(wed.data || wed.createdAt)}</span>
                        )}
                      </div>
                      <h1 className="font-serif-editorial text-3xl sm:text-5xl text-stone-900 font-light tracking-wide px-2 leading-tight">
                        {wed.titulo}
                      </h1>
                      <div className="h-px w-12 bg-stone-300 mx-auto"></div>
                    </div>

                    {/* Imagem de Capa */}
                    <div className="w-full rounded-xl overflow-hidden shadow-md">
                      <img src={wed.capa} alt={`${wed.titulo} — Wilkson Fotografias`} className="w-full h-auto object-cover" />
                    </div>

                    {/* Descrição / História do Casal (oculta se vazia ou repetida com o título) */}
                    {getCleanDescription(wed.descricao, wed.titulo) && (
                      <div className="bg-white border border-stone-200/60 p-6 sm:p-8 rounded-xl shadow-xs">
                        <h2 className="text-[10px] font-bold uppercase tracking-widest text-stone-500 mb-3 block">A História do Dia</h2>
                        <p className="text-stone-750 font-serif-editorial italic text-sm sm:text-base leading-relaxed whitespace-pre-line font-light">
                          "{getCleanDescription(wed.descricao, wed.titulo)}"
                        </p>
                      </div>
                    )}

                    {/* Galeria de Fotos em Mosaico */}
                    <div className="space-y-4">
                      <h3 className="text-[10px] font-bold uppercase tracking-widest text-stone-400 mb-2 block">Galeria de Fotos</h3>
                      <div className="columns-2 gap-4 space-y-4">
                        {wed.fotos?.map((photoUrl, idx) => (
                          <div
                            key={idx}
                            className="break-inside-avoid inline-block w-full bg-white border border-stone-200/50 rounded-xl overflow-hidden shadow-2xs hover:shadow-xs transition-all duration-300"
                          >
                            <img src={photoUrl} alt={`Foto ${idx}`} className="w-full h-auto object-cover" loading="lazy" />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Ficha Técnica / Fornecedores */}
                    {wed.fornecedores && wed.fornecedores.length > 0 && (
                      <div className="bg-stone-50 border border-stone-200 rounded-xl p-6 shadow-2xs">
                        <h4 className="text-[10px] font-bold uppercase tracking-widest text-stone-400 mb-4 pb-2 border-b border-stone-200 block">Ficha Técnica / Fornecedores Parceiros</h4>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                          {wed.fornecedores.map((forn, idx) => (
                            <div key={idx} className="space-y-0.5">
                              <span className="text-[9px] font-bold uppercase tracking-wider text-stone-400 block">{forn.funcao}</span>
                              <span className="text-[11px] font-semibold text-stone-850 block">{forn.nome}</span>
                              {forn.instagram && (
                                <a
                                  href={`https://instagram.com/${forn.instagram.replace('@', '')}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[9px] text-amber-700 hover:text-amber-800 font-medium tracking-wide inline-flex items-center gap-0.5 mt-0.5"
                                >
                                  📷 {forn.instagram}
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {/* CTA após a história individual */}
                    <WhatsAppCtaBanner
                      contato={contato}
                      heading="Quer registrar sua história com a mesma sensibilidade?"
                    />
                  </div>
                );
              })()
            ) : (
              // Listagem de Casamentos Reais (ordenados do mais recente para o mais antigo)
              <div className="space-y-8">
                <div className="text-center py-6">
                  <span className="text-[9px] font-extrabold tracking-widest uppercase text-stone-500">Amor e Inspiração • Imperatriz/MA</span>
                  <h1 className="font-serif-editorial text-3xl sm:text-5xl text-stone-900 font-light tracking-wide mt-1">Histórias de Casamentos</h1>
                  <p className="text-xs text-stone-500 mt-2 uppercase tracking-wider font-semibold">Ensaios e Casamentos Reais com Detalhes e Fornecedores</p>
                </div>

                {sortedRealWeddings.length === 0 ? (
                  <div className="text-center py-20 border border-dashed border-stone-200 rounded-xl bg-white text-stone-450 font-serif-editorial">
                    <p className="text-sm">Nenhuma história cadastrada ainda.</p>
                  </div>
                ) : (
                  <div className="columns-1 sm:columns-2 gap-6 space-y-6">
                    {sortedRealWeddings.map((wed) => {
                      const cleanDesc = getCleanDescription(wed.descricao, wed.titulo);
                      const formattedDate = formatDateBR(wed.data || wed.createdAt);
                      return (
                        <div
                          key={wed.id}
                          onClick={() => navigateToPath(`/historias/${getContentSlug(wed)}`, 'real-weddings', { weddingId: wed.id })}
                          className="break-inside-avoid inline-block w-full group cursor-pointer bg-white border border-stone-200 rounded-xl overflow-hidden shadow-xs hover:shadow-md transition-all duration-300 flex flex-col mb-6"
                        >
                          <div className="w-full bg-stone-50 overflow-hidden relative">
                            <img
                              src={wed.capa}
                              alt={`${wed.titulo} — Wilkson Fotografias`}
                              style={{ objectPosition: '50% 25%' }}
                              className="w-full h-auto object-cover group-hover:scale-[1.02] transition-all duration-500"
                              loading="lazy"
                            />
                          </div>
                          <div className="p-6 flex-grow flex flex-col justify-between space-y-4">
                            <div>
                              <div className="flex items-center gap-3 flex-wrap">
                                {wed.local && (
                                  <span className="text-[8px] font-bold uppercase tracking-wider text-stone-500 bg-stone-100 px-2 py-0.5 rounded">{wed.local}</span>
                                )}
                                {formattedDate && (
                                  <span className="text-[8px] text-stone-500 font-mono">{formattedDate}</span>
                                )}
                              </div>
                              <h2 className="font-serif-editorial text-lg text-stone-900 mt-3 font-light leading-snug group-hover:text-stone-700 transition-colors">
                                {wed.titulo}
                              </h2>
                              {cleanDesc && (
                                <p className="text-stone-500 text-xs line-clamp-2 mt-2 leading-relaxed font-light">{cleanDesc}</p>
                              )}
                            </div>
                            <span className="text-[9px] font-bold uppercase tracking-widest text-stone-900 group-hover:translate-x-1 transition-transform inline-flex items-center gap-1 pt-2">
                              Ver História Completa →
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <WhatsAppCtaBanner
                  contato={contato}
                  heading="Planejando seu casamento ou evento em Imperatriz/MA?"
                />
              </div>
            )}
          </div>
        )}

        {/* Aba 1.3: Blog / Dicas (Público) */}
        {activeTab === 'blog' && (
          <div className="flex-grow flex flex-col space-y-8 animate-fade-in pb-12">
            {selectedBlogPostId ? (
              // Detalhes do Artigo Selecionado
              (() => {
                const post = blogPosts.find(p => p.id === selectedBlogPostId);
                if (!post) return <p className="text-stone-450">Artigo não encontrado.</p>;
                return (
                  <div className="space-y-6 max-w-2xl mx-auto w-full">
                    {/* Header */}
                    <div className="text-center space-y-3">
                      <button
                        onClick={() => navigateToPath('/dicas', 'blog')}
                        className="px-3.5 py-1.5 border border-stone-200 text-stone-600 hover:text-stone-950 text-[9px] font-bold uppercase tracking-widest rounded bg-white transition-all shadow-2xs"
                      >
                        ← Voltar para Artigos
                      </button>
                      <div>
                        <span className="text-[9px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200/50 px-2.5 py-0.5 rounded inline-block">{post.categoria}</span>
                      </div>
                      <h1 className="font-serif-editorial text-2xl sm:text-4xl text-stone-900 font-light tracking-wide px-2 leading-tight">
                        {post.titulo}
                      </h1>
                      {formatDateBR(post.createdAt) && (
                        <p className="text-[9px] text-stone-500 font-mono">
                          Publicado em {formatDateBR(post.createdAt)}
                        </p>
                      )}
                    </div>

                    {/* Imagem de Capa */}
                    <div className="w-full rounded-xl overflow-hidden shadow-sm">
                      <img src={post.capa} alt={`${post.titulo} — Wilkson Fotografias`} className="w-full h-auto object-cover" />
                    </div>

                    {/* Conteúdo do Artigo */}
                    <div className="bg-white border border-stone-200/60 p-6 sm:p-8 rounded-xl shadow-xs">
                      <p className="text-stone-750 font-sans text-xs sm:text-sm leading-relaxed whitespace-pre-line font-light">
                        {post.conteudo}
                      </p>
                    </div>

                    <WhatsAppCtaBanner
                      contato={contato}
                      heading="Precisa de ajuda com a fotografia do seu evento em Imperatriz/MA?"
                    />
                  </div>
                );
              })()
            ) : (
              // Listagem de Artigos do Blog
              <div className="space-y-8">
                <div className="text-center py-6">
                  <span className="text-[9px] font-extrabold tracking-widest uppercase text-stone-500 font-sans">Guia e Dicas • Imperatriz/MA</span>
                  <h1 className="font-serif-editorial text-3xl sm:text-5xl text-stone-900 font-light tracking-wide mt-1">Dicas &amp; Inspirações</h1>
                  <p className="text-xs text-stone-500 mt-2 uppercase tracking-wider font-semibold">Tudo o que você precisa saber para planejar o ensaio e evento perfeitos</p>
                </div>

                {sortedBlogPosts.length === 0 ? (
                  <div className="text-center py-20 border border-dashed border-stone-200 rounded-xl bg-white text-stone-450 font-serif-editorial">
                    <p className="text-sm">Nenhum artigo de dicas cadastrado ainda.</p>
                  </div>
                ) : (
                  <div className="columns-1 sm:columns-2 gap-6 space-y-6">
                    {sortedBlogPosts.map((post) => (
                      <div
                        key={post.id}
                        onClick={() => navigateToPath(`/dicas/${getContentSlug(post)}`, 'blog', { blogPostId: post.id })}
                        className="break-inside-avoid inline-block w-full group cursor-pointer bg-white border border-stone-200 rounded-xl overflow-hidden shadow-xs hover:shadow-md transition-all duration-300 flex flex-col mb-6"
                      >
                        <div className="w-full bg-stone-50 overflow-hidden relative">
                          <img
                            src={post.capa}
                            alt={`${post.titulo} — Wilkson Fotografias`}
                            style={{ objectPosition: '50% 25%' }}
                            className="w-full h-auto object-cover group-hover:scale-[1.02] transition-all duration-500"
                            loading="lazy"
                          />
                        </div>
                        <div className="p-6 flex-grow flex flex-col justify-between space-y-4">
                          <div>
                            <span className="text-[8px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200/50 px-2 py-0.5 rounded inline-block">{post.categoria}</span>
                            <h2 className="font-serif-editorial text-lg text-stone-900 mt-3 font-light leading-snug group-hover:text-stone-700 transition-colors">
                              {post.titulo}
                            </h2>
                            {getCleanDescription(post.conteudo, post.titulo) && (
                              <p className="text-stone-500 text-xs line-clamp-2 mt-2 leading-relaxed font-light">{getCleanDescription(post.conteudo, post.titulo)}</p>
                            )}
                          </div>
                          <span className="text-[9px] font-bold uppercase tracking-widest text-stone-900 group-hover:translate-x-1 transition-transform inline-flex items-center gap-1 pt-2">
                            Ler Artigo Completo →
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <WhatsAppCtaBanner
                  contato={contato}
                  heading="Vamos conversar sobre a fotografia do seu evento?"
                />
              </div>
            )}
          </div>
        )}

        {/* Aba 1.4: Guia de Fornecedores (Público) */}
        {activeTab === 'fornecedores' && (
          <div className="flex-grow flex flex-col space-y-8 animate-fade-in pb-12">
            {/* Header */}
            <div className="text-center py-6">
              <span className="text-[9px] font-extrabold tracking-widest uppercase text-stone-400 font-sans">Arsenal de Recomendações</span>
              <h2 className="font-serif-editorial text-3xl sm:text-5xl text-stone-900 font-light tracking-wide mt-1">Guia de Fornecedores</h2>
              <p className="text-xs text-stone-450 mt-2 uppercase tracking-wider font-semibold">Dicas essenciais e os melhores parceiros da cidade para realizar seu sonho</p>
            </div>

            {/* Categoria Selector */}
            {(() => {
              const catsList = categoriasFornecedores.length > 0 ? categoriasFornecedores : [
                { id: 'aliancas', nome: 'Alianças' },
                { id: 'buffet', nome: 'Buffet' },
                { id: 'local', nome: 'Espaço / Local' },
                { id: 'decoracao', nome: 'Decoração' },
                { id: 'vestido', nome: 'Vestido de Noiva' },
                { id: 'cerimonial', nome: 'Cerimonial' },
                { id: 'musica', nome: 'DJ & Banda' },
                { id: 'foto_video', nome: 'Foto & Vídeo' }
              ];
              return (
                <>
                  <div className="flex justify-center border-b border-stone-200 pb-3">
                    <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
                      {catsList.map((cat) => (
                        <button
                          key={cat.id}
                          onClick={() => setSelectedVendorCategory(cat.id)}
                          className={`px-3.5 py-2 text-[9px] sm:text-[10px] font-bold uppercase tracking-widest transition-all rounded ${
                            selectedVendorCategory === cat.id
                              ? 'bg-stone-900 text-white shadow-sm'
                              : 'text-stone-400 hover:text-stone-700 hover:bg-stone-100'
                          }`}
                        >
                          {cat.nome}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Dicas / Explicação Card */}
                  {(() => {
                    const activeCat = catsList.find(c => c.id === selectedVendorCategory);
                    const explanation = activeCat?.explicacao || 'Carregando dicas de planejamento...';
                    return (
                      <div className="max-w-3xl mx-auto w-full bg-white border border-stone-200/60 p-6 sm:p-8 rounded-xl shadow-xs space-y-4">
                        <div className="flex items-center gap-2 text-stone-450 border-b border-stone-100 pb-3">
                          <span className="text-[9px] font-extrabold tracking-widest uppercase font-sans">Como Escolher & Planejar</span>
                          <span className="text-stone-300">•</span>
                          <span className="font-serif-editorial italic text-xs capitalize text-stone-600">{activeCat?.nome || selectedVendorCategory}</span>
                        </div>
                        <p className="text-stone-750 font-sans text-xs sm:text-sm leading-relaxed whitespace-pre-line font-light">
                          {explanation}
                        </p>
                      </div>
                    );
                  })()}

                  {/* Fornecedores Recomendados List */}
                  <div className="space-y-6 max-w-4xl mx-auto w-full">
                    <div className="text-center sm:text-left border-b border-stone-200 pb-2">
                      <h3 className="font-serif-editorial text-xl sm:text-2xl text-stone-900 font-light tracking-wide">
                        Fornecedores Recomendados
                      </h3>
                    </div>

                    {(() => {
                      const filteredVendors = fornecedores.filter(f => f.categoriaId === selectedVendorCategory);
                      if (filteredVendors.length === 0) {
                        return (
                          <div className="text-center py-16 border border-dashed border-stone-200 rounded-xl bg-stone-50/50 text-stone-450 font-serif-editorial">
                            <p className="text-sm">Nenhum fornecedor cadastrado nesta categoria ainda.</p>
                          </div>
                        );
                      }
                      return (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                          {filteredVendors.map((vendor) => (
                            <div 
                              key={vendor.id}
                              className="bg-white border border-stone-200 rounded-xl p-6 shadow-xs flex flex-col justify-between space-y-4 hover:shadow-md transition-all duration-300"
                            >
                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <h4 className="font-serif-editorial text-lg text-stone-900 font-medium tracking-wide">
                                    {vendor.nome}
                                  </h4>
                                  {vendor.destaque && (
                                    <span className="text-[8px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200/50 px-2 py-0.5 rounded">
                                      ★ Recomendado
                                    </span>
                                  )}
                                </div>
                                <span className="text-[9px] font-mono tracking-widest text-stone-400 block uppercase">
                                  Cidade: {vendor.cidade || 'Não informada'}
                                </span>
                                <p className="text-stone-550 text-xs leading-relaxed font-light whitespace-pre-line">
                                  {vendor.descricao}
                                </p>
                              </div>

                              <div className="pt-4 border-t border-stone-100 flex items-center justify-between text-xs text-stone-500 font-sans">
                                <div className="flex flex-col">
                                  <span className="text-[9px] uppercase tracking-wider text-stone-400 font-bold">Contato</span>
                                  <span className="font-mono text-stone-850 font-medium text-[11px] mt-0.5">{vendor.contato}</span>
                                </div>

                                <div className="flex items-center gap-3">
                                  {vendor.link_instagram && (
                                    <a 
                                      href={vendor.link_instagram.startsWith('http') ? vendor.link_instagram : `https://instagram.com/${vendor.link_instagram.replace('@', '')}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="w-7 h-7 bg-stone-50 hover:bg-stone-100 text-stone-600 hover:text-stone-900 border border-stone-200 rounded-full flex items-center justify-center transition-all"
                                      title="Instagram"
                                    >
                                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                                        <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                                        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37zM17.5 6.5h.01" />
                                      </svg>
                                    </a>
                                  )}
                                  {vendor.link_web && (
                                    <a 
                                      href={vendor.link_web.startsWith('http') ? vendor.link_web : `https://${vendor.link_web}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="w-7 h-7 bg-stone-50 hover:bg-stone-100 text-stone-600 hover:text-stone-900 border border-stone-200 rounded-full flex items-center justify-center transition-all"
                                      title="Website"
                                    >
                                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                                        <circle cx="12" cy="12" r="10" />
                                        <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20" />
                                      </svg>
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                </>
              );
            })()}
          </div>
        )}

        {/* Aba 2: Admin Dashboard */}
        {activeTab === 'admin' && (
          !isAdminAuthenticated ? (
            <div className="flex-grow flex items-center justify-center py-12 px-4 animate-scale-in">
              <div className="bg-stone-900 border border-stone-850 text-white rounded-xl shadow-2xl max-w-sm w-full p-8 relative overflow-hidden">
                {/* Visual decoration overlay */}
                <div className="absolute inset-0 bg-[radial-gradient(#333_1px,transparent_1px)] [background-size:20px_20px] opacity-25"></div>
                
                <div className="relative z-10 space-y-6">
                  <div className="text-center">
                    <div className="w-10 h-10 bg-white/10 rounded flex items-center justify-center font-serif text-white font-light text-sm tracking-widest shadow-sm mx-auto mb-3">
                      W
                    </div>
                    <span className="text-[9px] font-bold tracking-widest uppercase text-stone-400">Acesso Restrito</span>
                    <h3 className="font-serif-editorial text-2xl text-white font-light mt-1">Painel do Fotógrafo</h3>
                    <p className="text-[10px] text-stone-400 mt-1 uppercase tracking-widest">Identifique-se para gerenciar galerias</p>
                  </div>

                  {adminLoginError && (
                    <div className="bg-red-950/80 border border-red-800 text-red-300 text-[10px] px-3.5 py-2.5 rounded-lg text-center font-semibold">
                      {adminLoginError}
                    </div>
                  )}

                  <form onSubmit={handleAdminLoginSubmit} className="space-y-4 pt-1">
                    <div>
                      <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-400 mb-1.5">E-mail do Admin</label>
                      <input
                        type="email"
                        required
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        placeholder="admin@wilksonfotografias.com.br"
                        className="w-full px-3.5 py-2.5 border border-stone-800 rounded-lg text-xs font-sans focus:outline-none focus:border-white bg-stone-950/80 text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-400 mb-1.5">Senha Administrativa</label>
                      <input
                        type="password"
                        required
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="••••••"
                        className="w-full px-3.5 py-2.5 border border-stone-800 rounded-lg text-xs font-sans focus:outline-none focus:border-white bg-stone-950/80 text-white"
                      />
                    </div>

                    <button
                      type="submit"
                      className="w-full py-3 bg-white hover:bg-stone-100 text-stone-900 font-sans text-xs font-bold uppercase tracking-widest rounded transition-all shadow-md mt-2"
                    >
                      Acessar Painel
                    </button>
                  </form>
                </div>
              </div>
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="w-full max-w-5xl mx-auto py-24 flex flex-col items-center justify-center text-stone-500 gap-3">
                  <div className="w-7 h-7 border-2 border-stone-300 border-t-stone-800 rounded-full animate-spin" />
                  <span className="text-[11px] uppercase tracking-widest font-semibold">Carregando Painel Admin...</span>
                </div>
              }
            >
              <AdminDashboard
                clientes={clientes}
                eventos={eventos}
                selecoes={selecoes}
                portfolio={portfolio}
                realWeddings={realWeddings}
                blogPosts={blogPosts}
                onAddCliente={handleAddCliente}
                onDeleteCliente={handleDeleteCliente}
                onMergeDuplicateClients={handleMergeDuplicateClients}
                onAddEvento={handleAddEvento}
                onUpdateEvento={handleUpdateEvento}
                onAssociateClientToEvent={handleAssociateClientToEvent}
                onBatchImportFormaturaClients={handleBatchImportFormaturaClients}
                onSplitMergedSiblingsInTurma={handleSplitMergedSiblingsInTurma}
                onMigrateTurmaVisiveisToChunks={handleMigrateTurmaVisiveisToChunks}
                onSelectEventUpload={triggerEventUpload}
                onSelectEventView={triggerEventView}
                onConfirmPayment={handleConfirmPayment}
                onSyncMercadoPagoPayments={handleSyncMercadoPagoPayments}
                onDeleteEvento={handleDeleteEvento}
                onPurgeEventStorage={handlePurgeEventStorage}
                onMigrateEventToChunks={handleMigrateEventToChunks}
                onIndexEventFaces={handleIndexEventFaces}
                onClearEventFaces={handleClearEventFaces}
                onImportGalleriesIntoTurma={handleImportGalleriesIntoTurma}
                onUploadClientReferenceFace={handleUploadClientReferenceFace}
                onUpdateTurmaClientData={handleUpdateTurmaClientData}
                onUpdateTurmaGeneralPhotos={handleUpdateTurmaGeneralPhotos}
                onSaveTurmaDistribution={handleSaveTurmaDistribution}
                onReopenEvento={handleReopenEvento}
                onReopenAlbum={handleReopenAlbum}
                onToggleClientLockedPhotos={handleToggleClientLockedPhotos}
                onAddPortfolioPhoto={handleAddPortfolioPhoto}
                onDeletePortfolioPhoto={handleDeletePortfolioPhoto}
                onLogout={handleAdminLogout}
                onSetEventCover={handleSetEventCover}
                onDeleteEventPhoto={handleDeleteEventPhoto}
                onUpdatePhotoCategory={handleUpdatePhotoCategory}
                onBulkUpdatePhotosCategory={handleBulkUpdatePhotosCategory}
                onSetPortfolioCover={handleSetPortfolioCover}
                onAddRealWedding={handleAddRealWedding}
                onDeleteRealWedding={handleDeleteRealWedding}
                onAddBlogPost={handleAddBlogPost}
                onDeleteBlogPost={handleDeleteBlogPost}
                onSetPortfolioBanner={handleSetPortfolioBanner}
                onUnassociateClient={handleUnassociateClient}
                onUpdateClientSelectionLimit={handleUpdateClientSelectionLimit}
                onUpdateClientAlbumLimit={handleUpdateClientAlbumLimit}
                onUpdateClientSelectionExtras={handleUpdateClientSelectionExtras}
                contato={{ ...contato, ...privateIntegrations }}
                onSaveContato={handleSaveContato}
                onUpdatePortfolioPhoto={handleUpdatePortfolioPhoto}
                siteAbout={siteAbout}
                onSaveSiteAbout={handleSaveSiteAbout}
                siteServices={siteServices}
                onSaveSiteService={handleSaveSiteService}
                onDeleteSiteService={handleDeleteSiteService}
                siteTestimonials={siteTestimonials}
                onSaveSiteTestimonial={handleSaveSiteTestimonial}
                onDeleteSiteTestimonial={handleDeleteSiteTestimonial}
                portfolioCategories={portfolioCategories}
                onSavePortfolioCategories={handleSavePortfolioCategories}
                templateMensagem={templateMensagem}
                onSaveTemplateMensagem={handleSaveTemplateMensagem}
                templateAutocadastro={templateAutocadastro}
                onSaveTemplateAutocadastro={handleSaveTemplateAutocadastro}
                categoriasFornecedores={categoriasFornecedores}
                fornecedores={fornecedores}
                onSaveCategoryExplanation={handleSaveCategoryExplanation}
                onAddVendor={handleAddVendor}
                onUpdateVendor={handleUpdateVendor}
                onDeleteVendor={handleDeleteVendor}
                onAddCategoryFornecedor={handleAddCategoryFornecedor}
                onDeleteCategoryFornecedor={handleDeleteCategoryFornecedor}
                categoriasGaleria={categoriasGaleria}
                onSaveCategoriasGaleria={handleSaveCategoriasGaleria}
                activityLogs={activityLogs}
                onDeleteActivityLog={handleDeleteActivityLog}
                onClearAllActivityLogs={handleClearAllActivityLogs}
                isAdminDataLoading={isAdminDataLoading && eventos.length === 0}
                onEnsureEventPhotosLoaded={ensureEventPhotosLoaded}
              />
            </Suspense>
          )
        )}

        {/* Aba 3: Upload Queue Uploader Específico */}
        {activeTab === 'uploader' && activeEvent && (
          <div className="w-full flex flex-col items-center justify-center py-6 animate-scale-in">
            <div className="w-full max-w-2xl bg-white border border-stone-200 border-b-0 rounded-t-xl px-6 py-4 flex items-center justify-between">
              <div>
                <span className="text-[9px] uppercase tracking-widest text-stone-400 font-bold">Upload Ativo</span>
                <h3 className="font-serif-editorial text-lg text-stone-900 mt-0.5">{activeEvent.titulo}</h3>
              </div>
              <button
                onClick={() => setActiveTab('admin')}
                className="px-4 py-1.5 border border-stone-200 hover:bg-stone-50 text-stone-600 hover:text-stone-950 rounded text-[9px] font-bold uppercase tracking-widest transition-all"
              >
                Voltar ao Painel
              </button>
            </div>
            
            <Suspense
              fallback={
                <div className="w-full max-w-2xl bg-white border border-stone-200 rounded-b-xl py-16 flex flex-col items-center justify-center text-stone-500 gap-3">
                  <div className="w-6 h-6 border-2 border-stone-300 border-t-stone-800 rounded-full animate-spin" />
                  <span className="text-[11px] uppercase tracking-widest font-semibold">Carregando módulo de upload...</span>
                </div>
              }
            >
              <UploadQueue
                eventId={activeEvent.id}
                categories={activeEvent.categorias_fotos || ['Destaques', 'Preparativos', 'Cerimônia', 'Recepção']}
                existingPhotos={activeEvent.fotos || []}
                isTurmaMode={Boolean(activeEvent.modo_turma)}
                turmaClients={clientes}
                linkedClientIds={activeEvent.clientes_permitidos || []}
                onCreateClient={handleAddCliente}
                onAssignTurmaPhotosBatch={(payload) => handleAssignTurmaPhotosBatch(activeEvent.id, payload)}
                onUploadSuccess={handleUploadSuccess}
                onSaveFaceDescriptors={(entriesMap) => handleSaveFaceDescriptorsBatch(activeEvent.id, entriesMap)}
                onFinished={() => setActiveTab('admin')}
              />
            </Suspense>
          </div>
        )}

      </main>

      {/* Modals rendered at root to avoid stacking context/scrolling issues */}
      {lightboxIndex !== null && filteredPortfolio[lightboxIndex] && (
        <div 
          className="fixed inset-0 bg-stone-950/95 z-[99999] flex items-center justify-center p-4 backdrop-blur-md animate-fade-in"
          onClick={() => setLightboxIndex(null)}
        >
          {/* Botão Fechar */}
          <button
            aria-label="Fechar visualização"
            onClick={() => setLightboxIndex(null)}
            className="absolute top-2 sm:top-4 right-2 sm:right-4 text-white hover:text-stone-300 focus:outline-none p-1.5 sm:p-2 bg-stone-900/30 hover:bg-stone-900/60 rounded-full transition-all z-10"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"/>
            </svg>
          </button>

          {/* Imagem Principal */}
          <div className="relative max-w-4xl max-h-[80vh] flex items-center justify-center p-2" onClick={(e) => e.stopPropagation()}>
            <img
              src={filteredPortfolio[lightboxIndex].url}
              alt={filteredPortfolio[lightboxIndex].name}
              className="max-w-full max-h-[80vh] object-contain rounded shadow-2xl"
            />
            
            {/* Botão Anterior */}
            <button
              aria-label="Foto anterior"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex((prev) => (prev > 0 ? prev - 1 : filteredPortfolio.length - 1));
              }}
              className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 text-white hover:text-stone-300 focus:outline-none p-1.5 sm:p-2 bg-stone-900/30 hover:bg-stone-900/70 rounded-full transition-all"
            >
              <svg className="w-5 h-5 sm:w-6 sm:h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7"/>
              </svg>
            </button>

            {/* Botão Próximo */}
            <button
              aria-label="Próxima foto"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex((prev) => (prev < filteredPortfolio.length - 1 ? prev + 1 : 0));
              }}
              className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 text-white hover:text-stone-300 focus:outline-none p-1.5 sm:p-2 bg-stone-900/30 hover:bg-stone-900/70 rounded-full transition-all"
            >
              <svg className="w-5 h-5 sm:w-6 sm:h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/>
              </svg>
            </button>
          </div>
        </div>
      )}

      {showClientLogin && (
        <div 
          className="fixed inset-0 bg-stone-950/70 z-[99999] flex items-center justify-center p-4 backdrop-blur-sm"
          onClick={() => {
            setShowClientLogin(false);
            setLoginError('');
          }}
        >
          <div 
            className="bg-white border border-stone-200 rounded-xl shadow-xl max-w-sm w-full p-6 animate-scale-in relative"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Botão Fechar */}
            <button
              onClick={() => {
                setShowClientLogin(false);
                setLoginError('');
              }}
              className="absolute top-4 right-4 text-stone-400 hover:text-stone-700"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"/>
              </svg>
            </button>

            <div className="space-y-4">
              <div className="text-center">
                <span className="text-[10px] font-bold tracking-widest uppercase text-stone-400">Área do Cliente</span>
                <h3 className="font-serif-editorial text-xl text-stone-900 mt-1">Seleção de Fotos</h3>
                <p className="text-[11px] text-stone-500 mt-1 leading-relaxed">
                  {clientModalTab === 'login'
                    ? 'Use o mesmo e-mail cadastrado pelo fotógrafo para acessar sua galeria.'
                    : clientModalTab === 'recovery'
                      ? 'Informe seu e-mail cadastrado para receber seus dados de acesso e o link da galeria.'
                      : 'Cadastre-se rapidamente com o código da galeria enviado pelo fotógrafo.'}
                </p>
              </div>

              {/* Seletor de Abas (Entrar / Autocadastro / Recuperar) */}
              <div className="flex border border-stone-200 rounded-lg p-0.5 bg-stone-100/60 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => { setClientModalTab('login'); setLoginError(''); setRecoveryFeedback(null); }}
                  className={`flex-1 py-1.5 rounded-md transition-all text-center text-[10px] font-bold uppercase tracking-wider ${
                    clientModalTab === 'login'
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  Já tenho acesso
                </button>
                <button
                  type="button"
                  onClick={() => { setClientModalTab('register'); setLoginError(''); setRecoveryFeedback(null); }}
                  className={`flex-1 py-1.5 rounded-md transition-all text-center text-[10px] font-bold uppercase tracking-wider ${
                    clientModalTab === 'register'
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  Novo Cadastro
                </button>
              </div>

              {loginError && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-[11px] px-3 py-2.5 rounded-lg text-center font-medium leading-relaxed">
                  {loginError}
                </div>
              )}

              {clientModalTab === 'login' ? (
                <form onSubmit={handleGeneralLogin} className="space-y-3 pt-1">
                  <div>
                    <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1.5">
                      E-mail cadastrado pelo fotógrafo
                    </label>
                    <input
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="seu-email@exemplo.com"
                      className="w-full px-3 py-2.5 border border-stone-200 rounded-lg text-xs font-sans focus:outline-none focus:border-stone-900 bg-stone-50/50"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500">
                        Senha (apenas se solicitada)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setRecoveryEmail(loginEmail);
                          setRecoveryFeedback(null);
                          setLoginError('');
                          setClientModalTab('recovery');
                        }}
                        className="text-[10px] font-semibold text-stone-600 hover:text-stone-900 underline"
                      >
                        Esqueci minha senha
                      </button>
                    </div>
                    <input
                      type="password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Deixe vazio se sua galeria não usa senha"
                      className="w-full px-3 py-2.5 border border-stone-200 rounded-lg text-xs font-sans focus:outline-none focus:border-stone-900 bg-stone-50/50"
                    />
                    <p className="text-[10px] text-stone-400 mt-1">
                      Muitas galerias abrem apenas com o e-mail. Só digite senha se você recebeu uma senha do fotógrafo.
                    </p>
                  </div>

                  <button
                    type="submit"
                    className="w-full min-h-[44px] py-2.5 bg-stone-900 hover:bg-stone-800 text-white font-sans text-xs font-bold uppercase tracking-widest rounded-lg transition-all shadow mt-2"
                  >
                    Entrar na Seleção
                  </button>

                  {/* Ajuda caso não reconheça o e-mail */}
                  <div className="pt-2 border-t border-stone-100 text-center space-y-1.5">
                    <p className="text-[10px] text-stone-500 leading-relaxed">
                      Não reconhece o e-mail cadastrado ou não consegue entrar?
                    </p>
                    {buildWhatsAppQuoteUrl(contato, 'Olá, Wilkson! Preciso de ajuda para acessar minha galeria na Área do Cliente.') && (
                      <a
                        href={buildWhatsAppQuoteUrl(contato, 'Olá, Wilkson! Preciso de ajuda para acessar minha galeria na Área do Cliente.')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 hover:text-emerald-900 underline"
                      >
                        Falar com o fotógrafo no WhatsApp
                      </a>
                    )}
                  </div>
                </form>
              ) : clientModalTab === 'recovery' ? (
                <form onSubmit={handleClientPasswordRecovery} className="space-y-3 pt-1">
                  <div>
                    <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1.5">
                      E-mail cadastrado pelo fotógrafo
                    </label>
                    <input
                      type="email"
                      required
                      value={recoveryEmail}
                      onChange={(e) => setRecoveryEmail(e.target.value)}
                      placeholder="seu-email@exemplo.com"
                      className="w-full px-3 py-2.5 border border-stone-200 rounded-lg text-xs font-sans focus:outline-none focus:border-stone-900 bg-stone-50/50"
                    />
                  </div>

                  {recoveryFeedback && (
                    <div
                      className={`text-[11px] px-3 py-2.5 rounded-lg border leading-relaxed ${
                        recoveryFeedback.ok
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-red-50 border-red-200 text-red-700'
                      }`}
                    >
                      {recoveryFeedback.message}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={recoveryLoading}
                    className="w-full min-h-[44px] py-2.5 bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white font-sans text-xs font-bold uppercase tracking-widest rounded-lg transition-all shadow"
                  >
                    {recoveryLoading ? 'Enviando...' : 'Enviar dados de acesso por e-mail'}
                  </button>

                  <div className="flex items-center justify-between pt-2 text-[10px]">
                    <button
                      type="button"
                      onClick={() => { setClientModalTab('login'); setRecoveryFeedback(null); }}
                      className="text-stone-600 hover:text-stone-900 underline font-semibold"
                    >
                      ← Voltar ao login
                    </button>
                    {buildWhatsAppQuoteUrl(contato, 'Olá, Wilkson! Esqueci meu e-mail ou senha de acesso à galeria.') && (
                      <a
                        href={buildWhatsAppQuoteUrl(contato, 'Olá, Wilkson! Esqueci meu e-mail ou senha de acesso à galeria.')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-700 hover:text-emerald-900 underline font-semibold"
                      >
                        Ajuda no WhatsApp
                      </a>
                    )}
                  </div>
                </form>
              ) : (
                <form onSubmit={handleGeneralRegister} className="space-y-2.5 pt-1">
                  <div>
                    <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1">Nome Completo</label>
                    <input
                      type="text"
                      required
                      value={registerNome}
                      onChange={(e) => setRegisterNome(e.target.value)}
                      placeholder="Ex: Amanda Silva"
                      className="w-full px-3 py-1.5 border border-stone-200 rounded-lg text-xs font-sans focus:outline-none focus:border-stone-900 bg-stone-50/50"
                    />
                  </div>

                  <div>
                    <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1">E-mail</label>
                    <input
                      type="email"
                      required
                      value={registerEmail}
                      onChange={(e) => setRegisterEmail(e.target.value)}
                      placeholder="seu-email@exemplo.com"
                      className="w-full px-3 py-1.5 border border-stone-200 rounded-lg text-xs font-sans focus:outline-none focus:border-stone-900 bg-stone-50/50"
                    />
                  </div>

                  <div>
                    <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1">Telefone / WhatsApp</label>
                    <input
                      type="text"
                      required
                      value={registerTelefone}
                      onChange={(e) => setRegisterTelefone(e.target.value)}
                      placeholder="(99) 99999-9999"
                      className="w-full px-3 py-1.5 border border-stone-200 rounded-lg text-xs font-sans focus:outline-none focus:border-stone-900 bg-stone-50/50"
                    />
                  </div>

                  <div>
                    <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1">Código da Galeria / Evento</label>
                    <input
                      type="text"
                      required
                      value={registerGalleryToken}
                      onChange={(e) => setRegisterGalleryToken(e.target.value)}
                      placeholder="Ex: casamento-rafaela-augusto"
                      className="w-full px-3 py-1.5 border border-stone-200 rounded-lg text-xs font-sans focus:outline-none focus:border-stone-900 bg-stone-50/50"
                    />
                    <p className="text-[9px] text-stone-400 mt-1">Insira o código ou token que você recebeu do fotógrafo.</p>
                  </div>

                  <button
                    type="submit"
                    className="w-full py-2.5 bg-stone-900 hover:bg-stone-850 text-white font-sans text-xs font-bold uppercase tracking-widest rounded transition-all shadow mt-2"
                  >
                    Cadastrar e Escolher Fotos
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Footer Fale Conosco Dinâmico (Estilo Revista) */}
      {activeTab !== 'admin' && activeTab !== 'uploader' && (
        <footer className="bg-stone-950 text-stone-300 py-12 px-6 border-t border-stone-850">
          <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-8">
            {/* Coluna 1: Sobre */}
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 bg-white text-stone-950 rounded flex items-center justify-center font-serif text-xs font-bold tracking-widest">
                  W
                </div>
                <span className="font-sans text-xs font-light tracking-[0.3em] text-white uppercase">WILKSON FOTOGRAFIAS</span>
              </div>
              <p className="text-[11px] text-stone-400 leading-relaxed font-light">
                Especializado em registrar a essência, o amor e os momentos mais felizes de casamentos, ensaios e momentos marcantes.
              </p>
            </div>

            {/* Coluna 2: Navegação Rápida */}
            <div className="space-y-3">
              <h4 className="text-[10px] font-bold uppercase tracking-widest text-white">Navegação</h4>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-stone-400 font-light">
                <button type="button" onClick={() => navigateToPath('/', 'client')} className="text-left hover:text-white transition-colors">Portfólio</button>
                {showAboutNav && (
                  <button type="button" onClick={() => navigateToPath('/sobre', 'sobre')} className="text-left hover:text-white transition-colors">Sobre</button>
                )}
                {showServicesNav && (
                  <button type="button" onClick={() => navigateToPath('/servicos', 'servicos')} className="text-left hover:text-white transition-colors">Serviços</button>
                )}
                <button type="button" onClick={() => navigateToPath('/historias', 'real-weddings')} className="text-left hover:text-white transition-colors">Histórias</button>
                <button type="button" onClick={() => navigateToPath('/dicas', 'blog')} className="text-left hover:text-white transition-colors">Dicas</button>
                {showVendorsNav && (
                  <button type="button" onClick={() => navigateToPath('/fornecedores', 'fornecedores')} className="text-left hover:text-white transition-colors">Fornecedores</button>
                )}
                <button type="button" onClick={() => { setShowClientLogin(true); }} className="text-left hover:text-white transition-colors">Área do Cliente</button>
              </div>
            </div>

            {/* Coluna 3: Fale Conosco */}
            <div className="space-y-3">
              <h4 className="text-[10px] font-bold uppercase tracking-widest text-white">Fale Conosco</h4>
              <ul className="space-y-2.5 text-[11px] text-stone-400 font-light">
                {contato.telefone && <li>📞 {contato.telefone}</li>}
                {contato.email && <li>✉️ <a href={`mailto:${contato.email}`} className="hover:text-white transition-colors">{contato.email}</a></li>}
                {contato.endereco && <li>📍 {contato.endereco}</li>}
                <li className="flex gap-2 pt-2.5">
                  {contato.whatsapp && (
                    <a 
                      href={`https://wa.me/${contato.whatsapp.replace(/\D/g, '')}`} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 bg-emerald-950 text-emerald-300 border border-emerald-800 rounded text-[9px] font-bold uppercase tracking-wider hover:bg-emerald-900 transition-colors inline-flex items-center gap-1"
                    >
                      💬 WhatsApp
                    </a>
                  )}
                  {contato.instagram && (
                    <a 
                      href={`https://instagram.com/${contato.instagram.replace('@', '')}`} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 bg-stone-900 text-stone-200 border border-stone-850 rounded text-[9px] font-bold uppercase tracking-wider hover:bg-stone-800 transition-colors inline-flex items-center gap-1"
                    >
                      📷 Instagram
                    </a>
                  )}
                </li>
              </ul>
            </div>
          </div>

          <div className="max-w-6xl mx-auto border-t border-stone-900 mt-8 pt-6 text-center text-[9px] text-stone-400 uppercase tracking-widest">
            &copy; {new Date().getFullYear()} Wilkson Fotografias &bull; Imperatriz/MA &bull; Todos os direitos reservados.
          </div>
        </footer>
      )}

      {/* Botão flutuante de WhatsApp no mobile (oculto no Admin / Uploader) */}
      {activeTab !== 'admin' && activeTab !== 'uploader' && (
        <FloatingWhatsAppButton contato={contato} />
      )}
    </div>
  );
}

function ClientAccessPortal({ event, initialClient = null, onCheckEmail, onAccessSuccess, onBack, onAddCliente, onAssociateClientToEvent, onLogRegister }) {
  const allowAutoRegister = event?.permitir_auto_cadastro !== false;
  const [tab, setTab] = useState(initialClient ? 'login' : (allowAutoRegister ? 'register' : 'login')); // 'register' | 'login'
  const [email, setEmail] = useState(initialClient?.email || '');
  const [name, setName] = useState(initialClient?.nome || '');
  const [phone, setPhone] = useState(initialClient?.telefone || '');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState(initialClient ? 'password' : 'form'); // 'form' | 'password'
  const [matchedClient, setMatchedClient] = useState(initialClient || null);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (initialClient) {
      setEmail(initialClient.email || '');
      setName(initialClient.nome || '');
      setPhone(initialClient.telefone || '');
      setMatchedClient(initialClient);
      setTab('login');
      setStep('password');
    }
  }, [initialClient]);

  // Formatação automática amigável para telefone brasileiro (XX) XXXXX-XXXX
  const handlePhoneChange = (val) => {
    const raw = val.replace(/\D/g, '');
    let formatted = raw;
    if (raw.length > 2 && raw.length <= 6) {
      formatted = `(${raw.slice(0, 2)}) ${raw.slice(2)}`;
    } else if (raw.length > 6 && raw.length <= 10) {
      formatted = `(${raw.slice(0, 2)}) ${raw.slice(2, 6)}-${raw.slice(6)}`;
    } else if (raw.length > 10) {
      formatted = `(${raw.slice(0, 2)}) ${raw.slice(2, 7)}-${raw.slice(7, 11)}`;
    }
    setPhone(formatted);
  };

  // Submissão do Autocadastro Rápido (Nome, E-mail, Telefone)
  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!name.trim() || !email.trim() || !phone.trim()) {
      setError('Por favor, preencha todos os campos obrigatórios (Nome, E-mail e Telefone).');
      return;
    }

    if (event.acesso_restrito && !password.trim()) {
      setError('Esta galeria exige uma senha. Por favor, defina sua senha de acesso.');
      return;
    }

    setIsSubmitting(true);
    try {
      const trimmedEmail = email.trim().toLowerCase();

      // 1. Verifica se já existe um cliente com este e-mail OU telefone (evita cadastros repetidos)
      const existingClient = await onCheckEmail(trimmedEmail, phone.trim());
      if (existingClient) {
        // Já possui cadastro no sistema
        onAssociateClientToEvent(event.id, existingClient.id);

        if (event.acesso_restrito) {
          setMatchedClient(existingClient);
          setTab('login');
          setStep('password');
          setError('Seu e-mail já está cadastrado. Digite sua senha de acesso para continuar.');
          return;
        } else {
          onAccessSuccess(existingClient);
          return;
        }
      }

      // 2. Criação do novo cliente
      const newClient = onAddCliente({
        nome: name.trim(),
        email: trimmedEmail,
        telefone: phone.trim(),
        senha: event.acesso_restrito ? password.trim() : '',
        origem: 'autocadastro',
        createdAt: new Date().toISOString()
      });

      if (newClient && newClient.id) {
        onAssociateClientToEvent(event.id, newClient.id);
        if (onLogRegister) onLogRegister(newClient);
        onAccessSuccess(newClient);
      } else {
        setError('Não foi possível concluir o cadastro. Tente novamente.');
      }
    } catch (err) {
      console.error("[PORTAL REGISTER ERROR]", err);
      setError('Erro ao realizar cadastro: ' + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Submissão de Login para quem já tem cadastro
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!email.trim()) return;

    const trimmedEmail = email.trim().toLowerCase();
    setIsSubmitting(true);

    try {
      const foundClient = await onCheckEmail(trimmedEmail);

      if (foundClient) {
        setMatchedClient(foundClient);
        const isPermitted = (event.clientes_permitidos || []).includes(foundClient.id) || event.id_cliente === foundClient.id;

        if (isPermitted || allowAutoRegister) {
          if (!isPermitted) {
            onAssociateClientToEvent(event.id, foundClient.id);
          }

          if (event.acesso_restrito) {
            setStep('password');
          } else {
            onAccessSuccess(foundClient);
          }
        } else {
          setError('Este e-mail não tem permissão para acessar esta galeria. Solicite liberação ao fotógrafo.');
        }
      } else {
        if (allowAutoRegister) {
          setTab('register');
          setError('E-mail não encontrado. Preencha seus dados para criar seu acesso.');
        } else {
          setError('E-mail não cadastrado para esta galeria. Entre em contato com o fotógrafo.');
        }
      }
    } catch (err) {
      console.error("[PORTAL LOGIN SUBMIT ERROR]", err);
      setError('Erro ao validar acesso. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Submissão de Senha (quando o evento é restrito por senha)
  const handlePasswordSubmit = (e) => {
    e.preventDefault();
    setError('');

    if (!matchedClient) return;

    const passwordMatch = String(matchedClient.senha || '').trim() === String(password || '').trim();

    if (passwordMatch) {
      onAccessSuccess(matchedClient);
    } else {
      setError('Senha de acesso incorreta. Verifique e tente novamente.');
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex flex-col justify-between text-stone-900 font-sans selection:bg-stone-200">
      {/* Top Header Mode indicator */}
      <div className="bg-stone-100 border-b border-stone-200 px-6 py-2.5 flex items-center justify-between text-xs text-stone-500">
        <span className="font-medium">Galeria &bull; <strong className="text-stone-700">{event.titulo}</strong></span>
        <button onClick={onBack} className="underline hover:text-stone-900 font-bold uppercase tracking-wider text-[10px]">
          [ Voltar para Portfólio ]
        </button>
      </div>

      <div className="flex-grow flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white border border-stone-200 shadow-xl rounded-2xl overflow-hidden animate-scale-in">
          {/* Decorative Cover Header */}
          <div className="relative h-28 bg-stone-900 flex flex-col items-center justify-center text-center px-4">
            <div className="absolute inset-0 bg-[url('https://images.unsplash.com/photo-1519741497674-611481863552?q=80&w=600')] bg-cover bg-center brightness-[0.35]" />
            <span className="relative z-10 text-[9px] font-bold uppercase tracking-[0.25em] text-stone-300">Seleção de Fotos</span>
            <h2 className="relative z-10 font-serif-editorial text-lg text-white font-normal mt-0.5 truncate max-w-xs">{event.titulo}</h2>
          </div>

          <div className="p-6 sm:p-8 space-y-4">
            {step === 'password' ? (
              /* Passo de Verificação de Senha */
              <form onSubmit={handlePasswordSubmit} className="space-y-4">
                <div className="text-center">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Segurança</span>
                  <h3 className="font-serif-editorial text-xl font-normal text-stone-850 mt-1">Galeria Restrita</h3>
                  <p className="text-xs text-stone-400 mt-1">
                    Olá, <strong>{matchedClient?.nome}</strong>! Digite sua senha para entrar.
                  </p>
                </div>

                {error && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-semibold text-red-650 text-center animate-fade-in">
                    {error}
                  </div>
                )}

                <div>
                  <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1.5">
                    Senha de Acesso
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Digite sua senha"
                    className="w-full px-4 py-2 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-stone-900 bg-stone-50/30"
                  />
                </div>

                <div className="flex gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => { setStep('form'); setPassword(''); setError(''); }}
                    className="w-1/3 py-2.5 border border-stone-200 hover:bg-stone-50 text-stone-600 rounded-lg text-xs font-bold uppercase tracking-wider transition-all"
                  >
                    Voltar
                  </button>
                  <button
                    type="submit"
                    className="w-2/3 py-2.5 bg-stone-900 hover:bg-stone-850 text-white rounded-lg text-xs font-bold uppercase tracking-widest transition-all shadow"
                  >
                    Acessar Galeria
                  </button>
                </div>
              </form>
            ) : (
              /* Formulário Principal: Abas de Autocadastro e Já Sou Cadastrado */
              <>
                {/* Abas Alternáveis se o evento permitir autocadastro */}
                {allowAutoRegister && (
                  <div className="flex border border-stone-200 rounded-xl p-1 bg-stone-100/70 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => { setTab('register'); setError(''); }}
                      className={`flex-1 py-1.5 rounded-lg transition-all text-center text-[10px] font-bold uppercase tracking-wider ${
                        tab === 'register'
                          ? 'bg-white text-stone-900 shadow-xs'
                          : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      Autocadastro Rápido
                    </button>
                    <button
                      type="button"
                      onClick={() => { setTab('login'); setError(''); }}
                      className={`flex-1 py-1.5 rounded-lg transition-all text-center text-[10px] font-bold uppercase tracking-wider ${
                        tab === 'login'
                          ? 'bg-white text-stone-900 shadow-xs'
                          : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      Já sou cadastrado
                    </button>
                  </div>
                )}

                {error && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-semibold text-red-650 text-center animate-fade-in">
                    {error}
                  </div>
                )}

                {tab === 'register' && allowAutoRegister ? (
                  /* Formulário de Autocadastro Rápido */
                  <form onSubmit={handleRegisterSubmit} className="space-y-3 pt-1">
                    <div className="text-center mb-3">
                      <h3 className="font-serif-editorial text-lg text-stone-900">Cadastre-se para escolher suas fotos</h3>
                      <p className="text-[11px] text-stone-400 mt-1">Preencha seus dados rápidos para salvar suas escolhas de fotos.</p>
                    </div>

                    <div>
                      <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1">
                        Nome Completo *
                      </label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ex: Beatriz Martins"
                        className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-stone-900 bg-stone-50/30"
                      />
                    </div>

                    <div>
                      <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1">
                        E-mail *
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="seu-email@exemplo.com"
                        className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-stone-900 bg-stone-50/30"
                      />
                    </div>

                    <div>
                      <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1">
                        Telefone / WhatsApp *
                      </label>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => handlePhoneChange(e.target.value)}
                        placeholder="(11) 98888-7777"
                        className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-stone-900 bg-stone-50/30"
                      />
                    </div>

                    {event.acesso_restrito && (
                      <div>
                        <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1">
                          Definir Senha de Acesso *
                        </label>
                        <input
                          type="password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Crie sua senha"
                          className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-stone-900 bg-stone-50/30"
                        />
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 bg-stone-900 hover:bg-stone-850 disabled:bg-stone-400 text-white rounded-lg text-xs font-bold uppercase tracking-widest transition-all shadow mt-2 flex items-center justify-center gap-1.5"
                    >
                      {isSubmitting ? 'Cadastrando...' : 'Cadastrar e Escolher Fotos →'}
                    </button>

                    <div className="text-center pt-2">
                      <button
                        type="button"
                        onClick={() => { setTab('login'); setError(''); }}
                        className="text-[10px] text-stone-400 hover:text-stone-700 underline font-medium"
                      >
                        Já possui acesso? Entrar com e-mail
                      </button>
                    </div>
                  </form>
                ) : (
                  /* Formulário de Identificação / Login Existente */
                  <form onSubmit={handleLoginSubmit} className="space-y-3.5 pt-1">
                    <div className="text-center mb-3">
                      <h3 className="font-serif-editorial text-lg text-stone-900">Identifique-se</h3>
                      <p className="text-[11px] text-stone-400 mt-1">Informe seu e-mail para abrir a galeria e continuar suas escolhas.</p>
                    </div>

                    <div>
                      <label className="block text-[9px] font-bold uppercase tracking-widest text-stone-500 mb-1.5">
                        E-mail Cadastrado
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="seu-email@exemplo.com"
                        className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-stone-900 bg-stone-50/30"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 bg-stone-900 hover:bg-stone-850 disabled:bg-stone-400 text-white rounded-lg text-xs font-bold uppercase tracking-widest transition-all shadow mt-2 flex items-center justify-center gap-1.5"
                    >
                      {isSubmitting ? 'Verificando...' : 'Acessar Galeria →'}
                    </button>

                    {allowAutoRegister && (
                      <div className="text-center pt-2">
                        <button
                          type="button"
                          onClick={() => { setTab('register'); setError(''); }}
                          className="text-[10px] text-stone-400 hover:text-stone-700 underline font-medium"
                        >
                          Primeira vez aqui? Fazer autocadastro rápido
                        </button>
                      </div>
                    )}
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Footer Branding */}
      <div className="py-3 text-center text-[10px] text-stone-400 font-sans border-t border-stone-200/50">
        Wilkson Fotografias &copy; {new Date().getFullYear()} &bull; Todos os direitos reservados.
      </div>
    </div>
  );
}
