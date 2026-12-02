import { clamp } from './motionPhysics.js';

const WHISPER_NOISE_RE = /^(thanks?\s+(you\s+)?for\s+watching|please\s+subscribe|subscribe\b|mbc\b|amara\.org|sous-titres|sottotitoli|subtitles\s+by|\[music\]|\(music\)|\[applause\]|\(applause\)|\[instrumental\]|♪+|♫+|\.+|\s*)$/i;

function isHallucinatedText(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return true;
  if (WHISPER_NOISE_RE.test(clean)) return true;
  if (/^[\s♪♫♬♩.*_\-!?.,:;()\[\]]+$/.test(clean)) return true;

  // Reject spam of the same word repeated > 3 times consecutively
  const words = clean.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length >= 4) {
    let run = 1;
    for (let i = 1; i < words.length; i += 1) {
      if (words[i] === words[i - 1]) {
        run += 1;
        if (run > 3) return true;
      } else {
        run = 1;
      }
    }
  }
  return false;
}

/**
 * Cleans HuggingFace Whisper chunk outputs: drops music/hallucination spam,
 * splits segments (> 8 words or > 4.5s) proportionally into crisp 3-8 word lines,
 * enforces minimum 0.65s duration and strict monotonic ordering within [0, durationSec].
 */
export function postProcessWhisperChunks(rawOutput, durationSec = 30) {
  const safeMaxDur = Math.max(1.5, Number(durationSec) || 30);
  const rawChunks = Array.isArray(rawOutput)
    ? rawOutput
    : (Array.isArray(rawOutput?.chunks) ? rawOutput.chunks : []);

  const normalizedSegments = [];

  if (rawChunks.length > 0) {
    for (const ch of rawChunks) {
      const txt = String(ch?.text ?? '').replace(/\[.*?\]|\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();
      if (isHallucinatedText(txt)) continue;

      const ts = Array.isArray(ch?.timestamp) ? ch.timestamp : [ch?.start, ch?.end];
      const start = clamp(Number(ts[0]) || 0, 0, Math.max(0, safeMaxDur - 0.65));
      const endRaw = ts[1] !== null && ts[1] !== undefined ? Number(ts[1]) : (start + Math.min(4.0, Math.max(1.2, txt.length * 0.08)));
      const end = clamp(Math.max(start + 0.65, endRaw), start + 0.65, safeMaxDur);

      normalizedSegments.push({ start, end, text: txt });
    }
  } else if (typeof rawOutput?.text === 'string' && !isHallucinatedText(rawOutput.text)) {
    normalizedSegments.push({
      start: 0.3,
      end: Math.max(1.0, safeMaxDur - 0.3),
      text: rawOutput.text.trim()
    });
  }

  const lines = [];

  for (const seg of normalizedSegments) {
    const words = seg.text.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    const segDur = Math.max(0.65, seg.end - seg.start);
    if (words.length <= 8 && segDur <= 4.5) {
      lines.push({
        start: Number(seg.start.toFixed(3)),
        end: Number(seg.end.toFixed(3)),
        text: words.join(' '),
        source: 'auto-transcribed'
      });
      continue;
    }

    // Sub-divide long Whisper segments cleanly into 4..7 word chunks proportional to segment length
    const subChunkSize = words.length > 14 ? 6 : Math.ceil(words.length / Math.max(2, Math.ceil(segDur / 3.4)));
    const stepSize = clamp(subChunkSize, 3, 8);
    const subParts = [];
    for (let i = 0; i < words.length; i += stepSize) {
      subParts.push(words.slice(i, i + stepSize).join(' '));
    }

    const totalSubChars = subParts.reduce((s, p) => s + p.length, 0) || 1;
    let cursorT = seg.start;
    for (let pIdx = 0; pIdx < subParts.length; pIdx += 1) {
      const partText = subParts[pIdx];
      const frac = partText.length / totalSubChars;
      const partDur = Math.max(0.65, segDur * frac);
      const partEnd = Math.min(safeMaxDur, Math.max(cursorT + 0.65, cursorT + partDur - 0.04));

      lines.push({
        start: Number(cursorT.toFixed(3)),
        end: Number(partEnd.toFixed(3)),
        text: partText,
        source: 'auto-transcribed'
      });
      cursorT = Math.min(safeMaxDur - 0.65, partEnd + 0.04);
    }
  }

  lines.sort((a, b) => a.start - b.start);

  // Enforce strict monotonic ordering & min 0.65s duration cleanly
  for (let i = 0; i < lines.length; i += 1) {
    if (i > 0 && lines[i].start < lines[i - 1].end) {
      const prevMinEnd = lines[i - 1].start + 0.65;
      if (lines[i].start > prevMinEnd) {
        lines[i - 1].end = Number((lines[i].start - 0.03).toFixed(3));
      } else {
        lines[i].start = Number(Math.min(safeMaxDur - 0.65, lines[i - 1].end + 0.03).toFixed(3));
        lines[i].end = Number(Math.min(safeMaxDur, Math.max(lines[i].start + 0.65, lines[i].end)).toFixed(3));
      }
    }
    if (lines[i].end - lines[i].start < 0.65) {
      lines[i].end = Number(Math.min(safeMaxDur, lines[i].start + 0.65).toFixed(3));
    }
  }

  return lines;
}
