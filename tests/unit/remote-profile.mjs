// Mia à distance : profil où Mia est restée « en rechargement » (Chromium arrêté pendant chrome.runtime.reload()).
import assert from 'node:assert';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, lstatSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { finishReload, clearStaleLock } from '../../native/remote/profile.mjs';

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
// Verrou laissé par un arrêt brutal : retiré, sauf si un Chromium tourne vraiment sur ce profil.
const lock = path.join(dir, 'SingletonLock');
const locked = () => { try { lstatSync(lock); return true; } catch { return false; } };
assert.equal(clearStaleLock(dir), false, 'pas de verrou');
symlinkSync('ancien-nom-4242', lock);
assert.equal(clearStaleLock(dir, () => `chrome\0--user-data-dir=${dir}\0`), false); assert.ok(locked(), 'Chromium en marche : verrou gardé');
assert.equal(clearStaleLock(dir, () => 'bash'), true, 'numéro repris par un autre programme'); assert.ok(!locked());
symlinkSync('ancien-nom-4242', lock);
assert.equal(clearStaleLock(dir, () => { throw new Error('ENOENT'); }), true); assert.ok(!locked());
console.log('profil du Chromium distant : ok');
