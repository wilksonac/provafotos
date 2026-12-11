import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { FixedSizeGrid as Grid } from 'react-window';
import PaymentModal from './PaymentModal';

// Helper centralizado para verificar se uma foto pertence a uma cena/pasta
const isPhotoInScene = (photo, scene) => {
  if (!photo) return false;
  if (scene === 'Todas') return true;
  if (scene === 'Individuais') return !!photo.isTurmaIndividual;
  if (scene === 'Grupo') return !!photo.isTurmaGeral;
  if (scene === 'Selecionadas') return !!photo.selecionada;
  if (scene === '★ Talvez') return !!photo.talvez;

  const sceneNorm = String(scene || '').trim().toLowerCase();
  const photoCenaNorm = String(photo.cena || '').trim().toLowerCase();

  // Destaques / Destaque
  if (sceneNorm === 'destaques' || sceneNorm === 'destaque') {
    return !!photo.destaque || photoCenaNorm === 'destaques' || photoCenaNorm === 'destaque';
  }

  // Geral
  if (sceneNorm === 'geral') {
    if (photoCenaNorm === 'geral') return true;
    if (!photoCenaNorm && !photo.destaque) return true;
    return false;
  }

  // Categorias específicas (case-insensitive e trimmed)
  return photoCenaNorm === sceneNorm;
};

// Gerador de fotos fictícias com semente única baseada no ID do evento.
// Isso garante que cada galeria nova tenha fotos totalmente distintas e exclusivas.
const generateMockPhotos = (count, eventId) => {
  return Array.from({ length: count }, (_, i) => ({
    id: `photo_${i}`,
    name: `FOTO_${(i + 1).toString().padStart(4, '0')}.jpg`,
    url_storage: `https://picsum.photos/seed/${eventId}_img_${i}/800/600`,
    selecionada: false,
    destaque: false,
    cena: ''
  }));
};

const GridCell = React.memo(({ columnIndex, rowIndex, style, data }) => {
  const { 
    photos, 
    columns, 
    columnWidth, 
    gap, 
    currentStatus, 
    handlePhotoClick,
    handleToggleMaybeClick,
    handleToggleCompare,
    comparePhotoIds,
    handleImageClick,
    marcaDaguaAtiva,
    marcaDaguaTexto,
    marcaDaguaOpacidade,
    marcaDaguaMiniaturas,
    marcaDaguaEstilo,
    isMobile,
    isAlbumMode,
    currentAlbumStatus,
    handleToggleAlbumClick
  } = data;
  
  const index = rowIndex * columns + columnIndex;
  
  if (index >= photos.length) return null;
  const photo = photos[index];

  const sidePadding = isMobile ? 8 : 32;
  const paddingLeft = columnIndex === 0 ? sidePadding : gap / 2;
  const paddingRight = columnIndex === columns - 1 ? sidePadding : gap / 2;
  
  const adjustedStyle = {
    ...style,
    paddingLeft,
    paddingRight,
    paddingBottom: gap,
    boxSizing: 'border-box'
  };

  const isSelected = photo.selecionada;
  const isInAlbum = !!photo.noAlbum;
  const isMaybe = !!photo.talvez;
  const isCompared = (comparePhotoIds || []).includes(photo.id);
  const hasComment = !!(photo.comentario && photo.comentario.trim());
  const isLocked = currentStatus !== 'ativa';
  const isAlbumLocked = currentAlbumStatus === 'finalizada';

  const handleHeartClick = (e) => {
    e.stopPropagation(); // Impede de abrir a foto no Lightbox
    handlePhotoClick(photo.id);
  };

  const handleAlbumBtnClick = (e) => {
    e.stopPropagation();
    if (handleToggleAlbumClick) handleToggleAlbumClick(photo.id);
  };

  const handleMaybeBtnClick = (e) => {
    e.stopPropagation();
    if (handleToggleMaybeClick) handleToggleMaybeClick(photo.id);
  };

  const handleCompareBtnClick = (e) => {
    e.stopPropagation();
    if (handleToggleCompare) handleToggleCompare(photo.id);
  };

  return (
    <div 
      style={adjustedStyle} 
      className="p-1"
      onClick={() => {
        console.log(`[GRID_CELL] Célula clicada no índice ${index}, abrindo Lightbox.`);
        handleImageClick(index); // Abre a foto no Lightbox
      }}
    >
      <div
        className={`group relative flex flex-col h-full bg-[#F5F4EE] overflow-hidden transition-all duration-350 cursor-pointer ${
          isAlbumMode
            ? isInAlbum
              ? 'ring-2 ring-amber-500 shadow-md'
              : 'hover:opacity-95'
            : isSelected
            ? 'ring-1 ring-stone-900'
            : 'hover:opacity-95'
        }`}
      >
        {/* Imagem */}
        <div className="relative w-full aspect-[4/3] flex-grow bg-stone-100 overflow-hidden select-none" style={{ WebkitTouchCallout: 'none' }}>
          <img
            src={photo.url_thumb || photo.url_storage}
            alt={photo.name}
            loading="lazy"
            draggable="false"
            className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03] pointer-events-none select-none protected-photo"
          />
          
          {/* Película invisível de proteção contra toque longo e salvamento mobile */}
          <div className="absolute inset-0 z-10 select-none" style={{ WebkitTouchCallout: 'none' }} />

          <div className="absolute inset-0 bg-black/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />

          {/* Marca D'água nas Miniaturas */}
          {marcaDaguaAtiva && marcaDaguaMiniaturas && (
            <div 
              className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden z-10"
              style={{ opacity: marcaDaguaOpacidade / 100 }}
            >
              {/* Linhas Cruzadas (SVG de acordo com o estilo selecionado) */}
              {marcaDaguaEstilo === 'media' ? (
                <svg className="absolute inset-0 w-full h-full text-white/35" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <line x1="0" y1="0" x2="100" y2="100" stroke="currentColor" strokeWidth="0.4" />
                  <line x1="100" y1="0" x2="0" y2="100" stroke="currentColor" strokeWidth="0.4" />
                  <line x1="0" y1="30" x2="70" y2="100" stroke="currentColor" strokeWidth="0.35" strokeDasharray="2, 2" />
                  <line x1="30" y1="0" x2="100" y2="70" stroke="currentColor" strokeWidth="0.35" strokeDasharray="2, 2" />
                  <line x1="100" y1="30" x2="30" y2="100" stroke="currentColor" strokeWidth="0.35" strokeDasharray="2, 2" />
                  <line x1="70" y1="0" x2="0" y2="70" stroke="currentColor" strokeWidth="0.35" strokeDasharray="2, 2" />
                </svg>
              ) : marcaDaguaEstilo === 'pesada' ? (
                <svg className="absolute inset-0 w-full h-full text-white/35" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <line x1="0" y1="0" x2="100" y2="100" stroke="currentColor" strokeWidth="0.4" />
                  <line x1="0" y1="25" x2="75" y2="100" stroke="currentColor" strokeWidth="0.3" />
                  <line x1="0" y1="50" x2="50" y2="100" stroke="currentColor" strokeWidth="0.3" />
                  <line x1="0" y1="75" x2="25" y2="100" stroke="currentColor" strokeWidth="0.3" />
                  <line x1="25" y1="0" x2="100" y2="75" stroke="currentColor" strokeWidth="0.3" />
                  <line x1="50" y1="0" x2="100" y2="50" stroke="currentColor" strokeWidth="0.3" />
                  <line x1="75" y1="0" x2="100" y2="25" stroke="currentColor" strokeWidth="0.3" />
                  <line x1="100" y1="0" x2="0" y2="100" stroke="currentColor" strokeWidth="0.4" />
                  <line x1="100" y1="25" x2="25" y2="100" stroke="currentColor" strokeWidth="0.3" />
                  <line x1="100" y1="50" x2="50" y2="100" stroke="currentColor" strokeWidth="0.3" />
                  <line x1="100" y1="75" x2="75" y2="100" stroke="currentColor" strokeWidth="0.3" />
                  <line x1="75" y1="0" x2="0" y2="75" stroke="currentColor" strokeWidth="0.3" />
                  <line x1="50" y1="0" x2="0" y2="50" stroke="currentColor" strokeWidth="0.3" />
                  <line x1="25" y1="0" x2="0" y2="25" stroke="currentColor" strokeWidth="0.3" />
                </svg>
              ) : (
                <svg className="absolute inset-0 w-full h-full text-white/35" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <line x1="0" y1="0" x2="100" y2="100" stroke="currentColor" strokeWidth="0.4" />
                  <line x1="100" y1="0" x2="0" y2="100" stroke="currentColor" strokeWidth="0.4" />
                </svg>
              )}
              
              {/* Texto Central */}
              <div className="relative font-serif-editorial text-[9px] sm:text-[10px] tracking-[0.15em] uppercase text-white font-normal bg-black/25 px-2.5 py-1 border border-white/10 rotate-12 whitespace-nowrap shadow-sm z-20">
                {marcaDaguaTexto}
              </div>
            </div>
          )}

          {/* Badge de Destaque na foto */}
          {(photo.destaque || String(photo.cena || '').trim().toLowerCase() === 'destaques' || String(photo.cena || '').trim().toLowerCase() === 'destaque') && (
            <div className="absolute top-3 left-3 bg-amber-400 text-stone-950 text-[8px] font-extrabold uppercase tracking-widest px-2 py-0.5 rounded shadow-sm z-10 pointer-events-none">
              ★ Destaque
            </div>
          )}

          {/* Botões Rápidos no Canto Superior Direito: Talvez, Comparar e Coração */}
          <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5">
            {/* Botão Comparar Lado a Lado */}
            <button
              type="button"
              onClick={handleCompareBtnClick}
              title={isCompared ? 'Remover da comparação' : 'Comparar lado a lado (escolha 2 fotos)'}
              className={`p-1.5 rounded-full backdrop-blur-md transition-all duration-200 text-[11px] leading-none ${
                isCompared
                  ? 'bg-indigo-600 text-white shadow-md ring-2 ring-indigo-300 opacity-100'
                  : 'bg-white/80 hover:bg-white text-stone-600 hover:text-indigo-700 opacity-0 group-hover:opacity-100'
              }`}
            >
              ⚖️
            </button>

            {/* Botão Talvez (Pré-seleção) */}
            {!isLocked && (
              <button
                type="button"
                onClick={handleMaybeBtnClick}
                title={isMaybe ? 'Remover de Talvez' : 'Marcar como Talvez (pré-seleção)'}
                className={`p-1.5 rounded-full backdrop-blur-md transition-all duration-200 text-[11px] leading-none ${
                  isMaybe
                    ? 'bg-amber-400 text-stone-950 shadow-md opacity-100'
                    : 'bg-white/80 hover:bg-white text-stone-600 hover:text-amber-600 opacity-0 group-hover:opacity-100'
                }`}
              >
                {isMaybe ? '★' : '☆'}
              </button>
            )}

            {/* Indicador de Seleção / Coração ou Escolha do Álbum */}
            {isAlbumMode ? (
              <button
                type="button"
                onClick={handleAlbumBtnClick}
                disabled={isAlbumLocked}
                title={isAlbumLocked ? (isInAlbum ? 'Foto confirmada no álbum' : 'Escolha do álbum finalizada') : (isInAlbum ? 'Remover do álbum' : 'Incluir no álbum')}
                className={`px-2.5 py-1.5 rounded-full backdrop-blur-md text-[10px] font-extrabold uppercase tracking-wider flex items-center gap-1 transition-all duration-200 ${
                  isInAlbum
                    ? 'bg-amber-500 text-stone-950 shadow-md ring-2 ring-amber-200'
                    : isAlbumLocked
                    ? 'bg-stone-800/40 text-white/60 cursor-default'
                    : 'bg-white/90 hover:bg-amber-50 text-stone-700 hover:text-amber-900 shadow-sm'
                }`}
              >
                <span>{isInAlbum ? '✓' : '📖'}</span>
                <span>{isInAlbum ? 'No Álbum' : 'Álbum'}</span>
              </button>
            ) : photo.travada ? (
              <button
                type="button"
                onClick={handleHeartClick}
                title="Foto confirmada anteriormente (Travada)"
                className="p-1.5 px-2 rounded-full backdrop-blur-md bg-stone-900/90 hover:bg-stone-950 text-amber-400 border border-amber-400/40 shadow-md flex items-center gap-1 transition-all duration-200"
              >
                <span className="text-xs">🔒</span>
                <span className="text-[8px] font-extrabold uppercase tracking-wider text-amber-300">Fixa</span>
              </button>
            ) : !isLocked && (
              <button
                type="button"
                onClick={handleHeartClick}
                title={isSelected ? 'Desmarcar foto' : 'Selecionar foto'}
                className={`p-2 rounded-full backdrop-blur-md transition-all duration-200 ${
                  isSelected
                    ? 'bg-stone-900 text-white shadow-md'
                    : 'bg-white/75 hover:bg-white text-stone-600 hover:text-stone-900 opacity-0 group-hover:opacity-100'
                }`}
              >
                <svg className="w-3.5 h-3.5" fill={isSelected ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                </svg>
              </button>
            )}
          </div>

          {/* Número Identificador */}
          <span className="absolute bottom-2.5 left-2.5 px-2 py-0.5 bg-black/40 backdrop-blur-sm rounded text-[9px] font-medium text-white tracking-widest opacity-0 group-hover:opacity-100 transition-opacity duration-300 z-10">
            {(index + 1).toString().padStart(4, '0')}
          </span>
        </div>

        {/* Rodapé minimalista */}
        <div className="px-2.5 py-2 flex items-center justify-between gap-1.5 bg-white border-t border-stone-100 z-10">
          <span className="text-[10px] font-medium tracking-widest text-stone-500 uppercase truncate">
            {photo.name}
          </span>
          <div className="flex items-center gap-1 flex-shrink-0">
            {hasComment && (
              <span
                className="text-[10px] bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.2 rounded"
                title={`Nota: ${photo.comentario}`}
              >
                💬
              </span>
            )}
            {isMaybe && !isSelected && (
              <span className="text-[8px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 uppercase tracking-wider">
                ★ Talvez
              </span>
            )}
            {isInAlbum && (
              <span className="text-[8px] font-extrabold text-amber-900 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300 uppercase tracking-wider flex items-center gap-0.5">
                <span>📖</span> Álbum
              </span>
            )}
            {!isAlbumMode && isSelected && (
              photo.travada ? (
                <span className="text-[8px] font-extrabold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-250 uppercase tracking-wider flex items-center gap-0.5">
                  <span>🔒</span> Confirmada
                </span>
              ) : (
                <span className="text-[9px] font-bold text-stone-900 uppercase tracking-widest animate-pulse">
                  Selecionada
                </span>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export default function PhotoVirtualGrid({
  eventId = 'event_abc',
  initialPhotos = [],
  categoriasFotos = ['Destaques', 'Preparativos', 'Cerimônia', 'Recepção'],
  limiteFotos = 25,
  statusEvento = 'ativa',
  permitirExtras = false,
  selecaoLivre = false,
  valorFotoExtra = null,
  marcaDaguaAtiva = true,
  marcaDaguaTexto = 'WILKSON FOTOGRAFIAS',
  marcaDaguaOpacidade = 30,
  marcaDaguaMiniaturas = true,
  marcaDaguaExpandida = true,
  marcaDaguaEstilo = 'leve',
  tipoGaleria = 'ensaio',
  permitirDownload = true,
  pagamentoExtrasConfirmado = false,
  fotosPagasTotal = null,
  tituloEvent = 'Casamento Rafaela & Augusto',
  dataEvent = '18 de Junho de 2026',
  onToggleSelection,
  onToggleMaybe,
  onSavePhotoComment,
  onFinalizeEvent,
  onPaymentSuccess,
  onPixCreated,
  onDownloadPhotos,
  albumHabilitado = false,
  limiteFotosAlbum = null,
  valorFotoExtraAlbum = null,
  statusAlbum = 'nao_iniciado',
  pagamentoExtrasAlbumConfirmado = false,
  onToggleAlbumPhoto = null,
  onFinalizeAlbum = null,
  onAlbumPaymentSuccess = null,
  clienteObj = null,
  eventoObj = null,
  mercadoPagoToken = '',
  photographerWhatsapp = '',
  reconhecimentoFacialAtivo = false,
  isTurmaMode = false,
  onSearchFacesByImage = null,
  isDemo = true,
  isAdmin = false
}) {
  const [photos, setPhotos] = useState(() => {
    if (isDemo && initialPhotos.length === 0) {
      return generateMockPhotos(10000, eventId);
    }
    // Normalização retroativa para suportar formato antigo (array de strings) e formato novo (objetos)
    return (initialPhotos || []).map((p, idx) => {
      if (typeof p === 'string') {
        return {
          id: p,
          url_storage: p,
          name: `Foto ${idx + 1}`,
          selecionada: false,
          destaque: false,
          cena: '',
          travada: false
        };
      }
      return {
        id: p.id || p.url_storage || `photo_${idx}`,
        url_storage: p.url_storage || p.url || '',
        url_thumb: p.url_thumb || '',
        name: p.name || `Foto ${idx + 1}`,
        selecionada: !!p.selecionada,
        destaque: !!p.destaque,
        cena: p.cena || '',
        travada: !!p.travada,
        noAlbum: !!p.noAlbum,
        talvez: !!p.talvez,
        comentario: p.comentario || '',
        isTurmaIndividual: !!p.isTurmaIndividual,
        isTurmaGeral: !!p.isTurmaGeral
      };
    });
  });

  // Sincronizar estado local de fotos quando a prop initialPhotos mudar no banco de dados
  useEffect(() => {
    if (isDemo && (!initialPhotos || initialPhotos.length === 0)) return;
    setPhotos(() => {
      return (initialPhotos || []).map((p, idx) => {
        const photoObj = typeof p === 'string' ? {
          id: p,
          url_storage: p,
          url_thumb: '',
          name: `Foto ${idx + 1}`,
          selecionada: false,
          destaque: false,
          cena: '',
          travada: false,
          talvez: false,
          comentario: '',
          isTurmaIndividual: false,
          isTurmaGeral: false
        } : {
          id: p.id || p.url_storage || `photo_${idx}`,
          url_storage: p.url_storage || p.url || '',
          url_thumb: p.url_thumb || '',
          name: p.name || `Foto ${idx + 1}`,
          selecionada: !!p.selecionada,
          destaque: !!p.destaque,
          cena: p.cena || '',
          travada: !!p.travada,
          noAlbum: !!p.noAlbum,
          talvez: !!p.talvez,
          comentario: p.comentario || '',
          isTurmaIndividual: !!p.isTurmaIndividual,
          isTurmaGeral: !!p.isTurmaGeral
        };
        return photoObj;
      });
    });
  }, [initialPhotos, isDemo]);

  // Sincronizar statusEvento prop com currentStatus state
  useEffect(() => {
    setCurrentStatus(statusEvento);
  }, [statusEvento]);

  // Sincronizar statusAlbum prop com currentAlbumStatus state
  useEffect(() => {
    setCurrentAlbumStatus(statusAlbum || 'nao_iniciado');
  }, [statusAlbum]);

  const selectedCount = useMemo(() => {
    return photos.filter((p) => p.selecionada).length;
  }, [photos]);

  const albumCount = useMemo(() => {
    return photos.filter((p) => p.selecionada && p.noAlbum).length;
  }, [photos]);

  const lockedCount = useMemo(() => {
    return photos.filter((p) => p.selecionada && p.travada).length;
  }, [photos]);

  const [currentStatus, setCurrentStatus] = useState(statusEvento);
  const [currentAlbumStatus, setCurrentAlbumStatus] = useState(statusAlbum || 'nao_iniciado');
  const [isAlbumMode, setIsAlbumMode] = useState(false);
  const [albumFilter, setAlbumFilter] = useState('todas_selecionadas'); // 'todas_selecionadas' | 'no_album'
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showAlbumConfirmModal, setShowAlbumConfirmModal] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isAlbumPaymentModalOpen, setIsAlbumPaymentModalOpen] = useState(false);
  const [albumPaidLocally, setAlbumPaidLocally] = useState(false);
  const [activeScene, setActiveScene] = useState('Todas');
  const [showAllScenesDrawer, setShowAllScenesDrawer] = useState(false);
  const sceneScrollRef = useRef(null);
  const [sceneScrollState, setSceneScrollState] = useState({ left: false, right: false });

  const updateSceneScrollIndicators = useCallback(() => {
    const el = sceneScrollRef.current;
    if (!el) return;
    const left = el.scrollLeft > 8;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 8;
    setSceneScrollState((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  const getSceneIcon = (scene) => {
    if (scene === 'Todas') return '🖼️';
    if (scene === 'Individuais') return '👤';
    if (scene === 'Grupo') return '👥';
    if (scene === 'Selecionadas') return '❤️';
    if (scene === '★ Talvez') return '★';
    if (String(scene).toLowerCase() === 'destaques') return '⭐';
    return '📁';
  };

  const availableScenes = useMemo(() => {
    const hasTurmaIndividual = photos.some((p) => p.isTurmaIndividual);
    const hasTurmaGeral = photos.some((p) => p.isTurmaGeral);
    const scenes = ['Todas'];
    if (hasTurmaIndividual && hasTurmaGeral) {
      scenes.push('Individuais', 'Grupo');
    } else if (hasTurmaGeral) {
      scenes.push('Grupo');
    }
    scenes.push('Selecionadas', '★ Talvez');
    
    // Categorias configuradas no evento ou padrão caso vazio
    const configuredCats = (Array.isArray(categoriasFotos) && categoriasFotos.length > 0)
      ? categoriasFotos
      : ['Destaques', 'Geral'];

    // Coleta candidatos únicos respeitando a grafia original
    const candidates = [];
    const addCandidate = (name) => {
      const trimmed = String(name || '').trim();
      if (!trimmed) return;
      const lower = trimmed.toLowerCase();
      if (lower === 'todas' || lower === 'selecionadas') return;
      if (!candidates.some(c => c.toLowerCase() === lower)) {
        candidates.push(trimmed);
      }
    };

    // 1. Adicionar categorias configuradas pelo fotógrafo
    configuredCats.forEach(addCandidate);

    // 2. Adicionar categorias encontradas diretamente nas fotos
    photos.forEach(p => {
      if (p.cena) addCandidate(p.cena);
      if (p.destaque) addCandidate('Destaques');
    });

    // 3. Se houver fotos sem categoria enquanto outras possuem categoria ou destaque, adicionar "Geral"
    const hasUncategorized = photos.some(p => !p.cena && !p.destaque);
    const hasCategorized = photos.some(p => !!p.cena || !!p.destaque);
    if (hasUncategorized && hasCategorized) {
      addCandidate('Geral');
    }

    // 4. Incluir apenas pastas/cenas que contenham fotos reais
    candidates.forEach(cat => {
      if (photos.some(p => isPhotoInScene(p, cat))) {
        scenes.push(cat);
      }
    });

    return scenes;
  }, [photos, categoriasFotos]);

  // Contagem dinâmica de fotos por aba/pasta
  const sceneCounts = useMemo(() => {
    const counts = {};
    availableScenes.forEach((scene) => {
      counts[scene] = photos.filter((p) => isPhotoInScene(p, scene)).length;
    });
    return counts;
  }, [photos, availableScenes]);

  useEffect(() => {
    if (!availableScenes.includes(activeScene)) {
      setActiveScene('Todas');
    }
    const t = setTimeout(updateSceneScrollIndicators, 80);
    window.addEventListener('resize', updateSceneScrollIndicators);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', updateSceneScrollIndicators);
    };
  }, [availableScenes, activeScene, updateSceneScrollIndicators]);
  
  // Estado para visualização de Lightbox, Comparação Lado a Lado e Comentários
  const [activeLightboxIndex, setActiveLightboxIndex] = useState(null);
  const [isShrunk, setIsShrunk] = useState(false);
  const [comparePhotoIds, setComparePhotoIds] = useState([]);
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentSavedFlash, setCommentSavedFlash] = useState(false);

  // Estados de Busca por Selfie (AWS Rekognition com seletor de rosto quando houver 2+ pessoas)
  const [isFaceSearchModalOpen, setIsFaceSearchModalOpen] = useState(false);
  const [faceSearchLoading, setFaceSearchLoading] = useState(false);
  const [faceSearchStatus, setFaceSearchStatus] = useState('');
  const [faceSearchError, setFaceSearchError] = useState('');
  const [faceSensitivity, setFaceSensitivity] = useState(80); // 90 preciso | 80 normal | 70 abrangente (AWS Rekognition %)
  const [faceMatchedIds, setFaceMatchedIds] = useState(null); // null = desativado | string[] = ativo
  const [lastSelfieFaceDataUrl, setLastSelfieFaceDataUrl] = useState(null);
  const [detectedSelfieFaces, setDetectedSelfieFaces] = useState([]); // Se houver 2+ rostos na foto enviada

  const runFaceSearchWithDataUrl = useCallback(async (faceDataUrl, thresholdToUse) => {
    if (!faceDataUrl || !onSearchFacesByImage) return;
    setFaceSearchLoading(true);
    setFaceSearchError('');
    setFaceSearchStatus('Buscando todas as fotos compatíveis na galeria...');
    try {
      const res = await onSearchFacesByImage(faceDataUrl, thresholdToUse);
      if (res?.noFaceDetected) {
        setFaceSearchError('Não conseguimos detectar um rosto nítido nessa foto. Tente uma selfie de frente e com boa iluminação.');
        return;
      }
      const matched = Array.isArray(res?.photoIds) ? res.photoIds : [];
      setLastSelfieFaceDataUrl(faceDataUrl);
      setDetectedSelfieFaces([]);
      setFaceMatchedIds(matched);
      setActiveScene('Todas');
      setActiveLightboxIndex(null);

      if (matched.length === 0) {
        setFaceSearchError('Nenhuma foto encontrada com essa sensibilidade. Tente mudar para "Abrangente" ou enviar outra foto.');
      } else {
        setIsFaceSearchModalOpen(false);
      }
    } catch (err) {
      console.error('[FACE SEARCH AWS] Erro na busca por selfie:', err);
      setFaceSearchError(err?.message || 'Não foi possível concluir a busca facial agora. Tente novamente.');
    } finally {
      setFaceSearchLoading(false);
      setFaceSearchStatus('');
    }
  }, [onSearchFacesByImage]);

  const handleSelfieFileSelected = useCallback(async (file) => {
    if (!file || !onSearchFacesByImage) return;
    setFaceSearchLoading(true);
    setFaceSearchError('');
    setDetectedSelfieFaces([]);
    setFaceSearchStatus('Analisando a foto enviada...');
    try {
      const faceMod = await import('../lib/faceRecognition');
      const prep = await faceMod.prepareSelfieFacesAws(file, (msg) => setFaceSearchStatus(msg));
      if (!prep.faces || prep.faces.length === 0) {
        setFaceSearchError('Não conseguimos detectar um rosto nítido nessa foto. Tente uma selfie de frente e com boa iluminação.');
        return;
      }

      // Se a foto enviada tiver 2 ou mais rostos (ex.: pai/mãe + criança), deixa o cliente tocar em qual rosto quer procurar!
      if (prep.faces.length > 1) {
        setDetectedSelfieFaces(prep.faces);
        return;
      }

      // 1 rosto encontrado: busca direto na AWS Rekognition
      await runFaceSearchWithDataUrl(prep.faces[0].imageDataUrl, faceSensitivity);
    } catch (err) {
      console.error('[FACE SEARCH AWS] Erro ao preparar selfie:', err);
      setFaceSearchError(err?.message || 'Não foi possível concluir a busca facial agora. Tente novamente.');
    } finally {
      setFaceSearchLoading(false);
      setFaceSearchStatus('');
    }
  }, [onSearchFacesByImage, faceSensitivity, runFaceSearchWithDataUrl]);

  const handleChangeFaceSensitivity = useCallback(async (newThreshold) => {
    setFaceSensitivity(newThreshold);
    if (lastSelfieFaceDataUrl && onSearchFacesByImage) {
      await runFaceSearchWithDataUrl(lastSelfieFaceDataUrl, newThreshold);
    }
  }, [lastSelfieFaceDataUrl, onSearchFacesByImage, runFaceSearchWithDataUrl]);

  // Estados para Proteção Antifurto e Antiprint (para clientes)
  const [isWindowBlurred, setIsWindowBlurred] = useState(false);
  const [isPrintShieldActive, setIsPrintShieldActive] = useState(false);
  const [securityToast, setSecurityToast] = useState(null);
  const toastTimeoutRef = useRef(null);

  const triggerSecurityWarning = useCallback((message) => {
    setSecurityToast(message);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => {
      setSecurityToast(null);
    }, 2800);
  }, []);

  useEffect(() => {
    if (isAdmin) return;

    const handleWindowBlur = () => {
      setIsWindowBlurred(true);
    };

    const handleWindowFocus = () => {
      setIsWindowBlurred(false);
    };

    const handleSecurityKeyDown = (e) => {
      const isPrintScreen = e.key === 'PrintScreen' || e.keyCode === 44;
      const isPrintShortcut = (e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P');
      const isSaveShortcut = (e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S');
      const isMacScreenshot = e.metaKey && e.shiftKey && ['3', '4', '5'].includes(e.key);
      const isWindowsSnippet = e.shiftKey && (e.key === 's' || e.key === 'S') && (e.metaKey || e.ctrlKey);

      if (isPrintScreen || isMacScreenshot || isWindowsSnippet) {
        setIsPrintShieldActive(true);
        triggerSecurityWarning('🛡️ Captura de tela bloqueada para proteção de direitos autorais.');

        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText('Conteúdo protegido contra captura de tela.').catch(() => {});
        }

        setTimeout(() => {
          setIsPrintShieldActive(false);
        }, 1800);
      } else if (isPrintShortcut) {
        e.preventDefault();
        e.stopPropagation();
        triggerSecurityWarning('⚠️ Impressão bloqueada para proteção dos direitos autorais.');
      } else if (isSaveShortcut) {
        e.preventDefault();
        e.stopPropagation();
        triggerSecurityWarning('⚠️ Salvamento de página bloqueado para proteção das fotos.');
      }
    };

    const handleSecurityKeyUp = (e) => {
      if (e.key === 'PrintScreen' || e.keyCode === 44) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText('Conteúdo protegido contra captura de tela.').catch(() => {});
        }
      }
    };

    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('keydown', handleSecurityKeyDown);
    window.addEventListener('keyup', handleSecurityKeyUp);

    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('keydown', handleSecurityKeyDown);
      window.removeEventListener('keyup', handleSecurityKeyUp);
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    };
  }, [isAdmin, triggerSecurityWarning]);

  // Estados de download (Modal JPG direto na Galeria + Individual + ZIP)
  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadStatusText, setDownloadStatusText] = useState('');
  const [downloadingSingleId, setDownloadingSingleId] = useState(null);
  const [savedPhotoIds, setSavedPhotoIds] = useState(() => new Set());
  const [readyShareBatch, setReadyShareBatch] = useState(null); // { label, files, photoIds } para toque síncrono garantido no iOS Safari
  const [paidLocally, setPaidLocally] = useState(false);
  const [paidLocallyCount, setPaidLocallyCount] = useState(0);

  const selectedPhotosForDownload = useMemo(() => {
    return (photos || []).filter((p) => p.selecionada && p.url_storage);
  }, [photos]);

  const canShareFilesNatively = useMemo(() => {
    try {
      if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
        return false;
      }
      const testFile = new File([new Uint8Array([1])], 'test.jpg', { type: 'image/jpeg' });
      return navigator.canShare({ files: [testFile] });
    } catch {
      return false;
    }
  }, []);

  // Converte qualquer foto (inclusive WebP do Firebase Storage) em File/Blob JPEG nítido no navegador
  const fetchPhotoAsJpegFile = useCallback(async (photo, index = 0) => {
    const res = await fetch(photo.url_storage);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rawBlob = await res.blob();

    const needsConvert = rawBlob.type !== 'image/jpeg' || /\.webp(\?|$)/i.test(photo.url_storage);
    const finalBlob = needsConvert
      ? await new Promise((resolve) => {
          const objectUrl = URL.createObjectURL(rawBlob);
          const img = new Image();
          img.onload = () => {
            let canvas = null;
            try {
              canvas = document.createElement('canvas');
              canvas.width = img.naturalWidth || img.width;
              canvas.height = img.naturalHeight || img.height;
              const ctx = canvas.getContext('2d');
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, 0);
              canvas.toBlob(
                (jpgBlob) => {
                  URL.revokeObjectURL(objectUrl);
                  if (canvas) { canvas.width = 0; canvas.height = 0; }
                  resolve(jpgBlob || rawBlob);
                },
                'image/jpeg',
                0.93
              );
            } catch {
              URL.revokeObjectURL(objectUrl);
              if (canvas) { canvas.width = 0; canvas.height = 0; }
              resolve(rawBlob);
            }
          };
          img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            resolve(rawBlob);
          };
          img.src = objectUrl;
        })
      : rawBlob;

    const base = String(photo.name || `foto_${index + 1}`).replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '_');
    const fileName = `${base}.jpg`;
    const file = new File([finalBlob], fileName, { type: 'image/jpeg' });
    return { blob: finalBlob, file, fileName };
  }, []);

  const triggerBlobDownload = (blob, fileName) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  // Baixar uma única foto em JPG (usa compartilhamento nativo no iPhone ou download direto JPG no Android/PC)
  const handleDownloadSingleJpg = useCallback(async (photo, index = 0) => {
    if (!photo || downloadingSingleId || isDownloading) return;
    setDownloadingSingleId(photo.id);
    try {
      const { blob, file, fileName } = await fetchPhotoAsJpegFile(photo, index);
      const isIOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/i.test(navigator.userAgent || '');

      if (isIOS && canShareFilesNatively) {
        try {
          await navigator.share({ files: [file], title: fileName });
        } catch (shareErr) {
          if (shareErr?.name === 'AbortError') return;
          triggerBlobDownload(blob, fileName);
        }
      } else {
        triggerBlobDownload(blob, fileName);
      }

      setSavedPhotoIds((prev) => {
        const next = new Set(prev);
        next.add(photo.id);
        return next;
      });
      if (onDownloadPhotos) {
        onDownloadPhotos(1);
      }
    } catch (err) {
      console.error('[DOWNLOAD JPG] Erro ao baixar foto individual:', err);
      alert('Não foi possível baixar esta foto agora. Tente novamente.');
    } finally {
      setDownloadingSingleId(null);
    }
  }, [downloadingSingleId, isDownloading, fetchPhotoAsJpegFile, canShareFilesNatively, onDownloadPhotos]);

  // Salvar lote de fotos direto na Galeria do Celular (JPG) — lotes de até 10 fotos para máxima estabilidade no iPhone
  const handleSaveBatchToGallery = useCallback(async (batchPhotos, batchLabel = '') => {
    if (!batchPhotos || batchPhotos.length === 0 || isDownloading) return;
    setIsDownloading(true);
    setDownloadProgress(0);
    setReadyShareBatch(null);
    setDownloadStatusText(`Preparando ${batchPhotos.length} foto${batchPhotos.length === 1 ? '' : 's'} em JPG...`);

    try {
      const files = [];
      const blobs = [];
      for (let i = 0; i < batchPhotos.length; i++) {
        const photo = batchPhotos[i];
        const { blob, file, fileName } = await fetchPhotoAsJpegFile(photo, i);
        files.push(file);
        blobs.push({ blob, fileName, id: photo.id });
        setDownloadProgress(Math.round(((i + 1) / batchPhotos.length) * 100));
        setDownloadStatusText(`Convertendo foto ${i + 1} de ${batchPhotos.length} para JPG...`);
      }

      if (canShareFilesNatively) {
        try {
          await navigator.share({
            files,
            title: `${tituloEvent || 'Fotos'} ${batchLabel}`.trim()
          });
          setSavedPhotoIds((prev) => {
            const next = new Set(prev);
            batchPhotos.forEach((p) => next.add(p.id));
            return next;
          });
          if (onDownloadPhotos) onDownloadPhotos(batchPhotos.length);
        } catch (shareErr) {
          if (shareErr?.name === 'AbortError') {
            return;
          }
          // No iOS Safari, se o preparo demorou mais de ~3s, o navegador pede um toque síncrono para abrir "Salvar Imagens"
          setReadyShareBatch({
            label: batchLabel || `${files.length} foto${files.length === 1 ? '' : 's'}`,
            files,
            photoIds: batchPhotos.map((p) => p.id)
          });
        }
      } else {
        // Android sem Web Share / Computador: baixa cada JPG diretamente para a pasta Downloads/Galeria
        for (let i = 0; i < blobs.length; i++) {
          triggerBlobDownload(blobs[i].blob, blobs[i].fileName);
          await new Promise((r) => setTimeout(r, 280));
        }
        setSavedPhotoIds((prev) => {
          const next = new Set(prev);
          batchPhotos.forEach((p) => next.add(p.id));
          return next;
        });
        if (onDownloadPhotos) onDownloadPhotos(batchPhotos.length);
      }
    } catch (err) {
      console.error('[DOWNLOAD GALLERY] Erro ao preparar lote JPG:', err);
      alert('Não foi possível preparar as fotos agora. Tente baixar individualmente ou em ZIP.');
    } finally {
      setIsDownloading(false);
      setDownloadStatusText('');
    }
  }, [isDownloading, fetchPhotoAsJpegFile, canShareFilesNatively, tituloEvent, onDownloadPhotos]);

  // Executa o navigator.share de forma 100% síncrona no toque (garantia total no iPhone Safari)
  const handleTriggerPreparedShare = useCallback(async () => {
    if (!readyShareBatch || !readyShareBatch.files?.length) return;
    try {
      await navigator.share({
        files: readyShareBatch.files,
        title: `${tituloEvent || 'Fotos'} ${readyShareBatch.label}`.trim()
      });
      setSavedPhotoIds((prev) => {
        const next = new Set(prev);
        readyShareBatch.photoIds.forEach((id) => next.add(id));
        return next;
      });
      if (onDownloadPhotos) onDownloadPhotos(readyShareBatch.files.length);
      setReadyShareBatch(null);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.warn('[SHARE] Falha no compartilhamento nativo:', err);
      }
    }
  }, [readyShareBatch, tituloEvent, onDownloadPhotos]);

  const handleDownloadZIP = useCallback(async () => {
    const selected = (photos || []).filter((p) => p.selecionada && p.url_storage);
    if (selected.length === 0) {
      alert('Nenhuma foto selecionada para baixar.');
      return;
    }

    setIsDownloading(true);
    setDownloadProgress(0);
    setDownloadStatusText('Empacotando fotos em JPG no arquivo ZIP...');

    if (onDownloadPhotos) {
      onDownloadPhotos(selected.length);
    }

    const safeTitle = String(tituloEvent || 'galeria').replace(/[^\w\-]+/g, '_');

    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      let done = 0;

      for (let i = 0; i < selected.length; i++) {
        const photo = selected[i];
        const { blob, fileName } = await fetchPhotoAsJpegFile(photo, i);
        zip.file(`${String(i + 1).padStart(3, '0')}_${fileName}`, blob);
        done++;
        setDownloadProgress(Math.round((done / selected.length) * 90));
        setDownloadStatusText(`Compactando foto ${done} de ${selected.length}...`);
      }

      const content = await zip.generateAsync({ type: 'blob' }, (meta) => {
        setDownloadProgress(90 + Math.round(meta.percent / 10));
      });
      triggerBlobDownload(content, `${safeTitle}_fotos_selecionadas.zip`);
      setDownloadProgress(100);
    } catch (err) {
      console.warn('[DOWNLOAD] ZIP indisponível, baixando fotos individualmente:', err);
      for (let i = 0; i < selected.length; i++) {
        const link = document.createElement('a');
        link.href = selected[i].url_storage;
        link.download = selected[i].name || `foto_${i + 1}.jpg`;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        await new Promise((r) => setTimeout(r, 500));
      }
    } finally {
      setTimeout(() => {
        setIsDownloading(false);
        setDownloadStatusText('');
      }, 600);
    }
  }, [photos, tituloEvent, onDownloadPhotos, fetchPhotoAsJpegFile]);

  // Mapeamento dinâmico de imagem de capa premium baseado no tipo de galeria
  const coverImage = useMemo(() => {
    // Se o fotógrafo definiu uma imagem de destaque para a capa, use ela!
    const highlightedPhoto = (photos || []).find(p => p.destaque === true);
    if (highlightedPhoto) {
      return highlightedPhoto.url_storage;
    }
    // Ou foto na pasta 'Destaques'
    const folderDestaquePhoto = (photos || []).find(p => {
      const c = String(p.cena || '').trim().toLowerCase();
      return c === 'destaques' || c === 'destaque';
    });
    if (folderDestaquePhoto) {
      return folderDestaquePhoto.url_storage;
    }

    switch (tipoGaleria) {
      case 'casamento':
        return 'https://images.unsplash.com/photo-1519741497674-611481863552?q=80&w=1600&auto=format&fit=crop';
      case 'festa_infantil':
        return 'https://images.unsplash.com/photo-1530103862676-de8c9debad1d?q=80&w=1600&auto=format&fit=crop';
      case 'evento_corporativo':
        return 'https://images.unsplash.com/photo-1511578314322-379afb476865?q=80&w=1600&auto=format&fit=crop';
      case 'outros':
        return 'https://images.unsplash.com/photo-1447752875215-b2761acb3c5d?q=80&w=1600&auto=format&fit=crop';
      case 'ensaio':
      default:
        return 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?q=80&w=1600&auto=format&fit=crop';
    }
  }, [tipoGaleria, photos]);

  // Formata o rótulo legível da categoria
  const formattedCategory = useMemo(() => {
    switch (tipoGaleria) {
      case 'casamento': return 'Casamento';
      case 'festa_infantil': return 'Festa Infantil';
      case 'evento_corporativo': return 'Evento Corporativo';
      case 'outros': return 'Galeria Exclusiva';
      case 'ensaio': return 'Ensaio Fotográfico';
      default:
        return tipoGaleria || 'Ensaio Fotográfico';
    }
  }, [tipoGaleria]);

  // Filtragem dinâmica de fotos com base na cena/aba selecionada, modo álbum e eventual filtro facial (selfie)
  const visiblePhotos = useMemo(() => {
    if (isAlbumMode) {
      const selectedOnly = (photos || []).filter((p) => p.selecionada);
      if (albumFilter === 'no_album') {
        return selectedOnly.filter((p) => p.noAlbum);
      }
      return selectedOnly;
    }
    const base = (photos || []).filter((p) => isPhotoInScene(p, activeScene));
    if (faceMatchedIds === null) return base;
    const matchSet = new Set(faceMatchedIds);
    const filtered = base.filter((p) => matchSet.has(p.id));
    if (activeScene === 'Todas') {
      const orderMap = new Map(faceMatchedIds.map((id, idx) => [id, idx]));
      return [...filtered].sort((a, b) => (orderMap.get(a.id) ?? 999999) - (orderMap.get(b.id) ?? 999999));
    }
    return filtered;
  }, [photos, activeScene, faceMatchedIds, isAlbumMode, albumFilter]);

  const containerRef = useRef(null);
  const [dimensions, setDimensions] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 375,
    height: typeof window !== 'undefined' ? window.innerHeight : 667
  }));
  const isMobile = dimensions.width < 640;

  useEffect(() => {
    if (!containerRef.current) return;

    const handleResize = () => {
      if (containerRef.current) {
        const measuredWidth = containerRef.current.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 375);
        setDimensions({
          width: Math.min(measuredWidth, typeof window !== 'undefined' ? window.innerWidth : measuredWidth),
          height: window.innerHeight
        });
      }
    };

    const observer = new ResizeObserver(() => handleResize());
    observer.observe(containerRef.current);
    window.addEventListener('resize', handleResize);
    handleResize();

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const gridLayout = useMemo(() => {
    const isMobile = dimensions.width < 640;
    const gap = isMobile ? 8 : 16; 
    const minCardWidth = isMobile ? 145 : 240; 
    
    // Desconta a largura da barra de rolagem vertical (6px no mobile / 18px no desktop)
    // para garantir que as colunas caibam perfeitamente na largura do container
    const containerWidth = dimensions.width - (isMobile ? 6 : 18);
    
    const columns = Math.max(1, Math.floor((containerWidth + gap) / (minCardWidth + gap)));
    const columnWidth = Math.floor((containerWidth - (columns - 1) * gap) / columns);
    const rowHeight = columnWidth * 0.75 + 38; 
    const rowCount = Math.ceil(visiblePhotos.length / columns);

    return {
      columns,
      columnWidth,
      rowHeight,
      rowCount,
      gap
    };
  }, [dimensions.width, visiblePhotos.length]);

  const handlePhotoClick = useCallback((photoId) => {
    console.log(`[PHOTO_CLICK] Favoritar foto ID: ${photoId}`);
    
    if (currentStatus !== 'ativa') {
      return;
    }

    setPhotos((prevPhotos) => {
      const currentSelectedCount = prevPhotos.filter((p) => p.selecionada).length;
      const targetPhoto = prevPhotos.find((p) => p.id === photoId);
      
      if (!targetPhoto) return prevPhotos;
      
      const nextState = !targetPhoto.selecionada;
      
      // Trava de Fotos Confirmadas Anteriormente
      if (!nextState && targetPhoto.travada) {
        triggerSecurityWarning('🔒 Esta foto já foi confirmada anteriormente e está travada. Você pode selecionar fotos adicionais!');
        return prevPhotos;
      }
      
      // Validação de Limite
      if (nextState && !selecaoLivre && (limiteFotos !== null && limiteFotos !== undefined) && currentSelectedCount >= limiteFotos) {
        if (!permitirExtras) {
          if (limiteFotos === 0) {
            alert('Esta galeria não inclui fotos gratuitas e a contratação de fotos extras não está habilitada.');
          } else {
            alert(`Você atingiu o limite de seleção de ${limiteFotos} fotos.`);
          }
          return prevPhotos;
        }
      }

      if (onToggleSelection) {
        onToggleSelection(photoId, nextState);
      }

      return prevPhotos.map((photo) => 
        photo.id === photoId ? { ...photo, selecionada: nextState } : photo
      );
    });
  }, [currentStatus, limiteFotos, selecaoLivre, permitirExtras, onToggleSelection, triggerSecurityWarning]);

  const handleToggleMaybeClick = useCallback((photoId) => {
    if (currentStatus !== 'ativa') return;
    setPhotos((prevPhotos) => {
      const targetPhoto = prevPhotos.find((p) => p.id === photoId);
      if (!targetPhoto) return prevPhotos;
      const nextMaybe = !targetPhoto.talvez;
      if (onToggleMaybe) {
        onToggleMaybe(photoId, nextMaybe);
      }
      return prevPhotos.map((photo) =>
        photo.id === photoId ? { ...photo, talvez: nextMaybe } : photo
      );
    });
  }, [currentStatus, onToggleMaybe]);

  const handleSaveComment = useCallback((photoId, text) => {
    if (currentStatus !== 'ativa') return;
    const trimmed = String(text || '').trim().slice(0, 300);
    setPhotos((prevPhotos) =>
      prevPhotos.map((photo) =>
        photo.id === photoId ? { ...photo, comentario: trimmed } : photo
      )
    );
    if (onSavePhotoComment) {
      onSavePhotoComment(photoId, trimmed);
    }
    setCommentSavedFlash(true);
    setTimeout(() => setCommentSavedFlash(false), 1800);
  }, [currentStatus, onSavePhotoComment]);

  const handleToggleCompare = useCallback((photoId) => {
    setComparePhotoIds((prev) => {
      if (prev.includes(photoId)) {
        const next = prev.filter((id) => id !== photoId);
        if (next.length < 2) setIsCompareModalOpen(false);
        return next;
      }
      if (prev.length === 0) {
        return [photoId];
      }
      // Já tem 1 (ou 2): substitui o segundo e abre a comparação lado a lado
      const next = [prev[0], photoId];
      setIsCompareModalOpen(true);
      setActiveLightboxIndex(null);
      return next;
    });
  }, []);

  const handleToggleAlbumClick = useCallback((photoId) => {
    if (currentStatus !== 'finalizada' || currentAlbumStatus === 'finalizada') return;
    setPhotos((prevPhotos) => {
      const targetPhoto = prevPhotos.find((p) => p.id === photoId);
      if (!targetPhoto || !targetPhoto.selecionada) return prevPhotos;
      const nextInAlbum = !targetPhoto.noAlbum;
      if (onToggleAlbumPhoto) {
        onToggleAlbumPhoto(photoId, nextInAlbum);
      }
      return prevPhotos.map((photo) =>
        photo.id === photoId ? { ...photo, noAlbum: nextInAlbum } : photo
      );
    });
  }, [currentStatus, currentAlbumStatus, onToggleAlbumPhoto]);

  const handleFinalize = () => {
    setCurrentStatus('finalizada');
    setShowConfirmModal(false);
    if (onFinalizeEvent) {
      onFinalizeEvent(eventId);
    }
  };

  const handleFinalizeAlbumSelection = () => {
    setCurrentAlbumStatus('finalizada');
    setShowAlbumConfirmModal(false);
    if (onFinalizeAlbum) {
      onFinalizeAlbum(eventId);
    }
  };

  // Keyboard navigation para o Lightbox
  useEffect(() => {
    if (activeLightboxIndex === null) return;

    const handleKeyDown = (e) => {
      const tag = e.target?.tagName;
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA';
      if (e.key === 'Escape') {
        setActiveLightboxIndex(null);
      } else if (!isTyping && e.key === 'ArrowRight') {
        setActiveLightboxIndex((prev) => (prev < visiblePhotos.length - 1 ? prev + 1 : prev));
      } else if (!isTyping && e.key === 'ArrowLeft') {
        setActiveLightboxIndex((prev) => (prev > 0 ? prev - 1 : prev));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeLightboxIndex, visiblePhotos.length]);

  const itemData = useMemo(() => ({
    photos: visiblePhotos,
    columns: gridLayout.columns,
    columnWidth: gridLayout.columnWidth,
    gap: gridLayout.gap,
    currentStatus,
    handlePhotoClick,
    handleToggleMaybeClick,
    handleToggleCompare,
    comparePhotoIds,
    handleImageClick: (index) => setActiveLightboxIndex(index),
    marcaDaguaAtiva,
    marcaDaguaTexto,
    marcaDaguaOpacidade,
    marcaDaguaMiniaturas,
    marcaDaguaEstilo,
    isMobile,
    isAlbumMode,
    currentAlbumStatus,
    handleToggleAlbumClick
  }), [
    visiblePhotos, 
    gridLayout.columns, 
    gridLayout.columnWidth, 
    gridLayout.gap, 
    currentStatus, 
    handlePhotoClick,
    handleToggleMaybeClick,
    handleToggleCompare,
    comparePhotoIds,
    marcaDaguaAtiva, 
    marcaDaguaTexto, 
    marcaDaguaOpacidade, 
    marcaDaguaMiniaturas,
    marcaDaguaEstilo,
    isMobile,
    isAlbumMode,
    currentAlbumStatus,
    handleToggleAlbumClick
  ]);

  const isLimitReached = !selecaoLivre && (limiteFotos !== null && limiteFotos !== undefined) && selectedCount >= limiteFotos;
  const baseLimit = (limiteFotos !== null && limiteFotos !== undefined) ? Number(limiteFotos) : 0;
  const effectivePaidPhotosTotal = useMemo(() => {
    if (fotosPagasTotal !== null && fotosPagasTotal !== undefined) {
      return Math.max(Number(fotosPagasTotal) || 0, paidLocallyCount);
    }
    if (pagamentoExtrasConfirmado) {
      // Compatibilidade com clientes que já tinham pagamento confirmado antes do campo fotos_pagas_total:
      // se houver fotos travadas da finalização anterior, considera apenas até o total travado como pago;
      // novas fotos adicionadas após reabertura serão cobradas normalmente!
      if (lockedCount > 0) {
        return Math.max(baseLimit, lockedCount, paidLocallyCount);
      }
      return Math.max(selectedCount, paidLocallyCount);
    }
    return Math.max(baseLimit, paidLocallyCount);
  }, [fotosPagasTotal, pagamentoExtrasConfirmado, lockedCount, baseLimit, selectedCount, paidLocallyCount]);

  const unpaidExtrasCount =
    !selecaoLivre &&
    permitirExtras &&
    (limiteFotos !== null && limiteFotos !== undefined)
      ? Math.max(0, selectedCount - Math.max(baseLimit, effectivePaidPhotosTotal))
      : 0;

  const isPaid = (!!pagamentoExtrasConfirmado || paidLocally) && unpaidExtrasCount === 0;
  const hasUnpaidExtras = unpaidExtrasCount > 0 && (parseFloat(valorFotoExtra) || 0) > 0;
  const effectiveAlbumExtraPrice = parseFloat(valorFotoExtraAlbum ?? valorFotoExtra) || 0;
  const isAlbumPaid = !!pagamentoExtrasAlbumConfirmado || albumPaidLocally;
  const albumExtrasCount = (limiteFotosAlbum !== null && limiteFotosAlbum !== undefined && limiteFotosAlbum > 0)
    ? Math.max(0, albumCount - limiteFotosAlbum)
    : 0;
  const hasUnpaidAlbumExtras = albumExtrasCount > 0 && effectiveAlbumExtraPrice > 0 && !isAlbumPaid;
  const isDownloadBlocked = hasUnpaidExtras;
  // Download liberado quando o fotógrafo permitiu OU quando o cliente já pagou os extras via PIX (e não há novas extras pendentes)
  const canDownload = (permitirDownload || isPaid || paidLocally) && selectedCount > 0;

  // Formata data do padrão americano AAAA-MM-DD para o padrão brasileiro DD/MM/AAAA
  const formattedDate = useMemo(() => {
    if (!dataEvent) return '';
    const parts = dataEvent.split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return dataEvent;
  }, [dataEvent]);

  const activeLightboxPhoto = (activeLightboxIndex !== null && activeLightboxIndex < visiblePhotos.length) ? visiblePhotos[activeLightboxIndex] : null;

  useEffect(() => {
    setCommentDraft(activeLightboxPhoto?.comentario || '');
    setCommentSavedFlash(false);
  }, [activeLightboxPhoto?.id]);

  const comparePhotos = useMemo(() => {
    return comparePhotoIds
      .map((id) => photos.find((p) => p.id === id))
      .filter(Boolean);
  }, [comparePhotoIds, photos]);

  // Cálculos dinâmicos para colapso do cabeçalho cinematográfico no scroll
  const coverHeight = isShrunk ? 60 : (isMobile ? 180 : 320);

  // Altura do grid virtualizada calculada dinamicamente de acordo com o colapso do cabeçalho
  // para evitar que o grid e sua barra de rolagem sejam empurrados para baixo da tela
  const currentHeaderHeight = isShrunk 
    ? (isMobile ? 138 : 118) 
    : (isMobile ? 258 : 378);
  const gridHeight = dimensions.height - currentHeaderHeight - (isMobile ? 12 : 24);

  return (
    <div 
      className="w-full max-w-full h-full flex flex-col bg-[#FAF9F6] text-stone-900 font-sans relative select-none overflow-x-hidden"
      style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
      onContextMenu={(e) => {
        if (!isAdmin) {
          e.preventDefault();
          triggerSecurityWarning('⚠️ Clique com botão direito desativado para proteção das fotos.');
        }
      }}
    >
      
      {/* Container Fixo do Cabeçalho (Cover + Nav) para transição de opacidade/altura via hardware GPU */}
      <div className="absolute top-0 left-0 w-full z-30 flex flex-col flex-shrink-0">
        
        {/* 1. Cinematic Gallery Cover (Título Dinâmico do Evento com Efeito Colapsável por Classes CSS) */}
        <div 
          className="relative w-full overflow-hidden flex items-center justify-center flex-shrink-0 border-b border-stone-200/40 transition-all duration-300 ease-in-out"
          style={{ height: `${coverHeight}px` }}
        >
          <img 
            src={coverImage} 
            alt="Cover" 
            className={`absolute inset-0 w-full h-full object-cover transition-all duration-300 ease-in-out ${
              isShrunk 
                ? 'brightness-[0.52] blur-md scale-[1.03]' 
                : 'brightness-[0.72] blur-0 scale-100'
            }`}
          />
          <div className="absolute inset-0 bg-stone-950/20" />
          <div className="relative z-10 text-center px-4 text-white flex flex-col items-center justify-center h-full w-full">
            {!isShrunk ? (
              <div className="animate-fade-in space-y-1">
                <p className="text-[9px] sm:text-[11px] uppercase tracking-[0.3em] font-medium opacity-90 mb-1 sm:mb-2">Wilkson Fotografias</p>
                <h1 className="font-serif-editorial text-2xl sm:text-4xl md:text-5xl lg:text-6xl font-light tracking-[0.15em] mb-1 sm:mb-3 uppercase">
                  {tituloEvent}
                </h1>
                <div className="w-8 h-[1px] bg-white/60 mx-auto my-2" />
                <p className="text-[9px] sm:text-xs uppercase tracking-[0.2em] font-light opacity-80">
                  {formattedDate} &bull; {formattedCategory}
                </p>
              </div>
            ) : (
              <div className="animate-fade-in flex items-center justify-center gap-3 py-1">
                <span className="font-sans text-[8.5px] uppercase tracking-[0.2em] font-light opacity-80 border-r border-white/30 pr-3">Wilkson</span>
                <span className="font-serif-editorial text-xs sm:text-base tracking-[0.2em] font-light uppercase truncate max-w-[70vw]">
                  {tituloEvent}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* 2. Scene Navigation Bar */}
        {isAlbumMode ? (
          <div className="w-full bg-amber-50/95 border-b border-amber-200 px-4 sm:px-8 py-2.5 sm:py-3 flex flex-col sm:flex-row justify-between items-center gap-2.5 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-4 overflow-x-auto scrollbar-none w-full sm:w-auto flex-nowrap">
              <button
                type="button"
                onClick={() => {
                  setIsAlbumMode(false);
                  setActiveLightboxIndex(null);
                }}
                className="px-2.5 py-1 bg-white hover:bg-stone-100 border border-stone-300 text-stone-700 rounded text-[10px] font-bold uppercase tracking-wider whitespace-nowrap transition-colors"
              >
                ← Voltar à Galeria
              </button>
              <button
                type="button"
                onClick={() => {
                  setAlbumFilter('todas_selecionadas');
                  setActiveLightboxIndex(null);
                }}
                className={`text-xs font-semibold uppercase tracking-wider pb-1 border-b-2 whitespace-nowrap flex items-center gap-1.5 ${
                  albumFilter === 'todas_selecionadas'
                    ? 'border-amber-700 text-amber-950 font-bold'
                    : 'border-transparent text-amber-700/70 hover:text-amber-950'
                }`}
              >
                <span>Minhas Selecionadas</span>
                <span className="text-[10px] px-1.5 rounded-full bg-amber-200/70 text-amber-950 font-bold">{selectedCount}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAlbumFilter('no_album');
                  setActiveLightboxIndex(null);
                }}
                className={`text-xs font-semibold uppercase tracking-wider pb-1 border-b-2 whitespace-nowrap flex items-center gap-1.5 ${
                  albumFilter === 'no_album'
                    ? 'border-amber-700 text-amber-950 font-bold'
                    : 'border-transparent text-amber-700/70 hover:text-amber-950'
                }`}
              >
                <span>📖 No Álbum</span>
                <span className="text-[10px] px-1.5 rounded-full bg-amber-600 text-white font-bold">{albumCount}</span>
              </button>
            </div>
            <span className={`text-[10px] font-bold uppercase tracking-widest px-3 py-1 rounded-full border whitespace-nowrap ${
              currentAlbumStatus === 'finalizada'
                ? 'bg-emerald-700 border-emerald-700 text-white'
                : 'bg-amber-100 border-amber-300 text-amber-900'
            }`}>
              {currentAlbumStatus === 'finalizada' ? '📖 Álbum finalizado' : '📖 Escolha do Álbum'}
            </span>
          </div>
        ) : (
        <div className="w-full bg-white border-b border-stone-200/80 px-3 sm:px-8 py-2 sm:py-3 flex flex-col sm:flex-row justify-between items-center gap-2 sm:gap-4 relative">
          <div className="flex items-center gap-1.5 w-full sm:w-auto sm:flex-1 min-w-0">
            {/* Botão rápido para ver TODAS as categorias em grade (resolve 100% o problema no celular) */}
            {availableScenes.length > 3 && (
              <button
                type="button"
                onClick={() => setShowAllScenesDrawer((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border whitespace-nowrap flex-shrink-0 flex items-center gap-1 transition-all ${
                  showAllScenesDrawer
                    ? 'bg-stone-900 text-white border-stone-900'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 shadow-2xs'
                }`}
                title="Ver todas as pastas e categorias desta galeria"
              >
                <span>📂</span>
                <span>Pastas ({availableScenes.length})</span>
                <span className="text-[9px]">{showAllScenesDrawer ? '▴' : '▾'}</span>
              </button>
            )}

            {/* Faixa deslizável com setas visíveis e degradê quando há abas fora da tela */}
            <div className="relative flex-1 min-w-0">
              {sceneScrollState.left && (
                <button
                  type="button"
                  onClick={() => sceneScrollRef.current?.scrollBy({ left: -180, behavior: 'smooth' })}
                  className="absolute left-0 top-0 bottom-0 z-10 pr-3 pl-1 bg-gradient-to-r from-white via-white/95 to-transparent flex items-center text-stone-700 hover:text-stone-950 font-extrabold text-base"
                  aria-label="Ver categorias anteriores"
                >
                  ‹
                </button>
              )}

              <div
                ref={sceneScrollRef}
                onScroll={updateSceneScrollIndicators}
                className="flex gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none py-0.5 w-full justify-start flex-nowrap items-center"
              >
                {availableScenes.map((scene) => {
                  const count = sceneCounts[scene];
                  const isSelected = activeScene === scene;
                  const isPrimary = ['Todas', 'Individuais', 'Grupo', 'Selecionadas', '★ Talvez'].includes(scene);
                  const icon = getSceneIcon(scene);
                  const displayLabel = scene === '★ Talvez' ? 'Talvez' : scene;
                  return (
                    <button
                      key={scene}
                      type="button"
                      onClick={() => {
                        setActiveScene(scene);
                        setShowAllScenesDrawer(false);
                        setActiveLightboxIndex(null);
                      }}
                      className={`px-2.5 py-1.5 sm:py-1 rounded-full text-[10.5px] sm:text-[11px] font-bold uppercase tracking-wider transition-all border whitespace-nowrap flex-shrink-0 flex items-center gap-1.5 cursor-pointer ${
                        isSelected
                          ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                          : isPrimary
                          ? 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100 hover:text-stone-950'
                          : 'bg-indigo-50/70 text-indigo-900 border-indigo-200/80 hover:bg-indigo-100'
                      }`}
                    >
                      <span className="text-[11px] leading-none">{icon}</span>
                      <span>{displayLabel}</span>
                      {count !== undefined && (
                        <span className={`text-[9.5px] px-1.5 py-0.2 rounded-full font-sans tabular-nums ${
                          isSelected
                            ? 'bg-white/20 text-white font-bold'
                            : isPrimary
                            ? 'bg-stone-200/80 text-stone-600 font-semibold'
                            : 'bg-indigo-200/70 text-indigo-950 font-semibold'
                        }`}>
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {sceneScrollState.right && (
                <button
                  type="button"
                  onClick={() => sceneScrollRef.current?.scrollBy({ left: 180, behavior: 'smooth' })}
                  className="absolute right-0 top-0 bottom-0 z-10 pl-4 pr-1 bg-gradient-to-l from-white via-white/95 to-transparent flex items-center text-stone-800 hover:text-stone-950 font-extrabold text-base"
                  aria-label="Ver mais categorias"
                >
                  <span className="w-6 h-6 rounded-full bg-stone-900 text-white text-xs flex items-center justify-center shadow-sm">
                    ›
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Gaveta com TODAS as categorias visíveis em grade (1 toque no celular) */}
          {showAllScenesDrawer && (
            <div className="w-full sm:absolute sm:top-full sm:left-8 sm:right-8 sm:w-auto sm:max-w-2xl z-40 bg-white border border-stone-200 rounded-xl shadow-xl p-3 animate-fade-in">
              <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-stone-100">
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-stone-500">
                  📂 Todas as Pastas e Categorias ({availableScenes.length})
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllScenesDrawer(false)}
                  className="text-xs font-bold text-stone-400 hover:text-stone-800 px-1.5"
                >
                  ✕
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-[45vh] overflow-y-auto">
                {availableScenes.map((scene) => {
                  const count = sceneCounts[scene];
                  const isSelected = activeScene === scene;
                  const icon = getSceneIcon(scene);
                  const displayLabel = scene === '★ Talvez' ? 'Talvez' : scene;
                  return (
                    <button
                      key={`drawer_${scene}`}
                      type="button"
                      onClick={() => {
                        setActiveScene(scene);
                        setShowAllScenesDrawer(false);
                        setActiveLightboxIndex(null);
                      }}
                      className={`px-2.5 py-2 rounded-lg text-[10.5px] font-bold uppercase tracking-wider border flex items-center justify-between gap-1.5 transition-all text-left ${
                        isSelected
                          ? 'bg-stone-900 text-white border-stone-900'
                          : 'bg-stone-50 hover:bg-stone-100 text-stone-700 border-stone-200'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="flex-shrink-0">{icon}</span>
                        <span className="truncate">{displayLabel}</span>
                      </span>
                      <span className={`text-[9.5px] px-1.5 py-0.2 rounded-full flex-shrink-0 tabular-nums ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-stone-200 text-stone-700'
                      }`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center flex-wrap gap-1.5 sm:gap-2 w-full sm:w-auto justify-between sm:justify-end flex-shrink-0">
            {reconhecimentoFacialAtivo && onSearchFacesByImage && (!isTurmaMode || activeScene === 'Grupo' || faceMatchedIds !== null) && (
              faceMatchedIds !== null ? (
                <div className="flex items-center gap-1 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-full pl-2.5 pr-1 py-0.5 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => setIsFaceSearchModalOpen(true)}
                    className="uppercase tracking-wider hover:underline flex items-center gap-1"
                    title="Ajustar sensibilidade ou enviar outra selfie"
                  >
                    <span>🤳 Minhas Fotos ({faceMatchedIds.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFaceMatchedIds(null);
                      setLastSelfieFaceDataUrl(null);
                      setDetectedSelfieFaces([]);
                      setFaceSearchError('');
                    }}
                    className="w-5 h-5 rounded-full bg-emerald-200/70 hover:bg-emerald-300 text-emerald-950 flex items-center justify-center text-[10px] font-extrabold"
                    title="Limpar busca facial e ver todas as fotos"
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setFaceSearchError('');
                    setIsFaceSearchModalOpen(true);
                  }}
                  className="px-3 py-1 bg-stone-900 hover:bg-stone-800 text-white rounded-full text-[10px] font-bold uppercase tracking-wider transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
                  title="Envie uma selfie para encontrar automaticamente todas as fotos em que você aparece"
                >
                  <span>🤳</span>
                  <span>Encontrar minhas fotos</span>
                </button>
              )
            )}

            <span className={`text-[10px] font-bold uppercase tracking-widest px-3 py-1 rounded-full border ${
              currentStatus === 'ativa'
                ? 'bg-stone-50 border-stone-200 text-stone-600'
                : 'bg-stone-900 border-stone-900 text-white'
            }`}>
              {currentStatus === 'ativa' ? 'Seleção aberta' : 'Seleção finalizada'}
            </span>
          </div>
        </div>
        )}

      </div>

      {/* 3. Grid de Fotos Principal (Passa por baixo do cabeçalho fixo com padding-top suave) */}
      <div 
        ref={containerRef} 
        className="flex-grow pb-3 sm:pb-6 overflow-hidden bg-[#FAF9F6] transition-all duration-300 ease-in-out select-none"
        style={{ 
          filter: (!isAdmin && (isWindowBlurred || isPrintShieldActive)) ? 'blur(30px)' : 'none',
          WebkitTouchCallout: 'none',
          WebkitUserSelect: 'none',
          userSelect: 'none',
          paddingTop: isShrunk 
            ? (isMobile ? '138px' : '118px') 
            : (isMobile ? '258px' : '378px') 
        }}
      >
        {gridLayout.columns > 0 && visiblePhotos.length > 0 ? (
          <Grid
            columnCount={gridLayout.columns}
            columnWidth={gridLayout.columnWidth}
            height={gridHeight}
            onScroll={({ scrollTop }) => {
              if (scrollTop > 60 && !isShrunk) {
                setIsShrunk(true);
              } else if (scrollTop <= 60 && isShrunk) {
                setIsShrunk(false);
              }
            }}
            rowCount={gridLayout.rowCount}
            rowHeight={gridLayout.rowHeight}
            width={dimensions.width}
            itemData={itemData}
            className="scrollbar-thin"
          >
            {GridCell}
          </Grid>
        ) : (
          <div className="flex flex-col items-center justify-center h-full py-16 text-stone-400 font-serif-editorial">
            <p className="text-xl text-center px-4">
              {activeScene === 'Selecionadas' 
                ? 'Nenhuma foto favoritada ainda nesta galeria.' 
                : 'Nenhuma imagem nesta seção.'}
            </p>
          </div>
        )}
      </div>

      {/* 4. Barra de Ação Flutuante Editorial (Jateada e Compacta no Mobile) */}
      <div className={`fixed bottom-0 sm:bottom-6 left-0 sm:left-1/2 sm:-translate-x-1/2 w-full sm:w-[92%] sm:max-w-2xl backdrop-blur-md border-t sm:border shadow-[0_-8px_30px_rgb(0,0,0,0.06)] sm:shadow-xl sm:rounded-xl rounded-t-xl py-2.5 sm:py-4 px-4 sm:px-6 z-20 flex flex-row sm:flex-row sm:items-center justify-between gap-3 sm:gap-5 animate-slide-up sm:animate-scale-in ${
        isAlbumMode ? 'bg-amber-50/95 border-amber-300/80' : 'bg-white/85 border-stone-200/50'
      }`}>
        {isAlbumMode ? (
          <>
            <div className="flex-grow min-w-0">
              <div className="flex items-center justify-between mb-1 gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber-800 whitespace-nowrap">
                  📖 Fotos do Álbum
                </span>
                <span className="text-xs font-extrabold text-stone-950 whitespace-nowrap">
                  {albumCount}
                  {limiteFotosAlbum ? <span className="text-stone-400 font-medium"> de {limiteFotosAlbum}</span> : <span className="text-stone-400 font-medium"> escolhidas</span>}
                  {albumExtrasCount > 0 && (
                    <span className="text-amber-700 font-extrabold ml-1">
                      (+{albumExtrasCount} extra{albumExtrasCount === 1 ? '' : 's'}
                      {effectiveAlbumExtraPrice > 0 && ` : R$ ${(albumExtrasCount * effectiveAlbumExtraPrice).toFixed(2).replace('.', ',')}`})
                    </span>
                  )}
                </span>
              </div>
              {limiteFotosAlbum > 0 && (
                <div className="w-full bg-amber-100 rounded-full h-1.5 overflow-hidden border border-amber-200/70">
                  <div
                    className={`h-full transition-all duration-500 ${albumExtrasCount > 0 ? 'bg-amber-600' : 'bg-stone-900'}`}
                    style={{ width: `${Math.min(100, (albumCount / limiteFotosAlbum) * 100)}%` }}
                  />
                </div>
              )}
            </div>
            {currentAlbumStatus !== 'finalizada' ? (
              <button
                type="button"
                onClick={() => albumCount > 0 && setShowAlbumConfirmModal(true)}
                disabled={albumCount === 0}
                className={`w-auto flex-shrink-0 px-4 sm:px-5 py-2 sm:py-2.5 rounded text-[10px] sm:text-xs font-bold uppercase tracking-widest transition-all ${
                  albumCount > 0
                    ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-sm active:scale-95'
                    : 'bg-stone-100 text-stone-300 cursor-not-allowed border border-stone-200'
                }`}
              >
                {hasUnpaidAlbumExtras ? '💳 PIX e Finalizar Álbum' : 'Finalizar Álbum'}
              </button>
            ) : (
              <div className="flex items-center gap-2 flex-shrink-0">
                <span className="text-[10px] font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded uppercase tracking-wider">
                  ✓ Álbum Enviado
                </span>
                <a
                  href={`https://api.whatsapp.com/send?text=${encodeURIComponent(`Oi! Finalizei a escolha das fotos do ÁLBUM da galeria "${tituloEvent}". Foram escolhidas ${albumCount} fotos para o álbum.`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold uppercase tracking-widest transition-all flex items-center gap-1 shadow-sm"
                >
                  💬 Avisar
                </a>
              </div>
            )}
          </>
        ) : (
        <>
        <div className="flex-grow min-w-0">
          {isMobile ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[10px] font-extrabold uppercase tracking-widest text-stone-400 whitespace-nowrap">
                {currentStatus === 'ativa' ? 'Favoritas' : 'Escolhidas'}
              </span>
              <span className="text-sm font-extrabold text-stone-900 whitespace-nowrap">
                {selectedCount}<span className="text-stone-300 font-medium px-0.5">/</span>{(limiteFotos !== null && limiteFotos !== undefined) ? limiteFotos : '∞'}
                {currentStatus === 'ativa' && permitirExtras && (limiteFotos !== null && limiteFotos !== undefined) && selectedCount > limiteFotos && (
                  <span className="text-amber-600 font-bold ml-1 text-[10px]">
                    (+{selectedCount - limiteFotos})
                  </span>
                )}
                {lockedCount > 0 && (
                  <span className="text-amber-700 font-bold ml-1 text-[9px] bg-amber-50 px-1 py-0.5 rounded border border-amber-200">
                    🔒 {lockedCount} fixas
                  </span>
                )}
              </span>
            </div>
          ) : (
            selecaoLivre ? (
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-widest text-stone-455">Fotos Escolhidas</span>
                <span className="text-xs font-bold text-stone-950 uppercase tracking-wider flex items-center gap-1.5">
                  {selectedCount} selecionadas
                  {lockedCount > 0 && (
                    <span className="text-amber-700 font-bold text-[10px] bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                      🔒 {lockedCount} confirmadas
                    </span>
                  )}
                </span>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1.5 gap-4">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Favoritas</span>
                  <span className="text-xs font-bold text-stone-950 whitespace-nowrap">
                    {selectedCount} <span className="text-stone-400 font-medium">de</span> {(limiteFotos !== null && limiteFotos !== undefined) ? limiteFotos : 'livre'}
                    {lockedCount > 0 && (
                      <span className="text-amber-700 font-bold text-[10px] bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 ml-1.5">
                        🔒 {lockedCount} confirmadas
                      </span>
                    )}
                    {permitirExtras && (limiteFotos !== null && limiteFotos !== undefined) && selectedCount > limiteFotos && (
                      <span className="text-amber-600 font-extrabold ml-1">
                        {' '}
                        (+{selectedCount - limiteFotos} extras
                        {valorFotoExtra && valorFotoExtra > 0 && ` : R$ ${((selectedCount - limiteFotos) * valorFotoExtra).toFixed(2).replace('.', ',')}`}
                        )
                      </span>
                    )}
                  </span>
                </div>
                
                <div className="w-full bg-stone-100 rounded-full h-1 overflow-hidden border border-stone-200/50">
                  <div
                    className={`h-full transition-all duration-500 ${
                      isLimitReached && !permitirExtras ? 'bg-amber-600' : 'bg-stone-900'
                    }`}
                    style={{ width: `${limiteFotos === 0 ? (selectedCount > 0 ? 100 : 0) : Math.min(100, (selectedCount / (limiteFotos || 1)) * 100)}%` }}
                  ></div>
                </div>
              </div>
            )
          )}
        </div>

        {currentStatus === 'ativa' ? (
          <button
            onClick={() => selectedCount > 0 && setShowConfirmModal(true)}
            disabled={selectedCount === 0}
            className={`w-auto flex-shrink-0 px-5 py-2 sm:py-2.5 rounded text-[10px] sm:text-xs font-bold uppercase tracking-widest transition-all duration-300 ${
              selectedCount > 0
                ? 'bg-stone-900 hover:bg-stone-850 text-white hover:scale-[1.01] active:scale-95'
                : 'bg-stone-100 text-stone-300 cursor-not-allowed border border-stone-200'
            }`}
          >
            Enviar Seleção
          </button>
        ) : (
          <div className="flex items-center gap-2 flex-shrink-0">
            {/* Botão de Avisar WhatsApp */}
            <a
              href={`https://api.whatsapp.com/send?text=${encodeURIComponent(`Oi! Finalizei a seleção das fotos da galeria "${tituloEvent}". Foram selecionadas ${selectedCount} fotos.`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 sm:py-2.5 bg-emerald-600 hover:bg-emerald-750 text-white rounded text-[10px] sm:text-xs font-bold uppercase tracking-widest transition-all duration-300 flex items-center gap-1.5 shadow-sm active:scale-95 text-center justify-center flex-shrink-0"
            >
              💬 WhatsApp
            </a>

            {/* Download Button (se permitido ou se o PIX dos extras foi pago) */}
            {canDownload && (
              <div className="flex flex-col items-end gap-1 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (isDownloadBlocked) return;
                    setReadyShareBatch(null);
                    setIsDownloadModalOpen(true);
                  }}
                  disabled={isDownloadBlocked}
                  className={`px-4 py-2 rounded text-xs font-bold uppercase tracking-widest transition-all duration-300 flex items-center gap-2 ${
                    isDownloadBlocked
                      ? 'bg-red-50 text-red-405 border border-red-150 cursor-not-allowed shadow-none'
                      : isDownloading
                      ? 'bg-stone-100 text-stone-500 border border-stone-200 cursor-pointer'
                      : 'bg-stone-900 hover:bg-stone-850 text-white hover:scale-[1.01] active:scale-95 shadow-sm cursor-pointer'
                  }`}
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  {isDownloading ? `Baixando ${downloadProgress}%` : 'Baixar Fotos'}
                </button>
                {isDownloadBlocked && (
                  <span className="text-[7.5px] font-extrabold text-red-600 bg-red-50/50 px-2 py-0.5 rounded uppercase tracking-wider block max-w-[200px] text-right leading-tight border border-red-100/30">
                    Pgto pendente
                  </span>
                )}
                {paidLocally && !isDownloading && (
                  <span className="text-[7.5px] font-extrabold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded uppercase tracking-wider block text-right leading-tight border border-emerald-200">
                    ✓ Pagamento confirmado
                  </span>
                )}
              </div>
            )}

            {/* Botão para Escolha das Fotos do Álbum (liberado após concluir seleção final) */}
            {albumHabilitado && selectedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setIsAlbumMode(true);
                  setAlbumFilter('todas_selecionadas');
                  setActiveLightboxIndex(null);
                }}
                className={`px-3.5 py-2 sm:py-2.5 rounded text-[10px] sm:text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-sm active:scale-95 flex-shrink-0 transition-all ${
                  currentAlbumStatus === 'finalizada'
                    ? 'bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300'
                    : 'bg-amber-600 hover:bg-amber-700 text-white'
                }`}
                title="Escolher as fotos do álbum dentro das fotos já selecionadas"
              >
                <span>📖</span>
                <span>
                  {currentAlbumStatus === 'finalizada'
                    ? `Álbum (${albumCount})`
                    : albumCount > 0
                    ? `Álbum (${albumCount}${limiteFotosAlbum ? `/${limiteFotosAlbum}` : ''})`
                    : 'Escolher Álbum'}
                </span>
              </button>
            )}

            {/* Botão de Pagar PIX (se houver extras pendentes de pagamento) */}
            {isDownloadBlocked && (
              <button
                type="button"
                onClick={() => setIsPaymentModalOpen(true)}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] sm:text-xs font-bold uppercase tracking-wider flex items-center gap-1 shadow-sm active:scale-95 flex-shrink-0 animate-pulse"
                title="Pagar fotos extras via PIX para liberar o download"
              >
                <span>💳 Pagar PIX</span>
              </button>
            )}
          </div>
        )}
        </>
        )}
      </div>

      {/* 5. Modal de Confirmação Minimalista */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-sm animate-fade-in">
          <div className="bg-white border border-stone-200 rounded-xl max-w-sm w-full p-6 text-center shadow-2xl animate-scale-in">
            <h3 className="font-serif-editorial text-2xl font-light tracking-wide text-stone-900 mb-2">Finalizar Escolha</h3>
            <p className="text-xs text-stone-500 leading-relaxed uppercase tracking-wider mb-6">
              {selecaoLivre ? (
                <>Você selecionou <span className="text-stone-900 font-bold">{selectedCount}</span> fotos.</>
              ) : (
                <>
                  {limiteFotos === 0 ? (
                    <>Você escolheu <span className="text-stone-900 font-bold">{selectedCount}</span> fotos (todas como extras).</>
                  ) : (
                    <>Você escolheu <span className="text-stone-900 font-bold">{selectedCount}</span> de <span className="text-stone-900 font-bold">{limiteFotos}</span> fotos.</>
                  )}
                  {permitirExtras && (limiteFotos !== null && limiteFotos !== undefined) && unpaidExtrasCount > 0 && (
                    <span className="block mt-1.5 text-amber-600 font-bold">
                      {effectivePaidPhotosTotal > baseLimit
                        ? `Você adicionou ${unpaidExtrasCount} nova${unpaidExtrasCount === 1 ? '' : 's'} foto${unpaidExtrasCount === 1 ? '' : 's'} extra${unpaidExtrasCount === 1 ? '' : 's'} pendente${unpaidExtrasCount === 1 ? '' : 's'}.`
                        : `Você escolheu ${unpaidExtrasCount} foto${unpaidExtrasCount === 1 ? '' : 's'} adicionai${unpaidExtrasCount === 1 ? 'l' : 's'}.`}
                      {valorFotoExtra && valorFotoExtra > 0 && ` Valor a pagar: R$ ${(unpaidExtrasCount * valorFotoExtra).toFixed(2).replace('.', ',')}`}
                    </span>
                  )}
                </>
              )}
              <span className="block mt-2">Após enviar, a seleção não poderá ser alterada.</span>
            </p>
            
            <div className="flex gap-3 justify-center">
              <button
                onClick={() => setShowConfirmModal(false)}
                className="px-4 py-2 border border-stone-200 hover:bg-stone-50 rounded text-[10px] font-bold uppercase tracking-widest text-stone-500 transition-colors"
              >
                Voltar
              </button>
              <button
                onClick={() => {
                  if (hasUnpaidExtras) {
                    setShowConfirmModal(false);
                    setIsPaymentModalOpen(true);
                  } else {
                    handleFinalize();
                  }
                }}
                className="px-5 py-2 bg-stone-900 hover:bg-stone-850 text-white rounded text-[10px] font-bold uppercase tracking-widest transition-all"
              >
                {hasUnpaidExtras
                  ? 'Pagar PIX e Finalizar'
                  : 'Confirmar e Enviar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5.1 Modal de Pagamento Automático via PIX Mercado Pago */}
      <PaymentModal
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        onPaymentSuccess={(paymentRes) => {
          setPaidLocally(true);
          setPaidLocallyCount(selectedCount);
          if (onPaymentSuccess) {
            onPaymentSuccess(paymentRes);
          }
          handleFinalize();
        }}
        onPixCreated={(pixRes) => {
          if (onPixCreated) {
            onPixCreated(pixRes);
          }
        }}
        evento={eventoObj || { id: eventId, titulo: tituloEvent }}
        cliente={clienteObj}
        limiteFotos={Math.max(baseLimit, effectivePaidPhotosTotal)}
        selectedCount={selectedCount}
        valorFotoExtra={valorFotoExtra}
        mercadoPagoToken={mercadoPagoToken}
        photographerWhatsapp={photographerWhatsapp}
      />

      {/* 5.2 Modal de Confirmação da Escolha do Álbum */}
      {showAlbumConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-sm animate-fade-in">
          <div className="bg-white border border-amber-200 rounded-xl max-w-sm w-full p-6 text-center shadow-2xl animate-scale-in">
            <div className="text-3xl mb-2">📖</div>
            <h3 className="font-serif-editorial text-2xl font-light tracking-wide text-stone-900 mb-2">Finalizar Escolha do Álbum</h3>
            <p className="text-xs text-stone-500 leading-relaxed uppercase tracking-wider mb-6">
              {limiteFotosAlbum ? (
                <>Você escolheu <span className="text-stone-900 font-bold">{albumCount}</span> de <span className="text-stone-900 font-bold">{limiteFotosAlbum}</span> fotos para o álbum.</>
              ) : (
                <>Você escolheu <span className="text-stone-900 font-bold">{albumCount}</span> fotos para o álbum.</>
              )}
              {albumExtrasCount > 0 && (
                <span className="block mt-1.5 text-amber-700 font-bold">
                  Você escolheu {albumExtrasCount} foto{albumExtrasCount === 1 ? '' : 's'} extra{albumExtrasCount === 1 ? '' : 's'} no álbum.
                  {effectiveAlbumExtraPrice > 0 && ` Valor extra a pagar: R$ ${(albumExtrasCount * effectiveAlbumExtraPrice).toFixed(2).replace('.', ',')}`}
                </span>
              )}
              <span className="block mt-2">Após enviar, a escolha do álbum será encaminhada para diagramação.</span>
            </p>
            <div className="flex gap-3 justify-center">
              <button
                type="button"
                onClick={() => setShowAlbumConfirmModal(false)}
                className="px-4 py-2 border border-stone-200 hover:bg-stone-50 rounded text-[10px] font-bold uppercase tracking-widest text-stone-500 transition-colors"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (hasUnpaidAlbumExtras) {
                    setShowAlbumConfirmModal(false);
                    setIsAlbumPaymentModalOpen(true);
                  } else {
                    handleFinalizeAlbumSelection();
                  }
                }}
                className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded text-[10px] font-bold uppercase tracking-widest transition-all"
              >
                {hasUnpaidAlbumExtras ? 'Pagar PIX e Finalizar Álbum' : 'Confirmar Álbum'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5.3 Modal de Pagamento Automático via PIX para Extras do Álbum */}
      <PaymentModal
        isOpen={isAlbumPaymentModalOpen}
        onClose={() => setIsAlbumPaymentModalOpen(false)}
        onPaymentSuccess={(paymentRes) => {
          setAlbumPaidLocally(true);
          if (onAlbumPaymentSuccess) {
            onAlbumPaymentSuccess(paymentRes);
          }
          handleFinalizeAlbumSelection();
        }}
        evento={eventoObj || { id: eventId, titulo: tituloEvent }}
        cliente={clienteObj}
        limiteFotos={limiteFotosAlbum || 0}
        selectedCount={albumCount}
        valorFotoExtra={effectiveAlbumExtraPrice}
        mercadoPagoToken={mercadoPagoToken}
        photographerWhatsapp={photographerWhatsapp}
        paymentContext="album"
      />

      {/* 6. Lightbox Premium de Visualização Ampliada */}
      {activeLightboxIndex !== null && activeLightboxPhoto && (
        <div className="fixed inset-0 z-50 bg-stone-950/98 backdrop-blur-md flex flex-col justify-between text-white animate-fade-in select-none">
          
          {/* Top Header */}
          <div className="w-full px-6 py-4 flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent">
            <div>
              <span className="text-[9px] uppercase tracking-widest text-stone-400 font-bold">Visualização Ampliada</span>
              <div className="flex items-center gap-2 mt-0.5">
                <h4 className="text-xs font-semibold tracking-wider text-stone-200">{activeLightboxPhoto.name}</h4>
                {(activeLightboxPhoto.destaque || String(activeLightboxPhoto.cena || '').trim().toLowerCase() === 'destaques' || String(activeLightboxPhoto.cena || '').trim().toLowerCase() === 'destaque') ? (
                  <span className="text-[8px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-400 text-stone-950">
                    ★ Destaque
                  </span>
                ) : activeLightboxPhoto.cena ? (
                  <span className="text-[8px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/10 text-stone-300">
                    {activeLightboxPhoto.cena}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-4">
              <span className="text-xs text-stone-450 font-medium">
                {activeLightboxIndex + 1} de {visiblePhotos.length}
              </span>
              <button
                onClick={() => setActiveLightboxIndex(null)}
                className="p-2 rounded-full hover:bg-white/10 text-white transition-colors"
                title="Fechar (ESC)"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Central Image Container with Watermark */}
          <div className="relative flex-grow flex items-center justify-center p-4">
            {/* Left Arrow Button */}
            <button
              onClick={() => setActiveLightboxIndex((prev) => (prev > 0 ? prev - 1 : prev))}
              disabled={activeLightboxIndex === 0}
              className={`absolute left-4 p-3 rounded-full bg-white/5 hover:bg-white/10 text-white transition-all z-20 ${
                activeLightboxIndex === 0 ? 'opacity-20 cursor-not-allowed' : 'opacity-100'
              }`}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
              </svg>
            </button>

            {/* Image Wrapper */}
            <div 
              className="relative max-w-full max-h-[70vh] flex items-center justify-center select-none overflow-hidden bg-stone-900 rounded-lg shadow-2xl border border-white/5"
              style={{ WebkitTouchCallout: 'none' }}
              onContextMenu={(e) => {
                if (!isAdmin) {
                  e.preventDefault();
                  triggerSecurityWarning('⚠️ Clique com botão direito desativado para proteção das fotos.');
                }
              }}
            >
              <img
                src={activeLightboxPhoto.url_storage}
                alt={activeLightboxPhoto.name}
                draggable="false"
                className="max-w-full max-h-[70vh] object-contain pointer-events-none select-none protected-photo"
              />

              {/* Película invisível de proteção contra toque longo no celular */}
              <div className="absolute inset-0 z-15 select-none" style={{ WebkitTouchCallout: 'none' }} />

              {/* Watermark in Lightbox */}
              {marcaDaguaAtiva && marcaDaguaExpandida && (
                <div 
                  className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden select-none z-10"
                  style={{ opacity: marcaDaguaOpacidade / 100 }}
                >
                  {/* Linhas Cruzadas (SVG de acordo com o estilo selecionado) */}
                  {marcaDaguaEstilo === 'media' ? (
                    <svg className="absolute inset-0 w-full h-full text-white/30" viewBox="0 0 100 100" preserveAspectRatio="none">
                      <line x1="0" y1="0" x2="100" y2="100" stroke="currentColor" strokeWidth="0.4" />
                      <line x1="100" y1="0" x2="0" y2="100" stroke="currentColor" strokeWidth="0.4" />
                      <line x1="0" y1="30" x2="70" y2="100" stroke="currentColor" strokeWidth="0.3" strokeDasharray="2, 2" />
                      <line x1="30" y1="0" x2="100" y2="70" stroke="currentColor" strokeWidth="0.3" strokeDasharray="2, 2" />
                      <line x1="100" y1="30" x2="30" y2="100" stroke="currentColor" strokeWidth="0.3" strokeDasharray="2, 2" />
                      <line x1="70" y1="0" x2="0" y2="70" stroke="currentColor" strokeWidth="0.3" strokeDasharray="2, 2" />
                    </svg>
                  ) : marcaDaguaEstilo === 'pesada' ? (
                    <svg className="absolute inset-0 w-full h-full text-white/30" viewBox="0 0 100 100" preserveAspectRatio="none">
                      <line x1="0" y1="0" x2="100" y2="100" stroke="currentColor" strokeWidth="0.4" />
                      <line x1="0" y1="25" x2="75" y2="100" stroke="currentColor" strokeWidth="0.3" />
                      <line x1="0" y1="50" x2="50" y2="100" stroke="currentColor" strokeWidth="0.3" />
                      <line x1="0" y1="75" x2="25" y2="100" stroke="currentColor" strokeWidth="0.3" />
                      <line x1="25" y1="0" x2="100" y2="75" stroke="currentColor" strokeWidth="0.3" />
                      <line x1="50" y1="0" x2="100" y2="50" stroke="currentColor" strokeWidth="0.3" />
                      <line x1="75" y1="0" x2="100" y2="25" stroke="currentColor" strokeWidth="0.3" />
                      <line x1="100" y1="0" x2="0" y2="100" stroke="currentColor" strokeWidth="0.4" />
                      <line x1="100" y1="25" x2="25" y2="100" stroke="currentColor" strokeWidth="0.3" />
                      <line x1="100" y1="50" x2="50" y2="100" stroke="currentColor" strokeWidth="0.3" />
                      <line x1="100" y1="75" x2="75" y2="100" stroke="currentColor" strokeWidth="0.3" />
                      <line x1="75" y1="0" x2="0" y2="75" stroke="currentColor" strokeWidth="0.3" />
                      <line x1="50" y1="0" x2="0" y2="50" stroke="currentColor" strokeWidth="0.3" />
                      <line x1="25" y1="0" x2="0" y2="25" stroke="currentColor" strokeWidth="0.3" />
                    </svg>
                  ) : (
                    <svg className="absolute inset-0 w-full h-full text-white/30" viewBox="0 0 100 100" preserveAspectRatio="none">
                      <line x1="0" y1="0" x2="100" y2="100" stroke="currentColor" strokeWidth="0.3" />
                      <line x1="100" y1="0" x2="0" y2="100" stroke="currentColor" strokeWidth="0.3" />
                    </svg>
                  )}
                  
                  {/* Texto Central */}
                  <div className="relative font-serif-editorial text-lg md:text-2xl lg:text-3xl tracking-[0.2em] uppercase text-white font-light border border-white/15 px-6 py-3 bg-black/20 shadow-md rotate-12 whitespace-nowrap z-20">
                    {marcaDaguaTexto}
                  </div>
                </div>
              )}
            </div>

            {/* Right Arrow Button */}
            <button
              onClick={() => setActiveLightboxIndex((prev) => (prev < visiblePhotos.length - 1 ? prev + 1 : prev))}
              disabled={activeLightboxIndex === visiblePhotos.length - 1}
              className={`absolute right-4 p-3 rounded-full bg-white/5 hover:bg-white/10 text-white transition-all z-20 ${
                activeLightboxIndex === visiblePhotos.length - 1 ? 'opacity-20 cursor-not-allowed' : 'opacity-100'
              }`}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>

          {/* Bottom Bar: Heart Selection Toggle, Talvez, Comparar & Comentário */}
          <div className="w-full px-4 sm:px-6 py-4 bg-gradient-to-t from-black/90 via-black/75 to-transparent flex flex-col items-center gap-3">
            <div className="flex items-center justify-center gap-2.5 flex-wrap">
              {isAlbumMode ? (
                <button
                  type="button"
                  onClick={() => handleToggleAlbumClick(activeLightboxPhoto.id)}
                  disabled={currentAlbumStatus === 'finalizada'}
                  className={`px-5 py-2.5 rounded-full text-xs font-bold uppercase tracking-widest flex items-center gap-2 shadow-lg transition-all duration-300 ${
                    activeLightboxPhoto.noAlbum
                      ? 'bg-amber-500 hover:bg-amber-400 text-stone-950 font-extrabold ring-2 ring-amber-200'
                      : currentAlbumStatus === 'finalizada'
                      ? 'bg-white/20 text-white/60 cursor-not-allowed'
                      : 'bg-white hover:bg-amber-50 text-stone-900'
                  }`}
                >
                  <span>{activeLightboxPhoto.noAlbum ? '✓' : '📖'}</span>
                  <span>{activeLightboxPhoto.noAlbum ? 'No Álbum' : 'Incluir no Álbum'}</span>
                </button>
              ) : (
              <button
                onClick={() => handlePhotoClick(activeLightboxPhoto.id)}
                disabled={currentStatus !== 'ativa'}
                className={`px-5 py-2.5 rounded-full text-xs font-bold uppercase tracking-widest flex items-center gap-2 shadow-lg transition-all duration-300 ${
                  activeLightboxPhoto.selecionada
                    ? activeLightboxPhoto.travada
                      ? 'bg-amber-500 hover:bg-amber-400 text-stone-950 font-extrabold ring-2 ring-amber-300'
                      : 'bg-stone-1050 hover:bg-stone-900 border border-stone-800 text-stone-100'
                    : 'bg-white hover:bg-stone-100 text-stone-900'
                }`}
              >
                {activeLightboxPhoto.travada ? (
                  <>
                    <span className="text-sm">🔒</span>
                    Foto Confirmada (Travada)
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" fill={activeLightboxPhoto.selecionada ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                    </svg>
                    {activeLightboxPhoto.selecionada ? 'Favoritada' : 'Adicionar aos Favoritos'}
                  </>
                )}
              </button>
              )}

              {currentStatus === 'ativa' && (
                <button
                  type="button"
                  onClick={() => handleToggleMaybeClick(activeLightboxPhoto.id)}
                  className={`px-4 py-2.5 rounded-full text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all ${
                    activeLightboxPhoto.talvez
                      ? 'bg-amber-400 text-stone-950 shadow-md'
                      : 'bg-white/10 hover:bg-white/20 text-white border border-white/20'
                  }`}
                >
                  <span>{activeLightboxPhoto.talvez ? '★' : '☆'}</span>
                  <span>Talvez</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleToggleCompare(activeLightboxPhoto.id)}
                className={`px-4 py-2.5 rounded-full text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all ${
                  comparePhotoIds.includes(activeLightboxPhoto.id)
                    ? 'bg-indigo-600 text-white shadow-md ring-2 ring-indigo-300'
                    : 'bg-white/10 hover:bg-white/20 text-white border border-white/20'
                }`}
              >
                <span>⚖️</span>
                <span>{comparePhotoIds.includes(activeLightboxPhoto.id) ? 'Na Comparação' : 'Comparar'}</span>
              </button>
            </div>

            {/* Comentário / Observação da Foto para o Fotógrafo */}
            {(currentStatus === 'ativa' || activeLightboxPhoto.comentario) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSaveComment(activeLightboxPhoto.id, commentDraft);
                }}
                className="w-full max-w-xl flex items-center gap-2 bg-white/10 border border-white/15 rounded-full px-3.5 py-1.5 backdrop-blur-md"
              >
                <span className="text-sm flex-shrink-0">💬</span>
                <input
                  type="text"
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  disabled={currentStatus !== 'ativa'}
                  maxLength={300}
                  placeholder="Deixe uma nota para o fotógrafo (ex: deixar em P&B, foto para quadro...)"
                  className="flex-1 bg-transparent text-xs text-white placeholder-stone-400 focus:outline-none disabled:opacity-80"
                />
                {currentStatus === 'ativa' && (
                  <button
                    type="submit"
                    className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider transition-colors flex-shrink-0 ${
                      commentSavedFlash
                        ? 'bg-emerald-500 text-white'
                        : 'bg-white text-stone-900 hover:bg-stone-200'
                    }`}
                  >
                    {commentSavedFlash ? '✓ Salvo' : 'Salvar Nota'}
                  </button>
                )}
              </form>
            )}
            
            <p className="text-[9px] text-stone-500 uppercase tracking-widest font-semibold">
              Pressione as setas &larr; &rarr; para navegar &bull; ESC para fechar
            </p>
          </div>

        </div>
      )}

      {/* Barra Flutuante de Comparação (quando 1 foto foi marcada para comparar) */}
      {comparePhotoIds.length === 1 && !isCompareModalOpen && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[950] bg-indigo-950/95 text-white border border-indigo-400/40 px-4 py-2.5 rounded-full shadow-2xl backdrop-blur-md flex items-center gap-3 text-xs animate-fade-in">
          <span>⚖️</span>
          <span className="font-medium">
            <strong>1/2 foto</strong> selecionada — clique em <strong>⚖️</strong> em outra foto para comparar lado a lado
          </span>
          <button
            type="button"
            onClick={() => setComparePhotoIds([])}
            className="text-[10px] font-bold uppercase tracking-wider bg-white/15 hover:bg-white/25 px-2.5 py-1 rounded-full transition-colors"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Modal de Comparação Lado a Lado (2 Fotos) */}
      {isCompareModalOpen && comparePhotos.length === 2 && (
        <div
          className="fixed inset-0 bg-stone-950/95 backdrop-blur-md z-[1000] flex flex-col animate-fade-in select-none"
          onClick={() => {
            setIsCompareModalOpen(false);
            setComparePhotoIds([]);
          }}
        >
          <div
            className="w-full px-5 py-3.5 border-b border-white/10 flex items-center justify-between text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5">
              <span className="text-lg">⚖️</span>
              <div>
                <h3 className="font-serif-editorial text-base sm:text-lg tracking-wide">
                  Comparar Fotos Lado a Lado
                </h3>
                <p className="text-[10px] text-stone-400 uppercase tracking-widest">
                  Compare os detalhes e escolha sua favorita
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsCompareModalOpen(false);
                setComparePhotoIds([]);
              }}
              className="px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold uppercase tracking-wider transition-colors"
            >
              ✕ Fechar
            </button>
          </div>

          <div
            className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 items-center"
            onClick={(e) => e.stopPropagation()}
          >
            {comparePhotos.map((photo, idx) => (
              <div
                key={photo.id}
                className={`bg-stone-900 rounded-xl border overflow-hidden flex flex-col shadow-2xl ${
                  photo.selecionada ? 'border-emerald-400 ring-2 ring-emerald-400/30' : 'border-white/10'
                }`}
              >
                <div className="relative bg-black flex items-center justify-center aspect-[4/3] max-h-[60vh] overflow-hidden">
                  <img
                    src={photo.url_storage}
                    alt={photo.name}
                    draggable="false"
                    className="w-full h-full object-contain pointer-events-none select-none protected-photo"
                  />
                  <div className="absolute inset-0 z-10 select-none" style={{ WebkitTouchCallout: 'none' }} />
                  <span className="absolute top-3 left-3 bg-black/70 text-white text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full border border-white/15">
                    Foto {idx === 0 ? 'A' : 'B'}
                  </span>
                </div>

                <div className="p-3.5 bg-stone-900 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-mono text-stone-300 truncate max-w-[180px]" title={photo.name}>
                    {photo.name}
                  </span>
                  <div className="flex items-center gap-2">
                    {currentStatus === 'ativa' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleToggleMaybeClick(photo.id)}
                          className={`px-3 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-wider transition-colors ${
                            photo.talvez
                              ? 'bg-amber-400 text-stone-950'
                              : 'bg-white/10 hover:bg-white/20 text-stone-200'
                          }`}
                        >
                          {photo.talvez ? '★ Talvez' : '☆ Talvez'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePhotoClick(photo.id)}
                          className={`px-4 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-wider transition-colors ${
                            photo.selecionada
                              ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                              : 'bg-white hover:bg-stone-200 text-stone-950'
                          }`}
                        >
                          {photo.travada ? '🔒 Confirmada' : photo.selecionada ? '♥ Selecionada' : '♡ Escolher'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Escudo Protetor contra Captura de Tela e Perda de Foco (Snipping Tool) */}
      {!isAdmin && (isWindowBlurred || isPrintShieldActive) && (
        <div 
          onClick={() => {
            setIsWindowBlurred(false);
            setIsPrintShieldActive(false);
          }}
          className="fixed inset-0 z-[9999] backdrop-blur-3xl bg-stone-950/90 flex flex-col items-center justify-center text-center p-6 text-white cursor-pointer select-none animate-fade-in"
        >
          <div className="w-16 h-16 rounded-full bg-white/10 border border-white/20 flex items-center justify-center mb-4 text-2xl shadow-xl">
            🔒
          </div>
          <h3 className="font-serif-editorial text-2xl sm:text-3xl font-light tracking-wide uppercase mb-2">
            Visualização Protegida
          </h3>
          <p className="text-xs sm:text-sm text-stone-300 max-w-md font-sans leading-relaxed mb-4">
            Esta galeria está protegida contra cópias e capturas de tela não autorizadas para preservar os direitos autorais do fotógrafo.
          </p>
          <span className="px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 text-[10px] font-bold uppercase tracking-widest transition-all">
            Clique na tela para continuar visualizando
          </span>
        </div>
      )}

      {/* Modal de Busca por Selfie (Reconhecimento Facial 100% no Aparelho) */}
      {isFaceSearchModalOpen && (
        <div
          className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-stone-950/75 backdrop-blur-md animate-fade-in"
          style={{ height: '100dvh' }}
          onClick={() => { if (!faceSearchLoading) setIsFaceSearchModalOpen(false); }}
        >
          <div
            className="bg-white border-t sm:border border-stone-200 rounded-t-2xl sm:rounded-2xl shadow-2xl max-w-md w-full max-h-[90dvh] overflow-hidden flex flex-col animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-stone-150 bg-stone-50/90 flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-2.5">
                <span className="text-xl">🤳</span>
                <div>
                  <h3 className="font-serif-editorial text-lg text-stone-900 leading-tight">
                    Encontrar Minhas Fotos
                  </h3>
                  <p className="text-[10px] text-stone-400 uppercase tracking-widest font-bold mt-0.5">
                    Busca Inteligente por Selfie
                  </p>
                </div>
              </div>
              {!faceSearchLoading && (
                <button
                  type="button"
                  onClick={() => setIsFaceSearchModalOpen(false)}
                  className="text-stone-400 hover:text-stone-700 text-2xl font-light w-9 h-9 rounded-full flex items-center justify-center hover:bg-stone-100"
                >
                  &times;
                </button>
              )}
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs text-stone-700">
              <p className="text-xs text-stone-600 leading-relaxed text-center">
                Tire uma <strong>selfie de frente</strong> (ou escolha uma foto sua) para filtrarmos automaticamente todas as fotos em que você aparece nesta galeria.
              </p>

              {faceSearchLoading ? (
                <div className="py-8 text-center space-y-3">
                  <div className="w-8 h-8 border-2 border-stone-300 border-t-stone-900 rounded-full animate-spin mx-auto" />
                  <p className="text-xs font-semibold text-stone-700">{faceSearchStatus || 'Analisando...'}</p>
                </div>
              ) : detectedSelfieFaces.length > 1 ? (
                <div className="p-3.5 bg-stone-50 border border-stone-200 rounded-xl space-y-3">
                  <div className="text-center space-y-0.5">
                    <p className="text-xs font-bold text-stone-900">
                      Encontramos {detectedSelfieFaces.length} rostos nessa foto
                    </p>
                    <p className="text-[11px] text-stone-500">
                      Toque no rosto que você deseja encontrar na galeria:
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3 py-1">
                    {detectedSelfieFaces.map((face, idx) => (
                      <button
                        key={face.id}
                        type="button"
                        onClick={() => runFaceSearchWithDataUrl(face.imageDataUrl, faceSensitivity)}
                        className="group flex flex-col items-center gap-1.5 focus:outline-none cursor-pointer"
                      >
                        <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-stone-300 group-hover:border-stone-900 group-active:scale-95 transition-all shadow-sm">
                          <img
                            src={face.imageDataUrl}
                            alt={`Rosto ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-stone-600 group-hover:text-stone-900">
                          Rosto {idx + 1}
                        </span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetectedSelfieFaces([])}
                    className="w-full py-1.5 text-[10px] font-bold uppercase tracking-wider text-stone-500 hover:text-stone-800"
                  >
                    ← Escolher outra foto
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <label className="w-full min-h-[48px] px-4 py-3 bg-stone-900 hover:bg-stone-800 active:bg-stone-950 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer">
                    <span>📸 Tirar Selfie Agora</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="user"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) handleSelfieFileSelected(f);
                      }}
                    />
                  </label>

                  <label className="w-full min-h-[46px] px-4 py-2.5 bg-white hover:bg-stone-50 border border-stone-300 text-stone-800 rounded-xl text-xs font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer">
                    <span>🖼️ Escolher Foto da Galeria</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) handleSelfieFileSelected(f);
                      }}
                    />
                  </label>
                </div>
              )}

              {/* Controle de Sensibilidade */}
              <div className="p-3 bg-stone-50 border border-stone-200/80 rounded-xl space-y-2">
                <span className="text-[9.5px] font-bold uppercase tracking-widest text-stone-500 block">
                  Sensibilidade da Busca
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { val: 90, label: 'Precisa' },
                    { val: 80, label: 'Normal' },
                    { val: 70, label: 'Abrangente' }
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      disabled={faceSearchLoading}
                      onClick={() => handleChangeFaceSensitivity(opt.val)}
                      className={`py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                        faceSensitivity === opt.val
                          ? 'bg-stone-900 text-white border-stone-900'
                          : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {faceSearchError && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 leading-relaxed">
                  ⚠️ {faceSearchError}
                </div>
              )}

              {faceMatchedIds !== null && !faceSearchLoading && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-2 text-[11px] text-emerald-900">
                  <span>
                    ✓ <strong>{faceMatchedIds.length}</strong> foto{faceMatchedIds.length === 1 ? '' : 's'} encontrada{faceMatchedIds.length === 1 ? '' : 's'}.
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsFaceSearchModalOpen(false)}
                    className="px-3 py-1 bg-emerald-700 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider"
                  >
                    Ver Fotos
                  </button>
                </div>
              )}
            </div>

            <div
              className="px-5 py-3 border-t border-stone-150 bg-stone-50/70 text-[10px] text-stone-400 text-center flex-shrink-0"
              style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
            >
              🔒 Privacidade (LGPD): sua selfie é usada apenas nesta busca instantânea e nunca é salva ou exibida para terceiros.
            </div>
          </div>
        </div>
      )}

      {/* Modal Baixar Suas Fotos (JPG direto na Galeria do Celular + Individual + ZIP) */}
      {isDownloadModalOpen && (
        <div
          className="fixed inset-0 z-[9995] bg-stone-950/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
          style={{ height: '100dvh' }}
          onClick={() => { if (!isDownloading) setIsDownloadModalOpen(false); }}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl border border-stone-200 animate-reveal"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-stone-150 flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-stone-900 text-white flex items-center justify-center text-base">
                  ⬇️
                </div>
                <div>
                  <h3 className="font-serif-editorial text-lg text-stone-900 leading-tight">
                    Baixar Suas Fotos ({selectedPhotosForDownload.length})
                  </h3>
                  <p className="text-[10px] text-stone-400 uppercase tracking-widest font-bold mt-0.5">
                    Formato JPG • Pronto para a Galeria
                  </p>
                </div>
              </div>
              {!isDownloading && (
                <button
                  type="button"
                  onClick={() => setIsDownloadModalOpen(false)}
                  className="text-stone-400 hover:text-stone-700 text-2xl font-light w-9 h-9 rounded-full flex items-center justify-center hover:bg-stone-100"
                >
                  &times;
                </button>
              )}
            </div>

            {/* Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs text-stone-700 flex-1">
              {/* Progresso */}
              {isDownloading && (
                <div className="p-3.5 bg-stone-50 border border-stone-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-stone-800">
                    <span className="truncate pr-2">{downloadStatusText || 'Preparando fotos...'}</span>
                    <span className="font-mono flex-shrink-0">{downloadProgress}%</span>
                  </div>
                  <div className="w-full h-2 bg-stone-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-stone-900 transition-all duration-300"
                      style={{ width: `${downloadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Botão Síncrono Garantido no iPhone (caso o preparo tenha demorado alguns segundos) */}
              {readyShareBatch && !isDownloading && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-300 rounded-xl space-y-2.5 text-center animate-fade-in">
                  <p className="text-xs font-bold text-emerald-950">
                    ✅ {readyShareBatch.files.length} foto{readyShareBatch.files.length === 1 ? '' : 's'} pronta{readyShareBatch.files.length === 1 ? '' : 's'} em JPG!
                  </p>
                  <button
                    type="button"
                    onClick={handleTriggerPreparedShare}
                    className="w-full min-h-[48px] px-4 py-3 bg-emerald-700 hover:bg-emerald-800 active:scale-[0.99] text-white rounded-xl text-xs font-bold uppercase tracking-wider shadow-sm transition-all cursor-pointer"
                  >
                    📱 Toque aqui para Salvar na Galeria
                  </button>
                  <p className="text-[10.5px] text-emerald-800">
                    No menu que abrir, toque em <strong>&ldquo;Salvar Imagens&rdquo;</strong> para ir direto ao Rolo da Câmera.
                  </p>
                </div>
              )}

              {/* Opção 1: Salvar Direto na Galeria do Celular (JPG em lotes de até 10) */}
              {!isDownloading && selectedPhotosForDownload.length > 0 && (() => {
                const BATCH_SIZE = 10;
                const batches = [];
                for (let i = 0; i < selectedPhotosForDownload.length; i += BATCH_SIZE) {
                  batches.push({
                    start: i + 1,
                    end: Math.min(i + BATCH_SIZE, selectedPhotosForDownload.length),
                    items: selectedPhotosForDownload.slice(i, i + BATCH_SIZE)
                  });
                }

                return (
                  <div className="p-3.5 bg-stone-50 border border-stone-200 rounded-xl space-y-2.5">
                    <div className="space-y-0.5">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-stone-900 block">
                        📱 Salvar Direto na Galeria (JPG — sem ZIP)
                      </span>
                      <p className="text-[11px] text-stone-500 leading-relaxed">
                        {canShareFilesNatively
                          ? 'Abre o menu do celular — basta tocar em "Salvar Imagens" para salvar direto no app Fotos.'
                          : 'Baixa suas fotos em formato JPG diretamente para a pasta Downloads / Galeria.'}
                      </p>
                    </div>

                    {batches.length === 1 ? (
                      <button
                        type="button"
                        onClick={() => handleSaveBatchToGallery(batches[0].items, '')}
                        className="w-full min-h-[48px] px-4 py-3 bg-stone-900 hover:bg-stone-800 active:scale-[0.99] text-white rounded-xl text-xs font-bold uppercase tracking-wider shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <span>📱 Salvar {selectedPhotosForDownload.length} Foto{selectedPhotosForDownload.length === 1 ? '' : 's'} na Galeria (JPG)</span>
                      </button>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {batches.map((b, idx) => {
                          const allSaved = b.items.every((p) => savedPhotoIds.has(p.id));
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => handleSaveBatchToGallery(b.items, `(Parte ${idx + 1})`)}
                              className={`min-h-[44px] px-3 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-wider border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                                allSaved
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                  : 'bg-stone-900 hover:bg-stone-800 text-white border-stone-900 shadow-2xs'
                              }`}
                            >
                              <span>{allSaved ? '✓' : '📱'}</span>
                              <span>Fotos {b.start} a {b.end} ({b.items.length})</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Opção 2: Baixar Foto por Foto em JPG */}
              {!isDownloading && selectedPhotosForDownload.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500">
                      🖼️ Ou baixe foto por foto (JPG)
                    </span>
                    <span className="text-[10px] text-stone-400">
                      {savedPhotoIds.size}/{selectedPhotosForDownload.length} salvas
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {selectedPhotosForDownload.map((photo, idx) => {
                      const isSaved = savedPhotoIds.has(photo.id);
                      const isThisLoading = downloadingSingleId === photo.id;
                      return (
                        <div
                          key={photo.id}
                          className="border border-stone-200 rounded-xl overflow-hidden bg-white flex flex-col"
                        >
                          <div className="aspect-[4/3] bg-stone-100 relative overflow-hidden">
                            <img
                              src={photo.url_thumb || photo.url_storage}
                              alt={photo.name}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                            {isSaved && (
                              <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-bold uppercase shadow">
                                ✓ Salva
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={Boolean(downloadingSingleId)}
                            onClick={() => handleDownloadSingleJpg(photo, idx)}
                            className={`w-full py-2 px-2 text-[10px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                              isThisLoading
                                ? 'bg-stone-100 text-stone-500'
                                : isSaved
                                  ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                  : 'bg-white text-stone-800 hover:bg-stone-100'
                            }`}
                          >
                            <span>{isThisLoading ? '⏳ Salvando...' : isSaved ? '↻ Salvar JPG' : '⬇️ Salvar JPG'}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Opção 3: ZIP (Computador / Muitas fotos) */}
              {!isDownloading && selectedPhotosForDownload.length > 1 && (
                <div className="pt-2 border-t border-stone-150">
                  <button
                    type="button"
                    onClick={handleDownloadZIP}
                    className="w-full py-2.5 px-4 bg-white hover:bg-stone-50 border border-stone-300 text-stone-700 rounded-xl text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>📦 Baixar Todas em Arquivo ZIP (ideal para computador)</span>
                  </button>
                </div>
              )}
            </div>

            <div
              className="px-5 py-3 border-t border-stone-150 bg-stone-50/70 text-[10px] text-stone-400 text-center flex-shrink-0"
              style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
            >
              Todas as fotos são convertidas automaticamente para <strong>JPG de alta qualidade</strong>.
            </div>
          </div>
        </div>
      )}

      {/* Toast flutuante de alerta de segurança */}
      {securityToast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[10000] bg-stone-900/95 text-white border border-white/15 px-5 py-3 rounded-xl shadow-2xl backdrop-blur-md flex items-center gap-2.5 text-xs font-medium animate-fade-in pointer-events-none">
          <span className="text-sm">🛡️</span>
          <span>{securityToast}</span>
        </div>
      )}

    </div>
  );
}
