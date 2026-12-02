import { renderSceneFrame } from './sceneRenderers.js';
import { sampleAudioTelemetryAtTime } from './audioAnalyzer.js';

export const ASPECT_RATIO_PRESETS = {
  '9:16': {
    id: '9:16',
    label: '9:16 Portrait (TikTok / Reels)',
    shortLabel: '9:16',
    width: 1080,
    height: 1920
  },
  '1:1': {
    id: '1:1',
    label: '1:1 Square (Feed)',
    shortLabel: '1:1',
    width: 1080,
    height: 1080
  },
  '16:9': {
    id: '16:9',
    label: '16:9 Landscape (YouTube HD)',
    shortLabel: '16:9',
    width: 1920,
    height: 1080
  }
};

export const EXPORT_CONFIG = {
  fps: 60,
  videoBitsPerSecond: 14_000_000,
  audioBitsPerSecond: 256_000
};

export function pickSupportedRecorderMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { mimeType: 'video/webm', extension: 'webm' };
  }

  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1.4D4028,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' }
  ];

  for (const item of candidates) {
    if (MediaRecorder.isTypeSupported(item.mimeType)) {
      return item;
    }
  }
  return { mimeType: 'video/webm', extension: 'webm' };
}

/**
 * Render and record true native 1080p video on an isolated offscreen canvas synchronized
 * against the Web Audio clock so lyrics stay locked to the soundtrack from `startOffsetSec`.
 */
export async function exportKineticVideo1080p({
  aspectRatio = '9:16',
  durationSec = 10,
  cues = [],
  preset = 'auto-mix',
  accentColor = '#FFE500',
  bpm = 120,
  audioBuffer = null,
  audioAnalysis = null,
  startOffsetSec = 0,
  customRenderFn = null,
  signal = null,
  onProgress = null,
  onRuntimeError = null
}) {
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Browser tidak mendukung MediaRecorder 1080p export.');
  }

  const ratioSpec = ASPECT_RATIO_PRESETS[aspectRatio] || ASPECT_RATIO_PRESETS['9:16'];
  const { width, height } = ratioSpec;
  const safeDuration = Math.max(1.5, Number(durationSec) || 10);

  const offscreen = document.createElement('canvas');
  offscreen.width = width;
  offscreen.height = height;
  const ctx = offscreen.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Gagal membuat Offscreen Canvas 2D context.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const { mimeType, extension } = pickSupportedRecorderMimeType();
  const canvasStream = offscreen.captureStream(EXPORT_CONFIG.fps);

  let audioCtx = null;
  let sourceNode = null;
  let audioDest = null;
  let silentGain = null;
  const tracks = [...canvasStream.getVideoTracks()];

  if (audioBuffer) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      sourceNode = audioCtx.createBufferSource();
      sourceNode.buffer = audioBuffer;
      audioDest = audioCtx.createMediaStreamDestination();
      sourceNode.connect(audioDest);

      // Keep audio graph alive during recording without playing out loud twice unless needed
      silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      sourceNode.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      tracks.push(...audioDest.stream.getAudioTracks());
    }
  }

  const combinedStream = new MediaStream(tracks);
  const recorderOptions = {
    mimeType,
    videoBitsPerSecond: EXPORT_CONFIG.videoBitsPerSecond,
    audioBitsPerSecond: EXPORT_CONFIG.audioBitsPerSecond
  };

  let recorder;
  try {
    recorder = new MediaRecorder(combinedStream, recorderOptions);
  } catch {
    recorder = new MediaRecorder(combinedStream);
  }

  const chunks = [];
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  let rafId = null;
  let cancelled = Boolean(signal?.aborted);

  const cleanup = async () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    try {
      sourceNode?.stop();
    } catch {
      // Ignore already-stopped audio buffer source
    }
    combinedStream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore stopped track
      }
    });
    if (audioCtx) {
      try {
        await audioCtx.close();
      } catch {
        // Ignore AudioContext close errors
      }
    }
  };

  return new Promise((resolve, reject) => {
    if (cancelled) {
      cleanup().finally(() => reject(new Error('Ekspor video dibatalkan.')));
      return;
    }

    const abortHandler = () => {
      cancelled = true;
      if (recorder.state === 'recording') {
        try {
          recorder.stop();
        } catch {
          // Ignore recorder stop race
        }
      }
    };
    signal?.addEventListener('abort', abortHandler, { once: true });

    recorder.onerror = async (ev) => {
      signal?.removeEventListener('abort', abortHandler);
      await cleanup();
      reject(new Error(ev?.error?.message || 'MediaRecorder mengalami gangguan saat merekam frame 1080p.'));
    };

    recorder.onstop = async () => {
      signal?.removeEventListener('abort', abortHandler);
      await cleanup();
      if (cancelled) {
        reject(new Error('Ekspor video dibatalkan pengguna.'));
        return;
      }

      const finalType = recorder.mimeType || mimeType || 'video/webm';
      const blob = new Blob(chunks, { type: finalType });
      if (blob.size === 0) {
        reject(new Error('File hasil render kosong (0 bytes). Coba ulangi render.'));
        return;
      }

      const url = URL.createObjectURL(blob);
      const sizeMb = (blob.size / (1024 * 1024)).toFixed(2);
      resolve({
        blob,
        url,
        mimeType: finalType,
        fileExtension: finalType.includes('mp4') ? 'mp4' : extension,
        width,
        height,
        durationSec: safeDuration,
        sizeBytes: blob.size,
        sizeMb,
        fps: EXPORT_CONFIG.fps
      });
    };

    // Draw frame 0 first so the initial video buffer is crisp immediately
    const initialAudio = sampleAudioTelemetryAtTime(audioAnalysis, 0, bpm);
    renderSceneFrame({
      ctx,
      width,
      height,
      time: 0,
      duration: safeDuration,
      cues,
      preset,
      accentColor,
      audio: initialAudio,
      customRenderFn,
      onRuntimeError
    });

    const audioStartOffset = Math.max(0, Number(startOffsetSec) || 0);
    const audioClockAnchor = audioCtx ? audioCtx.currentTime : 0;
    const perfStart = performance.now();

    recorder.start(250);
    if (sourceNode && audioCtx) {
      const playableSpan = Math.max(0.1, (audioBuffer.duration || safeDuration) - audioStartOffset);
      sourceNode.start(audioClockAnchor, audioStartOffset, Math.min(safeDuration + 0.25, playableSpan));
    }

    const stepFrame = () => {
      if (cancelled) return;

      const elapsedSec = audioCtx
        ? Math.max(0, audioCtx.currentTime - audioClockAnchor)
        : (performance.now() - perfStart) / 1000;

      const clampedTime = Math.min(safeDuration, elapsedSec);
      const audio = sampleAudioTelemetryAtTime(audioAnalysis, clampedTime, bpm);

      renderSceneFrame({
        ctx,
        width,
        height,
        time: clampedTime,
        duration: safeDuration,
        cues,
        preset,
        accentColor,
        audio,
        customRenderFn,
        onRuntimeError
      });

      if (typeof onProgress === 'function') {
        const pct = Math.min(99, Math.round((clampedTime / safeDuration) * 100));
        onProgress(pct, clampedTime, safeDuration);
      }

      if (elapsedSec >= safeDuration) {
        if (typeof onProgress === 'function') onProgress(100, safeDuration, safeDuration);
        if (recorder.state === 'recording') {
          recorder.stop();
        }
        return;
      }

      rafId = requestAnimationFrame(stepFrame);
    };

    rafId = requestAnimationFrame(stepFrame);
  });
}
