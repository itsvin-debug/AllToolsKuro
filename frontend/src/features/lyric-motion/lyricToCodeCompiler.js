import { clamp, lerp, smoothstep, easeOutExpo, easeInQuart, easeOutBack, springAt } from './motionPhysics.js';
import { SKILL_CAMERA_CONFIG } from './skillConfig.js';

export const SUPPORTED_CODE_LANGUAGES = [
  { id: 'javascript', label: 'JavaScript (.js)', ext: 'js', runner: 'node' },
  { id: 'typescript', label: 'TypeScript (.ts)', ext: 'ts', runner: 'tsx' },
  { id: 'python', label: 'Python (.py)', ext: 'py', runner: 'python3' },
  { id: 'rust', label: 'Rust (.rs)', ext: 'rs', runner: 'cargo run --bin' },
  { id: 'cpp', label: 'C++ (.cpp)', ext: 'cpp', runner: './' }
];

const LANG_META = Object.fromEntries(SUPPORTED_CODE_LANGUAGES.map((l) => [l.id, l]));

function slugifyFileName(title, langId = 'javascript') {
  const clean = String(title || 'heart')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'heart';
  const ext = LANG_META[langId]?.ext || 'js';
  return `${clean}.${ext}`;
}

function toIdentifier(word, fallback = 'memory') {
  const cleaned = String(word || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]/g, '');
  if (!cleaned) return fallback;
  if (/^[0-9]/.test(cleaned)) return `_${cleaned}`;
  const reserved = new Set(['if', 'else', 'return', 'const', 'let', 'var', 'await', 'async', 'import', 'from', 'for', 'while', 'class', 'def', 'fn', 'try', 'catch', 'throw', 'new', 'auto', 'int']);
  return reserved.has(cleaned) ? `${cleaned}_val` : cleaned;
}

function splitCleanWords(text) {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}_'-]+|[^\p{L}\p{N}_'-]+$/gu, ''))
    .filter(Boolean);
}

function pickPoeticKeywords(cues, songTitle) {
  const allWords = [];
  for (const c of cues) {
    for (const w of splitCleanWords(c.text)) {
      const id = toIdentifier(w, '');
      if (id.length >= 4) allWords.push(id);
    }
  }
  const titleWords = splitCleanWords(songTitle).map((w) => toIdentifier(w, '')).filter(Boolean);
  const first = titleWords[0] || allWords[0] || 'pulse';
  const second = allWords.find((w) => w !== first) || 'midnight';
  const ending = allWords[allWords.length - 1] || 'forever';
  return { first, second, ending };
}

function flattenTokensText(tokens) {
  return (Array.isArray(tokens) ? tokens : []).map((t) => String(t?.text ?? '')).join('');
}

function buildCommentPrefix(langId) {
  return langId === 'python' ? '#' : '//';
}

function buildPatternTokens(words, rawText, langId, patternIdx) {
  const w0 = toIdentifier(words[0], 'moment');
  const w1 = toIdentifier(words[1], 'linger');
  const wLast = toIdentifier(words[words.length - 1], 'fade');
  const midSlice = words.length > 2 ? words.slice(1, words.length - 1).join(' ') : (words[1] || rawText);
  const restSlice = words.length > 2 ? words.slice(2).join(' ') : (words.slice(1).join(' ') || rawText);
  const safeMid = String(midSlice || w1).replace(/"/g, "'");
  const safeRest = String(restSlice || rawText).replace(/"/g, "'");
  const safeFull = String(rawText || '').replace(/"/g, "'");
  const pType = patternIdx % 5;

  if (langId === 'python') {
    if (pType === 0) {
      return [
        { text: 'if', type: 'keyword' },
        { text: ' ', type: 'punct' },
        { text: w0, type: 'ident' },
        { text: ' == ', type: 'operator' },
        { text: `"${safeMid}"`, type: 'string' },
        { text: ': ', type: 'punct' },
        { text: 'return', type: 'keyword' },
        { text: ` ${wLast}`, type: 'ident' }
      ];
    }
    if (pType === 1) {
      return [
        { text: w0, type: 'ident' },
        { text: ' = ', type: 'operator' },
        { text: 'await', type: 'keyword' },
        { text: ` ${w1}(`, type: 'fn' },
        { text: `"${safeRest}"`, type: 'string' },
        { text: ')', type: 'punct' }
      ];
    }
    if (pType === 2) {
      return [
        { text: w0, type: 'ident' },
        { text: '.', type: 'punct' },
        { text: w1, type: 'fn' },
        { text: '(', type: 'punct' },
        { text: `"${safeRest}"`, type: 'string' },
        { text: ')', type: 'punct' }
      ];
    }
    if (pType === 3) {
      return [
        { text: 'def', type: 'keyword' },
        { text: ` ${w0}_${w1}(`, type: 'fn' },
        { text: `"${safeMid}"`, type: 'string' },
        { text: '): ', type: 'punct' },
        { text: `# ${wLast}`, type: 'comment' }
      ];
    }
    return [
      { text: 'raise', type: 'keyword' },
      { text: ' RuntimeError(', type: 'type' },
      { text: `"${safeFull}"`, type: 'string' },
      { text: ')', type: 'punct' }
    ];
  }

  if (langId === 'rust') {
    if (pType === 0) {
      return [
        { text: 'if', type: 'keyword' },
        { text: ' ', type: 'punct' },
        { text: w0, type: 'ident' },
        { text: ' == ', type: 'operator' },
        { text: `"${safeMid}"`, type: 'string' },
        { text: ' { ', type: 'punct' },
        { text: 'return', type: 'keyword' },
        { text: ` ${wLast}; }`, type: 'ident' }
      ];
    }
    if (pType === 1) {
      return [
        { text: 'let', type: 'keyword' },
        { text: ` ${w0} = `, type: 'ident' },
        { text: w1, type: 'fn' },
        { text: '(', type: 'punct' },
        { text: `"${safeRest}"`, type: 'string' },
        { text: ').', type: 'punct' },
        { text: 'await', type: 'keyword' },
        { text: ';', type: 'punct' }
      ];
    }
    if (pType === 2) {
      return [
        { text: w0, type: 'ident' },
        { text: '.', type: 'punct' },
        { text: w1, type: 'fn' },
        { text: '(', type: 'punct' },
        { text: `"${safeRest}"`, type: 'string' },
        { text: ');', type: 'punct' }
      ];
    }
    if (pType === 3) {
      return [
        { text: 'fn', type: 'keyword' },
        { text: ` ${w0}_${w1}() { `, type: 'fn' },
        { text: `"${safeFull}"`, type: 'string' },
        { text: ' }', type: 'punct' }
      ];
    }
    return [
      { text: 'panic!', type: 'keyword' },
      { text: '(', type: 'punct' },
      { text: `"${safeFull}"`, type: 'string' },
      { text: ');', type: 'punct' }
    ];
  }

  if (langId === 'cpp') {
    if (pType === 0) {
      return [
        { text: 'if', type: 'keyword' },
        { text: ' (', type: 'punct' },
        { text: w0, type: 'ident' },
        { text: ' == ', type: 'operator' },
        { text: `"${safeMid}"`, type: 'string' },
        { text: ') ', type: 'punct' },
        { text: 'return', type: 'keyword' },
        { text: ` ${wLast};`, type: 'ident' }
      ];
    }
    if (pType === 1) {
      return [
        { text: 'auto', type: 'keyword' },
        { text: ` ${w0} = `, type: 'ident' },
        { text: w1, type: 'fn' },
        { text: '(', type: 'punct' },
        { text: `"${safeRest}"`, type: 'string' },
        { text: ');', type: 'punct' }
      ];
    }
    if (pType === 2) {
      return [
        { text: w0, type: 'ident' },
        { text: '.', type: 'punct' },
        { text: w1, type: 'fn' },
        { text: '(', type: 'punct' },
        { text: `"${safeRest}"`, type: 'string' },
        { text: ');', type: 'punct' }
      ];
    }
    if (pType === 3) {
      return [
        { text: 'void', type: 'keyword' },
        { text: ` ${w0}_${w1}() { `, type: 'fn' },
        { text: `"${safeFull}"`, type: 'string' },
        { text: '; }', type: 'punct' }
      ];
    }
    return [
      { text: 'throw', type: 'keyword' },
      { text: ' std::runtime_error(', type: 'type' },
      { text: `"${safeFull}"`, type: 'string' },
      { text: ');', type: 'punct' }
    ];
  }

  // JavaScript / TypeScript expressive grammar
  if (pType === 0) {
    return [
      { text: 'if', type: 'keyword' },
      { text: ' ( ', type: 'punct' },
      { text: w0, type: 'ident' },
      { text: ' === ', type: 'operator' },
      { text: `"${safeMid}"`, type: 'string' },
      { text: ' ) ', type: 'punct' },
      { text: 'return', type: 'keyword' },
      { text: ` ${wLast};`, type: 'ident' }
    ];
  }
  if (pType === 1) {
    return [
      { text: 'const', type: 'keyword' },
      { text: ` ${w0} `, type: 'ident' },
      { text: '=', type: 'operator' },
      { text: ' await', type: 'keyword' },
      { text: ` ${w1}( `, type: 'fn' },
      { text: `"${safeRest}"`, type: 'string' },
      { text: ' );', type: 'punct' }
    ];
  }
  if (pType === 2) {
    return [
      { text: w0, type: 'ident' },
      { text: '.', type: 'punct' },
      { text: w1, type: 'fn' },
      { text: '( ', type: 'punct' },
      { text: `"${safeRest}"`, type: 'string' },
      { text: ' );', type: 'punct' }
    ];
  }
  if (pType === 3) {
    return [
      { text: `${w0}_${w1}`, type: 'fn' },
      { text: '( ', type: 'punct' },
      { text: `"${safeMid}"`, type: 'string' },
      { text: ' ) { ', type: 'punct' },
      { text: wLast, type: 'ident' },
      { text: ' }', type: 'punct' }
    ];
  }
  return [
    { text: 'throw', type: 'keyword' },
    { text: ' new ', type: 'keyword' },
    { text: 'Error', type: 'type' },
    { text: '( ', type: 'punct' },
    { text: `"${safeFull}"`, type: 'string' },
    { text: ' );', type: 'punct' }
  ];
}

function buildImportTokens(langId, firstWord, secondWord) {
  if (langId === 'python') {
    return [
      { text: 'from', type: 'keyword' },
      { text: ` ${secondWord} `, type: 'ident' },
      { text: 'import', type: 'keyword' },
      { text: ` ${firstWord}`, type: 'ident' }
    ];
  }
  if (langId === 'rust') {
    return [
      { text: 'use', type: 'keyword' },
      { text: ` ${secondWord}::`, type: 'ident' },
      { text: firstWord, type: 'fn' },
      { text: ';', type: 'punct' }
    ];
  }
  if (langId === 'cpp') {
    return [
      { text: '#include', type: 'keyword' },
      { text: ` "${secondWord}.hpp"`, type: 'string' }
    ];
  }
  return [
    { text: 'import', type: 'keyword' },
    { text: ' { ', type: 'punct' },
    { text: firstWord, type: 'ident' },
    { text: ' } ', type: 'punct' },
    { text: 'from', type: 'keyword' },
    { text: ` "./${secondWord}"`, type: 'string' },
    { text: ';', type: 'punct' }
  ];
}

function buildCharWeights(text) {
  const chars = Array.from(String(text || ''));
  const weights = new Array(chars.length);
  let total = 0;
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    let w = 1.0;
    if (ch === ',' || ch === ';' || ch === '.') w = 2.1;
    else if (ch === '(' || ch === ')' || ch === '{' || ch === '}' || ch === '"') w = 1.45;
    else if (ch === ' ') w = 0.72;
    weights[i] = w;
    total += w;
  }
  return { chars, weights, total: Math.max(1, total) };
}

function enrichLineMetrics(line, idx) {
  const fullText = flattenTokensText(line.tokens);
  const { chars, weights, total } = buildCharWeights(fullText);
  return {
    ...line,
    lineNumber: idx + 1,
    fullText,
    charCount: chars.length,
    charWeights: weights,
    charTotalWeight: total,
    zoomBias: Number.isFinite(Number(line.zoomBias)) ? Number(line.zoomBias) : 1.0
  };
}

/**
 * Computes deterministic organic char reveal progress & age of latest character for micro pop-in.
 */
export function computeLineTypingProgress(line, timeSec, tempoMultiplier = 1) {
  if (!line) {
    return { visibleChars: 0, isTyping: false, typingDone: false, lastCharAgeSec: 1 };
  }
  if (timeSec < line.start) {
    return { visibleChars: 0, isTyping: false, typingDone: false, lastCharAgeSec: 1 };
  }

  const totalChars = line.charCount || 0;
  if (totalChars === 0) {
    return { visibleChars: 0, isTyping: false, typingDone: true, lastCharAgeSec: 1 };
  }

  const cueSpan = Math.max(0.35, line.end - line.start);
  const typingFillRatio = line.isComment ? 0.9 : clamp(0.82 / clamp(tempoMultiplier, 0.75, 1.35), 0.56, 0.88);
  const typingDuration = Math.max(0.28, cueSpan * typingFillRatio);
  const elapsed = timeSec - line.start;

  if (elapsed >= typingDuration) {
    return { visibleChars: totalChars, isTyping: false, typingDone: true, lastCharAgeSec: elapsed - typingDuration + 0.05 };
  }

  const targetWeight = (elapsed / typingDuration) * line.charTotalWeight;
  let acc = 0;
  let visibleChars = 0;
  let charStartRel = 0;
  for (let i = 0; i < totalChars; i += 1) {
    const w = line.charWeights[i];
    if (acc + w <= targetWeight) {
      acc += w;
      visibleChars += 1;
      charStartRel = (acc / line.charTotalWeight) * typingDuration;
    } else {
      break;
    }
  }

  const clampedVisible = clamp(visibleChars + 1, 1, totalChars);
  const lastCharAgeSec = Math.max(0, elapsed - charStartRel);
  return {
    visibleChars: clampedVisible,
    isTyping: true,
    typingDone: clampedVisible >= totalChars && elapsed >= typingDuration,
    lastCharAgeSec
  };
}

function buildTerminalOutro({ fileName, language, songTitle, cues, rawWords }) {
  const runner = LANG_META[language]?.runner || 'node';
  const cleanTitleWord = toIdentifier(splitCleanWords(songTitle)[0] || rawWords.ending || 'forever', 'forever');
  const lastCue = cues[cues.length - 1];
  const lastFn = toIdentifier(splitCleanWords(lastCue?.text || 'echo')[0], 'memory');
  const command = runner === './' ? `./${fileName.replace(/\.cpp$/, '')}` : `${runner} ${fileName}`;
  const errorType = language === 'python'
    ? 'NameError'
    : language === 'rust'
      ? 'panic[E0425]'
      : language === 'cpp'
        ? 'std::runtime_error'
        : 'ReferenceError';
  const commentPrefix = buildCommentPrefix(language);

  return {
    command,
    errorType,
    message: `${cleanTitleWord} is not defined`,
    stackLines: [
      `at ${lastFn} (${fileName}:${Math.max(4, cues.length + 3)}:4)`,
      `at processTicksAndRejections (${fileName}:1:1)`
    ],
    finalComment: `${commentPrefix} maybe`
  };
}

/**
 * Compiles lyric cues + song metadata into a complete Syntax-Highlighted Code Film Program.
 */
export function compileLyricsToCodeProgram({
  cues = [],
  totalDurationSec = 14,
  songTitle = 'Heart',
  artist = 'Kuro Studio',
  language = 'javascript',
  theme = 'oled-vscode-amber'
} = {}) {
  const safeLang = LANG_META[language] ? language : 'javascript';
  const fileName = slugifyFileName(songTitle, safeLang);
  const safeCues = Array.isArray(cues) ? cues : [];
  const keywords = pickPoeticKeywords(safeCues, songTitle);
  const prefix = buildCommentPrefix(safeLang);

  const lines = [];

  // Line 0: Poetic header comment pinned softly at t=0
  const headerStart = 0;
  const firstCueStart = safeCues[0]?.start ?? 0.8;
  const headerEnd = Math.max(0.8, Math.min(1.8, firstCueStart > 0.7 ? firstCueStart - 0.1 : 1.1));
  const headerText = safeLang === 'python'
    ? `# ${fileName} - ${songTitle} · ${artist}`
    : `/** ${fileName} - ${songTitle} · ${artist} */`;

  lines.push({
    id: 'code_header',
    start: headerStart,
    end: headerEnd,
    isHeader: true,
    isComment: true,
    rawLyric: `${songTitle} - ${artist}`,
    zoomBias: 0.94,
    pauseAfter: 0.08,
    tokens: [{ text: headerText, type: 'comment' }]
  });

  // Line 1: Import line
  const importStart = Number((headerEnd * 0.55).toFixed(3));
  const importEnd = Number((importStart + 1.0).toFixed(3));
  lines.push({
    id: 'code_import',
    start: importStart,
    end: importEnd,
    isImport: true,
    rawLyric: 'import',
    zoomBias: 0.98,
    pauseAfter: 0.1,
    tokens: buildImportTokens(safeLang, keywords.first, keywords.second)
  });

  // Shift cue start baseline cleanly so header + import breathe cleanly without hiding lyric 1
  const lyricAnchorOffset = firstCueStart < 1.25 ? 1.25 - firstCueStart : 0;

  let prevEnd = importEnd;
  let patternCursor = 0;

  for (let i = 0; i < safeCues.length; i += 1) {
    const cue = safeCues[i];
    const start = Number((cue.start + lyricAnchorOffset).toFixed(3));
    const end = Number(Math.max(start + 0.75, cue.end + lyricAnchorOffset).toFixed(3));
    const gap = start - prevEnd;

    // Auto rhythmic pause comment for instrumental breaks (> 1.8s or explicit stanza break >= 1.1s)
    if (gap >= SKILL_CAMERA_CONFIG.pauseThresholdSec || (cue.gapBefore && gap >= 1.05)) {
      const commentStart = Number((prevEnd + 0.15).toFixed(3));
      const commentEnd = Number(Math.max(commentStart + 0.6, start - 0.15).toFixed(3));
      lines.push({
        id: `code_pause_${i}`,
        start: commentStart,
        end: commentEnd,
        isComment: true,
        rawLyric: '...',
        zoomBias: 0.95,
        pauseAfter: 0.15,
        tokens: [{ text: `${prefix} ...........`, type: 'comment' }]
      });
    }

    const words = splitCleanWords(cue.text);
    const chosenPattern = patternCursor % 5;
    patternCursor += words.length <= 3 ? 2 : 1; // Advance 1 or 2 so adjacent patterns never repeat

    const tokens = buildPatternTokens(words, cue.text, safeLang, chosenPattern);
    const zoomBias = words.length <= 4 ? 1.07 : words.length >= 9 ? 0.94 : 1.0;

    lines.push({
      id: `code_line_${i + 1}`,
      start,
      end,
      rawLyric: cue.text,
      zoomBias,
      pauseAfter: 0.12,
      tokens
    });

    prevEnd = end;
  }

  const lastContentEnd = Math.max(prevEnd, totalDurationSec + lyricAnchorOffset);
  const outroDuration = Math.max(2.6, Math.min(5.2, lastContentEnd * SKILL_CAMERA_CONFIG.outroRatio));
  const computedTotalDuration = Number((lastContentEnd + outroDuration).toFixed(3));

  const enrichedLines = lines.map(enrichLineMetrics);
  const terminalOutro = buildTerminalOutro({
    fileName,
    language: safeLang,
    songTitle,
    cues: safeCues,
    rawWords: keywords
  });

  return {
    fileName,
    language: safeLang,
    theme,
    lines: enrichedLines,
    terminalOutro,
    contentEndSec: Number(lastContentEnd.toFixed(3)),
    totalDurationSec: computedTotalDuration
  };
}

export const PROGRAM_CODE_TEMPLATES = {
  schemaJsonHeart: {
    id: 'schemaJsonHeart',
    label: 'Template 1: Film Kode Schema JSON (heart.js)',
    mode: 'json',
    code: JSON.stringify(
      {
        fileName: 'heart.js',
        language: 'javascript',
        theme: 'oled-vscode-amber',
        lines: [
          {
            start: 0.0,
            end: 1.2,
            rawLyric: 'Header heart.js',
            zoomBias: 0.94,
            pauseAfter: 0.08,
            tokens: [{ text: '/** heart.js - midnight telemetry */', type: 'comment' }]
          },
          {
            start: 0.9,
            end: 2.0,
            rawLyric: 'import pulse',
            zoomBias: 0.98,
            pauseAfter: 0.1,
            tokens: [
              { text: 'import', type: 'keyword' },
              { text: ' { ', type: 'punct' },
              { text: 'pulse', type: 'ident' },
              { text: ' } ', type: 'punct' },
              { text: 'from', type: 'keyword' },
              { text: ' "./midnight"', type: 'string' },
              { text: ';', type: 'punct' }
            ]
          },
          {
            start: 2.1,
            end: 5.0,
            rawLyric: 'If you ever wonder where the silence stays',
            zoomBias: 1.02,
            pauseAfter: 0.12,
            tokens: [
              { text: 'if', type: 'keyword' },
              { text: ' ( ', type: 'punct' },
              { text: 'silence', type: 'ident' },
              { text: ' === ', type: 'operator' },
              { text: '"waiting in the static"', type: 'string' },
              { text: ' ) ', type: 'punct' },
              { text: 'return', type: 'keyword' },
              { text: ' home;', type: 'ident' }
            ]
          },
          {
            start: 5.2,
            end: 8.2,
            rawLyric: 'Write our memories inside the glowing cursor',
            zoomBias: 1.0,
            pauseAfter: 0.12,
            tokens: [
              { text: 'const', type: 'keyword' },
              { text: ' memory ', type: 'ident' },
              { text: '=', type: 'operator' },
              { text: ' await', type: 'keyword' },
              { text: ' trace(', type: 'fn' },
              { text: '"glowing line by line"', type: 'string' },
              { text: ');', type: 'punct' }
            ]
          },
          {
            start: 8.4,
            end: 10.4,
            rawLyric: 'Instrumental beat pause',
            zoomBias: 0.95,
            pauseAfter: 0.15,
            isComment: true,
            tokens: [{ text: '// ........... holding the beat', type: 'comment' }]
          },
          {
            start: 10.6,
            end: 13.8,
            rawLyric: 'And nothing fades cleanly in the dark',
            zoomBias: 1.04,
            pauseAfter: 0.2,
            tokens: [
              { text: 'throw', type: 'keyword' },
              { text: ' new ', type: 'keyword' },
              { text: 'Error', type: 'type' },
              { text: '( ', type: 'punct' },
              { text: '"nothing fades cleanly in the dark"', type: 'string' },
              { text: ' );', type: 'punct' }
            ]
          }
        ],
        terminalOutro: {
          command: 'node heart.js',
          errorType: 'ReferenceError',
          message: 'forever is not defined',
          stackLines: [
            'at memory (heart.js:6:4)',
            'at processTicksAndRejections (heart.js:1:1)'
          ],
          finalComment: '// maybe'
        }
      },
      null,
      2
    )
  },

  customCanvasJs: {
    id: 'customCanvasJs',
    label: 'Template 2: Custom JS Sandbox (renderFrame)',
    mode: 'js',
    code: `// Custom JS Mode: kontrol penuh kanvas tanpa AI slop, aman dalam sandbox.
function renderFrame({ ctx, width, height, scale, time, duration, audio, helpers }) {
  const { clamp, easeOutExpo } = helpers;
  ctx.fillStyle = '#050507';
  ctx.fillRect(0, 0, width, height);

  const lines = [
    '/** custom.js - pure canvas code */',
    'const tempo = Math.round(bpm);',
    'camera.follow(cursor, { spring: 54 });',
    'return "clean monochrome pulse";'
  ];
  const stepDur = Math.max(2.2, duration / lines.length);
  const activeIdx = Math.min(lines.length - 1, Math.floor(time / stepDur));
  const localT = clamp((time - activeIdx * stepDur) / (stepDur * 0.72), 0, 1);

  const fontSize = Math.round(34 * scale);
  ctx.font = '600 ' + fontSize + 'px "JetBrains Mono", monospace';
  ctx.textBaseline = 'middle';

  const centerY = height * 0.5;
  for (let i = 0; i <= activeIdx; i += 1) {
    const dy = (i - activeIdx) * 58 * scale;
    const isCurrent = i === activeIdx;
    const shown = isCurrent
      ? lines[i].slice(0, Math.floor(lines[i].length * localT))
      : lines[i];

    ctx.globalAlpha = isCurrent ? 1 : 0.24;
    ctx.fillStyle = i === 0 ? '#64748b' : '#f5f5f4';
    ctx.fillText(shown, 110 * scale, centerY + dy);

    if (isCurrent) {
      const w = ctx.measureText(shown).width;
      ctx.fillStyle = '#ff7a18';
      ctx.fillRect(112 * scale + w, centerY + dy - fontSize * 0.55, 16 * scale, fontSize * 1.1);
    }
  }
  ctx.globalAlpha = 1;
}`
  }
};

export function programToSchemaJsonCode(program) {
  const clean = {
    fileName: program.fileName || 'heart.js',
    language: program.language || 'javascript',
    theme: program.theme || 'oled-vscode-amber',
    lines: (program.lines || []).map((l) => ({
      start: Number((l.start ?? 0).toFixed(2)),
      end: Number((l.end ?? 2).toFixed(2)),
      rawLyric: l.rawLyric || '',
      zoomBias: Number((l.zoomBias ?? 1).toFixed(2)),
      pauseAfter: Number((l.pauseAfter ?? 0.12).toFixed(2)),
      isComment: Boolean(l.isComment),
      tokens: (l.tokens || []).map((t) => ({ text: String(t.text ?? ''), type: String(t.type || 'ident') }))
    })),
    terminalOutro: program.terminalOutro || {
      command: 'node heart.js',
      errorType: 'ReferenceError',
      message: 'memory is not defined',
      stackLines: ['at Object.<anonymous> (heart.js:12:4)'],
      finalComment: '// maybe'
    }
  };
  return JSON.stringify(clean, null, 2);
}

function normalizeJsonProgram(parsed, fallbackTheme = 'oled-vscode-amber') {
  if (Array.isArray(parsed)) {
    const cues = parsed.filter((item) => item && typeof item === 'object').map((item, idx) => ({
      start: Number(item.start ?? idx * 2.8),
      end: Number(item.end ?? idx * 2.8 + 2.6),
      text: String(item.text ?? item.rawLyric ?? ''),
      gapBefore: Boolean(item.gapBefore)
    }));
    const lastEnd = cues.reduce((m, c) => Math.max(m, c.end), 8);
    return compileLyricsToCodeProgram({
      cues,
      totalDurationSec: lastEnd,
      theme: fallbackTheme
    });
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.lines)) {
    throw new Error('JSON harus berbentuk Schema Film Kode ({ fileName, language, lines: [...], terminalOutro }) atau Array cue.');
  }

  const enrichedLines = parsed.lines.map((line, idx) => {
    const start = Math.max(0, Number(line.start ?? idx * 2.5));
    const end = Math.max(start + 0.5, Number(line.end ?? start + 2.5));
    const tokens = Array.isArray(line.tokens) && line.tokens.length > 0
      ? line.tokens.map((t) => ({ text: String(t.text ?? ''), type: String(t.type || 'ident') }))
      : [{ text: String(line.rawLyric ?? line.text ?? ''), type: 'ident' }];
    return enrichLineMetrics(
      {
        id: `json_line_${idx + 1}`,
        start,
        end,
        isComment: Boolean(line.isComment),
        rawLyric: String(line.rawLyric ?? ''),
        zoomBias: Number(line.zoomBias ?? 1.0),
        pauseAfter: Number(line.pauseAfter ?? 0.12),
        tokens
      },
      idx
    );
  });

  if (enrichedLines.length === 0) {
    throw new Error('Schema JSON harus berisi minimal 1 baris di array lines.');
  }

  const contentEndSec = enrichedLines.reduce((m, l) => Math.max(m, l.end), 6);
  const outroSpan = Math.max(2.8, Math.min(5.0, contentEndSec * SKILL_CAMERA_CONFIG.outroRatio));

  return {
    fileName: String(parsed.fileName || 'heart.js'),
    language: String(parsed.language || 'javascript'),
    theme: String(parsed.theme || fallbackTheme),
    lines: enrichedLines,
    terminalOutro: parsed.terminalOutro || {
      command: `node ${parsed.fileName || 'heart.js'}`,
      errorType: 'ReferenceError',
      message: 'memory is not defined',
      stackLines: [`at ${parsed.fileName || 'heart.js'}:${enrichedLines.length}:4`],
      finalComment: '// maybe'
    },
    contentEndSec: Number(contentEndSec.toFixed(3)),
    totalDurationSec: Number((contentEndSec + outroSpan).toFixed(3))
  };
}

/**
 * Compiles either Schema JSON / JSON Cue Array or Sandboxed Custom JS `renderFrame`.
 */
export function compileChoreographyCode(rawCode, options = {}) {
  const source = String(rawCode ?? '').trim();
  const fallbackTheme = options.theme || 'oled-vscode-amber';
  const fallbackDuration = Number.isFinite(Number(options.durationSec)) && Number(options.durationSec) > 0
    ? Number(options.durationSec)
    : 14;

  if (!source) {
    return {
      ok: false,
      kind: 'empty',
      program: null,
      totalDurationSec: fallbackDuration,
      renderFn: null,
      error: 'Editor kode kosong. Tempel Schema JSON koreografi atau script renderFrame().'
    };
  }

  if (source.startsWith('{') || source.startsWith('[')) {
    try {
      const parsed = JSON.parse(source);
      const program = normalizeJsonProgram(parsed, fallbackTheme);
      return {
        ok: true,
        kind: 'json',
        program,
        totalDurationSec: program.totalDurationSec,
        renderFn: null,
        error: null
      };
    } catch (jsonErr) {
      return {
        ok: false,
        kind: 'json',
        program: null,
        totalDurationSec: fallbackDuration,
        renderFn: null,
        error: `JSON Syntax Error: ${jsonErr.message}`
      };
    }
  }

  const blockedPatterns = [
    /\bimport\s*\(/,
    /\bfetch\b/,
    /\bXMLHttpRequest\b/,
    /\bWebSocket\b/,
    /\blocalStorage\b/,
    /\bsessionStorage\b/,
    /\bindexedDB\b/,
    /\bnavigator\b/,
    /\blocation\b/,
    /\bFunction\b/,
    /\beval\b/
  ];
  for (let i = 0; i < blockedPatterns.length; i += 1) {
    if (blockedPatterns[i].test(source)) {
      return {
        ok: false,
        kind: 'js',
        program: null,
        totalDurationSec: fallbackDuration,
        renderFn: null,
        error: 'Sandbox JS Security: akses jaringan/storage/eval/global browser diblokir di mode renderFrame().'
      };
    }
  }

  try {
    const wrapped = `
      "use strict";
      ${source}
      if (typeof renderFrame === 'function') {
        return renderFrame(frameArgs);
      }
      throw new Error('Definisikan fungsi renderFrame({ ctx, width, height, scale, time, duration, audio, camera, helpers })');
    `;

    const runner = new Function(
      'frameArgs',
      'window',
      'document',
      'globalThis',
      'self',
      'fetch',
      'XMLHttpRequest',
      'localStorage',
      'sessionStorage',
      'navigator',
      'location',
      wrapped
    );

    const safeHelpers = Object.freeze({
      clamp,
      lerp,
      smoothstep,
      easeOutExpo,
      easeInQuart,
      easeOutBack,
      springAt
    });

    const renderFn = (frameContext) => {
      return runner(
        { ...frameContext, helpers: safeHelpers },
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined
      );
    };

    return {
      ok: true,
      kind: 'js',
      program: null,
      totalDurationSec: fallbackDuration,
      renderFn,
      error: null
    };
  } catch (syntaxErr) {
    return {
      ok: false,
      kind: 'js',
      program: null,
      totalDurationSec: fallbackDuration,
      renderFn: null,
      error: `JS Syntax Error: ${syntaxErr.message}`
    };
  }
}
