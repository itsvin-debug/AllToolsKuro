import { validateRequestSecurity } from '../../api/_security.js';
import { Readable } from 'node:stream';
import net from 'node:net';
import {
  findFfmpegBinary,
  sniffMediaSignature,
  transcodeBufferToMp3,
  muxVideoAndAudioBuffers
} from './mediaIntegrity.js';

const UA_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MAX_TRANSCODE_BYTES = 64 * 1024 * 1024;
const MIN_AV_BYTES = 4096;

const MIME_EXT_MAP = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-matroska': 'mkv',
  'video/x-msvideo': 'avi',
  'video/x-flv': 'flv',
  'video/3gpp': '3gp',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/webm': 'weba',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'application/pdf': 'pdf',
  'application/zip': 'zip'
};

function wrapNodeResponse(res) {
  if (typeof res.status === 'function' && typeof res.json === 'function' && typeof res.send === 'function') {
    return res;
  }
  const compat = Object.create(res);
  compat.setHeader = (...args) => res.setHeader(...args);
  compat.end = (...args) => res.end(...args);
  compat.write = (...args) => res.write(...args);
  compat.status = (code) => {
    res.statusCode = code;
    return compat;
  };
  compat.json = (payload) => {
    if (!res.headersSent) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(payload));
    return compat;
  };
  compat.send = (payload) => {
    res.end(payload);
    return compat;
  };
  return compat;
}

function isPrivateOrLoopback(hostname) {
  if (!hostname) return true;
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === 'localhost.localdomain' || h === 'ip6-localhost' || h === '::1') {
    return true;
  }
  if (net.isIPv4(h)) {
    const parts = h.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    return false;
  }
  if (net.isIPv6(h)) {
    return h === '::' || h === '::1' || /^fe80:/i.test(h) || /^(fc|fd)[0-9a-f]{2}:/i.test(h);
  }
  return false;
}

function sanitizeFilename(raw) {
  if (!raw || typeof raw !== 'string') return 'kuro-media';
  const cleaned = raw
    .replace(/[\r\n\t]/g, ' ')
    .replace(/[^\w.\-\s]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_-]+$/g, '')
    .slice(0, 180);
  return cleaned || 'kuro-media';
}

function replaceOrAppendExt(filename, ext) {
  if (!ext) return filename;
  const cleanExt = String(ext).replace(/[^a-z0-9]/gi, '').toLowerCase();
  if (!cleanExt) return filename;
  const dot = filename.lastIndexOf('.');
  if (dot > 0 && filename.length - dot - 1 <= 6) {
    return `${filename.slice(0, dot)}.${cleanExt}`;
  }
  return `${filename}.${cleanExt}`;
}

export function resolvePlatformReferer(platformHint = '', targetUrl = '') {
  const p = String(platformHint || '').toLowerCase();
  const u = String(targetUrl || '').toLowerCase();

  if (p.includes('tiktok') || /tikwm\.com/.test(u)) {
    return /tikwm\.com/.test(u) ? 'https://www.tikwm.com/' : 'https://www.tiktok.com/';
  }
  if (/tiktok|tikcdn|tiktokv|muscdn|ibytedtos|byteoversea|bytegecko/.test(u)) return 'https://www.tiktok.com/';
  if (p.includes('instagram') || /instagram|cdninstagram/.test(u)) return 'https://www.instagram.com/';
  if (p.includes('facebook') || /facebook|fbcdn|fb\.watch/.test(u)) return 'https://www.facebook.com/';
  if (p.includes('twitter') || p === 'x' || /twimg|twitter\.com|x\.com/.test(u)) return 'https://x.com/';
  if (p.includes('pinterest') || /pinterest|pinimg/.test(u)) return 'https://www.pinterest.com/';
  if (p.includes('youtube') || /googlevideo|youtube|ytimg/.test(u)) return 'https://www.youtube.com/';
  if (p.includes('threads') || /threads\.(?:net|com)/.test(u)) return 'https://www.threads.net/';
  if (p.includes('douyin') || /douyin|iesdouyin|zijieapi/.test(u)) return 'https://www.douyin.com/';
  if (p.includes('bilibili') || /bilibili|bilivideo|hdslb/.test(u)) return 'https://www.bilibili.com/';
  if (p.includes('pixiv') || /pximg|pixiv/.test(u)) return 'https://www.pixiv.net/';
  if (p.includes('reddit') || /reddit|redd\.it/.test(u)) return 'https://www.reddit.com/';
  if (p.includes('rednote') || /xiaohongshu|xhscdn/.test(u)) return 'https://www.xiaohongshu.com/';
  if (p.includes('capcut') || /capcut/.test(u)) return 'https://www.capcut.com/';
  if (p.includes('soundcloud') || /soundcloud|sndcdn/.test(u)) return 'https://soundcloud.com/';
  if (p.includes('bandcamp') || /bcbits|bandcamp/.test(u)) return 'https://bandcamp.com/';
  if (p.includes('spotify') || /scdn\.co|spotify/.test(u)) return 'https://open.spotify.com/';
  if (p.includes('apple') || /mzstatic|apple\.com/.test(u)) return 'https://music.apple.com/';
  if (p.includes('terabox') || /terabox|1024tera/.test(u)) return 'https://www.terabox.com/';
  if (/savenow\.to/.test(u)) return 'https://y2down.cc/';
  return null;
}

function safeDecodeOnce(rawUrl = '') {
  const trimmed = String(rawUrl || '').trim();
  if (/^https?%3A/i.test(trimmed)) {
    try {
      return decodeURIComponent(trimmed).trim();
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function validateExternalUrl(raw) {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return { ok: false, url: null, error: 'URL kosong.' };
  const target = raw.trim();
  if (!/^https?:\/\//i.test(target)) {
    return { ok: false, url: null, error: 'Hanya protokol http atau https yang diizinkan.' };
  }
  try {
    const parsed = new URL(target);
    if (isPrivateOrLoopback(parsed.hostname)) {
      return { ok: false, url: null, error: 'Akses ke alamat lokal atau jaringan privat ditolak.' };
    }
    return { ok: true, url: target, parsed };
  } catch {
    return { ok: false, url: null, error: 'Format URL tidak valid.' };
  }
}

function inferExtFromMeta(mimeType, urlPath) {
  if (mimeType) {
    const clean = mimeType.split(';')[0].trim().toLowerCase();
    if (MIME_EXT_MAP[clean]) return MIME_EXT_MAP[clean];
  }
  const m = (urlPath || '').split('?')[0].match(/\.([a-zA-Z0-9]{2,6})$/);
  return m ? m[1].toLowerCase() : null;
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) && Object.keys(req.body).length > 0) {
    return req.body;
  }
  if (Buffer.isBuffer(req.body)) {
    try {
      return JSON.parse(req.body.toString('utf8'));
    } catch {
      return {};
    }
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  if (typeof req.on !== 'function') return {};
  return new Promise((resolve) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 65536) {
        req.destroy?.();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

async function resolveSaveNowIfNeeded(targetUrl) {
  if (!targetUrl.includes('savenow.to/api/progress') && !targetUrl.includes('/api/progress?id=')) {
    return targetUrl;
  }
  for (let i = 0; i < 15; i++) {
    try {
      const r = await fetch(targetUrl, {
        headers: { 'User-Agent': UA_CHROME, 'Referer': 'https://y2down.cc/' },
        signal: AbortSignal.timeout(4000)
      });
      if (r.ok) {
        const data = await r.json();
        if (data?.download_url) return data.download_url;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 800));
  }
  return targetUrl;
}

async function fetchWithRetry(targetUrl, referer, rangeHeader, signal) {
  const stage1Headers = {
    'User-Agent': UA_CHROME,
    'Accept': '*/*',
    'Accept-Language': 'en-US,en;q=0.9'
  };
  if (referer) stage1Headers['Referer'] = referer;
  if (rangeHeader) stage1Headers['Range'] = rangeHeader;

  let res = await fetch(targetUrl, {
    method: 'GET',
    headers: stage1Headers,
    redirect: 'follow',
    signal
  });

  if (!res.ok && (res.status === 400 || res.status === 403 || res.status === 406)) {
    try { await res.body?.cancel?.(); } catch {}
    const cleanHeaders = { 'User-Agent': UA_CHROME };
    if (rangeHeader) cleanHeaders['Range'] = rangeHeader;
    res = await fetch(targetUrl, {
      method: 'GET',
      headers: cleanHeaders,
      redirect: 'follow',
      signal
    });
  }

  return res;
}

async function readHeadPrefix(upstream, minBytes = 1024) {
  if (!upstream.body || typeof upstream.body.getReader !== 'function') {
    const buf = Buffer.from(await upstream.arrayBuffer());
    return { head: buf, reader: null, done: true, extraChunks: [] };
  }
  const reader = upstream.body.getReader();
  const chunks = [];
  let total = 0;
  let done = false;

  while (total < minBytes) {
    const step = await reader.read();
    if (step.done) {
      done = true;
      break;
    }
    if (step.value && step.value.byteLength > 0) {
      chunks.push(Buffer.from(step.value));
      total += step.value.byteLength;
    }
  }

  return { head: Buffer.concat(chunks), reader, done };
}

async function drainReaderToBuffer(headBuf, reader, alreadyDone, maxBytes = MAX_TRANSCODE_BYTES) {
  if (headBuf.length > maxBytes) {
    try { await reader?.cancel?.(); } catch {}
    return { tooLarge: true, buffer: null };
  }
  if (alreadyDone || !reader) {
    return { tooLarge: false, buffer: headBuf };
  }

  const parts = [headBuf];
  let total = headBuf.length;
  while (true) {
    const step = await reader.read();
    if (step.done) break;
    if (step.value && step.value.byteLength > 0) {
      total += step.value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel?.(); } catch {}
        return { tooLarge: true, buffer: null };
      }
      parts.push(Buffer.from(step.value));
    }
  }
  return { tooLarge: false, buffer: Buffer.concat(parts) };
}

async function pipeReaderAfterHead(rawReq, res, headBuf, reader) {
  const nodeStream = Readable.from(
    (async function* () {
      if (headBuf && headBuf.length > 0) {
        yield headBuf;
      }
      while (reader) {
        const step = await reader.read();
        if (step.done) break;
        if (step.value && step.value.byteLength > 0) {
          yield step.value;
        }
      }
    })()
  );

  rawReq.on('close', () => {
    try { reader?.cancel?.().catch(() => {}); } catch {}
    try { nodeStream.destroy(); } catch {}
  });
  nodeStream.on('error', () => {
    try { res.end(); } catch {}
  });
  nodeStream.pipe(res);
}

export default async function handler(rawReq, rawRes) {
  const res = wrapNodeResponse(rawRes);
  if (!validateRequestSecurity(rawReq, res)) return;

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'Content-Length, Content-Disposition, Content-Type, X-File-Size, X-Audio-Mode, X-Upstream-Container'
  );

  if (rawReq.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (rawReq.method !== 'GET' && rawReq.method !== 'POST' && rawReq.method !== 'HEAD') {
    return res.status(405).json({ error: 'Method tidak diizinkan.' });
  }

  const body = rawReq.method === 'POST' ? await readJsonBody(rawReq) : {};
  const query = rawReq.query || {};

  const rawUrl = body.url || query.url;
  const rawFallbackUrl = body.fallbackUrl || query.fallbackUrl || '';
  const rawMuxAudioUrl = body.muxAudioUrl || query.muxAudioUrl || '';
  const rawFilename = body.filename || query.filename;
  const platformHint = body.platform || query.platform || '';
  const explicitReferer = body.referer || query.referer || '';
  const requestedFormat = String(body.format || query.format || '').trim().toLowerCase();
  const isStream = String(body.stream || query.stream || '') === 'true' || query.type === 'video' || query.type === 'audio';
  const wantsAudioMp3 =
    !isStream &&
    (requestedFormat === 'mp3' ||
      String(body.convertToMp3 || query.convertToMp3 || '') === '1' ||
      body.convertToMp3 === true ||
      /\.mp3$/i.test(String(rawFilename || '').trim()));

  const decodedPrimary = rawReq.method === 'POST' ? String(rawUrl || '').trim() : safeDecodeOnce(rawUrl);
  const primaryCheck = validateExternalUrl(decodedPrimary);
  if (!primaryCheck.ok) {
    return res.status(400).json({ error: primaryCheck.error });
  }

  const candidateUrls = [await resolveSaveNowIfNeeded(primaryCheck.url)];
  if (rawFallbackUrl && typeof rawFallbackUrl === 'string' && rawFallbackUrl.trim()) {
    const fbDecoded = rawReq.method === 'POST' ? rawFallbackUrl.trim() : safeDecodeOnce(rawFallbackUrl);
    const fbCheck = validateExternalUrl(fbDecoded);
    if (fbCheck.ok && !candidateUrls.includes(fbCheck.url)) {
      candidateUrls.push(await resolveSaveNowIfNeeded(fbCheck.url));
    }
  }

  let validatedMuxAudioUrl = null;
  if (rawMuxAudioUrl && typeof rawMuxAudioUrl === 'string' && !wantsAudioMp3 && !isStream) {
    const muxCheck = validateExternalUrl(safeDecodeOnce(rawMuxAudioUrl));
    if (muxCheck.ok) validatedMuxAudioUrl = muxCheck.url;
  }

  const baseName = sanitizeFilename(rawFilename || primaryCheck.parsed.pathname.split('/').pop() || 'kuro-media');

  if (rawReq.method === 'HEAD') {
    res.setHeader('Content-Type', wantsAudioMp3 ? 'audio/mpeg' : 'application/octet-stream');
    return res.status(200).end();
  }

  let selectedUpstream = null;
  let selectedHead = null;
  let selectedSig = null;
  let selectedReader = null;
  let selectedDone = false;
  let selectedUrl = candidateUrls[0];
  let lastErrorStatus = 502;
  let lastErrorMessage = 'CDN sumber mengembalikan respons tidak valid.';

  for (const targetCandidate of candidateUrls) {
    const urlValidation = validateExternalUrl(targetCandidate);
    if (!urlValidation.ok) continue;

    const referer = explicitReferer || resolvePlatformReferer(platformHint, targetCandidate);
    const ctrl = new AbortController();
    const timeoutId = setTimeout(() => ctrl.abort(), 28000);

    let upstream;
    try {
      upstream = await fetchWithRetry(targetCandidate, referer, isStream ? rawReq.headers['range'] : undefined, ctrl.signal);
    } catch (err) {
      clearTimeout(timeoutId);
      lastErrorStatus = err?.name === 'AbortError' ? 504 : 502;
      lastErrorMessage = err?.name === 'AbortError'
        ? 'Waktu tunggu habis saat mengambil berkas dari CDN sumber.'
        : `Gagal terhubung ke CDN sumber: ${err?.message || 'Koneksi terputus'}`;
      continue;
    }
    clearTimeout(timeoutId);

    if (upstream.url) {
      const redirCheck = validateExternalUrl(upstream.url);
      if (!redirCheck.ok) {
        try { await upstream.body?.cancel?.(); } catch {}
        lastErrorStatus = 403;
        lastErrorMessage = 'Tujuan redirect tidak diizinkan.';
        continue;
      }
    }

    if (!upstream.ok) {
      lastErrorStatus = upstream.status || 502;
      lastErrorMessage = lastErrorStatus === 403 || lastErrorStatus === 400 || lastErrorStatus === 410
        ? `Tautan CDN menolak atau kedaluwarsa (HTTP ${lastErrorStatus}). Silakan klik Proses Ulang.`
        : `CDN sumber mengembalikan error HTTP ${lastErrorStatus}.`;
      try { await upstream.body?.cancel?.(); } catch {}
      continue;
    }

    const upstreamCT = (upstream.headers.get('content-type') || '').toLowerCase();
    if (upstreamCT.includes('text/html')) {
      try { await upstream.body?.cancel?.(); } catch {}
      lastErrorStatus = 502;
      lastErrorMessage = 'CDN mengembalikan halaman HTML, bukan berkas media.';
      continue;
    }

    const { head, reader, done } = await readHeadPrefix(upstream, 4096);
    const sig = sniffMediaSignature(head);
    if (sig.isHtmlOrError) {
      try { await reader?.cancel?.(); } catch {}
      lastErrorStatus = 502;
      lastErrorMessage = 'Berkas upstream berisi HTML error/kedaluwarsa, bukan media valid.';
      continue;
    }

    const isAvTarget = wantsAudioMp3 || query.type === 'video' || query.type === 'audio' || /\.(mp3|mp4|m4a|webm)$/i.test(baseName);
    if (done && isAvTarget && head.length < MIN_AV_BYTES && upstream.status !== 206) {
      lastErrorStatus = 502;
      lastErrorMessage = `Ukuran berkas terlalu kecil (${head.length} byte) dan bukan media valid.`;
      continue;
    }

    selectedUpstream = upstream;
    selectedHead = head;
    selectedSig = sig;
    selectedReader = reader;
    selectedDone = done;
    selectedUrl = targetCandidate;
    break;
  }

  if (!selectedUpstream || !selectedHead) {
    return res.status(lastErrorStatus).json({ error: lastErrorMessage });
  }

  const upstreamCT = (selectedUpstream.headers.get('content-type') || '').toLowerCase();

  // Mode khusus Audio MP3: konversi di backend via FFmpeg jika tersedia, atau kirim jujur agar diekstrak di browser.
  if (wantsAudioMp3) {
    if (selectedSig.isTrueMp3) {
      const mp3Filename = replaceOrAppendExt(baseName, 'mp3');
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('X-Audio-Mode', 'direct-mp3');
      res.setHeader('X-Upstream-Container', 'mp3');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${mp3Filename}"; filename*=UTF-8''${encodeURIComponent(mp3Filename)}`
      );
      const cl = selectedUpstream.headers.get('content-length');
      if (cl) {
        res.setHeader('Content-Length', cl);
        res.setHeader('X-File-Size', cl);
      }

      if (selectedDone || !selectedReader) {
        return res.status(200).send(selectedHead);
      }
      await pipeReaderAfterHead(rawReq, res, selectedHead, selectedReader);
      return;
    }

    const ffmpegBin = findFfmpegBinary();
    const drained = await drainReaderToBuffer(selectedHead, selectedReader, selectedDone, MAX_TRANSCODE_BYTES);

    if (ffmpegBin && !drained.tooLarge && drained.buffer) {
      const containerExt = selectedSig.ext || inferExtFromMeta(upstreamCT, selectedUrl) || 'mp4';
      const transcoded = await transcodeBufferToMp3(drained.buffer, containerExt);
      if (transcoded.ok && transcoded.buffer) {
        const mp3Filename = replaceOrAppendExt(baseName, 'mp3');
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('X-Audio-Mode', 'ffmpeg-mp3');
        res.setHeader('X-Upstream-Container', containerExt);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Length', String(transcoded.buffer.length));
        res.setHeader('X-File-Size', String(transcoded.buffer.length));
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${mp3Filename}"; filename*=UTF-8''${encodeURIComponent(mp3Filename)}`
        );
        return res.status(200).send(transcoded.buffer);
      }
      if (transcoded.reason === 'NO_AUDIO_STREAM') {
        return res.status(422).json({
          error: transcoded.message || 'Video sumber tidak memiliki trek suara.',
          code: 'NO_AUDIO_STREAM'
        });
      }
    }

    // Serverless (tanpa FFmpeg): kirim dengan ekstensi & MIME jujur (TIDAK pernah melabeli MP4/WebM sebagai .mp3).
    if (!drained.tooLarge && drained.buffer) {
      const honestExt = selectedSig.ext || inferExtFromMeta(upstreamCT, selectedUrl) || 'mp4';
      const honestMime = selectedSig.mime || upstreamCT || 'application/octet-stream';
      const honestFilename = replaceOrAppendExt(baseName, honestExt);
      res.setHeader('Content-Type', honestMime);
      res.setHeader('X-Audio-Mode', 'client-extract-required');
      res.setHeader('X-Upstream-Container', honestExt);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Length', String(drained.buffer.length));
      res.setHeader('X-File-Size', String(drained.buffer.length));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${honestFilename}"; filename*=UTF-8''${encodeURIComponent(honestFilename)}`
      );
      return res.status(200).send(drained.buffer);
    }

    return res.status(413).json({
      error: 'Berkas audio/video terlalu besar untuk ekstraksi langsung di server ini.',
      code: 'MEDIA_TOO_LARGE'
    });
  }

  // Jika video perlu digabung dengan trek audio DASH terpisah (mis. Reddit) pada backend lokal ber-FFmpeg
  if (validatedMuxAudioUrl && findFfmpegBinary()) {
    const vidDrained = await drainReaderToBuffer(selectedHead, selectedReader, selectedDone, MAX_TRANSCODE_BYTES);
    if (!vidDrained.tooLarge && vidDrained.buffer) {
      try {
        const audRes = await fetchWithRetry(
          validatedMuxAudioUrl,
          resolvePlatformReferer(platformHint, validatedMuxAudioUrl),
          undefined,
          AbortSignal.timeout(15000)
        );
        if (audRes.ok) {
          const audBuf = Buffer.from(await audRes.arrayBuffer());
          const muxed = await muxVideoAndAudioBuffers(vidDrained.buffer, audBuf);
          if (muxed.ok && muxed.buffer) {
            const mp4Filename = replaceOrAppendExt(baseName, 'mp4');
            res.setHeader('Content-Type', 'video/mp4');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('Content-Length', String(muxed.buffer.length));
            res.setHeader('X-File-Size', String(muxed.buffer.length));
            res.setHeader(
              'Content-Disposition',
              `attachment; filename="${mp4Filename}"; filename*=UTF-8''${encodeURIComponent(mp4Filename)}`
            );
            return res.status(200).send(muxed.buffer);
          }
        }
      } catch {}

      const fallbackFilename = replaceOrAppendExt(baseName, selectedSig.ext || 'mp4');
      res.setHeader('Content-Type', selectedSig.mime || upstreamCT || 'video/mp4');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Length', String(vidDrained.buffer.length));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${fallbackFilename}"; filename*=UTF-8''${encodeURIComponent(fallbackFilename)}`
      );
      return res.status(200).send(vidDrained.buffer);
    }
  }

  const resolvedExt = selectedSig.ext || inferExtFromMeta(upstreamCT, new URL(selectedUrl).pathname);
  const finalFilename = replaceOrAppendExt(baseName, resolvedExt);
  const finalMime = selectedSig.mime || upstreamCT || 'application/octet-stream';

  res.setHeader('Content-Type', finalMime);
  res.setHeader('Cache-Control', 'no-store');
  if (selectedSig.ext) res.setHeader('X-Upstream-Container', selectedSig.ext);

  if (isStream) {
    res.setHeader('Content-Disposition', `inline; filename="${finalFilename}"`);
  } else {
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${finalFilename}"; filename*=UTF-8''${encodeURIComponent(finalFilename)}`
    );
  }

  const contentLength = selectedUpstream.headers.get('content-length');
  if (contentLength) {
    res.setHeader('Content-Length', contentLength);
    res.setHeader('X-File-Size', contentLength);
  }

  const contentRange = selectedUpstream.headers.get('content-range');
  if (contentRange) res.setHeader('Content-Range', contentRange);

  if (selectedUpstream.status === 206) res.status(206);

  if (selectedDone || !selectedReader) {
    return res.send(selectedHead);
  }

  try {
    await pipeReaderAfterHead(rawReq, res, selectedHead, selectedReader);
  } catch {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Gagal mengalirkan berkas dari CDN.' });
    } else {
      try { res.end(); } catch {}
    }
  }
}
