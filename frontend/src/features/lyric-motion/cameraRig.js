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
 * Under/critically-damped scalar spring step at fixed 120Hz sub-step delta.
 */
export function stepSpringScalar(pos, vel, target, stiffness = 54, damping = 12.5, dt = 1 / 120) {
  const safeDt = clamp(dt, 1 / 240, 1 / 30);
  const k = clamp(Number(stiffness) || 54, 28, 95);
  const d = clamp(Number(damping) || 12.5, 9, 18);
  const accel = -k * (pos - target) - d * vel;
  const nextVel = vel + accel * safeDt;
  const nextPos = pos + nextVel * safeDt;
  return { pos: nextPos, vel: nextVel };
}

function findTypingTargetAtTime(program, timeSec, tempoMultiplier, studioOptions = {}) {
  const lines = program?.lines || [];
  const baseZoom = clamp(Number(studioOptions.cameraZoomBase) || SKILL_CAMERA_CONFIG.zoomTyping, 0.95, 1.78);
  const autoCutAngles = studioOptions.autoCutAngles !== false;
  const customSpeedScale = clamp(Number(studioOptions.typingSpeedMultiplier) || 1.0, 0.45, 2.2);
  const fontScale = clamp(Number(studioOptions.fontScale) || 1.0, 0.78, 1.45);
  const transitionStyle = studioOptions.transitionStyle || 'camera-glide';

  if (lines.length === 0) {
    return { targetX: 0, targetY: 0, targetZoom: baseZoom, activeIdx: 0, cursorCols: 0 };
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
  const progress = computeLineTypingProgress(activeLine, timeSec, tempoMultiplier, customSpeedScale);
  const lineStep = CANONICAL_CODE_METRICS.lineHeight * fontScale;
  const charStep = CANONICAL_CODE_METRICS.charAdvance * fontScale;
  const cursorXInDoc = CANONICAL_CODE_METRICS.originX + progress.visibleChars * charStep;
  const cursorYInDoc = activeIdx * lineStep;

  const targetX = Math.max(
    0,
    cursorXInDoc + CANONICAL_CODE_METRICS.cursorLookAheadX - CANONICAL_CODE_METRICS.typingFocusAnchorX
  );
  const targetY = cursorYInDoc;

  let targetZoom = baseZoom;
  if (autoCutAngles) {
    const bias = activeLine.zoomBias || 1.0;
    const lengthAdjustment = activeLine.charCount > 44 ? 0.90 : activeLine.charCount < 20 ? 1.06 : 1.0;
    targetZoom = clamp(baseZoom * bias * lengthAdjustment, 0.95, 1.75);
  }

  const lineTransition = activeLine.lineTransition || transitionStyle;
  if (lineTransition === 'zoom-focus') {
    const lineAge = Math.max(0, timeSec - activeLine.start);
    if (lineAge < 0.45) {
      targetZoom *= 1.06;
    }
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
 * Bakes a 120Hz deterministic spring trajectory driven by `studioOptions` smoothness, zoom, and outro.
 */
export function bakeCameraTrajectory({
  program,
  audioAnalysis = null,
  fallbackBpm = 115,
  autoCutAngles = true,
  studioOptions = {}
} = {}) {
  const hz = SKILL_CAMERA_CONFIG.substepHz;
  const dt = 1 / hz;
  const totalDuration = Math.max(2, Number(program?.totalDurationSec) || 14);
  const contentEnd = Math.min(totalDuration - 0.8, Number(program?.contentEndSec) || totalDuration * 0.86);
  const frameCount = Math.max(2, Math.ceil(totalDuration * hz) + 1);

  const smoothness = clamp(Number(studioOptions.cameraSmoothness ?? 0.58), 0.1, 0.92);
  const transitionStyle = studioOptions.transitionStyle || 'camera-glide';
  const baseStiffness = transitionStyle === 'snap-cut'
    ? 86
    : lerp(78, 36, smoothness);
  const baseDamping = transitionStyle === 'snap-cut'
    ? 16
    : lerp(14.5, 11.2, smoothness);

  const fontScale = clamp(Number(studioOptions.fontScale) || 1.0, 0.78, 1.45);
  const zoomStart = clamp(Number(studioOptions.cameraZoomBase) || SKILL_CAMERA_CONFIG.zoomTyping, 0.95, 1.78);

  const camX = new Float32Array(frameCount);
  const camY = new Float32Array(frameCount);
  const camZoom = new Float32Array(frameCount);

  let sx = { pos: 0, vel: 0 };
  let sy = { pos: 0, vel: 0 };
  let sz = { pos: zoomStart * 0.96, vel: 0 };

  const mergedOpts = { ...studioOptions, autoCutAngles };
  const outroSpan = Math.max(1.2, totalDuration - contentEnd);
  const lineStep = CANONICAL_CODE_METRICS.lineHeight * fontScale;
  const outroCenterY = Math.max(0, ((program?.lines?.length || 4) - 1) * lineStep * 0.48);

  for (let i = 0; i < frameCount; i += 1) {
    const t = i * dt;
    const audio = sampleAudioTelemetryAtTime(audioAnalysis, t, fallbackBpm);
    const tempoMult = audio.tempoMultiplier || 1;
    const typing = findTypingTargetAtTime(program, t, tempoMult, mergedOpts);

    let targetX = typing.targetX;
    let targetY = typing.targetY;
    let targetZoom = typing.targetZoom;

    if (t >= contentEnd) {
      const outroProgress = clamp((t - contentEnd) / (outroSpan * 0.72), 0, 1);
      const pullEase = easeInOutCubic(outroProgress);
      targetX = lerp(typing.targetX, 0, pullEase);
      targetY = lerp(typing.targetY, outroCenterY, pullEase);
      targetZoom = lerp(typing.targetZoom, SKILL_CAMERA_CONFIG.zoomOutro, pullEase);
    }

    sx = stepSpringScalar(sx.pos, sx.vel, targetX, baseStiffness, baseDamping, dt);
    sy = stepSpringScalar(sy.pos, sy.vel, targetY, baseStiffness, baseDamping, dt);
    sz = stepSpringScalar(sz.pos, sz.vel, targetZoom, Math.max(36, baseStiffness * 0.85), baseDamping, dt);

    camX[i] = sx.pos;
    camY[i] = sy.pos;
    camZoom[i] = clamp(sz.pos, 0.72, 1.9);
  }

  return {
    hz,
    durationSec: totalDuration,
    contentEndSec: contentEnd,
    frameCount,
    camX,
    camY,
    camZoom,
    beatZoomStrength: clamp(Number(studioOptions.beatZoomStrength ?? 0.35), 0, 1)
  };
}

/**
 * Samples baked camera state at `timeSec` with configurable beat-sync breathing.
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

  const strength = clamp(Number(trajectory.beatZoomStrength ?? 0.35), 0, 1);
  const energy = clamp((audio?.bass || 0) * 0.65 + (audio?.beatImpulse || 0) * 0.35, 0, 1);
  const microBreath = outroProgress > 0.35 ? 0 : (0.004 + energy * 0.042 * strength) * (1 - outroProgress);
  const camZoom = clamp(baseZoom * (1 + microBreath), 0.72, 1.95);

  return {
    camX,
    camY,
    camZoom,
    outroProgress
  };
}
