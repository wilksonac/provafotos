import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { ref, getDownloadURL } from 'firebase/storage';
import { storage } from '../lib/firebase';

function formatGb(gb) {
  if (gb === null || gb === undefined || isNaN(Number(gb))) return '—';
  const n = Number(gb);
  if (n >= 1000) return `${(n / 1024).toFixed(2).replace('.', ',')} TB`;
  return `${n.toFixed(1).replace('.', ',')} GB`;
}

function formatDateBr(iso) {
  if (!iso) return 'Nunca';
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

async function fetchJsonMaybeGzip(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (isGzip) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Navegador sem suporte a DecompressionStream (gzip).');
    }
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    const text = await new Response(stream).text();
    return JSON.parse(text);
  }
  const text = new TextDecoder('utf-8').decode(bytes);
  return JSON.parse(text);
}

export default function HdArchiveSearch({ onNotify }) {
  const [manifest, setManifest] = useState(null);
  const [loadingManifest, setLoadingManifest] = useState(true);
  const [manifestError, setManifestError] = useState('');

  const [query, setQuery] = useState('');
  const [selectedHd, setSelectedHd] = useState('all');
  const [selectedYear, setSelectedYear] = useState('all');
  const [searchMode, setSearchMode] = useState('folders'); // 'folders' | 'files'

  // Cache em memória dos índices de arquivos individuais baixados sob demanda
  const [loadedFileIndexes, setLoadedFileIndexes] = useState({});
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [filesError, setFilesError] = useState('');

  const loadManifest = useCallback(async () => {
    if (!storage) {
      setManifestError('Firebase Storage não inicializado.');
      setLoadingManifest(false);
      return;
    }
    setLoadingManifest(true);
    setManifestError('');
    try {
      const url = await getDownloadURL(ref(storage, 'hd_indices/manifest.json'));
      const data = await fetchJsonMaybeGzip(url);
      setManifest(data);
    } catch (err) {
      const code = err?.code || '';
      if (code === 'storage/object-not-found') {
        setManifest(null);
        setManifestError('Nenhum índice sincronizado ainda. Execute o WilksonSync no seu PC para enviar o primeiro índice dos HDs.');
      } else {
        setManifestError(err?.message || 'Erro ao carregar o índice dos HDs.');
      }
    } finally {
      setLoadingManifest(false);
    }
  }, []);

  useEffect(() => {
    loadManifest();
  }, [loadManifest]);

  const drives = useMemo(() => {
    const list = Array.isArray(manifest?.drives) ? manifest.drives : [];
    return [...list].sort((a, b) => String(a.order || a.id).localeCompare(String(b.order || b.id)));
  }, [manifest]);

  const allFolders = useMemo(() => {
    const out = [];
    drives.forEach((d) => {
      const folders = Array.isArray(d.folders) ? d.folders : [];
      folders.forEach((f) => {
        out.push({
          ...f,
          hdId: d.id,
          hdName: d.name,
          hdLabel: d.label
        });
      });
    });
    return out;
  }, [drives]);

  const availableYears = useMemo(() => {
    const set = new Set();
    allFolders.forEach((f) => {
      if (f.year) set.add(String(f.year));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [allFolders]);

  const filteredFolders = useMemo(() => {
    const tokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return allFolders
      .filter((f) => {
        if (selectedHd !== 'all' && f.hdId !== selectedHd) return false;
        if (selectedYear !== 'all' && String(f.year || '') !== selectedYear) return false;
        if (tokens.length > 0) {
          const hay = `${f.name || ''} ${f.path || ''} ${f.hdName || ''} ${f.hdLabel || ''} ${f.year || ''}`.toLowerCase();
          return tokens.every((t) => hay.includes(t));
        }
        return true;
      })
      .sort((a, b) => String(b.year || '').localeCompare(String(a.year || '')) || String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
  }, [allFolders, selectedHd, selectedYear, query]);

  // Carrega índices de arquivos individuais sob demanda para os HDs relevantes
  const loadFilesForScope = useCallback(async () => {
    if (!storage || drives.length === 0) return;
    const targetDrives = selectedHd === 'all' ? drives : drives.filter((d) => d.id === selectedHd);
    const missing = targetDrives.filter((d) => d.filesIndexPath && !loadedFileIndexes[d.id]);
    if (missing.length === 0) return;

    setLoadingFiles(true);
    setFilesError('');
    try {
      const entries = await Promise.all(
        missing.map(async (d) => {
          try {
            const url = await getDownloadURL(ref(storage, d.filesIndexPath));
            const data = await fetchJsonMaybeGzip(url);
            return [d.id, Array.isArray(data?.files) ? data.files : []];
          } catch (err) {
            console.warn(`[HD_INDEX] Falha ao baixar arquivos de ${d.id}:`, err);
            return [d.id, []];
          }
        })
      );
      setLoadedFileIndexes((prev) => {
        const next = { ...prev };
        entries.forEach(([id, files]) => {
          next[id] = files;
        });
        return next;
      });
    } catch (err) {
      setFilesError(err?.message || 'Erro ao carregar lista de arquivos.');
    } finally {
      setLoadingFiles(false);
    }
  }, [drives, selectedHd, loadedFileIndexes]);

  useEffect(() => {
    if (searchMode === 'files' && query.trim().length >= 2) {
      loadFilesForScope();
    }
  }, [searchMode, query, loadFilesForScope]);

  const filteredFiles = useMemo(() => {
    if (searchMode !== 'files') return [];
    const tokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length === 0) return [];

    const results = [];
    const targetDrives = selectedHd === 'all' ? drives : drives.filter((d) => d.id === selectedHd);
    for (const d of targetDrives) {
      const files = loadedFileIndexes[d.id] || [];
      for (let i = 0; i < files.length; i++) {
        const item = files[i];
        // Formato compacto: [relPath, sizeMb] ou string
        const relPath = Array.isArray(item) ? item[0] : String(item || '');
        const sizeMb = Array.isArray(item) ? item[1] : null;
        if (selectedYear !== 'all' && !relPath.includes(selectedYear)) continue;
        const lower = relPath.toLowerCase();
        if (tokens.every((t) => lower.includes(t))) {
          results.push({
            hdId: d.id,
            hdName: d.name,
            hdLabel: d.label,
            path: relPath,
            sizeMb
          });
          if (results.length >= 250) return results;
        }
      }
    }
    return results;
  }, [searchMode, query, selectedHd, selectedYear, drives, loadedFileIndexes]);

  const copyPath = (text) => {
    navigator.clipboard.writeText(text);
    if (onNotify) onNotify(`Caminho copiado: ${text}`, 'success');
  };

  return (
    <div className="animate-scale-in space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-200/80 pb-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">
            Acervo Fotográfico • Índice na Nuvem
          </span>
          <h3 className="font-serif-editorial text-xl text-stone-900 mt-0.5">
            🗄️ HDs & Busca de Arquivos
          </h3>
          <p className="text-xs text-stone-500 mt-0.5">
            Encontre em segundos em qual HD externo ou disco interno está qualquer evento ou foto, direto do celular ou PC.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setLoadedFileIndexes({});
            loadManifest();
          }}
          disabled={loadingManifest}
          className="self-start sm:self-auto px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-[10px] font-bold uppercase tracking-wider transition-all disabled:opacity-50"
        >
          {loadingManifest ? 'Atualizando...' : '🔄 Recarregar Índice'}
        </button>
      </div>

      {/* Cards dos HDs */}
      {drives.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {drives.map((d) => {
            const isSelected = selectedHd === d.id;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelectedHd(isSelected ? 'all' : d.id)}
                className={`text-left p-3 rounded-xl border transition-all ${
                  isSelected
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-white hover:bg-stone-50 text-stone-800 border-stone-200/90'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-extrabold tracking-wide truncate">{d.name}</span>
                  <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full ${isSelected ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-600'}`}>
                    {d.years || '—'}
                  </span>
                </div>
                <div className={`text-[9.5px] truncate mt-0.5 ${isSelected ? 'text-stone-300' : 'text-stone-400'}`}>
                  {d.label || d.id}
                </div>
                <div className="mt-2 pt-1.5 border-t border-current/10 flex items-center justify-between text-[9.5px]">
                  <span className={isSelected ? 'text-emerald-300 font-bold' : 'text-emerald-700 font-bold'}>
                    {d.freeGb !== null && d.freeGb !== undefined ? `${formatGb(d.freeGb)} livre` : `${(d.totalFolders || 0)} pastas`}
                  </span>
                  <span className={isSelected ? 'text-stone-300' : 'text-stone-400'}>
                    {(d.totalFiles || 0).toLocaleString('pt-BR')} arqs
                  </span>
                </div>
                <div className={`text-[8.5px] mt-1 ${isSelected ? 'text-stone-400' : 'text-stone-400'}`}>
                  Sync: {formatDateBr(d.updatedAt)}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Barra de Busca e Filtros */}
      <div className="bg-white border border-stone-200/80 rounded-xl p-3 sm:p-4 shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 sm:gap-3 items-end">
          <div className="sm:col-span-6 min-w-0">
            <label className="block text-[9.5px] font-bold uppercase tracking-widest text-stone-400 mb-1">
              Pesquisar {searchMode === 'folders' ? 'Evento / Cliente / Pasta' : 'Nome do Arquivo (ex.: WAC_0201, 261211)'}
            </label>
            <div className="relative">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchMode === 'folders' ? 'Ex.: Patricia, Formatura COC, 260919...' : 'Digite ao menos 2 caracteres (ex.: WAC_0201)...'}
                className="w-full h-10 sm:h-9 pl-9 pr-8 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:border-stone-900 focus:bg-white transition-colors"
              />
              <svg className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 text-xs font-bold p-1"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:contents gap-2">
            <div className="sm:col-span-3 min-w-0">
              <label className="block text-[9.5px] font-bold uppercase tracking-widest text-stone-400 mb-1">
                Disco / HD
              </label>
              <select
                value={selectedHd}
                onChange={(e) => setSelectedHd(e.target.value)}
                className="w-full h-10 sm:h-9 px-2.5 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:border-stone-900 focus:bg-white text-stone-700"
              >
                <option value="all">Todos os HDs ({drives.length})</option>
                {drives.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.years || d.label})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3 min-w-0">
              <label className="block text-[9.5px] font-bold uppercase tracking-widest text-stone-400 mb-1">
                Ano
              </label>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="w-full h-10 sm:h-9 px-2.5 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:border-stone-900 focus:bg-white text-stone-700"
              >
                <option value="all">Todos os Anos</option>
                {availableYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Alternador Pastas vs Arquivos Individuais */}
        <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSearchMode('folders')}
              className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border transition-all ${
                searchMode === 'folders'
                  ? 'bg-stone-900 text-white border-stone-900'
                  : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
              }`}
            >
              📁 Pastas & Eventos ({filteredFolders.length})
            </button>
            <button
              type="button"
              onClick={() => setSearchMode('files')}
              className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border transition-all ${
                searchMode === 'files'
                  ? 'bg-stone-900 text-white border-stone-900'
                  : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
              }`}
            >
              🔎 Arquivos Individuais
            </button>
          </div>

          {(query || selectedHd !== 'all' || selectedYear !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSelectedHd('all');
                setSelectedYear('all');
              }}
              className="text-[10px] font-bold uppercase tracking-wider text-stone-500 hover:text-stone-900"
            >
              ✕ Limpar filtros
            </button>
          )}
        </div>
      </div>

      {/* Conteúdo / Resultados */}
      {loadingManifest ? (
        <div className="bg-white border border-stone-200/80 rounded-xl p-12 flex flex-col items-center justify-center gap-2 text-stone-500">
          <div className="w-6 h-6 border-2 border-stone-300 border-t-stone-800 rounded-full animate-spin" />
          <span className="text-[10px] uppercase tracking-widest font-semibold">Carregando índice dos HDs...</span>
        </div>
      ) : manifestError ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center space-y-2">
          <div className="text-2xl">🗄️</div>
          <p className="text-xs font-semibold text-amber-950">{manifestError}</p>
        </div>
      ) : searchMode === 'folders' ? (
        filteredFolders.length === 0 ? (
          <div className="bg-white border border-stone-200/80 rounded-xl p-10 text-center text-stone-400 text-xs">
            Nenhuma pasta encontrada com esses filtros. Tente mudar o termo ou alternar para <strong>Arquivos Individuais</strong>.
          </div>
        ) : (
          <div className="bg-white border border-stone-200/80 rounded-xl divide-y divide-stone-100 overflow-hidden shadow-xs">
            {filteredFolders.slice(0, 200).map((f, idx) => (
              <div key={`${f.hdId}_${f.path}_${idx}`} className="p-3 sm:p-3.5 hover:bg-stone-50/70 transition-colors flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-stone-900 text-white text-[9px] font-extrabold uppercase tracking-wider">
                      {f.hdName}
                    </span>
                    {f.year && (
                      <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 text-[9px] font-bold">
                        {f.year}
                      </span>
                    )}
                    <span className="text-xs font-bold text-stone-900 truncate">
                      {f.name}
                    </span>
                  </div>
                  <p className="text-[10.5px] text-stone-400 font-mono truncate mt-0.5" title={f.path}>
                    {f.path}
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                  <div className="text-right hidden sm:block">
                    <div className="text-[11px] font-bold text-stone-800">{(f.files || 0).toLocaleString('pt-BR')} arqs</div>
                    <div className="text-[10px] text-stone-400">{formatGb(f.gb)}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyPath(f.path)}
                    className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-stone-600 text-[9.5px] font-bold uppercase tracking-wider"
                    title="Copiar caminho da pasta"
                  >
                    📋
                  </button>
                </div>
              </div>
            ))}
            {filteredFolders.length > 200 && (
              <div className="p-3 text-center text-[10px] text-stone-400 bg-stone-50">
                Mostrando os primeiros 200 resultados de {filteredFolders.length}. Refine a busca para ver itens específicos.
              </div>
            )}
          </div>
        )
      ) : (
        <div className="space-y-2">
          {query.trim().length < 2 ? (
            <div className="bg-white border border-stone-200/80 rounded-xl p-10 text-center text-stone-500 text-xs">
              Digite pelo menos <strong>2 caracteres</strong> (ex.: <code className="bg-stone-100 px-1.5 py-0.5 rounded">WAC_0201</code> ou <code className="bg-stone-100 px-1.5 py-0.5 rounded">261211</code>) para pesquisar nos arquivos individuais de todos os HDs.
            </div>
          ) : loadingFiles ? (
            <div className="bg-white border border-stone-200/80 rounded-xl p-10 flex flex-col items-center justify-center gap-2 text-stone-500">
              <div className="w-6 h-6 border-2 border-stone-300 border-t-stone-800 rounded-full animate-spin" />
              <span className="text-[10px] uppercase tracking-widest font-semibold">Baixando índice compactado de arquivos...</span>
            </div>
          ) : filesError ? (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-700">{filesError}</div>
          ) : filteredFiles.length === 0 ? (
            <div className="bg-white border border-stone-200/80 rounded-xl p-10 text-center text-stone-400 text-xs">
              Nenhum arquivo encontrado para <strong>"{query}"</strong>.
            </div>
          ) : (
            <div className="bg-white border border-stone-200/80 rounded-xl divide-y divide-stone-100 overflow-hidden shadow-xs">
              {filteredFiles.map((item, idx) => (
                <div key={`${item.hdId}_${idx}`} className="p-3 hover:bg-stone-50/70 transition-colors flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-stone-900 text-white text-[9px] font-extrabold uppercase tracking-wider flex-shrink-0">
                        {item.hdName}
                      </span>
                      <span className="text-[11px] font-mono text-stone-800 truncate" title={item.path}>
                        {item.path}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {item.sizeMb !== null && item.sizeMb !== undefined && (
                      <span className="text-[10px] text-stone-400 tabular-nums hidden sm:inline">
                        {Number(item.sizeMb).toFixed(1)} MB
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => copyPath(item.path)}
                      className="px-2 py-1 rounded border border-stone-200 bg-white hover:bg-stone-100 text-stone-600 text-[9.5px] font-bold"
                      title="Copiar caminho completo"
                    >
                      📋
                    </button>
                  </div>
                </div>
              ))}
              {filteredFiles.length >= 250 && (
                <div className="p-2.5 text-center text-[10px] text-stone-400 bg-stone-50">
                  Mostrando os primeiros 250 arquivos. Refine a busca para filtrar melhor.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
