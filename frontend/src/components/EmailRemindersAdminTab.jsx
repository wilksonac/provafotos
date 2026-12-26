import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getAdminAuthHeaders } from '../lib/authHeader';
import { getLinkedClientsForEvent, getNextAnnualOccurrence } from '../lib/annualEvents';

const DEFAULT_WA_PROMO_TEMPLATE =
  'Olá {{nome}}! Tudo bem? 🎉\n\nVi aqui que faltam cerca de {{dias_restantes}} dia(s) para a data de {{evento}} ({{data_evento}})! Como você já é nosso cliente especial, preparamos uma condição promocional para registrar esse momento novamente este ano.\n\nQuer que eu te passe os detalhes para garantir a data?';

const DEFAULT_CONFIG = {
  enabled: false,
  annualWhatsappTemplate: DEFAULT_WA_PROMO_TEMPLATE,
  rules: {
    stale_gallery: {
      enabled: true,
      daysAfterCreated: 5,
      subject: 'Suas fotos estão esperando sua seleção — {{evento}}',
      body: 'Olá {{nome}},\n\nNotamos que a galeria "{{evento}}" já está disponível há alguns dias. Acesse pelo botão abaixo para escolher suas fotos favoritas com calma!',
    },
    expiring_gallery: {
      enabled: true,
      daysBeforeExpire: 3,
      subject: 'Últimos dias para escolher suas fotos — {{evento}}',
      body: 'Olá {{nome}},\n\nA galeria "{{evento}}" encerra em {{dias_restantes}} dia(s). Finalize sua seleção pelo link abaixo para garantirmos a entrega no prazo!',
    },
    pending_extras: {
      enabled: true,
      daysAfterSelection: 2,
      subject: 'Falta só confirmar suas fotos extras — {{evento}}',
      body: 'Olá {{nome}},\n\nRecebemos sua seleção de "{{evento}}"! Para iniciarmos a edição das fotos extras escolhidas, basta concluir o pagamento pelo link da sua galeria abaixo.',
    },
    annual_event_promo: {
      enabled: true,
      daysBeforeEvent: 30,
      subject: 'Condição especial para a nova edição de {{evento}}!',
      body: 'Olá {{nome}},\n\nFaltam cerca de {{dias_restantes}} dia(s) para a data de "{{evento}}" ({{data_evento}})! Como você já é nosso cliente especial, preparamos uma condição promocional para fotografar esse momento novamente este ano.\n\nResponda este e-mail ou chame no WhatsApp para garantir sua data!',
    },
  },
  lastRunAt: '',
  lastRunSummary: '',
};

const RULE_META = [
  { key: 'stale_gallery', title: 'Galeria aberta sem seleção', dayField: 'daysAfterCreated', dayLabel: 'Enviar após (dias):', maxDays: 60 },
  { key: 'expiring_gallery', title: 'Galeria perto de expirar', dayField: 'daysBeforeExpire', dayLabel: 'Avisar faltando (dias):', maxDays: 60 },
  { key: 'pending_extras', title: 'Fotos extras sem pagamento', dayField: 'daysAfterSelection', dayLabel: 'Lembrar após (dias):', maxDays: 60 },
  { key: 'annual_event_promo', title: '🔁 Evento recorrente anual (Promoção)', dayField: 'daysBeforeEvent', dayLabel: 'Avisar faltando (dias):', maxDays: 90 },
];

function renderPromoVars(tpl, vars) {
  return String(tpl || '')
    .replace(/\{\{nome\}\}/gi, vars.nome || 'Cliente')
    .replace(/\{\{evento\}\}/gi, vars.evento || 'seu evento')
    .replace(/\{\{dias_restantes\}\}/gi, String(vars.dias_restantes ?? ''))
    .replace(/\{\{data_evento\}\}/gi, String(vars.data_evento || ''));
}

export default function EmailRemindersAdminTab({
  onNotify,
  eventos = [],
  clientes = [],
  onUpdateEvento,
  onOpenWhatsApp,
}) {
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [simResult, setSimResult] = useState(null);
  const [annualFilter, setAnnualFilter] = useState('window'); // 'window' | 'all'
  const [showWaTemplateEditor, setShowWaTemplateEditor] = useState(false);
  const [bulkMarking, setBulkMarking] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'configuracoes', 'email_reminders'));
        if (active && snap.exists()) {
          const data = snap.data() || {};
          setConfig({
            ...DEFAULT_CONFIG,
            ...data,
            annualWhatsappTemplate: data.annualWhatsappTemplate || DEFAULT_WA_PROMO_TEMPLATE,
            rules: {
              stale_gallery: { ...DEFAULT_CONFIG.rules.stale_gallery, ...(data.rules?.stale_gallery || {}) },
              expiring_gallery: { ...DEFAULT_CONFIG.rules.expiring_gallery, ...(data.rules?.expiring_gallery || {}) },
              pending_extras: { ...DEFAULT_CONFIG.rules.pending_extras, ...(data.rules?.pending_extras || {}) },
              annual_event_promo: { ...DEFAULT_CONFIG.rules.annual_event_promo, ...(data.rules?.annual_event_promo || {}) },
            },
          });
        }
      } catch (err) {
        console.error('[REMINDERS] Erro ao carregar config:', err);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const promoWindowDays = Number(config.rules?.annual_event_promo?.daysBeforeEvent) || 30;

  const annualItems = useMemo(() => {
    const now = new Date();
    const list = [];
    for (const ev of eventos) {
      if (!ev || ev.oculto || !ev.evento_anual) continue;
      const occ = getNextAnnualOccurrence(ev, now);
      if (!occ) continue;
      const linkedClients = getLinkedClientsForEvent(ev, clientes);
      const dismissed = Boolean(ev.promo_anual_dispensada && ev.promo_anual_dispensada[String(occ.targetYear)]);
      list.push({
        evento: ev,
        occ,
        linkedClients,
        dismissed,
        inWindow: occ.daysUntil >= 0 && occ.daysUntil <= promoWindowDays,
      });
    }
    list.sort((a, b) => a.occ.daysUntil - b.occ.daysUntil);
    return list;
  }, [eventos, clientes, promoWindowDays]);

  const inWindowItems = useMemo(
    () => annualItems.filter((item) => item.inWindow),
    [annualItems]
  );

  const visibleAnnualItems = annualFilter === 'window' ? inWindowItems : annualItems;

  const unmarkedInfantilEvents = useMemo(
    () =>
      eventos.filter(
        (ev) =>
          ev &&
          !ev.oculto &&
          !ev.evento_anual &&
          String(ev.tipo_galeria || '').toLowerCase().trim() === 'infantil'
      ),
    [eventos]
  );

  const handleSave = async (nextConfig = config) => {
    setSaving(true);
    try {
      await setDoc(doc(db, 'configuracoes', 'email_reminders'), {
        ...nextConfig,
        updatedAt: new Date().toISOString(),
      }, { merge: true });
      setConfig(nextConfig);
      onNotify?.(
        nextConfig.enabled
          ? 'Configurações salvas (envio automático ATIVADO)!'
          : 'Configurações salvas (envio automático DESATIVADO).'
      );
    } catch (err) {
      console.error(err);
      onNotify?.('Erro ao salvar configurações de lembretes.');
    } finally {
      setSaving(false);
    }
  };

  const toggleMaster = () => {
    const next = { ...config, enabled: !config.enabled };
    handleSave(next);
  };

  const updateRule = (ruleKey, field, value) => {
    setConfig((prev) => ({
      ...prev,
      rules: {
        ...prev.rules,
        [ruleKey]: { ...prev.rules[ruleKey], [field]: value },
      },
    }));
  };

  const runCheck = async (dryRun) => {
    setRunning(true);
    setSimResult(null);
    try {
      const headers = await getAdminAuthHeaders();
      const res = await fetch('/api/cron-reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ dryRun }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha ao executar lembretes');
      setSimResult(data);
      if (dryRun) {
        onNotify?.(`Simulação concluída: ${data.candidatesCount || 0} cliente(s) elegível(is) hoje.`);
      } else {
        onNotify?.(`Disparo concluído: ${(data.sent || []).length} e-mail(s) enviado(s).`);
      }
    } catch (err) {
      onNotify?.(`Erro: ${err.message}`);
    } finally {
      setRunning(false);
    }
  };

  const handleSendWhatsAppPromo = async (item, client) => {
    const firstName = String(client?.nome || 'Cliente').trim().split(/\s+/)[0] || 'Cliente';
    const text = renderPromoVars(config.annualWhatsappTemplate || DEFAULT_WA_PROMO_TEMPLATE, {
      nome: firstName,
      evento: item.evento.titulo || 'seu evento',
      dias_restantes: item.occ.daysUntil,
      data_evento: item.occ.formattedDate,
    });

    if (onOpenWhatsApp) {
      onOpenWhatsApp({ phone: client?.telefone || '', text });
    } else {
      const digits = String(client?.telefone || '').replace(/\D/g, '');
      const url = `https://api.whatsapp.com/send?phone=${digits ? `55${digits.replace(/^55/, '')}` : ''}&text=${encodeURIComponent(text)}`;
      window.open(url, '_blank');
    }

    if (onUpdateEvento && client?.id) {
      const key = `annual_promo_wa_${item.occ.targetYear}_${client.id}`;
      const prevSent = (item.evento.lembretes_enviados && typeof item.evento.lembretes_enviados === 'object')
        ? item.evento.lembretes_enviados
        : {};
      try {
        await onUpdateEvento(item.evento.id, {
          lembretes_enviados: {
            ...prevSent,
            [key]: new Date().toISOString(),
          },
        });
        onNotify?.(`WhatsApp aberto e marcado como enviado em ${item.occ.targetYear} para ${client.nome}.`);
      } catch (err) {
        console.error('[ANNUAL-PROMO] Erro ao registrar envio WA:', err);
      }
    }
  };

  const handleToggleDismissYear = async (item) => {
    if (!onUpdateEvento) return;
    const yearKey = String(item.occ.targetYear);
    const prev = (item.evento.promo_anual_dispensada && typeof item.evento.promo_anual_dispensada === 'object')
      ? item.evento.promo_anual_dispensada
      : {};
    const nextVal = !item.dismissed;
    try {
      await onUpdateEvento(item.evento.id, {
        promo_anual_dispensada: {
          ...prev,
          [yearKey]: nextVal,
        },
      });
      onNotify?.(
        nextVal
          ? `"${item.evento.titulo}" dispensado para ${yearKey} (voltará a avisar em ${item.occ.targetYear + 1}).`
          : `"${item.evento.titulo}" reativado para promoções em ${yearKey}.`
      );
    } catch (err) {
      console.error(err);
      onNotify?.('Erro ao atualizar status da promoção anual.');
    }
  };

  const handleBulkEnableInfantil = async () => {
    if (!onUpdateEvento || unmarkedInfantilEvents.length === 0) return;
    if (!window.confirm(`Ativar "Evento recorrente anual" nas ${unmarkedInfantilEvents.length} galeria(s) da categoria Infantil?`)) {
      return;
    }
    setBulkMarking(true);
    try {
      for (const ev of unmarkedInfantilEvents) {
        await onUpdateEvento(ev.id, { evento_anual: true });
      }
      onNotify?.(`${unmarkedInfantilEvents.length} galeria(s) Infantil marcada(s) como evento recorrente anual!`);
    } catch (err) {
      console.error(err);
      onNotify?.('Erro ao marcar galerias infantis em lote.');
    } finally {
      setBulkMarking(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-sm text-stone-500">Carregando configurações de e-mails e promoções...</div>;
  }

  return (
    <div className="space-y-6">
      {/* OPORTUNIDADES DE EVENTOS RECORRENTES ANUAIS */}
      <div className="bg-white border border-rose-200 rounded-xl p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-150 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base">🔁</span>
              <h3 className="text-base font-bold text-stone-900">
                Promoções de Eventos Recorrentes Anuais
              </h3>
            </div>
            <p className="text-xs text-stone-600 mt-0.5">
              Galerias marcadas como recorrentes (ex.: festas infantis, aniversários, eventos anuais). Acione pelo WhatsApp em 1 clique ou deixe o e-mail automático avisar faltando {promoWindowDays} dias.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex bg-stone-100 p-0.5 rounded-lg border border-stone-200 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setAnnualFilter('window')}
                className={`px-3 py-1 rounded-md transition-all ${
                  annualFilter === 'window'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Na janela (≤ {promoWindowDays}d) · {inWindowItems.length}
              </button>
              <button
                type="button"
                onClick={() => setAnnualFilter('all')}
                className={`px-3 py-1 rounded-md transition-all ${
                  annualFilter === 'all'
                    ? 'bg-stone-900 text-white shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Todos · {annualItems.length}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowWaTemplateEditor((v) => !v)}
              className="px-3 py-1.5 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 text-[11px] font-bold text-stone-700"
            >
              {showWaTemplateEditor ? 'Fechar Texto WhatsApp' : '✏️ Texto WhatsApp'}
            </button>
          </div>
        </div>

        {/* Sugestão para marcar galerias Infantis antigas em 1 clique */}
        {unmarkedInfantilEvents.length > 0 && onUpdateEvento && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs">
            <span className="text-amber-900">
              <strong>💡 Dica:</strong> Você tem <strong>{unmarkedInfantilEvents.length}</strong> galeria(s) da categoria <strong>Infantil</strong> sem recorrência anual ativada.
            </span>
            <button
              type="button"
              disabled={bulkMarking}
              onClick={handleBulkEnableInfantil}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] uppercase tracking-wider shrink-0 disabled:opacity-50"
            >
              {bulkMarking ? 'Ativando...' : 'Ativar em todas as Infantis'}
            </button>
          </div>
        )}

        {/* Editor de mensagem padrão do WhatsApp */}
        {showWaTemplateEditor && (
          <div className="p-3.5 rounded-lg bg-emerald-50/60 border border-emerald-200 space-y-2">
            <label className="block text-[11px] font-bold text-emerald-900 uppercase tracking-wider">
              Mensagem Padrão de Promoção (WhatsApp) — variáveis: {'{{nome}}'}, {'{{evento}}'}, {'{{dias_restantes}}'}, {'{{data_evento}}'}
            </label>
            <textarea
              rows={4}
              value={config.annualWhatsappTemplate || ''}
              onChange={(e) => setConfig((prev) => ({ ...prev, annualWhatsappTemplate: e.target.value }))}
              className="w-full px-3 py-2 border border-emerald-300 rounded-lg text-sm bg-white"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(config)}
                className="px-4 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold uppercase tracking-wider"
              >
                {saving ? 'Salvando...' : 'Salvar Mensagem WhatsApp'}
              </button>
            </div>
          </div>
        )}

        {/* Lista de oportunidades */}
        {visibleAnnualItems.length === 0 ? (
          <div className="p-5 text-center rounded-lg bg-stone-50 border border-stone-200/70 text-xs text-stone-500">
            {annualFilter === 'window'
              ? `Nenhum evento recorrente nos próximos ${promoWindowDays} dias. Marque galerias como "Evento recorrente anual" ou clique em "Todos" para ver a agenda anual.`
              : 'Nenhuma galeria marcada como evento recorrente anual ainda. Ao criar ou editar uma galeria, marque a opção "Evento recorrente anual".'}
          </div>
        ) : (
          <div className="space-y-3">
            {visibleAnnualItems.map((item) => {
              const { evento, occ, linkedClients, dismissed, inWindow } = item;
              const sentMap = (evento.lembretes_enviados && typeof evento.lembretes_enviados === 'object')
                ? evento.lembretes_enviados
                : {};
              return (
                <div
                  key={evento.id}
                  className={`p-3.5 rounded-lg border transition-all space-y-2.5 ${
                    dismissed
                      ? 'bg-stone-50 border-stone-200 opacity-70'
                      : inWindow
                        ? 'bg-rose-50/40 border-rose-200'
                        : 'bg-white border-stone-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-stone-900">{evento.titulo}</span>
                      {evento.tipo_galeria && (
                        <span className="px-2 py-0.5 rounded bg-stone-100 border border-stone-200 text-[10px] font-bold uppercase text-stone-700">
                          {evento.tipo_galeria}
                        </span>
                      )}
                      {evento.arquivado && (
                        <span className="px-2 py-0.5 rounded bg-stone-200/70 text-[10px] font-bold uppercase text-stone-600">
                          Arquivada
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          dismissed
                            ? 'bg-stone-200 text-stone-700'
                            : inWindow
                              ? 'bg-rose-600 text-white'
                              : 'bg-stone-100 text-stone-700 border border-stone-200'
                        }`}
                      >
                        {occ.daysUntil === 0
                          ? `Hoje (${occ.formattedDate})`
                          : `Faltam ${occ.daysUntil} dia(s) · ${occ.formattedDate}`}
                      </span>
                    </div>

                    {onUpdateEvento && (
                      <button
                        type="button"
                        onClick={() => handleToggleDismissYear(item)}
                        className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider border transition-colors ${
                          dismissed
                            ? 'bg-white border-stone-300 text-stone-700 hover:bg-stone-100'
                            : 'bg-white border-stone-200 text-stone-600 hover:border-stone-400 hover:text-stone-900'
                        }`}
                      >
                        {dismissed ? `↺ Reativar ${occ.targetYear}` : `✓ Já fechou / Dispensar ${occ.targetYear}`}
                      </button>
                    )}
                  </div>

                  {linkedClients.length === 0 ? (
                    <p className="text-[11px] text-stone-500">
                      Nenhum cliente vinculado a esta galeria ainda.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {linkedClients.map((client) => {
                        const emailSentAt = sentMap[`annual_promo_${occ.targetYear}_${client.id}`];
                        const waSentAt = sentMap[`annual_promo_wa_${occ.targetYear}_${client.id}`];
                        return (
                          <div
                            key={client.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-white border border-stone-200/80 text-xs"
                          >
                            <div className="space-y-0.5">
                              <div className="font-semibold text-stone-900">{client.nome}</div>
                              <div className="text-[11px] text-stone-500 flex flex-wrap items-center gap-2">
                                {client.telefone && <span>📱 {client.telefone}</span>}
                                {client.email && <span>✉️ {client.email}</span>}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {emailSentAt && (
                                <span
                                  className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-800 text-[10px] font-bold"
                                  title={`Enviado em ${new Date(emailSentAt).toLocaleString('pt-BR')}`}
                                >
                                  ✉️ E-mail {occ.targetYear}
                                </span>
                              )}
                              {waSentAt && (
                                <span
                                  className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold"
                                  title={`Enviado em ${new Date(waSentAt).toLocaleString('pt-BR')}`}
                                >
                                  ✓ WhatsApp {occ.targetYear}
                                </span>
                              )}
                              <button
                                type="button"
                                disabled={!client.telefone}
                                onClick={() => handleSendWhatsAppPromo(item, client)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-2xs"
                                title={client.telefone ? 'Abrir WhatsApp com mensagem promocional pronta' : 'Cliente sem telefone cadastrado'}
                              >
                                <span>💬</span> {waSentAt ? 'Reenviar WhatsApp' : 'Enviar Promoção'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* CHAVE MESTRE */}
      <div className={`p-5 rounded-xl border-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
        config.enabled
          ? 'bg-emerald-50/70 border-emerald-400'
          : 'bg-stone-50 border-stone-300'
      }`}>
        <div>
          <div className="flex items-center gap-2">
            <span className={`inline-block w-3 h-3 rounded-full ${config.enabled ? 'bg-emerald-500' : 'bg-stone-400'}`} />
            <h3 className="text-base font-bold text-stone-900">
              E-mails Automáticos (Brevo): {config.enabled ? 'ATIVADOS' : 'DESATIVADOS'}
            </h3>
          </div>
          <p className="text-xs text-stone-600 mt-1">
            {config.enabled
              ? 'O sistema verifica automaticamente 1x por dia (às 09h) e envia lembretes e promoções anuais apenas para quem ainda não recebeu.'
              : 'Chave mestre desligada: nenhum e-mail automático será enviado até você ativar.'}
          </p>
          {config.lastRunAt && (
            <p className="text-[11px] text-stone-500 mt-1">
              Última execução: {new Date(config.lastRunAt).toLocaleString('pt-BR')} — {config.lastRunSummary}
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={toggleMaster}
          className={`px-5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all shadow-sm ${
            config.enabled
              ? 'bg-red-600 hover:bg-red-700 text-white'
              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
          }`}
        >
          {config.enabled ? 'Desativar Tudo' : 'Ativar Envio Automático'}
        </button>
      </div>

      {/* REGRAS */}
      <div className="grid grid-cols-1 gap-4">
        {RULE_META.map(({ key, title, dayField, dayLabel, maxDays }) => {
          const rule = config.rules[key] || {};
          return (
            <div key={key} className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(rule.enabled)}
                    onChange={(e) => updateRule(key, 'enabled', e.target.checked)}
                    className="w-4 h-4 accent-stone-900"
                  />
                  <span className="font-bold text-sm text-stone-900">{title}</span>
                </label>
                <div className="flex items-center gap-2 text-xs text-stone-600">
                  <span>{dayLabel}</span>
                  <input
                    type="number"
                    min={1}
                    max={maxDays || 60}
                    value={rule[dayField] ?? 3}
                    onChange={(e) => updateRule(key, dayField, Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-16 px-2 py-1 border border-stone-300 rounded text-center font-bold text-stone-900"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-500 uppercase mb-1">Assunto do E-mail</label>
                <input
                  type="text"
                  value={rule.subject || ''}
                  onChange={(e) => updateRule(key, 'subject', e.target.value)}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-500 uppercase mb-1">
                  Mensagem (variáveis: {'{{nome}}'}, {'{{evento}}'}, {'{{dias_restantes}}'}{key === 'annual_event_promo' ? ', {{data_evento}}' : ''})
                </label>
                <textarea
                  rows={3}
                  value={rule.body || ''}
                  onChange={(e) => updateRule(key, 'body', e.target.value)}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm"
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* AÇÕES */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSave(config)}
          className="px-5 py-2.5 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-xs font-bold uppercase tracking-wider"
        >
          {saving ? 'Salvando...' : 'Salvar Regras'}
        </button>
        <button
          type="button"
          disabled={running}
          onClick={() => runCheck(true)}
          className="px-4 py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-xs font-bold uppercase tracking-wider"
        >
          {running ? 'Verificando...' : '🔍 Simular Hoje (sem enviar)'}
        </button>
        <button
          type="button"
          disabled={running || !config.enabled}
          onClick={() => {
            if (window.confirm('Disparar agora os e-mails pendentes pela Brevo?')) runCheck(false);
          }}
          className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-lg text-xs font-bold uppercase tracking-wider"
        >
          ✉️ Disparar Pendentes Agora
        </button>
      </div>

      {simResult && (
        <div className="bg-stone-50 border border-stone-200 rounded-xl p-4 text-xs space-y-2">
          <div className="font-bold text-stone-800">
            {simResult.dryRun
              ? `Resultado da Simulação (${simResult.candidatesCount} elegível(is) hoje):`
              : `Envio Concluído: ${(simResult.sent || []).length} enviado(s), ${(simResult.errors || []).length} erro(s)`}
          </div>
          {simResult.dryRun && (simResult.candidates || []).length === 0 && (
            <div className="text-stone-500">Nenhum cliente pendente se encaixa nas regras hoje.</div>
          )}
          {simResult.dryRun && (simResult.candidates || []).map((c, idx) => (
            <div key={idx} className="p-2 bg-white border border-stone-200 rounded flex flex-wrap justify-between gap-2">
              <span><strong>{c.clientName}</strong> ({c.email}) — {c.eventTitle}</span>
              <span className="text-stone-500">{c.subject}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
