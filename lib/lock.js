// Écritures « lire, modifier, réécrire » de chrome.storage, une à la fois entre toutes les pages de Mia et le service
// worker : sans cela, deux écritures simultanées liraient la même liste et la seconde effacerait la première.
// Un seul verrou pour tout le stockage : une fonction protégée n'en appelle jamais une autre protégée (elle
// s'attendrait elle-même), et n'attend rien d'extérieur (réseau, modèle, utilisateur) pendant qu'elle le tient.
let queue = Promise.resolve();
export const exclusive = (fn) => {
  if (globalThis.navigator?.locks) return navigator.locks.request('mia-store', () => fn());
  const run = queue.then(() => fn()); // tests Node : une file suffit
  queue = run.catch(() => {});
  return run;
};
/** Même fonction, exécutée sous le verrou. */
export const locked = (fn) => (...args) => exclusive(() => fn(...args));

/** Traces de suppression, avec ces éléments ajoutés : datées au moins de leur dernière modification (horloges décalées). */
export async function withTombstones(items) {
  const { tombstones = {} } = await chrome.storage.local.get('tombstones');
  const now = Date.now();
  const next = { ...tombstones };
  for (const { id, stamp = 0 } of items) next[id] = Math.max(now, stamp, next[id] || 0);
  return next;
}
export const stampOf = (item) => item?.updatedAt || item?.createdAt || item?.ts || 0;
/** Empreinte courte d'un texte : reconnaît une même réponse d'un ordinateur à l'autre (`origin` d'une réponse retouchée). */
export const textKey = (text) => {
  const s = String(text || '');
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return `${s.length}:${h.toString(36)}`;
};
