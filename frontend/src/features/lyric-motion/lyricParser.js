import { parseTimestampToSec, formatSecToMMSS } from './audioAnalyzer.js';

export const SAMPLE_LYRICS_PRESET = [
  '[00:00.00] When the city lights fade into static noise',
  '[00:03.20] Write the rhythm in code until the baseline drops',
  '',
  '[00:07.10] Every heartbeat syncs inside the glowing frame',
  '[00:10.40] Watch the typographic shadow cut across the dark',
  '',
  '[00:14.20] Hold the silence before the neon chorus hits',
  '[00:17.60] We turn midnight lyrics into living motion'
].join('\n');

const LRC_TIMESTAMP_RE = /^\[(\d{1,3}:\d{2}(?:[.,]\d{1,3})?)\]\s*(.*)$/;
const LRC_META_TAG_RE = /^\[(ti|ar|al|by|offset|re|ve):.*\]$/i;

const STYLE_CYCLE = [
  'cyber-code',
  'editorial-kinetic',
  'phonk-bass-drop',
  'karaoke-glass',
  'depth-3d-fly',
  'anime-sakura-hud',
  'brutalist-poster',
  'lofi-wave'
];

const ANIM_CYCLE = [
  'spring-pop',
  'slam-impact',
  'typewriter-cursor',
  'word-stagger',
  'depth-fly',
  'wave-drift'
];

/**
 * Pick the longest meaningful word in a lyric line so kinetic presets have a crisp keyword highlight.
 */
export function inferHighlightWord(text, accentSeed = 0) {
  const words = String(text || '')
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);

  if (words.length === 0) return '';
  if (words.length === 1) return words[0];

  const longWords = words.filter((w) => w.length >= 4);
  const candidates = longWords.length > 0 ? longWords : words;
  candidates.sort((a, b) => b.length - a.length);
  return candidates[accentSeed % Math.min(2, candidates.length)] || candidates[0];
}

function buildAutoCodeSnippet(text, index, total, bpm) {
  const safeText = String(text || '').replace(/'/g, '').slice(0, 26);
  const beatStep = index + 1;
  return `track.cue(${beatStep}/${Math.max(1, total)}, "${safeText}") // ${Math.round(bpm || 120)} BPM`;
}

/**
 * Parse plain lyrics (blank line = instrumental gap / verse break) or .LRC timestamps into cues.
 * When sound duration or explicit targetDurationSec is available, untimed lines scale proportionally.
 */
export function parseLyricsInput(rawText, options = {}) {
  const bpm = Number.isFinite(Number(options.bpm)) ? Math.max(40, Math.min(240, Number(options.bpm))) : 120;
  const targetDurationSec = Number.isFinite(Number(options.targetDurationSec)) && Number(options.targetDurationSec) > 0
    ? Number(options.targetDurationSec)
    : 0;
  const accentColor = typeof options.accentColor === 'string' && options.accentColor.trim()
    ? options.accentColor.trim()
    : '#FFE500';
  const presetMode = options.preset || 'auto-mix';

  const normalized = String(rawText ?? '').replace(/\r\n?/g, '\n');
  const rawLines = normalized.split('\n');

  const parsedRows = [];
  let hasAnyTimestamp = false;
  let pendingInstrumentalGap = false;

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i].trim();
    if (!line) {
      pendingInstrumentalGap = true;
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
          gapBefore: pendingInstrumentalGap,
          sourceLine: i + 1
        });
        pendingInstrumentalGap = false;
        continue;
      }
    }

    parsedRows.push({
      text: line,
      startSec: null,
      hasExplicitTime: false,
      gapBefore: pendingInstrumentalGap,
      sourceLine: i + 1
    });
    pendingInstrumentalGap = false;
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
  const defaultLineSpan = Math.max(2.1, Math.min(4.2, beatSec * 6));
  const defaultGapSpan = Math.max(0.6, Math.min(1.6, beatSec * 1.5));

  if (hasAnyTimestamp) {
    // Fill any untimed lines interleaved inside a partially timed sheet.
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
    // Plain lyrics mode: space lines cleanly, adding instrumental breath pauses at blank lines.
    const wordCounts = parsedRows.map((row) => Math.max(1, row.text.split(/\s+/).length));
    const units = parsedRows.map((row, idx) => {
      const weight = 0.75 + Math.min(2.2, wordCounts[idx] * 0.24);
      const gap = idx > 0 && row.gapBefore ? 0.45 : 0;
      return { weight, gap };
    });

    const naturalPerUnit = defaultLineSpan * 0.85;
    const naturalTotal = units.reduce((acc, u) => acc + (u.weight + u.gap) * naturalPerUnit, 0);
    const totalSpan = targetDurationSec > 0 ? Math.max(4, targetDurationSec) : Math.max(8, naturalTotal);
    const totalUnits = units.reduce((acc, u) => acc + u.weight + u.gap, 0) || 1;
    const secPerUnit = totalSpan / totalUnits;

    let t = 0;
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
      const gapCut = nextRow.gapBefore ? Math.min(0.65, (nextRow.startSec - row.startSec) * 0.25) : 0.06;
      endSec = Math.max(row.startSec + 0.65, nextRow.startSec - gapCut);
    } else {
      const minTail = row.startSec + Math.max(2.6, defaultLineSpan);
      endSec = targetDurationSec > row.startSec + 0.8 ? targetDurationSec : minTail;
    }

    const style = presetMode === 'auto-mix'
      ? STYLE_CYCLE[idx % STYLE_CYCLE.length]
      : presetMode;

    const anim = ANIM_CYCLE[idx % ANIM_CYCLE.length];

    return {
      id: `cue_${idx + 1}`,
      index: idx,
      start: Number(row.startSec.toFixed(3)),
      end: Number(endSec.toFixed(3)),
      text: row.text,
      highlight: inferHighlightWord(row.text, idx),
      style,
      anim,
      accentColor,
      codeSnippet: buildAutoCodeSnippet(row.text, idx, parsedRows.length, bpm),
      gapBefore: Boolean(row.gapBefore)
    };
  });

  const lastCueEnd = cues[cues.length - 1]?.end || 8;
  const totalDurationSec = targetDurationSec > 0
    ? Math.max(targetDurationSec, hasAnyTimestamp ? lastCueEnd : targetDurationSec)
    : Math.max(lastCueEnd + 0.4, 8);

  return {
    cues,
    totalDurationSec: Number(totalDurationSec.toFixed(3)),
    hasTimestamps: hasAnyTimestamp,
    bpm
  };
}

/**
 * Stamp a line index inside raw lyric text with `[mm:ss.xx]` for interactive Tap-Sync.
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
    result.push({
      rawIndex: i,
      text,
      timestampSec: match ? parseTimestampToSec(match[1].replace(',', '.')) : null,
      formattedTime: match ? formatSecToMMSS(parseTimestampToSec(match[1].replace(',', '.'))) : null
    });
  }
  return result;
}
