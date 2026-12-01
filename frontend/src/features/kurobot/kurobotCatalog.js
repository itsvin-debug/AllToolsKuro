import { TOOLS_METADATA, buildKuroToolsCatalog } from '../../shared/config/toolsRegistry';

// Bersihkan markdown mentah agar tampilan ucapan Kuro tetap rapi
export function cleanSpeechText(text) {
  if (!text) return '';
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/_(.*?)_/g, '$1')
    .replace(/#{1,6}\s+/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();
}

// Katalog fitur KuroBot & Tur disinkronkan dinamis 1:1 dengan TOOLS_METADATA (Single Source of Truth)
export const KURO_TOOLS_CATALOG = buildKuroToolsCatalog(null, TOOLS_METADATA);

export function findBestCatalogTool(rawText, catalog = KURO_TOOLS_CATALOG) {
  const clean = String(rawText || '').toLowerCase().trim();
  if (!clean) return null;

  let bestTool = null;
  let bestScore = 0;

  for (const tool of catalog) {
    let score = 0;
    const nameLower = String(tool.name || '').toLowerCase();
    const idLower = String(tool.id || '').toLowerCase();

    if (nameLower && clean.includes(nameLower)) score += 100;
    if (idLower && new RegExp(`\\b${idLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(clean)) {
      score += 70;
    }

    const kws = Array.isArray(tool.keywords) ? tool.keywords : [];
    for (const kw of kws) {
      const k = String(kw || '').toLowerCase().trim();
      if (!k) continue;
      if (k.length <= 3) {
        if (new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(clean)) {
          score += 20;
        }
      } else if (clean.includes(k)) {
        score += 25 + Math.min(20, k.length);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestTool = tool;
    }
  }

  return bestScore > 0 ? bestTool : null;
}

export function buildDynamicOverviewReply(catalog = KURO_TOOLS_CATALOG) {
  const categoryLabels = {
    downloader: 'Downloader & Preset',
    file: 'Dokumen & Konversi',
    creative: 'Studio & Kreatif',
    utility: 'Utilitas, AI & WA'
  };

  const sections = ['downloader', 'file', 'creative', 'utility'].map((cat, idx) => {
    const names = catalog.filter((t) => t.category === cat).map((t) => t.name);
    if (names.length === 0) return null;
    return `${idx + 1}. ${categoryLabels[cat]} (${names.length}): ${names.join(', ')}.`;
  }).filter(Boolean);

  return (
    `AllToolsKuro memiliki ${catalog.length} alat utama siap pakai:\n` +
    sections.join('\n') +
    '\n\nKlik tombol "Jelaskan Semua Fitur" untuk mengikuti tur 1/' +
    catalog.length +
    ' s/d ' +
    catalog.length +
    '/' +
    catalog.length +
    ', atau tanyakan fitur tertentu!'
  );
}
