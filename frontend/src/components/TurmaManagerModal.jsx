import React, { useState, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  imageToJpegDataUrl,
  prepareSelfieFacesAws,
  searchEventFacesAws
} from '../lib/faceRecognition';
import FormaturaImportModal from './FormaturaImportModal';

export default function TurmaManagerModal({
  evento,
  allEventos = [],
  clientes = [],
  onClose,
  onImportGalleriesIntoTurma,
  onUploadClientReferenceFace,
  onUpdateTurmaClientData,
  onUpdateTurmaGeneralPhotos,
  onSaveTurmaDistribution,
  onBulkUpdatePhotosCategory,
  onUpdateClientSelectionLimit,
  onAssociateClientToEvent,
  onBatchImportFormaturaClients,
  onSplitMergedSiblingsInTurma,
  onMigrateTurmaVisiveisToChunks,
  onIndexEventFaces,
  showToast
}) {
  const [activeTab, setActiveTab] = useState('alunos'); // 'alunos' | 'importar' | 'distribuir' | 'conferencia'
  const [showFormaturaImportModal, setShowFormaturaImportModal] = useState(false);
  const [isSplittingSiblings, setIsSplittingSiblings] = useState(false);
  const [isMigratingVisiveis, setIsMigratingVisiveis] = useState(false);
  const [transferModalClient, setTransferModalClient] = useState(null); // { id, nome, visibleIds }
  const [transferTargetId, setTransferTargetId] = useState('');
  const [transferMode, setTransferMode] = useState('move'); // 'move' | 'swap' | 'copy'
  const [isTransferring, setIsTransferring] = useState(false);

  // Estado de seleção parcial dentro do modal "👁️ Fotos (X)" de um aluno
  const [manageSelectedIds, setManageSelectedIds] = useState(new Set());
  const [manageMoveTargetId, setManageMoveTargetId] = useState('');
  const [manageTargetCategory, setManageTargetCategory] = useState('');
  const [managePage, setManagePage] = useState(1);
  const [isMovingPartial, setIsMovingPartial] = useState(false);

  // Refs para Shift+Clique e Arrastar (pintar seleção) na Conferência e no modal 👁️ Fotos
  const lastConfClickedIdRef = useRef(null);
  const isDraggingConfRef = useRef(false);
  const dragConfValueRef = useRef(true);
  const lastManageClickedIdRef = useRef(null);
  const isDraggingManageRef = useRef(false);
  const dragManageValueRef = useRef(true);

  // Estado da Aba 1 (Alunos & Carômetro)
  const [studentSearch, setStudentSearch] = useState('');
  const [associateClientId, setAssociateClientId] = useState('');
  const [facePickerModal, setFacePickerModal] = useState(null); // { clientId, clientName, faces: [{ id, imageDataUrl }] }
  const [galleryPhotoPickerClient, setGalleryPhotoPickerClient] = useState(null); // { clientId, clientName }
  const [managePhotosClient, setManagePhotosClient] = useState(null); // { clientId, clientName }
  const [busyClientId, setBusyClientId] = useState(null);
  const [busyStatusText, setBusyStatusText] = useState('');
  const [limitDrafts, setLimitDrafts] = useState({});
  const fileInputRef = useRef(null);
  const fileTargetClientRef = useRef(null);

  // Estado da Aba 2 (Importar Galerias Existentes)
  const [importSearch, setImportSearch] = useState('');
  const [selectedImportIds, setSelectedImportIds] = useState(new Set());
  const [importCategory, setImportCategory] = useState(
    (Array.isArray(evento?.categorias_fotos) && evento.categorias_fotos[0]) || 'Ensaio'
  );
  const [isImporting, setIsImporting] = useState(false);
  const [importSummary, setImportSummary] = useState(null);

  // Estado da Aba 3 (Distribuição Facial em Lote)
  const [threshold, setThreshold] = useState(80);
  const [selectedDistributeClientIds, setSelectedDistributeClientIds] = useState(null); // null = todos com referência
  const [isIndexingFaces, setIsIndexingFaces] = useState(false);
  const [indexProgress, setIndexProgress] = useState(null);
  const cancelIndexRef = useRef(false);
  const [isDistributing, setIsDistributing] = useState(false);
  const [distributeProgress, setDistributeProgress] = useState(null);
  const [distributeSummary, setDistributeSummary] = useState(null);

  // Estado da Aba 4 (Conferência & Fotos Gerais)
  const [confFilter, setConfFilter] = useState('unassigned'); // 'unassigned' | 'general' | 'all'
  const [confCategory, setConfCategory] = useState('all');
  const [confStudentFilter, setConfStudentFilter] = useState('all');
  const [confPage, setConfPage] = useState(1);
  const [selectedConfPhotoIds, setSelectedConfPhotoIds] = useState(new Set());
  const [assignTargetClientId, setAssignTargetClientId] = useState('');
  const [bulkTargetCategory, setBulkTargetCategory] = useState('');
  const [isSavingConf, setIsSavingConf] = useState(false);

  const notify = (msg, type = 'success') => {
    if (showToast) showToast(msg, type);
    else alert(msg);
  };

  // Lista normalizada de fotos da turma
  const allPhotos = useMemo(() => {
    return (evento?.fotos || []).map((p, idx) => {
      if (typeof p === 'string') {
        return { id: p, url_storage: p, url_thumb: '', name: `Foto ${idx + 1}`, cena: '' };
      }
      return {
        id: p.id || p.url_storage || `photo_${idx}`,
        url_storage: p.url_storage || p.url || '',
        url_thumb: p.url_thumb || '',
        name: p.name || `Foto ${idx + 1}`,
        cena: p.cena || ''
      };
    });
  }, [evento?.fotos]);

  const photoById = useMemo(() => {
    const map = new Map();
    allPhotos.forEach((p) => map.set(p.id, p));
    return map;
  }, [allPhotos]);

  // Alunos vinculados à turma
  const turmaClients = useMemo(() => {
    const idSet = new Set(evento?.clientes_permitidos || []);
    if (evento?.id_cliente) idSet.add(evento.id_cliente);
    if (evento?.selecoes_clientes) {
      Object.keys(evento.selecoes_clientes).forEach((cid) => idSet.add(cid));
    }
    return Array.from(idSet)
      .map((cid) => {
        const cli = clientes.find((c) => c.id === cid) || { id: cid, nome: 'Aluno / Cliente', email: '' };
        const sel = (evento?.selecoes_clientes && evento.selecoes_clientes[cid]) || {};
        return {
          ...cli,
          sel,
          visibleIds: Array.isArray(sel.fotos_visiveis) ? sel.fotos_visiveis : [],
          selectedIds: Array.isArray(sel.fotos_selecionadas) ? sel.fotos_selecionadas : [],
          refUrl: sel.foto_referencia_url || '',
          limite:
            sel.limite_fotos !== undefined && sel.limite_fotos !== null
              ? sel.limite_fotos
              : evento?.limite_fotos ?? null
        };
      })
      .sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));
  }, [evento, clientes]);

  const unlinkedClients = useMemo(() => {
    const linkedIds = new Set(turmaClients.map((c) => c.id));
    return clientes
      .filter((c) => !linkedIds.has(c.id))
      .sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));
  }, [clientes, turmaClients]);

  const generalPhotoIdsSet = useMemo(
    () => new Set(evento?.fotos_gerais_turma || []),
    [evento?.fotos_gerais_turma]
  );

  // Mapa: photoId -> lista de nomes de alunos atribuídos
  const photoOwnersMap = useMemo(() => {
    const map = new Map();
    turmaClients.forEach((c) => {
      c.visibleIds.forEach((pid) => {
        if (!map.has(pid)) map.set(pid, []);
        map.get(pid).push(c);
      });
    });
    return map;
  }, [turmaClients]);

  const unassignedPhotos = useMemo(() => {
    return allPhotos.filter((p) => !generalPhotoIdsSet.has(p.id) && !photoOwnersMap.has(p.id));
  }, [allPhotos, generalPhotoIdsSet, photoOwnersMap]);

  const generalPhotos = useMemo(() => {
    return allPhotos.filter((p) => generalPhotoIdsSet.has(p.id));
  }, [allPhotos, generalPhotoIdsSet]);

  // Galerias disponíveis para importar (exclui a própria turma)
  const importableGalleries = useMemo(() => {
    const q = importSearch.trim().toLowerCase();
    return (allEventos || [])
      .filter((e) => e.id !== evento?.id)
      .filter((e) => {
        if (!q) return true;
        return (e.titulo || '').toLowerCase().includes(q);
      });
  }, [allEventos, evento?.id, importSearch]);

  // Alunos com foto de referência pronta para distribuição facial
  const clientsWithRef = useMemo(() => turmaClients.filter((c) => Boolean(c.refUrl)), [turmaClients]);
  const clientsWithoutRef = useMemo(() => turmaClients.filter((c) => !c.refUrl), [turmaClients]);

  const effectiveDistributeSet = useMemo(() => {
    if (selectedDistributeClientIds === null) {
      return new Set(clientsWithRef.map((c) => c.id));
    }
    return selectedDistributeClientIds;
  }, [selectedDistributeClientIds, clientsWithRef]);

  // Processar imagem (File ou URL) para definir foto de referência de um aluno
  const processReferenceImageForClient = async (clientId, clientName, fileOrUrl) => {
    if (!fileOrUrl) return;
    setBusyClientId(clientId);
    setBusyStatusText('Detectando rosto...');
    try {
      const result = await prepareSelfieFacesAws(fileOrUrl, (txt) => setBusyStatusText(txt));
      if (!result.faces || result.faces.length === 0) {
        notify(`Nenhum rosto detectado na foto para ${clientName}. Tente uma foto mais nítida de frente.`, 'error');
        return;
      }
      if (result.faces.length === 1) {
        setBusyStatusText('Salvando foto de referência...');
        await onUploadClientReferenceFace(evento.id, clientId, result.faces[0].imageDataUrl);
        notify(`Foto de referência de ${clientName} salva com sucesso!`, 'success');
      } else {
        // 2+ rostos: abre seletor para o fotógrafo clicar exatamente no rosto do aluno
        setFacePickerModal({
          clientId,
          clientName,
          faces: result.faces
        });
      }
    } catch (err) {
      console.error('[TURMA REF FACE] Erro:', err);
      notify(`Erro ao processar foto de referência: ${err?.message || 'tente novamente'}`, 'error');
    } finally {
      setBusyClientId(null);
      setBusyStatusText('');
    }
  };

  const handleConfirmPickedFace = async (faceDataUrl) => {
    if (!facePickerModal) return;
    const { clientId, clientName } = facePickerModal;
    setFacePickerModal(null);
    setBusyClientId(clientId);
    setBusyStatusText('Salvando rosto selecionado...');
    try {
      await onUploadClientReferenceFace(evento.id, clientId, faceDataUrl);
      notify(`Foto de referência de ${clientName} salva com sucesso!`, 'success');
    } catch (err) {
      notify(`Erro ao salvar rosto: ${err?.message || 'tente novamente'}`, 'error');
    } finally {
      setBusyClientId(null);
      setBusyStatusText('');
    }
  };

  const handleFileInputChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = fileTargetClientRef.current;
    if (!file || !target) return;
    await processReferenceImageForClient(target.id, target.nome, file);
  };

  // Importar galerias selecionadas (SEM apagar nem modificar as galerias originais)
  const handleRunImport = async () => {
    const ids = Array.from(selectedImportIds);
    if (ids.length === 0 || isImporting || !onImportGalleriesIntoTurma) return;
    setIsImporting(true);
    setImportSummary(null);
    try {
      const res = await onImportGalleriesIntoTurma(evento.id, ids, importCategory.trim());
      setImportSummary(res);
      setSelectedImportIds(new Set());
      notify(
        `Importação concluída: ${res.importedGalleries} galeria(s), ${res.importedClients} aluno(s), ${res.importedPhotos} foto(s) e ${res.preservedSelections} seleção(ões) preservada(s)!`,
        'success'
      );
    } catch (err) {
      console.error('[TURMA IMPORT] Erro:', err);
      notify(`Erro ao importar galerias: ${err?.message || 'tente novamente'}`, 'error');
    } finally {
      setIsImporting(false);
    }
  };

  // Indexar fotos novas na AWS Rekognition direto do modal
  const handleRunIndexFaces = async () => {
    if (isIndexingFaces || !onIndexEventFaces) return;
    cancelIndexRef.current = false;
    setIsIndexingFaces(true);
    setIndexProgress({ processed: 0, total: allPhotos.length, facesFound: 0, statusText: 'Iniciando indexação...' });
    try {
      const res = await onIndexEventFaces(evento.id, {
        onProgress: (p) => setIndexProgress(p),
        shouldCancelRef: cancelIndexRef
      });
      notify(
        `Indexação concluída! ${res.indexed || 0} fotos indexadas (${res.facesFound || 0} rostos encontrados).`,
        'success'
      );
    } catch (err) {
      notify(`Erro na indexação facial: ${err?.message || 'verifique a AWS Rekognition'}`, 'error');
    } finally {
      setIsIndexingFaces(false);
      setIndexProgress(null);
    }
  };

  // Distribuir fotos automaticamente por reconhecimento facial em lote
  const handleRunBatchDistribute = async () => {
    const targets = clientsWithRef.filter((c) => effectiveDistributeSet.has(c.id));
    if (targets.length === 0 || isDistributing) return;

    if ((evento?.rostos_indexados_count || 0) === 0) {
      notify('Indexe as fotos da turma no AWS Rekognition primeiro antes de distribuir.', 'error');
      return;
    }

    setIsDistributing(true);
    setDistributeSummary(null);
    const updatedMap = {};
    const details = [];
    let totalNewAssigned = 0;

    try {
      for (let i = 0; i < targets.length; i++) {
        const cli = targets[i];
        setDistributeProgress({
          current: i + 1,
          total: targets.length,
          studentName: cli.nome
        });

        try {
          const jpegDataUrl = await imageToJpegDataUrl(cli.refUrl, 800, 0.88);
          const searchRes = await searchEventFacesAws(evento.id, jpegDataUrl, threshold);
          const matchedIds = (searchRes.photoIds || []).filter((pid) => photoById.has(pid));

          const prevSet = new Set(cli.visibleIds);
          let addedForThis = 0;
          matchedIds.forEach((pid) => {
            if (!prevSet.has(pid)) {
              prevSet.add(pid);
              addedForThis += 1;
            }
          });

          updatedMap[cli.id] = Array.from(prevSet);
          totalNewAssigned += addedForThis;
          details.push({
            clientId: cli.id,
            nome: cli.nome,
            matchedTotal: matchedIds.length,
            addedNew: addedForThis,
            finalTotal: prevSet.size
          });
        } catch (cliErr) {
          console.warn(`[TURMA DISTRIBUTE] Falha para ${cli.nome}:`, cliErr);
          details.push({
            clientId: cli.id,
            nome: cli.nome,
            error: cliErr?.message || 'Falha na busca'
          });
        }
      }

      if (Object.keys(updatedMap).length > 0 && onSaveTurmaDistribution) {
        await onSaveTurmaDistribution(evento.id, updatedMap);
      }

      setDistributeSummary({
        processed: targets.length,
        totalNewAssigned,
        details
      });
      notify(
        `Distribuição concluída para ${targets.length} aluno(s)! +${totalNewAssigned} vínculo(s) novo(s) salvo(s).`,
        'success'
      );
    } catch (err) {
      notify(`Erro ao salvar distribuição: ${err?.message || 'tente novamente'}`, 'error');
    } finally {
      setIsDistributing(false);
      setDistributeProgress(null);
    }
  };

  // Ações da Aba 4 (Conferência)
  const confFilteredPhotos = useMemo(() => {
    let base =
      confFilter === 'unassigned'
        ? unassignedPhotos
        : confFilter === 'general'
          ? generalPhotos
          : allPhotos;
    if (confStudentFilter !== 'all') {
      const targetCli = turmaClients.find((c) => c.id === confStudentFilter);
      const cliPhotoSet = new Set(targetCli?.visibleIds || []);
      base = base.filter((p) => cliPhotoSet.has(p.id));
    }
    if (confCategory === '__none__') {
      base = base.filter((p) => !(p.cena || '').trim());
    } else if (confCategory !== 'all') {
      base = base.filter((p) => (p.cena || '') === confCategory);
    }
    return base;
  }, [confFilter, confCategory, confStudentFilter, unassignedPhotos, generalPhotos, allPhotos, turmaClients]);

  const CONF_PAGE_SIZE = 60;
  const confTotalPages = Math.max(1, Math.ceil(confFilteredPhotos.length / CONF_PAGE_SIZE));
  const safeConfPage = Math.min(confPage, confTotalPages);
  const confPagePhotos = useMemo(() => {
    const start = (safeConfPage - 1) * CONF_PAGE_SIZE;
    return confFilteredPhotos.slice(start, start + CONF_PAGE_SIZE);
  }, [confFilteredPhotos, safeConfPage]);

  const toggleSelectConfPhoto = (pid, e = null, orderedList = null) => {
    const isShift = Boolean(e && e.shiftKey);
    setSelectedConfPhotoIds((prev) => {
      const next = new Set(prev);
      const willSelect = !next.has(pid);
      if (isShift && lastConfClickedIdRef.current && Array.isArray(orderedList)) {
        const idxA = orderedList.findIndex((x) => x.id === lastConfClickedIdRef.current);
        const idxB = orderedList.findIndex((x) => x.id === pid);
        if (idxA !== -1 && idxB !== -1) {
          const start = Math.min(idxA, idxB);
          const end = Math.max(idxA, idxB);
          for (let i = start; i <= end; i += 1) {
            if (willSelect) next.add(orderedList[i].id);
            else next.delete(orderedList[i].id);
          }
          return next;
        }
      }
      if (willSelect) next.add(pid);
      else next.delete(pid);
      return next;
    });
    lastConfClickedIdRef.current = pid;
  };

  const handleMarkSelectedAsGeneral = async (shouldBeGeneral = true) => {
    if (selectedConfPhotoIds.size === 0 || isSavingConf || !onUpdateTurmaGeneralPhotos) return;
    setIsSavingConf(true);
    try {
      const next = new Set(evento?.fotos_gerais_turma || []);
      selectedConfPhotoIds.forEach((pid) => {
        if (shouldBeGeneral) next.add(pid);
        else next.delete(pid);
      });
      await onUpdateTurmaGeneralPhotos(evento.id, Array.from(next));
      setSelectedConfPhotoIds(new Set());
      notify(
        shouldBeGeneral
          ? 'Fotos marcadas como Gerais da Turma (visíveis para todos os pais).'
          : 'Fotos removidas das Gerais da Turma.',
        'success'
      );
    } catch (err) {
      notify(`Erro ao atualizar fotos gerais: ${err?.message || 'tente novamente'}`, 'error');
    } finally {
      setIsSavingConf(false);
    }
  };

  const handleAssignSelectedToClient = async () => {
    if (!assignTargetClientId || selectedConfPhotoIds.size === 0 || isSavingConf || !onUpdateTurmaClientData) return;
    const targetCli = turmaClients.find((c) => c.id === assignTargetClientId);
    if (!targetCli) return;
    setIsSavingConf(true);
    try {
      const nextVisible = Array.from(new Set([...targetCli.visibleIds, ...selectedConfPhotoIds]));
      await onUpdateTurmaClientData(evento.id, targetCli.id, { fotos_visiveis: nextVisible });
      const countAdded = selectedConfPhotoIds.size;
      setSelectedConfPhotoIds(new Set());
      notify(`${countAdded} foto(s) atribuída(s) a ${targetCli.nome}!`, 'success');
    } catch (err) {
      notify(`Erro ao atribuir fotos: ${err?.message || 'tente novamente'}`, 'error');
    } finally {
      setIsSavingConf(false);
    }
  };

  const handleBulkMoveCategory = async () => {
    const cleanCat = bulkTargetCategory.trim();
    if (!cleanCat || selectedConfPhotoIds.size === 0 || isSavingConf || !onBulkUpdatePhotosCategory) return;
    setIsSavingConf(true);
    try {
      const ids = Array.from(selectedConfPhotoIds);
      await onBulkUpdatePhotosCategory(evento.id, ids, cleanCat);
      setSelectedConfPhotoIds(new Set());
      notify(`${ids.length} foto(s) movida(s) para a categoria "${cleanCat}" (seleções dos pais preservadas)!`, 'success');
    } catch (err) {
      notify(`Erro ao mover categoria em lote: ${err?.message || 'tente novamente'}`, 'error');
    } finally {
      setIsSavingConf(false);
    }
  };

  if (!evento) return null;

  const totalPhotosCount = allPhotos.length;
  const indexedCount = evento.rostos_indexados_count || 0;
  const categoriesList = Array.from(
    new Set([
      ...(evento.categorias_fotos || []),
      ...allPhotos.map((p) => p.cena).filter(Boolean)
    ])
  );

  const filteredTurmaClients = turmaClients.filter((c) => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (c.nome || '').toLowerCase().includes(q) ||
      (c.aluno_nome || '').toLowerCase().includes(q) ||
      (c.responsavel_nome || '').toLowerCase().includes(q) ||
      (c.email || '').toLowerCase().includes(q)
    );
  });

  const mergedSiblingClients = useMemo(
    () => turmaClients.filter((c) => String(c.aluno_nome || '').includes('/')),
    [turmaClients]
  );

  // Detecta se há grande volume de fotos_visiveis ainda sem migração completa para subcoleção
  const totalAssignedRefs = useMemo(
    () => turmaClients.reduce((acc, c) => acc + (c.visibleIds?.length || 0), 0),
    [turmaClients]
  );
  const chunksCount = Object.keys(evento?._visiveisFromChunks || {}).length;
  const needsVisiveisMigration =
    Boolean(onMigrateTurmaVisiveisToChunks) &&
    totalAssignedRefs >= 2000 &&
    chunksCount < turmaClients.filter((c) => (c.visibleIds?.length || 0) > 0).length;

  const handleMigrateVisiveisClick = async () => {
    if (!onMigrateTurmaVisiveisToChunks || isMigratingVisiveis) return;
    setIsMigratingVisiveis(true);
    try {
      const res = await onMigrateTurmaVisiveisToChunks(evento.id);
      notify(
        `Turma otimizada! ${res?.migratedClients || 0} alunos (${res?.totalPhotoRefs || 0} vínculos) movidos para lotes individuais — limite de 1 MB desbloqueado!`,
        'success'
      );
    } catch (err) {
      console.error(err);
      notify('Erro ao otimizar turma: ' + (err?.message || ''), 'error');
    } finally {
      setIsMigratingVisiveis(false);
    }
  };

  const handleConfirmTransfer = async () => {
    if (!transferModalClient || !transferTargetId || isTransferring || !onSaveTurmaDistribution) return;
    const srcCli = turmaClients.find((c) => c.id === transferModalClient.id);
    const dstCli = turmaClients.find((c) => c.id === transferTargetId);
    if (!srcCli || !dstCli || srcCli.id === dstCli.id) return;

    setIsTransferring(true);
    try {
      const srcIds = [...(srcCli.visibleIds || [])];
      const dstIds = [...(dstCli.visibleIds || [])];
      const payload = {};

      if (transferMode === 'swap') {
        payload[srcCli.id] = dstIds;
        payload[dstCli.id] = srcIds;
      } else if (transferMode === 'copy') {
        payload[dstCli.id] = Array.from(new Set([...dstIds, ...srcIds]));
      } else {
        // move: tira do origem e acrescenta no destino
        payload[srcCli.id] = [];
        payload[dstCli.id] = Array.from(new Set([...dstIds, ...srcIds]));
      }

      await onSaveTurmaDistribution(evento.id, payload);
      notify(
        transferMode === 'swap'
          ? `Fotos trocadas entre ${srcCli.nome} e ${dstCli.nome}!`
          : transferMode === 'copy'
          ? `${srcIds.length} foto(s) copiadas para ${dstCli.nome}!`
          : `${srcIds.length} foto(s) movidas de ${srcCli.nome} para ${dstCli.nome}!`,
        'success'
      );
      setTransferModalClient(null);
      setTransferTargetId('');
    } catch (err) {
      console.error('[TRANSFER] Erro:', err);
      notify('Erro ao transferir fotos: ' + (err?.message || ''), 'error');
    } finally {
      setIsTransferring(false);
    }
  };

  const handleSplitSiblingsClick = async () => {
    if (!onSplitMergedSiblingsInTurma || mergedSiblingClients.length === 0 || isSplittingSiblings) return;
    setIsSplittingSiblings(true);
    try {
      const res = await onSplitMergedSiblingsInTurma(evento.id, mergedSiblingClients);
      notify(
        `Irmãos separados com sucesso! ${res?.createdCount || 0} cadastro(s) individual(is) criado(s) e vinculado(s) à turma.`,
        'success'
      );
    } catch (err) {
      console.error(err);
      notify('Erro ao separar irmãos.', 'error');
    } finally {
      setIsSplittingSiblings(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9990] bg-stone-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white text-stone-800 w-full max-w-5xl max-h-[92vh] rounded-2xl shadow-2xl border border-stone-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Input oculto para subir foto de referência do rosto */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileInputChange}
        />

        {/* Cabeçalho */}
        <div className="px-5 py-4 bg-stone-900 text-white flex items-center justify-between gap-3 flex-shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-base">🎓</span>
              <h2 className="text-sm sm:text-base font-bold tracking-wide truncate">
                Gerenciar Turma — {evento.titulo}
              </h2>
              <span className="text-[9px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-500/30 border border-indigo-300/40 text-indigo-100">
                Visão Privada por Aluno
              </span>
            </div>
            <p className="text-[11px] text-stone-300 mt-0.5">
              {turmaClients.length} aluno(s) &bull; {totalPhotosCount} foto(s) na turma &bull; {generalPhotos.length} geral(is) &bull; {unassignedPhotos.length} sem aluno
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center text-sm font-bold transition-colors flex-shrink-0 cursor-pointer"
            title="Fechar"
          >
            ✕
          </button>
        </div>

        {/* Navegação das 4 Abas */}
        <div className="px-4 pt-3 bg-stone-50 border-b border-stone-200 flex items-center gap-1.5 overflow-x-auto flex-shrink-0">
          {[
            { id: 'alunos', label: `👥 Alunos & Carômetro (${turmaClients.length})` },
            { id: 'importar', label: '📥 Importar Galerias (Backup Seguro)' },
            { id: 'distribuir', label: `⚡ Distribuir por Rosto (${clientsWithRef.length}/${turmaClients.length})` },
            { id: 'conferencia', label: `🔍 Conferência & Gerais (${unassignedPhotos.length})` }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3.5 py-2 rounded-t-lg text-[10.5px] font-bold uppercase tracking-wider whitespace-nowrap border-t border-x transition-colors cursor-pointer ${
                activeTab === t.id
                  ? 'bg-white text-stone-900 border-stone-200 -mb-px'
                  : 'bg-stone-100/70 text-stone-500 border-transparent hover:text-stone-800 hover:bg-stone-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Conteúdo Rolável */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 bg-white">
          {/* ================= ABA 1: ALUNOS & CARÔMETRO ================= */}
          {activeTab === 'alunos' && (
            <div className="space-y-4">
              {/* Barra de busca + vincular aluno */}
              <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between bg-stone-50 p-3 rounded-xl border border-stone-200">
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Filtrar aluno por nome ou e-mail..."
                  className="px-3 py-2 bg-white text-stone-900 placeholder:text-stone-400 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-stone-900 flex-1"
                />
                {onBatchImportFormaturaClients && (
                  <button
                    type="button"
                    onClick={() => setShowFormaturaImportModal(true)}
                    className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 shadow-2xs transition-colors"
                    title="Importar todos os pais e alunos de uma turma direto do Formatura Pro"
                  >
                    <span>🎓</span>
                    <span>Importar do Formatura Pro</span>
                  </button>
                )}
                {unlinkedClients.length > 0 && onAssociateClientToEvent && (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={associateClientId}
                      onChange={(e) => setAssociateClientId(e.target.value)}
                      className="px-2.5 py-2 bg-white text-stone-900 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-stone-900 max-w-[220px]"
                    >
                      <option value="">+ Vincular cliente cadastrado...</option>
                      {unlinkedClients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nome}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!associateClientId}
                      onClick={() => {
                        if (!associateClientId) return;
                        onAssociateClientToEvent(evento.id, associateClientId);
                        setAssociateClientId('');
                        notify('Aluno vinculado à turma!', 'success');
                      }}
                      className="px-3 py-2 bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                    >
                      Vincular
                    </button>
                  </div>
                )}
              </div>

              {needsVisiveisMigration && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="text-xs text-rose-950">
                    <strong>⚡ Turma grande ({totalAssignedRefs.toLocaleString('pt-BR')} vínculos):</strong>{' '}
                    O documento principal chegou perto do limite de 1 MB do banco. Clique ao lado para mover os vínculos para lotes individuais por aluno e liberar novas atribuições imediatamente.
                  </div>
                  <button
                    type="button"
                    disabled={isMigratingVisiveis}
                    onClick={handleMigrateVisiveisClick}
                    className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap flex-shrink-0 shadow-xs"
                  >
                    {isMigratingVisiveis ? 'Otimizando...' : '⚡ Desbloquear Limite 1 MB'}
                  </button>
                </div>
              )}

              {mergedSiblingClients.length > 0 && onSplitMergedSiblingsInTurma && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="text-xs text-amber-950">
                    <strong>✂️ {mergedSiblingClients.length} mãe(s)/pai(s) com 2 filhos mesclados no mesmo cadastro:</strong>{' '}
                    {mergedSiblingClients.map((c) => c.aluno_nome).join(' • ')}
                  </div>
                  <button
                    type="button"
                    disabled={isSplittingSiblings}
                    onClick={handleSplitSiblingsClick}
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap flex-shrink-0"
                  >
                    {isSplittingSiblings ? 'Separando...' : 'Separar em 1 cadastro por filho'}
                  </button>
                </div>
              )}

              {filteredTurmaClients.length === 0 ? (
                <div className="p-8 text-center border border-dashed border-stone-250 rounded-xl text-stone-500 text-xs space-y-1.5">
                  <p className="font-semibold text-stone-700">Nenhum aluno vinculado a esta turma ainda.</p>
                  <p className="text-[11px] text-stone-400">
                    Vincule clientes acima ou use a aba <strong>Importar Galerias</strong> para trazer alunos de galerias já existentes mantendo todas as seleções.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredTurmaClients.map((cli) => {
                    const isBusy = busyClientId === cli.id;
                    const draftLimit =
                      limitDrafts[cli.id] !== undefined
                        ? limitDrafts[cli.id]
                        : (cli.limite !== null && cli.limite !== undefined ? String(cli.limite) : '');

                    return (
                      <div
                        key={cli.id}
                        className="p-3 rounded-xl border border-stone-200 bg-white hover:border-stone-300 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-3"
                      >
                        {/* Esquerda: Foto de referência + Nome + Contadores */}
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-12 h-12 rounded-xl overflow-hidden border border-stone-200 bg-stone-100 flex-shrink-0 flex items-center justify-center relative">
                            {cli.refUrl ? (
                              <img
                                src={cli.refUrl}
                                alt={cli.nome}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-lg text-stone-400" title="Sem foto de referência">
                                👤
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-xs text-stone-900 truncate">{cli.nome}</span>
                              {cli.refUrl ? (
                                <span className="text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700">
                                  ✓ Rosto Ref.
                                </span>
                              ) : (
                                <span className="text-[8px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-700">
                                  Sem Ref.
                                </span>
                              )}
                            </div>
                            {(cli.aluno_nome || cli.responsavel_nome) && (
                              <div className="flex items-center gap-2 flex-wrap mt-0.5 text-[10.5px] text-stone-500">
                                {cli.aluno_nome && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-semibold">
                                    🎓 Aluno: {cli.aluno_nome}
                                  </span>
                                )}
                                {cli.responsavel_nome && (
                                  <span className="text-stone-500">
                                    Resp: <strong className="text-stone-700">{cli.responsavel_nome}</strong>
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="text-[10.5px] text-stone-500 flex items-center gap-2 flex-wrap mt-0.5">
                              <span>
                                📸 <strong className="text-stone-800">{cli.visibleIds.length}</strong> liberada(s)
                                {generalPhotos.length > 0 ? ` (+${generalPhotos.length} gerais)` : ''}
                              </span>
                              <span>&bull;</span>
                              <span>
                                ❤️ <strong className="text-emerald-700">{cli.selectedIds.length}</strong> selecionada(s)
                              </span>
                            </div>
                            {isBusy && (
                              <div className="text-[10px] text-indigo-700 font-semibold mt-0.5">
                                ⏳ {busyStatusText || 'Processando...'}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Direita: Pacote (Limite Total) + Botões de Referência e Fotos */}
                        <div className="flex items-center gap-2 flex-wrap justify-end">
                          {/* Limite Total do Pacote */}
                          <div className="flex items-center gap-1 bg-stone-50 border border-stone-200 rounded-lg px-2 py-1">
                            <span className="text-[9px] font-bold uppercase text-stone-500">Pacote:</span>
                            <input
                              type="number"
                              min="0"
                              value={draftLimit}
                              onChange={(e) => setLimitDrafts((prev) => ({ ...prev, [cli.id]: e.target.value }))}
                              onBlur={() => {
                                if (!onUpdateClientSelectionLimit) return;
                                const raw = limitDrafts[cli.id];
                                if (raw === undefined) return;
                                const parsed = raw.trim() === '' ? null : Math.max(0, parseInt(raw, 10) || 0);
                                onUpdateClientSelectionLimit(evento.id, cli.id, parsed);
                                setLimitDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[cli.id];
                                  return next;
                                });
                              }}
                              placeholder="Padrão"
                              className="w-14 px-1.5 py-0.5 bg-white border border-stone-200 rounded text-[11px] font-bold text-stone-900 text-center focus:outline-none focus:border-stone-900"
                              title="Limite total de fotos do pacote deste aluno (somando todos os eventos)"
                            />
                            <span className="text-[9px] text-stone-400">fotos</span>
                          </div>

                          {/* Enviar foto de referência do computador */}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              fileTargetClientRef.current = cli;
                              fileInputRef.current?.click();
                            }}
                            className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50"
                            title="Enviar foto do rosto do aluno do computador"
                          >
                            📤 Foto Ref.
                          </button>

                          {/* Escolher foto de referência entre as fotos já subidas */}
                          {allPhotos.length > 0 && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setGalleryPhotoPickerClient({ clientId: cli.id, clientName: cli.nome })}
                              className="px-2.5 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 border border-stone-200 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50"
                              title="Escolher uma foto já subida na galeria como referência de rosto"
                            >
                              🖼️ Da Galeria
                            </button>
                          )}

                          {/* Ver / Gerenciar fotos atribuídas a este aluno */}
                          <button
                            type="button"
                            onClick={() => {
                              setManagePhotosClient({ clientId: cli.id, clientName: cli.nome });
                              setManageSelectedIds(new Set());
                              setManageMoveTargetId('');
                              setManagePage(1);
                            }}
                            className="px-2.5 py-1.5 bg-white hover:bg-stone-50 text-stone-700 border border-stone-300 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                            title="Ver, mover ou remover fotos específicas deste aluno"
                          >
                            👁️ Fotos ({cli.visibleIds.length})
                          </button>

                          {/* Transferir ou Trocar fotos com outro pai/aluno da mesma turma */}
                          {cli.visibleIds.length > 0 && onSaveTurmaDistribution && turmaClients.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setTransferModalClient(cli);
                                setTransferTargetId('');
                                setTransferMode('move');
                              }}
                              className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                              title="Mover, trocar ou copiar as fotos deste aluno para outro pai/aluno da turma"
                            >
                              ⇄ Transferir
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ================= ABA 2: IMPORTAR GALERIAS EXISTENTES ================= */}
          {activeTab === 'importar' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <span>🛡️ Backup 100% preservado</span>
                </p>
                <p className="text-[11px] text-emerald-800 leading-relaxed">
                  As galerias selecionadas abaixo <strong>NÃO serão apagadas nem alteradas</strong>. Elas continuam funcionando normalmente com os links antigos dos pais como backup de segurança. Aqui nós apenas copiamos as referências das fotos, clientes, limites de pacote e <strong>todas as fotos já selecionadas</strong> para dentro desta Turma.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-stone-50 p-3.5 rounded-xl border border-stone-200">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-600 mb-1">
                    Categoria / Evento de Destino na Turma
                  </label>
                  <input
                    type="text"
                    value={importCategory}
                    onChange={(e) => setImportCategory(e.target.value)}
                    placeholder="Ex.: Ensaio, Colação, Baile..."
                    className="w-full px-3 py-2 bg-white text-stone-900 placeholder:text-stone-400 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-600 mb-1">
                    Buscar Galeria para Importar
                  </label>
                  <input
                    type="text"
                    value={importSearch}
                    onChange={(e) => setImportSearch(e.target.value)}
                    placeholder="Digite o nome da galeria..."
                    className="w-full px-3 py-2 bg-white text-stone-900 placeholder:text-stone-400 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-stone-900"
                  />
                </div>
              </div>

              {importSummary && (
                <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs flex items-center justify-between gap-2 flex-wrap">
                  <span>
                    ✅ <strong>Importação concluída:</strong> {importSummary.importedGalleries} galeria(s) agregada(s),{' '}
                    <strong>{importSummary.importedClients}</strong> novo(s) aluno(s),{' '}
                    <strong>{importSummary.importedPhotos}</strong> foto(s) adicionada(s) e{' '}
                    <strong>{importSummary.preservedSelections}</strong> seleção(ões) de pais preservada(s).
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('alunos')}
                    className="px-2.5 py-1 bg-sky-700 text-white rounded text-[10px] font-bold uppercase cursor-pointer"
                  >
                    Ver Alunos →
                  </button>
                </div>
              )}

              <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
                {importableGalleries.length === 0 ? (
                  <p className="text-center py-8 text-xs text-stone-400">Nenhuma outra galeria encontrada.</p>
                ) : (
                  importableGalleries.map((gal) => {
                    const isChecked = selectedImportIds.has(gal.id);
                    const pCount = gal.fotos_em_lotes
                      ? (gal.fotos_count || (gal.fotos || []).length)
                      : (gal.fotos || []).length;
                    const selEntries = Object.values(gal.selecoes_clientes || {});
                    const selPhotosCount = selEntries.reduce(
                      (acc, s) => acc + ((s?.fotos_selecionadas || []).length),
                      0
                    );
                    const cliIds = new Set(gal.clientes_permitidos || []);
                    if (gal.id_cliente) cliIds.add(gal.id_cliente);

                    return (
                      <label
                        key={gal.id}
                        className={`flex items-center justify-between gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                          isChecked
                            ? 'bg-indigo-50/70 border-indigo-300'
                            : 'bg-white border-stone-200 hover:bg-stone-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              setSelectedImportIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(gal.id)) next.delete(gal.id);
                                else next.add(gal.id);
                                return next;
                              });
                            }}
                            className="w-4 h-4 accent-indigo-700 cursor-pointer"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-stone-900 truncate">{gal.titulo}</p>
                            <p className="text-[10.5px] text-stone-500">
                              📷 {pCount} foto(s) &bull; 👥 {cliIds.size} cliente(s) &bull; ❤️{' '}
                              <strong className="text-emerald-700">{selPhotosCount} selecionada(s)</strong>
                              {gal.limite_fotos ? ` • Pacote: ${gal.limite_fotos}` : ''}
                            </p>
                          </div>
                        </div>
                        <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-stone-100 text-stone-500 flex-shrink-0">
                          Backup Mantido
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-stone-200">
                <span className="text-xs text-stone-600">
                  <strong>{selectedImportIds.size}</strong> galeria(s) marcada(s) para importar
                </span>
                <button
                  type="button"
                  disabled={selectedImportIds.size === 0 || isImporting}
                  onClick={handleRunImport}
                  className="px-4 py-2.5 bg-indigo-700 hover:bg-indigo-800 disabled:opacity-40 text-white rounded-xl text-xs font-bold uppercase tracking-wider shadow-sm transition-colors cursor-pointer"
                >
                  {isImporting
                    ? '⏳ Importando galerias...'
                    : `📥 Importar ${selectedImportIds.size || ''} Galeria(s) para a Turma`}
                </button>
              </div>
            </div>
          )}

          {/* ================= ABA 3: DISTRIBUIR POR RECONHECIMENTO FACIAL ================= */}
          {activeTab === 'distribuir' && (
            <div className="space-y-4">
              {/* Card de Status da Indexação AWS Rekognition */}
              <div className="p-4 rounded-xl border border-stone-200 bg-stone-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-stone-900">
                    1. Indexação Facial da Turma (AWS Rekognition)
                  </p>
                  <p className="text-[11px] text-stone-600">
                    <strong>{indexedCount}</strong> de <strong>{totalPhotosCount}</strong> foto(s) indexada(s) na nuvem.
                    {totalPhotosCount > indexedCount && (
                      <span className="text-amber-700 font-semibold">
                        {' '}Há {totalPhotosCount - indexedCount} foto(s) nova(s) aguardando indexação.
                      </span>
                    )}
                  </p>
                  {isIndexingFaces && indexProgress && (
                    <p className="text-[10.5px] text-indigo-700 font-semibold">
                      ⏳ {indexProgress.statusText || `${indexProgress.processed}/${indexProgress.total} fotos...`}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {isIndexingFaces ? (
                    <button
                      type="button"
                      onClick={() => {
                        cancelIndexRef.current = true;
                      }}
                      className="px-3 py-2 bg-rose-600 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                    >
                      Pausar
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={totalPhotosCount === 0}
                      onClick={handleRunIndexFaces}
                      className="px-3.5 py-2 bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                    >
                      {indexedCount >= totalPhotosCount && totalPhotosCount > 0
                        ? '✓ Todas Indexadas (Verificar Novas)'
                        : '⚡ Indexar Fotos Novas'}
                    </button>
                  )}
                </div>
              </div>

              {/* Card de Distribuição em Lote */}
              <div className="p-4 rounded-xl border border-stone-200 bg-white space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-stone-900">
                      2. Distribuir Fotos para os Alunos
                    </p>
                    <p className="text-[11px] text-stone-500">
                      O sistema busca todas as fotos de cada aluno e <strong>soma</strong> às fotos já atribuídas (nunca remove fotos importadas ou já selecionadas).
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase text-stone-500">Precisão:</span>
                    <select
                      value={threshold}
                      onChange={(e) => setThreshold(Number(e.target.value))}
                      className="px-2.5 py-1.5 bg-stone-50 border border-stone-200 rounded-lg text-xs font-semibold text-stone-800"
                    >
                      <option value={90}>90% — Alta Precisão</option>
                      <option value={80}>80% — Normal (Recomendado)</option>
                      <option value={70}>70% — Abrangente</option>
                    </select>
                  </div>
                </div>

                {clientsWithoutRef.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                    ⚠️ <strong>{clientsWithoutRef.length} aluno(s)</strong> ainda sem foto de referência cadastrada ({clientsWithoutRef.slice(0, 5).map((c) => c.nome).join(', ')}{clientsWithoutRef.length > 5 ? '...' : ''}). Cadastre na aba <strong>Alunos & Carômetro</strong> para incluí-los.
                  </div>
                )}

                {clientsWithRef.length === 0 ? (
                  <div className="p-6 text-center border border-dashed border-stone-200 rounded-xl text-xs text-stone-500">
                    Nenhum aluno possui foto de referência cadastrada ainda. Vá na aba <strong>Alunos & Carômetro</strong> e envie 1 foto do rosto de cada aluno.
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-[10.5px] text-stone-500">
                      <span>Selecione os alunos para processar ({effectiveDistributeSet.size}/{clientsWithRef.length}):</span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedDistributeClientIds(new Set(clientsWithRef.map((c) => c.id)))}
                          className="underline font-bold text-stone-700 cursor-pointer"
                        >
                          Marcar todos
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedDistributeClientIds(new Set())}
                          className="underline text-stone-500 cursor-pointer"
                        >
                          Limpar
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-[240px] overflow-y-auto pr-1">
                      {clientsWithRef.map((cli) => {
                        const checked = effectiveDistributeSet.has(cli.id);
                        return (
                          <label
                            key={cli.id}
                            className={`flex items-center gap-2.5 p-2 rounded-lg border cursor-pointer transition-colors ${
                              checked ? 'bg-indigo-50/70 border-indigo-300' : 'bg-white border-stone-200'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const next = new Set(effectiveDistributeSet);
                                if (next.has(cli.id)) next.delete(cli.id);
                                else next.add(cli.id);
                                setSelectedDistributeClientIds(next);
                              }}
                              className="w-3.5 h-3.5 accent-indigo-700"
                            />
                            <img
                              src={cli.refUrl}
                              alt={cli.nome}
                              className="w-8 h-8 rounded-md object-cover border border-stone-200 flex-shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-[11px] font-bold text-stone-900 truncate">{cli.nome}</p>
                              <p className="text-[9.5px] text-stone-500">{cli.visibleIds.length} foto(s) atuais</p>
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    {isDistributing && distributeProgress && (
                      <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 space-y-1.5">
                        <div className="flex justify-between text-xs font-bold text-indigo-900">
                          <span>Buscando fotos de {distributeProgress.studentName}...</span>
                          <span>
                            {distributeProgress.current}/{distributeProgress.total}
                          </span>
                        </div>
                        <div className="w-full h-2 bg-indigo-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-indigo-700 transition-all"
                            style={{ width: `${Math.round((distributeProgress.current / distributeProgress.total) * 100)}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {distributeSummary && (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5 text-xs text-emerald-900">
                        <p className="font-bold">
                          ✅ Distribuição finalizada: {distributeSummary.processed} aluno(s) processado(s), +{distributeSummary.totalNewAssigned} nova(s) foto(s) vinculada(s).
                        </p>
                        <div className="max-h-32 overflow-y-auto text-[10.5px] space-y-0.5 text-emerald-800">
                          {distributeSummary.details.map((d) => (
                            <div key={d.clientId}>
                              &bull; <strong>{d.nome}:</strong>{' '}
                              {d.error
                                ? `⚠️ ${d.error}`
                                : `${d.matchedTotal} encontrada(s) (+${d.addedNew} nova(s) → total ${d.finalTotal})`}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        disabled={isDistributing || effectiveDistributeSet.size === 0 || indexedCount === 0}
                        onClick={handleRunBatchDistribute}
                        className="px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 disabled:opacity-40 text-white rounded-xl text-xs font-bold uppercase tracking-wider shadow-sm transition-colors cursor-pointer"
                      >
                        {isDistributing
                          ? '⏳ Distribuindo fotos...'
                          : `🎯 Distribuir Fotos para ${effectiveDistributeSet.size} Aluno(s)`}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ================= ABA 4: CONFERÊNCIA & FOTOS GERAIS ================= */}
          {activeTab === 'conferencia' && (
            <div className="space-y-3">
              {/* Filtros */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-stone-50 p-3 rounded-xl border border-stone-200">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { id: 'unassigned', label: `Sem Aluno (${unassignedPhotos.length})` },
                    { id: 'general', label: `Gerais da Turma (${generalPhotos.length})` },
                    { id: 'all', label: `Todas (${allPhotos.length})` }
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setConfFilter(f.id);
                        setConfPage(1);
                        setSelectedConfPhotoIds(new Set());
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider border cursor-pointer ${
                        confFilter === f.id
                          ? 'bg-stone-900 text-white border-stone-900'
                          : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {turmaClients.length > 0 && (
                    <select
                      value={confStudentFilter}
                      onChange={(e) => {
                        const val = e.target.value;
                        setConfStudentFilter(val);
                        if (val !== 'all' && confFilter === 'unassigned') {
                          setConfFilter('all');
                        }
                        setConfPage(1);
                        setSelectedConfPhotoIds(new Set());
                      }}
                      className="px-2.5 py-1.5 bg-white border border-stone-200 rounded-lg text-xs text-stone-700 max-w-[190px]"
                      title="Filtrar fotos por aluno para organizar categorias mais rápido"
                    >
                      <option value="all">Todos os alunos</option>
                      {turmaClients.map((c) => (
                        <option key={c.id} value={c.id}>
                          👤 {c.nome} ({c.visibleIds.length})
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    value={confCategory}
                    onChange={(e) => {
                      setConfCategory(e.target.value);
                      setConfPage(1);
                      setSelectedConfPhotoIds(new Set());
                    }}
                    className="px-2.5 py-1.5 bg-white border border-stone-200 rounded-lg text-xs text-stone-700"
                  >
                    <option value="all">Todas as categorias</option>
                    <option value="__none__">Sem categoria</option>
                    {categoriesList.map((cat) => (
                      <option key={cat} value={cat}>
                        📁 {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Barra de Ações em Lote */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-indigo-900">
                    {selectedConfPhotoIds.size} selecionada(s)
                  </span>
                  {confFilteredPhotos.length > 0 && (
                    <>
                      {confTotalPages > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const allOnPage = confPagePhotos.every((p) => selectedConfPhotoIds.has(p.id));
                            setSelectedConfPhotoIds((prev) => {
                              const next = new Set(prev);
                              if (allOnPage) {
                                confPagePhotos.forEach((p) => next.delete(p.id));
                              } else {
                                confPagePhotos.forEach((p) => next.add(p.id));
                              }
                              return next;
                            });
                          }}
                          className="text-[10px] underline font-bold text-indigo-700 cursor-pointer"
                        >
                          Selecionar página
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const allFilteredSelected = confFilteredPhotos.every((p) => selectedConfPhotoIds.has(p.id));
                          if (allFilteredSelected) {
                            setSelectedConfPhotoIds(new Set());
                          } else {
                            setSelectedConfPhotoIds(new Set(confFilteredPhotos.map((p) => p.id)));
                          }
                        }}
                        className="text-[10px] underline font-bold text-emerald-700 cursor-pointer"
                        title="Seleciona todas as fotos do filtro atual em todas as páginas"
                      >
                        Selecionar todas ({confFilteredPhotos.length})
                      </button>
                      {selectedConfPhotoIds.size > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedConfPhotoIds(new Set())}
                          className="text-[10px] underline text-stone-500 hover:text-stone-800 cursor-pointer"
                        >
                          Limpar
                        </button>
                      )}
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={selectedConfPhotoIds.size === 0 || isSavingConf}
                    onClick={() => handleMarkSelectedAsGeneral(confFilter !== 'general')}
                    className="px-3 py-1.5 bg-sky-700 hover:bg-sky-800 disabled:opacity-40 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                  >
                    {confFilter === 'general' ? '✕ Remover de Geral' : '👥 Marcar como Geral da Turma'}
                  </button>

                  <div className="flex items-center gap-1">
                    <select
                      value={assignTargetClientId}
                      onChange={(e) => setAssignTargetClientId(e.target.value)}
                      className="px-2 py-1.5 bg-white text-stone-900 border border-indigo-200 rounded-lg text-[11px] max-w-[170px]"
                    >
                      <option value="">Atribuir ao aluno...</option>
                      {turmaClients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nome}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!assignTargetClientId || selectedConfPhotoIds.size === 0 || isSavingConf}
                      onClick={handleAssignSelectedToClient}
                      className="px-3 py-1.5 bg-indigo-700 hover:bg-indigo-800 disabled:opacity-40 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                    >
                      Atribuir
                    </button>
                  </div>

                  {onBulkUpdatePhotosCategory && (
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        list="turma-bulk-categories"
                        value={bulkTargetCategory}
                        onChange={(e) => setBulkTargetCategory(e.target.value)}
                        placeholder="Mover p/ categoria..."
                        className="px-2 py-1.5 bg-white text-stone-900 placeholder:text-stone-400 border border-emerald-300 rounded-lg text-[11px] w-[145px] focus:outline-none focus:border-emerald-700"
                      />
                      <datalist id="turma-bulk-categories">
                        {categoriesList.map((cat) => (
                          <option key={cat} value={cat} />
                        ))}
                      </datalist>
                      <button
                        type="button"
                        disabled={!bulkTargetCategory.trim() || selectedConfPhotoIds.size === 0 || isSavingConf}
                        onClick={handleBulkMoveCategory}
                        className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                        title="Move as fotos selecionadas para esta categoria mantendo todas as seleções dos pais intactas"
                      >
                        📁 Mover Cat.
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Grade de Miniaturas */}
              {confPagePhotos.length === 0 ? (
                <div className="p-8 text-center border border-dashed border-stone-200 rounded-xl text-xs text-stone-500">
                  {confFilter === 'unassigned'
                    ? '🎉 Todas as fotos já estão atribuídas a algum aluno ou marcadas como Gerais da Turma!'
                    : 'Nenhuma foto neste filtro.'}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2">
                    {confPagePhotos.map((p) => {
                      const isSel = selectedConfPhotoIds.has(p.id);
                      const isGeneral = generalPhotoIdsSet.has(p.id);
                      const owners = photoOwnersMap.get(p.id) || [];
                      return (
                        <div
                          key={p.id}
                          onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            if (e.shiftKey) {
                              e.preventDefault();
                              toggleSelectConfPhoto(p.id, e, confPageItems);
                              return;
                            }
                            const willSelect = !selectedConfPhotoIds.has(p.id);
                            isDraggingConfRef.current = true;
                            dragConfValueRef.current = willSelect;
                            lastConfClickedIdRef.current = p.id;
                            setSelectedConfPhotoIds((prev) => {
                              const next = new Set(prev);
                              if (willSelect) next.add(p.id);
                              else next.delete(p.id);
                              return next;
                            });
                          }}
                          onMouseEnter={() => {
                            if (!isDraggingConfRef.current) return;
                            setSelectedConfPhotoIds((prev) => {
                              const next = new Set(prev);
                              if (dragConfValueRef.current) next.add(p.id);
                              else next.delete(p.id);
                              return next;
                            });
                            lastConfClickedIdRef.current = p.id;
                          }}
                          onMouseUp={() => {
                            isDraggingConfRef.current = false;
                          }}
                          className={`relative rounded-lg overflow-hidden border-2 cursor-pointer transition-all bg-stone-100 aspect-square group select-none ${
                            isSel ? 'border-indigo-600 ring-2 ring-indigo-300' : 'border-stone-200 hover:border-stone-400'
                          }`}
                        >
                          <img
                            src={p.url_thumb || p.url_storage}
                            draggable={false}
                            alt={p.name}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute top-1 left-1">
                            <span
                              className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shadow ${
                                isSel ? 'bg-indigo-600 text-white' : 'bg-white/80 text-stone-500'
                              }`}
                            >
                              {isSel ? '✓' : ''}
                            </span>
                          </div>
                          {isGeneral && (
                            <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-sky-600 text-white text-[8px] font-extrabold uppercase">
                              Geral
                            </span>
                          )}
                          {p.cena && (
                            <span
                              className={`absolute ${isGeneral ? 'top-6' : 'top-1'} right-1 px-1.5 py-0.5 rounded bg-emerald-700/90 text-white text-[7.5px] font-bold uppercase max-w-[75%] truncate`}
                              title={`Categoria: ${p.cena}`}
                            >
                              📁 {p.cena}
                            </span>
                          )}
                          {owners.length > 0 && (
                            <div
                              className="absolute bottom-0 inset-x-0 bg-stone-900/75 text-white text-[8.5px] px-1.5 py-0.5 truncate"
                              title={owners.map((o) => o.nome).join(', ')}
                            >
                              {owners.length === 1 ? owners[0].nome : `${owners.length} alunos`}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {confTotalPages > 1 && (
                    <div className="flex items-center justify-center gap-3 pt-2 text-xs">
                      <button
                        type="button"
                        disabled={safeConfPage <= 1}
                        onClick={() => setConfPage(Math.max(1, safeConfPage - 1))}
                        className="px-3 py-1 rounded bg-white text-stone-700 border border-stone-200 disabled:opacity-40 cursor-pointer"
                      >
                        ← Anterior
                      </button>
                      <span className="text-stone-600 font-semibold">
                        Página {safeConfPage} de {confTotalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safeConfPage >= confTotalPages}
                        onClick={() => setConfPage(Math.min(confTotalPages, safeConfPage + 1))}
                        className="px-3 py-1 rounded bg-white text-stone-700 border border-stone-200 disabled:opacity-40 cursor-pointer"
                      >
                        Próxima →
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Sub-modal: Escolher Rosto quando a foto de referência tem 2+ pessoas */}
      {facePickerModal && (
        <div
          className="fixed inset-0 z-[10000] bg-stone-950/75 flex items-center justify-center p-4"
          onClick={() => setFacePickerModal(null)}
        >
          <div
            className="bg-white text-stone-800 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-stone-900">
                Clique no rosto de {facePickerModal.clientName}
              </h3>
              <button
                type="button"
                onClick={() => setFacePickerModal(null)}
                className="text-stone-400 hover:text-stone-700 font-bold"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-stone-500">
              Encontramos {facePickerModal.faces.length} rostos nesta foto. Selecione o rosto exato do aluno:
            </p>
            <div className="grid grid-cols-3 gap-3">
              {facePickerModal.faces.map((face) => (
                <button
                  key={face.id}
                  type="button"
                  onClick={() => handleConfirmPickedFace(face.imageDataUrl)}
                  className="rounded-xl overflow-hidden border-2 border-stone-200 hover:border-indigo-600 transition-all aspect-square cursor-pointer"
                >
                  <img src={face.imageDataUrl} alt="Rosto detectado" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Sub-modal: Escolher 1 foto já subida na galeria como referência do aluno */}
      {galleryPhotoPickerClient && (() => {
        const targetCli = turmaClients.find((c) => c.id === galleryPhotoPickerClient.clientId);
        const ownPhotos = (targetCli?.visibleIds || []).map((id) => photoById.get(id)).filter(Boolean);
        const candidatePhotos = ownPhotos.length > 0 ? ownPhotos : allPhotos.slice(0, 80);
        return (
          <div
            className="fixed inset-0 z-[10000] bg-stone-950/75 flex items-center justify-center p-4"
            onClick={() => setGalleryPhotoPickerClient(null)}
          >
            <div
              className="bg-white text-stone-800 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-stone-900">
                    Escolher foto de referência para {galleryPhotoPickerClient.clientName}
                  </h3>
                  <p className="text-[11px] text-stone-500">
                    {ownPhotos.length > 0
                      ? `Mostrando as ${ownPhotos.length} foto(s) já vinculadas a este aluno.`
                      : 'Mostrando fotos da turma (se houver mais de 1 rosto na foto, você poderá clicar no rosto exato).'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setGalleryPhotoPickerClient(null)}
                  className="text-stone-400 hover:text-stone-700 font-bold"
                >
                  ✕
                </button>
              </div>
              <div className="p-4 overflow-y-auto grid grid-cols-3 sm:grid-cols-5 gap-2">
                {candidatePhotos.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      const info = galleryPhotoPickerClient;
                      setGalleryPhotoPickerClient(null);
                      processReferenceImageForClient(info.clientId, info.clientName, p.url_storage || p.url_thumb);
                    }}
                    className="rounded-lg overflow-hidden border border-stone-200 hover:border-indigo-600 aspect-square bg-stone-100 cursor-pointer"
                  >
                    <img
                      src={p.url_thumb || p.url_storage}
                      alt={p.name}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Sub-modal: Ver / Mover selecionadas / Remover fotos atribuídas a um aluno */}
      {managePhotosClient && (() => {
        const targetCli = turmaClients.find((c) => c.id === managePhotosClient.clientId);
        const ownPhotos = (targetCli?.visibleIds || []).map((id) => photoById.get(id)).filter(Boolean);
        const selectedSet = new Set(targetCli?.selectedIds || []);
        const PAGE_SIZE = 60;
        const totalPages = Math.max(1, Math.ceil(ownPhotos.length / PAGE_SIZE));
        const safePage = Math.min(managePage, totalPages);
        const pagePhotos = ownPhotos.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

        const toggleManagePhoto = (pid, e = null) => {
          const isShift = Boolean(e && e.shiftKey);
          setManageSelectedIds((prev) => {
            const next = new Set(prev);
            const willSelect = !next.has(pid);
            if (isShift && lastManageClickedIdRef.current) {
              const idxA = pagePhotos.findIndex((x) => x.id === lastManageClickedIdRef.current);
              const idxB = pagePhotos.findIndex((x) => x.id === pid);
              if (idxA !== -1 && idxB !== -1) {
                const start = Math.min(idxA, idxB);
                const end = Math.max(idxA, idxB);
                for (let i = start; i <= end; i += 1) {
                  const itemId = pagePhotos[i].id;
                  if (!selectedSet.has(itemId)) {
                    if (willSelect) next.add(itemId);
                    else next.delete(itemId);
                  }
                }
                return next;
              }
            }
            if (willSelect) next.add(pid);
            else next.delete(pid);
            return next;
          });
          lastManageClickedIdRef.current = pid;
        };

        const handleBulkCategoryManage = async () => {
          const cleanCat = manageTargetCategory.trim();
          if (!cleanCat || manageSelectedIds.size === 0 || isMovingPartial || !onBulkUpdatePhotosCategory) return;
          setIsMovingPartial(true);
          try {
            const ids = Array.from(manageSelectedIds);
            await onBulkUpdatePhotosCategory(evento.id, ids, cleanCat);
            setManageSelectedIds(new Set());
            notify(`${ids.length} foto(s) movida(s) para a categoria "${cleanCat}"!`, 'success');
          } catch (err) {
            console.error('[MANAGE CAT] Erro:', err);
            notify('Erro ao mudar categoria das fotos.', 'error');
          } finally {
            setIsMovingPartial(false);
          }
        };

        const handleMoveSelectedPhotos = async () => {
          if (!targetCli || !manageMoveTargetId || manageSelectedIds.size === 0 || isMovingPartial || !onSaveTurmaDistribution) return;
          const dstCli = turmaClients.find((c) => c.id === manageMoveTargetId);
          if (!dstCli || dstCli.id === targetCli.id) return;
          setIsMovingPartial(true);
          try {
            const moveIds = Array.from(manageSelectedIds);
            const moveSet = new Set(moveIds);
            const nextSrcIds = (targetCli.visibleIds || []).filter((id) => !moveSet.has(id));
            const nextDstIds = Array.from(new Set([...(dstCli.visibleIds || []), ...moveIds]));
            await onSaveTurmaDistribution(evento.id, {
              [targetCli.id]: nextSrcIds,
              [dstCli.id]: nextDstIds
            });
            setManageSelectedIds(new Set());
            notify(`${moveIds.length} foto(s) movida(s) para ${dstCli.nome}!`, 'success');
          } catch (err) {
            console.error('[MOVE PARTIAL] Erro:', err);
            notify('Erro ao mover fotos selecionadas.', 'error');
          } finally {
            setIsMovingPartial(false);
          }
        };

        const handleRemoveSelectedPhotos = async () => {
          if (!targetCli || manageSelectedIds.size === 0 || isMovingPartial || !onUpdateTurmaClientData) return;
          setIsMovingPartial(true);
          try {
            const remSet = new Set(manageSelectedIds);
            const nextSrcIds = (targetCli.visibleIds || []).filter((id) => !remSet.has(id) || selectedSet.has(id));
            await onUpdateTurmaClientData(evento.id, targetCli.id, { fotos_visiveis: nextSrcIds });
            setManageSelectedIds(new Set());
            notify('Fotos desvinculadas deste aluno!', 'success');
          } catch (err) {
            console.error('[REMOVE PARTIAL] Erro:', err);
            notify('Erro ao desvincular fotos.', 'error');
          } finally {
            setIsMovingPartial(false);
          }
        };

        return (
          <div
            className="fixed inset-0 z-[10000] bg-stone-950/75 flex items-center justify-center p-3 sm:p-4"
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget && !isMovingPartial) setManagePhotosClient(null);
            }}
          >
            <div
              className="bg-white text-stone-900 rounded-2xl max-w-5xl w-full h-[88vh] flex flex-col overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Cabeçalho */}
              <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between gap-3 flex-shrink-0 bg-white">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-stone-900 truncate">
                    Fotos liberadas para {managePhotosClient.clientName} ({ownPhotos.length})
                  </h3>
                  <p className="text-[11px] text-stone-500">
                    Clique, segure <strong>Shift + Clique</strong> (intervalo) ou <strong>clique e arraste</strong> para selecionar várias fotos — depois mova de aluno, mude a categoria ou desvincule.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setManagePhotosClient(null)}
                  className="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold flex-shrink-0 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {/* Barra de ações em lote para fotos selecionadas */}
              <div className="px-5 py-2.5 bg-stone-50 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setManageSelectedIds((prev) => {
                        const next = new Set(prev);
                        pagePhotos.forEach((p) => {
                          if (!selectedSet.has(p.id)) next.add(p.id);
                        });
                        return next;
                      });
                    }}
                    className="px-2.5 py-1.5 bg-white hover:bg-stone-100 text-stone-800 border border-stone-300 rounded-lg text-[10px] font-bold uppercase cursor-pointer"
                  >
                    Selecionar página ({pagePhotos.length})
                  </button>
                  {manageSelectedIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setManageSelectedIds(new Set())}
                      className="px-2.5 py-1.5 bg-white hover:bg-stone-100 text-stone-600 border border-stone-300 rounded-lg text-[10px] font-bold uppercase cursor-pointer"
                    >
                      Limpar ({manageSelectedIds.size})
                    </button>
                  )}
                </div>

                {manageSelectedIds.size > 0 && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <select
                      value={manageMoveTargetId}
                      onChange={(e) => setManageMoveTargetId(e.target.value)}
                      style={{ color: '#1c1917', backgroundColor: '#ffffff' }}
                      className="px-2.5 py-1.5 bg-white text-stone-900 border border-indigo-300 rounded-lg text-xs max-w-[260px]"
                    >
                      <option value="" style={{ color: '#1c1917', backgroundColor: '#ffffff' }}>
                        Mover {manageSelectedIds.size} foto(s) para...
                      </option>
                      {turmaClients
                        .filter((c) => c.id !== targetCli?.id)
                        .map((c) => (
                          <option
                            key={c.id}
                            value={c.id}
                            style={{ color: '#1c1917', backgroundColor: '#ffffff' }}
                          >
                            {c.nome}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={!manageMoveTargetId || isMovingPartial}
                      onClick={handleMoveSelectedPhotos}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                    >
                      {isMovingPartial ? 'Movendo...' : `⇄ Mover (${manageSelectedIds.size})`}
                    </button>
                    {onBulkUpdatePhotosCategory && (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          list="manage-bulk-categories"
                          value={manageTargetCategory}
                          onChange={(e) => setManageTargetCategory(e.target.value)}
                          placeholder="Categoria (ex: BECA)"
                          style={{ color: '#1c1917', backgroundColor: '#ffffff' }}
                          className="px-2.5 py-1.5 bg-white text-stone-900 border border-stone-300 rounded-lg text-xs w-[150px]"
                        />
                        <datalist id="manage-bulk-categories">
                          {(Array.isArray(evento?.categorias_fotos) ? evento.categorias_fotos : []).map((cat) => (
                            <option key={cat} value={cat} />
                          ))}
                        </datalist>
                        <button
                          type="button"
                          disabled={!manageTargetCategory.trim() || isMovingPartial}
                          onClick={handleBulkCategoryManage}
                          className="px-2.5 py-1.5 bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                        >
                          🏷️ Categoria
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={isMovingPartial}
                      onClick={handleRemoveSelectedPhotos}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                    >
                      ✕ Desvincular
                    </button>
                  </div>
                )}
              </div>

              {/* Grade de Fotos (scroll próprio, sem sobreposição) */}
              <div
                className="flex-1 min-h-0 overflow-y-auto p-4 bg-stone-100/60 select-none"
                onMouseUp={() => {
                  isDraggingManageRef.current = false;
                }}
                onMouseLeave={() => {
                  isDraggingManageRef.current = false;
                }}
              >
                {ownPhotos.length === 0 ? (
                  <p className="text-center text-xs text-stone-400 py-12">
                    Nenhuma foto individual vinculada ainda.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
                    {pagePhotos.map((p) => {
                      const isSelectedByParent = selectedSet.has(p.id);
                      const isChecked = manageSelectedIds.has(p.id);
                      return (
                        <div
                          key={p.id}
                          onMouseDown={(e) => {
                            if (e.button !== 0 || isSelectedByParent) return;
                            if (e.shiftKey) {
                              e.preventDefault();
                              toggleManagePhoto(p.id, e);
                              return;
                            }
                            const willSelect = !manageSelectedIds.has(p.id);
                            isDraggingManageRef.current = true;
                            dragManageValueRef.current = willSelect;
                            lastManageClickedIdRef.current = p.id;
                            setManageSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (willSelect) next.add(p.id);
                              else next.delete(p.id);
                              return next;
                            });
                          }}
                          onMouseEnter={() => {
                            if (!isDraggingManageRef.current || isSelectedByParent) return;
                            setManageSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (dragManageValueRef.current) next.add(p.id);
                              else next.delete(p.id);
                              return next;
                            });
                            lastManageClickedIdRef.current = p.id;
                          }}
                          className={`relative rounded-xl overflow-hidden border-2 bg-stone-200 aspect-square transition-all select-none ${
                            isChecked
                              ? 'border-indigo-600 ring-2 ring-indigo-400/50'
                              : 'border-white hover:border-stone-400'
                          } ${isSelectedByParent ? 'cursor-default' : 'cursor-pointer'}`}
                        >
                          <img
                            src={p.url_thumb || p.url_storage}
                            alt={p.name}
                            loading="lazy"
                            draggable={false}
                            className="w-full h-full object-cover block pointer-events-none"
                          />
                          {!isSelectedByParent && (
                            <div
                              className={`absolute top-1.5 left-1.5 w-5 h-5 rounded-md border flex items-center justify-center text-[11px] font-bold shadow ${
                                isChecked
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'bg-white/90 border-stone-400 text-transparent'
                              }`}
                            >
                              ✓
                            </div>
                          )}
                          {isSelectedByParent ? (
                            <span
                              className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-bold shadow"
                              title="Selecionada pelo pai"
                            >
                              ❤️ Escolhida
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                const nextIds = (targetCli?.visibleIds || []).filter((id) => id !== p.id);
                                await onUpdateTurmaClientData(evento.id, targetCli.id, { fotos_visiveis: nextIds });
                              }}
                              className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold flex items-center justify-center shadow cursor-pointer"
                              title="Desvincular foto deste aluno"
                            >
                              ✕
                            </button>
                          )}
                          <span className="absolute bottom-0 inset-x-0 bg-stone-900/75 text-white text-[9px] px-2 py-0.5 truncate">
                            {p.name}{p.cena ? ` • ${p.cena}` : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Paginação */}
              {totalPages > 1 && (
                <div className="px-5 py-2.5 bg-white border-t border-stone-200 flex items-center justify-between text-xs text-stone-700 flex-shrink-0">
                  <span>
                    Página <strong>{safePage}</strong> de <strong>{totalPages}</strong> ({ownPhotos.length} fotos)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setManagePage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 bg-stone-100 hover:bg-stone-200 disabled:opacity-40 text-stone-800 rounded-lg font-bold cursor-pointer"
                    >
                      ← Anterior
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setManagePage((p) => Math.min(totalPages, p + 1))}
                      className="px-3 py-1 bg-stone-100 hover:bg-stone-200 disabled:opacity-40 text-stone-800 rounded-lg font-bold cursor-pointer"
                    >
                      Próxima →
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {transferModalClient && (
        <div
          className="fixed inset-0 z-[10005] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget && !isTransferring) setTransferModalClient(null);
          }}
        >
          <div
            className="bg-white text-stone-900 rounded-2xl shadow-2xl border border-stone-200 w-full max-w-lg p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-stone-900">⇄ Transferir Fotos para Outro Pai/Aluno</h3>
                <p className="text-[11px] text-stone-600 mt-0.5">
                  Origem: <strong className="text-stone-900">{transferModalClient.nome}</strong> ({transferModalClient.visibleIds.length} foto(s))
                </p>
              </div>
              <button
                type="button"
                disabled={isTransferring}
                onClick={() => setTransferModalClient(null)}
                className="w-7 h-7 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-600 mb-1">
                  Pai / Aluno de Destino
                </label>
                <select
                  value={transferTargetId}
                  onChange={(e) => setTransferTargetId(e.target.value)}
                  style={{ color: '#1c1917', backgroundColor: '#ffffff' }}
                  className="w-full px-3 py-2.5 bg-white text-stone-900 border border-stone-300 rounded-xl text-xs font-medium focus:outline-none focus:border-indigo-600"
                >
                  <option value="" style={{ color: '#1c1917', backgroundColor: '#ffffff' }}>
                    Selecione o pai/aluno certo...
                  </option>
                  {turmaClients
                    .filter((c) => c.id !== transferModalClient.id)
                    .map((c) => (
                      <option
                        key={c.id}
                        value={c.id}
                        style={{ color: '#1c1917', backgroundColor: '#ffffff' }}
                      >
                        {c.nome} ({c.visibleIds.length} fotos)
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-600 mb-1.5">
                  O que fazer com TODAS as {transferModalClient.visibleIds.length} fotos?
                </label>
                <p className="text-[11px] text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg px-2.5 py-1.5 mb-2">
                  💡 Para mover apenas <strong>algumas fotos específicas</strong>, clique em <strong>👁️ Fotos</strong> no card do aluno e marque só as que quer mover!
                </p>
                <div className="space-y-1.5 text-xs text-stone-800">
                  <label className="flex items-start gap-2 p-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 cursor-pointer">
                    <input
                      type="radio"
                      name="transferMode"
                      value="move"
                      checked={transferMode === 'move'}
                      onChange={() => setTransferMode('move')}
                      className="mt-0.5"
                    />
                    <span className="text-stone-800">
                      <strong className="text-stone-900">Mover todas</strong> — retira de {transferModalClient.nome.split('—')[0].trim()} e passa tudo para o destino.
                    </span>
                  </label>
                  <label className="flex items-start gap-2 p-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 cursor-pointer">
                    <input
                      type="radio"
                      name="transferMode"
                      value="swap"
                      checked={transferMode === 'swap'}
                      onChange={() => setTransferMode('swap')}
                      className="mt-0.5"
                    />
                    <span className="text-stone-800">
                      <strong className="text-stone-900">Trocar (⇄ Inverter)</strong> — troca as fotos entre os dois pais (se ficaram invertidos).
                    </span>
                  </label>
                  <label className="flex items-start gap-2 p-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 cursor-pointer">
                    <input
                      type="radio"
                      name="transferMode"
                      value="copy"
                      checked={transferMode === 'copy'}
                      onChange={() => setTransferMode('copy')}
                      className="mt-0.5"
                    />
                    <span className="text-stone-800">
                      <strong className="text-stone-900">Copiar todas</strong> — mantém nos dois pais ao mesmo tempo.
                    </span>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
              <button
                type="button"
                disabled={isTransferring}
                onClick={() => setTransferModalClient(null)}
                className="px-3.5 py-2 bg-stone-100 hover:bg-stone-200 text-stone-800 rounded-xl text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!transferTargetId || isTransferring}
                onClick={handleConfirmTransfer}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold uppercase tracking-wider cursor-pointer"
              >
                {isTransferring ? 'Transferindo...' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showFormaturaImportModal && onBatchImportFormaturaClients && (
        <FormaturaImportModal
          evento={evento}
          allEventos={allEventos}
          clientes={clientes}
          onClose={() => setShowFormaturaImportModal(false)}
          onBatchImportFormaturaClients={onBatchImportFormaturaClients}
          showToast={showToast}
        />
      )}
    </div>,
    document.body
  );
}
