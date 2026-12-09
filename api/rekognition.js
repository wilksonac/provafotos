/**
 * Vercel Serverless Function - Proxy Seguro para AWS Rekognition
 * As credenciais AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY e AWS_REGION ficam
 * exclusivamente nas variáveis de ambiente privadas da Vercel.
 *
 * Implementação zero-dependência com AWS Signature Version 4 (crypto nativo do Node).
 */
import crypto from "crypto";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { verifyFirebaseAdmin, isAllowedOrigin } = require("./_verifyAdmin.js");

const ADMIN_ONLY_ACTIONS = new Set(["ensureCollection", "indexFace", "deleteCollection"]);
const MAX_BASE64_LENGTH = 10 * 1024 * 1024; // ~7.5 MB em binário

function hmac(key, data, encoding) {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest(encoding);
}

function sha256Hex(data) {
  return crypto.createHash("sha256").update(data, "utf8").digest("hex");
}

function sanitizeCollectionId(eventId) {
  const clean = String(eventId || "")
    .replace(/[^a-zA-Z0-9_.-]/g, "_")
    .slice(0, 200);
  return `provafotos_${clean}`;
}

function sanitizeExternalImageId(photoId) {
  return String(photoId || "")
    .replace(/[^a-zA-Z0-9_.\-:]/g, "_")
    .slice(0, 255);
}

async function callRekognition({ action, payload, accessKeyId, secretAccessKey, region }) {
  const service = "rekognition";
  const host = `${service}.${region}.amazonaws.com`;
  const endpoint = `https://${host}/`;
  const target = `RekognitionService.${action}`;
  const contentType = "application/x-amz-json-1.1";
  const body = JSON.stringify(payload || {});

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);

  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-date:${amzDate}\n` +
    `x-amz-target:${target}\n`;
  const signedHeaders = "content-type;host;x-amz-date;x-amz-target";
  const payloadHash = sha256Hex(body);

  const canonicalRequest = [
    "POST",
    "/",
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest)
  ].join("\n");

  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, "aws4_request");
  const signature = hmac(kSigning, stringToSign, "hex");

  const authorizationHeader =
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": contentType,
      "X-Amz-Date": amzDate,
      "X-Amz-Target": target,
      Authorization: authorizationHeader
    },
    body
  });

  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, data };
}

function stripDataUrlPrefix(b64) {
  if (!b64 || typeof b64 !== "string") return "";
  const idx = b64.indexOf(",");
  return idx !== -1 ? b64.slice(idx + 1) : b64;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ message: "Method Not Allowed. Use POST." });
  }

  const accessKeyId = (process.env.AWS_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (process.env.AWS_SECRET_ACCESS_KEY || "").trim();
  const region = (process.env.AWS_REGION || "us-east-1").trim();

  let body = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
  } catch {
    return res.status(400).json({ message: "JSON inválido na requisição." });
  }

  const { action, eventId } = body;

  if (action === "status") {
    return res.status(200).json({
      configured: Boolean(accessKeyId && secretAccessKey),
      region
    });
  }

  // Ações administrativas exigem Firebase ID Token válido de administrador
  if (ADMIN_ONLY_ACTIONS.has(action)) {
    const authCheck = await verifyFirebaseAdmin(req);
    if (!authCheck.ok) {
      return res.status(authCheck.status).json({ message: authCheck.error });
    }
  } else {
    // Ações públicas do cliente (detectFaces / searchFaces) exigem origem permitida
    if (!isAllowedOrigin(req)) {
      return res.status(403).json({ message: "Origem não autorizada." });
    }
  }

  if (body.imageBase64 && String(body.imageBase64).length > MAX_BASE64_LENGTH) {
    return res.status(413).json({ message: "Imagem excede o tamanho máximo permitido." });
  }

  if (!accessKeyId || !secretAccessKey) {
    return res.status(500).json({
      code: "AWS_NOT_CONFIGURED",
      message:
        "Credenciais da AWS Rekognition (AWS_ACCESS_KEY_ID e AWS_SECRET_ACCESS_KEY) não configuradas nas variáveis de ambiente da Vercel."
    });
  }

  const creds = { accessKeyId, secretAccessKey, region };

  try {
    // 1. Garantir/Criar Collection para a galeria
    if (action === "ensureCollection") {
      if (!eventId) return res.status(400).json({ message: "eventId obrigatório." });
      const collectionId = sanitizeCollectionId(eventId);
      const r = await callRekognition({
        action: "CreateCollection",
        payload: { CollectionId: collectionId },
        ...creds
      });
      if (!r.ok && !String(r.data?.__type || "").includes("ResourceAlreadyExistsException")) {
        return res.status(r.status).json({
          message: r.data?.message || r.data?.Message || "Erro ao criar coleção AWS Rekognition.",
          details: r.data
        });
      }
      return res.status(200).json({ ok: true, collectionId });
    }

    // 2. Indexar rostos de uma foto na Collection da galeria
    if (action === "indexFace") {
      const { photoId, imageBase64 } = body;
      if (!eventId || !photoId || !imageBase64) {
        return res.status(400).json({ message: "eventId, photoId e imageBase64 são obrigatórios." });
      }
      const collectionId = sanitizeCollectionId(eventId);
      const externalImageId = sanitizeExternalImageId(photoId);
      const cleanBase64 = stripDataUrlPrefix(imageBase64);

      let r = await callRekognition({
        action: "IndexFaces",
        payload: {
          CollectionId: collectionId,
          Image: { Bytes: cleanBase64 },
          ExternalImageId: externalImageId,
          MaxFaces: 25,
          QualityFilter: "AUTO",
          DetectionAttributes: ["DEFAULT"]
        },
        ...creds
      });

      // Se a coleção ainda não existir, cria automaticamente e tenta mais uma vez
      if (!r.ok && String(r.data?.__type || "").includes("ResourceNotFoundException")) {
        await callRekognition({
          action: "CreateCollection",
          payload: { CollectionId: collectionId },
          ...creds
        });
        r = await callRekognition({
          action: "IndexFaces",
          payload: {
            CollectionId: collectionId,
            Image: { Bytes: cleanBase64 },
            ExternalImageId: externalImageId,
            MaxFaces: 25,
            QualityFilter: "AUTO",
            DetectionAttributes: ["DEFAULT"]
          },
          ...creds
        });
      }

      if (!r.ok) {
        return res.status(r.status).json({
          message: r.data?.message || r.data?.Message || "Erro ao indexar rostos na AWS Rekognition.",
          details: r.data
        });
      }

      const faceRecords = Array.isArray(r.data?.FaceRecords) ? r.data.FaceRecords : [];
      return res.status(200).json({
        ok: true,
        photoId,
        externalImageId,
        facesCount: faceRecords.length
      });
    }

    // 3. Detectar todos os rostos na foto enviada pelo cliente (para escolher o rosto quando houver 2+ pessoas)
    if (action === "detectFaces") {
      const { imageBase64 } = body;
      if (!imageBase64) {
        return res.status(400).json({ message: "imageBase64 obrigatório." });
      }
      const cleanBase64 = stripDataUrlPrefix(imageBase64);
      const r = await callRekognition({
        action: "DetectFaces",
        payload: {
          Image: { Bytes: cleanBase64 },
          Attributes: ["DEFAULT"]
        },
        ...creds
      });

      if (!r.ok) {
        return res.status(r.status).json({
          message: r.data?.message || r.data?.Message || "Erro ao detectar rostos na selfie.",
          details: r.data
        });
      }

      const faces = (r.data?.FaceDetails || [])
        .filter((f) => f && f.BoundingBox && (f.Confidence || 0) >= 75)
        .map((f) => ({
          box: f.BoundingBox, // { Width, Height, Left, Top } normalizados 0..1
          confidence: f.Confidence
        }));

      return res.status(200).json({ ok: true, faces });
    }

    // 4. Buscar fotos da galeria que contenham o rosto enviado
    if (action === "searchFaces") {
      const { imageBase64, threshold = 80 } = body;
      if (!eventId || !imageBase64) {
        return res.status(400).json({ message: "eventId e imageBase64 são obrigatórios." });
      }
      const collectionId = sanitizeCollectionId(eventId);
      const cleanBase64 = stripDataUrlPrefix(imageBase64);
      const numericThreshold = Math.min(99, Math.max(50, Number(threshold) || 80));

      const r = await callRekognition({
        action: "SearchFacesByImage",
        payload: {
          CollectionId: collectionId,
          Image: { Bytes: cleanBase64 },
          FaceMatchThreshold: numericThreshold,
          MaxFaces: 4096,
          QualityFilter: "AUTO"
        },
        ...creds
      });

      if (!r.ok) {
        const errType = String(r.data?.__type || "");
        if (errType.includes("InvalidParameterException")) {
          // Nenhum rosto nítido detectado na selfie
          return res.status(200).json({ ok: true, noFaceDetected: true, matches: [] });
        }
        if (errType.includes("ResourceNotFoundException")) {
          return res.status(200).json({ ok: true, matches: [] });
        }
        return res.status(r.status).json({
          message: r.data?.message || r.data?.Message || "Erro ao buscar rostos na AWS Rekognition.",
          details: r.data
        });
      }

      const rawMatches = Array.isArray(r.data?.FaceMatches) ? r.data.FaceMatches : [];
      const bestByPhoto = new Map();

      for (const m of rawMatches) {
        const extId = m?.Face?.ExternalImageId;
        const sim = Number(m?.Similarity || 0);
        if (!extId) continue;
        const prev = bestByPhoto.get(extId) || 0;
        if (sim > prev) {
          bestByPhoto.set(extId, sim);
        }
      }

      const matches = Array.from(bestByPhoto.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([photoId, similarity]) => ({ photoId, similarity: Math.round(similarity * 10) / 10 }));

      return res.status(200).json({ ok: true, matches });
    }

    // 5. Apagar Collection inteira (LGPD / Reindexação limpa)
    if (action === "deleteCollection") {
      if (!eventId) return res.status(400).json({ message: "eventId obrigatório." });
      const collectionId = sanitizeCollectionId(eventId);
      const r = await callRekognition({
        action: "DeleteCollection",
        payload: { CollectionId: collectionId },
        ...creds
      });
      if (!r.ok && !String(r.data?.__type || "").includes("ResourceNotFoundException")) {
        return res.status(r.status).json({
          message: r.data?.message || r.data?.Message || "Erro ao remover coleção AWS Rekognition.",
          details: r.data
        });
      }
      return res.status(200).json({ ok: true, collectionId });
    }

    return res.status(400).json({ message: `Ação desconhecida: ${action}` });
  } catch (err) {
    console.error("[API/REKOGNITION] Erro interno:", err);
    return res.status(500).json({ message: "Erro interno ao comunicar com AWS Rekognition." });
  }
}
