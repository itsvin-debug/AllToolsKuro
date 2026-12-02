import { clamp, easeOutExpo, lerp, createSeededRandom } from './motionPhysics.js';
import { SKILL_PALETTES, SKILL_CAMERA_CONFIG } from './skillConfig.js';
import { computeLineTypingProgress } from './lyricToCodeCompiler.js';
import { CANONICAL_CODE_METRICS, sampleCameraAtTime } from './cameraRig.js';

export const CINEMA_CODE_STYLES = Object.values(SKILL_PALETTES).map((p) => ({
  id: p.id,
  name: p.name,
  desc: p.desc,
  bg: p.bg,
  cursorColor: p.cursorColor,
  isLight: p.isLight
}));

export const MOTION_PRESETS = CINEMA_CODE_STYLES;

const MONO_FONT_STACK = '"JetBrains Mono", "Fira Code", "Cascadia Code", "SF Mono", Consolas, monospace';

let cachedFilmGrain = null;
function getSubtleGrainTile() {
  if (cachedFilmGrain) return cachedFilmGrain;
  if (typeof document === 'undefined') return null;

  const tile = document.createElement('canvas');
  tile.width = 144;
  tile.height = 144;
  const gctx = tile.getContext('2d');
  if (!gctx) return null;

  const img = gctx.createImageData(144, 144);
  const rand = createSeededRandom(8842);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(rand() * 255);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 14;
  }
  gctx.putImageData(img, 0, 0);
  cachedFilmGrain = tile;
  return tile;
}

function hexToRgba(hex, alpha) {
  const clean = String(hex || '#050507').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((ch) => ch + ch).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
}

/**
 * Computes safe portrait/landscape horizontal bounds so zero code glyphs ever clip outside left/right margins.
 */
export function computeSafeCodeBounds(width, height, camZoom = 1, showLineNumbers = true) {
  const u = Math.min(width, height) / 1080;
  const safePaddingX = Math.round(width * 0.065);
  const gutterPx = showLineNumbers ? Math.round(52 * u) : 0;
  const codeLeftScreenX = safePaddingX + gutterPx;
  const rightMarginX = width - safePaddingX;
  const availableScreenW = Math.max(180 * u, rightMarginX - codeLeftScreenX);
  const maxWorldLineW = availableScreenW / Math.max(0.75, camZoom);

  return {
    u,
    safePaddingX,
    gutterPx,
    codeLeftScreenX,
    rightMarginX,
    availableScreenW,
    maxWorldLineW
  };
}

/**
 * Pure token-level wrapper keeping every line within `maxWorldLineW` using measured width
 * or deterministic character width fallback (testable directly in Node).
 */
export function wrapTokensToVisualRows(tokens, maxLineWidth, measureWidthFn) {
  const safeMaxW = Math.max(80, Number(maxLineWidth) || 500);
  const measure = typeof measureWidthFn === 'function'
    ? measureWidthFn
    : (txt) => String(txt || '').length * 16;

  // Split tokens into atomic words/punctuation chunks while keeping token types intact
  const pieces = [];
  for (const tok of (Array.isArray(tokens) ? tokens : [])) {
    const raw = String(tok?.text ?? '');
    const parts = raw.split(/(\s+)/);
    for (const part of parts) {
      if (part) {
        pieces.push({ text: part, type: tok?.type || 'ident' });
      }
    }
  }

  const rows = [[]];
  let currentRowW = 0;

  for (let i = 0; i < pieces.length; i += 1) {
    const piece = pieces[i];
    const pw = measure(piece.text);
    const currentRow = rows[rows.length - 1];

    if (currentRow.length > 0 && currentRowW + pw > safeMaxW && piece.text.trim()) {
      // Start cleanly indented continuation row
      const indent = { text: '  ', type: 'punct' };
      const indentW = measure(indent.text);
      rows.push([indent, piece]);
      currentRowW = indentW + pw;
    } else if (pw > safeMaxW && piece.text.length > 12) {
      // Split single ultra-long token cleanly across characters if wider than safe line width
      let remaining = piece.text;
      while (remaining.length > 0) {
        let take = remaining.length;
        while (take > 4 && measure(remaining.slice(0, take)) > safeMaxW - 24) {
          take -= 2;
        }
        const slice = remaining.slice(0, take);
        remaining = remaining.slice(take);
        const activeR = rows[rows.length - 1];
        const sw = measure(slice);
        if (activeR.length > 0 && currentRowW + sw > safeMaxW) {
          const ind = { text: '  ', type: 'punct' };
          rows.push([ind, { text: slice, type: piece.type }]);
          currentRowW = measure('  ') + sw;
        } else {
          activeR.push({ text: slice, type: piece.type });
          currentRowW += sw;
        }
      }
    } else {
      currentRow.push(piece);
      currentRowW += pw;
    }
  }

  return rows.map((rowTokens) => ({
    tokens: rowTokens,
    text: rowTokens.map((t) => t.text).join(''),
    charCount: Array.from(rowTokens.map((t) => t.text).join('')).length
  }));
}

function resolveEffectivePalette(presetKey, programTheme, studioOptions = {}) {
  const baseKey = SKILL_PALETTES[presetKey]
    ? presetKey
    : (SKILL_PALETTES[programTheme] ? programTheme : 'oled-vscode-amber');
  const base = SKILL_PALETTES[baseKey];

  let merged = { ...base, tokens: { ...base.tokens } };

  const dnaPalette = studioOptions.videoDnaPalette;
  if (dnaPalette && dnaPalette.bgColor) {
    merged = {
      ...merged,
      bg: dnaPalette.bgColor,
      idePanelBg: dnaPalette.bgColor,
      isLight: Boolean(dnaPalette.isLightMode),
      cursorColor: dnaPalette.accentColor1 || merged.cursorColor,
      gutterActive: dnaPalette.primaryTextColor || merged.gutterActive,
      tokens: {
        ...merged.tokens,
        ident: dnaPalette.primaryTextColor || merged.tokens.ident,
        fn: dnaPalette.primaryTextColor || merged.tokens.fn,
        keyword: dnaPalette.accentColor1 || merged.tokens.keyword,
        string: dnaPalette.accentColor2 || merged.tokens.string
      }
    };
  }

  const accentOverride = String(studioOptions.accentColorOverride || '').trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(accentOverride)) {
    merged.cursorColor = accentOverride;
    merged.tokens.keyword = accentOverride;
    merged.activeLineBg = hexToRgba(accentOverride, 0.08);
  }

  return merged;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawSyntaxRowTokens(ctx, rowTokens, visibleCharsInRow, lineAccentColor, lastCharAgeSec, startX, baselineY, palette, unitScale, rowOpacity) {
  const tokenColors = palette.tokens || {};
  let charIdx = 0;
  let drawX = startX;
  const popWindowSec = SKILL_CAMERA_CONFIG.charPopMs / 1000;

  for (let tIdx = 0; tIdx < rowTokens.length; tIdx += 1) {
    if (charIdx >= visibleCharsInRow) break;
    const tok = rowTokens[tIdx];
    const chars = Array.from(String(tok.text ?? ''));
    const tokColor = lineAccentColor && tok.type === 'keyword'
      ? lineAccentColor
      : (tokenColors[tok.type] || palette.gutterActive);

    const remaining = visibleCharsInRow - charIdx;
    const takeCount = Math.min(chars.length, remaining);
    const sliceChars = chars.slice(0, takeCount);

    const isEndToken = charIdx + takeCount === visibleCharsInRow && takeCount > 0;
    const stableCount = isEndToken && lastCharAgeSec < popWindowSec ? takeCount - 1 : takeCount;

    if (stableCount > 0) {
      const stableText = sliceChars.slice(0, stableCount).join('');
      ctx.globalAlpha = rowOpacity;
      ctx.fillStyle = tokColor;
      ctx.fillText(stableText, drawX, baselineY);
      drawX += ctx.measureText(stableText).width;
    }

    if (stableCount < takeCount) {
      const popChar = sliceChars[sliceChars.length - 1];
      const popT = clamp(lastCharAgeSec / popWindowSec, 0, 1);
      const ease = easeOutExpo(popT);
      const liftY = (1 - ease) * 2.2 * unitScale;
      ctx.globalAlpha = rowOpacity * lerp(0.25, 1, ease);
      ctx.fillStyle = tokColor;
      ctx.fillText(popChar, drawX, baselineY + liftY);
      drawX += ctx.measureText(popChar).width;
    }

    charIdx += takeCount;
  }

  return drawX;
}

function drawStyledCursor(ctx, x, centerY, fontSize, cursorHex, unitScale, timeSec, isActivelyTyping, studioOptions = {}) {
  const cursorStyle = studioOptions.cursorStyle || 'block';
  const glowStrength = clamp(Number(studioOptions.cursorGlowIntensity ?? 0.55), 0, 1);

  const pulseAlpha = cursorStyle === 'minimal-pulse'
    ? 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(timeSec * 5.2))
    : isActivelyTyping
      ? 1.0
      : Math.sin(timeSec * 6.2) > -0.25 ? 0.95 : 0.18;

  if (pulseAlpha <= 0.04) return;

  let cursorW = 13 * unitScale;
  let cursorH = fontSize * 1.06;
  let cy = centerY - cursorH * 0.5;

  if (cursorStyle === 'thin-bar') {
    cursorW = 3.5 * unitScale;
  } else if (cursorStyle === 'underline') {
    cursorW = 15 * unitScale;
    cursorH = 3.5 * unitScale;
    cy = centerY + fontSize * 0.44;
  }

  ctx.save();
  if (glowStrength > 0.02) {
    const bloomR = (10 + glowStrength * 12) * unitScale;
    const glow = ctx.createRadialGradient(x + cursorW * 0.5, centerY, 1 * unitScale, x + cursorW * 0.5, centerY, bloomR);
    glow.addColorStop(0, hexToRgba(cursorHex, 0.42 * glowStrength * pulseAlpha));
    glow.addColorStop(1, hexToRgba(cursorHex, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(x - bloomR, centerY - bloomR, bloomR * 2 + cursorW, bloomR * 2);
  }

  ctx.globalAlpha = pulseAlpha;
  ctx.fillStyle = cursorHex;
  drawRoundedRect(ctx, x, cy, cursorW, cursorH, 2 * unitScale);
  ctx.fill();
  ctx.restore();
}

function drawMinimap(ctx, x, y, w, h, lines, activeLineIdx, palette, unitScale, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = alpha * 0.85;
  ctx.fillStyle = palette.ideBorder;
  ctx.fillRect(x, y, 1, h);

  const count = Math.max(1, lines.length);
  const rowStep = Math.min(8 * unitScale, (h - 24 * unitScale) / count);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const barW = clamp((line.charCount / 52) * (w - 16 * unitScale), 12 * unitScale, w - 16 * unitScale);
    const ry = y + 14 * unitScale + i * rowStep;
    ctx.fillStyle = i === activeLineIdx ? palette.cursorColor : palette.gutterText;
    ctx.globalAlpha = i === activeLineIdx ? alpha * 0.9 : alpha * 0.42;
    ctx.fillRect(x + 8 * unitScale, ry, barW, Math.max(2 * unitScale, rowStep * 0.55));
  }
  ctx.restore();
}

function drawIntegratedTerminalOutro(ctx, frameX, termY, frameW, termH, outro, outroProgress, palette, unitScale, timeSec) {
  if (!outro || outroProgress <= 0.02 || outro.style === 'silent-fade') return;

  const slideEase = easeOutExpo(clamp(outroProgress / 0.28, 0, 1));
  const renderY = lerp(termY + termH + 40 * unitScale, termY, slideEase);

  ctx.save();
  ctx.fillStyle = palette.terminalBg;
  drawRoundedRect(ctx, frameX, renderY, frameW, termH, 12 * unitScale);
  ctx.fill();
  ctx.strokeStyle = palette.ideBorder;
  ctx.lineWidth = 1.5 * unitScale;
  ctx.stroke();

  const hdrH = 34 * unitScale;
  ctx.fillStyle = palette.terminalHeaderBg;
  drawRoundedRect(ctx, frameX, renderY, frameW, hdrH, 12 * unitScale);
  ctx.fill();

  const fontSz = Math.round(17 * unitScale);
  ctx.font = `700 ${Math.round(14 * unitScale)}px ${MONO_FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.gutterActive;
  ctx.fillText('TERMINAL   •   OUTRO RUNTIME', frameX + 18 * unitScale, renderY + hdrH * 0.5);

  const cmd = `$ ${outro.command || 'node heart.js'}`;
  const isCleanExit = outro.style === 'clean-exit';
  const errLine = isCleanExit
    ? `✓ ${outro.errorType || 'Status 0'}: ${outro.message || 'Resolved cleanly'}`
    : `✖ ${outro.errorType || 'ReferenceError'}: ${outro.message || 'memory is not defined'}`;
  const stack0 = outro.stackLines?.[0] || '  at memory (heart.js:12:4)';
  const finalLine = `$ ${outro.finalComment || '// maybe'}`;

  const bodyX = frameX + 20 * unitScale;
  let lineY = renderY + hdrH + 26 * unitScale;
  const stepY = 28 * unitScale;

  ctx.font = `600 ${fontSz}px ${MONO_FONT_STACK}`;

  const cmdPct = clamp((outroProgress - 0.14) / 0.2, 0, 1);
  if (cmdPct > 0) {
    const shownCmd = cmd.slice(0, Math.max(1, Math.floor(cmd.length * cmdPct)));
    ctx.fillStyle = palette.terminalText;
    ctx.fillText(shownCmd, bodyX, lineY, frameW - 40 * unitScale);
    if (cmdPct < 1) {
      const cw = ctx.measureText(shownCmd).width;
      ctx.fillStyle = palette.cursorColor;
      ctx.fillRect(bodyX + cw + 4 * unitScale, lineY - fontSz * 0.5, 10 * unitScale, fontSz);
    }
  }

  if (outroProgress >= 0.36) {
    lineY += stepY;
    ctx.fillStyle = isCleanExit ? '#4ade80' : palette.terminalError;
    ctx.fillText(errLine, bodyX, lineY, frameW - 40 * unitScale);
  }

  if (outroProgress >= 0.44) {
    lineY += stepY * 0.92;
    ctx.fillStyle = palette.gutterText;
    ctx.font = `500 ${Math.round(15 * unitScale)}px ${MONO_FONT_STACK}`;
    ctx.fillText(stack0, bodyX + 12 * unitScale, lineY, frameW - 52 * unitScale);
  }

  if (outroProgress >= 0.56) {
    lineY += stepY * 1.15;
    const commentPct = clamp((outroProgress - 0.56) / 0.24, 0, 1);
    const shownFinal = finalLine.slice(0, Math.max(1, Math.floor(finalLine.length * commentPct)));
    ctx.font = `600 ${fontSz}px ${MONO_FONT_STACK}`;
    ctx.fillStyle = palette.tokens?.comment || palette.gutterText;
    ctx.fillText(shownFinal, bodyX, lineY, frameW - 40 * unitScale);

    if (commentPct >= 1 && Math.sin(timeSec * 5.5) > -0.15) {
      const fw = ctx.measureText(shownFinal).width;
      ctx.fillStyle = palette.cursorColor;
      ctx.fillRect(bodyX + fw + 6 * unitScale, lineY - fontSz * 0.5, 10 * unitScale, fontSz);
    }
  }

  ctx.restore();
}

function drawHonestEmptyOverlay(ctx, width, height, u, palette, title, subtitle) {
  ctx.save();
  ctx.font = `700 ${Math.round(24 * u)}px ${MONO_FONT_STACK}`;
  ctx.fillStyle = palette.gutterActive;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxW = width * 0.84;
  ctx.fillText(String(title || '// Menunggu audio / lirik...'), width * 0.5, height * 0.47, maxW);

  if (subtitle) {
    ctx.font = `500 ${Math.round(16 * u)}px ${MONO_FONT_STACK}`;
    ctx.fillStyle = palette.gutterText;
    ctx.fillText(String(subtitle), width * 0.5, height * 0.53, maxW);
  }
  ctx.restore();
}

function drawSandboxErrorBanner(ctx, width, height, u, message) {
  ctx.save();
  ctx.fillStyle = '#050507';
  ctx.fillRect(0, 0, width, height);

  const boxW = Math.min(width - 96 * u, 820 * u);
  const boxH = 180 * u;
  const bx = (width - boxW) * 0.5;
  const by = (height - boxH) * 0.5;

  ctx.fillStyle = '#140c0f';
  drawRoundedRect(ctx, bx, by, boxW, boxH, 10 * u);
  ctx.fill();
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 2.5 * u;
  ctx.stroke();

  ctx.fillStyle = '#f87171';
  ctx.font = `700 ${Math.round(24 * u)}px ${MONO_FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText('Custom JS Runtime Error', width * 0.5, by + 54 * u);

  ctx.font = `500 ${Math.round(18 * u)}px ${MONO_FONT_STACK}`;
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(String(message || 'Periksa sintaks renderFrame()').slice(0, 82), width * 0.5, by + 110 * u, boxW - 44 * u);
  ctx.restore();
}

/**
 * Renders one deterministic frame of the Code-as-Lyrics Film obeying SKILL.md,
 * Text Direction, Video DNA, Safe Portrait Bounds & Smart Token Wrapping.
 */
export function renderSceneFrame({
  ctx,
  width,
  height,
  time,
  duration,
  program = null,
  cameraTimeline = null,
  preset = 'oled-vscode-amber',
  audio,
  customRenderFn = null,
  studioOptions = {},
  onRuntimeError = null
}) {
  if (!ctx || !width || !height) return;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const scale = width / 1080;
  const u = Math.min(width, height) / 1080;
  const safeAudio = audio || {
    bass: 0.2,
    mid: 0.2,
    treble: 0.2,
    beatImpulse: 0,
    beat: false,
    beatPhase: 0,
    spectrum64: [],
    bpm: 115,
    tempoMultiplier: 1
  };

  const cam = sampleCameraAtTime(cameraTimeline, time, safeAudio);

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
        camera: cam,
        studioOptions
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

  const palette = resolveEffectivePalette(preset, program?.theme, studioOptions);
  const lines = program?.lines || [];

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  if (lines.length === 0) {
    drawHonestEmptyOverlay(
      ctx,
      width,
      height,
      u,
      palette,
      studioOptions.emptyTitle || '// Unggah sound untuk mendeteksi lirik otomatis...',
      studioOptions.emptySubtitle || 'Lirik asli hasil deteksi akan muncul langsung di sini'
    );
    return;
  }

  const fontScale = clamp(Number(studioOptions.fontScale) || 1.0, 0.78, 1.35);
  const speedScale = clamp(Number(studioOptions.typingSpeedMultiplier) || 1.0, 0.45, 2.2);
  const layoutVariant = studioOptions.layoutVariant || 'full-ide';
  const showLineNumbers = studioOptions.showLineNumbers !== false;
  const showMinimap = studioOptions.showMinimap !== false && layoutVariant === 'full-ide';
  const showTerminal = studioOptions.showTerminalOutro !== false;
  const focusDepthBlur = clamp(Number(studioOptions.focusDepthBlur ?? 0.25), 0, 1);
  const glitchIntensity = clamp(Number(studioOptions.glitchIntensity ?? 0), 0, 1);
  const transitionStyle = studioOptions.transitionStyle || 'camera-glide';

  const tempoMult = safeAudio.tempoMultiplier || 1;
  let activeLineIdx = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (time >= lines[i].start) {
      activeLineIdx = i;
    } else {
      break;
    }
  }

  const masterFadeOut = cam.outroProgress > 0.92
    ? clamp(1 - (cam.outroProgress - 0.92) / 0.08, 0, 1)
    : 1;

  // Compute safe screen bounds so left edge NEVER shifts past `safePaddingX` and lines wrap cleanly inside `rightMarginX`
  const bounds = computeSafeCodeBounds(width, height, cam.camZoom, showLineNumbers);
  const hasTerminal = showTerminal && cam.outroProgress > 0.02 && program?.terminalOutro?.style !== 'silent-fade';
  const terminalH = 188 * u;
  const frameMarginX = bounds.safePaddingX;
  const frameMarginY = 60 * u;
  const ideFrameW = width - frameMarginX * 2;
  const idePanelH = height - frameMarginY * 2 - (hasTerminal ? terminalH * easeOutExpo(clamp(cam.outroProgress / 0.28, 0, 1)) + 16 * u : 0);

  const allowIdeBox = layoutVariant !== 'clean-frameless';
  const ideChromeAlpha = allowIdeBox
    ? (layoutVariant === 'floating-glass' ? 0.92 : clamp((1.12 - cam.camZoom) / 0.26, 0, 1))
    : 0;

  // Pre-wrap lines cleanly inside maxWorldLineW using measured monospace font
  const fontSize = Math.round(CANONICAL_CODE_METRICS.fontSize * fontScale * u);
  const lineH = CANONICAL_CODE_METRICS.lineHeight * fontScale * u;
  ctx.font = `600 ${fontSize}px ${MONO_FONT_STACK}`;

  const wrapBudget = bounds.maxWorldLineW - (ideChromeAlpha > 0.2 && showMinimap ? 92 * u : 16 * u);
  const visualRows = [];
  let activeVisualMidY = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const subRows = wrapTokensToVisualRows(
      line.tokens,
      wrapBudget,
      (txt) => ctx.measureText(txt).width
    );
    const startRowIdx = visualRows.length;
    for (let sIdx = 0; sIdx < subRows.length; sIdx += 1) {
      visualRows.push({
        line,
        lineIdx: i,
        subIdx: sIdx,
        subCount: subRows.length,
        subRow: subRows[sIdx]
      });
    }
    if (i === activeLineIdx) {
      activeVisualMidY = (startRowIdx + (subRows.length - 1) * 0.5) * lineH;
    }
  }

  // Track vertical position based on visual rows so wrapped multi-line blocks center smoothly
  const verticalCamOffset = visualRows.length > 0 ? lerp(activeVisualMidY, cam.camY * u, 0.25) : 0;

  ctx.save();
  ctx.globalAlpha = masterFadeOut;

  // Left-safe camera world transform anchored strictly inside [safePaddingX, width - safePaddingX]
  ctx.save();
  const focusScreenY = height * (hasTerminal ? 0.39 : 0.48);
  ctx.translate(bounds.codeLeftScreenX, focusScreenY);
  ctx.scale(cam.camZoom, cam.camZoom);

  // Background IDE Shell anchored inside frame margins during Outro pull-back
  if (ideChromeAlpha > 0.02) {
    const boxLeftLocal = -bounds.gutterPx + 4 * u;
    const boxWLocal = bounds.availableScreenW / cam.camZoom + bounds.gutterPx - 8 * u;
    const boxTopLocal = -verticalCamOffset - 96 * u;
    const boxHLocal = Math.max(400 * u, visualRows.length * lineH + 150 * u);

    ctx.save();
    ctx.globalAlpha = ideChromeAlpha * masterFadeOut;
    ctx.fillStyle = layoutVariant === 'floating-glass'
      ? hexToRgba(palette.idePanelBg, 0.72)
      : palette.idePanelBg;
    drawRoundedRect(ctx, boxLeftLocal, boxTopLocal, boxWLocal, boxHLocal, 14 * u);
    ctx.fill();
    ctx.strokeStyle = layoutVariant === 'floating-glass' ? hexToRgba('#ffffff', 0.14) : palette.ideBorder;
    ctx.lineWidth = 2 * u;
    ctx.stroke();

    const tabH = 40 * u;
    ctx.fillStyle = palette.titleBarBg;
    drawRoundedRect(ctx, boxLeftLocal, boxTopLocal, boxWLocal, tabH, 14 * u);
    ctx.fill();
    ctx.font = `600 ${Math.round(15 * u)}px ${MONO_FONT_STACK}`;
    ctx.fillStyle = palette.gutterActive;
    ctx.textBaseline = 'middle';
    ctx.fillText(program?.fileName || 'heart.js', boxLeftLocal + 20 * u, boxTopLocal + tabH * 0.5);

    if (showMinimap) {
      drawMinimap(
        ctx,
        boxLeftLocal + boxWLocal - 86 * u,
        boxTopLocal + tabH + 8 * u,
        78 * u,
        boxHLocal - tabH - 18 * u,
        lines,
        activeLineIdx,
        palette,
        u,
        ideChromeAlpha
      );
    }
    ctx.restore();
  }

  ctx.font = `600 ${fontSize}px ${MONO_FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  let activeCol = 1;
  const oldLineMinOpacity = lerp(0.38, 0.12, focusDepthBlur);

  // Track cumulative typed chars across wrapped sub-rows for each source line
  const lineProgressCache = new Map();
  let accSubCharsForLine = new Map();

  for (let rIdx = 0; rIdx < visualRows.length; rIdx += 1) {
    const item = visualRows[rIdx];
    const { line, lineIdx, subIdx, subRow } = item;
    if (time < line.start) continue;

    const rowY = rIdx * lineH - verticalCamOffset;
    if (Math.abs(rowY) > height * 0.95) continue;

    let progress = lineProgressCache.get(lineIdx);
    if (!progress) {
      progress = computeLineTypingProgress(line, time, tempoMult, speedScale);
      lineProgressCache.set(lineIdx, progress);
    }

    const prevCharsConsumed = accSubCharsForLine.get(lineIdx) || 0;
    const rowCharLen = subRow.charCount;
    accSubCharsForLine.set(lineIdx, prevCharsConsumed + rowCharLen);

    const visibleInThisRow = clamp(progress.visibleChars - prevCharsConsumed, 0, rowCharLen);
    if (subIdx > 0 && visibleInThisRow === 0 && !progress.typingDone) continue;

    const isActiveLine = lineIdx === activeLineIdx && cam.outroProgress < 0.2;
    const isActiveSubRow = isActiveLine && (
      (progress.visibleChars > prevCharsConsumed && progress.visibleChars <= prevCharsConsumed + rowCharLen) ||
      (subIdx === item.subCount - 1 && progress.typingDone) ||
      (subIdx === 0 && progress.visibleChars <= prevCharsConsumed + rowCharLen)
    );

    if (isActiveLine) {
      activeCol = progress.visibleChars + 1;
    }

    const lineDist = Math.abs(lineIdx - activeLineIdx);
    const baseOpacity = isActiveLine
      ? 1.0
      : Math.max(oldLineMinOpacity, lerp(0.58, 0.38, focusDepthBlur) - lineDist * 0.11);

    if (isActiveLine) {
      ctx.save();
      ctx.fillStyle = palette.activeLineBg;
      ctx.fillRect(-bounds.gutterPx + 6 * u, rowY - lineH * 0.44, bounds.maxWorldLineW + bounds.gutterPx, lineH * 0.88);
      ctx.restore();
    }

    const isSplitDiff = palette.gitDiffMode || layoutVariant === 'split-diff';
    if (showLineNumbers && subIdx === 0) {
      ctx.save();
      ctx.font = `500 ${Math.round(18 * fontScale * u)}px ${MONO_FONT_STACK}`;
      ctx.fillStyle = isActiveLine ? palette.gutterActive : palette.gutterText;
      ctx.globalAlpha = (isActiveLine ? 0.88 : 0.42) * masterFadeOut;
      ctx.textAlign = 'right';
      const numLabel = String(lineIdx + 1).padStart(2, '0');
      ctx.fillText(numLabel, -20 * u, rowY);

      if (isSplitDiff) {
        ctx.font = `700 ${Math.round(18 * fontScale * u)}px ${MONO_FONT_STACK}`;
        ctx.fillStyle = isActiveLine ? palette.tokens.diffAdd : palette.tokens.diffRemove;
        ctx.globalAlpha = (isActiveLine ? 0.95 : 0.36) * masterFadeOut;
        ctx.fillText(isActiveLine ? '+' : '-', -6 * u, rowY);
      }
      ctx.restore();
    }

    const activeTransition = line.lineTransition || transitionStyle;
    const lineAge = Math.max(0, time - line.start);
    let drawY = rowY;
    let glitchOffsetX = 0;

    if (activeTransition === 'vertical-mask' && lineAge < 0.25) {
      const mT = easeOutExpo(lineAge / 0.25);
      drawY = rowY + (1 - mT) * 12 * u;
    }

    const effectiveGlitch = Math.max(glitchIntensity, line.glitchBoost || 0);
    if (
      (activeTransition === 'glitch-shift' || effectiveGlitch > 0.15) &&
      isActiveLine &&
      (lineAge < 0.22 || safeAudio.beatImpulse > 0.65)
    ) {
      glitchOffsetX = Math.sin(time * 95) * (2.5 + effectiveGlitch * 3.5) * u;
    }

    ctx.save();
    ctx.font = `600 ${fontSize}px ${MONO_FONT_STACK}`;
    ctx.textAlign = 'left';

    if (Math.abs(glitchOffsetX) > 0.2 && visibleInThisRow > 0) {
      ctx.globalAlpha = 0.42 * masterFadeOut;
      ctx.fillStyle = '#38bdf8';
      ctx.fillText(subRow.text.slice(0, visibleInThisRow), glitchOffsetX, drawY);
      ctx.fillStyle = '#ef4444';
      ctx.fillText(subRow.text.slice(0, visibleInThisRow), -glitchOffsetX, drawY);
    }

    const cursorHex = line.lineAccentColor || palette.cursorColor;
    const endCursorX = drawSyntaxRowTokens(
      ctx,
      subRow.tokens,
      visibleInThisRow,
      line.lineAccentColor,
      progress.lastCharAgeSec,
      0,
      drawY,
      palette,
      u,
      baseOpacity * masterFadeOut
    );
    ctx.restore();

    if (isActiveSubRow) {
      drawStyledCursor(
        ctx,
        endCursorX + 2 * u,
        drawY,
        fontSize,
        cursorHex,
        u,
        time,
        progress.isTyping,
        studioOptions
      );
    }
  }

  ctx.restore(); // End Virtual Camera Transform

  const scanAlpha = palette.scanlines ? 0.04 : clamp(Number(studioOptions.scanlineIntensity || 0), 0, 0.08);
  if (scanAlpha > 0.005) {
    ctx.save();
    ctx.fillStyle = `rgba(255, 255, 255, ${scanAlpha})`;
    const stepPx = Math.max(3, Math.round(4 * u));
    for (let y = 0; y < height; y += stepPx * 2) {
      ctx.fillRect(0, y, width, 1);
    }
    ctx.restore();
  }

  if (studioOptions.filmGrain) {
    const grain = getSubtleGrainTile();
    if (grain) {
      ctx.save();
      ctx.globalAlpha = palette.isLight ? 0.14 : 0.2;
      const pattern = ctx.createPattern(grain, 'repeat');
      if (pattern) {
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.restore();
    }
  }

  const vigH = height * (0.12 + focusDepthBlur * 0.12);
  const topVig = ctx.createLinearGradient(0, 0, 0, vigH);
  topVig.addColorStop(0, hexToRgba(palette.bg, 0.96));
  topVig.addColorStop(1, hexToRgba(palette.bg, 0));
  ctx.fillStyle = topVig;
  ctx.fillRect(0, 0, width, vigH);

  const botVig = ctx.createLinearGradient(0, height - vigH, 0, height);
  botVig.addColorStop(0, hexToRgba(palette.bg, 0));
  botVig.addColorStop(1, hexToRgba(palette.bg, 0.96));
  ctx.fillStyle = botVig;
  ctx.fillRect(0, height - vigH, width, vigH);

  if (hasTerminal && program?.terminalOutro) {
    drawIntegratedTerminalOutro(
      ctx,
      frameMarginX,
      frameMarginY + idePanelH + 12 * u,
      ideFrameW,
      terminalH,
      program.terminalOutro,
      cam.outroProgress,
      palette,
      u,
      time
    );
  }

  const statusH = 34 * u;
  const statusY = height - statusH;
  ctx.save();
  ctx.fillStyle = hexToRgba(palette.statusBarBg, 0.92);
  ctx.fillRect(0, statusY, width, statusH);
  ctx.fillStyle = palette.ideBorder;
  ctx.fillRect(0, statusY, width, 1);

  ctx.font = `600 ${Math.round(14 * u)}px ${MONO_FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.statusBarText;
  ctx.textAlign = 'left';
  ctx.fillText(
    `${program?.fileName || 'heart.js'}   Ln ${activeLineIdx + 1}, Col ${activeCol}`,
    24 * u,
    statusY + statusH * 0.5
  );
  ctx.textAlign = 'right';
  ctx.fillText(
    `UTF-8   ${String(program?.language || 'javascript').toUpperCase()}`,
    width - 24 * u,
    statusY + statusH * 0.5
  );
  ctx.restore();

  ctx.restore();
}
