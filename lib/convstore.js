// Rangement des conversations dans chrome.storage.local : une clé par conversation (« conv:<id> ») et leur ordre dans l'historique
// (« convIndex », liste d'identifiants). Un message ne réécrit donc que sa conversation, pas toutes les autres.
// Ancien format (jusqu'à la 2.4) : une seule clé « conversations » avec toute la liste. Lu tel quel tant qu'il est là, converti à la
// première écriture ou au démarrage (migrateConversations) ; l'ancienne clé n'est retirée qu'une fois les nouvelles relues.
// Les écritures se font sous le verrou du stockage (lib/lock.js) : ces fonctions ne le prennent pas elles-mêmes.
import { stampOf } from './lock.js';

export const CONV_INDEX = 'convIndex';
const PREFIX = 'conv:';
const LEGACY = 'conversations';
export const convKey = (id) => PREFIX + id;
export const isConvKey = (key) => key.startsWith(PREFIX);
const store = () => chrome.storage.local;

/** Ancienne liste et nouvelles conversations réunies ; la plus récente de chacune, et l'ancien format à date égale. */
function withLegacy(list, legacy) {
  if (!Array.isArray(legacy)) return list;
  const here = new Map(list.map((c) => [c.id, c]));
  const old = [...new Map(legacy.filter((c) => c?.id).reverse().map((c) => [c.id, c])).values()].reverse(); // un doublon n'est gardé qu'une fois, le premier
  const ids = new Set(old.map((c) => c.id));
  return [...list.filter((c) => !ids.has(c.id)), ...old.map((c) => (here.has(c.id) && stampOf(here.get(c.id)) > stampOf(c) ? here.get(c.id) : c))];
}
async function load() {
  const { [CONV_INDEX]: index, [LEGACY]: legacy } = await store().get([CONV_INDEX, LEGACY]);
  const ids = Array.isArray(index) ? index : [];
  const found = ids.length ? await store().get(ids.map(convKey)) : {};
  return { ids, legacy, list: withLegacy(ids.map((id) => found[convKey(id)]).filter(Boolean), legacy) };
}

/** Toutes les conversations de cet ordinateur, dans l'ordre de l'historique. */
export const readConversations = async () => (await load()).list;
/** Une conversation, sans lire les autres ; null si elle n'est pas sur cet ordinateur. */
export async function readConversation(id) {
  const { [convKey(id)]: conv, [LEGACY]: legacy } = await store().get([convKey(id), LEGACY]);
  return withLegacy(conv ? [conv] : [], Array.isArray(legacy) ? legacy.filter((c) => c?.id === id) : null)[0] || null;
}
/** Nombre de conversations sur cet ordinateur. */
export async function countConversations() {
  const { [CONV_INDEX]: index, [LEGACY]: legacy } = await store().get([CONV_INDEX, LEGACY]);
  return new Set([...(index || []), ...(Array.isArray(legacy) ? legacy.map((c) => c.id) : [])]).size;
}

/** Ancien format converti, s'il y en a. Interrompue, elle reprend au prochain appel : l'ancienne liste est encore là. */
export async function migrateConversations() {
  const { legacy, list } = await load();
  if (legacy === undefined) return false;
  if (Array.isArray(legacy) && legacy.length) {
    await store().set({ ...Object.fromEntries(list.map((c) => [convKey(c.id), c])), [CONV_INDEX]: list.map((c) => c.id) });
    const back = await store().get([CONV_INDEX, ...list.map((c) => convKey(c.id))]);
    const lost = list.filter((c) => back[convKey(c.id)]?.messages?.length !== c.messages?.length);
    if (lost.length || back[CONV_INDEX]?.length !== list.length) throw new Error(`Conversations : ${lost.length || 'ordre'} non relue(s) après conversion, ancienne liste gardée.`);
  }
  await store().remove(LEGACY);
  return true;
}

/**
 * Écrit une conversation (null : la retire), et `extra` dans la même écriture. `front` : placée en tête de l'historique ; sinon
 * elle garde sa place (une nouvelle va en tête, ou à la fin avec `end`).
 */
export async function writeConversation(id, conv, { front = false, end = false, extra = {} } = {}) {
  await migrateConversations();
  const { [CONV_INDEX]: ids = [] } = await store().get(CONV_INDEX);
  const others = ids.filter((x) => x !== id);
  const next = !conv ? others : ids.includes(id) && !front ? ids : end ? [...others, id] : [id, ...others];
  const moved = next.length !== ids.length || next.some((x, i) => x !== ids[i]);
  await store().set({ ...(conv ? { [convKey(id)]: conv } : {}), ...(moved ? { [CONV_INDEX]: next } : {}), ...extra });
  if (!conv) await store().remove(convKey(id));
}

/** Liste entière remplacée (synchronisation) : ce qu'il faut écrire et retirer, seulement ce qui change. */
export async function planConversations(list) {
  await migrateConversations();
  const { ids, list: before } = await load();
  const old = new Map(before.map((c) => [c.id, JSON.stringify(c)]));
  const set = {};
  for (const c of list) if (old.get(c.id) !== JSON.stringify(c)) set[convKey(c.id)] = c;
  const next = list.map((c) => c.id);
  if (next.length !== ids.length || next.some((id, i) => id !== ids[i])) set[CONV_INDEX] = next;
  const kept = new Set(next);
  return { set, remove: ids.filter((id) => !kept.has(id)).map(convKey) };
}

/** Changement de stockage (storage.onChanged) → conversations touchées { oldValue, newValue }, ou null. */
export function convChanges(changes) {
  const keys = Object.keys(changes).filter(isConvKey);
  if (!keys.length && !changes[LEGACY]?.newValue) return null;
  const pick = (side) => [...keys.map((k) => changes[k][side]).filter(Boolean), ...(side === 'newValue' || keys.length === 0 ? changes[LEGACY]?.[side] || [] : [])];
  return { oldValue: pick('oldValue'), newValue: pick('newValue') };
}
/** Conversation écrite, ou supprimée par l'utilisateur (trace) : à synchroniser. Une ancienne retirée d'ici après son rangement : non. */
export const convEdited = (changes) => !!changes[LEGACY]?.newValue || (!!changes[CONV_INDEX] && !!changes.tombstones) || Object.keys(changes).some((k) => isConvKey(k) && changes[k].newValue);
