// Conversation de code reprise sur un autre ordinateur (lib/codeplace.js) : deux copies d'un même dépôt distant jouent les deux ordinateurs.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codeOp } from '../../native/code.mjs';

const store = {};
globalThis.chrome = { storage: { local: { get: async (k) => (k in store ? { [k]: structuredClone(store[k]) } : {}), set: async (o) => { Object.assign(store, structuredClone(o)); } } } };
const { notePlaces, placeReport, pendingPlaces, withPlace, deviceId } = await import('../../lib/codeplace.js');

const root = realpathSync(mkdtempSync(join(tmpdir(), 'mia-place-')));
Object.assign(process.env, { HOME: root, GIT_CONFIG_NOSYSTEM: '1' });
const g = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=Léa', '-c', 'user.email=lea@exemple.fr', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const bare = join(root, 'distant', 'app.git'); mkdirSync(bare, { recursive: true }); g(bare, 'init', '-q', '--bare', '-b', 'main');
const [A, B] = ['a', 'b'].map((x) => join(root, x, 'app'));
mkdirSync(join(root, 'a')); mkdirSync(join(root, 'b'));
g(root, 'clone', '-q', bare, A); g(A, 'checkout', '-q', '-B', 'main'); writeFileSync(join(A, 'f.txt'), '1\n'); g(A, 'add', '-A'); g(A, 'commit', '-qm', 'Un'); g(A, 'push', '-q', '-u', 'origin', 'main');
g(root, 'clone', '-q', bare, B);

const ask = (req) => codeOp(req); const onB = { experimental: { code: true }, code: { dir: join(root, 'b') } };
const conv = { id: 'c', messages: [] };
const note = () => notePlaces(conv, [{ name: 'app', dir: A }], { ask, device: 'A' });
const report = (settings = onB, more = {}) => placeReport(conv, settings, { ask, device: 'B', ...more });

assert.strictEqual(await report(), null, 'conversation d’avant, sans relevé : rien');
await note();
assert.ok(conv.codeAt.length === 1 && conv.codeAt[0].head.length === 40 && !JSON.stringify(conv.codeAt).includes(A), 'relevé sans chemin local');
assert.strictEqual(await report(onB, { device: 'A' }), null, 'même ordinateur : rien');

let r = await report();
assert.deepStrictEqual([r.note, r.rows[0].gaps], ['', []], 'tout concorde : rien à montrer'); assert.match(r.text, /AUTRE ordinateur[\s\S]*rien ne manque/);
r.done(); assert.strictEqual(await report(), null, 'une seule fois par ordinateur'); assert.strictEqual(pendingPlaces(conv, 'C').length, 1, 'un troisième ordinateur a le sien');

// Envoyé depuis A : B est en retard.
writeFileSync(join(A, 'f.txt'), '2\n'); g(A, 'commit', '-qam', 'Deux'); g(A, 'push', '-q'); await note();
r = await report(); assert.deepStrictEqual(r.rows[0].gaps, ['1 commit de retard']); assert.match(r.note, /^Autre ordinateur\. app : 1 commit de retard\.$/);
assert.strictEqual(g(B, 'log', '--format=%s', '-1'), 'Un', 'rien de changé dans les fichiers');

// Branche envoyée, puis travail resté sur A ; modifications en cours sur B.
g(A, 'checkout', '-qb', 'panier'); g(A, 'push', '-q', '-u', 'origin', 'panier'); await note();
assert.deepStrictEqual((await report()).rows[0].gaps, ['branche panier à récupérer ici (ouverte : main)']);
writeFileSync(join(A, 'f.txt'), '3\n'); g(A, 'commit', '-qam', 'Trois'); writeFileSync(join(A, 'secret-projet.txt'), 'x'); writeFileSync(join(B, 'ici.txt'), 'x'); await note();
r = await report();
assert.match(r.rows[0].gaps.join(' ; '), /^1 fichier modifié mais pas committé sur l’autre ordinateur ; dernier commit \([0-9a-f]{7}\) introuvable ici, sans doute pas envoyé ; branche panier à récupérer ici \(ouverte : main\) ; 1 fichier modifié ici$/);
assert.ok(!/secret-projet|ici\.txt/.test(r.text) && !r.text.includes(B), 'ni nom de fichier ni chemin pour le modèle');

// Outil manquant, dépôt distant injoignable.
const missing = (req) => (req.op === 'check' ? { rows: [{ ok: false, name: 'JDK 17' }, { ok: true, name: 'Gradle' }] } : codeOp(req));
assert.match((await report(onB, { ask: async (q) => missing(q) })).note, /manque sur ce poste : JDK 17/);
rmSync(join(root, 'distant'), { recursive: true }); assert.match((await report()).note, /introuvable ici, dépôt distant injoignable/);

// Dépôt absent, autre dépôt du même nom, fonction coupée, hôte ancien : dit, sans erreur.
mkdirSync(join(root, 'vide')); assert.match((await report({ ...onB, code: { dir: join(root, 'vide') } })).note, /introuvable sur cet ordinateur ; 1 fichier modifié.* ; 1 commit pas envoyé/);
g(B, 'remote', 'set-url', 'origin', `file://${root}/autre/projet.git`); assert.match((await report()).note, /introuvable sur cet ordinateur/, 'le nom du dossier ne suffit pas');
assert.match((await report({})).note, /n’est pas activé/);
assert.match((await report(onB, { ask: async (q) => { if (q.op === 'find') return codeOp(q); throw new Error('les outils de Mia sur cet ordinateur sont trop anciens.'); } })).note, /impossible : .*trop anciens/);
assert.strictEqual(await placeReport({ ...conv, temp: true }, onB, { ask, device: 'B' }), null);
const before = structuredClone(conv.codeAt); await notePlaces(conv, [{ name: 'app', dir: '/absent' }], { ask, device: 'B' }); assert.deepStrictEqual(conv.codeAt, before, 'relevé impossible : l’ancien reste');

const m = { text: 'Suite' }; withPlace(m, 'X'); assert.strictEqual(m.api, 'Suite\n\nX');
const p = { api: [{ type: 'text', text: 'a' }] }; withPlace(p, 'X'); assert.strictEqual(p.api.length, 2);
assert.strictEqual(await deviceId(), await deviceId());
const { slimConversation, LOCAL_KEYS } = await import('../../lib/sync.js');
assert.ok(slimConversation(conv).codeAt && !LOCAL_KEYS.includes('codeDevice'), 'le relevé se synchronise, pas l’identifiant');
await assert.rejects(codeOp({ op: 'place', dir: '/absent' }), /n'existe pas/);
console.log('État des lieux : OK');
