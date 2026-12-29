// Mia à distance : démarrage au réveil de la machine (native/remote/autostart.sh), avec un faux serveur à la place du vrai.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (process.platform !== 'linux') { console.log('démarrage à distance : Linux seulement'); process.exit(0); }
const root = mkdtempSync(path.join(os.tmpdir(), 'mia-reveil-'));
const dir = path.join(root, 'donnees'); const code = path.join(root, 'native', 'remote');
mkdirSync(dir); mkdirSync(code, { recursive: true });
copyFileSync(new URL('../../native/remote/autostart.sh', import.meta.url), path.join(code, 'autostart.sh'));
const starts = path.join(root, 'demarrages'); const pidFile = path.join(dir, 'serveur.pid');
// Échoue au premier démarrage, tient au suivant.
writeFileSync(path.join(code, 'server.mjs'), `import fs from 'node:fs';
fs.appendFileSync(${JSON.stringify(starts)}, 'x');
if (fs.readFileSync(${JSON.stringify(starts)}, 'utf8').length === 1) process.exit(1);
process.on('SIGTERM', () => process.exit(0));
fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
setInterval(() => {}, 1000);`);
const run = () => execFileSync('sh', [path.join(code, 'autostart.sh')], { encoding: 'utf8', env: { ...process.env, MIA_REMOTE_DIR: dir, MIA_REMOTE_PAUSE: '0.2' } });
const count = () => (existsSync(starts) ? readFileSync(starts, 'utf8').length : 0);
const until = async (ok, what) => { for (let i = 0; i < 100; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail(what); };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

assert.equal(run(), '', 'jamais lancée à la main : rien');
writeFileSync(path.join(dir, 'cle'), 'x');
// Numéro d'avant la mise en veille, repris par un autre programme (ici, ce test).
writeFileSync(pidFile, String(process.pid));
assert.match(run(), /démarre/);
assert.match(run(), /tourne déjà/, 'deux terminaux ouverts coup sur coup : un seul serveur');
await until(() => count() === 2, 'relancé après une erreur');
const server = () => Number(readFileSync(pidFile, 'utf8'));
await until(() => server() && readFileSync(`/proc/${server()}/cmdline`, 'utf8').includes('server.mjs'), 'numéro du serveur écrit');
assert.match(run(), /tourne déjà/);
const pid = server();
process.kill(pid);
await until(() => !alive(pid), 'arrêté');
await new Promise((r) => setTimeout(r, 600));
assert.equal(count(), 2, 'arrêt demandé : pas relancé');
assert.match(run(), /démarre/, 'relançable ensuite');
await until(() => count() === 3 && server() !== pid && readFileSync(`/proc/${server()}/cmdline`, 'utf8').includes('server.mjs'), 'relancé');
process.kill(server());

// Codespace : une ligne dans le script d'allumage lance Mia sans éditeur, sans gêner ce script ni recopier de jeton.
await until(() => !alive(server()), 'arrêté');
const init = path.join(root, 'docker-init.sh'); const seen = path.join(root, 'allume');
writeFileSync(init, `#!/bin/sh\nset -e\necho ok > ${seen}\nexec "$@"\n`, { mode: 0o755 });
const env = { ...process.env, MIA_REMOTE_DIR: dir, MIA_REMOTE_INIT: init, CODESPACES: 'true', CODESPACE_NAME: "l'essai", GITHUB_TOKEN: 'secret-a-ne-pas-garder' };
const codespace = () => execFileSync('sh', [path.join(code, 'autostart.sh')], { encoding: 'utf8', env });
assert.match(codespace(), /dès l'allumage/);
const hooked = readFileSync(init, 'utf8');
assert.doesNotMatch(codespace(), /dès l'allumage/, 'ligne ajoutée une seule fois');
assert.equal(readFileSync(init, 'utf8'), hooked);
assert.equal(hooked.split('mia-a-distance').length, 2);
assert.ok(hooked.startsWith('#!/bin/sh\n') && hooked.endsWith('exec "$@"\n'));
assert.doesNotMatch(readFileSync(path.join(dir, 'allumage.sh'), 'utf8'), /secret/);
await until(() => count() === 4 && readFileSync(`/proc/${server()}/cmdline`, 'utf8').includes('server.mjs'), 'lancé');
const before = server(); process.kill(before); await until(() => !alive(before), 'arrêté');
await new Promise((r) => setTimeout(r, 300));
// Allumage : environnement presque vide.
execFileSync('sh', [init, 'true'], { env: { PATH: '/usr/bin:/bin' } });
assert.ok(existsSync(seen), "le script d'allumage va au bout");
await until(() => count() === 5 && server() !== before && readFileSync(`/proc/${server()}/cmdline`, 'utf8').includes('server.mjs'), "lancé à l'allumage");
const environ = readFileSync(`/proc/${server()}/environ`, 'utf8');
assert.ok(environ.includes("CODESPACE_NAME=l'essai"), 'nom du Codespace transmis');
process.kill(server());
console.log('démarrage à distance : ok');
