import { parseTimestampToSec, formatSecToMMSS } from './audioAnalyzer.js';

export const SAMPLE_LYRICS_PRESET = [
  '[00:00.50] If you ever wonder where the quiet goes',
  '[00:03.40] Write our midnight promises inside the code',
  '',
  '[00:07.80] Every heartbeat echoes through the amber glow',
  '[00:10.90] Still waiting on a signal in the falling snow'
].join('\n');

const LRC_TIMESTAMP_RE = /^\[(\d{1,3}:\d{2}(?:[.,]\d{1,3})?)\]\s*(.*)$/;
const LRC_META_TAG_RE = /^\[(ti|ar|al|by|offset|re|ve):.*\]$/i;

/**
 * Parse plain lyrics (blank line = instrumental gap / breath) or .LRC timestamps into cues.
 */
export function parseLyricsInput(rawText, options = {}) {
  const bpm = Number.isFinite(Number(options.bpm)) ? Math.max(40, Math.min(240, Number(options.bpm))) : 115;
  const targetDurationSec = Number.isFinite(Number(options.targetDurationSec)) && Number(options.targetDurationSec) > 0
    ? Number(options.targetDurationSec)
    : 0;

  const normalized = String(rawText ?? '').replace(/\r\n?/g, '\n');
  const rawLines = normalized.split('\n');

  const parsedRows = [];
  let hasAnyTimestamp = false;
  let pendingGap = false;

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i].trim();
    if (!line) {
      pendingGap = true;
      continue;
    }
    if (LRC_META_TAG_RE.test(line)) {
      continue;
    }

    const match = line.match(LRC_TIMESTAMP_RE);
    if (match) {
      const startSec = parseTimestampToSec(match[1].replace(',', '.'));
      const text = match[2].trim();
      if (Number.isFinite(startSec) && text) {
        hasAnyTimestamp = true;
        parsedRows.push({
          text,
          startSec,
          hasExplicitTime: true,
          gapBefore: pendingGap,
          sourceLine: i + 1
        });
        pendingGap = false;
        continue;
      }
    }

    parsedRows.push({
      text: line,
      startSec: null,
      hasExplicitTime: false,
      gapBefore: pendingGap,
      sourceLine: i + 1
    });
    pendingGap = false;
  }

  if (parsedRows.length === 0) {
    return {
      cues: [],
      totalDurationSec: Math.max(8, targetDurationSec || 12),
      hasTimestamps: false,
      bpm
    };
  }

  const beatSec = 60 / bpm;
  const defaultLineSpan = Math.max(2.2, Math.min(4.0, beatSec * 5.8));
  const defaultGapSpan = Math.max(1.2, Math.min(2.2, beatSec * 2.4));

  if (hasAnyTimestamp) {
    let cursor = 0;
    for (let i = 0; i < parsedRows.length; i += 1) {
      const row = parsedRows[i];
      if (row.startSec !== null) {
        cursor = Math.max(cursor, row.startSec);
      } else {
        row.startSec = cursor + (row.gapBefore ? defaultGapSpan : 0);
      }
      cursor = row.startSec + defaultLineSpan;
    }
    parsedRows.sort((a, b) => a.startSec - b.startSec);
  } else {
    // Plain lyrics mode: space lines proportionally with blank-line instrumental gaps.
    const wordCounts = parsedRows.map((row) => Math.max(1, row.text.split(/\s+/).length));
    const units = parsedRows.map((row, idx) => {
      const weight = 0.8 + Math.min(2.2, wordCounts[idx] * 0.24);
      const gap = idx > 0 && row.gapBefore ? 0.65 : 0;
      return { weight, gap };
    });

    const naturalPerUnit = defaultLineSpan * 0.85;
    const naturalTotal = units.reduce((acc, u) => acc + (u.weight + u.gap) * naturalPerUnit, 0);
    // Reserve ~14% tail for cinematic zoom-out + integrated terminal outro when fitting audio
    const contentSpan = targetDurationSec > 0 ? Math.max(4, targetDurationSec * 0.86) : Math.max(8, naturalTotal);
    const totalUnits = units.reduce((acc, u) => acc + u.weight + u.gap, 0) || 1;
    const secPerUnit = contentSpan / totalUnits;

    let t = 0.4;
    for (let i = 0; i < parsedRows.length; i += 1) {
      t += units[i].gap * secPerUnit;
      parsedRows[i].startSec = Number(t.toFixed(3));
      t += units[i].weight * secPerUnit;
    }
  }

  const cues = parsedRows.map((row, idx) => {
    const nextRow = parsedRows[idx + 1];
    let endSec;
    if (nextRow) {
      const gapCut = nextRow.gapBefore ? Math.min(1.1, (nextRow.startSec - row.startSec) * 0.35) : 0.12;
      endSec = Math.max(row.startSec + 0.7, nextRow.startSec - gapCut);
    } else {
      const tailTarget = targetDurationSec > 0 ? targetDurationSec * 0.86 : row.startSec + Math.max(2.6, defaultLineSpan);
      endSec = Math.max(row.startSec + 1.2, tailTarget);
    }

    return {
      id: `cue_${idx + 1}`,
      index: idx,
      start: Number(row.startSec.toFixed(3)),
      end: Number(endSec.toFixed(3)),
      text: row.text,
      gapBefore: Boolean(row.gapBefore)
    };
  });

  const lastCueEnd = cues[cues.length - 1]?.end || 8;
  const totalDurationSec = targetDurationSec > 0
    ? Math.max(targetDurationSec, lastCueEnd + 0.8)
    : Number((lastCueEnd + 0.5).toFixed(3));

  return {
    cues,
    totalDurationSec,
    hasTimestamps: hasAnyTimestamp,
    bpm
  };
}

/**
 * Stamps a raw line index with `[mm:ss.xx]` for interactive Tap-Sync beat timing.
 */
export function tapSyncSetLineTimestamp(rawText, targetLineIdx, timeSec) {
  const safeSec = Math.max(0, Number(timeSec) || 0);
  const mins = Math.floor(safeSec / 60);
  const secs = Math.floor(safeSec % 60);
  const centis = Math.floor((safeSec - Math.floor(safeSec)) * 100);
  const tag = `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}]`;

  const lines = String(rawText ?? '').replace(/\r\n?/g, '\n').split('\n');
  if (targetLineIdx < 0 || targetLineIdx >= lines.length) {
    return lines.join('\n');
  }

  const cleanText = lines[targetLineIdx].replace(LRC_TIMESTAMP_RE, '$2').trim();
  if (!cleanText) return lines.join('\n');
  lines[targetLineIdx] = `${tag} ${cleanText}`;
  return lines.join('\n');
}

export function exportLyricsAsLrc(cues) {
  if (!Array.isArray(cues) || cues.length === 0) return '';
  return cues
    .map((cue) => {
      const start = Math.max(0, Number(cue.start) || 0);
      const mins = Math.floor(start / 60);
      const secs = Math.floor(start % 60);
      const centis = Math.floor((start - Math.floor(start)) * 100);
      const stamp = `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}]`;
      return `${stamp} ${String(cue.text || '').trim()}`;
    })
    .join('\n');
}

export function getDisplayLineIndexes(rawText) {
  const lines = String(rawText ?? '').replace(/\r\n?/g, '\n').split('\n');
  const result = [];
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || LRC_META_TAG_RE.test(trimmed)) continue;
    const match = trimmed.match(LRC_TIMESTAMP_RE);
    const text = match ? match[2].trim() : trimmed;
    if (!text) continue;
    const sec = match ? parseTimestampToSec(match[1].replace(',', '.')) : null;
    result.push({
      rawIndex: i,
      text,
      timestampSec: sec,
      formattedTime: sec !== null ? formatSecToMMSS(sec) : null
    });
  }
  return result;
}
