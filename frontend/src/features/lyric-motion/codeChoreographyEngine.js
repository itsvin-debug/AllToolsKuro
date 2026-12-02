import { clamp, lerp, smoothstep, easeOutExpo, easeInQuart, easeOutBack, springAt } from './motionPhysics.js';

export const CHOREOGRAPHY_CODE_TEMPLATES = {
  cyberCodeJson: {
    id: 'cyberCodeJson',
    label: 'Template 1: JSON Cyber Code Timeline',
    mode: 'json',
    code: JSON.stringify(
      [
        {
          start: 0.0,
          end: 3.1,
          text: 'When the city lights fade into static noise',
          highlight: 'static',
          style: 'cyber-code',
          codeSnippet: 'const pulse = audio.bass * 1.45;',
          anim: 'typewriter-cursor',
          accentColor: '#FFE500'
        },
        {
          start: 3.2,
          end: 6.9,
          text: 'Write the rhythm in code until the baseline drops',
          highlight: 'baseline',
          style: 'phonk-bass-drop',
          codeSnippet: 'if (beat.impulse > 0.72) camera.shake();',
          anim: 'slam-impact',
          accentColor: '#00F5D4'
        },
        {
          start: 7.1,
          end: 10.3,
          text: 'Every heartbeat syncs inside the glowing frame',
          highlight: 'heartbeat',
          style: 'editorial-kinetic',
          codeSnippet: 'springAt(elapsed, { stiffness: 190, damping: 15 });',
          anim: 'word-stagger',
          accentColor: '#FF4D6D'
        },
        {
          start: 10.4,
          end: 14.0,
          text: 'Hold the silence before the neon chorus hits',
          highlight: 'chorus',
          style: 'depth-3d-fly',
          codeSnippet: 'exportCanvas.render({ fps: 60, bitrate: "14Mbps" });',
          anim: 'depth-fly',
          accentColor: '#38BDF8'
        }
      ],
      null,
      2
    )
  },

  editorialTimelineJson: {
    id: 'editorialTimelineJson',
    label: 'Template 2: JSON Editorial Magazine + Anime HUD',
    mode: 'json',
    code: JSON.stringify(
      [
        {
          start: 0.0,
          end: 3.4,
          text: 'Midnight rain against the studio glass',
          highlight: 'Midnight',
          style: 'editorial-kinetic',
          codeSnippet: 'scene.grid = "magazine-serif";',
          anim: 'word-stagger',
          accentColor: '#FF4D6D'
        },
        {
          start: 3.5,
          end: 7.0,
          text: 'Telemetry locked on chapter two of the drive',
          highlight: 'Telemetry',
          style: 'anime-sakura-hud',
          codeSnippet: 'hud.lockTarget({ bpm: 124 });',
          anim: 'spring-pop',
          accentColor: '#FF6B9D'
        },
        {
          start: 7.1,
          end: 10.8,
          text: 'Loud brutalist posters tearing through the dark',
          highlight: 'brutalist',
          style: 'brutalist-poster',
          codeSnippet: 'poster.stamp("1080P HD");',
          anim: 'slam-impact',
          accentColor: '#FFE500'
        }
      ],
      null,
      2
    )
  },

  customCanvasJs: {
    id: 'customCanvasJs',
    label: 'Template 3: Custom JS Canvas Shader (renderFrame)',
    mode: 'js',
    code: `// Custom JS Mode: tulis fungsi renderFrame({ ctx, width, height, scale, time, duration, audio, helpers, accentColor })
// Jangan mutasi DOM luar. Error sintaks/runtime otomatis ditangkap Console Editor tanpa bikin web crash.
function renderFrame({ ctx, width, height, scale, time, duration, audio, helpers, accentColor }) {
  const { clamp, springAt, easeOutExpo } = helpers;
  const cx = width * 0.5;
  const cy = height * 0.5;
  const beat = audio.beatImpulse || 0;
  const bass = audio.bass || 0;

  // Background deep gradient + radial reactive pulse
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#090D16');
  bg.addColorStop(1, '#121829');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const glowRadius = (240 + bass * 210) * scale;
  const rad = ctx.createRadialGradient(cx, cy, 10 * scale, cx, cy, glowRadius);
  rad.addColorStop(0, accentColor + '55');
  rad.addColorStop(1, 'transparent');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, width, height);

  // Orbiting spectrum bars
  const bars = audio.spectrum64 || [];
  const ringR = 175 * scale;
  ctx.save();
  ctx.translate(cx, cy - 30 * scale);
  for (let i = 0; i < 48; i += 1) {
    const val = bars[i % bars.length] || 0.25;
    const angle = (i / 48) * Math.PI * 2 + time * 0.6;
    const len = (24 + val * 115) * scale;
    ctx.strokeStyle = i % 2 === 0 ? accentColor : '#F8FAFC';
    ctx.lineWidth = 4 * scale;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * ringR, Math.sin(angle) * ringR);
    ctx.lineTo(Math.cos(angle) * (ringR + len), Math.sin(angle) * (ringR + len));
    ctx.stroke();
  }
  ctx.restore();

  // Lyric lines cycling every 3 seconds
  const lines = [
    'CUSTOM JS ENGINE ACTIVE',
    'WRITE MOTION IN REALTIME',
    'RENDER CRYSTAL CLEAR 1080P',
    'KURO KINETIC STUDIO'
  ];
  const idx = Math.floor(time / 3) % lines.length;
  const localT = time % 3;
  const spring = springAt(localT, { stiffness: 195, damping: 14 });
  const fade = easeOutExpo(clamp(localT / 0.35, 0, 1));

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.translate(cx, cy - 30 * scale + (1 - spring) * 56 * scale);
  ctx.scale(0.92 + beat * 0.08, 0.92 + beat * 0.08);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 ' + Math.round(58 * scale) + 'px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(lines[idx], 0, 0);

  ctx.font = '700 ' + Math.round(24 * scale) + 'px "JetBrains Mono", monospace';
  ctx.fillStyle = accentColor;
  ctx.fillText('t=' + time.toFixed(2) + 's  bpm=' + Math.round(audio.bpm || 120), 0, 74 * scale);
  ctx.restore();

  // Progress bar at bottom
  const pct = clamp(duration > 0 ? time / duration : 0, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(60 * scale, height - 48 * scale, width - 120 * scale, 6 * scale);
  ctx.fillStyle = accentColor;
  ctx.fillRect(60 * scale, height - 48 * scale, (width - 120 * scale) * pct, 6 * scale);
}`
  }
};

export function lyricsToJsonCode(cues) {
  const clean = (Array.isArray(cues) ? cues : []).map((cue) => ({
    start: Number((cue.start ?? 0).toFixed(2)),
    end: Number((cue.end ?? 3).toFixed(2)),
    text: String(cue.text || ''),
    highlight: String(cue.highlight || ''),
    style: String(cue.style || 'cyber-code'),
    codeSnippet: String(cue.codeSnippet || ''),
    anim: String(cue.anim || 'spring-pop'),
    accentColor: String(cue.accentColor || '#FFE500')
  }));
  return JSON.stringify(clean, null, 2);
}

function normalizeJsonCues(parsed, defaultAccent = '#FFE500') {
  if (!Array.isArray(parsed)) {
    throw new Error('JSON harus berupa array berisi objek cue [{ start, end, text, ... }].');
  }
  const normalized = parsed
    .filter((item) => item && typeof item === 'object')
    .map((item, idx) => {
      const start = Math.max(0, Number(item.start ?? item.startTime ?? idx * 3));
      const rawEnd = Number(item.end ?? item.endTime ?? start + 3);
      const end = Math.max(start + 0.5, Number.isFinite(rawEnd) ? rawEnd : start + 3);
      return {
        id: `json_cue_${idx + 1}`,
        index: idx,
        start: Number(start.toFixed(3)),
        end: Number(end.toFixed(3)),
        text: String(item.text ?? item.lyric ?? ''),
        highlight: String(item.highlight ?? ''),
        style: String(item.style ?? 'cyber-code'),
        codeSnippet: String(item.codeSnippet ?? ''),
        anim: String(item.anim ?? 'spring-pop'),
        accentColor: String(item.accentColor || defaultAccent)
      };
    });

  if (normalized.length === 0) {
    throw new Error('Array JSON kosong. Tambahkan minimal 1 objek cue dengan properti start, end, dan text.');
  }

  const maxEnd = normalized.reduce((max, c) => Math.max(max, c.end), 4);
  return {
    cues: normalized,
    totalDurationSec: Number(Math.max(4, maxEnd + 0.3).toFixed(3))
  };
}

/**
 * Compile either a JSON Choreography Array or sandboxed Custom JS `renderFrame` script.
 * Returns structured `{ kind, cues, totalDurationSec, renderFn, error }` without throwing.
 */
export function compileChoreographyCode(rawCode, options = {}) {
  const source = String(rawCode ?? '').trim();
  const defaultAccent = options.accentColor || '#FFE500';
  const fallbackDuration = Number.isFinite(Number(options.durationSec)) && Number(options.durationSec) > 0
    ? Number(options.durationSec)
    : 12;

  if (!source) {
    return {
      ok: false,
      kind: 'empty',
      cues: [],
      totalDurationSec: fallbackDuration,
      renderFn: null,
      error: 'Editor kode masih kosong. Tempel JSON array atau script renderFrame().'
    };
  }

  // First try JSON if it begins with `[` or `{`
  if (source.startsWith('[') || source.startsWith('{')) {
    try {
      const parsed = JSON.parse(source);
      const { cues, totalDurationSec } = normalizeJsonCues(parsed, defaultAccent);
      return {
        ok: true,
        kind: 'json',
        cues,
        totalDurationSec,
        renderFn: null,
        error: null
      };
    } catch (jsonErr) {
      return {
        ok: false,
        kind: 'json',
        cues: [],
        totalDurationSec: fallbackDuration,
        renderFn: null,
        error: `JSON Syntax Error: ${jsonErr.message}`
      };
    }
  }

  // Block explicit dangerous escape tokens inside user script strings before constructing sandboxed function.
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
        cues: [],
        totalDurationSec: fallbackDuration,
        renderFn: null,
        error: 'Sandbox JS Security: akses jaringan/storage/eval/global browser diblokir di mode renderFrame().'
      };
    }
  }

  try {
    // Shadow outer browser globals inside the sandbox closure so custom canvas scripts stay isolated.
    const wrapped = `
      "use strict";
      ${source}
      if (typeof renderFrame === 'function') {
        return renderFrame(frameArgs);
      }
      throw new Error('Definisikan fungsi renderFrame({ ctx, width, height, scale, time, duration, audio, helpers, accentColor })');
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
      cues: [],
      totalDurationSec: fallbackDuration,
      renderFn,
      error: null
    };
  } catch (syntaxErr) {
    return {
      ok: false,
      kind: 'js',
      cues: [],
      totalDurationSec: fallbackDuration,
      renderFn: null,
      error: `JS Syntax Error: ${syntaxErr.message}`
    };
  }
}
