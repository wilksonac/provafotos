/**
 * Armazenamento de Fotos em Lotes (Subcoleção Firestore: eventos/{eventId}/fotos_lotes/lote_{i})
 * Resolve o limite de 1 MB por documento do Firestore mantendo baixíssimo custo de leituras:
 * 250 fotos por lote => 2.000 fotos = apenas 8 leituras no Firestore!
 */
import { collection, doc, getDocs, setDoc, updateDoc, deleteDoc, arrayUnion } from 'firebase/firestore';

export const PHOTOS_PER_CHUNK = 250;

export function normalizePhotoItem(p, idx = 0) {
  if (typeof p === 'string') {
    return {
      id: p,
      url_storage: p,
      url_thumb: '',
      name: `Foto ${idx + 1}`,
      size: 150 * 1024,
      selecionada: false,
      destaque: false,
      cena: ''
    };
  }
  return {
    id: p.id || p.url_storage || `photo_${idx}`,
    url_storage: p.url_storage || p.url || '',
    url_thumb: p.url_thumb || '',
    ...(p.storagePath ? { storagePath: p.storagePath } : {}),
    ...(p.thumbStoragePath ? { thumbStoragePath: p.thumbStoragePath } : {}),
    ...(p.storage_removido ? { storage_removido: true } : {}),
    name: p.name || `Foto ${idx + 1}`,
    size: p.size || 150 * 1024,
    ...(p.originalSize ? { originalSize: p.originalSize } : {}),
    ...(p.hash ? { hash: p.hash } : {}),
    selecionada: !!p.selecionada,
    destaque: !!p.destaque,
    cena: p.cena || ''
  };
}

/**
 * Carrega todas as fotos de uma galeria armazenada em lotes (subcoleção fotos_lotes).
 */
export async function loadEventChunkedPhotos(db, eventId) {
  if (!db || !eventId) return [];
  const snap = await getDocs(collection(db, 'eventos', eventId, 'fotos_lotes'));
  const chunks = [];
  snap.forEach((docSnap) => {
    // Ignora documentos de índice facial (faces_*) salvos na mesma subcoleção
    if (!docSnap.id.startsWith('lote_')) return;
    const data = docSnap.data() || {};
    chunks.push({
      id: docSnap.id,
      order: typeof data.order === 'number' ? data.order : parseInt(docSnap.id.replace('lote_', ''), 10) || 0,
      fotos: Array.isArray(data.fotos) ? data.fotos : []
    });
  });
  chunks.sort((a, b) => a.order - b.order);

  const allPhotos = [];
  chunks.forEach((chunk) => {
    chunk.fotos.forEach((p) => {
      allPhotos.push(normalizePhotoItem(p, allPhotos.length));
    });
  });
  return allPhotos;
}

/**
 * Grava o array completo de fotos dividido em lotes de 250 na subcoleção fotos_lotes,
 * removendo eventuais lotes excedentes antigos.
 */
export async function saveEventChunkedPhotos(db, eventId, allPhotos = []) {
  if (!db || !eventId) return 0;
  const totalChunks = Math.ceil(allPhotos.length / PHOTOS_PER_CHUNK);

  // Grava cada lote
  const writePromises = [];
  for (let i = 0; i < totalChunks; i++) {
    const slice = allPhotos.slice(i * PHOTOS_PER_CHUNK, (i + 1) * PHOTOS_PER_CHUNK);
    writePromises.push(
      setDoc(doc(db, 'eventos', eventId, 'fotos_lotes', `lote_${i}`), {
        order: i,
        fotos: slice
      })
    );
  }
  await Promise.all(writePromises);

  // Remove lotes sobrando se a galeria diminuiu (mantendo documentos faces_* intactos)
  const existingSnap = await getDocs(collection(db, 'eventos', eventId, 'fotos_lotes'));
  const deletePromises = [];
  existingSnap.forEach((docSnap) => {
    if (!docSnap.id.startsWith('lote_')) return;
    const order = parseInt(docSnap.id.replace('lote_', ''), 10);
    if (!isNaN(order) && order >= totalChunks) {
      deletePromises.push(deleteDoc(docSnap.ref));
    }
  });
  if (deletePromises.length > 0) {
    await Promise.all(deletePromises);
  }

  return totalChunks;
}

/**
 * Adiciona uma única foto ao último lote disponível da subcoleção fotos_lotes.
 */
export async function appendPhotoToChunkedEvent(db, eventId, newPhoto, currentPhotoCount = 0) {
  if (!db || !eventId || !newPhoto) return;
  const chunkIndex = Math.floor(Math.max(0, currentPhotoCount) / PHOTOS_PER_CHUNK);
  const chunkRef = doc(db, 'eventos', eventId, 'fotos_lotes', `lote_${chunkIndex}`);
  await setDoc(
    chunkRef,
    {
      order: chunkIndex,
      fotos: arrayUnion(newPhoto)
    },
    { merge: true }
  );
  await updateDoc(doc(db, 'eventos', eventId), {
    fotos_em_lotes: true,
    fotos_count: currentPhotoCount + 1,
    fotos_lotes_count: chunkIndex + 1
  });
}

/**
 * Migra com segurança uma galeria antiga (com fotos no doc principal) para a subcoleção fotos_lotes.
 * Só limpa o array `fotos` no doc principal DEPOIS que 100% dos lotes forem gravados com sucesso.
 */
export async function migrateEventToChunks(db, eventId, photosArray = []) {
  if (!db || !eventId) return { totalPhotos: 0, totalChunks: 0 };
  const normalized = (photosArray || []).map((p, idx) => normalizePhotoItem(p, idx));
  const totalChunks = await saveEventChunkedPhotos(db, eventId, normalized);

  await updateDoc(doc(db, 'eventos', eventId), {
    fotos: [],
    fotos_em_lotes: true,
    fotos_count: normalized.length,
    fotos_lotes_count: totalChunks
  });

  return { totalPhotos: normalized.length, totalChunks };
}

/**
 * Exclui todos os documentos de lotes de uma galeria (usado ao excluir a galeria inteira).
 */
export async function deleteEventChunkedPhotos(db, eventId) {
  if (!db || !eventId) return;
  const snap = await getDocs(collection(db, 'eventos', eventId, 'fotos_lotes'));
  const promises = [];
  snap.forEach((docSnap) => promises.push(deleteDoc(docSnap.ref)));
  if (promises.length > 0) {
    await Promise.all(promises);
  }
}
