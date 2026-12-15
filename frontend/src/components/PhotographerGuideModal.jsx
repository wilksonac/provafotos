import React, { useEffect, useState } from 'react';

const FAQ_ITEMS = [
  {
    q: 'Criei a galeria sem cliente ou quero adicionar mais clientes depois. Como faço?',
    a: 'Na aba "GALERIAS", clique na setinha (⌄) à esquerda do nome da galeria para expandir o card e clique em "+ Vincular Cliente". Você pode buscar um cliente já cadastrado ou criar um novo na hora e clicar em "Vincular Acesso". Também dá para remover usando "✕ Desvincular".'
  },
  {
    q: 'Preciso cadastrar cada cliente manualmente em eventos grandes (como formaturas)?',
    a: 'Não! Ao criar a galeria, deixe o "Autocadastro" ativado. Você envia um único link para todos, o cliente faz um cadastro rápido na hora e, se ativar o Reconhecimento Facial, ele encontra as próprias fotos com uma selfie.'
  },
  {
    q: 'Como funciona a cobrança de fotos extras?',
    a: 'Na criação da galeria, informe o limite de fotos do pacote e o valor por foto extra. Quando o cliente ultrapassar o pacote, o sistema calcula o valor automaticamente e permite pagamento via PIX / Mercado Pago.'
  },
  {
    q: 'Como encontro rápido as fotos escolhidas no Lightroom ou no Windows?',
    a: 'Abra a galeria e clique em "VER SELEÇÃO". Lá existem botões prontos para copiar os nomes dos arquivos no formato exato do Lightroom (separados por vírgula) ou do Windows Explorer — basta colar na busca da sua pasta!'
  },
  {
    q: 'O cliente finalizou a seleção sem querer. Consigo reabrir?',
    a: 'Sim! No card da galeria, clique em "DETALHES" (ou "REABRIR") e libere novamente a seleção para o cliente fazer ajustes.'
  },
  {
    q: 'As fotos ficam protegidas contra print e download indevido?',
    a: 'Sim. As fotos são otimizadas automaticamente para prova em tela com marca d\'água configurável e bloqueio de botão direito/arrasto. Você só libera o download se e quando desejar.'
  }
];

function StepVisual({ stepId }) {
  switch (stepId) {
    case 1:
      return (
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between bg-white border border-stone-200 rounded-lg px-3 py-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-stone-900 text-white flex items-center justify-center font-serif text-xs font-bold">
                W
              </div>
              <div>
                <div className="text-[11px] font-bold text-stone-900">Wilkson Fotografias</div>
                <div className="text-[9px] text-stone-500">Mensagem Padrão · WhatsApp · Pagamentos</div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-stone-900 text-white text-[9px] font-bold">
              ⚙️ Mensagem Padrão
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-white border border-stone-200 rounded-lg p-2">
              <div className="text-sm">⚙️</div>
              <div className="text-[10px] font-bold text-stone-800 mt-0.5">Texto Padrão</div>
              <div className="text-[9px] text-stone-500">Envio rápido</div>
            </div>
            <div className="bg-white border border-stone-200 rounded-lg p-2">
              <div className="text-sm">💬</div>
              <div className="text-[10px] font-bold text-stone-800 mt-0.5">WhatsApp</div>
              <div className="text-[9px] text-stone-500">Avisos automáticos</div>
            </div>
            <div className="bg-white border border-stone-200 rounded-lg p-2">
              <div className="text-sm">💳</div>
              <div className="text-[10px] font-bold text-stone-800 mt-0.5">PIX / Extras</div>
              <div className="text-[9px] text-stone-500">Receber extras</div>
            </div>
          </div>
        </div>
      );

    case 2:
      return (
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            <span className="px-2.5 py-1 rounded bg-white border border-stone-200 text-[9px] font-bold text-stone-500">GALERIAS</span>
            <span className="px-2.5 py-1 rounded bg-white border border-stone-200 text-[9px] font-bold text-stone-500">CLIENTES</span>
            <span className="px-2.5 py-1 rounded bg-stone-900 text-white text-[9px] font-bold ring-2 ring-amber-400/70">+ NOVO CLIENTE</span>
          </div>
          <div className="bg-white border border-stone-200 rounded-lg p-3 grid grid-cols-2 gap-2 text-[10px]">
            <div className="rounded-md bg-stone-50 border border-stone-200 px-2.5 py-1.5 text-stone-700">
              <span className="block text-[8px] uppercase text-stone-400 font-bold">Nome</span>
              Ana & Pedro
            </div>
            <div className="rounded-md bg-stone-50 border border-stone-200 px-2.5 py-1.5 text-stone-700">
              <span className="block text-[8px] uppercase text-stone-400 font-bold">WhatsApp</span>
              (11) 99999-0000
            </div>
            <div className="rounded-md bg-stone-50 border border-stone-200 px-2.5 py-1.5 text-stone-700">
              <span className="block text-[8px] uppercase text-stone-400 font-bold">E-mail</span>
              ana@email.com
            </div>
            <div className="rounded-md bg-stone-50 border border-stone-200 px-2.5 py-1.5 text-stone-700">
              <span className="block text-[8px] uppercase text-stone-400 font-bold">Senha</span>
              1234 (opcional)
            </div>
          </div>
        </div>
      );

    case 3:
      return (
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            <span className="px-2.5 py-1 rounded bg-white border border-stone-200 text-[9px] font-bold text-stone-500">+ NOVO CLIENTE</span>
            <span className="px-2.5 py-1 rounded bg-stone-900 text-white text-[9px] font-bold ring-2 ring-amber-400/70">+ NOVA GALERIA</span>
          </div>
          <div className="bg-white border border-stone-200 rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-bold text-stone-900">Casamento Ana & Pedro</span>
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[9px] font-bold">Casamentos</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-[9px]">
              <div className="rounded bg-stone-50 border border-stone-200 px-2 py-1">
                <span className="text-stone-400 block">Pacote</span>
                <strong className="text-stone-800">50 fotos</strong>
              </div>
              <div className="rounded bg-stone-50 border border-stone-200 px-2 py-1">
                <span className="text-stone-400 block">Foto extra</span>
                <strong className="text-stone-800">R$ 25,00</strong>
              </div>
              <div className="rounded bg-stone-50 border border-stone-200 px-2 py-1">
                <span className="text-stone-400 block">Prazo</span>
                <strong className="text-stone-800">15 dias</strong>
              </div>
            </div>
          </div>
        </div>
      );

    case 4:
      return (
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 space-y-2.5">
          <div className="bg-white border border-stone-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-5 h-5 rounded-md bg-stone-900 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                ⌄
              </span>
              <span className="text-[11px] font-bold text-stone-900 truncate">Casamento Ana & Pedro</span>
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[8px] font-bold shrink-0">EM ABERTO</span>
            </div>
            <span className="px-2.5 py-1 rounded bg-stone-900 text-white text-[9px] font-bold ring-2 ring-amber-400/70 shrink-0">
              + Vincular Cliente
            </span>
          </div>
          <div className="bg-white border border-stone-200 rounded-lg p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="text-stone-600">🔍 Buscar cliente cadastrado ou criar novo...</span>
              <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-bold shrink-0">Vincular Acesso</span>
            </div>
            <div className="flex items-center justify-between bg-stone-50 border border-stone-200 rounded px-2.5 py-1.5 text-[10px]">
              <span className="font-semibold text-stone-800">👤 Ana & Pedro · ana@email.com</span>
              <span className="text-[9px] text-red-600 font-semibold">✕ Desvincular</span>
            </div>
          </div>
        </div>
      );

    case 5:
      return (
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 space-y-2.5">
          <div className="bg-white border border-stone-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-stone-900 truncate">Casamento Ana & Pedro</span>
            <span className="px-2.5 py-1 rounded bg-stone-900 text-white text-[9px] font-bold ring-2 ring-amber-400/70">
              UPLOAD
            </span>
          </div>
          <div className="border-2 border-dashed border-stone-300 bg-white rounded-lg p-3 text-center">
            <div className="text-[10px] font-bold text-stone-700">Arraste a pasta de fotos ou clique para selecionar</div>
            <div className="mt-2 h-2 w-full bg-stone-200 rounded-full overflow-hidden">
              <div className="h-full w-3/4 bg-emerald-600 rounded-full" />
            </div>
            <div className="text-[9px] text-emerald-700 font-semibold mt-1">
              Otimização automática em WebP + envio paralelo rápido
            </div>
          </div>
        </div>
      );

    case 6:
      return (
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 space-y-2.5">
          <div className="bg-white border border-stone-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-stone-900">Enviar ao cliente:</span>
            <div className="flex flex-wrap gap-1.5">
              <span className="px-2.5 py-1 rounded bg-purple-50 border border-purple-200 text-purple-800 text-[9px] font-bold">
                🔗 COPIAR LINK
              </span>
              <span className="px-2.5 py-1 rounded bg-blue-600 text-white text-[9px] font-bold ring-2 ring-amber-400/70">
                ✉️ GERAR / ENVIAR LINK
              </span>
            </div>
          </div>
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-[10px] text-emerald-900">
            <strong>Mensagem pronta no WhatsApp:</strong> já vai preenchida com nome do cliente, link mágico, prazo e senha automaticamente!
          </div>
        </div>
      );

    case 7:
    default:
      return (
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 space-y-2.5">
          <div className="bg-white border border-stone-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9px] font-bold">FINALIZADA</span>
              <span className="text-[10px] font-bold text-stone-800">54 fotos escolhidas (4 extras)</span>
            </div>
            <span className="px-2.5 py-1 rounded bg-emerald-600 text-white text-[9px] font-bold ring-2 ring-amber-400/70">
              VER SELEÇÃO
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[9px]">
            <div className="bg-white border border-stone-200 rounded-lg p-2">
              <strong className="text-stone-900 block">📋 Copiar p/ Lightroom</strong>
              <span className="text-stone-500">Filtra todas as escolhidas em 1 clique</span>
            </div>
            <div className="bg-white border border-stone-200 rounded-lg p-2">
              <strong className="text-stone-900 block">🪟 Copiar p/ Windows</strong>
              <span className="text-stone-500">Cole na busca da pasta de RAWs</span>
            </div>
          </div>
        </div>
      );
  }
}

export default function PhotographerGuideModal({
  brandName = 'Wilkson Fotografias',
  photographerProfile = null,
  clientesCount = 0,
  eventosCount = 0,
  onNavigateTab,
  onOpenProfileModal,
  onOpenSuggestionModal,
  onClose
}) {
  const [viewTab, setViewTab] = useState('steps'); // 'steps' | 'faq'
  const [activeStep, setActiveStep] = useState(0);
  const [openFaqIndex, setOpenFaqIndex] = useState(0);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const hasBrandConfigured = Boolean(photographerProfile?.logo_url || photographerProfile?.whatsapp || photographerProfile?.studio_name);
  const hasClients = clientesCount > 0;
  const hasGalleries = eventosCount > 0;

  const steps = [
    {
      id: 1,
      shortTitle: 'Ajustes',
      title: '1. Revise suas mensagens e configurações',
      badge: hasBrandConfigured ? 'Configurado' : 'Recomendado 1º',
      done: hasBrandConfigured,
      summary: 'Deixe as mensagens padrão do WhatsApp e os dados de pagamento prontos antes de enviar a primeira galeria.',
      bullets: [
        'Acesse a aba "⚙️ MENSAGEM PADRÃO" para revisar os textos automáticos de envio e autocadastro.',
        'Configure o WhatsApp oficial (se desejar) para enviar avisos automáticos ao cliente.',
        'Em "💳 PAGAMENTOS & RELATÓRIOS", acompanhe cobranças PIX e fotos extras.'
      ],
      tip: 'Os textos configurados aqui são preenchidos automaticamente com o nome do cliente, link e prazo na hora de compartilhar.',
      actionLabel: onOpenProfileModal ? 'Abrir Minha Marca & Plano' : 'Abrir Mensagem Padrão',
      onAction: () => {
        onClose?.();
        if (onOpenProfileModal) {
          onOpenProfileModal('brand');
        } else {
          onNavigateTab?.('template');
        }
      }
    },
    {
      id: 2,
      shortTitle: 'Cliente',
      title: '2. Cadastre seu cliente (ou use Autocadastro)',
      badge: hasClients ? `${clientesCount} cadastrado${clientesCount === 1 ? '' : 's'}` : 'Passo 2',
      done: hasClients,
      summary: 'Registre quem vai receber a galeria para liberar o acesso individual com controle de seleção.',
      bullets: [
        'Acesse a aba "+ NOVO CLIENTE" no painel.',
        'Preencha Nome, E-mail e WhatsApp (a senha é opcional, mas ajuda na privacidade).',
        'Para eventos grandes (formaturas, eventos corporativos), você pode pular esta etapa e deixar o cliente se cadastrar direto pelo link com o Autocadastro.'
      ],
      tip: 'Você pode vincular o mesmo cliente a várias galerias no futuro sem precisar cadastrá-lo de novo.',
      actionLabel: 'Ir para + Novo Cliente',
      onAction: () => {
        onClose?.();
        onNavigateTab?.('new-client');
      }
    },
    {
      id: 3,
      shortTitle: 'Galeria',
      title: '3. Crie a galeria e defina as regras',
      badge: hasGalleries ? `${eventosCount} criada${eventosCount === 1 ? '' : 's'}` : 'Passo 3',
      done: hasGalleries,
      summary: 'Configure o nome do ensaio/evento, o limite do pacote e as proteções.',
      bullets: [
        'Clique na aba "+ NOVA GALERIA".',
        'Informe o título, categoria, prazo de escolha, quantidade de fotos incluídas no pacote e valor da foto extra.',
        'Vincule o cliente já cadastrado (ou ative "Permitir autocadastro") e escolha se quer marca d\'água e reconhecimento facial.'
      ],
      tip: 'Você pode editar qualquer regra depois clicando em "DETALHES" dentro do card da galeria.',
      actionLabel: 'Ir para + Nova Galeria',
      onAction: () => {
        onClose?.();
        onNavigateTab?.('new-gallery');
      }
    },
    {
      id: 4,
      shortTitle: 'Vincular',
      title: '4. Vincule clientes à galeria já criada',
      badge: 'Passo 4',
      done: false,
      summary: 'Depois de criar a galeria, você pode adicionar um ou vários clientes nela a qualquer momento.',
      bullets: [
        'Na aba "GALERIAS", clique na setinha (⌄) à esquerda do nome da galeria para expandir os detalhes (ou clique direto no botão "👤 Vincular Cliente").',
        'Clique em "+ Vincular Cliente", escolha um cliente já cadastrado na busca (ou cadastre um novo ali mesmo) e confirme em "Vincular Acesso".',
        'Cada cliente vinculado ganha controle próprio de seleção (e você pode ajustar o limite individual ou remover clicando em "✕ Desvincular").'
      ],
      tip: 'Ideal quando você cria a galeria primeiro para já subir as fotos e só vincula os clientes depois — ou quando várias pessoas (ex.: pais, padrinhos, formandos) precisam acessar a mesma galeria.',
      actionLabel: 'Ir para minhas Galerias',
      onAction: () => {
        onClose?.();
        onNavigateTab?.('overview');
      }
    },
    {
      id: 5,
      shortTitle: 'Fotos',
      title: '5. Suba as fotos na galeria',
      badge: 'Passo 5',
      done: false,
      summary: 'Envie as fotos em lote com otimização automática — rápido e sem travar.',
      bullets: [
        'Na aba "GALERIAS", localize a galeria criada e clique no botão "📤 SUBIR FOTOS" (ou "UPLOAD").',
        'Arraste as fotos do seu computador ou clique para selecionar (pode subir centenas de fotos de uma vez).',
        'Depois do envio, clique em "VER" ou "DETALHES" se quiser escolher a foto de capa ou organizar por categorias/momentos.'
      ],
      tip: 'Não precisa reduzir o tamanho das fotos antes: o sistema gera versões leves e rápidas automaticamente para a prova do cliente.',
      actionLabel: 'Ir para minhas Galerias',
      onAction: () => {
        onClose?.();
        onNavigateTab?.('overview');
      }
    },
    {
      id: 6,
      shortTitle: 'Enviar Link',
      title: '6. Envie o link para o cliente selecionar',
      badge: 'Passo 6',
      done: false,
      summary: 'Compartilhe o acesso em segundos pelo WhatsApp ou e-mail com mensagem pronta.',
      bullets: [
        'No card da galeria, clique em "GERAR / ENVIAR LINK" (ou em "COPIAR LINK" para colar onde preferir).',
        'O sistema monta a mensagem automaticamente com o link, prazo e credenciais do cliente.',
        'Quer personalizar o texto padrão que vai no WhatsApp? Use a aba "⚙️ MENSAGEM PADRÃO".'
      ],
      tip: 'Sempre que o cliente abrir a galeria ou finalizar a escolha, você acompanha tudo na aba "🕒 HISTÓRICO".',
      actionLabel: 'Configurar Mensagem Padrão',
      onAction: () => {
        onClose?.();
        onNavigateTab?.('template');
      }
    },
    {
      id: 7,
      shortTitle: 'Seleção',
      title: '7. Acompanhe a seleção e exporte para edição',
      badge: 'Passo 7',
      done: false,
      summary: 'Receba as fotos escolhidas, confira extras e filtre tudo no Lightroom ou Windows em 1 clique.',
      bullets: [
        'Clique em "VER SELEÇÃO" no card da galeria para ver exatamente quais fotos o cliente favoritou e os comentários.',
        'Use os botões de cópia rápida para filtrar os arquivos direto no Lightroom Classic ou no Windows Explorer.',
        'Se houver fotos extras, acompanhe a confirmação do pagamento na aba "💳 PAGAMENTOS & RELATÓRIOS".'
      ],
      tip: 'Todo o histórico de acessos, seleções e pagamentos fica salvo no painel para você consultar quando precisar.',
      actionLabel: 'Ir para minhas Galerias',
      onAction: () => {
        onClose?.();
        onNavigateTab?.('overview');
      }
    }
  ];

  const current = steps[activeStep] || steps[0];

  return (
    <div
      className="fixed inset-0 z-[125] bg-stone-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="bg-white w-full max-w-3xl max-h-[92vh] rounded-2xl shadow-2xl border border-stone-200 flex flex-col overflow-hidden animate-scale-in">
        {/* Cabeçalho */}
        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-stone-200 flex items-start justify-between gap-4 bg-stone-50/70">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-stone-900 text-white text-sm shadow-xs">
                📖
              </span>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-stone-900 leading-tight">
                  Guia Prático do Fotógrafo
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  Passo a passo visual de como criar galerias, subir fotos e enviar para seus clientes no {brandName}.
                </p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-200/70 transition-colors"
            aria-label="Fechar guia"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Abas do modal: Passo a Passo | Dúvidas Rápidas */}
        <div className="px-5 sm:px-6 pt-3 border-b border-stone-200 flex items-center justify-between gap-3 bg-white">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setViewTab('steps')}
              className={`pb-2.5 text-xs font-bold border-b-2 transition-colors ${
                viewTab === 'steps'
                  ? 'border-stone-900 text-stone-900'
                  : 'border-transparent text-stone-500 hover:text-stone-800'
              }`}
            >
              🗺️ Fluxo Completo (7 passos)
            </button>
            <button
              type="button"
              onClick={() => setViewTab('faq')}
              className={`pb-2.5 text-xs font-bold border-b-2 transition-colors ${
                viewTab === 'faq'
                  ? 'border-stone-900 text-stone-900'
                  : 'border-transparent text-stone-500 hover:text-stone-800'
              }`}
            >
              ❓ Dúvidas Rápidas ({FAQ_ITEMS.length})
            </button>
          </div>
          <span className="hidden sm:inline text-[11px] font-semibold text-stone-500 pb-2.5">
            Passo {activeStep + 1} de {steps.length}
          </span>
        </div>

        {/* Conteúdo rolável */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5">
          {viewTab === 'faq' ? (
            <div className="space-y-2.5">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div
                    key={item.q}
                    className="rounded-xl border border-stone-200 bg-white overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaqIndex(isOpen ? -1 : idx)}
                      className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-stone-50 transition-colors"
                    >
                      <span className="text-xs sm:text-sm font-bold text-stone-900">{item.q}</span>
                      <span className="text-stone-500 text-sm font-bold shrink-0">
                        {isOpen ? '−' : '+'}
                      </span>
                    </button>
                    {isOpen && (
                      <div className="px-4 pb-3.5 pt-1 text-xs sm:text-[13px] text-stone-600 leading-relaxed border-t border-stone-100 bg-stone-50/60">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-5">
              {/* Linha do tempo / Stepper clicável */}
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                {steps.map((s, idx) => {
                  const isActive = idx === activeStep;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setActiveStep(idx)}
                      className={`px-2 py-2 rounded-xl border text-center transition-all ${
                        isActive
                          ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                          : s.done
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100/70'
                          : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      <div className="text-[10px] font-bold flex items-center justify-center gap-1">
                        <span>{s.done && !isActive ? '✓' : s.id}</span>
                      </div>
                      <div className="text-[10px] font-semibold truncate mt-0.5">{s.shortTitle}</div>
                    </button>
                  );
                })}
              </div>

              {/* Card principal da etapa selecionada */}
              <div className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-stone-100 text-stone-700 border border-stone-200">
                      {current.badge}
                    </span>
                    <h3 className="text-base sm:text-lg font-bold text-stone-900 mt-1.5">
                      {current.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-stone-600 mt-0.5">
                      {current.summary}
                    </p>
                  </div>
                  {current.actionLabel && (
                    <button
                      type="button"
                      onClick={current.onAction}
                      className="px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold shadow-xs transition-colors shrink-0"
                    >
                      {current.actionLabel} →
                    </button>
                  )}
                </div>

                {/* Prévia visual esquemática da tela */}
                <StepVisual stepId={current.id} />

                {/* Passos objetivos */}
                <ol className="space-y-2">
                  {current.bullets.map((line, i) => (
                    <li key={i} className="flex items-start gap-2.5 text-xs sm:text-[13px] text-stone-700 leading-relaxed">
                      <span className="w-5 h-5 rounded-full bg-stone-900 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {i + 1}
                      </span>
                      <span>{line}</span>
                    </li>
                  ))}
                </ol>

                {/* Dica prática */}
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-950 flex items-start gap-2">
                  <span className="text-sm shrink-0">💡</span>
                  <span>
                    <strong>Dica prática:</strong> {current.tip}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Rodapé com navegação Anterior/Próximo e atalho de sugestão */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-stone-200 bg-stone-50 flex flex-wrap items-center justify-between gap-3">
          {onOpenSuggestionModal ? (
            <button
              type="button"
              onClick={() => {
                onClose?.();
                onOpenSuggestionModal?.();
              }}
              className="text-xs font-semibold text-amber-900 hover:underline inline-flex items-center gap-1"
            >
              <span>💡</span>
              <span>Faltou algo? Envie uma sugestão</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            {viewTab === 'steps' && (
              <>
                <button
                  type="button"
                  disabled={activeStep === 0}
                  onClick={() => setActiveStep((prev) => Math.max(0, prev - 1))}
                  className="px-3.5 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-40 text-stone-800 text-xs font-semibold transition-colors"
                >
                  ← Anterior
                </button>
                {activeStep < steps.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setActiveStep((prev) => Math.min(steps.length - 1, prev + 1))}
                    className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold transition-colors"
                  >
                    Próximo passo →
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                  >
                    Entendi, começar! ✓
                  </button>
                )}
              </>
            )}
            {viewTab === 'faq' && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold transition-colors"
              >
                Fechar
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
