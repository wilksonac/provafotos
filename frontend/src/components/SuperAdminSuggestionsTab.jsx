import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

const STATUS_OPTIONS = [
  { value: 'nova', label: 'Nova', badge: 'bg-sky-50 text-sky-700 border-sky-200' },
  { value: 'em_analise', label: 'Em análise', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  { value: 'planejada', label: 'Planejada', badge: 'bg-violet-50 text-violet-700 border-violet-200' },
  { value: 'implementada', label: 'Implementada', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { value: 'descartada', label: 'Não prevista', badge: 'bg-stone-100 text-stone-600 border-stone-200' }
];

const STATUS_MAP = Object.fromEntries(STATUS_OPTIONS.map((s) => [s.value, s]));

function formatDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '—';
  }
}

export default function SuperAdminSuggestionsTab({ suggestions = [], showToast, onOpenSuggestionModal }) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [draftStatus, setDraftStatus] = useState({});
  const [draftReply, setDraftReply] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [lightboxImage, setLightboxImage] = useState(null);

  const countsByStatus = useMemo(() => {
    const counts = { all: suggestions.length, nova: 0, em_analise: 0, planejada: 0, implementada: 0, descartada: 0 };
    suggestions.forEach((s) => {
      const st = s.status || 'nova';
      if (counts[st] !== undefined) counts[st] += 1;
    });
    return counts;
  }, [suggestions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suggestions.filter((item) => {
      if (statusFilter !== 'all' && (item.status || 'nova') !== statusFilter) return false;
      if (!q) return true;
      return (
        String(item.title || '').toLowerCase().includes(q) ||
        String(item.description || '').toLowerCase().includes(q) ||
        String(item.photographer_name || '').toLowerCase().includes(q) ||
        String(item.studio_name || '').toLowerCase().includes(q) ||
        String(item.photographer_email || '').toLowerCase().includes(q)
      );
    });
  }, [suggestions, statusFilter, search]);

  const handleSave = async (item) => {
    if (!db || savingId) return;
    const nextStatus = draftStatus[item.id] ?? (item.status || 'nova');
    const nextReply = (draftReply[item.id] ?? (item.admin_reply || '')).trim();
    setSavingId(item.id);
    try {
      await updateDoc(doc(db, 'feature_suggestions', item.id), {
        status: nextStatus,
        admin_reply: nextReply,
        updated_at: new Date().toISOString()
      });
      showToast?.('Sugestão atualizada com sucesso!');
    } catch (err) {
      console.error('[ADMIN] Erro ao atualizar sugestão:', err);
      showToast?.('Erro ao atualizar sugestão.', 'error');
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (item) => {
    if (!db || deletingId) return;
    const confirmed = window.confirm(`Excluir permanentemente a sugestão "${item.title}"?`);
    if (!confirmed) return;

    setDeletingId(item.id);
    try {
      await deleteDoc(doc(db, 'feature_suggestions', item.id));
      showToast?.('Sugestão excluída.');
    } catch (err) {
      console.error('[ADMIN] Erro ao excluir sugestão:', err);
      showToast?.('Erro ao excluir sugestão.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filtros e busca */}
      <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-stone-900">💡 Sugestões de Melhoria</h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Gerencie ideias, prints e links enviados para evolução do sistema.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por ideia, estúdio ou e-mail..."
              className="flex-1 sm:w-64 px-3.5 py-2 rounded-xl border border-stone-300 text-xs text-stone-800 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-900/15"
            />
            {onOpenSuggestionModal && (
              <button
                type="button"
                onClick={onOpenSuggestionModal}
                className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-bold transition-colors whitespace-nowrap"
              >
                + Nova Sugestão
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
              statusFilter === 'all'
                ? 'bg-stone-900 text-white border-stone-900'
                : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
            }`}
          >
            Todas ({countsByStatus.all})
          </button>
          {STATUS_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setStatusFilter(opt.value)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                statusFilter === opt.value
                  ? 'bg-stone-900 text-white border-stone-900'
                  : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
              }`}
            >
              {opt.label} ({countsByStatus[opt.value] || 0})
            </button>
          ))}
        </div>
      </div>

      {/* Lista de sugestões */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center">
          <p className="text-2xl mb-2">💡</p>
          <p className="text-sm font-semibold text-stone-800">Nenhuma sugestão encontrada</p>
          <p className="text-xs text-stone-500 mt-1">
            Quando uma sugestão for enviada pelo painel, ela aparecerá aqui em tempo real.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const currentStatus = draftStatus[item.id] ?? (item.status || 'nova');
            const currentReply = draftReply[item.id] ?? (item.admin_reply || '');
            const statusInfo = STATUS_MAP[item.status || 'nova'] || STATUS_MAP.nova;
            const hasChanges =
              currentStatus !== (item.status || 'nova') ||
              currentReply.trim() !== String(item.admin_reply || '').trim();

            return (
              <div
                key={item.id}
                className="bg-white border border-stone-200 rounded-2xl p-5 shadow-2xs space-y-4"
              >
                {/* Topo do card */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusInfo.badge}`}>
                        {statusInfo.label}
                      </span>
                      <span className="text-[11px] text-stone-400">
                        {formatDateTime(item.created_at)}
                      </span>
                      {item.photographer_plan && (
                        <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 text-[10px] font-semibold">
                          Plano {item.photographer_plan}
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-stone-900 mt-2 leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs text-stone-500 mt-0.5">
                      Por <span className="font-semibold text-stone-700">{item.photographer_name || 'Fotógrafo'}</span>
                      {item.studio_name ? ` · ${item.studio_name}` : ''}
                      {item.photographer_email ? ` (${item.photographer_email})` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={deletingId === item.id}
                    onClick={() => handleDelete(item)}
                    className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50/70 hover:bg-red-100 text-red-700 text-[11px] font-semibold disabled:opacity-50 transition-colors"
                  >
                    {deletingId === item.id ? 'Excluindo...' : 'Excluir'}
                  </button>
                </div>

                {/* Descrição */}
                <div className="rounded-xl bg-stone-50 border border-stone-200/80 p-3.5 text-sm text-stone-700 whitespace-pre-wrap leading-relaxed">
                  {item.description}
                </div>

                {/* Links */}
                {Array.isArray(item.links) && item.links.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                      Links de referência
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {item.links.map((url, idx) => (
                        <a
                          key={`${item.id}-link-${idx}`}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 text-xs font-medium max-w-full truncate transition-colors"
                        >
                          <span>🔗</span>
                          <span className="truncate max-w-[340px]">{url}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Prints anexados */}
                {Array.isArray(item.images) && item.images.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                      Prints anexados ({item.images.length})
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                      {item.images.map((img, idx) => (
                        <button
                          key={`${item.id}-img-${idx}`}
                          type="button"
                          onClick={() => setLightboxImage(img)}
                          className="group relative rounded-xl overflow-hidden border border-stone-200 bg-stone-100 aspect-[4/3] focus:outline-none focus:ring-2 focus:ring-stone-900"
                          title="Clique para ampliar"
                        >
                          <img
                            src={img.url}
                            alt={img.name || `Print ${idx + 1}`}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Controles do Admin */}
                <div className="pt-3 border-t border-stone-100 grid grid-cols-1 md:grid-cols-[200px_1fr_auto] gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                      Status da implementação
                    </label>
                    <select
                      value={currentStatus}
                      onChange={(e) =>
                        setDraftStatus((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white text-xs font-semibold text-stone-800 focus:outline-none focus:ring-2 focus:ring-stone-900/15"
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                      Resposta / anotação (aparece em "Minhas sugestões")
                    </label>
                    <input
                      type="text"
                      value={currentReply}
                      onChange={(e) =>
                        setDraftReply((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="Ex.: Adoramos a ideia! Já entrou no roadmap da próxima versão."
                      className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white text-xs text-stone-800 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-900/15"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={savingId === item.id || !hasChanges}
                    onClick={() => handleSave(item)}
                    className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white text-xs font-bold transition-colors whitespace-nowrap"
                  >
                    {savingId === item.id ? 'Salvando...' : 'Salvar'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox para ampliar print */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[140] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative max-w-5xl max-h-[90vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxImage.url}
              alt={lightboxImage.name || 'Print'}
              className="max-w-full max-h-[80vh] rounded-xl shadow-2xl border border-white/10 object-contain"
            />
            <div className="flex items-center gap-3">
              <a
                href={lightboxImage.url}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-1.5 rounded-lg bg-white/95 hover:bg-white text-stone-900 text-xs font-semibold"
              >
                Abrir em nova aba
              </a>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="px-3.5 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-white text-xs font-semibold"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
