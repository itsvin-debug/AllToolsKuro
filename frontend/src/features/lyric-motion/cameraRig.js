import { clamp, easeInOutCubic, lerp } from './motionPhysics.js';
import { SKILL_CAMERA_CONFIG } from './skillConfig.js';
import { computeLineTypingProgress } from './lyricToCodeCompiler.js';
import { sampleAudioTelemetryAtTime } from './audioAnalyzer.js';

export const CANONICAL_CODE_METRICS = Object.freeze({
  fontSize: 34,
  charAdvance: 20.4,
  lineHeight: 54,
  gutterWidth: 74,
  originX: 112,
  typingFocusAnchorX: 540,
  cursorLookAheadX: SKILL_CAMERA_CONFIG.cursorLookAheadPx
});

/**
 * Under/critically-damped scalar spring step at fixed sub-step delta.
 */
export function stepSpringScalar(pos, vel, target, stiffness = 54, damping = 12.5, dt = 1 / 120) {
  const safeDt = clamp(dt, 1 / 240, 1 / 30);
  const k = clamp(Number(stiffness) || 54, 42, 65);
  const d = clamp(Number(damping) || 12.5, 11, 14);
  const accel = -k * (pos - target) - d * vel;
  const nextVel = vel + accel * safeDt;
  const nextPos = pos + nextVel * safeDt;
  return { pos: nextPos, vel: nextVel };
}

function findTypingTargetAtTime(program, timeSec, tempoMultiplier, autoCutAngles = true) {
  const lines = program?.lines || [];
  if (lines.length === 0) {
    return { targetX: 0, targetY: 0, targetZoom: SKILL_CAMERA_CONFIG.zoomTyping, activeIdx: 0, cursorCols: 0 };
  }

  let activeIdx = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (timeSec >= lines[i].start) {
      activeIdx = i;
    } else {
      break;
    }
  }

  const activeLine = lines[activeIdx];
  const progress = computeLineTypingProgress(activeLine, timeSec, tempoMultiplier);
  const cursorXInDoc = CANONICAL_CODE_METRICS.originX + progress.visibleChars * CANONICAL_CODE_METRICS.charAdvance;
  const cursorYInDoc = activeIdx * CANONICAL_CODE_METRICS.lineHeight;

  // Horizontal camera tracks the active cursor past the comfort threshold with rightward look-ahead
  const targetX = Math.max(
    0,
    cursorXInDoc + CANONICAL_CODE_METRICS.cursorLookAheadX - CANONICAL_CODE_METRICS.typingFocusAnchorX
  );
  const targetY = cursorYInDoc;

  let targetZoom = SKILL_CAMERA_CONFIG.zoomTyping;
  if (autoCutAngles) {
    const bias = activeLine.zoomBias || 1.0;
    const lengthAdjustment = activeLine.charCount > 44 ? 0.91 : activeLine.charCount < 20 ? 1.06 : 1.0;
    targetZoom = clamp(SKILL_CAMERA_CONFIG.zoomTyping * bias * lengthAdjustment, 1.15, 1.62);
  }

  return {
    targetX,
    targetY,
    targetZoom,
    activeIdx,
    cursorCols: progress.visibleChars
  };
}

/**
 * Bakes a 120Hz deterministic spring trajectory for the entire song/program so live preview,
 * timeline seeking, and 60fps 1080p export resolve identical coordinates with O(1) lookup.
 */
export function bakeCameraTrajectory({
  program,
  audioAnalysis = null,
  fallbackBpm = 115,
  autoCutAngles = true
} = {}) {
  const hz = SKILL_CAMERA_CONFIG.substepHz;
  const dt = 1 / hz;
  const totalDuration = Math.max(2, Number(program?.totalDurationSec) || 14);
  const contentEnd = Math.min(totalDuration - 0.8, Number(program?.contentEndSec) || totalDuration * 0.86);
  const frameCount = Math.max(2, Math.ceil(totalDuration * hz) + 1);

  const camX = new Float32Array(frameCount);
  const camY = new Float32Array(frameCount);
  const camZoom = new Float32Array(frameCount);

  let sx = { pos: 0, vel: 0 };
  let sy = { pos: 0, vel: 0 };
  let sz = { pos: SKILL_CAMERA_CONFIG.zoomTyping * 0.96, vel: 0 };

  const outroSpan = Math.max(1.2, totalDuration - contentEnd);
  const outroCenterY = Math.max(0, ((program?.lines?.length || 4) - 1) * CANONICAL_CODE_METRICS.lineHeight * 0.48);

  for (let i = 0; i < frameCount; i += 1) {
    const t = i * dt;
    const audio = sampleAudioTelemetryAtTime(audioAnalysis, t, fallbackBpm);
    const tempoMult = audio.tempoMultiplier || 1;
    const typing = findTypingTargetAtTime(program, t, tempoMult, autoCutAngles);

    let targetX = typing.targetX;
    let targetY = typing.targetY;
    let targetZoom = typing.targetZoom;

    if (t >= contentEnd) {
      // Finale cinematic pull-back revealing full IDE frame, minimap, and Integrated Terminal
      const outroProgress = clamp((t - contentEnd) / (outroSpan * 0.72), 0, 1);
      const pullEase = easeInOutCubic(outroProgress);
      targetX = lerp(typing.targetX, 0, pullEase);
      targetY = lerp(typing.targetY, outroCenterY, pullEase);
      targetZoom = lerp(typing.targetZoom, SKILL_CAMERA_CONFIG.zoomOutro, pullEase);
    }

    sx = stepSpringScalar(sx.pos, sx.vel, targetX, SKILL_CAMERA_CONFIG.stiffness, SKILL_CAMERA_CONFIG.damping, dt);
    sy = stepSpringScalar(sy.pos, sy.vel, targetY, SKILL_CAMERA_CONFIG.stiffness, SKILL_CAMERA_CONFIG.damping, dt);
    sz = stepSpringScalar(sz.pos, sz.vel, targetZoom, 46, 13, dt);

    camX[i] = sx.pos;
    camY[i] = sy.pos;
    camZoom[i] = clamp(sz.pos, 0.72, 1.85);
  }

  return {
    hz,
    durationSec: totalDuration,
    contentEndSec: contentEnd,
    frameCount,
    camX,
    camY,
    camZoom
  };
}

/**
 * Samples baked camera state at `timeSec` with tasteful audio micro-breathing (+0.8%..+2.2%).
 */
export function sampleCameraAtTime(trajectory, timeSec, audio = null) {
  if (!trajectory || !trajectory.frameCount) {
    return { camX: 0, camY: 0, camZoom: 1.35, outroProgress: 0 };
  }

  const safeT = clamp(Number(timeSec) || 0, 0, trajectory.durationSec);
  const floatIdx = safeT * trajectory.hz;
  const idx0 = clamp(Math.floor(floatIdx), 0, trajectory.frameCount - 1);
  const idx1 = clamp(idx0 + 1, 0, trajectory.frameCount - 1);
  const frac = floatIdx - idx0;

  const camX = lerp(trajectory.camX[idx0], trajectory.camX[idx1], frac);
  const camY = lerp(trajectory.camY[idx0], trajectory.camY[idx1], frac);
  const baseZoom = lerp(trajectory.camZoom[idx0], trajectory.camZoom[idx1], frac);

  const outroProgress = safeT >= trajectory.contentEndSec
    ? clamp((safeT - trajectory.contentEndSec) / Math.max(0.5, trajectory.durationSec - trajectory.contentEndSec), 0, 1)
    : 0;

  // Gentle audio micro-scale breathing (+0.8% to +2.2% on beat) without erratic bounce
  const energy = clamp((audio?.bass || 0) * 0.65 + (audio?.beatImpulse || 0) * 0.35, 0, 1);
  const microBreath = outroProgress > 0.35 ? 0 : (0.008 + energy * 0.014) * (1 - outroProgress);
  const camZoom = clamp(baseZoom * (1 + microBreath), 0.72, 1.9);

  return {
    camX,
    camY,
    camZoom,
    outroProgress
  };
}
