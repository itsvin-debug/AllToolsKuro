import { execFile } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ytDlpPath = path.join(__dirname, '..', '..', 'bin', 'yt-dlp.exe');

// Ekstraksi umum berbasis yt-dlp untuk platform media video & audio
export async function downloadWithYtDlp(url, platformName = 'Media') {
  return new Promise((resolve, reject) => {
    execFile(
      ytDlpPath,
      ['-J', '--no-warnings', '--no-playlist', url],
      { maxBuffer: 15 * 1024 * 1024, timeout: 35000 },
      (error, stdout, stderr) => {
        if (error) {
          console.error(`yt-dlp error (${platformName}):`, stderr || error.message);
          return reject(new Error(`Gagal mengekstrak media ${platformName}. Pastikan link publik dan dapat diakses.`));
        }

        try {
          const info = JSON.parse(stdout);
          const title = info.title || `${platformName} Media`;
          const author = info.uploader || info.creator || info.channel || info.artist || `${platformName} Creator`;
          const thumbnail = info.thumbnail || (info.thumbnails && info.thumbnails[0]?.url) || null;
          const duration = info.duration ? `${info.duration}s` : null;

          const downloadLinks = [];
          const photos = [];
          const videoSlides = [];
          const formats = info.formats || [];

          // 1. Ekstraksi gambar dan video slide jika postingan berupa galeri/multi-entry
          if (info._type === 'playlist' && info.entries && info.entries.length > 0) {
            info.entries.forEach((entry, idx) => {
              if (entry.url) {
                const isImg = entry.ext === 'jpg' || entry.ext === 'png' || entry.ext === 'webp';
                if (isImg) {
                  photos.push({
                    id: idx + 1,
                    label: `Foto #${idx + 1}`,
                    quality: 'HD Image',
                    url: entry.url,
                    type: 'image',
                    extension: entry.ext || 'jpg',
                    filename: `${platformName.toLowerCase()}_slide_${idx + 1}.${entry.ext || 'jpg'}`
                  });
                } else if (entry.ext === 'mp4' || entry.vcodec !== 'none') {
                  videoSlides.push({
                    id: `videoslide_${idx + 1}`,
                    label: `Video Slide #${idx + 1}`,
                    quality: 'HD Video',
                    url: entry.url,
                    type: 'video',
                    extension: entry.ext || 'mp4',
                    filename: `${platformName.toLowerCase()}_videoslide_${idx + 1}.${entry.ext || 'mp4'}`
                  });
                }
              }
            });
          }

          // 2. Ekstraksi format video MP4 yang memiliki trek audio aktif
          const muxedVideos = formats
            .filter(f => f.url && f.vcodec && f.vcodec !== 'none' && f.acodec && f.acodec !== 'none')
            .sort((a, b) => (b.height || 0) - (a.height || 0));
          const audioOnlyFormats = formats
            .filter(f => f.url && f.vcodec === 'none' && f.acodec && f.acodec !== 'none')
            .sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0));
          const videoOnlyFormats = formats
            .filter(f => f.url && f.vcodec && f.vcodec !== 'none' && f.acodec === 'none')
            .sort((a, b) => (b.height || 0) - (a.height || 0));

          const hd1080 = muxedVideos.find(f => (f.height || 0) >= 1080)
            || (videoOnlyFormats[0] && audioOnlyFormats[0] ? { ...videoOnlyFormats[0], muxAudioUrl: audioOnlyFormats[0].url } : null)
            || muxedVideos[0]
            || (info.url ? { url: info.url } : null);
          const hd720 = muxedVideos.find(f => (f.height || 0) >= 720 && (f.height || 0) < 1080) || muxedVideos[0] || hd1080;

          if (hd1080 && hd1080.url) {
            downloadLinks.push({
              id: '1080p',
              label: 'Resolusi HD 1080p',
              quality: '1080p (Full HD)',
              url: hd1080.url,
              muxAudioUrl: hd1080.muxAudioUrl,
              type: 'video',
              extension: 'mp4',
              filename: `${platformName.toLowerCase()}_${info.id || Date.now()}_1080p.mp4`
            });
          }

          if (hd720 && hd720.url && hd720.url !== hd1080?.url) {
            downloadLinks.push({
              id: '720p',
              label: 'Resolusi HD 720p',
              quality: '720p (Standard HD)',
              url: hd720.url,
              muxAudioUrl: hd720.muxAudioUrl,
              type: 'video',
              extension: 'mp4',
              filename: `${platformName.toLowerCase()}_${info.id || Date.now()}_720p.mp4`
            });
          }

          // Direct fallback video
          if (downloadLinks.length === 0 && info.url && !photos.length) {
            downloadLinks.push({
              id: 'default_video',
              label: 'Resolusi HD (Master)',
              quality: 'HD Video',
              url: info.url,
              type: 'video',
              extension: 'mp4',
              filename: `${platformName.toLowerCase()}_${info.id || Date.now()}.mp4`
            });
          }

          // 3. Ekstraksi stream audio murni terlebih dahulu, lalu fallback ke video bermux
          const audioFormat =
            audioOnlyFormats.find(f => f.ext === 'mp3' || f.audio_ext === 'mp3') ||
            audioOnlyFormats[0] ||
            muxedVideos[0] ||
            null;
          let audioUrl = audioFormat ? audioFormat.url : null;
          if (!audioUrl && info.url && (info.ext === 'mp3' || platformName === 'Bandcamp' || platformName === 'SoundCloud')) {
            audioUrl = info.url;
          }

          if (audioUrl) {
            const isAlreadyMp3 = audioFormat?.ext === 'mp3' || /\.mp3(\?|$)/i.test(audioUrl);
            downloadLinks.push({
              id: 'audio',
              label: 'Audio MP3',
              quality: '192kbps Audio',
              url: audioUrl,
              fallbackVideoUrl: muxedVideos[0]?.url || hd1080?.url || null,
              needsAudioExtraction: !isAlreadyMp3,
              type: 'audio',
              extension: 'mp3',
              filename: `${platformName.toLowerCase()}_audio_${info.id || Date.now()}.mp3`
            });
          }

          if (photos.length > 0) {
            downloadLinks.unshift(...photos);
          }
          if (videoSlides.length > 0) {
            downloadLinks.push(...videoSlides);
          }

          const isSlidePost = photos.length > 0 || videoSlides.length > 0;

          if (downloadLinks.length > 0) {
            return resolve({
              success: true,
              platform: platformName,
              mediaType: isSlidePost ? 'slide' : 'video',
              isSlide: isSlidePost,
              title,
              author,
              thumbnail,
              duration,
              photos,
              hasPhotos: photos.length > 0,
              videoSlides,
              hasVideoSlides: videoSlides.length > 0,
              liveWallpapers: [],
              hasLiveWallpapers: false,
              musicInfo: audioUrl ? {
                title: info.track || title,
                author: info.artist || author,
                url: audioUrl
              } : null,
              downloadLinks
            });
          }

          reject(new Error(`Tidak ditemukan stream media yang dapat diunduh untuk ${platformName}.`));
        } catch (err) {
          reject(new Error(`Gagal memproses data media ${platformName}: ${err.message}`));
        }
      }
    );
  });
}
