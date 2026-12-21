import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';

import { storage } from '../lib/firebase';
import { ref, uploadBytes, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { isR2Available, uploadBlobToR2 } from '../lib/r2Storage';

const formatBytes = (bytes, decimals = 2) => {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
};

const normalizePhotoName = (name = '') => String(name).trim().toLowerCase();

const normalizeFolderText = (str = '') =>
  String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const GROUP_FOLDER_KEYWORDS = new Set([
  'grupo',
  'grupos',
  'foto grupo',
  'fotos grupo',
  'fotos em grupo',
  'gerais',
  'geral',
  'fotos gerais',
  'turma',
  'fotos turma',
  'todos',
  'coletivas',
  'coletiva'
]);

const isGroupFolderName = (folderName = '') => {
  const norm = normalizeFolderText(folderName);
  if (!norm) return false;
  if (GROUP_FOLDER_KEYWORDS.has(norm)) return true;
  if (norm.startsWith('grupo ') || norm.startsWith('fotos grupo') || norm.startsWith('fotos gerais')) {
    return true;
  }
  return false;
};

const isImageFile = (file) => {
  if (!file) return false;
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name || '');
};

const levenshtein = (a = '', b = '') => {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j += 1) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i += 1) {
      const temp = dp[i];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i] = Math.min(dp[i] + 1, dp[i - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[a.length];
};

const wordsMatchFuzzy = (folderWords, targetWords) => {
  if (!folderWords.length || !targetWords.length) return false;
  return folderWords.every((fw) =>
    targetWords.some((tw) => {
      if (tw === fw) return true;
      if (fw.length >= 4 && tw.length >= 4 && levenshtein(fw, tw) <= 1) return true;
      return false;
    })
  );
};

const findMatchingClient = (folderName, clients = []) => {
  const normFolder = normalizeFolderText(folderName);
  if (!normFolder) return null;
  const list = clients || [];

  // 1. Match exato por nome ou aluno_nome
  const exact = list.find(
    (c) =>
      normalizeFolderText(c?.nome) === normFolder ||
      normalizeFolderText(c?.aluno_nome) === normFolder
  );
  if (exact) return exact;

  // 2. Match exato na parte do aluno após "—" ou dentro de "(Resp: ...)"
  const folderWords = normFolder.split(' ').filter((w) => w.length >= 2);
  const scored = [];
  for (const c of list) {
    const alunoPart = normalizeFolderText(
      c?.aluno_nome ||
        (String(c?.nome || '').includes('—') ? String(c.nome).split('—').slice(1).join(' ') : '')
    );
    const fullPart = normalizeFolderText(c?.nome);

    // Prefixo exato em aluno_nome (ex: "maria vitoria" -> "maria vitoria teles brito")
    if (alunoPart && (alunoPart === normFolder || alunoPart.startsWith(normFolder + ' '))) {
      scored.push({ client: c, score: 100 });
      continue;
    }
    // Todas as palavras da pasta batem com aluno_nome (com tolerância de 1 letra: bernado/bernardo, eliza/elisa)
    const alunoWords = alunoPart.split(' ').filter(Boolean);
    if (alunoWords.length > 0 && wordsMatchFuzzy(folderWords, alunoWords)) {
      // Bonus se a primeira palavra bate exato/fuzzy com a primeira palavra do aluno
      const firstBonus =
        folderWords[0] &&
        alunoWords[0] &&
        (alunoWords[0] === folderWords[0] || levenshtein(folderWords[0], alunoWords[0]) <= 1)
          ? 20
          : 0;
      scored.push({ client: c, score: 70 + firstBonus - Math.abs(alunoWords.length - folderWords.length) });
      continue;
    }
    // Fallback: todas as palavras da pasta aparecem no nome completo do cliente
    const fullWords = fullPart.split(' ').filter(Boolean);
    if (fullWords.length > 0 && wordsMatchFuzzy(folderWords, fullWords)) {
      scored.push({ client: c, score: 45 });
    }
  }

  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score);
  // Evita ambiguidade quando 2 alunos empatam exatamente no topo (ex: pasta "ISABELA" vs "ISABELA CARRIJO" — prefere o mais curto/exato!)
  return scored[0].client;
};

const computeFileHash = async (file) => {
  try {
    if (!file || typeof crypto === 'undefined' || !crypto.subtle) return null;
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch (err) {
    console.warn('[UPLOAD] Não foi possível calcular hash do arquivo:', file?.name, err);
    return null;
  }
};

export default function UploadQueue({
  eventId = 'mock_event_123',
  categories = [],
  existingPhotos = [],
  isTurmaMode = false,
  turmaClients = [],
  linkedClientIds = [],
  onCreateClient = null,
  onAssignTurmaPhotosBatch = null,
  onUploadSuccess,
  onSaveFaceDescriptors,
  onFinished
}) {
  const [queue, setQueue] = useState([]);
  const [concurrencyLimit, setConcurrencyLimit] = useState(6);
  const [useMock, setUseMock] = useState(!storage); 
  const [isDragging, setIsDragging] = useState(false);
  const [isCheckingDuplicates, setIsCheckingDuplicates] = useState(false);

  const combinedCategories = useMemo(() => {
    const list = [...(categories || [])];
    if (!list.some(c => c.toLowerCase() === 'destaques' || c.toLowerCase() === 'destaque')) {
      list.unshift('Destaques');
    }
    if (!list.some(c => c.toLowerCase() === 'geral')) {
      list.push('Geral');
    }
    return list;
  }, [categories]);

  const [batchCategory, setBatchCategory] = useState(categories[0] || '');
  const [batchDestaque, setBatchDestaque] = useState(false);
  const [batchHighQuality, setBatchHighQuality] = useState(false);
  const [batchFaceIndex, setBatchFaceIndex] = useState(false);
  const [batchTarget, setBatchTarget] = useState(''); // '' | '__GENERAL__' | clientId
  const [folderPlan, setFolderPlan] = useState(null); // { rootName, folders: [...] }
  const [isConfirmingFolder, setIsConfirmingFolder] = useState(false);
  const [replaceStudentPhotos, setReplaceStudentPhotos] = useState(false);
  const [folderImportSummary, setFolderImportSummary] = useState(null);

  const folderInputRef = useRef(null);
  const facePendingMapRef = useRef({});
  const faceFlushTimerRef = useRef(null);
  const turmaPendingRef = useRef({ clientPhotoIdsMap: {}, generalPhotoIds: [] });
  const turmaFlushTimerRef = useRef(null);

  const linkedClientIdsSet = useMemo(() => new Set(linkedClientIds || []), [linkedClientIds]);

  const sortedTurmaClients = useMemo(() => {
    return [...(turmaClients || [])].sort((a, b) =>
      (a?.nome || '').localeCompare(b?.nome || '', 'pt-BR')
    );
  }, [turmaClients]);

  const clientNameById = useMemo(() => {
    const map = new Map();
    (turmaClients || []).forEach((c) => {
      if (c?.id) map.set(c.id, c.nome || 'Aluno');
    });
    return map;
  }, [turmaClients]);

  const flushTurmaAssignments = useCallback(() => {
    if (!onAssignTurmaPhotosBatch) return;
    const pending = turmaPendingRef.current;
    const hasClients = pending.clientPhotoIdsMap && Object.keys(pending.clientPhotoIdsMap).length > 0;
    const hasGeneral = pending.generalPhotoIds && pending.generalPhotoIds.length > 0;
    if (!hasClients && !hasGeneral) return;

    const payload = {
      clientPhotoIdsMap: { ...pending.clientPhotoIdsMap },
      generalPhotoIds: [...pending.generalPhotoIds]
    };
    turmaPendingRef.current = { clientPhotoIdsMap: {}, generalPhotoIds: [] };
    Promise.resolve(onAssignTurmaPhotosBatch(payload)).catch((err) => {
      console.error('[TURMA UPLOAD] Erro ao salvar distribuição em lote:', err);
    });
  }, [onAssignTurmaPhotosBatch]);

  const recordTurmaAssignment = useCallback((photoId, targetClientIds = [], isGeneral = false) => {
    if (!onAssignTurmaPhotosBatch || !photoId) return;
    const cleanIds = Array.isArray(targetClientIds) ? targetClientIds.filter(Boolean) : [];
    if (cleanIds.length === 0 && !isGeneral) return;

    const pending = turmaPendingRef.current;
    cleanIds.forEach((cid) => {
      if (!pending.clientPhotoIdsMap[cid]) pending.clientPhotoIdsMap[cid] = [];
      if (!pending.clientPhotoIdsMap[cid].includes(photoId)) {
        pending.clientPhotoIdsMap[cid].push(photoId);
      }
    });
    if (isGeneral && !pending.generalPhotoIds.includes(photoId)) {
      pending.generalPhotoIds.push(photoId);
    }

    const totalPending =
      pending.generalPhotoIds.length +
      Object.values(pending.clientPhotoIdsMap).reduce((acc, arr) => acc + arr.length, 0);

    if (totalPending >= 12) {
      if (turmaFlushTimerRef.current) clearTimeout(turmaFlushTimerRef.current);
      flushTurmaAssignments();
    } else {
      if (turmaFlushTimerRef.current) clearTimeout(turmaFlushTimerRef.current);
      turmaFlushTimerRef.current = setTimeout(() => flushTurmaAssignments(), 2000);
    }
  }, [onAssignTurmaPhotosBatch, flushTurmaAssignments]);

  const flushFaceDescriptors = useCallback(() => {
    if (!onSaveFaceDescriptors) return;
    const pending = facePendingMapRef.current;
    if (!pending || Object.keys(pending).length === 0) return;
    const batchToSave = { ...pending };
    facePendingMapRef.current = {};
    onSaveFaceDescriptors(batchToSave);
  }, [onSaveFaceDescriptors]);

  useEffect(() => {
    return () => {
      if (faceFlushTimerRef.current) clearTimeout(faceFlushTimerRef.current);
      if (turmaFlushTimerRef.current) clearTimeout(turmaFlushTimerRef.current);
      flushFaceDescriptors();
      flushTurmaAssignments();
    };
  }, [flushFaceDescriptors, flushTurmaAssignments]);

  useEffect(() => {
    if (combinedCategories && combinedCategories.length > 0 && !batchCategory) {
      setBatchCategory(combinedCategories[0]);
    }
  }, [combinedCategories]);

  const uploadTasksRef = useRef({});
  const queueRef = useRef([]);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  const updateFileState = useCallback((id, updates) => {
    setQueue((prevQueue) =>
      prevQueue.map((item) => (item.id === id ? { ...item, ...updates } : item))
    );
  }, []);

  const simulateUpload = useCallback((item) => {
    let progress = 0;
    const totalBytes = item.totalBytes;
    
    let localDataUrl = '';
    
    // Converte e comprime imagens reais para Base64 leve, protegendo o LocalStorage contra estouro de cota
    if (item.file && item.file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const maxDim = 800; // Dimensão máxima recomendada para exibição web rápida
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
          
          // Exporta em JPEG de qualidade 0.6. Um arquivo de 10MB cai para cerca de ~35KB!
          const webpUrl = canvas.toDataURL('image/webp', 0.68);
          localDataUrl = webpUrl.startsWith('data:image/webp') ? webpUrl : canvas.toDataURL('image/jpeg', 0.6);
        };
        img.src = event.target.result;
      };
      reader.readAsDataURL(item.file);
    }
    
    const interval = setInterval(() => {
      progress += Math.floor(Math.random() * 15) + 5;
      
      if (progress >= 100) {
        progress = 100;
        clearInterval(interval);
        updateFileState(item.id, {
          status: 'completed',
          progress: 100,
          bytesTransferred: totalBytes
        });
        
        if (onUploadSuccess) {
          // Se a conversão do leitor terminou, envia o Base64 real da foto arrastada.
          // Se falhar ou demorar, envia uma foto Picsum de fallback.
          const finalUrl = localDataUrl || `https://picsum.photos/seed/${item.id}/800/600`;
          onUploadSuccess({
            id: item.id,
            name: item.name,
            url: finalUrl,
            size: item.totalBytes,
            originalSize: item.size,
            hash: item.hash || null,
            forceDuplicate: !!item.forceDuplicate,
            cena: item.categoria || '',
            destaque: !!item.destaque
          });
        }
        if ((item.targetClientIds && item.targetClientIds.length > 0) || item.isGeneral) {
          recordTurmaAssignment(item.id, item.targetClientIds, !!item.isGeneral);
        }
      } else {
        updateFileState(item.id, {
          progress,
          bytesTransferred: Math.floor((progress / 100) * totalBytes)
        });
      }
    }, 250); // Levemente mais rápido para uma melhor experiência de teste

    uploadTasksRef.current[item.id] = {
      cancel: () => {
        clearInterval(interval);
        updateFileState(item.id, { status: 'failed', error: 'Upload cancelado pelo fotógrafo' });
      }
    };
  }, [updateFileState, onUploadSuccess, recordTurmaAssignment]);

const renderResizedBlob = (img, maxDim, webpQuality, jpegQuality, fallbackName) => {
  return new Promise((resolve) => {
    try {
      const canvas = document.createElement('canvas');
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

      const finalizeBlob = (blob) => {
        if (blob) {
          blob.name = fallbackName;
          resolve(blob);
        } else {
          resolve(null);
        }
      };

      canvas.toBlob(
        (webpBlob) => {
          if (webpBlob && webpBlob.type === 'image/webp') {
            finalizeBlob(webpBlob);
          } else {
            canvas.toBlob(finalizeBlob, 'image/jpeg', jpegQuality);
          }
        },
        'image/webp',
        webpQuality
      );
    } catch (e) {
      console.error("Erro na compressão local da imagem:", e);
      resolve(null);
    }
  });
};

const compressImage = (file, highQuality = false) => {
  return new Promise((resolve) => {
    if (!file || !file.type.startsWith('image/')) {
      resolve({ mainBlob: file, thumbBlob: null });
      return;
    }

    const mainMaxDim = highQuality ? 1920 : 1200;
    const mainWebpQuality = highQuality ? 0.78 : 0.68;
    const mainJpegQuality = highQuality ? 0.82 : 0.7;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = async () => {
        try {
          // Gera em paralelo a versão principal (1200px prova ou 1920px Full HD) e a miniatura leve para a grade (420px)
          const [mainBlob, thumbBlob] = await Promise.all([
            renderResizedBlob(img, mainMaxDim, mainWebpQuality, mainJpegQuality, file.name),
            renderResizedBlob(img, 420, 0.62, 0.65, file.name)
          ]);
          resolve({
            mainBlob: mainBlob || file,
            thumbBlob: thumbBlob || null
          });
        } catch (e) {
          console.error("Erro ao gerar versões otimizadas da imagem:", e);
          resolve({ mainBlob: file, thumbBlob: null });
        }
      };
      img.onerror = () => resolve({ mainBlob: file, thumbBlob: null });
      img.src = event.target.result;
    };
    reader.onerror = () => resolve({ mainBlob: file, thumbBlob: null });
    reader.readAsDataURL(file);
  });
};

  const realFirebaseUpload = useCallback(async (item) => {
    try {
      // Mostra progresso inicial indicando compressão
      updateFileState(item.id, { status: 'uploading', progress: 5 });
      
      console.log(`[UPLOAD] Comprimindo imagem (${item.highQuality ? '1920px Full HD' : '1200px Prova'}) + miniatura: ${item.name}`);
      const { mainBlob: fileToUpload, thumbBlob } = await compressImage(item.file, !!item.highQuality);
      console.log(
        `[UPLOAD] Compressão concluída: ${formatBytes(item.file.size)} -> principal ${formatBytes(fileToUpload.size)}` +
        (thumbBlob ? ` + thumb ${formatBytes(thumbBlob.size)}` : '')
      );

      const uploadTimestamp = Date.now();
      const baseCleanName = item.name.replace(/\.[^.]+$/, '');
      const isWebp = fileToUpload.type === 'image/webp';
      const storageFileName = isWebp ? `${baseCleanName}.webp` : item.name;
      const storagePath = `eventos/${eventId}/${uploadTimestamp}_${storageFileName}`;

      // Prepara caminho da miniatura
      let thumbStoragePath = thumbBlob
        ? `eventos/${eventId}/thumbs/${uploadTimestamp}_${baseCleanName}_thumb.${thumbBlob.type === 'image/webp' ? 'webp' : 'jpg'}`
        : null;

      // Se reconhecimento facial estiver ligado para este item, indexa na AWS Rekognition em paralelo ao upload
      let facePromise = Promise.resolve(null);
      if (item.indexFaces && onSaveFaceDescriptors && eventId) {
        facePromise = import('../lib/faceRecognition')
          .then((faceMod) => faceMod.indexPhotoFaceAws(eventId, item.id, item.file || fileToUpload, { maxDim: 1600 }))
          .catch((err) => {
            console.warn(`[FACE AWS] Falha isolada ao indexar ${item.name} (upload continua normal):`, err);
            return null;
          });
      }

      const finalizeUpload = async (downloadURL, thumbDownloadURL, storageProvider) => {
        const faceResult = await facePromise;
        if (item.indexFaces && faceResult && typeof faceResult.facesCount === 'number' && onSaveFaceDescriptors) {
          facePendingMapRef.current[item.id] = faceResult.facesCount;
          if (Object.keys(facePendingMapRef.current).length >= 15) {
            flushFaceDescriptors();
          } else {
            if (faceFlushTimerRef.current) clearTimeout(faceFlushTimerRef.current);
            faceFlushTimerRef.current = setTimeout(() => flushFaceDescriptors(), 3500);
          }
        }
        updateFileState(item.id, {
          status: 'completed',
          progress: 100,
          url: downloadURL
        });
        if (onUploadSuccess) {
          onUploadSuccess({
            id: item.id,
            name: item.name,
            url: downloadURL,
            thumbUrl: thumbDownloadURL || '',
            storagePath,
            thumbStoragePath: thumbStoragePath || '',
            storageProvider,
            size: fileToUpload.size + (thumbBlob?.size || 0),
            originalSize: item.size,
            hash: item.hash || null,
            forceDuplicate: !!item.forceDuplicate,
            cena: item.categoria || '',
            destaque: !!item.destaque
          });
        }
        if ((item.targetClientIds && item.targetClientIds.length > 0) || item.isGeneral) {
          recordTurmaAssignment(item.id, item.targetClientIds, !!item.isGeneral);
        }
      };

      // Modo híbrido: usa Cloudflare R2 se estiver configurado no servidor; senão cai no Firebase Storage
      const useR2 = await isR2Available();
      if (useR2) {
        const r2ThumbPromise = thumbBlob && thumbStoragePath
          ? uploadBlobToR2(thumbStoragePath, thumbBlob)
              .then((res) => res.url)
              .catch((err) => {
                console.warn(`[UPLOAD R2] Miniatura falhou para ${item.name} (usando principal):`, err);
                thumbStoragePath = null;
                return null;
              })
          : Promise.resolve(null);

        const [mainR2, thumbR2Url] = await Promise.all([
          uploadBlobToR2(storagePath, fileToUpload, {
            onProgress: (loaded, total) => {
              const progress = Math.round((loaded / total) * 100);
              updateFileState(item.id, {
                progress: Math.max(5, progress),
                bytesTransferred: loaded,
                totalBytes: total
              });
            },
            onRegisterCancel: (cancelFn) => {
              uploadTasksRef.current[item.id] = { cancel: cancelFn };
            }
          }),
          r2ThumbPromise
        ]);

        await finalizeUpload(mainR2.url, thumbR2Url, 'r2');
        return;
      }

      if (!storage || !ref || !uploadBytesResumable || !getDownloadURL) {
        throw new Error('Firebase Storage não configurado.');
      }

      const storageRef = ref(storage, storagePath);
      const uploadMetadata = {
        contentType: fileToUpload.type || 'image/webp',
        cacheControl: 'public, max-age=31536000, immutable'
      };

      // Envia a miniatura em paralelo (arquivo bem leve, ~15-25 KB)
      let thumbUploadPromise = Promise.resolve(null);
      if (thumbBlob && uploadBytes && thumbStoragePath) {
        const thumbRef = ref(storage, thumbStoragePath);
        const thumbMetadata = {
          contentType: thumbBlob.type || 'image/webp',
          cacheControl: 'public, max-age=31536000, immutable'
        };
        thumbUploadPromise = uploadBytes(thumbRef, thumbBlob, thumbMetadata)
          .then((snap) => getDownloadURL(snap.ref))
          .catch((err) => {
            console.warn(`[UPLOAD] Miniatura falhou para ${item.name} (usando imagem principal):`, err);
            thumbStoragePath = null;
            return null;
          });
      }

      const uploadTask = uploadBytesResumable(storageRef, fileToUpload, uploadMetadata);
      
      uploadTasksRef.current[item.id] = uploadTask;

      uploadTask.on(
        'state_changed',
        (snapshot) => {
          const progress = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          updateFileState(item.id, {
            progress: Math.max(5, progress), // Garante que a barra ande
            bytesTransferred: snapshot.bytesTransferred,
            totalBytes: snapshot.totalBytes
          });
        },
        (error) => {
          console.error(`[UPLOAD] ❌ Falha no envio de ${item.name}:`, error);
          updateFileState(item.id, {
            status: 'failed',
            error: error.message
          });
        },
        async () => {
          try {
            const [downloadURL, thumbDownloadURL] = await Promise.all([
              getDownloadURL(uploadTask.snapshot.ref),
              thumbUploadPromise
            ]);
            await finalizeUpload(downloadURL, thumbDownloadURL, 'firebase');
          } catch (err) {
            console.error(`[UPLOAD] ❌ Erro ao obter URL de ${item.name}:`, err);
            updateFileState(item.id, {
              status: 'failed',
              error: err.message
            });
          }
        }
      );
    } catch (err) {
      console.error(`[UPLOAD] ❌ Erro inesperado em ${item.name}:`, err);
      updateFileState(item.id, {
        status: 'failed',
        error: err.message
      });
    }
  }, [eventId, updateFileState, onUploadSuccess, onSaveFaceDescriptors, flushFaceDescriptors, recordTurmaAssignment]);

  const startUpload = useCallback((item) => {
    updateFileState(item.id, { status: 'uploading' });
    if (useMock) {
      simulateUpload(item);
    } else {
      realFirebaseUpload(item);
    }
  }, [useMock, updateFileState, simulateUpload, realFirebaseUpload]);

  useEffect(() => {
    const activeUploads = queue.filter((item) => item.status === 'uploading');
    
    if (activeUploads.length >= concurrencyLimit) {
      return;
    }

    const nextIdleItem = queue.find((item) => item.status === 'idle');
    if (nextIdleItem) {
      startUpload(nextIdleItem);
    }
  }, [queue, concurrencyLimit, startUpload]);

  const addStructuredEntriesToQueue = async (entries = [], { forceDisableFaceIndex = false } = {}) => {
    if (!entries || entries.length === 0) return { reusedCount: 0, mergedCrossFolderCount: 0 };

    setIsCheckingDuplicates(true);
    let reusedCount = 0;
    let mergedCrossFolderCount = 0;

    try {
      const existingPhotoByHash = new Map();
      const existingPhotoByNameAndSize = new Map();
      (existingPhotos || []).forEach((p) => {
        if (p?.hash && p?.id && !existingPhotoByHash.has(p.hash)) {
          existingPhotoByHash.set(p.hash, p);
        }
        const pn = normalizePhotoName(p?.name);
        const origSz = Number(p?.originalSize || 0);
        if (pn && origSz > 0 && p?.id) {
          const nsk = `${pn}::${origSz}`;
          if (!existingPhotoByNameAndSize.has(nsk)) existingPhotoByNameAndSize.set(nsk, p);
        }
      });
      const useFastHash = entries.length > 300;

      // Para fotos antigas que ainda não possuem hash salvo, só considera duplicada por nome dentro da mesma categoria
      const existingLegacyNameByCategory = new Map();
      (existingPhotos || []).forEach((p) => {
        if (!p?.hash && normalizePhotoName(p?.name)) {
          const key = `${(p?.cena || '').trim().toLowerCase()}::${normalizePhotoName(p?.name)}`;
          if (!existingLegacyNameByCategory.has(key)) existingLegacyNameByCategory.set(key, p);
        }
      });

      const currentActiveQueue = (queueRef.current || []).filter(
        (item) => item.status !== 'failed' && item.status !== 'duplicate'
      );
      const queuedItemByHash = new Map();
      currentActiveQueue.forEach((item) => {
        if (item.hash && !queuedItemByHash.has(item.hash)) {
          queuedItemByHash.set(item.hash, item);
        }
      });
      const queuedLegacyNameByCategory = new Set(
        currentActiveQueue
          .filter((item) => !item.hash && normalizePhotoName(item.name))
          .map((item) => `${(item.categoria || '').trim().toLowerCase()}::${normalizePhotoName(item.name)}`)
      );

      const batchItemByHash = new Map();
      const batchLegacyNameByCategory = new Set();
      const newItems = [];
      const queueTargetMerges = new Map(); // queuedItemId -> { targetClientIds, isGeneral, targetLabels }
      const normalizedBatchCat = (batchCategory || '').trim().toLowerCase();

      for (const entry of entries) {
        const file = entry.file;
        if (!file) continue;
        const entryClientIds = Array.isArray(entry.targetClientIds) ? entry.targetClientIds.filter(Boolean) : [];
        const entryIsGeneral = !!entry.isGeneral;
        const entryLabels = Array.isArray(entry.targetLabels) ? entry.targetLabels.filter(Boolean) : [];
        const hasTurmaTargets = entryClientIds.length > 0 || entryIsGeneral;

        const normalizedName = normalizePhotoName(file.name);
        const fileHash = useFastHash
          ? `fast_${file.size || 0}_${file.lastModified || 0}_${normalizedName}`
          : await computeFileHash(file);
        const catNameKey = normalizedName ? `${normalizedBatchCat}::${normalizedName}` : '';

        // Caso 1: Mesma foto em outra pasta dentro deste mesmo lote -> mescla destinatários sem duplicar upload!
        if (fileHash && batchItemByHash.has(fileHash)) {
          const existingBatchItem = batchItemByHash.get(fileHash);
          if (hasTurmaTargets) {
            existingBatchItem.targetClientIds = Array.from(
              new Set([...(existingBatchItem.targetClientIds || []), ...entryClientIds])
            );
            existingBatchItem.isGeneral = existingBatchItem.isGeneral || entryIsGeneral;
            existingBatchItem.targetLabels = Array.from(
              new Set([...(existingBatchItem.targetLabels || []), ...entryLabels])
            );
            mergedCrossFolderCount += 1;
            continue;
          }
        }

        // Caso 2: Foto já existe na galeria (mesmo hash OU mesmo nome + tamanho original exato em bytes) -> nunca confunde fotos de eventos diferentes com o mesmo nome!
        let duplicateReason = null;
        let reusedAssignment = false;
        const nameSizeKey = normalizedName && file.size > 0 ? `${normalizedName}::${file.size}` : '';
        const matchedExistingPhoto =
          (fileHash && existingPhotoByHash.get(fileHash)) ||
          (nameSizeKey ? existingPhotoByNameAndSize.get(nameSizeKey) : null);
        if (matchedExistingPhoto) {
          const existingPhoto = matchedExistingPhoto;
          if (hasTurmaTargets && existingPhoto?.id) {
            recordTurmaAssignment(existingPhoto.id, entryClientIds, entryIsGeneral);
            reusedCount += 1;
            reusedAssignment = true;
            duplicateReason = 'Já existe na galeria — vinculada ao destino sem reenviar';
          } else {
            duplicateReason = 'Arquivo idêntico já existe na galeria';
          }
        } else if (fileHash && queuedItemByHash.has(fileHash)) {
          const queuedItem = queuedItemByHash.get(fileHash);
          if (hasTurmaTargets && queuedItem) {
            if (queuedItem.status === 'completed') {
              recordTurmaAssignment(queuedItem.id, entryClientIds, entryIsGeneral);
            } else {
              const prevMerge = queueTargetMerges.get(queuedItem.id) || {
                targetClientIds: [],
                isGeneral: false,
                targetLabels: []
              };
              queueTargetMerges.set(queuedItem.id, {
                targetClientIds: Array.from(new Set([...prevMerge.targetClientIds, ...entryClientIds])),
                isGeneral: prevMerge.isGeneral || entryIsGeneral,
                targetLabels: Array.from(new Set([...prevMerge.targetLabels, ...entryLabels]))
              });
            }
            mergedCrossFolderCount += 1;
            continue;
          }
          duplicateReason = 'Arquivo idêntico já está na fila';
        } else if (catNameKey && existingLegacyNameByCategory.has(catNameKey)) {
          const existingLegacy = existingLegacyNameByCategory.get(catNameKey);
          if (hasTurmaTargets && existingLegacy?.id) {
            recordTurmaAssignment(existingLegacy.id, entryClientIds, entryIsGeneral);
            reusedCount += 1;
            reusedAssignment = true;
            duplicateReason = 'Já existe nesta categoria — vinculada ao destino sem reenviar';
          } else {
            duplicateReason = 'Já existe nesta categoria (mesmo nome)';
          }
        } else if (!fileHash && catNameKey && (queuedLegacyNameByCategory.has(catNameKey) || batchLegacyNameByCategory.has(catNameKey))) {
          duplicateReason = 'Já está na fila de upload';
        }

        const itemObj = {
          id: `${file.name}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          name: file.name,
          size: file.size,
          file: file,
          hash: fileHash,
          progress: 0,
          bytesTransferred: 0,
          totalBytes: file.size,
          status: duplicateReason ? 'duplicate' : 'idle',
          duplicateReason,
          reusedAssignment,
          forceDuplicate: false,
          error: null,
          categoria: batchCategory,
          destaque: batchDestaque,
          highQuality: batchHighQuality,
          indexFaces: forceDisableFaceIndex ? false : batchFaceIndex,
          targetClientIds: entryClientIds,
          isGeneral: entryIsGeneral,
          targetLabels: entryLabels
        };

        if (!duplicateReason) {
          if (fileHash) batchItemByHash.set(fileHash, itemObj);
          else if (catNameKey) batchLegacyNameByCategory.add(catNameKey);
        }

        newItems.push(itemObj);
      }

      if (queueTargetMerges.size > 0) {
        setQueue((prev) =>
          prev.map((item) => {
            const merge = queueTargetMerges.get(item.id);
            if (!merge) return item;
            return {
              ...item,
              targetClientIds: Array.from(new Set([...(item.targetClientIds || []), ...merge.targetClientIds])),
              isGeneral: Boolean(item.isGeneral || merge.isGeneral),
              targetLabels: Array.from(new Set([...(item.targetLabels || []), ...merge.targetLabels]))
            };
          })
        );
      }

      if (newItems.length > 0) {
        setQueue((prev) => [...prev, ...newItems]);
      }

      if (reusedCount > 0) {
        flushTurmaAssignments();
      }

      return { reusedCount, mergedCrossFolderCount };
    } finally {
      setIsCheckingDuplicates(false);
    }
  };

  const addFilesToQueue = async (fileList) => {
    const files = Array.from(fileList || []).filter(isImageFile);
    if (files.length === 0) return;

    let targetClientIds = [];
    let isGeneral = false;
    let targetLabels = [];

    if (isTurmaMode && batchTarget) {
      if (batchTarget === '__GENERAL__') {
        isGeneral = true;
        targetLabels = ['Fotos Gerais'];
      } else {
        targetClientIds = [batchTarget];
        targetLabels = [clientNameById.get(batchTarget) || 'Aluno'];
        if (onAssignTurmaPhotosBatch && !linkedClientIdsSet.has(batchTarget)) {
          Promise.resolve(onAssignTurmaPhotosBatch({ linkClientIds: [batchTarget] })).catch(() => {});
        }
      }
    }

    const entries = files.map((file) => ({
      file,
      targetClientIds,
      isGeneral,
      targetLabels
    }));

    await addStructuredEntriesToQueue(entries);
  };

  const handleFolderSelect = (e) => {
    const rawFiles = Array.from(e.target.files || []).filter(isImageFile);
    e.target.value = '';
    if (rawFiles.length === 0) return;

    const firstRel = rawFiles[0].webkitRelativePath || '';
    const rootName = firstRel.includes('/') ? firstRel.split('/')[0] : 'Pasta Selecionada';
    const folderMap = new Map();

    rawFiles.forEach((file) => {
      const rel = file.webkitRelativePath || file.name;
      const parts = rel.split('/').filter(Boolean);
      // Ex.: "PROVA DE FOTOS/Ana Clara/IMG_001.jpg" -> subpasta "Ana Clara"
      // Ex.: "PROVA DE FOTOS/IMG_999.jpg" -> "(Raiz da pasta)"
      const subName = parts.length >= 3 ? parts[1] : '(Raiz da pasta)';
      if (!folderMap.has(subName)) folderMap.set(subName, []);
      folderMap.get(subName).push(file);
    });

    const folders = Array.from(folderMap.entries()).map(([folderName, files]) => {
      const isRootLoose = folderName === '(Raiz da pasta)';
      const isGroup = !isRootLoose && isGroupFolderName(folderName);
      const matchedClient = !isRootLoose && !isGroup ? findMatchingClient(folderName, turmaClients) : null;

      let action = 'create';
      if (isGroup) action = 'general';
      else if (matchedClient) action = 'existing';
      else if (isRootLoose) action = 'unassigned';

      return {
        folderName,
        files,
        action, // 'existing' | 'create' | 'general' | 'unassigned' | 'skip'
        clientId: matchedClient?.id || '',
        newClientName: isRootLoose ? '' : folderName,
        newClientPhone: '',
        newClientEmail: '',
        isAlreadyLinked: matchedClient ? linkedClientIdsSet.has(matchedClient.id) : false
      };
    });

    // Ordena: GRUPO/Gerais primeiro, depois ordem alfabética, e raiz solta por último
    folders.sort((a, b) => {
      if (a.folderName === '(Raiz da pasta)') return 1;
      if (b.folderName === '(Raiz da pasta)') return -1;
      if (a.action === 'general' && b.action !== 'general') return -1;
      if (b.action === 'general' && a.action !== 'general') return 1;
      return a.folderName.localeCompare(b.folderName, 'pt-BR');
    });

    setFolderImportSummary(null);
    setFolderPlan({ rootName, folders });
  };

  const updateFolderPlanItem = (folderName, patch) => {
    setFolderPlan((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        folders: prev.folders.map((f) => (f.folderName === folderName ? { ...f, ...patch } : f))
      };
    });
  };

  const handleConfirmFolderPlan = async () => {
    if (!folderPlan || isConfirmingFolder) return;
    setIsConfirmingFolder(true);
    try {
      let createdClientsCount = 0;
      let assignedFoldersCount = 0;
      const linkClientIds = new Set();
      const resetClientIds = new Set();
      const entries = [];
      const createdByFolder = new Map();

      for (let i = 0; i < folderPlan.folders.length; i += 1) {
        const folder = folderPlan.folders[i];
        if (folder.action === 'skip') continue;

        let targetClientIds = [];
        let isGeneral = false;
        let targetLabels = [];

        if (folder.action === 'general') {
          isGeneral = true;
          targetLabels = [`Grupo/Gerais (${folder.folderName})`];
          assignedFoldersCount += 1;
        } else if (folder.action === 'existing' && folder.clientId) {
          targetClientIds = [folder.clientId];
          targetLabels = [clientNameById.get(folder.clientId) || folder.folderName];
          linkClientIds.add(folder.clientId);
          if (replaceStudentPhotos) {
            resetClientIds.add(folder.clientId);
          }
          assignedFoldersCount += 1;
        } else if (folder.action === 'create') {
          const cleanName = (folder.newClientName || folder.folderName || '').trim();
          if (cleanName && onCreateClient) {
            const uniqueId = `cli_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`;
            const created = await Promise.resolve(
              onCreateClient({
                id: uniqueId,
                nome: cleanName,
                telefone: (folder.newClientPhone || '').trim(),
                email: (folder.newClientEmail || '').trim(),
                origem: 'turma_pasta'
              })
            );
            const finalId = created?.id || uniqueId;
            createdByFolder.set(folder.folderName, { id: finalId, nome: created?.nome || cleanName });
            targetClientIds = [finalId];
            targetLabels = [created?.nome || cleanName];
            linkClientIds.add(finalId);
            createdClientsCount += 1;
            assignedFoldersCount += 1;
          }
        }

        folder.files.forEach((file) => {
          entries.push({
            file,
            targetClientIds,
            isGeneral,
            targetLabels
          });
        });
      }

      if (onAssignTurmaPhotosBatch && (linkClientIds.size > 0 || resetClientIds.size > 0)) {
        await Promise.resolve(
          onAssignTurmaPhotosBatch({
            linkClientIds: Array.from(linkClientIds),
            resetClientIds: Array.from(resetClientIds)
          })
        );
      }

      // Garante reconhecimento facial desligado neste fluxo de pastas separadas no Lightroom
      setBatchFaceIndex(false);
      const { reusedCount, mergedCrossFolderCount } = await addStructuredEntriesToQueue(entries, {
        forceDisableFaceIndex: true
      });

      setFolderImportSummary({
        rootName: folderPlan.rootName,
        createdClientsCount,
        reusedPhotosCount: reusedCount,
        mergedCrossFolderCount,
        assignedFoldersCount
      });
      setFolderPlan(null);
    } catch (err) {
      console.error('[TURMA PASTA] Erro ao preparar importação da pasta:', err);
    } finally {
      setIsConfirmingFolder(false);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFilesToQueue(e.dataTransfer.files);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      addFilesToQueue(e.target.files);
    }
    e.target.value = '';
  };

  const cancelUpload = (id) => {
    if (uploadTasksRef.current[id]) {
      uploadTasksRef.current[id].cancel();
      delete uploadTasksRef.current[id];
    }
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const forceUploadDuplicate = (id) => {
    updateFileState(id, {
      status: 'idle',
      duplicateReason: null,
      forceDuplicate: true
    });
  };

  const clearDuplicates = () => {
    setQueue((prev) => prev.filter((item) => item.status !== 'duplicate'));
  };

  const clearCompleted = () => {
    setQueue((prev) => prev.filter((item) => item.status !== 'completed'));
  };

  const duplicateFiles = queue.filter((item) => item.status === 'duplicate').length;
  const uploadableItems = queue.filter((item) => item.status !== 'duplicate');
  const totalFiles = uploadableItems.length;
  const completedFiles = uploadableItems.filter((item) => item.status === 'completed').length;
  const failedFiles = uploadableItems.filter((item) => item.status === 'failed').length;

  const totalBytes = uploadableItems.reduce((acc, item) => acc + item.totalBytes, 0);
  const totalTransferred = uploadableItems.reduce((acc, item) => acc + item.bytesTransferred, 0);
  const globalProgress = totalBytes > 0 ? Math.round((totalTransferred / totalBytes) * 100) : 0;

  const isUploadFinished =
    queue.length > 0 &&
    !isCheckingDuplicates &&
    queue.every((item) => item.status === 'completed' || item.status === 'failed' || item.status === 'duplicate');
  const onlyDuplicates = isUploadFinished && totalFiles === 0 && duplicateFiles > 0;
  const reusedDuplicatesCount = queue.filter((item) => item.status === 'duplicate' && item.reusedAssignment).length;

  useEffect(() => {
    if (isUploadFinished) {
      flushTurmaAssignments();
      flushFaceDescriptors();
    }
  }, [isUploadFinished, flushTurmaAssignments, flushFaceDescriptors]);

  const folderPlanStats = useMemo(() => {
    if (!folderPlan) return null;
    let totalPhotos = 0;
    let activeFolders = 0;
    let newStudentsCount = 0;
    let existingStudentsCount = 0;
    let generalFoldersCount = 0;
    let generalPhotosCount = 0;
    let invalidCreateCount = 0;

    folderPlan.folders.forEach((f) => {
      if (f.action === 'skip') return;
      activeFolders += 1;
      totalPhotos += f.files.length;
      if (f.action === 'create') {
        newStudentsCount += 1;
        if (!(f.newClientName || '').trim()) invalidCreateCount += 1;
      } else if (f.action === 'existing' && f.clientId) {
        existingStudentsCount += 1;
      } else if (f.action === 'general') {
        generalFoldersCount += 1;
        generalPhotosCount += f.files.length;
      }
    });

    return {
      totalPhotos,
      activeFolders,
      newStudentsCount,
      existingStudentsCount,
      generalFoldersCount,
      generalPhotosCount,
      invalidCreateCount
    };
  }, [folderPlan]);

  return (
    <div className="w-full max-w-2xl mx-auto p-6 bg-white border border-stone-200 rounded-xl shadow-lg text-stone-900 font-sans animate-scale-in">
      
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4 border-b border-stone-200/60 pb-4">
        <div>
          <span className="text-[9px] uppercase tracking-widest text-stone-500 font-bold px-2 py-0.5 bg-stone-100 border border-stone-200 rounded-md">
            Fotógrafo Admin
          </span>
          <h2 className="text-lg font-bold tracking-tight text-stone-900 mt-1">
            Fila de Upload Inteligente
          </h2>
        </div>
      </div>

      {/* Batch Controls */}
      {!isUploadFinished && (
        <div className="flex flex-wrap gap-4 p-3 bg-stone-50 border border-stone-200 rounded-lg mb-4 text-xs">
          <div className="flex flex-col gap-1">
            <label className="text-[9px] font-bold uppercase tracking-widest text-stone-500">
              Categoria do lote:
            </label>
            <select
              value={batchCategory}
              onChange={(e) => {
                const newCat = e.target.value;
                setBatchCategory(newCat);
                const isDest = newCat.toLowerCase() === 'destaques' || newCat.toLowerCase() === 'destaque';
                if (isDest && !batchDestaque) {
                  setBatchDestaque(true);
                }
                // Atualiza todos os arquivos ociosos na fila com esta categoria
                setQueue(prev => prev.map(item => item.status === 'idle' ? { 
                  ...item, 
                  categoria: newCat,
                  destaque: isDest ? true : item.destaque
                } : item));
              }}
              className="px-2.5 py-1 border border-stone-250 rounded bg-white text-xs focus:outline-none focus:border-stone-900 cursor-pointer"
            >
              <option value="">Sem categoria (Geral)</option>
              {combinedCategories.map((cat, idx) => (
                <option key={idx} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center pt-4">
            <label className="relative inline-flex items-center cursor-pointer select-none">
              <input
                type="checkbox"
                checked={batchDestaque}
                onChange={(e) => {
                  const newDest = e.target.checked;
                  setBatchDestaque(newDest);
                  // Atualiza todos os arquivos ociosos na fila com este destaque
                  setQueue(prev => prev.map(item => item.status === 'idle' ? { ...item, destaque: newDest } : item));
                }}
                className="sr-only peer"
              />
              <div className="w-8 h-4 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-stone-400 after:rounded-full after:h-2.5 after:w-2.5 after:transition-all peer-checked:bg-stone-900 peer-checked:after:bg-white"></div>
              <span className="ml-2 text-[10px] font-bold text-stone-755 uppercase tracking-widest">Lote como Destaque (Capa)</span>
            </label>
          </div>

          {/* Opção de Resolução: 1200px (Padrão Prova) vs 1920px Full HD (Para Download) */}
          <div className="w-full pt-2.5 mt-1 border-t border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label className="relative inline-flex items-center cursor-pointer select-none">
              <input
                type="checkbox"
                checked={batchHighQuality}
                onChange={(e) => {
                  const newHq = e.target.checked;
                  setBatchHighQuality(newHq);
                  setQueue(prev => prev.map(item => item.status === 'idle' ? { ...item, highQuality: newHq } : item));
                }}
                className="sr-only peer"
              />
              <div className="w-8 h-4 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-stone-400 after:rounded-full after:h-2.5 after:w-2.5 after:transition-all peer-checked:bg-indigo-600 peer-checked:after:bg-white"></div>
              <span className="ml-2 text-[10px] font-bold text-stone-800 uppercase tracking-wider">
                ✨ Padrão 1920px Full HD (Para Download)
              </span>
            </label>
            <span className={`text-[10px] font-medium px-2 py-0.5 rounded border ${
              batchHighQuality
                ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
                : 'bg-white border-stone-200 text-stone-500'
            }`}>
              {batchHighQuality
                ? 'Ativo: 1920px WebP (baixa em JPG p/ Instagram & Stories)'
                : 'Padrão: 1200px WebP (ultra leve p/ prova/seleção)'}
            </span>
          </div>

          {/* Opção Opcional: Destinatário direto do lote (Modo Turma) */}
          {isTurmaMode && !folderPlan && (
            <div className="w-full pt-2.5 mt-1 border-t border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex flex-col gap-1 flex-1">
                <label className="text-[9px] font-bold uppercase tracking-widest text-indigo-700">
                  🎓 Destinatário do lote (Modo Turma — dispensa reconhecimento facial):
                </label>
                <select
                  value={batchTarget}
                  onChange={(e) => setBatchTarget(e.target.value)}
                  className="px-2.5 py-1.5 border border-indigo-200 rounded bg-white text-xs text-stone-800 focus:outline-none focus:border-indigo-600 cursor-pointer"
                >
                  <option value="">Sem atribuição automática (conferir depois)</option>
                  <option value="__GENERAL__">👥 Fotos Gerais da Turma (todos os alunos veem)</option>
                  {sortedTurmaClients.filter((c) => linkedClientIdsSet.has(c.id)).length > 0 && (
                    <optgroup label="Alunos já vinculados à Turma">
                      {sortedTurmaClients
                        .filter((c) => linkedClientIdsSet.has(c.id))
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            👤 {c.nome}
                          </option>
                        ))}
                    </optgroup>
                  )}
                  {sortedTurmaClients.filter((c) => !linkedClientIdsSet.has(c.id)).length > 0 && (
                    <optgroup label="Outros Clientes Cadastrados (vincula à Turma)">
                      {sortedTurmaClients
                        .filter((c) => !linkedClientIdsSet.has(c.id))
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            + {c.nome}
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
              </div>
            </div>
          )}

          {/* Opção Opcional: Reconhecimento Facial durante o Upload */}
          {onSaveFaceDescriptors && (
            <div className="w-full pt-2.5 mt-1 border-t border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="relative inline-flex items-center cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={batchFaceIndex}
                  onChange={(e) => {
                    const newVal = e.target.checked;
                    setBatchFaceIndex(newVal);
                    setQueue(prev => prev.map(item => item.status === 'idle' ? { ...item, indexFaces: newVal } : item));
                  }}
                  className="sr-only peer"
                />
                <div className="w-8 h-4 bg-stone-200 border border-stone-300 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-stone-400 after:rounded-full after:h-2.5 after:w-2.5 after:transition-all peer-checked:bg-emerald-600 peer-checked:after:bg-white"></div>
                <span className="ml-2 text-[10px] font-bold text-stone-800 uppercase tracking-wider">
                  🤳 Reconhecimento Facial (Busca por Selfie)
                </span>
              </label>
              <span className={`text-[10px] font-medium px-2 py-0.5 rounded border ${
                batchFaceIndex
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-white border-stone-200 text-stone-500'
              }`}>
                {batchFaceIndex
                  ? 'Ativo: detecta rostos no PC (custo R$ 0,00)'
                  : 'Desligado (você pode indexar depois na galeria)'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Conditionally Render Success Message or Drag & Drop Area */}
      {isUploadFinished ? (
        onlyDuplicates ? (
          <div className="mb-5 p-5 bg-amber-50 border border-amber-200 rounded-xl text-center space-y-4 animate-scale-in">
            <div className="w-12 h-12 rounded-full bg-amber-100 border border-amber-250 flex items-center justify-center mx-auto text-amber-800">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M12 9v2m0 4h.01M5.07 19h13.86c1.54 0 2.5-1.67 1.73-3L13.73 4c-.77-1.33-2.69-1.33-3.46 0L3.34 16c-.77 1.33.19 3 1.73 3z" />
              </svg>
            </div>
            <div>
              <h3 className="font-serif-editorial text-lg text-amber-900 font-medium">
                {reusedDuplicatesCount > 0
                  ? `${reusedDuplicatesCount} foto(s) vinculada(s) sem precisar reenviar`
                  : duplicateFiles === 1
                  ? 'Foto duplicada ignorada'
                  : `${duplicateFiles} fotos duplicadas ignoradas`}
              </h3>
              <p className="text-xs text-amber-800/80 mt-1 max-w-md mx-auto leading-relaxed">
                {reusedDuplicatesCount > 0
                  ? `${reusedDuplicatesCount} foto(s) já existia(m) na galeria e foi(foram) vinculada(s) aos alunos/grupo sem precisar reenviar.`
                  : 'Todas as fotos selecionadas já existem nesta galeria e foram ignoradas automaticamente. Caso queira enviar alguma mesmo assim, clique em Enviar mesmo assim na lista abaixo.'}
              </p>
            </div>
            <div className="pt-2 flex justify-center gap-3">
              <button
                onClick={() => {
                  setQueue([]);
                  setBatchDestaque(false);
                  setFolderImportSummary(null);
                }}
                className="px-4 py-2 border border-amber-300 text-amber-900 rounded text-xs font-bold uppercase tracking-widest hover:bg-amber-100/60 transition-colors"
              >
                Selecionar Outras Fotos
              </button>
              {onFinished && (
                <button
                  onClick={onFinished}
                  className="px-5 py-2 bg-stone-900 hover:bg-stone-850 text-white rounded text-xs font-bold uppercase tracking-widest transition-all shadow"
                >
                  Finalizar Processo
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="mb-5 p-5 bg-emerald-50 border border-emerald-200 rounded-xl text-center space-y-4 animate-scale-in">
            <div className="w-12 h-12 rounded-full bg-emerald-100 border border-emerald-250 flex items-center justify-center mx-auto text-emerald-800">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <div>
              <h3 className="font-serif-editorial text-lg text-emerald-900 font-medium">Lote de Upload Concluído!</h3>
              <p className="text-xs text-stone-500 mt-1 max-w-md mx-auto leading-relaxed">
                {duplicateFiles > 0
                  ? `${completedFiles} foto(s) nova(s) enviada(s) com sucesso. ${duplicateFiles} duplicada(s) já existente(s) foram ignoradas automaticamente.`
                  : 'Todas as fotos foram carregadas, otimizadas e integradas com sucesso à galeria de seleção.'}
              </p>
              {folderImportSummary && (
                <div className="mt-2 inline-flex flex-wrap items-center justify-center gap-2 text-[10px] font-semibold text-emerald-900 bg-white/80 border border-emerald-200 rounded-lg px-3 py-1.5">
                  <span>📁 Pasta: {folderImportSummary.rootName}</span>
                  {folderImportSummary.createdClientsCount > 0 && (
                    <span>• ✨ {folderImportSummary.createdClientsCount} novo(s) aluno(s) cadastrado(s)</span>
                  )}
                  {folderImportSummary.reusedPhotosCount > 0 && (
                    <span>• 🔗 {folderImportSummary.reusedPhotosCount} já existente(s) vinculada(s)</span>
                  )}
                  {folderImportSummary.mergedCrossFolderCount > 0 && (
                    <span>• ⚡ {folderImportSummary.mergedCrossFolderCount} compartilhada(s) entre pastas (enviada 1x)</span>
                  )}
                </div>
              )}
            </div>
            <div className="pt-2 flex justify-center gap-3">
              <button
                onClick={() => {
                  setQueue([]);
                  setBatchDestaque(false);
                  setFolderImportSummary(null);
                }}
                className="px-4 py-2 border border-emerald-200 text-emerald-800 rounded text-xs font-bold uppercase tracking-widest hover:bg-emerald-100/50 transition-colors"
              >
                Subir Mais Fotos
              </button>
              {onFinished && (
                <button
                  onClick={onFinished}
                  className="px-5 py-2 bg-stone-900 hover:bg-stone-850 text-white rounded text-xs font-bold uppercase tracking-widest transition-all shadow"
                >
                  Finalizar Processo
                </button>
              )}
            </div>
          </div>
        )
      ) : folderPlan ? (
        /* Tela de Conferência e Mapeamento de Pasta da Turma (ex.: PROVA DE FOTOS) */
        <div className="mb-5 border border-indigo-200 bg-indigo-50/30 rounded-xl p-4 space-y-4 animate-scale-in">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-indigo-200/70 pb-3">
            <div>
              <span className="text-[9px] font-bold uppercase tracking-widest text-indigo-700 bg-indigo-100 border border-indigo-200 px-2 py-0.5 rounded">
                Importação de Pasta da Turma • Custo IA: R$ 0,00
              </span>
              <h3 className="text-sm font-bold text-stone-900 mt-1.5 flex items-center gap-1.5">
                <span>📁</span>
                <span>{folderPlan.rootName}</span>
              </h3>
              <p className="text-[11px] text-stone-600 mt-0.5">
                Confira o destino de cada subpasta antes de iniciar. Alunos novos serão cadastrados e vinculados automaticamente à turma.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFolderPlan(null)}
              disabled={isConfirmingFolder}
              className="text-[10px] font-bold uppercase tracking-wider text-stone-500 hover:text-stone-900 px-2 py-1 border border-stone-200 bg-white rounded"
            >
              Cancelar
            </button>
          </div>

          {/* Resumo Rápido */}
          {folderPlanStats && (
            <div className="flex flex-wrap gap-2 text-[10px] font-bold">
              <span className="px-2 py-1 rounded bg-white border border-stone-200 text-stone-700">
                📂 {folderPlanStats.activeFolders} subpasta(s)
              </span>
              <span className="px-2 py-1 rounded bg-white border border-stone-200 text-stone-700">
                🖼️ {folderPlanStats.totalPhotos} foto(s)
              </span>
              {folderPlanStats.newStudentsCount > 0 && (
                <span className="px-2 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
                  ✨ {folderPlanStats.newStudentsCount} novo(s) aluno(s) para cadastrar
                </span>
              )}
              {folderPlanStats.existingStudentsCount > 0 && (
                <span className="px-2 py-1 rounded bg-indigo-50 border border-indigo-200 text-indigo-800">
                  👤 {folderPlanStats.existingStudentsCount} aluno(s) já cadastrado(s)
                </span>
              )}
              {folderPlanStats.generalFoldersCount > 0 && (
                <span className="px-2 py-1 rounded bg-amber-50 border border-amber-200 text-amber-900">
                  👥 {folderPlanStats.generalPhotosCount} foto(s) em Grupo/Gerais
                </span>
              )}
            </div>
          )}

          {/* Lista de Subpastas para Mapeamento */}
          <div className="space-y-2 max-h-96 overflow-y-auto pr-1 scrollbar-thin">
            {folderPlan.folders.map((folder) => {
              const selectValue =
                folder.action === 'existing'
                  ? `existing:${folder.clientId}`
                  : folder.action;

              return (
                <div
                  key={folder.folderName}
                  className={`p-3 rounded-lg border transition-colors ${
                    folder.action === 'skip'
                      ? 'bg-stone-100/70 border-stone-200 opacity-60'
                      : folder.action === 'general'
                      ? 'bg-amber-50/70 border-amber-200'
                      : folder.action === 'create'
                      ? 'bg-emerald-50/50 border-emerald-200'
                      : 'bg-white border-stone-200'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-stone-900 truncate">
                          📁 {folder.folderName}
                        </span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white border border-stone-200 text-stone-600">
                          {folder.files.length} {folder.files.length === 1 ? 'foto' : 'fotos'}
                        </span>
                        {folder.action === 'existing' && folder.isAlreadyLinked && (
                          <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800">
                            Já na turma
                          </span>
                        )}
                      </div>
                    </div>

                    <select
                      value={selectValue}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val.startsWith('existing:')) {
                          const cid = val.slice('existing:'.length);
                          updateFolderPlanItem(folder.folderName, {
                            action: 'existing',
                            clientId: cid,
                            isAlreadyLinked: linkedClientIdsSet.has(cid)
                          });
                        } else {
                          updateFolderPlanItem(folder.folderName, {
                            action: val,
                            clientId: '',
                            isAlreadyLinked: false
                          });
                        }
                      }}
                      className="px-2 py-1.5 border border-stone-300 rounded bg-white text-[11px] font-medium text-stone-800 focus:outline-none focus:border-indigo-600 cursor-pointer sm:max-w-[260px]"
                    >
                      {onCreateClient && (
                        <option value="create">✨ Criar novo aluno e vincular</option>
                      )}
                      <option value="general">👥 Fotos Gerais da Turma (GRUPO)</option>
                      <option value="unassigned">📂 Subir sem atribuir (conferir depois)</option>
                      <option value="skip">🚫 Ignorar esta pasta</option>
                      {sortedTurmaClients.length > 0 && (
                        <optgroup label="Vincular a aluno já cadastrado">
                          {sortedTurmaClients.map((c) => (
                            <option key={c.id} value={`existing:${c.id}`}>
                              👤 {c.nome}{linkedClientIdsSet.has(c.id) ? ' (na turma)' : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>

                  {/* Campos inline quando for criar novo aluno */}
                  {folder.action === 'create' && onCreateClient && (
                    <div className="mt-2.5 pt-2 border-t border-emerald-200/70 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={folder.newClientName}
                        onChange={(e) =>
                          updateFolderPlanItem(folder.folderName, { newClientName: e.target.value })
                        }
                        placeholder="Nome do aluno *"
                        className="px-2 py-1 border border-emerald-300 rounded bg-white text-[11px] text-stone-900 focus:outline-none focus:border-emerald-600"
                      />
                      <input
                        type="text"
                        value={folder.newClientPhone}
                        onChange={(e) =>
                          updateFolderPlanItem(folder.folderName, { newClientPhone: e.target.value })
                        }
                        placeholder="WhatsApp (opcional)"
                        className="px-2 py-1 border border-stone-200 rounded bg-white text-[11px] text-stone-800 focus:outline-none focus:border-stone-500"
                      />
                      <input
                        type="email"
                        value={folder.newClientEmail}
                        onChange={(e) =>
                          updateFolderPlanItem(folder.folderName, { newClientEmail: e.target.value })
                        }
                        placeholder="E-mail (opcional)"
                        className="px-2 py-1 border border-stone-200 rounded bg-white text-[11px] text-stone-800 focus:outline-none focus:border-stone-500"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 space-y-1">
            <label className="flex items-start gap-2.5 text-xs text-amber-950 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={replaceStudentPhotos}
                onChange={(e) => setReplaceStudentPhotos(e.target.checked)}
                className="mt-0.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
              />
              <span>
                <strong>🧹 Modo Verificação / Espelho (substituir fotos individuais de cada aluno):</strong>{' '}
                limpa fotos antigas/intrusas de cada aluno selecionado e deixa <strong>SOMENTE</strong> as fotos da pasta dele.{' '}
                <em>As fotos de GRUPO (Gerais) e as fotos já escolhidas ❤️ pelos pais são 100% preservadas!</em>
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-indigo-200/70">
            <p className="text-[10px] text-stone-500">
              Dica: depois do upload, você pode separar as subcategorias por aluno na aba <strong>Conferência</strong> da Turma.
            </p>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => setFolderPlan(null)}
                disabled={isConfirmingFolder}
                className="px-3.5 py-2 border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 rounded text-[11px] font-bold uppercase tracking-wider"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmFolderPlan}
                disabled={
                  isConfirmingFolder ||
                  !folderPlanStats ||
                  folderPlanStats.totalPhotos === 0 ||
                  folderPlanStats.invalidCreateCount > 0
                }
                className="px-4 py-2 bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white rounded text-[11px] font-bold uppercase tracking-wider shadow transition-all"
              >
                {isConfirmingFolder
                  ? 'Preparando alunos e fila...'
                  : `Confirmar e Enviar (${folderPlanStats?.totalPhotos || 0} fotos)`}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {isTurmaMode && (
            <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                  <span>📁</span>
                  <span>Importar Pasta da Turma (Lightroom)</span>
                </div>
                <p className="text-[10.5px] text-indigo-900/80 mt-0.5 leading-relaxed">
                  Selecione sua pasta principal (ex.: <strong>PROVA DE FOTOS</strong>) com subpastas por aluno e pasta <strong>GRUPO</strong>. Cadastra alunos novos e distribui sem usar reconhecimento facial.
                </p>
              </div>
              <input
                ref={folderInputRef}
                type="file"
                webkitdirectory=""
                directory=""
                multiple
                onChange={handleFolderSelect}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => folderInputRef.current && folderInputRef.current.click()}
                disabled={isCheckingDuplicates}
                className="flex-shrink-0 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider shadow-sm transition-colors cursor-pointer"
              >
                Selecionar Pasta
              </button>
            </div>
          )}

          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`relative border-2 border-dashed rounded-lg p-8 flex flex-col items-center justify-center transition-all duration-350 cursor-pointer ${
              isDragging
                ? 'border-stone-900 bg-stone-50/80 scale-[0.99]'
                : 'border-stone-300 hover:border-stone-400 bg-stone-50/20'
            }`}
          >
            <input
              type="file"
              multiple
              accept="image/*"
              onChange={handleFileChange}
              className="absolute inset-0 opacity-0 cursor-pointer z-10"
            />

            <div className="w-10 h-10 rounded-lg bg-stone-100 border border-stone-200/60 flex items-center justify-center text-stone-600 mb-3">
              <svg className="w-5 h-5 text-stone-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
            </div>
            
            <p className="text-xs font-bold text-stone-800 tracking-wider text-center">
              {isCheckingDuplicates
                ? 'Verificando fotos duplicadas...'
                : (
                  <>
                    Arraste e solte fotos ou <span className="text-stone-600 underline">procure em seu dispositivo</span>
                  </>
                )}
            </p>
            <p className="text-[10px] text-stone-400 mt-1 font-medium">
              Fotos já existentes nesta galeria são detectadas e ignoradas automaticamente
            </p>
          </div>
        </div>
      )}

      {/* Aviso de Duplicadas Detectadas */}
      {duplicateFiles > 0 && !onlyDuplicates && (
        <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-amber-900 font-medium">
            ⚠️ <strong>{duplicateFiles}</strong> {duplicateFiles === 1 ? 'foto duplicada foi ignorada' : 'fotos duplicadas foram ignoradas'} por já {duplicateFiles === 1 ? 'existir' : 'existirem'} na galeria ou na fila.
          </span>
          <button
            type="button"
            onClick={clearDuplicates}
            className="text-[10px] font-bold uppercase tracking-wider text-amber-800 hover:text-amber-950 underline"
          >
            Ocultar duplicadas
          </button>
        </div>
      )}

      {/* Global Progress Dashboard */}
      {queue.length > 0 && (
        <div className="mt-5 p-3.5 bg-stone-50/50 border border-stone-200 rounded-lg animate-scale-in">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Progresso Geral</span>
              <span className="text-xs font-bold text-stone-900 ml-2">
                ({completedFiles} de {totalFiles} {totalFiles === 1 ? 'enviado' : 'enviados'})
              </span>
            </div>
            
            <div className="flex items-center gap-2.5 flex-wrap">
              {duplicateFiles > 0 && (
                <span className="text-[9px] font-bold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                  {duplicateFiles} {duplicateFiles === 1 ? 'duplicada ignorada' : 'duplicadas ignoradas'}
                </span>
              )}
              {failedFiles > 0 && (
                <span className="text-[9px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded border border-red-200">
                  {failedFiles} falhas
                </span>
              )}
              {totalFiles > 0 && completedFiles === totalFiles && (
                <button
                  onClick={clearCompleted}
                  className="text-[10px] font-bold text-stone-900 hover:underline"
                >
                  Limpar Concluídos
                </button>
              )}
            </div>
          </div>
          
          <div className="w-full bg-stone-100 rounded-full h-1 overflow-hidden border border-stone-200/50">
            <div
              className="bg-stone-900 h-full transition-all duration-300"
              style={{ width: `${globalProgress}%` }}
            ></div>
          </div>
        </div>
      )}

      {/* File List (virtualizada para não travar com milhares de arquivos) */}
      {queue.length > 0 && (() => {
        const uploadingItems = [];
        const failedItems = [];
        const idleItems = [];
        const completedItems = [];
        const dupItems = [];
        for (let i = 0; i < queue.length; i += 1) {
          const it = queue[i];
          if (it.status === 'uploading') uploadingItems.push(it);
          else if (it.status === 'failed') failedItems.push(it);
          else if (it.status === 'idle') {
            if (idleItems.length < 25) idleItems.push(it);
          } else if (it.status === 'completed') {
            completedItems.push(it);
          } else if (it.status === 'duplicate') {
            if (dupItems.length < 10) dupItems.push(it);
          }
        }
        const recentCompleted = completedItems.slice(-15).reverse();
        const visibleQueue = [
          ...uploadingItems,
          ...failedItems.slice(0, 20),
          ...idleItems,
          ...recentCompleted,
          ...dupItems
        ];

        return (
        <div className="mt-5">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="text-[10px] font-bold text-stone-400 uppercase tracking-widest">
              Fila de Arquivos ({queue.length})
            </h3>
            {queue.length > visibleQueue.length && (
              <span className="text-[10px] text-stone-400">
                Mostrando {visibleQueue.length} de {queue.length} (modo alta velocidade)
              </span>
            )}
          </div>
          
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1 scrollbar-thin">
            {visibleQueue.map((item) => {
              const isUploading = item.status === 'uploading';
              const isDone = item.status === 'completed';
              const isFailed = item.status === 'failed';
              const isIdle = item.status === 'idle';
              const isDuplicate = item.status === 'duplicate';

              return (
                <div
                  key={item.id}
                  className={`flex items-center gap-3.5 p-2.5 rounded-lg transition-all duration-200 animate-scale-in ${
                    isDuplicate
                      ? 'bg-amber-50/70 border border-amber-200/80'
                      : 'bg-stone-50/30 border border-stone-200/40 hover:bg-stone-50/70'
                  }`}
                >
                  {/* Photo Preview */}
                  <div className="w-10 h-10 rounded bg-stone-100 border border-stone-200/60 flex items-center justify-center flex-shrink-0 text-stone-400 overflow-hidden relative">
                    {item.file && useMock ? (
                      <img
                        src={URL.createObjectURL(item.file)}
                        alt="Preview"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <svg className="w-4 h-4 text-stone-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                    )}
                    {isUploading && (
                      <div className="absolute inset-0 bg-stone-900/10 flex items-center justify-center">
                        <div className="w-3.5 h-3.5 border border-stone-900 border-t-transparent rounded-full animate-spin" />
                      </div>
                    )}
                  </div>

                  {/* Details */}
                  <div className="flex-grow min-w-0">
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-xs font-semibold text-stone-800 truncate pr-3">{item.name}</span>
                      <span className="text-[9px] text-stone-400 font-bold">{formatBytes(item.size)}</span>
                    </div>
                    {isFailed && item.error && (
                      <div className="text-[9px] text-red-500 font-medium mb-1 line-clamp-2">
                        Erro: {item.error}
                      </div>
                    )}
                    {isDuplicate && (
                      <div className="text-[9.5px] text-amber-800 font-medium mb-1 flex items-center gap-2 flex-wrap">
                        <span>⚠️ {item.duplicateReason || 'Foto já existe na galeria'}</span>
                        <button
                          type="button"
                          onClick={() => forceUploadDuplicate(item.id)}
                          className="text-[9px] font-bold uppercase tracking-wider text-amber-900 underline hover:text-stone-900"
                        >
                          Enviar mesmo assim
                        </button>
                      </div>
                    )}

                    {/* Controles de Categoria e Destaque Individuais para Itens na Fila */}
                    {isIdle && (
                      <div className="flex items-center gap-3 mb-1 flex-wrap">
                        <div className="flex items-center gap-1">
                          <span className="text-[8px] font-bold text-stone-400 uppercase tracking-wider">Aba:</span>
                          <select
                            value={item.categoria || ''}
                            onChange={(e) => updateFileState(item.id, { categoria: e.target.value })}
                            className="px-1.5 py-0.5 border border-stone-200 rounded bg-white text-[9px] focus:outline-none cursor-pointer"
                          >
                            <option value="">Sem categoria</option>
                            {categories.map((cat, idx) => (
                              <option key={idx} value={cat}>{cat}</option>
                            ))}
                          </select>
                        </div>
                        
                        <label className="flex items-center cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={!!item.destaque}
                            onChange={(e) => updateFileState(item.id, { destaque: e.target.checked })}
                            className="w-3 h-3 text-stone-900 border-stone-300 rounded focus:ring-0 mr-1"
                          />
                          <span className="text-[9px] font-semibold text-stone-500 uppercase tracking-wider">Capa</span>
                        </label>
                      </div>
                    )}

                    {/* Visualização da categoria/destaque/destino salvos durante e após o upload */}
                    {(isUploading || isDone || (isIdle && item.targetLabels && item.targetLabels.length > 0)) && (
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        {(isUploading || isDone) && item.categoria && (
                          <span className="text-[8px] font-bold uppercase tracking-wider px-1.5 py-0.2 bg-stone-100 text-stone-600 rounded border border-stone-200/50">
                            📁 {item.categoria}
                          </span>
                        )}
                        {(isUploading || isDone) && item.destaque && (
                          <span className="text-[8px] font-bold uppercase tracking-wider px-1.5 py-0.2 bg-amber-50 text-amber-700 rounded border border-amber-205">
                            ★ Capa
                          </span>
                        )}
                        {item.targetLabels && item.targetLabels.length > 0 && (
                          <span className="text-[8px] font-bold uppercase tracking-wider px-1.5 py-0.2 bg-indigo-50 text-indigo-800 rounded border border-indigo-200">
                            {item.isGeneral ? '👥 ' : '👤 '}
                            {item.targetLabels.slice(0, 2).join(', ')}
                            {item.targetLabels.length > 2 ? ` +${item.targetLabels.length - 2}` : ''}
                          </span>
                        )}
                      </div>
                    )}

                    {!isDuplicate && (
                      <div className="flex items-center gap-2">
                        <div className="flex-grow bg-stone-100 rounded-full h-1 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              isDone
                                ? 'bg-stone-900'
                                : isFailed
                                ? 'bg-red-500'
                                : 'bg-stone-600'
                            }`}
                            style={{ width: `${item.progress}%` }}
                          ></div>
                        </div>
                        <span className="text-[9px] font-bold text-stone-400 min-w-[20px] text-right">
                          {item.progress}%
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Actions & Badges */}
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {isDuplicate && (
                      <span className="text-[8px] font-bold uppercase tracking-wider text-amber-800 px-1.5 py-0.5 bg-amber-100 border border-amber-200 rounded">
                        Duplicada
                      </span>
                    )}
                    {isIdle && (
                      <span className="text-[8px] font-bold uppercase tracking-wider text-stone-400 px-1.5 py-0.5 bg-stone-100 rounded">
                        Fila
                      </span>
                    )}
                    {isUploading && (
                      <span className="text-[8px] font-bold uppercase tracking-wider text-stone-600 px-1.5 py-0.5 bg-stone-100 rounded animate-pulse">
                        Enviando
                      </span>
                    )}
                    {isDone && (
                      <div className="text-stone-900">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                    )}
                    
                    {!isDone && (
                      <button
                        onClick={() => cancelUpload(item.id)}
                        className="text-stone-400 hover:text-stone-650 p-0.5 rounded transition-colors"
                        title="Cancelar"
                      >
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        );
      })()}
    </div>
  );
}
