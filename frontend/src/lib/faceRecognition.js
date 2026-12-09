/**
 * Módulo de Reconhecimento Facial com AWS Rekognition (via /api/rekognition)
 *
 * - Alta precisão (95–99%), inclusive em crianças pequenas, corpo inteiro, cabeça inclinada e grupos.
 * - Zero peso no bundle do navegador (não baixa modelos de IA no celular do cliente).
 * - Converte WebP/PNG/JPEG para JPEG em memória (<canvas>) antes de enviar à AWS.
 * - Guarda no Firestore apenas um resumo leve de quais photoIds já foram indexados (para retomar/pausar),
 *   na subcoleção já autorizada `eventos/{eventId}/fotos_lotes/aws_faces_meta`.
 */
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { getAdminAuthHeaders } from './authHeader';

const API_ENDPOINT = '/api/rekognition';
const AWS_META_DOC_ID = 'aws_faces_meta';

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível carregar a imagem para análise facial.'));
    img.src = src;
  });
}

function releaseCanvas(canvas) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Converte um File/Blob ou URL de imagem (incluindo WebP do Firebase Storage)
 * para Data URL JPEG redimensionado, garantindo compatibilidade total com AWS Rekognition.
 */
export async function imageToJpegDataUrl(fileOrUrl, maxDim = 1600, quality = 0.86) {
  let objectUrl = null;
  let imgSrc = null;

  if (typeof fileOrUrl === 'string') {
    imgSrc = fileOrUrl;
  } else if (fileOrUrl instanceof Blob) {
    objectUrl = URL.createObjectURL(fileOrUrl);
    imgSrc = objectUrl;
  } else {
    throw new Error('Formato de imagem inválido.');
  }

  let canvas = null;
  try {
    const img = await loadImageElement(imgSrc);
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;

    if (w > h && w > maxDim) {
      h = Math.round((h * maxDim) / w);
      w = maxDim;
    } else if (h >= w && h > maxDim) {
      w = Math.round((w * maxDim) / h);
      h = maxDim;
    }

    canvas = document.createElement('canvas');
    canvas.width = Math.max(1, w);
    canvas.height = Math.max(1, h);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    releaseCanvas(canvas);
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Recorta um rosto específico de um Data URL JPEG usando o BoundingBox normalizado (0..1)
 * retornado pelo AWS Rekognition, com margem generosa (45%) para manter cabelo/queixo.
 */
async function cropFaceFromDataUrl(imageDataUrl, box, padding = 0.45) {
  let canvas = null;
  try {
    const img = await loadImageElement(imageDataUrl);
    const imgW = img.naturalWidth || img.width;
    const imgH = img.naturalHeight || img.height;

    const rawX = (box.Left || 0) * imgW;
    const rawY = (box.Top || 0) * imgH;
    const rawW = (box.Width || 0) * imgW;
    const rawH = (box.Height || 0) * imgH;

    const padX = rawW * padding;
    const padY = rawH * padding;

    const x = Math.max(0, Math.floor(rawX - padX));
    const y = Math.max(0, Math.floor(rawY - padY));
    const x2 = Math.min(imgW, Math.ceil(rawX + rawW + padX));
    const y2 = Math.min(imgH, Math.ceil(rawY + rawH + padY));
    const cropW = Math.max(1, x2 - x);
    const cropH = Math.max(1, y2 - y);

    canvas = document.createElement('canvas');
    const maxCropDim = 512;
    let outW = cropW;
    let outH = cropH;
    if (Math.max(outW, outH) > maxCropDim) {
      const scale = maxCropDim / Math.max(outW, outH);
      outW = Math.round(outW * scale);
      outH = Math.round(outH * scale);
    }
    canvas.width = Math.max(1, outW);
    canvas.height = Math.max(1, outH);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, x, y, cropW, cropH, 0, 0, canvas.width, canvas.height);

    return canvas.toDataURL('image/jpeg', 0.9);
  } finally {
    releaseCanvas(canvas);
  }
}

async function postRekognition(payload) {
  const authHeaders = await getAdminAuthHeaders();
  const res = await fetch(API_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(payload)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.message || `Erro AWS Rekognition (HTTP ${res.status})`);
    err.code = data?.code || 'REKOGNITION_ERROR';
    err.status = res.status;
    throw err;
  }
  return data;
}

/**
 * Verifica se as credenciais AWS estão configuradas no servidor (Vercel).
 */
export async function checkRekognitionStatus() {
  return postRekognition({ action: 'status' });
}

/**
 * Garante que a Collection da galeria exista na AWS Rekognition.
 */
export async function ensureEventCollection(eventId) {
  return postRekognition({ action: 'ensureCollection', eventId });
}

/**
 * Indexa todos os rostos de uma foto (File ou URL) na Collection AWS da galeria.
 */
export async function indexPhotoFaceAws(eventId, photoId, fileOrUrl, { maxDim = 1600 } = {}) {
  const imageBase64 = await imageToJpegDataUrl(fileOrUrl, maxDim, 0.86);
  const res = await postRekognition({
    action: 'indexFace',
    eventId,
    photoId,
    imageBase64
  });
  return {
    photoId,
    facesCount: Number(res?.facesCount || 0)
  };
}

/**
 * Prepara a foto enviada pelo cliente e detecta quantos rostos existem nela.
 * - Se houver 0 rostos: retorna { faces: [], fullImageDataUrl }.
 * - Se houver 1 rosto: retorna { faces: [{ imageDataUrl: fullImageDataUrl }], fullImageDataUrl }.
 * - Se houver 2+ rostos (ex.: mãe + criança): recorta cada rosto para o cliente escolher em qual clicar!
 */
export async function prepareSelfieFacesAws(file, onStatus = null) {
  if (onStatus) onStatus('Preparando sua foto...');
  const fullImageDataUrl = await imageToJpegDataUrl(file, 1024, 0.88);

  if (onStatus) onStatus('Detectando rostos na foto...');
  const detectRes = await postRekognition({
    action: 'detectFaces',
    imageBase64: fullImageDataUrl
  });

  const detected = Array.isArray(detectRes?.faces) ? detectRes.faces : [];
  if (detected.length === 0) {
    return { fullImageDataUrl, faces: [] };
  }

  if (detected.length === 1) {
    return {
      fullImageDataUrl,
      faces: [{ id: 'face_0', imageDataUrl: fullImageDataUrl, box: detected[0].box }]
    };
  }

  // 2 ou mais rostos encontrados: gera miniatura recortada de cada rosto para o usuário escolher
  if (onStatus) onStatus(`Encontramos ${detected.length} rostos — preparando seleção...`);
  const sorted = [...detected].sort((a, b) => (a.box.Left || 0) - (b.box.Left || 0));
  const faces = [];
  for (let i = 0; i < sorted.length; i++) {
    const cropped = await cropFaceFromDataUrl(fullImageDataUrl, sorted[i].box, 0.45);
    faces.push({
      id: `face_${i}`,
      imageDataUrl: cropped,
      box: sorted[i].box
    });
  }

  return { fullImageDataUrl, faces };
}

/**
 * Busca fotos da galeria na AWS Rekognition usando o Data URL JPEG do rosto escolhido.
 * threshold: 90 (Precisa) | 80 (Normal - recomendado) | 70 (Abrangente)
 * Retorna { photoIds: string[], matches: { photoId, similarity }[], noFaceDetected: boolean }.
 */
export async function searchEventFacesAws(eventId, faceImageDataUrl, threshold = 80) {
  const res = await postRekognition({
    action: 'searchFaces',
    eventId,
    imageBase64: faceImageDataUrl,
    threshold
  });

  const matches = Array.isArray(res?.matches) ? res.matches : [];
  return {
    noFaceDetected: Boolean(res?.noFaceDetected),
    matches,
    photoIds: matches.map((m) => m.photoId)
  };
}

/**
 * Carrega o mapa leve `{ [photoId]: facesCount }` de fotos já indexadas na AWS para permitir pausar/retomar.
 */
export async function loadIndexedFaceMeta(db, eventId) {
  if (!db || !eventId) return {};
  try {
    const snap = await getDoc(doc(db, 'eventos', eventId, 'fotos_lotes', AWS_META_DOC_ID));
    if (!snap.exists()) return {};
    const data = snap.data() || {};
    if (typeof data.payload === 'string' && data.payload.length > 0) {
      return JSON.parse(data.payload) || {};
    }
    return data.counts || {};
  } catch (err) {
    console.warn('[FACE AWS] Falha ao ler meta de indexação:', err);
    return {};
  }
}

/**
 * Salva o mapa leve `{ [photoId]: facesCount }` no Firestore e atualiza os contadores no evento.
 */
export async function saveIndexedFaceMeta(db, eventId, countsMap = {}) {
  if (!db || !eventId) return 0;
  const entries = Object.entries(countsMap);
  const indexedCount = entries.length;
  const photosWithFacesCount = entries.filter(([, count]) => Number(count) > 0).length;
  const totalFacesCount = entries.reduce((acc, [, count]) => acc + (Number(count) || 0), 0);

  await setDoc(doc(db, 'eventos', eventId, 'fotos_lotes', AWS_META_DOC_ID), {
    type: 'aws_faces_meta',
    provider: 'aws',
    count: indexedCount,
    totalFaces: totalFacesCount,
    payload: JSON.stringify(countsMap)
  });

  await updateDoc(doc(db, 'eventos', eventId), {
    rostos_indexados_count: indexedCount,
    rostos_encontrados_fotos: photosWithFacesCount,
    reconhecimento_facial_ativo: indexedCount > 0,
    reconhecimento_facial_provider: 'aws'
  });

  return indexedCount;
}

/**
 * Remove completamente a Collection da AWS Rekognition e os metadados no Firestore (LGPD).
 */
export async function clearEventFaceIndex(db, eventId) {
  if (!eventId) return;

  // 1. Apaga a Collection na AWS Rekognition (ignora se não existir ou se AWS não estiver configurada)
  try {
    await postRekognition({ action: 'deleteCollection', eventId });
  } catch (err) {
    console.warn('[FACE AWS] Aviso ao remover Collection AWS:', err?.message || err);
  }

  // 2. Remove todos os docs `faces_*` antigos e `aws_faces_meta` no Firestore
  if (db) {
    const snap = await getDocs(collection(db, 'eventos', eventId, 'fotos_lotes'));
    const promises = [];
    snap.forEach((docSnap) => {
      if (docSnap.id.startsWith('faces_') || docSnap.id === AWS_META_DOC_ID) {
        promises.push(deleteDoc(docSnap.ref));
      }
    });
    if (promises.length > 0) {
      await Promise.all(promises);
    }

    await updateDoc(doc(db, 'eventos', eventId), {
      rostos_indexados_count: 0,
      rostos_encontrados_fotos: 0,
      reconhecimento_facial_ativo: false,
      reconhecimento_facial_provider: null
    });
  }
}
