// Tour de la CLI retenu par une commande en arrière-plan : détection, tour rendu, reprise, abandon.
import lib from '../lib.js';
const { verify } = lib;
import { mock } from 'node:test';
const store = {};
globalThis.chrome = { runtime: { getManifest: () => ({ version: '0' }) }, storage: { local: {
  get: async (k) => (typeof k === 'string' ? { [k]: store[k] } : { ...store }), set: async (o) => { Object.assign(store, structuredClone(o)); } } } };
const { AcpClient, trackShells } = await import('../../lib/acp.js');
const upd = (text, extra = {}) => ({ sessionUpdate: 'tool_call_update', status: 'completed', content: [{ type: 'content', content: { type: 'text', text } }], ...extra });
const RUN = '<command with shellId: 3 is still running after 30 seconds.>'; const END = '\n<shellId: 3 completed with exit code 0>';

const shells = new Set();
trackShells(shells, upd(RUN)); const seen = shells.has('3');
trackShells(shells, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '<shellId: 3 completed' } }); const kept = shells.has('3');
trackShells(shells, upd(END));
verify('commande suivie', seen, '| texte de la réponse ignoré', kept, '| fin vue', shells.size === 0);

mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: Date.now() });
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const tick = async (ms) => { for (let t = 0; t < ms; t += 500) { mock.timers.tick(500); await flush(); } };
function open(opts) {
  const c = new AcpClient(); const sent = []; c.port = { postMessage: (m) => sent.push(m.acp) };
  const say = (update) => c.onRpc({ method: 'session/update', params: { sessionId: 's', update } });
  const text = (t) => say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: t } });
  const end = (stopReason = 'end_turn') => c.onRpc({ id: sent.filter((m) => m.method === 'session/prompt').at(-1).id, result: { stopReason } });
  const state = {}; c.prompt('s', [{ type: 'text', text: 'q' }], { meter: null, ...opts }).then((r) => { state.r = r; });
  return { c, sent, say, text, end, state };
}
{ const { say, text, state, end } = open({ background: true }); say(upd('ok')); text('Fini.'); await tick(20000);
  const waits = !state.r; end(); await flush();
  verify('sans commande en arrière-plan : le silence n’écourte rien', waits, '| fin normale', state.r?.stopReason === 'end_turn'); }
{ const { say, text, state } = open({ background: true }); say(upd(RUN)); await tick(20000); const a = !state.r;
  text('Je continue.'); say({ sessionUpdate: 'tool_call', toolCallId: 'x', title: 'autre' }); await tick(20000);
  verify('réponse absente ou outil en cours : tour gardé', a && !state.r); }
{ const { say, text, state } = open({}); say(upd(RUN)); text('Fini.'); await tick(20000); verify('sans l’option (tâches de fond) : inchangé', !state.r); }
{ const { c, say, text, end, state } = open({ background: true }); say(upd(RUN)); text('Réponse.'); await tick(3000); const early = !state.r; await tick(4000);
  const held = state.r?.held; let woke = 0; if (held) held.onWake = () => woke++;
  verify('tour rendu après le silence', early && !!held && state.r.text === 'Réponse.');
  say({ sessionUpdate: 'usage_update', used: 1 }); const quiet = woke === 0; say(upd(END)); text('Suite.');
  const next = c.resume(held, { background: true }); await flush(); end();
  const r = await next; verify('suite : signalée une fois', quiet && woke === 1, '| texte à part', r.text === 'Suite.' && r.stopReason === 'end_turn', '| session libérée', !c.sessions.size); }
{ const { c, sent, say, text, end, state } = open({ background: true }); say(upd(RUN)); text('Réponse.'); await tick(7000);
  const p = c.release(state.r.held); const cancel = sent.at(-1).method === 'session/cancel'; end('cancelled'); await p;
  c.prompt('s', [{ type: 'text', text: 'q2' }], { background: true, meter: null }).then((r) => { state.r2 = r; }); await flush(); text('Autre.'); await tick(7000);
  verify('abandon : annulé', cancel, '| commande toujours suivie au tour suivant', state.r2?.stopReason === 'background'); }
