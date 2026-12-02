import { clamp } from './motionPhysics.js';

function rgbToHex(r, g, b) {
  const toHex = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function lumaOf(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Pure Computer Vision evaluator scoring sampled RGBA frames for Code/Lyric Motion Graphics.
 * Enforces strict rejection of ordinary live-action, vlog, scenic, or noisy non-code videos.
 */
export function scoreReferenceFrames(frames) {
  if (!Array.isArray(frames) || frames.length < 2) {
    return {
      passed: false,
      confidencePct: 0,
      metrics: {
        backgroundUniformity: 0,
        horizontalTextBandScore: 0,
        paletteDisciplineScore: 0,
        motionCoherenceScore: 0
      },
      reason: 'Video Ditolak - Frame video tidak terbaca cukup untuk validasi referensi kode.',
      palette: null,
      dna: null
    };
  }

  let accBgUniformity = 0;
  let accTextBands = 0;
  let accPaletteDiscipline = 0;
  let accMotionCoherence = 0;
  let motionPairCount = 0;

  // Global quantized color bucket accumulation (`16x16x16` = 4096 bins) for palette DNA
  const globalColorCounts = new Int32Array(4096);
  const globalColorR = new Float64Array(4096);
  const globalColorG = new Float64Array(4096);
  const globalColorB = new Float64Array(4096);
  let totalSampledPixels = 0;

  let prevLumaFrame = null;
  const cutDiffScores = [];

  for (let fIdx = 0; fIdx < frames.length; fIdx += 1) {
    const frame = frames[fIdx];
    const width = Number(frame?.width) || 0;
    const height = Number(frame?.height) || 0;
    const data = frame?.data;
    if (!width || !height || !data || data.length < width * height * 4) {
      continue;
    }

    const frameColorCounts = new Int32Array(4096);
    const lumaBuf = new Float32Array(width * height);
    const rowEdgeEnergy = new Float32Array(height);
    let maxBgBucketCount = 0;
    let totalPixels = width * height;

    for (let y = 0; y < height; y += 1) {
      let rowEdges = 0;
      let prevLum = 0;
      for (let x = 0; x < width; x += 1) {
        const p = (y * width + x) * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        const lum = lumaOf(r, g, b);
        lumaBuf[y * width + x] = lum;

        if (x > 0) {
          const edge = Math.abs(lum - prevLum);
          if (edge > 24) rowEdges += 1;
        }
        prevLum = lum;

        // Quantize to 12-bit color bin (`4 bits` per channel) to measure crisp flat canvas vs photo gradients
        const bin = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
        frameColorCounts[bin] += 1;
        if (frameColorCounts[bin] > maxBgBucketCount) {
          maxBgBucketCount = frameColorCounts[bin];
        }

        globalColorCounts[bin] += 1;
        globalColorR[bin] += r;
        globalColorG[bin] += g;
        globalColorB[bin] += b;
        totalSampledPixels += 1;
      }
      rowEdgeEnergy[y] = rowEdges / Math.max(1, width - 1);
    }

    // 1. Background Uniformity (dominant clean canvas background ratio)
    const bgRatio = maxBgBucketCount / Math.max(1, totalPixels);
    accBgUniformity += clamp((bgRatio - 0.12) / 0.72, 0, 1);

    // 2. Horizontal Text Band Score: crisp horizontal lines with clean blank inter-line gutters
    let sharpTextRows = 0;
    let cleanGapRows = 0;
    let noisyPhotoRows = 0;
    for (let y = 0; y < height; y += 1) {
      const e = rowEdgeEnergy[y];
      if (e <= 0.015) cleanGapRows += 1;
      else if (e >= 0.03 && e <= 0.42) sharpTextRows += 1;
      else if (e > 0.48) noisyPhotoRows += 1;
    }
    const textDuty = sharpTextRows / height;
    const gapDuty = cleanGapRows / height;
    const noisePenalty = clamp((noisyPhotoRows / height) * 2.2, 0, 1);
    const bandRaw = textDuty > 0.03 && gapDuty >= 0.35
      ? clamp((gapDuty * 0.65 + clamp(textDuty / 0.35, 0, 1) * 0.45) - noisePenalty, 0, 1)
      : 0;
    accTextBands += bandRaw;

    // 3. Palette Discipline: ratio of frame explained by top 12 quantized bins
    const topBins = [];
    for (let b = 0; b < 4096; b += 1) {
      if (frameColorCounts[b] > 0) topBins.push(frameColorCounts[b]);
    }
    topBins.sort((a, b) => b - a);
    const top10Sum = topBins.slice(0, 10).reduce((s, v) => s + v, 0);
    const top10Share = top10Sum / Math.max(1, totalPixels);
    // Natural photography spreads across dozens/hundreds of bins (< 0.45), whereas code UI concentrates (> 0.72)
    accPaletteDiscipline += clamp((top10Share - 0.36) / 0.54, 0, 1);

    // 4. Motion Coherence: ratio of pixels changing modestly (typing / smooth pan) vs chaotic shaking
    if (prevLumaFrame) {
      let staticCount = 0;
      let mildDelta = 0;
      let totalAbsDiff = 0;
      for (let i = 0; i < totalPixels; i += 2) {
        const d = Math.abs(lumaBuf[i] - prevLumaFrame[i]);
        totalAbsDiff += d;
        if (d < 8) staticCount += 1;
        else if (d < 90) mildDelta += 1;
      }
      const checked = Math.max(1, Math.ceil(totalPixels / 2));
      const staticShare = staticCount / checked;
      const meanAbsDiff = totalAbsDiff / checked;
      cutDiffScores.push(meanAbsDiff);
      // Code motion keeps a large stable canvas region (`staticShare >= 0.55`), unlike shaky camera footage
      accMotionCoherence += clamp((staticShare - 0.32) / 0.62, 0, 1);
      motionPairCount += 1;
    }

    prevLumaFrame = lumaBuf;
  }

  const validFrames = Math.max(1, frames.length);
  const backgroundUniformity = Number((accBgUniformity / validFrames).toFixed(3));
  const horizontalTextBandScore = Number((accTextBands / validFrames).toFixed(3));
  const paletteDisciplineScore = Number((accPaletteDiscipline / validFrames).toFixed(3));
  const motionCoherenceScore = motionPairCount > 0
    ? Number((accMotionCoherence / motionPairCount).toFixed(3))
    : 0.5;

  const weighted =
    backgroundUniformity * 0.33 +
    horizontalTextBandScore * 0.31 +
    paletteDisciplineScore * 0.22 +
    motionCoherenceScore * 0.14;

  const confidencePct = Math.round(clamp(weighted * 100, 0, 100));

  // Strict Gatekeeper thresholds
  const meetsMandatory =
    backgroundUniformity >= 0.45 &&
    horizontalTextBandScore >= 0.30 &&
    confidencePct >= 62;

  if (!meetsMandatory) {
    return {
      passed: false,
      confidencePct,
      metrics: {
        backgroundUniformity,
        horizontalTextBandScore,
        paletteDisciplineScore,
        motionCoherenceScore
      },
      reason: `Video Ditolak - Bukan Referensi Code/Lyric Motion Graphic (Skor kecocokan: ${confidencePct}%). Terdeteksi karakteristik video biasa/non-kode. Unggah video yang menampilkan animasi lirik kode/motion graphic berlatar bersih.`,
      palette: null,
      dna: null
    };
  }

  // Extract true Palette DNA from the global quantized histogram
  const sortedBuckets = [];
  for (let b = 0; b < 4096; b += 1) {
    if (globalColorCounts[b] > 0) {
      sortedBuckets.push({
        bin: b,
        count: globalColorCounts[b],
        r: globalColorR[b] / globalColorCounts[b],
        g: globalColorG[b] / globalColorCounts[b],
        b: globalColorB[b] / globalColorCounts[b]
      });
    }
  }
  sortedBuckets.sort((a, b) => b.count - a.count);

  const bgBucket = sortedBuckets[0] || { r: 5, g: 5, b: 7 };
  const bgLuma = lumaOf(bgBucket.r, bgBucket.g, bgBucket.b);
  const isLightMode = bgLuma > 155;
  const bgColor = rgbToHex(bgBucket.r, bgBucket.g, bgBucket.b);

  // Find distinct contrasting foreground colors away from bgBucket
  const distinctForeground = [];
  for (let i = 1; i < sortedBuckets.length && distinctForeground.length < 4; i += 1) {
    const c = sortedBuckets[i];
    const distBg = Math.hypot(c.r - bgBucket.r, c.g - bgBucket.g, c.b - bgBucket.b);
    if (distBg < 55) continue;
    const dupPrev = distinctForeground.some(
      (prev) => Math.hypot(c.r - prev.r, c.g - prev.g, c.b - prev.b) < 42
    );
    if (!dupPrev) distinctForeground.push(c);
  }

  const primaryTextColor = distinctForeground[0]
    ? rgbToHex(distinctForeground[0].r, distinctForeground[0].g, distinctForeground[0].b)
    : (isLightMode ? '#141413' : '#f5f5f4');

  const accentColor1 = distinctForeground[1]
    ? rgbToHex(distinctForeground[1].r, distinctForeground[1].g, distinctForeground[1].b)
    : '#ff7a18';

  const accentColor2 = distinctForeground[2]
    ? rgbToHex(distinctForeground[2].r, distinctForeground[2].g, distinctForeground[2].b)
    : '#38bdf8';

  const avgCutDiff = cutDiffScores.length > 0
    ? cutDiffScores.reduce((s, v) => s + v, 0) / cutDiffScores.length
    : 8;

  const cutCadence = avgCutDiff > 16 ? 'cepat' : avgCutDiff > 6.5 ? 'sedang' : 'lambat';
  const cameraEnergy = avgCutDiff > 15 ? 'dinamis' : avgCutDiff > 6 ? 'sedang' : 'tenang';
  const typingTempoScale = avgCutDiff > 15 ? 1.28 : avgCutDiff < 5.5 ? 0.8 : 1.0;
  const recommendedTransition = cutCadence === 'cepat' ? 'snap-cut' : 'camera-glide';

  return {
    passed: true,
    confidencePct,
    metrics: {
      backgroundUniformity,
      horizontalTextBandScore,
      paletteDisciplineScore,
      motionCoherenceScore
    },
    reason: `Referensi Valid! Terverifikasi sebagai Video Code Motion Graphic (${confidencePct}%).`,
    palette: {
      bgColor,
      primaryTextColor,
      accentColor1,
      accentColor2,
      isLightMode
    },
    dna: {
      cutCadence,
      cameraEnergy,
      typingTempoScale,
      recommendedTransition
    }
  };
}

/**
 * Loads user reference video into hidden canvas at 320px width, samples 20 even frames,
 * validates against non-code videos, and extracts palette & pacing DNA.
 */
export async function analyzeReferenceVideoFile(videoFile, onProgress = null) {
  if (!videoFile) throw new Error('File video referensi tidak ditemukan.');
  if (typeof document === 'undefined') {
    throw new Error('Analisis video hanya berjalan di browser.');
  }

  const objectUrl = URL.createObjectURL(videoFile);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

  const sampleCanvas = document.createElement('canvas');
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });

  const waitEvent = (target, evName) => new Promise((resolve, reject) => {
    const ok = () => {
      cleanup();
      resolve();
    };
    const err = () => {
      cleanup();
      reject(new Error('Gagal memutar atau men-decode video referensi di browser.'));
    };
    const cleanup = () => {
      target.removeEventListener(evName, ok);
      target.removeEventListener('error', err);
    };
    target.addEventListener(evName, ok, { once: true });
    target.addEventListener('error', err, { once: true });
  });

  try {
    await waitEvent(video, 'loadedmetadata');
    const duration = Math.max(0.5, Number(video.duration) || 5);
    const sampleW = 320;
    const aspect = (video.videoHeight || 1920) / Math.max(1, video.videoWidth || 1080);
    const sampleH = Math.max(120, Math.round(sampleW * aspect));
    sampleCanvas.width = sampleW;
    sampleCanvas.height = sampleH;

    const frameTotal = 20;
    const frames = [];

    for (let i = 0; i < frameTotal; i += 1) {
      const targetTime = clamp(((i + 0.5) / frameTotal) * duration, 0, Math.max(0.05, duration - 0.05));
      video.currentTime = targetTime;
      await waitEvent(video, 'seeked');

      ctx.drawImage(video, 0, 0, sampleW, sampleH);
      const imageData = ctx.getImageData(0, 0, sampleW, sampleH);
      frames.push({
        width: sampleW,
        height: sampleH,
        data: imageData.data
      });

      if (typeof onProgress === 'function') {
        onProgress(Math.round(((i + 1) / frameTotal) * 100));
      }
    }

    return scoreReferenceFrames(frames);
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}
