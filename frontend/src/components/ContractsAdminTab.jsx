import React, { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, orderBy, query, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

const TEMPLATES = {
  casamento: {
    label: 'Casamento',
    clauses: `CLÁUSULA 1ª — DO OBJETO
O presente contrato tem por objeto a prestação de serviços fotográficos pela CONTRATADA (WILKSON FOTOGRAFIAS) para cobertura completa do evento especificado acima, incluindo preparação, cerimônia e recepção conforme pacote acordado.

CLÁUSULA 2ª — DO PRAZO E ENTREGA
As fotos em baixa resolução para seleção serão disponibilizadas no sistema online PROVA_FOTOS em até 10 dias úteis após o evento. Após a seleção finalizada pelo(a) CONTRATANTE, as fotos tratadas em alta resolução serão entregues em até 30 dias úteis.

CLÁUSULA 3ª — DO VALOR E PAGAMENTO
O valor total dos serviços e a forma de pagamento seguem o descrito no quadro resumo deste contrato. O sinal garante a reserva exclusiva da data na agenda da CONTRATADA e não é reembolsável em caso de desistência unilateral.

CLÁUSULA 4ª — DOS DIREITOS AUTORAIS E USO DE IMAGEM
O(A) CONTRATANTE autoriza a CONTRATADA a utilizar imagens selecionadas do evento em seu portfólio, site oficial e redes sociais para fins de divulgação artística, respeitando sempre a dignidade e privacidade dos envolvidos.`,
  },
  quinze_anos: {
    label: '15 Anos / Aniversário',
    clauses: `CLÁUSULA 1ª — DO OBJETO
Prestação de serviços de cobertura fotográfica do evento de aniversário/15 anos especificado no cabeçalho, realizada pela equipe WILKSON FOTOGRAFIAS.

CLÁUSULA 2ª — SELEÇÃO E ENTREGA
A galeria online para seleção será enviada em até 7 dias úteis após o evento. As fotos finais tratadas serão entregues em até 20 dias úteis após a conclusão da seleção. Fotos extras escolhidas além do pacote serão cobradas conforme tabela vigente na galeria.

CLÁUSULA 3ª — PAGAMENTO E RESERVA
A reserva da data é confirmada mediante o pagamento do sinal acordado, devendo o saldo restante ser quitado até a data combinada neste contrato.

CLÁUSULA 4ª — DIREITOS AUTORAIS
Fica autorizada a exibição de fotografias do evento no portfólio profissional da CONTRATADA, salvo solicitação expressa em contrário por escrito.`,
  },
  ensaio: {
    label: 'Ensaio Fotográfico',
    clauses: `CLÁUSULA 1ª — DO OBJETO
Realização de ensaio fotográfico profissional conforme pacote, data e local definidos no quadro resumo deste contrato.

CLÁUSULA 2ª — SELEÇÃO, EXTRAS E ENTREGA
O link da galeria online de prova será enviado em até 5 dias úteis após o ensaio. Após a escolha das fotos incluídas no pacote (e eventuais fotos extras), a entrega das imagens editadas em alta resolução ocorrerá em até 15 dias úteis.

CLÁUSULA 3ª — REAGENDAMENTO
Em caso de chuva (ensaios externos) ou imprevisto justificado com aviso prévio de 48h, o ensaio poderá ser reagendado sem custo adicional conforme disponibilidade de agenda.`,
  },
  formatura: {
    label: 'Formatura / Evento Escolar',
    clauses: `CLÁUSULA 1ª — DO OBJETO
Prestação de serviços fotográficos para cobertura de formatura/evento escolar conforme pacote contratado pelo(a) responsável/formando(a).

CLÁUSULA 2ª — SELEÇÃO E ÁLBUM
As fotografias serão disponibilizadas em galeria individual/turma para seleção online. Caso o pacote inclua álbum impresso, a diagramação será enviada para aprovação antes do envio à gráfica.

CLÁUSULA 3ª — PAGAMENTO
Os valores e condições de parcelamento seguem o acordado no quadro resumo deste documento.`,
  },
};

function makeSlug(name) {
  const base = String(name || 'contrato')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${base || 'contrato'}-${rand}`;
}

export default function ContractsAdminTab({ onNotify }) {
  const [contracts, setContracts] = useState([]);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    templateKey: 'casamento',
    clientName: '',
    clientCpf: '',
    clientPhone: '',
    clientEmail: '',
    eventTitle: '',
    eventDate: '',
    eventLocation: '',
    packageDesc: '',
    totalValue: '',
    paymentTerms: '30% na assinatura e saldo até 7 dias antes do evento',
    clauses: TEMPLATES.casamento.clauses,
  });

  useEffect(() => {
    const q = query(collection(db, 'contratos'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(q, (snap) => {
      setContracts(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    }, (err) => {
      console.error('[CONTRATOS] Erro ao ouvir contratos:', err);
    });
    return () => unsub();
  }, []);

  const handleTemplateChange = (key) => {
    setForm((prev) => ({
      ...prev,
      templateKey: key,
      clauses: TEMPLATES[key]?.clauses || prev.clauses,
    }));
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.clientName.trim() || !form.eventTitle.trim()) {
      onNotify?.('Preencha pelo menos o nome do cliente e o título do evento.');
      return;
    }
    setSaving(true);
    try {
      const slug = makeSlug(`${form.clientName}-${form.eventTitle}`);
      await setDoc(doc(db, 'contratos', slug), {
        slug,
        templateKey: form.templateKey,
        templateLabel: TEMPLATES[form.templateKey]?.label || 'Contrato',
        clientName: form.clientName.trim(),
        clientCpf: form.clientCpf.trim(),
        clientPhone: form.clientPhone.trim(),
        clientEmail: form.clientEmail.trim(),
        eventTitle: form.eventTitle.trim(),
        eventDate: form.eventDate.trim(),
        eventLocation: form.eventLocation.trim(),
        packageDesc: form.packageDesc.trim(),
        totalValue: form.totalValue.trim(),
        paymentTerms: form.paymentTerms.trim(),
        clauses: form.clauses,
        status: 'pendente',
        createdAt: new Date().toISOString(),
      });
      setShowForm(false);
      setForm({
        templateKey: 'casamento',
        clientName: '',
        clientCpf: '',
        clientPhone: '',
        clientEmail: '',
        eventTitle: '',
        eventDate: '',
        eventLocation: '',
        packageDesc: '',
        totalValue: '',
        paymentTerms: '30% na assinatura e saldo até 7 dias antes do evento',
        clauses: TEMPLATES.casamento.clauses,
      });
      onNotify?.('Contrato criado! Copie o link ou envie pelo WhatsApp para o cliente assinar.');
    } catch (err) {
      console.error(err);
      onNotify?.('Erro ao salvar contrato.');
    } finally {
      setSaving(false);
    }
  };

  const getContractUrl = (slug) => `${window.location.origin}/?contrato=${encodeURIComponent(slug)}`;

  const copyLink = async (slug) => {
    const url = getContractUrl(slug);
    await navigator.clipboard.writeText(url);
    onNotify?.('Link de assinatura copiado!');
  };

  const sendWhatsApp = (c) => {
    const phone = String(c.clientPhone || '').replace(/\D/g, '');
    const fullPhone = phone.length === 10 || phone.length === 11 ? `55${phone}` : phone;
    const url = getContractUrl(c.slug || c.id);
    const msg = `Olá ${c.clientName}! Segue o link do seu contrato fotográfico (${c.eventTitle}) para leitura e assinatura digital pelo celular:\n\n${url}\n\nQualquer dúvida estou à disposição! — Wilkson Fotografias`;
    window.open(`https://wa.me/${fullPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const handleDelete = async (c) => {
    if (!window.confirm(`Excluir o contrato de "${c.clientName}"?`)) return;
    await deleteDoc(doc(db, 'contratos', c.id));
    onNotify?.('Contrato excluído.');
  };

  const filtered = contracts.filter((c) => {
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      String(c.clientName || '').toLowerCase().includes(q) ||
      String(c.eventTitle || '').toLowerCase().includes(q) ||
      String(c.status || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-stone-900">Contratos & Assinatura Digital</h3>
          <p className="text-xs text-stone-500">Crie contratos com link para o cliente assinar pelo celular com carimbo eletrônico e PDF.</p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="px-4 py-2.5 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-xs font-bold uppercase tracking-wider"
        >
          {showForm ? 'Fechar Formulário' : '+ Novo Contrato'}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="bg-white border border-stone-200 rounded-xl p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap gap-2">
            {Object.entries(TEMPLATES).map(([key, tpl]) => (
              <button
                key={key}
                type="button"
                onClick={() => handleTemplateChange(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                  form.templateKey === key
                    ? 'bg-stone-900 text-white border-stone-900'
                    : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                }`}
              >
                Modelo: {tpl.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <input required placeholder="Nome completo do cliente *" value={form.clientName} onChange={(e) => setForm({ ...form, clientName: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
            <input placeholder="CPF do cliente (opcional — cliente pode preencher)" value={form.clientCpf} onChange={(e) => setForm({ ...form, clientCpf: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
            <input placeholder="WhatsApp (com DDD)" value={form.clientPhone} onChange={(e) => setForm({ ...form, clientPhone: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
            <input placeholder="E-mail do cliente" value={form.clientEmail} onChange={(e) => setForm({ ...form, clientEmail: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
            <input required placeholder="Evento / Título (ex: Casamento Maria e João) *" value={form.eventTitle} onChange={(e) => setForm({ ...form, eventTitle: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
            <input placeholder="Data do evento (ex: 20/12/2026)" value={form.eventDate} onChange={(e) => setForm({ ...form, eventDate: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
            <input placeholder="Local do evento" value={form.eventLocation} onChange={(e) => setForm({ ...form, eventLocation: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
            <input placeholder="Valor total (ex: R$ 3.500,00)" value={form.totalValue} onChange={(e) => setForm({ ...form, totalValue: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
            <input placeholder="Pacote (ex: Cobertura completa + Álbum 30x30)" value={form.packageDesc} onChange={(e) => setForm({ ...form, packageDesc: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
          </div>

          <input
            placeholder="Forma de pagamento"
            value={form.paymentTerms}
            onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
            className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
          />

          <div>
            <label className="block text-[11px] font-bold uppercase text-stone-500 mb-1">Cláusulas do Contrato (editáveis)</label>
            <textarea
              rows={8}
              value={form.clauses}
              onChange={(e) => setForm({ ...form, clauses: e.target.value })}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono leading-relaxed"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 border border-stone-300 rounded-lg text-xs font-bold">Cancelar</button>
            <button type="submit" disabled={saving} className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold uppercase tracking-wider">
              {saving ? 'Gerando...' : 'Gerar Contrato & Link'}
            </button>
          </div>
        </form>
      )}

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Buscar contrato por cliente, evento ou status..."
        className="w-full max-w-md px-3 py-2 border border-stone-300 rounded-lg text-sm bg-white"
      />

      <div className="space-y-3">
        {filtered.length === 0 && (
          <div className="p-8 text-center text-sm text-stone-500 bg-white border border-stone-200 rounded-xl">
            Nenhum contrato cadastrado ainda. Clique em <strong>+ Novo Contrato</strong> para criar o primeiro.
          </div>
        )}
        {filtered.map((c) => {
          const isSigned = c.status === 'assinado';
          return (
            <div key={c.id} className="bg-white border border-stone-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-stone-900">{c.clientName}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    isSigned ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  }`}>
                    {isSigned ? 'Assinado' : 'Aguardando Assinatura'}
                  </span>
                  <span className="text-[11px] text-stone-500">{c.templateLabel}</span>
                </div>
                <div className="text-xs text-stone-600">
                  <strong>{c.eventTitle}</strong> {c.eventDate ? `· ${c.eventDate}` : ''} {c.totalValue ? `· ${c.totalValue}` : ''}
                </div>
                {isSigned && c.signedAt && (
                  <div className="text-[11px] text-emerald-700">
                    Assinado em {new Date(c.signedAt).toLocaleString('pt-BR')} · Código: <span className="font-mono">{c.authCode}</span>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => copyLink(c.slug || c.id)} className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-800 rounded-lg text-xs font-semibold">
                  🔗 Link
                </button>
                <button type="button" onClick={() => sendWhatsApp(c)} className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold">
                  📲 WhatsApp
                </button>
                <a
                  href={getContractUrl(c.slug || c.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-xs font-semibold"
                >
                  📄 Abrir / PDF
                </a>
                <button type="button" onClick={() => handleDelete(c)} className="px-2.5 py-1.5 text-red-600 hover:bg-red-50 rounded-lg text-xs font-semibold">
                  🗑️
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
