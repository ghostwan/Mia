// Mia à distance : accès au port demandé sans éditeur (native/remote/port.mjs), avec un faux « gh ».
import assert from 'node:assert';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openPort } from '../../native/remote/port.mjs';
import { codespaceEnv } from '../../native/platform.mjs';

const dir = mkdtempSync(path.join(os.tmpdir(), 'mia-port-'));
const until = async (ok, what) => { for (let i = 0; i < 100; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 30)); } assert.fail(what); };
const b64 = (t) => Buffer.from(t).toString('base64');
const inside = { CODESPACES: 'true', PATH: '/bin' };
assert.deepEqual(codespaceEnv(inside, dir), inside, 'aucun fichier');
writeFileSync(path.join(dir, '.env'), 'AUTRE=1\nGITHUB_TOKEN=ghu_clair\n');
assert.deepEqual(codespaceEnv(inside, dir), { ...inside, GITHUB_TOKEN: 'ghu_clair' }, 'le reste de .env est laissé');
writeFileSync(path.join(dir, '.env-secrets'), `SECRET=${b64('a=b c')}\nPATH=${b64('/piege')}\nGITHUB_TOKEN=${b64('ghu_ancien')}\n`);
assert.deepEqual(codespaceEnv(inside, dir), { ...inside, SECRET: 'a=b c', GITHUB_TOKEN: 'ghu_ancien' }, 'base64, variables présentes gardées');
assert.deepEqual(codespaceEnv({ PATH: '/bin' }, dir), { PATH: '/bin' }, 'hors Codespace : rien');
const already = { ...inside, GITHUB_TOKEN: 'ghu_env' };
assert.equal(codespaceEnv(already, dir), already, 'terminal ou éditeur : rien à ajouter');

// Jeton périmé à l'allumage, renouvelé ensuite par GitHub : le deuxième essai passe et reste ouvert.
const gh = path.join(dir, 'gh'); const calls = path.join(dir, 'appels');
writeFileSync(gh, `#!/bin/sh\necho "$GH_TOKEN $*" >> ${calls}\nif [ "$GH_TOKEN" = ghu_ancien ]; then echo 'HTTP 401: Bad credentials' >&2; exit 1; fi\necho $$ > ${dir}/pid\nexec sleep 30\n`, { mode: 0o755 });
const lines = [];
const stop = openPort({ port: 8377, name: 'essai', dir, gh, pause: 100, env: { PATH: process.env.PATH }, log: (l) => { lines.push(l); if (/401/.test(l)) writeFileSync(path.join(dir, '.env-secrets'), `GITHUB_TOKEN=${b64('ghu_neuf')}\n`); } });
await until(() => existsSync(path.join(dir, 'pid')) && readFileSync(path.join(dir, 'pid'), 'utf8').trim(), 'port ouvert');
assert.deepEqual(readFileSync(calls, 'utf8').trim().split('\n'), ['ghu_ancien codespace ports forward 8377:0 -c essai', 'ghu_neuf codespace ports forward 8377:0 -c essai']);
assert.ok(!lines.join().includes('ghu_'), 'aucun jeton dans le journal');
const pid = Number(readFileSync(path.join(dir, 'pid'), 'utf8'));
stop();
await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 'gh arrêté avec le serveur');
assert.equal(readFileSync(calls, 'utf8').trim().split('\n').length, 2, 'pas relancé après l’arrêt');

// « gh » absent : quelques essais, puis abandon annoncé.
const quiet = []; openPort({ port: 1, name: 'x', dir, gh: path.join(dir, 'absent'), pause: 5, tries: 3, env: {}, log: (l) => quiet.push(l) });
await until(() => quiet.some((l) => /abandon/.test(l)), 'abandon annoncé');
console.log('accès au port sans éditeur : ok');
