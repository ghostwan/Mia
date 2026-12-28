// Minuteur de focus (expérimental, experimental.focusTimer) : du temps passé sur un ticket ou un sujet, saisi dans Tempo à
// l'arrêt si l'utilisateur le veut. Clé « focus » = [{ id, issue, title, url, startedAt, since (reprise en cours, null en
// pause), ms (temps des reprises finies), review (à clore : le bandeau montre le formulaire), endedAt, logged (minutes
// saisies dans Tempo), updatedAt }], synchronisée élément par élément (mergeState de lib/sync.js, focus.json du dépôt).
// Un seul minuteur ouvert à la fois ; l'affichage est dans sidepanel/focus.js.
import { locked } from './lock.js';

export const FOCUS_MAX = 1000;
export const ISSUE = /^[A-Z][A-Z0-9_]*-\d+$/;
const text = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export async function getFocus() {
  const { focus } = await chrome.storage.local.get('focus');
  return Array.isArray(focus) ? focus : [];
}
/** Le minuteur ouvert (en marche, en pause ou à clore), ou null. Deux ouverts sur deux ordinateurs : le dernier lancé. */
export const openFocus = (list) => list.filter((f) => !f.endedAt).sort((a, b) => b.startedAt - a.startedAt)[0] || null;
export const focusMs = (f, now = Date.now()) => (f.ms || 0) + (f.since ? Math.max(0, now - f.since) : 0);
export const focusMinutes = (f, now) => Math.max(1, Math.round(focusMs(f, now) / 60000));
export const focusName = (f) => [f.issue, f.title].filter(Boolean).join(' · ') || 'Focus';

/** Un élément modifié (`change(élément, maintenant)` rend ses nouveaux champs, ou null pour ne rien faire). */
const edit = locked(async (id, change) => {
  const list = await getFocus();
  const now = Date.now();
  const old = list.find((f) => f.id === id);
  const next = old && change(old, now);
  if (!next) return null;
  const item = { ...old, ...next, updatedAt: now };
  await chrome.storage.local.set({ focus: list.map((f) => (f.id === id ? item : f)) });
  return item;
});
const halted = (f, now) => ({ ms: focusMs(f, now), since: null });
const ended = (f, now) => ({ ...halted(f, now), review: false, endedAt: now });

/** Lance un minuteur ; celui qui était ouvert sur autre chose est clos, son temps gardé (`previous`). Même ticket : il reprend. */
export const startFocus = locked(async ({ issue = '', title = '', url = '' } = {}) => {
  const list = await getFocus();
  const now = Date.now();
  const key = text(issue, 60).toUpperCase();
  const name = text(title, 160);
  const item = { id: `focus:${crypto.randomUUID()}`, issue: ISSUE.test(key) ? key : '', title: name || (ISSUE.test(key) ? '' : text(issue, 160)), url: /^https?:\/\//i.test(url) ? url : '', startedAt: now, since: now, ms: 0, endedAt: null, updatedAt: now };
  const open = openFocus(list);
  if (open && (item.issue ? open.issue === item.issue : !open.issue && open.title === item.title)) {
    const same = { ...open, since: open.since || now, review: false, title: open.title || item.title, url: open.url || item.url, updatedAt: now };
    await chrome.storage.local.set({ focus: list.map((f) => (f.id === open.id ? same : f)) });
    return { item: same, previous: null, resumed: true };
  }
  const closed = list.map((f) => (f.endedAt ? f : { ...f, ...ended(f, now), updatedAt: now }));
  await chrome.storage.local.set({ focus: [item, ...closed].slice(0, FOCUS_MAX) });
  return { item, previous: open && closed.find((f) => f.id === open.id), resumed: false };
});
export const pauseFocus = (id) => edit(id, (f, now) => (f.endedAt ? null : halted(f, now)));
export const resumeFocus = (id) => edit(id, (f, now) => (f.endedAt ? null : { since: f.since || now, review: false }));
/** Arrête le compteur et ouvre le formulaire de clôture du bandeau. */
export const reviewFocus = (id) => edit(id, (f, now) => (f.endedAt ? null : { ...halted(f, now), review: true }));
/** Clôt avec la durée retenue ; `logged` : saisie dans Tempo. */
export const endFocus = (id, { minutes, issue, logged = false }) => edit(id, (f, now) => (f.endedAt ? null
  : { ...ended(f, now), ms: minutes * 60000, issue: issue ?? f.issue, ...(logged ? { logged: minutes } : {}) }));
/** Sessions closes d'un jour, saisies autrement que par le bandeau (proposition du soir) : marquées, pour ne pas être reproposées. */
export const markLogged = locked(async (day, issues) => {
  const list = await getFocus();
  const hit = (f) => f.endedAt && !f.logged && f.issue && focusDay(f) === day && issues.includes(f.issue);
  if (list.some(hit)) await chrome.storage.local.set({ focus: list.map((f) => (hit(f) ? { ...f, logged: focusMinutes(f), updatedAt: Date.now() } : f)) });
});
export const deleteFocus = locked(async (id) => {
  const list = await getFocus();
  const { tombstones = {} } = await chrome.storage.local.get('tombstones');
  const stamp = Math.max(Date.now(), list.find((f) => f.id === id)?.updatedAt || 0);
  await chrome.storage.local.set({ focus: list.filter((f) => f.id !== id), tombstones: { ...tombstones, [id]: stamp } });
});

/** « 1 h 25 », « 1h », « 45 », « 45 min », « 1,5 h », « 1:25 » en minutes ; null si ce n'est pas une durée (24 h au plus). */
export function parseDuration(value) {
  const t = String(value ?? '').trim().toLowerCase().replace(',', '.');
  const m = /^(\d+)\s*(?:h|:)\s*(\d{1,2})\s*(?:min|mn|m)?$/.exec(t);
  const one = /^(\d+(?:\.\d+)?)\s*(h|heures?|min|mn|m|minutes?)?$/.exec(t);
  const minutes = m ? (+m[2] < 60 ? +m[1] * 60 + +m[2] : NaN) : one ? Math.round(+one[1] * (/^h/.test(one[2] || '') ? 60 : 1)) : NaN;
  return minutes >= 1 && minutes <= 1440 ? minutes : null;
}
export const durationText = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}`);
/** Compteur affiché : « 25:04 », « 1:25:04 ». */
export function clock(ms) {
  const s = Math.floor(ms / 1000); const two = (n) => String(n).padStart(2, '0');
  return `${s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}`;
}
/** Jour local AAAA-MM-JJ où la session a commencé : celui de la saisie de temps. */
export const focusDay = (f) => { const d = new Date(f.startedAt); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Outils du chat : lancer, arrêter, relire. Clore et saisir dans Tempo restent dans le bandeau, sous les yeux de l'utilisateur. */
export const focusTools = (fn) => ({
  focus_start: {
    def: fn('focus_start', "Lance le minuteur de focus sur un ticket ou un sujet, à la demande de l'utilisateur (« je démarre sur PROJ-12 », « lance un chrono »). Il s'affiche en haut du chat. Un minuteur déjà ouvert sur autre chose est clos, son temps gardé. Confirme en une ligne.", {
      issue: { type: 'string', description: 'Clé du ticket, ex. PROJ-12 (vide si ce n’est pas un ticket)' },
      title: { type: 'string', description: 'Titre du ticket ou sujet, court' },
      url: { type: 'string', description: 'Adresse du ticket, si tu la connais' },
    }),
    label: (a) => `Minuteur : ${text([a.issue, a.title].filter(Boolean).join(' · '), 60) || 'démarrage'}`,
    run: async (a) => {
      const { item, previous, resumed } = await startFocus(a);
      return `Minuteur ${resumed ? 'repris' : 'lancé'} sur « ${focusName(item)} ».${previous ? ` Le précédent, « ${focusName(previous)} », est clos avec ${durationText(focusMinutes(previous))}, pas encore saisi dans une feuille de temps : dis-le.` : ''}`;
    },
  },
  focus_stop: {
    def: fn('focus_stop', "Arrête le minuteur de focus en cours : le bandeau en haut du chat montre alors la durée, que l'utilisateur corrige et valide lui-même (saisie dans Tempo comprise s'il l'a activé). Ne saisis pas ce temps toi-même.", {}),
    label: () => 'Minuteur : arrêt',
    run: async () => {
      const open = openFocus(await getFocus());
      if (!open) return 'Aucun minuteur en cours.';
      const item = await reviewFocus(open.id);
      return `Minuteur arrêté sur « ${focusName(item)} » : ${durationText(focusMinutes(item))}. Rien n'est encore saisi : l'utilisateur vérifie et valide dans le bandeau en haut du chat.`;
    },
  },
  focus_read: {
    def: fn('focus_read', "Temps mesuré par le minuteur de focus sur une période : par session, ticket ou sujet, durée, et si elle est déjà saisie dans Tempo. Lecture seule. Pour « combien de temps sur… », ou avant de proposer une feuille de temps.", {
      from: { type: 'string', description: 'Début, AAAA-MM-JJ (défaut : il y a 7 jours)' },
      to: { type: 'string', description: 'Fin incluse, AAAA-MM-JJ (défaut : aujourd’hui)' },
    }),
    label: () => 'Minuteur : temps passé',
    run: async (a) => {
      const from = a.from || focusDay({ startedAt: Date.now() - 7 * 86400000 });
      const to = a.to || focusDay({ startedAt: Date.now() });
      const list = (await getFocus()).filter((f) => focusDay(f) >= from && focusDay(f) <= to).sort((x, y) => x.startedAt - y.startedAt);
      if (!list.length) return `Aucun temps mesuré du ${from} au ${to}.`;
      return `Du ${from} au ${to}, ${durationText(list.reduce((n, f) => n + focusMinutes(f), 0))} en tout :\n${list.map((f) => `- ${focusDay(f)} | ${focusName(f)} | ${durationText(focusMinutes(f))} | ${!f.endedAt ? 'en cours' : f.logged ? 'saisi dans Tempo' : 'pas saisi'}`).join('\n')}`;
    },
  },
});
