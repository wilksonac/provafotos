import React from 'react';
import {
  buildWhatsAppQuoteUrl,
  DEFAULT_HERO_CONFIG,
  getActiveOrderedItems,
  hasActiveAboutContent
} from '../lib/siteConfig';

function WhatsAppIcon({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.49 0 .15 5.34.15 11.91c0 2.1.55 4.15 1.59 5.95L0 24l6.33-1.66a11.86 11.86 0 0 0 5.73 1.46h.01c6.57 0 11.91-5.34 11.91-11.91 0-3.18-1.24-6.17-3.46-8.41ZM12.06 21.79h-.01a9.87 9.87 0 0 1-5.04-1.38l-.36-.21-3.76.99 1-3.66-.24-.38a9.87 9.87 0 0 1-1.51-5.24c0-5.45 4.44-9.89 9.9-9.89 2.64 0 5.13 1.03 7 2.9a9.82 9.82 0 0 1 2.9 7c0 5.45-4.44 9.87-9.88 9.87Zm5.42-7.41c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.08-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.22 3.08.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.69.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35Z" />
    </svg>
  );
}

/**
 * CTA de conversão reutilizável após portfólio, histórias e artigos.
 */
export function WhatsAppCtaBanner({
  contato,
  heading = 'Vamos registrar o seu evento em Imperatriz/MA?',
  subheading = 'Informe o tipo de evento, a data prevista e o local pelo WhatsApp para receber um orçamento personalizado.',
  buttonLabel,
  customMessage = ''
}) {
  const waUrl = buildWhatsAppQuoteUrl(contato, customMessage);
  if (!waUrl) return null;

  const ctaText = buttonLabel || contato?.hero_cta_texto || DEFAULT_HERO_CONFIG.cta_texto;

  return (
    <section className="max-w-4xl mx-auto w-full bg-stone-900 text-white rounded-2xl px-6 py-8 sm:px-10 sm:py-10 text-center space-y-4 shadow-sm">
      <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-stone-400">
        Orçamento Rápido • Imperatriz/MA e Região
      </p>
      <h3 className="font-serif-editorial text-2xl sm:text-3xl font-light text-white leading-snug">
        {heading}
      </h3>
      <p className="text-xs sm:text-sm text-stone-300 max-w-xl mx-auto font-light leading-relaxed">
        {subheading}
      </p>
      <div className="pt-2">
        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-2.5 min-h-[48px] px-7 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold uppercase tracking-widest rounded-xl shadow-md transition-all"
        >
          <WhatsAppIcon className="w-4 h-4 flex-shrink-0" />
          <span>{ctaText}</span>
        </a>
      </div>
    </section>
  );
}

/**
 * Botão flutuante de WhatsApp no mobile (visível em telas pequenas, alvo >= 48px).
 */
export function FloatingWhatsAppButton({ contato }) {
  const waUrl = buildWhatsAppQuoteUrl(contato);
  if (!waUrl) return null;

  const ctaText = contato?.hero_cta_texto || DEFAULT_HERO_CONFIG.cta_texto;

  return (
    <a
      href={waUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={ctaText}
      className="fixed bottom-4 right-4 z-[60] sm:hidden inline-flex items-center gap-2 min-h-[48px] px-4 py-3 rounded-full bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white shadow-xl border border-emerald-400/40 transition-all"
    >
      <WhatsAppIcon className="w-5 h-5 flex-shrink-0" />
      <span className="text-[11px] font-bold uppercase tracking-wider">Orçamento</span>
    </a>
  );
}

/**
 * Seção / Página Sobre (somente renderiza se ativa e com conteúdo cadastrado).
 */
export function AboutSection({ about, contato, standalone = false }) {
  if (!hasActiveAboutContent(about)) return null;

  const validIndicators = (Array.isArray(about.indicadores) ? about.indicadores : []).filter(
    (item) => String(item?.valor || '').trim() && String(item?.rotulo || '').trim()
  );
  const waUrl = buildWhatsAppQuoteUrl(contato);

  return (
    <section
      className={
        standalone
          ? 'max-w-5xl mx-auto w-full space-y-8 animate-fade-in pb-12'
          : 'pt-12 border-t border-stone-200/70 mt-12 max-w-5xl mx-auto w-full space-y-8'
      }
    >
      <div className="bg-white border border-stone-200/80 rounded-2xl overflow-hidden shadow-xs">
        <div className={`grid grid-cols-1 ${about.foto ? 'md:grid-cols-12' : ''} items-stretch`}>
          {about.foto && (
            <div className="md:col-span-5 bg-stone-100 relative min-h-[280px] sm:min-h-[340px]">
              <img
                src={about.foto}
                alt={about.titulo || 'Wilkson Fotografias em Imperatriz/MA'}
                width={800}
                height={900}
                loading={standalone ? 'eager' : 'lazy'}
                decoding="async"
                style={{ objectPosition: about.focal_point || '50% 20%' }}
                className="w-full h-full object-cover"
              />
            </div>
          )}

          <div className={`${about.foto ? 'md:col-span-7' : 'col-span-1'} p-6 sm:p-10 flex flex-col justify-center space-y-5`}>
            <div className="space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-stone-500">
                Sobre • Imperatriz/MA
              </span>
              {about.titulo && (
                standalone ? (
                  <h1 className="font-serif-editorial text-3xl sm:text-4xl text-stone-900 font-light leading-tight">
                    {about.titulo}
                  </h1>
                ) : (
                  <h2 className="font-serif-editorial text-2xl sm:text-4xl text-stone-900 font-light leading-tight">
                    {about.titulo}
                  </h2>
                )
              )}
            </div>

            {about.texto && (
              <p className="text-stone-700 text-sm leading-relaxed whitespace-pre-line font-light">
                {about.texto}
              </p>
            )}

            {validIndicators.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-4 border-t border-stone-100">
                {validIndicators.map((ind, idx) => (
                  <div key={idx} className="space-y-0.5">
                    <span className="font-serif-editorial text-2xl sm:text-3xl text-stone-900 font-normal block">
                      {ind.valor}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold block">
                      {ind.rotulo}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {waUrl && (
              <div className="pt-2">
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-bold uppercase tracking-widest rounded-lg transition-all"
                >
                  <WhatsAppIcon className="w-4 h-4" />
                  <span>{contato?.hero_cta_texto || DEFAULT_HERO_CONFIG.cta_texto}</span>
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Seção / Página Serviços (somente renderiza se houver ao menos 1 serviço ativo).
 */
export function ServicesSection({ services = [], contato, standalone = false }) {
  const activeServices = getActiveOrderedItems(services);
  if (activeServices.length === 0) return null;

  return (
    <section
      className={
        standalone
          ? 'max-w-6xl mx-auto w-full space-y-8 animate-fade-in pb-12'
          : 'pt-12 border-t border-stone-200/70 mt-12 max-w-6xl mx-auto w-full space-y-8'
      }
    >
      <div className="text-center space-y-1.5">
        <span className="text-[10px] font-bold tracking-[0.25em] uppercase text-stone-500">
          Serviços • Imperatriz/MA
        </span>
        {standalone ? (
          <h1 className="font-serif-editorial text-3xl sm:text-5xl text-stone-900 font-light tracking-wide">
            Serviços de Fotografia
          </h1>
        ) : (
          <h2 className="font-serif-editorial text-2xl sm:text-4xl text-stone-900 font-light tracking-wide">
            Serviços de Fotografia
          </h2>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {activeServices.map((srv) => {
          const customMsg = `Olá, Wilkson! Gostaria de pedir um orçamento para *${srv.nome}*.\n\n• Data prevista:\n• Local / Cidade:`;
          const waUrl = buildWhatsAppQuoteUrl(contato, customMsg);
          return (
            <article
              key={srv.id}
              className="bg-white border border-stone-200/80 rounded-2xl overflow-hidden shadow-2xs hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div>
                {srv.foto && (
                  <div className="aspect-[16/10] w-full bg-stone-100 overflow-hidden">
                    <img
                      src={srv.foto}
                      alt={`${srv.nome} — Wilkson Fotografias em Imperatriz/MA`}
                      width={800}
                      height={500}
                      loading="lazy"
                      decoding="async"
                      style={{ objectPosition: srv.focal_point || '50% 25%' }}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                <div className="p-6 space-y-4">
                  <h3 className="font-serif-editorial text-xl sm:text-2xl text-stone-900 font-normal leading-snug">
                    {srv.nome}
                  </h3>
                  {srv.descricao && (
                    <p className="text-xs sm:text-sm text-stone-600 font-light leading-relaxed whitespace-pre-line">
                      {srv.descricao}
                    </p>
                  )}

                  <div className="space-y-2.5 pt-2 border-t border-stone-100 text-xs text-stone-700">
                    {srv.o_que_inclui && (
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block">
                          O que inclui
                        </span>
                        <p className="whitespace-pre-line font-light mt-0.5 leading-relaxed">
                          {srv.o_que_inclui}
                        </p>
                      </div>
                    )}
                    {srv.como_funciona && (
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block">
                          Como funciona
                        </span>
                        <p className="whitespace-pre-line font-light mt-0.5 leading-relaxed">
                          {srv.como_funciona}
                        </p>
                      </div>
                    )}
                    {srv.prazos && (
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block">
                          Prazos
                        </span>
                        <p className="font-light mt-0.5">{srv.prazos}</p>
                      </div>
                    )}
                    {srv.area_atendida && (
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block">
                          Área atendida
                        </span>
                        <p className="font-light mt-0.5">{srv.area_atendida}</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {waUrl && (
                <div className="px-6 pb-6 pt-2">
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-widest rounded-xl transition-all"
                  >
                    <WhatsAppIcon className="w-4 h-4" />
                    <span>Pedir orçamento</span>
                  </a>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Seção Depoimentos (somente renderiza se houver ao menos 1 depoimento ativo).
 */
export function TestimonialsSection({ testimonials = [] }) {
  const activeItems = getActiveOrderedItems(testimonials);
  if (activeItems.length === 0) return null;

  return (
    <section className="pt-12 border-t border-stone-200/70 mt-12 max-w-6xl mx-auto w-full space-y-8">
      <div className="text-center space-y-1.5">
        <span className="text-[10px] font-bold tracking-[0.25em] uppercase text-stone-500">
          Depoimentos
        </span>
        <h2 className="font-serif-editorial text-2xl sm:text-4xl text-stone-900 font-light tracking-wide">
          O que dizem nossos clientes
        </h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {activeItems.map((dep) => (
          <blockquote
            key={dep.id}
            className="bg-white border border-stone-200/80 rounded-2xl p-6 shadow-2xs flex flex-col justify-between space-y-5"
          >
            <p className="text-stone-700 text-sm font-serif-editorial italic leading-relaxed whitespace-pre-line">
              "{dep.texto}"
            </p>
            <footer className="flex items-center gap-3 pt-4 border-t border-stone-100">
              {dep.foto && (
                <img
                  src={dep.foto}
                  alt={dep.nome}
                  width={48}
                  height={48}
                  loading="lazy"
                  decoding="async"
                  style={{ objectPosition: '50% 20%' }}
                  className="w-11 h-11 rounded-full object-cover border border-stone-200 flex-shrink-0"
                />
              )}
              <div className="min-w-0">
                <cite className="not-italic text-xs font-bold text-stone-900 block truncate">
                  {dep.nome}
                </cite>
                {dep.evento && (
                  <span className="text-[10px] text-stone-500 uppercase tracking-wider block truncate">
                    {dep.evento}
                  </span>
                )}
              </div>
            </footer>
          </blockquote>
        ))}
      </div>
    </section>
  );
}

/**
 * Página 404 personalizada em português com marca e volta para a home.
 */
export function NotFoundPage({ onGoHome, contato }) {
  const waUrl = buildWhatsAppQuoteUrl(contato);

  return (
    <section className="flex-grow flex items-center justify-center py-16 px-4 animate-fade-in">
      <div className="max-w-md w-full bg-white border border-stone-200 rounded-2xl p-8 sm:p-10 text-center space-y-5 shadow-xs">
        <div className="w-12 h-12 bg-stone-900 text-white rounded-lg flex items-center justify-center font-serif text-lg tracking-widest mx-auto">
          W
        </div>
        <div className="space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-stone-400">
            Erro 404 • Wilkson Fotografias
          </span>
          <h1 className="font-serif-editorial text-3xl text-stone-900 font-light">
            Página não encontrada
          </h1>
        </div>
        <p className="text-xs sm:text-sm text-stone-600 font-light leading-relaxed">
          O endereço que você acessou não existe ou foi movido. Volte para a página inicial para conhecer o portfólio ou acessar sua galeria.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 pt-2 justify-center">
          <button
            type="button"
            onClick={onGoHome}
            className="min-h-[44px] px-6 py-2.5 bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold uppercase tracking-widest rounded-xl transition-all"
          >
            Voltar para a Home
          </button>
          {waUrl && (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-5 py-2.5 border border-stone-300 hover:border-stone-900 text-stone-800 text-xs font-bold uppercase tracking-widest rounded-xl transition-all inline-flex items-center justify-center gap-2"
            >
              <WhatsAppIcon className="w-4 h-4 text-emerald-600" />
              <span>WhatsApp</span>
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
