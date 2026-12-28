// Dernières icônes dessinées par Mia, adoptées ou non, pour les reprendre sans nouveau dessin (atelier de sidepanel.js).
// Clé « recentIcons » = [{ svg, text, color, at }], la plus récente d'abord. Propre à cet ordinateur, à la demande de
// l'utilisateur : jamais synchronisée (absente de LOCAL_KEYS de lib/sync.js).
import { locked } from './lock.js';
import { cleanIcon, iconText } from './convicon.js';

export const RECENT_ICONS_MAX = 16;

export async function getRecentIcons() {
  const { recentIcons } = await chrome.storage.local.get('recentIcons');
  return (Array.isArray(recentIcons) ? recentIcons : []).filter((i) => cleanIcon(i?.svg));
}
/** Retient une icône en tête de liste ; `replaces` : tracé qu'elle corrige, et dont elle prend la place. */
export const rememberIcon = locked(async ({ svg, text = '', color = null }, replaces = '') => {
  const clean = cleanIcon(svg);
  if (!clean) return;
  const others = (await getRecentIcons()).filter((i) => i.svg !== clean && i.svg !== replaces);
  await chrome.storage.local.set({ recentIcons: [{ svg: clean, text: iconText(text), color, at: Date.now() }, ...others].slice(0, RECENT_ICONS_MAX) });
});
