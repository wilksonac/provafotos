import React, { useState } from 'react';
import { testOfficialWhatsApp } from '../lib/whatsappApi';

const TEMPLATE_GUIDES = [
  {
    key: 'wa_tpl_convite',
    defaultName: 'convite_galeria',
    category: 'Utilidade (Utility)',
    title: '1. Convite / Link da Galeria (Enviado ao Cliente)',
    body: 'Olá {{1}}! Suas fotos de {{2}} já estão disponíveis para seleção. Acesse sua galeria pelo link: {{3}}',
    vars: '{{1}} = Nome do cliente • {{2}} = Nome da galeria • {{3}} = Link da galeria',
  },
  {
    key: 'wa_tpl_selecao_cliente',
    defaultName: 'selecao_finalizada',
    category: 'Utilidade (Utility)',
    title: '2. Confirmação de Seleção (Enviado ao Cliente)',
    body: 'Olá {{1}}! Recebemos a confirmação da sua seleção na galeria {{2}} ({{3}}). Já vamos iniciar o tratamento das suas fotos!',
    vars: '{{1}} = Nome do cliente • {{2}} = Nome da galeria • {{3}} = Quantidade de fotos',
  },
  {
    key: 'wa_tpl_selecao_admin',
    defaultName: 'aviso_admin_selecao',
    category: 'Utilidade (Utility)',
    title: '3. Aviso de Seleção Finalizada (Enviado ao Fotógrafo)',
    body: 'Nova seleção finalizada! Cliente: {{1}} | Galeria: {{2}} | Total: {{3}}. Acesse o painel para exportar.',
    vars: '{{1}} = Nome do cliente • {{2}} = Nome da galeria • {{3}} = Quantidade de fotos',
  },
  {
    key: 'wa_tpl_pix_cliente',
    defaultName: 'confirmacao_pix',
    category: 'Utilidade (Utility)',
    title: '4. Confirmação de PIX (Enviado ao Cliente)',
    body: 'Olá {{1}}! Confirmamos o pagamento PIX da galeria {{2}} ({{3}}). Obrigado pela confiança!',
    vars: '{{1}} = Nome do cliente • {{2}} = Nome da galeria • {{3}} = Valor / resumo',
  },
  {
    key: 'wa_tpl_pix_admin',
    defaultName: 'aviso_admin_pix',
    category: 'Utilidade (Utility)',
    title: '5. Aviso de PIX Recebido (Enviado ao Fotógrafo)',
    body: 'Pagamento PIX aprovado! Cliente: {{1}} | Galeria: {{2}} | Valor: {{3}}.',
    vars: '{{1}} = Nome do cliente • {{2}} = Nome da galeria • {{3}} = Valor pago',
  },
];

export default function WhatsAppOfficialSettingsCard({ contatoForm, setContatoForm, onSaveContato }) {
  const [showToken, setShowToken] = useState(false);
  const [showTemplatesGuide, setShowTemplatesGuide] = useState(false);
  const [testPhone, setTestPhone] = useState(contatoForm.wa_oficial_admin_phone || contatoForm.whatsapp || '');
  const [testTemplate, setTestTemplate] = useState('hello_world');
  const [testing, setTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState(null);
  const [saving, setSaving] = useState(false);

  const hasCustomCredentials = Boolean(
    String(contatoForm.wa_oficial_phone_id || '').trim() &&
      String(contatoForm.wa_oficial_token || '').trim()
  );
  const isActive = Boolean(contatoForm.wa_oficial_ativo);

  const handleSave = async () => {
    if (!onSaveContato) return;
    setSaving(true);
    try {
      await onSaveContato(contatoForm);
      alert('Configurações do WhatsApp API Oficial salvas com sucesso!');
    } catch (err) {
      alert('Erro ao salvar configurações do WhatsApp Oficial: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!testPhone.trim()) {
      setTestFeedback({ ok: false, msg: 'Informe um número de WhatsApp com DDD para testar.' });
      return;
    }
    setTesting(true);
    setTestFeedback(null);
    try {
      const tplName = testTemplate.trim() || 'hello_world';
      const tplConvite = String(contatoForm.wa_tpl_convite || 'convite_galeria').trim();
      const tplPixCli = String(contatoForm.wa_tpl_pix_cliente || 'confirmacao_pix').trim();
      const tplPixAdm = String(contatoForm.wa_tpl_pix_admin || 'aviso_admin_pix').trim();
      let sampleParams = [];
      if (tplName !== 'hello_world') {
        if (tplName === tplConvite) {
          sampleParams = ['Cliente Teste', 'Galeria Teste', 'https://wilksonfotografias.com.br'];
        } else if (tplName === tplPixCli || tplName === tplPixAdm) {
          sampleParams = ['Cliente Teste', 'Galeria Teste', 'R$ 150,00'];
        } else {
          sampleParams = ['Cliente Teste', 'Galeria Teste', '25 fotos'];
        }
      }
      const res = await testOfficialWhatsApp({
        contato: contatoForm,
        to: testPhone.trim(),
        templateName: tplName,
        bodyParams: sampleParams,
      });
      const msgId = res?.data?.messages?.[0]?.id || '';
      setTestFeedback({
        ok: true,
        msg: `Mensagem aceita pela Meta! ${msgId ? `(ID: ${msgId.slice(0, 26)}...)` : ''} Confira seu WhatsApp.`,
      });
    } catch (err) {
      setTestFeedback({ ok: false, msg: err.message || 'Falha no envio de teste.' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="bg-stone-50/45 p-6 rounded-xl border border-stone-200/60 space-y-5">
      <div className="border-b border-stone-200/50 pb-3 flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xl">💬</span>
            <h3 className="font-serif-editorial text-lg text-stone-900">WhatsApp API Oficial (Meta Cloud API)</h3>
          </div>
          <p className="text-[10px] text-stone-450 uppercase tracking-widest leading-relaxed mt-0.5">
            Envie links de galeria e avisos automáticos de seleção/PIX direto pelo servidor oficial da Meta
          </p>
        </div>
        <span
          className={`px-2.5 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wider border whitespace-nowrap ${
            isActive
              ? 'bg-emerald-50 text-emerald-800 border-emerald-250'
              : hasCustomCredentials
              ? 'bg-blue-50 text-blue-800 border-blue-200'
              : 'bg-amber-50 text-amber-800 border-amber-250'
          }`}
        >
          {isActive ? '✓ Ativo' : hasCustomCredentials ? 'Configurado (Pausado)' : 'Pausado'}
        </span>
      </div>

      <div className="space-y-4">
        {/* Switch Principal */}
        <div className="flex items-center justify-between p-3 bg-white rounded-lg border border-stone-200/70">
          <div>
            <span className="text-xs font-bold text-stone-850 block">Ativar Disparos pela API Oficial da Meta</span>
            <span className="text-[10px] text-stone-400 block">
              Enquanto desativado, o sistema mantém normalmente os botões de WhatsApp Web.
            </span>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(contatoForm.wa_oficial_ativo)}
              onChange={(e) => setContatoForm({ ...contatoForm, wa_oficial_ativo: e.target.checked })}
              className="sr-only peer"
            />
            <div className="w-9 h-5 bg-stone-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-stone-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
          </label>
        </div>

        {/* Credenciais Meta */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400 block">
              Phone Number ID (opcional se já estiver na Vercel)
            </label>
            <input
              type="text"
              placeholder="Ex: 1502188736309822"
              value={contatoForm.wa_oficial_phone_id || ''}
              onChange={(e) => setContatoForm({ ...contatoForm, wa_oficial_phone_id: e.target.value })}
              className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs font-mono focus:ring-1 focus:ring-stone-400 focus:outline-none bg-white"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400 block">
              WhatsApp do Fotógrafo (para receber avisos)
            </label>
            <input
              type="text"
              placeholder="Ex: 99991111456"
              value={contatoForm.wa_oficial_admin_phone || contatoForm.whatsapp || ''}
              onChange={(e) => setContatoForm({ ...contatoForm, wa_oficial_admin_phone: e.target.value })}
              className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs font-mono focus:ring-1 focus:ring-stone-400 focus:outline-none bg-white"
            />
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label className="text-[10px] font-bold uppercase tracking-widest text-stone-400">
              Access Token Permanente (opcional se já estiver na Vercel)
            </label>
            <button
              type="button"
              onClick={() => setShowToken(!showToken)}
              className="text-[9px] font-bold text-stone-500 hover:text-stone-900 uppercase tracking-wider cursor-pointer"
            >
              {showToken ? 'Ocultar' : 'Exibir'}
            </button>
          </div>
          <input
            type={showToken ? 'text' : 'password'}
            placeholder="Ex: EAAV2hUiiCuAB..."
            value={contatoForm.wa_oficial_token || ''}
            onChange={(e) => setContatoForm({ ...contatoForm, wa_oficial_token: e.target.value })}
            className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs font-mono focus:ring-1 focus:ring-stone-400 focus:outline-none bg-white"
          />
        </div>

        {/* Gatilhos Automáticos */}
        <div className="p-3.5 bg-white rounded-lg border border-stone-200/70 space-y-2.5">
          <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500 block">
            Disparos Automáticos Habilitados
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-stone-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={contatoForm.wa_auto_cliente_selecao !== false}
                onChange={(e) => setContatoForm({ ...contatoForm, wa_auto_cliente_selecao: e.target.checked })}
                className="rounded border-stone-300"
              />
              <span>Confirmar seleção para o cliente</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={contatoForm.wa_auto_admin_selecao !== false}
                onChange={(e) => setContatoForm({ ...contatoForm, wa_auto_admin_selecao: e.target.checked })}
                className="rounded border-stone-300"
              />
              <span>Avisar fotógrafo na seleção finalizada</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={contatoForm.wa_auto_cliente_pix !== false}
                onChange={(e) => setContatoForm({ ...contatoForm, wa_auto_cliente_pix: e.target.checked })}
                className="rounded border-stone-300"
              />
              <span>Confirmar PIX pago para o cliente</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={contatoForm.wa_auto_admin_pix !== false}
                onChange={(e) => setContatoForm({ ...contatoForm, wa_auto_admin_pix: e.target.checked })}
                className="rounded border-stone-300"
              />
              <span>Avisar fotógrafo quando PIX for pago</span>
            </label>
          </div>
        </div>

        {/* Nomes dos Templates + Guia copiável */}
        <div className="p-3.5 bg-white rounded-lg border border-stone-200/70 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500">
              Nomes dos Modelos (Templates) na Meta
            </span>
            <button
              type="button"
              onClick={() => setShowTemplatesGuide((prev) => !prev)}
              className="text-[10px] font-bold text-emerald-700 hover:text-emerald-900 underline cursor-pointer"
            >
              {showTemplatesGuide ? 'Ocultar textos prontos' : '📋 Ver textos prontos para aprovar na Meta'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {TEMPLATE_GUIDES.map((t) => (
              <div key={t.key} className="space-y-1">
                <label className="text-[9px] font-bold uppercase tracking-wider text-stone-400 block truncate" title={t.title}>
                  {t.title}
                </label>
                <input
                  type="text"
                  value={contatoForm[t.key] ?? t.defaultName}
                  onChange={(e) => setContatoForm({ ...contatoForm, [t.key]: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-stone-200 rounded text-[11px] font-mono bg-stone-50/50 focus:bg-white focus:outline-none focus:border-stone-900"
                />
              </div>
            ))}
          </div>

          {showTemplatesGuide && (
            <div className="mt-2 space-y-2.5 pt-2.5 border-t border-stone-100">
              <p className="text-[11px] text-stone-600 leading-relaxed">
                No <strong>Gerenciador do WhatsApp → Modelos de mensagem → Criar modelo</strong>, escolha categoria{' '}
                <strong>Utilidade</strong>, idioma <strong>Português (BR)</strong>, e cole exatamente os textos abaixo:
              </p>
              {TEMPLATE_GUIDES.map((t) => (
                <div key={t.key} className="p-2.5 rounded-lg bg-stone-50 border border-stone-200/80 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-stone-800">
                      Nome: <code className="bg-white px-1.5 py-0.5 rounded border border-stone-200">{contatoForm[t.key] || t.defaultName}</code>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(t.body);
                        alert(`Texto do modelo "${contatoForm[t.key] || t.defaultName}" copiado!`);
                      }}
                      className="text-[10px] font-bold text-stone-700 hover:text-stone-950 bg-white px-2 py-0.5 rounded border border-stone-200 cursor-pointer"
                    >
                      Copiar texto
                    </button>
                  </div>
                  <p className="text-[11px] text-stone-700 font-mono bg-white p-2 rounded border border-stone-100">{t.body}</p>
                  <p className="text-[10px] text-stone-400">{t.vars}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Teste de Envio */}
        <div className="p-3.5 bg-emerald-50/60 border border-emerald-200/80 rounded-lg space-y-2.5">
          <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-900 block">
            ⚡ Testar Envio Agora (direto pela API Oficial)
          </span>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder="WhatsApp destino (ex: 99991111456)"
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              className="flex-1 px-3 py-1.5 border border-emerald-200 rounded-lg text-xs font-mono bg-white focus:outline-none focus:border-emerald-700"
            />
            <input
              type="text"
              placeholder="Template (ex: hello_world)"
              value={testTemplate}
              onChange={(e) => setTestTemplate(e.target.value)}
              className="sm:w-44 px-3 py-1.5 border border-emerald-200 rounded-lg text-xs font-mono bg-white focus:outline-none focus:border-emerald-700"
            />
            <button
              type="button"
              disabled={testing}
              onClick={handleTest}
              className="px-4 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-[10px] font-bold uppercase tracking-wider rounded-lg cursor-pointer whitespace-nowrap"
            >
              {testing ? 'Enviando...' : 'Testar Envio'}
            </button>
          </div>
          {testFeedback && (
            <div
              className={`text-[11px] p-2 rounded border ${
                testFeedback.ok
                  ? 'bg-white border-emerald-300 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {testFeedback.ok ? '✅ ' : '⚠️ '}
              {testFeedback.msg}
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="w-full py-2.5 bg-stone-900 hover:bg-stone-850 disabled:opacity-50 text-white font-sans text-xs font-bold uppercase tracking-widest rounded-lg transition-all shadow-sm cursor-pointer"
        >
          {saving ? 'Salvando...' : 'Salvar Configurações do WhatsApp Oficial'}
        </button>
      </div>
    </div>
  );
}
