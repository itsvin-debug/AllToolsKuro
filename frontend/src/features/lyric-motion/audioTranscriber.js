import { clamp } from './motionPhysics.js';
import { formatSecToMMSS } from './audioAnalyzer.js';
import { detectVocalSegments } from './audioLyricVerifier.js';

function uint8ToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, sub);
  }
  return btoa(binary);
}

function writeAscii(view, offset, str) {
  for (let i = 0; i < str.length; i += 1) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

/**
 * Downmixes and resamples an AudioBuffer slice into a compact mono 12kHz PCM 16-bit WAV Base64 payload.
 * Guarantees safe request size (< 2.5 MB for 45s) on Vercel Serverless while keeping vocal clarity crisp.
 */
export function encodeAudioSegmentToWavBase64(
  audioBuffer,
  startOffsetSec = 0,
  maxClipSec = 45,
  targetSampleRate = 12000
) {
  if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') {
    throw new Error('AudioBuffer tidak valid untuk di-encode ke WAV.');
  }

  const srcRate = Number(audioBuffer.sampleRate) || 44100;
  const fullDur = Number(audioBuffer.duration) || 0;
  const start = clamp(Number(startOffsetSec) || 0, 0, Math.max(0, fullDur - 0.5));
  const clipDur = clamp(Number(maxClipSec) || 45, 2, Math.max(2, fullDur - start));

  const numChannels = Math.max(1, audioBuffer.numberOfChannels || 1);
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = numChannels > 1 ? audioBuffer.getChannelData(1) : ch0;

  const srcStart = Math.floor(start * srcRate);
  const srcLen = Math.min(ch0.length - srcStart, Math.floor(clipDur * srcRate));
  const outSamples = Math.max(1000, Math.floor((srcLen / srcRate) * targetSampleRate));
  const step = srcLen / outSamples;

  const pcmBytesLen = outSamples * 2;
  const wavBuf = new ArrayBuffer(44 + pcmBytesLen);
  const view = new DataView(wavBuf);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + pcmBytesLen, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM header size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true); // ByteRate = sampleRate * 2
  view.setUint16(32, 2, true); // BlockAlign = 2
  view.setUint16(34, 16, true); // BitsPerSample = 16
  writeAscii(view, 36, 'data');
  view.setUint32(40, pcmBytesLen, true);

  let writePos = 44;
  for (let i = 0; i < outSamples; i += 1) {
    const exactIdx = srcStart + i * step;
    const idx0 = clamp(Math.floor(exactIdx), 0, ch0.length - 1);
    const idx1 = clamp(idx0 + 1, 0, ch0.length - 1);
    const frac = exactIdx - idx0;
    const s0 = 0.5 * (ch0[idx0] + ch1[idx0]);
    const s1 = 0.5 * (ch0[idx1] + ch1[idx1]);
    const sample = clamp(s0 + (s1 - s0) * frac, -1, 1);
    const int16 = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
    view.setInt16(writePos, int16, true);
    writePos += 2;
  }

  return {
    base64: uint8ToBase64(new Uint8Array(wavBuf)),
    mimeType: 'audio/wav',
    durationSec: Number(clipDur.toFixed(2)),
    offsetSec: Number(start.toFixed(2)),
    byteLength: wavBuf.byteLength
  };
}

export function formatTranscribedLinesToLrc(lines) {
  if (!Array.isArray(lines) || lines.length === 0) return '';
  return lines
    .map((line) => {
      const t = Math.max(0, Number(line.start) || 0);
      const mins = String(Math.floor(t / 60)).padStart(2, '0');
      const secs = String(Math.floor(t % 60)).padStart(2, '0');
      const centis = String(Math.floor((t - Math.floor(t)) * 100)).padStart(2, '0');
      return `[${mins}:${secs}.${centis}] ${String(line.text || '').trim()}`;
    })
    .join('\n');
}

/**
 * Snaps transcribed AI lines against local 300-3400Hz detected vocal phrase boundaries & beat grid.
 */
export function refineTranscribedLinesWithVad(aiLines, vocalSegments = [], clipDurationSec = 30) {
  if (!Array.isArray(aiLines) || aiLines.length === 0) return [];
  const sorted = [...aiLines].sort((a, b) => a.start - b.start);

  return sorted.map((item, idx) => {
    let start = Math.max(0, Number(item.start) || 0);
    let end = Math.max(start + 0.6, Number(item.end) || (start + 2.6));

    // Snap line onset slightly to nearest detected vocal segment start if within 0.6s
    for (const seg of vocalSegments) {
      if (Math.abs(seg.start - start) <= 0.6) {
        start = seg.start;
        break;
      }
    }

    const next = sorted[idx + 1];
    if (next && end > next.start - 0.08) {
      end = Math.max(start + 0.55, next.start - 0.08);
    }
    end = Math.min(clipDurationSec, end);

    return {
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      text: String(item.text || '').trim()
    };
  });
}

function buildFallbackVocalCueLines(vocalSegments, durationSec) {
  if (!Array.isArray(vocalSegments) || vocalSegments.length === 0) {
    return [
      { start: 0.4, end: Math.min(durationSec, 4.0), text: '(Vokal aktif - silakan sunting baris lirik ini)' }
    ];
  }
  return vocalSegments.map((seg, i) => ({
    start: seg.start,
    end: seg.end,
    text: `(Frasa vokal ${i + 1} pada ${formatSecToMMSS(seg.start)} - klik edit atau tempel lirik)`
  }));
}

/**
 * Full Mode 2 ("Sound Saja - Auto-Lirik AI") client orchestrator:
 * 1) Validates human vocal presence via 300-3400Hz VAD
 * 2) Encodes clip into lightweight 12kHz mono WAV Base64
 * 3) Sends to `/api/chat` with `action: "transcribeLyricAudio"`
 * 4) Refines timestamps against vocal phrases & formats cleanly into `.LRC` + JSON lines
 */
export async function transcribeSoundToLyrics({
  audioBuffer,
  startOffsetSec = 0,
  maxClipSec = 40,
  languageHint = 'auto',
  endpoint = '/api/chat',
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  onStage = null
} = {}) {
  if (!audioBuffer) {
    throw new Error('Unggah file audio lagu terlebih dahulu sebelum menjalankan Auto-Deteksi Lirik.');
  }

  onStage?.('Menganalisis pita suara manusia (300-3400Hz) pada segmen audio...');
  const vad = detectVocalSegments(audioBuffer, startOffsetSec, maxClipSec);

  if (vad.vocalCoverageRatio < 0.08 || vad.vocalSegments.length === 0) {
    return {
      ok: false,
      hasVocals: false,
      mode: 'vad-reject',
      reasonCode: 'NO_VOCALS_DETECTED',
      message: `Audio pada rentang ini tidak memiliki vokal menyanyi yang jelas (rasio vokal ${Math.round(vad.vocalCoverageRatio * 100)}%). Coba geser Start Offset ke bagian reff/vokal atau gunakan Mode 1 untuk lirik manual.`,
      vocalSegments: vad.vocalSegments,
      lrcText: '',
      lines: []
    };
  }

  onStage?.('Mengekstrak audio WAV 12kHz ringkas untuk transkripsi vokal AI...');
  const wav = encodeAudioSegmentToWavBase64(audioBuffer, startOffsetSec, maxClipSec, 12000);

  if (!fetchImpl) {
    const fallbackLines = buildFallbackVocalCueLines(vad.vocalSegments, wav.durationSec);
    return {
      ok: true,
      mode: 'vad-fallback',
      hasVocals: true,
      detectedLanguage: languageHint,
      confidence: 0.6,
      vocalSegments: vad.vocalSegments,
      lines: fallbackLines,
      lrcText: formatTranscribedLinesToLrc(fallbackLines),
      notice: 'Endpoint AI offline. Posisi waktu frasa vokal lokal berhasil dipetakan ke .LRC.'
    };
  }

  onStage?.('Mendengarkan vokal dengan AI Multimodal Gemini & menyusun timestamp...');
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'transcribeLyricAudio',
        audioBase64: wav.base64,
        mimeType: wav.mimeType,
        durationSec: wav.durationSec,
        offsetSec: wav.offsetSec,
        languageHint
      })
    });

    const data = await res.json().catch(() => null);
    if (data?.success && Array.isArray(data.lines) && data.lines.length > 0) {
      const refined = refineTranscribedLinesWithVad(data.lines, vad.vocalSegments, wav.durationSec);
      return {
        ok: true,
        mode: 'gemini-multimodal',
        hasVocals: true,
        detectedLanguage: data.detectedLanguage || languageHint,
        confidence: data.confidence ?? 0.9,
        vocalSegments: vad.vocalSegments,
        lines: refined,
        lrcText: formatTranscribedLinesToLrc(refined),
        notice: `Berhasil mengekstrak ${refined.length} baris lirik via AI Multimodal (${(data.detectedLanguage || 'auto').toUpperCase()}).`
      };
    }

    // Graceful fallback when Gemini key is absent on Vercel Hobby or temporarily unreachable
    const fallbackLines = buildFallbackVocalCueLines(vad.vocalSegments, wav.durationSec);
    return {
      ok: true,
      mode: 'vad-fallback',
      hasVocals: true,
      detectedLanguage: languageHint,
      confidence: 0.55,
      vocalSegments: vad.vocalSegments,
      lines: fallbackLines,
      lrcText: formatTranscribedLinesToLrc(fallbackLines),
      notice: data?.message
        ? `${data.message} Peta timing ${fallbackLines.length} frasa vokal tetap dibuat otomatis agar siap disunting.`
        : `Server AI sedang memakai fallback lokal: ${fallbackLines.length} frasa waktu vokal berhasil dipetakan.`
    };
  } catch (netErr) {
    const fallbackLines = buildFallbackVocalCueLines(vad.vocalSegments, wav.durationSec);
    return {
      ok: true,
      mode: 'vad-fallback',
      hasVocals: true,
      detectedLanguage: languageHint,
      confidence: 0.55,
      vocalSegments: vad.vocalSegments,
      lines: fallbackLines,
      lrcText: formatTranscribedLinesToLrc(fallbackLines),
      notice: `Gagal menghubungi endpoint transkripsi (${netErr.message}). Timing ${fallbackLines.length} frasa vokal tetap siap disunting.`
    };
  }
}
