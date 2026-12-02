export function clamp(val, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(val) ? val : min));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function easeOutExpo(t) {
  const x = clamp(t, 0, 1);
  return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

export function easeInQuart(t) {
  const x = clamp(t, 0, 1);
  return x * x * x * x;
}

export function easeInOutCubic(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutBack(t, overshoot = 1.70158) {
  const x = clamp(t, 0, 1);
  const c3 = overshoot + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + overshoot * Math.pow(x - 1, 2);
}

/**
 * Closed-form deterministic damped spring solver returning normalized displacement toward 1.
 */
export function springAt(
  elapsedSec,
  {
    stiffness = 190,
    damping = 15,
    mass = 1,
    initialVelocity = 0,
    clampOvershoot = 1.18
  } = {}
) {
  const t = Math.max(0, Number(elapsedSec) || 0);
  if (t <= 0) return 0;

  const k = Math.max(1, Number(stiffness) || 190);
  const m = Math.max(0.1, Number(mass) || 1);
  const c = Math.max(0.1, Number(damping) || 15);
  const omega0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));

  let value;
  if (zeta < 0.999) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega0 * t);
    const cosTerm = Math.cos(omegaD * t);
    const sinCoeff = ((zeta * omega0 - initialVelocity) / omegaD);
    value = 1 - decay * (cosTerm + sinCoeff * Math.sin(omegaD * t));
  } else if (zeta <= 1.001) {
    const decay = Math.exp(-omega0 * t);
    value = 1 - decay * (1 + (omega0 - initialVelocity) * t);
  } else {
    const gamma = omega0 * Math.sqrt(zeta * zeta - 1);
    const r1 = -zeta * omega0 + gamma;
    const r2 = -zeta * omega0 - gamma;
    const c2 = (r1 - initialVelocity) / (r1 - r2);
    const c1 = 1 - c2;
    value = 1 - (c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t));
  }

  return clamp(value, 0, clampOvershoot);
}

/**
 * Deterministic PRNG (mulberry32) so particle fields never flicker across preview/export.
 */
export function createSeededRandom(seed = 1337) {
  let state = (Number(seed) >>> 0) || 1337;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function computeTempoMultiplier(bpm = 115) {
  return clamp((Number(bpm) || 115) / 115, 0.65, 1.75);
}
