/**
 * Vercel Serverless Function + Cron Diário — Lembretes Automáticos via Brevo
 * - Chave mestre em Firestore: configuracoes/email_reminders { enabled: boolean, rules: {...} }
 * - Se `enabled !== true` (e não for dryRun), NÃO envia nada!
 * - Pode ser chamado via:
 *    1) Vercel Cron (GET /api/cron-reminders, 1x por dia às 12:00 UTC / 09:00 BRT)
 *    2) Painel Admin (POST /api/cron-reminders com Firebase ID Token e { dryRun: true|false })
 */
const { verifyFirebaseAdmin, escapeHtml } = require("./_verifyAdmin.js");

const SITE_URL = "https://wilksonfotografias.com.br";
const BREVO_SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL || "wilksonfotografias@gmail.com";
const BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || "WILKSON FOTOGRAFIAS";

function getProjectId() {
  return (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ""
  ).trim();
}

function decodeFsValue(val) {
  if (!val || typeof val !== "object") return val;
  if ("stringValue" in val) return val.stringValue;
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("timestampValue" in val) return val.timestampValue;
  if ("nullValue" in val) return null;
  if ("arrayValue" in val) return (val.arrayValue.values || []).map(decodeFsValue);
  if ("mapValue" in val) {
    const out = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = decodeFsValue(v);
    }
    return out;
  }
  return null;
}

function encodeFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === "string") return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(encodeFsValue) } };
  if (typeof val === "object") {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      fields[k] = encodeFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function fsGetDoc(projectId, path, bearerToken = "") {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}`;
  const headers = { Accept: "application/json" };
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
  const res = await fetch(url, { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore GET ${path} falhou (${res.status})`);
  const raw = await res.json();
  const parsed = {};
  for (const [k, v] of Object.entries(raw.fields || {})) {
    parsed[k] = decodeFsValue(v);
  }
  parsed._id = (raw.name || "").split("/").pop();
  return parsed;
}

async function fsListCollection(projectId, colPath, bearerToken = "") {
  const docs = [];
  let pageToken = "";
  do {
    const qs = new URLSearchParams({ pageSize: "100" });
    if (pageToken) qs.set("pageToken", pageToken);
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${colPath}?${qs}`;
    const headers = { Accept: "application/json" };
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(`Firestore LIST ${colPath} falhou (${res.status})`);
    const payload = await res.json();
    for (const raw of payload.documents || []) {
      const parsed = {};
      for (const [k, v] of Object.entries(raw.fields || {})) {
        parsed[k] = decodeFsValue(v);
      }
      parsed._id = (raw.name || "").split("/").pop();
      docs.push(parsed);
    }
    pageToken = payload.nextPageToken || "";
  } while (pageToken);
  return docs;
}

async function fsPatchDoc(projectId, path, dataObj, bearerToken = "") {
  const fieldPaths = Object.keys(dataObj);
  const qs = fieldPaths.map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join("&");
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}?${qs}`;
  const fields = {};
  for (const [k, v] of Object.entries(dataObj)) {
    fields[k] = encodeFsValue(v);
  }
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ fields }),
  });
  return res.ok;
}

function parseDateSafe(val) {
  if (!val) return null;
  if (typeof val === "string") {
    // Suporta DD/MM/YYYY e ISO
    const br = val.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (br) return new Date(`${br[3]}-${br[2]}-${br[1]}T12:00:00Z`);
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function daysBetween(d1, d2) {
  return Math.floor((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
}

function parseDateParts(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return { year, month, day };
  }
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) {
    const day = Number(br[1]);
    const month = Number(br[2]);
    const year = Number(br[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return { year, month, day };
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function makeUTCDateClamped(year, month1Based, day) {
  const maxDay = new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
  return Date.UTC(year, month1Based - 1, Math.min(day, maxDay));
}

function formatDateBRFromUTC(utcMs) {
  const d = new Date(utcMs);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

function getNextAnnualOccurrence(ev, now = new Date()) {
  if (!ev || !ev.evento_anual) return null;
  const hasCustomRef = Boolean(ev.data_referencia_anual && String(ev.data_referencia_anual).trim());
  const rawDate = hasCustomRef ? ev.data_referencia_anual : ev.data;
  const parts = parseDateParts(rawDate);
  if (!parts) return null;

  const todayUTC = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const baseUTC = makeUTCDateClamped(parts.year, parts.month, parts.day);

  let targetYear;
  let targetUTC;

  if (hasCustomRef && baseUTC > todayUTC) {
    targetYear = parts.year;
    targetUTC = baseUTC;
  } else if (baseUTC >= todayUTC) {
    targetYear = parts.year + 1;
    targetUTC = makeUTCDateClamped(targetYear, parts.month, parts.day);
  } else {
    targetYear = now.getUTCFullYear();
    targetUTC = makeUTCDateClamped(targetYear, parts.month, parts.day);
    if (targetUTC < todayUTC) {
      targetYear += 1;
      targetUTC = makeUTCDateClamped(targetYear, parts.month, parts.day);
    }
  }

  const daysUntil = Math.round((targetUTC - todayUTC) / 86400000);
  return {
    targetYear,
    targetUTC,
    daysUntil,
    formattedDate: formatDateBRFromUTC(targetUTC),
  };
}

function renderTemplateText(tpl, vars) {
  return String(tpl || "")
    .replace(/\{\{nome\}\}/gi, vars.nome || "Cliente")
    .replace(/\{\{evento\}\}/gi, vars.evento || "Galeria")
    .replace(/\{\{dias_restantes\}\}/gi, String(vars.dias_restantes ?? ""))
    .replace(/\{\{data_evento\}\}/gi, String(vars.data_evento || ""));
}

function buildReminderHtml({ title, bodyText, galleryUrl, clientName, subtitle = "Lembrete da sua Galeria", ctaLabel = "Acessar Minha Galeria" }) {
  const safeBody = escapeHtml(bodyText).replace(/\n/g, "<br/>");
  const safeTitle = escapeHtml(title);
  const safeClient = escapeHtml(clientName || "Cliente");
  const safeSubtitle = escapeHtml(subtitle);
  const safeCtaLabel = escapeHtml(ctaLabel);
  const year = new Date().getFullYear();
  return `
    <div style="font-family: 'Georgia', serif; max-width: 600px; margin: 0 auto; padding: 36px 28px; border: 1px solid #e7e5e4; border-radius: 8px; color: #1c1917; background-color: #fafaf9;">
      <div style="text-align: center; margin-bottom: 24px;">
        <h1 style="font-weight: 300; letter-spacing: 0.15em; margin: 0; font-size: 22px; color: #1c1917;">WILKSON FOTOGRAFIAS</h1>
        <p style="font-size: 10px; text-transform: uppercase; letter-spacing: 0.25em; color: #78716c; margin-top: 4px; font-family: sans-serif;">${safeSubtitle}</p>
      </div>
      <div style="background: #ffffff; border: 1px solid #e7e5e4; border-radius: 6px; padding: 24px; font-family: sans-serif; font-size: 14px; line-height: 1.65; color: #292524;">
        <h2 style="margin: 0 0 12px; font-size: 16px; color: #1c1917;">${safeTitle}</h2>
        <p style="margin: 0 0 20px;">${safeBody}</p>
        ${
          galleryUrl
            ? `<div style="text-align: center; margin: 24px 0 8px;">
                 <a href="${escapeHtml(galleryUrl)}" style="display: inline-block; background: #1c1917; color: #ffffff; text-decoration: none; padding: 12px 26px; border-radius: 6px; font-size: 12px; font-weight: bold; letter-spacing: 0.1em; text-transform: uppercase;">
                   ${safeCtaLabel}
                 </a>
               </div>`
            : ""
        }
      </div>
      <p style="text-align: center; font-size: 11px; color: #a8a29e; margin-top: 24px; font-family: sans-serif;">
        Enviado com carinho para ${safeClient} · © ${year} Wilkson Fotografias
      </p>
    </div>
  `;
}

async function sendViaBrevo(apiKey, toEmail, toName, subject, htmlContent) {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      sender: { name: BREVO_SENDER_NAME, email: BREVO_SENDER_EMAIL },
      to: [{ email: toEmail, name: toName || "Cliente" }],
      subject,
      htmlContent,
    }),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  let isDryRun = false;
  let adminBearer = "";

  if (req.method === "POST") {
    const auth = await verifyFirebaseAdmin(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    const rawAuth = String(req.headers.authorization || req.headers.Authorization || "");
    adminBearer = rawAuth.startsWith("Bearer ") ? rawAuth.slice(7).trim() : "";
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    isDryRun = Boolean(body.dryRun);
  } else {
    // GET: Vercel Cron (opcionalmente protegido por CRON_SECRET)
    const cronSecret = (process.env.CRON_SECRET || "").trim();
    if (cronSecret) {
      const authHeader = String(req.headers.authorization || "");
      if (authHeader !== `Bearer ${cronSecret}`) {
        return res.status(401).json({ error: "Unauthorized cron invocation" });
      }
    }
  }

  const projectId = getProjectId();
  if (!projectId) {
    return res.status(500).json({ error: "FIREBASE_PROJECT_ID não configurado no servidor." });
  }

  const brevoKey = (process.env.BREVO_API_KEY || process.env.VITE_BREVO_API_KEY || "").trim();
  if (!isDryRun && !brevoKey) {
    return res.status(500).json({ error: "BREVO_API_KEY não configurada no servidor." });
  }

  try {
    const cfg = (await fsGetDoc(projectId, "configuracoes/email_reminders", adminBearer)) || {};
    if (!cfg.enabled && !isDryRun) {
      return res.status(200).json({
        ok: true,
        skipped: true,
        reason: "Chave mestre de lembretes automáticos está DESATIVADA.",
        sent: [],
      });
    }

    const rules = cfg.rules || {};
    const staleRule = rules.stale_gallery || { enabled: false, daysAfterCreated: 5 };
    const expiringRule = rules.expiring_gallery || { enabled: false, daysBeforeExpire: 3 };
    const extrasRule = rules.pending_extras || { enabled: false, daysAfterSelection: 2 };
    const annualRule = rules.annual_event_promo || { enabled: false, daysBeforeEvent: 30 };

    const [eventos, clientes] = await Promise.all([
      fsListCollection(projectId, "eventos", adminBearer),
      fsListCollection(projectId, "clientes", adminBearer),
    ]);

    const clientsById = {};
    for (const c of clientes) clientsById[c._id] = c;

    const now = new Date();
    const candidates = [];
    const sent = [];
    const errors = [];

    for (const ev of eventos) {
      if (ev.oculto) continue;
      const isArchived = Boolean(ev.arquivado);
      const title = ev.titulo || ev.nome || "Sua Galeria";
      const createdDt = parseDateSafe(ev.data_criacao || ev.createdAt || ev.data);
      const expireDt = parseDateSafe(ev.data_expiracao || ev.expira_em);
      const alreadySent = (ev.lembretes_enviados && typeof ev.lembretes_enviados === "object")
        ? { ...ev.lembretes_enviados }
        : {};
      const token = ev.token || ev._id;
      const selecoes = (ev.selecoes_clientes && typeof ev.selecoes_clientes === "object")
        ? ev.selecoes_clientes
        : {};

      // Coleta clientes vinculados ao evento
      const linkedClientIds = new Set();
      if (ev.id_cliente) linkedClientIds.add(ev.id_cliente);
      if (ev.cliente_id) linkedClientIds.add(ev.cliente_id);
      if (Array.isArray(ev.clientes_permitidos)) ev.clientes_permitidos.forEach((id) => id && linkedClientIds.add(id));
      if (Array.isArray(ev.clientes_ids)) ev.clientes_ids.forEach((id) => id && linkedClientIds.add(id));
      Object.keys(selecoes).forEach((id) => id && linkedClientIds.add(id));

      const annualOcc = annualRule.enabled && ev.evento_anual ? getNextAnnualOccurrence(ev, now) : null;
      const annualDismissed = Boolean(
        annualOcc &&
        ev.promo_anual_dispensada &&
        ev.promo_anual_dispensada[String(annualOcc.targetYear)]
      );

      let eventModified = false;

      for (const cid of linkedClientIds) {
        const client = clientsById[cid];
        const email = String(client?.email || "").trim();
        if (!email || !email.includes("@")) continue;
        const clientName = client?.nome || "Cliente";
        const sel = selecoes[cid] || {};
        const statusSel = sel.status || ev.status || "ativa";
        const galleryUrl = `${SITE_URL}/?gallery=${encodeURIComponent(token)}&c=${encodeURIComponent(cid)}`;

        // Regra 1: Galeria aberta sem finalizar seleção após X dias
        if (!isArchived && staleRule.enabled && statusSel !== "finalizada" && createdDt) {
          const daysOpen = daysBetween(createdDt, now);
          const key = `stale_${cid}`;
          if (daysOpen >= (Number(staleRule.daysAfterCreated) || 5) && !alreadySent[key]) {
            const vars = { nome: clientName, evento: title, dias_restantes: expireDt ? Math.max(0, daysBetween(now, expireDt)) : "" };
            candidates.push({
              rule: "stale_gallery",
              eventId: ev._id,
              eventTitle: title,
              clientName,
              email,
              key,
              subject: renderTemplateText(staleRule.subject || "Suas fotos estão esperando sua seleção!", vars),
              body: renderTemplateText(staleRule.body || "Olá {{nome}}, acesse sua galeria {{evento}} para escolher suas fotos.", vars),
              galleryUrl,
            });
          }
        }

        // Regra 2: Galeria perto de expirar (faltando <= Y dias)
        if (!isArchived && expiringRule.enabled && statusSel !== "finalizada" && expireDt) {
          const daysLeft = daysBetween(now, expireDt);
          const key = `expiring_${cid}`;
          if (daysLeft >= 0 && daysLeft <= (Number(expiringRule.daysBeforeExpire) || 3) && !alreadySent[key]) {
            const vars = { nome: clientName, evento: title, dias_restantes: daysLeft };
            candidates.push({
              rule: "expiring_gallery",
              eventId: ev._id,
              eventTitle: title,
              clientName,
              email,
              key,
              subject: renderTemplateText(expiringRule.subject || "Últimos dias para selecionar suas fotos — {{evento}}", vars),
              body: renderTemplateText(expiringRule.body || "Olá {{nome}}, faltam {{dias_restantes}} dias para encerrar a galeria {{evento}}.", vars),
              galleryUrl,
            });
          }
        }

        // Regra 3: Seleção finalizada com fotos extras sem pagamento confirmado
        if (!isArchived && extrasRule.enabled && statusSel === "finalizada") {
          const selCount = Array.isArray(sel.fotos_selecionadas) ? sel.fotos_selecionadas.length : 0;
          const limit = Number(ev.limite_fotos || ev.pacote_fotos || 0);
          const hasExtras = limit > 0 && selCount > limit;
          const paid = Boolean(sel.pagamento_extras_confirmado || ev.pagamento_extras_confirmado);
          const finDt = parseDateSafe(sel.data_finalizacao || ev.data_finalizacao);
          const key = `extras_${cid}`;
          if (hasExtras && !paid && finDt && daysBetween(finDt, now) >= (Number(extrasRule.daysAfterSelection) || 2) && !alreadySent[key]) {
            const vars = { nome: clientName, evento: title, dias_restantes: "" };
            candidates.push({
              rule: "pending_extras",
              eventId: ev._id,
              eventTitle: title,
              clientName,
              email,
              key,
              subject: renderTemplateText(extrasRule.subject || "Confirme suas fotos extras — {{evento}}", vars),
              body: renderTemplateText(extrasRule.body || "Olá {{nome}}, falta confirmar o pagamento das fotos extras de {{evento}}.", vars),
              galleryUrl,
            });
          }
        }

        // Regra 4: Evento recorrente anual (promoção ~30 dias antes, funciona mesmo em galerias arquivadas)
        if (annualRule.enabled && annualOcc && !annualDismissed) {
          const daysBefore = Number(annualRule.daysBeforeEvent) || 30;
          const key = `annual_promo_${annualOcc.targetYear}_${cid}`;
          if (annualOcc.daysUntil >= 0 && annualOcc.daysUntil <= daysBefore && !alreadySent[key]) {
            const vars = {
              nome: clientName,
              evento: title,
              dias_restantes: annualOcc.daysUntil,
              data_evento: annualOcc.formattedDate,
            };
            candidates.push({
              rule: "annual_event_promo",
              eventId: ev._id,
              eventTitle: title,
              clientName,
              email,
              key,
              subject: renderTemplateText(annualRule.subject || "Condição especial para a nova edição de {{evento}}!", vars),
              body: renderTemplateText(
                annualRule.body ||
                  "Olá {{nome}},\n\nFaltam cerca de {{dias_restantes}} dia(s) para a data de {{evento}} ({{data_evento}})! Como você já é cliente especial, preparamos uma condição promocional para registrar esse momento novamente este ano. Responda este e-mail ou chame no WhatsApp para garantir sua data!",
                vars
              ),
              galleryUrl: SITE_URL,
              subtitle: "Condição Especial para Cliente",
              ctaLabel: "Visitar Nosso Site",
            });
          }
        }
      }

      if (!isDryRun) {
        const forThisEvent = candidates.filter((c) => c.eventId === ev._id);
        for (const item of forThisEvent) {
          const html = buildReminderHtml({
            title: item.subject,
            bodyText: item.body,
            galleryUrl: item.galleryUrl,
            clientName: item.clientName,
            subtitle: item.subtitle,
            ctaLabel: item.ctaLabel,
          });
          const mailRes = await sendViaBrevo(brevoKey, item.email, item.clientName, item.subject, html);
          if (mailRes.ok) {
            alreadySent[item.key] = new Date().toISOString();
            eventModified = true;
            sent.push({ eventTitle: item.eventTitle, clientName: item.clientName, email: item.email, rule: item.rule });
          } else {
            errors.push({ eventTitle: item.eventTitle, email: item.email, status: mailRes.status });
          }
        }
        if (eventModified) {
          await fsPatchDoc(projectId, `eventos/${ev._id}`, { lembretes_enviados: alreadySent }, adminBearer);
        }
      }
    }

    if (!isDryRun && adminBearer) {
      await fsPatchDoc(
        projectId,
        "configuracoes/email_reminders",
        {
          lastRunAt: new Date().toISOString(),
          lastRunSummary: `${sent.length} e-mail(s) enviado(s), ${errors.length} erro(s)`,
        },
        adminBearer
      );
    }

    return res.status(200).json({
      ok: true,
      dryRun: isDryRun,
      masterEnabled: Boolean(cfg.enabled),
      candidatesCount: candidates.length,
      candidates: isDryRun ? candidates.map(({ eventTitle, clientName, email, rule, subject }) => ({ eventTitle, clientName, email, rule, subject })) : undefined,
      sent,
      errors,
    });
  } catch (err) {
    console.error("[CRON-REMINDERS] Erro:", err);
    return res.status(500).json({ error: err.message || "Erro interno ao processar lembretes." });
  }
};
