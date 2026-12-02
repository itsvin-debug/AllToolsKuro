import { clamp } from './motionPhysics.js';
import { formatSecToMMSS } from './audioAnalyzer.js';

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
 * Does not mutate the user's original playback AudioBuffer.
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

  // Step 1: Resample to target rate + apply 1st-order ~120Hz High-Pass Filter for crisp vocal edges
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

  // Step 2: Gentle Peak Normalization to 0.92 (avoid boosting pure dead-silence static)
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

/**
 * Automatically slices uploaded audio `[startOffsetSec .. startOffsetSec + totalWindowSec]`
 * into 28s chunks, encodes 16kHz HPF mono WAVs, dispatches to dual Whisper+Gemini backend,
 * and returns exact vocal timestamps + formatted `.LRC` WITHOUT ANY dummy fallback lyrics.
 */
export async function autoDetectLyricsFromAudio({
  audioBuffer,
  startOffsetSec = 0,
  targetWindowSec = 45,
  languageHint = 'auto',
  endpoint = '/api/chat',
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  signal = null,
  onProgress = null
} = {}) {
  if (!audioBuffer) {
    throw new Error('Audio belum tersedia untuk dideteksi.');
  }
  if (!fetchImpl) {
    throw new Error('Koneksi fetch tidak tersedia di lingkungan ini.');
  }

  const remainingAudio = Math.max(1, audioBuffer.duration - Math.max(0, Number(startOffsetSec) || 0));
  const effectiveDuration = Math.min(remainingAudio, Math.max(2, Number(targetWindowSec) || remainingAudio));

  // Build chunk ranges of max 28 seconds each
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
    if (signal?.aborted) {
      throw new DOMException('Transkripsi dibatalkan.', 'AbortError');
    }

    const ch = chunks[i];
    onProgress?.(
      Math.round((i / Math.max(1, chunks.length)) * 80) + 5,
      `Memproses audio 16kHz (Chunk ${i + 1}/${chunks.length})...`
    );

    const wav = encodeAudioSegmentToMonoWavBase64(audioBuffer, ch.absOffset, ch.duration, TRANSCRIBE_SAMPLE_RATE);

    if (signal?.aborted) {
      throw new DOMException('Transkripsi dibatalkan.', 'AbortError');
    }

    onProgress?.(
      Math.round(((i + 0.5) / Math.max(1, chunks.length)) * 85) + 10,
      `Mendeteksi lirik (Chunk ${i + 1}/${chunks.length})...`
    );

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
        status: 'error',
        code: data?.code || `HTTP_${res.status}`,
        message: data?.message || `Server transkripsi mengembalikan status ${res.status}.`,
        providerErrors: Array.isArray(data?.providerErrors) ? data.providerErrors : [],
        effectiveDurationSec: Number(effectiveDuration.toFixed(3)),
        lines: [],
        lrcText: ''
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

  onProgress?.(98, 'Menyinkronkan kecepatan ketik ke vokal...');

  if (allLines.length === 0) {
    return {
      ok: false,
      status: 'no_vocals',
      code: 'NO_VOCAL_DETECTED',
      message: `Tidak terdeteksi vokal nyanyian pada rentang ${formatSecToMMSS(startOffsetSec)} (${effectiveDuration.toFixed(1)}s). Pastikan audio mengandung suara vokal atau geser Start Offset ke bagian lagu.`,
      providerErrors: [],
      effectiveDurationSec: Number(effectiveDuration.toFixed(3)),
      lines: [],
      lrcText: ''
    };
  }

  allLines.sort((a, b) => a.start - b.start);
  for (let i = 1; i < allLines.length; i += 1) {
    if (allLines[i].start < allLines[i - 1].end) {
      allLines[i - 1].end = Number(Math.max(allLines[i - 1].start + 0.35, allLines[i].start - 0.04).toFixed(3));
    }
  }

  onProgress?.(100, 'Selesai! Lirik & timestamp siap dirender.');

  return {
    ok: true,
    status: 'success',
    provider: providerUsed || 'dual-ai',
    detectedLanguage: detectedLanguage || 'auto',
    suggestedTitle: suggestedTitle || allLines[0]?.text?.split(/\s+/).slice(0, 4).join(' ') || 'Sound Track',
    effectiveDurationSec: Number(effectiveDuration.toFixed(3)),
    lineCount: allLines.length,
    lines: allLines,
    lrcText: formatTranscribedLinesToLrc(allLines)
  };
}
