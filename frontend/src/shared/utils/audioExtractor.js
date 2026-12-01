import { ArrayBufferTarget, Muxer } from 'mp4-muxer';

const MIN_VALID_AUDIO_BYTES = 4096;

function isValidMp3FrameAt(bytes, offset = 0) {
  if (!bytes || offset + 3 >= bytes.length) return false;
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return false;
  const versionBits = (b1 >> 3) & 0x03;
  const layerBits = (b1 >> 1) & 0x03;
  const bitrateIdx = (b2 >> 4) & 0x0f;
  const sampleRateIdx = (b2 >> 2) & 0x03;
  return versionBits !== 1 && layerBits === 1 && bitrateIdx !== 0x0f && sampleRateIdx !== 3;
}

export async function sniffBlobMedia(blob) {
  if (!(blob instanceof Blob) || blob.size < 4) {
    return { kind: 'empty', ext: null, mime: null, isTrueMp3: false, isHtmlOrError: true };
  }

  const sliceLen = Math.min(blob.size, 256);
  const bytes = new Uint8Array(await blob.slice(0, sliceLen).arrayBuffer());
  const asciiHead = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trimStart().toLowerCase();

  if (
    asciiHead.startsWith('<!doctype') ||
    asciiHead.startsWith('<html') ||
    asciiHead.startsWith('<head') ||
    asciiHead.startsWith('<body') ||
    asciiHead.startsWith('<?xml') ||
    (asciiHead.startsWith('{') && (asciiHead.includes('"error"') || asciiHead.includes('"message"')))
  ) {
    return { kind: 'html', ext: 'html', mime: 'text/html', isTrueMp3: false, isHtmlOrError: true };
  }

  let offset = 0;
  while (offset < Math.min(bytes.length - 4, 32) && bytes[offset] === 0x00) {
    offset += 1;
  }
  if (
    (offset + 3 < bytes.length && bytes[offset] === 0x49 && bytes[offset + 1] === 0x44 && bytes[offset + 2] === 0x33) ||
    isValidMp3FrameAt(bytes, offset)
  ) {
    return { kind: 'mp3', ext: 'mp3', mime: 'audio/mpeg', isTrueMp3: true, isHtmlOrError: false };
  }

  if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (brand.startsWith('m4a')) {
      return { kind: 'm4a', ext: 'm4a', mime: 'audio/mp4', isTrueMp3: false, isHtmlOrError: false };
    }
    return { kind: 'mp4', ext: 'mp4', mime: 'video/mp4', isTrueMp3: false, isHtmlOrError: false };
  }

  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { kind: 'webm', ext: 'webm', mime: 'video/webm', isTrueMp3: false, isHtmlOrError: false };
  }

  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return { kind: 'ogg', ext: 'ogg', mime: 'audio/ogg', isTrueMp3: false, isHtmlOrError: false };
  }

  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    const fourcc = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toUpperCase();
    if (fourcc === 'WAVE') {
      return { kind: 'wav', ext: 'wav', mime: 'audio/wav', isTrueMp3: false, isHtmlOrError: false };
    }
  }

  return { kind: 'other', ext: null, mime: blob.type || null, isTrueMp3: false, isHtmlOrError: false };
}

function hasAudibleSignal(audioBuffer) {
  if (!audioBuffer || audioBuffer.numberOfChannels <= 0 || audioBuffer.length <= 0) {
    return false;
  }
  const stride = Math.max(1, Math.floor(audioBuffer.length / 8000));
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    const data = audioBuffer.getChannelData(ch);
    for (let i = 0; i < data.length; i += stride) {
      if (Math.abs(data[i]) > 1e-6) {
        return true;
      }
    }
  }
  return false;
}

function encodeAudioBufferToWavBlob(audioBuffer) {
  const numChannels = Math.min(2, audioBuffer.numberOfChannels || 1);
  const srcRate = audioBuffer.sampleRate || 44100;
  // Cap very long clips cleanly so in-browser WAV fallback stays under mobile RAM limits.
  const step = audioBuffer.duration > 240 && srcRate > 24000 ? 2 : 1;
  const outRate = Math.round(srcRate / step);
  const frameCount = Math.floor(audioBuffer.length / step);
  const dataBytes = frameCount * numChannels * 2;
  const outBuf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(outBuf);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, outRate, true);
  view.setUint32(28, outRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  const channels = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }

  let ptr = 44;
  for (let i = 0; i < frameCount; i++) {
    const srcIdx = i * step;
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][srcIdx] || 0));
      view.setInt16(ptr, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      ptr += 2;
    }
  }

  return new Blob([outBuf], { type: 'audio/wav' });
}

async function tryEncodeAudioBufferToM4a(audioBuffer) {
  if (
    typeof AudioEncoder === 'undefined' ||
    typeof AudioData === 'undefined' ||
    typeof AudioEncoder.isConfigSupported !== 'function'
  ) {
    return null;
  }

  const channels = Math.min(2, audioBuffer.numberOfChannels || 1);
  const sampleRate = audioBuffer.sampleRate || 44100;

  try {
    const config = {
      codec: 'mp4a.40.2',
      numberOfChannels: channels,
      sampleRate,
      bitrate: 160000
    };
    const support = await AudioEncoder.isConfigSupported(config);
    if (!support?.supported) return null;

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      audio: {
        codec: 'aac',
        numberOfChannels: channels,
        sampleRate
      },
      fastStart: 'in-memory'
    });

    let encodeFailure = null;
    const encoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        encodeFailure = err;
      }
    });
    encoder.configure(config);

    const chunkFrames = 4096;
    const totalFrames = audioBuffer.length;
    const channelArrays = Array.from({ length: channels }, (_, ch) => audioBuffer.getChannelData(ch));

    for (let offset = 0; offset < totalFrames; offset += chunkFrames) {
      if (encodeFailure) throw encodeFailure;
      const frames = Math.min(chunkFrames, totalFrames - offset);
      const planar = new Float32Array(frames * channels);
      for (let ch = 0; ch < channels; ch++) {
        planar.set(channelArrays[ch].subarray(offset, offset + frames), ch * frames);
      }

      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: frames,
        numberOfChannels: channels,
        timestamp: Math.round((offset / sampleRate) * 1_000_000),
        data: planar
      });
      encoder.encode(audioData);
      audioData.close();
    }

    await encoder.flush();
    encoder.close();
    if (encodeFailure) throw encodeFailure;

    muxer.finalize();
    const outBuffer = target.buffer;
    if (!outBuffer || outBuffer.byteLength < MIN_VALID_AUDIO_BYTES) return null;

    return new Blob([outBuffer], { type: 'audio/mp4' });
  } catch {
    return null;
  }
}

/**
 * Ensures any downloaded audio file is genuinely playable audio with honest container & extension.
 */
export async function extractPlayableAudioBlob(mediaBlob, onStage) {
  if (!(mediaBlob instanceof Blob) || mediaBlob.size < MIN_VALID_AUDIO_BYTES) {
    throw new Error('Berkas audio kosong atau terlalu kecil (< 4 KB).');
  }

  const sig = await sniffBlobMedia(mediaBlob);
  if (sig.isHtmlOrError) {
    throw new Error('Server mengembalikan halaman HTML atau error, bukan berkas audio.');
  }

  if (sig.isTrueMp3) {
    return {
      blob: new Blob([mediaBlob], { type: 'audio/mpeg' }),
      ext: 'mp3',
      mime: 'audio/mpeg',
      mode: 'true-mp3'
    };
  }

  onStage?.('Mengekstrak trek audio jernih...');
  const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AudioCtx) {
    if (sig.kind === 'm4a' || sig.kind === 'wav' || sig.kind === 'ogg') {
      return {
        blob: new Blob([mediaBlob], { type: sig.mime || 'audio/mp4' }),
        ext: sig.ext,
        mime: sig.mime || 'audio/mp4',
        mode: 'direct-audio-container'
      };
    }
    throw new Error('Browser tidak mendukung ekstraksi audio lokal untuk video ini.');
  }

  const ctx = new AudioCtx();
  let audioBuffer;
  try {
    const rawBuf = await mediaBlob.arrayBuffer();
    audioBuffer = await ctx.decodeAudioData(rawBuf);
  } catch {
    throw new Error('Media ini tidak memiliki trek suara yang bisa didekode.');
  } finally {
    try {
      await ctx.close();
    } catch {}
  }

  if (!audioBuffer || audioBuffer.duration <= 0 || !hasAudibleSignal(audioBuffer)) {
    throw new Error('Video/media sumber ini bisu asli (tidak ada sinyal suara pada trek audio).');
  }

  onStage?.('Mengonversi audio ke format siap putar...');
  const m4aBlob = await tryEncodeAudioBufferToM4a(audioBuffer);
  if (m4aBlob) {
    return {
      blob: m4aBlob,
      ext: 'm4a',
      mime: 'audio/mp4',
      mode: 'client-m4a'
    };
  }

  const wavBlob = encodeAudioBufferToWavBlob(audioBuffer);
  return {
    blob: wavBlob,
    ext: 'wav',
    mime: 'audio/wav',
    mode: 'client-wav'
  };
}
