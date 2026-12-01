import { execFile } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ytDlpPath = path.join(__dirname, '..', '..', 'bin', 'yt-dlp.exe');

export async function downloadYouTube(url) {
  return new Promise((resolve, reject) => {
    execFile(ytDlpPath, ['-J', '--no-warnings', '--no-playlist', url], { maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        console.error('Error saat menjalankan yt-dlp untuk YouTube:', stderr || error.message);
        return reject(new Error('Gagal mengambil data video YouTube. Pastikan link video publik dan valid.'));
      }

      try {
        const info = JSON.parse(stdout);
        const title = info.title || 'YouTube Video';
        const author = info.uploader || info.channel || 'YouTube Creator';
        const thumbnail = info.thumbnail || (info.thumbnails && info.thumbnails[0]?.url) || null;
        const duration = info.duration ? `${info.duration}s` : null;

        const downloadLinks = [];

        const formats = info.formats || [];
        const muxedMp4 = formats
          .filter((f) => f.url && f.vcodec && f.vcodec !== 'none' && f.acodec && f.acodec !== 'none' && (f.ext === 'mp4' || f.container === 'mp4'))
          .sort((a, b) => (b.height || 0) - (a.height || 0));
        const audioOnly = formats
          .filter((f) => f.url && f.vcodec === 'none' && f.acodec && f.acodec !== 'none')
          .sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0));
        const videoOnlyMp4 = formats
          .filter((f) => f.url && f.vcodec && f.vcodec !== 'none' && f.acodec === 'none' && f.ext === 'mp4')
          .sort((a, b) => (b.height || 0) - (a.height || 0));

        const bestAudio = audioOnly[0] || muxedMp4[0] || null;
        const hd1080 = muxedMp4.find((f) => (f.height || 0) >= 1080)
          || (videoOnlyMp4[0] && audioOnly[0] ? { ...videoOnlyMp4[0], muxAudioUrl: audioOnly[0].url } : null)
          || muxedMp4[0];
        const hd720 = muxedMp4.find((f) => (f.height || 0) >= 720 && (f.height || 0) < 1080) || muxedMp4[0] || hd1080;

        if (hd1080 && hd1080.url) {
          downloadLinks.push({
            id: '1080p',
            label: 'Resolusi HD 1080p',
            quality: '1080p (Full HD)',
            url: hd1080.url,
            muxAudioUrl: hd1080.muxAudioUrl,
            type: 'video',
            extension: 'mp4',
            filename: `youtube_${info.id || Date.now()}_1080p.mp4`
          });
        }

        if (hd720 && hd720.url) {
          downloadLinks.push({
            id: '720p',
            label: 'Resolusi HD 720p',
            quality: '720p (Standard HD)',
            url: hd720.url,
            muxAudioUrl: hd720.muxAudioUrl,
            type: 'video',
            extension: 'mp4',
            filename: `youtube_${info.id || Date.now()}_720p.mp4`
          });
        }

        if (bestAudio && bestAudio.url) {
          downloadLinks.push({
            id: 'audio',
            label: 'Audio MP3 (Ekstrak Suara)',
            quality: '192kbps Audio',
            url: bestAudio.url,
            fallbackVideoUrl: muxedMp4[0]?.url || null,
            needsAudioExtraction: bestAudio.ext !== 'mp3',
            type: 'audio',
            extension: 'mp3',
            filename: `youtube_audio_${info.id || Date.now()}.mp3`
          });
        }

        if (downloadLinks.length === 0 && info.url) {
          downloadLinks.push({
            id: '1080p',
            label: 'Resolusi HD (Default)',
            quality: 'HD Video',
            url: info.url,
            type: 'video',
            extension: 'mp4',
            filename: `youtube_${info.id || Date.now()}.mp4`
          });
        }

        if (downloadLinks.length > 0) {
          return resolve({
            success: true,
            platform: 'YouTube',
            title,
            author,
            thumbnail,
            duration,
            musicInfo: bestAudio?.url ? { title, author, url: bestAudio.url } : null,
            downloadLinks
          });
        }

        reject(new Error('Tidak ditemukan format video YouTube yang dapat diunduh langsung.'));

      } catch (parseErr) {
        console.error('Gagal parsing output yt-dlp YouTube:', parseErr.message);
        reject(new Error('Gagal memproses metadata video YouTube.'));
      }
    });
  });
}
