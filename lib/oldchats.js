// Anciennes conversations : quand un dépôt de synchronisation est relié, celles au-delà des 300 plus récentes n'y restent que là
// (old-conversations/<id>.json), et l'ordinateur n'en garde que la fiche (titre, date, page…), relue du dépôt à l'ouverture.
// Sans dépôt, tout reste sur l'ordinateur. Rien n'est jamais perdu :
//   - une conversation ne quitte l'ordinateur qu'après le commit qui la dépose, et si cette copie est complète (images et contenu
//     des pages compris : sans l'option « conversations complètes », celles qui en ont restent donc sur l'ordinateur) ;
//   - dossier à part : une version de Mia d'avant (limite de 300) retirerait du dépôt les fichiers en trop de conversations/.
// Fiches : old-conversations.json du dépôt, copiées dans la clé locale « oldConvs » { key: 'dépôt#branche', items }.
// Clé locale « convKept » { [id]: date } : anciennes relues ou ouvertes ici, laissées sur l'ordinateur KEEP_DAYS jours.
import { stampOf, exclusive } from './lock.js';
import { beyondLimit, CONVERSATIONS_MAX } from './pins.js';
import { readConversations, readConversation, writeConversation, countConversations } from './convstore.js';
import { setRecall } from './storage.js';
import { fetchSyncFile, fileName } from './githubsync.js'; // s'importent l'un l'autre : rien n'est appelé au chargement

export const OLD_DIR = 'old-conversations/';
export const OLD_INDEX = 'old-conversations.json';
export const KEEP_DAYS = 7;
const DAY = 86400000;
const HEAVY = ['api', 'images', 'consulted']; // retirés d'une conversation allégée (slimConversation, lib/sync.js)

/** Ce que la copie contient en plus d'une copie allégée : deux copies de même date peuvent en différer. */
const richness = (c) => (c.messages || []).reduce((n, m) => n + HEAVY.filter((k) => m[k] !== undefined).length, 0);
/** Fiche d'une conversation : de quoi l'afficher dans l'historique et la reconnaître, sans ses messages. */
export function cardOf(c) {
  const keep = ['id', 'title', 'mode', 'pageKeys', 'pageTitle', 'createdAt', 'updatedAt', 'archived', 'private', 'routineId', 'color', 'glyph', 'glyphSvg', 'glyphText'];
  return { ...Object.fromEntries(keep.filter((k) => c[k] !== undefined).map((k) => [k, c[k]])),
    ...(c.contexts?.length ? { contexts: c.contexts.map(({ kind, ref, title, url, start, end }) => ({ kind, ref, title, ...(url ? { url } : {}), ...(start ? { start, end } : {}) })) } : {}),
    count: (c.messages || []).length, rich: richness(c) };
}

/**
 * Copies de conversations/ dont la conversation est déjà rangée parmi les anciennes, à l'identique, et absente d'ici : remises là par
 * un ordinateur à une version d'avant. Ni reprises ici, ni retirées (il les remettrait à chaque synchronisation).
 */
export function splitEchoes(remoteConvs = [], cards = [], localIds = new Set()) {
  const byId = new Map(cards.map((x) => [x.id, x]));
  const echo = (c) => !localIds.has(c.id) && byId.has(c.id) && stampOf(byId.get(c.id)) >= stampOf(c);
  return { fresh: remoteConvs.filter((c) => !echo(c)), echoes: remoteConvs.filter(echo) };
}

/**
 * Ce qui change parmi les anciennes conversations à cette synchronisation (pur).
 * @param local       conversations d'ici après fusion, la plus récente d'abord
 * @param outgoing    conversations prêtes à partir dans conversations/ (allégées ou non, 1 to 1 filtrés)
 * @param remoteIds   identifiants déjà présents dans conversations/
 * @param slim        copie telle que le dépôt la reçoit (dépend des options)
 * @returns {{ cards, outgoing, write: {id, conv}[], remove: string[], drop: {id, stamp}[] }} fiches, conversations/ après rangement,
 *   fichiers à déposer et à retirer, et conversations à retirer de l'ordinateur une fois le commit fait
 */
export function planOld({ local = [], outgoing = [], remoteIds = new Set(), cards = [], tombstones = {}, kept = {}, privates = false, slim = (c) => c, now = Date.now(), max = CONVERSATIONS_MAX }) {
  const here = new Map(local.map((c) => [c.id, c]));
  const byId = new Map();
  const remove = [];
  const sent = new Set(outgoing.map((c) => c.id));
  for (const card of cards) {
    // Supprimée, ou continuée depuis et prête à repartir dans conversations/ : elle quitte les anciennes.
    const continued = here.has(card.id) && stampOf(here.get(card.id)) > stampOf(card) && sent.has(card.id);
    if (tombstones[card.id] >= stampOf(card) || continued) remove.push(card.id);
    else byId.set(card.id, card);
  }
  const out = new Map(outgoing.filter((c) => !byId.has(c.id) || remoteIds.has(c.id)).map((c) => [c.id, c]));
  const write = [];
  const drop = [];
  for (const c of beyondLimit(local, max)) {
    const at = stampOf(c);
    if (!at || now - at < KEEP_DAYS * DAY || now - (kept[c.id] || 0) < KEEP_DAYS * DAY) continue;
    if (c.private && !privates) continue; // 1 to 1 sans l'option : ne quitte pas l'ordinateur
    const card = byId.get(c.id);
    if (!card && !sent.has(c.id)) continue; // jamais envoyée au dépôt (inactive depuis trop longtemps, réglage « chats anciens »)
    const mine = richness(c);
    if (!card || card.rich < mine) {
      const copy = slim(c);
      if (richness(copy) < mine) continue; // la copie du dépôt serait incomplète : elle reste ici
      write.push({ id: c.id, conv: copy });
      byId.set(c.id, cardOf(copy));
    }
    out.delete(c.id);
    drop.push({ id: c.id, stamp: at });
  }
  return { cards: [...byId.values()].sort((a, b) => stampOf(b) - stampOf(a) || (a.id < b.id ? -1 : 1)), outgoing: [...out.values()], write, remove, drop };
}

/** Une fois le commit fait : retire d'ici celles qui sont rangées et n'ont pas bougé depuis, et garde les fiches. */
export const settleOld = (key, cards, drop) => exclusive(async () => {
  const { oldConvs, convKept = {} } = await chrome.storage.local.get(['oldConvs', 'convKept']);
  if (cards.length || oldConvs) {
    const next = { key, items: cards };
    if (JSON.stringify(next) !== JSON.stringify(oldConvs)) await chrome.storage.local.set({ oldConvs: next });
  }
  let n = 0;
  for (const { id, stamp } of drop) {
    const c = await readConversation(id);
    if (!c || stampOf(c) !== stamp || Date.now() - (convKept[id] || 0) < KEEP_DAYS * DAY) continue;
    await writeConversation(id, null);
    n++;
  }
  const kept = Object.fromEntries(Object.entries(convKept).filter(([, at]) => Date.now() - at < KEEP_DAYS * DAY));
  if (Object.keys(kept).length !== Object.keys(convKept).length) await chrome.storage.local.set({ convKept: kept });
  return n;
});

/** Fiches des anciennes conversations que cet ordinateur n'a plus : `old: true`, sans message. */
export async function getOldConversations(here = []) {
  const { oldConvs, tombstones = {} } = await chrome.storage.local.get(['oldConvs', 'tombstones']);
  const ids = new Set(here.map((c) => c.id));
  return (oldConvs?.items || []).filter((x) => !ids.has(x.id) && !(tombstones[x.id] >= stampOf(x))).map((x) => ({ pageKeys: [], ...x, messages: [], old: true }));
}

/** Conversations d'ici, puis les fiches des anciennes (`old: true`). */
export async function allConversations() {
  const here = await readConversations();
  return [...here, ...await getOldConversations(here)];
}

/** Conversation ouverte : si elle est assez ancienne pour être rangée bientôt, elle reste ici quelques jours de plus. */
export async function keepHere(conv) {
  if (!conv?.id || Date.now() - stampOf(conv) < KEEP_DAYS * DAY || (await countConversations()) < CONVERSATIONS_MAX) return;
  await exclusive(async () => {
    const { convKept = {} } = await chrome.storage.local.get('convKept');
    await chrome.storage.local.set({ convKept: { ...convKept, [conv.id]: Date.now() } });
  });
}

/** Ancienne conversation lue dans le dépôt, sans la garder ici ; celle d'ici si elle y est. null : inconnue. */
export async function readOldConversation(id) {
  const here = await readConversation(id);
  if (here) return here;
  const { oldConvs, tombstones = {} } = await chrome.storage.local.get(['oldConvs', 'tombstones']);
  const card = oldConvs?.items?.find((x) => x.id === id);
  if (!card || tombstones[id] >= stampOf(card)) return null;
  const conv = await fetchSyncFile(oldConvs.key, OLD_DIR + fileName(id));
  if (conv?.id !== id || !Array.isArray(conv.messages)) throw new Error(`« ${card.title || 'Conversation'} » : fichier illisible dans le dépôt GitHub.`);
  return conv;
}
/** La même, remise sur cet ordinateur : on peut alors la continuer, la renommer, y épingler une réponse. */
export async function recallConversation(id) {
  const conv = await readOldConversation(id);
  if (!conv) return null;
  return exclusive(async () => {
    const here = await readConversation(id);
    if (here) return here;
    const { convKept = {}, tombstones = {} } = await chrome.storage.local.get(['convKept', 'tombstones']);
    if (tombstones[id] >= stampOf(conv)) return null; // supprimée pendant la lecture
    await writeConversation(id, conv, { end: true, extra: { convKept: { ...convKept, [id]: Date.now() } } });
    return conv;
  });
}
// Renommer, marquer, cocher, épingler… une ancienne conversation : relue d'abord (lib/storage.js ne dépend pas du dépôt).
setRecall(recallConversation);
