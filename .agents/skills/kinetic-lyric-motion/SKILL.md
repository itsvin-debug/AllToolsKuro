---
name: kinetic-lyric-motion
description: "Studio motion graphics rules for Kinetic Lyric Studio: spring physics, audio-tempo synchronization, 5-layer canvas compositing, and true 1080p high-bitrate video rendering."
---

# Kinetic Lyric Motion Graphics Skill

## 1. Timing Curves & Spring Physics (Zero Linear Entrances)
- Never animate entrances or exits with raw linear interpolation (`t`).
- **Expressive Expo Ease-Out:** Use `cubic-bezier(0.16, 1, 0.3, 1)` (`easeOutExpo`) for spatial slides and masked reveals, and symmetric `cubic-bezier(0.76, 0, 0.24, 1)` for scene cuts.
- **Clamped Spring Physics:** Use a deterministic closed-form damped harmonic spring solver (`stiffness: 190`, `damping: 15`, `mass: 1`), clamped to `[0, 1.18]` so scale and position pops settle cleanly within each beat window without overshoot jitter.
- **Asymmetric Exit Rule:** Exits resolve at least `2x` faster than entrances (`easeInQuart`) so outgoing lyric phrases clear the center focal stage before the next phrase hits.

## 2. Typography Choreography & Audio-Tempo Synchronization
- Combine opacity with at least two transforms (`translateY` / `translateX` + `scale`, `blur`, or subtle `tilt`) on every active phrase, word token, or typed code snippet.
- Scale stagger timings dynamically by `tempoMultiplier = clamp(detectedBpm / 115, 0.65, 1.75)` against a base word stagger of `45ms–85ms`.
- Emphasize at most 1 focal accent keyword per line (`highlight`) using italic/accent contrast or animated underline sweep.
- Detect empty lines between verses in plain lyrics as instrumental breather gaps and scene style switch points (`auto-mix`).

## 3. Mandatory 5-Layer Canvas Compositing
Scale all geometry and typography uniformly by `scale = width / 1080` across 5 bottom-to-top layers:
1. **Animated Background Layer:** Gradient mesh centroids or 3D perspective beat grid reacting smoothly to low-end `bass`.
2. **Deterministic Particles & Audio Spectrum:** Seeded `mulberry32` PRNG (`createSeededRandom`) ambient particles/starfield/petals plus a 64-band frequency visualizer (`ZERO Math.random()` in the frame loop).
3. **Kinetic Typography & Live Code Editor:** Foreground lyric cues, karaoke fill, 3D Z-fly projections, or BPM-synced syntax-highlighted code editor blocks inside safe padding.
4. **Beat Glow & Edge Vignette:** Bass-reactive spotlight glow and subtle perimeter vignette preserving high foreground contrast.
5. **Procedural Film Grain Overlay:** Cached deterministic grain tile overlaid at `0.03–0.05` alpha to avoid gradient banding under 1080p video compression.

## 4. Code Contracts & True 1080p Export Specs

### JSON Choreography Schema
Provide a JSON array of cue objects:
```json
[
  {
    "start": 0.0,
    "end": 3.4,
    "text": "Run the code inside the light",
    "highlight": "light",
    "style": "editorial-kinetic",
    "codeSnippet": "const tempo = syncBeat(bpm);",
    "anim": "spring-mask",
    "accentColor": "#00F0FF"
  }
]
```

### Custom JS Motion Script Contract (`renderFrame`)
Define `function renderFrame(frame) { ... }` receiving:
```js
renderFrame({
  ctx,         // CanvasRenderingContext2D (native 1080p on export)
  width,       // Canvas physical pixel width (e.g. 1080 or 1920)
  height,      // Canvas physical pixel height (e.g. 1920 or 1080)
  scale,       // width / 1080 uniform scale ratio
  time,        // Current time in seconds from clip start
  progress,    // Normalized timeline progress [0..1]
  beat,        // Smooth beat impulse [0..1]
  bass,        // Low band energy [0..1]
  mid,         // Mid band energy [0..1]
  treble,      // High band energy [0..1]
  spectrum,    // Float32Array(64) frequency bins [0..1]
  spring,      // Deterministic springAt(elapsedSec, opts)
  easeOutExpo, // Exponential ease-out curve helper
  lyrics,      // Parsed timeline cues
  activeLine,  // Currently active cue object (or null)
  helpers      // { clamp, lerp, drawFilmGrain, drawSpectrum, drawGrid }
})
```

### True Native 1080p Export Pipeline
- Always render exports on a dedicated offscreen canvas at native Full HD physical pixels (`1080x1920` for 9:16, `1920x1080` for 16:9, `1080x1080` for 1:1) with `imageSmoothingEnabled = true` and `imageSmoothingQuality = 'high'`.
- Target **`14_000_000` bps (`14 Mbps`)** video and **`256_000` bps (`256 kbps`)** audio at **`60 FPS`**, driven by `AudioContext.currentTime` when an audio track is attached from `startOffsetSec`.
