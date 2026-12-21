import crypto from 'crypto';
import { verifyFirebaseAdmin, isAllowedOrigin } from './_verifyAdmin.js';

const EMPTY_PAYLOAD_HASH = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

function rfc3986Encode(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodeS3Key(key) {
  return String(key || '')
    .split('/')
    .filter((seg) => seg.length > 0)
    .map(rfc3986Encode)
    .join('/');
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function hmacHex(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest('hex');
}

function getAmzDates(date = new Date()) {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8)
  };
}

function getSigningKey(secretAccessKey, dateStamp, region = 'auto', service = 's3') {
  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  return hmac(kService, 'aws4_request');
}

function getR2Config() {
  const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = String(process.env.R2_BUCKET_NAME || 'provafotos-media').trim();
  const publicUrl = String(process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');

  const missing = [];
  if (!accountId) missing.push('R2_ACCOUNT_ID');
  if (!accessKeyId) missing.push('R2_ACCESS_KEY_ID');
  if (!secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');
  if (!bucketName) missing.push('R2_BUCKET_NAME');
  if (!publicUrl) missing.push('R2_PUBLIC_URL');

  return { accountId, accessKeyId, secretAccessKey, bucketName, publicUrl, missing };
}

function createPresignedPutUrl({ accountId, accessKeyId, secretAccessKey, bucketName, key, expiresIn = 900 }) {
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const { amzDate, dateStamp } = getAmzDates();
  const region = 'auto';
  const service = 's3';
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const canonicalUri = `/${rfc3986Encode(bucketName)}/${encodeS3Key(key)}`;

  const queryParams = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresIn)],
    ['X-Amz-SignedHeaders', 'host']
  ];

  const canonicalQueryString = queryParams
    .map(([k, v]) => `${rfc3986Encode(k)}=${rfc3986Encode(v)}`)
    .join('&');

  const canonicalHeaders = `host:${host}\n`;
  const signedHeaders = 'host';

  const canonicalRequest = [
    'PUT',
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD'
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest)
  ].join('\n');

  const signingKey = getSigningKey(secretAccessKey, dateStamp, region, service);
  const signature = hmacHex(signingKey, stringToSign);

  return `https://${host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}

async function deleteObjectFromR2({ accountId, accessKeyId, secretAccessKey, bucketName, key }) {
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const { amzDate, dateStamp } = getAmzDates();
  const region = 'auto';
  const service = 's3';
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const canonicalUri = `/${rfc3986Encode(bucketName)}/${encodeS3Key(key)}`;

  const canonicalHeaders =
    `host:${host}\n` +
    `x-amz-content-sha256:${EMPTY_PAYLOAD_HASH}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    'DELETE',
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    EMPTY_PAYLOAD_HASH
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest)
  ].join('\n');

  const signingKey = getSigningKey(secretAccessKey, dateStamp, region, service);
  const signature = hmacHex(signingKey, stringToSign);
  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetch(`https://${host}${canonicalUri}`, {
    method: 'DELETE',
    headers: {
      'x-amz-content-sha256': EMPTY_PAYLOAD_HASH,
      'x-amz-date': amzDate,
      Authorization: authorization
    }
  });

  return res.ok || res.status === 404;
}

async function getR2BucketUsage({ accountId, accessKeyId, secretAccessKey, bucketName }) {
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const region = 'auto';
  const service = 's3';
  const canonicalUri = `/${rfc3986Encode(bucketName)}`;

  let totalBytes = 0;
  let objectCount = 0;
  let continuationToken = '';
  let truncated = false;

  for (let page = 0; page < 25; page += 1) {
    const { amzDate, dateStamp } = getAmzDates();
    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;

    const queryPairs = [['list-type', '2'], ['max-keys', '1000']];
    if (continuationToken) {
      queryPairs.unshift(['continuation-token', continuationToken]);
    }
    queryPairs.sort((a, b) => a[0].localeCompare(b[0]));

    const canonicalQueryString = queryPairs
      .map(([k, v]) => `${rfc3986Encode(k)}=${rfc3986Encode(v)}`)
      .join('&');

    const canonicalHeaders =
      `host:${host}\n` +
      `x-amz-content-sha256:${EMPTY_PAYLOAD_HASH}\n` +
      `x-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

    const canonicalRequest = [
      'GET',
      canonicalUri,
      canonicalQueryString,
      canonicalHeaders,
      signedHeaders,
      EMPTY_PAYLOAD_HASH
    ].join('\n');

    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest)
    ].join('\n');

    const signingKey = getSigningKey(secretAccessKey, dateStamp, region, service);
    const signature = hmacHex(signingKey, stringToSign);
    const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const res = await fetch(`https://${host}${canonicalUri}?${canonicalQueryString}`, {
      method: 'GET',
      headers: {
        'x-amz-content-sha256': EMPTY_PAYLOAD_HASH,
        'x-amz-date': amzDate,
        Authorization: authorization
      }
    });

    if (!res.ok) {
      throw new Error(`Falha ao consultar uso do R2 (HTTP ${res.status})`);
    }

    const xml = await res.text();
    const sizeMatches = xml.match(/<Size>(\d+)<\/Size>/g) || [];
    for (const tag of sizeMatches) {
      const val = parseInt(tag.replace(/<\/?Size>/g, ''), 10);
      if (!Number.isNaN(val)) totalBytes += val;
    }
    objectCount += sizeMatches.length;

    const isTrunc = /<IsTruncated>true<\/IsTruncated>/i.test(xml);
    const tokenMatch = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/);
    if (isTrunc && tokenMatch && tokenMatch[1]) {
      continuationToken = tokenMatch[1]
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
      if (page === 24) truncated = true;
    } else {
      break;
    }
  }

  return {
    totalBytes,
    objectCount,
    quotaBytes: 10 * 1024 * 1024 * 1024,
    truncated
  };
}

function sanitizeRelativeKey(rawPath = '') {
  return String(rawPath || '')
    .replace(/\\/g, '/')
    .replace(/\.\./g, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-zA-Z0-9/_\-.]/g, '_');
}

function isAllowedKeyPrefix(key) {
  return key.startsWith('eventos/') || key.startsWith('provas_albuns/');
}

export default async function handler(req, res) {
  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ error: 'Origem não autorizada.' });
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  const config = getR2Config();
  if (config.missing.length > 0) {
    return res.status(500).json({
      error: `Cloudflare R2 não configurado no servidor. Variáveis ausentes: ${config.missing.join(', ')}`
    });
  }

  const authResult = await verifyFirebaseAdmin(req);
  if (!authResult.ok) {
    return res.status(authResult.status || 401).json({ error: authResult.error });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const action = String(body.action || '').trim().toLowerCase();

  try {
    if (action === 'health') {
      return res.status(200).json({ ok: true, provider: 'cloudflare-r2', bucket: config.bucketName });
    }

    if (action === 'usage') {
      const usage = await getR2BucketUsage({
        accountId: config.accountId,
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
        bucketName: config.bucketName
      });
      return res.status(200).json({ ok: true, bucket: config.bucketName, ...usage });
    }

    if (action === 'presign') {
      const key = sanitizeRelativeKey(body.relativePath || body.key || '');
      if (!key || !isAllowedKeyPrefix(key)) {
        return res.status(400).json({ error: 'relativePath inválido. Deve iniciar com eventos/ ou provas_albuns/.' });
      }

      const uploadUrl = createPresignedPutUrl({
        accountId: config.accountId,
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
        bucketName: config.bucketName,
        key,
        expiresIn: 900
      });

      const publicUrl = `${config.publicUrl}/${encodeS3Key(key)}`;
      return res.status(200).json({
        ok: true,
        uploadUrl,
        publicUrl,
        key
      });
    }

    if (action === 'delete') {
      const rawKeys = Array.isArray(body.keys) ? body.keys : body.key ? [body.key] : [];
      const uniqueKeys = Array.from(
        new Set(rawKeys.map((k) => sanitizeRelativeKey(k)).filter(Boolean))
      );

      if (uniqueKeys.length === 0) {
        return res.status(200).json({ ok: true, deleted: 0, failed: 0 });
      }

      const forbidden = uniqueKeys.filter((k) => !isAllowedKeyPrefix(k));
      if (forbidden.length > 0) {
        return res.status(403).json({
          error: 'Permissão negada: chave fora dos prefixos autorizados.'
        });
      }

      let deleted = 0;
      let failed = 0;
      const CONCURRENCY = 10;
      for (let i = 0; i < uniqueKeys.length; i += CONCURRENCY) {
        const batch = uniqueKeys.slice(i, i + CONCURRENCY);
        const results = await Promise.all(
          batch.map((key) =>
            deleteObjectFromR2({
              accountId: config.accountId,
              accessKeyId: config.accessKeyId,
              secretAccessKey: config.secretAccessKey,
              bucketName: config.bucketName,
              key
            }).catch(() => false)
          )
        );
        results.forEach((ok) => {
          if (ok) deleted += 1;
          else failed += 1;
        });
      }

      return res.status(200).json({ ok: true, deleted, failed });
    }

    return res.status(400).json({ error: `Ação inválida: ${action}. Use 'presign', 'delete', 'usage' ou 'health'.` });
  } catch (err) {
    console.error('[R2 API] Erro:', err);
    return res.status(500).json({ error: err?.message || 'Erro interno ao comunicar com o Cloudflare R2.' });
  }
};
