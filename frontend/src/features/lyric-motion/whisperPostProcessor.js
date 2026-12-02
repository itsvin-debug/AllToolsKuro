import { clamp } from './motionPhysics.js';

const YOUTUBE_OUTRO_SPAM_RE = /^(thanks?\s+(you\s+)?for\s+watching|please\s+subscribe|subtitles?\s+by.*|amara\.org|mbc.*|terima\s+kasih\s+telah\s+menonton)[.!?\s]*$/i;

/**
 * Strips inline singing symbols (♪, ♫) and bracketed music tags WITHOUT dropping the sung lyrics.
 */
export function cleanSungText(raw) {
  return String(raw || '')
    .replace(/[♪♫🎵🎶✨⭐★☆]/g, ' ')
    .replace(/[\[(]\s*(music|musik|singing|song|vocals?|instrumental|applause|laughter|cheering|silence|blank_audio|inaudible|foreign)[^\])]*[\])]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPureHallucinationLine(cleanedText) {
  if (!cleanedText || cleanedText.length < 2) return true;
  if (YOUTUBE_OUTRO_SPAM_RE.test(cleanedText)) return true;

  const lettersOrDigits = cleanedText.replace(/[^\p{L}\p{N}]/gu, '');
  if (lettersOrDigits.length < 2) return true;

  // Drop ONLY if a single short word is repeated > 4 times consecutively (Whisper loop artifact)
  const words = cleanedText.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length >= 5) {
    let run = 1;
    for (let i = 1; i < words.length; i += 1) {
      if (words[i] === words[i - 1]) {
        run += 1;
        if (run > 4) return true;
      } else {
        run = 1;
      }
    }
  }
  return false;
}

function splitLongTextToPhrases(text, maxWords = 7) {
  // Prefer natural punctuation breaks first
  const rawClauses = String(text || '')
    .split(/(?<=[,.!?;])\s+|\n+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const phrases = [];
  for (const clause of rawClauses) {
    const words = clause.split(/\s+/).filter(Boolean);
    if (words.length <= maxWords + 1) {
      phrases.push(words.join(' '));
    } else {
      for (let i = 0; i < words.length; i += maxWords - 1) {
        phrases.push(words.slice(i, i + (maxWords - 1)).join(' '));
      }
    }
  }
  return phrases.filter((p) => !isPureHallucinationLine(p));
}

function snapOffsetToEnvelope(approxSec, energyEnvelope, windowRadiusSec = 0.45) {
  if (!Array.isArray(energyEnvelope) || energyEnvelope.length === 0) return approxSec;
  const binsPerSec = 10;
  const centerIdx = Math.round(approxSec * binsPerSec);
  const rad = Math.round(windowRadiusSec * binsPerSec);
  let bestIdx = clamp(centerIdx, 0, energyEnvelope.length - 1);
  let bestVal = energyEnvelope[bestIdx] || 0;

  for (let i = Math.max(0, centerIdx - rad); i <= Math.min(energyEnvelope.length - 1, centerIdx + rad); i += 1) {
    if (energyEnvelope[i] > bestVal * 1.15) {
      bestVal = energyEnvelope[i];
      bestIdx = i;
    }
  }
  return bestIdx / binsPerSec;
}

/**
 * Robust anti-drop post-processor for Whisper ASR output:
 * - Preserves `♪` / `[Music]` lyric segments after stripping inline symbols
 * - Repairs `timestamp: [start, null]` using nextChunkStart or durationSec
 * - Falls back to `output.text` + energy envelope slicing when chunks are empty
 * - Sub-splits long lines (> 8 words or > 4.8s) cleanly into 3-7 word lines.
 */
export function postProcessWhisperResult(rawOutput, durationSec = 30, energyEnvelope = null) {
  const safeMaxDur = Math.max(1.5, Number(durationSec) || 30);
  const rawChunks = Array.isArray(rawOutput)
    ? rawOutput
    : (Array.isArray(rawOutput?.chunks) ? rawOutput.chunks : []);

  const cleanedSegments = [];
  let prevCursorEnd = 0;

  for (let i = 0; i < rawChunks.length; i += 1) {
    const ch = rawChunks[i];
    const cleanText = cleanSungText(ch?.text ?? '');
    if (isPureHallucinationLine(cleanText)) continue;

    const ts = Array.isArray(ch?.timestamp) ? ch.timestamp : [ch?.start, ch?.end];
    const rawStart = Number(ts[0]);
    const start = Number.isFinite(rawStart)
      ? clamp(rawStart, 0, Math.max(0, safeMaxDur - 0.65))
      : clamp(prevCursorEnd, 0, Math.max(0, safeMaxDur - 0.65));

    // Repair missing / null / NaN end timestamps using next chunk start or clip duration
    let endVal = Number(ts[1]);
    if (ts[1] === null || ts[1] === undefined || !Number.isFinite(endVal) || endVal <= start) {
      let nextValidStart = null;
      for (let j = i + 1; j < rawChunks.length; j += 1) {
        const nextTs = Array.isArray(rawChunks[j]?.timestamp) ? rawChunks[j].timestamp : [rawChunks[j]?.start, rawChunks[j]?.end];
        const candidateStart = Number(nextTs[0]);
        if (Number.isFinite(candidateStart) && candidateStart > start + 0.4) {
          nextValidStart = candidateStart;
          break;
        }
      }
      if (nextValidStart !== null) {
        endVal = nextValidStart - 0.05;
      } else {
        const wordsCount = cleanText.split(/\s+/).length;
        const estimatedSpan = clamp(Math.max(1.4, wordsCount * 0.42), 1.0, Math.max(1.0, safeMaxDur - start));
        endVal = Math.min(safeMaxDur, Math.max(start + 0.85, start + estimatedSpan));
      }
    }

    const clampedEnd = clamp(Math.max(start + 0.65, endVal), start + 0.65, safeMaxDur);
    prevCursorEnd = clampedEnd;
    cleanedSegments.push({ start, end: clampedEnd, text: cleanText });
  }

  // Fallback to `output.text` if chunks ended up empty while full transcript has real words
  if (cleanedSegments.length === 0 && typeof rawOutput?.text === 'string') {
    const cleanFull = cleanSungText(rawOutput.text);
    if (!isPureHallucinationLine(cleanFull)) {
      const phrases = splitLongTextToPhrases(cleanFull, 6);
      const totalChars = phrases.reduce((s, p) => s + p.length, 0) || 1;
      const startPad = Math.min(0.3, safeMaxDur * 0.04);
      const span = Math.max(0.9, safeMaxDur - startPad - 0.2);

      let cursor = startPad;
      for (let idx = 0; idx < phrases.length; idx += 1) {
        const phrase = phrases[idx];
        const sliceDur = Math.max(0.65, (phrase.length / totalChars) * span);
        const alignedStart = idx === 0 && energyEnvelope
          ? clamp(snapOffsetToEnvelope(cursor, energyEnvelope, 0.35), 0, Math.max(0, safeMaxDur - 0.7))
          : cursor;
        const end = Math.min(safeMaxDur, Math.max(alignedStart + 0.65, cursor + sliceDur - 0.04));

        cleanedSegments.push({
          start: alignedStart,
          end,
          text: phrase
        });
        cursor = Math.min(safeMaxDur - 0.65, end + 0.04);
      }
    }
  }

  // Break any overlong segment (> 8 words or > 4.8s) into proportional 3-7 word lines
  const lines = [];
  for (const seg of cleanedSegments) {
    const words = seg.text.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    const segDur = Math.max(0.65, seg.end - seg.start);
    if (words.length <= 8 && segDur <= 4.8) {
      lines.push({
        start: Number(seg.start.toFixed(3)),
        end: Number(seg.end.toFixed(3)),
        text: words.join(' '),
        source: 'auto-transcribed'
      });
      continue;
    }

    const subChunkSize = clamp(Math.ceil(words.length / Math.max(2, Math.ceil(segDur / 3.4))), 3, 7);
    const subParts = [];
    for (let i = 0; i < words.length; i += subChunkSize) {
      subParts.push(words.slice(i, i + subChunkSize).join(' '));
    }

    const totalSubChars = subParts.reduce((s, p) => s + p.length, 0) || 1;
    let cursorT = seg.start;
    for (let pIdx = 0; pIdx < subParts.length; pIdx += 1) {
      const partText = subParts[pIdx];
      const partDur = Math.max(0.65, segDur * (partText.length / totalSubChars));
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

  // Enforce strict monotonic non-overlapping bounds
  for (let i = 0; i < lines.length; i += 1) {
    if (i > 0 && lines[i].start < lines[i - 1].end) {
      if (lines[i].start > lines[i - 1].start + 0.65) {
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

function normalizeOverlapTokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Merges and deduplicates lyric lines collected across overlapping 10-second windows,
 * preserving strictly ascending non-overlapping timestamps.
 */
export function deduplicateOverlappingLines(rawLines = [], durationSec = 30) {
  const safeMaxDur = Math.max(1.0, Number(durationSec) || 30);
  const sorted = (Array.isArray(rawLines) ? rawLines : [])
    .filter((l) => l && cleanSungText(l.text))
    .map((l) => {
      const text = cleanSungText(l.text);
      const start = clamp(Number(l.start) || 0, 0, Math.max(0, safeMaxDur - 0.5));
      const end = clamp(Math.max(start + 0.5, Number(l.end) || (start + 1.5)), start + 0.5, safeMaxDur);
      return {
        start: Number(start.toFixed(3)),
        end: Number(end.toFixed(3)),
        text,
        source: l.source || 'auto-transcribed'
      };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const merged = [];
  for (const cand of sorted) {
    const candTokens = normalizeOverlapTokens(cand.text);
    const candKey = candTokens.join(' ');
    if (!candKey) continue;

    let duplicateOf = null;
    for (let j = merged.length - 1; j >= 0 && j >= merged.length - 3; j -= 1) {
      const prev = merged[j];
      if (cand.start > prev.end + 1.1) break;

      const prevTokens = normalizeOverlapTokens(prev.text);
      const prevKey = prevTokens.join(' ');
      if (candKey === prevKey || prevKey.includes(candKey) || candKey.includes(prevKey)) {
        duplicateOf = prev;
        break;
      }

      const prevSet = new Set(prevTokens);
      let common = 0;
      for (const tok of candTokens) {
        if (prevSet.has(tok)) common += 1;
      }
      const overlapRatio = common / Math.max(1, Math.min(prevTokens.length, candTokens.length));
      if (overlapRatio >= 0.7) {
        duplicateOf = prev;
        break;
      }
    }

    if (duplicateOf) {
      if (cand.text.length > duplicateOf.text.length) {
        duplicateOf.text = cand.text;
      }
      duplicateOf.end = Number(Math.min(safeMaxDur, Math.max(duplicateOf.end, cand.end)).toFixed(3));
      continue;
    }

    merged.push(cand);
  }

  // Enforce strict ascending non-overlapping timestamps
  for (let i = 1; i < merged.length; i += 1) {
    if (merged[i].start < merged[i - 1].end) {
      if (merged[i].start > merged[i - 1].start + 0.5) {
        merged[i - 1].end = Number((merged[i].start - 0.03).toFixed(3));
      } else {
        merged[i].start = Number(Math.min(safeMaxDur - 0.5, merged[i - 1].end + 0.03).toFixed(3));
        merged[i].end = Number(Math.min(safeMaxDur, Math.max(merged[i].start + 0.5, merged[i].end)).toFixed(3));
      }
    }
  }

  return merged;
}

export const postProcessWhisperChunks = postProcessWhisperResult;
