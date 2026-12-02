import {
  Download,
  Flame,
  FileText,
  Link2,
  Minimize2,
  QrCode,
  Music,
  Sparkles,
  Film,
  Scissors,
  Images,
  Tv,
  BookOpen,
  Globe,
  Globe2,
  ShieldCheck,
  Clapperboard,
  Volume2,
  Crown,
  Wrench,
  Code2
} from 'lucide-react';
import { TOOLS_CATALOG_DATA } from './toolsMetadata.js';

const ICON_COMPONENTS = {
  Download,
  Flame,
  FileText,
  Link2,
  Minimize2,
  QrCode,
  Music,
  Sparkles,
  Film,
  Scissors,
  Images,
  Tv,
  BookOpen,
  Globe,
  Globe2,
  ShieldCheck,
  Clapperboard,
  Volume2,
  Crown,
  Wrench,
  Code2
};

// Sumber kebenaran tunggal UI & KuroBot: dibangun langsung dari TOOLS_CATALOG_DATA.
export const TOOLS_METADATA = TOOLS_CATALOG_DATA.map((item) => {
  const icon = ICON_COMPONENTS[item.iconKey] || Wrench;
  const navIcon = (item.navIconKey && ICON_COMPONENTS[item.navIconKey]) || icon;
  return {
    ...item,
    icon,
    navIcon
  };
});

export const TOOL_NAMES_BY_ID = Object.fromEntries(
  TOOLS_METADATA.map((item) => [item.id, item.defaultName])
);

export function getLocalizedTools(t) {
  const wtTools = t?.welcome?.tools || {};
  return TOOLS_METADATA.map((item) => {
    const loc = wtTools[item.id] || {};
    return {
      ...item,
      id: item.id,
      category: item.category,
      name: loc.name || item.defaultName,
      desc: loc.desc || item.defaultDesc,
      tag: item.staticTag ? item.defaultTag : (loc.tag || item.defaultTag),
      icon: item.icon,
      navIcon: item.navIcon || item.icon
    };
  });
}

export function buildKuroToolsCatalog(t = null, toolsSource = TOOLS_METADATA) {
  const wtTools = t?.welcome?.tools || {};
  return toolsSource.map((item) => {
    const loc = wtTools[item.id] || {};
    const resolvedName = loc.name || item.defaultName || item.name || item.id;
    const resolvedTag = item.staticTag
      ? (item.defaultTag || item.tag || 'FITUR')
      : (loc.tag || item.defaultTag || item.tag || 'FITUR');
    const resolvedDesc = item.botSummary || item.guideDescription || loc.desc || item.defaultDesc || item.desc || '';
    const resolvedHowTo = item.howToUse || `Buka fitur ${resolvedName}, ikuti instruksi di layar, lalu simpan atau ekspor hasilnya.`;
    const keywords = Array.isArray(item.keywords) && item.keywords.length > 0
      ? item.keywords
      : [resolvedName.toLowerCase(), item.id.toLowerCase()];

    return {
      id: item.id,
      category: item.category || 'utility',
      name: resolvedName,
      tag: resolvedTag,
      desc: resolvedDesc,
      botSummary: resolvedDesc,
      howToUse: resolvedHowTo,
      keywords
    };
  });
}
