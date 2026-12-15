import React, { useEffect, useRef, useState } from 'react';
import { addDoc, collection, onSnapshot, query, where } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, storage } from '../lib/firebase';
import { sendFeatureSuggestionNotification } from '../lib/brevo';

const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 5000;
const MAX_LINKS = 10;
const MAX_IMAGES = 6;
const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const STATUS_META = {
  nova: { label: 'Enviada', className: 'bg-sky-50 text-sky-700 border-sky-200' },
  em_analise: { label: 'Em análise', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  planejada: { label: 'Planejada', className: 'bg-violet-50 text-violet-700 border-violet-200' },
  implementada: { label: 'Implementada', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  descartada: { label: 'Não prevista', className: 'bg-stone-100 text-stone-600 border-stone-200' }
};

function normalizeLinkUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function formatFileSize(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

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

export default function FeatureSuggestionModal({
  currentUser,
  photographerProfile = null,
  planName = '',
  brandName = 'Wilkson Fotografias',
  onClose
}) {
  const [modalTab, setModalTab] = useState('new'); // 'new' | 'mine'
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [linkInput, setLinkInput] = useState('');
  const [links, setLinks] = useState([]);
  const [images, setImages] = useState([]); // [{ id, file, previewUrl, name, size }]
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [submittedOk, setSubmittedOk] = useState(false);
  const [mySuggestions, setMySuggestions] = useState([]);
  const [loadingMine, setLoadingMine] = useState(true);

  const fileInputRef = useRef(null);
  const imagesRef = useRef([]);

  useEffect(() => {
    imagesRef.current = images;
  }, [images]);

  // Limpa Object URLs ao fechar o modal
  useEffect(() => {
    return () => {
      imagesRef.current.forEach((img) => {
        if (img.previewUrl) URL.revokeObjectURL(img.previewUrl);
      });
    };
  }, []);

  // Fecha com ESC
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  // Carrega sugestões já enviadas por este usuário
  useEffect(() => {
    if (!db || !currentUser?.uid) {
      setLoadingMine(false);
      return;
    }
    const q = query(
      collection(db, 'feature_suggestions'),
      where('photographer_id', '==', currentUser.uid)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        setMySuggestions(list);
        setLoadingMine(false);
      },
      (err) => {
        console.warn('Erro ao carregar sugestões:', err);
        setLoadingMine(false);
      }
    );
    return () => unsub();
  }, [currentUser?.uid]);

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    setError('');
    setImages((prev) => {
      const remainingSlots = MAX_IMAGES - prev.length;
      if (remainingSlots <= 0) {
        setError(`Limite máximo de ${MAX_IMAGES} imagens atingido.`);
        return prev;
      }

      const next = [...prev];
      const rejectedReasons = [];

      for (const file of incoming) {
        if (next.length >= MAX_IMAGES) {
          rejectedReasons.push(`limite de ${MAX_IMAGES} imagens`);
          break;
        }
        if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
          rejectedReasons.push(`"${file.name || 'arquivo'}" (use JPG, PNG, WebP ou GIF)`);
          continue;
        }
        if (file.size > MAX_IMAGE_SIZE_BYTES) {
          rejectedReasons.push(`"${file.name || 'imagem'}" excede 10 MB`);
          continue;
        }
        const safeName = file.name && file.name !== 'image.png'
          ? file.name
          : `print-${Date.now()}-${next.length + 1}.${(file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
        next.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          previewUrl: URL.createObjectURL(file),
          name: safeName,
          size: file.size
        });
      }

      if (rejectedReasons.length > 0) {
        setError(`Alguns arquivos não foram adicionados: ${rejectedReasons.join('; ')}.`);
      }
      return next;
    });
  };

  // Suporte a Ctrl+V para colar prints diretamente no modal
  useEffect(() => {
    if (modalTab !== 'new' || submittedOk) return;
    const handlePaste = (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedImages = [];
      for (const item of items) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) pastedImages.push(f);
        }
      }
      if (pastedImages.length > 0) {
        e.preventDefault();
        addFiles(pastedImages);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [modalTab, submittedOk]);

  const handleRemoveImage = (id) => {
    setImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
  };

  const handleAddLink = () => {
    setError('');
    if (!linkInput.trim()) return;
    if (links.length >= MAX_LINKS) {
      setError(`Você pode adicionar no máximo ${MAX_LINKS} links.`);
      return;
    }
    const normalized = normalizeLinkUrl(linkInput);
    if (!normalized) {
      setError('Link inválido. Cole um endereço completo (ex.: https://exemplo.com).');
      return;
    }
    if (links.includes(normalized)) {
      setLinkInput('');
      return;
    }
    setLinks((prev) => [...prev, normalized]);
    setLinkInput('');
  };

  const handleRemoveLink = (urlToRemove) => {
    setLinks((prev) => prev.filter((u) => u !== urlToRemove));
  };

  const resetForm = () => {
    images.forEach((img) => {
      if (img.previewUrl) URL.revokeObjectURL(img.previewUrl);
    });
    setTitle('');
    setDescription('');
    setLinkInput('');
    setLinks([]);
    setImages([]);
    setError('');
    setUploadStatus('');
    setSubmittedOk(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');

    const cleanTitle = title.trim();
    const cleanDescription = description.trim();
    if (!cleanTitle) {
      setError('Informe um resumo da ideia.');
      return;
    }
    if (!cleanDescription) {
      setError('Explique sua ideia em detalhes para podermos entender bem.');
      return;
    }

    // Se o usuário digitou um link no campo mas esqueceu de clicar no "+", inclui automaticamente
    let finalLinks = [...links];
    if (linkInput.trim()) {
      const normalized = normalizeLinkUrl(linkInput);
      if (!normalized) {
        setError('O link digitado parece inválido. Corrija ou limpe o campo de link.');
        return;
      }
      if (!finalLinks.includes(normalized) && finalLinks.length < MAX_LINKS) {
        finalLinks.push(normalized);
      }
    }

    if (!db || !currentUser?.uid) {
      setError('Sessão inválida. Recarregue a página e tente novamente.');
      return;
    }

    setSubmitting(true);
    try {
      const batchId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const uploadedImages = [];

      if (images.length > 0) {
        if (!storage) {
          throw new Error('Firebase Storage não está configurado para envio de imagens.');
        }
        for (let idx = 0; idx < images.length; idx += 1) {
          const item = images[idx];
          setUploadStatus(`Enviando imagem ${idx + 1} de ${images.length}...`);
          const safeFilename = String(item.name || `imagem_${idx + 1}.png`).replace(/[^a-zA-Z0-9._-]/g, '_');
          const storagePath = `suggestions/${batchId}/${idx + 1}_${safeFilename}`;
          const fileRef = ref(storage, storagePath);
          await uploadBytes(fileRef, item.file, {
            contentType: item.file.type || 'image/png'
          });
          const publicUrl = await getDownloadURL(fileRef);
          uploadedImages.push({
            url: publicUrl,
            storagePath,
            name: item.name,
            size: item.size || 0
          });
        }
      }

      setUploadStatus('Salvando sugestão...');
      const photographerName = photographerProfile?.nome || currentUser?.displayName || 'Wilkson Fotografias';
      const studioName = photographerProfile?.studio_name || brandName;
      const photographerEmail = photographerProfile?.email || currentUser?.email || '';
      const nowIso = new Date().toISOString();

      await addDoc(collection(db, 'feature_suggestions'), {
        photographer_id: currentUser.uid,
        photographer_name: photographerName,
        studio_name: studioName,
        photographer_email: photographerEmail,
        photographer_plan: planName,
        title: cleanTitle,
        description: cleanDescription,
        links: finalLinks,
        images: uploadedImages,
        status: 'nova',
        admin_reply: '',
        created_at: nowIso,
        updated_at: nowIso
      });

      // Notifica por e-mail via Brevo em segundo plano (não bloqueia sucesso)
      sendFeatureSuggestionNotification({
        photographerName,
        studioName,
        photographerEmail,
        planName,
        title: cleanTitle,
        description: cleanDescription,
        links: finalLinks,
        images: uploadedImages,
        brandName
      });

      setSubmittedOk(true);
      setUploadStatus('');
    } catch (err) {
      console.error('Erro ao enviar sugestão:', err);
      setError(err?.message || 'Não foi possível enviar sua sugestão. Tente novamente.');
      setUploadStatus('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-stone-950/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose?.();
      }}
    >
      <div className="bg-white w-full max-w-[540px] max-h-[92vh] rounded-2xl shadow-2xl border border-stone-200/80 flex flex-col overflow-hidden animate-scale-in">
        {/* Cabeçalho */}
        <div className="px-6 pt-5 pb-4 border-b border-stone-100 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-amber-50 text-amber-500 border border-amber-200/80 shrink-0">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
              </span>
              <h2 className="text-lg font-bold text-stone-900 leading-tight">Enviar sugestão</h2>
            </div>
            <p className="text-xs sm:text-[13px] text-stone-500 mt-1.5 leading-relaxed">
              Conte o que você gostaria de ter no {brandName}. Quanto mais detalhes, textos, links e imagens, mais fácil de entendermos e criarmos.
            </p>
          </div>
          <button
            type="button"
            onClick={() => !submitting && onClose?.()}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors shrink-0"
            aria-label="Fechar"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Sub-abas discretas quando já enviou sugestões */}
        {mySuggestions.length > 0 && (
          <div className="px-6 pt-3 pb-0 flex items-center gap-2 bg-stone-50/50 border-b border-stone-100">
            <button
              type="button"
              onClick={() => setModalTab('new')}
              className={`pb-2.5 px-1 text-xs font-semibold border-b-2 transition-colors ${
                modalTab === 'new'
                  ? 'border-stone-900 text-stone-900'
                  : 'border-transparent text-stone-500 hover:text-stone-800'
              }`}
            >
              Nova sugestão
            </button>
            <button
              type="button"
              onClick={() => setModalTab('mine')}
              className={`pb-2.5 px-1 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                modalTab === 'mine'
                  ? 'border-stone-900 text-stone-900'
                  : 'border-transparent text-stone-500 hover:text-stone-800'
              }`}
            >
              <span>Minhas sugestões</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-stone-200 text-stone-700 font-bold">
                {mySuggestions.length}
              </span>
            </button>
          </div>
        )}

        {/* Corpo com scroll */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {modalTab === 'mine' ? (
            <div className="space-y-3">
              {loadingMine ? (
                <p className="text-xs text-stone-400 text-center py-8">Carregando suas sugestões...</p>
              ) : mySuggestions.length === 0 ? (
                <p className="text-xs text-stone-500 text-center py-8">Você ainda não enviou nenhuma sugestão.</p>
              ) : (
                mySuggestions.map((item) => {
                  const st = STATUS_META[item.status] || STATUS_META.nova;
                  return (
                    <div key={item.id} className="rounded-xl border border-stone-200 bg-stone-50/60 p-4 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-sm font-bold text-stone-900 leading-snug">{item.title}</h3>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${st.className}`}>
                          {st.label}
                        </span>
                      </div>
                      <p className="text-xs text-stone-600 whitespace-pre-wrap leading-relaxed">{item.description}</p>
                      <div className="text-[11px] text-stone-400">
                        Enviada em {formatDateTime(item.created_at)}
                        {Array.isArray(item.images) && item.images.length > 0 && ` · ${item.images.length} imagem(ns)`}
                        {Array.isArray(item.links) && item.links.length > 0 && ` · ${item.links.length} link(s)`}
                      </div>
                      {item.admin_reply && (
                        <div className="mt-2 rounded-lg bg-white border border-emerald-200 px-3 py-2.5 text-xs text-stone-700">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-700 mb-1">
                            Resposta da equipe {brandName}
                          </span>
                          <p className="whitespace-pre-wrap leading-relaxed">{item.admin_reply}</p>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ) : submittedOk ? (
            <div className="py-8 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center">
                <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <div>
                <h3 className="text-lg font-bold text-stone-900">Sugestão enviada com sucesso!</h3>
                <p className="text-xs sm:text-sm text-stone-500 mt-1.5 max-w-sm mx-auto leading-relaxed">
                  Recebemos sua ideia e ela já entrou na nossa fila de análise para futuras implementações do {brandName}.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold transition-colors"
                >
                  Enviar outra ideia
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setModalTab('mine');
                  }}
                  className="px-4 py-2 rounded-xl border border-stone-200 bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-semibold transition-colors"
                >
                  Ver minhas sugestões
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold transition-colors"
                >
                  Fechar
                </button>
              </div>
            </div>
          ) : (
            <form id="feature-suggestion-form" onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 font-medium">
                  {error}
                </div>
              )}

              {/* Resumo da ideia */}
              <div>
                <label className="block text-xs sm:text-[13px] font-semibold text-stone-800 mb-1.5">
                  Resumo da ideia
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value.slice(0, MAX_TITLE_LENGTH))}
                  placeholder="Ex.: Poder duplicar uma galeria com as mesmas configurações"
                  maxLength={MAX_TITLE_LENGTH}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:border-stone-500 transition-all"
                />
              </div>

              {/* Explique em detalhes */}
              <div>
                <label className="block text-xs sm:text-[13px] font-semibold text-stone-800 mb-1.5">
                  Explique em detalhes
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value.slice(0, MAX_DESCRIPTION_LENGTH))}
                  placeholder="Como você imagina que funcione? Em que momento do seu trabalho isso ajudaria?"
                  rows={5}
                  maxLength={MAX_DESCRIPTION_LENGTH}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:border-stone-500 transition-all resize-y"
                />
                <div className="text-right text-[11px] text-stone-400 mt-1">
                  {description.length}/{MAX_DESCRIPTION_LENGTH}
                </div>
              </div>

              {/* Links (opcional) */}
              <div>
                <label className="flex items-center gap-1.5 text-xs sm:text-[13px] font-semibold text-stone-800 mb-1.5">
                  <svg className="w-3.5 h-3.5 text-stone-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                  </svg>
                  <span>Links (opcional)</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={linkInput}
                    onChange={(e) => setLinkInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddLink();
                      }
                    }}
                    placeholder="Cole aqui um exemplo de outro site ou vídeo"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:border-stone-500 transition-all"
                  />
                  <button
                    type="button"
                    onClick={handleAddLink}
                    title="Adicionar link"
                    className="w-10 h-10 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 flex items-center justify-center text-lg font-medium shrink-0 transition-colors"
                  >
                    +
                  </button>
                </div>

                {links.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {links.map((url) => (
                      <span
                        key={url}
                        className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-lg bg-stone-100 border border-stone-200 text-xs text-stone-700"
                      >
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="truncate max-w-[320px] hover:underline"
                        >
                          {url}
                        </a>
                        <button
                          type="button"
                          onClick={() => handleRemoveLink(url)}
                          className="text-stone-400 hover:text-red-600 font-bold leading-none"
                          aria-label="Remover link"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Imagens (opcional) */}
              <div>
                <label className="flex items-center gap-1.5 text-xs sm:text-[13px] font-semibold text-stone-800 mb-1.5">
                  <svg className="w-3.5 h-3.5 text-stone-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>Imagens (opcional)</span>
                </label>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (e.dataTransfer?.files?.length) {
                      addFiles(e.dataTransfer.files);
                    }
                  }}
                  className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                    isDragging
                      ? 'border-stone-700 bg-stone-100/80'
                      : 'border-stone-300 bg-stone-50/40 hover:border-stone-400'
                  }`}
                >
                  <p className="text-xs sm:text-[13px] text-stone-500">
                    Arraste prints para cá, cole com <span className="font-semibold text-stone-700">Ctrl+V</span> ou
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={images.length >= MAX_IMAGES}
                    className="mt-2.5 px-4 py-2 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-50 text-xs font-semibold text-stone-800 shadow-2xs transition-colors"
                  >
                    Escolher imagens
                  </button>
                  <p className="text-[11px] text-stone-400 mt-2.5">
                    Até {MAX_IMAGES} imagens (JPG, PNG, WebP ou GIF) de até 10 MB cada.
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) addFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>

                {images.length > 0 && (
                  <div className="mt-3 grid grid-cols-3 gap-2.5">
                    {images.map((img) => (
                      <div
                        key={img.id}
                        className="relative group rounded-xl overflow-hidden border border-stone-200 bg-stone-100 aspect-[4/3]"
                      >
                        <img
                          src={img.previewUrl}
                          alt={img.name}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(img.id)}
                          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-stone-900/80 hover:bg-red-600 text-white text-xs font-bold flex items-center justify-center transition-colors"
                          aria-label="Remover imagem"
                        >
                          ×
                        </button>
                        <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-1 text-[10px] text-white truncate">
                          {formatFileSize(img.size)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </form>
          )}
        </div>

        {/* Rodapé fixo com botão de envio */}
        {modalTab === 'new' && !submittedOk && (
          <div className="px-6 py-3.5 border-t border-stone-100 bg-stone-50/70 flex items-center justify-between gap-3">
            <span className="text-[11px] text-stone-500 truncate">
              {uploadStatus || 'Sua sugestão vai direto para nossa equipe.'}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                form="feature-suggestion-form"
                disabled={submitting || !title.trim() || !description.trim()}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs inline-flex items-center gap-2 transition-colors"
              >
                {submitting && (
                  <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                )}
                <span>{submitting ? 'Enviando...' : 'Enviar sugestão'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
