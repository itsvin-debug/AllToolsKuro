import { clamp, lerp, smoothstep, easeOutExpo, easeInQuart, easeOutBack, springAt } from './motionPhysics.js';
import { SKILL_CAMERA_CONFIG } from './skillConfig.js';
import { parseInlineLineDirectives } from './textDirectionEngine.js';

export const SUPPORTED_CODE_LANGUAGES = [
  { id: 'javascript', label: 'JavaScript (.js)', ext: 'js', runner: 'node' },
  { id: 'typescript', label: 'TypeScript (.ts)', ext: 'ts', runner: 'tsx' },
  { id: 'python', label: 'Python (.py)', ext: 'py', runner: 'python3' },
  { id: 'rust', label: 'Rust (.rs)', ext: 'rs', runner: 'cargo run --bin' },
  { id: 'cpp', label: 'C++ (.cpp)', ext: 'cpp', runner: './' }
];

const LANG_META = Object.fromEntries(SUPPORTED_CODE_LANGUAGES.map((l) => [l.id, l]));

const POETIC_FALLBACK_POOL = [
  'pulse', 'midnight', 'echo', 'horizon', 'drift', 'memory', 'signal', 'amber'
];

// Reserved syntax keywords + common English/Indonesian function words excluded from variable/module identifiers.
const IDENTIFIER_STOPWORDS = new Set([
  // Programming keywords
  'if', 'else', 'elif', 'return', 'const', 'let', 'var', 'await', 'async', 'import', 'from', 'export',
  'default', 'function', 'class', 'def', 'fn', 'try', 'catch', 'except', 'throw', 'raise', 'new', 'auto',
  'int', 'void', 'switch', 'case', 'match', 'break', 'continue', 'while', 'for', 'in', 'of', 'with',
  'use', 'pub', 'struct', 'impl', 'true', 'false', 'null', 'none', 'undefined', 'yield', 'then',
  // Common English stopwords
  'the', 'and', 'or', 'but', 'nor', 'so', 'yet', 'a', 'an', 'to', 'at', 'by', 'on', 'off', 'up', 'out',
  'as', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
  'can', 'could', 'will', 'would', 'shall', 'should', 'may', 'might', 'must', 'you', 'your', 'yours',
  'we', 'our', 'they', 'them', 'their', 'he', 'she', 'it', 'its', 'his', 'her', 'me', 'my', 'mine',
  'this', 'that', 'these', 'those', 'there', 'here', 'where', 'when', 'while', 'what', 'which', 'who',
  'whom', 'whose', 'why', 'how', 'all', 'each', 'every', 'any', 'some', 'no', 'not', 'only', 'just',
  'even', 'still', 'ever', 'never', 'always', 'into', 'onto', 'upon', 'about', 'around', 'through',
  'before', 'after', 'until', 'very', 'too', 'more', 'most', 'than',
  // Common Indonesian stopwords
  'yang', 'dan', 'atau', 'ini', 'itu', 'di', 'ke', 'dari', 'pada', 'untuk', 'buat', 'dengan', 'sama',
  'akan', 'bisa', 'dapat', 'sudah', 'telah', 'belum', 'tidak', 'tak', 'bukan', 'jangan', 'saat', 'ketika',
  'bila', 'jika', 'kalau', 'dalam', 'luar', 'atas', 'bawah', 'antara', 'serta', 'karena', 'sebab', 'agar',
  'supaya', 'aku', 'ku', 'kamu', 'kau', 'mu', 'dia', 'ia', 'nya', 'kita', 'kami', 'kalian', 'mereka',
  'ada', 'tiada', 'selalu', 'masih', 'hanya', 'cuma', 'saja', 'lagi', 'juga', 'pun', 'lah', 'kah'
]);

function slugifyFileName(title, langId = 'javascript', customFileName = '') {
  const manual = String(customFileName || '').trim();
  if (manual) {
    return manual.replace(/[^a-zA-Z0-9._-]/g, '_');
  }
  const clean = String(title || 'heart')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'heart';
  const ext = LANG_META[langId]?.ext || 'js';
  return `${clean}.${ext}`;
}

export function sanitizeIdentifier(word, fallback = 'memory') {
  const cleaned = String(word || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]/g, '');
  if (!cleaned || IDENTIFIER_STOPWORDS.has(cleaned) || cleaned.length < 2) {
    return fallback;
  }
  if (/^[0-9]/.test(cleaned)) return `_${cleaned}`;
  return cleaned;
}

function splitRawWords(text) {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}_'-]+|[^\p{L}\p{N}_'-]+$/gu, ''))
    .filter(Boolean);
}

/**
 * Extracts meaningful non-stopword poetic words from a lyric line, never returning keywords like `if_val`.
 */
export function pickMeaningfulWords(text, seedOffset = 0) {
  const raw = splitRawWords(text);
  const meaningful = [];
  for (const w of raw) {
    const id = sanitizeIdentifier(w, '');
    if (id && id.length >= 3 && !meaningful.includes(id)) {
      meaningful.push(id);
    }
  }

  const fb0 = POETIC_FALLBACK_POOL[seedOffset % POETIC_FALLBACK_POOL.length];
  const fb1 = POETIC_FALLBACK_POOL[(seedOffset + 2) % POETIC_FALLBACK_POOL.length];
  const fb2 = POETIC_FALLBACK_POOL[(seedOffset + 4) % POETIC_FALLBACK_POOL.length];

  const first = meaningful[0] || fb0;
  const second = meaningful[1] || (first !== fb1 ? fb1 : fb2);
  const last = meaningful[meaningful.length - 1] || (second !== fb2 ? fb2 : fb0);
  return { raw, meaningful, first, second, last };
}

function pickPoeticImportPair(cues, songTitle, languageSeed = 0) {
  const freq = new Map();
  for (const cue of cues) {
    const clean = parseInlineLineDirectives(cue.text).cleanText;
    const { meaningful } = pickMeaningfulWords(clean, 0);
    for (const word of meaningful) {
      freq.set(word, (freq.get(word) || 0) + 1);
    }
  }

  const sorted = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .map((e) => e[0]);

  const titleWords = pickMeaningfulWords(songTitle, languageSeed).meaningful;
  const symbol = titleWords[0] || sorted[0] || 'pulse';
  const moduleName = sorted.find((w) => w !== symbol) || titleWords[1] || 'midnight';
  const endingKey = titleWords[0] || sorted[sorted.length - 1] || 'forever';
  return { symbol, moduleName, endingKey };
}

function flattenTokensText(tokens) {
  return (Array.isArray(tokens) ? tokens : []).map((t) => String(t?.text ?? '')).join('');
}

function buildCommentPrefix(langId) {
  return langId === 'python' ? '#' : '//';
}

function buildSyntaxLineTokens(rawWords, rawText, langId, patternIdx, lineIdx) {
  const { raw, first, second, last } = pickMeaningfulWords(rawText, lineIdx);
  const safeMid = String(
    raw.length > 2 ? raw.slice(1, raw.length - 1).join(' ') : (raw[1] || rawText)
  ).replace(/"/g, "'");
  const safeRest = String(
    raw.length > 2 ? raw.slice(2).join(' ') : (raw.slice(1).join(' ') || rawText)
  ).replace(/"/g, "'");
  const safeFull = String(rawText || '').replace(/"/g, "'");
  const pType = patternIdx % 8;

  if (langId === 'python') {
    if (pType === 0) {
      return [
        { text: 'if', type: 'keyword' },
        { text: ` ${first} `, type: 'ident' },
        { text: '== ', type: 'operator' },
        { text: `"${safeMid}"`, type: 'string' },
        { text: ': ', type: 'punct' },
        { text: 'return', type: 'keyword' },
        { text: ` ${last}`, type: 'ident' }
      ];
    }
    if (pType === 1) {
      return [
        { text: first, type: 'ident' },
        { text: ' = ', type: 'operator' },
        { text: 'await', type: 'keyword' },
        { text: ` ${second}(`, type: 'fn' },
        { text: `"${safeRest}"`, type: 'string' },
        { text: ')', type: 'punct' }
      ];
    }
    if (pType === 2) {
      return [
        { text: first, type: 'ident' },
        { text: '.', type: 'punct' },
        { text: second, type: 'fn' },
        { text: '(', type: 'punct' },
        { text: `"${safeRest}"`, type: 'string' },
        { text: ')', type: 'punct' }
      ];
    }
    if (pType === 3) {
      return [
        { text: 'async def', type: 'keyword' },
        { text: ` ${first}_${second}(): `, type: 'fn' },
        { text: 'return', type: 'keyword' },
        { text: ` "${safeMid}"`, type: 'string' }
      ];
    }
    if (pType === 4) {
      return [
        { text: 'raise', type: 'keyword' },
        { text: ' RuntimeError(', type: 'type' },
        { text: `"${safeFull}"`, type: 'string' },
        { text: ')', type: 'punct' }
      ];
    }
    if (pType === 5) {
      return [
        { text: 'match', type: 'keyword' },
        { text: ` ${first}: case `, type: 'ident' },
        { text: `"${safeMid}"`, type: 'string' },
        { text: ` => ${last}`, type: 'ident' }
      ];
    }
    if (pType === 6) {
      return [
        { text: 'class', type: 'keyword' },
        { text: ` ${first[0].toUpperCase()}${first.slice(1)}: `, type: 'type' },
        { text: `echo = "${safeRest}"`, type: 'string' }
      ];
    }
    return [
      { text: 'yield from', type: 'keyword' },
      { text: ` ${second}(`, type: 'fn' },
      { text: `"${safeFull}"`, type: 'string' },
      { text: ')', type: 'punct' }
    ];
  }

  if (langId === 'rust') {
    if (pType === 0) {
      return [
        { text: 'if', type: 'keyword' },
        { text: ` ${first} == `, type: 'ident' },
        { text: `"${safeMid}"`, type: 'string' },
        { text: ' { ', type: 'punct' },
        { text: 'return', type: 'keyword' },
        { text: ` ${last}; }`, type: 'ident' }
      ];
    }
    if (pType === 1) {
      return [
        { text: 'let', type: 'keyword' },
        { text: ` ${first} = `, type: 'ident' },
        { text: second, type: 'fn' },
        { text: '(', type: 'punct' },
        { text: `"${safeRest}"`, type: 'string' },
        { text: ').', type: 'punct' },
        { text: 'await', type: 'keyword' },
        { text: ';', type: 'punct' }
      ];
    }
    if (pType === 2) {
      return [
        { text: first, type: 'ident' },
        { text: '.', type: 'punct' },
        { text: second, type: 'fn' },
        { text: '(', type: 'punct' },
        { text: `"${safeRest}"`, type: 'string' },
        { text: ');', type: 'punct' }
      ];
    }
    if (pType === 3) {
      return [
        { text: 'async fn', type: 'keyword' },
        { text: ` ${first}_${second}() { `, type: 'fn' },
        { text: `"${safeFull}"`, type: 'string' },
        { text: ' }', type: 'punct' }
      ];
    }
    if (pType === 4) {
      return [
        { text: 'match', type: 'keyword' },
        { text: ` ${first} { _ => `, type: 'ident' },
        { text: `"${safeRest}"`, type: 'string' },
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
        { text: ` (${first} == `, type: 'ident' },
        { text: `"${safeMid}"`, type: 'string' },
        { text: ') ', type: 'punct' },
        { text: 'return', type: 'keyword' },
        { text: ` ${last};`, type: 'ident' }
      ];
    }
    if (pType === 1) {
      return [
        { text: 'auto', type: 'keyword' },
        { text: ` ${first} = `, type: 'ident' },
        { text: second, type: 'fn' },
        { text: '(', type: 'punct' },
        { text: `"${safeRest}"`, type: 'string' },
        { text: ');', type: 'punct' }
      ];
    }
    if (pType === 2) {
      return [
        { text: first, type: 'ident' },
        { text: '.', type: 'punct' },
        { text: second, type: 'fn' },
        { text: '(', type: 'punct' },
        { text: `"${safeRest}"`, type: 'string' },
        { text: ');', type: 'punct' }
      ];
    }
    if (pType === 3) {
      return [
        { text: 'struct', type: 'keyword' },
        { text: ` ${first} { string s = `, type: 'type' },
        { text: `"${safeFull}"`, type: 'string' },
        { text: '; };', type: 'punct' }
      ];
    }
    return [
      { text: 'throw', type: 'keyword' },
      { text: ' std::runtime_error(', type: 'type' },
      { text: `"${safeFull}"`, type: 'string' },
      { text: ');', type: 'punct' }
    ];
  }

  // JavaScript / TypeScript expressive grammar with 8 rotating patterns
  if (pType === 0) {
    return [
      { text: 'if', type: 'keyword' },
      { text: ' ( ', type: 'punct' },
      { text: first, type: 'ident' },
      { text: ' === ', type: 'operator' },
      { text: `"${safeMid}"`, type: 'string' },
      { text: ' ) ', type: 'punct' },
      { text: 'return', type: 'keyword' },
      { text: ` ${last};`, type: 'ident' }
    ];
  }
  if (pType === 1) {
    return [
      { text: 'const', type: 'keyword' },
      { text: ` ${first} `, type: 'ident' },
      { text: '=', type: 'operator' },
      { text: ' await', type: 'keyword' },
      { text: ` ${second}( `, type: 'fn' },
      { text: `"${safeRest}"`, type: 'string' },
      { text: ' );', type: 'punct' }
    ];
  }
  if (pType === 2) {
    return [
      { text: first, type: 'ident' },
      { text: '.', type: 'punct' },
      { text: second, type: 'fn' },
      { text: '( ', type: 'punct' },
      { text: `"${safeRest}"`, type: 'string' },
      { text: ' );', type: 'punct' }
    ];
  }
  if (pType === 3) {
    return [
      { text: 'async function', type: 'keyword' },
      { text: ` ${first}_${second}() { `, type: 'fn' },
      { text: 'return', type: 'keyword' },
      { text: ` "${safeMid}"; }`, type: 'string' }
    ];
  }
  if (pType === 4) {
    return [
      { text: 'await Promise.all', type: 'keyword' },
      { text: '([ ', type: 'punct' },
      { text: first, type: 'fn' },
      { text: `("${safeMid}"), `, type: 'string' },
      { text: `${last}() ]);`, type: 'ident' }
    ];
  }
  if (pType === 5) {
    return [
      { text: 'switch', type: 'keyword' },
      { text: ` ( ${first} ) { `, type: 'ident' },
      { text: 'case', type: 'keyword' },
      { text: ` "${safeMid}": `, type: 'string' },
      { text: 'return', type: 'keyword' },
      { text: ` ${last}; }`, type: 'ident' }
    ];
  }
  if (pType === 6) {
    return [
      { text: first, type: 'ident' },
      { text: '.', type: 'punct' },
      { text: 'then', type: 'fn' },
      { text: `((${second}) => `, type: 'punct' },
      { text: `"${safeRest}"`, type: 'string' },
      { text: ');', type: 'punct' }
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

function buildImportTokens(langId, symbolWord, moduleWord) {
  if (langId === 'python') {
    return [
      { text: 'from', type: 'keyword' },
      { text: ` ${moduleWord} `, type: 'ident' },
      { text: 'import', type: 'keyword' },
      { text: ` ${symbolWord}`, type: 'ident' }
    ];
  }
  if (langId === 'rust') {
    return [
      { text: 'use', type: 'keyword' },
      { text: ` ${moduleWord}::`, type: 'ident' },
      { text: symbolWord, type: 'fn' },
      { text: ';', type: 'punct' }
    ];
  }
  if (langId === 'cpp') {
    return [
      { text: '#include', type: 'keyword' },
      { text: ` "${moduleWord}.hpp"`, type: 'string' }
    ];
  }
  return [
    { text: 'import', type: 'keyword' },
    { text: ' { ', type: 'punct' },
    { text: symbolWord, type: 'ident' },
    { text: ' } ', type: 'punct' },
    { text: 'from', type: 'keyword' },
    { text: ` "./${moduleWord}"`, type: 'string' },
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
 * Aligns untimed cues to real human vocal phrases (`vocalSegments`) so typing tracks the singer.
 */
export function alignCuesWithVocalSegments(cues, vocalSegments, totalDurationSec) {
  if (!Array.isArray(cues) || cues.length === 0) return cues;
  if (!Array.isArray(vocalSegments) || vocalSegments.length === 0) return cues;

  const aligned = [];
  const totalVocDur = vocalSegments.reduce((s, seg) => s + Math.max(0.4, seg.end - seg.start), 0) || 1;
  const wordWeights = cues.map((c) => Math.max(1, splitRawWords(c.text).length));
  const totalWords = wordWeights.reduce((a, b) => a + b, 0) || 1;

  // Map word progress cumulatively across the detected vocal segments timeline
  let wordAcc = 0;
  for (let i = 0; i < cues.length; i += 1) {
    const segFractionStart = wordAcc / totalWords;
    wordAcc += wordWeights[i];
    const segFractionEnd = wordAcc / totalWords;

    const mapFractionToVocalTime = (frac) => {
      const targetActive = frac * totalVocDur;
      let acc = 0;
      for (const vseg of vocalSegments) {
        const span = Math.max(0.4, vseg.end - vseg.start);
        if (acc + span >= targetActive) {
          return vseg.start + (targetActive - acc);
        }
        acc += span;
      }
      const last = vocalSegments[vocalSegments.length - 1];
      return last ? last.end : (totalDurationSec || 14) * 0.86;
    };

    const start = Math.max(0.4, mapFractionToVocalTime(segFractionStart));
    const end = Math.max(start + 0.7, mapFractionToVocalTime(segFractionEnd) - 0.08);
    const prev = aligned[i - 1];
    const gapBefore = prev ? (start - prev.end >= 1.5) : false;

    aligned.push({
      ...cues[i],
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      gapBefore: cues[i].gapBefore || gapBefore
    });
  }

  return aligned;
}

/**
 * Deterministic organic char reveal progress & latest glyph age for pop-in micro animation.
 */
export function computeLineTypingProgress(line, timeSec, tempoMultiplier = 1, customSpeedScale = 1) {
  if (!line || timeSec < line.start) {
    return { visibleChars: 0, isTyping: false, typingDone: false, lastCharAgeSec: 1 };
  }

  const totalChars = line.charCount || 0;
  if (totalChars === 0) {
    return { visibleChars: 0, isTyping: false, typingDone: true, lastCharAgeSec: 1 };
  }

  const speedFactor = line.lockExactTiming
    ? clamp(customSpeedScale || 1, 0.75, 1.35)
    : clamp((tempoMultiplier || 1) * (customSpeedScale || 1) * (line.speedMultiplier || 1), 0.45, 2.2);
  const cueSpan = Math.max(0.35, line.end - line.start);
  const typingFillRatio = line.lockExactTiming
    ? 0.88
    : (line.isComment ? 0.9 : clamp(0.82 / speedFactor, 0.42, 0.9));
  const typingDuration = Math.max(0.24, cueSpan * typingFillRatio);
  const elapsed = timeSec - line.start;

  if (elapsed >= typingDuration) {
    return {
      visibleChars: totalChars,
      isTyping: false,
      typingDone: true,
      lastCharAgeSec: elapsed - typingDuration + 0.05
    };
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

function buildTerminalOutro({
  fileName,
  language,
  songTitle,
  cues,
  endingKey,
  outroStyle = 'terminal-error',
  customErrorMessage = '',
  customFinalComment = ''
}) {
  const runner = LANG_META[language]?.runner || 'node';
  const cleanTitleWord = sanitizeIdentifier(pickMeaningfulWords(songTitle, 0).first || endingKey || 'forever', 'forever');
  const lastCue = cues[cues.length - 1];
  const lastFn = pickMeaningfulWords(lastCue?.text || 'echo', 1).first;
  const command = runner === './' ? `./${fileName.replace(/\.cpp$/, '')}` : `${runner} ${fileName}`;
  const errorType = outroStyle === 'clean-exit'
    ? 'Status 0'
    : language === 'python'
      ? 'NameError'
      : language === 'rust'
        ? 'panic[E0425]'
        : language === 'cpp'
          ? 'std::runtime_error'
          : 'ReferenceError';
  const commentPrefix = buildCommentPrefix(language);

  const defaultMessage = outroStyle === 'clean-exit'
    ? `Execution finished: "${songTitle}" resolved cleanly.`
    : outroStyle === 'melancholy-trace'
      ? `${cleanTitleWord} faded before returning a value`
      : `${cleanTitleWord} is not defined`;

  return {
    style: outroStyle,
    command,
    errorType,
    message: customErrorMessage.trim() || defaultMessage,
    stackLines: outroStyle === 'clean-exit'
      ? [`process exited with code 0 (${fileName})`]
      : [
          `at ${lastFn} (${fileName}:${Math.max(4, cues.length + 3)}:4)`,
          `at processTicksAndRejections (${fileName}:1:1)`
        ],
    finalComment: customFinalComment.trim()
      ? (customFinalComment.trim().startsWith(commentPrefix) ? customFinalComment.trim() : `${commentPrefix} ${customFinalComment.trim()}`)
      : `${commentPrefix} maybe`
  };
}

/**
 * Compiles lyric cues + song metadata into a complete Syntax-Highlighted Code Film Program.
 */
export function compileLyricsToCodeProgram({
  cues = [],
  totalDurationSec = 14,
  songTitle = 'Heart',
  artist = 'Midnight Studio',
  language = 'javascript',
  theme = 'oled-vscode-amber',
  vocalSegments = null,
  hasManualTimestamps = false,
  lockExactCueTimestamps = false,
  customFileName = '',
  customErrorMessage = '',
  customFinalComment = '',
  outroStyle = 'terminal-error',
  syntaxPatternMode = 'auto-rotate'
} = {}) {
  const safeLang = LANG_META[language] ? language : 'javascript';
  const fileName = slugifyFileName(songTitle, safeLang, customFileName);

  const rawCues = Array.isArray(cues) ? cues : [];
  if (rawCues.length === 0) {
    return {
      fileName,
      language: safeLang,
      theme,
      lines: [],
      terminalOutro: null,
      contentEndSec: 0,
      totalDurationSec: Math.max(2, Number(totalDurationSec) || 10)
    };
  }

  const preserveTimestamps = Boolean(hasManualTimestamps || lockExactCueTimestamps || rawCues[0]?.source === 'auto-transcribed');
  const alignedCues = !preserveTimestamps && Array.isArray(vocalSegments) && vocalSegments.length > 0
    ? alignCuesWithVocalSegments(rawCues, vocalSegments, totalDurationSec)
    : rawCues;

  const { symbol, moduleName, endingKey } = pickPoeticImportPair(alignedCues, songTitle);
  const prefix = buildCommentPrefix(safeLang);

  const lines = [];

  // Header & Import precede Cue 0 without shifting explicit or auto-transcribed timestamps
  const firstCueStart = Math.max(0, Number(alignedCues[0]?.start) || 0);
  const headerEnd = preserveTimestamps
    ? Math.max(0.25, Math.min(0.9, firstCueStart > 0.35 ? firstCueStart * 0.55 : 0.4))
    : Math.max(0.85, Math.min(1.6, firstCueStart > 0.7 ? firstCueStart - 0.1 : 1.0));
  const headerText = safeLang === 'python'
    ? `# ${fileName} - ${songTitle} · ${artist}`
    : `/** ${fileName} - ${songTitle} · ${artist} */`;

  lines.push({
    id: 'code_header',
    start: 0,
    end: headerEnd,
    isHeader: true,
    isComment: true,
    lockExactTiming: preserveTimestamps,
    rawLyric: `${songTitle} - ${artist}`,
    zoomBias: 0.94,
    pauseAfter: 0.08,
    tokens: [{ text: headerText, type: 'comment' }]
  });

  const importStart = preserveTimestamps ? Math.min(0.12, headerEnd * 0.4) : Number((headerEnd * 0.52).toFixed(3));
  const importEnd = preserveTimestamps
    ? Math.max(importStart + 0.25, Math.min(firstCueStart > 0.2 ? firstCueStart : 0.95, 1.0))
    : Number((importStart + 0.95).toFixed(3));
  lines.push({
    id: 'code_import',
    start: importStart,
    end: importEnd,
    isImport: true,
    lockExactTiming: preserveTimestamps,
    rawLyric: 'import',
    zoomBias: 0.98,
    pauseAfter: 0.1,
    tokens: buildImportTokens(safeLang, symbol, moduleName)
  });

  // Never push start timestamps forward when locked to audio/LRC timestamps
  const lyricAnchorOffset = preserveTimestamps ? 0 : (firstCueStart < 1.25 ? 1.25 - firstCueStart : 0);

  let prevEnd = preserveTimestamps ? 0 : importEnd;
  let patternCursor = 0;

  for (let i = 0; i < alignedCues.length; i += 1) {
    const cue = alignedCues[i];
    const parsedLine = parseInlineLineDirectives(cue.text);
    const cleanText = parsedLine.cleanText || cue.text;

    const start = Number((Math.max(0, Number(cue.start) || 0) + lyricAnchorOffset).toFixed(3));
    const end = Number(Math.max(start + 0.55, (Number(cue.end) || (start + 2.4)) + lyricAnchorOffset).toFixed(3));
    const gap = start - prevEnd;

    const gapThreshold = preserveTimestamps ? 1.5 : SKILL_CAMERA_CONFIG.pauseThresholdSec;
    if (i > 0 && (gap > gapThreshold || (cue.gapBefore && gap >= 1.0))) {
      const commentStart = Number((prevEnd + 0.12).toFixed(3));
      const commentEnd = Number(Math.max(commentStart + 0.45, start - 0.12).toFixed(3));
      lines.push({
        id: `code_pause_${i}`,
        start: commentStart,
        end: commentEnd,
        isComment: true,
        lockExactTiming: preserveTimestamps,
        rawLyric: '...',
        zoomBias: 0.95,
        pauseAfter: 0.12,
        tokens: [{ text: `${prefix} ...........`, type: 'comment' }]
      });
    }

    const fixedPattern = syntaxPatternMode === 'auto-rotate' ? null : Number(syntaxPatternMode);
    const chosenPattern = Number.isFinite(fixedPattern) ? fixedPattern : (patternCursor % 8);
    patternCursor += splitRawWords(cleanText).length <= 3 ? 2 : 1;

    const tokens = buildSyntaxLineTokens(splitRawWords(cleanText), cleanText, safeLang, chosenPattern, i);
    const defaultBias = splitRawWords(cleanText).length <= 4 ? 1.07 : splitRawWords(cleanText).length >= 9 ? 0.93 : 1.0;

    lines.push({
      id: `code_line_${i + 1}`,
      start,
      end,
      rawLyric: cleanText,
      lockExactTiming: preserveTimestamps,
      zoomBias: parsedLine.zoomOverride || defaultBias,
      glitchBoost: parsedLine.glitchBoost,
      lineAccentColor: parsedLine.colorOverride || null,
      lineTransition: parsedLine.transitionOverride || null,
      speedMultiplier: parsedLine.speedMultiplier || 1,
      pauseAfter: 0.12,
      tokens
    });

    prevEnd = end;
  }

  const lastCueEnd = lines[lines.length - 1]?.end || 6;
  let contentEndSec;
  let computedTotalDuration;

  if (preserveTimestamps && Number(totalDurationSec) > 0) {
    // Respect exact uploaded clip duration cleanly without inflating to fake 00:30
    const clipDur = Math.max(2, Number(totalDurationSec));
    const tailReserve = Math.max(1.4, Math.min(3.4, clipDur * 0.13));
    contentEndSec = Number(Math.min(lastCueEnd, Math.max(1.2, clipDur - tailReserve)).toFixed(3));
    computedTotalDuration = Number(Math.max(clipDur, lastCueEnd + 1.2).toFixed(3));
  } else {
    contentEndSec = Number(Math.max(lastCueEnd, totalDurationSec + lyricAnchorOffset).toFixed(3));
    const outroDuration = outroStyle === 'silent-fade'
      ? 2.2
      : Math.max(2.6, Math.min(5.2, contentEndSec * SKILL_CAMERA_CONFIG.outroRatio));
    computedTotalDuration = Number((contentEndSec + outroDuration).toFixed(3));
  }

  const enrichedLines = lines.map(enrichLineMetrics);
  const terminalOutro = buildTerminalOutro({
    fileName,
    language: safeLang,
    songTitle,
    cues: alignedCues,
    endingKey,
    outroStyle,
    customErrorMessage,
    customFinalComment
  });

  return {
    fileName,
    language: safeLang,
    theme,
    lines: enrichedLines,
    terminalOutro,
    contentEndSec,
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
  const { clamp } = helpers;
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
