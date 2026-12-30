import React, { useState, useEffect } from 'react';
import {
  DEFAULT_ABOUT_CONFIG,
  DEFAULT_HERO_CONFIG,
  DEFAULT_PORTFOLIO_CATEGORIES,
  DEFAULT_SEO_CONFIG,
  FOCAL_POINT_OPTIONS,
  slugify
} from '../lib/siteConfig';

function compressImageToDataUrl(file, maxDim = 900, quality = 0.78) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith('image/')) {
      reject(new Error('Selecione um arquivo de imagem válido.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > height) {
          if (width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          }
        } else if (height > maxDim) {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const webp = canvas.toDataURL('image/webp', quality);
        resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.76));
      };
      img.onerror = () => reject(new Error('Não foi possível processar a imagem.'));
      img.src = ev.target.result;
    };
    reader.onerror = () => reject(new Error('Erro ao ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}

const EMPTY_SERVICE = {
  id: '',
  nome: '',
  descricao: '',
  o_que_inclui: '',
  como_funciona: '',
  prazos: '',
  area_atendida: '',
  foto: '',
  focal_point: '50% 25%',
  ordem: 1,
  ativo: true
};

const EMPTY_TESTIMONIAL = {
  id: '',
  nome: '',
  evento: '',
  texto: '',
  foto: '',
  ordem: 1,
  ativo: true
};

export default function SiteContentAdminTab({
  contatoForm,
  setContatoForm,
  onSaveContato,
  siteAbout,
  onSaveSiteAbout,
  siteServices = [],
  onSaveSiteService,
  onDeleteSiteService,
  siteTestimonials = [],
  onSaveSiteTestimonial,
  onDeleteSiteTestimonial,
  portfolioCategories = DEFAULT_PORTFOLIO_CATEGORIES,
  onSavePortfolioCategories,
  portfolio = []
}) {
  const [sectionTab, setSectionTab] = useState('hero'); // 'hero' | 'sobre' | 'servicos' | 'depoimentos' | 'categorias' | 'seo'
  const [saving, setSaving] = useState(false);

  // Estado local de Sobre
  const [aboutForm, setAboutForm] = useState({ ...DEFAULT_ABOUT_CONFIG, ...(siteAbout || {}) });
  useEffect(() => {
    setAboutForm({
      ...DEFAULT_ABOUT_CONFIG,
      ...(siteAbout || {}),
      indicadores: Array.isArray(siteAbout?.indicadores) ? siteAbout.indicadores : []
    });
  }, [siteAbout]);

  // Estado local de Serviços
  const [serviceForm, setServiceForm] = useState(EMPTY_SERVICE);
  const [editingServiceId, setEditingServiceId] = useState(null);

  // Estado local de Depoimentos
  const [testimonialForm, setTestimonialForm] = useState(EMPTY_TESTIMONIAL);
  const [editingTestimonialId, setEditingTestimonialId] = useState(null);

  // Estado local de Categorias do Portfólio
  const [catsForm, setCatsForm] = useState(
    portfolioCategories?.length ? portfolioCategories : DEFAULT_PORTFOLIO_CATEGORIES
  );
  const [newCatLabel, setNewCatLabel] = useState('');
  useEffect(() => {
    if (portfolioCategories?.length) {
      setCatsForm(portfolioCategories);
    }
  }, [portfolioCategories]);

  const handleSaveHeroAndSeo = async (e) => {
    e.preventDefault();
    if (!onSaveContato) return;
    setSaving(true);
    try {
      await onSaveContato(contatoForm);
      alert('Configurações do site salvas com sucesso!');
    } catch (err) {
      alert('Erro ao salvar configurações: ' + (err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAboutSubmit = async (e) => {
    e.preventDefault();
    if (!onSaveSiteAbout) return;
    setSaving(true);
    try {
      const cleanedIndicators = (aboutForm.indicadores || [])
        .map((i) => ({ valor: String(i.valor || '').trim(), rotulo: String(i.rotulo || '').trim() }))
        .filter((i) => i.valor || i.rotulo);
      await onSaveSiteAbout({ ...aboutForm, indicadores: cleanedIndicators });
      alert('Seção Sobre salva com sucesso!');
    } catch (err) {
      alert('Erro ao salvar seção Sobre: ' + (err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveServiceSubmit = async (e) => {
    e.preventDefault();
    if (!serviceForm.nome.trim() || !onSaveSiteService) return;
    setSaving(true);
    try {
      const id = editingServiceId || `srv_${Date.now()}`;
      await onSaveSiteService({
        ...serviceForm,
        id,
        nome: serviceForm.nome.trim(),
        ordem: Number(serviceForm.ordem) || siteServices.length + 1,
        ativo: serviceForm.ativo !== false
      });
      setServiceForm({ ...EMPTY_SERVICE, ordem: siteServices.length + 2 });
      setEditingServiceId(null);
      alert('Serviço salvo com sucesso!');
    } catch (err) {
      alert('Erro ao salvar serviço: ' + (err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTestimonialSubmit = async (e) => {
    e.preventDefault();
    if (!testimonialForm.nome.trim() || !testimonialForm.texto.trim() || !onSaveSiteTestimonial) return;
    setSaving(true);
    try {
      const id = editingTestimonialId || `dep_${Date.now()}`;
      await onSaveSiteTestimonial({
        ...testimonialForm,
        id,
        nome: testimonialForm.nome.trim(),
        evento: testimonialForm.evento.trim(),
        texto: testimonialForm.texto.trim(),
        ordem: Number(testimonialForm.ordem) || siteTestimonials.length + 1,
        ativo: testimonialForm.ativo !== false
      });
      setTestimonialForm({ ...EMPTY_TESTIMONIAL, ordem: siteTestimonials.length + 2 });
      setEditingTestimonialId(null);
      alert('Depoimento salvo com sucesso!');
    } catch (err) {
      alert('Erro ao salvar depoimento: ' + (err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  const handleAddCategory = () => {
    const label = newCatLabel.trim();
    if (!label) return;
    const id = slugify(label).replace(/-/g, '_');
    if (!id) return;
    if (catsForm.some((c) => c.id === id)) {
      alert('Já existe uma categoria com esse identificador.');
      return;
    }
    const next = [...catsForm, { id, label, active: true, order: catsForm.length + 1 }];
    setCatsForm(next);
    setNewCatLabel('');
  };

  const handlePersistCategories = async () => {
    if (!onSavePortfolioCategories) return;
    setSaving(true);
    try {
      await onSavePortfolioCategories(catsForm.map((c, idx) => ({ ...c, order: idx + 1 })));
      alert('Categorias do portfólio salvas com sucesso!');
    } catch (err) {
      alert('Erro ao salvar categorias: ' + (err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  const subTabs = [
    { id: 'hero', label: 'Hero & WhatsApp' },
    { id: 'sobre', label: `Sobre ${aboutForm.ativo ? '• Ativo' : '• Oculto'}` },
    { id: 'servicos', label: `Serviços (${siteServices.filter((s) => s.ativo !== false).length})` },
    { id: 'depoimentos', label: `Depoimentos (${siteTestimonials.filter((d) => d.ativo !== false).length})` },
    { id: 'categorias', label: 'Categorias Portfólio' },
    { id: 'seo', label: 'SEO & Medição' }
  ];

  return (
    <div className="animate-scale-in space-y-6 max-w-4xl mx-auto">
      <div className="border-b border-stone-200 pb-4">
        <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">
          Conteúdo do Site & SEO
        </span>
        <h3 className="font-serif-editorial text-xl text-stone-900 mt-0.5">
          Estrutura Pública Editável
        </h3>
        <p className="text-[11px] text-stone-500 mt-1">
          Seções sem conteúdo ativo cadastrado (Sobre, Serviços, Depoimentos ou categorias vazias) não aparecem no site público nem no menu.
        </p>
      </div>

      {/* Sub-navegação */}
      <div className="flex flex-wrap gap-1.5 bg-stone-100 p-1.5 rounded-xl border border-stone-200/70">
        {subTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSectionTab(tab.id)}
            className={`px-3 py-2 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all ${
              sectionTab === tab.id
                ? 'bg-stone-900 text-white shadow-xs'
                : 'text-stone-600 hover:text-stone-900 hover:bg-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 1. HERO & WHATSAPP */}
      {sectionTab === 'hero' && (
        <form onSubmit={handleSaveHeroAndSeo} className="bg-stone-50/50 border border-stone-200/70 rounded-xl p-6 space-y-4">
          <div className="border-b border-stone-200/60 pb-3">
            <h4 className="font-serif-editorial text-lg text-stone-900">Hero Principal & Botão de Orçamento</h4>
            <p className="text-[11px] text-stone-500">
              O botão usa automaticamente o número de WhatsApp configurado em Fale Conosco.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Título do Hero</label>
              <input
                type="text"
                value={contatoForm.hero_titulo ?? DEFAULT_HERO_CONFIG.titulo}
                onChange={(e) => setContatoForm({ ...contatoForm, hero_titulo: e.target.value })}
                className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white focus:outline-none focus:border-stone-900"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Texto do Botão CTA</label>
              <input
                type="text"
                value={contatoForm.hero_cta_texto ?? DEFAULT_HERO_CONFIG.cta_texto}
                onChange={(e) => setContatoForm({ ...contatoForm, hero_cta_texto: e.target.value })}
                className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white focus:outline-none focus:border-stone-900"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">
              Posicionamento e Cidade (H1 / Subtítulo do Hero)
            </label>
            <input
              type="text"
              placeholder={DEFAULT_HERO_CONFIG.subtitulo}
              value={contatoForm.hero_subtitulo ?? DEFAULT_HERO_CONFIG.subtitulo}
              onChange={(e) => setContatoForm({ ...contatoForm, hero_subtitulo: e.target.value })}
              className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white focus:outline-none focus:border-stone-900"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">
              Frase complementar (opcional)
            </label>
            <input
              type="text"
              placeholder="Deixe vazio para não exibir frase extra"
              value={contatoForm.hero_frase ?? ''}
              onChange={(e) => setContatoForm({ ...contatoForm, hero_frase: e.target.value })}
              className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white focus:outline-none focus:border-stone-900"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">
              Mensagem pré-preenchida do WhatsApp
            </label>
            <textarea
              rows={4}
              value={contatoForm.hero_whatsapp_mensagem ?? DEFAULT_HERO_CONFIG.whatsapp_mensagem}
              onChange={(e) => setContatoForm({ ...contatoForm, hero_whatsapp_mensagem: e.target.value })}
              className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white focus:outline-none focus:border-stone-900"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">
              Ponto Focal da Foto do Hero (evita cortar rostos no mobile)
            </label>
            <select
              value={contatoForm.hero_focal_point || DEFAULT_HERO_CONFIG.focal_point}
              onChange={(e) => setContatoForm({ ...contatoForm, hero_focal_point: e.target.value })}
              className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white focus:outline-none focus:border-stone-900"
            >
              {FOCAL_POINT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-widest rounded-lg transition-all"
          >
            {saving ? 'Salvando...' : 'Salvar Hero & WhatsApp'}
          </button>
        </form>
      )}

      {/* 2. SOBRE */}
      {sectionTab === 'sobre' && (
        <form onSubmit={handleSaveAboutSubmit} className="bg-stone-50/50 border border-stone-200/70 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-3 border-b border-stone-200/60 pb-3">
            <div>
              <h4 className="font-serif-editorial text-lg text-stone-900">Seção Sobre (/sobre)</h4>
              <p className="text-[11px] text-stone-500">
                Enquanto estiver inativa ou vazia, a seção Sobre fica oculta no site e no menu público.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-stone-800">
              <input
                type="checkbox"
                checked={Boolean(aboutForm.ativo)}
                onChange={(e) => setAboutForm({ ...aboutForm, ativo: e.target.checked })}
                className="rounded border-stone-300"
              />
              <span>Exibir no site</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Título</label>
              <input
                type="text"
                placeholder="Ex: Sobre Wilkson Fotografias"
                value={aboutForm.titulo || ''}
                onChange={(e) => setAboutForm({ ...aboutForm, titulo: e.target.value })}
                className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white focus:outline-none focus:border-stone-900"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Ponto Focal da Foto</label>
              <select
                value={aboutForm.focal_point || '50% 20%'}
                onChange={(e) => setAboutForm({ ...aboutForm, focal_point: e.target.value })}
                className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white focus:outline-none focus:border-stone-900"
              >
                {FOCAL_POINT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Texto de apresentação</label>
            <textarea
              rows={5}
              placeholder="Conte sua história, estilo de trabalho e atendimento em Imperatriz/MA..."
              value={aboutForm.texto || ''}
              onChange={(e) => setAboutForm({ ...aboutForm, texto: e.target.value })}
              className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white focus:outline-none focus:border-stone-900"
            />
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500 block">
              Foto do Fotógrafo / Equipe
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const dataUrl = await compressImageToDataUrl(file, 900, 0.78);
                    setAboutForm((prev) => ({ ...prev, foto: dataUrl }));
                  } catch (err) {
                    alert(err.message);
                  }
                }}
                className="text-xs"
              />
              {aboutForm.foto && (
                <button
                  type="button"
                  onClick={() => setAboutForm((prev) => ({ ...prev, foto: '' }))}
                  className="text-[10px] font-bold text-red-600 hover:underline uppercase"
                >
                  Remover foto
                </button>
              )}
            </div>
            {aboutForm.foto && (
              <img
                src={aboutForm.foto}
                alt="Prévia Sobre"
                style={{ objectPosition: aboutForm.focal_point || '50% 20%' }}
                className="w-36 h-36 object-cover rounded-xl border border-stone-200 mt-2"
              />
            )}
          </div>

          {/* Números / Indicadores */}
          <div className="space-y-3 pt-2 border-t border-stone-200/60">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500">
                Números / Indicadores (opcional)
              </span>
              <button
                type="button"
                onClick={() =>
                  setAboutForm((prev) => ({
                    ...prev,
                    indicadores: [...(prev.indicadores || []), { valor: '', rotulo: '' }]
                  }))
                }
                className="px-2.5 py-1 bg-white border border-stone-300 rounded text-[10px] font-bold uppercase hover:bg-stone-100"
              >
                + Adicionar indicador
              </button>
            </div>
            {(aboutForm.indicadores || []).map((ind, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  placeholder="Valor (ex: +200)"
                  value={ind.valor || ''}
                  onChange={(e) => {
                    const next = [...aboutForm.indicadores];
                    next[idx] = { ...next[idx], valor: e.target.value };
                    setAboutForm({ ...aboutForm, indicadores: next });
                  }}
                  className="col-span-4 px-3 py-1.5 border border-stone-200 rounded-lg text-xs bg-white"
                />
                <input
                  type="text"
                  placeholder="Rótulo (ex: Eventos registrados)"
                  value={ind.rotulo || ''}
                  onChange={(e) => {
                    const next = [...aboutForm.indicadores];
                    next[idx] = { ...next[idx], rotulo: e.target.value };
                    setAboutForm({ ...aboutForm, indicadores: next });
                  }}
                  className="col-span-6 px-3 py-1.5 border border-stone-200 rounded-lg text-xs bg-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    const next = aboutForm.indicadores.filter((_, i) => i !== idx);
                    setAboutForm({ ...aboutForm, indicadores: next });
                  }}
                  className="col-span-2 py-1.5 text-[10px] font-bold text-red-600 hover:bg-red-50 rounded"
                >
                  Remover
                </button>
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-widest rounded-lg transition-all"
          >
            {saving ? 'Salvando...' : 'Salvar Seção Sobre'}
          </button>
        </form>
      )}

      {/* 3. SERVIÇOS */}
      {sectionTab === 'servicos' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveServiceSubmit} className="bg-stone-50/50 border border-stone-200/70 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-200/60 pb-3">
              <h4 className="font-serif-editorial text-lg text-stone-900">
                {editingServiceId ? 'Editar Serviço' : 'Novo Serviço'}
              </h4>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-stone-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={serviceForm.ativo !== false}
                  onChange={(e) => setServiceForm({ ...serviceForm, ativo: e.target.checked })}
                />
                <span>Ativo no site</span>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2 space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Nome do Serviço *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Casamentos, Debutantes, Formaturas..."
                  value={serviceForm.nome}
                  onChange={(e) => setServiceForm({ ...serviceForm, nome: e.target.value })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Ordem</label>
                <input
                  type="number"
                  min={1}
                  value={serviceForm.ordem}
                  onChange={(e) => setServiceForm({ ...serviceForm, ordem: Number(e.target.value) || 1 })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Descrição</label>
              <textarea
                rows={3}
                value={serviceForm.descricao}
                onChange={(e) => setServiceForm({ ...serviceForm, descricao: e.target.value })}
                className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">O que inclui</label>
                <textarea
                  rows={3}
                  value={serviceForm.o_que_inclui}
                  onChange={(e) => setServiceForm({ ...serviceForm, o_que_inclui: e.target.value })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Como funciona</label>
                <textarea
                  rows={3}
                  value={serviceForm.como_funciona}
                  onChange={(e) => setServiceForm({ ...serviceForm, como_funciona: e.target.value })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Prazos</label>
                <input
                  type="text"
                  value={serviceForm.prazos}
                  onChange={(e) => setServiceForm({ ...serviceForm, prazos: e.target.value })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Área atendida</label>
                <input
                  type="text"
                  placeholder="Ex: Imperatriz/MA e região"
                  value={serviceForm.area_atendida}
                  onChange={(e) => setServiceForm({ ...serviceForm, area_atendida: e.target.value })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500 block">Foto do Serviço</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const dataUrl = await compressImageToDataUrl(file, 900, 0.78);
                      setServiceForm((prev) => ({ ...prev, foto: dataUrl }));
                    } catch (err) {
                      alert(err.message);
                    }
                  }}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Ponto Focal</label>
                <select
                  value={serviceForm.focal_point || '50% 25%'}
                  onChange={(e) => setServiceForm({ ...serviceForm, focal_point: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs bg-white"
                >
                  {FOCAL_POINT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 py-2.5 bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold uppercase tracking-widest rounded-lg"
              >
                {saving ? 'Salvando...' : editingServiceId ? 'Atualizar Serviço' : 'Adicionar Serviço'}
              </button>
              {editingServiceId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingServiceId(null);
                    setServiceForm(EMPTY_SERVICE);
                  }}
                  className="px-4 py-2.5 border border-stone-300 text-stone-700 text-xs font-bold uppercase rounded-lg"
                >
                  Cancelar
                </button>
              )}
            </div>
          </form>

          {/* Lista de Serviços */}
          <div className="space-y-3">
            {siteServices.length === 0 ? (
              <p className="text-xs text-stone-500 text-center py-8 border border-dashed border-stone-200 rounded-xl">
                Nenhum serviço cadastrado. A seção Serviços permanece oculta no site público até você cadastrar e ativar o primeiro serviço.
              </p>
            ) : (
              [...siteServices]
                .sort((a, b) => (Number(a.ordem) || 999) - (Number(b.ordem) || 999))
                .map((srv) => (
                  <div key={srv.id} className="bg-white border border-stone-200 rounded-xl p-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      {srv.foto && (
                        <img
                          src={srv.foto}
                          alt={srv.nome}
                          style={{ objectPosition: srv.focal_point || '50% 25%' }}
                          className="w-14 h-14 rounded-lg object-cover border border-stone-200 flex-shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono text-stone-400">#{srv.ordem || 1}</span>
                          <h5 className="text-sm font-bold text-stone-900 truncate">{srv.nome}</h5>
                          <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase ${srv.ativo !== false ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500'}`}>
                            {srv.ativo !== false ? 'Ativo' : 'Inativo'}
                          </span>
                        </div>
                        {srv.descricao && <p className="text-xs text-stone-500 truncate mt-0.5">{srv.descricao}</p>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingServiceId(srv.id);
                          setServiceForm({ ...EMPTY_SERVICE, ...srv });
                        }}
                        className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-800 text-[10px] font-bold uppercase rounded"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Excluir o serviço "${srv.nome}"?`)) {
                            onDeleteSiteService?.(srv.id);
                          }
                        }}
                        className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 text-[10px] font-bold uppercase rounded"
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                ))
            )}
          </div>
        </div>
      )}

      {/* 4. DEPOIMENTOS */}
      {sectionTab === 'depoimentos' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveTestimonialSubmit} className="bg-stone-50/50 border border-stone-200/70 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-200/60 pb-3">
              <h4 className="font-serif-editorial text-lg text-stone-900">
                {editingTestimonialId ? 'Editar Depoimento' : 'Novo Depoimento'}
              </h4>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-stone-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={testimonialForm.ativo !== false}
                  onChange={(e) => setTestimonialForm({ ...testimonialForm, ativo: e.target.checked })}
                />
                <span>Ativo no site</span>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Nome do Cliente *</label>
                <input
                  type="text"
                  required
                  value={testimonialForm.nome}
                  onChange={(e) => setTestimonialForm({ ...testimonialForm, nome: e.target.value })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Evento</label>
                <input
                  type="text"
                  placeholder="Ex: Casamento em Imperatriz/MA"
                  value={testimonialForm.evento}
                  onChange={(e) => setTestimonialForm({ ...testimonialForm, evento: e.target.value })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Ordem</label>
                <input
                  type="number"
                  min={1}
                  value={testimonialForm.ordem}
                  onChange={(e) => setTestimonialForm({ ...testimonialForm, ordem: Number(e.target.value) || 1 })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Texto do Depoimento *</label>
              <textarea
                rows={3}
                required
                value={testimonialForm.texto}
                onChange={(e) => setTestimonialForm({ ...testimonialForm, texto: e.target.value })}
                className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500 block">Foto (opcional)</label>
              <input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const dataUrl = await compressImageToDataUrl(file, 300, 0.78);
                    setTestimonialForm((prev) => ({ ...prev, foto: dataUrl }));
                  } catch (err) {
                    alert(err.message);
                  }
                }}
                className="text-xs"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 py-2.5 bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold uppercase tracking-widest rounded-lg"
              >
                {saving ? 'Salvando...' : editingTestimonialId ? 'Atualizar Depoimento' : 'Adicionar Depoimento'}
              </button>
              {editingTestimonialId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingTestimonialId(null);
                    setTestimonialForm(EMPTY_TESTIMONIAL);
                  }}
                  className="px-4 py-2.5 border border-stone-300 text-stone-700 text-xs font-bold uppercase rounded-lg"
                >
                  Cancelar
                </button>
              )}
            </div>
          </form>

          <div className="space-y-3">
            {siteTestimonials.length === 0 ? (
              <p className="text-xs text-stone-500 text-center py-8 border border-dashed border-stone-200 rounded-xl">
                Nenhum depoimento cadastrado. A seção Depoimentos permanece oculta no site público até você cadastrar e ativar o primeiro depoimento.
              </p>
            ) : (
              [...siteTestimonials]
                .sort((a, b) => (Number(a.ordem) || 999) - (Number(b.ordem) || 999))
                .map((dep) => (
                  <div key={dep.id} className="bg-white border border-stone-200 rounded-xl p-4 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-stone-400">#{dep.ordem || 1}</span>
                        <h5 className="text-sm font-bold text-stone-900 truncate">{dep.nome}</h5>
                        {dep.evento && <span className="text-[10px] text-stone-500">({dep.evento})</span>}
                        <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase ${dep.ativo !== false ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500'}`}>
                          {dep.ativo !== false ? 'Ativo' : 'Inativo'}
                        </span>
                      </div>
                      <p className="text-xs text-stone-600 line-clamp-2 mt-1">"{dep.texto}"</p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTestimonialId(dep.id);
                          setTestimonialForm({ ...EMPTY_TESTIMONIAL, ...dep });
                        }}
                        className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-800 text-[10px] font-bold uppercase rounded"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Excluir o depoimento de "${dep.nome}"?`)) {
                            onDeleteSiteTestimonial?.(dep.id);
                          }
                        }}
                        className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 text-[10px] font-bold uppercase rounded"
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                ))
            )}
          </div>
        </div>
      )}

      {/* 5. CATEGORIAS DO PORTFÓLIO */}
      {sectionTab === 'categorias' && (
        <div className="bg-stone-50/50 border border-stone-200/70 rounded-xl p-6 space-y-4">
          <div className="border-b border-stone-200/60 pb-3">
            <h4 className="font-serif-editorial text-lg text-stone-900">Categorias do Portfólio</h4>
            <p className="text-[11px] text-stone-500">
              Categorias sem fotos ativas não aparecem nos filtros públicos do site. Debutantes e Eventos Escolares já fazem parte da estrutura.
            </p>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Nova categoria (ex: Pré-Wedding, 15 Anos...)"
              value={newCatLabel}
              onChange={(e) => setNewCatLabel(e.target.value)}
              className="flex-1 px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
            />
            <button
              type="button"
              onClick={handleAddCategory}
              className="px-4 py-2 bg-stone-900 text-white text-xs font-bold uppercase tracking-wider rounded-lg"
            >
              + Adicionar
            </button>
          </div>

          <div className="space-y-2">
            {catsForm.map((cat, idx) => {
              const photoCount = portfolio.filter((p) => p.category === cat.id).length;
              return (
                <div key={cat.id} className="bg-white border border-stone-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                    <input
                      type="text"
                      value={cat.label}
                      onChange={(e) => {
                        const next = [...catsForm];
                        next[idx] = { ...next[idx], label: e.target.value };
                        setCatsForm(next);
                      }}
                      className="px-2.5 py-1 border border-stone-200 rounded text-xs font-semibold text-stone-800 flex-1"
                    />
                    <span className="text-[10px] font-mono text-stone-400">({photoCount} fotos)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-stone-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cat.active !== false}
                        onChange={(e) => {
                          const next = [...catsForm];
                          next[idx] = { ...next[idx], active: e.target.checked };
                          setCatsForm(next);
                        }}
                      />
                      <span>Ativa</span>
                    </label>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => {
                        if (idx === 0) return;
                        const next = [...catsForm];
                        [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                        setCatsForm(next);
                      }}
                      className="px-2 py-1 text-xs border border-stone-200 rounded disabled:opacity-30"
                      title="Subir"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={idx === catsForm.length - 1}
                      onClick={() => {
                        if (idx === catsForm.length - 1) return;
                        const next = [...catsForm];
                        [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                        setCatsForm(next);
                      }}
                      className="px-2 py-1 text-xs border border-stone-200 rounded disabled:opacity-30"
                      title="Descer"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (photoCount > 0 && !confirm(`Existem ${photoCount} fotos nesta categoria. Remover da lista mesmo assim?`)) return;
                        setCatsForm(catsForm.filter((c) => c.id !== cat.id));
                      }}
                      className="px-2.5 py-1 bg-red-50 text-red-700 text-[10px] font-bold uppercase rounded"
                    >
                      Remover
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handlePersistCategories}
            className="w-full py-2.5 bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-widest rounded-lg"
          >
            {saving ? 'Salvando...' : 'Salvar Categorias do Portfólio'}
          </button>
        </div>
      )}

      {/* 6. SEO, OPEN GRAPH & TAGS DE MEDIÇÃO */}
      {sectionTab === 'seo' && (
        <form onSubmit={handleSaveHeroAndSeo} className="bg-stone-50/50 border border-stone-200/70 rounded-xl p-6 space-y-5">
          <div className="border-b border-stone-200/60 pb-3">
            <h4 className="font-serif-editorial text-lg text-stone-900">SEO Local, Open Graph & Tags de Medição</h4>
            <p className="text-[11px] text-stone-500">
              Tags de medição (GA4, GTM, Meta Pixel e Search Console) só são carregadas quando o ID estiver preenchido aqui — sem novo deploy.
            </p>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Título SEO (Title)</label>
            <input
              type="text"
              placeholder={DEFAULT_SEO_CONFIG.site_title}
              value={contatoForm.seo_title ?? ''}
              onChange={(e) => setContatoForm({ ...contatoForm, seo_title: e.target.value })}
              className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Meta Description</label>
            <textarea
              rows={2}
              placeholder={DEFAULT_SEO_CONFIG.meta_description}
              value={contatoForm.seo_description ?? ''}
              onChange={(e) => setContatoForm({ ...contatoForm, seo_description: e.target.value })}
              className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Cidade (Schema LocalBusiness)</label>
              <input
                type="text"
                placeholder="Imperatriz"
                value={contatoForm.seo_cidade ?? ''}
                onChange={(e) => setContatoForm({ ...contatoForm, seo_cidade: e.target.value })}
                className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500">Estado (UF)</label>
              <input
                type="text"
                placeholder="MA"
                value={contatoForm.seo_estado ?? ''}
                onChange={(e) => setContatoForm({ ...contatoForm, seo_estado: e.target.value })}
                className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white"
              />
            </div>
          </div>

          {/* Seletor de og:image a partir do portfólio */}
          <div className="space-y-2 pt-2 border-t border-stone-200/60">
            <label className="text-[10px] font-bold uppercase tracking-widest text-stone-500 block">
              Imagem Open Graph (og:image) para compartilhamento no WhatsApp / Redes
            </label>
            <input
              type="text"
              placeholder="URL da imagem ou selecione uma foto do portfólio abaixo"
              value={contatoForm.seo_og_image ?? ''}
              onChange={(e) => setContatoForm({ ...contatoForm, seo_og_image: e.target.value })}
              className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs bg-white font-mono"
            />
            {portfolio.length > 0 && (
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-40 overflow-y-auto p-2 bg-white border border-stone-200 rounded-lg">
                {portfolio.slice(0, 24).map((photo) => {
                  const selected = contatoForm.seo_og_image === photo.url;
                  return (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => setContatoForm({ ...contatoForm, seo_og_image: photo.url })}
                      className={`relative aspect-square rounded overflow-hidden border-2 transition-all ${
                        selected ? 'border-emerald-600 ring-2 ring-emerald-200' : 'border-transparent hover:border-stone-400'
                      }`}
                      title="Usar esta foto como og:image"
                    >
                      <img src={photo.url} alt="" className="w-full h-full object-cover" loading="lazy" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tags de Medição */}
          <div className="space-y-3 pt-3 border-t border-stone-200/60">
            <span className="text-[10px] font-bold uppercase tracking-widest text-stone-500 block">
              Tags de Medição e Verificação (deixe vazio para não carregar)
            </span>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Google Analytics 4 (GA4 ID)</label>
                <input
                  type="text"
                  placeholder="G-XXXXXXXXXX"
                  value={contatoForm.ga4_id ?? ''}
                  onChange={(e) => setContatoForm({ ...contatoForm, ga4_id: e.target.value.trim() })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs font-mono bg-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Google Tag Manager (GTM ID)</label>
                <input
                  type="text"
                  placeholder="GTM-XXXXXXX"
                  value={contatoForm.gtm_id ?? ''}
                  onChange={(e) => setContatoForm({ ...contatoForm, gtm_id: e.target.value.trim() })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs font-mono bg-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Meta Pixel ID</label>
                <input
                  type="text"
                  placeholder="Apenas números"
                  value={contatoForm.meta_pixel_id ?? ''}
                  onChange={(e) => setContatoForm({ ...contatoForm, meta_pixel_id: e.target.value.replace(/\D/g, '') })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs font-mono bg-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Google Search Console (content)</label>
                <input
                  type="text"
                  placeholder="Código de verificação HTML tag"
                  value={contatoForm.gsc_verification ?? ''}
                  onChange={(e) => setContatoForm({ ...contatoForm, gsc_verification: e.target.value.trim() })}
                  className="w-full px-3.5 py-2 border border-stone-200 rounded-lg text-xs font-mono bg-white"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-widest rounded-lg"
          >
            {saving ? 'Salvando...' : 'Salvar SEO & Tags de Medição'}
          </button>
        </form>
      )}
    </div>
  );
}
