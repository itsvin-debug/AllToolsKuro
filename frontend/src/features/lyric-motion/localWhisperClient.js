import { extractRaw16kMonoFloat32, buildVocalBoosted16kFloat32, buildCenterVocal16kFloat32 } from './vocalPreprocessor.js';

export const WHISPER_MODEL_IDS = {
  fast: 'onnx-community/whisper-tiny',
  accurate: 'onnx-community/whisper-base',
  small: 'onnx-community/whisper-small'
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
 * using pure-JS 16kHz resampling and 2-pass fp32 encoder inference (0 pre-VAD blockers!).
 */
export async function runLocalWhisperTranscription({
  audioBuffer,
  startOffsetSec = 0,
  durationSec = null,
  languageHint = 'auto',
  modelQuality = 'accurate',
  onProgress = null,
  signal = null
} = {}) {
  if (!audioBuffer) {
    throw new Error('AudioBuffer tidak ditemukan untuk Whisper lokal.');
  }
  if (signal?.aborted) {
    throw new DOMException('Transkripsi dibatalkan.', 'AbortError');
  }

  onProgress?.(6, 'Meresampling audio 16kHz & mempersiapkan 2-Pass Whisper...');
  const raw = extractRaw16kMonoFloat32(audioBuffer, startOffsetSec, durationSec);

  if (signal?.aborted) {
    throw new DOMException('Transkripsi dibatalkan.', 'AbortError');
  }

  // Only reject true digital silence (`rawPeak < 0.002 && rawRms < 0.0004`)
  if (raw.rawPeak < 0.002 && raw.rawRms < 0.0004) {
    return {
      ok: false,
      status: 'no_vocals',
      code: 'SILENT_DIGITAL_AUDIO',
      provider: 'local-whisper',
      effectiveDurationSec: raw.durationSec,
      lines: [],
      diagnostics: {
        modelId: WHISPER_MODEL_IDS[modelQuality] || WHISPER_MODEL_IDS.accurate,
        passUsed: 0,
        rawPeak: raw.rawPeak,
        rawRms: raw.rawRms,
        rawTextSample: '',
        rawChunkCount: 0,
        finalLineCount: 0
      }
    };
  }

  const boostedAudio = buildVocalBoosted16kFloat32(raw.float32Array, raw.sampleRate);
  const centerVocalAudio = buildCenterVocal16kFloat32(audioBuffer, startOffsetSec, durationSec);
  const worker = getOrCreateWorker();
  const jobId = `whisper_${++jobCounter}_${Date.now()}`;
  const modelId = WHISPER_MODEL_IDS[modelQuality] || WHISPER_MODEL_IDS.accurate;

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onWorkerError);
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      cleanup();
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
        const pct = typeof msg.progress === 'number'
          ? Math.max(10, Math.min(70, Math.round(msg.progress * 0.65)))
          : 25;
        const modelLabel = modelQuality === 'small'
          ? 'Whisper Small'
          : (modelQuality === 'accurate' ? 'Whisper Base' : 'Whisper Tiny');
        onProgress?.(pct, `Menyiapkan Model ${modelLabel} (${msg.progress ?? '...'}%) - di-cache 1x...`);
        return;
      }

      if (msg.type === 'transcribe-start') {
        onProgress?.(74, 'Mendengarkan vokal lagu (Pass 1/2 fp32 encoder)...');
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
        const hasLines = Array.isArray(msg.lines) && msg.lines.length > 0;
        const providerName = modelQuality === 'small'
          ? 'local-whisper-small'
          : (modelQuality === 'fast' ? 'local-whisper-tiny' : 'local-whisper-base');
        resolve({
          ok: hasLines,
          status: hasLines ? 'success' : 'no_vocals',
          provider: providerName,
          detectedLanguage: languageHint,
          effectiveDurationSec: raw.durationSec,
          lines: msg.lines || [],
          diagnostics: msg.diagnostics || {
            modelId,
            passUsed: 1,
            rawPeak: raw.rawPeak,
            rawRms: raw.rawRms,
            rawTextSample: String(msg.rawText || '').slice(0, 140),
            rawChunkCount: 0,
            finalLineCount: msg.lines?.length || 0
          }
        });
      }
    };

    signal?.addEventListener('abort', onAbort, { once: true });
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onWorkerError);

    onProgress?.(12, 'Memuat mesin Whisper AI di browser...');
    worker.postMessage({
      jobId,
      rawAudio: raw.float32Array,
      centerVocalAudio,
      boostedAudio,
      rawPeak: raw.rawPeak,
      rawRms: raw.rawRms,
      energyEnvelope: raw.energyEnvelope,
      durationSec: raw.durationSec,
      modelId,
      languageHint
    });
  });
}
