// Hôte natif : Signal par signal-cli (faux signal-cli de tests/fixtures). État, association (QR code puis compte),
// relève dans le journal local sans accusé de lecture, conversations, lecture, envoi par l'entrée standard.
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toMessage, conversations } from '../../native/signal.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const HOST = join(here, '../../native/mia-host.mjs');
const root = mkdtempSync(join(tmpdir(), 'mia-signal-'));
const home = join(root, 'home'); mkdirSync(home);
const state = join(root, 'etat'); mkdirSync(state);
const env = { ...process.env, HOME: home, USERPROFILE: home, FAKE_SIGNAL_DIR: state, MIA_SIGNAL_CLI: join(here, '../fixtures/fake-signal-cli.mjs') };

/** Un échange avec l'hôte : tous les messages reçus jusqu'à signalResult. */
function call(req, e = env) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [HOST], { stdio: ['pipe', 'pipe', 'inherit'], env: e });
    let buf = Buffer.alloc(0); const got = [];
    p.stdout.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
        const n = buf.readUInt32LE(0); const m = JSON.parse(buf.subarray(4, 4 + n).toString()); buf = buf.subarray(4 + n);
        got.push(m);
        if (m.signalResult) { p.stdin.end(); resolve({ ...m.signalResult, frames: got }); }
      }
    });
    p.on('error', reject);
    const body = Buffer.from(JSON.stringify({ signal: req }));
    const head = Buffer.alloc(4); head.writeUInt32LE(body.length);
    p.stdin.write(Buffer.concat([head, body]));
  });
}
const calls = () => readFileSync(join(state, 'calls.log'), 'utf8');

// signal-cli absent : état « non installé », outils en erreur parlante.
let r = await call({ op: 'status' }, { ...env, MIA_SIGNAL_CLI: '', PATH: '/nulle-part' });
assert.ok(r.ok && r.installed === false, 'signal-cli absent');
r = await call({ op: 'conversations' }, { ...env, MIA_SIGNAL_CLI: '', PATH: '/nulle-part' });
assert.ok(!r.ok && /signal-cli n'est pas installé/.test(r.error), r.error);

// Installé, pas encore associé.
r = await call({ op: 'status' });
assert.ok(r.ok && r.installed && r.version === '0.13.99' && r.account === '', JSON.stringify(r));
r = await call({ op: 'conversations' });
assert.ok(!r.ok && /pas associé/.test(r.error), r.error);

// Association : le QR code arrive d'abord, le compte ensuite.
r = await call({ op: 'link' });
assert.ok(r.ok && r.account === '+33600000001', JSON.stringify(r));
const qr = r.frames.find((m) => m.signalLink)?.signalLink.qr;
assert.ok(Array.isArray(qr) && qr.length >= 33 && qr.every((row) => row.length === qr.length && /^[01]+$/.test(row)), 'QR code carré');
assert.ok(qr[0].startsWith('1111111') && qr[1].startsWith('1000001'), 'motif de repérage du QR code');
assert.ok(r.frames.indexOf(r.frames.find((m) => m.signalLink)) < r.frames.length - 1, 'QR code avant le résultat');
assert.match(calls(), /^link -n Mia$/m);
r = await call({ op: 'status' });
assert.strictEqual(r.account, '+33600000001');

// Relève : textes gardés, accusés et saisie ignorés, messages envoyés depuis le téléphone compris.
const lea = { source: '+33611111111', sourceNumber: '+33611111111', sourceUuid: '11111111-1111-4111-8111-111111111111', sourceName: 'Léa' };
const now = Date.now();
const queue = [
  { envelope: { ...lea, timestamp: now - 5000, dataMessage: { timestamp: now - 5000, message: 'Tu peux passer prendre le pain ?' } }, account: '+33600000001' },
  { envelope: { ...lea, timestamp: now - 4000, receiptMessage: { isDelivery: true } } },
  { envelope: { ...lea, timestamp: now - 3500, typingMessage: { action: 'STARTED' } } },
  { envelope: { source: '+33600000001', timestamp: now - 3000, syncMessage: { sentMessage: { destinationNumber: '+33611111111', destinationUuid: '11111111-1111-4111-8111-111111111111', timestamp: now - 3000, message: 'Oui, en rentrant' } } } },
  { envelope: { source: null, sourceUuid: '22222222-2222-4222-8222-222222222222', sourceName: 'Tom', timestamp: now - 2000, dataMessage: { timestamp: now - 2000, message: 'Qui apporte le dessert dimanche ?', groupInfo: { groupId: 'R3JvdXBlRmFtaWxsZQ==', groupName: 'Famille', type: 'DELIVER' } } } },
  { envelope: { ...lea, timestamp: now - 40 * 86400000, dataMessage: { timestamp: now - 40 * 86400000, message: 'Vieux message' } } },
];
writeFileSync(join(state, 'queue.jsonl'), `${queue.map((q) => JSON.stringify(q)).join('\n')}\n`);
assert.strictEqual(toMessage(queue[1]), null, 'accusé ignoré');
assert.deepStrictEqual(toMessage(queue[3]), { t: now - 3000, conv: 'u:11111111-1111-4111-8111-111111111111', me: true, text: 'Oui, en rentrant' });

r = await call({ op: 'conversations', query: 'lea' });
assert.ok(r.ok, r.error);
assert.strictEqual(r.added, 4, 'quatre textes relevés');
assert.deepStrictEqual(r.conversations.map((c) => [c.id, c.name, c.group, c.count]), [
  ['g:R3JvdXBlRmFtaWxsZQ==', 'Famille', true, 1],
  ['u:11111111-1111-4111-8111-111111111111', 'Léa Martin', false, 3],
], 'la plus récente d’abord, nom du carnet de contacts');
assert.ok(r.conversations[1].last.me && r.conversations[1].last.text === 'Oui, en rentrant', 'dernier message');
assert.deepStrictEqual(r.found, [{ id: 'u:11111111-1111-4111-8111-111111111111', name: 'Léa Martin' }], 'recherche sans accent');
assert.ok(!/send-read-receipts/.test(calls()), 'aucun accusé de lecture');
assert.match(calls(), /^-a \+33600000001 -o json receive -t 3 --ignore-attachments /m);
const log = join(home, '.mia/signal/messages.jsonl');
if (process.platform !== 'win32') assert.strictEqual(statSync(log).mode & 0o777, 0o600, 'journal lisible par son seul propriétaire');

// Relève suivante vide : le journal garde les conversations ; pas de doublon si un message revient.
writeFileSync(join(state, 'queue.jsonl'), `${JSON.stringify(queue[0])}\n`);
r = await call({ op: 'conversations', days: 90 });
assert.strictEqual(r.conversations.find((c) => !c.group).count, 3, 'pas de doublon');

// Lecture d'une conversation, dans l'ordre.
r = await call({ op: 'read', id: 'u:11111111-1111-4111-8111-111111111111', limit: 2 });
assert.deepStrictEqual(r.messages.map((m) => [m.me, m.text]), [[false, 'Tu peux passer prendre le pain ?'], [true, 'Oui, en rentrant']]);
assert.strictEqual(r.name, 'Léa Martin');
r = await call({ op: 'read', id: '../etc' });
assert.ok(!r.ok && /Conversation inconnue/.test(r.error));

// Destinataire montré avant l'envoi.
r = await call({ op: 'resolve', id: 'u:22222222-2222-4222-8222-222222222222' });
assert.ok(r.ok && r.name === 'Tom Durand' && r.known, 'nom de profil');
r = await call({ op: 'resolve', id: 'u:+33699999999' });
assert.ok(r.ok && !r.known && r.name === '', 'numéro hors contacts signalé');

// Envoi : texte par l'entrée standard (un texte qui commence par « - » n'est pas une option), journal mis à jour.
r = await call({ op: 'send', id: 'u:11111111-1111-4111-8111-111111111111', text: '-- je pars maintenant' });
assert.ok(r.ok && r.name === 'Léa Martin', r.error);
r = await call({ op: 'send', id: 'g:R3JvdXBlRmFtaWxsZQ==', text: 'Moi !' });
assert.ok(r.ok, r.error);
const sent = readFileSync(join(state, 'sent.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
assert.deepStrictEqual(sent.map((s) => [s.args.slice(2).join(' '), s.text]), [
  ['send --message-from-stdin 11111111-1111-4111-8111-111111111111', '-- je pars maintenant'],
  ['send --message-from-stdin -g R3JvdXBlRmFtaWxsZQ==', 'Moi !'],
]);
r = await call({ op: 'read', id: 'g:R3JvdXBlRmFtaWxsZQ==', fresh: false });
assert.deepStrictEqual(r.messages.map((m) => [m.me, m.text]), [[false, 'Qui apporte le dessert dimanche ?'], [true, 'Moi !']], 'message envoyé gardé');
r = await call({ op: 'send', id: 'u:11111111-1111-4111-8111-111111111111', text: 'ECHEC' });
assert.ok(!r.ok && /Unregistered user/.test(r.error), r.error);
r = await call({ op: 'send', id: 'g:SW5jb25udUdyb3VwZQ==', text: 'x' });
assert.ok(!r.ok && /Groupe inconnu/.test(r.error), r.error);
r = await call({ op: 'send', id: 'u:11111111-1111-4111-8111-111111111111', text: '  ' });
assert.ok(!r.ok && /vide/.test(r.error));

// Le téléphone reste l'appareil principal : Mia n'est qu'un appareil lié. Aucune commande qui enregistre le numéro
// ailleurs, retire un appareil ou supprime le compte n'est jamais lancée.
const used = new Set(calls().trim().split('\n').map((l) => l.split(' ').find((w) => /^[a-z][A-Za-z]+$/.test(w) && w !== 'json') || l));
assert.deepStrictEqual([...used].sort(), ['--version', 'link', 'listAccounts', 'listContacts', 'listGroups', 'receive', 'send'], 'seules commandes lancées');
const source = readFileSync(join(here, '../../native/signal.mjs'), 'utf8');
assert.ok(!/['"](register|verify|unregister|removeDevice|deleteLocalAccountData|addDevice|updateAccount|removePin|setPin)['"]/.test(source), 'aucune commande de compte');

// Fonction pure : regroupement.
assert.deepStrictEqual(conversations([{ t: 1, conv: 'u:+331', from: 'A', text: 'x' }, { t: 2, conv: 'u:+331', me: true, text: 'y' }]).map((c) => [c.name, c.count, c.last.text]), [['A', 2, 'y']]);
console.log('signal-host : OK');
