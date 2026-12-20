// Bêta Firefox : la version construite par release/build-firefox.sh passe l'analyse de Mozilla (web-ext lint).
// Aucune erreur, et aucune API absente de Firefox hors de celles que lib/firefox.js remplace déjà (appels
// protégés par IS_FIREFOX). Une nouvelle API propre à Chrome doit passer par lib/firefox.js (cf. CLAUDE.md).
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const stage = join(mkdtempSync(join(tmpdir(), 'mia-firefox-')), 'Mia-firefox');
execFileSync('sh', [join(root, 'release/build-firefox.sh')], { cwd: root, env: { ...process.env, MIA_FIREFOX_STAGE: stage }, stdio: 'ignore' });
let out;
try {
  out = execFileSync(join(here, '../node_modules/.bin/web-ext'), ['lint', '-s', stage, '-o', 'json', '--no-config-discovery', '--self-hosted'] /* distribution hors catalogue (signature non listée) */, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
} catch (e) { out = e.stdout; } // code de sortie non nul en cas d'erreur : le rapport est quand même sur stdout
const report = JSON.parse(out);
const show = (list) => list.map((e) => `${e.code} ${e.message} (${e.file || ''})`).join('\n');
assert.deepStrictEqual(report.errors, [], `erreurs Firefox :\n${show(report.errors)}`);
// API remplacées par lib/firefox.js ou évitées sous Firefox (IS_FIREFOX).
const HANDLED = /^(sidePanel\.(open|close|setOptions|setPanelBehavior|onClosed)|offscreen\.createDocument) /;
const unsupported = report.warnings.filter((w) => /UNSUPPORTED_API|INCOMPATIBLE_API/.test(w.code) && !HANDLED.test(w.message));
assert.deepStrictEqual(unsupported, [], `API absentes de Firefox, à faire passer par lib/firefox.js :\n${show(unsupported)}`);
console.log(`version Firefox : ${report.summary.warnings} avertissement(s), aucune erreur ni API non prise en charge`);
