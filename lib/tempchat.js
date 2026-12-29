// Conversation temporaire (`conv.temp`) : jamais enregistrée (saveConversation de lib/storage.js l'ignore), donc ni historique ni
// synchronisation ; ni mémoire, ni titre dans la consommation. Reste la session que la CLI (Copilot, Claude Code) garde d'elle-même
// sur le disque : Mia en note l'identifiant, sans rien d'autre (clé locale « tempSessions », jamais synchronisée), et la fait
// effacer par l'hôte natif une fois la conversation fermée. Fenêtre fermée d'un coup : fait au prochain démarrage de Mia.
import { exclusive } from './lock.js';
import { hostRequest } from './host.js';

const KEY = 'tempSessions'; // [{ engine, id, tries }]
const TRIES = 10;
const lockName = (id) => `mia-temp:${id}`;
const patch = (fn) => exclusive(async () => {
  const { [KEY]: list = [] } = await chrome.storage.local.get(KEY);
  const next = fn(list);
  if (next.length) await chrome.storage.local.set({ [KEY]: next }); else if (list.length) await chrome.storage.local.remove(KEY);
});

/** Session ouverte pour une conversation temporaire : à effacer plus tard. Rend de quoi dire qu'elle est finie (`keep` : la garder). */
export async function noteTempSession(engine, id) {
  let release = () => {};
  await new Promise((held) => { navigator.locks.request(lockName(id), () => { held(); return new Promise((r) => { release = r; }); }).catch(held); });
  await patch((list) => [...list.filter((s) => s.id !== id), { engine, id, tries: 0 }]);
  return async ({ keep = false } = {}) => { if (keep) await patch((list) => list.filter((s) => s.id !== id)); release(); };
}

/**
 * Efface les sessions des conversations temporaires fermées. Une session effacée reste notée jusqu'à la fois suivante : la CLI encore
 * ouverte a pu la réécrire. Rien à faire sans session notée (aucun appel à l'hôte).
 */
export async function sweepTempSessions(ask = (req) => hostRequest('sessionForget', req, 15000)) {
  const { [KEY]: list = [] } = await chrome.storage.local.get(KEY);
  if (!list.length) return;
  await navigator.locks.request('mia-temp-sweep', { ifAvailable: true }, async (mine) => {
    if (!mine) return;
    const open = new Set((await navigator.locks.query()).held.map((l) => l.name));
    for (const { engine, id } of list) {
      if (open.has(lockName(id))) continue;
      const removed = await ask({ engine, id }).then((r) => r.removed, () => null); // null : hôte absent, ou trop ancien
      await patch((all) => all.flatMap((s) => (s.id !== id ? [s] : removed === 0 || s.tries + 1 >= TRIES ? [] : [{ ...s, tries: s.tries + 1 }])));
    }
  });
}
