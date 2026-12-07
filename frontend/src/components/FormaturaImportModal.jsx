import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  subscribeFormaturaAuth,
  signInFormatura,
  signOutFormatura,
  fetchFormaturaData,
  syncGalleryLinkToFormatura
} from '../lib/formaturaBridge';

function normalizeDigits(val) {
  const digits = String(val || '').replace(/\D/g, '');
  if ((digits.length === 13 || digits.length === 12) && digits.startsWith('55')) {
    return digits.slice(2);
  }
  return digits;
}

// Chave flexível de telefone BR: DDD + últimos 8 dígitos (ignora diferença com/sem 9º dígito)
function phoneMatchKeys(val) {
  const d = normalizeDigits(val);
  const keys = [];
  if (d.length >= 10) {
    keys.push(d);
    if (d.length === 11 && d[2] === '9') {
      keys.push(d.slice(0, 2) + d.slice(3));
    } else if (d.length === 10) {
      keys.push(d.slice(0, 2) + '9' + d.slice(2));
    }
  }
  return keys;
}

function normalizeText(val) {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function formatDisplayName(aluno, mode) {
  const nomeAluno = String(aluno?.nome || '').trim();
  const nomePai = String(aluno?.pai || '').trim();
  if (mode === 'somente_pai') {
    return nomePai || nomeAluno || 'Responsável sem nome';
  }
  if (mode === 'somente_aluno') {
    return nomeAluno || nomePai || 'Aluno sem nome';
  }
  if (mode === 'pai_com_aluno') {
    if (nomePai && nomeAluno) return `${nomePai} — ${nomeAluno}`;
    return nomePai || nomeAluno || 'Responsável sem nome';
  }
  // padrão: aluno_com_pai
  if (nomeAluno && nomePai) return `${nomeAluno} (Resp: ${nomePai})`;
  return nomeAluno || nomePai || 'Aluno sem nome';
}

function translateAuthError(err) {
  const code = err?.code || '';
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'E-mail ou senha incorretos no Formatura Pro.';
  }
  if (code === 'auth/invalid-email') return 'E-mail inválido.';
  if (code === 'auth/too-many-requests') {
    return 'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.';
  }
  return err?.message || 'Não foi possível conectar ao Formatura Pro.';
}

export default function FormaturaImportModal({
  evento = null,
  allEventos = [],
  clientes = [],
  onClose,
  onBatchImportFormaturaClients,
  showToast
}) {
  const [formaturaUser, setFormaturaUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  // Login Formatura Pro
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState('');

  // Dados carregados do Formatura Pro
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [turmas, setTurmas] = useState([]);
  const [alunos, setAlunos] = useState([]);

  // Filtros & Opções
  const [selectedTurmaId, setSelectedTurmaId] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyWithContract, setOnlyWithContract] = useState(false);
  const [nameMode, setNameMode] = useState('pai_com_aluno'); // 'pai_com_aluno' | 'aluno_com_pai' | 'somente_pai' | 'somente_aluno'
  const [updateExistingName, setUpdateExistingName] = useState(true);
  const [defaultLimit, setDefaultLimit] = useState('');
  const [targetEventId, setTargetEventId] = useState(evento?.id || '');
  const [syncBackGalleryLink, setSyncBackGalleryLink] = useState(false);

  // Seleção de alunos para importar
  const [selectedAlunoIds, setSelectedAlunoIds] = useState(new Set());
  const [isImporting, setIsImporting] = useState(false);
  const [importProgressText, setImportProgressText] = useState('');
  const [importResult, setImportResult] = useState(null);

  const notify = (msg, type = 'success') => {
    if (showToast) showToast(msg, type);
    else alert(msg);
  };

  useEffect(() => {
    const unsub = subscribeFormaturaAuth((user) => {
      setFormaturaUser(user || null);
      setAuthReady(true);
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, []);

  const loadFromFormatura = async (uid) => {
    if (!uid) return;
    setIsLoadingData(true);
    setLoadError('');
    try {
      const data = await fetchFormaturaData(uid);
      setTurmas(data.turmas || []);
      setAlunos(data.alunos || []);
      // Se só houver 1 turma, já seleciona automaticamente
      if ((data.turmas || []).length === 1) {
        setSelectedTurmaId(data.turmas[0].id);
      }
    } catch (err) {
      console.error('[FORMATURA BRIDGE] Erro ao carregar dados:', err);
      setLoadError(err?.message || 'Erro ao buscar turmas e alunos no Formatura Pro.');
    } finally {
      setIsLoadingData(false);
    }
  };

  useEffect(() => {
    if (formaturaUser?.uid) {
      loadFromFormatura(formaturaUser.uid);
    } else {
      setTurmas([]);
      setAlunos([]);
    }
  }, [formaturaUser?.uid]);

  const activeTargetEvento = useMemo(() => {
    if (evento) return evento;
    if (!targetEventId) return null;
    return (allEventos || []).find((e) => e.id === targetEventId) || null;
  }, [evento, targetEventId, allEventos]);

  const turmaMap = useMemo(() => {
    const map = new Map();
    turmas.forEach((t) => map.set(t.id, t));
    return map;
  }, [turmas]);

  const linkedClientIdsInTarget = useMemo(() => {
    const ids = new Set();
    if (!activeTargetEvento) return ids;
    (activeTargetEvento.clientes_permitidos || []).forEach((id) => ids.add(id));
    if (activeTargetEvento.cliente_id) ids.add(activeTargetEvento.cliente_id);
    return ids;
  }, [activeTargetEvento]);

  // Mapeia cada aluno do Formatura Pro contra a base atual do PROVA_FOTOS
  const enrichedAlunos = useMemo(() => {
    const byFormaturaId = new Map();
    const byPhone = new Map();
    const byName = new Map();

    (clientes || []).forEach((c) => {
      if (c.formatura_aluno_id) byFormaturaId.set(c.formatura_aluno_id, c);
      phoneMatchKeys(c.telefone || c.telefone_normalizado).forEach((k) => {
        if (!byPhone.has(k)) byPhone.set(k, c);
      });
      const n = normalizeText(c.nome);
      if (n && !byName.has(n)) byName.set(n, c);
      const an = normalizeText(c.aluno_nome);
      if (an && !byName.has(an)) byName.set(an, c);
      const rn = normalizeText(c.responsavel_nome);
      if (rn && !byName.has(rn)) byName.set(rn, c);
    });

    return alunos.map((aluno) => {
      const phoneDigits = normalizeDigits(aluno.contato);
      const pKeys = phoneMatchKeys(aluno.contato);
      const formattedName = formatDisplayName(aluno, nameMode);
      const phoneMatch = pKeys.map((k) => byPhone.get(k)).find(Boolean) || null;
      const existingClient =
        byFormaturaId.get(aluno.id) ||
        phoneMatch ||
        byName.get(normalizeText(aluno.pai)) ||
        byName.get(normalizeText(formattedName)) ||
        byName.get(normalizeText(aluno.nome)) ||
        null;

      const alreadyInTarget = Boolean(
        existingClient && activeTargetEvento && linkedClientIdsInTarget.has(existingClient.id)
      );

      const turmaObj = turmaMap.get(aluno.turmaId);

      return {
        ...aluno,
        turmaNome: turmaObj?.nome || 'Sem turma',
        formattedName,
        phoneDigits,
        existingClient,
        alreadyInTarget
      };
    });
  }, [alunos, clientes, nameMode, activeTargetEvento, linkedClientIdsInTarget, turmaMap]);

  // Lista filtrada na tela
  const filteredAlunos = useMemo(() => {
    const q = normalizeText(searchQuery);
    return enrichedAlunos.filter((a) => {
      if (selectedTurmaId !== 'ALL' && a.turmaId !== selectedTurmaId) return false;
      if (onlyWithContract && !a.temContrato) return false;
      if (q) {
        const hay = normalizeText(
          `${a.nome || ''} ${a.pai || ''} ${a.contato || ''} ${a.turmaNome || ''}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedAlunos, selectedTurmaId, onlyWithContract, searchQuery]);

  // Sempre que mudar turma ou carregar alunos, pré-seleciona quem ainda não está na turma ou ainda não tem o nome do aluno vinculado
  useEffect(() => {
    const next = new Set();
    filteredAlunos.forEach((a) => {
      const missingStudentLink = Boolean(a.existingClient && !a.existingClient.aluno_nome);
      if (activeTargetEvento) {
        if (!a.alreadyInTarget || missingStudentLink) next.add(a.id);
      } else {
        if (!a.existingClient || missingStudentLink) next.add(a.id);
      }
    });
    setSelectedAlunoIds(next);
  }, [selectedTurmaId, onlyWithContract, alunos.length, activeTargetEvento?.id]);

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    if (!loginEmail.trim() || !loginPassword) {
      setAuthError('Informe o e-mail e a senha do Formatura Pro.');
      return;
    }
    setIsLoggingIn(true);
    setAuthError('');
    try {
      await signInFormatura(loginEmail, loginPassword);
      setLoginPassword('');
    } catch (err) {
      setAuthError(translateAuthError(err));
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOutFormatura();
      setImportResult(null);
    } catch (err) {
      console.error(err);
    }
  };

  const toggleSelectAluno = (id) => {
    setSelectedAlunoIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedAlunoIds((prev) => {
      const next = new Set(prev);
      filteredAlunos.forEach((a) => next.add(a.id));
      return next;
    });
  };

  const unselectAllVisible = () => {
    setSelectedAlunoIds((prev) => {
      const next = new Set(prev);
      filteredAlunos.forEach((a) => next.delete(a.id));
      return next;
    });
  };

  const selectedList = useMemo(() => {
    return enrichedAlunos.filter((a) => selectedAlunoIds.has(a.id));
  }, [enrichedAlunos, selectedAlunoIds]);

  const handleExecuteImport = async () => {
    if (!onBatchImportFormaturaClients || selectedList.length === 0) return;
    setIsImporting(true);
    setImportResult(null);
    setImportProgressText(`Importando ${selectedList.length} pai(s)/aluno(s)...`);

    try {
      const parsedLimit =
        defaultLimit !== '' && !Number.isNaN(Number(defaultLimit)) && Number(defaultLimit) > 0
          ? Number(defaultLimit)
          : null;

      const payload = selectedList.map((a) => ({
        nome: a.formattedName,
        telefone: String(a.contato || '').trim(),
        email: String(a.email || '').trim().toLowerCase(),
        aluno_nome: String(a.nome || '').trim(),
        responsavel_nome: String(a.pai || '').trim(),
        formatura_aluno_id: a.id,
        formatura_turma_id: a.turmaId || '',
        formatura_turma_nome: a.turmaNome || '',
        tem_contrato_formatura: Boolean(a.temContrato),
        limite_fotos: parsedLimit
      }));

      const res = await onBatchImportFormaturaClients(
        activeTargetEvento?.id || null,
        payload,
        { updateExistingName }
      );

      let syncedBackCount = 0;
      if (syncBackGalleryLink && activeTargetEvento && formaturaUser?.uid) {
        setImportProgressText('Gravando link da galeria de volta no Formatura Pro...');
        const galleryUrl = `${window.location.origin}/?evento=${activeTargetEvento.id}`;
        const galleryPass = activeTargetEvento.senha || '';
        for (const a of selectedList) {
          try {
            await syncGalleryLinkToFormatura(formaturaUser.uid, a.id, {
              linkGaleria: galleryUrl,
              senhaGaleria: galleryPass
            });
            syncedBackCount += 1;
          } catch (syncErr) {
            console.warn('[FORMATURA BRIDGE] Falha ao gravar link de volta para', a.nome, syncErr);
          }
        }
      }

      const summary = {
        created: res?.createdCount || 0,
        reused: res?.reusedCount || 0,
        linked: res?.linkedCount || 0,
        syncedBack: syncedBackCount
      };
      setImportResult(summary);

      const parts = [];
      if (summary.created > 0) parts.push(`${summary.created} criado(s)`);
      if (summary.reused > 0) parts.push(`${summary.reused} reaproveitado(s)`);
      if (summary.linked > 0) parts.push(`${summary.linked} vinculado(s) à turma`);
      if (summary.syncedBack > 0) parts.push(`${summary.syncedBack} link(s) salvos no Formatura Pro`);
      notify(parts.join(' • ') || 'Importação concluída!', 'success');
    } catch (err) {
      console.error('[FORMATURA IMPORT] Erro:', err);
      notify(err?.message || 'Erro ao importar alunos do Formatura Pro.', 'error');
    } finally {
      setIsImporting(false);
      setImportProgressText('');
    }
  };

  // Ordena galerias disponíveis (turmas primeiro) quando aberto fora de um evento fixo
  const selectableEventos = useMemo(() => {
    return [...(allEventos || [])].sort((a, b) => {
      const aTurma = a.modo_turma || a.tipo_galeria === 'turma' ? 0 : 1;
      const bTurma = b.modo_turma || b.tipo_galeria === 'turma' ? 0 : 1;
      if (aTurma !== bTurma) return aTurma - bTurma;
      return String(a.titulo || '').localeCompare(String(b.titulo || ''), 'pt-BR');
    });
  }, [allEventos]);

  const modalContent = (
    <div
      className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget && !isImporting) onClose?.();
      }}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-stone-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="px-5 py-4 bg-gradient-to-r from-indigo-900 to-stone-900 text-white flex items-center justify-between gap-3 flex-shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-lg">🎓</span>
              <h2 className="text-sm sm:text-base font-bold tracking-wide truncate">
                Importar Pais &amp; Alunos do Formatura Pro
              </h2>
              {activeTargetEvento && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-300/40 text-emerald-100 truncate max-w-[260px]">
                  Destino: {activeTargetEvento.titulo}
                </span>
              )}
            </div>
            <p className="text-[11px] text-indigo-100/80 mt-0.5">
              Conecta direto ao seu sistema Formatura Pro e cadastra/vincula toda a turma de uma vez sem duplicar.
            </p>
          </div>
          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center text-sm font-bold transition-colors flex-shrink-0 cursor-pointer disabled:opacity-40"
            title="Fechar"
          >
            ✕
          </button>
        </div>

        {/* Corpo */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 bg-white">
          {!authReady ? (
            <div className="py-12 text-center text-xs text-stone-500">
              Verificando conexão com o Formatura Pro...
            </div>
          ) : !formaturaUser ? (
            /* Tela de Login no Formatura Pro */
            <form
              onSubmit={handleLoginSubmit}
              className="max-w-md mx-auto my-6 bg-stone-50 border border-stone-200 rounded-2xl p-6 space-y-4"
            >
              <div className="text-center space-y-1">
                <div className="text-2xl">🔐</div>
                <h3 className="text-sm font-bold text-stone-900">
                  Conectar à sua conta do Formatura Pro
                </h3>
                <p className="text-xs text-stone-500">
                  Use o mesmo e-mail e senha que você usa para entrar no sistema de Formatura. O login fica salvo neste navegador.
                </p>
              </div>

              {authError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {authError}
                </div>
              )}

              <div className="space-y-2.5">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-stone-600 mb-1">
                    E-mail do Formatura Pro
                  </label>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="seuemail@gmail.com"
                    className="w-full px-3 py-2.5 bg-white text-stone-900 border border-stone-300 rounded-xl text-xs focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-stone-600 mb-1">
                    Senha do Formatura Pro
                  </label>
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2.5 bg-white text-stone-900 border border-stone-300 rounded-xl text-xs focus:outline-none focus:border-indigo-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoggingIn}
                className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
              >
                {isLoggingIn ? 'Conectando...' : 'Conectar e Carregar Turmas'}
              </button>
            </form>
          ) : (
            /* Conectado ao Formatura Pro */
            <div className="space-y-4">
              {/* Barra de conta conectada */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs">
                <div className="flex items-center gap-2 text-emerald-900 font-medium min-w-0">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" />
                  <span className="truncate">
                    Conectado ao Formatura Pro como <strong>{formaturaUser.email}</strong>
                  </span>
                  <span className="text-emerald-700/80 hidden sm:inline">
                    ({turmas.length} turma(s) • {alunos.length} aluno(s))
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isLoadingData || isImporting}
                    onClick={() => loadFromFormatura(formaturaUser.uid)}
                    className="px-2.5 py-1 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {isLoadingData ? 'Atualizando...' : '↻ Atualizar'}
                  </button>
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={handleLogout}
                    className="px-2.5 py-1 bg-white hover:bg-red-50 text-stone-600 hover:text-red-700 border border-stone-200 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    Trocar conta
                  </button>
                </div>
              </div>

              {loadError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {loadError}
                </div>
              )}

              {/* Controles de Turma, Destino e Formatação */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 bg-stone-50 p-3.5 rounded-xl border border-stone-200">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500 mb-1">
                    Turma no Formatura Pro
                  </label>
                  <select
                    value={selectedTurmaId}
                    onChange={(e) => setSelectedTurmaId(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white text-stone-900 border border-stone-300 rounded-lg text-xs focus:outline-none focus:border-indigo-600"
                  >
                    <option value="ALL">Todas as turmas ({alunos.length} alunos)</option>
                    {turmas.map((t) => {
                      const count = alunos.filter((a) => a.turmaId === t.id).length;
                      return (
                        <option key={t.id} value={t.id}>
                          {t.nome || t.id} ({count} alunos)
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500 mb-1">
                    Formato do Nome no Prova Fotos
                  </label>
                  <select
                    value={nameMode}
                    onChange={(e) => setNameMode(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white text-stone-900 border border-stone-300 rounded-lg text-xs focus:outline-none focus:border-indigo-600"
                  >
                    <option value="pai_com_aluno">Pai/Mãe — Aluno (Recomendado)</option>
                    <option value="aluno_com_pai">Aluno (Resp: Pai/Mãe)</option>
                    <option value="somente_pai">Somente Nome do Pai/Mãe</option>
                    <option value="somente_aluno">Somente Nome do Aluno</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500 mb-1">
                    Limite de fotos (opcional)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={defaultLimit}
                    onChange={(e) => setDefaultLimit(e.target.value)}
                    placeholder={
                      activeTargetEvento?.limite_fotos
                        ? `Padrão da galeria (${activeTargetEvento.limite_fotos})`
                        : 'Ex: 10 (ou deixe vazio)'
                    }
                    className="w-full px-2.5 py-2 bg-white text-stone-900 border border-stone-300 rounded-lg text-xs focus:outline-none focus:border-indigo-600"
                  />
                </div>

                {!evento && (
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500 mb-1">
                      Vincular também a uma Galeria / Turma do Prova Fotos (opcional)
                    </label>
                    <select
                      value={targetEventId}
                      onChange={(e) => setTargetEventId(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white text-stone-900 border border-stone-300 rounded-lg text-xs focus:outline-none focus:border-indigo-600"
                    >
                      <option value="">Apenas cadastrar na base de Clientes (sem vincular a galeria ainda)</option>
                      {selectableEventos.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {(ev.modo_turma || ev.tipo_galeria === 'turma' ? '🎓 [TURMA] ' : '📷 ') +
                            (ev.titulo || ev.id)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-stone-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={updateExistingName}
                      onChange={(e) => setUpdateExistingName(e.target.checked)}
                      className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Atualizar nome dos pais já cadastrados para incluir o nome do aluno</span>
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs text-stone-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={onlyWithContract}
                      onChange={(e) => setOnlyWithContract(e.target.checked)}
                      className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Somente alunos com contrato assinado</span>
                  </label>

                  {activeTargetEvento && (
                    <label className="inline-flex items-center gap-2 text-xs text-stone-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={syncBackGalleryLink}
                        onChange={(e) => setSyncBackGalleryLink(e.target.checked)}
                        className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>Gravar link e senha desta galeria de volta no Formatura Pro</span>
                    </label>
                  )}
                </div>
              </div>

              {/* Barra de busca e ações de seleção */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar por nome do aluno, responsável ou telefone..."
                  className="px-3 py-2 bg-white text-stone-900 placeholder:text-stone-400 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-indigo-600 flex-1"
                />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={selectAllVisible}
                    className="px-2.5 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-lg text-[11px] font-bold cursor-pointer"
                  >
                    Marcar visíveis ({filteredAlunos.length})
                  </button>
                  <button
                    type="button"
                    onClick={unselectAllVisible}
                    className="px-2.5 py-2 bg-stone-100 hover:bg-stone-200 text-stone-600 rounded-lg text-[11px] font-bold cursor-pointer"
                  >
                    Limpar seleção
                  </button>
                </div>
              </div>

              {/* Resultado da última importação */}
              {importResult && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong>Importação concluída!</strong>{' '}
                    {importResult.created} novo(s) criado(s) • {importResult.reused} já existente(s) reaproveitado(s)
                    {importResult.linked > 0 ? ` • ${importResult.linked} vinculado(s) à turma` : ''}
                    {importResult.syncedBack > 0
                      ? ` • ${importResult.syncedBack} link(s) gravados no Formatura Pro`
                      : ''}
                  </div>
                </div>
              )}

              {/* Lista de Alunos/Pais */}
              <div className="border border-stone-200 rounded-xl overflow-hidden">
                {isLoadingData ? (
                  <div className="py-10 text-center text-xs text-stone-500">
                    Carregando alunos do Formatura Pro...
                  </div>
                ) : filteredAlunos.length === 0 ? (
                  <div className="py-10 text-center text-xs text-stone-400">
                    Nenhum aluno encontrado com os filtros atuais.
                  </div>
                ) : (
                  <div className="max-h-[340px] overflow-y-auto divide-y divide-stone-100">
                    {filteredAlunos.map((a) => {
                      const isChecked = selectedAlunoIds.has(a.id);
                      return (
                        <label
                          key={a.id}
                          className={`flex items-center gap-3 px-3.5 py-2.5 text-xs cursor-pointer transition-colors ${
                            isChecked ? 'bg-indigo-50/60' : 'bg-white hover:bg-stone-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectAluno(a.id)}
                            className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500 flex-shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-stone-900 truncate">
                              {a.formattedName}
                            </div>
                            <div className="text-[11px] text-stone-500 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5">
                              <span>Turma: {a.turmaNome}</span>
                              {a.contato ? (
                                <span>WhatsApp: {a.contato}</span>
                              ) : (
                                <span className="text-amber-600">Sem telefone</span>
                              )}
                              {a.temContrato && (
                                <span className="text-emerald-700 font-semibold">✓ Contrato</span>
                              )}
                            </div>
                          </div>
                          <div className="flex-shrink-0">
                            {a.alreadyInTarget ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-stone-100 text-stone-500 border border-stone-200">
                                Já na turma
                              </span>
                            ) : a.existingClient ? (
                              <span
                                className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 max-w-[200px] truncate inline-block"
                                title={`Vai mesclar com o cliente já existente: ${a.existingClient.nome}`}
                              >
                                Mesclar: {a.existingClient.nome}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Novo
                              </span>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Rodapé */}
        {formaturaUser && (
          <div className="px-5 py-3.5 bg-stone-50 border-t border-stone-200 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
            <div className="text-xs text-stone-600">
              {importProgressText ? (
                <span className="font-semibold text-indigo-700">{importProgressText}</span>
              ) : (
                <span>
                  <strong>{selectedList.length}</strong> pai(s)/aluno(s) selecionado(s) para importar
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isImporting}
                onClick={onClose}
                className="px-4 py-2 bg-white hover:bg-stone-100 text-stone-700 border border-stone-300 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40"
              >
                Fechar
              </button>
              <button
                type="button"
                disabled={isImporting || selectedList.length === 0}
                onClick={handleExecuteImport}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors"
              >
                {isImporting
                  ? 'Importando...'
                  : activeTargetEvento
                  ? `Importar e Vincular (${selectedList.length})`
                  : `Cadastrar Clientes (${selectedList.length})`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalContent, document.body);
}
