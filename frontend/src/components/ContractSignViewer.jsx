import React, { useEffect, useRef, useState } from 'react';
import { addDoc, collection, doc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

function generateAuthCode() {
  const part = () => Math.random().toString(36).slice(2, 6).toUpperCase();
  return `WF-${part()}-${part()}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export default function ContractSignViewer({ slug }) {
  const [contract, setContract] = useState(null);
  const [loading, setLoading] = useState(true);
  const [signerName, setSignerName] = useState('');
  const [signerCpf, setSignerCpf] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [hasDrawing, setHasDrawing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const canvasRef = useRef(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'contratos', slug));
        if (active && snap.exists()) {
          const data = { id: snap.id, ...snap.data() };
          setContract(data);
          setSignerName(data.clientName || '');
          setSignerCpf(data.clientCpf || '');
        }
      } catch (err) {
        console.error('[CONTRATO] Erro ao carregar:', err);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [slug]);

  const getPos = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const startDraw = (e) => {
    e.preventDefault();
    const ctx = canvasRef.current.getContext('2d');
    const { x, y } = getPos(e);
    drawingRef.current = true;
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const moveDraw = (e) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const ctx = canvasRef.current.getContext('2d');
    const { x, y } = getPos(e);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#111827';
    ctx.lineTo(x, y);
    ctx.stroke();
    setHasDrawing(true);
  };

  const endDraw = () => {
    drawingRef.current = false;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawing(false);
  };

  const handleSign = async () => {
    if (!signerName.trim() || !signerCpf.trim()) {
      alert('Preencha seu nome completo e CPF para assinar.');
      return;
    }
    if (!hasDrawing) {
      alert('Desenhe sua assinatura no quadro antes de confirmar.');
      return;
    }
    if (!accepted) {
      alert('Marque a caixa de concordância com as cláusulas do contrato.');
      return;
    }

    setSubmitting(true);
    try {
      const signatureDataUrl = canvasRef.current.toDataURL('image/png');
      const authCode = generateAuthCode();
      const signedAt = new Date().toISOString();
      const payload = {
        status: 'assinado',
        clientName: signerName.trim(),
        clientCpf: signerCpf.trim(),
        signatureDataUrl,
        authCode,
        signedAt,
        signerUserAgent: navigator.userAgent.slice(0, 180),
      };
      await updateDoc(doc(db, 'contratos', contract.id), payload);
      try {
        await addDoc(collection(db, 'activity_logs'), {
          type: 'contract_signed',
          clientName: signerName.trim(),
          eventTitle: contract.eventTitle || 'Contrato',
          message: `Contrato assinado digitalmente por ${signerName.trim()} (Código: ${authCode})`,
          timestamp: signedAt,
        });
      } catch (_) {}
      setContract((prev) => ({ ...prev, ...payload }));
    } catch (err) {
      console.error('[CONTRATO] Erro ao assinar:', err);
      alert('Não foi possível salvar a assinatura. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-stone-100 text-stone-600 text-sm">Carregando contrato...</div>;
  }

  if (!contract) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-100 p-6">
        <div className="bg-white border border-stone-200 rounded-xl p-8 max-w-md text-center space-y-2">
          <h1 className="text-lg font-bold text-stone-900">Contrato não encontrado</h1>
          <p className="text-sm text-stone-500">Verifique se o link está completo ou fale com a Wilkson Fotografias.</p>
        </div>
      </div>
    );
  }

  const isSigned = contract.status === 'assinado';

  return (
    <div className="min-h-screen bg-stone-100 py-8 px-4 print:bg-white print:p-0">
      <div className="max-w-3xl mx-auto bg-white border border-stone-200 rounded-xl shadow-sm p-6 sm:p-10 print:border-0 print:shadow-none">
        {/* Cabeçalho */}
        <div className="text-center border-b border-stone-200 pb-6 mb-6">
          <h1 className="text-2xl font-serif tracking-[0.2em] text-stone-900">WILKSON FOTOGRAFIAS</h1>
          <p className="text-[11px] uppercase tracking-[0.25em] text-stone-500 mt-1">
            Contrato de Prestação de Serviços Fotográficos · {contract.templateLabel || 'Serviços'}
          </p>
        </div>

        {/* Quadro Resumo */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-stone-50 border border-stone-200 rounded-lg p-4 text-xs mb-6">
          <div><span className="text-stone-500">Contratante:</span> <strong>{contract.clientName}</strong></div>
          <div><span className="text-stone-500">CPF:</span> <strong>{contract.clientCpf || 'A confirmar'}</strong></div>
          <div><span className="text-stone-500">Evento:</span> <strong>{contract.eventTitle}</strong></div>
          <div><span className="text-stone-500">Data:</span> <strong>{contract.eventDate || '-'}</strong></div>
          <div><span className="text-stone-500">Local:</span> <strong>{contract.eventLocation || '-'}</strong></div>
          <div><span className="text-stone-500">Valor Total:</span> <strong>{contract.totalValue || '-'}</strong></div>
          {contract.packageDesc && (
            <div className="sm:col-span-2"><span className="text-stone-500">Pacote:</span> <strong>{contract.packageDesc}</strong></div>
          )}
          {contract.paymentTerms && (
            <div className="sm:col-span-2"><span className="text-stone-500">Pagamento:</span> <strong>{contract.paymentTerms}</strong></div>
          )}
          {contract.notes && (
            <div className="sm:col-span-2"><span className="text-stone-500">Observações:</span> <strong>{contract.notes}</strong></div>
          )}
        </div>

        {/* Cláusulas */}
        <div className="text-sm text-stone-800 whitespace-pre-wrap leading-relaxed font-serif mb-8">
          {contract.clauses}
        </div>

        {/* Área de Assinatura */}
        {isSigned ? (
          <div className="border-t border-stone-200 pt-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-end">
              <div className="text-center">
                {contract.signatureDataUrl && (
                  <img src={contract.signatureDataUrl} alt="Assinatura do Contratante" className="h-24 mx-auto object-contain" />
                )}
                <div className="border-t border-stone-400 pt-2 text-xs">
                  <strong>{contract.clientName}</strong><br />
                  CPF: {contract.clientCpf} (CONTRATANTE)
                </div>
              </div>
              <div className="text-center">
                <div className="h-24 flex items-end justify-center pb-2 font-serif italic text-xl text-stone-700">
                  Wilkson Fotografias
                </div>
                <div className="border-t border-stone-400 pt-2 text-xs">
                  <strong>WILKSON FOTOGRAFIAS</strong><br />
                  CONTRATADA
                </div>
              </div>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3.5 text-[11px] text-emerald-900">
              <strong>✓ ASSINATURA ELETRÔNICA AUTENTICADA</strong><br />
              Código único: <span className="font-mono font-bold">{contract.authCode}</span> · Data/Hora: {new Date(contract.signedAt).toLocaleString('pt-BR')} · Conformidade MP 2.200-2/2001 e Lei 14.063/2020.
            </div>

            <div className="flex justify-center pt-2 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-6 py-2.5 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-xs font-bold uppercase tracking-wider"
              >
                🖨️ Salvar / Imprimir PDF Assinado
              </button>
            </div>
          </div>
        ) : (
          <div className="border-t border-stone-200 pt-6 space-y-4 print:hidden">
            <h2 className="text-sm font-bold uppercase tracking-wider text-stone-900">Assinatura Digital do Contratante</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                placeholder="Confirme seu nome completo *"
                className="px-3 py-2 border border-stone-300 rounded-lg text-sm"
              />
              <input
                value={signerCpf}
                onChange={(e) => setSignerCpf(e.target.value)}
                placeholder="Informe seu CPF *"
                className="px-3 py-2 border border-stone-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-stone-600">Desenhe sua assinatura abaixo (dedo ou mouse):</span>
                <button type="button" onClick={clearCanvas} className="text-xs text-red-600 hover:underline">Limpar</button>
              </div>
              <canvas
                ref={canvasRef}
                width={640}
                height={180}
                onMouseDown={startDraw}
                onMouseMove={moveDraw}
                onMouseUp={endDraw}
                onMouseLeave={endDraw}
                onTouchStart={startDraw}
                onTouchMove={moveDraw}
                onTouchEnd={endDraw}
                className="w-full h-40 border-2 border-dashed border-stone-300 rounded-lg bg-stone-50 touch-none cursor-crosshair"
              />
            </div>

            <label className="flex items-start gap-2 text-xs text-stone-700 cursor-pointer">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 accent-stone-900" />
              <span>Li e concordo integralmente com todas as cláusulas e condições deste contrato.</span>
            </label>

            <button
              type="button"
              disabled={submitting}
              onClick={handleSign}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold uppercase tracking-wider shadow-sm"
            >
              {submitting ? 'Registrando assinatura...' : '✓ Confirmar & Assinar Contrato'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
