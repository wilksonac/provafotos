import React, { useCallback, useEffect, useRef, useState } from 'react';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { logActivity } from '../lib/activityLog';

const SURFACES = [
  {
    id: 'linen',
    label: 'Linho',
    isDark: false,
    style: {
      background: [
        'radial-gradient(ellipse 70% 60% at 50% 42%, rgba(255,255,255,0.62) 0%, rgba(255,255,255,0) 68%)',
        'radial-gradient(ellipse 100% 100% at 50% 50%, rgba(0,0,0,0) 58%, rgba(120,105,85,0.18) 100%)',
        'repeating-linear-gradient(0deg, rgba(80,65,45,0.024) 0px, rgba(80,65,45,0.024) 1px, transparent 1px, transparent 4px)',
        'repeating-linear-gradient(90deg, rgba(80,65,45,0.024) 0px, rgba(80,65,45,0.024) 1px, transparent 1px, transparent 4px)',
        'linear-gradient(180deg, #f6f3ec 0%, #ebe5d9 60%, #dfd7c8 100%)',
      ].join(', '),
    },
  },
  {
    id: 'marble',
    label: 'Mármore',
    isDark: false,
    style: {
      background: [
        'radial-gradient(ellipse 70% 60% at 50% 42%, rgba(255,255,255,0.72) 0%, rgba(255,255,255,0) 65%)',
        'radial-gradient(ellipse 100% 100% at 50% 50%, rgba(0,0,0,0) 58%, rgba(30,35,45,0.14) 100%)',
        'linear-gradient(128deg, #fafbfc 0%, #eef0f4 30%, #ffffff 50%, #e4e7ee 75%, #f3f4f7 100%)',
      ].join(', '),
    },
  },
  {
    id: 'wood',
    label: 'Madeira',
    isDark: true,
    style: {
      background: [
        'radial-gradient(ellipse 75% 65% at 50% 42%, rgba(255,225,185,0.14) 0%, rgba(0,0,0,0) 62%)',
        'radial-gradient(ellipse 100% 100% at 50% 50%, rgba(0,0,0,0) 48%, rgba(0,0,0,0.58) 100%)',
        'repeating-linear-gradient(90deg, rgba(255,255,255,0.018) 0px, rgba(255,255,255,0.018) 2px, transparent 2px, transparent 18px)',
        'repeating-linear-gradient(90deg, rgba(0,0,0,0.06) 0px, rgba(0,0,0,0.06) 1px, transparent 1px, transparent 9px)',
        'linear-gradient(180deg, #4b3221 0%, #3a2417 48%, #2a190f 100%)',
      ].join(', '),
    },
  },
  {
    id: 'dark',
    label: 'Escuro',
    isDark: true,
    style: {
      background: [
        'radial-gradient(ellipse 68% 58% at 50% 42%, rgba(255,255,255,0.08) 0%, rgba(0,0,0,0) 65%)',
        'radial-gradient(circle at 50% 40%, #232732 0%, #12151c 65%, #07080b 100%)',
      ].join(', '),
    },
  },
];

const FLIP_MS = 760;

export default function AlbumProof3DViewer({ slug, studioWhatsApp }) {
  const [album, setAlbum] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [step, setStep] = useState(0); // 0 = Capa Fechada, 1..N = Lâminas, N+1 = Contracapa
  const [flip, setFlip] = useState(null);
  const [surfaceId, setSurfaceId] = useState('linen');
  const [tilt3D, setTilt3D] = useState(true);
  const [playing, setPlaying] = useState(false);

  const [reviewMap, setReviewMap] = useState({});
  const [generalNote, setGeneralNote] = useState('');
  const [saveBadge, setSaveBadge] = useState('');
  const [submittedBanner, setSubmittedBanner] = useState('');
  const [openDrawer, setOpenDrawer] = useState(null); // null | 'page' | 'general'
  const [approveModal, setApproveModal] = useState(null); // null | { stage: 'confirm' | 'done', saving: boolean, reviewSnapshot: object, generalSnapshot: string }

  const flipTimerRef = useRef(null);
  const rafRef = useRef(null);
  const saveDebounceRef = useRef(null);
  const touchStartXRef = useRef(null);
  const stepRef = useRef(step);
  const flipRef = useRef(flip);
  stepRef.current = step;
  flipRef.current = flip;

  useEffect(() => {
    if (!slug || !db) {
      setLoading(false);
      setNotFound(true);
      return;
    }
    setLoading(true);
    setNotFound(false);

    const unsub = onSnapshot(
      doc(db, 'provas_albuns', slug),
      (snap) => {
        if (!snap.exists()) {
          setAlbum(null);
          setNotFound(true);
          setLoading(false);
          return;
        }
        const data = { id: snap.id, ...snap.data() };
        setAlbum(data);
        setReviewMap(data.review || {});
        setGeneralNote(data.generalNote || '');
        setNotFound(false);
        setLoading(false);
      },
      (err) => {
        console.error('[ALBUM 3D] Erro ao carregar prova:', err);
        setLoading(false);
        setNotFound(true);
      }
    );

    return () => unsub();
  }, [slug]);

  const spreads = album?.spreads || [];
  const hasCover = Boolean(album?.coverVisual?.frontUrl);
  const maxStep = spreads.length + 1;

  const clearTimers = useCallback(() => {
    if (flipTimerRef.current) {
      clearTimeout(flipTimerRef.current);
      flipTimerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const navigateTo = useCallback(
    (targetStep) => {
      if (!spreads.length) return;
      const clamped = Math.max(0, Math.min(maxStep, targetStep));
      const curr = flipRef.current ? flipRef.current.toStep : stepRef.current;
      if (clamped === curr) {
        if (clamped === maxStep) setPlaying(false);
        return;
      }

      clearTimers();
      setStep(curr);
      setFlip({
        fromStep: curr,
        toStep: clamped,
        direction: clamped > curr ? 'next' : 'prev',
        started: false,
      });

      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = requestAnimationFrame(() => {
          setFlip((prev) => (prev ? { ...prev, started: true } : null));
        });
      });

      flipTimerRef.current = setTimeout(() => {
        setStep(clamped);
        setFlip(null);
        flipTimerRef.current = null;
      }, FLIP_MS + 35);
    },
    [maxStep, spreads.length, clearTimers]
  );

  const go = useCallback(
    (delta) => {
      const curr = flipRef.current ? flipRef.current.toStep : stepRef.current;
      const next = curr + delta;
      if (next < 0 || next > maxStep) {
        setPlaying(false);
        return;
      }
      navigateTo(next);
    },
    [maxStep, navigateTo]
  );

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      const curr = flipRef.current ? flipRef.current.toStep : stepRef.current;
      if (curr >= maxStep) {
        setPlaying(false);
        return;
      }
      navigateTo(curr + 1);
    }, 2600);
    return () => clearInterval(t);
  }, [playing, maxStep, navigateTo]);

  useEffect(() => {
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT') {
        if (e.key === 'Escape') setOpenDrawer(null);
        return;
      }
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Home') navigateTo(0);
      else if (e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => {
          if (!p && stepRef.current >= maxStep) navigateTo(0);
          return !p;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, navigateTo, maxStep]);

  const computeStats = (nextReview) => {
    const keys = (hasCover ? ['cover'] : []).concat(spreads.map((_, i) => `spread_${i}`));
    let approvedCount = 0;
    let changesCount = 0;
    keys.forEach((k) => {
      if (nextReview[k]?.status === 'approved') approvedCount++;
      if (nextReview[k]?.status === 'changes') changesCount++;
    });
    if (nextReview.back_cover?.status === 'changes') changesCount++;
    let approvalStatus = 'pending';
    if (changesCount > 0) approvalStatus = 'changes_requested';
    else if (keys.length > 0 && approvedCount === keys.length) approvalStatus = 'approved';
    return { approvedCount, changesCount, totalItems: keys.length, approvalStatus };
  };

  const persistReviewToCloud = useCallback(
    async (nextReview, nextGeneral, overrideStatus = null) => {
      if (!db || !slug) return;
      const stats = computeStats(nextReview);
      const finalStatus = overrideStatus || stats.approvalStatus;
      try {
        setSaveBadge('Salvando...');
        await updateDoc(doc(db, 'provas_albuns', slug), {
          review: nextReview,
          generalNote: nextGeneral,
          approvedCount: stats.approvedCount,
          changesCount: stats.changesCount,
          totalItems: stats.totalItems,
          approvalStatus: finalStatus,
          lastClientInteractionAt: new Date().toISOString(),
        });
        setSaveBadge('Salvo ✓');
        setTimeout(() => setSaveBadge(''), 1800);
      } catch (err) {
        console.error('[ALBUM 3D] Erro ao salvar aprovação:', err);
        setSaveBadge('Erro ao salvar');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slug, hasCover, spreads.length]
  );

  const scheduleCloudSave = (nextReview, nextGeneral) => {
    if (saveDebounceRef.current) clearTimeout(saveDebounceRef.current);
    saveDebounceRef.current = setTimeout(() => {
      persistReviewToCloud(nextReview, nextGeneral);
    }, 500);
  };

  const activeStep = flip ? flip.toStep : step;
  const activeReviewKey =
    activeStep === 0
      ? 'cover'
      : activeStep === maxStep
        ? 'back_cover'
        : `spread_${activeStep - 1}`;

  const activePageLabel =
    activeStep === 0
      ? 'Capa'
      : activeStep === maxStep
        ? 'Contracapa'
        : `Lâmina ${String(activeStep).padStart(2, '0')}`;

  const setItemStatus = (status) => {
    const next = {
      ...reviewMap,
      [activeReviewKey]: { ...(reviewMap[activeReviewKey] || {}), status },
    };
    setReviewMap(next);
    persistReviewToCloud(next, generalNote);
    if (status === 'changes') {
      setOpenDrawer('page');
    }
  };

  const setItemComment = (val) => {
    const prev = reviewMap[activeReviewKey] || {};
    const next = {
      ...reviewMap,
      [activeReviewKey]: {
        ...prev,
        comment: val,
        status: val.trim() ? prev.status || 'changes' : prev.status || '',
      },
    };
    setReviewMap(next);
    scheduleCloudSave(next, generalNote);
  };

  const handleGeneralNoteChange = (val) => {
    setGeneralNote(val);
    scheduleCloudSave(reviewMap, val);
  };

  const openWhatsAppSummary = (targetReview, targetGeneral, approvedAll = false) => {
    const included = album?.contract?.includedSpreads || 0;
    const extraCount = included > 0 ? Math.max(0, spreads.length - included) : 0;
    const extraPrice = album?.contract?.extraSpreadPrice || 0;
    const extraTotal = extraCount * extraPrice;

    const lines = [`*APROVAÇÃO DO ÁLBUM — ${album?.projectName || ''}*`];
    if (extraCount > 0) {
      lines.push(
        `Lâminas: ${spreads.length} (Contrato: ${included} + ${extraCount} extras = R$ ${extraTotal
          .toFixed(2)
          .replace('.', ',')})`
      );
    } else {
      lines.push(`Total de lâminas: ${spreads.length}`);
    }
    lines.push('');

    let hasNotes = false;
    if (!approvedAll) {
      const cs = targetReview.cover;
      if (cs?.status === 'changes' || (cs?.comment && cs.comment.trim())) {
        hasNotes = true;
        lines.push(`• *CAPA* (Ajuste): ${cs.comment || 'Revisar'}`);
      }
      spreads.forEach((sp, i) => {
        const s = targetReview[`spread_${i}`];
        if (s?.status === 'changes' || (s?.comment && s.comment.trim())) {
          hasNotes = true;
          lines.push(`• *${sp.label}* (Ajuste): ${s.comment || 'Revisar'}`);
        }
      });
      const bs = targetReview.back_cover;
      if (bs?.status === 'changes' || (bs?.comment && bs.comment.trim())) {
        hasNotes = true;
        lines.push(`• *CONTRACAPA* (Ajuste): ${bs.comment || 'Revisar'}`);
      }
    }

    if (!hasNotes) {
      lines.push('✅ Álbum *100% APROVADO POR COMPLETO* para envio à encadernadora!');
    } else {
      lines.push('');
      lines.push('Demais lâminas aprovadas!');
    }

    if (targetGeneral.trim()) {
      lines.push('');
      lines.push(`*Observação geral sobre o álbum:* ${targetGeneral.trim()}`);
    }

    const cleanPhone = String(studioWhatsApp || '').replace(/\D/g, '');
    const waBase = cleanPhone ? `https://wa.me/${cleanPhone}` : 'https://wa.me/';
    window.open(`${waBase}?text=${encodeURIComponent(lines.join('\n'))}`, '_blank');
  };

  // Open validation modal before approving entire album
  const handleRequestApproveEntireAlbum = () => {
    setOpenDrawer(null);
    setApproveModal({
      stage: 'confirm',
      saving: false,
      reviewSnapshot: reviewMap,
      generalSnapshot: generalNote,
    });
  };

  // Confirm and persist full album approval, then ask whether to notify via WhatsApp
  const handleConfirmApproveEntireAlbum = async () => {
    setApproveModal((prev) => (prev ? { ...prev, saving: true } : prev));
    const next = { ...reviewMap };
    if (hasCover) {
      next.cover = { ...(next.cover || {}), status: 'approved' };
    }
    spreads.forEach((_, i) => {
      const k = `spread_${i}`;
      next[k] = { ...(next[k] || {}), status: 'approved' };
    });
    next.back_cover = { ...(next.back_cover || {}), status: 'approved' };

    setReviewMap(next);
    await persistReviewToCloud(next, generalNote, 'approved');
    setSubmittedBanner('✓ Álbum 100% aprovado por completo! Sua aprovação foi registrada no sistema.');

    if (db) {
      logActivity(db, {
        type: 'album_proof_feedback',
        clientName: album?.clientName || album?.projectName || 'Cliente',
        eventTitle: `Álbum 3D: ${album?.projectName || slug}`,
        message: `Cliente aprovou 100% por completo o álbum ${album?.projectName}!`,
      }).catch(() => {});
    }

    setApproveModal({
      stage: 'done',
      saving: false,
      reviewSnapshot: next,
      generalSnapshot: generalNote,
    });
  };

  const handleSendReviewWhatsApp = async () => {
    const stats = computeStats(reviewMap);
    const hasChanges =
      stats.changesCount > 0 ||
      Object.values(reviewMap).some((r) => r?.comment && r.comment.trim());
    const finalStatus = hasChanges ? 'changes_requested' : 'approved';

    await persistReviewToCloud(reviewMap, generalNote, finalStatus);
    setSubmittedBanner(
      hasChanges
        ? '✓ Seus comentários e pedidos de ajuste foram salvos com sucesso!'
        : '✓ Aprovação registrada com sucesso!'
    );

    if (db) {
      logActivity(db, {
        type: 'album_proof_feedback',
        clientName: album?.clientName || album?.projectName || 'Cliente',
        eventTitle: `Álbum 3D: ${album?.projectName || slug}`,
        message: hasChanges
          ? `Cliente solicitou ajustes no álbum ${album?.projectName} (${stats.changesCount} item(ns))`
          : `Cliente aprovou 100% o álbum ${album?.projectName}!`,
      }).catch(() => {});
    }

    openWhatsAppSummary(reviewMap, generalNote, !hasChanges);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f6f3ec] flex flex-col items-center justify-center p-6 text-stone-800">
        <div className="w-11 h-11 rounded-full border-2 border-stone-300 border-t-amber-600 animate-spin mb-4" />
        <p className="text-sm font-semibold tracking-wide">Preparando seu álbum 3D...</p>
      </div>
    );
  }

  if (notFound || !album) {
    return (
      <div className="min-h-screen bg-[#f6f3ec] flex flex-col items-center justify-center p-6 text-center text-stone-800">
        <div className="max-w-md bg-white border border-stone-200 rounded-2xl p-8 shadow-lg">
          <div className="text-3xl mb-3">📖</div>
          <h1 className="text-lg font-bold text-stone-900 mb-2">Prova de Álbum não encontrada</h1>
          <p className="text-xs text-stone-600 leading-relaxed">
            Este link de aprovação pode ter expirado ou sido removido pelo fotógrafo. Peça um novo link pelo WhatsApp.
          </p>
        </div>
      </div>
    );
  }

  const surface = SURFACES.find((s) => s.id === surfaceId) || SURFACES[0];
  const spreadWidthCm = album.spreadWidthCm || 60;
  const spreadHeightCm = album.spreadHeightCm || 20;
  const boardColor = album.coverVisual?.bgColor || '#262423';
  const coverFrontUrl = album.coverVisual?.frontUrl || null;
  const coverBackUrl = album.coverVisual?.backUrl || null;

  const renderSpreadHalf = (spreadIdx, side) => {
    const sp = spreads[spreadIdx];
    if (!sp) return <div className="w-full h-full bg-stone-200" />;
    return (
      <div className="relative w-full h-full overflow-hidden bg-white select-none">
        <img
          src={sp.url}
          alt={sp.label}
          draggable={false}
          style={{
            position: 'absolute',
            top: 0,
            left: side === 'left' ? '0%' : '-100%',
            width: '200%',
            height: '100%',
            objectFit: 'cover',
            maxWidth: 'none',
            pointerEvents: 'none',
          }}
        />
        <div
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            background:
              side === 'left'
                ? 'linear-gradient(90deg, rgba(0,0,0,0) 98.8%, rgba(0,0,0,0.025) 99.6%, rgba(0,0,0,0.055) 100%)'
                : 'linear-gradient(90deg, rgba(0,0,0,0.055) 0%, rgba(0,0,0,0.025) 0.4%, rgba(0,0,0,0) 1.2%)',
          }}
        />
      </div>
    );
  };

  const renderCoverFace = (which) => {
    const src = which === 'front' ? coverFrontUrl : coverBackUrl;
    const hingeStyle =
      which === 'front'
        ? {
            left: 0,
            background:
              'linear-gradient(90deg, rgba(0,0,0,0.45) 0%, rgba(255,255,255,0.12) 22%, rgba(0,0,0,0.3) 42%, rgba(255,255,255,0.08) 58%, transparent 100%)',
          }
        : {
            right: 0,
            background:
              'linear-gradient(270deg, rgba(0,0,0,0.45) 0%, rgba(255,255,255,0.12) 22%, rgba(0,0,0,0.3) 42%, rgba(255,255,255,0.08) 58%, transparent 100%)',
          };

    return (
      <div className="relative w-full h-full overflow-hidden select-none bg-[#181716]">
        {src ? (
          <img
            src={src}
            alt={which === 'front' ? 'Capa do Álbum' : 'Contracapa'}
            draggable={false}
            className="w-full h-full object-cover block pointer-events-none"
          />
        ) : (
          <div
            className="w-full h-full flex flex-col items-center justify-center p-6 text-center relative"
            style={{
              background:
                'repeating-linear-gradient(0deg, rgba(255,255,255,0.022) 0px, rgba(255,255,255,0.022) 1px, transparent 1px, transparent 3px), repeating-linear-gradient(90deg, rgba(255,255,255,0.018) 0px, rgba(255,255,255,0.018) 1px, transparent 1px, transparent 3px), radial-gradient(circle at 38% 30%, #2a2826 0%, #191817 65%, #111010 100%)',
            }}
          >
            <div className="pointer-events-none absolute inset-[8%] border border-amber-200/20" />
            {which === 'front' ? (
              <div className="relative z-10 flex flex-col items-center gap-2.5">
                <div className="h-[1px] w-14 bg-gradient-to-r from-transparent via-amber-300/60 to-transparent" />
                <div className="font-serif text-lg sm:text-2xl tracking-[2.5px] uppercase text-amber-100/95">
                  {album.projectName}
                </div>
                <div className="text-[10px] tracking-[0.35em] uppercase text-amber-200/55">
                  Álbum Fotográfico
                </div>
                <div className="h-[1px] w-14 bg-gradient-to-r from-transparent via-amber-300/60 to-transparent" />
              </div>
            ) : (
              <div className="mt-auto pb-4 text-[10px] tracking-[0.3em] uppercase text-amber-200/35">
                {album.projectName}
              </div>
            )}
          </div>
        )}
        <div
          className="pointer-events-none absolute inset-y-0 z-20"
          style={{ width: '9%', ...hingeStyle }}
        />
        <div
          className="pointer-events-none absolute inset-0 z-20"
          style={{
            background:
              'linear-gradient(135deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.01) 42%, rgba(0,0,0,0) 58%, rgba(0,0,0,0.18) 100%)',
          }}
        />
      </div>
    );
  };

  const visualStep = flip && flip.started ? flip.toStep : step;
  const isClosedFront = visualStep === 0;
  const isClosedBack = visualStep === maxStep;
  const isOpen = !isClosedFront && !isClosedBack;
  const bookShiftX = isClosedFront ? '-25%' : isClosedBack ? '25%' : '0%';

  const progress =
    spreads.length > 1 ? Math.max(0, Math.min(1, (visualStep - 1) / (spreads.length - 1))) : 0.5;
  const leftStackPx = isClosedFront ? 0 : isClosedBack ? 10 : Math.round(3 + progress * 7);
  const rightStackPx = isClosedBack ? 0 : isClosedFront ? 10 : Math.round(10 - progress * 7);

  let showLeft = false;
  let showRight = false;
  let baseLeft = null;
  let baseRight = null;
  let leafFront = null;
  let leafBack = null;
  let leafRot = 0;

  if (!flip) {
    if (step === 0) {
      showRight = true;
      baseRight = renderCoverFace('front');
    } else if (step === maxStep) {
      showLeft = true;
      baseLeft = renderCoverFace('back');
    } else {
      showLeft = true;
      showRight = true;
      baseLeft = renderSpreadHalf(step - 1, 'left');
      baseRight = renderSpreadHalf(step - 1, 'right');
    }
  } else {
    const { fromStep, toStep, direction, started } = flip;
    if (direction === 'next') {
      leafRot = started ? -180 : 0;
      if (fromStep >= 1 && fromStep <= spreads.length) {
        showLeft = true;
        baseLeft = renderSpreadHalf(fromStep - 1, 'left');
      }
      if (toStep >= 1 && toStep <= spreads.length) {
        showRight = true;
        baseRight = renderSpreadHalf(toStep - 1, 'right');
      }
      leafFront = fromStep === 0 ? renderCoverFace('front') : renderSpreadHalf(fromStep - 1, 'right');
      leafBack = toStep === maxStep ? renderCoverFace('back') : renderSpreadHalf(toStep - 1, 'left');
    } else {
      leafRot = started ? 0 : -180;
      if (toStep >= 1 && toStep <= spreads.length) {
        showLeft = true;
        baseLeft = renderSpreadHalf(toStep - 1, 'left');
      }
      if (fromStep >= 1 && fromStep <= spreads.length) {
        showRight = true;
        baseRight = renderSpreadHalf(fromStep - 1, 'right');
      }
      leafFront = toStep === 0 ? renderCoverFace('front') : renderSpreadHalf(toStep - 1, 'right');
      leafBack = fromStep === maxStep ? renderCoverFace('back') : renderSpreadHalf(fromStep - 1, 'left');
    }
  }

  const stats = computeStats(reviewMap);
  const included = album.contract?.includedSpreads || 0;
  const extraCount = included > 0 ? Math.max(0, spreads.length - included) : 0;
  const extraTotal = extraCount * (album.contract?.extraSpreadPrice || 0);
  const activeReview = reviewMap[activeReviewKey] || {};
  const hasPageComment = Boolean(activeReview.comment && activeReview.comment.trim());
  const hasGeneralNote = Boolean(generalNote && generalNote.trim());
  const isAlbumFullyApproved = album.approvalStatus === 'approved' || (stats.changesCount === 0 && stats.totalItems > 0 && stats.approvedCount === stats.totalItems);

  return (
    <div className="min-h-screen h-screen flex flex-col bg-[#FAF9F6] text-stone-900 overflow-hidden">
      {/* Light Clean Header */}
      <header className="shrink-0 px-4 sm:px-6 py-2.5 bg-white/95 backdrop-blur border-b border-stone-200/90 flex flex-wrap items-center justify-between gap-2.5 z-40 shadow-2xs">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm sm:text-base font-serif font-bold text-stone-900 tracking-wide truncate">
              {album.projectName}
            </span>
            {isAlbumFullyApproved && (
              <span className="rounded-full bg-emerald-100 border border-emerald-300 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                ✓ Aprovado
              </span>
            )}
          </div>
          <div className="text-[11px] text-stone-500">
            Wilkson Fotografias • {spreadWidthCm}×{spreadHeightCm} cm • {spreads.length} lâminas
            {extraCount > 0 && (
              <span className="ml-2 font-semibold text-amber-700">
                • +{extraCount} extras (R$ {extraTotal.toFixed(2).replace('.', ',')})
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Surface Switcher */}
          <div className="hidden md:flex items-center gap-0.5 rounded-lg bg-stone-100 border border-stone-200 p-0.5">
            {SURFACES.map((s) => (
              <button
                key={s.id}
                onClick={() => setSurfaceId(s.id)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                  surfaceId === s.id
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-500 hover:text-stone-900'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => setTilt3D((t) => !t)}
            className={`hidden sm:inline-flex rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
              tilt3D
                ? 'border-stone-300 bg-stone-100 text-stone-900'
                : 'border-stone-200 bg-white text-stone-500 hover:text-stone-800'
            }`}
          >
            {tilt3D ? '3D' : 'Plano'}
          </button>

          <button
            onClick={() =>
              setPlaying((p) => {
                if (!p && stepRef.current >= maxStep) navigateTo(0);
                return !p;
              })
            }
            className="rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-stone-800 px-2.5 py-1.5 text-[11px] font-semibold transition"
          >
            {playing ? '⏸ Pausar' : '▶ Auto-Folhear'}
          </button>

          <button
            onClick={handleRequestApproveEntireAlbum}
            className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 text-xs font-bold shadow-xs transition"
          >
            ✓ Aprovar Álbum Completo
          </button>

          {stats.changesCount > 0 && (
            <button
              onClick={handleSendReviewWhatsApp}
              className="rounded-lg bg-amber-500 hover:bg-amber-600 text-white px-3 py-1.5 text-xs font-bold shadow-xs transition"
            >
              Enviar Ajustes ({stats.changesCount})
            </button>
          )}
        </div>
      </header>

      {/* Success Toast Banner */}
      {submittedBanner && (
        <div className="shrink-0 bg-emerald-50 border-b border-emerald-200 px-4 py-2 text-center text-xs font-semibold text-emerald-900 flex items-center justify-center gap-3 z-30">
          <span>{submittedBanner}</span>
          <button
            onClick={() => setSubmittedBanner('')}
            className="text-emerald-700 hover:text-emerald-950 font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main Tabletop 3D Stage */}
      <main
        style={surface.style}
        onTouchStart={(e) => {
          if (e.touches.length === 1) touchStartXRef.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (touchStartXRef.current === null) return;
          const dx = e.changedTouches[0].clientX - touchStartXRef.current;
          touchStartXRef.current = null;
          if (Math.abs(dx) > 45) go(dx < 0 ? 1 : -1);
        }}
        className="relative flex-1 min-h-0 flex flex-col items-center justify-center px-4 sm:px-8 py-4 overflow-hidden select-none"
      >
        {/* 3D Book */}
        <div
          style={{
            perspective: '2200px',
            perspectiveOrigin: '50% 44%',
            width: 'min(90vw, 900px)',
          }}
          className="relative flex items-center justify-center"
        >
          <div
            style={{
              width: '100%',
              aspectRatio: `${spreadWidthCm} / ${spreadHeightCm}`,
              maxHeight: '50vh',
              transformStyle: 'preserve-3d',
              transform: `${tilt3D ? 'rotateX(15deg) ' : ''}translateX(${bookShiftX})`,
              transition: `transform ${FLIP_MS}ms cubic-bezier(0.645, 0.045, 0.355, 1)`,
            }}
            className="relative"
          >
            {/* Grounded tabletop shadow */}
            <div
              className="pointer-events-none absolute"
              style={{
                top: '4%',
                bottom: '-6%',
                left: isClosedFront ? '49%' : '-1%',
                right: isClosedBack ? '49%' : '-1%',
                borderRadius: '10px',
                background: 'rgba(0,0,0,0.34)',
                filter: 'blur(22px)',
                transform: 'translateY(14px) translateZ(-12px)',
                transition: `all ${FLIP_MS}ms cubic-bezier(0.645, 0.045, 0.355, 1)`,
              }}
            />

            {/* Closed front page-block edge */}
            {isClosedFront && !flip && (
              <>
                <div
                  className="pointer-events-none absolute top-[4px] bottom-[4px] right-[-9px] w-[10px] rounded-r-[2px]"
                  style={{
                    background:
                      'repeating-linear-gradient(90deg, #eeebe4 0px, #faf8f3 1px, #d6d1c7 2px, #e8e4dc 3px)',
                    boxShadow:
                      'inset 0 1px 2px rgba(0,0,0,0.2), inset 0 -1px 2px rgba(0,0,0,0.2), 3px 5px 12px rgba(0,0,0,0.22)',
                    borderTop: '1px solid rgba(0,0,0,0.14)',
                    borderBottom: '1px solid rgba(0,0,0,0.14)',
                    borderRight: '1px solid rgba(0,0,0,0.14)',
                  }}
                />
                <div
                  className="pointer-events-none absolute left-[50%] right-[-7px] bottom-[-6px] h-[6px] rounded-b-[3px]"
                  style={{
                    background:
                      'linear-gradient(180deg, #e5e1d8 0%, #cfc9be 75%, rgba(0,0,0,0.22) 100%)',
                    boxShadow: '0 6px 14px rgba(0,0,0,0.24)',
                  }}
                />
              </>
            )}

            {/* Closed back page-block edge */}
            {isClosedBack && !flip && (
              <>
                <div
                  className="pointer-events-none absolute top-[4px] bottom-[4px] left-[-9px] w-[10px] rounded-l-[2px]"
                  style={{
                    background:
                      'repeating-linear-gradient(90deg, #eeebe4 0px, #faf8f3 1px, #d6d1c7 2px, #e8e4dc 3px)',
                    boxShadow:
                      'inset 0 1px 2px rgba(0,0,0,0.2), inset 0 -1px 2px rgba(0,0,0,0.2), -3px 5px 12px rgba(0,0,0,0.22)',
                    borderTop: '1px solid rgba(0,0,0,0.14)',
                    borderBottom: '1px solid rgba(0,0,0,0.14)',
                    borderLeft: '1px solid rgba(0,0,0,0.14)',
                  }}
                />
                <div
                  className="pointer-events-none absolute left-[-7px] right-[50%] bottom-[-6px] h-[6px] rounded-b-[3px]"
                  style={{
                    background:
                      'linear-gradient(180deg, #e5e1d8 0%, #cfc9be 75%, rgba(0,0,0,0.22) 100%)',
                    boxShadow: '0 6px 14px rgba(0,0,0,0.24)',
                  }}
                />
              </>
            )}

            {/* Hardcover board backing */}
            <div
              className="pointer-events-none absolute overflow-hidden rounded-[3px]"
              style={{
                top: isOpen ? '-3px' : '0px',
                bottom: isOpen ? '-3px' : '0px',
                left: isClosedFront ? '50%' : isOpen ? '-4px' : '0px',
                right: isClosedBack ? '50%' : isOpen ? '-4px' : '0px',
                backgroundColor: boardColor,
                backgroundImage: coverFrontUrl ? `url("${coverFrontUrl}")` : undefined,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                boxShadow: '0 12px 28px rgba(0,0,0,0.26), 0 0 0 1px rgba(0,0,0,0.12)',
                transition: `all ${FLIP_MS}ms cubic-bezier(0.645, 0.045, 0.355, 1)`,
              }}
            >
              {coverFrontUrl && <div className="absolute inset-0 bg-black/10 backdrop-blur-[2px]" />}
            </div>

            {/* Open album dynamic page stacks + clean bottom edge */}
            {isOpen && (
              <>
                <div
                  className="pointer-events-none absolute top-[1px] bottom-[1px] z-[5] rounded-l-[2px]"
                  style={{
                    left: `${-leftStackPx}px`,
                    width: `${leftStackPx}px`,
                    background:
                      'repeating-linear-gradient(90deg, #cfc9be 0px, #f2efe9 1px, #d7d2c8 2px)',
                    boxShadow: 'inset -2px 0 3px rgba(0,0,0,0.2)',
                    transition: 'width 0.35s ease, left 0.35s ease',
                  }}
                />
                <div
                  className="pointer-events-none absolute top-[1px] bottom-[1px] z-[5] rounded-r-[2px]"
                  style={{
                    right: `${-rightStackPx}px`,
                    width: `${rightStackPx}px`,
                    background:
                      'repeating-linear-gradient(90deg, #d7d2c8 0px, #f2efe9 1px, #cfc9be 2px)',
                    boxShadow: 'inset 2px 0 3px rgba(0,0,0,0.2)',
                    transition: 'width 0.35s ease, right 0.35s ease',
                  }}
                />
                <div
                  className="pointer-events-none absolute left-0 right-0 bottom-[-5px] h-[5px] z-[6] rounded-b-[2px]"
                  style={{
                    background: 'linear-gradient(180deg, #ececec 0%, #d4d4d8 65%, #a1a1aa 100%)',
                    boxShadow: '0 3px 8px rgba(0,0,0,0.2)',
                  }}
                />
              </>
            )}

            {/* Base Left */}
            {showLeft && (
              <div
                onClick={() => !flip && go(-1)}
                className="absolute top-0 left-0 w-1/2 h-full overflow-hidden rounded-l-[2px] cursor-pointer z-10"
              >
                {baseLeft}
              </div>
            )}

            {/* Base Right */}
            {showRight && (
              <div
                onClick={() => !flip && go(1)}
                className="absolute top-0 left-1/2 w-1/2 h-full overflow-hidden rounded-r-[2px] cursor-pointer z-10"
              >
                {baseRight}
              </div>
            )}

            {/* 3D Turning Leaf */}
            {flip && (
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: '50%',
                  width: '50%',
                  height: '100%',
                  transformOrigin: 'left center',
                  transformStyle: 'preserve-3d',
                  transform: `rotateY(${leafRot}deg)`,
                  transition: `transform ${FLIP_MS}ms cubic-bezier(0.645, 0.045, 0.355, 1)`,
                  zIndex: 30,
                  willChange: 'transform',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    overflow: 'hidden',
                    borderRadius: '0 2px 2px 0',
                    boxShadow: '6px 0 24px rgba(0,0,0,0.22)',
                  }}
                >
                  {leafFront}
                  <div
                    className="pointer-events-none absolute inset-0 z-20"
                    style={{
                      background:
                        'linear-gradient(90deg, rgba(0,0,0,0.04) 0%, rgba(255,255,255,0.08) 20%, rgba(0,0,0,0.14) 100%)',
                      opacity: flip.direction === 'next' ? (flip.started ? 0.35 : 0) : flip.started ? 0 : 0.35,
                      transition: `opacity ${FLIP_MS}ms ease`,
                    }}
                  />
                </div>
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    transform: 'rotateY(180deg)',
                    overflow: 'hidden',
                    borderRadius: '2px 0 0 2px',
                    boxShadow: '-6px 0 24px rgba(0,0,0,0.22)',
                  }}
                >
                  {leafBack}
                  <div
                    className="pointer-events-none absolute inset-0 z-20"
                    style={{
                      background:
                        'linear-gradient(270deg, rgba(0,0,0,0.04) 0%, rgba(255,255,255,0.08) 20%, rgba(0,0,0,0.14) 100%)',
                      opacity: flip.direction === 'next' ? (flip.started ? 0 : 0.35) : flip.started ? 0.35 : 0,
                      transition: `opacity ${FLIP_MS}ms ease`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Navigation + Inline Quick Actions (Always visible!) */}
        <div className="mt-6 flex flex-col items-center gap-2.5 z-20 w-full max-w-4xl">
          {isClosedFront && !flip ? (
            <button
              onClick={() => go(1)}
              className="rounded-full bg-stone-900 hover:bg-stone-800 text-white font-bold text-xs px-6 py-2.5 shadow-lg transition transform hover:scale-[1.03]"
            >
              📖 Abrir Álbum e Folhear →
            </button>
          ) : isClosedBack && !flip ? (
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                onClick={() => go(-1)}
                className="rounded-full bg-white/90 hover:bg-white text-stone-800 border border-stone-300 px-4 py-2 text-xs font-semibold shadow-xs transition"
              >
                ← Voltar às Lâminas
              </button>
              <button
                onClick={handleRequestApproveEntireAlbum}
                className="rounded-full bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2.5 text-xs font-bold shadow-md transition transform hover:scale-[1.02]"
              >
                ✓ Aprovar Álbum Completo
              </button>
              <button
                onClick={() => setOpenDrawer(openDrawer === 'general' ? null : 'general')}
                className="rounded-full bg-white/90 hover:bg-white text-stone-800 border border-stone-300 px-4 py-2 text-xs font-semibold shadow-xs transition"
              >
                💬 {hasGeneralNote ? 'Editar Obs. Geral' : 'Deixar Observação Geral'}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                disabled={activeStep === 0}
                onClick={() => go(-1)}
                className="rounded-full bg-white/90 hover:bg-white text-stone-800 border border-stone-300 px-4 py-1.5 text-xs font-semibold shadow-xs disabled:opacity-35 transition"
              >
                ← {activeStep === 1 ? 'Fechar Capa' : 'Anterior'}
              </button>

              <span className="min-w-[140px] text-center rounded-full bg-white/90 border border-stone-200 px-4 py-1.5 text-xs font-bold text-stone-800 shadow-2xs">
                {activePageLabel} de {String(spreads.length).padStart(2, '0')}
              </span>

              <button
                disabled={activeStep >= maxStep}
                onClick={() => go(1)}
                className="rounded-full bg-white/90 hover:bg-white text-stone-800 border border-stone-300 px-4 py-1.5 text-xs font-semibold shadow-xs disabled:opacity-35 transition"
              >
                {activeStep === spreads.length ? 'Fechar Álbum' : 'Próxima'} →
              </button>
            </div>
          )}

          {/* Compact Per-Page & General Action Pills */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              onClick={() => setItemStatus('approved')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold border shadow-2xs transition ${
                activeReview.status === 'approved'
                  ? 'bg-emerald-600 text-white border-emerald-700'
                  : 'bg-white/95 hover:bg-emerald-50 text-emerald-800 border-emerald-300'
              }`}
            >
              {activeReview.status === 'approved'
                ? `✓ ${activePageLabel} Aprovada`
                : `✓ Aprovar ${activePageLabel}`}
            </button>

            <button
              onClick={() => setOpenDrawer(openDrawer === 'page' ? null : 'page')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold border shadow-2xs transition ${
                openDrawer === 'page' || activeReview.status === 'changes' || hasPageComment
                  ? 'bg-amber-500 text-white border-amber-600'
                  : 'bg-white/95 hover:bg-amber-50 text-amber-800 border-amber-300'
              }`}
            >
              ✎ {hasPageComment ? `Comentário (${activePageLabel}) •` : `Comentar ${activePageLabel}`}
            </button>

            <button
              onClick={() => setOpenDrawer(openDrawer === 'general' ? null : 'general')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold border shadow-2xs transition ${
                openDrawer === 'general' || hasGeneralNote
                  ? 'bg-stone-800 text-white border-stone-900'
                  : 'bg-white/95 hover:bg-stone-100 text-stone-700 border-stone-300'
              }`}
            >
              💬 {hasGeneralNote ? 'Obs. Geral •' : 'Observação Geral'}
            </button>

            <span
              className={`text-[11px] font-medium px-2 ${
                surface.isDark ? 'text-stone-200' : 'text-stone-600'
              }`}
            >
              Aprovadas: <strong>{stats.approvedCount}</strong>/{stats.totalItems}
              {saveBadge && <span className="ml-2 text-emerald-600 font-bold">{saveBadge}</span>}
            </span>
          </div>
        </div>

        {/* Floating Light Comment Drawer (No scrolling needed!) */}
        {openDrawer && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-40 w-[min(94vw,640px)] bg-white border border-stone-200 rounded-2xl shadow-2xl p-4 space-y-2.5 text-stone-900">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setOpenDrawer('page')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                    openDrawer === 'page'
                      ? 'bg-amber-500 text-white'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                  }`}
                >
                  ✎ Comentário: {activePageLabel}
                </button>
                <button
                  onClick={() => setOpenDrawer('general')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                    openDrawer === 'general'
                      ? 'bg-stone-900 text-white'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                  }`}
                >
                  💬 Observação Geral do Álbum
                </button>
              </div>
              <button
                onClick={() => setOpenDrawer(null)}
                className="rounded-lg px-2 py-1 text-xs font-bold text-stone-400 hover:bg-stone-100 hover:text-stone-800"
              >
                ✕
              </button>
            </div>

            {openDrawer === 'page' ? (
              <div className="space-y-2">
                <textarea
                  autoFocus
                  value={activeReview.comment || ''}
                  onChange={(e) => setItemComment(e.target.value)}
                  rows={2}
                  placeholder={`Escreva seu comentário ou pedido de ajuste para ${activePageLabel} (ex.: trocar foto, ajustar cor ou recorte)...`}
                  className="w-full rounded-xl bg-stone-50 border border-stone-300 px-3 py-2 text-xs text-stone-900 placeholder-stone-400 focus:border-amber-500 focus:bg-white focus:outline-none"
                />
                <div className="flex items-center justify-between text-[11px] text-stone-500">
                  <span>Salvo automaticamente para o fotógrafo {saveBadge && `• ${saveBadge}`}</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setItemStatus('changes');
                        setOpenDrawer(null);
                      }}
                      className="rounded-lg bg-amber-500 hover:bg-amber-600 text-white px-3 py-1 font-bold"
                    >
                      Salvar Comentário
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <textarea
                  autoFocus
                  value={generalNote}
                  onChange={(e) => handleGeneralNoteChange(e.target.value)}
                  rows={2}
                  placeholder="Escreva qualquer observação geral sobre o álbum (ex.: acabamento da capa, nome na lombada, recado para o fotógrafo)..."
                  className="w-full rounded-xl bg-stone-50 border border-stone-300 px-3 py-2 text-xs text-stone-900 placeholder-stone-400 focus:border-stone-800 focus:bg-white focus:outline-none"
                />
                <div className="flex items-center justify-between text-[11px] text-stone-500">
                  <span>Salvo automaticamente {saveBadge && `• ${saveBadge}`}</span>
                  <button
                    onClick={() => setOpenDrawer(null)}
                    className="rounded-lg bg-stone-900 hover:bg-stone-800 text-white px-3 py-1 font-bold"
                  >
                    Concluir
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Clean Light Bottom Thumbnails Strip (Always visible in viewport!) */}
      <footer className="shrink-0 bg-white/95 border-t border-stone-200 px-4 py-2.5 flex items-center justify-center z-30">
        <div className="w-full max-w-6xl flex items-center gap-2 overflow-x-auto pb-0.5">
          <button
            onClick={() => navigateTo(0)}
            className={`shrink-0 p-1 rounded-lg bg-stone-50 border-2 text-center transition ${
              activeStep === 0
                ? 'border-stone-900 bg-stone-100'
                : reviewMap.cover?.status === 'approved'
                  ? 'border-emerald-500'
                  : reviewMap.cover?.status === 'changes'
                    ? 'border-amber-500'
                    : 'border-stone-200 hover:border-stone-400'
            }`}
          >
            {coverFrontUrl ? (
              <img src={coverFrontUrl} alt="Capa" className="h-10 w-auto rounded block mx-auto" />
            ) : (
              <div className="h-10 w-9 rounded bg-stone-800 flex items-center justify-center text-[9px] font-bold text-amber-200 mx-auto">
                CAPA
              </div>
            )}
            <span className="block text-[10px] font-semibold text-stone-600 mt-0.5">
              Capa
              {reviewMap.cover?.status === 'approved'
                ? ' ✓'
                : reviewMap.cover?.status === 'changes'
                  ? ' ✎'
                  : ''}
            </span>
          </button>

          {spreads.map((sp, i) => {
            const st = reviewMap[`spread_${i}`]?.status || '';
            return (
              <button
                key={sp.label + i}
                onClick={() => navigateTo(i + 1)}
                className={`shrink-0 p-1 rounded-lg bg-stone-50 border-2 text-center transition ${
                  activeStep === i + 1
                    ? 'border-stone-900 bg-stone-100'
                    : st === 'approved'
                      ? 'border-emerald-500'
                      : st === 'changes'
                        ? 'border-amber-500'
                        : 'border-stone-200 hover:border-stone-400'
                }`}
              >
                <img src={sp.url} alt={sp.label} className="h-10 w-auto rounded block mx-auto" />
                <span className="block text-[10px] font-semibold text-stone-600 mt-0.5">
                  {String(i + 1).padStart(2, '0')}
                  {st === 'approved' ? ' ✓' : st === 'changes' ? ' ✎' : ''}
                </span>
              </button>
            );
          })}

          <button
            onClick={() => navigateTo(maxStep)}
            className={`shrink-0 p-1 rounded-lg bg-stone-50 border-2 text-center transition ${
              activeStep === maxStep
                ? 'border-stone-900 bg-stone-100'
                : reviewMap.back_cover?.status === 'approved'
                  ? 'border-emerald-500'
                  : reviewMap.back_cover?.status === 'changes'
                    ? 'border-amber-500'
                    : 'border-stone-200 hover:border-stone-400'
            }`}
          >
            {coverBackUrl ? (
              <img src={coverBackUrl} alt="Contracapa" className="h-10 w-auto rounded block mx-auto" />
            ) : (
              <div className="h-10 w-9 rounded bg-stone-800 flex items-center justify-center text-[9px] font-bold text-amber-200 mx-auto">
                FIM
              </div>
            )}
            <span className="block text-[10px] font-semibold text-stone-600 mt-0.5">Contracapa</span>
          </button>
        </div>
      </footer>

      {/* Approval Confirmation & WhatsApp Prompt Modal */}
      {approveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-stone-200 shadow-2xl overflow-hidden text-stone-900">
            {approveModal.stage === 'confirm' ? (
              <div className="p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-lg font-bold shrink-0">
                    ✓
                  </div>
                  <div>
                    <h3 className="text-base font-serif font-bold text-stone-900">
                      Confirmar aprovação do álbum completo?
                    </h3>
                    <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                      Ao confirmar, todas as <strong>{spreads.length} lâminas</strong>
                      {hasCover ? ' e a capa' : ''} do álbum <strong>{album.projectName}</strong> serão marcadas como{' '}
                      <strong>100% aprovadas</strong> para envio à produção.
                    </p>
                  </div>
                </div>

                {extraCount > 0 && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                    <strong>Resumo do contrato:</strong> {included} lâminas inclusas +{' '}
                    <strong>{extraCount} extras</strong> (R$ {extraTotal.toFixed(2).replace('.', ',')}).
                  </div>
                )}

                {stats.changesCount > 0 && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                    Atenção: você havia marcado <strong>{stats.changesCount} pedido(s) de ajuste</strong>. Se quiser que o fotógrafo faça esses ajustes antes de produzir, clique em <strong>Voltar</strong> e use <em>Enviar Ajustes</em>.
                  </div>
                )}

                {hasGeneralNote && (
                  <div className="rounded-xl bg-stone-50 border border-stone-200 px-3.5 py-2.5 text-xs text-stone-700">
                    <strong className="text-stone-900">Sua observação geral:</strong> {generalNote}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={approveModal.saving}
                    onClick={() => setApproveModal(null)}
                    className="rounded-xl border border-stone-300 bg-white hover:bg-stone-100 px-4 py-2 text-xs font-semibold text-stone-700 disabled:opacity-50"
                  >
                    Voltar e Revisar
                  </button>
                  <button
                    type="button"
                    disabled={approveModal.saving}
                    onClick={handleConfirmApproveEntireAlbum}
                    className="rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-60"
                  >
                    {approveModal.saving ? 'Registrando...' : '✓ Sim, Confirmar Aprovação'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-6 space-y-4 text-center">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-2xl font-bold mx-auto">
                  ✓
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-serif font-bold text-stone-900">
                    Álbum Aprovado com Sucesso!
                  </h3>
                  <p className="text-xs text-stone-600 leading-relaxed">
                    Sua aprovação foi registrada no sistema do <strong>Wilkson Fotografias</strong>.
                  </p>
                </div>

                <div className="rounded-xl bg-stone-50 border border-stone-200 p-3.5 text-xs text-stone-700">
                  Deseja também <strong>informar a aprovação pelo WhatsApp</strong> agora?
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setApproveModal(null)}
                    className="w-full sm:w-auto rounded-xl border border-stone-300 bg-white hover:bg-stone-100 px-4 py-2 text-xs font-semibold text-stone-700"
                  >
                    Agora não (Fechar)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      openWhatsAppSummary(
                        approveModal.reviewSnapshot,
                        approveModal.generalSnapshot,
                        true
                      );
                      setApproveModal(null);
                    }}
                    className="w-full sm:w-auto rounded-xl bg-green-600 hover:bg-green-700 px-5 py-2 text-xs font-bold text-white shadow-sm"
                  >
                    💬 Sim, Informar no WhatsApp
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
