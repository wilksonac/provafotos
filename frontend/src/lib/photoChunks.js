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
  const { photos } = await loadEventChunkedPhotosWithVisiveis(db, eventId);
  return photos;
}

/**
 * Carrega em uma única leitura da subcoleção fotos_lotes:
 *  - lote_*     -> array completo de fotos da galeria
 *  - visiveis_* -> mapa { [clientId]: string[] } de fotos visíveis por aluno (evita limite de 1 MB no doc principal!)
 */
export async function loadEventChunkedPhotosWithVisiveis(db, eventId) {
  if (!db || !eventId) return { photos: [], visiveisByClient: {} };
  const snap = await getDocs(collection(db, 'eventos', eventId, 'fotos_lotes'));
  const chunks = [];
  const visiveisByClient = {};
  snap.forEach((docSnap) => {
    const id = docSnap.id;
    const data = docSnap.data() || {};
    if (id.startsWith('lote_')) {
      chunks.push({
        id,
        order: typeof data.order === 'number' ? data.order : parseInt(id.replace('lote_', ''), 10) || 0,
        fotos: Array.isArray(data.fotos) ? data.fotos : []
      });
    } else if (id.startsWith('visiveis_')) {
      const cid = data.clientId || id.slice('visiveis_'.length);
      if (cid && Array.isArray(data.fotos_visiveis)) {
        visiveisByClient[cid] = data.fotos_visiveis;
      }
    }
  });
  chunks.sort((a, b) => a.order - b.order);

  const allPhotos = [];
  chunks.forEach((chunk) => {
    chunk.fotos.forEach((p) => {
      allPhotos.push(normalizePhotoItem(p, allPhotos.length));
    });
  });
  return { photos: allPhotos, visiveisByClient };
}

export function mergeVisiveisIntoSelecoes(selecoesClientes = {}, visiveisByClient = {}) {
  if (!visiveisByClient || Object.keys(visiveisByClient).length === 0) {
    return selecoesClientes || {};
  }
  const next = { ...(selecoesClientes || {}) };
  Object.entries(visiveisByClient).forEach(([cid, chunkIds]) => {
    if (!Array.isArray(chunkIds)) return;
    const prev = next[cid] || {};
    // A subcoleção visiveis_{cid} é a fonte oficial da verdade (permite remover e mover fotos sem ressuscitar antigas!)
    next[cid] = { ...prev, fotos_visiveis: Array.from(new Set(chunkIds.filter(Boolean))) };
  });
  return next;
}

export async function saveClientVisiveisChunk(db, eventId, clientId, photoIds = []) {
  if (!db || !eventId || !clientId) return;
  const uniqueIds = Array.from(new Set((photoIds || []).filter(Boolean)));
  await setDoc(
    doc(db, 'eventos', eventId, 'fotos_lotes', `visiveis_${clientId}`),
    {
      clientId,
      fotos_visiveis: uniqueIds,
      updatedAt: new Date().toISOString()
    },
    { merge: true }
  );
}

export async function appendClientVisiveisChunk(db, eventId, clientId, photoIds = []) {
  if (!db || !eventId || !clientId) return;
  const uniqueIds = Array.from(new Set((photoIds || []).filter(Boolean)));
  if (uniqueIds.length === 0) return;
  await setDoc(
    doc(db, 'eventos', eventId, 'fotos_lotes', `visiveis_${clientId}`),
    {
      clientId,
      fotos_visiveis: arrayUnion(...uniqueIds),
      updatedAt: new Date().toISOString()
    },
    { merge: true }
  );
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
