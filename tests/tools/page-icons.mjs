// Écrit les icônes d'onglet des outils de Mia (icons/pages/*.svg) d'après le jeu sidepanel/icons.js.
import { mkdirSync, writeFileSync } from 'node:fs';
import { PAGE_ICONS, iconPath } from '../../sidepanel/icons.js';
import { badgeUrl } from '../../lib/convicon.js';

export const pageIcon = (name) => `${decodeURIComponent(badgeUrl({ path: iconPath(PAGE_ICONS[name]) }).split(',').slice(1).join(','))}\n`;
export const dir = new URL('../../icons/pages/', import.meta.url);
if (process.argv[1] === new URL(import.meta.url).pathname) {
  mkdirSync(dir, { recursive: true });
  for (const name of Object.keys(PAGE_ICONS)) writeFileSync(new URL(`${name}.svg`, dir), pageIcon(name));
}
