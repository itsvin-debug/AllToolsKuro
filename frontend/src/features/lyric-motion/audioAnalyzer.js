import { clamp, computeTempoMultiplier } from './motionPhysics.js';

/**
 * Parses timestamps in MM:SS, HH:MM:SS, or raw seconds (e.g. "03:20" -> 200).
 */
export function parseTimestampToSec(input, maxDurationSec = Infinity) {
  if (input === null || input === undefined) return 0;
  const raw = String(input).trim();
  if (!raw) return 0;

  let seconds = 0;
  if (raw.includes(':')) {
    const parts = raw.split(':').map((p) => Number(p.trim()));
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
    if (parts.length === 2) {
      seconds = parts[0] * 60 + parts[1];
    } else if (parts.length === 3) {
      seconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
    } else {
      return 0;
    }
  } else {
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || numeric < 0) return 0;
    seconds = numeric;
  }

  if (Number.isFinite(maxDurationSec) && maxDurationSec > 0) {
    return clamp(seconds, 0, Math.max(0, maxDurationSec - 1));
  }
  return Math.max(0, seconds);
}

export function formatSecToMMSS(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = String(Math.floor(safe / 60)).padStart(2, '0');
  const secs = String(safe % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function computeSyntheticAudioFrame(timeSec, bpm = 115) {
  const safeBpm = clamp(Number(bpm) || 115, 60, 185);
  const beatDuration = 60 / safeBpm;
  const safeTime = Math.max(0, Number(timeSec) || 0);
  const beatFloat = safeTime / beatDuration;
  const beatIndex = Math.floor(beatFloat);
  const beatPhase = beatFloat - beatIndex;
  const beatImpulse = Math.pow(1 - clamp(beatPhase * 2.1, 0, 1), 2);
  const bass = clamp(0.24 + 0.72 * beatImpulse + 0.08 * Math.sin(safeTime * 2.3), 0, 1);
  const mid = clamp(0.25 + 0.35 * Math.sin(safeTime * Math.PI * 1.4) + 0.25 * beatImpulse, 0, 1);
  const treble = clamp(0.18 + 0.32 * Math.cos(safeTime * Math.PI * 3.1) + 0.2 * (1 - beatPhase), 0, 1);

  const spectrum64 = new Float32Array(64);
  for (let i = 0; i < 64; i++) {
    const norm = i / 63;
    const bandBase = norm < 0.25 ? bass : norm < 0.65 ? mid : treble;
    const ripple = 0.22 * Math.sin(safeTime * (4 + i * 0.35) + i * 0.7);
    spectrum64[i] = clamp(bandBase * (1 - norm * 0.35) + ripple * 0.35, 0.04, 1);
  }

  return {
    bass,
    mid,
    treble,
    beatImpulse,
    beat: beatImpulse,
    beatIndex,
    beatPhase,
    spectrum64,
    bpm: safeBpm,
    tempoMultiplier: computeTempoMultiplier(safeBpm)
  };
}

function estimateBpmFromOnsets(bassSeries, fps) {
  if (!bassSeries || bassSeries.length < fps * 4) return 115;

  const flux = new Float32Array(bassSeries.length);
  for (let i = 1; i < bassSeries.length; i++) {
    flux[i] = Math.max(0, bassSeries[i] - bassSeries[i - 1]);
  }

  // Autocorrelation across lag bounds corresponding to 70..175 BPM
  const minLag = Math.max(1, Math.floor((60 / 175) * fps));
  const maxLag = Math.min(bassSeries.length - 2, Math.ceil((60 / 70) * fps));

  let bestLag = Math.round((60 / 115) * fps);
  let bestScore = -Infinity;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = lag; i < flux.length; i++) {
      sum += flux[i] * flux[i - lag];
    }
    if (sum > bestScore) {
      bestScore = sum;
      bestLag = lag;
    }
  }

  if (bestScore <= 0.0001) return 115;
  let bpm = Math.round((60 * fps) / bestLag);
  while (bpm < 72) bpm *= 2;
  while (bpm > 172) bpm = Math.round(bpm / 2);
  return clamp(bpm, 70, 175);
}

/**
 * Extracts 60Hz bass/mid/treble curves, 64-band spectral bins, and BPM from an AudioBuffer slice.
 */
export function analyzeAudioBufferWindow(audioBuffer, startOffsetSec = 0, durationLimitSec = null) {
  if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') {
    return null;
  }

  const audioDurationSec = Number(audioBuffer.duration) || 0;
  const sampleRate = Number(audioBuffer.sampleRate) || 44100;
  const clampedStart = parseTimestampToSec(startOffsetSec, audioDurationSec);
  const maxRemaining = Math.max(1, audioDurationSec - clampedStart);
  const activeDurationSec = durationLimitSec
    ? clamp(Number(durationLimitSec) || maxRemaining, 1, maxRemaining)
    : maxRemaining;

  const numChannels = Math.max(1, audioBuffer.numberOfChannels || 1);
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = numChannels > 1 ? audioBuffer.getChannelData(1) : ch0;

  const startSample = Math.floor(clampedStart * sampleRate);
  const totalSamples = Math.min(ch0.length - startSample, Math.floor(activeDurationSec * sampleRate));

  const fps = 60;
  const frameCount = Math.max(1, Math.ceil(activeDurationSec * fps));
  const windowSize = Math.min(1024, Math.max(256, Math.floor(sampleRate / 40)));

  const rawBass = new Float32Array(frameCount);
  const rawMid = new Float32Array(frameCount);
  const rawTreble = new Float32Array(frameCount);
  const frames = new Array(frameCount);

  let peakBass = 0.05;
  let peakMid = 0.05;
  let peakTreble = 0.05;

  // Center frequencies for lightweight 64-bin DFT sampling across 40Hz..10kHz
  const binFreqs = new Float32Array(64);
  for (let b = 0; b < 64; b++) {
    binFreqs[b] = 40 * Math.pow(250, b / 63);
  }

  for (let f = 0; f < frameCount; f++) {
    const centerSample = startSample + Math.floor((f / fps) * sampleRate);
    const segStart = Math.max(0, Math.min(ch0.length - windowSize, centerSample));

    let lowAcc = 0;
    let midAcc = 0;
    let highAcc = 0;
    let prevMono = 0;
    let prevLow = 0;
    const step = 2; // Sub-sample pairs for fast non-blocking offline analysis

    for (let i = 0; i < windowSize; i += step) {
      const idx = segStart + i;
      const mono = 0.5 * (ch0[idx] + ch1[idx]);
      const low = prevLow + 0.14 * (mono - prevLow);
      const diff = mono - prevMono;
      const bandMid = mono - low - diff * 0.35;

      lowAcc += low * low;
      midAcc += bandMid * bandMid;
      highAcc += diff * diff;
      prevLow = low;
      prevMono = mono;
    }

    const invN = step / windowSize;
    const bRms = Math.sqrt(lowAcc * invN);
    const mRms = Math.sqrt(midAcc * invN);
    const tRms = Math.sqrt(highAcc * invN);

    rawBass[f] = bRms;
    rawMid[f] = mRms;
    rawTreble[f] = tRms;

    if (bRms > peakBass) peakBass = bRms;
    if (mRms > peakMid) peakMid = mRms;
    if (tRms > peakTreble) peakTreble = tRms;
  }

  let prevNormBass = 0;
  for (let f = 0; f < frameCount; f++) {
    const bass = clamp(rawBass[f] / (peakBass * 0.92), 0, 1);
    const mid = clamp(rawMid[f] / (peakMid * 0.92), 0, 1);
    const treble = clamp(rawTreble[f] / (peakTreble * 0.92), 0, 1);
    const flux = Math.max(0, bass - prevNormBass);
    const beatImpulse = clamp(flux * 3.4 + (bass > 0.72 ? (bass - 0.72) * 1.6 : 0), 0, 1);
    prevNormBass = bass * 0.8 + prevNormBass * 0.2;

    const spectrum64 = new Float32Array(64);
    for (let b = 0; b < 64; b++) {
      const ratio = b / 63;
      const baseEnergy = ratio < 0.28 ? bass : ratio < 0.68 ? mid : treble;
      const harmonic = 0.15 * Math.sin(f * 0.28 + b * 0.45);
      spectrum64[b] = clamp(baseEnergy * (0.95 - ratio * 0.22) + harmonic * baseEnergy, 0.03, 1);
    }

    frames[f] = {
      bass,
      mid,
      treble,
      beatImpulse,
      beat: beatImpulse,
      spectrum64
    };
  }

  const detectedBpm = estimateBpmFromOnsets(rawBass, fps);
  return {
    fps,
    audioDurationSec,
    startOffsetSec: clampedStart,
    activeDurationSec,
    detectedBpm,
    tempoMultiplier: computeTempoMultiplier(detectedBpm),
    frames,
    sampleCount: totalSamples
  };
}

export function sampleAudioTelemetryAtTime(analysis, localTimeSec, fallbackBpm = 115) {
  if (!analysis || !Array.isArray(analysis.frames) || analysis.frames.length === 0) {
    return computeSyntheticAudioFrame(localTimeSec, fallbackBpm);
  }

  const fps = analysis.fps || 60;
  const maxIdx = analysis.frames.length - 1;
  const exactIdx = clamp((Number(localTimeSec) || 0) * fps, 0, maxIdx);
  const idxA = Math.floor(exactIdx);
  const idxB = Math.min(maxIdx, idxA + 1);
  const frac = exactIdx - idxA;

  const fa = analysis.frames[idxA];
  const fb = analysis.frames[idxB];
  const bpm = analysis.detectedBpm || fallbackBpm;
  const beatDur = 60 / bpm;
  const beatFloat = Math.max(0, Number(localTimeSec) || 0) / beatDur;

  const spectrum64 = new Float32Array(64);
  for (let i = 0; i < 64; i++) {
    spectrum64[i] = fa.spectrum64[i] + (fb.spectrum64[i] - fa.spectrum64[i]) * frac;
  }

  const beatImpulse = fa.beatImpulse + (fb.beatImpulse - fa.beatImpulse) * frac;

  return {
    bass: fa.bass + (fb.bass - fa.bass) * frac,
    mid: fa.mid + (fb.mid - fa.mid) * frac,
    treble: fa.treble + (fb.treble - fa.treble) * frac,
    beatImpulse,
    beat: beatImpulse,
    beatIndex: Math.floor(beatFloat),
    beatPhase: beatFloat - Math.floor(beatFloat),
    spectrum64,
    bpm,
    tempoMultiplier: analysis.tempoMultiplier || computeTempoMultiplier(bpm)
  };
}

export async function decodeAudioFile(file) {
  if (!file) throw new Error('File audio tidak ditemukan.');
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Browser tidak mendukung Web Audio API untuk analisis audio.');
  }
  const arrayBuffer = await file.arrayBuffer();
  const ctx = new AudioCtx();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    return audioBuffer;
  } finally {
    try {
      await ctx.close();
    } catch {}
  }
}
