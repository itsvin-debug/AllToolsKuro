import { postProcessWhisperChunks } from './whisperPostProcessor.js';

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
              // Avoid SharedArrayBuffer crash when Vercel runs without COOP/COEP headers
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

async function resolveComputeDevice() {
  try {
    if (typeof navigator !== 'undefined' && navigator.gpu) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter && adapter.features?.has?.('shader-f16')) {
        return { device: 'webgpu', dtype: 'fp16' };
      }
    }
  } catch {
    // Fallback quietly to single/multi-threaded quantized WASM
  }
  return { device: 'wasm', dtype: 'q8' };
}

async function getWhisperPipeline(modelId, jobId) {
  if (cachedPipelines.has(modelId)) {
    return cachedPipelines.get(modelId);
  }

  const { pipeline } = await loadTransformersLibrary();
  const deviceCfg = await resolveComputeDevice();

  const loadWith = async (cfg) => {
    return pipeline('automatic-speech-recognition', modelId, {
      device: cfg.device,
      dtype: cfg.dtype,
      progress_callback: (ev) => {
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
      }
    });
  };

  let pipe;
  try {
    pipe = await loadWith(deviceCfg);
  } catch {
    // Hard safety net: fall back to ultra-compatible WASM q8 if WebGPU fails mid-init on mobile GPUs
    pipe = await loadWith({ device: 'wasm', dtype: 'q8' });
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

self.onmessage = async (event) => {
  const { jobId, float32Audio, durationSec, modelId, languageHint } = event.data || {};
  if (!float32Audio || !jobId) return;

  try {
    const transcriber = await getWhisperPipeline(modelId || 'onnx-community/whisper-tiny', jobId);

    self.postMessage({ type: 'transcribe-start', jobId });

    const baseOpts = {
      chunk_length_s: 30,
      stride_length_s: 5,
      task: 'transcribe',
      return_timestamps: true
    };
    const mappedLang = LANG_NAME_MAP[languageHint];
    if (mappedLang) {
      baseOpts.language = mappedLang;
    }

    let rawResult;
    try {
      rawResult = await transcriber(float32Audio, { ...baseOpts, return_timestamps: 'word' });
    } catch {
      rawResult = await transcriber(float32Audio, baseOpts);
    }

    const lines = postProcessWhisperChunks(rawResult, durationSec);
    self.postMessage({
      type: 'result',
      jobId,
      modelId,
      lines,
      rawText: rawResult?.text || '',
      hasVocals: lines.length > 0
    });
  } catch (err) {
    self.postMessage({
      type: 'error',
      jobId,
      message: err?.message || 'Gagal menjalankan model Whisper lokal di browser.'
    });
  }
};
