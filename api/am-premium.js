import crypto from 'node:crypto';
import { getClientIp, validateRequestSecurity } from './_security.js';

const JAKY_BASE_URL = 'https://api.jaky.dev';
const DAILY_GLOBAL_LIMIT = 100;
const ENDPOINT_COSTS = {
  send: 1,
  verify: 5,
  bulk: 5
};
const SEND_COOLDOWN_MS = 15 * 1000;
const MAX_REQUEST_BYTES = 16 * 1024;
const UPSTREAM_TIMEOUT_MS = 15 * 1000;
const BULK_TIMEOUT_MS = 26 * 1000;
const UPSTREAM_RETRY_DELAY_MS = 500;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const ALLOWED_MAGIC_LINK_HOSTS = [
  'alight-creative.firebaseapp.com',
  'alightcreative.com',
  'firebaseapp.com'
];

let dailyQuotaTracker = {
  cycleKey: '',
  usedToday: 0,
  remainingOverride: null,
  authMode: 'API_KEY_ACTIVE',
  status: 'OPERATIONAL'
};

const deviceLockMap = new Map();
const sendCooldownMap = new Map();

// Keep token casing intact because Jaky.dev keys are case-sensitive.
export function resolveCleanJakyKey(overrideRawEnvKey = undefined) {
  const rawEnv =
    overrideRawEnvKey !== undefined
      ? String(overrideRawEnvKey || '')
      : String(
          process.env.JAKY_API_KEY ||
          process.env.API_KEY_JAKY ||
          process.env.JAKY_KEY ||
          ''
        );
  const rawTrimmed = rawEnv.trim();

  const apiKey = rawEnv
    .replace(/^[^=:]+=/, '')
    .replace(/[^\x21-\x7E]+/g, '')
    .replace(/^x-jaky-key\s*:\s*/i, '')
    .replace(/^["'`]+|["'`]+$/g, '');

  return {
    ok: Boolean(apiKey),
    apiKey,
    rawTrimmed
  };
}

export function getJakyJakartaResetWindow(nowMs = Date.now()) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const wibDate = new Date(safeNow + WIB_OFFSET_MS);
  const year = wibDate.getUTCFullYear();
  const month = String(wibDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(wibDate.getUTCDate()).padStart(2, '0');
  const cycleKey = `${year}-${month}-${day}`;

  // 00:00:00.000 WIB equals 17:00:00.000Z of the current WIB calendar date.
  const nextMidnightUtcMs =
    Date.UTC(year, wibDate.getUTCMonth(), wibDate.getUTCDate() + 1, 0, 0, 0, 0) - WIB_OFFSET_MS;
  const secondsRemaining = Math.max(0, Math.floor((nextMidnightUtcMs - safeNow) / 1000));

  return {
    cycleKey,
    resetAtMs: nextMidnightUtcMs,
    resetAtIso: new Date(nextMidnightUtcMs).toISOString(),
    secondsRemaining
  };
}

function ensureQuotaCycle(nowMs = Date.now()) {
  const win = getJakyJakartaResetWindow(nowMs);
  if (dailyQuotaTracker.cycleKey !== win.cycleKey) {
    dailyQuotaTracker = {
      cycleKey: win.cycleKey,
      usedToday: 0,
      remainingOverride: null,
      authMode: 'API_KEY_ACTIVE',
      status: 'OPERATIONAL'
    };
  }
  return win;
}

function buildPublicLimitSnapshot(nowMs = Date.now(), overrideCostPerReq = 1) {
  const win = ensureQuotaCycle(nowMs);
  const used = Math.min(DAILY_GLOBAL_LIMIT, Math.max(0, Number(dailyQuotaTracker.usedToday) || 0));
  const remaining =
    dailyQuotaTracker.remainingOverride !== null
      ? Math.max(0, Math.min(DAILY_GLOBAL_LIMIT, dailyQuotaTracker.remainingOverride))
      : Math.max(0, DAILY_GLOBAL_LIMIT - used);

  return {
    total: DAILY_GLOBAL_LIMIT,
    remaining,
    used: DAILY_GLOBAL_LIMIT - remaining,
    costPerReq: Number(overrideCostPerReq) || 1,
    cycleKey: win.cycleKey,
    resetAt: win.resetAtIso,
    secondsRemaining: win.secondsRemaining
  };
}

function extractJakyQuotaRemaining(headers, data) {
  const candidates = [
    data?.remainingLimit,
    data?.remaining_limit,
    data?.quotaRemaining,
    data?.quota?.remaining,
    data?.limit?.remaining,
    headers?.get?.('x-quota-remaining'),
    headers?.get?.('x-daily-limit-remaining')
  ];
  for (const val of candidates) {
    if (val !== undefined && val !== null && String(val).trim() !== '' && Number.isFinite(Number(val))) {
      return Math.max(0, Math.min(DAILY_GLOBAL_LIMIT, Number(val)));
    }
  }
  return null;
}

function recordQuotaUsage(actionName, upstream, nowMs = Date.now()) {
  ensureQuotaCycle(nowMs);
  const cost = Number(upstream?.data?.costDeducted) || ENDPOINT_COSTS[actionName] || 1;
  const headerRemaining = extractJakyQuotaRemaining(upstream?.headers, upstream?.data);
  if (headerRemaining !== null) {
    dailyQuotaTracker.remainingOverride = headerRemaining;
    dailyQuotaTracker.usedToday = Math.max(0, DAILY_GLOBAL_LIMIT - headerRemaining);
  } else {
    dailyQuotaTracker.usedToday = Math.min(DAILY_GLOBAL_LIMIT, dailyQuotaTracker.usedToday + cost);
  }
  if (upstream?.authMode) {
    dailyQuotaTracker.authMode = upstream.authMode;
  }
  dailyQuotaTracker.status = 'OPERATIONAL';
  return buildPublicLimitSnapshot(nowMs, cost);
}

function applyAmHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Id');
}

function pruneExpiredState(nowMs, activeCycleKey) {
  if (deviceLockMap.size > 500) {
    for (const [k, rec] of deviceLockMap.entries()) {
      if (!rec || nowMs >= rec.unlockAtMs || rec.cycleKey !== activeCycleKey) {
        deviceLockMap.delete(k);
      }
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

function getDeviceLockStatus(identity, nowMs = Date.now()) {
  const win = getJakyJakartaResetWindow(nowMs);
  pruneExpiredState(nowMs, win.cycleKey);

  const candidates = [identity.compositeKey];
  if (identity.devOnlyKey) candidates.push(identity.devOnlyKey);

  for (const key of candidates) {
    const rec = deviceLockMap.get(key);
    if (!rec) continue;
    if (nowMs >= rec.unlockAtMs || rec.cycleKey !== win.cycleKey) {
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

function lockDeviceForCycle(identity, nowMs = Date.now()) {
  const win = getJakyJakartaResetWindow(nowMs);
  const record = {
    cycleKey: win.cycleKey,
    unlockAtMs: win.resetAtMs,
    unlockAtIso: win.resetAtIso,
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
  if (!clean || clean.length > 254 || clean.includes('..')) return '';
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

export function redactSecret(text, secretCtx = '') {
  let clean = String(text || '').trim();
  if (!clean) return '';
  const candidates = Array.isArray(secretCtx) ? secretCtx : [secretCtx];
  const variants = [];
  for (const rawCandidate of candidates) {
    const val = String(rawCandidate || '');
    if (!val) continue;
    variants.push(val);
    const trimmed = val.trim();
    if (trimmed) variants.push(trimmed);
    try {
      const encoded = encodeURIComponent(trimmed || val);
      if (encoded) variants.push(encoded);
    } catch {}
  }
  for (const item of [...new Set(variants)]) {
    if (item && item.length >= 4 && clean.includes(item)) {
      clean = clean.split(item).join('[REDACTED]');
    }
  }
  return clean.replace(/([?&]apikey=)[^&\s"']+/gi, '$1[REDACTED]');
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
      const rawText = (Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body).trim();
      if (!rawText) return {};
      try {
        const parsed = JSON.parse(rawText);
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

function isJakyPositive(data) {
  if (!data || typeof data !== 'object') return false;
  if (data.status === false || data.success === false) return false;
  return data.status === true || data.success === true;
}

function tryParseEmbeddedJson(text) {
  const str = String(text || '').trim();
  if (!str) return null;
  if (str.startsWith('{') || str.startsWith('[')) {
    try {
      return JSON.parse(str);
    } catch {}
  }
  const objStart = str.indexOf('{');
  const objEnd = str.lastIndexOf('}');
  if (objStart >= 0 && objEnd > objStart) {
    try {
      return JSON.parse(str.slice(objStart, objEnd + 1));
    } catch {}
  }
  return null;
}

function unwrapUpstreamMessageText(rawText, parsedJson, redactSecrets = []) {
  let currentObj = parsedJson && typeof parsedJson === 'object' ? parsedJson : null;
  let currentStr = typeof rawText === 'string' ? rawText : '';

  for (let depth = 0; depth < 3; depth++) {
    if (currentObj) {
      const candidate =
        currentObj?.error?.message ||
        currentObj?.error?.errors?.[0]?.message ||
        currentObj?.result?.error?.message ||
        currentObj?.result?.message ||
        currentObj?.message ||
        currentObj?.msg ||
        (typeof currentObj?.error === 'string' ? currentObj.error : '');

      if (candidate && typeof candidate === 'string') {
        const nested = tryParseEmbeddedJson(candidate);
        if (nested && typeof nested === 'object') {
          currentObj = nested;
          currentStr = candidate;
          continue;
        }
        return redactSecret(candidate.replace(/\s+/g, ' ').trim(), redactSecrets);
      }
      if (candidate && typeof candidate === 'object') {
        currentObj = candidate;
        continue;
      }
    }

    const parsedFromRaw = tryParseEmbeddedJson(currentStr);
    if (parsedFromRaw && typeof parsedFromRaw === 'object') {
      currentObj = parsedFromRaw;
      currentStr = '';
      continue;
    }
    break;
  }

  const compact = String(currentStr || '').replace(/\s+/g, ' ').trim();
  if (!compact || /<html|<!doctype/i.test(compact)) return '';
  if (compact.startsWith('{') || compact.startsWith('[')) return '';
  return redactSecret(compact.slice(0, 260), redactSecrets);
}

export function extractCleanUpstreamError(rawText, parsedJson, redactSecrets = [], actionContext = '') {
  const unwrapped = unwrapUpstreamMessageText(rawText, parsedJson, redactSecrets);
  const rawBlob = redactSecret(
    [
      unwrapped,
      parsedJson?.error?.message,
      parsedJson?.error?.errors?.[0]?.message,
      parsedJson?.msg,
      parsedJson?.message,
      typeof rawText === 'string' ? rawText : ''
    ]
      .filter(Boolean)
      .join(' '),
    redactSecrets
  );

  if (/QUOTA_EXCEEDED|Email quota exceeded|email_quota_exceeded/i.test(rawBlob)) {
    return {
      code: 'FIREBASE_EMAIL_QUOTA_EXCEEDED',
      httpStatus: 429,
      message:
        actionContext === 'bulk'
          ? 'Kuota pengiriman email verifikasi Firebase dari server Alight Motion sedang penuh hari ini. Jatah perangkat Anda aman tidak terpotong.'
          : 'Kuota kirim email login dari server Web Alight Motion sedang penuh hari ini. Gunakan cara cepat: minta email Magic Link lewat aplikasi Alight Motion di HP, salin URL-nya, lalu langsung tempel di Langkah 2 (atau gunakan Mode 2: Akun VIP Instan).'
    };
  }

  if (/INVALID_OOB_CODE/i.test(rawBlob)) {
    return {
      code: 'FIREBASE_INVALID_OOB_CODE',
      httpStatus: 400,
      message:
        'Magic Link tidak valid, sudah kadaluarsa, atau sudah pernah terpakai. Minta email Magic Link yang BARU dari aplikasi Alight Motion di HP, salin URL-nya TANPA diklik, lalu segera tempel di sini dalam waktu kurang dari 10 menit.'
    };
  }

  if (/EXPIRED_OOB_CODE/i.test(rawBlob)) {
    return {
      code: 'FIREBASE_EXPIRED_OOB_CODE',
      httpStatus: 400,
      message:
        'Masa berlaku Magic Link sudah habis. Silakan minta email login baru dan tempel link-nya segera.'
    };
  }

  if (/USER_DISABLED|EMAIL_NOT_FOUND|USER_NOT_FOUND/i.test(rawBlob)) {
    return {
      code: 'FIREBASE_ACCOUNT_ERROR',
      httpStatus: 400,
      message:
        'Akun Gmail tersebut bermasalah atau belum terdaftar di Alight Motion. Gunakan akun Gmail baru yang aktif.'
    };
  }

  if (/daily request quota|quota reached/i.test(rawBlob)) {
    return {
      code: 'DAILY_QUOTA_EXHAUSTED',
      httpStatus: 429,
      message:
        'Kuota permintaan harian (100 limit) telah habis. Layanan otomatis terbuka kembali pada 00:00 WIB.'
    };
  }

  if (/api key is missing|invalid or inactive api key/i.test(rawBlob)) {
    return {
      code: 'INVALID_JAKY_API_KEY',
      httpStatus: 401,
      message:
        'Autentikasi API Jaky.dev ditolak. Periksa Environment Variable JAKY_API_KEY di Vercel / server.'
    };
  }

  if (actionContext === 'bulk' && /polling|mail\.tm|verification email|timed?\s*out|timeout/i.test(rawBlob)) {
    return {
      code: 'BULK_POLLING_TIMEOUT',
      httpStatus: 504,
      message:
        unwrapped
          ? `${unwrapped}. Jatah perangkat Anda aman tidak terpotong.`
          : 'Server kehabisan waktu saat menunggu email verifikasi akun baru. Jatah perangkat Anda aman tidak terpotong.'
    };
  }

  return {
    code: null,
    httpStatus: null,
    message: unwrapped
  };
}

function extractJakyMessage(upstream, redactSecrets) {
  if (!upstream) return '';
  return unwrapUpstreamMessageText(upstream.rawText, upstream.data, redactSecrets);
}

function buildJakyEndpointUrl(endpointPath, apiKey) {
  return `${JAKY_BASE_URL}${endpointPath}?apikey=${encodeURIComponent(apiKey)}`;
}

function shouldRetryQueryOnly(resObj, redactSecrets) {
  if (!resObj) return false;
  if (Number(resObj.status) === 401 || Number(resObj.status) === 403) {
    return true;
  }
  const msg = redactSecret(
    [resObj.data?.msg, resObj.data?.message, resObj.data?.error, resObj.rawText]
      .filter(Boolean)
      .join(' '),
    redactSecrets
  );
  return /api\s+key\s+is\s+missing|missing\s+api\s+key/i.test(msg);
}

async function executeJakyPost(
  endpointPath,
  payload,
  { includeHeader = true, apiKey = '', redactSecrets = [], timeoutMs = UPSTREAM_TIMEOUT_MS } = {}
) {
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'User-Agent': BROWSER_USER_AGENT,
    ...(includeHeader && apiKey ? { 'x-jaky-key': apiKey } : {})
  };
  const targetUrl = buildJakyEndpointUrl(endpointPath, apiKey);
  const startedAt = Date.now();

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(targetUrl, {
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs),
        headers,
        body: JSON.stringify(payload || {})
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
        const preview = redactSecret(rawText.replace(/\s+/g, ' ').trim().slice(0, 140), redactSecrets);
        console.warn(`[AM-PREMIUM] Jaky ${endpointPath} HTTP ${response.status} non-JSON: ${preview || '(empty)'}`);
      } else if (!response.ok || !isJakyPositive(parsedJson)) {
        const detail = redactSecret(parsedJson?.msg || parsedJson?.message || '', redactSecrets);
        console.warn(`[AM-PREMIUM] Jaky ${endpointPath} HTTP ${response.status}: ${detail || 'upstream failure'}`);
      }

      return {
        ok: response.ok,
        status: response.status,
        headers: response.headers,
        isJson,
        rawText: redactSecret(rawText, redactSecrets),
        data: parsedJson || {}
      };
    } catch (err) {
      const cause = redactSecret(err?.cause?.code || err?.code || err?.message || 'Network error', redactSecrets);
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      if (attempt === 0 && !isTimeout && Date.now() - startedAt < 5000 && isRetryableNetworkError(err)) {
        console.warn(`[AM-PREMIUM] Jaky ${endpointPath} retry (${cause})...`);
        await new Promise((resolve) => setTimeout(resolve, UPSTREAM_RETRY_DELAY_MS));
        continue;
      }
      const safeErr = new Error(redactSecret(err?.message || 'Network error', redactSecrets));
      safeErr.name = err?.name || 'Error';
      safeErr.code = err?.code || err?.cause?.code;
      throw safeErr;
    }
  }
}

export async function callJakyEndpoint(endpointPath, payload, overrideKeyInfo = undefined, options = {}) {
  const keyInfo = overrideKeyInfo || resolveCleanJakyKey();
  if (!keyInfo.ok) {
    const err = new Error(
      'Server belum memiliki Environment Variable JAKY_API_KEY. Tambahkan JAKY_API_KEY di Vercel Settings -> Environment Variables lalu lakukan Redeploy.'
    );
    err.statusCode = 503;
    err.code = 'MISSING_SERVER_ENV';
    throw err;
  }

  const redactSecrets = [keyInfo.apiKey, keyInfo.rawTrimmed].filter(Boolean);
  const timeoutMs = Number(options?.timeoutMs) || UPSTREAM_TIMEOUT_MS;

  // Attempt 1: Dual auth via query ?apikey= and x-jaky-key header.
  const attempt1 = await executeJakyPost(endpointPath, payload, {
    includeHeader: true,
    apiKey: keyInfo.apiKey,
    redactSecrets,
    timeoutMs
  });

  if (attempt1.ok && isJakyPositive(attempt1.data)) {
    return {
      ...attempt1,
      authMode: 'API_KEY_ACTIVE',
      usedFallback: false,
      redactSecrets
    };
  }

  if (!shouldRetryQueryOnly(attempt1, redactSecrets)) {
    return {
      ...attempt1,
      authMode: 'API_KEY_ACTIVE',
      usedFallback: false,
      redactSecrets
    };
  }

  // Attempt 2: Retry once using query ?apikey= only when a proxy rejects or strips custom x-jaky-key.
  console.warn(`[AM-PREMIUM] Dual auth ditolak (${attempt1.status}) di ${endpointPath}, mencoba ulang via query ?apikey= saja.`);
  const attempt2 = await executeJakyPost(endpointPath, payload, {
    includeHeader: false,
    apiKey: keyInfo.apiKey,
    redactSecrets,
    timeoutMs
  });

  return {
    ...attempt2,
    authMode: 'QUERY_KEY_FALLBACK',
    usedFallback: true,
    redactSecrets
  };
}

function buildFriendlyJakyError(upstream, fallbackContextMsg, actionContext = '') {
  const status = Number(upstream?.status || 502);
  const parsedClean = extractCleanUpstreamError(
    upstream?.rawText || '',
    upstream?.data || {},
    upstream?.redactSecrets || [],
    actionContext
  );

  if (parsedClean.code) {
    return {
      httpStatus: parsedClean.httpStatus || (status >= 400 ? status : 400),
      code: parsedClean.code,
      message: parsedClean.message
    };
  }

  const rawMsg = parsedClean.message || '';
  let code = 'JAKY_UPSTREAM_ERROR';
  let httpStatus = status >= 400 ? status : 502;
  let message = rawMsg || fallbackContextMsg;

  if (status === 400) {
    code = 'INVALID_PARAMETERS';
    message = rawMsg || fallbackContextMsg || 'Parameter email atau Magic Link tidak valid.';
  } else if (status === 429) {
    code = 'DAILY_QUOTA_EXHAUSTED';
    httpStatus = 429;
    message = 'Kuota permintaan harian (100 limit) telah habis. Layanan otomatis terbuka kembali pada 00:00 WIB.';
  } else if (status === 401 || status === 403) {
    code = 'INVALID_JAKY_API_KEY';
    message = rawMsg
      ? `${rawMsg} Periksa Environment Variable JAKY_API_KEY di Vercel / server.`
      : 'Autentikasi API Jaky.dev ditolak. Periksa Environment Variable JAKY_API_KEY di Vercel / server.';
  } else if (status >= 500) {
    code = 'JAKY_SERVER_BUSY';
    message = rawMsg || 'Server aktivasi sedang sibuk sementara. Silakan coba beberapa saat lagi.';
  }

  if (actionContext === 'bulk' && !/tidak terpotong/i.test(message)) {
    message = `${message} Jatah perangkat Anda aman tidak terpotong.`;
  }

  return { httpStatus, code, message };
}

function extractIsoExpiry(rawContainer, fallbackNowMs) {
  const expiryMs = Number(
    rawContainer?.expiryTimeMillis ||
      rawContainer?.expiresAtMs ||
      rawContainer?.result?.expiryTimeMillis ||
      0
  );
  if (Number.isFinite(expiryMs) && expiryMs > fallbackNowMs) {
    return new Date(expiryMs).toISOString();
  }
  const isoCandidate = String(
    rawContainer?.validUntil ||
      rawContainer?.valid_until ||
      rawContainer?.expiresAt ||
      rawContainer?.expiredAt ||
      ''
  ).trim();
  return isoCandidate || '';
}

export function sanitizeBulkUserData(rawData, nowMs = Date.now()) {
  const account = Array.isArray(rawData?.accounts) && rawData.accounts.length > 0
    ? rawData.accounts[0]
    : Array.isArray(rawData?.data) && rawData.data.length > 0
      ? rawData.data[0]
      : rawData?.result && typeof rawData.result === 'object'
        ? rawData.result
        : rawData;

  const firstUser = Array.isArray(account?.user?.users) ? account.user.users[0] : account?.user;
  const premiumResult = account?.premium?.result || account?.premium || rawData?.result || account;
  const rawInbox =
    account?.mailAccessUrl ||
    account?.inboxUrl ||
    (typeof account?.inbox === 'string' ? account.inbox : account?.inbox?.url) ||
    rawData?.mailAccessUrl ||
    rawData?.inboxUrl ||
    'https://mail.tm';

  return {
    email: String(account?.email || firstUser?.email || rawData?.email || '').trim(),
    password: String(account?.password || account?.pass || rawData?.password || '').trim(),
    mailAccessUrl: String(rawInbox || 'https://mail.tm').trim(),
    instructions: String(account?.instructions || rawData?.instructions || '').trim(),
    planName: '1-Year VIP Pro',
    orderId: String(
      firstUser?.localId ||
        account?.orderId ||
        account?.uid ||
        rawData?.orderId ||
        (account?.token ? String(account.token).slice(0, 20) : '')
    ).trim(),
    ...(account?.token ? { token: String(account.token).trim() } : {}),
    validUntil: extractIsoExpiry(premiumResult, nowMs),
    status: 'ACTIVE'
  };
}

function sanitizeVerifyUserData(rawData, fallbackEmail, nowMs) {
  const resultObj = rawData?.result && typeof rawData.result === 'object' ? rawData.result : rawData;
  const userObj = resultObj?.userData || resultObj?.user || resultObj;
  const firstUser = Array.isArray(userObj?.users) ? userObj.users[0] : userObj;
  const premiumResult = resultObj?.premium?.result || resultObj?.premium || resultObj;

  return {
    email: String(firstUser?.email || userObj?.email || fallbackEmail || '').trim(),
    planName: String(resultObj?.planName || resultObj?.plan || '1-Year VIP Pro').trim(),
    orderId: String(firstUser?.localId || resultObj?.orderId || resultObj?.order_id || resultObj?.uid || '').trim(),
    validUntil: extractIsoExpiry(premiumResult, nowMs),
    status: 'ACTIVE'
  };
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

  const action = getActionName(req, parsedBody);
  const nowMs = Date.now();
  const keyInfo = resolveCleanJakyKey();
  if (!keyInfo.ok) {
    console.error('[AM-PREMIUM] Environment variable JAKY_API_KEY belum terbaca di server.');
    return res.status(503).json({
      success: false,
      code: 'MISSING_SERVER_ENV',
      checkedVars: ['JAKY_API_KEY', 'API_KEY_JAKY', 'JAKY_KEY'],
      message: 'Server belum memiliki Environment Variable JAKY_API_KEY. Tambahkan JAKY_API_KEY di Vercel Settings -> Environment Variables lalu lakukan Redeploy.'
    });
  }

  const redactSecrets = [keyInfo.apiKey, keyInfo.rawTrimmed].filter(Boolean);
  const identity = resolveDeviceIdentity(req, parsedBody);

  ensureQuotaCycle(nowMs);

  // Action 1: Status kuota harian (100 limit), countdown reset 00:00 WIB, & mode jalur aktif
  if (req.method === 'GET' || action === 'limit') {
    const lockState = getDeviceLockStatus(identity, nowMs);
    const limitSnapshot = buildPublicLimitSnapshot(nowMs, 1);
    const activeAuthMode =
      dailyQuotaTracker.authMode === 'QUERY_KEY_FALLBACK'
        ? 'QUERY_KEY_FALLBACK'
        : 'API_KEY_ACTIVE';

    return res.status(200).json({
      success: true,
      status: dailyQuotaTracker.status || 'OPERATIONAL',
      limit: limitSnapshot,
      deviceLocked: lockState.deviceLocked,
      deviceUnlockAt: lockState.deviceUnlockAt,
      authMode: activeAuthMode,
      serverNow: new Date(nowMs).toISOString()
    });
  }

  // Action 2: Kirim Magic Link ke Gmail (cost 1 limit)
  if (action === 'send') {
    const cleanEmail = normalizeGmail(parsedBody?.gmail || parsedBody?.email);
    if (!cleanEmail) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_GMAIL',
        message: 'Format Gmail tidak valid. Gunakan alamat @gmail.com yang aktif.'
      });
    }

    const lockState = getDeviceLockStatus(identity, nowMs);
    if (lockState.deviceLocked) {
      return res.status(429).json({
        success: false,
        code: 'DEVICE_DAILY_LOCKED',
        deviceLocked: true,
        deviceUnlockAt: lockState.deviceUnlockAt,
        message: 'Perangkat Anda sudah menggunakan jatah 1x hari ini. Terbuka kembali pukul 00:00 WIB.'
      });
    }

    const lastSendAt = sendCooldownMap.get(identity.compositeKey) || 0;
    const elapsedSinceSend = nowMs - lastSendAt;
    if (elapsedSinceSend < SEND_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((SEND_COOLDOWN_MS - elapsedSinceSend) / 1000));
      return res.status(429).json({
        success: false,
        code: 'SEND_COOLDOWN',
        cooldownSec: waitSec,
        message: `Tunggu ${waitSec} detik sebelum mengirim ulang Magic Link.`
      });
    }

    try {
      sendCooldownMap.set(identity.compositeKey, nowMs);
      const upstream = await callJakyEndpoint('/v1/alight-motion/send', {
        email: cleanEmail
      });

      if (!upstream.ok || !isJakyPositive(upstream.data)) {
        if (upstream.status === 429 && /daily request quota/i.test(extractJakyMessage(upstream, redactSecrets))) {
          dailyQuotaTracker.usedToday = DAILY_GLOBAL_LIMIT;
        }
        if (upstream.status < 500 && upstream.status !== 429) {
          sendCooldownMap.delete(identity.compositeKey);
        }
        const errInfo = buildFriendlyJakyError(upstream, 'Gagal mengirim Magic Link ke Gmail Anda.');
        return res.status(errInfo.httpStatus).json({
          success: false,
          code: errInfo.code,
          message: errInfo.message,
          authMode: upstream.authMode,
          limit: buildPublicLimitSnapshot(Date.now(), ENDPOINT_COSTS.send)
        });
      }

      const updatedLimit = recordQuotaUsage('send', upstream, Date.now());
      const upstreamMsg = extractJakyMessage(upstream, upstream.redactSecrets);
      return res.status(200).json({
        success: true,
        status: 'OPERATIONAL',
        email: cleanEmail,
        message: upstreamMsg || `Magic Link berhasil dikirim ke ${cleanEmail}. Cek Kotak Masuk atau folder Spam.`,
        cooldownSec: 15,
        authMode: upstream.authMode,
        limit: updatedLimit
      });
    } catch (err) {
      sendCooldownMap.delete(identity.compositeKey);
      const netCause = redactSecret(err?.cause?.code || err?.code || err?.message || 'Network error', redactSecrets);
      return res.status(503).json({
        success: false,
        code: 'UPSTREAM_NETWORK_ERROR',
        message: `Gagal terhubung ke server aktivasi (${netCause}). Silakan coba beberapa detik lagi.`
      });
    }
  }

  // Action 3: Verifikasi Magic Link & aktifkan 1-Year VIP Pro (cost 5 limit)
  if (action === 'verify' || action === 'verif') {
    const cleanEmail = normalizeGmail(parsedBody?.gmail || parsedBody?.email);
    const cleanLink = normalizeMagicLink(parsedBody?.link || parsedBody?.url);
    if (!cleanEmail) {
      return res.status(400).json({
        success: false,
        code: 'VERIFY_INVALID_GMAIL',
        message: 'Alamat Gmail tujuan wajib diisi dengan format @gmail.com yang aktif.'
      });
    }
    if (!cleanLink) {
      return res.status(400).json({
        success: false,
        code: 'VERIFY_INVALID_LINK',
        message: 'Magic Link tidak valid. Pastikan link diawali https:// dari domain Alight Motion / Firebase dan mengandung token (oobCode= atau link=).'
      });
    }

    const lockState = getDeviceLockStatus(identity, nowMs);
    if (lockState.deviceLocked) {
      return res.status(429).json({
        success: false,
        code: 'DEVICE_DAILY_LOCKED',
        deviceLocked: true,
        deviceUnlockAt: lockState.deviceUnlockAt,
        message: 'Perangkat Anda sudah menggunakan jatah 1x hari ini. Terbuka kembali pukul 00:00 WIB.'
      });
    }

    try {
      const upstream = await callJakyEndpoint('/v1/alight-motion/verify', {
        email: cleanEmail,
        link: cleanLink
      });

      if (!upstream.ok || !isJakyPositive(upstream.data)) {
        if (upstream.status === 429 && /daily request quota/i.test(extractJakyMessage(upstream, redactSecrets))) {
          dailyQuotaTracker.usedToday = DAILY_GLOBAL_LIMIT;
        }
        const errInfo = buildFriendlyJakyError(
          upstream,
          'Magic Link tidak valid, kadaluarsa, atau gagal memverifikasi akun.'
        );
        return res.status(errInfo.httpStatus).json({
          success: false,
          code: errInfo.code,
          authenticated: false,
          premiumActive: false,
          message: errInfo.message,
          authMode: upstream.authMode,
          limit: buildPublicLimitSnapshot(Date.now(), ENDPOINT_COSTS.verify)
        });
      }

      const nowAfterMs = Date.now();
      const updatedLimit = recordQuotaUsage('verify', upstream, nowAfterMs);
      const lockedRecord = lockDeviceForCycle(identity, nowAfterMs);
      const userData = sanitizeVerifyUserData(upstream.data, cleanEmail, nowAfterMs);

      return res.status(200).json({
        success: true,
        status: 'OPERATIONAL',
        mode: 'verify',
        authenticated: true,
        premiumActive: true,
        userData,
        message:
          extractJakyMessage(upstream, upstream.redactSecrets) ||
          'Status Alight Motion 1-Year VIP Pro berhasil diaktifkan.',
        authMode: upstream.authMode,
        limit: updatedLimit,
        deviceLocked: true,
        deviceUnlockAt: lockedRecord.unlockAtIso
      });
    } catch (err) {
      const netCause = redactSecret(err?.cause?.code || err?.code || err?.message || 'Network error', redactSecrets);
      return res.status(503).json({
        success: false,
        code: 'UPSTREAM_NETWORK_ERROR',
        message: `Gagal memverifikasi Magic Link (${netCause}). Jatah perangkat Anda tidak terpotong.`
      });
    }
  }

  // Action 4: Generate 1 akun VIP Pro baru secara instan (cost 5 limit)
  if (action === 'bulk') {
    const lockState = getDeviceLockStatus(identity, nowMs);
    if (lockState.deviceLocked) {
      return res.status(429).json({
        success: false,
        code: 'DEVICE_DAILY_LOCKED',
        deviceLocked: true,
        deviceUnlockAt: lockState.deviceUnlockAt,
        message: 'Perangkat Anda sudah menggunakan jatah 1x hari ini. Terbuka kembali pukul 00:00 WIB.'
      });
    }

    try {
      const upstream = await callJakyEndpoint(
        '/v1/alight-motion/bulk',
        { count: '1' },
        undefined,
        { timeoutMs: BULK_TIMEOUT_MS }
      );

      const nowAfterMs = Date.now();
      const userData = sanitizeBulkUserData(upstream.data, nowAfterMs);
      const bulkSucceeded =
        upstream.ok &&
        isJakyPositive(upstream.data) &&
        Boolean(userData.email) &&
        upstream.data?.successful !== 0;

      if (!bulkSucceeded) {
        if (upstream.status === 429 && /daily request quota/i.test(extractJakyMessage(upstream, redactSecrets))) {
          dailyQuotaTracker.usedToday = DAILY_GLOBAL_LIMIT;
        }
        const errInfo = buildFriendlyJakyError(
          upstream,
          'Server upstream belum mengembalikan akun Alight Motion VIP baru.',
          'bulk'
        );
        return res.status(errInfo.httpStatus).json({
          success: false,
          code: errInfo.code,
          authenticated: false,
          premiumActive: false,
          message: errInfo.message,
          authMode: upstream.authMode,
          limit: buildPublicLimitSnapshot(nowAfterMs, ENDPOINT_COSTS.bulk)
        });
      }

      const updatedLimit = recordQuotaUsage('bulk', upstream, nowAfterMs);
      const lockedRecord = lockDeviceForCycle(identity, nowAfterMs);

      return res.status(200).json({
        success: true,
        status: 'OPERATIONAL',
        mode: 'bulk',
        authenticated: true,
        premiumActive: true,
        userData,
        message: 'Akun Alight Motion 1-Year VIP Pro baru berhasil dibuat dan siap dipakai.',
        authMode: upstream.authMode,
        limit: updatedLimit,
        deviceLocked: true,
        deviceUnlockAt: lockedRecord.unlockAtIso
      });
    } catch (err) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError' || /timeout/i.test(err?.message || '');
      if (isTimeout) {
        return res.status(504).json({
          success: false,
          code: 'BULK_POLLING_TIMEOUT',
          message: 'Proses pembuatan akun VIP di server melampaui batas waktu 26 detik (polling email sedang lambat). Jatah perangkat Anda aman tidak terpotong. Silakan coba lagi.'
        });
      }
      const netCause = redactSecret(err?.cause?.code || err?.code || err?.message || 'Network error', redactSecrets);
      return res.status(503).json({
        success: false,
        code: 'UPSTREAM_NETWORK_ERROR',
        message: `Gagal terhubung saat membuat akun VIP instan (${netCause}). Jatah perangkat Anda aman tidak terpotong.`
      });
    }
  }

  return res.status(400).json({
    success: false,
    message: 'Aksi endpoint tidak dikenali. Gunakan action=limit, send, verify, atau bulk.'
  });
}
