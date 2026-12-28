// Mia à distance : profil où Mia est restée « en rechargement » (Chromium arrêté pendant chrome.runtime.reload()).
import assert from 'node:assert';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { finishReload } from '../../native/remote/profile.mjs';

const dir = mkdtempSync(path.join(os.tmpdir(), 'mia-profil-'));
const file = path.join(dir, 'Default', 'Preferences');
assert.equal(finishReload(dir, 'mia'), false, 'profil neuf : rien à faire');
mkdirSync(path.dirname(file));
const run = (ext) => { writeFileSync(file, JSON.stringify({ autre: 1, extensions: { settings: { mia: ext, voisine: { disable_reasons: [4] } } } })); const done = finishReload(dir, 'mia'); const p = JSON.parse(readFileSync(file, 'utf8')); assert.equal(p.autre, 1); assert.deepEqual(p.extensions.settings.voisine, { disable_reasons: [4] }); return [done, p.extensions.settings.mia]; };
assert.deepEqual(run({ path: '/mia', disable_reasons: [4] }), [true, { path: '/mia' }]);
assert.deepEqual(run({ disable_reasons: [1, 4] }), [true, { disable_reasons: [1] }], 'désactivée par l\'utilisateur : elle le reste');
assert.deepEqual(run({ state: 0, disable_reasons: 4 }), [true, { state: 1 }], 'ancien format');
assert.deepEqual(run({ state: 0, disable_reasons: 5 }), [true, { state: 0, disable_reasons: 1 }]);
assert.deepEqual(run({ path: '/mia' }), [false, { path: '/mia' }]);
assert.deepEqual(run({ disable_reasons: [1] }), [false, { disable_reasons: [1] }]);
writeFileSync(file, '{oups'); assert.equal(finishReload(dir, 'mia'), false, 'illisible : laissé tel quel');
console.log('profil du Chromium distant : ok');
