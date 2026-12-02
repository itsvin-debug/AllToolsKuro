import { postProcessWhisperResult } from './whisperPostProcessor.js';

const CDN_SOURCES = [
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.1',
  'https://esm.sh/@huggingface/transformers@3.4.1'
];

let transformersPromise = null;
const cachedPipelines = new Map();

async function loadTransformersLibrary() {
  if (transformersPromise) return transformersPromise;

  transformersPromise = (async () => {
    let lastErr = null;
    for (const url of CDN_SOURCES) {
      try {
        const mod = await import(/* @vite-ignore */ url);
        if (mod && typeof mod.pipeline === 'function') {
          const { env } = mod;
          if (env) {
            env.allowLocalModels = false;
            env.useBrowserCache = true;
            if (env.backends?.onnx?.wasm) {
              // Avoid SharedArrayBuffer crash when running without COOP/COEP headers on Vercel
              env.backends.onnx.wasm.numThreads = self.crossOriginIsolated
                ? Math.min(4, self.navigator?.hardwareConcurrency || 2)
                : 1;
              env.backends.onnx.wasm.proxy = false;
            }
          }
          return mod;
        }
      } catch (err) {
        lastErr = err;
      }
    }
    throw new Error(lastErr?.message || 'Gagal memuat Transformers.js dari CDN.');
  })();

  return transformersPromise;
}

/**
 * Loads Whisper pipeline strictly on WASM keeping `encoder_model: 'fp32'` so singing voices
 * above loud pop/rock instrumentals remain crisp (avoiding mobile WebGPU NaN tensors and q8 encoder loss).
 */
async function loadWhisperPipeline(modelId, jobId) {
  if (cachedPipelines.has(modelId)) {
    return cachedPipelines.get(modelId);
  }

  const { pipeline } = await loadTransformersLibrary();

  const onProgress = (ev) => {
    if (!ev) return;
    let pct = null;
    if (typeof ev.progress === 'number') {
      pct = Math.round(ev.progress);
    } else if (ev.total > 0 && typeof ev.loaded === 'number') {
      pct = Math.round((ev.loaded / ev.total) * 100);
    }
    self.postMessage({
      type: 'model-progress',
      jobId,
      status: ev.status || 'downloading',
      file: ev.file || '',
      progress: pct
    });
  };

  let pipe;
  try {
    // Pass 1 config: fp32 audio encoder preserves vocal harmonics over heavy music
    pipe = await pipeline('automatic-speech-recognition', modelId, {
      device: 'wasm',
      dtype: {
        encoder_model: 'fp32',
        decoder_model_merged: 'q8'
      },
      progress_callback: onProgress
    });
  } catch {
    // Fallback cleanly to default ONNX precision on WASM
    pipe = await pipeline('automatic-speech-recognition', modelId, {
      device: 'wasm',
      progress_callback: onProgress
    });
  }

  cachedPipelines.set(modelId, pipe);
  return pipe;
}

const LANG_NAME_MAP = {
  id: 'indonesian',
  en: 'english',
  ja: 'japanese',
  ko: 'korean',
  es: 'spanish',
  zh: 'chinese',
  ar: 'arabic'
};

async function runSmartWhisperInference({
  transcriber,
  rawAudio,
  boostedAudio,
  durationSec,
  energyEnvelope,
  languageHint
}) {
  const mappedLang = LANG_NAME_MAP[languageHint];
  const baseOpts = {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: true,
    task: 'transcribe'
  };
  if (mappedLang) {
    baseOpts.language = mappedLang;
  }

  // Pass 1: Clean 16kHz audio matching Whisper pretraining Mel distribution
  const out1 = await transcriber(rawAudio, baseOpts);
  let lines = postProcessWhisperResult(out1, durationSec, energyEnvelope);
  let passUsed = 1;
  let lastRawOutput = out1;

  // Pass 2a: Vocal-boosted audio (130Hz HPF) if Pass 1 returned 0 clean lines
  if (lines.length === 0 && boostedAudio && boostedAudio.length > 0) {
    passUsed = 2;
    const pass2Opts = {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
      task: 'transcribe'
    };
    if (mappedLang) pass2Opts.language = mappedLang;

    const out2a = await transcriber(boostedAudio, pass2Opts);
    lastRawOutput = out2a;
    lines = postProcessWhisperResult(out2a, durationSec, energyEnvelope);

    // Pass 2b: Timestamp-free decoding fallback aligned to energy envelope if timestamps suppressed singing
    if (lines.length === 0) {
      passUsed = 3;
      const pass2bOpts = {
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: false,
        task: 'transcribe'
      };
      if (mappedLang) pass2bOpts.language = mappedLang;

      const out2b = await transcriber(boostedAudio, pass2bOpts);
      lastRawOutput = out2b;
      lines = postProcessWhisperResult(out2b, durationSec, energyEnvelope);
    }
  }

  return {
    lines,
    passUsed,
    rawText: String(lastRawOutput?.text || ''),
    rawChunkCount: Array.isArray(lastRawOutput?.chunks) ? lastRawOutput.chunks.length : 0
  };
}

self.onmessage = async (event) => {
  const {
    jobId,
    rawAudio,
    boostedAudio,
    rawPeak,
    rawRms,
    energyEnvelope,
    durationSec,
    modelId,
    languageHint
  } = event.data || {};

  if (!rawAudio || !jobId) return;

  try {
    const resolvedModelId = modelId || 'onnx-community/whisper-base';
    const transcriber = await loadWhisperPipeline(resolvedModelId, jobId);

    self.postMessage({ type: 'transcribe-start', jobId });

    const inference = await runSmartWhisperInference({
      transcriber,
      rawAudio,
      boostedAudio,
      durationSec,
      energyEnvelope,
      languageHint
    });

    const diagnostics = {
      modelId: resolvedModelId,
      passUsed: inference.passUsed,
      rawPeak: rawPeak ?? 0,
      rawRms: rawRms ?? 0,
      rawTextSample: inference.rawText.slice(0, 140),
      rawChunkCount: inference.rawChunkCount,
      finalLineCount: inference.lines.length
    };

    self.postMessage({
      type: 'result',
      jobId,
      modelId: resolvedModelId,
      lines: inference.lines,
      rawText: inference.rawText,
      hasVocals: inference.lines.length > 0,
      diagnostics
    });
  } catch (err) {
    self.postMessage({
      type: 'error',
      jobId,
      message: err?.message || 'Gagal menjalankan model Whisper lokal di browser.'
    });
  }
};
