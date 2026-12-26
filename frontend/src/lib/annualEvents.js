/**
 * Utilitários para cálculo de eventos recorrentes anuais (festas infantis,
 * aniversários, eventos corporativos anuais, ensaios anuais, etc.).
 */

export function parseDateParts(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;

  // YYYY-MM-DD (ou ISO começando com YYYY-MM-DD)
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  // DD/MM/YYYY
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) {
    const day = Number(br[1]);
    const month = Number(br[2]);
    const year = Number(br[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function daysInMonthUTC(year, month1Based) {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function makeUTCDate(year, month1Based, day) {
  const clampedDay = Math.min(day, daysInMonthUTC(year, month1Based));
  return Date.UTC(year, month1Based - 1, clampedDay);
}

export function formatDateBRFromUTC(utcMs) {
  const d = new Date(utcMs);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Calcula a próxima ocorrência anual de uma galeria recorrente.
 * - Se `data_referencia_anual` estiver definida e no futuro, usa essa data como próximo alvo.
 * - Caso contrário (usando `evento.data` ou referência já passada), avança para a próxima
 *   ocorrência de mesmo dia/mês a partir de hoje, garantindo ano seguinte se a data base for >= hoje.
 */
export function getNextAnnualOccurrence(evento, now = new Date()) {
  if (!evento || !evento.evento_anual) return null;

  const hasCustomRef = Boolean(evento.data_referencia_anual && String(evento.data_referencia_anual).trim());
  const rawDate = hasCustomRef ? evento.data_referencia_anual : evento.data;
  const parts = parseDateParts(rawDate);
  if (!parts) return null;

  const todayUTC = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const baseUTC = makeUTCDate(parts.year, parts.month, parts.day);

  let targetYear;
  let targetUTC;

  if (hasCustomRef && baseUTC > todayUTC) {
    targetYear = parts.year;
    targetUTC = baseUTC;
  } else if (baseUTC >= todayUTC) {
    // Evento com data hoje ou prazo futuro sem data de referência customizada -> próximo ano
    targetYear = parts.year + 1;
    targetUTC = makeUTCDate(targetYear, parts.month, parts.day);
  } else {
    // Data base no passado: encontra a próxima ocorrência >= hoje
    targetYear = now.getFullYear();
    targetUTC = makeUTCDate(targetYear, parts.month, parts.day);
    if (targetUTC < todayUTC) {
      targetYear += 1;
      targetUTC = makeUTCDate(targetYear, parts.month, parts.day);
    }
  }

  const daysUntil = Math.round((targetUTC - todayUTC) / 86400000);
  return {
    targetYear,
    targetUTC,
    daysUntil,
    formattedDate: formatDateBRFromUTC(targetUTC),
    baseDateFormatted: formatDateBRFromUTC(baseUTC),
    usesCustomRef: hasCustomRef,
  };
}

/**
 * Extrai todos os clientes vinculados a uma galeria (suporta todos os formatos usados no sistema).
 */
export function getLinkedClientsForEvent(evento, clientes = []) {
  const ids = new Set();
  if (evento.id_cliente) ids.add(evento.id_cliente);
  if (evento.cliente_id) ids.add(evento.cliente_id);
  if (Array.isArray(evento.clientes_permitidos)) {
    evento.clientes_permitidos.forEach((id) => id && ids.add(id));
  }
  if (Array.isArray(evento.clientes_ids)) {
    evento.clientes_ids.forEach((id) => id && ids.add(id));
  }
  if (evento.selecoes_clientes && typeof evento.selecoes_clientes === 'object') {
    Object.keys(evento.selecoes_clientes).forEach((id) => id && ids.add(id));
  }

  const byId = new Map(clientes.map((c) => [c.id, c]));
  const result = [];
  for (const cid of ids) {
    const c = byId.get(cid);
    if (c) result.push(c);
  }
  return result;
}

/**
 * Conta quantas galerias recorrentes têm promoção pendente dentro da janela (padrão 30 dias).
 */
export function countPendingAnnualOpportunities(eventos = [], windowDays = 30, now = new Date()) {
  let count = 0;
  for (const ev of eventos) {
    if (!ev || ev.oculto || !ev.evento_anual) continue;
    const occ = getNextAnnualOccurrence(ev, now);
    if (!occ || occ.daysUntil < 0 || occ.daysUntil > windowDays) continue;
    const dismissed = Boolean(ev.promo_anual_dispensada && ev.promo_anual_dispensada[String(occ.targetYear)]);
    if (dismissed) continue;
    count += 1;
  }
  return count;
}
