import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { exec, execFile } from 'child_process';
import axios from 'axios';
import { extractScribdDocument, extractWebDocument } from '../services/scribd.service.js';
import { findJjTemplates } from '../services/jj.service.js';
import { 
  compressVideoService, 
  mergeAudiosService, 
  uploadUniversalFileService,
  trimVideoService,
  compressPdfService
} from '../services/mediaProcessing.service.js';
import { getIpTelemetry } from '../controllers/ipCheck.controller.js';
import { getTiktokProfileStalk } from '../controllers/tiktokStalker.controller.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.join(__dirname, '../../uploads');

// Buat folder uploads jika belum ada
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const router = express.Router();

/**
 * 0. GET /api/ip-check
 * Advanced IP, ISP, ASN, Geolocation, and Security Telemetry
 */
router.get('/ip-check', getIpTelemetry);

/**
 * 0.1 POST & GET /api/tiktok-stalk & /api/tools/tiktok-stalk
 * Pelacak Profil TikTok 100% Anonim tanpa jejak dan tanpa login
 */
router.post('/tiktok-stalk', getTiktokProfileStalk);
router.post('/tools/tiktok-stalk', getTiktokProfileStalk);
router.get('/tiktok-stalk', getTiktokProfileStalk);
router.get('/tools/tiktok-stalk', getTiktokProfileStalk);

/**
 * 0.2 GET /api/tools/image-proxy & /api/image-proxy
 * Proxy gambar anti-hotlink untuk avatar CDN TikTok
 */
const handleImageProxy = async (req, res) => {
  const targetUrl = req.query?.url;
  if (!targetUrl || typeof targetUrl !== 'string') {
    return res.status(400).send('Parameter url gambar wajib diisi.');
  }

  try {
    const streamRes = await axios.get(targetUrl, {
      responseType: 'stream',
      timeout: 10000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Referer': 'https://www.tiktok.com/'
      }
    });

    res.setHeader('Content-Type', streamRes.headers['content-type'] || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    res.setHeader('Access-Control-Allow-Origin', '*');
    streamRes.data.pipe(res);
  } catch (err) {
    res.status(502).send('Gagal memuat gambar dari CDN sumber.');
  }
};

router.get('/image-proxy', handleImageProxy);
router.get('/tools/image-proxy', handleImageProxy);
router.get('/tiktok-avatar', handleImageProxy);
router.get('/tools/tiktok-avatar', handleImageProxy);

/**
 * 1. POST /api/link-to-doc
 * Mengubah URL Scribd / Canva / Web menjadi data dokumen PDF / PPT
 */
router.post('/link-to-doc', async (req, res) => {
  try {
    const { url } = req.body;
    if (!url || typeof url !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Mohon masukkan tautan/link dokumen yang ingin dikonversi.'
      });
    }

    const cleanUrl = url.trim();
    let result = null;

    if (cleanUrl.includes('scribd.com')) {
      result = await extractScribdDocument(cleanUrl);
    } else {
      result = await extractWebDocument(cleanUrl);
    }

    return res.json({
      success: true,
      message: 'Berhasil mengekstrak konten dokumen.',
      data: result
    });
  } catch (err) {
    console.error('Error link-to-doc:', err.message);
    return res.status(500).json({
      success: false,
      message: err.message || 'Gagal memproses dokumen dari link tersebut.'
    });
  }
});

/**
 * 1.5 GET /api/proxy-doc-image
 * Proxy gambar dokumen Scribd/web agar tidak terkena CORS di browser saat render PDF/PPTX
 */
router.get('/proxy-doc-image', async (req, res) => {
  try {
    const { url } = req.query;
    if (!url) return res.status(400).send('URL gambar diperlukan.');
    
    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 12000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    res.setHeader('Content-Type', response.headers['content-type'] || 'image/jpeg');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(Buffer.from(response.data));
  } catch (err) {
    return res.status(500).send('Gagal memuat gambar: ' + err.message);
  }
});

/**
 * 2. GET /api/view-image/:filename
 * Endpoint langsung untuk melihat/mengunduh gambar lokal
 */
router.get('/view-image/:filename', (req, res) => {
  const { filename } = req.params;
  const safeFilename = path.basename(filename);
  const filePath = path.join(uploadsDir, safeFilename);

  if (!fs.existsSync(filePath)) {
    return res.status(404).send('Gambar tidak ditemukan.');
  }

  const ext = path.extname(safeFilename).toLowerCase();
  const mimeTypes = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif'
  };

  res.setHeader('Content-Type', mimeTypes[ext] || 'application/octet-stream');
  res.sendFile(filePath);
});

/**
 * 3. POST /api/upload-file & POST /api/upload-image
 * Menerima file foto, video, atau dokumen PDF -> simpan lokal & sediakan link langsung + CDN
 */
router.post(['/upload-file', '/upload-image'], async (req, res) => {
  try {
    const fileBase64 = req.body.fileBase64 || req.body.imageBase64;
    const originalName = req.body.originalName || 'file';
    const mimeType = req.body.mimeType || '';

    if (!fileBase64) {
      return res.status(400).json({
        success: false,
        message: 'File tidak boleh kosong (Foto, Video, atau PDF).'
      });
    }

    const result = await uploadUniversalFileService({
      fileBase64,
      originalName,
      mimeType
    });

    return res.json({
      success: true,
      message: `${result.category.toUpperCase()} berhasil diubah menjadi tautan aktif!`,
      data: result
    });
  } catch (err) {
    console.error('Error upload-file:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengunggah file menjadi link: ' + err.message
    });
  }
});

/**
 * 3.5 POST /api/compress-video
 * Mengompres video resolusi HD dengan FFmpeg (H.264/AAC CRF tinggi)
 */
router.post('/compress-video', async (req, res) => {
  try {
    const { videoBase64, originalName, crf, qualityPreset, scale } = req.body;

    if (!videoBase64) {
      return res.status(400).json({
        success: false,
        message: 'File video tidak boleh kosong.'
      });
    }

    const result = await compressVideoService({
      videoBase64,
      originalName: originalName || 'video.mp4',
      crf: crf || 28,
      qualityPreset: qualityPreset || 'balanced',
      scale: scale || 'original'
    });

    return res.json({
      success: true,
      message: `Video berhasil dikompres hemat ${result.savingsPercent}!`,
      data: result
    });
  } catch (err) {
    console.error('Error compress-video:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengompres video: ' + err.message
    });
  }
});

/**
 * 3.6 POST /api/compress-pdf
 * Mengompres dokumen PDF dengan preservasi teks, vektor, dan font 100%
 */
router.post('/compress-pdf', async (req, res) => {
  try {
    const { pdfBase64, originalName, preset } = req.body;

    if (!pdfBase64) {
      return res.status(400).json({
        success: false,
        message: 'File dokumen PDF tidak boleh kosong.'
      });
    }

    const result = await compressPdfService({
      pdfBase64,
      originalName: originalName || 'document.pdf',
      preset: preset || 'optimal'
    });

    return res.json({
      success: true,
      message: `PDF berhasil dikompres hemat ${result.savingsPercent}!`,
      data: result
    });
  } catch (err) {
    console.error('Error compress-pdf:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengompres dokumen PDF: ' + err.message
    });
  }
});

/**
 * 3.8 POST /api/merge-audio
 * Menggabungkan multi-track audio dengan pemotongan menit & detik presisi via FFmpeg
 */
router.post('/merge-audio', async (req, res) => {
  try {
    const { tracks } = req.body;

    if (!tracks || !Array.isArray(tracks) || tracks.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Daftar audio untuk digabungkan tidak boleh kosong.'
      });
    }

    const result = await mergeAudiosService({ tracks });

    return res.json({
      success: true,
      message: result.isVideo 
        ? `Berhasil menggabungkan video dan audio menjadi video MP4 master!` 
        : `Berhasil menggabungkan ${result.totalTracksMerged} audio menjadi satu track master!`,
      data: result
    });
  } catch (err) {
    console.error('Error merge-audio:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal menggabungkan audio: ' + err.message
    });
  }
});

/**
 * 3.5 POST /api/trim-video
 * Memotong durasi video secara presisi dengan FFmpeg stream copy (lossless encoding)
 */
router.post('/trim-video', async (req, res) => {
  try {
    const { videoBase64, startTime, endTime, originalName } = req.body;

    if (!videoBase64) {
      return res.status(400).json({
        success: false,
        message: 'File video untuk dipotong tidak boleh kosong.'
      });
    }

    const result = await trimVideoService({
      videoBase64,
      startTime,
      endTime,
      originalName
    });

    return res.json({
      success: true,
      message: `Video berhasil dipotong selama ${result.duration} detik secara lossless!`,
      data: result
    });
  } catch (err) {
    console.error('Error trim-video:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Gagal memotong video: ' + err.message
    });
  }
});

/**
 * 4. POST /api/jj-finder & /api/jj/find
 * Mencari link template JJ (XML Google Drive & 5MB Alight Motion) dari link TikTok atau kata kunci
 */
router.post(['/jj-finder', '/jj/find'], async (req, res) => {
  try {
    const { query } = req.body;
    if (!query || typeof query !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Masukkan link TikTok atau kata kunci pencarian template JJ.'
      });
    }

    const result = await findJjTemplates(query);
    return res.json({
      success: true,
      message: 'Template JJ berhasil ditemukan!',
      data: result
    });
  } catch (err) {
    console.error('Error jj-finder:', err.message);
    return res.status(500).json({
      success: false,
      message: err.message || 'Gagal mencari template JJ.'
    });
  }
});

/**
 * 5. GET /api/system-battery
 * Deteksi telemetri baterai perangkat keras secara real-time lintas browser (Firefox, Safari, Edge, Chrome)
 */
let batteryCache = null;
let lastBatteryFetch = 0;

export function getSystemBatteryInfo() {
  const now = Date.now();
  if (batteryCache && (now - lastBatteryFetch < 2000)) {
    return Promise.resolve(batteryCache);
  }

  return new Promise((resolve) => {
    // 1. Windows: Gunakan SystemInformation.PowerStatus (100% akurat sesuai tray baterai Windows)
    if (process.platform === 'win32') {
      const psScript = "[void][System.Reflection.Assembly]::LoadWithPartialName('System.Windows.Forms'); [System.Windows.Forms.SystemInformation]::PowerStatus | Select-Object BatteryLifePercent, PowerLineStatus, BatteryChargeStatus | ConvertTo-Json";
      execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript], { timeout: 2500 }, (error, stdout) => {
        if (!error && stdout && stdout.trim()) {
          try {
            const data = JSON.parse(stdout.trim());
            const percent = typeof data.BatteryLifePercent === 'number' ? data.BatteryLifePercent : -1;
            if (percent >= 0) {
              const level = Math.max(0, Math.min(100, Math.round(percent * 100)));
              const isCharging = data.PowerLineStatus === 1 || ((data.BatteryChargeStatus || 0) & 8) !== 0;
              const hasBattery = (data.BatteryChargeStatus || 0) !== 128;

              batteryCache = {
                success: true,
                level,
                isCharging,
                hasBattery,
                source: 'hardware'
              };
              lastBatteryFetch = now;
              return resolve(batteryCache);
            }
          } catch {}
        }

        // Fallback Windows CIM Win32_Battery jika PowerStatus tidak mengembalikan data
        const fallbackCmd = 'powershell -NoProfile -Command "Get-CimInstance Win32_Battery | Select-Object -Property EstimatedChargeRemaining, BatteryStatus | ConvertTo-Json"';
        exec(fallbackCmd, { timeout: 2500 }, (err2, stdout2) => {
          if (!err2 && stdout2 && stdout2.trim()) {
            try {
              const parsed = JSON.parse(stdout2.trim());
              const b = Array.isArray(parsed) ? parsed[0] : parsed;
              const level = typeof b.EstimatedChargeRemaining === 'number' ? b.EstimatedChargeRemaining : 100;
              const isCharging = [2, 3, 6, 7, 8, 9].includes(b.BatteryStatus || 2);
              batteryCache = {
                success: true,
                level: Math.max(0, Math.min(100, level)),
                isCharging,
                hasBattery: true,
                source: 'hardware'
              };
              lastBatteryFetch = now;
              return resolve(batteryCache);
            } catch {}
          }

          batteryCache = {
            success: true,
            level: 100,
            isCharging: true,
            hasBattery: false,
            source: 'system'
          };
          lastBatteryFetch = now;
          return resolve(batteryCache);
        });
      });
      return;
    }

    // 2. macOS: pmset -g batt
    if (process.platform === 'darwin') {
      exec('pmset -g batt', { timeout: 2000 }, (error, stdout) => {
        if (!error && stdout) {
          const matchPercent = stdout.match(/(\d+)%/);
          const isCharging = stdout.includes('charging') || stdout.includes('AC Power');
          if (matchPercent) {
            batteryCache = {
              success: true,
              level: parseInt(matchPercent[1], 10),
              isCharging,
              hasBattery: true,
              source: 'hardware'
            };
            lastBatteryFetch = now;
            return resolve(batteryCache);
          }
        }
        resolve({ success: true, level: 100, isCharging: true, hasBattery: false, source: 'system' });
      });
      return;
    }

    // 3. Linux / Lainnya
    batteryCache = {
      success: true,
      level: 100,
      isCharging: true,
      hasBattery: false,
      source: 'system'
    };
    lastBatteryFetch = now;
    resolve(batteryCache);
  });
}

router.get('/system-battery', async (req, res) => {
  try {
    const battery = await getSystemBatteryInfo();
    return res.json(battery);
  } catch {
    return res.json({
      success: true,
      level: 100,
      isCharging: true,
      hasBattery: false
    });
  }
});

// ==========================================
// 8. PERSISTENSI & SINKRONISASI STATUS KUNCI ALAT
// ==========================================
const lockedToolsFile = path.join(uploadsDir, 'locked_tools.json');
let inMemoryLockedTools = [];
let inMemoryUpdatedAt = 0;

function loadLockedTools() {
  try {
    if (fs.existsSync(lockedToolsFile)) {
      const raw = fs.readFileSync(lockedToolsFile, 'utf8');
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        inMemoryLockedTools = data;
        inMemoryUpdatedAt = inMemoryUpdatedAt || Date.now();
      } else if (data && typeof data === 'object') {
        if (Array.isArray(data.lockedTools)) {
          inMemoryLockedTools = data.lockedTools;
          inMemoryUpdatedAt = typeof data.updatedAt === 'number' ? data.updatedAt : (inMemoryUpdatedAt || Date.now());
        }
      }
    }
  } catch {}
  return { lockedTools: inMemoryLockedTools, updatedAt: inMemoryUpdatedAt };
}

function saveLockedTools(list, timestamp = Date.now()) {
  inMemoryLockedTools = Array.isArray(list) ? list : [];
  inMemoryUpdatedAt = timestamp;
  try {
    fs.writeFileSync(lockedToolsFile, JSON.stringify({
      lockedTools: inMemoryLockedTools,
      updatedAt: inMemoryUpdatedAt
    }, null, 2));
  } catch {}
}

loadLockedTools();

router.get('/locked-tools', (req, res) => {
  loadLockedTools();
  return res.json({
    success: true,
    lockedTools: inMemoryLockedTools,
    updatedAt: inMemoryUpdatedAt
  });
});

router.post('/locked-tools', (req, res) => {
  loadLockedTools();
  const { toolId, action, lockedTools, updatedAt, isRehydrate } = req.body || {};
  const newTimestamp = typeof updatedAt === 'number' ? updatedAt : Date.now();

  if (isRehydrate && Array.isArray(lockedTools)) {
    saveLockedTools(lockedTools, newTimestamp);
    return res.json({
      success: true,
      message: 'Status kunci alat berhasil dipulihkan dari sinkronisasi klien.',
      lockedTools: inMemoryLockedTools,
      updatedAt: inMemoryUpdatedAt
    });
  }

  if (Array.isArray(lockedTools)) {
    saveLockedTools(lockedTools, newTimestamp);
  } else if (toolId) {
    if (action === 'unlock') {
      saveLockedTools(inMemoryLockedTools.filter(id => id !== toolId), newTimestamp);
    } else if (action === 'lock') {
      if (!inMemoryLockedTools.includes(toolId)) {
        saveLockedTools([...inMemoryLockedTools, toolId], newTimestamp);
      }
    } else {
      // toggle
      if (inMemoryLockedTools.includes(toolId)) {
        saveLockedTools(inMemoryLockedTools.filter(id => id !== toolId), newTimestamp);
      } else {
        saveLockedTools([...inMemoryLockedTools, toolId], newTimestamp);
      }
    }
  }

  return res.json({
    success: true,
    message: 'Status kunci alat berhasil diperbarui.',
    lockedTools: inMemoryLockedTools,
    updatedAt: inMemoryUpdatedAt
  });
});

router.post('/verify-admin', (req, res) => {
  const { password } = req.body || {};
  const expectedPassword = (process.env.ADMIN_PASSWORD || process.env.KURO_ADMIN_SECRET || '').trim();
  if (!expectedPassword) {
    return res.status(403).json({
      success: false,
      message: 'Mode kloning publik aktif: Variabel ADMIN_PASSWORD tidak dikonfigurasi di server.'
    });
  }
  if (password && String(password).trim() === expectedPassword) {
    return res.json({ success: true, message: 'Autentikasi admin berhasil.' });
  }
  return res.status(401).json({ success: false, message: 'Kata sandi admin tidak valid.' });
});

// ==========================================
// 9. CAPCUT, ANIME & MANHWA UTILITY ENDPOINTS
// ==========================================
router.all('/capcut/search', async (req, res) => {
  try {
    const handler = (await import('../../../api/capcut/search.js')).default;
    return handler(req, res);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.all('/anime/search', async (req, res) => {
  try {
    const handler = (await import('../../../api/anime/search.js')).default;
    return handler(req, res);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.all('/manhwa/search', async (req, res) => {
  try {
    const handler = (await import('../../../api/manhwa/search.js')).default;
    return handler(req, res);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 10. AM PREMIUM ACTIVATOR PROXY ENDPOINT
// ==========================================
router.all('/am-premium', async (req, res) => {
  try {
    const handler = (await import('../../../api/am-premium.js')).default;
    return handler(req, res);
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Gagal memuat handler AM Premium.' });
  }
});

// ==========================================
// 11. KUROBOT & AUTO-LYRIC TRANSCRIPTION PROXY
// ==========================================
router.all('/chat', async (req, res) => {
  try {
    const handler = (await import('../../../api/chat.js')).default;
    return handler(req, res);
  } catch (err) {
    return res.status(500).json({ ok: false, success: false, message: err.message || 'Gagal memuat handler chat/transcribe.' });
  }
});

export default router;
