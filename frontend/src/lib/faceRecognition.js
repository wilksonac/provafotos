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
const MAX_FACE_CHUNK_BYTES = 650000; // ~650 KB por lote (limite do Firestore = 1.048.487 bytes)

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

function drawResizedCanvas(img, maxDim = 1920) {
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

function drawCropCanvas(sourceCanvas, x, y, w, h) {
  const crop = document.createElement('canvas');
  crop.width = Math.max(1, Math.round(w));
  crop.height = Math.max(1, Math.round(h));
  const ctx = crop.getContext('2d');
  ctx.drawImage(sourceCanvas, x, y, w, h, 0, 0, crop.width, crop.height);
  return crop;
}

function drawFlippedCanvas(sourceCanvas) {
  const flipped = document.createElement('canvas');
  flipped.width = sourceCanvas.width;
  flipped.height = sourceCanvas.height;
  const ctx = flipped.getContext('2d');
  ctx.translate(flipped.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(sourceCanvas, 0, 0);
  return flipped;
}

function releaseCanvas(canvas) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

function computeBoxIoU(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;
  const areaA = Math.max(1, a.width * a.height);
  const areaB = Math.max(1, b.width * b.height);
  return interArea / (areaA + areaB - interArea);
}

function roundDescriptor(float32Array) {
  return Array.from(float32Array, (v) => Math.round(v * 1000) / 1000);
}

/**
 * Extrai todos os descritores faciais de um File/Blob ou URL de imagem em Alta Precisão (até 1920px).
 * Usa estratégia Multi-Recorte (quadro inteiro + zoom na região superior onde ficam os rostos em fotos
 * de corpo inteiro e grupos), deduplicando por IoU e priorizando o recorte mais nítido.
 * Retorna array de descritores (cada descritor = array de 128 números).
 */
export async function extractFaceDescriptors(fileOrUrl, { maxDim = 1920, minConfidence = 0.30, multiCrop = true } = {}) {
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

  let baseCanvas = null;
  try {
    const img = await loadImageElement(imgSrc);
    baseCanvas = drawResizedCanvas(img, maxDim);
    const w = baseCanvas.width;
    const h = baseCanvas.height;

    const options = new faceapi.SsdMobilenetv1Options({ minConfidence });
    const allDetections = [];

    // Passagem 1: quadro inteiro (ideal para retratos, meio corpo e rostos grandes)
    const fullDetections = await faceapi
      .detectAllFaces(baseCanvas, options)
      .withFaceLandmarks()
      .withFaceDescriptors();

    fullDetections.forEach((d) => {
      allDetections.push({
        box: {
          x: d.detection.box.x,
          y: d.detection.box.y,
          width: d.detection.box.width,
          height: d.detection.box.height
        },
        score: d.detection.score,
        isZoomed: false,
        descriptor: roundDescriptor(d.descriptor)
      });
    });

    // Passagem 2: recortes com zoom na região superior (excelente para fotos de corpo inteiro e grupos)
    if (multiCrop && Math.max(w, h) >= 700) {
      const regions = [];
      if (w >= h) {
        // Horizontal: dois quadrantes superiores com 16% de sobreposição central
        const tileW = Math.round(w * 0.58);
        const tileH = Math.round(h * 0.72);
        const rightX = Math.max(0, w - tileW);
        regions.push({ x: 0, y: 0, w: tileW, h: tileH });
        regions.push({ x: rightX, y: 0, w: tileW, h: tileH });
      } else {
        // Vertical (clássica de corpo inteiro): metade superior com zoom
        regions.push({ x: 0, y: 0, w, h: Math.round(h * 0.58) });
      }

      for (const reg of regions) {
        let cropCanvas = null;
        try {
          cropCanvas = drawCropCanvas(baseCanvas, reg.x, reg.y, reg.w, reg.h);
          const cropDetections = await faceapi
            .detectAllFaces(cropCanvas, options)
            .withFaceLandmarks()
            .withFaceDescriptors();

          cropDetections.forEach((d) => {
            allDetections.push({
              box: {
                x: d.detection.box.x + reg.x,
                y: d.detection.box.y + reg.y,
                width: d.detection.box.width,
                height: d.detection.box.height
              },
              score: d.detection.score,
              isZoomed: true,
              descriptor: roundDescriptor(d.descriptor)
            });
          });
        } finally {
          releaseCanvas(cropCanvas);
        }
      }
    }

    // Deduplica rostos encontrados em mais de um recorte (IoU >= 0.35), priorizando detecção com zoom/maior confiança
    allDetections.sort((a, b) => {
      const scoreA = a.score + (a.isZoomed ? 0.05 : 0);
      const scoreB = b.score + (b.isZoomed ? 0.05 : 0);
      return scoreB - scoreA;
    });

    const unique = [];
    for (const det of allDetections) {
      const isDuplicate = unique.some((kept) => computeBoxIoU(det.box, kept.box) >= 0.35);
      if (!isDuplicate) {
        unique.push(det);
      }
    }

    return unique.map((u) => u.descriptor);
  } finally {
    releaseCanvas(baseCanvas);
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Extrai o descritor do rosto principal de uma selfie enviada pelo cliente (normal + espelhada).
 * Comparar com a versão espelhada melhora o acerto em fotos de corpo inteiro em ângulo.
 * Retorna array de descritores (1 ou 2 vetores) ou null se nenhum rosto for detectado.
 */
export async function extractSelfieDescriptor(file, onStatus = null) {
  const faceapi = await ensureFaceModelsLoaded(onStatus);
  if (onStatus) onStatus('Analisando seu rosto...');

  const objectUrl = URL.createObjectURL(file);
  let canvas = null;
  let flippedCanvas = null;
  try {
    const img = await loadImageElement(objectUrl);
    canvas = drawResizedCanvas(img, 1024);
    const options = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.30 });

    const detections = await faceapi
      .detectAllFaces(canvas, options)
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

    const descriptors = [roundDescriptor(largest.descriptor)];

    // Também extrai a versão espelhada horizontalmente para melhorar acerto em fotos viradas/em ângulo
    try {
      flippedCanvas = drawFlippedCanvas(canvas);
      const flippedDetections = await faceapi
        .detectAllFaces(flippedCanvas, options)
        .withFaceLandmarks()
        .withFaceDescriptors();
      if (flippedDetections && flippedDetections.length > 0) {
        const largestFlipped = flippedDetections.reduce((best, curr) => {
          const bestArea = best.detection.box.width * best.detection.box.height;
          const currArea = curr.detection.box.width * curr.detection.box.height;
          return currArea > bestArea ? curr : best;
        });
        descriptors.push(roundDescriptor(largestFlipped.descriptor));
      }
    } catch {
      // Se falhar no espelho, segue normalmente com o descritor principal
    }

    return descriptors;
  } finally {
    releaseCanvas(canvas);
    releaseCanvas(flippedCanvas);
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
 * Aceita tanto um único descritor (number[]) quanto uma lista (ex: [normal, espelhado]).
 * threshold padrão = 0.58 (calibrado para fotos reais de corpo inteiro e eventos).
 */
export function findMatchingPhotoIds(queryDescriptorOrList, faceMap = {}, threshold = 0.58) {
  if (!queryDescriptorOrList || !faceMap) return [];
  const queryList = Array.isArray(queryDescriptorOrList[0])
    ? queryDescriptorOrList
    : [queryDescriptorOrList];
  if (queryList.length === 0) return [];

  const matches = [];

  Object.entries(faceMap).forEach(([photoId, descriptors]) => {
    if (!Array.isArray(descriptors) || descriptors.length === 0) return;
    let bestDist = Infinity;
    for (const desc of descriptors) {
      for (const qDesc of queryList) {
        const dist = euclideanDistance(qDesc, desc);
        if (dist < bestDist) bestDist = dist;
      }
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

  // Agrupa dinamicamente por tamanho em bytes (~650 KB) para nunca estourar o limite de 1 MB do Firestore
  const chunks = [];
  let currentSlice = [];
  let currentSize = 2; // "[]"

  for (const entry of entries) {
    const serialized = JSON.stringify(entry);
    const entryBytes = serialized.length + 1; // + vírgula
    if (currentSlice.length > 0 && currentSize + entryBytes > MAX_FACE_CHUNK_BYTES) {
      chunks.push(currentSlice);
      currentSlice = [entry];
      currentSize = 2 + entryBytes;
    } else {
      currentSlice.push(entry);
      currentSize += entryBytes;
    }
  }
  if (currentSlice.length > 0) {
    chunks.push(currentSlice);
  }

  const totalChunks = chunks.length;
  const writePromises = chunks.map((slice, i) =>
    setDoc(doc(db, 'eventos', eventId, 'fotos_lotes', `faces_${i}`), {
      type: 'faces',
      order: i,
      count: slice.length,
      payload: JSON.stringify(slice)
    })
  );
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
