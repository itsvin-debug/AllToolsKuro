import { postProcessWhisperResult, deduplicateOverlappingLines } from './whisperPostProcessor.js';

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
  centerVocalAudio,
  boostedAudio,
  durationSec,
  energyEnvelope,
  languageHint
}) {
  const mappedLang = LANG_NAME_MAP[languageHint];
  const baseOpts = {
    chunk_length_s: 15,
    stride_length_s: 3,
    return_timestamps: true,
    condition_on_prev_tokens: false,
    task: 'transcribe'
  };
  if (mappedLang) {
    baseOpts.language = mappedLang;
  }

  // Pass 1: 15s chunked raw audio with condition_on_prev_tokens: false so [MUSIC] never bleeds forward
  const out1 = await transcriber(rawAudio, baseOpts);
  let lines = postProcessWhisperResult(out1, durationSec, energyEnvelope);
  let passUsed = 'pass1-raw-15s';
  let lastRawText = String(out1?.text || '');
  let lastChunkCount = Array.isArray(out1?.chunks) ? out1.chunks.length : 0;

  // Pass 2: Independent 10-second windows (1.5s overlap) on Center-Vocal Mid-Side isolated audio
  const fallbackSignal = (centerVocalAudio && centerVocalAudio.length > 0)
    ? centerVocalAudio
    : (boostedAudio && boostedAudio.length > 0 ? boostedAudio : rawAudio);

  if (lines.length === 0 && fallbackSignal && fallbackSignal.length > 0) {
    passUsed = 'pass2-center-10s-windows';
    const sampleRate = 16000;
    const winSamples = 10 * sampleRate;
    const stepSamples = Math.round(8.5 * sampleRate); // 1.5s overlap
    const collected = [];
    const rawSnippets = [];

    for (let startIdx = 0; startIdx < fallbackSignal.length; startIdx += stepSamples) {
      const endIdx = Math.min(fallbackSignal.length, startIdx + winSamples);
      if (endIdx - startIdx < Math.round(sampleRate * 0.6)) break;

      const slice = fallbackSignal.subarray(startIdx, endIdx);
      const offsetSec = startIdx / sampleRate;
      const sliceDurSec = slice.length / sampleRate;
      const envStartBin = Math.floor(offsetSec * 10);
      const envEndBin = Math.ceil((offsetSec + sliceDurSec) * 10);
      const sliceEnv = Array.isArray(energyEnvelope) ? energyEnvelope.slice(envStartBin, envEndBin) : null;

      const winOpts = {
        chunk_length_s: 10,
        return_timestamps: true,
        condition_on_prev_tokens: false,
        task: 'transcribe'
      };
      if (mappedLang) winOpts.language = mappedLang;

      let outWin = await transcriber(slice, winOpts);
      let winLines = postProcessWhisperResult(outWin, sliceDurSec, sliceEnv);

      if (winLines.length === 0) {
        const winFreeOpts = {
          chunk_length_s: 10,
          return_timestamps: false,
          condition_on_prev_tokens: false,
          task: 'transcribe'
        };
        if (mappedLang) winFreeOpts.language = mappedLang;
        outWin = await transcriber(slice, winFreeOpts);
        winLines = postProcessWhisperResult(outWin, sliceDurSec, sliceEnv);
        if (winLines.length > 0) passUsed = 'pass3-center-10s-notimestamp';
      }

      if (outWin?.text) rawSnippets.push(String(outWin.text).trim());
      lastChunkCount += Array.isArray(outWin?.chunks) ? outWin.chunks.length : 0;

      for (const wl of winLines) {
        collected.push({
          start: offsetSec + wl.start,
          end: offsetSec + wl.end,
          text: wl.text,
          source: 'auto-transcribed'
        });
      }

      if (endIdx >= fallbackSignal.length) break;
    }

    lines = deduplicateOverlappingLines(collected, durationSec);
    if (rawSnippets.length > 0) {
      lastRawText = rawSnippets.join(' | ');
    }
  }

  return {
    lines,
    passUsed,
    rawText: lastRawText,
    rawChunkCount: lastChunkCount
  };
}

self.onmessage = async (event) => {
  const {
    jobId,
    rawAudio,
    centerVocalAudio,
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
      centerVocalAudio,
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
