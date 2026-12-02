import { clamp } from './motionPhysics.js';

export const DEFAULT_DIRECTION_CONFIG = Object.freeze({
  cameraZoomBase: 1.45,
  cameraSmoothness: 0.58, // 0.15 = fast responsive, 0.90 = ultra slow silky glide
  typingSpeedMultiplier: 1.0,
  transitionStyle: 'camera-glide', // 'camera-glide' | 'snap-cut' | 'zoom-focus' | 'glitch-shift' | 'vertical-mask'
  cursorStyle: 'block', // 'block' | 'thin-bar' | 'underline' | 'minimal-pulse'
  accentColorOverride: '',
  glitchIntensity: 0,
  beatZoomStrength: 0.35,
  focusDepthBlur: 0.2,
  fontScale: 1.0,
  outroStyle: 'terminal-error', // 'terminal-error' | 'melancholy-trace' | 'clean-exit' | 'silent-fade'
  layoutVariant: 'full-ide', // 'full-ide' | 'clean-frameless' | 'split-diff' | 'floating-glass'
  filmGrain: false,
  cursorGlowIntensity: 0.55,
  scanlineIntensity: 0
});

export const TEXT_DIRECTION_CHIPS = [
  {
    id: 'cinematic-slow-burn',
    label: 'Cinematic Slow Burn',
    desc: 'Tempo pelan, zoom masuk halus & fokus lembut ke baris aktif',
    prompt: 'pelan sinematik zoom dekat, transisi glide lembut, kedalaman fokus halus, penutup terminal pelan'
  },
  {
    id: 'fast-beat-glitch',
    label: 'Fast Beat Glitch',
    desc: 'Ketikan cepat responsif dengan glitch mikro di setiap hentakan beat',
    prompt: 'transisi cepat, ketik ngebut, sedikit glitch di beat, kamera responsif, kursor garis tipis'
  },
  {
    id: 'clean-apple-keynote',
    label: 'Clean Apple Keynote Code',
    desc: 'Super bersih, tanpa grain, pemotongan vertikal tajam bergaya presentasi',
    prompt: 'bersih tanpa grain, transisi vertical mask tajam, font besar, layout frameless, outro clean exit'
  },
  {
    id: 'emotional-sad-terminal',
    label: 'Emotional Sad Terminal',
    desc: 'Melankolis lambat, jeda komentar panjang & outro stack-trace puitis',
    prompt: 'awal sangat pelan sedih, zoom dekat, kedalaman fokus lembut, penutup terminal error melankolis'
  },
  {
    id: 'aggressive-phonk-code',
    label: 'Aggressive Phonk Code',
    desc: 'Hentakan bass punch zoom kuat, kontras tinggi & aksen merah crimson',
    prompt: 'transisi snap cepat, punch zoom bass kuat, warna aksen merah crimson, font tebal besar'
  },
  {
    id: 'retro-crt-hacker',
    label: 'Retro CRT Hacker',
    desc: 'Nuansa terminal UNIX lawas, scanline CRT halus & aksen hijau fosfor',
    prompt: 'retro crt hacker, scanline halus, warna aksen hijau fosfor, kursor kotak berkedip, film grain aktif'
  }
];

const COLOR_KEYWORD_MAP = [
  { re: /\b(merah|crimson|red|darah)\b/i, hex: '#ef4444', name: 'Crimson Red' },
  { re: /\b(biru|ice|cyan|aqua|blue)\b/i, hex: '#38bdf8', name: 'Ice Cyan' },
  { re: /\b(amber|oranye|orange|emas|gold)\b/i, hex: '#ff7a18', name: 'Amber Glow' },
  { re: /\b(hijau|fosfor|phosphor|mint|green)\b/i, hex: '#4ade80', name: 'Phosphor Mint' },
  { re: /\b(ungu|lavender|violet|purple)\b/i, hex: '#c4b5fd', name: 'Soft Lavender' },
  { re: /\b(putih|perak|silver|monochrome|white)\b/i, hex: '#e2e8f0', name: 'Editorial Silver' }
];

/**
 * Parses inline directive tags from a single lyric line, e.g. `[zoom:1.5, glitch, color:#38bdf8] Hello`.
 */
export function parseInlineLineDirectives(rawLine) {
  const str = String(rawLine ?? '').trim();
  // Avoid stealing standard LRC timestamps like `[00:12.40]`
  const tagMatch = str.match(/^\[(?![0-9]{1,3}:[0-9]{2})([^\]]+)\]\s*(.*)$/);
  if (!tagMatch) {
    return {
      cleanText: str,
      zoomOverride: null,
      glitchBoost: 0,
      colorOverride: null,
      transitionOverride: null,
      speedMultiplier: 1
    };
  }

  const directives = tagMatch[1].split(',').map((d) => d.trim()).filter(Boolean);
  let zoomOverride = null;
  let glitchBoost = 0;
  let colorOverride = null;
  let transitionOverride = null;
  let speedMultiplier = 1;

  for (const token of directives) {
    const lower = token.toLowerCase();
    if (lower.startsWith('zoom:')) {
      const z = Number(lower.slice(5));
      if (Number.isFinite(z)) zoomOverride = clamp(z / 1.45, 0.75, 1.35);
    } else if (lower.startsWith('color:')) {
      const col = token.slice(6).trim();
      if (/^#[0-9a-fA-F]{3,8}$/.test(col)) colorOverride = col;
    } else if (lower.startsWith('transition:')) {
      transitionOverride = lower.slice(11).trim();
    } else if (lower === 'glitch') {
      glitchBoost = 0.7;
    } else if (lower === 'slow' || lower === 'pelan') {
      speedMultiplier = 0.72;
    } else if (lower === 'fast' || lower === 'cepat') {
      speedMultiplier = 1.4;
    }
  }

  return {
    cleanText: tagMatch[2].trim(),
    zoomOverride,
    glitchBoost,
    colorOverride,
    transitionOverride,
    speedMultiplier
  };
}

/**
 * Deterministic multilingual (ID + EN) text-to-motion parser translating natural user descriptions
 * into clamped camera, typing, cursor, transition, and layout parameters.
 */
export function parseEditReferenceText(rawText) {
  const input = String(rawText ?? '').trim();
  const result = { ...DEFAULT_DIRECTION_CONFIG };
  const badges = [];

  if (!input) {
    return {
      ...result,
      hasCustomDirection: false,
      activeBadges: ['Default SKILL.md (120Hz Smooth Glide)']
    };
  }

  const lower = input.toLowerCase();

  // Explicit hex color override in text (#xxxxxx)
  const hexMatch = input.match(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/);
  if (hexMatch) {
    result.accentColorOverride = hexMatch[0];
    badges.push(`Aksen ${hexMatch[0]}`);
  } else {
    for (const c of COLOR_KEYWORD_MAP) {
      if (c.re.test(lower)) {
        result.accentColorOverride = c.hex;
        badges.push(`Warna ${c.name}`);
        break;
      }
    }
  }

  // Tempo & typing speed
  if (/\b(pelan|lambat|slow|sedih|sad|melankolis|chill|tenang|kalem)\b/i.test(lower)) {
    result.typingSpeedMultiplier = 0.76;
    result.cameraSmoothness = 0.8;
    badges.push('Tempo Ketik Pelan (0.76x)');
  }
  if (/\b(sangat pelan|super slow|ultra slow)\b/i.test(lower)) {
    result.typingSpeedMultiplier = 0.65;
    result.cameraSmoothness = 0.86;
  }
  if (/\b(cepat|ngebut|fast|enerjik|hype|responsif|aggressive)\b/i.test(lower)) {
    result.typingSpeedMultiplier = 1.38;
    result.cameraSmoothness = 0.32;
    badges.push('Tempo Cepat & Responsif (1.38x)');
  }

  // Camera zoom bias
  if (/\b(zoom dekat|close up|closeup|macro|besar dekat)\b/i.test(lower)) {
    result.cameraZoomBase = 1.58;
    badges.push('Macro Zoom (1.58x)');
  } else if (/\b(zoom jauh|wide|lebar|jauh)\b/i.test(lower)) {
    result.cameraZoomBase = 1.18;
    badges.push('Wide Framing (1.18x)');
  }

  // Font size scaling
  if (/\b(font besar|huruf besar|teks besar|agak besar|large font|bigger)\b/i.test(lower)) {
    result.fontScale = 1.2;
    badges.push('Font Besar (1.2x)');
  } else if (/\b(font kecil|huruf kecil|tiny|small font|tipis rapi)\b/i.test(lower)) {
    result.fontScale = 0.86;
    badges.push('Font Minimalis (0.86x)');
  }

  // Transition style & glitches
  if (/\b(glitch|distorsi|rusak halus|error visual)\b/i.test(lower)) {
    result.glitchIntensity = 0.6;
    result.transitionStyle = 'glitch-shift';
    badges.push('Glitch Shift Aktif');
  } else if (/\b(snap|cut tajam|patah tegas)\b/i.test(lower)) {
    result.transitionStyle = 'snap-cut';
    badges.push('Snap Cut Tegas');
  } else if (/\b(vertical mask|keynote|presentasi|apple|geser vertikal)\b/i.test(lower)) {
    result.transitionStyle = 'vertical-mask';
    badges.push('Vertical Mask Reveal');
  } else if (/\b(zoom focus|zoom in fokus|dorong fokus)\b/i.test(lower)) {
    result.transitionStyle = 'zoom-focus';
    badges.push('Zoom-In Focus');
  }

  // Beat zoom punch
  if (/\b(punch|phonk|bass kuat|hentak|beat kuat|jedag|jedug)\b/i.test(lower)) {
    result.beatZoomStrength = 0.85;
    badges.push('Beat Zoom Kuat (85%)');
  } else if (/\b(tanpa beat|statis tenang|flat)\b/i.test(lower)) {
    result.beatZoomStrength = 0.08;
    badges.push('Tanpa Pantulan Beat');
  }

  // Cursor style
  if (/\b(garis tipis|thin bar|kursor garis|line cursor)\b/i.test(lower)) {
    result.cursorStyle = 'thin-bar';
    badges.push('Kursor Garis (|)');
  } else if (/\b(underline|garis bawah)\b/i.test(lower)) {
    result.cursorStyle = 'underline';
    badges.push('Kursor Underline (_)');
  } else if (/\b(pulse|minimal cursor|kedip halus)\b/i.test(lower)) {
    result.cursorStyle = 'minimal-pulse';
    badges.push('Kursor Minimal Pulse');
  } else if (/\b(kotak|block|blok)\b/i.test(lower)) {
    result.cursorStyle = 'block';
    badges.push('Kursor Blok');
  }

  // Layout & atmosphere
  if (/\b(frameless|tanpa bingkai|polos bersih|bersih|keynote)\b/i.test(lower)) {
    result.layoutVariant = 'clean-frameless';
    result.filmGrain = false;
    badges.push('Layout Frameless Bersih');
  } else if (/\b(glass|kaca|floating)\b/i.test(lower)) {
    result.layoutVariant = 'floating-glass';
    badges.push('Floating Glass Editor');
  } else if (/\b(diff|git diff|kenangan)\b/i.test(lower)) {
    result.layoutVariant = 'split-diff';
    badges.push('Layout Split Diff');
  }

  if (/\b(crt|retro|hacker|scanline)\b/i.test(lower)) {
    result.scanlineIntensity = 0.045;
    result.filmGrain = true;
    badges.push('Retro CRT Scanline');
  }
  if (/\b(grain|film grain)\b/i.test(lower) && !/\b(tanpa grain|no grain|bersih)\b/i.test(lower)) {
    result.filmGrain = true;
  }
  if (/\b(kedalaman fokus|depth|blur|vignette lembut)\b/i.test(lower)) {
    result.focusDepthBlur = 0.62;
    badges.push('Depth Fade Lembut');
  }

  // Outro
  if (/\b(melankolis|terminal sedih|terminal error pelan|stack trace)\b/i.test(lower)) {
    result.outroStyle = 'melancholy-trace';
    badges.push('Outro Stack-Trace Melankolis');
  } else if (/\b(clean exit|sukses|kode 0|status 0)\b/i.test(lower)) {
    result.outroStyle = 'clean-exit';
    badges.push('Outro Clean Exit');
  } else if (/\b(fade out|tanpa terminal|hilang pelan)\b/i.test(lower)) {
    result.outroStyle = 'silent-fade';
    badges.push('Outro Silent Fade');
  }

  return {
    ...result,
    hasCustomDirection: true,
    activeBadges: badges.length > 0 ? badges : ['Arahan Teks Diterapkan']
  };
}
