// Mia à distance : Codespace gardé allumé tant que Mia sert (native/remote/awake.mjs), avec un faux « gh ».
import assert from 'node:assert';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inUse, keepAwake, SHOWN_MAX, ANSWER_MAX } from '../../native/remote/awake.mjs';

// Quand se sert-on de Mia ?
assert.equal(inUse({ shown: true, answering: false, idle: 0 }), true, 'chat affiché');
assert.equal(inUse({ shown: true, answering: false, idle: SHOWN_MAX }), false, 'affiché mais oublié');
assert.equal(inUse({ shown: false, answering: false, idle: 0 }), false, 'chat masqué');
assert.equal(inUse({ shown: false, answering: true, idle: SHOWN_MAX }), true, 'réponse en cours, téléphone rangé');
assert.equal(inUse({ shown: true, answering: true, idle: ANSWER_MAX }), false, 'réponse bloquée');

const dir = mkdtempSync(path.join(os.tmpdir(), 'mia-allume-'));
const until = async (ok, what) => { for (let i = 0; i < 150; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 30)); } assert.fail(what); };
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };
const gh = path.join(dir, 'gh'); const calls = path.join(dir, 'appels'); const pidFile = path.join(dir, 'pid'); const broken = path.join(dir, 'panne');
writeFileSync(gh, `#!/bin/sh\necho "$GH_TOKEN $*" >> ${calls}\nif [ -f ${broken} ]; then echo 'HTTP 403: refusé' >&2; exit 1; fi\necho $$ > ${pidFile}\necho mia-allumee\nexec cat\n`, { mode: 0o755 });
const count = () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').length : 0);
const pid = () => (existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8')) : 0);
const opts = { name: 'essai', dir, gh, every: 20, retry: 20, env: { PATH: process.env.PATH, GITHUB_TOKEN: 'ghu_secret' } };

let used = false; const lines = [];
let stop = keepAwake({ ...opts, wanted: async () => used, log: (l) => lines.push(l) });
await new Promise((r) => setTimeout(r, 150));
assert.equal(count(), 0, 'rien tant que Mia ne sert pas');
used = true;
await until(() => lines.some((l) => /gardé allumé pendant/.test(l)), 'signal en route');
assert.equal(readFileSync(calls, 'utf8').trim(), 'ghu_secret codespace ssh -c essai -- -o BatchMode=yes echo mia-allumee; exec cat');
await new Promise((r) => setTimeout(r, 150));
assert.equal(count(), 1, 'une seule commande à la fois');
used = false;
await until(() => gone(pid()), 'commande terminée quand Mia ne sert plus');
await new Promise((r) => setTimeout(r, 100));
assert.equal(count(), 1, 'arrêt voulu : pas pris pour une panne');
used = true;
await until(() => count() === 2 && pid() && !gone(pid()), 'reprise au retour');
const last = pid(); stop();
await until(() => gone(last), 'commande terminée avec le serveur');

// État illisible : la machine n'est pas retenue.
rmSync(calls); stop = keepAwake({ ...opts, wanted: () => { throw new Error('page fermée'); }, log: () => {} });
await new Promise((r) => setTimeout(r, 100)); assert.equal(count(), 0, 'dans le doute, rien'); stop();

// Refus de GitHub : réessayé de plus en plus tard, annoncé une fois, sans jeton dans le journal.
writeFileSync(broken, ''); const told = []; const journal = [];
stop = keepAwake({ ...opts, wanted: async () => true, log: (l) => journal.push(l), onFail: (w) => told.push(w) });
await until(() => count() >= 3, 'réessayé');
assert.deepEqual(told, ['HTTP 403: refusé']);
assert.equal(journal.length, 2); assert.ok(!journal.join().includes('ghu_'), 'aucun jeton dans le journal');
rmSync(broken);
await until(() => journal.some((l) => /gardé allumé pendant/.test(l)), 'repart seul une fois la panne passée');
stop();
console.log('Codespace gardé allumé : ok');
