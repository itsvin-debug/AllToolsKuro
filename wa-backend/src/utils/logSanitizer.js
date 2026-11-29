/**
 * Utility penyensor PII & ID perangkat agar Render Logs bebas nomor HP utuh, LID, maupun token sesi.
 */

function maskPhone(jidOrPhone) {
  if (jidOrPhone === null || jidOrPhone === undefined) return '-';
  const raw = String(jidOrPhone).trim();
  if (!raw) return '-';

  const base = raw.split('@')[0].split(':')[0];
  const digits = base.replace(/\D/g, '');
  const target = digits.length >= 6 ? digits : base;

  if (target.length > 8) {
    return `${target.slice(0, 5)}****${target.slice(-4)}`;
  }
  if (target.length > 4) {
    return `${target.slice(0, 2)}***${target.slice(-2)}`;
  }
  return '***';
}

function maskDeviceId(id) {
  if (id === null || id === undefined) return '-';
  const raw = String(id).trim();
  if (!raw) return '-';
  if (raw.length > 8) {
    return `${raw.slice(0, 4)}...${raw.slice(-4)}`;
  }
  return '****';
}

function sanitizeErrorMessage(err) {
  const rawMsg = typeof err === 'string' ? err : err?.message || 'Internal error';
  return String(rawMsg)
    .replace(/\b\d{8,16}(?:@\S+)?\b/g, (m) => maskPhone(m))
    .slice(0, 220);
}

module.exports = {
  maskPhone,
  maskDeviceId,
  sanitizeErrorMessage
};
