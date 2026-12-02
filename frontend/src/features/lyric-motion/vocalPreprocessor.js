import { clamp } from './motionPhysics.js';

export const TARGET_WHISPER_RATE = 16000;

function buildEnergyEnvelope(float32Array, sampleRate = TARGET_WHISPER_RATE, binsPerSec = 10) {
  const hop = Math.max(160, Math.floor(sampleRate / binsPerSec));
  const count = Math.max(1, Math.floor(float32Array.length / hop));
  const env = new Array(count);
  for (let b = 0; b < count; b += 1) {
    const start = b * hop;
    const end = Math.min(float32Array.length, start + hop);
    let sq = 0;
    for (let i = start; i < end; i += 1) {
      sq += float32Array[i] * float32Array[i];
    }
    env[b] = Number(Math.sqrt(sq / Math.max(1, end - start)).toFixed(4));
  }
  return env;
}

/**
 * Pure-JS 16000 Hz Mono Float32 Linear Resampler (zero OfflineAudioContext dependency).
 * Safely mixes stereo channels and gently normalizes to 0.92 without destructive EQ filtering
 * so Whisper Mel-spectrograms stay 100% faithful to vocal training distributions.
 */
export function extractRaw16kMonoFloat32(audioBuffer, startOffsetSec = 0, durationSec = null) {
  if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') {
    throw new Error('AudioBuffer tidak valid untuk proses resampling.');
  }

  const srcRate = Math.max(8000, Number(audioBuffer.sampleRate) || 44100);
  const fullDur = Math.max(0.1, Number(audioBuffer.duration) || 0);
  const safeStart = clamp(Number(startOffsetSec) || 0, 0, Math.max(0, fullDur - 0.1));
  const maxRemaining = Math.max(0.25, fullDur - safeStart);
  const clipDur = durationSec
    ? clamp(Number(durationSec) || maxRemaining, 0.5, maxRemaining)
    : maxRemaining;

  const numChannels = Math.max(1, Number(audioBuffer.numberOfChannels) || 1);
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = numChannels > 1 ? audioBuffer.getChannelData(1) : ch0;

  const startSample = clamp(Math.floor(safeStart * srcRate), 0, Math.max(0, ch0.length - 1));
  const endSample = clamp(Math.floor((safeStart + clipDur) * srcRate), startSample + 1, ch0.length);
  const srcLen = Math.max(1, endSample - startSample);
  const actualDuration = srcLen / srcRate;

  const outLength = Math.max(160, Math.round(actualDuration * TARGET_WHISPER_RATE));
  const float32Array = new Float32Array(outLength);
  const step = srcLen / outLength;

  let peak = 0;
  let sqSum = 0;

  for (let i = 0; i < outLength; i += 1) {
    const exactOffset = startSample + i * step;
    const idx0 = clamp(Math.floor(exactOffset), 0, ch0.length - 1);
    const idx1 = clamp(idx0 + 1, 0, ch0.length - 1);
    const frac = exactOffset - idx0;

    const s0 = numChannels > 1 ? 0.5 * (ch0[idx0] + ch1[idx0]) : ch0[idx0];
    const s1 = numChannels > 1 ? 0.5 * (ch0[idx1] + ch1[idx1]) : ch0[idx1];
    const sample = s0 + (s1 - s0) * frac;

    float32Array[i] = Number.isFinite(sample) ? sample : 0;
    const abs = Math.abs(float32Array[i]);
    if (abs > peak) peak = abs;
    sqSum += float32Array[i] * float32Array[i];
  }

  const rawRms = Math.sqrt(sqSum / outLength);

  // Gentle peak normalization to 0.92 when audible (`peak > 0.0005`)
  if (peak > 0.0005) {
    const gain = Math.min(8.0, 0.92 / peak);
    for (let i = 0; i < outLength; i += 1) {
      float32Array[i] = clamp(float32Array[i] * gain, -1, 1);
    }
  }

  const normPeak = peak > 0.0005 ? Number(Math.min(0.92, peak * Math.min(8.0, 0.92 / peak)).toFixed(4)) : 0;
  const energyEnvelope = buildEnergyEnvelope(float32Array, TARGET_WHISPER_RATE, 10);

  return {
    float32Array,
    sampleRate: TARGET_WHISPER_RATE,
    rawPeak: Number(peak.toFixed(5)),
    rawRms: Number(rawRms.toFixed(5)),
    peak: normPeak,
    rms: Number(rawRms.toFixed(5)),
    durationSec: Number(actualDuration.toFixed(3)),
    energyEnvelope
  };
}

/**
 * Pure-JS Pass-2 Vocal Booster: gently attenuates heavy sub-bass kick energy (< ~130 Hz)
 * via 1st-order IIR high-pass filter and re-normalizes to 0.94.
 */
export function buildVocalBoosted16kFloat32(rawFloat32, sampleRate = TARGET_WHISPER_RATE) {
  const len = rawFloat32?.length || 0;
  const out = new Float32Array(len);
  if (len === 0) return out;

  const dt = 1 / Math.max(8000, sampleRate);
  const rc = 1 / (2 * Math.PI * 130);
  const alpha = rc / (rc + dt);

  let prevIn = 0;
  let prevOut = 0;
  let maxAbs = 0;

  for (let i = 0; i < len; i += 1) {
    const x = rawFloat32[i];
    const hp = alpha * (prevOut + x - prevIn);
    prevIn = x;
    prevOut = hp;
    out[i] = hp;
    const abs = Math.abs(hp);
    if (abs > maxAbs) maxAbs = abs;
  }

  if (maxAbs > 0.0005) {
    const gain = Math.min(6.0, 0.94 / maxAbs);
    for (let i = 0; i < len; i += 1) {
      out[i] = clamp(out[i] * gain, -1, 1);
    }
  }

  return out;
}

/**
 * Pure-JS Stereo Center-Vocal Mid-Side Isolation (`16000 Hz`):
 * Extracts Mid `(L+R)*0.5` and attenuates wide Side `(L-R)*0.5` instruments via soft attenuation
 * (`mid - 0.35 * sign(mid) * min(|mid|, |side|)`), followed by a gentle 160Hz HPF and 0.94 peak norm.
 */
export function buildCenterVocal16kFloat32(audioBuffer, startOffsetSec = 0, durationSec = null) {
  if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') {
    throw new Error('AudioBuffer tidak valid untuk Center-Vocal Mid-Side DSP.');
  }

  const srcRate = Math.max(8000, Number(audioBuffer.sampleRate) || 44100);
  const fullDur = Math.max(0.1, Number(audioBuffer.duration) || 0);
  const safeStart = clamp(Number(startOffsetSec) || 0, 0, Math.max(0, fullDur - 0.1));
  const maxRemaining = Math.max(0.25, fullDur - safeStart);
  const clipDur = durationSec
    ? clamp(Number(durationSec) || maxRemaining, 0.5, maxRemaining)
    : maxRemaining;

  const numChannels = Math.max(1, Number(audioBuffer.numberOfChannels) || 1);
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = numChannels > 1 ? audioBuffer.getChannelData(1) : ch0;

  const startSample = clamp(Math.floor(safeStart * srcRate), 0, Math.max(0, ch0.length - 1));
  const endSample = clamp(Math.floor((safeStart + clipDur) * srcRate), startSample + 1, ch0.length);
  const srcLen = Math.max(1, endSample - startSample);
  const actualDuration = srcLen / srcRate;

  const outLength = Math.max(160, Math.round(actualDuration * TARGET_WHISPER_RATE));
  const out = new Float32Array(outLength);
  const step = srcLen / outLength;

  const dt = 1 / TARGET_WHISPER_RATE;
  const rc = 1 / (2 * Math.PI * 160);
  const alphaHp = rc / (rc + dt);
  let prevIn = 0;
  let prevOut = 0;
  let maxAbs = 0;

  for (let i = 0; i < outLength; i += 1) {
    const exactOffset = startSample + i * step;
    const idx0 = clamp(Math.floor(exactOffset), 0, ch0.length - 1);
    const idx1 = clamp(idx0 + 1, 0, ch0.length - 1);
    const frac = exactOffset - idx0;

    const lSample = ch0[idx0] + (ch0[idx1] - ch0[idx0]) * frac;
    const rSample = numChannels > 1
      ? ch1[idx0] + (ch1[idx1] - ch1[idx0]) * frac
      : lSample;

    const mid = 0.5 * (lSample + rSample);
    const side = numChannels > 1 ? 0.5 * (lSample - rSample) : 0;
    const attenuated = numChannels > 1
      ? mid - 0.35 * Math.sign(mid) * Math.min(Math.abs(mid), Math.abs(side))
      : mid;

    const safeVal = Number.isFinite(attenuated) ? attenuated : 0;
    const hp = alphaHp * (prevOut + safeVal - prevIn);
    prevIn = safeVal;
    prevOut = Number.isFinite(hp) ? hp : 0;
    out[i] = prevOut;

    const abs = Math.abs(prevOut);
    if (abs > maxAbs) maxAbs = abs;
  }

  if (maxAbs > 0.0005) {
    const gain = Math.min(8.0, 0.94 / maxAbs);
    for (let i = 0; i < outLength; i += 1) {
      out[i] = clamp(out[i] * gain, -1, 1);
    }
  }

  return out;
}

// Backward-compatible wrapper alias
export async function extractVocalClarityFloat32(audioBuffer, startOffsetSec = 0, durationSec = null) {
  return extractRaw16kMonoFloat32(audioBuffer, startOffsetSec, durationSec);
}
