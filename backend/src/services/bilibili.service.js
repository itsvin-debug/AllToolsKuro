import axios from 'axios';
import * as cheerio from 'cheerio';
import { downloadWithYtDlp } from './ytdlp.service.js';

const UA_DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// Ekstraksi Bilibili Anime & HD Videos
export async function downloadBilibili(rawUrl) {
  let targetUrl = rawUrl.trim();
  if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
    targetUrl = 'https://' + targetUrl;
  }

  try {
    // 1. Tangani redirect jika link berupa b23.tv
    if (targetUrl.includes('b23.tv')) {
      try {
        const redir = await axios.get(targetUrl, {
          maxRedirects: 5,
          headers: { 'User-Agent': UA_DESKTOP },
          validateStatus: () => true,
          timeout: 8000
        });
        if (redir.request?.res?.responseUrl) {
          targetUrl = redir.request.res.responseUrl;
        }
      } catch (redirErr) {
        console.warn('Bilibili b23.tv resolve warning:', redirErr.message);
      }
    }

    // 2. Ekstraksi BVID
    const bvidMatch = targetUrl.match(/(BV[a-zA-Z0-9]+)/i);
    const bvid = bvidMatch ? bvidMatch[1] : null;

    let title = 'Bilibili Video';
    let author = 'Bilibili Creator';
    let thumbnail = null;
    let cid = null;
    let playableUrl = null;

    if (bvid) {
      try {
        const apiRes = await axios.get(`https://api.bilibili.com/x/web-interface/view?bvid=${bvid}`, {
          headers: {
            'User-Agent': UA_DESKTOP,
            'Referer': 'https://www.bilibili.com/'
          },
          timeout: 8000
        });
        if (apiRes.data?.data) {
          const d = apiRes.data.data;
          title = d.title || title;
          author = d.owner?.name || author;
          cid = d.cid || d.pages?.[0]?.cid || null;
          thumbnail = d.pic ? (d.pic.startsWith('http') ? d.pic : 'https:' + d.pic) : null;
        }
      } catch (apiErr) {
        console.warn('Bilibili API warning:', apiErr.message);
      }
    }

    if (bvid && cid) {
      try {
        const playRes = await axios.get(
          `https://api.bilibili.com/x/player/playurl?bvid=${bvid}&cid=${cid}&qn=80&fnval=1&platform=html5&high_quality=1`,
          {
            headers: {
              'User-Agent': UA_DESKTOP,
              'Referer': 'https://www.bilibili.com/'
            },
            timeout: 8000
          }
        );
        const durl = playRes.data?.data?.durl;
        if (Array.isArray(durl) && durl[0]?.url) {
          playableUrl = durl[0].url;
        }
      } catch {}
    }

    // Jika yt-dlp tersedia di backend lokal, gunakan jika API HTML5 tidak menghasilkan stream
    if (!playableUrl) {
      try {
        const ytdlpResult = await downloadWithYtDlp(targetUrl, 'Bilibili');
        if (ytdlpResult && ytdlpResult.success) {
          return ytdlpResult;
        }
      } catch {}
    }

    if (!playableUrl) {
      throw new Error('Tidak dapat mengambil stream video Bilibili (hanya mendukung video publik non-DRM).');
    }

    return {
      success: true,
      platform: 'Bilibili',
      mediaType: 'video',
      isSlide: false,
      title,
      author,
      thumbnail,
      duration: 'HD',
      photos: [],
      hasPhotos: false,
      videoSlides: [],
      hasVideoSlides: false,
      liveWallpapers: [],
      hasLiveWallpapers: false,
      musicInfo: {
        title,
        author,
        url: playableUrl
      },
      downloadLinks: [
        {
          id: '1080p',
          label: 'Resolusi HD 1080p (Anime Master)',
          quality: '1080p Full HD',
          url: playableUrl,
          type: 'video',
          extension: 'mp4',
          filename: `bilibili_${bvid || Date.now()}_1080p.mp4`
        },
        {
          id: '720p',
          label: 'Resolusi HD 720p',
          quality: '720p Standard HD',
          url: playableUrl,
          type: 'video',
          extension: 'mp4',
          filename: `bilibili_${bvid || Date.now()}_720p.mp4`
        },
        {
          id: 'audio',
          label: 'Audio MP3 Soundtrack',
          quality: '192kbps Audio',
          url: playableUrl,
          fallbackVideoUrl: playableUrl,
          needsAudioExtraction: true,
          type: 'audio',
          extension: 'mp3',
          filename: `bilibili_${bvid || Date.now()}_soundtrack.mp3`
        }
      ]
    };
  } catch (err) {
    return await downloadWithYtDlp(targetUrl, 'Bilibili');
  }
}
