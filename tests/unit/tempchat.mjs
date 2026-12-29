// Conversation temporaire : jamais enregistrée, et sessions de la CLI effacées par l'hôte natif (seulement celles notées).
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { device } from '../fixtures/fake-github.mjs';
import lib from '../lib.js';
const { verify, same, tmp } = lib;
const D = device(); globalThis.chrome = D;
// Verrous du navigateur, en plus petit.
const held = new Set();
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: {
  request: async (name, a, b) => { const fn = b || a; if (a?.ifAvailable && held.has(name)) return fn(null); while (held.has(name)) await new Promise((r) => setTimeout(r, 1)); held.add(name); try { return await fn({ name }); } finally { held.delete(name); } },
  query: async () => ({ held: [...held].map((name) => ({ name })) }) } } });
const st = await import('../../lib/storage.js');
const { noteTempSession, sweepTempSessions } = await import('../../lib/tempchat.js');

await st.saveConversation({ id: 't', temp: true, messages: [{ role: 'user', text: 'secret' }] });
await st.renameConversation('t', 'x'); await st.pinReply('t', { index: 0, text: 'secret', pinned: 1 });
verify('jamais enregistrée', !JSON.stringify(D.store).includes('secret') && !D.store.convIndex);

const asked = []; let files = 1;
const ask = async (r) => { asked.push(r.id); return { removed: files }; };
await sweepTempSessions(ask); same('rien de noté : aucun appel', asked, []);
const end = await noteTempSession('copilot', 'session-un'); const other = await noteTempSession('claude', 'session-deux');
same('note : l’identifiant, rien d’autre', D.store.tempSessions[0], { engine: 'copilot', id: 'session-un', tries: 0 });
await sweepTempSessions(ask); same('conversation encore ouverte : session gardée', asked, []);
await end(); await sweepTempSessions(ask);
same('fermée : effacée, revérifiée la fois suivante', [asked, D.store.tempSessions.length], [['session-un'], 2]);
files = 0; await sweepTempSessions(ask); same('   plus rien : oubliée', D.store.tempSessions.map((s) => s.id), ['session-deux']);
await other({ keep: true }); await sweepTempSessions(ask);
same('« Garder » : session laissée à la CLI', [asked.includes('session-deux'), D.store.tempSessions], [false, undefined]);
const lost = await noteTempSession('copilot', 'session-trois'); await lost();
for (let i = 0; i < 12; i++) await sweepTempSessions(async () => { throw new Error('hôte absent'); });
same('hôte absent : n’insiste pas sans fin', D.store.tempSessions, undefined);

// L'hôte natif n'efface que le nom exact, là où la CLI range ses sessions.
const home = tmp('temphome'); const put = (p) => { mkdirSync(dirname(join(home, p)), { recursive: true }); writeFileSync(join(home, p), 'x'); };
const S = '.copilot/session-state'; const C = '.claude/projects/-tmp-a';
for (const p of [`${S}/aaaa-1111/events.jsonl`, `${S}/aaaa-1111-autre/events.jsonl`, `${S}/bbbb-2222.jsonl`, `${C}/cccc-3333.jsonl`, `${C}/dddd-4444.jsonl`, 'garde/moi']) put(p);
const host = spawn(process.execPath, [fileURLToPath(new URL('../../native/mia-host.mjs', import.meta.url))], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, HOME: home, USERPROFILE: home } });
let buf = Buffer.alloc(0); let got = () => {};
host.stdout.on('data', (d) => { buf = Buffer.concat([buf, d]); while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) { const n = buf.readUInt32LE(0); const m = JSON.parse(buf.subarray(4, 4 + n)); buf = buf.subarray(4 + n); if (m.sessionForgetResult) got(m.sessionForgetResult); } });
const forget = (engine, id) => new Promise((r) => { got = r; const b = Buffer.from(JSON.stringify({ sessionForget: { engine, id } })); const h = Buffer.alloc(4); h.writeUInt32LE(b.length); host.stdin.write(Buffer.concat([h, b])); });
same('hôte : nom exact seulement', [(await forget('copilot', 'aaaa-1111')).removed, (await forget('copilot', 'bbbb-2222')).removed, (await forget('claude', 'cccc-3333')).removed, (await forget('copilot', 'aaaa-1111')).removed], [1, 1, 1, 0]);
verify('   le reste est intact', existsSync(join(home, S, 'aaaa-1111-autre/events.jsonl')) && existsSync(join(home, C, 'dddd-4444.jsonl')) && existsSync(join(home, 'garde/moi')));
same('   chemin glissé dans l’identifiant : refusé', [(await forget('copilot', '../../garde')).ok, (await forget('copilot', '')).ok, (await forget('claude', '..')).ok], [false, false, false]);
host.stdin.end();
