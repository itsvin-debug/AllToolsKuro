import crypto from 'node:crypto';
import { getClientIp, validateRequestSecurity } from './_security.js';

const DSMOTION_BASE_URL = 'https://am.dapjisync.my.id';
const LIMIT_CACHE_TTL_MS = 10 * 1000;
const SEND_COOLDOWN_MS = 15 * 1000;
const MAX_REQUEST_BYTES = 16 * 1024;
const UPSTREAM_TIMEOUT_MS = 15 * 1000;
const UPSTREAM_RETRY_DELAY_MS = 600;
const FALLBACK_LOCK_MS = 24 * 60 * 60 * 1000;
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const KEY_PREFIX = ['amk', '_'].join('');
const KEY_PREFIX_REGEX = new RegExp(`^${KEY_PREFIX}`, 'i');
const TOKEN_EXTRACT_REGEX = new RegExp(`${KEY_PREFIX}[a-zA-Z0-9_-]{8,128}`, 'i');
const VALID_API_KEY_HEADER_REGEX = /^[a-zA-Z0-9_-]{12,128}$/;

const ALLOWED_MAGIC_LINK_HOSTS = [
  'alight-creative.firebaseapp.com',
  'alightcreative.com',
  'firebaseapp.com'
];

let globalLimitCache = {
  data: null,
  fetchedAt: 0
};

const deviceLockMap = new Map();
const sendCooldownMap = new Map();

export function resolveCleanApiKey(overrideRawEnvKey = undefined) {
  const rawEnvKey =
    overrideRawEnvKey !== undefined
      ? String(overrideRawEnvKey || '')
      : String(
          process.env.API_KEYAMPRO ||
          process.env.DSMOTION_API_KEY ||
          process.env.AM_PREMIUM_API_KEY ||
          ''
        );

  const rawTrimmed = rawEnvKey.trim();
  // Strip control and zero-width chars while preserving spaces so surrounding labels stay separate from the token.
  const normalizedSource = rawEnvKey.replace(
    /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]+/g,
    ''
  );
  const tokenMatch = normalizedSource.match(TOKEN_EXTRACT_REGEX);
  const rawMatchedToken = tokenMatch ? tokenMatch[0] : '';
  const fallbackClean = normalizedSource
    .replace(/^\s*[^=:]+[=:]/, '')
    .replace(/[^\x21-\x7E]+/g, '')
    .replace(/^["'`]+|["'`]+$/g, '');

  const apiKey = (rawMatchedToken || fallbackClean).replace(KEY_PREFIX_REGEX, KEY_PREFIX);
  const hasPrefixAmk = Boolean(tokenMatch) || KEY_PREFIX_REGEX.test(apiKey);
  const diagnostics = {
    length: apiKey.length,
    hasPrefixAmk
  };

  if (!apiKey) {
    return {
      ok: false,
      code: 'MISSING_SERVER_ENV',
      apiKey: '',
      rawMatchedToken: '',
      rawTrimmed,
      diagnostics
    };
  }
  if (!VALID_API_KEY_HEADER_REGEX.test(apiKey)) {
    return {
      ok: false,
      code: 'INVALID_SERVER_ENV_FORMAT',
      apiKey: '',
      rawMatchedToken,
      rawTrimmed,
      diagnostics
    };
  }
  return {
    ok: true,
    code: null,
    apiKey,
    rawMatchedToken,
    rawTrimmed,
    diagnostics
  };
}

function applyAmHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Id');
}

function pruneExpiredState(nowMs) {
  if (deviceLockMap.size > 500) {
    for (const [k, rec] of deviceLockMap.entries()) {
      if (!rec || nowMs >= rec.unlockAtMs) deviceLockMap.delete(k);
    }
  }
  if (sendCooldownMap.size > 1000) {
    for (const [k, lastAt] of sendCooldownMap.entries()) {
      if (nowMs - lastAt > SEND_COOLDOWN_MS * 2) sendCooldownMap.delete(k);
    }
  }
}

function normalizeDeviceId(rawId) {
  const clean = String(rawId || '').trim();
  if (!/^[a-zA-Z0-9_-]{8,96}$/.test(clean)) return '';
  return clean;
}

function resolveDeviceIdentity(req, body) {
  const clientIp = getClientIp(req);
  const ipHash = crypto.createHash('sha256').update(String(clientIp || 'unknown')).digest('hex');
  const rawDevId = req.headers?.['x-device-id'] || body?.deviceId || '';
  const deviceId = normalizeDeviceId(rawDevId);
  const compositeKey = deviceId ? `${deviceId}:${ipHash}` : `ip:${ipHash}`;
  return {
    deviceId,
    ipHash,
    compositeKey,
    devOnlyKey: deviceId ? `dev:${deviceId}` : ''
  };
}

function getDeviceLockStatus(identity, currentResetAt, nowMs = Date.now()) {
  pruneExpiredState(nowMs);
  const candidates = [identity.compositeKey];
  if (identity.devOnlyKey) candidates.push(identity.devOnlyKey);

  for (const key of candidates) {
    const rec = deviceLockMap.get(key);
    if (!rec) continue;
    if (nowMs >= rec.unlockAtMs || (currentResetAt && rec.resetAt && currentResetAt !== rec.resetAt)) {
      deviceLockMap.delete(key);
      continue;
    }
    return {
      deviceLocked: true,
      deviceUnlockAt: rec.unlockAtIso
    };
  }

  return {
    deviceLocked: false,
    deviceUnlockAt: null
  };
}

function lockDeviceForCycle(identity, limitObj, nowMs = Date.now()) {
  const resetAt = typeof limitObj?.reset_at === 'string' && limitObj.reset_at.trim() ? limitObj.reset_at.trim() : null;
  const parsedReset = resetAt ? Date.parse(resetAt) : NaN;
  const unlockAtMs = Number.isFinite(parsedReset) && parsedReset > nowMs ? parsedReset : nowMs + FALLBACK_LOCK_MS;
  const unlockAtIso = Number.isFinite(parsedReset) && parsedReset > nowMs ? resetAt : new Date(unlockAtMs).toISOString();

  const record = {
    unlockAtMs,
    unlockAtIso,
    resetAt,
    lockedAt: nowMs
  };
  deviceLockMap.set(identity.compositeKey, record);
  if (identity.devOnlyKey) {
    deviceLockMap.set(identity.devOnlyKey, record);
  }
  return record;
}

function normalizeGmail(rawGmail) {
  const clean = String(rawGmail || '').trim().toLowerCase();
  if (!clean || clean.length > 254) return '';
  if (clean.includes('..')) return '';
  if (!/^[a-z0-9][a-z0-9._+-]{0,63}@gmail\.com$/.test(clean)) return '';
  return clean;
}

function normalizeMagicLink(rawLink) {
  const clean = String(rawLink || '').replace(/[\s\r\n]+/g, '').trim();
  if (!clean || clean.length > 4096) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    const host = parsed.hostname.toLowerCase();
    const allowed = ALLOWED_MAGIC_LINK_HOSTS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    );
    if (!allowed) return '';

    const oobCode = (parsed.searchParams.get('oobCode') || '').trim();
    const wrappedLink = (parsed.searchParams.get('link') || '').trim();
    const hasAuthToken =
      Boolean(oobCode || wrappedLink) ||
      /(?:^|[?&])(oobCode|link)=[^&]+/i.test(clean);
    return hasAuthToken ? clean : '';
  } catch {
    return '';
  }
}

function sanitizeLimitPayload(raw) {
  const src = raw?.limit && typeof raw.limit === 'object'
    ? raw.limit
    : (raw && typeof raw === 'object' ? raw : null);
  if (!src) return null;

  const hasLimitField =
    'total' in src ||
    'free_left' in src ||
    'free_total' in src ||
    'paid_left' in src ||
    'reset_at' in src;
  if (!hasLimitField) return null;

  const freeLeft = Number.isFinite(Number(src.free_left)) ? Math.max(0, Number(src.free_left)) : 0;
  const freeTotal = Number.isFinite(Number(src.free_total)) ? Math.max(freeLeft, Number(src.free_total)) : 0;
  const paidLeft = Number.isFinite(Number(src.paid_left)) ? Math.max(0, Number(src.paid_left)) : 0;
  const total = Number.isFinite(Number(src.total)) ? Math.max(0, Number(src.total)) : freeLeft + paidLeft;
  const resetAt = typeof src.reset_at === 'string' && src.reset_at.trim() ? src.reset_at.trim() : null;
  const freePeriod = typeof src.free_period === 'string' && src.free_period.trim() ? src.free_period.trim() : 'day';

  return {
    total,
    free_left: freeLeft,
    free_total: freeTotal,
    free_period: freePeriod,
    paid_left: paidLeft,
    reset_at: resetAt
  };
}

function sanitizePackages(rawPackages) {
  if (!Array.isArray(rawPackages)) return undefined;
  return rawPackages
    .filter((pkg) => pkg && typeof pkg === 'object')
    .slice(0, 12)
    .map((pkg) => ({
      ...(pkg.name ? { name: String(pkg.name) } : {}),
      ...(pkg.planName ? { planName: String(pkg.planName) } : {}),
      ...(pkg.duration ? { duration: String(pkg.duration) } : {}),
      ...(pkg.description ? { description: String(pkg.description) } : {})
    }));
}

function sanitizeUserData(rawUserData, fallbackEmail = '') {
  const src = rawUserData && typeof rawUserData === 'object' ? rawUserData : {};
  const email = String(src.email || fallbackEmail || '').trim();
  const planName = String(src.planName || src.plan_name || src.plan || '1-Year VIP Pro').trim();
  const orderId = String(src.orderId || src.order_id || '').trim();
  const validUntil = String(src.validUntil || src.valid_until || src.expiresAt || src.expiredAt || '').trim();
  const status = String(src.status || 'ACTIVE').trim();

  return {
    email,
    planName,
    orderId,
    validUntil,
    status
  };
}

function mapUpstreamErrorMessage(status, fallbackMsg = '') {
  if (status === 400) {
    return 'Format Gmail atau Magic Link tidak valid. Pastikan Anda menyalin URL lengkap dari email Alight Motion.';
  }
  if (status === 401) {
    return 'Konfigurasi kunci layanan tidak valid. Hubungi admin.';
  }
  if (status === 402) {
    return 'Kuota global hari ini sudah habis (0 tersisa). Silakan tunggu hitung mundur reset selesai.';
  }
  if (status === 403) {
    return 'Akses dibatasi sementara oleh penyedia layanan.';
  }
  if (status === 429) {
    return 'Terlalu banyak permintaan dalam waktu singkat. Tunggu beberapa detik lalu coba lagi.';
  }
  if (status >= 500) {
    return 'Server aktivasi sedang sibuk atau maintenance. Coba beberapa saat lagi.';
  }
  return fallbackMsg || 'Terjadi kendala saat menghubungi server aktivasi.';
}

async function parseJsonRequestBody(req) {
  const contentLengthHeader = Number(req.headers?.['content-length'] || 0);
  if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_REQUEST_BYTES) {
    const err = new Error('Ukuran permintaan melebihi batas maksimal 16 KB.');
    err.statusCode = 413;
    throw err;
  }

  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body) || typeof req.body === 'string') {
      const byteLen = Buffer.isBuffer(req.body)
        ? req.body.length
        : Buffer.byteLength(req.body, 'utf8');
      if (byteLen > MAX_REQUEST_BYTES) {
        const err = new Error('Ukuran permintaan melebihi batas maksimal 16 KB.');
        err.statusCode = 413;
        throw err;
      }
      const rawBodyText = (Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body).trim();
      if (!rawBodyText) return {};
      try {
        const parsed = JSON.parse(rawBodyText);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      } catch {
        const err = new Error('Format JSON permintaan tidak valid.');
        err.statusCode = 400;
        throw err;
      }
    }
    if (typeof req.body === 'object') {
      const serializedBytes = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
      if (serializedBytes > MAX_REQUEST_BYTES) {
        const err = new Error('Ukuran permintaan melebihi batas maksimal 16 KB.');
        err.statusCode = 413;
        throw err;
      }
      return Array.isArray(req.body) ? {} : req.body;
    }
    return {};
  }

  if (req.readable === false || req.readableEnded || typeof req.on !== 'function') {
    return {};
  }

  return await new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (message, statusCode) => {
      if (settled) return;
      settled = true;
      const err = new Error(message);
      err.statusCode = statusCode;
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_REQUEST_BYTES) {
        fail('Ukuran permintaan melebihi batas maksimal 16 KB.', 413);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const rawText = Buffer.concat(chunks).toString('utf8').trim();
      if (!rawText) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(rawText));
      } catch {
        const err = new Error('Format JSON permintaan tidak valid.');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', () => fail('Gagal membaca isi permintaan.', 400));
  });
}

function redactSecret(text, secretCtx = '') {
  let clean = String(text || '').trim();
  if (!clean) return '';
  const candidates = Array.isArray(secretCtx) ? secretCtx : [secretCtx];
  for (const rawCandidate of candidates) {
    const val = String(rawCandidate || '');
    if (val && val.length >= 4 && clean.includes(val)) {
      clean = clean.split(val).join('[REDACTED]');
    }
    const trimmed = val.trim();
    if (trimmed && trimmed.length >= 4 && clean.includes(trimmed)) {
      clean = clean.split(trimmed).join('[REDACTED]');
    }
  }
  return clean;
}

function sanitizeSecretText(text, secretCtx) {
  return redactSecret(text, secretCtx);
}

function extractUpstreamMessage(upstream, secretCtx) {
  if (!upstream) return '';
  if (upstream.isJson) {
    const rawMessage = upstream.data?.message || upstream.data?.error || upstream.data?.detail || '';
    return sanitizeSecretText(rawMessage, secretCtx);
  }
  const cleanText = String(upstream.rawText || '').replace(/\s+/g, ' ').trim();
  if (!cleanText || /<html|<!doctype/i.test(cleanText)) return '';
  return sanitizeSecretText(cleanText.slice(0, 220), secretCtx);
}

function buildDsmErrorMessage(upstream, apiKey) {
  if (!upstream?.isJson) {
    return `[DSM ${upstream?.status || 502}] Server DSMOTION mengembalikan respons non-JSON (kemungkinan maintenance atau terblokir jaringan/VPN).`;
  }
  const cleanUpstreamMsg = extractUpstreamMessage(upstream, apiKey);
  if (cleanUpstreamMsg) {
    return `[DSM ${upstream.status}] ${cleanUpstreamMsg}`;
  }
  return `[DSM ${upstream.status}] ${mapUpstreamErrorMessage(upstream.status)}`;
}

// Strict email-send quota detector; never apply this to POST /api/verif responses.
function isSendEmailQuotaExceeded(upstream, secretCtx = '') {
  const status = Number(upstream?.status || 0);
  if (status === 503 || status === 502) return true;
  const rawPieces = [
    upstream?.data?.code,
    upstream?.data?.error,
    upstream?.data?.message,
    upstream?.data?.detail,
    upstream?.rawText
  ]
    .filter(Boolean)
    .join(' ');
  const sanitized = sanitizeSecretText(rawPieces, secretCtx);
  return /quota[_\s-]*exceeded|batas\s+kuota\s+harian|kuota\s+harian\s+penuh/i.test(sanitized);
}

function buildAmEmailQuotaExceededBody(maybeLimit = null) {
  return {
    success: false,
    code: 'AM_EMAIL_QUOTA_EXCEEDED',
    resetHourWib: '15.00 WIB',
    recommendedRetryWib: '15.05 WIB',
    message: 'Server pengiriman email login dari Alight Motion sedang mencapai batas harian. Silakan coba lagi setelah reset pukul 15.00 WIB.',
    ...(maybeLimit ? { limit: maybeLimit } : {})
  };
}

function buildVerifFailureResponse(upstream, secretCtx, updatedLimit = null) {
  const rawStatus = Number(upstream?.status || 0);
  const upstreamMessage = extractUpstreamMessage(upstream, secretCtx);

  let statusCode = rawStatus >= 400 ? rawStatus : 502;
  let code = 'VERIF_UPSTREAM_UNAVAILABLE';
  let message = '';

  if (rawStatus === 400 || rawStatus === 422) {
    statusCode = rawStatus;
    code = 'VERIF_INVALID_LINK';
    message = `[DSM ${rawStatus}] ${
      upstreamMessage ||
      'Magic Link tidak valid, sudah kadaluarsa, atau sudah pernah diklik sebelumnya. Minta link baru dan jangan klik link sebelum ditempel di sini.'
    }`;
  } else if (rawStatus === 402) {
    statusCode = 402;
    code = 'GLOBAL_LIMIT_EXHAUSTED';
    message = 'Kuota limit harian API sudah habis (0 tersisa). Tunggu hingga timer reset selesai.';
  } else if (rawStatus === 429) {
    statusCode = 429;
    code = 'RATE_LIMITED';
    message = 'Terlalu banyak percobaan dalam waktu singkat. Tunggu beberapa detik lalu coba lagi.';
  } else if (rawStatus === 401 || rawStatus === 403) {
    statusCode = rawStatus;
    code = 'VERIF_UNAUTHORIZED';
    message = `[DSM ${rawStatus}] ${upstreamMessage || mapUpstreamErrorMessage(rawStatus)}`;
  } else if (rawStatus >= 500 || !upstream?.ok || !upstream?.isJson) {
    statusCode = rawStatus >= 400 ? rawStatus : 502;
    code = 'VERIF_UPSTREAM_UNAVAILABLE';
    message = `[DSM ${rawStatus || 502}] ${
      upstreamMessage ||
      'Server verifikasi DSMOTION sedang maintenance atau gagal memproses link ini. Catatan: jika link diambil dari aplikasi AM Android dan terus ditolak, server DSMOTION kemungkinan hanya menerima link dari sesi Web Auth saat /api/send sedang normal.'
    }`;
  } else {
    statusCode = 400;
    code = 'VERIF_INVALID_LINK';
    message = `[DSM ${rawStatus || 200}] ${
      upstreamMessage ||
      'Magic Link tidak valid atau gagal mengaktifkan status VIP Pro. Pastikan link belum pernah dibuka sebelumnya.'
    }`;
  }

  return {
    statusCode,
    body: {
      success: false,
      code,
      upstreamStatus: rawStatus || 502,
      ...(upstreamMessage ? { upstreamMessage } : {}),
      authenticated: Boolean(upstream?.data?.authenticated),
      premiumActive: Boolean(upstream?.data?.premiumActive),
      message,
      ...(updatedLimit ? { limit: updatedLimit } : {})
    }
  };
}

function isRetryableNetworkError(err) {
  const code = String(err?.code || err?.cause?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  const name = String(err?.name || '');
  return (
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'UND_ERR_CONNECT_TIMEOUT' ||
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    msg.includes('fetch failed') ||
    msg.includes('network')
  );
}

async function callUpstreamJson(endpointPath, apiKey, { method = 'GET', payload = null, redactList = [] } = {}) {
  const secretsToRedact = redactList.length > 0 ? redactList : [apiKey];
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(`${DSMOTION_BASE_URL}${endpointPath}`, {
        method,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        headers: {
          'Accept': 'application/json',
          'User-Agent': BROWSER_USER_AGENT,
          'x-apikey': apiKey,
          ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {})
        },
        ...(method === 'POST' && payload ? { body: JSON.stringify(payload) } : {})
      });

      const rawText = await response.text();
      let parsedJson = null;
      let isJson = false;

      if (rawText && rawText.trim()) {
        try {
          const parsed = JSON.parse(rawText);
          if (parsed && typeof parsed === 'object') {
            parsedJson = parsed;
            isJson = true;
          }
        } catch {
          isJson = false;
        }
      } else if (response.ok) {
        parsedJson = {};
        isJson = true;
      }

      if (!isJson) {
        const preview = redactSecret(rawText.replace(/\s+/g, ' ').trim().slice(0, 140), secretsToRedact);
        console.warn(`[AM-PREMIUM] Upstream ${endpointPath} HTTP ${response.status} non-JSON: ${preview || '(empty)'}`);
      } else if (!response.ok || parsedJson?.success === false) {
        const msg = redactSecret(parsedJson?.message || parsedJson?.error || '', secretsToRedact);
        console.warn(`[AM-PREMIUM] Upstream ${endpointPath} HTTP ${response.status}: ${msg || 'no detail'}`);
      }

      return {
        ok: response.ok,
        status: response.status,
        isJson,
        rawText: redactSecret(rawText, secretsToRedact),
        data: parsedJson || {}
      };
    } catch (err) {
      const errCause = redactSecret(err?.cause?.code || err?.code || err?.message || 'Unknown error', secretsToRedact);
      if (attempt === 0 && isRetryableNetworkError(err)) {
        console.warn(`[AM-PREMIUM] Upstream ${endpointPath} network retry (${errCause})...`);
        await new Promise((resolve) => setTimeout(resolve, UPSTREAM_RETRY_DELAY_MS));
        continue;
      }
      console.error(`[AM-PREMIUM] Upstream ${endpointPath} network error: ${errCause}`);
      throw err;
    }
  }
}

function isCacheFresh(nowMs) {
  if (!globalLimitCache.data || nowMs - globalLimitCache.fetchedAt >= LIMIT_CACHE_TTL_MS) {
    return false;
  }
  const resetAt = globalLimitCache.data.limit?.reset_at;
  if (resetAt) {
    const resetMs = Date.parse(resetAt);
    if (Number.isFinite(resetMs) && nowMs >= resetMs) {
      return false;
    }
  }
  return true;
}

function getQueryParam(req, key) {
  const rawQueryVal = req.query?.[key];
  const direct = Array.isArray(rawQueryVal) ? rawQueryVal[0] : rawQueryVal;
  if (direct !== undefined && direct !== null && String(direct).trim()) {
    return String(direct).trim();
  }
  try {
    const rawUrl = String(req.url || '/');
    const normalizedUrl =
      rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
        ? rawUrl
        : rawUrl.startsWith('/')
          ? rawUrl
          : `/${rawUrl}`;
    const parsed = new URL(normalizedUrl, 'http://localhost');
    return String(parsed.searchParams.get(key) || '').trim();
  } catch {
    return '';
  }
}

function getActionName(req, body) {
  const queryAction = getQueryParam(req, 'action').toLowerCase();
  if (queryAction) return queryAction;
  const bodyAction = String(body?.action || '').trim().toLowerCase();
  if (bodyAction) return bodyAction;
  return req.method === 'GET' ? 'limit' : '';
}

function wantsFreshLimit(req, body) {
  const queryFresh = getQueryParam(req, 'fresh').toLowerCase();
  if (queryFresh === '1' || queryFresh === 'true') return true;
  return body?.fresh === true || body?.fresh === '1';
}

export default async function handler(req, res) {
  applyAmHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  let parsedBody = {};
  if (req.method === 'POST') {
    try {
      parsedBody = await parseJsonRequestBody(req);
      req.body = parsedBody;
    } catch (err) {
      return res.status(err.statusCode || 400).json({
        success: false,
        message: err.message || 'Permintaan tidak valid.'
      });
    }
  }

  if (!validateRequestSecurity(req, res)) return;

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      message: 'Metode HTTP tidak didukung.'
    });
  }

  const keyInfo = resolveCleanApiKey();
  if (!keyInfo.ok) {
    if (keyInfo.code === 'INVALID_SERVER_ENV_FORMAT') {
      console.error('[AM-PREMIUM] Format API_KEYAMPRO tidak valid untuk header HTTP.', keyInfo.diagnostics);
      return res.status(503).json({
        success: false,
        code: 'INVALID_SERVER_ENV_FORMAT',
        checkedVars: ['API_KEYAMPRO', 'DSMOTION_API_KEY'],
        diagnostics: keyInfo.diagnostics,
        message: 'Format API_KEYAMPRO di server mengandung karakter tidak valid. Pastikan hanya menyalin kode kunci asli tanpa teks tambahan.'
      });
    }
    console.error('[AM-PREMIUM] Environment variable kunci layanan belum terbaca di server.', keyInfo.diagnostics);
    return res.status(503).json({
      success: false,
      code: 'MISSING_SERVER_ENV',
      checkedVars: ['API_KEYAMPRO', 'DSMOTION_API_KEY'],
      diagnostics: keyInfo.diagnostics,
      message: 'Layanan sedang dalam konfigurasi server (Environment Variable API_KEYAMPRO belum terbaca di server).'
    });
  }

  const apiKey = keyInfo.apiKey;
  const redactSecrets = [keyInfo.apiKey, keyInfo.rawMatchedToken, keyInfo.rawTrimmed].filter(Boolean);
  const action = getActionName(req, parsedBody);
  const nowMs = Date.now();
  const identity = resolveDeviceIdentity(req, parsedBody);
  const bypassCache = wantsFreshLimit(req, parsedBody);

  // Action 1: Cek kuota global & waktu reset dengan cache 10 detik (bypass jika ?fresh=1)
  if (req.method === 'GET' || action === 'limit') {
    try {
      if (!bypassCache && isCacheFresh(nowMs)) {
        const cached = globalLimitCache.data;
        const lockState = getDeviceLockStatus(identity, cached.limit?.reset_at, nowMs);
        return res.status(200).json({
          success: true,
          limit: cached.limit,
          ...(cached.packages ? { packages: cached.packages } : {}),
          deviceLocked: lockState.deviceLocked,
          deviceUnlockAt: lockState.deviceUnlockAt,
          serverNow: new Date(nowMs).toISOString()
        });
      }

      const upstream = await callUpstreamJson('/api/limit', apiKey, { method: 'GET', redactList: redactSecrets });
      if (!upstream.ok || !upstream.isJson || upstream.data?.success === false) {
        if (globalLimitCache.data && upstream.status === 429) {
          const fallbackCached = globalLimitCache.data;
          const lockState = getDeviceLockStatus(identity, fallbackCached.limit?.reset_at, nowMs);
          return res.status(200).json({
            success: true,
            limit: fallbackCached.limit,
            ...(fallbackCached.packages ? { packages: fallbackCached.packages } : {}),
            deviceLocked: lockState.deviceLocked,
            deviceUnlockAt: lockState.deviceUnlockAt,
            serverNow: new Date(nowMs).toISOString()
          });
        }
        return res.status(upstream.status >= 400 ? upstream.status : 502).json({
          success: false,
          message: buildDsmErrorMessage(upstream, redactSecrets)
        });
      }

      const limit = sanitizeLimitPayload(upstream.data?.limit || upstream.data);
      const packages = sanitizePackages(upstream.data?.packages);
      if (limit) {
        globalLimitCache = {
          data: { limit, packages },
          fetchedAt: Date.now()
        };
      }

      const currentTimeMs = Date.now();
      const lockState = getDeviceLockStatus(identity, limit?.reset_at, currentTimeMs);
      return res.status(200).json({
        success: true,
        limit,
        ...(packages ? { packages } : {}),
        deviceLocked: lockState.deviceLocked,
        deviceUnlockAt: lockState.deviceUnlockAt,
        serverNow: new Date(currentTimeMs).toISOString()
      });
    } catch (err) {
      const netCause = redactSecret(err?.cause?.code || err?.code || err?.message || 'Network error', redactSecrets);
      return res.status(503).json({
        success: false,
        message: `[DSM NET] Gagal menghubungi server DSMOTION (${netCause}).`
      });
    }
  }

  // Action 2: Kirim Magic Link ke Gmail (tanpa mengunci jatah harian perangkat)
  if (action === 'send') {
    const cleanGmail = normalizeGmail(parsedBody?.gmail);
    if (!cleanGmail) {
      return res.status(400).json({
        success: false,
        message: 'Format Gmail tidak valid. Gunakan alamat @gmail.com yang aktif.'
      });
    }

    const currentResetAt = globalLimitCache.data?.limit?.reset_at || null;
    const lockState = getDeviceLockStatus(identity, currentResetAt, nowMs);
    if (lockState.deviceLocked) {
      return res.status(429).json({
        success: false,
        deviceLocked: true,
        deviceUnlockAt: lockState.deviceUnlockAt,
        message: 'Perangkat Anda sudah menggunakan jatah 1x hari ini. Tunggu hingga waktu reset.'
      });
    }

    const lastSendAt = sendCooldownMap.get(identity.compositeKey) || 0;
    const elapsedSinceSend = nowMs - lastSendAt;
    if (elapsedSinceSend < SEND_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((SEND_COOLDOWN_MS - elapsedSinceSend) / 1000));
      return res.status(429).json({
        success: false,
        cooldownSec: waitSec,
        message: `Tunggu ${waitSec} detik sebelum mengirim ulang Magic Link.`
      });
    }

    try {
      sendCooldownMap.set(identity.compositeKey, nowMs);
      const upstream = await callUpstreamJson('/api/send', apiKey, {
        method: 'POST',
        payload: { gmail: cleanGmail },
        redactList: redactSecrets
      });

      const maybeLimit = sanitizeLimitPayload(upstream.data?.limit || upstream.data);
      if (maybeLimit) {
        globalLimitCache = {
          data: { ...(globalLimitCache.data || {}), limit: maybeLimit },
          fetchedAt: Date.now()
        };
      }

      if (!upstream.ok || !upstream.isJson || upstream.data?.success === false) {
        if (isSendEmailQuotaExceeded(upstream, redactSecrets)) {
          sendCooldownMap.delete(identity.compositeKey);
          return res.status(503).json(buildAmEmailQuotaExceededBody(maybeLimit));
        }
        if (upstream.status < 500 && upstream.status !== 429) {
          sendCooldownMap.delete(identity.compositeKey);
        }
        return res.status(upstream.status >= 400 ? upstream.status : 502).json({
          success: false,
          message: buildDsmErrorMessage(upstream, redactSecrets),
          ...(maybeLimit ? { limit: maybeLimit } : {})
        });
      }

      return res.status(200).json({
        success: true,
        email: String(upstream.data?.email || cleanGmail),
        message: redactSecret(
          upstream.data?.message || `Magic Link berhasil dikirim ke ${cleanGmail}. Cek Kotak Masuk atau folder Spam.`,
          redactSecrets
        ),
        cooldownSec: 15,
        ...(maybeLimit ? { limit: maybeLimit } : {})
      });
    } catch (err) {
      sendCooldownMap.delete(identity.compositeKey);
      const netCause = redactSecret(err?.cause?.code || err?.code || err?.message || 'Network error', redactSecrets);
      return res.status(503).json({
        success: false,
        message: `[DSM NET] Gagal mengirim Magic Link ke server DSMOTION (${netCause}).`
      });
    }
  }

  // Action 3: Verifikasi Magic Link & aktifkan paket 1-Year VIP Pro
  if (action === 'verif') {
    const cleanGmail = normalizeGmail(parsedBody?.gmail);
    const cleanLink = normalizeMagicLink(parsedBody?.link);
    if (!cleanGmail) {
      return res.status(400).json({
        success: false,
        code: 'VERIF_INVALID_GMAIL',
        message: 'Alamat Gmail tujuan wajib diisi dengan format @gmail.com yang aktif.'
      });
    }
    if (!cleanLink) {
      return res.status(400).json({
        success: false,
        code: 'VERIF_INVALID_LINK',
        message: 'Magic Link tidak valid. Pastikan link diawali https:// dari domain Alight Motion / Firebase dan mengandung token (oobCode= atau link=).'
      });
    }

    const currentResetAt = globalLimitCache.data?.limit?.reset_at || null;
    const lockState = getDeviceLockStatus(identity, currentResetAt, nowMs);
    if (lockState.deviceLocked) {
      return res.status(429).json({
        success: false,
        code: 'DEVICE_DAILY_LOCKED',
        deviceLocked: true,
        deviceUnlockAt: lockState.deviceUnlockAt,
        message: 'Perangkat Anda sudah menggunakan jatah 1x hari ini. Tunggu hingga waktu reset.'
      });
    }

    try {
      const upstream = await callUpstreamJson('/api/verif', apiKey, {
        method: 'POST',
        payload: { gmail: cleanGmail, link: cleanLink },
        redactList: redactSecrets
      });

      const updatedLimit = sanitizeLimitPayload(upstream.data?.limit || upstream.data);
      if (updatedLimit) {
        globalLimitCache = {
          data: { ...(globalLimitCache.data || {}), limit: updatedLimit },
          fetchedAt: Date.now()
        };
      }

      if (!upstream.ok || !upstream.isJson || upstream.data?.success !== true || upstream.data?.premiumActive !== true) {
        const mappedFailure = buildVerifFailureResponse(upstream, redactSecrets, updatedLimit);
        return res.status(mappedFailure.statusCode).json(mappedFailure.body);
      }

      const activeLimit = updatedLimit || globalLimitCache.data?.limit || null;
      const lockedRecord = lockDeviceForCycle(identity, activeLimit, Date.now());
      const userData = sanitizeUserData(
        { ...upstream.data, ...(upstream.data?.userData || {}) },
        cleanGmail
      );

      return res.status(200).json({
        success: true,
        authenticated: Boolean(upstream.data?.authenticated ?? true),
        premiumActive: true,
        userData,
        message: redactSecret(
          upstream.data?.message || 'Status Alight Motion 1-Year VIP Pro berhasil diaktifkan.',
          redactSecrets
        ),
        limit: activeLimit,
        deviceLocked: true,
        deviceUnlockAt: lockedRecord.unlockAtIso
      });
    } catch (err) {
      const netCause = redactSecret(err?.cause?.code || err?.code || err?.message || 'Network error', redactSecrets);
      return res.status(503).json({
        success: false,
        code: 'VERIF_UPSTREAM_UNAVAILABLE',
        message: `[DSM NET] Gagal memverifikasi Magic Link ke server DSMOTION (${netCause}).`
      });
    }
  }

  return res.status(400).json({
    success: false,
    message: 'Aksi endpoint tidak dikenali. Gunakan action=limit, send, atau verif.'
  });
}
