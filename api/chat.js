import crypto from 'node:crypto';
import { TOOLS_CATALOG_DATA } from '../frontend/src/shared/config/toolsMetadata.js';

const AUDIO_LYRIC_LRU_MAX = 100;
const AUDIO_LYRIC_CACHE = new Map();

export function getCachedAudioLyrics(cacheKey) {
  if (!cacheKey || !AUDIO_LYRIC_CACHE.has(cacheKey)) return null;
  const val = AUDIO_LYRIC_CACHE.get(cacheKey);
  // Refresh LRU recency
  AUDIO_LYRIC_CACHE.delete(cacheKey);
  AUDIO_LYRIC_CACHE.set(cacheKey, val);
  return val;
}

export function setCachedAudioLyrics(cacheKey, value) {
  if (!cacheKey || !value) return;
  if (AUDIO_LYRIC_CACHE.has(cacheKey)) {
    AUDIO_LYRIC_CACHE.delete(cacheKey);
  } else if (AUDIO_LYRIC_CACHE.size >= AUDIO_LYRIC_LRU_MAX) {
    const oldestKey = AUDIO_LYRIC_CACHE.keys().next().value;
    if (oldestKey !== undefined) AUDIO_LYRIC_CACHE.delete(oldestKey);
  }
  AUDIO_LYRIC_CACHE.set(cacheKey, value);
}

// Bangun katalog dan urutan tur KuroBot secara dinamis dari Single Source of Truth
const TOUR_ORDER = TOOLS_CATALOG_DATA.map((item) => item.id);

const KURO_TOOLS = Object.fromEntries(
  TOOLS_CATALOG_DATA.map((item) => [
    item.id,
    {
      id: item.id,
      category: item.category || 'utility',
      name: item.defaultName || item.id,
      element_id: `tool-${item.id}`,
      keywords: Array.isArray(item.keywords) ? item.keywords : [item.defaultName?.toLowerCase() || item.id],
      desc: item.botSummary || item.defaultDesc || '',
      howToUse: item.howToUse || ''
    }
  ])
);

const BASE_ECOSYSTEM_KEYWORDS = [
  'kuro', 'kurobot', 'alltoolskuro', 'alltools', 'studio', 'fitur', 'alat', 'tool',
  'menu', 'panduan', 'cara pakai', 'cara menggunakan', 'gmn cara', 'gimana cara', 'cara pakenya',
  'bantuan', 'tour', 'tur', 'gratis', 'update', 'pembaruan', 'apk', 'aplikasi',
  'web', 'website', 'situs', 'platform', 'fungsi', 'kegunaan', 'manfaat', 'tujuan'
];

const SHORT_TOPIC_TOKENS = new Set(['ig', 'yt', 'am', 'sw', 'jj', 'qr', 'tt', 'ip', 'ai', 'wa', 'id']);

const DYNAMIC_TOOL_KEYWORDS = Array.from(
  new Set(
    TOOLS_CATALOG_DATA.flatMap((item) => [
      String(item.defaultName || '').toLowerCase(),
      String(item.id || '').toLowerCase(),
      ...(Array.isArray(item.keywords) ? item.keywords.map((k) => String(k || '').toLowerCase()) : [])
    ]).filter(Boolean)
  )
);

const WHISPER_HALLUCINATION_RE = /^(thanks?\s+(you\s+)?for\s+watching|please\s+subscribe|subscribe\b|mbc\b|amara\.org|sous-titres|sottotitoli|subtitles\s+by|\.+|\s*)$/i;

function sanitizeEnvSecret(val) {
  if (!val) return '';
  return String(val).replace(/[\s\r\n\u200B-\u200D\uFEFF"'`]/g, '').trim();
}

/**
 * Splits comma/newline-separated API keys safely, removing whitespace, quotes, and invisible chars.
 */
export function parseKeyPool(...rawEnvValues) {
  const keys = [];
  const seen = new Set();
  for (const raw of rawEnvValues) {
    if (!raw) continue;
    const parts = String(raw).split(/[\s,;\r\n]+/);
    for (const part of parts) {
      const clean = sanitizeEnvSecret(part);
      if (clean.length >= 4 && !seen.has(clean)) {
        seen.add(clean);
        keys.push(clean);
      }
    }
  }
  return keys;
}

function resolveGroqKeys() {
  return parseKeyPool(process.env.GROQ_API_KEYS, process.env.GROQ_API_KEY);
}

function resolveCleanGeminiKeys() {
  return parseKeyPool(
    process.env.GEMINI_API_KEYS,
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.AI_GEMINIKURO_KEY
  );
}

function redactSecrets(text, extraSecrets = []) {
  let out = String(text || '');
  for (const s of extraSecrets) {
    if (s && s.length >= 6) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  return out
    .replace(/gsk_[a-zA-Z0-9_-]{8,}/g, '[REDACTED_GROQ]')
    .replace(/AIza[a-zA-Z0-9_-]{8,}/g, '[REDACTED_GEMINI]');
}

function cleanServerSungText(text) {
  return String(text || '')
    .replace(/[♪♫🎵🎶✨⭐★☆]/g, ' ')
    .replace(/[\[(]\s*(music|musik|singing|song|vocals?|instrumental|applause|laughter|cheering|silence|blank_audio|inaudible|foreign)[^\])]*[\])]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isWhisperHallucination(text) {
  const clean = cleanServerSungText(text);
  if (!clean) return true;
  if (WHISPER_HALLUCINATION_RE.test(clean)) return true;
  // Filter single-character or non-alphanumeric symbol spam
  if (/^[^\p{L}\p{N}]+$/u.test(clean)) return true;
  if (/^(.)\1{5,}$/.test(clean.replace(/\s+/g, ''))) return true;
  return false;
}

/**
 * Groups Whisper word-level or segment-level timestamps into natural lyric phrase lines
 * using inter-word pause thresholds (>= 0.45s), max words per line (6-8), and punctuation.
 */
export function groupWhisperWordsToLines(words = [], segments = [], durationSec = 30) {
  const safeMaxDur = Math.max(1, Number(durationSec) || 30);
  const grouped = [];

  if (Array.isArray(words) && words.length > 0) {
    let bucket = [];
    const flushBucket = () => {
      if (bucket.length === 0) return;
      const joined = cleanServerSungText(
        bucket.map((w) => String(w.word || w.text || '').trim()).filter(Boolean).join(' ').replace(/\s+([.,!?;:])/g, '$1')
      );
      if (!isWhisperHallucination(joined)) {
        const rawStart = Math.max(0, Number(bucket[0].start) || 0);
        const rawEnd = Math.min(safeMaxDur, Math.max(rawStart + 0.45, Number(bucket[bucket.length - 1].end) || (rawStart + 1.2)));
        grouped.push({
          start: Number(rawStart.toFixed(3)),
          end: Number(rawEnd.toFixed(3)),
          text: joined,
          confidence: 0.92
        });
      }
      bucket = [];
    };

    for (let i = 0; i < words.length; i += 1) {
      const curr = words[i];
      const wText = cleanServerSungText(curr?.word ?? curr?.text ?? '');
      if (!wText) continue;

      if (bucket.length > 0) {
        const prev = bucket[bucket.length - 1];
        const gap = (Number(curr.start) || 0) - (Number(prev.end) || 0);
        const reachedSoftCap = bucket.length >= 6 && (gap >= 0.2 || /[,.;!?]$/.test(String(prev.word || '')));
        if (gap >= 0.45 || bucket.length >= 8 || reachedSoftCap) {
          flushBucket();
        }
      }

      bucket.push(curr);

      if (/[.!?]$/.test(wText) && bucket.length >= 2) {
        flushBucket();
      }
    }
    flushBucket();
  } else if (Array.isArray(segments) && segments.length > 0) {
    for (const seg of segments) {
      const txt = cleanServerSungText(seg?.text || '');
      if (isWhisperHallucination(txt)) continue;
      const start = Math.max(0, Math.min(safeMaxDur - 0.3, Number(seg.start) || 0));
      const end = Math.max(start + 0.45, Math.min(safeMaxDur, Number(seg.end) || (start + 2.5)));
      grouped.push({
        start: Number(start.toFixed(3)),
        end: Number(end.toFixed(3)),
        text: txt,
        confidence: 0.88
      });
    }
  }

  // Enforce monotonic ordering cleanly
  for (let i = 1; i < grouped.length; i += 1) {
    if (grouped[i].start < grouped[i - 1].end) {
      grouped[i - 1].end = Number(Math.max(grouped[i - 1].start + 0.35, grouped[i].start - 0.03).toFixed(3));
    }
  }

  return grouped;
}

function safeParseJsonObject(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch {
    const braceMatch = cleaned.match(/\{[\s\S]*\}/);
    if (braceMatch) {
      try {
        return JSON.parse(braceMatch[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function runGroqWhisperEngine({ audioBase64, mimeType, durationSec, languageHint, groqKey }) {
  const audioBytes = Buffer.from(audioBase64, 'base64');
  const ext = mimeType.includes('mp3') || mimeType.includes('mpeg') ? 'mp3' : 'wav';
  const models = ['whisper-large-v3-turbo', 'whisper-large-v3'];
  const errors = [];

  for (const modelName of models) {
    try {
      const form = new FormData();
      form.append('file', new Blob([audioBytes], { type: mimeType }), `segment.${ext}`);
      form.append('model', modelName);
      form.append('response_format', 'verbose_json');
      form.append('timestamp_granularities[]', 'word');
      form.append('timestamp_granularities[]', 'segment');
      form.append('temperature', '0');
      form.append('prompt', 'Sung song lyrics transcription. Write every sung word accurately.');
      if (languageHint && languageHint !== 'auto') {
        form.append('language', languageHint);
      }

      const upstream = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${groqKey}`
        },
        body: form
      });

      const payload = await upstream.json().catch(() => null);
      if (!upstream.ok) {
        const errMsg = payload?.error?.message || `HTTP ${upstream.status}`;
        errors.push(`Groq (${modelName}): ${redactSecrets(errMsg, [groqKey])}`);
        if (upstream.status === 401 || upstream.status === 403 || upstream.status === 429) {
          break; // Immediately rotate to next API key in pool
        }
        continue;
      }

      const lines = groupWhisperWordsToLines(payload?.words || [], payload?.segments || [], durationSec);
      const detectedLang = String(payload?.language || languageHint || 'auto').slice(0, 16);
      const suggestedTitle = lines[0]?.text
        ? lines[0].text.split(/\s+/).slice(0, 4).join(' ')
        : 'Untitled Track';
      const rawSample = String(payload?.text || '').slice(0, 140);

      if (lines.length === 0) {
        errors.push(`Groq (${modelName}): 0 sung lines extracted`);
        continue;
      }

      return {
        ok: true,
        provider: 'groq-whisper',
        model: modelName,
        hasVocals: lines.length > 0,
        detectedLanguage: detectedLang,
        suggestedTitle,
        lines,
        diagnostics: {
          modelId: modelName,
          passUsed: 'cloud-groq',
          rawTextSample: rawSample,
          chunkCount: lines.length
        },
        errors
      };
    } catch (err) {
      errors.push(`Groq (${modelName}): ${redactSecrets(err.message, [groqKey])}`);
    }
  }

  return { ok: false, errors };
}

async function runGeminiAudioEngine({ audioBase64, mimeType, durationSec, languageHint, geminiKey }) {
  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  const errors = [];

  const langGuide = languageHint && languageHint !== 'auto'
    ? `Utamakan transkripsi bahasa vokal "${languageHint}".`
    : 'Deteksi otomatis bahasa apa pun yang dinyanyikan (Indonesia, Inggris, Jepang, Korea, Arab, Spanyol, Mandarin, campuran).';

  const systemPrompt = [
    'Dengarkan suara vokal nyanyian secara teliti dalam klip audio ini.',
    langGuide,
    `Durasi total klip adalah ${durationSec.toFixed(2)} detik (dimulai dari 0.00 detik lokal).`,
    'Kembalikan HANYA JSON valid dengan format:',
    '{"hasVocals":true,"detectedLanguage":"en","suggestedTitle":"judul singkat","lines":[{"start":0.45,"end":3.60,"text":"baris lirik persis sesuai nyanyian","confidence":0.94}]}',
    'Aturan ketat:',
    '1. Pecah menjadi baris pendek 3-9 kata dengan timestamp "start" dan "end" presisi saat penyanyi mulai dan berhenti mengucapkan baris tersebut.',
    '2. JANGAN mengarang lirik di bagian musik instrumental tanpa suara manusia.',
    '3. Jika seluruh klip instrumental/bisu tanpa nyanyian manusia, kembalikan {"hasVocals":false,"detectedLanguage":"instrumental","suggestedTitle":"","lines":[]}.'
  ].join('\n');

  for (const modelName of models) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
      const upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': geminiKey
        },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: systemPrompt },
                {
                  inlineData: {
                    mimeType,
                    data: audioBase64
                  }
                }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json'
          }
        })
      });

      const payload = await upstream.json().catch(() => null);
      if (!upstream.ok) {
        const errMsg = payload?.error?.message || `HTTP ${upstream.status}`;
        errors.push(`Gemini (${modelName}): ${redactSecrets(errMsg, [geminiKey])}`);
        if (upstream.status === 401 || upstream.status === 403 || upstream.status === 429) {
          break; // Immediately rotate to next Gemini key in pool
        }
        continue;
      }

      const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = safeParseJsonObject(rawText);
      if (!parsed || !Array.isArray(parsed.lines)) {
        errors.push(`Gemini (${modelName}): Format JSON respons tidak valid.`);
        continue;
      }

      const lines = parsed.lines
        .filter((item) => item && typeof item.text === 'string' && !isWhisperHallucination(item.text))
        .map((item) => {
          const s = Math.max(0, Math.min(durationSec - 0.3, Number(item.start) || 0));
          const e = Math.max(s + 0.5, Math.min(durationSec, Number(item.end) || (s + 2.8)));
          return {
            start: Number(s.toFixed(3)),
            end: Number(e.toFixed(3)),
            text: item.text.trim(),
            confidence: Number(item.confidence ?? 0.9)
          };
        })
        .sort((a, b) => a.start - b.start);

      return {
        ok: true,
        provider: 'gemini-audio',
        model: modelName,
        hasVocals: parsed.hasVocals !== false && lines.length > 0,
        detectedLanguage: String(parsed.detectedLanguage || languageHint || 'auto'),
        suggestedTitle: String(parsed.suggestedTitle || lines[0]?.text?.split(/\s+/).slice(0, 4).join(' ') || ''),
        lines,
        errors
      };
    } catch (err) {
      errors.push(`Gemini (${modelName}): ${redactSecrets(err.message, [geminiKey])}`);
    }
  }

  return { ok: false, errors };
}

async function handleTranscribeLyricAudioAction(rawBody, res) {
  const audioBase64 = typeof rawBody.audioBase64 === 'string' ? rawBody.audioBase64.trim() : '';
  const mimeType = typeof rawBody.mimeType === 'string' && rawBody.mimeType.startsWith('audio/')
    ? rawBody.mimeType.trim()
    : 'audio/wav';
  const durationSec = Math.max(1, Math.min(90, Number(rawBody.durationSec) || 28));
  const offsetSec = Math.max(0, Number(rawBody.offsetSec) || 0);
  const languageHint = typeof rawBody.languageHint === 'string' ? rawBody.languageHint.trim() : 'auto';
  const clientHash = typeof rawBody.audioHash === 'string' ? rawBody.audioHash.trim().slice(0, 128) : '';

  if (!audioBase64 || audioBase64.length < 120) {
    return res.status(400).json({
      ok: false,
      success: false,
      code: 'MISSING_AUDIO_DATA',
      message: 'Payload audioBase64 kosong atau tidak valid.'
    });
  }

  if (audioBase64.length > 3_800_000) {
    return res.status(413).json({
      ok: false,
      success: false,
      code: 'AUDIO_PAYLOAD_TOO_LARGE',
      message: 'Potongan audio terlalu besar (maksimal < 3.8 MB base64 per chunk).'
    });
  }

  const audioHash = clientHash || crypto.createHash('sha256').update(audioBase64).digest('hex');
  const cacheKey = `${audioHash}:${languageHint}`;
  const cachedHit = getCachedAudioLyrics(cacheKey);
  if (cachedHit) {
    return res.status(200).json({
      ...cachedHit,
      cached: true,
      offsetSec,
      durationSec
    });
  }

  const groqKeys = resolveGroqKeys();
  const geminiKeys = resolveCleanGeminiKeys();
  const providerErrors = [];

  if (groqKeys.length === 0 && geminiKeys.length === 0) {
    return res.status(200).json({
      ok: false,
      success: false,
      code: 'SERVER_QUOTA_OR_KEY_UNAVAILABLE',
      shouldUseLocalWhisper: true,
      message: 'API key cloud server belum diatur. Otomatis beralih ke Local Browser Whisper AI (Unlimited).',
      providerErrors: ['Tidak ada GROQ_API_KEY / GEMINI_API_KEY di env server']
    });
  }

  // Engine A: Multi-key rotation over Groq Whisper pool
  for (let kIdx = 0; kIdx < groqKeys.length; kIdx += 1) {
    const groqRes = await runGroqWhisperEngine({
      audioBase64,
      mimeType,
      durationSec,
      languageHint,
      groqKey: groqKeys[kIdx]
    });
    providerErrors.push(...(groqRes.errors || []));
    if (groqRes.ok) {
      const okPayload = {
        ok: true,
        success: true,
        provider: groqRes.provider,
        model: groqRes.model,
        cached: false,
        offsetSec,
        durationSec,
        hasVocals: groqRes.hasVocals,
        detectedLanguage: groqRes.detectedLanguage,
        suggestedTitle: groqRes.suggestedTitle,
        lines: groqRes.lines,
        diagnostics: groqRes.diagnostics || {
          modelId: groqRes.model,
          passUsed: 'cloud-groq',
          rawTextSample: groqRes.lines[0]?.text || '',
          chunkCount: groqRes.lines.length
        }
      };
      if (groqRes.lines.length > 0) {
        setCachedAudioLyrics(cacheKey, okPayload);
      }
      return res.status(200).json(okPayload);
    }
  }

  // Engine B: Multi-key rotation over Gemini Audio pool
  for (let kIdx = 0; kIdx < geminiKeys.length; kIdx += 1) {
    const gemRes = await runGeminiAudioEngine({
      audioBase64,
      mimeType,
      durationSec,
      languageHint,
      geminiKey: geminiKeys[kIdx]
    });
    providerErrors.push(...(gemRes.errors || []));
    if (gemRes.ok) {
      const okPayload = {
        ok: true,
        success: true,
        provider: gemRes.provider,
        model: gemRes.model,
        cached: false,
        offsetSec,
        durationSec,
        hasVocals: gemRes.hasVocals,
        detectedLanguage: gemRes.detectedLanguage,
        suggestedTitle: gemRes.suggestedTitle,
        lines: gemRes.lines,
        diagnostics: {
          modelId: gemRes.model,
          passUsed: 'cloud-gemini',
          rawTextSample: gemRes.lines[0]?.text || '',
          chunkCount: gemRes.lines.length
        }
      };
      if (gemRes.lines.length > 0) {
        setCachedAudioLyrics(cacheKey, okPayload);
      }
      return res.status(200).json(okPayload);
    }
  }

  return res.status(200).json({
    ok: false,
    success: false,
    code: 'SERVER_QUOTA_OR_KEY_UNAVAILABLE',
    shouldUseLocalWhisper: true,
    message: 'Mesin cloud mencapai batas/gagal merespons. Otomatis beralih ke Local Whisper AI.',
    providerErrors
  });
}

async function handleVerifyAudioLyricsAction(rawBody, res) {
  const audioBase64 = typeof rawBody.audioBase64 === 'string' ? rawBody.audioBase64.trim() : '';
  const mimeType = typeof rawBody.mimeType === 'string' && rawBody.mimeType.startsWith('audio/')
    ? rawBody.mimeType.trim()
    : 'audio/wav';
  const expectedLyrics = typeof rawBody.lyricsText === 'string' ? rawBody.lyricsText.trim().slice(0, 1200) : '';

  const geminiKeys = resolveCleanGeminiKeys();
  const geminiKey = geminiKeys[0] || '';
  if (!geminiKey || !audioBase64) {
    return res.status(200).json({
      ok: false,
      success: false,
      skipped: true,
      code: !geminiKey ? 'AI_KEY_MISSING' : 'MISSING_AUDIO_DATA'
    });
  }

  try {
    const gem = await runGeminiAudioEngine({
      audioBase64,
      mimeType,
      durationSec: 20,
      languageHint: 'auto',
      geminiKey
    });

    if (!gem.ok) {
      return res.status(200).json({ ok: false, success: false, skipped: true, code: 'UPSTREAM_FAIL' });
    }

    const heardText = gem.lines.map((l) => l.text).join(' ').trim();
    const expectedTokens = expectedLyrics.toLowerCase().split(/\W+/).filter((w) => w.length >= 3);
    const heardTokens = heardText.toLowerCase().split(/\W+/).filter((w) => w.length >= 3);
    const hits = expectedTokens.filter((w) => heardTokens.includes(w));
    const ratio = expectedTokens.length > 0 ? hits.length / expectedTokens.length : 1;

    return res.status(200).json({
      ok: true,
      success: true,
      hasVocals: gem.hasVocals,
      transcriptSnippet: heardText.slice(0, 180),
      matchConfidence: Number(ratio.toFixed(2)),
      isMatch: !gem.hasVocals || ratio >= 0.25
    });
  } catch {
    return res.status(200).json({ ok: false, success: false, skipped: true, code: 'FETCH_ERROR' });
  }
}

function cleanSpeechText(text) {
  if (!text) return '';
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/_(.*?)_/g, '$1')
    .replace(/#{1,6}\s+/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();
}

function isProfaneOrAbusive(text) {
  const abusivePatterns = [
    /\b(nigga|nigger|negro|niggas|niggers|chink|spic|kike|faggot|retard)\b/i,
    /\b(anjing|asw|asu|babi|kontol|kontl|kntl|memek|mmk|jembut|peler|pepek|bangsat|bgst|bngst|bajingan|pantek|itil)\b/i,
    /\b(goblok|gblk|tolol|bego|idiot|bodoh|bodo|pekok|tai|taik|kampret|ngentot|ngntt|ngentd|bokep|porno|sange|lonte|perek|jablay|bencong|banci|anj|anjr|anjir)\b/i,
    /\b(fuck|shit|bitch|asshole|bastard|dick|pussy|cunt|motherfucker|whore|slut|kelamin|titit|tetek|toket|penis|vagina)\b/i
  ];
  return abusivePatterns.some((regex) => regex.test(text));
}

function isGibberishOrRandom(text) {
  const clean = text.trim();
  if (!clean || clean.length < 2) return true;
  if (/^[^a-zA-Z0-9\s]+$/.test(clean)) return true;
  if (/^(.)\1{4,}$/.test(clean)) return true;
  if (/^[b-df-hj-np-tv-z]{5,}$/i.test(clean)) return true;
  return false;
}

function isFriendlyGreeting(text) {
  const clean = text.toLowerCase().trim();
  if (clean === 'p' || clean === 'halo' || clean === 'hai' || clean === 'hi' || clean === 'hei') return true;
  return /\b(halo|hai|hi|hei|salam|assalamualaikum|pagi|siang|sore|malam|halo kuro|hai kuro|kurobot|kuro)\b/i.test(clean);
}

function isWebIntroOrIdentityQuery(text) {
  const clean = text.toLowerCase().trim();
  const webIntroPatterns = [
    /\b(ini\s+)?(web|website|situs|laman|portal|platform|app|apk|aplikasi)\s+(apa|apaan|apa ya|apasi|apaan nih|apa nih|apa tuh|apaan tuh|tentang apa|buat apa|tujuannya apa|fungsinya apa|gunanya apa|kegunaannya apa)\b/i,
    /\b(web|website|situs|laman|portal|platform|app|apk|aplikasi)\s+(apa\s+ini|apaan\s+ini|apa\s+nih|apaan\s+nih|apa\s+tuh|apaan\s+tuh|ini\s+apa|ini\s+apaan)\b/i,
    /\b(apa|apaan)\s+(fungsi|kegunaan|manfaat|tujuan|maksud)\s+(dari\s+)?(web|website|situs|aplikasi|apk|platform|alltoolskuro|alltools|kuro)\b/i,
    /\b(web|website|situs|aplikasi|platform|alltoolskuro|alltools)\s+(ini\s+)?(buat apa|bisa apa|bisa ngapain|fungsinya apa|gunanya apa|tentang apa|isinya apa)\b/i,
    /\b(apa\s+itu|apaan\s+sih|apa\s+sih|apa\s+artinya)\s+(alltoolskuro|alltools|kuro\s*studio|web\s+ini|situs\s+ini|aplikasi\s+ini)\b/i,
    /\b(alltoolskuro|alltools|kuro\s*studio)\s+(itu\s+)?(apa|apaan|web apa|situs apa|aplikasi apa|buat apa)\b/i,
    /\b(bisa\s+ngapain\s+aja|bisa\s+buat\s+apa|bisa\s+apa\s+aja|ada\s+apa\s+aja|gunanya\s+apa|fungsinya\s+apa)\s*(di\s+)?(sini|web ini|situs ini|aplikasi ini|alltoolskuro)?\b/i,
    /\b(jelasin|ceritakan|kasih tau|info|penjelasan)\s+(tentang\s+)?(web|website|situs|alltoolskuro|platform)\b/i,
    /\b(kegunaan|fungsi|manfaat|tujuan)\s+(web|website|situs|aplikasi)\b/i,
    /^(web apa|situs apa|aplikasi apa|apk apa|ini web apa|web apa ini|situs ini apa|ini situs apa|alltoolskuro apa)(\s*\?*)$/i
  ];
  return webIntroPatterns.some((regex) => regex.test(clean));
}

function isAllToolsKuroTopic(text) {
  const clean = text.toLowerCase();
  if (isFriendlyGreeting(clean) || isWebIntroOrIdentityQuery(clean)) return true;

  if (BASE_ECOSYSTEM_KEYWORDS.some((kw) => clean.includes(kw))) return true;

  for (const kw of DYNAMIC_TOOL_KEYWORDS) {
    if (kw.length <= 3 || SHORT_TOPIC_TOKENS.has(kw)) {
      if (new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(clean)) return true;
    } else if (clean.includes(kw)) {
      return true;
    }
  }
  return false;
}

function detectToolMention(text) {
  const clean = text.toLowerCase();
  let bestId = null;
  let bestScore = 0;

  for (const [toolId, toolData] of Object.entries(KURO_TOOLS)) {
    let score = 0;
    const lowerName = toolData.name.toLowerCase();
    if (clean.includes(lowerName)) score += 100;
    if (new RegExp(`\\b${toolId.toLowerCase()}\\b`, 'i').test(clean)) score += 60;

    for (const kw of toolData.keywords) {
      const k = String(kw || '').toLowerCase();
      if (!k) continue;
      if (k.length <= 3 || SHORT_TOPIC_TOKENS.has(k)) {
        if (new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(clean)) {
          score += 20;
        }
      } else if (clean.includes(k)) {
        score += 25 + Math.min(20, k.length);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestId = toolId;
    }
  }
  return bestScore > 0 ? bestId : null;
}

function buildDynamicOverviewReply() {
  const categoryLabels = {
    downloader: 'Downloader & Preset',
    file: 'Dokumen & Konversi',
    creative: 'Studio & Kreatif',
    utility: 'Utilitas, AI & WA'
  };

  const lines = ['downloader', 'file', 'creative', 'utility']
    .map((cat, idx) => {
      const names = TOOLS_CATALOG_DATA.filter((item) => item.category === cat).map((item) => item.defaultName);
      if (names.length === 0) return null;
      return `${idx + 1}. ${categoryLabels[cat]} (${names.length}): ${names.join(', ')}.`;
    })
    .filter(Boolean);

  return (
    `AllToolsKuro memiliki ${TOUR_ORDER.length} alat utama siap pakai:\n` +
    lines.join('\n') +
    `\n\nKlik tombol "Jelaskan Semua Fitur (${TOUR_ORDER.length})" untuk memulai tur otomatis 1/${TOUR_ORDER.length} sampai ${TOUR_ORDER.length}/${TOUR_ORDER.length}. Fitur mana yang ingin Anda coba?`
  );
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(200).json({
      status: 'online',
      service: 'KuroBot AI Assistant Engine',
      toolsCount: TOUR_ORDER.length
    });
  }

  try {
    let rawBody = req.body;
    if (typeof rawBody === 'string') {
      try {
        rawBody = JSON.parse(rawBody);
      } catch {
        rawBody = {};
      }
    }

    const action = rawBody && typeof rawBody === 'object' ? rawBody.action : null;
    if (action === 'transcribeLyricAudio') {
      return await handleTranscribeLyricAudioAction(rawBody, res);
    }
    if (action === 'verifyAudioLyrics') {
      return await handleVerifyAudioLyricsAction(rawBody, res);
    }

    const message = (rawBody && typeof rawBody === 'object' && typeof rawBody.message === 'string')
      ? rawBody.message
      : (req.query && typeof req.query.message === 'string' ? req.query.message : '');

    const userName = (rawBody && typeof rawBody === 'object' && typeof rawBody.userName === 'string' && rawBody.userName.trim())
      ? rawBody.userName.trim()
      : (req.query && typeof req.query.userName === 'string' ? req.query.userName.trim() : 'Kawan');

    const cleanMsg = message.trim();
    const lowerMsg = cleanMsg.toLowerCase();

    if (isProfaneOrAbusive(lowerMsg)) {
      const wCount = (typeof rawBody.warningCount === 'number' && rawBody.warningCount >= 1 && rawBody.warningCount <= 3)
        ? rawBody.warningCount
        : 1;

      let angerReply = `? Hmph! ${userName}, kata-kata itu tidak sopan sama sekali! Tolong jaga bahasamu ya, jangan membuat Kuro kesal! (Peringatan 1/3)`;
      if (wCount === 2) {
        angerReply = `? Mou! Sudah kubilang jangan bicara kasar, ${userName}! Kalau kamu mengulanginya sekali lagi, Kuro benar-benar akan ngambek dan tidak mau bicara denganmu lagi! (Peringatan 2/3)`;
      } else if (wCount >= 3) {
        angerReply = `? Cukup! Aku benar-benar marah dan ngambek padamu, ${userName}! Jangan ajak aku bicara selama 30 menit ke depan! Hmph! (Peringatan 3/3)`;
      }

      return res.status(200).json({
        reply: angerReply,
        is_valid_context: false,
        isValidContext: false,
        is_abusive: true,
        isAbusive: true,
        warning_level: wCount,
        warningLevel: wCount,
        animation: 'angry',
        action: 'none'
      });
    }

    if (isWebIntroOrIdentityQuery(lowerMsg)) {
      return res.status(200).json({
        reply: `Halo ${userName}! AllToolsKuro adalah studio web serbaguna berisi ${TOUR_ORDER.length} utilitas gratis langsung di browser (mulai dari Media Downloader, Konversi PDF, Edit Foto/Video, Safelink Resolver, hingga Stiker Suara WA & AM Premium Activator).\n\nKlik tombol Tour Web kapan saja untuk panduan 1/${TOUR_ORDER.length} sampai ${TOUR_ORDER.length}/${TOUR_ORDER.length}!`,
        is_valid_context: true,
        isValidContext: true,
        animation: 'wave',
        action: 'none'
      });
    }

    if (isFriendlyGreeting(lowerMsg)) {
      return res.status(200).json({
        reply: `Halo ${userName}! Kuro siap menemanimu menjelajahi ${TOUR_ORDER.length} fitur di AllToolsKuro! Tanyakan alat mana saja yang ingin kamu pakai hari ini.`,
        is_valid_context: true,
        isValidContext: true,
        animation: 'wave',
        action: 'none'
      });
    }

    if (isGibberishOrRandom(cleanMsg)) {
      return res.status(200).json({
        reply: '? Maaf, saya tidak mengerti maksud Anda. Saya hanya asisten khusus untuk membantu fitur dan navigasi di AllToolsKuro!',
        is_valid_context: false,
        isValidContext: false,
        animation: 'confused',
        action: 'none'
      });
    }

    if (!isAllToolsKuroTopic(lowerMsg)) {
      return res.status(200).json({
        reply: '? Eh? Pertanyaan di luar topik! Silakan tanyakan seputar fitur Safelink Resolver, Media Downloader, AM Premium Activator, Stiker Suara WA, atau alat lainnya di AllToolsKuro saja ya.',
        is_valid_context: false,
        isValidContext: false,
        animation: 'confused',
        action: 'none'
      });
    }

    const isTourRequest = /\b(tour|tur|keliling|panduan lengkap|semua fitur|jelaskan semua|demo semua)\b/i.test(lowerMsg);
    if (isTourRequest) {
      const first = TOUR_ORDER[0];
      return res.status(200).json({
        reply: `Pilihan tepat! Saya akan memandu Anda melihat dan memahami seluruh ${TOUR_ORDER.length} fitur di AllToolsKuro satu per satu.`,
        is_valid_context: true,
        isValidContext: true,
        animation: 'talking',
        action: 'start_tour',
        target_tool: first,
        targetTool: first,
        target_element: `tool-${first}`,
        targetElement: `tool-${first}`,
        tour_sequence: TOUR_ORDER,
        tourSequence: TOUR_ORDER
      });
    }

    if (/\b(berapa fitur|berapa alat|total fitur|total alat|jumlah fitur|jumlah alat)\b/i.test(lowerMsg)) {
      return res.status(200).json({
        reply: buildDynamicOverviewReply(),
        is_valid_context: true,
        isValidContext: true,
        animation: 'talking',
        action: 'none'
      });
    }

    const targetToolId = detectToolMention(lowerMsg);
    if (targetToolId) {
      const tool = KURO_TOOLS[targetToolId];
      return res.status(200).json({
        reply: cleanSpeechText(
          `Tentu! Ini dia fitur ${tool.name}. ${tool.desc}${tool.howToUse ? ` Cara pakai: ${tool.howToUse}` : ''}`
        ),
        is_valid_context: true,
        isValidContext: true,
        animation: 'talking',
        action: 'navigate_tool',
        target_tool: targetToolId,
        targetTool: targetToolId,
        target_element: tool.element_id,
        targetElement: tool.element_id
      });
    }

    if (lowerMsg.includes('siapa kamu') || lowerMsg.includes('kurobot') || lowerMsg.includes('nama kamu') || lowerMsg.includes('tentang kamu')) {
      return res.status(200).json({
        reply: `Halo! Saya adalah KuroBot, asisten resmi untuk aplikasi web AllToolsKuro. Saya siap membantumu memahami dan menavigasi seluruh ${TOUR_ORDER.length} fitur kami!`,
        is_valid_context: true,
        isValidContext: true,
        animation: 'wave',
        action: 'none'
      });
    }

    if (lowerMsg.includes('fitur') || lowerMsg.includes('alat') || lowerMsg.includes('bisa apa') || lowerMsg.includes('panduan') || lowerMsg.includes('cara')) {
      return res.status(200).json({
        reply: buildDynamicOverviewReply(),
        is_valid_context: true,
        isValidContext: true,
        animation: 'talking',
        action: 'none'
      });
    }

    return res.status(200).json({
      reply: '? Maaf, saya tidak mengerti maksud Anda. Saya hanya asisten khusus untuk membantu fitur dan navigasi di AllToolsKuro!',
      is_valid_context: false,
      isValidContext: false,
      animation: 'confused',
      action: 'none'
    });
  } catch (err) {
    return res.status(200).json({
      reply: '? Maaf, terjadi kendala teknis sesaat. Silakan tanyakan kembali seputar fitur AllToolsKuro!',
      error: err.message,
      is_valid_context: false,
      isValidContext: false,
      animation: 'confused',
      action: 'none'
    });
  }
}
