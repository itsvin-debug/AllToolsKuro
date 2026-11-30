import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Muat backend/.env lebih dulu sebelum route/middleware diimpor (mencegah hoisting ESM)
dotenv.config({ path: path.resolve(__dirname, '../.env'), override: true });
dotenv.config();

const [
  { default: downloadRoutes },
  { default: toolsRoutes },
  { default: resolverRoutes },
  { default: stalkerRoutes },
  { default: envGuard }
] = await Promise.all([
  import('./routes/download.route.js'),
  import('./routes/tools.route.js'),
  import('./routes/resolver.route.js'),
  import('./routes/stalker.route.js'),
  import('./middlewares/envGuard.js')
]);

const app = express();
const PORT = process.env.PORT || 5001;

// Middleware Keamanan & Anti-Bot Scanner
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');

  const ua = req.headers['user-agent'] || '';
  const url = req.originalUrl || req.url || '';

  // 1. Blokir bot scanner eksploitasi
  const isMaliciousBot = /sqlmap|nikto|wpscan|acunetix|dirbuster|nmap|masscan|zgrab|gobuster/i.test(ua);
  if (isMaliciousBot) {
    return res.status(403).json({ success: false, error: 'Forbidden', message: 'Akses diblokir oleh Kuro Security Shield.' });
  }

  // 2. Blokir akses ke file .env dan path traversal
  const isSensitive = /\/\.env|\/\.git|\/\.aws|\/\.ssh|config\.json|package\.json|\.\.\/|%2e%2e/i.test(url);
  if (isSensitive) {
    return res.status(403).json({ success: false, error: 'Forbidden', message: 'Akses ke berkas sensitif dilarang.' });
  }

  next();
});

// settingan CORS biar frontend React kita bisa leluasa nembak API
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Device-Id', 'x-device-id']
}));

// middleware parsing json dan form-urlencoded dengan batas 150mb untuk upload video/foto/audio kompresi
app.use(express.json({ limit: '150mb' }));
app.use(express.urlencoded({ extended: true, limit: '150mb' }));

// sajikan file static uploads untuk direct image link
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// pasang proteksi lingkungan kloning publik
app.use(envGuard);

// pasang rute API
app.use('/api', downloadRoutes);
app.use('/api', toolsRoutes);
app.use('/api', resolverRoutes);
app.use('/api/stalk', stalkerRoutes);

// Endpoint real-time ping untuk telemetri jaringan
app.get('/api/ping', (req, res) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0'
  });
  res.json({ ok: true, timestamp: Date.now() });
});

// Endpoint verifikasi login admin
app.post('/api/verify-admin', (req, res) => {
  const { password } = req.body || {};
  const correctPassword = (process.env.ADMIN_PASSWORD || process.env.KURO_ADMIN_SECRET || '').trim();
  
  if (!correctPassword) {
    return res.status(403).json({
      success: false,
      message: 'Mode kloning publik aktif: Fitur Admin dinonaktifkan karena variabel ADMIN_PASSWORD tidak dikonfigurasi.'
    });
  }

  if (password && password.trim() === correctPassword) {
    return res.json({
      success: true,
      message: 'Autentikasi admin berhasil! Selamat datang Admin Kuro.',
      role: 'Admin'
    });
  }

  return res.status(401).json({
    success: false,
    message: 'Kata sandi admin salah! Akses ditolak.'
  });
});

// rute dasar buat ngecek server idup atau kagak
app.get('/', (req, res) => {
  res.json({
    status: 'online',
    message: 'Backend Kuro Studio siap meluncur! 🚀',
    endpoints: {
      download: 'POST /api/download',
      proxyStream: 'GET /api/proxy-download'
    }
  });
});

// penanganan error global biar server gak gampang crash
app.use((err, req, res, next) => {
  console.error('Ada unhandled error nih:', err.stack);
  res.status(500).json({
    success: false,
    message: err.message || 'Ups! Terjadi kesalahan internal pada server kami.',
    error: err.toString()
  });
});

// nyalain server express di 0.0.0.0 agar kompatibel dengan 127.0.0.1 dan localhost
app.listen(PORT, '0.0.0.0', () => {
  console.log(`=============================================`);
  console.log(`🚀 Kuro Studio Fullstack Suite Aktif!`);
  console.log(`🌐 Frontend (Web UI)  : http://localhost:5173`);
  console.log(`⚙️  Backend (API Server): http://localhost:${PORT}`);
  console.log(`=============================================`);
});
