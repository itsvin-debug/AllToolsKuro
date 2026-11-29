const fs = require('fs');
const crypto = require('crypto');
const { isValidSessionId, hashDeviceToken } = require('../utils/common');
const { getSessionDir, getOwnerHashPath, isDirRegistered } = require('../utils/authFiles');
const { sessions } = require('../state/sessionStore');

const MIN_DEVICE_SECRET_LENGTH = 32;

function extractDeviceCredentials(socket, payloadOrDeviceId = null, maybeSecret = null) {
  const isObj = payloadOrDeviceId && typeof payloadOrDeviceId === 'object';
  const payload = isObj ? payloadOrDeviceId : {};

  const deviceId = String(
    (isObj ? payload.deviceId || payload.sessionId : payloadOrDeviceId) ||
      socket?.handshake?.auth?.deviceId ||
      socket?.handshake?.auth?.sessionId ||
      socket?.handshake?.query?.deviceId ||
      ''
  ).trim();

  const deviceSecret = String(
    (isObj ? payload.deviceSecret || payload.deviceToken : maybeSecret) ||
      socket?.handshake?.auth?.deviceSecret ||
      socket?.handshake?.auth?.deviceToken ||
      ''
  ).trim();

  return { deviceId, deviceSecret };
}

/**
 * Verifikasi 2 lapis (deviceId + hash SHA-256 deviceSecret via crypto.timingSafeEqual).
 */
function verifyDeviceAuth(socket, payloadOrDeviceId = null, maybeSecret = null) {
  const { deviceId, deviceSecret } = extractDeviceCredentials(socket, payloadOrDeviceId, maybeSecret);

  if (!isValidSessionId(deviceId)) {
    return { ok: false, error: 'Akses ditolak: Kredensial perangkat tidak valid.' };
  }
  if (!deviceSecret || deviceSecret.length < MIN_DEVICE_SECRET_LENGTH) {
    return { ok: false, error: 'Akses ditolak: Kunci keamanan perangkat tidak valid.' };
  }

  const incomingHash = hashDeviceToken(deviceSecret);
  const existingSession = sessions.get(deviceId);
  const sessionDir = getSessionDir(deviceId);
  let storedHash = existingSession?.tokenHash || '';

  if (!storedHash) {
    try {
      const ownerPath = getOwnerHashPath(sessionDir);
      if (fs.existsSync(ownerPath)) {
        storedHash = fs.readFileSync(ownerPath, 'utf8').trim();
      }
    } catch (_) {}
  }

  if (!storedHash && isDirRegistered(sessionDir)) {
    return { ok: false, error: 'Akses ditolak: Sesi ini terkunci ke pemilik perangkat asli.' };
  }

  if (storedHash) {
    try {
      const incomingBuf = Buffer.from(incomingHash, 'hex');
      const storedBuf = Buffer.from(storedHash, 'hex');
      if (incomingBuf.length !== storedBuf.length || !crypto.timingSafeEqual(incomingBuf, storedBuf)) {
        return { ok: false, error: 'Akses ditolak: Kunci keamanan perangkat tidak cocok.' };
      }
    } catch {
      return { ok: false, error: 'Akses ditolak: Kunci keamanan perangkat tidak cocok.' };
    }
  }

  if (socket?.data) {
    socket.data.verifiedSessionId = deviceId;
    socket.data.verifiedTokenHash = incomingHash;
  }

  return {
    ok: true,
    deviceId,
    sessionId: deviceId,
    tokenHash: incomingHash
  };
}

function getClientIp(socket) {
  const xff = socket?.handshake?.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return String(socket?.handshake?.address || 'unknown');
}

function createSlidingRateLimiter({ windowMs, max }) {
  const hits = new Map();

  const cleanup = (now = Date.now()) => {
    const cutoff = now - windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) hits.delete(key);
      else hits.set(key, fresh);
    }
  };

  const timer = setInterval(() => cleanup(), Math.min(windowMs, 120000));
  if (typeof timer.unref === 'function') timer.unref();

  return {
    consume(key) {
      const now = Date.now();
      const cutoff = now - windowMs;
      const prev = hits.get(key) || [];
      const fresh = prev.filter((ts) => ts > cutoff);
      if (fresh.length >= max) {
        hits.set(key, fresh);
        return { allowed: false, remaining: 0 };
      }
      fresh.push(now);
      hits.set(key, fresh);
      if (hits.size > 500) cleanup(now);
      return { allowed: true, remaining: Math.max(0, max - fresh.length) };
    },
    size: () => hits.size
  };
}

const pairingRateLimiter = createSlidingRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 5
});

const stickerRateLimiter = createSlidingRateLimiter({
  windowMs: 60 * 1000,
  max: 25
});

module.exports = {
  MIN_DEVICE_SECRET_LENGTH,
  extractDeviceCredentials,
  verifyDeviceAuth,
  getClientIp,
  createSlidingRateLimiter,
  pairingRateLimiter,
  stickerRateLimiter
};
