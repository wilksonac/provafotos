import React, { useEffect, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getAdminAuthHeaders } from '../lib/authHeader';

const DEFAULT_CONFIG = {
  enabled: false,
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
  },
  lastRunAt: '',
  lastRunSummary: '',
};

const RULE_META = [
  { key: 'stale_gallery', title: 'Galeria aberta sem seleção', dayField: 'daysAfterCreated', dayLabel: 'Enviar após (dias):' },
  { key: 'expiring_gallery', title: 'Galeria perto de expirar', dayField: 'daysBeforeExpire', dayLabel: 'Avisar faltando (dias):' },
  { key: 'pending_extras', title: 'Fotos extras sem pagamento', dayField: 'daysAfterSelection', dayLabel: 'Lembrar após (dias):' },
];

export default function EmailRemindersAdminTab({ onNotify }) {
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [simResult, setSimResult] = useState(null);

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
            rules: {
              stale_gallery: { ...DEFAULT_CONFIG.rules.stale_gallery, ...(data.rules?.stale_gallery || {}) },
              expiring_gallery: { ...DEFAULT_CONFIG.rules.expiring_gallery, ...(data.rules?.expiring_gallery || {}) },
              pending_extras: { ...DEFAULT_CONFIG.rules.pending_extras, ...(data.rules?.pending_extras || {}) },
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
          ? 'Lembretes automáticos ATIVADOS e salvos!'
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

  if (loading) {
    return <div className="p-8 text-center text-sm text-stone-500">Carregando configurações de e-mails automáticos...</div>;
  }

  return (
    <div className="space-y-6">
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
              ? 'O sistema verifica automaticamente 1x por dia (às 09h) e envia lembretes apenas para quem ainda não recebeu.'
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
        {RULE_META.map(({ key, title, dayField, dayLabel }) => {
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
                    max={60}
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
                  Mensagem (variáveis: {'{{nome}}'}, {'{{evento}}'}, {'{{dias_restantes}}'})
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
