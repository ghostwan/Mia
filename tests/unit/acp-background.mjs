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

const heard = (t) => { const x = new Set(); trackShells(x, upd(t)); return x.size === 1 && x.has('0'); };
verify('autres annonces : lancée en arrière-plan', heard('<command started in background with shellId: 0>'), '| avec sa suite', heard('<command started in background with shellId: 0. You will be automatically notified when it completes.>'),
  '| déplacée', heard('<command with shellId: 0 moved to background for a new user message. It is still running.>') && heard('<command with shellId: 0 is running in the background after the user moved it off the main turn.>'),
  '| détachée : ne retient rien', !heard('<command started in detached background with shellId: 0>'));
shells.add('0'); trackShells(shells, upd('<command with id: 0 stopped>')); verify('commande arrêtée : oubliée', shells.size === 0);

mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: Date.now() });
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const tick = async (ms) => { for (let t = 0; t < ms; t += 500) { mock.timers.tick(500); await flush(); } };
function open(opts) {
  const c = new AcpClient(); const sent = []; c.port = { postMessage: (m) => sent.push(m.acp) };
  const say = (update) => c.onRpc({ method: 'session/update', params: { sessionId: 's', update } });
  const text = (t) => say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: t } });
  const end = (stopReason = 'end_turn') => c.onRpc({ id: sent.filter((m) => m.method === 'session/prompt').at(-1).id, result: { stopReason } });
  const event = (type, extra = {}) => c.onRpc({ method: 'github.com/copilot/sessionEvent', params: { sessionId: 's', type, data: {}, ...extra } });
  const state = {}; c.prompt('s', [{ type: 'text', text: 'q' }], { meter: null, ...opts }).then((r) => { state.r = r; });
  return { c, sent, say, text, end, event, state };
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
// CLI qui annonce la fin de sa réponse (« assistant.idle ») : plus de déduction par le silence ni par le texte.
{ const { say, text, event, state } = open({ background: true }); event('assistant.turn_start'); say(upd('annonce inconnue')); text('Fini.'); event('assistant.idle'); await tick(2000);
  verify('réponse annoncée finie : tour rendu, quelle que soit la commande', state.r?.stopReason === 'background'); }
{ const { say, text, event, end, state } = open({ background: true }); event('assistant.turn_start'); say(upd(RUN)); text('Je continue.'); await tick(20000); const a = !state.r;
  event('assistant.idle', { agentId: 'x' }); await tick(3000); const b = !state.r; event('assistant.idle'); event('assistant.turn_start'); await tick(3000); const d = !state.r;
  text('Fin.'); event('assistant.idle'); end(); await flush();
  verify('long silence avant un outil : tour gardé', a, '| sous-agent ignoré', b, '| nouvelle étape', d, '| fin normale', state.r?.stopReason === 'end_turn'); }
{ const { c, say, text, event, end, state } = open({ background: true }); text('Réponse.'); event('assistant.idle'); await tick(2000); const held = state.r.held;
  event('assistant.turn_start'); say(upd(END)); text('Suite.'); event('assistant.idle'); let r2; c.resume(held, { background: true }).then((r) => { r2 = r; }); await flush(); await tick(2000);
  const again = r2?.stopReason === 'background' && r2.text === 'Suite.'; end(); await flush();
  verify('suite rendue à son tour si une autre commande tourne', again); }
