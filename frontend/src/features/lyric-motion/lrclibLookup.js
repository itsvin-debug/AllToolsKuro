import { parseLyricsInput } from './lyricParser.js';

/**
 * Queries free keyless LRCLIB synced lyrics endpoint, strictly rejecting duration mismatches (> +/- 12s)
 * so short 19s social clips never receive mismatched 3-minute song timestamps.
 */
export async function searchSyncedLyricsLrcLib({
  title = '',
  artist = '',
  audioDurationSec = 0,
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  timeoutMs = 5000
} = {}) {
  const cleanTitle = String(title || '').trim();
  const cleanArtist = String(artist || '').trim();
  if (!cleanTitle || !fetchImpl) {
    return { found: false, reason: 'Judul lagu diperlukan untuk pencarian LRCLIB.' };
  }

  const query = cleanArtist ? `${cleanTitle} ${cleanArtist}` : cleanTitle;
  const url = `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      signal: controller?.signal
    });
    if (!res.ok) {
      return { found: false, reason: `LRCLIB HTTP ${res.status}` };
    }
    const results = await res.json();
    if (!Array.isArray(results) || results.length === 0) {
      return { found: false, reason: 'Lirik tersinkron tidak ditemukan di LRCLIB.' };
    }

    const safeAudioDur = Number(audioDurationSec) || 0;
    const match = results.find((item) => {
      if (!item || typeof item.syncedLyrics !== 'string' || !item.syncedLyrics.trim()) return false;
      const itemDur = Number(item.duration) || 0;
      if (safeAudioDur > 0 && itemDur > 0 && Math.abs(itemDur - safeAudioDur) > 12) {
        return false;
      }
      return true;
    });

    if (!match) {
      return {
        found: false,
        reason: safeAudioDur > 0
          ? `Kecocokan ditolak demi keamanan timing (durasi audio ${Math.round(safeAudioDur)}s tidak cocok selisih <= 12s dari katalog penuh LRCLIB).`
          : 'Tidak ada lirik tersinkron [mm:ss.xx] yang cocok di LRCLIB.'
      };
    }

    const parsed = parseLyricsInput(match.syncedLyrics, { bpm: 115 });
    const lines = (parsed.cues || []).map((c) => ({
      start: c.start,
      end: c.end,
      text: c.text,
      source: 'auto-transcribed'
    }));

    return {
      found: lines.length > 0,
      provider: 'lrclib-synced',
      title: match.trackName || cleanTitle,
      artist: match.artistName || cleanArtist,
      durationSec: Number(match.duration) || safeAudioDur,
      lrcText: match.syncedLyrics.trim(),
      lines
    };
  } catch (err) {
    return { found: false, reason: err?.name === 'AbortError' ? 'LRCLIB timeout' : (err?.message || 'Gagal menghubungi LRCLIB') };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Queries LRCLIB and returns up to `maxResults` real synced `.LRC` candidates for interactive user selection,
 * flagging clip-length mismatches (`isClipDurationMismatch`) without discarding short social clip songs.
 */
export async function searchMultipleLrcLibCandidates({
  title = '',
  artist = '',
  audioDurationSec = 0,
  maxResults = 5,
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  timeoutMs = 5000
} = {}) {
  const cleanTitle = String(title || '').trim();
  const cleanArtist = String(artist || '').trim();
  if (!cleanTitle || !fetchImpl) {
    return { found: false, candidates: [], reason: 'Judul lagu diperlukan untuk pencarian LRCLIB.' };
  }

  const query = cleanArtist ? `${cleanTitle} ${cleanArtist}` : cleanTitle;
  const url = `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      signal: controller?.signal
    });
    if (!res.ok) {
      return { found: false, candidates: [], reason: `LRCLIB HTTP ${res.status}` };
    }
    const results = await res.json();
    if (!Array.isArray(results) || results.length === 0) {
      return { found: false, candidates: [], reason: 'Lirik tersinkron tidak ditemukan di LRCLIB.' };
    }

    const safeAudioDur = Number(audioDurationSec) || 0;
    const limit = Math.max(1, Math.min(10, Number(maxResults) || 5));

    const candidates = results
      .filter((item) => item && typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim())
      .map((item, idx) => {
        const parsed = parseLyricsInput(item.syncedLyrics, { bpm: 115 });
        const lines = (parsed.cues || []).map((c) => ({
          start: c.start,
          end: c.end,
          text: c.text,
          source: 'auto-transcribed'
        }));
        const itemDur = Number(item.duration) || 0;
        const isClipDurationMismatch = safeAudioDur > 0 && itemDur > 0 && Math.abs(itemDur - safeAudioDur) > 12;
        return {
          id: item.id || `${item.trackName || cleanTitle}-${item.artistName || cleanArtist}-${idx}`,
          title: item.trackName || cleanTitle,
          artist: item.artistName || cleanArtist || 'Unknown Artist',
          album: item.albumName || '',
          durationSec: itemDur,
          syncedLyrics: item.syncedLyrics.trim(),
          lines,
          isClipDurationMismatch
        };
      })
      .filter((c) => c.lines.length > 0)
      .sort((a, b) => Number(a.isClipDurationMismatch) - Number(b.isClipDurationMismatch))
      .slice(0, limit);

    return {
      found: candidates.length > 0,
      candidates,
      reason: candidates.length > 0
        ? ''
        : 'Tidak ada lirik tersinkron [mm:ss.xx] untuk kueri tersebut di LRCLIB.'
    };
  } catch (err) {
    return {
      found: false,
      candidates: [],
      reason: err?.name === 'AbortError' ? 'LRCLIB timeout' : (err?.message || 'Gagal menghubungi LRCLIB')
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
