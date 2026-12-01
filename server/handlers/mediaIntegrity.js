import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

let cachedFfmpegLookupDone = false;
let cachedFfmpegPath = null;

/**
 * Locate ffmpeg once per process so serverless runtimes without ffmpeg skip quickly.
 */
export function findFfmpegBinary() {
  if (cachedFfmpegLookupDone) return cachedFfmpegPath;
  cachedFfmpegLookupDone = true;

  const candidates = [
    process.env.FFMPEG_PATH,
    'ffmpeg',
    'C:\\ffmpeg\\bin\\ffmpeg.exe',
    '/usr/bin/ffmpeg',
    '/usr/local/bin/ffmpeg'
  ].filter(Boolean);

  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const wingetBase = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
    try {
      if (fs.existsSync(wingetBase)) {
        const dirs = fs.readdirSync(wingetBase);
        for (const dir of dirs) {
          if (!dir.toLowerCase().includes('ffmpeg')) continue;
          const subPath = path.join(wingetBase, dir);
          const subEntries = fs.readdirSync(subPath);
          for (const sub of subEntries) {
            const binCandidate = path.join(subPath, sub, 'bin', 'ffmpeg.exe');
            if (fs.existsSync(binCandidate)) candidates.push(binCandidate);
          }
        }
      }
    } catch {}
  }

  for (const bin of candidates) {
    try {
      execFileSync(bin, ['-version'], { stdio: 'ignore', timeout: 2500 });
      cachedFfmpegPath = bin;
      return cachedFfmpegPath;
    } catch {}
  }

  cachedFfmpegPath = null;
  return null;
}

export function isValidMp3FrameAt(bytes, offset = 0) {
  if (!bytes || offset + 3 >= bytes.length) return false;
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return false;
  const versionBits = (b1 >> 3) & 0x03;
  const layerBits = (b1 >> 1) & 0x03;
  const bitrateIdx = (b2 >> 4) & 0x0f;
  const sampleRateIdx = (b2 >> 2) & 0x03;
  // Layer 01 is MPEG Layer III (MP3); ADTS AAC uses layer 00 and is excluded here.
  return versionBits !== 1 && layerBits === 1 && bitrateIdx !== 0x0f && sampleRateIdx !== 3;
}

export function sniffMediaSignature(input) {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
  if (buf.length < 4) {
    return { kind: 'unknown', ext: null, mime: null, isTrueMp3: false, isAudioContainer: false, isHtmlOrError: false, isMedia: false };
  }

  const headAscii = Buffer.from(buf.subarray(0, Math.min(buf.length, 256))).toString('utf8').trimStart().toLowerCase();
  if (
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<head') ||
    headAscii.startsWith('<body') ||
    headAscii.startsWith('<?xml') ||
    (headAscii.startsWith('{') && (headAscii.includes('"error"') || headAscii.includes('"message"')))
  ) {
    return { kind: 'html', ext: 'html', mime: 'text/html', isTrueMp3: false, isAudioContainer: false, isHtmlOrError: true, isMedia: false };
  }

  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    return { kind: 'mp3', ext: 'mp3', mime: 'audio/mpeg', isTrueMp3: true, isAudioContainer: true, isHtmlOrError: false, isMedia: true };
  }

  let scanOffset = 0;
  while (scanOffset < Math.min(buf.length - 4, 32) && buf[scanOffset] === 0x00) {
    scanOffset += 1;
  }
  if (
    (scanOffset + 3 < buf.length && buf[scanOffset] === 0x49 && buf[scanOffset + 1] === 0x44 && buf[scanOffset + 2] === 0x33) ||
    isValidMp3FrameAt(buf, scanOffset)
  ) {
    return { kind: 'mp3', ext: 'mp3', mime: 'audio/mpeg', isTrueMp3: true, isAudioContainer: true, isHtmlOrError: false, isMedia: true };
  }

  if (buf.length >= 12 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
    const brand = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]).toLowerCase();
    if (brand.startsWith('m4a')) {
      return { kind: 'm4a', ext: 'm4a', mime: 'audio/mp4', isTrueMp3: false, isAudioContainer: true, isHtmlOrError: false, isMedia: true };
    }
    return { kind: 'mp4', ext: 'mp4', mime: 'video/mp4', isTrueMp3: false, isAudioContainer: false, isHtmlOrError: false, isMedia: true };
  }

  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { kind: 'webm', ext: 'webm', mime: 'video/webm', isTrueMp3: false, isAudioContainer: false, isHtmlOrError: false, isMedia: true };
  }

  if (buf[0] === 0x4f && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) {
    return { kind: 'ogg', ext: 'ogg', mime: 'audio/ogg', isTrueMp3: false, isAudioContainer: true, isHtmlOrError: false, isMedia: true };
  }

  if (buf.length >= 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) {
    const fourcc = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]).toUpperCase();
    if (fourcc === 'WAVE') {
      return { kind: 'wav', ext: 'wav', mime: 'audio/wav', isTrueMp3: false, isAudioContainer: true, isHtmlOrError: false, isMedia: true };
    }
    if (fourcc === 'WEBP') {
      return { kind: 'webp', ext: 'webp', mime: 'image/webp', isTrueMp3: false, isAudioContainer: false, isHtmlOrError: false, isMedia: true };
    }
    if (fourcc === 'AVI ') {
      return { kind: 'avi', ext: 'avi', mime: 'video/x-msvideo', isTrueMp3: false, isAudioContainer: false, isHtmlOrError: false, isMedia: true };
    }
  }

  if (buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0) {
    return { kind: 'aac', ext: 'aac', mime: 'audio/aac', isTrueMp3: false, isAudioContainer: true, isHtmlOrError: false, isMedia: true };
  }

  if (buf[0] === 0x66 && buf[1] === 0x4c && buf[2] === 0x61 && buf[3] === 0x43) {
    return { kind: 'flac', ext: 'flac', mime: 'audio/flac', isTrueMp3: false, isAudioContainer: true, isHtmlOrError: false, isMedia: true };
  }

  if (buf[0] === 0x46 && buf[1] === 0x4c && buf[2] === 0x56) {
    return { kind: 'flv', ext: 'flv', mime: 'video/x-flv', isTrueMp3: false, isAudioContainer: false, isHtmlOrError: false, isMedia: true };
  }

  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { kind: 'image', ext: 'jpg', mime: 'image/jpeg', isTrueMp3: false, isAudioContainer: false, isHtmlOrError: false, isMedia: true };
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { kind: 'image', ext: 'png', mime: 'image/png', isTrueMp3: false, isAudioContainer: false, isHtmlOrError: false, isMedia: true };
  }
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { kind: 'gif', ext: 'gif', mime: 'image/gif', isTrueMp3: false, isAudioContainer: false, isHtmlOrError: false, isMedia: true };
  }

  return { kind: 'unknown', ext: null, mime: null, isTrueMp3: false, isAudioContainer: false, isHtmlOrError: false, isMedia: false };
}

export async function transcodeBufferToMp3(inputBuffer, inputExt = 'mp4', { timeoutMs = 60000 } = {}) {
  const ffmpegPath = findFfmpegBinary();
  if (!ffmpegPath) {
    return { ok: false, reason: 'NO_FFMPEG', buffer: null };
  }

  const uid = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const cleanExt = String(inputExt || 'mp4').replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'mp4';
  const inPath = path.join(os.tmpdir(), `kuro_in_${uid}.${cleanExt}`);
  const outPath = path.join(os.tmpdir(), `kuro_out_${uid}.mp3`);

  try {
    await fs.promises.writeFile(inPath, inputBuffer);
    await execFileAsync(
      ffmpegPath,
      [
        '-y',
        '-i', inPath,
        '-vn',
        '-map', '0:a:0',
        '-acodec', 'libmp3lame',
        '-ar', '44100',
        '-ac', '2',
        '-b:a', '192k',
        '-id3v2_version', '3',
        '-f', 'mp3',
        outPath
      ],
      { timeout: timeoutMs, windowsHide: true }
    );

    const outBuf = await fs.promises.readFile(outPath);
    const sig = sniffMediaSignature(outBuf);
    if (!sig.isTrueMp3 || outBuf.length < 4096) {
      return { ok: false, reason: 'INVALID_MP3_OUTPUT', buffer: null };
    }
    return { ok: true, reason: null, buffer: outBuf };
  } catch (err) {
    const msg = String(err?.stderr || err?.message || '');
    const noAudio = /does not contain any stream|matches no streams|Stream map .* matches no streams/i.test(msg);
    return {
      ok: false,
      reason: noAudio ? 'NO_AUDIO_STREAM' : 'FFMPEG_FAILED',
      message: noAudio ? 'Video sumber ini tidak memiliki trek suara (bisu asli).' : (err?.message || 'Konversi MP3 gagal.'),
      buffer: null
    };
  } finally {
    await Promise.allSettled([
      fs.promises.unlink(inPath),
      fs.promises.unlink(outPath)
    ]);
  }
}

export async function muxVideoAndAudioBuffers(videoBuffer, audioBuffer, { timeoutMs = 60000 } = {}) {
  const ffmpegPath = findFfmpegBinary();
  if (!ffmpegPath) {
    return { ok: false, reason: 'NO_FFMPEG', buffer: null };
  }

  const uid = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const vidPath = path.join(os.tmpdir(), `kuro_vid_${uid}.mp4`);
  const audPath = path.join(os.tmpdir(), `kuro_aud_${uid}.mp4`);
  const outPath = path.join(os.tmpdir(), `kuro_mux_${uid}.mp4`);

  try {
    await Promise.all([
      fs.promises.writeFile(vidPath, videoBuffer),
      fs.promises.writeFile(audPath, audioBuffer)
    ]);

    await execFileAsync(
      ffmpegPath,
      [
        '-y',
        '-i', vidPath,
        '-i', audPath,
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-c:v', 'copy',
        '-c:a', 'aac',
        '-b:a', '160k',
        '-movflags', '+faststart',
        '-shortest',
        outPath
      ],
      { timeout: timeoutMs, windowsHide: true }
    );

    const outBuf = await fs.promises.readFile(outPath);
    if (outBuf.length < 4096) {
      return { ok: false, reason: 'MUX_OUTPUT_TOO_SMALL', buffer: null };
    }
    return { ok: true, reason: null, buffer: outBuf };
  } catch (err) {
    return { ok: false, reason: 'MUX_FAILED', message: err?.message || 'Gagal menggabungkan video & audio.', buffer: null };
  } finally {
    await Promise.allSettled([
      fs.promises.unlink(vidPath),
      fs.promises.unlink(audPath),
      fs.promises.unlink(outPath)
    ]);
  }
}
