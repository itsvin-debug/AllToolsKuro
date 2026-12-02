import rawSkillMarkdown from '../../../../.agents/skills/kinetic-lyric-motion/SKILL.md?raw';

export const KINETIC_SKILL_MARKDOWN = String(rawSkillMarkdown || '').trim();

export const SKILL_DEFAULT_PHYSICS = Object.freeze({
  stiffness: 190,
  damping: 15,
  mass: 1,
  baseStaggerMs: 65,
  minStaggerMs: 45,
  maxStaggerMs: 85,
  exitSpeedMultiplier: 2,
  exportWidth: 1080,
  exportFps: 60,
  exportBitrate: 14_000_000,
  exportAudioBitrate: 256_000
});

/**
 * Combines the embedded SKILL.md spec with user lyrics into an AI-ready choreography prompt.
 */
export function buildAiPromptWithSkill({
  songTitle = '',
  artist = '',
  lyricsText = '',
  preferredStyle = 'auto-mix',
  bpm = 115,
  outputFormat = 'json'
} = {}) {
  const safeTitle = String(songTitle || '').trim() || 'Untitled Track';
  const safeArtist = String(artist || '').trim() || 'Unknown Artist';
  const safeLyrics =
    String(lyricsText || '').trim() ||
    '[00:00.00] Paste your lyrics or timed cues here\n[00:03.50] Highlight key words with *asterisks*';

  const modeInstruction =
    outputFormat === 'js'
      ? 'Buatkan Custom JavaScript Motion Script yang mendefinisikan function renderFrame({ ctx, width, height, scale, time, progress, beat, bass, mid, treble, spectrum, spring, easeOutExpo, lyrics, activeLine, helpers }) dan bisa langsung dijalankan di Kinetic Lyric Studio.'
      : 'Buatkan JSON Choreography Array valid ([{ "start", "end", "text", "highlight", "style", "codeSnippet", "anim", "accentColor" }]) tanpa teks penutup di luar blok JSON agar langsung bisa ditempel ke editor.';

  return [
    'Kamu adalah Motion Graphics Director & Creative Technologist.',
    `Buat koreografi Kinetic Lyric Video untuk lagu "${safeTitle}" - ${safeArtist} (tempo ~${Math.round(Number(bpm) || 115)} BPM, preset "${preferredStyle}").`,
    '',
    modeInstruction,
    '',
    'LIRIK LAGU:',
    '```',
    safeLyrics,
    '```',
    '',
    'ATURAN WAJIB SKILL.MD:',
    KINETIC_SKILL_MARKDOWN
  ].join('\n');
}
