import { extractVocalClarityFloat32 } from './vocalPreprocessor.js';

export const WHISPER_MODEL_IDS = {
  fast: 'onnx-community/whisper-tiny',
  accurate: 'onnx-community/whisper-base'
};

let sharedWorker = null;
let jobCounter = 0;

function getOrCreateWorker() {
  if (sharedWorker) return sharedWorker;
  if (typeof Worker === 'undefined') {
    throw new Error('Browser ini tidak mendukung Web Worker untuk menjalankan AI lokal.');
  }
  sharedWorker = new Worker(new URL('./whisperWorker.js', import.meta.url), { type: 'module' });
  return sharedWorker;
}

/**
 * Runs 100% client-side Whisper AI speech-to-lyrics inside a dedicated Web Worker
 * with DSP vocal isolation and browser-cache persistence (0 server API keys needed).
 */
export async function runLocalWhisperTranscription({
  audioBuffer,
  startOffsetSec = 0,
  durationSec = null,
  languageHint = 'auto',
  modelQuality = 'fast',
  onProgress = null,
  signal = null
} = {}) {
  if (!audioBuffer) {
    throw new Error('AudioBuffer tidak ditemukan untuk Whisper lokal.');
  }
  if (signal?.aborted) {
    throw new DOMException('Transkripsi dibatalkan.', 'AbortError');
  }

  onProgress?.(6, 'Memisahkan frekuensi vokal & menghitung DSP...');
  const dsp = await extractVocalClarityFloat32(audioBuffer, startOffsetSec, durationSec);

  if (signal?.aborted) {
    throw new DOMException('Transkripsi dibatalkan.', 'AbortError');
  }

  if (dsp.rmsEnergy < 0.015) {
    return {
      ok: false,
      status: 'no_vocals',
      code: 'NO_VOCAL_DETECTED',
      provider: 'local-whisper',
      effectiveDurationSec: dsp.durationSec,
      lines: []
    };
  }

  const worker = getOrCreateWorker();
  const jobId = `whisper_${++jobCounter}_${Date.now()}`;
  const modelId = WHISPER_MODEL_IDS[modelQuality] || WHISPER_MODEL_IDS.fast;

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onWorkerError);
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      cleanup();
      // Terminate stuck inference cleanly so stale worker threads don't compete with new upload
      if (sharedWorker === worker) {
        worker.terminate();
        sharedWorker = null;
      }
      reject(new DOMException('Transkripsi dibatalkan.', 'AbortError'));
    };

    const onWorkerError = (ev) => {
      cleanup();
      reject(new Error(ev?.message || 'Error internal pada Whisper Web Worker.'));
    };

    const onMessage = (ev) => {
      const msg = ev.data || {};
      if (msg.jobId !== jobId) return;

      if (msg.type === 'model-progress') {
        const pct = typeof msg.progress === 'number' ? Math.max(10, Math.min(70, Math.round(msg.progress * 0.65))) : 25;
        onProgress?.(pct, `Menyiapkan Model AI Lokal di Browser (${msg.progress ?? '...'}%) - hanya diunduh 1x...`);
        return;
      }

      if (msg.type === 'transcribe-start') {
        onProgress?.(74, 'Mendengarkan vokal & menyinkronkan timestamp real-time...');
        return;
      }

      if (msg.type === 'error') {
        cleanup();
        reject(new Error(msg.message || 'Gagal menjalankan Whisper lokal.'));
        return;
      }

      if (msg.type === 'result') {
        cleanup();
        onProgress?.(100, 'Selesai! Lirik & timestamp siap dirender.');
        resolve({
          ok: Array.isArray(msg.lines) && msg.lines.length > 0,
          status: Array.isArray(msg.lines) && msg.lines.length > 0 ? 'success' : 'no_vocals',
          provider: modelQuality === 'accurate' ? 'local-whisper-base' : 'local-whisper-tiny',
          detectedLanguage: languageHint,
          effectiveDurationSec: dsp.durationSec,
          lines: msg.lines || []
        });
      }
    };

    signal?.addEventListener('abort', onAbort, { once: true });
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onWorkerError);

    onProgress?.(12, 'Memuat mesin Whisper AI di browser...');
    worker.postMessage({
      jobId,
      float32Audio: dsp.float32Array,
      durationSec: dsp.durationSec,
      modelId,
      languageHint
    });
  });
}
