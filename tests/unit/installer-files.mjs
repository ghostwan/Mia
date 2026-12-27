// Les installateurs des outils copient l'hôte natif fichier par fichier : un module importé mais oublié empêche l'hôte de
// démarrer chez tous ceux qui installent les outils (vu avec signal.mjs dans la 2.4.0, alors que le dépôt marchait).
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path/posix';
const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const needed = new Set();
const walk = (p) => { if (needed.has(p)) return; needed.add(p); for (const m of read(`native/${p}`).matchAll(/^import\s[^'"]*['"](\.[^'"]+)['"]/gm)) walk(normalize(join(dirname(p), m[1]))); };
walk('mia-host.mjs');
assert.ok(needed.has('signal.mjs') && needed.has('remote/qr.mjs'), [...needed].join());
const flat = (s) => s.replaceAll('\\', '/');
for (const file of ['build-linux.sh', 'build-macos.sh', 'install-tools.sh', 'windows/install-tools.ps1', 'windows/mia-outils.iss']) {
  // Lignes de copie seulement : un nom cité ailleurs dans le script ne compte pas.
  const copies = flat(read(`release/installer/${file}`)).split(/\r?\n/).filter((l) => /\bcp\b|Copy-Item|^Source:/.test(l)).join('\n');
  for (const p of needed) assert.ok(new RegExp(`(^|[\\s/'"])${p.replaceAll('.', '\\.')}(?=[\\s'"])`, 'm').test(copies), `${file} : ${p} n'est pas copié, l'hôte installé ne démarrerait pas`);
}
console.log('installateurs : tous les modules de l’hôte sont copiés');
