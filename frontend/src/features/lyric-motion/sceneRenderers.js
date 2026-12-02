import {
  clamp,
  lerp,
  easeOutExpo,
  easeInQuart,
  easeOutBack,
  springAt,
  createSeededRandom,
  computeTempoMultiplier
} from './motionPhysics.js';
import { formatSecToMMSS } from './audioAnalyzer.js';

export const MOTION_PRESETS = [
  {
    id: 'auto-mix',
    name: 'Auto-Dynamic Mix',
    desc: 'Rotasi otomatis antar preset per baris mengikuti ketukan BPM & energi audio'
  },
  {
    id: 'cyber-code',
    name: 'Cyber Code Terminal',
    desc: 'Window IDE gelap dengan syntax highlighting, cursor ketik & kode per baris'
  },
  {
    id: 'editorial-kinetic',
    name: 'Editorial Magazine',
    desc: 'Tipografi kontras tinggi bergaya majalah & spotlight kata kunci spring physics'
  },
  {
    id: 'phonk-bass-drop',
    name: 'Phonk Bass Drop',
    desc: 'Dampak hentakan kick, getaran kamera mikro, RGB split & cincin shockwave'
  },
  {
    id: 'karaoke-glass',
    name: 'Karaoke Glass Bar',
    desc: 'Panel kaca modern dengan bar progres kata demi kata & preview baris berikutnya'
  },
  {
    id: 'depth-3d-fly',
    name: '3D Depth Fly',
    desc: 'Layer bayangan paralaks 3 lapis dengan fokus tajam & kabur kedalaman'
  },
  {
    id: 'anime-sakura-hud',
    name: 'Anime Sakura HUD',
    desc: 'Bunga sakura melayang, bingkai bidik mecha & telemetri bab lagu'
  },
  {
    id: 'brutalist-poster',
    name: 'Brutalist Poster',
    desc: 'Kertas kontras tajam, border hitam tebal, stiker badge & animasi stamp keras'
  },
  {
    id: 'lofi-wave',
    name: 'Lo-Fi Oscilloscope',
    desc: 'Gelombang audio analog hangat, garis scan retro & drift lembut santai'
  }
];

let cachedGrainCanvas = null;

function getGrainPatternCanvas() {
  if (cachedGrainCanvas) return cachedGrainCanvas;
  if (typeof document === 'undefined') return null;

  const tile = document.createElement('canvas');
  tile.width = 160;
  tile.height = 160;
  const gctx = tile.getContext('2d');
  if (!gctx) return null;

  const img = gctx.createImageData(160, 160);
  const rand = createSeededRandom(424242);
  for (let i = 0; i < img.data.length; i += 4) {
    const shade = Math.floor(rand() * 255);
    img.data[i] = shade;
    img.data[i + 1] = shade;
    img.data[i + 2] = shade;
    img.data[i + 3] = 18;
  }
  gctx.putImageData(img, 0, 0);
  cachedGrainCanvas = tile;
  return tile;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapWordsIntoLines(ctx, words, maxWidth, font, spaceWidth) {
  ctx.font = font;
  const lines = [];
  let current = [];
  let currentW = 0;

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const w = ctx.measureText(word).width;
    const nextW = current.length === 0 ? w : currentW + spaceWidth + w;
    if (current.length > 0 && nextW > maxWidth) {
      lines.push(current);
      current = [{ word, width: w, index: i }];
      currentW = w;
    } else {
      current.push({ word, width: w, index: i });
      currentW = nextW;
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

function normalizeHighlightToken(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function findActiveCueState(cues, timeSec) {
  if (!Array.isArray(cues) || cues.length === 0) {
    return { activeCue: null, nextCue: null, prevCue: null };
  }
  let activeCue = null;
  let nextCue = null;
  let prevCue = null;

  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    if (timeSec >= cue.start && timeSec <= cue.end) {
      activeCue = cue;
      prevCue = i > 0 ? cues[i - 1] : null;
      nextCue = i + 1 < cues.length ? cues[i + 1] : null;
      break;
    }
    if (cue.start > timeSec && !nextCue) {
      nextCue = cue;
      prevCue = i > 0 ? cues[i - 1] : null;
      break;
    }
  }

  if (!activeCue && !nextCue) {
    prevCue = cues[cues.length - 1];
  }
  return { activeCue, nextCue, prevCue };
}

function resolveCuePreset(selectedPreset, cue) {
  if (selectedPreset && selectedPreset !== 'auto-mix') {
    return selectedPreset;
  }
  return cue?.style || 'cyber-code';
}

function drawBackgroundAndOrbs(ctx, width, height, u, time, style, accent, audio) {
  const bass = audio.bass || 0;
  const beat = audio.beatImpulse || 0;

  if (style === 'brutalist-poster') {
    ctx.fillStyle = '#F7F5EE';
    ctx.fillRect(0, 0, width, height);

    // Bold architectural cross grid for poster layout
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.10)';
    ctx.lineWidth = Math.max(1.5, 2 * u);
    const step = 110 * u;
    for (let x = step; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = step; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Accent geometric slab punching on kick
    ctx.save();
    ctx.fillStyle = accent;
    const ribbonH = (26 + beat * 16) * u;
    ctx.fillRect(0, 0, width, ribbonH);
    ctx.fillRect(0, height - ribbonH, width, ribbonH);
    ctx.restore();
    return;
  }

  if (style === 'editorial-kinetic') {
    const grad = ctx.createLinearGradient(0, 0, width * 0.6, height);
    grad.addColorStop(0, '#0E1015');
    grad.addColorStop(0.55, '#151923');
    grad.addColorStop(1, '#090B0E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const glowR = (380 + bass * 180) * u;
    const rad = ctx.createRadialGradient(
      width * (0.5 + Math.sin(time * 0.4) * 0.08),
      height * 0.44,
      20 * u,
      width * 0.5,
      height * 0.44,
      glowR
    );
    rad.addColorStop(0, `${accent}33`);
    rad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, width, height);
    return;
  }

  if (style === 'anime-sakura-hud') {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#130D21');
    grad.addColorStop(0.55, '#241438');
    grad.addColorStop(1, '#0E0A18');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const orbR = (360 + bass * 200) * u;
    const rad = ctx.createRadialGradient(width * 0.5, height * 0.42, 10 * u, width * 0.5, height * 0.42, orbR);
    rad.addColorStop(0, 'rgba(255, 118, 168, 0.35)');
    rad.addColorStop(0.5, `${accent}1F`);
    rad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, width, height);
    return;
  }

  if (style === 'lofi-wave') {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#1B1523');
    grad.addColorStop(0.5, '#291D34');
    grad.addColorStop(1, '#12101A');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const sunY = height * 0.36;
    const sunR = (150 + bass * 22) * u;
    const sunGrad = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
    sunGrad.addColorStop(0, '#FDBA74');
    sunGrad.addColorStop(1, '#F43F5E');
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(width * 0.5, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Dark studio gradient base for cyber-code, phonk-bass-drop, karaoke-glass, depth-3d-fly
  const baseBg = ctx.createLinearGradient(0, 0, 0, height);
  baseBg.addColorStop(0, style === 'phonk-bass-drop' ? '#07040C' : '#060A14');
  baseBg.addColorStop(0.5, style === 'karaoke-glass' ? '#111936' : '#0C1222');
  baseBg.addColorStop(1, '#04060C');
  ctx.fillStyle = baseBg;
  ctx.fillRect(0, 0, width, height);

  const pulseRadius = (340 + bass * 230 + beat * 90) * u;
  const cx = width * (0.5 + Math.cos(time * 0.5) * 0.08);
  const cy = height * (0.46 + Math.sin(time * 0.4) * 0.06);
  const rad = ctx.createRadialGradient(cx, cy, 12 * u, cx, cy, pulseRadius);
  rad.addColorStop(0, `${accent}44`);
  rad.addColorStop(0.6, `${accent}14`);
  rad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, width, height);
}

function drawAmbientWorld(ctx, width, height, u, time, style, accent, audio) {
  const rand = createSeededRandom(9001);
  const bass = audio.bass || 0;
  const beat = audio.beatImpulse || 0;

  if (style === 'cyber-code') {
    // Perspective grid + orbiting spectrum ring
    ctx.save();
    ctx.strokeStyle = `${accent}22`;
    ctx.lineWidth = Math.max(1, 1.4 * u);
    const gridGap = 86 * u;
    const scrollY = (time * 32 * u) % gridGap;
    for (let x = 0; x <= width; x += gridGap) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = scrollY; y <= height; y += gridGap) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (style === 'phonk-bass-drop') {
    // Expanding shockwave ring synced to beat phase
    const phase = audio.beatPhase || 0;
    const ringR = (120 + phase * 480) * u;
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.globalAlpha = clamp((1 - phase) * 0.55, 0, 0.55);
    ctx.lineWidth = (6 + beat * 6) * u;
    ctx.beginPath();
    ctx.arc(width * 0.5, height * 0.5, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  if (style === 'anime-sakura-hud') {
    // Deterministic floating sakura petals
    ctx.save();
    for (let i = 0; i < 24; i += 1) {
      const startX = rand() * width;
      const startY = rand() * height;
      const speedY = (36 + rand() * 55) * u;
      const driftX = Math.sin(time * (0.9 + rand()) + i) * 34 * u;
      const px = (startX + driftX + time * 18 * u + width) % width;
      const py = (startY + time * speedY) % height;
      const size = (7 + rand() * 8) * u;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(time * (0.7 + rand()) + i);
      ctx.fillStyle = i % 3 === 0 ? '#FFB3C6' : '#FF758F';
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.ellipse(0, 0, size, size * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  if (style === 'lofi-wave') {
    // Warm multi-ribbon analog oscilloscope across the lower third
    const spec = audio.spectrum64 || [];
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4 * u;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    const baseY = height * 0.72;
    const samples = 48;
    for (let i = 0; i <= samples; i += 1) {
      const ratio = i / samples;
      const x = ratio * width;
      const energy = spec[i % spec.length] ?? (0.3 + bass * 0.5);
      const y = baseY + Math.sin(ratio * Math.PI * 6 + time * 4) * (18 + energy * 68) * u;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  } else if (style !== 'brutalist-poster') {
    // Floating deterministic ambient particles scaled by bass energy
    ctx.save();
    for (let i = 0; i < 28; i += 1) {
      const bx = rand() * width;
      const by = rand() * height;
      const speed = (14 + rand() * 28) * u;
      const py = (by - time * speed + height * 10) % height;
      const px = bx + Math.sin(time * 0.8 + i) * 14 * u;
      const r = (2 + rand() * 3.5 + bass * 2.5) * u;
      ctx.fillStyle = i % 4 === 0 ? accent : '#FFFFFF';
      ctx.globalAlpha = 0.16 + rand() * 0.28;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawMidgroundStage(ctx, width, height, u, time, style, accent, cue, nextCue, audio, totalDuration) {
  const beat = audio.beatImpulse || 0;

  if (style === 'cyber-code') {
    // Sleek macOS style terminal panel centered softly behind or above lyric focus
    const boxW = Math.min(width - 96 * u, 880 * u);
    const boxH = 148 * u;
    const bx = (width - boxW) * 0.5;
    const by = height * 0.24 - boxH * 0.5;

    ctx.save();
    ctx.fillStyle = 'rgba(13, 19, 34, 0.88)';
    drawRoundedRect(ctx, bx, by, boxW, boxH, 18 * u);
    ctx.fill();
    ctx.strokeStyle = `${accent}66`;
    ctx.lineWidth = 2.5 * u;
    ctx.stroke();

    // Traffic lights
    const dots = ['#FF5F56', '#FFBD2E', '#27C93F'];
    for (let d = 0; d < 3; d += 1) {
      ctx.fillStyle = dots[d];
      ctx.beginPath();
      ctx.arc(bx + (28 + d * 24) * u, by + 26 * u, 7 * u, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.font = `700 ${Math.round(18 * u)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('kuro-choreo.ts', bx + boxW - 24 * u, by + 26 * u);

    // Active code line
    const snippet = cue?.codeSnippet || `engine.sync({ bpm: ${Math.round(audio.bpm || 120)}, time: ${time.toFixed(2)} });`;
    const charRatio = cue
      ? clamp((time - cue.start) / Math.min(1.1, Math.max(0.4, (cue.end - cue.start) * 0.5)), 0, 1)
      : 1;
    const visibleChars = Math.max(4, Math.floor(snippet.length * charRatio));
    const shown = snippet.slice(0, visibleChars);
    const cursor = Math.floor(time * 2.5) % 2 === 0 ? '_' : ' ';

    ctx.font = `600 ${Math.round(24 * u)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = accent;
    ctx.textAlign = 'left';
    ctx.fillText(`> ${shown}${cursor}`, bx + 28 * u, by + 94 * u, boxW - 56 * u);
    ctx.restore();
    return;
  }

  if (style === 'karaoke-glass') {
    const cardW = Math.min(width - 96 * u, 920 * u);
    const cardH = 380 * u;
    const cx = (width - cardW) * 0.5;
    const cy = height * 0.5 - cardH * 0.5;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    drawRoundedRect(ctx, cx, cy, cardW, cardH, 28 * u);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 2.5 * u;
    ctx.stroke();

    if (nextCue?.text) {
      ctx.font = `600 ${Math.round(24 * u)}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.textAlign = 'center';
      ctx.fillText(`Next: ${nextCue.text}`, width * 0.5, cy + cardH - 38 * u, cardW - 60 * u);
    }
    ctx.restore();
    return;
  }

  if (style === 'brutalist-poster') {
    const cardW = Math.min(width - 96 * u, 920 * u);
    const cardH = 420 * u;
    const cx = (width - cardW) * 0.5;
    const cy = height * 0.5 - cardH * 0.5;
    const bounce = beat * 8 * u;

    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(cx + 14 * u, cy + 14 * u, cardW, cardH);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(cx - bounce * 0.25, cy - bounce * 0.25, cardW, cardH);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 6 * u;
    ctx.strokeRect(cx - bounce * 0.25, cy - bounce * 0.25, cardW, cardH);
    ctx.restore();
    return;
  }

  if (style === 'anime-sakura-hud') {
    // Corner reticle brackets
    const pad = 74 * u;
    const arm = 48 * u;
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4 * u;
    ctx.globalAlpha = 0.85;
    const corners = [
      [pad, pad, 1, 1],
      [width - pad, pad, -1, 1],
      [pad, height - pad, 1, -1],
      [width - pad, height - pad, -1, -1]
    ];
    for (const [x, y, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(x + sx * arm, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * arm);
      ctx.stroke();
    }

    ctx.font = `700 ${Math.round(20 * u)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'left';
    ctx.fillText(`CH.${String((cue?.index ?? 0) + 1).padStart(2, '0')} // BPM ${Math.round(audio.bpm || 120)}`, pad + 18 * u, pad + 32 * u);

    ctx.textAlign = 'right';
    ctx.fillText(`${formatSecToMMSS(time)} / ${formatSecToMMSS(totalDuration)}`, width - pad - 18 * u, pad + 32 * u);
    ctx.restore();
    return;
  }

  if (style === 'editorial-kinetic') {
    const lineW = Math.min(width - 140 * u, 820 * u);
    const lx = (width - lineW) * 0.5;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2 * u;
    ctx.beginPath();
    ctx.moveTo(lx, height * 0.24);
    ctx.lineTo(lx + lineW, height * 0.24);
    ctx.moveTo(lx, height * 0.76);
    ctx.lineTo(lx + lineW, height * 0.76);
    ctx.stroke();

    ctx.font = `600 ${Math.round(20 * u)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.textAlign = 'left';
    ctx.fillText('ISSUE // KINETIC LYRIC EDITION', lx, height * 0.24 - 22 * u);
    ctx.restore();
  }
}

function drawKineticLyricHero(ctx, width, height, u, time, style, accent, cue, audio) {
  if (!cue || !cue.text) {
    // Instrumental breather visual pulse
    const pulse = 0.88 + (audio.bass || 0) * 0.24;
    ctx.save();
    ctx.translate(width * 0.5, height * 0.5);
    ctx.scale(pulse, pulse);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(26 * u)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = style === 'brutalist-poster' ? '#111827' : 'rgba(255,255,255,0.68)';
    ctx.fillText('INSTRUMENTAL BEAT...', 0, 0);
    ctx.restore();
    return;
  }

  const cueDuration = Math.max(0.5, cue.end - cue.start);
  const localElapsed = Math.max(0, time - cue.start);
  const tempoMult = computeTempoMultiplier(audio.bpm || 120);
  const scaledElapsed = localElapsed * tempoMult;

  const exitWindow = Math.min(0.28, cueDuration * 0.24);
  const timeToEnd = Math.max(0, cue.end - time);
  const exitProgress = timeToEnd < exitWindow ? clamp(1 - timeToEnd / exitWindow, 0, 1) : 0;
  const exitEase = easeInQuart(exitProgress);

  const rawWords = String(cue.text).trim().split(/\s+/).filter(Boolean);
  const highlightNorm = normalizeHighlightToken(cue.highlight);
  const isPoster = style === 'brutalist-poster';
  const baseTextColor = isPoster ? '#0F172A' : '#FFFFFF';
  const fontSize = Math.round((rawWords.length > 8 ? 50 : 62) * u);
  const fontFamily = style === 'editorial-kinetic'
    ? 'Georgia, "Times New Roman", serif'
    : 'Inter, system-ui, -apple-system, sans-serif';
  const fontWeight = isPoster || style === 'phonk-bass-drop' ? '900' : '800';
  const fontStr = `${fontWeight} ${fontSize}px ${fontFamily}`;

  ctx.save();
  ctx.font = fontStr;
  const maxLineW = Math.min(width - 130 * u, 880 * u);
  const spaceW = ctx.measureText(' ').width * 1.15;
  const wrappedLines = wrapWordsIntoLines(ctx, rawWords, maxLineW, fontStr, spaceW);
  const lineHeight = fontSize * 1.32;
  const blockH = wrappedLines.length * lineHeight;
  const centerY = style === 'cyber-code' ? height * 0.56 : height * 0.5;
  const startY = centerY - blockH * 0.5 + lineHeight * 0.5;

  // Depth ghost echoes for 3d-fly mode
  if (style === 'depth-3d-fly') {
    for (let layer = 2; layer >= 1; layer -= 1) {
      const drift = (layer * 18 + (audio.bass || 0) * 16) * u;
      ctx.save();
      ctx.globalAlpha = layer === 2 ? 0.14 : 0.24;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = fontStr;
      ctx.fillStyle = accent;
      wrappedLines.forEach((line, lIdx) => {
        const lineStr = line.map((item) => item.word).join(' ');
        ctx.fillText(lineStr, width * 0.5 + drift * 0.45, startY + lIdx * lineHeight + drift * 0.5);
      });
      ctx.restore();
    }
  }

  // Karaoke progress ratio across words in active cue
  const cueProgress = clamp(localElapsed / cueDuration, 0, 1);
  const totalWords = Math.max(1, rawWords.length);

  // Bass camera impact shake for phonk
  const shakeX = style === 'phonk-bass-drop'
    ? Math.sin(time * 47) * (audio.beatImpulse || 0) * 10 * u
    : 0;
  const shakeY = style === 'phonk-bass-drop'
    ? Math.cos(time * 53) * (audio.beatImpulse || 0) * 8 * u
    : 0;

  ctx.translate(shakeX, shakeY);

  for (let lIdx = 0; lIdx < wrappedLines.length; lIdx += 1) {
    const lineWords = wrappedLines[lIdx];
    const lineTotalW = lineWords.reduce((sum, w) => sum + w.width, 0) + Math.max(0, lineWords.length - 1) * spaceW;
    let cursorX = width * 0.5 - lineTotalW * 0.5;
    const baseY = startY + lIdx * lineHeight;

    for (let wIdx = 0; wIdx < lineWords.length; wIdx += 1) {
      const item = lineWords[wIdx];
      const staggerDelaySec = item.index * (0.058 / tempoMult);
      const wordElapsed = Math.max(0, scaledElapsed - staggerDelaySec);
      const spring = cue.anim === 'slam-impact'
        ? easeOutBack(clamp(wordElapsed / 0.22, 0, 1), 1.45)
        : springAt(wordElapsed, { stiffness: 190, damping: 15, mass: 1 });

      const enterAlpha = easeOutExpo(clamp(wordElapsed / 0.18, 0, 1));
      const wordAlpha = clamp(enterAlpha * (1 - exitEase), 0, 1);

      const wordCenterX = cursorX + item.width * 0.5;
      const offsetY = ((1 - spring) * 44 - exitEase * 24) * u;
      const wordScale = cue.anim === 'slam-impact'
        ? lerp(1.38, 1, clamp(spring, 0, 1.15))
        : lerp(0.84, 1, clamp(spring, 0, 1.08));

      const isHighlight = Boolean(highlightNorm) && normalizeHighlightToken(item.word) === highlightNorm;
      const wordRatioEnd = (item.index + 1) / totalWords;
      const karaokeLit = style === 'karaoke-glass' && cueProgress >= item.index / totalWords;

      ctx.save();
      ctx.globalAlpha = wordAlpha;
      ctx.translate(wordCenterX, baseY + offsetY);
      ctx.scale(wordScale, wordScale);

      if (isHighlight) {
        const pillPadX = 14 * u;
        const pillPadY = 8 * u;
        ctx.fillStyle = accent;
        if (isPoster) {
          ctx.fillRect(-item.width * 0.5 - pillPadX, -fontSize * 0.52 - pillPadY * 0.4, item.width + pillPadX * 2, fontSize + pillPadY * 0.8);
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 3.5 * u;
          ctx.strokeRect(-item.width * 0.5 - pillPadX, -fontSize * 0.52 - pillPadY * 0.4, item.width + pillPadX * 2, fontSize + pillPadY * 0.8);
        } else {
          drawRoundedRect(ctx, -item.width * 0.5 - pillPadX, -fontSize * 0.52 - pillPadY * 0.4, item.width + pillPadX * 2, fontSize + pillPadY * 0.8, 12 * u);
          ctx.fill();
        }
        ctx.fillStyle = '#090D16';
      } else if (karaokeLit) {
        ctx.fillStyle = cueProgress >= wordRatioEnd ? accent : '#FFFFFF';
      } else {
        ctx.fillStyle = style === 'karaoke-glass' ? 'rgba(255,255,255,0.45)' : baseTextColor;
      }

      if (style === 'phonk-bass-drop' && !isHighlight && (audio.beatImpulse || 0) > 0.35) {
        ctx.save();
        ctx.fillStyle = '#00F5D4';
        ctx.globalAlpha = wordAlpha * 0.5;
        ctx.fillText(item.word, -4 * u, 0);
        ctx.fillStyle = '#FF2A85';
        ctx.fillText(item.word, 4 * u, 0);
        ctx.restore();
      }

      ctx.font = fontStr;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.word, 0, 0);
      ctx.restore();

      cursorX += item.width + spaceW;
    }
  }

  ctx.restore();
}

function drawHudAndGrainLayer(ctx, width, height, u, time, duration, style, accent, audio) {
  const isLightPoster = style === 'brutalist-poster';
  const hudTextColor = isLightPoster ? 'rgba(15, 23, 42, 0.8)' : 'rgba(248, 250, 252, 0.72)';

  // Subtle spectrum equalizer bar strip near bottom
  const barCount = 32;
  const spec = audio.spectrum64 || [];
  const totalBarW = Math.min(width - 120 * u, 760 * u);
  const startX = (width - totalBarW) * 0.5;
  const step = totalBarW / barCount;
  const bottomY = height - 64 * u;

  ctx.save();
  for (let i = 0; i < barCount; i += 1) {
    const val = spec[i * 2] ?? 0.2;
    const h = (6 + val * 42) * u;
    ctx.fillStyle = i % 2 === 0 ? accent : hudTextColor;
    ctx.globalAlpha = 0.65;
    drawRoundedRect(ctx, startX + i * step + 2 * u, bottomY - h, Math.max(3 * u, step - 4 * u), h, 3 * u);
    ctx.fill();
  }

  // Timeline progress indicator
  const pct = clamp(duration > 0 ? time / duration : 0, 0, 1);
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = isLightPoster ? '#000000' : '#FFFFFF';
  ctx.fillRect(60 * u, height - 38 * u, width - 120 * u, 5 * u);
  ctx.globalAlpha = 0.95;
  ctx.fillStyle = isLightPoster ? '#000000' : accent;
  ctx.fillRect(60 * u, height - 38 * u, (width - 120 * u) * pct, 5 * u);

  // Subtle telemetry header if not covered by anime HUD
  if (style !== 'anime-sakura-hud') {
    ctx.globalAlpha = 0.8;
    ctx.font = `700 ${Math.round(18 * u)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = hudTextColor;
    ctx.textAlign = 'left';
    ctx.fillText(`KURO MOTION • ${Math.round(audio.bpm || 120)} BPM`, 60 * u, 52 * u);
    ctx.textAlign = 'right';
    ctx.fillText(`${formatSecToMMSS(time)} / ${formatSecToMMSS(duration)}`, width - 60 * u, 52 * u);
  }
  ctx.restore();

  // Layer 5: cached procedural grain texture
  const grain = getGrainPatternCanvas();
  if (grain) {
    ctx.save();
    ctx.globalAlpha = isLightPoster ? 0.16 : 0.22;
    const pattern = ctx.createPattern(grain, 'repeat');
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();
  }
}

function drawSandboxErrorBanner(ctx, width, height, u, message) {
  ctx.save();
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, width, height);

  const boxW = Math.min(width - 96 * u, 840 * u);
  const boxH = 220 * u;
  const bx = (width - boxW) * 0.5;
  const by = (height - boxH) * 0.5;

  ctx.fillStyle = '#FEF2F2';
  drawRoundedRect(ctx, bx, by, boxW, boxH, 16 * u);
  ctx.fill();
  ctx.strokeStyle = '#DC2626';
  ctx.lineWidth = 4 * u;
  ctx.stroke();

  ctx.fillStyle = '#991B1B';
  ctx.font = `800 ${Math.round(28 * u)}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('Custom JS Runtime Error', width * 0.5, by + 56 * u);

  ctx.font = `600 ${Math.round(20 * u)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#1E293B';
  ctx.fillText(String(message || 'Periksa sintaks renderFrame()').slice(0, 90), width * 0.5, by + 124 * u, boxW - 48 * u);
  ctx.restore();
}

/**
 * Render a single deterministic frame onto any 2D canvas (Stage Preview or 1080p Exporter).
 */
export function renderSceneFrame({
  ctx,
  width,
  height,
  time,
  duration,
  cues,
  preset = 'auto-mix',
  accentColor = '#FFE500',
  audio,
  customRenderFn = null,
  onRuntimeError = null
}) {
  if (!ctx || !width || !height) return;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const scale = width / 1080;
  const u = Math.min(width, height) / 1080;
  const safeAudio = audio || {
    bass: 0.25,
    mid: 0.25,
    treble: 0.2,
    beatImpulse: 0,
    beat: false,
    beatPhase: (time * 2) % 1,
    spectrum64: [],
    bpm: 120,
    tempoMultiplier: 1
  };

  if (typeof customRenderFn === 'function') {
    try {
      ctx.save();
      customRenderFn({
        ctx,
        width,
        height,
        scale,
        unitScale: u,
        time,
        duration,
        audio: safeAudio,
        accentColor
      });
      ctx.restore();
      return;
    } catch (err) {
      ctx.restore();
      const errMsg = err?.message || 'Error menjalankan renderFrame()';
      if (typeof onRuntimeError === 'function') {
        onRuntimeError(errMsg);
      }
      drawSandboxErrorBanner(ctx, width, height, u, errMsg);
      return;
    }
  }

  const { activeCue, nextCue } = findActiveCueState(cues, time);
  const resolvedStyle = resolveCuePreset(preset, activeCue);
  const resolvedAccent = activeCue?.accentColor || accentColor || '#FFE500';

  drawBackgroundAndOrbs(ctx, width, height, u, time, resolvedStyle, resolvedAccent, safeAudio);
  drawAmbientWorld(ctx, width, height, u, time, resolvedStyle, resolvedAccent, safeAudio);
  drawMidgroundStage(ctx, width, height, u, time, resolvedStyle, resolvedAccent, activeCue, nextCue, safeAudio, duration);
  drawKineticLyricHero(ctx, width, height, u, time, resolvedStyle, resolvedAccent, activeCue, safeAudio);
  drawHudAndGrainLayer(ctx, width, height, u, time, duration, resolvedStyle, resolvedAccent, safeAudio);
}
