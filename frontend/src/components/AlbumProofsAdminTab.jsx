import React, { useEffect, useMemo, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, orderBy, query } from 'firebase/firestore';
import { deleteObject, listAll, ref } from 'firebase/storage';
import { db, storage } from '../lib/firebase';

function formatDateBr(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export default function AlbumProofsAdminTab({ onNotify }) {
  const [albums, setAlbums] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all | pending | approved | changes_requested
  const [expandedId, setExpandedId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }
    const q = query(collection(db, 'provas_albuns'), orderBy('updatedAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setAlbums(list);
        setLoading(false);
      },
      (err) => {
        console.error('[ALBUNS ADMIN] Erro ao carregar provas:', err);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const stats = useMemo(() => {
    let approved = 0;
    let changes = 0;
    let pending = 0;
    albums.forEach((a) => {
      if (a.approvalStatus === 'approved') approved++;
      else if (a.approvalStatus === 'changes_requested') changes++;
      else pending++;
    });
    return { total: albums.length, approved, changes, pending };
  }, [albums]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return albums.filter((a) => {
      if (statusFilter !== 'all' && (a.approvalStatus || 'pending') !== statusFilter) return false;
      if (!q) return true;
      return (
        String(a.projectName || '').toLowerCase().includes(q) ||
        String(a.clientName || '').toLowerCase().includes(q) ||
        String(a.slug || '').toLowerCase().includes(q)
      );
    });
  }, [albums, search, statusFilter]);

  const getPublicUrl = (slug) => {
    const origin =
      typeof window !== 'undefined' && window.location.origin.includes('localhost')
        ? window.location.origin
        : 'https://wilksonfotografias.com.br';
    return `${origin}/?album=${encodeURIComponent(slug)}`;
  };

  const handleCopyLink = (album) => {
    const url = getPublicUrl(album.slug || album.id);
    navigator.clipboard?.writeText(url).then(() => {
      onNotify?.('Link da Prova 3D copiado!', 'success');
    });
  };

  const handleSendWhatsApp = (album) => {
    const url = getPublicUrl(album.slug || album.id);
    const text = [
      `Olá${album.clientName ? `, ${album.clientName}` : ''}! ✨`,
      '',
      `A prova 3D do álbum *${album.projectName}* já está pronta para você visualizar e aprovar!`,
      'Você pode abrir o álbum fechado sobre a mesa, folhear cada lâmina e deixar suas observações diretamente pelo link abaixo:',
      '',
      url,
    ].join('\n');
    const cleanPhone = String(album.clientPhone || '').replace(/\D/g, '');
    const waBase = cleanPhone ? `https://wa.me/55${cleanPhone.replace(/^55/, '')}` : 'https://wa.me/';
    window.open(`${waBase}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const handleDelete = async (album) => {
    const ok = window.confirm(
      `Deseja excluir permanentemente a Prova 3D "${album.projectName}"? O link deixará de funcionar para o cliente.`
    );
    if (!ok) return;

    setDeletingId(album.id);
    try {
      if (storage) {
        try {
          const folderRef = ref(storage, `provas_albuns/${album.slug || album.id}`);
          const listed = await listAll(folderRef);
          await Promise.all(listed.items.map((itemRef) => deleteObject(itemRef).catch(() => {})));
        } catch (err) {
          console.warn('[ALBUNS ADMIN] Aviso ao limpar storage:', err);
        }
      }
      await deleteDoc(doc(db, 'provas_albuns', album.id));
      onNotify?.(`Prova "${album.projectName}" excluída.`, 'success');
    } catch (err) {
      console.error('[ALBUNS ADMIN] Erro ao excluir prova:', err);
      onNotify?.('Erro ao excluir prova do álbum.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const renderStatusBadge = (status) => {
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-200">
          ✓ 100% Aprovado
        </span>
      );
    }
    if (status === 'changes_requested') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-100 text-rose-800 border border-rose-200">
          ✎ Ajustes Solicitados
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
        ⏳ Aguardando Cliente
      </span>
    );
  };

  return (
    <div className="animate-scale-in space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-stone-200 pb-4">
        <div>
          <h2 className="text-lg font-serif font-bold text-stone-900">
            Provas 3D de Álbuns (Diagramador)
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">
            Acompanhe aprovações, ajustes por lâmina e observações dos clientes publicadas pelo Diagramador local.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar álbum ou cliente..."
            className="px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg focus:outline-none focus:border-stone-800 w-56"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg focus:outline-none focus:border-stone-800"
          >
            <option value="all">Todos ({stats.total})</option>
            <option value="approved">Aprovados ({stats.approved})</option>
            <option value="changes_requested">Com Ajustes ({stats.changes})</option>
            <option value="pending">Aguardando ({stats.pending})</option>
          </select>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Total Publicados</div>
          <div className="text-2xl font-bold text-stone-900 mt-1">{stats.total}</div>
        </div>
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">100% Aprovados</div>
          <div className="text-2xl font-bold text-emerald-900 mt-1">{stats.approved}</div>
        </div>
        <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Ajustes Solicitados</div>
          <div className="text-2xl font-bold text-rose-900 mt-1">{stats.changes}</div>
        </div>
        <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Aguardando</div>
          <div className="text-2xl font-bold text-amber-900 mt-1">{stats.pending}</div>
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-xs text-stone-500">Carregando provas de álbuns...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-dashed border-stone-300 rounded-2xl p-10 text-center space-y-2">
          <div className="text-3xl">📖</div>
          <p className="text-sm font-semibold text-stone-800">Nenhuma prova 3D publicada ainda</p>
          <p className="text-xs text-stone-500 max-w-md mx-auto">
            Abra o seu Diagramador local e clique em <strong>Publicar no Site</strong> para enviar um álbum 3D diretamente para cá.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((album) => {
            const isExpanded = expandedId === album.id;
            const spreads = album.spreads || [];
            const review = album.review || {};
            const hasCover = Boolean(album.coverVisual?.frontUrl);
            const itemsWithFeedback = [];
            if (hasCover && (review.cover?.status || review.cover?.comment?.trim())) {
              itemsWithFeedback.push({
                label: 'CAPA',
                status: review.cover?.status || '',
                comment: review.cover?.comment || '',
              });
            }
            spreads.forEach((sp, i) => {
              const r = review[`spread_${i}`];
              if (r?.status || r?.comment?.trim()) {
                itemsWithFeedback.push({
                  label: sp.label || `Lâmina ${String(i + 1).padStart(2, '0')}`,
                  status: r?.status || '',
                  comment: r?.comment || '',
                });
              }
            });
            if (review.back_cover?.status || review.back_cover?.comment?.trim()) {
              itemsWithFeedback.push({
                label: 'CONTRACAPA',
                status: review.back_cover?.status || '',
                comment: review.back_cover?.comment || '',
              });
            }

            return (
              <div
                key={album.id}
                className="bg-white border border-stone-200 rounded-xl shadow-xs overflow-hidden"
              >
                <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    {album.coverVisual?.frontUrl ? (
                      <img
                        src={album.coverVisual.frontUrl}
                        alt={album.projectName}
                        className="w-14 h-14 object-cover rounded-lg border border-stone-200 shrink-0 shadow-xs"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-lg bg-stone-900 text-amber-200 flex items-center justify-center text-xs font-serif font-bold shrink-0">
                        3D
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-stone-900 truncate">
                          {album.projectName}
                        </h3>
                        {renderStatusBadge(album.approvalStatus)}
                      </div>
                      <div className="text-[11px] text-stone-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span>{spreads.length} lâminas ({album.spreadWidthCm}×{album.spreadHeightCm} cm)</span>
                        <span>
                          Aprovadas: <strong>{album.approvedCount || 0}</strong>/{album.totalItems || spreads.length}
                          {(album.changesCount || 0) > 0 && (
                            <span className="text-rose-600 font-semibold"> • {album.changesCount} ajuste(s)</span>
                          )}
                        </span>
                        <span>Publicado: {formatDateBr(album.updatedAt)}</span>
                        {album.lastClientInteractionAt && (
                          <span className="text-sky-700 font-medium">
                            Última interação: {formatDateBr(album.lastClientInteractionAt)}
                          </span>
                        )}
                      </div>
                      {album.generalNote && album.generalNote.trim() && (
                        <div className="mt-1.5 text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-2.5 py-1 inline-block">
                          <strong>Obs. geral:</strong> {album.generalNote}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <a
                      href={`/?album=${encodeURIComponent(album.slug || album.id)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-stone-900 text-white hover:bg-stone-800 transition"
                    >
                      📖 Abrir 3D
                    </a>
                    <button
                      onClick={() => handleCopyLink(album)}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-200 transition"
                    >
                      🔗 Copiar Link
                    </button>
                    <button
                      onClick={() => handleSendWhatsApp(album)}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition"
                    >
                      💬 WhatsApp
                    </button>
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : album.id)}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 transition"
                    >
                      {isExpanded ? 'Ocultar Detalhes' : `Detalhes (${itemsWithFeedback.length})`}
                    </button>
                    <button
                      onClick={() => handleDelete(album)}
                      disabled={deletingId === album.id}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition disabled:opacity-50"
                    >
                      {deletingId === album.id ? '...' : '🗑'}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-stone-200 bg-stone-50/70 p-4 space-y-3">
                    {album.generalNote?.trim() && (
                      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-950">
                        <div className="font-bold text-[10px] uppercase tracking-wider text-amber-700 mb-1">
                          Observação Geral do Cliente
                        </div>
                        {album.generalNote}
                      </div>
                    )}

                    {itemsWithFeedback.length === 0 ? (
                      <p className="text-xs text-stone-500">
                        O cliente ainda não marcou aprovações ou observações individuais nas lâminas.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {itemsWithFeedback.map((item, idx) => (
                          <div
                            key={idx}
                            className={`rounded-lg border p-2.5 text-xs ${
                              item.status === 'changes'
                                ? 'bg-rose-50 border-rose-200 text-rose-950'
                                : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                            }`}
                          >
                            <div className="flex items-center justify-between font-bold mb-1">
                              <span>{item.label}</span>
                              <span className="text-[10px] uppercase">
                                {item.status === 'changes' ? '✎ Ajuste' : '✓ Aprovada'}
                              </span>
                            </div>
                            {item.comment && <p className="text-[11px] leading-relaxed">{item.comment}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
