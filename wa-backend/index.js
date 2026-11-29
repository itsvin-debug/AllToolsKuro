if (!globalThis.crypto) {
  try {
    globalThis.crypto = require('crypto').webcrypto;
  } catch (_) {}
}

require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const { PORT, ensureAuthRootDir } = require('./src/config/constants');
const { sessions, globalMediaDownloadQueue, cleanupOrphanedAuthDirs } = require('./src/state/sessionStore');
const { startLifecycleTimers } = require('./src/services/sessionLifecycleService');
const { registerSocketHandlers } = require('./src/handlers/socketHandler');
const mediaProxyRoute = require('./src/routes/mediaProxyRoute');

ensureAuthRootDir();
cleanupOrphanedAuthDirs();

const DEFAULT_ALLOWED_ORIGINS = [
  'https://alltoolskuro.vercel.app',
  'http://localhost:5173',
  'http://localhost:4173'
];
const envAllowedOrigins = String(process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const allowedOriginsSet = new Set(envAllowedOrigins.length > 0 ? envAllowedOrigins : DEFAULT_ALLOWED_ORIGINS);

const corsOriginValidator = (origin, callback) => {
  if (!origin || allowedOriginsSet.has(origin)) {
    return callback(null, true);
  }
  return callback(new Error('Origin tidak diizinkan oleh kebijakan CORS.'));
};

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

app.use(
  cors({
    origin: corsOriginValidator,
    credentials: true,
    exposedHeaders: ['Content-Length', 'Content-Disposition', 'Content-Type', 'X-File-Size']
  })
);
app.use(express.json({ limit: '2mb' }));
app.use(mediaProxyRoute);

// Endpoint status ringan untuk Render Free Tier & monitoring RAM
app.get('/ping', (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate'
  });

  const rssMB = Math.round(process.memoryUsage().rss / 1024 / 1024);
  let totalStatusPointers = 0;
  for (const s of sessions.values()) {
    if (s.statusPointers) totalStatusPointers += s.statusPointers.size;
  }

  res.json({
    status: 'alive',
    rssMB,
    activeSessions: sessions.size,
    totalStatusPointers,
    activeDownloads: globalMediaDownloadQueue.activeCount,
    diskMode: 'zero-media-disk'
  });
});

app.get('/', (req, res) => {
  res.json({
    service: 'AllToolsKuro WhatsApp 4-in-1 Stealth Vault Backend',
    status: 'online',
    version: '2.2.0',
    zeroDiskMedia: true
  });
});

app.use((err, req, res, _next) => {
  const isCorsErr = Boolean(err?.message && err.message.includes('CORS'));
  const status = err?.status || (isCorsErr ? 403 : 400);
  res.status(status).json({
    ok: false,
    error: isCorsErr ? 'Origin tidak diizinkan.' : 'Permintaan tidak valid.'
  });
});

const io = new Server(server, {
  cors: {
    origin: corsOriginValidator,
    methods: ['GET', 'POST'],
    credentials: true
  },
  maxHttpBufferSize: 2 * 1024 * 1024,
  pingTimeout: 60000,
  pingInterval: 25000
});

registerSocketHandlers(io);
startLifecycleTimers(io);

server.listen(PORT, () => {
  console.log(`[AllToolsKuro] WA 4-in-1 Backend v2.3.0 aktif di port ${PORT} (Isolasi Perangkat & Zero-Disk Media Aktif)`);
});
