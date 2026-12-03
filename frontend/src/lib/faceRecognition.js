/**
 * Módulo Isolado de Reconhecimento Facial (100% no Navegador - Custo R$ 0,00)
 * Usa @vladmandic/face-api carregado sob demanda (dynamic import) para ZERO impacto
 * no carregamento inicial do site.
 *
 * Os vetores faciais (128 números por rosto, sem armazenar selfies) são salvos em
 * documentos `faces_0`, `faces_1`, ... dentro da subcoleção já autorizada
 * `eventos/{eventId}/fotos_lotes`.
 */
import { collection, doc, getDocs, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';

const MODEL_BASE_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model';
const FACE_ENTRIES_PER_CHUNK = 100;

let faceApiInstance = null;
let modelsLoadedPromise = null;

async function getFaceApi() {
  if (!faceApiInstance) {
    faceApiInstance = await import('@vladmandic/face-api');
  }
  return faceApiInstance;
}

/**
 * Carrega os modelos de IA facial sob demanda (uma única vez por sessão).
 */
export async function ensureFaceModelsLoaded(onStatus = null) {
  if (modelsLoadedPromise) {
    return modelsLoadedPromise;
  }

  modelsLoadedPromise = (async () => {
    try {
      if (onStatus) onStatus('Carregando motor de reconhecimento facial...');
      const faceapi = await getFaceApi();

      if (onStatus) onStatus('Baixando modelos de IA (~6 MB, apenas na 1ª vez)...');
      await Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_BASE_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_BASE_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_BASE_URL)
      ]);
      if (onStatus) onStatus('Modelos carregados!');
      return faceapi;
    } catch (err) {
      modelsLoadedPromise = null;
      throw err;
    }
  })();

  return modelsLoadedPromise;
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível carregar a imagem para análise facial.'));
    img.src = src;
  });
}

function drawResizedCanvas(img, maxDim = 640) {
  const canvas = document.createElement('canvas');
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > h && w > maxDim) {
    h = Math.round((h * maxDim) / w);
    w = maxDim;
  } else if (h >= w && h > maxDim) {
    w = Math.round((w * maxDim) / h);
    h = maxDim;
  }
  canvas.width = Math.max(1, w);
  canvas.height = Math.max(1, h);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function roundDescriptor(float32Array) {
  return Array.from(float32Array, (v) => Math.round(v * 10000) / 10000);
}

/**
 * Extrai todos os descritores faciais de um File/Blob ou URL de imagem.
 * Retorna array de descritores (cada descritor = array de 128 números).
 */
export async function extractFaceDescriptors(fileOrUrl, { maxDim = 640, minConfidence = 0.45 } = {}) {
  const faceapi = await ensureFaceModelsLoaded();

  let objectUrl = null;
  let imgSrc = null;

  if (typeof fileOrUrl === 'string') {
    imgSrc = fileOrUrl;
  } else if (fileOrUrl instanceof Blob) {
    objectUrl = URL.createObjectURL(fileOrUrl);
    imgSrc = objectUrl;
  } else {
    return [];
  }

  try {
    const img = await loadImageElement(imgSrc);
    const canvas = drawResizedCanvas(img, maxDim);
    const detections = await faceapi
      .detectAllFaces(canvas, new faceapi.SsdMobilenetv1Options({ minConfidence }))
      .withFaceLandmarks()
      .withFaceDescriptors();

    return detections.map((d) => roundDescriptor(d.descriptor));
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Extrai o descritor do rosto principal de uma selfie enviada pelo cliente.
 */
export async function extractSelfieDescriptor(file, onStatus = null) {
  const faceapi = await ensureFaceModelsLoaded(onStatus);
  if (onStatus) onStatus('Analisando seu rosto...');

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const canvas = drawResizedCanvas(img, 640);
    const detections = await faceapi
      .detectAllFaces(canvas, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.35 }))
      .withFaceLandmarks()
      .withFaceDescriptors();

    if (!detections || detections.length === 0) {
      return null;
    }

    // Se houver mais de um rosto na selfie, pega o maior (mais próximo da câmera)
    const largest = detections.reduce((best, curr) => {
      const bestArea = best.detection.box.width * best.detection.box.height;
      const currArea = curr.detection.box.width * curr.detection.box.height;
      return currArea > bestArea ? curr : best;
    });

    return roundDescriptor(largest.descriptor);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Distância euclidiana entre dois vetores de 128 dimensões.
 */
export function euclideanDistance(a, b) {
  if (!a || !b || a.length !== b.length) return 999;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

/**
 * Encontra todos os photoIds que contêm o rosto da selfie, ordenados por maior similaridade.
 * threshold padrão = 0.54 (bom equilíbrio entre precisão e abrangência).
 */
export function findMatchingPhotoIds(queryDescriptor, faceMap = {}, threshold = 0.54) {
  if (!queryDescriptor || !faceMap) return [];
  const matches = [];

  Object.entries(faceMap).forEach(([photoId, descriptors]) => {
    if (!Array.isArray(descriptors) || descriptors.length === 0) return;
    let bestDist = Infinity;
    for (const desc of descriptors) {
      const dist = euclideanDistance(queryDescriptor, desc);
      if (dist < bestDist) bestDist = dist;
    }
    if (bestDist <= threshold) {
      matches.push({ photoId, distance: bestDist });
    }
  });

  matches.sort((a, b) => a.distance - b.distance);
  return matches.map((m) => m.photoId);
}

/**
 * Carrega o índice facial completo de uma galeria (documentos `faces_*` em `fotos_lotes`).
 * Retorna { [photoId]: number[][] }.
 */
export async function loadEventFaceIndex(db, eventId) {
  if (!db || !eventId) return {};
  const snap = await getDocs(collection(db, 'eventos', eventId, 'fotos_lotes'));
  const faceMap = {};

  snap.forEach((docSnap) => {
    if (!docSnap.id.startsWith('faces_')) return;
    const data = docSnap.data() || {};

    if (typeof data.payload === 'string' && data.payload.length > 0) {
      try {
        const parsed = JSON.parse(data.payload);
        if (Array.isArray(parsed)) {
          parsed.forEach((entry) => {
            const photoId = entry?.p || entry?.photoId;
            const descriptors = entry?.d || entry?.descriptors;
            if (photoId) {
              faceMap[photoId] = Array.isArray(descriptors) ? descriptors : [];
            }
          });
        }
      } catch (e) {
        console.warn('Erro ao ler payload facial do lote', docSnap.id, e);
      }
      return;
    }

    const entries = Array.isArray(data.entries) ? data.entries : [];
    entries.forEach((entry) => {
      if (entry && entry.photoId) {
        faceMap[entry.photoId] = Array.isArray(entry.descriptors) ? entry.descriptors : [];
      }
    });
  });

  return faceMap;
}

/**
 * Salva o índice facial em lotes (`faces_0`, `faces_1`, ...) dentro de `eventos/{eventId}/fotos_lotes`
 * e atualiza `rostos_indexados_count` e `reconhecimento_facial_ativo` no evento.
 * Serializa como JSON string (`payload`) porque o Firestore não suporta arrays aninhados (number[][])
 * e também reduz drasticamente o tamanho de cada documento.
 */
export async function saveEventFaceIndex(db, eventId, faceMap = {}) {
  if (!db || !eventId) return 0;

  const entries = Object.entries(faceMap).map(([photoId, descriptors]) => ({
    p: photoId,
    d: Array.isArray(descriptors) ? descriptors : []
  }));

  const totalChunks = Math.ceil(entries.length / FACE_ENTRIES_PER_CHUNK);
  const writePromises = [];

  for (let i = 0; i < totalChunks; i++) {
    const slice = entries.slice(i * FACE_ENTRIES_PER_CHUNK, (i + 1) * FACE_ENTRIES_PER_CHUNK);
    writePromises.push(
      setDoc(doc(db, 'eventos', eventId, 'fotos_lotes', `faces_${i}`), {
        type: 'faces',
        order: i,
        count: slice.length,
        payload: JSON.stringify(slice)
      })
    );
  }
  await Promise.all(writePromises);

  // Remove eventuais lotes `faces_*` antigos que sobraram
  const existingSnap = await getDocs(collection(db, 'eventos', eventId, 'fotos_lotes'));
  const deletePromises = [];
  existingSnap.forEach((docSnap) => {
    if (!docSnap.id.startsWith('faces_')) return;
    const order = parseInt(docSnap.id.replace('faces_', ''), 10);
    if (!isNaN(order) && order >= totalChunks) {
      deletePromises.push(deleteDoc(docSnap.ref));
    }
  });
  if (deletePromises.length > 0) {
    await Promise.all(deletePromises);
  }

  const photosWithFacesCount = entries.filter((e) => e.d.length > 0).length;
  await updateDoc(doc(db, 'eventos', eventId), {
    rostos_indexados_count: entries.length,
    rostos_encontrados_fotos: photosWithFacesCount,
    reconhecimento_facial_ativo: entries.length > 0
  });

  return entries.length;
}

/**
 * Remove todo o índice facial de uma galeria (privacidade / LGPD).
 */
export async function clearEventFaceIndex(db, eventId) {
  if (!db || !eventId) return;
  const snap = await getDocs(collection(db, 'eventos', eventId, 'fotos_lotes'));
  const promises = [];
  snap.forEach((docSnap) => {
    if (docSnap.id.startsWith('faces_')) {
      promises.push(deleteDoc(docSnap.ref));
    }
  });
  if (promises.length > 0) {
    await Promise.all(promises);
  }
  await updateDoc(doc(db, 'eventos', eventId), {
    rostos_indexados_count: 0,
    rostos_encontrados_fotos: 0,
    reconhecimento_facial_ativo: false
  });
}
