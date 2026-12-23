// Bêta Firefox : la version construite par release/build-firefox.sh passe l'analyse de Mozilla (web-ext lint).
// Chrome d'abord (cf. CLAUDE.md) : ce contrôle n'échoue jamais pour Firefox, il signale (« Firefox à revoir »)
// les erreurs et les API absentes de Firefox hors de celles que lib/firefox.js remplace déjà (IS_FIREFOX).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const webExt = join(here, '../node_modules/.bin/web-ext');
if (!existsSync(webExt)) { console.log('IGNORÉ : web-ext absent (cd tests && npm install)'); process.exit(0); }
const stage = join(mkdtempSync(join(tmpdir(), 'mia-firefox-')), 'Mia-firefox');
execFileSync('sh', [join(root, 'release/build-firefox.sh')], { cwd: root, env: { ...process.env, MIA_FIREFOX_STAGE: stage }, stdio: 'ignore' });
let out;
try {
  out = execFileSync(webExt, ['lint', '-s', stage, '-o', 'json', '--no-config-discovery', '--self-hosted'] /* distribution hors catalogue (signature non listée) */, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
} catch (e) { out = e.stdout; } // code de sortie non nul en cas d'erreur : le rapport est quand même sur stdout
const report = JSON.parse(out);
const show = (list) => list.map((e) => `${e.code} ${e.message} (${e.file || ''})`).join('\n');
// API remplacées par lib/firefox.js ou évitées sous Firefox (IS_FIREFOX).
const HANDLED = /^(sidePanel\.(open|close|setOptions|setPanelBehavior|onClosed)|offscreen\.createDocument) /;
const unsupported = report.warnings.filter((w) => /UNSUPPORTED_API|INCOMPATIBLE_API/.test(w.code) && !HANDLED.test(w.message));
if (report.errors.length) console.log(`Firefox à revoir, erreurs (signature refusée par Mozilla) :\n${show(report.errors)}`);
if (unsupported.length) console.log(`Firefox à revoir, API absentes (à faire passer par lib/firefox.js si la fonction doit y marcher) :\n${show(unsupported)}`);
console.log(`version Firefox sans erreur ni API non prise en charge : ${!report.errors.length && !unsupported.length}`);
