import { clamp } from './motionPhysics.js';

const TARGET_WHISPER_RATE = 16000;

function fallbackCpuVocalDsp(audioBuffer, startOffsetSec, clipDur) {
  const srcRate = Number(audioBuffer.sampleRate) || 44100;
  const numChannels = Math.max(1, audioBuffer.numberOfChannels || 1);
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = numChannels > 1 ? audioBuffer.getChannelData(1) : ch0;

  const srcStart = Math.floor(startOffsetSec * srcRate);
  const srcLen = Math.min(ch0.length - srcStart, Math.floor(clipDur * srcRate));
  const outSamples = Math.max(800, Math.floor((srcLen / srcRate) * TARGET_WHISPER_RATE));
  const step = srcLen / outSamples;

  const float32Array = new Float32Array(outSamples);
  const dt = 1 / TARGET_WHISPER_RATE;
  const alphaHp = (1 / (2 * Math.PI * 180)) / ((1 / (2 * Math.PI * 180)) + dt);
  const alphaLp = dt / ((1 / (2 * Math.PI * 6800)) + dt);

  let hpPrevOut = 0;
  let hpPrevIn = 0;
  let lpPrev = 0;
  let maxAbs = 0.0001;
  let sqSum = 0;

  for (let i = 0; i < outSamples; i += 1) {
    const exactIdx = srcStart + i * step;
    const idx0 = clamp(Math.floor(exactIdx), 0, ch0.length - 1);
    const idx1 = clamp(idx0 + 1, 0, ch0.length - 1);
    const frac = exactIdx - idx0;
    const s0 = 0.5 * (ch0[idx0] + ch1[idx0]);
    const s1 = 0.5 * (ch0[idx1] + ch1[idx1]);
    const mono = s0 + (s1 - s0) * frac;

    const hp = alphaHp * (hpPrevOut + mono - hpPrevIn);
    hpPrevIn = mono;
    hpPrevOut = hp;
    const lp = lpPrev + alphaLp * (hp - lpPrev);
    lpPrev = lp;

    float32Array[i] = lp;
    const abs = Math.abs(lp);
    if (abs > maxAbs) maxAbs = abs;
  }

  const gain = maxAbs > 0.01 ? Math.min(5.0, 0.95 / maxAbs) : 1.0;
  for (let i = 0; i < outSamples; i += 1) {
    float32Array[i] = clamp(float32Array[i] * gain, -1, 1);
    sqSum += float32Array[i] * float32Array[i];
  }

  return {
    float32Array,
    sampleRate: TARGET_WHISPER_RATE,
    rmsEnergy: Number(Math.sqrt(sqSum / outSamples).toFixed(4)),
    durationSec: Number(clipDur.toFixed(3))
  };
}

/**
 * Extracts a 16000 Hz Mono Float32Array optimized for singing voice recognition via Web Audio OfflineAudioContext:
 * - Center-channel mix (L + R) * 0.5
 * - 180 Hz High-Pass (removes sub-bass kick mud)
 * - 2400 Hz Presence Peaking +3.5dB (boosts vocal consonant articulation)
 * - 6800 Hz Low-Pass (softens cymbal hiss)
 * - Peak normalized to 0.95 (keeps user playback AudioBuffer untouched!)
 */
export async function extractVocalClarityFloat32(audioBuffer, startOffsetSec = 0, durationSec = null) {
  if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') {
    throw new Error('AudioBuffer tidak valid untuk DSP pra-pemrosesan vokal.');
  }

  const fullDur = Number(audioBuffer.duration) || 0;
  const safeStart = clamp(Number(startOffsetSec) || 0, 0, Math.max(0, fullDur - 0.3));
  const safeDur = durationSec
    ? clamp(Number(durationSec) || (fullDur - safeStart), 1, Math.max(1, fullDur - safeStart))
    : Math.max(1, fullDur - safeStart);

  const OfflineCtx = typeof window !== 'undefined'
    ? (window.OfflineAudioContext || window.webkitOfflineAudioContext)
    : null;

  if (!OfflineCtx || typeof AudioBuffer === 'undefined' || !(audioBuffer instanceof AudioBuffer)) {
    return fallbackCpuVocalDsp(audioBuffer, safeStart, safeDur);
  }

  try {
    const outLength = Math.max(1600, Math.ceil(safeDur * TARGET_WHISPER_RATE));
    const offline = new OfflineCtx(1, outLength, TARGET_WHISPER_RATE);

    const src = offline.createBufferSource();
    src.buffer = audioBuffer;

    // 1. Center-Channel Mono Mix + 180Hz High-Pass Filter
    const hpFilter = offline.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.value = 180;
    hpFilter.Q.value = 0.7;

    // 2. Presence Peaking Filter at 2400Hz (+3.5 dB, Q = 1.0)
    const presenceFilter = offline.createBiquadFilter();
    presenceFilter.type = 'peaking';
    presenceFilter.frequency.value = 2400;
    presenceFilter.Q.value = 1.0;
    presenceFilter.gain.value = 3.5;

    // 3. Low-Pass Filter at 6800Hz
    const lpFilter = offline.createBiquadFilter();
    lpFilter.type = 'lowpass';
    lpFilter.frequency.value = 6800;
    lpFilter.Q.value = 0.7;

    src.connect(hpFilter);
    hpFilter.connect(presenceFilter);
    presenceFilter.connect(lpFilter);
    lpFilter.connect(offline.destination);

    src.start(0, safeStart, safeDur);
    const rendered = await offline.startRendering();
    const monoData = rendered.getChannelData(0);
    const out = new Float32Array(monoData.length);

    let maxAbs = 0.0001;
    for (let i = 0; i < monoData.length; i += 1) {
      const a = Math.abs(monoData[i]);
      if (a > maxAbs) maxAbs = a;
    }

    const gain = maxAbs > 0.01 ? Math.min(5.0, 0.95 / maxAbs) : 1.0;
    let sqSum = 0;
    for (let i = 0; i < monoData.length; i += 1) {
      const norm = clamp(monoData[i] * gain, -1, 1);
      out[i] = norm;
      sqSum += norm * norm;
    }

    return {
      float32Array: out,
      sampleRate: TARGET_WHISPER_RATE,
      rmsEnergy: Number(Math.sqrt(sqSum / out.length).toFixed(4)),
      durationSec: Number(safeDur.toFixed(3))
    };
  } catch {
    return fallbackCpuVocalDsp(audioBuffer, safeStart, safeDur);
  }
}
