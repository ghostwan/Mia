// Icône d'onglet propre à chaque outil de Mia : fichiers à jour avec le jeu d'icônes, tous différents, et bien branchés.
import { readFileSync } from 'node:fs';
import { PAGE_ICONS, iconPath } from '../../sidepanel/icons.js';
import { pageIcon, dir } from '../tools/page-icons.mjs';

const ok = (label, cond) => { console.log(label, cond); if (!cond) { console.error('ECHEC', label); process.exitCode = 1; } };
const names = Object.keys(PAGE_ICONS);
for (const n of names) ok(`${n} : fichier à jour (sinon node tests/tools/page-icons.mjs)`, !!iconPath(PAGE_ICONS[n]) && readFileSync(new URL(`${n}.svg`, dir), 'utf8') === pageIcon(n));
ok('toutes différentes', new Set(names.map(pageIcon)).size === names.length);
const page = { todo: 'todo/todo', dashboard: 'dashboard/dashboard', meetings: 'meetings/meetings', topics: 'topics/topics', recorder: 'record/recorder', pages: 'viewer/pages', catalog: 'viewer/catalog', usage: 'usage/usage', diagnostic: 'diagnostic/diagnostic', options: 'options/options' };
for (const n of names) ok(`${n} : page branchée`, readFileSync(new URL(`../../${page[n]}.html`, import.meta.url), 'utf8').includes(`href="../icons/pages/${n}.svg"`));
