import React, { useEffect, useMemo, useState } from 'react';
import { collection, deleteDoc, doc, getDoc, onSnapshot, orderBy, query, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

const EVENT_TYPES = [
  { key: 'casamento', label: 'Casamento' },
  { key: 'quinze_anos', label: 'Debutante / 15 Anos' },
  { key: 'formatura', label: 'Formatura ABC' },
  { key: 'infantil', label: 'Festa Infantil' },
  { key: 'ensaio', label: 'Ensaio Fotográfico' },
];

const DEFAULT_TEMPLATES = {
  casamento: `PARTES
CONTRATANTE: {NOME_CONTRATANTE}, CPF nº {CPF_CONTRATANTE}, e-mail: {EMAIL_CONTRATANTE}, telefone: {TELEFONE_CONTRATANTE}, doravante denominado(a) CONTRATANTE.
CONTRATADO: WILKSON FOTOGRAFIAS, fotógrafo profissional, doravante denominado CONTRATADO.

CLÁUSULA 1ª – DO OBJETO
1.1. O presente contrato tem por objeto a prestação de serviços de cobertura fotográfica do casamento "{EVENTO}", a realizar-se em {DATA_EVENTO}, no local: {LOCAL_EVENTO}.
1.2. O serviço contratado compreende a cobertura das etapas previstas no pacote escolhido (incluindo making of da noiva, cerimônia, recepção e ensaio pré-casamento, quando contemplados no pacote).

CLÁUSULA 2ª – DO PACOTE E ENTREGA DO MATERIAL
2.1. O material a ser entregue pelo CONTRATADO ao(à) CONTRATANTE consiste no Pacote {NOME_PACOTE}, incluindo os seguintes itens:
{ITENS_PACOTE}
{OBSERVACOES}
2.2. O prazo para entrega do material final é de até 60 (sessenta) dias úteis, contados a partir da data do evento (e, havendo álbum, após a aprovação final da seleção/diagramação).
2.3. Fica expressamente acordado que os arquivos brutos (formato RAW) não serão entregues em nenhuma hipótese, garantindo o padrão artístico e profissional da edição.

CLÁUSULA 3ª – DAS OBRIGAÇÕES
3.1. Compete ao CONTRATADO: prestar o serviço com zelo, pontualidade, utilizar equipamentos adequados e realizar o backup seguro dos arquivos digitais por um período mínimo de 12 (doze) meses.
3.2. Compete ao CONTRATANTE: realizar os pagamentos nas datas e valores acordados, informar previamente o cronograma do casamento e garantir acesso adequado à equipe fotográfica durante o making of, cerimônia e recepção.

CLÁUSULA 4ª – DO VALOR E FORMA DE PAGAMENTO
4.1. O valor total do presente contrato é de {VALOR_TOTAL}.
4.2. O pagamento será realizado da seguinte forma: {FORMA_PAGAMENTO}.

CLÁUSULA 5ª – DO CANCELAMENTO
5.1. Em caso de rescisão imotivada por parte do(a) CONTRATANTE antes do início dos trabalhos, será retido o valor correspondente a 30% do total contratado a título de multa compensatória, reserva exclusiva de data e custos administrativos. Valores pagos excedentes serão restituídos.

CLÁUSULA 6ª – DO DIREITO DE USO DE IMAGEM
6.1. O(A) CONTRATANTE autoriza o CONTRATADO a utilizar fotografias selecionadas do evento em seu portfólio, site oficial, mostruários e redes sociais para fins de divulgação artística e profissional, respeitando sempre a dignidade dos envolvidos, salvo solicitação expressa em contrário por escrito.

CLÁUSULA 7ª – DO FORO
7.1. As partes elegem o foro da Comarca de {CIDADE_FORO} para dirimir quaisquer dúvidas ou litígios decorrentes do presente contrato, com renúncia expressa a qualquer outro.

{CIDADE_FORO}, {DATA_EXTENSO}.`,

  quinze_anos: `PARTES
CONTRATANTE: {NOME_CONTRATANTE}, CPF nº {CPF_CONTRATANTE}, e-mail: {EMAIL_CONTRATANTE}, telefone: {TELEFONE_CONTRATANTE}, doravante denominado(a) CONTRATANTE.
CONTRATADO: WILKSON FOTOGRAFIAS, fotógrafo profissional, doravante denominado CONTRATADO.

CLÁUSULA 1ª – DO OBJETO
1.1. O presente contrato tem por objeto a prestação de serviços de cobertura fotográfica do evento de 15 anos / debutante "{EVENTO}", a realizar-se em {DATA_EVENTO}, no local: {LOCAL_EVENTO}.
1.2. O serviço contratado compreende a cobertura das etapas previstas no pacote escolhido (a partir do making of da debutante até o encerramento após todos os protocolos oficiais da festa, além do ensaio fotográfico quando incluso no pacote).

CLÁUSULA 2ª – DO PACOTE E ENTREGA DO MATERIAL
2.1. O material a ser entregue pelo CONTRATADO ao(à) CONTRATANTE consiste no Pacote {NOME_PACOTE}, incluindo os seguintes itens:
{ITENS_PACOTE}
{OBSERVACOES}
2.2. O prazo para entrega do material final é de até 60 (sessenta) dias úteis, contados a partir da data do evento (e, havendo álbum, após a aprovação final da seleção/diagramação).
2.3. Fica expressamente acordado que os arquivos brutos (formato RAW) não serão entregues em nenhuma hipótese, garantindo o padrão artístico e profissional da edição.

CLÁUSULA 3ª – DAS OBRIGAÇÕES
3.1. Compete ao CONTRATADO: prestar o serviço com zelo, pontualidade, utilizar equipamentos adequados e realizar o backup seguro dos arquivos digitais por um período mínimo de 12 (doze) meses.
3.2. Compete ao CONTRATANTE: realizar os pagamentos nas datas e valores acordados, informar previamente o roteiro/protocolos da festa e conduzir a debutante aos locais e horários programados para o ensaio e making of.

CLÁUSULA 4ª – DO VALOR E FORMA DE PAGAMENTO
4.1. O valor total do presente contrato é de {VALOR_TOTAL}.
4.2. O pagamento será realizado da seguinte forma: {FORMA_PAGAMENTO}.

CLÁUSULA 5ª – DO CANCELAMENTO
5.1. Em caso de rescisão imotivada por parte do(a) CONTRATANTE antes do início dos trabalhos, será retido o valor correspondente a 30% do total contratado a título de multa compensatória, reserva de data e custos administrativos. Valores pagos excedentes serão restituídos.

CLÁUSULA 6ª – DO DIREITO DE USO DE IMAGEM
6.1. O(A) CONTRATANTE, inclusive na qualidade de responsável legal quando aplicável, autoriza o CONTRATADO a utilizar fotografias selecionadas do evento em seu portfólio, site oficial e redes sociais para fins de divulgação artística e profissional, salvo solicitação expressa em contrário por escrito.

CLÁUSULA 7ª – DO FORO
7.1. As partes elegem o foro da Comarca de {CIDADE_FORO} para dirimir quaisquer dúvidas ou litígios decorrentes do presente contrato, com renúncia expressa a qualquer outro.

{CIDADE_FORO}, {DATA_EXTENSO}.`,

  formatura: `PARTES
CONTRATANTE: {NOME_CONTRATANTE}, CPF nº {CPF_CONTRATANTE}, e-mail: {EMAIL_CONTRATANTE}, telefone: {TELEFONE_CONTRATANTE}, responsável legal pelo(a) formando(a) referente ao evento "{EVENTO}", doravante denominado(a) CONTRATANTE.
CONTRATADO: WILKSON FOTOGRAFIAS, fotógrafo profissional, doravante denominado CONTRATADO.

CLÁUSULA 1ª – DO OBJETO
1.1. O presente contrato tem por objeto a prestação de serviços de cobertura fotográfica dos eventos relacionados à formatura infantil "{EVENTO}" ({DATA_EVENTO} – {LOCAL_EVENTO}).
1.2. O serviço contratado compreende a cobertura das etapas e sessões fotográficas oficiais da formatura infantil (FOTOS CONVITE, AULA DA SAUDADE, NANACOC / NOITE DO PIJAMA, BAILE DE FORMATURA).

CLÁUSULA 2ª – DO PACOTE E ENTREGA DO MATERIAL
2.1. O material a ser entregue pelo CONTRATADO ao(à) CONTRATANTE consiste no Pacote {NOME_PACOTE}, incluindo os seguintes itens:
{ITENS_PACOTE}
{OBSERVACOES}
2.2. O prazo para entrega do material final é de até 60 (sessenta) dias úteis, contados a partir da data do último evento da formatura.
2.3. Fica expressamente acordado que os arquivos brutos (formato RAW) não serão entregues em nenhuma hipótese, garantindo o padrão artístico e profissional da edição.

CLÁUSULA 3ª – DAS OBRIGAÇÕES
3.1. Compete ao CONTRATADO: prestar o serviço com zelo, pontualidade, utilizar equipamentos adequados e realizar o backup seguro dos arquivos digitais por um período mínimo de 12 (doze) meses.
3.2. Compete ao CONTRATANTE: realizar os pagamentos nas datas e valores acordados e conduzir o(a) formando(a) aos locais e horários programados para as sessões fotográficas.

CLÁUSULA 4ª – DO VALOR E FORMA DE PAGAMENTO
4.1. O valor total do presente contrato é de {VALOR_TOTAL}.
4.2. O pagamento será realizado da seguinte forma: {FORMA_PAGAMENTO}.

CLÁUSULA 5ª – DO CANCELAMENTO
5.1. Em caso de rescisão imotivada por parte do(a) CONTRATANTE antes do início dos trabalhos, será retido o valor correspondente a 30% do total contratado a título de multa compensatória e custos administrativos. Valores pagos excedentes serão restituídos.

CLÁUSULA 6ª – DO DIREITO DE USO DE IMAGEM
6.1. O(A) CONTRATANTE, na qualidade de responsável legal pelo(a) formando(a), autoriza o CONTRATADO a utilizar fotografias selecionadas em seu portfólio, site oficial e redes sociais para fins de divulgação artística e profissional, salvo solicitação expressa em contrário por escrito.

CLÁUSULA 7ª – DO FORO
7.1. As partes elegem o foro da Comarca de {CIDADE_FORO} para dirimir quaisquer dúvidas ou litígios decorrentes do presente contrato, com renúncia expressa a qualquer outro.

{CIDADE_FORO}, {DATA_EXTENSO}.`,

  infantil: `PARTES
CONTRATANTE: {NOME_CONTRATANTE}, CPF nº {CPF_CONTRATANTE}, e-mail: {EMAIL_CONTRATANTE}, telefone: {TELEFONE_CONTRATANTE}, doravante denominado(a) CONTRATANTE.
CONTRATADO: WILKSON FOTOGRAFIAS, fotógrafo profissional, doravante denominado CONTRATADO.

CLÁUSULA 1ª – DO OBJETO
1.1. O presente contrato tem por objeto a prestação de serviços de cobertura fotográfica da festa infantil "{EVENTO}", a realizar-se em {DATA_EVENTO}, no local: {LOCAL_EVENTO}.
1.2. O serviço contratado compreende a cobertura fotográfica completa da celebração (decoração, momentos em família, brincadeiras, convidados e parabéns), bem como ensaio fotográfico prévio apenas quando expressamente incluído no pacote escolhido.

CLÁUSULA 2ª – DO PACOTE E ENTREGA DO MATERIAL
2.1. O material a ser entregue pelo CONTRATADO ao(à) CONTRATANTE consiste no Pacote {NOME_PACOTE}, incluindo os seguintes itens:
{ITENS_PACOTE}
{OBSERVACOES}
2.2. O prazo para entrega do material final digital é de até 30 (trinta) dias úteis após a festa; nos pacotes com álbum impresso, o prazo de produção e entrega será contado após a aprovação da seleção/diagramação.
2.3. Fica expressamente acordado que os arquivos brutos (formato RAW) não serão entregues em nenhuma hipótese, garantindo o padrão artístico e profissional da edição.

CLÁUSULA 3ª – DAS OBRIGAÇÕES
3.1. Compete ao CONTRATADO: prestar o serviço com zelo, pontualidade, utilizar equipamentos adequados e realizar o backup seguro dos arquivos digitais por um período mínimo de 12 (doze) meses.
3.2. Compete ao CONTRATANTE: realizar os pagamentos nas datas e valores acordados, informar o horário exato de início da festa e garantir condições adequadas para a realização dos registros fotográficos.

CLÁUSULA 4ª – DO VALOR E FORMA DE PAGAMENTO
4.1. O valor total do presente contrato é de {VALOR_TOTAL}.
4.2. O pagamento será realizado da seguinte forma: {FORMA_PAGAMENTO}.

CLÁUSULA 5ª – DO CANCELAMENTO
5.1. Em caso de rescisão imotivada por parte do(a) CONTRATANTE antes do início dos trabalhos, será retido o valor correspondente a 30% do total contratado a título de multa compensatória, reserva de data e custos administrativos. Valores pagos excedentes serão restituídos.

CLÁUSULA 6ª – DO DIREITO DE USO DE IMAGEM
6.1. O(A) CONTRATANTE, na qualidade de responsável legal pela criança, autoriza o CONTRATADO a utilizar fotografias selecionadas da festa em seu portfólio, site oficial e redes sociais para fins de divulgação artística e profissional, salvo solicitação expressa em contrário por escrito.

CLÁUSULA 7ª – DO FORO
7.1. As partes elegem o foro da Comarca de {CIDADE_FORO} para dirimir quaisquer dúvidas ou litígios decorrentes do presente contrato, com renúncia expressa a qualquer outro.

{CIDADE_FORO}, {DATA_EXTENSO}.`,

  ensaio: `PARTES
CONTRATANTE: {NOME_CONTRATANTE}, CPF nº {CPF_CONTRATANTE}, e-mail: {EMAIL_CONTRATANTE}, telefone: {TELEFONE_CONTRATANTE}, doravante denominado(a) CONTRATANTE.
CONTRATADO: WILKSON FOTOGRAFIAS, fotógrafo profissional, doravante denominado CONTRATADO.

CLÁUSULA 1ª – DO OBJETO
1.1. O presente contrato tem por objeto a realização de ensaio fotográfico "{EVENTO}", agendado para {DATA_EVENTO}, no local: {LOCAL_EVENTO}.
1.2. O serviço contratado compreende exclusivamente a sessão fotográfica programada e a edição artística das imagens previstas no pacote escolhido.

CLÁUSULA 2ª – DO PACOTE E ENTREGA DO MATERIAL
2.1. O material a ser entregue pelo CONTRATADO ao(à) CONTRATANTE consiste no Pacote {NOME_PACOTE}, incluindo os seguintes itens:
{ITENS_PACOTE}
{OBSERVACOES}
2.2. O link da galeria online para seleção será enviado em até 5 (cinco) dias úteis após o ensaio, e a entrega final das fotos editadas em alta resolução ocorrerá em até 15 (quinze) dias úteis após a conclusão da seleção. Fotos extras escolhidas além do pacote serão cobradas conforme tabela vigente.
2.3. Fica expressamente acordado que os arquivos brutos (formato RAW) não serão entregues em nenhuma hipótese, garantindo o padrão artístico e profissional da edição.

CLÁUSULA 3ª – DAS OBRIGAÇÕES
3.1. Compete ao CONTRATADO: prestar o serviço com zelo, pontualidade, utilizar equipamentos adequados e realizar o backup seguro dos arquivos digitais por um período mínimo de 12 (doze) meses.
3.2. Compete ao CONTRATANTE: realizar os pagamentos nas datas e valores acordados e comparecer pontualmente ao local e horário combinados para a sessão.

CLÁUSULA 4ª – DO VALOR E FORMA DE PAGAMENTO
4.1. O valor total do presente contrato é de {VALOR_TOTAL}.
4.2. O pagamento será realizado da seguinte forma: {FORMA_PAGAMENTO}.

CLÁUSULA 5ª – DO REAGENDAMENTO E CANCELAMENTO
5.1. Em caso de chuva (ensaios externos) ou imprevisto justificado com aviso prévio mínimo de 48 horas, o ensaio poderá ser reagendado sem custo adicional conforme disponibilidade de agenda.
5.2. Em caso de cancelamento definitivo por parte do(a) CONTRATANTE antes da realização do ensaio, será retido o valor correspondente a 30% do total contratado a título de multa compensatória e reserva de agenda. Valores pagos excedentes serão restituídos.

CLÁUSULA 6ª – DO DIREITO DE USO DE IMAGEM
6.1. O(A) CONTRATANTE autoriza o CONTRATADO a utilizar fotografias selecionadas do ensaio em seu portfólio, site oficial e redes sociais para fins de divulgação artística e profissional, salvo solicitação expressa em contrário por escrito.

CLÁUSULA 7ª – DO FORO
7.1. As partes elegem o foro da Comarca de {CIDADE_FORO} para dirimir quaisquer dúvidas ou litígios decorrentes do presente contrato, com renúncia expressa a qualquer outro.

{CIDADE_FORO}, {DATA_EXTENSO}.`,
};

const DEFAULT_PACKAGES = [
  // CASAMENTO (PDF CASAMENTO 2026)
  {
    id: 'cas_amor_eterno',
    eventType: 'casamento',
    name: 'Amor Eterno',
    price: '4.400,00',
    paymentTerms: '4x de R$ 1.100,00',
    items: [
      'a) 30 fotos do ensaio pré-casamento.',
      'b) Todas as fotos do evento em alta resolução.',
      'c) Making of da noiva.',
      'd) Cobertura completa da cerimônia e recepção.',
      'e) Álbum 30x30 + Estojo em madeira personalizado.',
      'f) Pôster 30x45 + Pen drive personalizado.',
      'g) Brinde: Vídeo especial para Reels (edição artística).',
    ].join('\n'),
  },
  {
    id: 'cas_aliancas_douradas',
    eventType: 'casamento',
    name: 'Alianças Douradas',
    price: '3.700,00',
    paymentTerms: '4x de R$ 925,00',
    items: [
      'a) 02 fotógrafos cobrindo o evento.',
      'b) 25 fotos do ensaio pré-casamento.',
      'c) Todas as fotos do evento em alta resolução.',
      'd) Making of da noiva.',
      'e) Cobertura completa da cerimônia e recepção.',
      'f) Álbum 20x30 + Estojo tradicional + Fotos em mídia.',
    ].join('\n'),
  },
  {
    id: 'cas_lua_de_mel',
    eventType: 'casamento',
    name: 'Lua de Mel',
    price: '2.850,00',
    paymentTerms: '3x de R$ 950,00',
    items: [
      'a) 02 fotógrafos cobrindo o evento.',
      'b) 20 fotos do ensaio pré-casamento.',
      'c) Todas as fotos do evento em alta resolução.',
      'd) Making of da noiva.',
      'e) Cobertura completa da cerimônia e recepção.',
      'f) Entrega das fotos em mídia.',
    ].join('\n'),
  },
  {
    id: 'cas_memorias',
    eventType: 'casamento',
    name: 'Memórias',
    price: '2.400,00',
    paymentTerms: '3x de R$ 800,00',
    items: [
      'a) 02 fotógrafos cobrindo o evento.',
      'b) Todas as fotos do evento em alta resolução.',
      'c) Making of da noiva.',
      'd) Cobertura completa da cerimônia e recepção.',
    ].join('\n'),
  },

  // DEBUTANTE / 15 ANOS (PDF DEBUTANTE)
  {
    id: 'deb_ouro',
    eventType: 'quinze_anos',
    name: 'Ouro (Debutante)',
    price: '4.000,00',
    paymentTerms: '4x de R$ 1.000,00',
    items: [
      'a) 02 fotógrafos no dia do evento (a partir do making of até o encerramento após todos os protocolos oficiais).',
      'b) Ensaio fotográfico (20 fotos do dia do ensaio).',
      'c) Making of da debutante e cobertura completa da festa.',
      'd) Todas as fotos do evento (± 600 fotos).',
      'e) Álbum encadernado 20x30 com 28 páginas + Estojo personalizado fotográfico.',
      'f) Pen drive personalizado.',
    ].join('\n'),
  },
  {
    id: 'deb_prata',
    eventType: 'quinze_anos',
    name: 'Prata (Debutante)',
    price: '2.600,00',
    paymentTerms: '4x de R$ 650,00',
    items: [
      'a) 01 fotógrafo no dia do evento (a partir do making of até o encerramento após todos os protocolos oficiais).',
      'b) 15 fotos do ensaio.',
      'c) Cobertura completa da festa — todas as fotos do evento (± 600 fotos).',
      'd) Pen drive personalizado.',
    ].join('\n'),
  },
  {
    id: 'deb_bronze',
    eventType: 'quinze_anos',
    name: 'Bronze (Debutante)',
    price: '2.100,00',
    paymentTerms: '3x de R$ 700,00',
    items: [
      'a) 01 fotógrafo no dia do evento (a partir do making of até o encerramento após todos os protocolos oficiais).',
      'b) Todas as fotos do evento (± 600 fotos) entregues por galeria online.',
      'c) Pen drive personalizado.',
    ].join('\n'),
  },

  // FORMATURA ABC (PDF FORMATURA 2026)
  {
    id: 'form_dei_bambini',
    eventType: 'formatura',
    name: 'Pacote Dei Bambini',
    price: '2.596,00',
    paymentTerms: '4x de R$ 649,00',
    items: [
      'a) 80 fotos editadas.',
      'b) Cobertura completa: Aula da Saudade, Noite do Pijama, Fotos Convite e Baile de Formatura.',
      'c) Álbum 20x30 com 28 páginas + Estojo em madeira personalizado.',
      'd) Pen drive personalizado.',
      'e) Brinde: Vídeo geral do baile.',
    ].join('\n'),
  },
  {
    id: 'form_pequenos_leitores',
    eventType: 'formatura',
    name: 'Pequenos Leitores',
    price: '2.396,00',
    paymentTerms: '4x de R$ 599,00',
    items: [
      'a) 70 fotos editadas.',
      'b) Cobertura completa: Aula da Saudade, Noite do Pijama, Fotos Convite e Baile de Formatura.',
      'c) Álbum 20x30 com 24 páginas + Estojo tradicional.',
      'd) Pen drive.',
      'e) Brinde: Vídeo geral do baile.',
    ].join('\n'),
  },
  {
    id: 'form_lepetit',
    eventType: 'formatura',
    name: 'LePetit',
    price: '1.996,00',
    paymentTerms: '4x de R$ 499,00',
    items: [
      'a) 60 fotos editadas.',
      'b) Cobertura completa: Aula da Saudade, Noite do Pijama, Fotos Convite e Baile de Formatura.',
      'c) Álbum 20x30 com 20 páginas.',
      'd) Brinde: Vídeo geral do baile.',
    ].join('\n'),
  },
  {
    id: 'form_abc',
    eventType: 'formatura',
    name: 'ABC',
    price: '1.196,00',
    paymentTerms: '4x de R$ 299,00',
    items: [
      'a) 50 fotos editadas.',
      'b) Cobertura completa: Aula da Saudade, Noite do Pijama, Fotos Convite e Baile de Formatura.',
      'c) Brinde: Vídeo geral do baile.',
    ].join('\n'),
  },

  // FESTA INFANTIL (PDF INFANTIL 2026)
  {
    id: 'inf_diamante',
    eventType: 'infantil',
    name: 'Diamante (Infantil)',
    price: '3.200,00',
    paymentTerms: '4x de R$ 800,00',
    items: [
      'a) 20 fotos do ensaio.',
      'b) Todas as fotos do evento em alta resolução.',
      'c) Álbum 20x30 com 28 páginas.',
      'd) Pen drive personalizado.',
      'e) Brinde: Vídeo especial para Reels (edição artística).',
    ].join('\n'),
  },
  {
    id: 'inf_ouro',
    eventType: 'infantil',
    name: 'Ouro (Infantil)',
    price: '2.100,00',
    paymentTerms: '3x de R$ 700,00',
    items: [
      'a) Cobertura completa do evento — todas as fotos em alta resolução.',
      'b) Álbum 20x30 com 20 páginas.',
    ].join('\n'),
  },
  {
    id: 'inf_prata',
    eventType: 'infantil',
    name: 'Prata (Infantil)',
    price: '1.300,00',
    paymentTerms: '2x de R$ 650,00',
    items: [
      'a) Cobertura completa do evento — todas as fotos em alta resolução.',
      'b) Entrega das fotos em mídia.',
    ].join('\n'),
  },
  {
    id: 'inf_bronze',
    eventType: 'infantil',
    name: 'Bronze (Infantil)',
    price: '1.198,00',
    paymentTerms: '2x de R$ 599,00',
    items: [
      'a) Cobertura completa do evento.',
      'b) 100 fotos da festa.',
    ].join('\n'),
  },

  // ENSAIO FOTOGRÁFICO
  {
    id: 'ens_externo',
    eventType: 'ensaio',
    name: 'Ensaio Externo (30 fotos)',
    price: '490,00',
    paymentTerms: '50% na reserva + 50% no dia do ensaio',
    items: 'a) Sessão fotográfica externa (até 1h30).\nb) 30 fotos editadas em alta resolução.\nc) Galeria online para seleção.',
  },
];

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

function formatPriceDisplay(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  return s.toLowerCase().startsWith('r$') ? s : `R$ ${s}`;
}

function formatDateExtenso(date = new Date()) {
  const meses = [
    'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
  ];
  return `${date.getDate()} de ${meses[date.getMonth()]} de ${date.getFullYear()}`;
}

function interpolateClauses(templateText, data) {
  const obsFormatted = data.notes?.trim() ? `\nObservações adicionais: ${data.notes.trim()}` : '';
  return String(templateText || '')
    .replace(/\{NOME_CONTRATANTE\}/g, data.clientName || '____________________')
    .replace(/\{CPF_CONTRATANTE\}/g, data.clientCpf || 'a informar na assinatura')
    .replace(/\{EMAIL_CONTRATANTE\}/g, data.clientEmail || 'não informado')
    .replace(/\{TELEFONE_CONTRATANTE\}/g, data.clientPhone || 'não informado')
    .replace(/\{EVENTO\}/g, data.eventTitle || 'Evento Fotográfico')
    .replace(/\{DATA_EVENTO\}/g, data.eventDate || 'a combinar')
    .replace(/\{LOCAL_EVENTO\}/g, data.eventLocation || 'a combinar')
    .replace(/\{NOME_PACOTE\}/g, data.packageName || 'Personalizado')
    .replace(/\{ITENS_PACOTE\}/g, data.packageItems || '- Conforme acordado entre as partes.')
    .replace(/\{VALOR_TOTAL\}/g, formatPriceDisplay(data.totalValue) || 'A combinar')
    .replace(/\{FORMA_PAGAMENTO\}/g, data.paymentTerms || 'A combinar')
    .replace(/\{OBSERVACOES\}/g, obsFormatted)
    .replace(/\{CIDADE_FORO\}/g, data.cityForo || 'Rio Branco - AC')
    .replace(/\{DATA_EXTENSO\}/g, formatDateExtenso());
}

export default function ContractsAdminTab({ onNotify }) {
  const [innerTab, setInnerTab] = useState('gerar'); // 'gerar' | 'pacotes' | 'modelos'
  const [contracts, setContracts] = useState([]);
  const [packages, setPackages] = useState(DEFAULT_PACKAGES);
  const [templates, setTemplates] = useState(DEFAULT_TEMPLATES);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  // Formulário de geração de contrato
  const [form, setForm] = useState({
    eventType: 'casamento',
    packageId: DEFAULT_PACKAGES[0].id,
    packageName: DEFAULT_PACKAGES[0].name,
    clientName: '',
    clientCpf: '',
    clientPhone: '',
    clientEmail: '',
    eventTitle: '',
    eventDate: '',
    eventLocation: '',
    totalValue: DEFAULT_PACKAGES[0].price,
    paymentTerms: DEFAULT_PACKAGES[0].paymentTerms,
    packageItems: DEFAULT_PACKAGES[0].items,
    notes: '',
  });

  // Editor de Pacotes
  const [pkgFilterType, setPkgFilterType] = useState('casamento');
  const [editingPkg, setEditingPkg] = useState(null);

  // Editor de Modelos de Texto
  const [modelType, setModelType] = useState('casamento');

  useEffect(() => {
    const q = query(collection(db, 'contratos'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(q, (snap) => {
      setContracts(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    }, (err) => console.error('[CONTRATOS] Erro:', err));
    return () => unsub();
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'configuracoes', 'contract_presets'));
        if (active && snap.exists()) {
          const data = snap.data() || {};
          if (Array.isArray(data.packages) && data.packages.length > 0) setPackages(data.packages);
          if (data.templates && typeof data.templates === 'object') {
            setTemplates({ ...DEFAULT_TEMPLATES, ...data.templates });
          }
        }
      } catch (err) {
        console.error('[CONTRATOS] Erro ao carregar presets:', err);
      }
    })();
    return () => { active = false; };
  }, []);

  const persistPresets = async (nextPackages, nextTemplates, toastMsg) => {
    setSaving(true);
    try {
      await setDoc(doc(db, 'configuracoes', 'contract_presets'), {
        packages: nextPackages,
        templates: nextTemplates,
        updatedAt: new Date().toISOString(),
      }, { merge: true });
      setPackages(nextPackages);
      setTemplates(nextTemplates);
      onNotify?.(toastMsg || 'Configurações de contratos salvas!');
    } catch (err) {
      console.error(err);
      onNotify?.('Erro ao salvar pacotes/modelos.');
    } finally {
      setSaving(false);
    }
  };

  const packagesForSelectedType = useMemo(
    () => packages.filter((p) => p.eventType === form.eventType),
    [packages, form.eventType]
  );

  const handleEventTypeChange = (nextType) => {
    const firstPkg = packages.find((p) => p.eventType === nextType);
    setForm((prev) => ({
      ...prev,
      eventType: nextType,
      packageId: firstPkg ? firstPkg.id : '',
      packageName: firstPkg ? firstPkg.name : '',
      totalValue: firstPkg ? firstPkg.price : '',
      paymentTerms: firstPkg ? firstPkg.paymentTerms : '',
      packageItems: firstPkg ? firstPkg.items : '',
    }));
  };

  const handlePackageSelect = (pkgId) => {
    const pkg = packages.find((p) => p.id === pkgId);
    if (!pkg) {
      setForm((prev) => ({ ...prev, packageId: '', packageName: 'Personalizado' }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      packageId: pkg.id,
      packageName: pkg.name,
      totalValue: pkg.price,
      paymentTerms: pkg.paymentTerms,
      packageItems: pkg.items,
    }));
  };

  const handleCreateContract = async (e) => {
    e.preventDefault();
    if (!form.clientName.trim() || !form.eventTitle.trim()) {
      onNotify?.('Preencha pelo menos o nome do cliente e o título do evento.');
      return;
    }
    setSaving(true);
    try {
      const slug = makeSlug(`${form.clientName}-${form.eventTitle}`);
      const typeLabel = EVENT_TYPES.find((t) => t.key === form.eventType)?.label || 'Contrato';
      const resolvedClauses = interpolateClauses(templates[form.eventType] || DEFAULT_TEMPLATES.casamento, {
        clientName: form.clientName.trim(),
        clientCpf: form.clientCpf.trim(),
        clientPhone: form.clientPhone.trim(),
        clientEmail: form.clientEmail.trim(),
        eventTitle: form.eventTitle.trim(),
        eventDate: form.eventDate.trim(),
        eventLocation: form.eventLocation.trim(),
        packageName: form.packageName || 'Personalizado',
        packageItems: form.packageItems,
        totalValue: form.totalValue,
        paymentTerms: form.paymentTerms,
        notes: form.notes,
        cityForo: 'Rio Branco - AC',
      });

      await setDoc(doc(db, 'contratos', slug), {
        slug,
        templateKey: form.eventType,
        templateLabel: typeLabel,
        packageName: form.packageName || 'Personalizado',
        packageItems: form.packageItems.trim(),
        notes: form.notes.trim(),
        clientName: form.clientName.trim(),
        clientCpf: form.clientCpf.trim(),
        clientPhone: form.clientPhone.trim(),
        clientEmail: form.clientEmail.trim(),
        eventTitle: form.eventTitle.trim(),
        eventDate: form.eventDate.trim(),
        eventLocation: form.eventLocation.trim(),
        packageDesc: form.packageName || 'Personalizado',
        totalValue: formatPriceDisplay(form.totalValue),
        paymentTerms: form.paymentTerms.trim(),
        clauses: resolvedClauses,
        status: 'pendente',
        createdAt: new Date().toISOString(),
      });

      setForm((prev) => ({
        ...prev,
        clientName: '',
        clientCpf: '',
        clientPhone: '',
        clientEmail: '',
        eventTitle: '',
        eventDate: '',
        eventLocation: '',
        notes: '',
      }));
      onNotify?.('Contrato gerado! Envie o link pelo WhatsApp para o cliente assinar.');
    } catch (err) {
      console.error(err);
      onNotify?.('Erro ao gerar contrato.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePackage = async (e) => {
    e.preventDefault();
    if (!editingPkg || !editingPkg.name.trim()) return;
    const isNew = !packages.some((p) => p.id === editingPkg.id);
    const nextPackages = isNew
      ? [...packages, editingPkg]
      : packages.map((p) => (p.id === editingPkg.id ? editingPkg : p));
    await persistPresets(nextPackages, templates, 'Pacote salvo com sucesso!');
    setEditingPkg(null);
  };

  const handleDeletePackage = async (pkgId) => {
    if (!window.confirm('Remover este pacote predefinido?')) return;
    const nextPackages = packages.filter((p) => p.id !== pkgId);
    await persistPresets(nextPackages, templates, 'Pacote removido.');
  };

  const handleRestoreOfficialPackages = async () => {
    if (!window.confirm('Restaurar todos os pacotes oficiais 2026 (Casamento, Debutante, Formatura ABC, Infantil e Ensaio)? Isso substituirá a lista atual de pacotes salvos.')) return;
    await persistPresets(DEFAULT_PACKAGES, templates, 'Pacotes oficiais 2026 carregados com sucesso!');
  };

  const handleRestoreDefaultTemplates = async () => {
    if (!window.confirm('Restaurar todos os textos-modelo jurídicos padrão (personalizados para Casamento, Debutante, Formatura ABC, Festa Infantil e Ensaio)?')) return;
    await persistPresets(packages, DEFAULT_TEMPLATES, 'Textos-modelo jurídicos atualizados com sucesso!');
  };

  const getContractUrl = (slug) => `${window.location.origin}/?contrato=${encodeURIComponent(slug)}`;

  const copyLink = async (slug) => {
    await navigator.clipboard.writeText(getContractUrl(slug));
    onNotify?.('Link de assinatura copiado!');
  };

  const sendWhatsApp = (c) => {
    const phone = String(c.clientPhone || '').replace(/\D/g, '');
    const fullPhone = phone.length === 10 || phone.length === 11 ? `55${phone}` : phone;
    const url = getContractUrl(c.slug || c.id);
    const msg = `Olá ${c.clientName}! Segue o link do seu contrato fotográfico (${c.eventTitle}) para leitura e assinatura digital pelo celular:\n\n${url}\n\nQualquer dúvida estou à disposição! — Wilkson Fotografias`;
    window.open(`https://wa.me/${fullPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const handleDeleteContract = async (c) => {
    if (!window.confirm(`Excluir o contrato de "${c.clientName}"?`)) return;
    await deleteDoc(doc(db, 'contratos', c.id));
    onNotify?.('Contrato excluído.');
  };

  const filteredContracts = contracts.filter((c) => {
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      String(c.clientName || '').toLowerCase().includes(q) ||
      String(c.eventTitle || '').toLowerCase().includes(q) ||
      String(c.packageName || '').toLowerCase().includes(q) ||
      String(c.status || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      {/* Cabeçalho + Sub-abas (igual FORMATURA) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-3">
        <div>
          <h3 className="text-lg font-bold text-stone-900">Contratos & Assinatura Digital</h3>
          <p className="text-xs text-stone-500">Pacotes predefinidos com preenchimento automático, modelos por tipo de evento e assinatura pelo celular.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'gerar', label: '📝 Gerar & Emitidos' },
            { id: 'pacotes', label: '📦 Pacotes & Valores' },
            { id: 'modelos', label: '📄 Textos-Modelo' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setInnerTab(t.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold border transition ${
                innerTab === t.id
                  ? 'bg-stone-900 text-white border-stone-900'
                  : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* ABA 1: GERAR CONTRATO + LISTA DE EMITIDOS */}
      {innerTab === 'gerar' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateContract} className="bg-white border border-stone-200 rounded-xl p-5 space-y-4 shadow-sm">
            {/* Tipo de Evento */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase text-stone-500 mr-1">Tipo de Evento:</span>
              {EVENT_TYPES.map((et) => (
                <button
                  key={et.key}
                  type="button"
                  onClick={() => handleEventTypeChange(et.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                    form.eventType === et.key
                      ? 'bg-stone-900 text-white border-stone-900'
                      : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                  }`}
                >
                  {et.label}
                </button>
              ))}
            </div>

            {/* Dados do Cliente & Evento */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input required placeholder="Nome completo do cliente *" value={form.clientName} onChange={(e) => setForm({ ...form, clientName: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
              <input placeholder="CPF (opcional — cliente pode preencher)" value={form.clientCpf} onChange={(e) => setForm({ ...form, clientCpf: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
              <input placeholder="WhatsApp (com DDD)" value={form.clientPhone} onChange={(e) => setForm({ ...form, clientPhone: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
              <input placeholder="E-mail do cliente" value={form.clientEmail} onChange={(e) => setForm({ ...form, clientEmail: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
              <input required placeholder="Evento / Título (ex: Casamento Maria e João) *" value={form.eventTitle} onChange={(e) => setForm({ ...form, eventTitle: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
              <input placeholder="Data do evento (ex: 20/12/2026)" value={form.eventDate} onChange={(e) => setForm({ ...form, eventDate: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
              <input placeholder="Local do evento" value={form.eventLocation} onChange={(e) => setForm({ ...form, eventLocation: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm sm:col-span-2 lg:col-span-3" />
            </div>

            {/* Pacote & Pagamento (estilo FORMATURA com preenchimento automático) */}
            <div className="bg-stone-50 border border-stone-200 rounded-xl p-4 space-y-3">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Selecionar Pacote Predefinido
                </label>
                <select
                  value={form.packageId}
                  onChange={(e) => handlePackageSelect(e.target.value)}
                  className="w-full px-3 py-2.5 border border-stone-300 rounded-lg text-sm font-semibold bg-white"
                >
                  {packagesForSelectedType.map((pkg) => (
                    <option key={pkg.id} value={pkg.id}>
                      📦 {pkg.name} — {formatPriceDisplay(pkg.price)} ({pkg.paymentTerms})
                    </option>
                  ))}
                  <option value="">✏️ Pacote Personalizado (preencher manualmente)</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Valor Total do Contrato (R$)</label>
                  <input
                    value={form.totalValue}
                    onChange={(e) => setForm({ ...form, totalValue: e.target.value })}
                    placeholder="2.596,00"
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm font-bold text-emerald-700 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Forma de Pagamento</label>
                  <input
                    value={form.paymentTerms}
                    onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
                    placeholder="4x de R$ 649,00"
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">Itens / Entregáveis do Pacote</label>
                <textarea
                  rows={4}
                  value={form.packageItems}
                  onChange={(e) => setForm({ ...form, packageItems: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono bg-white leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 mb-1">Observações Adicionais (Opcional)</label>
                <input
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Ex: Fotos extras com os avós incluídas"
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm bg-white"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold uppercase tracking-wider shadow-sm"
              >
                {saving ? 'Gerando...' : '✓ Gerar Contrato & Link de Assinatura'}
              </button>
            </div>
          </form>

          {/* Lista de Contratos Emitidos */}
          <div className="space-y-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar contrato emitido por cliente, evento, pacote ou status..."
              className="w-full max-w-md px-3 py-2 border border-stone-300 rounded-lg text-sm bg-white"
            />

            {filteredContracts.length === 0 && (
              <div className="p-8 text-center text-sm text-stone-500 bg-white border border-stone-200 rounded-xl">
                Nenhum contrato emitido ainda.
              </div>
            )}

            {filteredContracts.map((c) => {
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
                      <span className="text-[11px] text-stone-500">{c.templateLabel} · {c.packageName || c.packageDesc}</span>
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
                    <button type="button" onClick={() => handleDeleteContract(c)} className="px-2.5 py-1.5 text-red-600 hover:bg-red-50 rounded-lg text-xs font-semibold">
                      🗑️
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ABA 2: GERENCIAR PACOTES & VALORES */}
      {innerTab === 'pacotes' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {EVENT_TYPES.map((et) => (
                <button
                  key={et.key}
                  type="button"
                  onClick={() => setPkgFilterType(et.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                    pkgFilterType === et.key
                      ? 'bg-stone-900 text-white border-stone-900'
                      : 'bg-white text-stone-700 border-stone-200'
                  }`}
                >
                  {et.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleRestoreOfficialPackages}
                className="px-3.5 py-2 bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300 rounded-lg text-xs font-bold"
              >
                🔄 Carregar Pacotes Oficiais 2026
              </button>
              <button
                type="button"
                onClick={() =>
                  setEditingPkg({
                    id: `pkg_${Date.now()}`,
                    eventType: pkgFilterType,
                    name: '',
                    price: '',
                    paymentTerms: '',
                    items: 'a) \nb) \nc) ',
                  })
                }
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold uppercase"
              >
                + Novo Pacote
              </button>
            </div>
          </div>

          {editingPkg && (
            <form onSubmit={handleSavePackage} className="bg-white border-2 border-stone-900 rounded-xl p-5 space-y-3">
              <h4 className="font-bold text-sm text-stone-900">Editar / Criar Pacote</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input required placeholder="Nome do pacote (ex: Dei Bambini)" value={editingPkg.name} onChange={(e) => setEditingPkg({ ...editingPkg, name: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
                <input required placeholder="Valor (ex: 2.596,00)" value={editingPkg.price} onChange={(e) => setEditingPkg({ ...editingPkg, price: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
                <input required placeholder="Forma de pagamento (ex: 4x de R$ 649,00)" value={editingPkg.paymentTerms} onChange={(e) => setEditingPkg({ ...editingPkg, paymentTerms: e.target.value })} className="px-3 py-2 border border-stone-300 rounded-lg text-sm" />
              </div>
              <textarea
                rows={4}
                placeholder="Itens / Entregáveis inclusos..."
                value={editingPkg.items}
                onChange={(e) => setEditingPkg({ ...editingPkg, items: e.target.value })}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs font-mono"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditingPkg(null)} className="px-4 py-2 border border-stone-300 rounded-lg text-xs font-bold">Cancelar</button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-stone-900 text-white rounded-lg text-xs font-bold">Salvar Pacote</button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {packages.filter((p) => p.eventType === pkgFilterType).map((pkg) => (
              <div key={pkg.id} className="bg-white border border-stone-200 rounded-xl p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-stone-900">📦 {pkg.name}</span>
                    <span className="font-bold text-emerald-700 text-sm">{formatPriceDisplay(pkg.price)}</span>
                  </div>
                  <div className="text-xs text-stone-500 mt-0.5">{pkg.paymentTerms}</div>
                  <pre className="mt-2 p-2.5 bg-stone-50 border border-stone-200 rounded text-[11px] font-mono whitespace-pre-wrap text-stone-700">
                    {pkg.items}
                  </pre>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEditingPkg(pkg)} className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 rounded-lg text-xs font-semibold">✏️ Editar</button>
                  <button type="button" onClick={() => handleDeletePackage(pkg.id)} className="px-3 py-1.5 text-red-600 hover:bg-red-50 rounded-lg text-xs font-semibold">🗑️ Excluir</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ABA 3: TEXTOS-MODELO POR TIPO DE EVENTO */}
      {innerTab === 'modelos' && (
        <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            {EVENT_TYPES.map((et) => (
              <button
                key={et.key}
                type="button"
                onClick={() => setModelType(et.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                  modelType === et.key
                    ? 'bg-stone-900 text-white border-stone-900'
                    : 'bg-stone-50 text-stone-700 border-stone-200'
                }`}
              >
                Modelo: {et.label}
              </button>
            ))}
          </div>

          <div className="text-xs text-stone-600 bg-sky-50 border border-sky-200 rounded-lg p-3 leading-relaxed">
            Variáveis preenchidas automaticamente:{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200">{'{NOME_CONTRATANTE}'}</code>{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200">{'{CPF_CONTRATANTE}'}</code>{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200">{'{EVENTO}'}</code>{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200">{'{DATA_EVENTO}'}</code>{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200">{'{LOCAL_EVENTO}'}</code>{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200">{'{NOME_PACOTE}'}</code>{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200">{'{ITENS_PACOTE}'}</code>{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200">{'{VALOR_TOTAL}'}</code>{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200">{'{FORMA_PAGAMENTO}'}</code>{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200">{'{OBSERVACOES}'}</code>{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200">{'{CIDADE_FORO}'}</code>{' '}
            <code className="bg-white px-1.5 py-0.5 rounded border border-sky-200">{'{DATA_EXTENSO}'}</code>
          </div>

          <textarea
            rows={18}
            value={templates[modelType] || ''}
            onChange={(e) => setTemplates((prev) => ({ ...prev, [modelType]: e.target.value }))}
            className="w-full px-3 py-2.5 border border-stone-300 rounded-lg text-xs font-mono leading-relaxed"
          />

          <div className="flex flex-wrap justify-between gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleRestoreDefaultTemplates}
              className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300 rounded-lg text-xs font-bold"
            >
              🔄 Restaurar Modelos Padrão (7 Cláusulas)
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => persistPresets(packages, templates, `Texto-modelo de ${EVENT_TYPES.find((t) => t.key === modelType)?.label} salvo!`)}
              className="px-5 py-2.5 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-xs font-bold uppercase tracking-wider"
            >
              {saving ? 'Salvando...' : 'Salvar Texto-Modelo'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
