import { getApiBaseUrl } from '../../shared/config/apiConfig';

export const AM_DEVICE_ID_KEY = 'kuro_am_premium_device_id_v1';
export const AM_ACTIVATION_RECORD_KEY = 'kuro_am_premium_activation_v1';

const ALLOWED_MAGIC_LINK_DOMAINS = [
  'alight-creative.firebaseapp.com',
  'alightcreative.com',
  'firebaseapp.com'
];

export function getOrCreateAmDeviceId() {
  if (typeof window === 'undefined' || !window.localStorage) {
    return 'kuro-ssr-device';
  }
  try {
    const existing = window.localStorage.getItem(AM_DEVICE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,96}$/.test(existing)) {
      return existing;
    }
    const generated = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `am-${crypto.randomUUID()}`
      : `am-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(AM_DEVICE_ID_KEY, generated);
    return generated;
  } catch {
    return `am-${Date.now().toString(36)}`;
  }
}

export function normalizeGmailInput(value) {
  return String(value || '').trim().toLowerCase();
}

export function isValidGmailAddress(value) {
  const clean = normalizeGmailInput(value);
  if (!clean || clean.length > 254 || clean.includes('..')) return false;
  return /^[a-z0-9][a-z0-9._+-]{0,63}@gmail\.com$/.test(clean);
}

export function sanitizeMagicLinkInput(value) {
  return String(value || '').replace(/[\s\r\n]+/g, '').trim();
}

export function validateMagicLinkDetails(value) {
  const clean = sanitizeMagicLinkInput(value);
  if (!clean) {
    return { valid: false, clean: '', reason: 'EMPTY', message: '' };
  }
  if (clean.length > 4096) {
    return {
      valid: false,
      clean,
      reason: 'TOO_LONG',
      message: 'URL Magic Link terlalu panjang (maksimal 4096 karakter).'
    };
  }
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    return {
      valid: false,
      clean,
      reason: 'MALFORMED_URL',
      message: 'Format URL tidak valid. Salin tautan lengkap dari email Alight Motion.'
    };
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return {
      valid: false,
      clean,
      reason: 'INVALID_PROTOCOL',
      message: 'Link harus diawali https:// dan menggunakan alamat aman.'
    };
  }
  const host = parsed.hostname.toLowerCase();
  const allowedDomain = ALLOWED_MAGIC_LINK_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`)
  );
  if (!allowedDomain) {
    return {
      valid: false,
      clean,
      reason: 'INVALID_DOMAIN',
      message: 'Domain link harus berasal dari autentikasi Alight Motion (firebaseapp.com / alightcreative.com).'
    };
  }
  const oobCode = (parsed.searchParams.get('oobCode') || '').trim();
  const wrappedLink = (parsed.searchParams.get('link') || '').trim();
  const hasAuthToken =
    Boolean(oobCode || wrappedLink) ||
    /(?:^|[?&])(oobCode|link)=[^&]+/i.test(clean);
  if (!hasAuthToken) {
    return {
      valid: false,
      clean,
      reason: 'MISSING_TOKEN',
      message: 'Link belum lengkap: pastikan URL mengandung token autentikasi (oobCode= atau link=), bukan link beranda kosong.'
    };
  }
  return { valid: true, clean, reason: null, message: '' };
}

export function isValidAlightMotionMagicLink(value) {
  return validateMagicLinkDetails(value).valid;
}

export function loadStoredAmActivation(currentServerNowMs = Date.now(), activeResetAtIso = null) {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(AM_ACTIVATION_RECORD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    const unlockAtMs = parsed.unlockAtIso ? Date.parse(parsed.unlockAtIso) : NaN;
    if (!Number.isFinite(unlockAtMs) || currentServerNowMs >= unlockAtMs) {
      window.localStorage.removeItem(AM_ACTIVATION_RECORD_KEY);
      return null;
    }

    if (activeResetAtIso && parsed.unlockAtIso && activeResetAtIso !== parsed.unlockAtIso) {
      const serverResetMs = Date.parse(activeResetAtIso);
      if (Number.isFinite(serverResetMs) && serverResetMs > unlockAtMs + 60 * 1000) {
        window.localStorage.removeItem(AM_ACTIVATION_RECORD_KEY);
        return null;
      }
    }

    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredAmActivation({ unlockAtIso, userData }) {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const fallbackUnlock = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const payload = {
    unlockAtIso: unlockAtIso || fallbackUnlock,
    activatedAtIso: new Date().toISOString(),
    userData: userData || null
  };
  try {
    window.localStorage.setItem(AM_ACTIVATION_RECORD_KEY, JSON.stringify(payload));
  } catch {}
  return payload;
}

export function clearStoredAmActivation() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(AM_ACTIVATION_RECORD_KEY);
  } catch {}
}

function padTwoDigits(n) {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function formatResetCountdown(msLeft, { compact = false } = {}) {
  const safeMs = Math.max(0, Number(msLeft) || 0);
  if (safeMs <= 0) {
    return compact ? '00:00:00' : '00 detik';
  }
  const totalSec = Math.ceil(safeMs / 1000);
  if (!compact && totalSec < 60) {
    return `${totalSec} detik lagi`;
  }
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  if (compact) {
    return `${padTwoDigits(hours)}:${padTwoDigits(minutes)}:${padTwoDigits(seconds)}`;
  }
  return `${padTwoDigits(hours)} jam ${padTwoDigits(minutes)} menit ${padTwoDigits(seconds)} detik`;
}

export function formatValidUntilLabel(rawDate) {
  const text = String(rawDate || '').trim();
  if (!text) return '1 Tahun (365 Hari)';
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed)) return text;
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    }).format(new Date(parsed));
  } catch {
    return text;
  }
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Hitung jadwal reset harian email Alight Motion/Firebase (15.00 WIB, aman dicoba lagi 15.05 WIB).
 */
export function getAmEmailResetSchedule(nowMs = Date.now()) {
  const safeNowMs = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const wibDate = new Date(safeNowMs + WIB_OFFSET_MS);
  const wibHour = wibDate.getUTCHours();
  const isBeforeReset = wibHour < 15;

  const targetDayOffset = isBeforeReset ? 0 : 1;
  const targetUtcMs =
    Date.UTC(
      wibDate.getUTCFullYear(),
      wibDate.getUTCMonth(),
      wibDate.getUTCDate() + targetDayOffset,
      15,
      5,
      0,
      0
    ) - WIB_OFFSET_MS;

  const remainingMs = Math.max(0, targetUtcMs - safeNowMs);
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  let remainingLabel = `${totalMinutes} menit lagi`;
  if (hours > 0 && minutes > 0) {
    remainingLabel = `${hours} jam ${minutes} menit lagi`;
  } else if (hours > 0) {
    remainingLabel = `${hours} jam lagi`;
  }

  return {
    isBeforeReset,
    resetHourWib: '15.00 WIB',
    recommendedRetryWib: '15.05 WIB',
    whenLabel: isBeforeReset ? 'hari ini mulai pukul 15.05 WIB' : 'besok mulai pukul 15.05 WIB',
    shortTarget: isBeforeReset ? 'Hari Ini, 15.05 WIB' : 'Besok, 15.05 WIB',
    remainingMs,
    remainingLabel,
    targetRetryIso: new Date(targetUtcMs).toISOString()
  };
}

export function isAmEmailQuotaError(err) {
  if (!err) return false;
  const code = String(err.data?.code || '').trim();
  if (code === 'AM_EMAIL_QUOTA_EXCEEDED') return true;
  if (code) return false;
  const text = `${err.message || ''} ${err.data?.message || ''}`.toLowerCase();
  return /quota[_\s-]*exceeded|batas\s+kuota\s+harian|mencapai\s+batas\s+harian|reset\s+pukul\s+15\.00/.test(text);
}

function buildAmEndpointUrl(query = '') {
  const base = getApiBaseUrl();
  return `${base}/api/am-premium${query}`;
}

async function parseJsonSafe(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export async function fetchAmLimitStatus(deviceId, { fresh = false } = {}) {
  const query = fresh ? '?action=limit&fresh=1' : '?action=limit';
  const response = await fetch(buildAmEndpointUrl(query), {
    method: 'GET',
    headers: {
      'Accept': 'application/json',
      ...(deviceId ? { 'X-Device-Id': deviceId } : {})
    }
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data?.success) {
    const err = new Error(data?.message || 'Gagal memuat status kuota AM Premium.');
    err.status = response.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function requestAmMagicLink({ gmail, deviceId }) {
  const response = await fetch(buildAmEndpointUrl(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      ...(deviceId ? { 'X-Device-Id': deviceId } : {})
    },
    body: JSON.stringify({
      action: 'send',
      gmail: normalizeGmailInput(gmail),
      deviceId
    })
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data?.success) {
    const err = new Error(data?.message || 'Gagal mengirim Magic Link ke Gmail Anda.');
    err.status = response.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function verifyAmMagicLink({ gmail, link, deviceId }) {
  const response = await fetch(buildAmEndpointUrl(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      ...(deviceId ? { 'X-Device-Id': deviceId } : {})
    },
    body: JSON.stringify({
      action: 'verif',
      gmail: normalizeGmailInput(gmail),
      link: sanitizeMagicLinkInput(link),
      deviceId
    })
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || !data?.success || !data?.premiumActive) {
    const err = new Error(data?.message || 'Verifikasi Magic Link gagal mengaktifkan status VIP.');
    err.status = response.status;
    err.data = data;
    throw err;
  }
  return data;
}
