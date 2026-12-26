// « Quoi de neuf » : quels points forts présenter selon la version précédente et la version installée.
import assert from 'node:assert';
import fs from 'node:fs';
import { highlightsFor, cmpVersion, baseVersion, HIGHLIGHTS } from '../../whatsnew/highlights.js';

const L = [
  { version: 'next', items: [{ title: 'n' }] },
  { version: '2.1.0', items: [{ title: 'a' }] },
  { version: '2.0.0', items: [{ title: 'z' }] },
];
const titles = (g) => g.flatMap((x) => x.items.map((i) => i.title));
assert.equal(cmpVersion('2.1.0.14', '2.1.0'), 0);
assert.ok(cmpVersion('2.10.0', '2.9.3') > 0);
assert.equal(baseVersion('2.1.0.3'), '2.1.0');
// Release 2.2.0 pas encore reportée ici : 'next' vaut pour elle.
assert.deepEqual(titles(highlightsFor('2.2.0', '2.1.0.14', L)), ['n']);
// Saut de deux versions : les deux, la plus récente d'abord.
assert.deepEqual(titles(highlightsFor('2.2.0', '2.0.0', L)), ['n', 'a']);
// Release reportée (2.1.0) : 'next' n'est plus pour elle.
assert.deepEqual(titles(highlightsFor('2.1.0', '2.0.0', L)), ['a']);
// Build : 'next' (à venir), même si sa version de base est déjà connue.
const b = highlightsFor('2.1.0.14', '', L);
assert.deepEqual(titles(b), ['n', 'a', 'z']); assert.equal(b[0].upcoming, true);
// Sans 'from' (page ouverte à la main) : toutes les versions jusqu'à l'installée, la plus récente d'abord.
assert.deepEqual(titles(highlightsFor('2.1.0', '', L)), ['a', 'z']);
assert.deepEqual(titles(highlightsFor('2.1.0.14', '', L)), ['n', 'a', 'z']);
// Rien de plus récent que la version précédente.
assert.deepEqual(highlightsFor('2.1.0', '2.1.0', L), []);

// Données réelles : champs attendus, et 'next' seulement tant que CHANGELOG.md a une « Prochaine version ».
const icons = fs.readFileSync(new URL('../../sidepanel/icons.js', import.meta.url), 'utf8');
for (const g of HIGHLIGHTS) {
  assert.ok(g.version === 'next' || /^\d+\.\d+\.\d+$/.test(g.version), g.version);
  assert.ok(g.items.length >= 1, 'au moins un point fort par version');
  assert.ok(g.tagline, `phrase de la version ${g.version}`);
  assert.ok(g.items.filter((it) => it.size === 'hero').length <= 1, 'une seule carte en tête par version');
  for (const it of g.items) {
    assert.ok(it.title && it.text && it.icon, it.title);
    assert.ok(!it.size || ['hero', 'half'].includes(it.size), it.size);
    assert.ok(new RegExp(`\\n  '?${it.icon}'?:`).test(icons), `icône ${it.icon} absente de sidepanel/icons.js`);
  }
}
const md = fs.readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8');
// Chaque version présentée (versions virtuelles d'avant la 2.0 comprises) a sa section dans CHANGELOG.md, et la
// vitrine remonte jusqu'à la première ; chaque vignette existe ; chaque interrupteur vise un réglage connu.
const art = fs.readFileSync(new URL('../../whatsnew/whatsnew.js', import.meta.url), 'utf8');
const { DEFAULT_SETTINGS } = await import('../../lib/storage.js');
for (const g of HIGHLIGHTS.filter((x) => x.version !== 'next')) assert.ok(new RegExp(`^## ${g.version.replace(/\./g, '\\.')} — `, 'm').test(md), `CHANGELOG.md : section ${g.version} absente`);
assert.equal(HIGHLIGHTS.at(-1).version, '1.0.0');
for (const it of HIGHLIGHTS.flatMap((g) => g.items)) {
  if (it.art) assert.ok(new RegExp(`\\n  ${it.art}: `).test(art), `vignette ${it.art} absente de whatsnew/whatsnew.js`);
  if (it.setting) assert.equal(typeof it.setting.path.split('.').reduce((o, k) => o?.[k], DEFAULT_SETTINGS), 'boolean', `réglage ${it.setting.path} inconnu`);
}
// Vitrine (sans version précédente) : toutes les versions, de la plus récente à la première.
const every = highlightsFor('2.3.0.31');
assert.equal(every.at(-1).version, '1.0.0'); assert.ok(every.length >= 13 && every.flatMap((g) => g.items).length >= 100);
if (!/^## Prochaine version/m.test(md)) assert.ok(!HIGHLIGHTS.some((g) => g.version === 'next'), "release faite : donner son numéro au groupe 'next' de whatsnew/highlights.js");
console.log('whatsnew: ok');
