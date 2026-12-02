import { clamp, easeOutExpo, lerp } from './motionPhysics.js';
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

// Keep alias for external imports
export const MOTION_PRESETS = CINEMA_CODE_STYLES;

const MONO_FONT_STACK = '"JetBrains Mono", "Fira Code", "Cascadia Code", "SF Mono", Consolas, monospace';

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

function drawSyntaxTokensWithPopIn(ctx, line, visibleChars, lastCharAgeSec, startX, baselineY, palette, unitScale, lineOpacity) {
  const tokens = line.tokens || [];
  const cursorColorMap = palette.tokens || {};
  let charIdx = 0;
  let drawX = startX;
  const popWindowSec = SKILL_CAMERA_CONFIG.charPopMs / 1000;

  for (let tIdx = 0; tIdx < tokens.length; tIdx += 1) {
    if (charIdx >= visibleChars) break;
    const tok = tokens[tIdx];
    const chars = Array.from(String(tok.text ?? ''));
    const tokColor = cursorColorMap[tok.type] || palette.gutterActive;
    const remaining = visibleChars - charIdx;
    const takeCount = Math.min(chars.length, remaining);
    const sliceChars = chars.slice(0, takeCount);

    // Draw bulk settled characters cleanly, reserving micro pop-in strictly for the newest character
    const isEndToken = charIdx + takeCount === visibleChars && takeCount > 0;
    const stableCount = isEndToken && lastCharAgeSec < popWindowSec ? takeCount - 1 : takeCount;

    if (stableCount > 0) {
      const stableText = sliceChars.slice(0, stableCount).join('');
      ctx.globalAlpha = lineOpacity;
      ctx.fillStyle = tokColor;
      ctx.fillText(stableText, drawX, baselineY);
      drawX += ctx.measureText(stableText).width;
    }

    if (stableCount < takeCount) {
      const popChar = sliceChars[sliceChars.length - 1];
      const popT = clamp(lastCharAgeSec / popWindowSec, 0, 1);
      const ease = easeOutExpo(popT);
      const liftY = (1 - ease) * 2.4 * unitScale;
      ctx.globalAlpha = lineOpacity * lerp(0.25, 1, ease);
      ctx.fillStyle = tokColor;
      ctx.fillText(popChar, drawX, baselineY + liftY);
      drawX += ctx.measureText(popChar).width;
    }

    charIdx += takeCount;
  }

  return drawX;
}

function drawLocalizedCursor(ctx, x, centerY, fontSize, palette, unitScale, timeSec, isActivelyTyping) {
  const blinkAlpha = isActivelyTyping ? 1.0 : Math.sin(timeSec * 6.2) > -0.25 ? 0.95 : 0.18;
  if (blinkAlpha <= 0.05) return;

  const cursorW = (palette.id === 'tokyo-midnight-ide' ? 4 : 15) * unitScale;
  const cursorH = fontSize * 1.06;
  const cy = centerY - cursorH * 0.5;

  // Tight localized soft cursor bloom ONLY around cursor tip (radius ~ 18px)
  ctx.save();
  const bloomR = 18 * unitScale;
  const glow = ctx.createRadialGradient(x + cursorW * 0.5, centerY, 1 * unitScale, x + cursorW * 0.5, centerY, bloomR);
  glow.addColorStop(0, hexToRgba(palette.cursorColor, 0.36 * blinkAlpha));
  glow.addColorStop(1, hexToRgba(palette.cursorColor, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(x - bloomR, centerY - bloomR, bloomR * 2 + cursorW, bloomR * 2);

  ctx.globalAlpha = blinkAlpha;
  ctx.fillStyle = palette.cursorColor;
  drawRoundedRect(ctx, x, cy, cursorW, cursorH, 2.5 * unitScale);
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
  if (!outro || outroProgress <= 0.02) return;

  const slideEase = easeOutExpo(clamp(outroProgress / 0.28, 0, 1));
  const renderY = lerp(termY + termH + 40 * unitScale, termY, slideEase);

  ctx.save();
  ctx.fillStyle = palette.terminalBg;
  drawRoundedRect(ctx, frameX, renderY, frameW, termH, 12 * unitScale);
  ctx.fill();
  ctx.strokeStyle = palette.ideBorder;
  ctx.lineWidth = 1.5 * unitScale;
  ctx.stroke();

  // Terminal header strip
  const hdrH = 34 * unitScale;
  ctx.fillStyle = palette.terminalHeaderBg;
  drawRoundedRect(ctx, frameX, renderY, frameW, hdrH, 12 * unitScale);
  ctx.fill();

  const fontSz = Math.round(18 * unitScale);
  ctx.font = `700 ${Math.round(14 * unitScale)}px ${MONO_FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.gutterActive;
  ctx.fillText('TERMINAL   •   OUTRO RUNTIME', frameX + 18 * unitScale, renderY + hdrH * 0.5);

  const cmd = `$ ${outro.command || 'node heart.js'}`;
  const errLine = `✖ ${outro.errorType || 'ReferenceError'}: ${outro.message || 'memory is not defined'}`;
  const stack0 = outro.stackLines?.[0] || '  at memory (heart.js:12:4)';
  const finalLine = `$ ${outro.finalComment || '// maybe'}`;

  // Stagger terminal lines sequentially over outroProgress [0.15 .. 0.88]
  const bodyX = frameX + 20 * unitScale;
  let lineY = renderY + hdrH + 26 * unitScale;
  const stepY = 28 * unitScale;

  ctx.font = `600 ${fontSz}px ${MONO_FONT_STACK}`;

  // 1. Typed shell command
  const cmdPct = clamp((outroProgress - 0.14) / 0.2, 0, 1);
  if (cmdPct > 0) {
    const shownCmd = cmd.slice(0, Math.max(1, Math.floor(cmd.length * cmdPct)));
    ctx.fillStyle = palette.terminalText;
    ctx.fillText(shownCmd, bodyX, lineY);
    if (cmdPct < 1) {
      const cw = ctx.measureText(shownCmd).width;
      ctx.fillStyle = palette.cursorColor;
      ctx.fillRect(bodyX + cw + 4 * unitScale, lineY - fontSz * 0.5, 10 * unitScale, fontSz);
    }
  }

  // 2. Poetic error output
  if (outroProgress >= 0.36) {
    lineY += stepY;
    ctx.fillStyle = palette.terminalError;
    ctx.fillText(errLine, bodyX, lineY, frameW - 40 * unitScale);
  }

  // 3. Stack frame line
  if (outroProgress >= 0.44) {
    lineY += stepY * 0.92;
    ctx.fillStyle = palette.gutterText;
    ctx.font = `500 ${Math.round(15 * unitScale)}px ${MONO_FONT_STACK}`;
    ctx.fillText(stack0, bodyX + 12 * unitScale, lineY, frameW - 52 * unitScale);
  }

  // 4. Final lingering poetic shell comment
  if (outroProgress >= 0.56) {
    lineY += stepY * 1.15;
    const commentPct = clamp((outroProgress - 0.56) / 0.24, 0, 1);
    const shownFinal = finalLine.slice(0, Math.max(1, Math.floor(finalLine.length * commentPct)));
    ctx.font = `600 ${fontSz}px ${MONO_FONT_STACK}`;
    ctx.fillStyle = palette.tokens?.comment || palette.gutterText;
    ctx.fillText(shownFinal, bodyX, lineY);

    if (commentPct >= 1 && Math.sin(timeSec * 5.5) > -0.15) {
      const fw = ctx.measureText(shownFinal).width;
      ctx.fillStyle = palette.cursorColor;
      ctx.fillRect(bodyX + fw + 6 * unitScale, lineY - fontSz * 0.5, 10 * unitScale, fontSz);
    }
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
 * Renders one frame of the Cinematic Code-as-Lyrics IDE Film cleanly with zero AI slop.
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
        camera: cam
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

  const themeKey = SKILL_PALETTES[preset] ? preset : (SKILL_PALETTES[program?.theme] ? program.theme : 'oled-vscode-amber');
  const palette = SKILL_PALETTES[themeKey];
  const lines = program?.lines || [];

  // Layer 1: Ultra-clean OLED or editorial paper canvas background
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  if (lines.length === 0) {
    ctx.save();
    ctx.font = `600 ${Math.round(28 * u)}px ${MONO_FONT_STACK}`;
    ctx.fillStyle = palette.gutterActive;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('// Tambahkan lirik lagu untuk memulai film kode', width * 0.5, height * 0.5);
    ctx.restore();
    return;
  }

  // Determine active line index and active cursor coordinates at `time`
  const tempoMult = safeAudio.tempoMultiplier || 1;
  let activeLineIdx = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (time >= lines[i].start) {
      activeLineIdx = i;
    } else {
      break;
    }
  }

  // Ending fade-to-black only on final ~4% of outro
  const masterFadeOut = cam.outroProgress > 0.92
    ? clamp(1 - (cam.outroProgress - 0.92) / 0.08, 0, 1)
    : 1;

  // Virtual IDE Frame metrics inside zoom-out / camera world
  const frameMarginX = 64 * u;
  const frameMarginY = 72 * u;
  const ideFrameW = width - frameMarginX * 2;
  const hasTerminal = cam.outroProgress > 0.02;
  const terminalH = 188 * u;
  const idePanelH = height - frameMarginY * 2 - (hasTerminal ? terminalH * easeOutExpo(clamp(cam.outroProgress / 0.28, 0, 1)) + 16 * u : 0);

  // Subtle IDE window shell appears gracefully as camera pulls back during Outro Zoom-Out
  const ideChromeAlpha = clamp((1.22 - cam.camZoom) / 0.34, 0, 1);

  ctx.save();
  ctx.globalAlpha = masterFadeOut;

  // Draw zoomed/tracked Code World relative to viewport center
  ctx.save();
  const focusScreenX = width * 0.5;
  const focusScreenY = height * (hasTerminal ? 0.39 : 0.48);

  ctx.translate(focusScreenX, focusScreenY);
  ctx.scale(cam.camZoom, cam.camZoom);

  // Subtle IDE Window Shell + Titlebar + Right Minimap visible inside pull-back
  if (ideChromeAlpha > 0.02) {
    const docBoxX = -CANONICAL_CODE_METRICS.typingFocusAnchorX * u + cam.camX * u * 0.25;
    const docBoxY = -cam.camY * u - 140 * u;
    const docBoxW = Math.max(880 * u, width * 0.92);
    const docBoxH = Math.max(460 * u, lines.length * CANONICAL_CODE_METRICS.lineHeight * u + 160 * u);

    ctx.save();
    ctx.globalAlpha = ideChromeAlpha * masterFadeOut;
    ctx.fillStyle = palette.idePanelBg;
    drawRoundedRect(ctx, docBoxX, docBoxY, docBoxW, docBoxH, 14 * u);
    ctx.fill();
    ctx.strokeStyle = palette.ideBorder;
    ctx.lineWidth = 2 * u;
    ctx.stroke();

    // Editor tab header
    const tabH = 42 * u;
    ctx.fillStyle = palette.titleBarBg;
    drawRoundedRect(ctx, docBoxX, docBoxY, docBoxW, tabH, 14 * u);
    ctx.fill();
    ctx.font = `600 ${Math.round(16 * u)}px ${MONO_FONT_STACK}`;
    ctx.fillStyle = palette.gutterActive;
    ctx.textBaseline = 'middle';
    ctx.fillText(program?.fileName || 'heart.js', docBoxX + 24 * u, docBoxY + tabH * 0.5);

    drawMinimap(
      ctx,
      docBoxX + docBoxW - 110 * u,
      docBoxY + tabH + 8 * u,
      96 * u,
      docBoxH - tabH - 20 * u,
      lines,
      activeLineIdx,
      palette,
      u,
      ideChromeAlpha
    );
    ctx.restore();
  }

  const fontSize = Math.round(CANONICAL_CODE_METRICS.fontSize * u);
  const lineH = CANONICAL_CODE_METRICS.lineHeight * u;
  const docLeftOffset = -CANONICAL_CODE_METRICS.typingFocusAnchorX * u + (CANONICAL_CODE_METRICS.originX - cam.camX) * u;

  ctx.font = `600 ${fontSize}px ${MONO_FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  let activeCol = 1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (time < line.start) continue;

    const lineY = (i * lineH) - cam.camY * u;
    // Skip lines completely outside scaled viewport
    if (Math.abs(lineY) > height * 0.95) continue;

    const progress = computeLineTypingProgress(line, time, tempoMult);
    const isActiveLine = i === activeLineIdx && cam.outroProgress < 0.2;
    if (isActiveLine) {
      activeCol = progress.visibleChars + 1;
    }

    // Old-line depth fade (1.0 down toward 0.22) + extra vertical distance fade
    const lineDist = Math.abs(i - activeLineIdx);
    const baseOpacity = isActiveLine
      ? 1.0
      : Math.max(SKILL_CAMERA_CONFIG.fadeOldLineMinOpacity, 0.56 - lineDist * 0.11);

    // Subtle active-line strip
    if (isActiveLine) {
      ctx.save();
      ctx.fillStyle = palette.activeLineBg;
      ctx.fillRect(docLeftOffset - 90 * u, lineY - lineH * 0.44, 1800 * u, lineH * 0.88);
      ctx.restore();
    }

    // Line number gutter (with optional Git Diff +/- prefix for split-diff-cinema)
    ctx.save();
    ctx.font = `500 ${Math.round(20 * u)}px ${MONO_FONT_STACK}`;
    ctx.fillStyle = isActiveLine ? palette.gutterActive : palette.gutterText;
    ctx.globalAlpha = (isActiveLine ? 0.88 : 0.4) * masterFadeOut;
    ctx.textAlign = 'right';
    const numLabel = String(i + 1).padStart(2, '0');
    ctx.fillText(numLabel, docLeftOffset - 26 * u, lineY);

    if (palette.gitDiffMode) {
      ctx.font = `700 ${Math.round(20 * u)}px ${MONO_FONT_STACK}`;
      ctx.fillStyle = isActiveLine ? palette.tokens.diffAdd : palette.tokens.diffRemove;
      ctx.globalAlpha = (isActiveLine ? 0.95 : 0.36) * masterFadeOut;
      ctx.fillText(isActiveLine ? '+' : '-', docLeftOffset - 8 * u, lineY);
    }
    ctx.restore();

    // Subtle indent guide line in Tokyo Midnight preset
    if (themeKey === 'tokyo-midnight-ide' && i > 0) {
      ctx.save();
      ctx.strokeStyle = palette.ideBorder;
      ctx.globalAlpha = 0.28 * masterFadeOut;
      ctx.lineWidth = 1.2 * u;
      ctx.beginPath();
      ctx.moveTo(docLeftOffset + 12 * u, lineY - lineH * 0.5);
      ctx.lineTo(docLeftOffset + 12 * u, lineY + lineH * 0.5);
      ctx.stroke();
      ctx.restore();
    }

    // Render syntax-highlighted tokens with 42ms per-char micro pop-in
    ctx.save();
    ctx.font = `600 ${fontSize}px ${MONO_FONT_STACK}`;
    ctx.textAlign = 'left';
    const endCursorX = drawSyntaxTokensWithPopIn(
      ctx,
      line,
      progress.visibleChars,
      progress.lastCharAgeSec,
      docLeftOffset,
      lineY,
      palette,
      u,
      baseOpacity * masterFadeOut
    );
    ctx.restore();

    if (isActiveLine) {
      drawLocalizedCursor(
        ctx,
        endCursorX + 3 * u,
        lineY,
        fontSize,
        palette,
        u,
        time,
        progress.isTyping
      );
    }
  }

  ctx.restore(); // End Virtual Camera Transform

  // Subtle CRT micro scanline overlay ONLY on crimson-terminal-noir (opacity 0.04)
  if (palette.scanlines) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    const stepPx = Math.max(3, Math.round(4 * u));
    for (let y = 0; y < height; y += stepPx * 2) {
      ctx.fillRect(0, y, width, 1);
    }
    ctx.restore();
  }

  // Top & Bottom Editorial Vignette Fade (clean edges into canvas background)
  const vigH = height * 0.16;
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

  // Integrated Terminal Outro sliding up cleanly at the end of song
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

  // Minimal 1px IDE micro status bar at bottom edge (clean typography, zero equalizer bars)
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

  ctx.restore(); // End masterFadeOut
}
