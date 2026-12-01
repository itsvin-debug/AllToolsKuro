import axios from 'axios';
import * as cheerio from 'cheerio';
import { downloadWithYtDlp } from './ytdlp.service.js';

async function probeRedditAudioTrack(videoUrl) {
  if (!videoUrl || !/v\.redd\.it/i.test(videoUrl)) return null;
  const baseDir = videoUrl.split('?')[0].replace(/\/[^/]+$/, '');
  for (const cand of [`${baseDir}/DASH_AUDIO_128.mp4`, `${baseDir}/DASH_AUDIO_64.mp4`, `${baseDir}/DASH_audio.mp4`]) {
    try {
      const res = await axios.head(cand, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        timeout: 2500,
        validateStatus: (s) => s >= 200 && s < 400
      });
      if (res.status >= 200 && res.status < 400) return cand;
    } catch {}
  }
  return null;
}

// Ekstraksi Reddit via JSON API & OpenGraph dengan probe audio DASH dan fallback yt-dlp
export async function downloadReddit(url) {
  try {
    let title = 'Reddit Post';
    let author = 'Reddit User';
    let videoUrl = null;
    let imageUrl = null;

    try {
      const jsonUrl = `${String(url).split('?')[0].replace(/\/$/, '')}/.json?raw_json=1`;
      const jRes = await axios.get(jsonUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        timeout: 7000
      });
      const postData = Array.isArray(jRes.data) ? jRes.data[0]?.data?.children?.[0]?.data : null;
      if (postData) {
        title = postData.title || title;
        author = postData.author || author;
        const rv = postData.secure_media?.reddit_video || postData.media?.reddit_video;
        if (rv?.fallback_url) videoUrl = String(rv.fallback_url).replace(/&amp;/g, '&');
        if (postData.preview?.images?.[0]?.source?.url) {
          imageUrl = String(postData.preview.images[0].source.url).replace(/&amp;/g, '&');
        }
      }
    } catch {}

    if (!videoUrl && !imageUrl) {
      const res = await axios.get(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        },
        timeout: 10000
      });

      const $ = cheerio.load(res.data);
      title = $('meta[property="og:title"]').attr('content') || $('title').text().trim() || title;
      author = $('meta[name="author"]').attr('content') || author;
      videoUrl = $('meta[property="og:video"]').attr('content')
        || $('meta[property="og:video:secure_url"]').attr('content')
        || $('shreddit-player').attr('src')
        || null;
      imageUrl = $('meta[property="og:image"]').attr('content')
        || $('meta[name="twitter:image"]').attr('content')
        || imageUrl;
    }

    const downloadLinks = [];
    const photos = [];

    if (videoUrl) {
      const redditAudio = await probeRedditAudioTrack(videoUrl);
      downloadLinks.push({
        id: '1080p',
        label: 'Video HD 1080p',
        quality: 'HD Video',
        url: videoUrl,
        muxAudioUrl: redditAudio || undefined,
        type: 'video',
        extension: 'mp4',
        filename: `reddit_video_${Date.now()}.mp4`
      });
      downloadLinks.push({
        id: 'audio',
        label: 'Audio MP3',
        quality: '192kbps Audio',
        url: redditAudio || videoUrl,
        fallbackVideoUrl: videoUrl,
        needsAudioExtraction: true,
        type: 'audio',
        extension: 'mp3',
        filename: `reddit_audio_${Date.now()}.mp3`
      });
    } else if (imageUrl) {
      photos.push({
        id: 1,
        label: 'Foto HD #1',
        quality: 'Original Resolution',
        url: imageUrl,
        type: 'image',
        extension: 'jpg',
        filename: `reddit_photo_${Date.now()}.jpg`
      });
      downloadLinks.push(...photos);
    }

    if (downloadLinks.length > 0) {
      return {
        success: true,
        platform: 'Reddit',
        mediaType: videoUrl ? 'video' : 'slide',
        isSlide: !videoUrl && photos.length > 0,
        title,
        author,
        thumbnail: imageUrl || videoUrl,
        photos,
        hasPhotos: photos.length > 0,
        videoSlides: [],
        hasVideoSlides: false,
        liveWallpapers: [],
        hasLiveWallpapers: false,
        musicInfo: null,
        downloadLinks
      };
    }

    return await downloadWithYtDlp(url, 'Reddit');
  } catch {
    return await downloadWithYtDlp(url, 'Reddit');
  }
}
