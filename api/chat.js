import { TOOLS_CATALOG_DATA } from '../frontend/src/shared/config/toolsMetadata.js';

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

function resolveCleanGeminiKey() {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.AI_GEMINIKURO_KEY
  ];
  for (const val of candidates) {
    if (!val) continue;
    const clean = String(val).replace(/[\s\r\n\u200B-\u200D\uFEFF"'`]/g, '').trim();
    if (clean.length > 10) return clean;
  }
  return '';
}

function safeParseGeminiJson(rawText) {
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

async function handleTranscribeLyricAudioAction(rawBody, res) {
  const audioBase64 = typeof rawBody.audioBase64 === 'string' ? rawBody.audioBase64.trim() : '';
  const mimeType = typeof rawBody.mimeType === 'string' && rawBody.mimeType.startsWith('audio/')
    ? rawBody.mimeType.trim()
    : 'audio/wav';
  const durationSec = Math.max(1, Math.min(90, Number(rawBody.durationSec) || 30));
  const offsetSec = Math.max(0, Number(rawBody.offsetSec) || 0);
  const languageHint = typeof rawBody.languageHint === 'string' ? rawBody.languageHint.trim() : 'auto';

  if (!audioBase64 || audioBase64.length < 120) {
    return res.status(400).json({
      success: false,
      reasonCode: 'MISSING_AUDIO_DATA',
      message: 'Payload audioBase64 kosong atau terlalu pendek.'
    });
  }

  if (audioBase64.length > 6_000_000) {
    return res.status(413).json({
      success: false,
      reasonCode: 'AUDIO_PAYLOAD_TOO_LARGE',
      message: 'Potongan audio terlalu besar (maksimal ~4.2 MB / 45 detik mono WAV).'
    });
  }

  const apiKey = resolveCleanGeminiKey();
  if (!apiKey) {
    return res.status(200).json({
      success: false,
      fallbackRequired: true,
      reasonCode: 'AI_KEY_MISSING',
      message: 'Environment API key Gemini (AI_GEMINIKURO_KEY / GEMINI_API_KEY) belum diatur di server.'
    });
  }

  const langInstruction = languageHint && languageHint !== 'auto'
    ? `Bahasa vokal kemungkinan besar "${languageHint}".`
    : 'Deteksi bahasa vokal secara otomatis (bisa Bahasa Indonesia, Inggris, Jepang, atau campuran).';

  const prompt = [
    'Transkripsikan lirik lagu yang dinyanyikan dalam klip audio ini dengan sangat akurat.',
    langInstruction,
    `Klip berdurasi ${durationSec.toFixed(1)} detik dimulai dari offset 0 detik lokal.`,
    'Kembalikan HANYA JSON valid dengan struktur persis berikut:',
    '{"detectedLanguage":"id|en|ja|mixed","hasVocals":true,"confidence":0.92,"lines":[{"start":0.4,"end":3.2,"text":"baris lirik yang terdengar"}]}',
    'Aturan penting:',
    '1. Gunakan waktu "start" dan "end" relatif terhadap awal klip ini (0.0 sampai ' + durationSec.toFixed(1) + ').',
    '2. Pecah baris mengikuti frasa napas/bait alami penyanyi (2 sampai 9 kata per baris).',
    '3. Jika bagian tertentu murni instrumental tanpa vokal, jangan karang lirik palsu; cukup lewati jeda itu.',
    '4. Jika seluruh audio murni instrumental/bisu tanpa suara bernyanyi, set "hasVocals": false dan "lines": [].'
  ].join('\n');

  const geminiUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
  const upstreamRes = await fetch(geminiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType,
                data: audioBase64
              }
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.15,
        responseMimeType: 'application/json'
      }
    })
  });

  const payload = await upstreamRes.json().catch(() => null);
  if (!upstreamRes.ok) {
    const upMsg = payload?.error?.message || `HTTP ${upstreamRes.status}`;
    return res.status(200).json({
      success: false,
      fallbackRequired: true,
      reasonCode: 'GEMINI_UPSTREAM_ERROR',
      message: `Layanan AI transkrip merespons kendala (${upMsg}).`
    });
  }

  const candidateText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = safeParseGeminiJson(candidateText);
  if (!parsed || !Array.isArray(parsed.lines)) {
    return res.status(200).json({
      success: false,
      fallbackRequired: true,
      reasonCode: 'INVALID_AI_FORMAT',
      message: 'Format respons AI transkrip tidak valid. Memakai penyelarasan vokal lokal.'
    });
  }

  const normalizedLines = parsed.lines
    .filter((item) => item && typeof item.text === 'string' && item.text.trim())
    .map((item) => {
      const s = Math.max(0, Math.min(durationSec - 0.3, Number(item.start) || 0));
      const e = Math.max(s + 0.5, Math.min(durationSec, Number(item.end) || (s + 2.8)));
      return {
        start: Number(s.toFixed(2)),
        end: Number(e.toFixed(2)),
        text: item.text.trim()
      };
    });

  return res.status(200).json({
    success: true,
    mode: 'gemini-multimodal',
    offsetSec,
    durationSec,
    hasVocals: parsed.hasVocals !== false && normalizedLines.length > 0,
    detectedLanguage: String(parsed.detectedLanguage || languageHint || 'auto'),
    confidence: Number(parsed.confidence ?? 0.9),
    lines: normalizedLines
  });
}

async function handleVerifyAudioLyricsAction(rawBody, res) {
  const audioBase64 = typeof rawBody.audioBase64 === 'string' ? rawBody.audioBase64.trim() : '';
  const mimeType = typeof rawBody.mimeType === 'string' && rawBody.mimeType.startsWith('audio/')
    ? rawBody.mimeType.trim()
    : 'audio/wav';
  const expectedLyrics = typeof rawBody.lyricsText === 'string' ? rawBody.lyricsText.trim().slice(0, 1200) : '';

  const apiKey = resolveCleanGeminiKey();
  if (!apiKey || !audioBase64) {
    return res.status(200).json({
      success: false,
      skipped: true,
      reasonCode: !apiKey ? 'AI_KEY_MISSING' : 'MISSING_AUDIO_DATA'
    });
  }

  const prompt = [
    'Dengarkan klip audio lagu ini lalu cocokkan apakah vokal yang terdengar sesuai dengan potongan lirik berikut:',
    expectedLyrics,
    'Kembalikan HANYA JSON valid: {"transcriptSnippet":"kata-kata terdengar","hasVocals":true,"matchConfidence":0.85,"isMatch":true,"summary":"alasan singkat"}'
  ].join('\n');

  try {
    const upstreamRes = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                { inline_data: { mime_type: mimeType, data: audioBase64 } }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json'
          }
        })
      }
    );

    const payload = await upstreamRes.json().catch(() => null);
    if (!upstreamRes.ok) {
      return res.status(200).json({ success: false, skipped: true, reasonCode: `HTTP_${upstreamRes.status}` });
    }
    const parsed = safeParseGeminiJson(payload?.candidates?.[0]?.content?.parts?.[0]?.text || '');
    if (!parsed) {
      return res.status(200).json({ success: false, skipped: true, reasonCode: 'PARSE_FAIL' });
    }

    return res.status(200).json({
      success: true,
      hasVocals: parsed.hasVocals !== false,
      transcriptSnippet: String(parsed.transcriptSnippet || '').trim(),
      matchConfidence: Number(parsed.matchConfidence ?? 0.5),
      isMatch: Boolean(parsed.isMatch),
      summary: String(parsed.summary || '').trim()
    });
  } catch {
    return res.status(200).json({ success: false, skipped: true, reasonCode: 'FETCH_ERROR' });
  }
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
