import rawSkillMarkdown from '../../../../.agents/skills/kinetic-lyric-motion/SKILL.md?raw';
import { SKILL_CAMERA_CONFIG, SKILL_PALETTES } from './skillConfig.js';

export { SKILL_CAMERA_CONFIG, SKILL_PALETTES };
export const KINETIC_SKILL_MARKDOWN = rawSkillMarkdown;

export function buildAiPromptWithSkill({
  songTitle = 'Heart',
  artist = 'Midnight Studio',
  language = 'javascript',
  lyricsText = '',
  theme = 'oled-vscode-amber',
  bpm = 115
} = {}) {
  const safeLyrics = String(lyricsText || '').trim() || '(tempel lirik lagu di sini)';
  return [
    'Bertindaklah sebagai Code-as-Lyrics Motion Choreographer.',
    'Patuhi seluruh aturan di dalam dokumen SKILL.md berikut tanpa pengecualian:',
    '',
    '=== MULAI SKILL.md ===',
    KINETIC_SKILL_MARKDOWN.trim(),
    '=== AKHIR SKILL.md ===',
    '',
    `Lagu: "${songTitle}" oleh ${artist} | Bahasa: ${language} | Tema: ${theme} | Tempo: ${Math.round(bpm)} BPM`,
    'Lirik mentah:',
    safeLyrics,
    '',
    'Tugasmu: Kembalikan SATU objek JSON valid (tanpa teks pembuka/penutup markdown) sesuai kontrak Schema JSON di SKILL.md ({ fileName, language, theme, lines: [{ start, end, rawLyric, zoomBias, pauseAfter, tokens: [{ text, type }] }], terminalOutro: { command, errorType, message, stackLines, finalComment } }).'
  ].join('\n');
}
