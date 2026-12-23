// Annuaire des personnes (Mia) : identité = nom complet de l'agenda Outlook, nom affiché = prénom ou diminutif.
// Stocké dans recSettings.nicknames, au format « Nom complet = nom affiché » d'avant (rien ne change dans les
// données). Les voix apprises y sont rangées sous le nom complet ; `autoLink` migre celles rangées sous un prénom.
import { exclusive, locked } from './lock.js';
import { parseDirectory, formatDirectory, linkVoices, sameName, nameKey } from './people.js';
import { getVoices, renameVoice, exportVoices, importVoices } from './voices.js';


const recSettings = async () => (await chrome.storage.local.get('recSettings')).recSettings || {};

export const getDirectory = async () => parseDirectory((await recSettings()).nicknames);

const writeDirectory = async (list) => {
  await chrome.storage.local.set({ recSettings: { ...await recSettings(), nicknames: formatDirectory(list) } });
};
export const saveDirectory = (list) => exclusive(() => writeDirectory(list));

/** Retient une personne (nom complet → nom affiché) si son nom complet n'est pas encore dans l'annuaire. */
export const rememberPerson = locked(async (full, nick) => {
  const dir = await getDirectory();
  if (!full || !nick || dir.some((p) => sameName(p.full, full))) return false;
  await writeDirectory([...dir, { full, nick }]);
  return true;
});

/** Noms complets connus par l'agenda (tableau de bord, jours gardés en cache) : participants, organisateurs, vous. */
export async function knownFullNames() {
  const { dashboardAgenda, dashboardAgendaDays = {} } = await chrome.storage.local.get(['dashboardAgenda', 'dashboardAgendaDays']);
  const names = [];
  for (const day of [dashboardAgenda, ...Object.values(dashboardAgendaDays)]) {
    for (const e of day?.events || []) {
      for (const a of [...(e.attendees || []), e.organizer, e.self]) {
        const n = typeof a === 'string' ? a : a?.name;
        // Un nom complet a au moins deux mots ; une adresse ou un prénom seul ne sert pas d'identité.
        if (n && /\S\s+\S/.test(n) && !n.includes('@')) names.push(n.trim());
      }
    }
  }
  return names.filter((n, i) => names.findIndex((m) => sameName(m, n)) === i).sort((a, b) => a.localeCompare(b, 'fr'));
}

/**
 * Migration : voix rangées sous un prénom → sous le nom complet de la seule personne possible (annuaire, puis
 * agenda), personne ajoutée à l'annuaire. N'écrit que s'il y a quelque chose à migrer.
 * @returns {Promise<{ renames: [string, string][], added: number }>}
 */
export async function autoLink() {
  const [voices, dir, known] = await Promise.all([getVoices(), getDirectory(), knownFullNames()]);
  const { dir: next, renames } = linkVoices(Object.keys(voices), dir, known);
  if (next.length !== dir.length) await saveDirectory(next);
  for (const [from, to] of renames) await renameVoice(from, to);
  return { renames, added: next.length - dir.length };
}

/**
 * Import d'une liste « Nom complet = nom affiché », une ligne par personne. Une personne peut avoir plusieurs
 * lignes : la première donne son nom affiché, les suivantes sont des alias. Chaque voix rangée sous un nom
 * affiché, un alias ou une autre graphie du nom complet passe sous le nom complet (voix fusionnées s'il y en a
 * plusieurs).
 * @returns {Promise<{ added: number, voices: [string, string][] }>}
 */
export async function importPeople(text) {
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    const [full, nick] = line.split(/\s*(?:=|→|->)\s*/).map((x) => x?.trim());
    if (full && nick) rows.push({ full, nick });
  }
  const dir = await getDirectory();
  let added = 0;
  for (const r of rows) {
    if (!dir.some((p) => sameName(p.full, r.full))) { dir.push({ full: r.full, nick: r.nick }); added++; }
  }
  if (added) await saveDirectory(dir);
  const moved = [];
  for (const r of rows) {
    const full = dir.find((p) => sameName(p.full, r.full)).full;
    for (const key of Object.keys(await getVoices())) {
      if (key !== full && (sameName(key, r.nick) || sameName(key, full))) {
        await renameVoice(key, full);
        moved.push([key, full]);
      }
    }
  }
  return { added, voices: moved };
}

// ---------- Export / import des voix avec leurs identités ----------
// Le fichier d'export ne contenait que les voix, rangées sous un nom complet : importées sur un autre ordinateur, sans annuaire,
// elles apparaissaient « sans identité ». Il porte maintenant aussi les personnes (nom complet → nom affiché) de ces voix.

/** Export des voix, avec l'annuaire restreint aux personnes qui ont une voix exportée. */
export async function exportVoicesWithPeople() {
  const data = await exportVoices();
  const keys = Object.keys(data.voices);
  const people = (await getDirectory()).filter((p) => keys.some((k) => sameName(p.full, k) || sameName(p.nick, k)));
  return people.length ? { ...data, people } : data;
}

/** Import des voix ; les personnes du fichier qui ne sont pas encore dans l'annuaire y entrent (celles d'ici ne sont pas modifiées). */
export async function importVoicesWithPeople(data) {
  const result = await importVoices(data);
  const incoming = (Array.isArray(data?.people) ? data.people : []).filter((p) => p && typeof p.full === 'string' && typeof p.nick === 'string' && p.full.trim() && p.nick.trim());
  const dir = await getDirectory();
  const fresh = incoming.filter((p, i) => !dir.some((d) => sameName(d.full, p.full)) && incoming.findIndex((q) => sameName(q.full, p.full)) === i)
    .map((p) => ({ full: p.full.trim(), nick: p.nick.trim() }));
  if (fresh.length) await saveDirectory([...dir, ...fresh]);
  return { ...result, people: fresh.length };
}

// ---------- Annuaire ↔ liste « people » du dépôt GitHub ----------
// L'annuaire est un texte (recSettings.nicknames) sans dates. Pour la synchronisation, chaque personne devient un élément
// { id, full, nick, updatedAt } ; les dates se déduisent de la différence avec l'annuaire vu à la synchronisation précédente
// (`peopleSnapshot`), quel que soit l'endroit qui l'a modifié. Sans cliché (première synchronisation), les personnes d'ici
// sont « anciennes » : en cas de désaccord, ce que le dépôt contient l'emporte ; sans désaccord, tout est réuni.

export const personId = (full) => `person-${nameKey(full).replace(/\s+/g, '-')}`;

/**
 * Annuaire d'ici → éléments à synchroniser, et suppressions faites depuis la dernière synchronisation.
 * @returns {{ items: {id, full, nick, updatedAt}[], removed: Record<string, number> }}
 */
export function peopleToSync(dir, snapshot = null, now = Date.now()) {
  const items = dir.map((p) => {
    const id = personId(p.full), prev = snapshot?.[id];
    return { id, full: p.full, nick: p.nick, updatedAt: prev ? (prev.nick === p.nick ? prev.at : now) : (snapshot ? now : 1) };
  });
  const removed = {};
  for (const id of Object.keys(snapshot || {})) if (!items.some((i) => i.id === id)) removed[id] = now;
  return { items, removed };
}

/** Annuaire fusionné → annuaire d'ici : personnes ajoutées, nom affiché mis à jour, personnes retirées (l'ordre d'ici est gardé). */
export function peopleFromSync(dir, merged) {
  const byId = new Map(merged.map((m) => [m.id, m]));
  const out = dir.filter((p) => byId.has(personId(p.full))).map((p) => ({ full: p.full, nick: byId.get(personId(p.full)).nick }));
  for (const m of merged) if (!out.some((p) => personId(p.full) === m.id)) out.push({ full: m.full, nick: m.nick });
  return out;
}

/** Cliché à retenir après la synchronisation : id → { nick, at }. */
export const peopleSnapshot = (merged) => Object.fromEntries(merged.map((m) => [m.id, { nick: m.nick, at: m.updatedAt }]));
