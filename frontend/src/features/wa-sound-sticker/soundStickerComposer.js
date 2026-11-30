import { Muxer as Mp4Muxer, ArrayBufferTarget as Mp4ArrayBufferTarget } from 'mp4-muxer';
import {
  decodeMediaToAudioBuffer,
  renderTrimmedAudioBuffer,
  encodeTrimmedAudio,
  MAX_AUDIO_OGG_BYTES
} from './audioTrimmerEngine.js';

const TEXT_ENCODER = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
export const MAX_ANIMATED_WEBP_BYTES = 470 * 1024;
export const MAX_VIDEO_CLIP_SEC = 30;
export const VIDEO_COMPRESS_PASSES = [
  { size: 384, fps: 15, quality: 0.62 },
  { size: 352, fps: 14, quality: 0.54 },
  { size: 320, fps: 12, quality: 0.46 },
  { size: 288, fps: 12, quality: 0.38 }
];

// Tier resolusi kelipatan 16 dengan lantai >= 8 fps (durasi per frame 66-125ms)
export function selectVideoCompressPasses(clipDur) {
  const safeDur = Math.max(0.5, Math.min(MAX_VIDEO_CLIP_SEC, Number(clipDur) || 3));
  if (safeDur <= 4.0) {
    return [
      { size: 384, fps: 15 },
      { size: 352, fps: 14 },
      { size: 320, fps: 12 },
      { size: 288, fps: 12 }
    ];
  }
  if (safeDur <= 8.0) {
    return [
      { size: 320, fps: 12 },
      { size: 288, fps: 12 },
      { size: 256, fps: 11 },
      { size: 224, fps: 10 }
    ];
  }
  if (safeDur <= 18.0) {
    return [
      { size: 256, fps: 10 },
      { size: 224, fps: 10 },
      { size: 208, fps: 9 },
      { size: 192, fps: 9 },
      { size: 160, fps: 8 }
    ];
  }
  return [
    { size: 208, fps: 9 },
    { size: 192, fps: 8 },
    { size: 176, fps: 8 },
    { size: 160, fps: 8 }
  ];
}

export function computePassFramePlan(clipDur, pass) {
  const safeDur = Math.max(0.5, Number(clipDur) || 3);
  const clipDurMs = Math.max(500, Math.round(safeDur * 1000));
  const fps = Math.max(8, Number(pass?.fps) || 8);
  const frameCount = Math.max(2, Math.ceil(clipDurMs / 140), Math.round(safeDur * fps));
  const frameStepSec = safeDur / frameCount;
  const baseDurationMs = Math.max(40, Math.min(140, Math.round(1000 / fps)));
  return {
    targetFrames: frameCount,
    frameCount,
    durationMs: baseDurationMs,
    baseDurationMs,
    stepSec: frameStepSec,
    frameStepSec,
    fps
  };
}

/**
 * Distribusi durationMs seragam per frame agar sum(durationMs) === clipDurMs tanpa penumpukan frame akhir.
 */
export function computeZeroDriftDurations(frameCount, clipDurMs, _unusedMediaTimes = null) {
  const n = Math.max(1, Math.round(Number(frameCount) || 1));
  const totalMs = Math.max(20 * n, Math.round(Number(clipDurMs) || 1000));
  const durations = new Array(n);

  for (let i = 0; i < n; i++) {
    durations[i] = Math.round(((i + 1) * totalMs) / n) - Math.round((i * totalMs) / n);
  }

  return durations;
}

/**
 * Validasi ketat file unggahan (MIME + ekstensi) per kolom unggah di Mode A dan Mode B.
 */
export function validateSelectedFile(file, expectedKind = 'visual') {
  if (!file || typeof file.name !== 'string') {
    return { ok: false, kind: 'empty', error: 'File tidak valid atau kosong.' };
  }

  const nameLower = file.name.toLowerCase();
  const mimeLower = String(file.type || '').toLowerCase();

  const isImageExt = /\.(jpg|jpeg|png|webp|gif|heic|heif|bmp|avif)$/i.test(nameLower);
  const isVideoExt = /\.(mp4|webm|mov|m4v|mkv|avi|3gp)$/i.test(nameLower);
  const isAudioExt = /\.(mp3|wav|ogg|opus|m4a|aac|flac|amr|m4r|wma)$/i.test(nameLower);

  const isImage = mimeLower.startsWith('image/') || isImageExt;
  const isVideo = mimeLower.startsWith('video/') || isVideoExt;
  const isAudio = (mimeLower.startsWith('audio/') || mimeLower === 'application/ogg' || isAudioExt) && !isVideo;

  if (expectedKind === 'visual') {
    if (isAudio) {
      return {
        ok: false,
        kind: 'audio',
        error: 'File audio tidak bisa dimasukkan di kolom Foto/Video. Masukkan di Langkah 2 (Suara Stiker).'
      };
    }
    if (!isImage && !isVideo) {
      return {
        ok: false,
        kind: 'other',
        error: 'Format visual tidak didukung. Pilih foto (JPG/PNG/WebP) atau video (MP4/MOV/WebM).'
      };
    }
    return { ok: true, kind: isVideo ? 'video' : 'image' };
  }

  if (expectedKind === 'audio') {
    if (isImage || isVideo || mimeLower.startsWith('image/') || mimeLower.startsWith('video/')) {
      return {
        ok: false,
        kind: isVideo ? 'video' : 'image',
        error: 'Foto dan video tidak bisa dimasukkan di kolom Suara. Pilih file audio (MP3/WAV/OGG/M4A).'
      };
    }
    if (!isAudio) {
      return {
        ok: false,
        kind: 'other',
        error: 'Format suara tidak didukung. Pilih file audio (MP3/WAV/OGG/M4A/AAC).'
      };
    }
    return { ok: true, kind: 'audio' };
  }

  if (expectedKind === 'video_only') {
    if (!isVideo) {
      return {
        ok: false,
        kind: isImage ? 'image' : isAudio ? 'audio' : 'other',
        error: 'Mode Multi Video hanya menerima file video (MP4/WebM/MOV).'
      };
    }
    return { ok: true, kind: 'video' };
  }

  return { ok: false, kind: 'other', error: 'Jenis validasi file tidak dikenal.' };
}

function encodeUtf8(str) {
  if (TEXT_ENCODER) return TEXT_ENCODER.encode(str);
  const arr = [];
  for (let i = 0; i < str.length; i++) arr.push(str.charCodeAt(i) & 0xff);
  return new Uint8Array(arr);
}

function writeAscii(buf, offset, str) {
  for (let i = 0; i < str.length; i++) buf[offset + i] = str.charCodeAt(i) & 0xff;
}

function writeUint32LE(buf, offset, val) {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
  buf[offset + 2] = (val >>> 16) & 0xff;
  buf[offset + 3] = (val >>> 24) & 0xff;
}

function writeUint24LE(buf, offset, val) {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
  buf[offset + 2] = (val >>> 16) & 0xff;
}

function readUint32LE(buf, offset) {
  return (buf[offset] | (buf[offset + 1] << 8) | (buf[offset + 2] << 16) | (buf[offset + 3] << 24)) >>> 0;
}

function readFourCC(buf, offset) {
  return String.fromCharCode(buf[offset], buf[offset + 1], buf[offset + 2], buf[offset + 3]);
}

export function validateSourceMediaDimensions(sourceMedia) {
  if (!sourceMedia) {
    throw new Error('Visual foto atau video belum dipilih.');
  }
  const isVideoEl = typeof HTMLVideoElement !== 'undefined' && sourceMedia instanceof HTMLVideoElement;
  if (isVideoEl) {
    if (sourceMedia.readyState < 2 || !sourceMedia.videoWidth || !sourceMedia.videoHeight) {
      throw new Error('Video belum siap dirender (dimensi 0×0). Coba pilih ulang berkas video.');
    }
    return { width: sourceMedia.videoWidth, height: sourceMedia.videoHeight, isVideo: true };
  }
  const w = sourceMedia.naturalWidth || sourceMedia.width || 0;
  const h = sourceMedia.naturalHeight || sourceMedia.height || 0;
  if (!w || !h || (sourceMedia.complete === false)) {
    throw new Error('Gambar belum selesai dimuat atau rusak (dimensi 0×0).');
  }
  return { width: w, height: h, isVideo: false };
}

export function buildRiffChunk(fourCC, payloadBytes) {
  const len = payloadBytes.length;
  const pad = len % 2;
  const chunk = new Uint8Array(8 + len + pad);
  writeAscii(chunk, 0, fourCC);
  writeUint32LE(chunk, 4, len);
  chunk.set(payloadBytes, 8);
  return chunk;
}

export function buildWhatsAppExifPayload({
  packId = 'kuro.sound.sticker',
  packName = 'Kuro Sound Sticker',
  publisher = 'Kuro Studio',
  emojis = ['🎵', '✨']
} = {}) {
  const metadata = {
    'sticker-pack-id': String(packId || 'kuro.sound.sticker').slice(0, 64),
    'sticker-pack-name': String(packName || 'Kuro Sound Sticker').slice(0, 64),
    'sticker-pack-publisher': String(publisher || 'Kuro Studio').slice(0, 64),
    emojis: Array.isArray(emojis) && emojis.length > 0 ? emojis : ['🎵', '✨']
  };
  const jsonBytes = encodeUtf8(JSON.stringify(metadata));

  const header = new Uint8Array([
    0x49, 0x49, 0x2a, 0x00,
    0x08, 0x00, 0x00, 0x00,
    0x01, 0x00,
    0x41, 0x57,
    0x07, 0x00,
    0x00, 0x00, 0x00, 0x00,
    0x16, 0x00, 0x00, 0x00
  ]);
  writeUint32LE(header, 14, jsonBytes.length);

  const out = new Uint8Array(header.length + jsonBytes.length);
  out.set(header, 0);
  out.set(jsonBytes, header.length);
  return out;
}

export function parseWebPChunks(webpBytes) {
  if (!webpBytes || webpBytes.length < 12) {
    throw new Error('Data WebP terlalu pendek.');
  }
  if (readFourCC(webpBytes, 0) !== 'RIFF' || readFourCC(webpBytes, 8) !== 'WEBP') {
    throw new Error('Header RIFF/WEBP tidak valid.');
  }

  const chunks = [];
  let offset = 12;
  while (offset + 8 <= webpBytes.length) {
    const fourCC = readFourCC(webpBytes, offset);
    const size = readUint32LE(webpBytes, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(webpBytes.length, dataStart + size);
    chunks.push({
      fourCC,
      size,
      data: webpBytes.subarray(dataStart, dataEnd)
    });
    offset = dataStart + size + (size % 2);
  }
  return chunks;
}

function concatUint8Arrays(parts) {
  const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
  const merged = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of parts) {
    merged.set(p, pos);
    pos += p.length;
  }
  return merged;
}

function assembleRiffWebp(chunkBuffers) {
  const body = concatUint8Arrays(chunkBuffers);
  const riff = new Uint8Array(12 + body.length);
  writeAscii(riff, 0, 'RIFF');
  writeUint32LE(riff, 4, 4 + body.length);
  writeAscii(riff, 8, 'WEBP');
  riff.set(body, 12);
  return riff;
}

export function validateWaWebpBinary(webpBytes, { expectAnimated, enforceStaticCap = false, enforceAnimCap = true } = {}) {
  if (!webpBytes || webpBytes.length < 30) {
    throw new Error('Berkas WebP terlalu pendek atau tidak lengkap.');
  }
  if (readFourCC(webpBytes, 0) !== 'RIFF' || readFourCC(webpBytes, 8) !== 'WEBP') {
    throw new Error('Header RIFF/WEBP tidak valid.');
  }
  const declaredSize = readUint32LE(webpBytes, 4);
  if (declaredSize !== webpBytes.length - 8) {
    throw new Error('Ukuran header RIFF WebP tidak cocok dengan panjang biner.');
  }
  if (webpBytes.length % 2 !== 0) {
    throw new Error('Total byte WebP harus genap per spesifikasi RIFF.');
  }

  const chunks = [];
  let offset = 12;
  while (offset + 8 <= webpBytes.length) {
    const fourCC = readFourCC(webpBytes, offset);
    const size = readUint32LE(webpBytes, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + size;
    if (dataEnd > webpBytes.length) {
      throw new Error(`Chunk ${fourCC} melampaui batas panjang file WebP.`);
    }
    chunks.push({ fourCC, size, data: webpBytes.subarray(dataStart, dataEnd) });
    offset = dataEnd + (size % 2);
  }
  if (offset !== webpBytes.length) {
    throw new Error('Trailing padding WebP RIFF tidak konsisten.');
  }

  const vp8x = chunks.find((c) => c.fourCC === 'VP8X');
  if (!vp8x || vp8x !== chunks[0] || vp8x.data.length < 10) {
    throw new Error('Stiker WebP wajib diawali header Extended VP8X 10 byte.');
  }
  const vp8xFlags = vp8x.data[0];
  const vp8xWidth = (vp8x.data[4] | (vp8x.data[5] << 8) | (vp8x.data[6] << 16)) + 1;
  const vp8xHeight = (vp8x.data[7] | (vp8x.data[8] << 8) | (vp8x.data[9] << 16)) + 1;
  if (vp8xWidth !== vp8xHeight || vp8xWidth < 128 || vp8xWidth > 512 || (vp8xFlags & 0x08) === 0) {
    throw new Error('Header VP8X wajib berukuran 1:1 (128-512 px) dengan flag EXIF aktif.');
  }

  const exif = chunks.find((c) => c.fourCC === 'EXIF');
  if (!exif || exif.data.length < 24) {
    throw new Error('Chunk EXIF WhatsApp tidak lengkap.');
  }
  const hasTiffMagic =
    exif.data[0] === 0x49 &&
    exif.data[1] === 0x49 &&
    exif.data[2] === 0x2a &&
    exif.data[3] === 0x00 &&
    exif.data[10] === 0x41 &&
    exif.data[11] === 0x57;
  if (!hasTiffMagic) {
    throw new Error('Header TIFF EXIF WhatsApp tidak valid.');
  }

  const hasAnim = chunks.some((c) => c.fourCC === 'ANIM');
  const hasAnmf = chunks.some((c) => c.fourCC === 'ANMF');
  const isAnimated = hasAnim || hasAnmf;

  if (expectAnimated === true && (!hasAnim || !hasAnmf || (vp8xFlags & 0x02) === 0)) {
    throw new Error('Stiker animasi wajib memiliki flag ANIM, chunk ANIM, dan minimal 1 frame ANMF.');
  }
  if (isAnimated && enforceAnimCap && webpBytes.length > MAX_ANIMATED_WEBP_BYTES) {
    throw new Error(
      `Ukuran WebP animasi (${(webpBytes.length / 1024).toFixed(1)} KB) melebihi batas aman 470 KB.`
    );
  }
  if (!isAnimated && enforceStaticCap && webpBytes.length > 100 * 1024) {
    throw new Error(`Ukuran WebP statis (${(webpBytes.length / 1024).toFixed(1)} KB) melebihi target 100 KB.`);
  }

  return chunks;
}

export function verifyWebpRiffIntegrity(webpBytes, options = {}) {
  return validateWaWebpBinary(webpBytes, options);
}

/**
 * Validasi ketat biner Animated WebP (RIFF, VP8X ANIM, loop=0, minimal 2 Full-Frame ANMF <= 150ms, <= 470 KB).
 */
export function validateAnimatedWebpBuffer(
  webpBytes,
  { maxBytes = MAX_ANIMATED_WEBP_BYTES, minFrameDurationMs = 20, maxFrameDurationMs = 150 } = {}
) {
  const bytes = webpBytes instanceof Uint8Array ? webpBytes : new Uint8Array(webpBytes || []);
  const enforceCap = Number.isFinite(maxBytes);
  const chunks = validateWaWebpBinary(bytes, { expectAnimated: true, enforceAnimCap: false });

  if (enforceCap && bytes.length > maxBytes) {
    throw new Error(
      `Ukuran Animated WebP (${(bytes.length / 1024).toFixed(1)} KB) melebihi batas ${(maxBytes / 1024).toFixed(0)} KB.`
    );
  }

  const vp8x = chunks[0];
  const vp8xWidth = (vp8x.data[4] | (vp8x.data[5] << 8) | (vp8x.data[6] << 16)) + 1;
  const vp8xHeight = (vp8x.data[7] | (vp8x.data[8] << 8) | (vp8x.data[9] << 16)) + 1;

  const anim = chunks.find((c) => c.fourCC === 'ANIM');
  if (!anim || anim.data.length < 6) {
    throw new Error('Chunk ANIM Animated WebP tidak lengkap.');
  }
  const loopCount = anim.data[4] | (anim.data[5] << 8);
  if (loopCount !== 0) {
    throw new Error(`Loop count ANIM (${loopCount}) wajib bernilai 0 (infinite loop).`);
  }

  const anmfChunks = chunks.filter((c) => c.fourCC === 'ANMF');
  if (anmfChunks.length < 2) {
    throw new Error(`Minimal 2 chunk ANMF diperlukan untuk stiker animasi (ditemukan ${anmfChunks.length}).`);
  }

  let totalDurationMs = 0;
  let observedMinDur = Infinity;
  let observedMaxDur = 0;

  for (let i = 0; i < anmfChunks.length; i++) {
    const d = anmfChunks[i].data;
    if (d.length < 24) {
      throw new Error(`Chunk ANMF #${i} korup atau terlalu pendek.`);
    }
    const frameX = (d[0] | (d[1] << 8) | (d[2] << 16)) * 2;
    const frameY = (d[3] | (d[4] << 8) | (d[5] << 16)) * 2;
    const frameW = (d[6] | (d[7] << 8) | (d[8] << 16)) + 1;
    const frameH = (d[9] | (d[10] << 8) | (d[11] << 16)) + 1;
    const durationMs = d[12] | (d[13] << 8) | (d[14] << 16);
    const flags = d[15];

    if (frameX !== 0 || frameY !== 0 || frameW !== vp8xWidth || frameH !== vp8xHeight) {
      throw new Error(`Frame ANMF #${i} wajib Full-Frame (0,0 ${vp8xWidth}x${vp8xHeight}), terbaca (${frameX},${frameY} ${frameW}x${frameH}).`);
    }
    if (flags !== 0x02) {
      throw new Error(`Frame ANMF #${i} memiliki flags=${flags}, wajib 0x02.`);
    }
    if (durationMs < minFrameDurationMs || durationMs > maxFrameDurationMs) {
      throw new Error(
        `Durasi frame ANMF #${i} (${durationMs}ms) di luar rentang aman ${minFrameDurationMs}-${maxFrameDurationMs}ms.`
      );
    }

    totalDurationMs += durationMs;
    if (durationMs < observedMinDur) observedMinDur = durationMs;
    if (durationMs > observedMaxDur) observedMaxDur = durationMs;
  }

  return {
    width: vp8xWidth,
    height: vp8xHeight,
    frameCount: anmfChunks.length,
    totalDurationMs,
    minFrameDurationMs: observedMinDur,
    maxFrameDurationMs: observedMaxDur,
    byteLength: bytes.length
  };
}

export function injectExifIntoStaticWebp(webpBytes, meta = {}) {
  const chunks = parseWebPChunks(webpBytes);
  const imageChunks = chunks.filter(
    (c) => c.fourCC === 'ALPH' || c.fourCC === 'VP8 ' || c.fourCC === 'VP8L'
  );
  if (imageChunks.length === 0) {
    throw new Error('Payload frame gambar WebP tidak ditemukan.');
  }

  const hasAlpha = imageChunks.some(
    (c) => c.fourCC === 'ALPH' || (c.fourCC === 'VP8L' && c.data.length >= 5 && (c.data[4] & 0x10) !== 0)
  );
  const vp8xPayload = new Uint8Array(10);
  vp8xPayload[0] = (hasAlpha ? 0x10 : 0x00) | 0x08;
  writeUint24LE(vp8xPayload, 4, 511);
  writeUint24LE(vp8xPayload, 7, 511);

  const exifPayload = buildWhatsAppExifPayload(meta);

  const out = assembleRiffWebp([
    buildRiffChunk('VP8X', vp8xPayload),
    ...imageChunks.map((c) => buildRiffChunk(c.fourCC, c.data)),
    buildRiffChunk('EXIF', exifPayload)
  ]);
  verifyWebpRiffIntegrity(out);
  return out;
}

export function injectWhatsAppExifToWebp(webpBytes, packName = 'Kuro Sound Sticker', publisher = 'Kuro Studio') {
  return injectExifIntoStaticWebp(webpBytes, { packName, publisher });
}

export function muxAnimatedWebp(
  framesPayload = [],
  meta = {},
  canvasSize = 512,
  { enforceAnimCap = true, maxFrameDurationMs = 150 } = {}
) {
  if (!Array.isArray(framesPayload) || framesPayload.length === 0) {
    throw new Error('Minimal 1 frame diperlukan untuk membuat stiker animasi WebP.');
  }

  const dim = Math.max(128, Math.min(512, Math.round(Number(canvasSize) || 512)));
  const maxCoord = dim - 1;
  let hasAlpha = false;
  const anmfChunks = [];

  for (const frame of framesPayload) {
    const parsed = parseWebPChunks(frame.webpBytes);
    const subChunks = parsed.filter(
      (c) => c.fourCC === 'ALPH' || c.fourCC === 'VP8 ' || c.fourCC === 'VP8L'
    );
    if (subChunks.length === 0) continue;
    if (subChunks.some((c) => c.fourCC === 'ALPH' || (c.fourCC === 'VP8L' && c.data.length >= 5 && (c.data[4] & 0x10) !== 0))) {
      hasAlpha = true;
    }

    const encodedSub = concatUint8Arrays(subChunks.map((c) => buildRiffChunk(c.fourCC, c.data)));
    const safeDur = Math.max(20, Math.min(maxFrameDurationMs, Math.round(Number(frame.durationMs) || 83)));
    const header = new Uint8Array(16);
    writeUint24LE(header, 0, 0);
    writeUint24LE(header, 3, 0);
    writeUint24LE(header, 6, maxCoord);
    writeUint24LE(header, 9, maxCoord);
    writeUint24LE(header, 12, safeDur);
    header[15] = 0x02;

    const anmfPayload = concatUint8Arrays([header, encodedSub]);
    anmfChunks.push(buildRiffChunk('ANMF', anmfPayload));
  }

  if (anmfChunks.length === 0) {
    throw new Error('Gagal merakit frame ANMF stiker WebP.');
  }

  const vp8xPayload = new Uint8Array(10);
  vp8xPayload[0] = (hasAlpha ? 0x10 : 0x00) | 0x08 | 0x02;
  writeUint24LE(vp8xPayload, 4, maxCoord);
  writeUint24LE(vp8xPayload, 7, maxCoord);

  const animPayload = new Uint8Array([0, 0, 0, 0, 0, 0]);
  const exifPayload = buildWhatsAppExifPayload(meta);

  const out = assembleRiffWebp([
    buildRiffChunk('VP8X', vp8xPayload),
    buildRiffChunk('ANIM', animPayload),
    ...anmfChunks,
    buildRiffChunk('EXIF', exifPayload)
  ]);
  validateAnimatedWebpBuffer(out, {
    maxBytes: enforceAnimCap ? MAX_ANIMATED_WEBP_BYTES : Infinity,
    maxFrameDurationMs
  });
  return out;
}

export function fitAnimatedFramesWithinLimit(frames = [], meta = {}, canvasSize = 192, maxBytes = MAX_ANIMATED_WEBP_BYTES) {
  let working = frames.map((f) => ({
    webpBytes: f.webpBytes,
    durationMs: Math.max(20, Math.min(140, Math.round(Number(f.durationMs) || 100)))
  }));
  let muxed = muxAnimatedWebp(working, meta, canvasSize, { enforceAnimCap: false, maxFrameDurationMs: 140 });

  while (muxed.byteLength > maxBytes && working.length > 2) {
    working = working.filter((_, idx) => idx % 2 === 0);
    muxed = muxAnimatedWebp(working, meta, canvasSize, { enforceAnimCap: false, maxFrameDurationMs: 140 });
  }

  if (muxed.byteLength > maxBytes) {
    throw new Error(`Ukuran WebP animasi (${(muxed.byteLength / 1024).toFixed(1)} KB) tetap melebihi batas ${(maxBytes / 1024).toFixed(0)} KB.`);
  }
  validateAnimatedWebpBuffer(muxed, { maxBytes });
  return muxed;
}

/**
 * Jaring pengaman darurat terakhir bila seluruh tier pada kualitas minimum tetap melebihi maxBytes.
 */
export function trimTailFramesWithinLimit(frames = [], meta = {}, canvasSize = 160, maxBytes = MAX_ANIMATED_WEBP_BYTES) {
  let working = frames.map((f) => ({
    webpBytes: f.webpBytes,
    durationMs: Math.max(40, Math.min(140, Math.round(Number(f.durationMs) || 100)))
  }));
  let muxed = muxAnimatedWebp(working, meta, canvasSize, { enforceAnimCap: false, maxFrameDurationMs: 140 });

  while (muxed.byteLength > maxBytes && working.length > 2) {
    const ratio = maxBytes / Math.max(maxBytes + 1, muxed.byteLength);
    const stepDrop = Math.max(1, working.length - Math.max(2, Math.floor(working.length * ratio * 0.94)));
    working = working.slice(0, Math.max(2, working.length - stepDrop));
    muxed = muxAnimatedWebp(working, meta, canvasSize, { enforceAnimCap: false, maxFrameDurationMs: 140 });
  }

  if (muxed.byteLength > maxBytes) {
    throw new Error(
      `Ukuran WebP animasi (${(muxed.byteLength / 1024).toFixed(1)} KB) masih melebihi batas aman ${(maxBytes / 1024).toFixed(0)} KB. Potong durasi video lebih pendek.`
    );
  }
  validateAnimatedWebpBuffer(muxed, { maxBytes, maxFrameDurationMs: 140 });
  return muxed;
}

/**
 * Bungkus WebP statis menjadi Animated WebP 2-frame Full-Frame agar kompatibel dengan Stiker Audio WA.
 */
export function wrapStaticWebpToAnimatedWebp(staticWebpBytes, meta = {}) {
  const bytes = staticWebpBytes instanceof Uint8Array ? staticWebpBytes : new Uint8Array(staticWebpBytes);
  const chunks = parseWebPChunks(bytes);
  const vp8x = chunks.find((c) => c.fourCC === 'VP8X');
  const hasVp8xAnim = Boolean(vp8x && vp8x.data.length >= 10 && (vp8x.data[0] & 0x02) !== 0);
  const hasAnim = chunks.some((c) => c.fourCC === 'ANIM');
  const hasAnmf = chunks.some((c) => c.fourCC === 'ANMF');

  if (hasVp8xAnim && hasAnim && hasAnmf) {
    validateWaWebpBinary(bytes, { expectAnimated: true });
    return bytes;
  }

  const animated = muxAnimatedWebp(
    [
      { webpBytes: bytes, durationMs: 125 },
      { webpBytes: bytes, durationMs: 125 }
    ],
    meta,
    512
  );
  validateAnimatedWebpBuffer(animated);
  return animated;
}

let sharedProgressiveScratch512 = null;

function getProgressiveScratch512() {
  if (typeof document === 'undefined') return null;
  if (!sharedProgressiveScratch512) {
    sharedProgressiveScratch512 = document.createElement('canvas');
    sharedProgressiveScratch512.width = 512;
    sharedProgressiveScratch512.height = 512;
  } else if (sharedProgressiveScratch512.width !== 512 || sharedProgressiveScratch512.height !== 512) {
    sharedProgressiveScratch512.width = 512;
    sharedProgressiveScratch512.height = 512;
  }
  const ctx = sharedProgressiveScratch512.getContext('2d', { alpha: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { canvas: sharedProgressiveScratch512, ctx };
}

function drawVisualLayersToContext(targetCtx, sourceMedia, options, targetSize, tSec) {
  const scale = targetSize / 512;
  const {
    cropMode = 'cover',
    bgStyle = 'solid',
    bgColor = '#111827',
    motionEffect = 'static',
    audioPulse = 0
  } = options;

  targetCtx.imageSmoothingEnabled = true;
  targetCtx.imageSmoothingQuality = 'high';
  targetCtx.clearRect(0, 0, targetSize, targetSize);

  if (sourceMedia) {
    const mediaW = sourceMedia.videoWidth || sourceMedia.naturalWidth || sourceMedia.width || 0;
    const mediaH = sourceMedia.videoHeight || sourceMedia.naturalHeight || sourceMedia.height || 0;
    if (mediaW > 0 && mediaH > 0) {
      if (cropMode === 'contain' && bgStyle === 'blur') {
        targetCtx.save();
        const fillScale = Math.max(targetSize / mediaW, targetSize / mediaH) * 1.12;
        const bgW = mediaW * fillScale;
        const bgH = mediaH * fillScale;
        targetCtx.filter = `blur(${Math.max(4, Math.round(18 * scale))}px) brightness(0.68)`;
        targetCtx.drawImage(sourceMedia, (targetSize - bgW) * 0.5, (targetSize - bgH) * 0.5, bgW, bgH);
        targetCtx.restore();
      } else if (bgStyle === 'solid') {
        targetCtx.fillStyle = bgColor;
        targetCtx.fillRect(0, 0, targetSize, targetSize);
      }

      const baseScale = cropMode === 'contain'
        ? Math.min(targetSize / mediaW, targetSize / mediaH)
        : Math.max(targetSize / mediaW, targetSize / mediaH);

      let extraScale = 1;
      let rotRad = 0;
      let tx = 0;
      let ty = 0;

      if (motionEffect === 'zoom') {
        extraScale = 1 + 0.08 * (0.5 - 0.5 * Math.cos(tSec * 2.0));
      } else if (motionEffect === 'bounce') {
        const pulse = Math.max(Math.abs(Math.sin(tSec * Math.PI * 2.4)) * 0.06, audioPulse * 0.09);
        extraScale = 1 + pulse;
        ty = -pulse * 36 * scale;
      } else if (motionEffect === 'wobble') {
        rotRad = Math.sin(tSec * 7.0) * 0.08;
        tx = Math.cos(tSec * 5.6) * 8 * scale;
        extraScale = 1.04;
      }

      const drawW = mediaW * baseScale * extraScale;
      const drawH = mediaH * baseScale * extraScale;

      targetCtx.save();
      targetCtx.translate(targetSize * 0.5 + tx, targetSize * 0.5 + ty);
      if (rotRad !== 0) targetCtx.rotate(rotRad);
      targetCtx.drawImage(sourceMedia, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      targetCtx.restore();
    }
  } else if (bgStyle === 'solid') {
    targetCtx.fillStyle = bgColor;
    targetCtx.fillRect(0, 0, targetSize, targetSize);
  }
}

/**
 * Renderer 1:1 dengan 2-step progressive downscale (512px -> target) untuk mengurangi aliasing.
 */
export function renderStickerCanvasFrame(ctx, sourceMedia, options = {}, tSec = 0) {
  if (!ctx) return;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const size = Math.max(64, Number(options.canvasSize) || ctx.canvas?.width || 512);
  const scale = size / 512;
  const {
    stickerText = '',
    textPosition = 'bottom',
    textSize = 46
  } = options;

  const mediaW = sourceMedia ? (sourceMedia.videoWidth || sourceMedia.naturalWidth || sourceMedia.width || 0) : 0;
  const mediaH = sourceMedia ? (sourceMedia.videoHeight || sourceMedia.naturalHeight || sourceMedia.height || 0) : 0;
  const minSourceDim = Math.min(mediaW, mediaH);
  const scratch = size < 512 && minSourceDim > 2 * size ? getProgressiveScratch512() : null;

  if (scratch) {
    drawVisualLayersToContext(scratch.ctx, sourceMedia, options, 512, tSec);
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(scratch.canvas, 0, 0, 512, 512, 0, 0, size, size);
  } else {
    drawVisualLayersToContext(ctx, sourceMedia, options, size, tSec);
  }

  const cleanText = String(stickerText || '').trim().toUpperCase();
  if (cleanText) {
    ctx.save();
    const lines = cleanText.split(/\r?\n/).slice(0, 2);
    const safeFontSize = Math.max(12, Math.round(Math.max(26, Math.min(68, Number(textSize) || 46)) * scale));
    ctx.font = `900 ${safeFontSize}px Impact, "Arial Black", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    const lineStep = safeFontSize * 1.12;
    let startY = size - 44 * scale - (lines.length - 1) * lineStep;
    if (textPosition === 'top') {
      startY = 46 * scale;
    } else if (textPosition === 'middle') {
      startY = size * 0.5 - ((lines.length - 1) * lineStep) * 0.5;
    }

    const outlineWidth = Math.max(3, Math.round(safeFontSize * 0.22));
    lines.forEach((line, idx) => {
      const y = startY + idx * lineStep;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
      ctx.shadowBlur = Math.max(2, Math.round(6 * scale));
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(1, Math.round(3 * scale));
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = outlineWidth;
      ctx.strokeText(line, size * 0.5, y, size - 32 * scale);

      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(line, size * 0.5, y, size - 32 * scale);
    });
    ctx.restore();
  }
}

async function waitOneAnimationFrame() {
  await new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

async function warmUpVideoDecoder(videoEl) {
  if (!videoEl || typeof videoEl.play !== 'function') return;
  const prevMuted = videoEl.muted;
  try {
    videoEl.muted = true;
    await videoEl.play().catch(() => {});
    await waitOneAnimationFrame();
  } finally {
    try {
      videoEl.pause();
    } catch {}
    videoEl.muted = prevMuted;
  }
}

/**
 * Periksa buffer RGBA 8x8 sampel: true jika seluruh sampel transparan (alpha=0) atau hitam murni.
 */
export function isPixelBufferBlankOrSolid(rgba, width, height) {
  if (!rgba || !rgba.length || width <= 0 || height <= 0) return true;
  const cols = Math.min(8, width);
  const rows = Math.min(8, height);
  let nonZeroAlphaCount = 0;
  let visibleColorCount = 0;

  for (let gy = 0; gy < rows; gy++) {
    const py = Math.min(height - 1, Math.floor(((gy + 0.5) / rows) * height));
    for (let gx = 0; gx < cols; gx++) {
      const px = Math.min(width - 1, Math.floor(((gx + 0.5) / cols) * width));
      const off = (py * width + px) * 4;
      const r = rgba[off] || 0;
      const g = rgba[off + 1] || 0;
      const b = rgba[off + 2] || 0;
      const a = rgba[off + 3] || 0;
      if (a > 0) {
        nonZeroAlphaCount++;
        if (r > 2 || g > 2 || b > 2) {
          visibleColorCount++;
        }
      }
    }
  }

  return nonZeroAlphaCount === 0 || visibleColorCount === 0;
}

/**
 * Periksa apakah kanvas staging transparan belum tergambar piksel video (transparan penuh atau hitam polos).
 */
export function isCanvasBlankOrSolid(ctx, w, h) {
  if (!ctx || w <= 0 || h <= 0) return true;
  try {
    const data = ctx.getImageData(0, 0, w, h).data;
    return isPixelBufferBlankOrSolid(data, w, h);
  } catch {
    return true;
  }
}

async function drawVideoFrameSafely(video, stageCanvas, stageCtx) {
  const sw = stageCanvas.width;
  const sh = stageCanvas.height;
  stageCtx.clearRect(0, 0, sw, sh);
  stageCtx.drawImage(video, 0, 0, sw, sh);
  if (!isCanvasBlankOrSolid(stageCtx, sw, sh)) {
    return true;
  }

  // Fallback 1: bypass bug SurfaceTexture Chromium Android lewat createImageBitmap(video)
  if (typeof createImageBitmap === 'function') {
    let bmp = null;
    try {
      bmp = await createImageBitmap(video);
      stageCtx.clearRect(0, 0, sw, sh);
      stageCtx.drawImage(bmp, 0, 0, sw, sh);
      if (!isCanvasBlankOrSolid(stageCtx, sw, sh)) {
        return true;
      }
    } catch {} finally {
      try {
        bmp?.close?.();
      } catch {}
    }
  }

  return false;
}

async function canvasToWebpBytes(canvas, quality) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
  if (!blob) throw new Error('Browser gagal mengekspor kanvas ke format WebP.');
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

async function seekVideoFast(videoEl, targetTime, timeoutMs = 1800) {
  if (Math.abs((videoEl.currentTime || 0) - targetTime) < 0.015) return;
  await new Promise((resolve) => {
    let done = false;
    let timer = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      videoEl.removeEventListener('seeked', finish);
      resolve();
    };
    videoEl.addEventListener('seeked', finish, { once: true });
    try {
      videoEl.currentTime = targetTime;
    } catch {
      finish();
      return;
    }
    timer = setTimeout(finish, timeoutMs);
  });
}

function disposeSnapshotItem(item) {
  if (!item) return;
  try {
    if (typeof item.drawable?.close === 'function') item.drawable.close();
    else if (item.drawable && 'width' in item.drawable) {
      item.drawable.width = 0;
      item.drawable.height = 0;
    }
    if (item.canvasSnap && 'width' in item.canvasSnap) {
      item.canvasSnap.width = 0;
      item.canvasSnap.height = 0;
    }
  } catch {}
}

async function snapshotCanvasToDrawable(sourceCanvas, size) {
  if (typeof createImageBitmap === 'function') {
    return await createImageBitmap(sourceCanvas);
  }
  const snap = document.createElement('canvas');
  snap.width = size;
  snap.height = size;
  const snapCtx = snap.getContext('2d', { alpha: true });
  snapCtx.imageSmoothingEnabled = true;
  snapCtx.imageSmoothingQuality = 'high';
  snapCtx.drawImage(sourceCanvas, 0, 0);
  return snap;
}

// Tangkap frame video via requestVideoFrameCallback pada playbackRate=1.0 lalu lengkapi gap/ujung via seek
async function captureConstantFrameRateVideo(
  video,
  targetSeekTimes,
  relTimes,
  clipStart,
  clipEnd,
  frameStepSec,
  masterSize,
  renderOptions,
  stageCanvas,
  stageCtx,
  masterCanvas,
  masterCtx,
  sampleCanvas,
  sampleCtx,
  onCaptureProgress
) {
  const supportsRVFC =
    typeof HTMLVideoElement !== 'undefined' &&
    typeof video?.requestVideoFrameCallback === 'function';
  if (!supportsRVFC || !Array.isArray(targetSeekTimes) || targetSeekTimes.length < 2) return null;

  const frameCount = targetSeekTimes.length;
  const clipDur = Math.max(0.5, clipEnd - clipStart);
  const stageW = stageCanvas.width;
  const stageH = stageCanvas.height;
  const slots = new Array(frameCount).fill(null);
  const prevRate = video.playbackRate || 1;
  const prevMuted = video.muted;
  const prevLoop = video.loop;
  let rvfcId = 0;
  let timeoutId = null;
  let validNonBlankFrames = 0;
  let drainChain = Promise.resolve();
  const pendingBitmaps = [];

  const cleanupAll = () => {
    for (const p of pendingBitmaps) {
      if (p) p.then((b) => b?.close?.()).catch(() => {});
    }
    for (let i = 0; i < slots.length; i++) {
      if (slots[i]) {
        disposeSnapshotItem(slots[i]);
        slots[i] = null;
      }
    }
  };

  try {
    await warmUpVideoDecoder(video);
    video.pause();
    video.muted = true;
    video.loop = false;
    await seekVideoFast(video, Math.max(0, clipStart - 0.02));

    // Wajib 1.0x agar decoder Android tidak melompati frame atau menghentikan ekor klip lebih cepat
    try {
      video.playbackRate = 1.0;
    } catch {}

    let nextIdx = 0;
    let capturedQueued = 0;

    await new Promise((resolve, reject) => {
      let finished = false;
      const cleanupCallbacks = () => {
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        video.removeEventListener('ended', handleEnded);
        if (rvfcId && typeof video.cancelVideoFrameCallback === 'function') {
          try {
            video.cancelVideoFrameCallback(rvfcId);
          } catch {}
          rvfcId = 0;
        }
      };

      const finish = (err = null) => {
        if (finished) return;
        finished = true;
        cleanupCallbacks();
        try {
          video.pause();
        } catch {}
        if (err) reject(err);
        else resolve();
      };

      const handleEnded = () => finish();
      video.addEventListener('ended', handleEnded);

      timeoutId = setTimeout(() => {
        finish();
      }, Math.ceil(clipDur * 2000 + 8000));

      const onFrame = (_now, metadata) => {
        if (finished) return;
        const mTime = Number.isFinite(metadata?.mediaTime) ? metadata.mediaTime : Number(video.currentTime) || 0;

        if (mTime < targetSeekTimes[0] - Math.max(0.05, frameStepSec)) {
          rvfcId = video.requestVideoFrameCallback(onFrame);
          return;
        }

        while (nextIdx + 1 < frameCount && mTime >= targetSeekTimes[nextIdx + 1] - frameStepSec * 0.4) {
          nextIdx++;
        }

        if (
          nextIdx < frameCount &&
          !slots[nextIdx] &&
          mTime >= targetSeekTimes[nextIdx] - Math.min(0.03, frameStepSec * 0.55)
        ) {
          const slotIndex = nextIdx;
          const relSec = relTimes[slotIndex];
          nextIdx++;
          capturedQueued++;

          try {
            if (typeof createImageBitmap === 'function') {
              const bmpPromise = createImageBitmap(video);
              pendingBitmaps.push(bmpPromise);
              drainChain = drainChain.then(async () => {
                const rawBmp = await bmpPromise;
                try {
                  sampleCtx.clearRect(0, 0, sampleCanvas.width, sampleCanvas.height);
                  sampleCtx.drawImage(rawBmp, 0, 0, sampleCanvas.width, sampleCanvas.height);
                  if (!isCanvasBlankOrSolid(sampleCtx, sampleCanvas.width, sampleCanvas.height)) {
                    validNonBlankFrames++;
                  }
                  renderStickerCanvasFrame(masterCtx, rawBmp, { ...renderOptions, canvasSize: masterSize }, relSec);
                  const drawable = await snapshotCanvasToDrawable(masterCanvas, masterSize);
                  slots[slotIndex] = { drawable };
                } finally {
                  try {
                    rawBmp.close();
                  } catch {}
                }
              });
            } else {
              const snap = document.createElement('canvas');
              snap.width = stageW;
              snap.height = stageH;
              const snapCtx = snap.getContext('2d', { alpha: true });
              snapCtx.imageSmoothingEnabled = true;
              snapCtx.imageSmoothingQuality = 'high';
              snapCtx.drawImage(video, 0, 0, stageW, stageH);
              drainChain = drainChain.then(async () => {
                try {
                  sampleCtx.clearRect(0, 0, sampleCanvas.width, sampleCanvas.height);
                  sampleCtx.drawImage(snap, 0, 0, sampleCanvas.width, sampleCanvas.height);
                  if (!isCanvasBlankOrSolid(sampleCtx, sampleCanvas.width, sampleCanvas.height)) {
                    validNonBlankFrames++;
                  }
                  renderStickerCanvasFrame(masterCtx, snap, { ...renderOptions, canvasSize: masterSize }, relSec);
                  const drawable = await snapshotCanvasToDrawable(masterCanvas, masterSize);
                  slots[slotIndex] = { drawable };
                } finally {
                  snap.width = 0;
                  snap.height = 0;
                }
              });
            }
            onCaptureProgress?.(Math.min(44, Math.round((capturedQueued / frameCount) * 44)));
          } catch (err) {
            finish(err);
            return;
          }
        }

        if (nextIdx >= frameCount || mTime >= clipEnd + 0.02 || video.ended) {
          finish();
          return;
        }

        rvfcId = video.requestVideoFrameCallback(onFrame);
      };

      rvfcId = video.requestVideoFrameCallback(onFrame);
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err) => finish(err));
      }
    });

    await drainChain;
    const filledCount = slots.filter(Boolean).length;
    if (filledCount < Math.ceil(frameCount * 0.9) || validNonBlankFrames === 0) {
      cleanupAll();
      return null;
    }

    // Lengkapi frame yang terlewat atau ujung klip yang belum terekam via sequential seek eksak
    for (let i = 0; i < frameCount; i++) {
      if (slots[i]) continue;
      await seekVideoFast(video, targetSeekTimes[i]);
      await waitOneAnimationFrame();
      const hasPixels = await drawVideoFrameSafely(video, stageCanvas, stageCtx);
      if (hasPixels) validNonBlankFrames++;
      renderStickerCanvasFrame(masterCtx, stageCanvas, { ...renderOptions, canvasSize: masterSize }, relTimes[i]);
      const drawable = await snapshotCanvasToDrawable(masterCanvas, masterSize);
      slots[i] = { drawable };
    }

    return { slots, validNonBlankCount: validNonBlankFrames };
  } catch {
    cleanupAll();
    return null;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    try {
      video.pause();
    } catch {}
    try {
      video.playbackRate = prevRate || 1.0;
    } catch {}
    video.muted = prevMuted;
    video.loop = prevLoop;
  }
}

function downsampleToTierFrames(masterItems, targetFps, clipDurMs, masterFps) {
  if (!masterItems || masterItems.length <= 2) return masterItems || [];
  const targetCount = Math.max(2, Math.ceil(clipDurMs / 140), Math.round((clipDurMs / 1000) * targetFps));
  const useAll = targetCount >= masterItems.length || targetFps >= masterFps;
  const count = useAll ? masterItems.length : targetCount;
  const durations = computeZeroDriftDurations(count, clipDurMs);
  const out = new Array(count);

  for (let i = 0; i < count; i++) {
    const srcIdx = useAll
      ? i
      : Math.min(masterItems.length - 1, Math.floor(((i + 0.5) * masterItems.length) / count));
    out[i] = {
      drawable: masterItems[srcIdx].drawable,
      durationMs: durations[i]
    };
  }
  return out;
}

/**
 * Render ulang setiap frame ke targetSize dengan 2-step progressive downscale serta Full-Frame ANMF.
 */
async function reencodeFramesToSize(
  tierItems,
  targetSize,
  quality,
  { packMeta, tierCanvas, progressiveCanvas, masterSize }
) {
  tierCanvas.width = targetSize;
  tierCanvas.height = targetSize;
  const tierCtx = tierCanvas.getContext('2d', { alpha: true });
  tierCtx.imageSmoothingEnabled = true;
  tierCtx.imageSmoothingQuality = 'high';

  const needTwoStep = masterSize > 2 * targetSize && Boolean(progressiveCanvas);
  let midSize = 0;
  let midCtx = null;
  if (needTwoStep) {
    midSize = Math.min(512, Math.max(targetSize * 2, Math.round((masterSize + targetSize) * 0.5)));
    progressiveCanvas.width = midSize;
    progressiveCanvas.height = midSize;
    midCtx = progressiveCanvas.getContext('2d', { alpha: true });
    midCtx.imageSmoothingEnabled = true;
    midCtx.imageSmoothingQuality = 'high';
  }

  const encodedFrames = [];
  for (let i = 0; i < tierItems.length; i++) {
    const item = tierItems[i];
    tierCtx.clearRect(0, 0, targetSize, targetSize);
    if (needTwoStep && midCtx) {
      midCtx.clearRect(0, 0, midSize, midSize);
      midCtx.drawImage(item.drawable, 0, 0, midSize, midSize);
      tierCtx.drawImage(progressiveCanvas, 0, 0, midSize, midSize, 0, 0, targetSize, targetSize);
    } else {
      tierCtx.drawImage(item.drawable, 0, 0, targetSize, targetSize);
    }
    const webpBytes = await canvasToWebpBytes(tierCanvas, quality);
    encodedFrames.push({
      webpBytes,
      durationMs: item.durationMs
    });
  }

  const muxed = muxAnimatedWebp(encodedFrames, packMeta, targetSize, { enforceAnimCap: false });
  return { muxed, encodedFrames };
}

/**
 * Buat Blob Stiker WebP 1:1 (Statis atau CFR Animated Full-Frame + Binary-Search Quality <= 470 KB)
 */
export async function buildWaWebpStickerBlob({
  sourceMedia,
  isAnimated = false,
  durationSec = 3,
  renderOptions = {},
  packMeta = {},
  onProgress
}) {
  const { isVideo: isVideoEl } = validateSourceMediaDimensions(sourceMedia);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d', { alpha: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 32;
  sampleCanvas.height = 32;
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

  const tierCanvas = document.createElement('canvas');
  const progressiveCanvas = document.createElement('canvas');
  const stageCanvas = document.createElement('canvas');
  let masterSnapshots = [];

  try {
    const needsAnim = Boolean(isAnimated && (isVideoEl || renderOptions.motionEffect !== 'static'));

    if (!needsAnim) {
      const staticQualities = [0.85, 0.72, 0.58, 0.44, 0.30, 0.20];
      let bestStaticBytes = null;
      for (let i = 0; i < staticQualities.length; i++) {
        renderStickerCanvasFrame(ctx, sourceMedia, renderOptions, 0);
        const rawBytes = await canvasToWebpBytes(canvas, staticQualities[i]);
        const finalBytes = injectExifIntoStaticWebp(rawBytes, packMeta);
        bestStaticBytes = finalBytes;
        if (finalBytes.byteLength <= 100 * 1024) break;
      }
      validateWaWebpBinary(bestStaticBytes, { expectAnimated: false, enforceStaticCap: true });
      onProgress?.(100);
      return new Blob([bestStaticBytes], { type: 'image/webp' });
    }

    const rawStart = Math.max(0, Number(renderOptions.videoStartSec ?? 0));
    const rawEnd = Number(renderOptions.videoEndSec ?? 0);
    const maxAllowedDur = isVideoEl ? MAX_VIDEO_CLIP_SEC : 8;
    const clipDur = rawEnd > rawStart
      ? Math.max(0.5, Math.min(maxAllowedDur, rawEnd - rawStart))
      : Math.max(0.5, Math.min(maxAllowedDur, Number(durationSec) || 3));
    const clipDurMs = Math.round(clipDur * 1000);
    const videoTotalDur = isVideoEl && Number.isFinite(sourceMedia.duration) && sourceMedia.duration > 0
      ? sourceMedia.duration
      : clipDur;
    const seekBase = Math.min(Math.max(0, videoTotalDur - 0.1), rawStart);

    const compressSchedule = selectVideoCompressPasses(clipDur);
    const pass1 = compressSchedule[0];
    const pass1Plan = computePassFramePlan(clipDur, pass1);
    const frameCount = pass1Plan.frameCount;
    const frameStepSec = pass1Plan.frameStepSec;

    const srcW = Math.max(2, sourceMedia.videoWidth || sourceMedia.naturalWidth || pass1.size);
    const srcH = Math.max(2, sourceMedia.videoHeight || sourceMedia.naturalHeight || pass1.size);
    const stageScale = Math.min(
      1,
      Math.max(512, pass1.size * 2) / Math.max(2, Math.min(srcW, srcH)),
      1280 / Math.max(srcW, srcH)
    );
    const stageW = Math.max(16, Math.round(srcW * stageScale));
    const stageH = Math.max(16, Math.round(srcH * stageScale));
    stageCanvas.width = stageW;
    stageCanvas.height = stageH;
    const stageCtx = stageCanvas.getContext('2d', { alpha: true, willReadFrequently: true });
    stageCtx.imageSmoothingEnabled = true;
    stageCtx.imageSmoothingQuality = 'high';

    canvas.width = pass1.size;
    canvas.height = pass1.size;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const relTimes = new Array(frameCount);
    const targetSeekTimes = new Array(frameCount);
    for (let i = 0; i < frameCount; i++) {
      const tRel = (i + 0.5) * frameStepSec;
      relTimes[i] = tRel;
      targetSeekTimes[i] = videoTotalDur > 0.08
        ? Math.min(Math.max(0, videoTotalDur - 0.025), (seekBase + (tRel % videoTotalDur)) % videoTotalDur)
        : 0;
    }

    let validNonBlankCount = 0;
    if (isVideoEl && seekBase + clipDur <= videoTotalDur + 0.08) {
      const rvfcResult = await captureConstantFrameRateVideo(
        sourceMedia,
        targetSeekTimes,
        relTimes,
        seekBase,
        Math.min(videoTotalDur, seekBase + clipDur),
        frameStepSec,
        pass1.size,
        renderOptions,
        stageCanvas,
        stageCtx,
        canvas,
        ctx,
        sampleCanvas,
        sampleCtx,
        onProgress
      );
      if (rvfcResult && rvfcResult.slots?.length === frameCount) {
        masterSnapshots = rvfcResult.slots;
        validNonBlankCount = rvfcResult.validNonBlankCount;
      }
    }

    // Fallback sequential seek pada titik tengah t_i bila rVFC gagal atau video di-loop ulang
    if (masterSnapshots.length !== frameCount || (isVideoEl && validNonBlankCount === 0)) {
      for (const sItem of masterSnapshots) disposeSnapshotItem(sItem);
      masterSnapshots = [];
      validNonBlankCount = 0;

      if (isVideoEl) {
        try {
          sourceMedia.playbackRate = 1.0;
        } catch {}
        await warmUpVideoDecoder(sourceMedia);
      }

      for (let i = 0; i < frameCount; i++) {
        let frameSource = sourceMedia;
        if (isVideoEl) {
          await seekVideoFast(sourceMedia, targetSeekTimes[i]);
          await waitOneAnimationFrame();
          const hasImagePixels = await drawVideoFrameSafely(sourceMedia, stageCanvas, stageCtx);
          if (hasImagePixels) validNonBlankCount++;
          frameSource = stageCanvas;
        } else {
          validNonBlankCount++;
        }

        renderStickerCanvasFrame(ctx, frameSource, { ...renderOptions, canvasSize: pass1.size }, relTimes[i]);
        const drawable = await snapshotCanvasToDrawable(canvas, pass1.size);
        masterSnapshots.push({ drawable });
        onProgress?.(Math.min(48, Math.round(((i + 1) / frameCount) * 48)));
      }
    }

    // Hard Guard: gagalkan jika 100% frame video kosong/hitam polos
    if (isVideoEl && validNonBlankCount === 0) {
      throw new Error(
        'Gagal membaca gambar video di perangkat ini (kemungkinan codec HEVC/10-bit HDR tidak didukung browser HP atau memori decoder penuh). Coba kompres ulang video ke MP4 H.264 standar atau tutup tab lain lalu coba lagi.'
      );
    }

    const uniformMasterDurations = computeZeroDriftDurations(masterSnapshots.length, clipDurMs);
    masterSnapshots = masterSnapshots.map((item, idx) => ({
      drawable: item.drawable,
      durationMs: uniformMasterDurations[idx]
    }));

    let finalMuxed = null;
    let lastAttemptFrames = null;
    let lastAttemptSize = pass1.size;
    const qFloor = 0.22;
    const qCeil = 0.80;
    const sweetSpotMin = 445 * 1024;
    const sweetSpotMax = 468 * 1024;

    for (let tIdx = 0; tIdx < compressSchedule.length; tIdx++) {
      const tier = compressSchedule[tIdx];
      const tierItems = downsampleToTierFrames(masterSnapshots, tier.fps, clipDurMs, pass1Plan.fps);

      const lowProbe = await reencodeFramesToSize(tierItems, tier.size, qFloor, {
        packMeta,
        tierCanvas,
        progressiveCanvas,
        masterSize: pass1.size
      });
      lastAttemptFrames = lowProbe.encodedFrames;
      lastAttemptSize = tier.size;

      if (lowProbe.muxed.byteLength > MAX_ANIMATED_WEBP_BYTES) {
        onProgress?.(Math.min(92, 50 + (tIdx + 1) * 10));
        continue;
      }

      let bestMuxed = lowProbe.muxed;
      let lo = qFloor;
      let hi = qCeil;

      for (let iter = 0; iter < 5; iter++) {
        if (bestMuxed.byteLength >= sweetSpotMin && bestMuxed.byteLength <= sweetSpotMax) break;
        if (hi - lo < 0.015) break;
        const mid = Number(((lo + hi) * 0.5).toFixed(3));
        const probe = await reencodeFramesToSize(tierItems, tier.size, mid, {
          packMeta,
          tierCanvas,
          progressiveCanvas,
          masterSize: pass1.size
        });
        if (probe.muxed.byteLength <= MAX_ANIMATED_WEBP_BYTES) {
          bestMuxed = probe.muxed;
          lo = mid;
        } else {
          hi = mid;
        }
      }

      finalMuxed = bestMuxed;
      onProgress?.(96);
      break;
    }

    if (!finalMuxed) {
      const lastTier = compressSchedule[compressSchedule.length - 1];
      const lastItems = downsampleToTierFrames(masterSnapshots, lastTier.fps, clipDurMs, pass1Plan.fps);
      const emergencyLow = await reencodeFramesToSize(lastItems, lastTier.size, 0.16, {
        packMeta,
        tierCanvas,
        progressiveCanvas,
        masterSize: pass1.size
      });
      if (emergencyLow.muxed.byteLength <= MAX_ANIMATED_WEBP_BYTES) {
        finalMuxed = emergencyLow.muxed;
      } else {
        finalMuxed = trimTailFramesWithinLimit(
          emergencyLow.encodedFrames || lastAttemptFrames,
          packMeta,
          lastTier.size || lastAttemptSize,
          MAX_ANIMATED_WEBP_BYTES
        );
      }
    }

    validateAnimatedWebpBuffer(finalMuxed);
    onProgress?.(100);
    return new Blob([finalMuxed], { type: 'image/webp' });
  } finally {
    for (const item of masterSnapshots) {
      disposeSnapshotItem(item);
    }
    masterSnapshots = [];
    try {
      canvas.width = 0;
      canvas.height = 0;
      sampleCanvas.width = 0;
      sampleCanvas.height = 0;
      tierCanvas.width = 0;
      tierCanvas.height = 0;
      progressiveCanvas.width = 0;
      progressiveCanvas.height = 0;
      stageCanvas.width = 0;
      stageCanvas.height = 0;
    } catch {}
  }
}

function sanitizeVideoMeta(meta) {
  if (!meta || !meta.decoderConfig) return meta;
  const dc = meta.decoderConfig;
  const rawCs = dc.colorSpace;
  if (rawCs === null || typeof rawCs !== 'object') {
    const { colorSpace: _omit, ...restDc } = dc;
    return { ...meta, decoderConfig: restDc };
  }
  const safeCs = {
    primaries: rawCs.primaries || 'bt709',
    transfer: rawCs.transfer || 'bt709',
    matrix: rawCs.matrix || 'bt709',
    fullRange: typeof rawCs.fullRange === 'boolean' ? rawCs.fullRange : false
  };
  return { ...meta, decoderConfig: { ...dc, colorSpace: safeCs } };
}

/**
 * Kompositor Kontainer Audio+Visual 512x512 Ringan (Untuk jalur muxed apabila blueprint membutuhkan MP4)
 */
export async function composeMuxedStickerContainer({
  sourceMedia,
  trimmedAudioBuffer,
  renderOptions = {},
  onProgress
}) {
  const { isVideo: isVideoEl } = validateSourceMediaDimensions(sourceMedia);
  if (!trimmedAudioBuffer) throw new Error('Audio potongan belum tersedia.');
  if (typeof window.VideoEncoder !== 'function' || typeof window.AudioEncoder !== 'function') {
    throw new Error('WebCodecs encoder belum tersedia di browser ini.');
  }

  const durSec = Math.max(0.5, Math.min(15, trimmedAudioBuffer.duration));
  const fps = 24;
  const bitrate = Math.max(200_000, Math.min(600_000, Math.floor((1.2 * 1024 * 1024 * 8) / durSec) - 96_000));
  const channels = Math.min(2, Math.max(1, trimmedAudioBuffer.numberOfChannels));

  const vSupport = await window.VideoEncoder.isConfigSupported({
    codec: 'avc1.42001f',
    width: 512,
    height: 512,
    bitrate,
    framerate: fps,
    avc: { format: 'avc' }
  });
  const aSupport = await window.AudioEncoder.isConfigSupported({
    codec: 'mp4a.40.2',
    sampleRate: trimmedAudioBuffer.sampleRate,
    numberOfChannels: channels,
    bitrate: 96000
  });
  if (!vSupport?.supported || !aSupport?.supported) {
    throw new Error('Perangkat tidak mendukung encoder H.264/AAC.');
  }

  const target = new Mp4ArrayBufferTarget();
  const muxer = new Mp4Muxer({
    target,
    video: { codec: 'avc', width: 512, height: 512 },
    audio: { codec: 'aac', numberOfChannels: channels, sampleRate: trimmedAudioBuffer.sampleRate },
    fastStart: 'in-memory'
  });

  let videoEncoder = null;
  let audioEncoder = null;

  try {
    videoEncoder = new window.VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, sanitizeVideoMeta(meta)),
      error: () => {}
    });
    videoEncoder.configure(vSupport.config);

    audioEncoder = new window.AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: () => {}
    });
    audioEncoder.configure(aSupport.config);

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d', { alpha: false });
    const totalFrames = Math.max(1, Math.round(durSec * fps));
    const frameUs = Math.round(1_000_000 / fps);
    const srcDur = isVideoEl && Number.isFinite(sourceMedia.duration) && sourceMedia.duration > 0 ? sourceMedia.duration : durSec;

    for (let i = 0; i < totalFrames; i++) {
      const tSec = i / fps;
      if (isVideoEl) {
        await new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (!done) {
              done = true;
              sourceMedia.removeEventListener('seeked', finish);
              resolve();
            }
          };
          sourceMedia.addEventListener('seeked', finish, { once: true });
          sourceMedia.currentTime = tSec % srcDur;
          setTimeout(finish, 140);
        });
      }
      renderStickerCanvasFrame(ctx, sourceMedia, { ...renderOptions, bgStyle: 'solid' }, tSec);
      const frame = new window.VideoFrame(canvas, { timestamp: Math.round(tSec * 1_000_000), duration: frameUs });
      try {
        videoEncoder.encode(frame, { keyFrame: i % 48 === 0 });
      } finally {
        frame.close();
      }
      if (i % 6 === 0) onProgress?.(Math.min(85, Math.round((i / totalFrames) * 80)));
    }

    const chData = [];
    for (let c = 0; c < channels; c++) {
      chData.push(trimmedAudioBuffer.getChannelData(Math.min(c, trimmedAudioBuffer.numberOfChannels - 1)));
    }
    const totalSamples = trimmedAudioBuffer.length;
    for (let off = 0; off < totalSamples; off += 1024) {
      const count = Math.min(1024, totalSamples - off);
      const planar = new Float32Array(count * channels);
      for (let c = 0; c < channels; c++) planar.set(chData[c].subarray(off, off + count), c * count);
      const ad = new window.AudioData({
        format: 'f32-planar',
        sampleRate: trimmedAudioBuffer.sampleRate,
        numberOfFrames: count,
        numberOfChannels: channels,
        timestamp: Math.round((off / trimmedAudioBuffer.sampleRate) * 1_000_000),
        data: planar
      });
      try {
        audioEncoder.encode(ad);
      } finally {
        ad.close();
      }
    }

    await videoEncoder.flush();
    await audioEncoder.flush();
    muxer.finalize();
    onProgress?.(100);

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    if (blob.size <= 200 || blob.size > MAX_SAFE_MP4_BYTES) {
      throw new Error('Kontainer stiker melebihi batas 1.5 MB atau kosong.');
    }
    return blob;
  } finally {
    try { videoEncoder?.close?.(); } catch {}
    try { audioEncoder?.close?.(); } catch {}
  }
}

export function arrayBufferToBase64(bufferOrView) {
  if (!bufferOrView) return '';
  const bytes =
    bufferOrView instanceof Uint8Array
      ? bufferOrView
      : ArrayBuffer.isView(bufferOrView)
        ? new Uint8Array(bufferOrView.buffer, bufferOrView.byteOffset, bufferOrView.byteLength)
        : new Uint8Array(bufferOrView);
  if (bytes.byteLength === 0) return '';

  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function blobToBase64Local(blob) {
  if (blob && typeof blob.arrayBuffer === 'function') {
    return arrayBufferToBase64(await blob.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx !== -1 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca berkas ke base64.'));
    reader.readAsDataURL(blob);
  });
}

function mountOffscreenVideoElement(srcUrl) {
  const videoEl = document.createElement('video');
  videoEl.muted = true;
  videoEl.defaultMuted = true;
  videoEl.playsInline = true;
  videoEl.setAttribute('playsinline', '');
  videoEl.setAttribute('webkit-playsinline', '');
  videoEl.crossOrigin = 'anonymous';
  videoEl.preload = 'auto';

  // Wajib di dalam viewport (bukan -9999px) agar GPU compositor Chromium Android tidak men-cull SurfaceTexture
  Object.assign(videoEl.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    width: '32px',
    height: '32px',
    opacity: '0.01',
    pointerEvents: 'none',
    zIndex: '-1',
    objectFit: 'cover'
  });

  if (typeof document !== 'undefined' && document.body) {
    document.body.appendChild(videoEl);
  }
  videoEl.src = srcUrl;
  try {
    videoEl.load();
  } catch {}
  return videoEl;
}

function buildVideoDecodeError(videoEl, fileName) {
  const code = videoEl?.error?.code;
  if (code === 3 || code === 4) {
    const err = new Error(
      'Format codec video ini (kemungkinan HEVC/H.265) tidak didukung browser HP Anda. Coba kompres/re-save ke MP4 H.264 standar.'
    );
    err.isCodecError = true;
    return err;
  }
  return new Error(`Browser gagal memuat video: ${fileName}`);
}

function waitForVideoReady(videoEl, fileName, timeoutMs = 12000) {
  if (videoEl.readyState >= 2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      videoEl.removeEventListener('loadeddata', onReady);
      videoEl.removeEventListener('canplay', onReady);
      videoEl.removeEventListener('error', onErr);
      clearTimeout(timer);
    };
    const onReady = () => {
      if (settled || videoEl.readyState < 2) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onErr = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(buildVideoDecodeError(videoEl, fileName));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      if (videoEl.readyState >= 2) {
        resolve();
      } else {
        reject(new Error(`Waktu muat video habis: ${fileName}`));
      }
    }, timeoutMs);

    videoEl.addEventListener('loadeddata', onReady);
    videoEl.addEventListener('canplay', onReady);
    videoEl.addEventListener('error', onErr);
  });
}

/**
 * Muat video secara aman di DOM off-screen + retry klon Blob RAM bila File handle Android expired.
 */
export async function loadVideoElementSafely(fileOrBlob) {
  if (!fileOrBlob) throw new Error('Berkas video belum dipilih.');
  const fileName = fileOrBlob.name || 'video.mp4';
  const tryLoadFromSource = async (blobSrc) => {
    const objectUrl = URL.createObjectURL(blobSrc);
    const videoEl = mountOffscreenVideoElement(objectUrl);
    try {
      await waitForVideoReady(videoEl, fileName, 12000);
      await warmUpVideoDecoder(videoEl);
      validateSourceMediaDimensions(videoEl);
      return { mediaEl: videoEl, objectUrl, isVideo: true };
    } catch (err) {
      releaseMediaElement(videoEl, objectUrl);
      throw err;
    }
  };

  try {
    return await tryLoadFromSource(fileOrBlob);
  } catch (firstErr) {
    try {
      const ab = await fileOrBlob.arrayBuffer();
      const freshBlob = new Blob([ab], { type: fileOrBlob.type || 'video/mp4' });
      return await tryLoadFromSource(freshBlob);
    } catch (retryErr) {
      if (retryErr?.isCodecError) throw retryErr;
      if (firstErr?.isCodecError) throw firstErr;
      throw retryErr || firstErr;
    }
  }
}

export async function loadMediaElementFromFile(file) {
  if (!file) throw new Error('Berkas visual belum dipilih.');
  const mime = String(file.type || '').toLowerCase();
  const isVideo = mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|3gp)$/i.test(file.name);

  if (isVideo) {
    return loadVideoElementSafely(file);
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const imgEl = new Image();
    imgEl.crossOrigin = 'anonymous';
    imgEl.src = objectUrl;
    await new Promise((resolve, reject) => {
      imgEl.onload = resolve;
      imgEl.onerror = () => reject(new Error(`Gagal memuat foto: ${file.name}`));
    });
    if (imgEl.decode) {
      await imgEl.decode().catch(() => {});
    }
    validateSourceMediaDimensions(imgEl);
    return { mediaEl: imgEl, objectUrl, isVideo: false };
  } catch (err) {
    try { URL.revokeObjectURL(objectUrl); } catch {}
    throw err;
  }
}

export function releaseMediaElement(mediaEl, objectUrl) {
  if (mediaEl) {
    try {
      if (typeof mediaEl.pause === 'function') mediaEl.pause();
      if (typeof mediaEl.removeAttribute === 'function') mediaEl.removeAttribute('src');
      if (typeof mediaEl.load === 'function') mediaEl.load();
      if (typeof mediaEl.remove === 'function') mediaEl.remove();
    } catch {}
  }
  if (objectUrl) {
    try { URL.revokeObjectURL(objectUrl); } catch {}
  }
}

export function createSquareThumbnailDataUrl(sourceMedia, renderOptions = {}) {
  const fullCanvas = document.createElement('canvas');
  const thumbCanvas = document.createElement('canvas');
  try {
    validateSourceMediaDimensions(sourceMedia);
    fullCanvas.width = 512;
    fullCanvas.height = 512;
    const fullCtx = fullCanvas.getContext('2d', { alpha: true });
    renderStickerCanvasFrame(fullCtx, sourceMedia, renderOptions, 0);

    thumbCanvas.width = 160;
    thumbCanvas.height = 160;
    const thumbCtx = thumbCanvas.getContext('2d', { alpha: true });
    thumbCtx.drawImage(fullCanvas, 0, 0, 160, 160);
    return thumbCanvas.toDataURL('image/webp', 0.72);
  } catch {
    return '';
  } finally {
    try {
      fullCanvas.width = 0;
      fullCanvas.height = 0;
      thumbCanvas.width = 0;
      thumbCanvas.height = 0;
    } catch {}
  }
}

async function composeViaMediaRecorderFallback({ sourceMedia, trimmedAudioBuffer, renderOptions, onProgress }) {
  if (typeof window.MediaRecorder !== 'function') {
    throw new Error('Browser tidak mendukung MediaRecorder maupun WebCodecs.');
  }
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) throw new Error('AudioContext tidak tersedia.');

  const durSec = Math.max(0.5, Math.min(12, trimmedAudioBuffer.duration));
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d', { alpha: false });

  const stream = canvas.captureStream(24);
  const audioCtx = new AudioCtx();
  const dest = audioCtx.createMediaStreamDestination();
  const srcNode = audioCtx.createBufferSource();
  srcNode.buffer = trimmedAudioBuffer;
  srcNode.connect(dest);

  const combined = new MediaStream([
    ...stream.getVideoTracks(),
    ...dest.stream.getAudioTracks()
  ]);

  const mimeType = window.MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
    ? 'video/webm;codecs=vp8,opus'
    : 'video/webm';

  let rafId = 0;
  let recorder = null;
  try {
    const chunks = [];
    recorder = new window.MediaRecorder(combined, { mimeType, videoBitsPerSecond: 450_000 });
    const donePromise = new Promise((resolve, reject) => {
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => resolve();
      recorder.onerror = (ev) => reject(ev?.error || new Error('MediaRecorder gagal.'));
    });

    if (audioCtx.state === 'suspended') await audioCtx.resume();
    recorder.start(200);
    srcNode.start(0);

    const startWall = performance.now();
    const isVideoEl = typeof HTMLVideoElement !== 'undefined' && sourceMedia instanceof HTMLVideoElement;
    if (isVideoEl) {
      try {
        sourceMedia.muted = true;
        sourceMedia.currentTime = 0;
        await sourceMedia.play();
      } catch {}
    }

    await new Promise((resolve) => {
      const step = () => {
        const elapsed = (performance.now() - startWall) / 1000;
        renderStickerCanvasFrame(ctx, sourceMedia, { ...renderOptions, bgStyle: 'solid' }, elapsed);
        onProgress?.(Math.min(92, Math.round((elapsed / durSec) * 90)));
        if (elapsed >= durSec) {
          resolve();
          return;
        }
        rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    });

    if (recorder.state === 'recording') recorder.stop();
    await donePromise;
    onProgress?.(100);
    return new Blob(chunks, { type: mimeType.split(';')[0] });
  } finally {
    if (rafId) cancelAnimationFrame(rafId);
    try { srcNode.stop(); } catch {}
    try { combined.getTracks().forEach((t) => t.stop()); } catch {}
    try { await audioCtx.close(); } catch {}
  }
}

/**
 * Tahap 1 Kompositor: Gabungkan Visual + Audio menjadi Video 512x512 Bersuara.
 */
export async function composeSoundVideoStage1({
  sourceMedia,
  trimmedAudioBuffer,
  renderOptions = {},
  onProgress
}) {
  try {
    const blob = await composeMuxedStickerContainer({
      sourceMedia,
      trimmedAudioBuffer,
      renderOptions,
      onProgress
    });
    return { blob, mimeType: 'video/mp4', ext: 'mp4', durationSec: trimmedAudioBuffer.duration };
  } catch {
    const blob = await composeViaMediaRecorderFallback({
      sourceMedia,
      trimmedAudioBuffer,
      renderOptions,
      onProgress
    });
    return { blob, mimeType: 'video/webm', ext: 'webm', durationSec: trimmedAudioBuffer.duration };
  }
}

/**
 * Bangkitkan 1 stiker WebP 512x512 polos tervalidasi (untuk Tes Stiker Polos E2EE vs Format).
 */
export async function createPlainTestStickerWebpBase64(packName = 'Kuro E2EE Test', publisher = 'Kuro Studio') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d', { alpha: true });

  ctx.fillStyle = '#fef08a';
  ctx.fillRect(24, 24, 464, 464);
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#000000';
  ctx.strokeRect(24, 24, 464, 464);
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 44px system-ui, -apple-system, sans-serif';
  ctx.fillText('KURO E2EE OK', 256, 224);
  ctx.font = '700 24px monospace';
  ctx.fillText('TEST STIKER WEBP', 256, 290);

  const rawBytes = await canvasToWebpBytes(canvas, 0.8);
  const withExif = injectExifIntoStaticWebp(rawBytes, { packName, publisher });
  validateWaWebpBinary(withExif, { expectAnimated: false, enforceStaticCap: true });
  return arrayBufferToBase64(withExif);
}

/**
 * Tahap 2 Kompositor: Siapkan paket Stiker WebP 512x512 + optional audio/muxed container siap kirim WA.
 */
export async function buildStickerSendPayload({ item, blueprint, reusableMediaEl = null, onProgress }) {
  let loaded = null;
  try {
    if (!item?.visualFile) {
      throw new Error('Berkas visual item antrean tidak tersedia.');
    }

    try {
      loaded = await loadMediaElementFromFile(item.visualFile);
    } catch (loadErr) {
      if (reusableMediaEl) {
        try {
          const { isVideo: isBorrowedVideo } = validateSourceMediaDimensions(reusableMediaEl);
          loaded = { mediaEl: reusableMediaEl, objectUrl: '', isVideo: isBorrowedVideo, isBorrowed: true };
        } catch {
          throw loadErr;
        }
      } else {
        throw loadErr;
      }
    }
    const { mediaEl, isVideo } = loaded;

    let audioBuf = item.audioBuffer || null;
    if (!audioBuf && item.audioFile) {
      audioBuf = await decodeMediaToAudioBuffer(item.audioFile);
    } else if (!audioBuf && isVideo) {
      audioBuf = await decodeMediaToAudioBuffer(item.visualFile);
    }

    const totalAudioDur = audioBuf ? audioBuf.duration : Number(item.totalDuration) || 5;
    const safeStart = Math.max(0, Number(item.startSec) || 0);
    const safeEnd = Math.max(safeStart + 0.2, Math.min(totalAudioDur, Number(item.endSec) || totalAudioDur));
    const durationSec = Math.max(0.5, Number((safeEnd - safeStart).toFixed(1)));

    const videoClipStart = Math.max(0, Number(item.videoStartSec ?? safeStart) || 0);
    const videoMaxDur = Number(item.videoDuration) || (isVideo && Number.isFinite(mediaEl?.duration) ? mediaEl.duration : durationSec);
    const rawVideoEnd = Number(item.videoEndSec ?? (isVideo ? Math.min(videoMaxDur, videoClipStart + durationSec) : durationSec));
    const videoClipEnd = Math.max(videoClipStart + 0.5, Math.min(Math.max(videoClipStart + 0.5, videoMaxDur), rawVideoEnd));

    const renderOptions = {
      cropMode: item.cropMode || 'cover',
      bgStyle: item.bgStyle || 'solid',
      bgColor: item.bgColor || '#111827',
      motionEffect: isVideo ? 'static' : item.motionEffect || 'static',
      stickerText: item.stickerText || '',
      textPosition: item.textPosition || 'bottom',
      textSize: Number(item.textSize) || 46,
      videoStartSec: videoClipStart,
      videoEndSec: videoClipEnd
    };

    const willAnimate = isVideo || renderOptions.motionEffect !== 'static';
    const packMeta = {
      packName: item.packName || 'Kuro Sound Sticker',
      publisher: item.packPublisher || 'Kuro Studio'
    };

    // Rakit WebP & encode audio secara paralel agar total waktu antrean cepat
    const encodeAudioPromise = audioBuf
      ? (async () => {
          const trimmedAudio = await renderTrimmedAudioBuffer(audioBuf, {
            startSec: safeStart,
            endSec: safeEnd,
            volume: item.volume ?? 1,
            fadeSmooth: item.fadeSmooth !== false
          });
          const enc = await encodeTrimmedAudio(trimmedAudio);
          if (!enc?.blob || enc.blob.size <= 100 || enc.blob.size > MAX_AUDIO_OGG_BYTES) {
            throw new Error('Gagal mengodekan trek suara atau ukuran audio melebihi batas aman 1.35 MB.');
          }
          return enc;
        })()
      : Promise.resolve(null);

    const [rawWebpBlob, encAudio] = await Promise.all([
      buildWaWebpStickerBlob({
        sourceMedia: mediaEl,
        isAnimated: willAnimate,
        durationSec: isVideo ? Math.min(MAX_VIDEO_CLIP_SEC, videoClipEnd - videoClipStart) : Math.min(8, durationSec),
        renderOptions,
        packMeta,
        onProgress: (p) => onProgress?.(Math.min(72, Math.round(p * 0.72)))
      }),
      encodeAudioPromise
    ]);

    let finalWebpBlob = rawWebpBlob;
    let finalIsAnimated = willAnimate;
    if (audioBuf && !willAnimate && rawWebpBlob) {
      try {
        const rawBytes = new Uint8Array(await rawWebpBlob.arrayBuffer());
        const animBytes = wrapStaticWebpToAnimatedWebp(rawBytes, packMeta);
        if (animBytes.length <= 480 * 1024) {
          finalWebpBlob = new Blob([animBytes], { type: 'image/webp' });
          finalIsAnimated = true;
        }
      } catch {}
    }

    if (!finalWebpBlob || finalWebpBlob.size <= 200 || finalWebpBlob.size > 1024 * 1024) {
      throw new Error('Ukuran stiker WebP tidak valid atau melebihi batas 1 MB.');
    }

    const stickerWebpBase64 = await blobToBase64Local(finalWebpBlob);
    let audioBase64;
    let audioMime;
    let audioM4aBase64;
    let audioOpusBase64 = '';
    let muxedMp4Base64;
    let muxedWebmBase64;
    let thumbnailJpegBase64;
    let thumbnailPngBase64;

    if (encAudio?.blob) {
      audioBase64 = await blobToBase64Local(encAudio.blob);
      audioMime = encAudio.mimeType || 'audio/mp4';
      if (encAudio.ext === 'ogg') audioOpusBase64 = audioBase64;
      else if (encAudio.ext === 'm4a') audioM4aBase64 = audioBase64;
    }

    const thumbCanvas = document.createElement('canvas');
    const pngCanvas = document.createElement('canvas');
    try {
      thumbCanvas.width = 256;
      thumbCanvas.height = 256;
      const thumbCtx = thumbCanvas.getContext('2d', { alpha: false });
      renderStickerCanvasFrame(thumbCtx, mediaEl, { ...renderOptions, bgStyle: 'solid' }, 0);
      const dataUrl = thumbCanvas.toDataURL('image/jpeg', 0.65);
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx !== -1) thumbnailJpegBase64 = dataUrl.slice(commaIdx + 1);

      for (const dim of [96, 64]) {
        pngCanvas.width = dim;
        pngCanvas.height = dim;
        const pngCtx = pngCanvas.getContext('2d', { alpha: true });
        renderStickerCanvasFrame(pngCtx, mediaEl, renderOptions, 0);
        const pngUrl = pngCanvas.toDataURL('image/png');
        const pIdx = pngUrl.indexOf(',');
        const b64 = pIdx !== -1 ? pngUrl.slice(pIdx + 1) : '';
        if (b64 && b64.length * 0.75 <= 15 * 1024) {
          thumbnailPngBase64 = b64;
          break;
        }
        if (!thumbnailPngBase64 && b64) thumbnailPngBase64 = b64;
      }
    } catch {} finally {
      try {
        thumbCanvas.width = 0;
        thumbCanvas.height = 0;
        pngCanvas.width = 0;
        pngCanvas.height = 0;
      } catch {}
    }

    onProgress?.(95);
    return {
      queueId: item.id,
      stickerWebpBase64,
      ...(audioBase64 ? { audioBase64, audioMime } : {}),
      ...(audioOpusBase64 ? { audioOpusBase64 } : {}),
      ...(audioM4aBase64 ? { audioM4aBase64 } : {}),
      ...(muxedMp4Base64 ? { muxedMp4Base64 } : {}),
      ...(muxedWebmBase64 ? { muxedWebmBase64 } : {}),
      ...(thumbnailJpegBase64 ? { thumbnailJpegBase64 } : {}),
      ...(thumbnailPngBase64 ? { thumbnailPngBase64 } : {}),
      stickerEmoji: '✨',
      durationSec,
      isAnimated: finalIsAnimated,
      width: 512,
      height: 512,
      packName: item.packName || 'Kuro Sound Sticker',
      packAuthor: item.packPublisher || 'Kuro Studio',
      blueprint: blueprint || undefined
    };
  } finally {
    if (loaded) {
      if (loaded.isBorrowed) {
        try {
          if (typeof loaded.mediaEl?.pause === 'function') loaded.mediaEl.pause();
        } catch {}
      } else {
        releaseMediaElement(loaded.mediaEl, loaded.objectUrl);
      }
    }
  }
}
