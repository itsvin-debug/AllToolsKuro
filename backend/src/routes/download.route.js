import express from 'express';
import axios from 'axios';
import { detectPlatform, PLATFORM_NAMES } from '../services/detector.service.js';
import { downloadTikTok } from '../services/tiktok.service.js';
import { downloadInstagram } from '../services/instagram.service.js';
import { downloadTwitter } from '../services/twitter.service.js';
import { downloadYouTube } from '../services/youtube.service.js';
import { downloadWithYtDlp } from '../services/ytdlp.service.js';
import { downloadSpotify } from '../services/spotify.service.js';
import { downloadAppleMusic } from '../services/applemusic.service.js';
import { downloadThreads } from '../services/threads.service.js';
import { downloadReddit } from '../services/reddit.service.js';
import { downloadPixiv } from '../services/pixiv.service.js';
import { downloadRednote } from '../services/rednote.service.js';
import { downloadTerabox } from '../services/terabox.service.js';
import { downloadFacebook } from '../services/facebook.service.js';
import { downloadPinterest } from '../services/pinterest.service.js';
import { downloadBilibili } from '../services/bilibili.service.js';
import { downloadDouyin } from '../services/douyin.service.js';
import { downloadBandcamp } from '../services/bandcamp.service.js';
import { attachNormalizedSchema, normalizeDownloadPayload } from '../../../server/handlers/mediaNormalizer.js';
import proxyDownloadHandler from '../../../server/handlers/proxyDownloadHandler.js';

const router = express.Router();

// Endpoint Utama: POST /api/download
router.post('/download', async (req, res) => {
  try {
    const { url, expectedPlatform } = req.body;

    // validasi apakah url dikirim
    if (!url || typeof url !== 'string' || !url.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Mohon masukkan URL video yang ingin diunduh.'
      });
    }

    // deteksi platform asal link
    const detection = detectPlatform(url);

    if (!detection.valid || detection.platform === 'unknown') {
      return res.status(400).json({
        success: false,
        message: 'URL tidak dikenali. Layanan ini mendukung 16 platform: TikTok, Instagram, YouTube, X (Twitter), Spotify, Bilibili, Douyin, Rednote, Threads, Pinterest, Apple Music, Facebook, Bandcamp, Pixiv, Reddit, dan Terabox.'
      });
    }

    // validasi kecocokan platform jika user berada di menu spesifik
    if (expectedPlatform && expectedPlatform !== detection.platform) {
      const currentMenu = PLATFORM_NAMES[expectedPlatform] || expectedPlatform;
      const detectedMenu = PLATFORM_NAMES[detection.platform] || detection.platform;
      return res.status(400).json({
        success: false,
        message: `Link yang kamu masukkan berasal dari ${detectedMenu}, bukan ${currentMenu}. Silakan masukkan link ${currentMenu} yang valid atau beralih ke tab menu ${detectedMenu}.`
      });
    }

    let mediaData = null;

    // routing ke service masing-masing platform
    switch (detection.platform) {
      case 'tiktok':
        mediaData = await downloadTikTok(detection.cleanedUrl);
        break;

      case 'instagram':
        mediaData = await downloadInstagram(detection.cleanedUrl);
        break;

      case 'twitter':
        mediaData = await downloadTwitter(detection.cleanedUrl);
        break;

      case 'youtube':
        mediaData = await downloadYouTube(detection.cleanedUrl);
        break;

      case 'facebook':
        mediaData = await downloadFacebook(detection.cleanedUrl);
        break;

      case 'reddit':
        mediaData = await downloadReddit(detection.cleanedUrl);
        break;

      case 'pinterest':
        mediaData = await downloadPinterest(detection.cleanedUrl);
        break;

      case 'bilibili':
        mediaData = await downloadBilibili(detection.cleanedUrl);
        break;

      case 'douyin':
        mediaData = await downloadDouyin(detection.cleanedUrl);
        break;

      case 'bandcamp':
        mediaData = await downloadBandcamp(detection.cleanedUrl);
        break;

      case 'threads':
        mediaData = await downloadThreads(detection.cleanedUrl);
        break;

      case 'spotify':
        mediaData = await downloadSpotify(detection.cleanedUrl);
        break;

      case 'appleMusic':
        mediaData = await downloadAppleMusic(detection.cleanedUrl);
        break;

      case 'pixiv':
        mediaData = await downloadPixiv(detection.cleanedUrl);
        break;

      case 'rednote':
        mediaData = await downloadRednote(detection.cleanedUrl);
        break;

      case 'terabox':
        mediaData = await downloadTerabox(detection.cleanedUrl);
        break;

      case 'capcut':
        mediaData = await downloadWithYtDlp(detection.cleanedUrl, 'CapCut');
        break;

      case 'soundcloud':
        mediaData = await downloadWithYtDlp(detection.cleanedUrl, 'SoundCloud');
        break;

      default:
        mediaData = await downloadWithYtDlp(detection.cleanedUrl, 'Media');
        break;
    }

    mediaData = normalizeDownloadPayload(mediaData, detection.platform);
    mediaData = attachNormalizedSchema(mediaData, detection.platform);

    return res.status(200).json({
      success: true,
      message: 'Berhasil mengekstrak media.',
      data: mediaData
    });

  } catch (error) {
    console.error('Error pada endpoint /api/download:', error.message);
    return res.status(500).json({
      success: false,
      message: error.message || 'Terjadi kesalahan pada server saat memproses link video.'
    });
  }
});

function getRefererForUrl(rawUrl) {
  if (!rawUrl) return undefined;
  const url = rawUrl.toLowerCase();
  if (url.includes('tikwm.com')) return 'https://www.tikwm.com/';
  if (url.includes('tiktok') || url.includes('tikcdn') || url.includes('bytegecko') || url.includes('ibytedtos')) return 'https://www.tiktok.com/';
  if (url.includes('instagram') || url.includes('cdninstagram') || url.includes('fbcdn')) return 'https://www.instagram.com/';
  if (url.includes('twimg') || url.includes('twitter') || url.includes('x.com')) return 'https://twitter.com/';
  if (url.includes('googlevideo') || url.includes('youtube') || url.includes('ytimg')) return 'https://www.youtube.com/';
  if (url.includes('bilibili') || url.includes('bilivideo') || url.includes('hdslb')) return 'https://www.bilibili.com/';
  if (url.includes('douyin') || url.includes('iesdouyin') || url.includes('zijieapi')) return 'https://www.douyin.com/';
  if (url.includes('pixiv') || url.includes('phixiv') || url.includes('pximg')) return 'https://www.pixiv.net/';
  if (url.includes('reddit') || url.includes('redd.it')) return 'https://www.reddit.com/';
  if (url.includes('facebook') || url.includes('fb.watch')) return 'https://www.facebook.com/';
  if (url.includes('spotify') || url.includes('scdn.co')) return 'https://open.spotify.com/';
  if (url.includes('apple.com') || url.includes('mzstatic') || url.includes('itunes')) return 'https://music.apple.com/';
  if (url.includes('pinterest') || url.includes('pinimg')) return 'https://www.pinterest.com/';
  if (url.includes('bandcamp') || url.includes('bcbits')) return 'https://bandcamp.com/';
  if (url.includes('xiaohongshu') || url.includes('xhscdn') || url.includes('rednote')) return 'https://www.xiaohongshu.com/';
  if (url.includes('threads.net')) return 'https://www.threads.net/';
  if (url.includes('terabox')) return 'https://www.terabox.com/';
  return undefined;
}

// Endpoint Streaming Video & Audio: GET /api/proxy-stream
// Mengalirkan video & audio secara inline dengan dukungan Range Header (206 Partial Content) untuk pemutaran lancar tanpa buffer
router.get('/proxy-stream', async (req, res) => {
  try {
    const { url, type } = req.query;
    if (!url) return res.status(400).send('URL target tidak boleh kosong.');

    const targetUrl = decodeURIComponent(url);
    const range = req.headers.range;
    const referer = getRefererForUrl(targetUrl);

    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    };
    if (referer) headers['Referer'] = referer;
    if (range) headers['Range'] = range;

    const response = await axios({
      method: 'GET',
      url: targetUrl,
      responseType: 'stream',
      headers,
      timeout: 30000,
      validateStatus: (status) => status >= 200 && status < 400
    });

    const isAudio = type === 'audio' || targetUrl.includes('.mp3') || targetUrl.includes('/music/');
    let contentType = response.headers['content-type'];
    if (!contentType || contentType === 'application/octet-stream') {
      contentType = isAudio ? 'audio/mpeg' : 'video/mp4';
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', 'inline');

    if (response.headers['content-range']) {
      res.setHeader('Content-Range', response.headers['content-range']);
    }
    if (response.headers['content-length']) {
      res.setHeader('Content-Length', response.headers['content-length']);
    }

    res.status(response.status);
    response.data.pipe(res);
  } catch (error) {
    console.error('Error proxy stream media:', error.message);
    if (!res.headersSent) {
      return res.redirect(decodeURIComponent(req.query.url));
    }
  }
});

router.all('/proxy-download', (req, res) => proxyDownloadHandler(req, res));

export default router;
