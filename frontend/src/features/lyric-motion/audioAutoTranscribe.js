import { clamp } from './motionPhysics.js';
import { formatSecToMMSS } from './audioAnalyzer.js';
import { runLocalWhisperTranscription } from './localWhisperClient.js';
import { searchSyncedLyricsLrcLib } from './lrclibLookup.js';

export const MAX_CHUNK_SEC = 28;
export const TRANSCRIBE_SAMPLE_RATE = 16000;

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
 * Downmixes and resamples an AudioBuffer segment into 16000 Hz 16-bit Mono PCM WAV Base64
 * with gentle ~120 Hz vocal-clarity high-pass filtering and peak normalization (`0.92`).
 */
export function encodeAudioSegmentToMonoWavBase64(
  audioBuffer,
  startOffsetSec = 0,
  chunkDurationSec = MAX_CHUNK_SEC,
  targetSampleRate = TRANSCRIBE_SAMPLE_RATE
) {
  if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') {
    throw new Error('AudioBuffer tidak valid untuk proses transkripsi.');
  }

  const srcRate = Number(audioBuffer.sampleRate) || 44100;
  const fullDur = Number(audioBuffer.duration) || 0;
  const start = clamp(Number(startOffsetSec) || 0, 0, Math.max(0, fullDur - 0.3));
  const clipDur = clamp(Number(chunkDurationSec) || MAX_CHUNK_SEC, 1, Math.max(1, fullDur - start));

  const numChannels = Math.max(1, audioBuffer.numberOfChannels || 1);
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = numChannels > 1 ? audioBuffer.getChannelData(1) : ch0;

  const srcStart = Math.floor(start * srcRate);
  const srcLen = Math.min(ch0.length - srcStart, Math.floor(clipDur * srcRate));
  const outSamples = Math.max(800, Math.floor((srcLen / srcRate) * targetSampleRate));
  const step = srcLen / outSamples;

  const filtered = new Float32Array(outSamples);
  const dt = 1 / targetSampleRate;
  const rc = 1 / (2 * Math.PI * 120);
  const alphaHp = rc / (rc + dt);

  let hpPrevOut = 0;
  let hpPrevIn = 0;
  let maxAbs = 0.0001;

  for (let i = 0; i < outSamples; i += 1) {
    const exactIdx = srcStart + i * step;
    const idx0 = clamp(Math.floor(exactIdx), 0, ch0.length - 1);
    const idx1 = clamp(idx0 + 1, 0, ch0.length - 1);
    const frac = exactIdx - idx0;
    const s0 = 0.5 * (ch0[idx0] + ch1[idx0]);
    const s1 = 0.5 * (ch0[idx1] + ch1[idx1]);
    const x = s0 + (s1 - s0) * frac;

    const hp = alphaHp * (hpPrevOut + x - hpPrevIn);
    hpPrevIn = x;
    hpPrevOut = hp;
    filtered[i] = hp;
    const abs = Math.abs(hp);
    if (abs > maxAbs) maxAbs = abs;
  }

  const normGain = maxAbs > 0.015 ? Math.min(4.5, 0.92 / maxAbs) : 1.0;

  const pcmBytesLen = outSamples * 2;
  const wavBuf = new ArrayBuffer(44 + pcmBytesLen);
  const view = new DataView(wavBuf);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + pcmBytesLen, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, pcmBytesLen, true);

  let writePos = 44;
  for (let i = 0; i < outSamples; i += 1) {
    const sample = clamp(filtered[i] * normGain, -1, 1);
    const int16 = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
    view.setInt16(writePos, int16, true);
    writePos += 2;
  }

  return {
    base64: uint8ToBase64(new Uint8Array(wavBuf)),
    mimeType: 'audio/wav',
    sampleRate: targetSampleRate,
    durationSec: Number(clipDur.toFixed(3)),
    offsetSec: Number(start.toFixed(3)),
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

async function tryCloudTranscriptionChunks({
  audioBuffer,
  startOffsetSec,
  effectiveDuration,
  languageHint,
  endpoint,
  fetchImpl,
  signal,
  onProgress
}) {
  const chunks = [];
  let cursor = 0;
  while (cursor < effectiveDuration - 0.4) {
    const chunkLen = Math.min(MAX_CHUNK_SEC, effectiveDuration - cursor);
    chunks.push({
      relOffset: cursor,
      absOffset: Math.max(0, Number(startOffsetSec) || 0) + cursor,
      duration: chunkLen
    });
    cursor += chunkLen;
  }

  const allLines = [];
  let providerUsed = '';
  let detectedLanguage = languageHint;
  let suggestedTitle = '';

  for (let i = 0; i < chunks.length; i += 1) {
    if (signal?.aborted) throw new DOMException('Transkripsi dibatalkan.', 'AbortError');
    const ch = chunks[i];
    onProgress?.(Math.round((i / Math.max(1, chunks.length)) * 75) + 10, `Mencoba Cloud Boost (Chunk ${i + 1}/${chunks.length})...`);

    const wav = encodeAudioSegmentToMonoWavBase64(audioBuffer, ch.absOffset, ch.duration, TRANSCRIBE_SAMPLE_RATE);
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: signal || undefined,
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
    if (!res.ok || !data || data.ok === false || data.success === false) {
      return {
        ok: false,
        shouldFallbackToLocal: true,
        code: data?.code || `HTTP_${res.status}`,
        message: data?.message || ''
      };
    }

    if (data.provider) providerUsed = data.provider;
    if (data.detectedLanguage && data.detectedLanguage !== 'auto') detectedLanguage = data.detectedLanguage;
    if (!suggestedTitle && data.suggestedTitle) suggestedTitle = data.suggestedTitle;

    if (Array.isArray(data.lines)) {
      for (const line of data.lines) {
        if (!line || !String(line.text || '').trim()) continue;
        const absStart = ch.relOffset + Math.max(0, Number(line.start) || 0);
        const absEnd = ch.relOffset + Math.max(absStart - ch.relOffset + 0.5, Number(line.end) || (Number(line.start) + 2.5));
        allLines.push({
          start: Number(absStart.toFixed(3)),
          end: Number(Math.min(effectiveDuration, absEnd).toFixed(3)),
          text: String(line.text).trim(),
          confidence: Number(line.confidence ?? 0.9),
          source: 'auto-transcribed'
        });
      }
    }
  }

  return {
    ok: allLines.length > 0,
    shouldFallbackToLocal: allLines.length === 0,
    provider: providerUsed,
    detectedLanguage,
    suggestedTitle,
    lines: allLines
  };
}

/**
 * 3-Tier Unlimited Hybrid Lyric Detection Router:
 * - Tier 1: Optional keyless LRCLIB lookup when track title + exact full-song duration match (<= 12s)
 * - Tier 2: Unlimited Client-Side Browser Whisper AI (`onnx-community/whisper-tiny` or `whisper-base`)
 * - Tier 3: Optional Multi-Key Cloud Boost (`/api/chat`) that seamlessly falls back to Local Whisper if unavailable/429.
 */
export async function autoDetectLyricsFromAudio({
  audioBuffer,
  startOffsetSec = 0,
  targetWindowSec = 45,
  languageHint = 'auto',
  engineMode = 'unlimited-local', // 'unlimited-local' | 'auto-hybrid'
  modelQuality = 'accurate', // 'fast' | 'accurate'
  trackTitle = '',
  trackArtist = '',
  endpoint = '/api/chat',
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  localWhisperFn = runLocalWhisperTranscription,
  lrclibFn = searchSyncedLyricsLrcLib,
  signal = null,
  onProgress = null
} = {}) {
  if (!audioBuffer) {
    throw new Error('Audio belum tersedia untuk dideteksi.');
  }
  if (signal?.aborted) {
    throw new DOMException('Transkripsi dibatalkan.', 'AbortError');
  }

  const safeOffset = Math.max(0, Number(startOffsetSec) || 0);
  const remainingAudio = Math.max(1.5, audioBuffer.duration - safeOffset);
  const effectiveDuration = Number(Math.min(remainingAudio, Math.max(2, Number(targetWindowSec) || remainingAudio)).toFixed(3));

  // Tier 1: Quick keyless LRCLIB lookup ONLY when metadata/title exists & duration is full-track safe (<= 12s)
  if (trackTitle && safeOffset < 1.5 && typeof lrclibFn === 'function') {
    try {
      onProgress?.(4, 'Memeriksa katalog lirik tersinkron LRCLIB...');
      const lrcHit = await lrclibFn({
        title: trackTitle,
        artist: trackArtist,
        audioDurationSec: audioBuffer.duration,
        fetchImpl
      });
      if (signal?.aborted) throw new DOMException('Transkripsi dibatalkan.', 'AbortError');
      if (lrcHit?.found && Array.isArray(lrcHit.lines) && lrcHit.lines.length > 0) {
        const clipped = lrcHit.lines
          .filter((l) => l.start < effectiveDuration)
          .map((l) => ({
            ...l,
            end: Math.min(effectiveDuration, l.end),
            source: 'auto-transcribed'
          }));
        if (clipped.length > 0) {
          onProgress?.(100, 'Lirik tersinkron ditemukan instan dari LRCLIB!');
          return {
            ok: true,
            status: 'success',
            provider: 'lrclib-synced',
            detectedLanguage: languageHint,
            suggestedTitle: lrcHit.title || trackTitle,
            effectiveDurationSec: effectiveDuration,
            lineCount: clipped.length,
            lines: clipped,
            lrcText: formatTranscribedLinesToLrc(clipped)
          };
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
    }
  }

  // Tier 2/3 Hybrid: If `auto-hybrid`, try cloud first, then fall back cleanly to Local Whisper on ANY error / AI_KEY_MISSING / 429
  if (engineMode === 'auto-hybrid' && typeof fetchImpl === 'function') {
    try {
      const cloudRes = await tryCloudTranscriptionChunks({
        audioBuffer,
        startOffsetSec: safeOffset,
        effectiveDuration,
        languageHint,
        endpoint,
        fetchImpl,
        signal,
        onProgress
      });

      if (cloudRes.ok && cloudRes.lines.length > 0) {
        const sorted = [...cloudRes.lines].sort((a, b) => a.start - b.start);
        onProgress?.(100, 'Selesai! Lirik & timestamp siap dirender.');
        return {
          ok: true,
          status: 'success',
          provider: cloudRes.provider || 'cloud-ai',
          detectedLanguage: cloudRes.detectedLanguage || languageHint,
          suggestedTitle: cloudRes.suggestedTitle || trackTitle || 'Sound Track',
          effectiveDurationSec: effectiveDuration,
          lineCount: sorted.length,
          lines: sorted,
          lrcText: formatTranscribedLinesToLrc(sorted)
        };
      }
      // Seamless handoff without showing red error box
      onProgress?.(12, 'Cloud key belum aktif / penuh, otomatis beralih ke AI Lokal Unlimited...');
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      onProgress?.(12, 'Menggunakan AI Lokal Unlimited di browser...');
    }
  }

  // Tier 1 / Unlimited Primary Engine: Local Browser Whisper Web Worker (0 API Keys, 99+ Languages)
  const localRes = await localWhisperFn({
    audioBuffer,
    startOffsetSec: safeOffset,
    durationSec: effectiveDuration,
    languageHint,
    modelQuality,
    onProgress,
    signal
  });

  if (!localRes || !localRes.ok || !Array.isArray(localRes.lines) || localRes.lines.length === 0) {
    const isSilent = localRes?.code === 'SILENT_DIGITAL_AUDIO';
    return {
      ok: false,
      status: 'no_vocals',
      code: localRes?.code || 'NO_VOCAL_DETECTED',
      message: isSilent
        ? `Audio pada rentang ${formatSecToMMSS(safeOffset)} (${effectiveDuration.toFixed(1)}s) benar-benar hening (digital silence). Geser Start Offset ke bagian lagu yang berbunyi.`
        : `Whisper belum menangkap kata nyanyian jelas pada rentang ${formatSecToMMSS(safeOffset)} (${effectiveDuration.toFixed(1)}s). Coba geser Start Offset ke bagian vokal utama atau gunakan Cari Lirik Resmi (LRCLIB).`,
      providerErrors: [],
      effectiveDurationSec: effectiveDuration,
      lines: [],
      lrcText: '',
      diagnostics: localRes?.diagnostics || null
    };
  }

  const normalized = localRes.lines
    .map((l) => ({
      start: Number(Math.max(0, l.start).toFixed(3)),
      end: Number(Math.min(effectiveDuration, Math.max(l.start + 0.65, l.end)).toFixed(3)),
      text: String(l.text || '').trim(),
      source: 'auto-transcribed'
    }))
    .filter((l) => l.text);

  onProgress?.(100, 'Selesai! Lirik & timestamp siap dirender.');

  return {
    ok: normalized.length > 0,
    status: normalized.length > 0 ? 'success' : 'no_vocals',
    provider: localRes.provider || (modelQuality === 'accurate' ? 'local-whisper-base' : 'local-whisper-tiny'),
    detectedLanguage: localRes.detectedLanguage || languageHint,
    suggestedTitle: trackTitle || normalized[0]?.text?.split(/\s+/).slice(0, 4).join(' ') || 'Sound Track',
    effectiveDurationSec: effectiveDuration,
    lineCount: normalized.length,
    lines: normalized,
    lrcText: formatTranscribedLinesToLrc(normalized),
    diagnostics: localRes.diagnostics || null
  };
}
