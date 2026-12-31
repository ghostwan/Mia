// Mia : enregistrer une réunion, la transcrire sur cet ordinateur (en direct ou après coup),
// reconnaître les voix, et copier le texte pour le coller ailleurs. Aucun modèle de langage, aucun réseau,
// sauf si l'on demande à Mia de participer (« Mia, … » et recherches proposées, choisis pour chaque transcription).
import { createTranscriber, encodeWav } from '../lib/transcribe.js';
import { getVoices, identify, learnVoice, renameVoice } from '../lib/voices.js';
import { transcriptText, fullText as fullTextOf, dateFr } from './text.js';
import { toolsInstaller, versionLabel, devInstallCommand } from '../lib/config.js';
import { mountPeople, firstNames, splitPeople, unique, parseNicknames, withNicknames, parseDirectory, voiceKey, voiceCandidates, displayOfKey, findPerson, sameName } from '../lib/people.js';
import { knownFullNames, autoLink, rememberPerson } from '../lib/directory.js';
import { getSettings, saveSettings as saveMiaSettings } from '../lib/storage.js';
import { allConversations } from '../lib/oldchats.js';
import { convChanges } from '../lib/convstore.js';
import { askPanel, openSidePanel } from '../lib/panel.js';
import { exclusive, withTombstones, stampOf } from '../lib/lock.js';
import { icon } from '../sidepanel/icons.js';
import { convFirst, openContext, meetingContext } from '../lib/convcontext.js';
import { recStamp } from '../lib/sync.js';
import { tabProgress, tabDocument } from '../lib/tabprogress.js';
import { parseAsk, recentTranscript, askPrompt, speakable } from '../lib/meetask.js';
import { findLeads, leadsDue, leadRequest, LEADS_SHOWN } from '../lib/meetleads.js';
import { speakText } from '../lib/voice.js';
import { watchTeams, resolveTeamsName, cleanTeamsName } from '../lib/teamsspeaker.js';
import { applyLexicon, learnVariants, addToLexicon, occurrences } from '../lib/lexicon.js';
import {
  ensureCombos, fillComboSelect, asDefault, DEFAULT_MODEL,
  combosOf, defaultCombo as defaultComboOf, comboById as comboByIdOf, comboLabel as comboLabelOf,
} from '../lib/asrcombos.js';
import { publishTargets, transcriptName, publishedUrl, docUrl, afterTranscript, meetingConv, meetingMessages, publishPending, crAskButtons, crAskId, clearCrAsk, discussPending, discussConvId } from '../lib/publish.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== ''));
  return node;
};

const RATE = 16000;
const FRAME_SEC = 0.1; // le worklet livre des trames de 100 ms

// ---------- Données ----------
// Clés propres à Mia (recSettings, recMeetings, base « mia-record-audio »), distinctes de celles de Mia :
// les deux extensions ne se marchent pas dessus même si on charge Mia depuis le dossier de Mia. Les voix
// apprises (clé « voices ») ont le même format que dans Mia.

const DEFAULTS = {
  // Les combinaisons modèle + langue sont celles de Mia (settings.transcription.combos, lib/asrcombos.js) ;
  // celles rangées ici jusqu'à la 1.25 (recSettings.combos) y ont été reprises par la migration.
  deferred: false,  // vrai : transcrire à la fin plutôt qu'en direct
  voices: true,     // reconnaître qui parle d'après les voix apprises
  tab: false,       // capter aussi le son d'un onglet
  times: true,      // heure de chaque prise de parole dans le texte copié
  keepAudioDays: 7, // son gardé après transcription, pour pouvoir retranscrire (0 : effacé aussitôt)
  userName: '',
  people: '',       // participants du prochain enregistrement (et de celui en cours), un par ligne ; chaque réunion garde les siens (meeting.people)
  nicknames: '',    // diminutifs, une ligne « Nom complet = diminutif » : remplacent le nom des participants ajoutés
  firstNames: true, // réduire les participants ajoutés (agenda, saisie) à leur prénom
  voicesAll: true,  // aucun participant indiqué : reconnaître parmi toutes les voix apprises
  groups: [],       // groupes de participants enregistrés [{ id, name, people }]
  groupId: '',      // groupe choisi ('' : participants libres)
};

const state = { settings: { ...DEFAULTS }, mia: null, meetings: [], shownId: null, day: null };
let rec = null; // enregistrement en cours

// ---------- Modèles ----------
// Combinaisons modèle + langue partagées avec la page Sprint et les réglages de Mia (state.mia).

const combos = () => combosOf(state.mia);
const defaultCombo = () => defaultComboOf(state.mia);
const comboById = (id) => comboByIdOf(state.mia, id);
/** Combinaison avec laquelle transcrire une réunion : celle choisie avant de l'enregistrer, sinon celle par défaut. */
const comboOf = (meeting) => (meeting.model ? { model: meeting.model, language: meeting.language || '' } : defaultCombo());
const comboLabel = (c) => comboLabelOf(state.mia, c);

async function load() {
  const { recSettings, recMeetings, voices, tombstones } = await chrome.storage.local.get(['recSettings', 'recMeetings', 'voices', 'tombstones']);
  followVoices({ voices, tombstones });
  // Un réglage ajouté dans une version ultérieure prend sa valeur par défaut.
  state.settings = { ...DEFAULTS, ...(recSettings || {}) };
  state.mia = await ensureCombos();
  await loadSynced();
  state.meetings = (recMeetings || []).sort((a, b) => b.startedAt - a.startedAt);
  stampChanged(); // seulement pour retenir l'état de départ
  state.meetings.forEach(seeOutside);
}
async function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  // Pendant l'enregistrement, la liste du haut est celle de la réunion : gardée avec elle.
  if (rec && 'people' in patch && rec.meeting.people !== patch.people) { rec.meeting.people = patch.people; persist(); }
  // Seul ce qui change ici est écrit : l'annuaire et les réglages modifiés ailleurs entre-temps sont gardés.
  await exclusive(async () => {
    const { recSettings = {} } = await chrome.storage.local.get('recSettings');
    await chrome.storage.local.set({ recSettings: { ...recSettings, ...patch } });
  });
}
// Les écritures se suivent : une correction pendant une transcription n'écrase rien.
let writes = Promise.resolve();
// Date de dernière modification (champ facultatif updatedAt) : c'est elle qui départage deux copies d'une réunion
// lors de la synchronisation (lib/sync.js, recToSync). Posée à chaque enregistrement qui change la réunion.
const lastJson = new Map();
const jsonOf = ({ updatedAt, ...rest }) => JSON.stringify(rest);
/** Date les réunions modifiées ici depuis la dernière écriture ; rend ce que cette page doit écrire : { dirty, removed } (ids). */
function stampChanged() {
  const dirty = new Set(); const removed = new Set(lastJson.keys());
  for (const m of state.meetings) {
    removed.delete(m.id);
    const json = jsonOf(m);
    if (lastJson.get(m.id) === json) continue;
    if (lastJson.has(m.id)) m.updatedAt = Math.max(Date.now(), (m.updatedAt || 0) + 1);
    dirty.add(m.id);
    lastJson.set(m.id, json);
  }
  for (const id of removed) lastJson.delete(id);
  return { dirty, removed };
}
// Posés ailleurs (chat, notification) sur une réunion occupée ici : repris au lieu d'être écrasés.
const OUTSIDE = ['convId', 'chatId', 'crUrl', 'todoScanned'];
const outside = new Map(); // id → ce que cette page a déjà vu enregistré : retiré ici ensuite, cela ne revient pas
const seeOutside = (m) => outside.set(m.id, { ...Object.fromEntries(OUTSIDE.map((k) => [k, m[k]])), notes: (m.notes || []).map((n) => n.at) });
function takeOutside(mine, theirs) {
  const seen = outside.get(mine.id) || { notes: [] };
  for (const k of OUTSIDE) if (theirs[k] && !mine[k] && theirs[k] !== seen[k]) mine[k] = theirs[k];
  const have = new Set([...(mine.notes || []).map((n) => n.at), ...seen.notes]);
  const more = (theirs.notes || []).filter((n) => !have.has(n.at));
  if (more.length) mine.notes = [...(mine.notes || []), ...more].sort((a, b) => a.at - b.at);
}
const busyHere = (m) => m === rec?.meeting || transcribing.has(m.id);
/** Réunions supprimées : une trace dans les tombstones, pour que la synchronisation ne les ramène pas. */
async function tombstoneMeetings(ids) {
  await exclusive(async () => chrome.storage.local.set({ tombstones: await withTombstones(ids.map((id) => ({ id, stamp: stampOf(state.meetings.find((m) => m.id === id)) }))) }));
}
/**
 * Enregistre les réunions modifiées ou supprimées dans cette page, et elles seules : la liste est relue sous le verrou, une autre
 * page (enregistreur, conversation, synchronisation) a pu l'écrire entre-temps.
 */
function persist() {
  const { dirty, removed } = stampChanged();
  if (!dirty.size && !removed.size) return writes;
  writes = writes.then(() => exclusive(async () => {
    const { recMeetings = [] } = await chrome.storage.local.get('recMeetings');
    const mine = new Map(state.meetings.filter((m) => dirty.has(m.id)).map((m) => [m.id, m]));
    for (const old of recMeetings) { const m = mine.get(old.id); if (m && busyHere(m)) { takeOutside(m, old); lastJson.set(m.id, jsonOf(m)); } }
    const next = [...mine.values(), ...recMeetings.filter((m) => !mine.has(m.id) && !removed.has(m.id))].sort((a, b) => b.startedAt - a.startedAt);
    await chrome.storage.local.set({ recMeetings: next });
    next.forEach(seeOutside);
  })).catch((e) => {
    // Écriture refusée (disque plein…) : gardées à écrire, et dites.
    for (const id of dirty) lastJson.set(id, '');
    storageFailed(e);
  });
  return writes;
}

// ---------- « Installation et réglages » : seulement si la transcription n'a pas démarré sur cet ordinateur ----------
// Repère local (clé recEngineOk, propre à l'ordinateur, jamais synchronisée) : vrai dès qu'un moteur a démarré ici, faux
// après un démarrage en échec. Absent (jamais essayé) ou faux : le menu s'affiche, ouvert ; vrai : il est masqué.
function showEngineState(ok) {
  $('settings').hidden = ok === true;
  if (ok === false) $('settings').open = true;
}
async function engineState(ok) {
  showEngineState(ok);
  const { recEngineOk } = await chrome.storage.local.get('recEngineOk');
  if (recEngineOk !== ok) await chrome.storage.local.set({ recEngineOk: ok });
}
// Garde de temps du moteur. Un moteur figé sans fermer son port (Python bloqué, téléchargement du modèle retenu par un
// proxy) ne répond jamais : sans limite, la transcription en direct et la fin de l'enregistrement l'attendraient pour
// toujours. Le délai ne court que sans signe de vie (message d'état, moteur prêt, morceau rendu) ; à son expiration
// l'attente échoue comme une panne du moteur. Le son, lui, est déjà sur le disque : il reste à transcrire.
// - Démarrage : 30 min. Au premier lancement le moteur télécharge le modèle (650 Mo à 1 Go) sans dire où il en est :
//   30 min de silence couvrent 1 Go à 5 Mbit/s. Pendant la réunion, patienter ne coûte rien (le son est rangé sans lui).
// - Un morceau (28 s de son au plus) : 5 min. Parakeet le rend en quelques secondes ; un gros Whisper sur un processeur
//   occupé par la visio peut mettre une à deux minutes.
// - Après « Terminer », l'utilisateur attend devant le bouton : 2 min sans signe de vie, puis la réunion reste « à
//   transcrire » (le chargement d'un modèle déjà téléchargé prend moins d'une minute) et se reprend d'un clic.
const ENGINE_START_MS = 30 * 60000;
const ENGINE_CHUNK_MS = 5 * 60000;
const ENGINE_STOP_MS = 2 * 60000;
const span = (ms) => (ms >= 60000 ? `${Math.round(ms / 60000)} min` : `${Math.round(ms / 1000)} s`);

/** Moteur de transcription, dont le démarrage (réussi ou non) met à jour le repère et dont chaque attente est bornée. */
function startTranscriber(settings, onStatus) {
  let hurried = false;
  let aborted = null; // arrêt demandé par l'utilisateur
  const waits = new Map(); // attentes en cours : relance du délai → { stop : arrêt du délai, fail : échec de l'attente }
  const alive = () => { for (const arm of waits.keys()) arm(); };
  const t = createTranscriber(settings, (status) => { alive(); onStatus?.(status); });
  const bounded = (promise, ms, silence) => new Promise((resolve, reject) => {
    if (aborted) { promise.catch(() => {}); reject(aborted); return; }
    let timer;
    const arm = () => {
      clearTimeout(timer);
      const limit = hurried ? Math.min(ms, ENGINE_STOP_MS) : ms;
      // `silent` : le moteur n'a pas dit ce qui n'allait pas, il s'est tu.
      timer = setTimeout(() => { waits.delete(arm); reject(Object.assign(new Error(`Le moteur de transcription ${silence} depuis ${span(limit)}.`), { silent: true })); }, limit);
    };
    const end = (settle) => (value) => { clearTimeout(timer); waits.delete(arm); settle(value); };
    waits.set(arm, { stop: () => clearTimeout(timer), fail: end(reject) });
    arm();
    promise.then(end(resolve), end(reject));
  });
  const ready = bounded(t.ready, ENGINE_START_MS, "n'a donné aucun signe de vie");
  ready.then(() => engineState(true), (e) => { if (!e.aborted) return engineState(false); }).catch(() => {});
  return {
    ready,
    analyze: (wav, options) => bounded(t.analyze(wav, options), ENGINE_CHUNK_MS, 'ne répond plus'),
    async transcribe(wav) { return (await this.analyze(wav)).text; },
    /** L'utilisateur attend la fin (« Terminer ») : patience réduite sans signe de vie, comptée à partir de maintenant. */
    hurry() { hurried = true; alive(); },
    /** Arrêt demandé : l'attente en cours et les suivantes échouent aussitôt (erreur `aborted`), le moteur est fermé. */
    abort() {
      aborted ||= Object.assign(new Error('Transcription arrêtée.'), { aborted: true });
      for (const { fail } of [...waits.values()]) fail(aborted);
      this.close();
    },
    close() { for (const { stop } of waits.values()) stop(); waits.clear(); t.close(); },
  };
}

/** Réglages au format attendu par lib/transcribe.js (moteur local uniquement). */
const engineSettings = (combo = defaultCombo()) => ({ transcription: { engine: 'local', model: combo.model || DEFAULT_MODEL, language: combo.language || '' } });

const withMe = (text) => [...new Set([state.settings.userName, ...text.split(/[\n,;]/)].map((n) => n.trim()).filter(Boolean))];
/** Participants de la liste du haut : prochain enregistrement, ou enregistrement en cours. */
const people = () => withMe(state.settings.people);

// Participants d'une réunion : meeting.people (texte, un par ligne), posé au début de l'enregistrement. Une réunion d'avant
// ce champ n'est pas réécrite : sa liste est déduite (noms de la transcription et du son gardé), puis enregistrée quand
// l'utilisateur la modifie ou relance la transcription.
const deduced = new Map(); // id → liste déduite d'une réunion sans `people`
let heard = { voices: [], forgotten: [] }; // noms des voix apprises, et voix oubliées [nom, date]
function followVoices({ voices = {}, tombstones = {} }) {
  heard = { voices: Object.keys(voices), forgotten: Object.entries(tombstones).filter(([k]) => k.startsWith('voice:')).map(([k, at]) => [k.slice(6), at]) };
}
/** Voix oubliée depuis la réunion (et pas réapprise) : ce nom n'est plus à suivre. */
function forgottenSince(name, meeting) {
  if (!heard.forgotten.some(([, at]) => at > meeting.startedAt)) return false;
  const id = voiceKey(name, directory());
  const mine = (n) => sameName(n, name) || sameName(n, id);
  return !heard.voices.some(mine) && heard.forgotten.some(([n, at]) => at > meeting.startedAt && mine(n));
}
function deduce(meeting, clicked = []) {
  const said = unique([...new Set([...meeting.segments.map((s) => s.speaker), ...clicked])].filter(Boolean))
    .filter((n) => n !== 'Mia' && !sameName(n, state.settings.userName) && !forgottenSince(n, meeting));
  // Pas encore (toute) transcrite, ou personne de nommé : la liste du haut complète, rien ne dit qui d'autre était là.
  const list = meeting.status === 'done' && said.length ? said : unique([...splitPeople(state.settings.people), ...said]);
  deduced.set(meeting.id, list.join('\n'));
  return deduced.get(meeting.id);
}
const peopleText = (meeting) => meeting.people ?? deduced.get(meeting.id) ?? deduce(meeting);
/** Participants d'une réunion, vous compris. */
const peopleOf = (meeting) => withMe(peopleText(meeting));
/** Liste complète d'une réunion d'avant `people` : les noms désignés pendant la réunion sont rangés avec le son. */
const loadPeople = async (meeting) => meeting.people ?? deduce(meeting, (await chunkList(meeting.id).catch(() => [])).map((c) => c.speaker));

/** Ajoute à la réunion un participant reconnu à sa voix ou vu dans Teams : pastille, boutons « qui parle ». */
async function addParticipant(name, meeting) {
  const list = unique([...splitPeople(peopleText(meeting)), name]).join('\n');
  if (rec?.meeting !== meeting) {
    meeting.people = list;
    if (state.shownId === meeting.id) renderViewPeople(meeting);
    return;
  }
  await saveSettings({ people: list, groupId: '' });
  $('people').value = state.settings.people; peopleUi.render();
  if (rec) renderSpeakers();
}
/** Annuaire des personnes (« Nom complet = nom affiché ») : identité des voix apprises. */
const directory = () => parseDirectory(state.settings.nicknames);

// ---------- Son en attente de transcription ----------
// Chaque prise de parole est rangée sur le disque (IndexedDB) dès qu'elle est coupée (fin de phrase, 28 s au plus),
// par une file d'écritures à part (`saveAudio`) qui n'attend jamais le moteur de transcription : ni son démarrage, ni
// la transcription des morceaux précédents. Une fois transcrite, elle est marquée `done` et gardée quelques jours
// (réglage keepAudioDays) pour pouvoir retranscrire la réunion, puis effacée. Un onglet fermé ou un moteur en panne
// ne fait donc perdre que la prise de parole en cours, pas encore coupée ; si le disque refuse l'écriture, le son
// reste en mémoire, l'utilisateur est prévenu et l'écriture est retentée (`storeChunks`). Les morceaux enregistrés
// avant la 1.2 n'ont pas `done` : ils sont en attente, ce qu'ils étaient (les morceaux transcrits étaient effacés).

const audioDb = new Promise((resolve, reject) => {
  const open = indexedDB.open('mia-record-audio', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('chunks', { autoIncrement: true }).createIndex('meeting', 'meetingId');
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});
async function chunks(mode, run) {
  const tx = (await audioDb).transaction('chunks', mode);
  return new Promise((resolve, reject) => {
    const request = run(tx.objectStore('chunks'));
    request.onerror = () => reject(request.error);
    tx.onabort = () => reject(tx.error || request.error || new Error('écriture annulée'));
    // Une écriture n'est acquise qu'à la fin de la transaction : un disque plein l'annule après coup.
    if (mode === 'readonly') request.onsuccess = () => resolve(request.result);
    else tx.oncomplete = () => resolve(request.result);
  });
}
const chunkKeys = (meetingId) => chunks('readonly', (s) => s.index('meeting').getAllKeys(IDBKeyRange.only(meetingId)));
/** Morceaux d'une réunion, sans charger le son : [{ key, t, done, speaker }]. */
function chunkList(meetingId) {
  return audioDb.then((db) => new Promise((resolve, reject) => {
    const list = [];
    const cursor = db.transaction('chunks', 'readonly').objectStore('chunks').index('meeting').openCursor(IDBKeyRange.only(meetingId));
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) return resolve(list);
      list.push({ key: c.primaryKey, t: c.value.t, done: !!c.value.done, speaker: c.value.speaker || '' });
      c.continue();
    };
    cursor.onerror = () => reject(cursor.error);
  }));
}
const pendingKeys = async (meetingId) => (await chunkList(meetingId)).filter((c) => !c.done).map((c) => c.key);
async function markChunks(keys, done) {
  for (const key of keys) {
    const chunk = await chunks('readonly', (s) => s.get(key));
    if (chunk) await chunks('readwrite', (s) => s.put({ ...chunk, done }, key));
  }
}
/** Après transcription : garder le son (marqué transcrit) ou l'effacer, selon le réglage. */
async function chunkTranscribed(key) {
  if (state.settings.keepAudioDays > 0) await markChunks([key], true);
  else await chunks('readwrite', (s) => s.delete(key));
}
/** Son transcrit des réunions plus anciennes que le délai de conservation : effacé. */
async function purgeOldAudio() {
  const limit = Date.now() - state.settings.keepAudioDays * 86400000;
  for (const m of state.meetings) {
    if (m.status !== 'done' || (state.settings.keepAudioDays > 0 && m.startedAt > limit)) continue;
    for (const c of await chunkList(m.id)) if (c.done) await chunks('readwrite', (s) => s.delete(c.key));
  }
}
async function dropChunks(meetingId) {
  for (const key of await chunkKeys(meetingId)) await chunks('readwrite', (s) => s.delete(key));
}

// Empreintes vocales des prises de parole de cette session : elles servent à apprendre d'une correction
// faite dans la transcription, et ne sont jamais enregistrées avec la réunion.
const voiceMemo = new Map();

/**
 * Nom rangé avec le son (clic, Teams) à ne plus suivre : la personne n'est plus dans les participants de la réunion. Le son
 * garde ce nom : la remettre dans la liste suffit à le retrouver.
 */
function dismissed(name, meeting) {
  const dir = directory();
  const id = voiceKey(name, dir);
  return !peopleOf(meeting).some((n) => sameName(n, name) || sameName(voiceKey(n, dir), id));
}

/** Transcrit, dans l'ordre, le son en attente d'une réunion ; chaque morceau est marqué transcrit (ou effacé) aussitôt. */
async function drain(meeting, transcriber, onProgress) {
  const keys = await pendingKeys(meeting.id);
  for (let i = 0; i < keys.length; i++) {
    const chunk = await chunks('readonly', (s) => s.get(keys[i]));
    const { text: raw, emb } = await transcriber.analyze(chunk.wav, { voice: state.settings.voices });
    const text = raw.trim();
    let { speaker } = chunk;
    if (speaker && dismissed(speaker, meeting)) speaker = ''; // la voix décide, et rien n'est appris sous ce nom
    let auto = false;
    if (emb && text) {
      voiceMemo.set(`${meeting.id}:${chunk.t}`, emb);
      if (chunk.clicked && speaker) {
        // Vous venez d'indiquer qui parle : échantillon sûr de sa voix, s'il dure au moins deux secondes.
        if (chunk.wav.length >= 44 + 4 * RATE) { await learnVoice(voiceKey(speaker, directory()), emb); }
      } else if (chunk.teams && speaker) {
        // Teams a dit qui parlait pendant tout le passage : le nom est gardé, la voix apprise
        // sur un passage d'au moins 4 s (sur cet ordinateur, comme une voix apprise au clic).
        if (chunk.wav.length >= 44 + 8 * RATE) await learnVoice(voiceKey(speaker, directory()), emb);
      } else {
        // Sinon la voix décide : elle prime sur un prénom cliqué il y a longtemps et resté affiché. Les voix sont
        // rangées sous le nom complet (annuaire) ; la transcription garde le nom affiché.
        const voices = await getVoices();
        // Aucun participant indiqué (vous mis à part) : toutes les voix apprises, avec des seuils plus stricts ;
        // la personne reconnue rejoint les participants (pastille retirable si Mia s'est trompée).
        // Mode fixé au début de l'enregistrement (meeting.openVoices) : les personnes reconnues rejoignent la liste
        // sans le refermer ; sans ce champ, la liste de la réunion fait foi.
        const names = peopleOf(meeting);
        const others = names.filter((n) => !sameName(n, state.settings.userName));
        const open = state.settings.voicesAll !== false && (meeting.openVoices === true || !others.length);
        const cands = open
          ? new Map([...voiceCandidates(names, directory(), voices), ...Object.keys(voices).map((k) => [k, state.settings.firstNames ? displayOfKey(k, directory()) : k])])
          : voiceCandidates(names, directory(), voices);
        const hit = identify(emb, voices, [...cands.keys()], { strict: open });
        if (hit) {
          speaker = cands.get(hit.name); auto = true;
          if (open && !names.some((n) => sameName(n, speaker))) await addParticipant(speaker, meeting);
        }
      }
    }
    if (text) {
      // Lexique : termes rétablis dans le texte ; le texte du moteur reste dans `raw` quand il a été modifié.
      const fixed = applyLexicon(text, state.mia?.transcription?.lexicon);
      const seg = { t: chunk.t, speaker, text: fixed, ...(fixed !== text ? { raw: text } : {}), ...(auto ? { auto: true } : {}) };
      meeting.segments.push(seg);
      if (rec?.meeting === meeting) onLiveSegment(meeting, seg);
      await persist();
    }
    await chunkTranscribed(keys[i]);
    onProgress?.(i + 1, keys.length);
  }
}

// ---------- Texte ----------

const clock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const label = (m) => `${m.title || 'Réunion'} — ${dateFr(m.startedAt)}`;

const fullText = (m) => fullTextOf(m, { times: state.settings.times, people: directory() });

async function copy(text, note) {
  await navigator.clipboard.writeText(text);
  note.textContent = '✓ Copié';
  setTimeout(() => { note.textContent = ''; }, 2500);
}

// ---------- Réunions ----------

// Une couleur par personne : d'abord dans l'ordre des participants (comme les boutons « qui parle »),
// puis dans l'ordre d'apparition dans la réunion. Dix teintes bien distinctes avant de reboucler.
const HUES = [210, 25, 145, 285, 345, 185, 45, 255, 95, 320];
function tint(node, name, meeting) {
  if (!name) { node.classList.remove('spk'); return node; }
  const order = [...new Set([...(meeting ? peopleOf(meeting) : people()), ...(meeting?.segments || []).map((s) => s.speaker).filter(Boolean)])];
  const i = order.indexOf(name);
  node.classList.add('spk');
  node.style.setProperty('--h', HUES[(i < 0 ? order.length : i) % HUES.length]);
  return node;
}

function segmentRow(meeting, seg, editable) {
  let who = seg.speaker ? el('b', { textContent: `${seg.speaker} : ` }) : '';
  if (editable) {
    const names = ['', ...new Set([...peopleOf(meeting), seg.speaker].filter(Boolean))];
    who = el('select', { title: 'Corriger la personne qui parle' }, ...names.map((n) => el('option', { value: n, textContent: n || '?', selected: n === seg.speaker })));
    who.addEventListener('change', async () => {
      seg.speaker = who.value;
      delete seg.auto;
      tint(row, seg.speaker, meeting);
      await persist();
      // Une correction est un échantillon sûr : la voix est apprise si son empreinte est encore en mémoire.
      const emb = voiceMemo.get(`${meeting.id}:${seg.t}`);
      if (emb && who.value && state.settings.voices) { await learnVoice(voiceKey(who.value, directory()), emb); }
    });
  }
  const text = el('span', { textContent: seg.text });
  const edit = editable ? el('button', { type: 'button', className: 'seg-edit', title: 'Corriger le texte (Mia propose d\'ajouter la correction à votre lexique)' }, icon('pen')) : '';
  const row = tint(el('p', {}, el('time', { textContent: clock(seg.t) }), who, editable ? ' ' : '', text, editable ? ' ' : '', edit), seg.speaker, meeting);
  if (editable) edit.addEventListener('click', () => editSegment(meeting, seg, text, edit, row));
  return row;
}

/** Corrige le texte d'une prise de parole ; le texte du moteur reste dans `raw`, et la correction est proposée au lexique. */
function editSegment(meeting, seg, text, edit, row) {
  const input = el('textarea', { className: 'seg-input', rows: 2, value: seg.text, spellcheck: true });
  text.replaceWith(input); edit.hidden = true;
  input.focus();
  let done = false;
  const finish = async (save) => {
    if (done) return; done = true;
    const before = seg.text, after = input.value.trim().replace(/\s+/g, ' ');
    input.replaceWith(text); edit.hidden = false;
    if (!save || !after || after === before) return;
    if (seg.raw === undefined) seg.raw = before;
    seg.text = after; text.textContent = after;
    await persist();
    proposeLexicon(row, learnVariants(before, after), meeting);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

/** Sous la prise de parole corrigée : « Ajouter au lexique : « ZH » → « ZHA » », sauf ce que le lexique remplace déjà. */
function proposeLexicon(row, learned, meeting) {
  const lexicon = () => state.mia?.transcription?.lexicon;
  const texts = state.meetings.flatMap((m) => m.segments.map((s) => s.text));
  for (const { variant, term } of learned) {
    if (applyLexicon(variant, lexicon()) === term) continue; // déjà dans le lexique
    const n = occurrences(texts, variant);
    const bar = el('div', { className: 'lex-learn' },
      el('span', { textContent: `Ajouter au lexique : « ${variant} » → « ${term} »${n ? ` (« ${variant} » apparaît encore dans ${n} prise${n > 1 ? 's' : ''} de parole : toutes seraient corrigées)` : ''}` }));
    const add = el('button', { type: 'button', className: 'small', textContent: 'Ajouter' });
    const skip = el('button', { type: 'button', className: 'small', textContent: 'Ignorer' });
    add.addEventListener('click', async () => {
      await saveMiaSettings({ transcription: { lexicon: addToLexicon(lexicon(), { variant, term }) } });
      state.mia = await getSettings();
      bar.replaceChildren(el('span', { className: 'muted', textContent: `✓ « ${variant} » sera corrigé en « ${term} » dans toutes vos transcriptions.` }));
      setTimeout(() => bar.remove(), 4000);
    });
    skip.addEventListener('click', () => bar.remove());
    bar.append(add, skip);
    row.after(bar);
  }
}

const STATUS = { recording: '● en cours', pending: 'à transcrire', done: '' };

// Sauvegarde sur le dépôt de synchronisation : la dernière synchronisation réussie liste les réunions qu'elle contient.
let recSynced = {};
const loadSynced = () => chrome.storage.local.get('githubSyncStatus').then(({ githubSyncStatus }) => { recSynced = githubSyncStatus?.recSynced || {}; });
const backedUp = (m) => m.status === 'done' && recSynced[m.id] >= recStamp(m);

// ---------- Liste : une journée à la fois (aujourd'hui par défaut), plus les réunions qui attendent quelque chose ----------

const dayOf = (t) => { const d = new Date(t || 0); d.setHours(0, 0, 0, 0); return d.getTime(); };
const today = () => dayOf(Date.now());
/** Journée affichée : celle choisie, sinon aujourd'hui (suivi après minuit tant qu'on n'a pas changé de jour). */
const shownDay = () => state.day ?? today();
const hhmm = (t) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(t);
function dayName(day) {
  if (day === today()) return "Aujourd'hui";
  if (day === dayOf(today() - 43200000)) return 'Hier';
  const sameYear = new Date(day).getFullYear() === new Date().getFullYear();
  const s = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) }).format(day);
  return s[0].toUpperCase() + s.slice(1);
}
/** Réunion à traiter : sa transcription n'est pas faite ou pas finie (le compte rendu, lui, est facultatif). */
const waiting = (m) => m.status !== 'done' || transcribing.has(m.id);
/** Change la journée affichée (null : aujourd'hui, suivi). */
function goToDay(day) {
  state.day = day == null || day >= today() ? null : day;
  if (state.shownId && !state.meetings.some((m) => m.id === state.shownId && dayOf(m.startedAt) === shownDay())) showMeeting(null);
  else renderMeetings();
}
const isoDate = (day) => { const d = new Date(day); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function renderDayNav() {
  const day = shownDay();
  const days = [...new Set(state.meetings.map((m) => dayOf(m.startedAt)))];
  const before = days.filter((d) => d < day);
  const after = days.filter((d) => d > day && d < today());
  $('day-label').textContent = dayName(day);
  $('day-prev').disabled = !before.length;
  $('day-next').disabled = day >= today();
  $('day-prev').onclick = () => goToDay(Math.max(...before));
  $('day-next').onclick = () => goToDay(after.length ? Math.min(...after) : null);
  $('day-today').hidden = day >= today();
  if (!$('day-cal').hidden) renderCalendar();
}

// Mini-calendrier : seuls les jours qui ont des réunions se choisissent (le sélecteur natif ne sait pas griser des jours).
let calMonth = null; // premier jour du mois affiché
function renderCalendar() {
  const counts = new Map();
  for (const m of state.meetings) { const d = dayOf(m.startedAt); counts.set(d, (counts.get(d) || 0) + 1); }
  const first = new Date(calMonth);
  const y = first.getFullYear(), mo = first.getMonth();
  const lead = (first.getDay() + 6) % 7; // semaine commençant le lundi
  const ndays = new Date(y, mo + 1, 0).getDate();
  const prev = el('button', { type: 'button', className: 'icon-btn', title: 'Mois précédent' }, icon('prev'));
  const next = el('button', { type: 'button', className: 'icon-btn', title: 'Mois suivant' }, icon('next'));
  prev.addEventListener('click', () => { calMonth = new Date(y, mo - 1, 1).getTime(); renderCalendar(); });
  next.addEventListener('click', () => { calMonth = new Date(y, mo + 1, 1).getTime(); renderCalendar(); });
  next.disabled = new Date(y, mo + 1, 1).getTime() > today();
  const title = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(first);
  const cells = [...['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => el('span', { className: 'dow', textContent: d })),
    ...Array.from({ length: lead }, () => el('span'))];
  for (let i = 1; i <= ndays; i++) {
    const day = new Date(y, mo, i).getTime();
    const n = counts.get(day) || 0;
    const b = el('button', { type: 'button', className: `d${day === shownDay() ? ' on' : ''}${day === today() ? ' now' : ''}`, textContent: String(i),
      disabled: !n, title: n ? `${n} réunion${n > 1 ? 's' : ''}` : 'Aucune réunion' });
    b.dataset.day = isoDate(day);
    b.addEventListener('click', () => { closeCalendar(); goToDay(day); });
    cells.push(b);
  }
  $('day-cal').replaceChildren(el('div', { className: 'cal-head' }, prev, el('strong', { textContent: title[0].toUpperCase() + title.slice(1) }), next),
    el('div', { className: 'cal-grid' }, ...cells));
}
function closeCalendar() { $('day-cal').hidden = true; }

function meetingRow(m, { withDay = false } = {}) {
  const row = el('div', { className: `meeting${m.id === state.shownId ? ' on' : ''}` },
    el('span', { className: 't', textContent: `${m.title || 'Réunion'} — ${withDay ? `${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(m.startedAt)}, ` : ''}${hhmm(m.startedAt)}` }),
    el('span', { className: 'badge', textContent: transcribing.has(m.id) ? 'transcription…' : m.status === 'pending' && m.segments.length ? 'suite à transcrire' : STATUS[m.status] || '' }),
    el('span', { className: 'muted small', textContent: m.durationSec ? `${Math.max(1, Math.round(m.durationSec / 60))} min` : '' }),
    backedUp(m) ? el('span', { className: 'backed-up', title: 'Sauvegardée sur GitHub' }, icon('check')) : '',
    el('span', { className: 'cr-state' }));
  row.dataset.id = m.id;
  row.addEventListener('click', () => showMeeting(m.id, true));
  return row;
}

function renderMeetings() {
  renderDayNav();
  const day = shownDay();
  const list = state.meetings.filter((m) => dayOf(m.startedAt) === day);
  // Réunions d'autres jours pas encore transcrites : en tête, pour ne rien laisser passer.
  const others = state.meetings.filter((m) => dayOf(m.startedAt) !== day && waiting(m));
  $('meetings-waiting').replaceChildren(...(others.length ? [el('div', { className: 'muted small waiting-head', textContent: 'À transcrire, autres jours', title: 'Réunions d\'autres jours dont le son n\'est pas encore transcrit, en tout ou en partie' }), ...others.map((m) => meetingRow(m, { withDay: true }))] : []));
  $('meetings').replaceChildren(...(list.length ? list.map((m) => meetingRow(m))
    : [el('p', { className: 'muted', textContent: day === today() ? "Aucune réunion aujourd'hui." : 'Aucune réunion ce jour-là.' })]));
  renderBatch();
}

/** Repères de compte rendu sur la liste (publié, en cours, à décider). */
async function renderBatch() {
  const [mia, convs] = await Promise.all([getSettings().catch(() => null), allConversations().catch(() => [])]);
  paintCrStates(mia, convs);
}

/**
 * Repère sur chaque ligne de la liste : compte rendu publié (coche, lien vers la page) ou en cours de rédaction
 * dans une conversation de Mia. La page publiée trouvée dans la conversation est retenue (crUrl).
 */
function paintCrStates(mia, convs) {
  let found = false;
  for (const row of document.querySelectorAll('#meetings .meeting[data-id], #meetings-waiting .meeting[data-id]')) {
    const m = state.meetings.find((x) => x.id === row.dataset.id);
    const box = row.querySelector('.cr-state');
    if (!m || !box) continue;
    const conv = m.status === 'done' && meetingConv(m, convs);
    if (!m.crUrl && conv) {
      const url = publishedUrl(meetingMessages(conv, m.id), mia || {});
      if (url) { m.crUrl = url; found = true; }
    }
    if (m.crUrl) {
      const a = el('a', { className: 'cr-done', href: m.crUrl, target: '_blank', rel: 'noopener', title: `Compte rendu publié : ${m.crUrl}` }, icon('check'), 'CR');
      a.addEventListener('click', (e) => e.stopPropagation());
      box.replaceChildren(a);
    } else if (conv) {
      const b = el('button', { type: 'button', className: 'cr-wip', textContent: 'CR en cours', title: 'Compte rendu confié au chat de Mia, pas encore publié : ouvrir sa conversation' });
      b.addEventListener('click', (e) => { e.stopPropagation(); openChat({ id: crypto.randomUUID(), convId: conv.id }); });
      box.replaceChildren(b);
    } else if (asking(m) && mia && publishTargets(mia).length) {
      box.replaceChildren(el('span', { className: 'cr-ask', textContent: 'CR ?', title: 'Publier le compte rendu de cette réunion ? Ouvrez-la pour répondre.' }));
    } else box.replaceChildren();
  }
  if (found) persist();
}

const shown = () => state.meetings.find((m) => m.id === state.shownId);

function showMeeting(id, scroll = false) {
  const meeting = state.meetings.find((m) => m.id === id);
  state.shownId = meeting ? id : null;
  // Réunion d'un autre jour (lien, réunion à traiter) : la liste passe à sa journée, sauf si elle y est déjà en tête.
  if (meeting && dayOf(meeting.startedAt) !== shownDay() && !waiting(meeting)) state.day = dayOf(meeting.startedAt) >= today() ? null : dayOf(meeting.startedAt);
  $('view').hidden = !meeting || (!!DOCK && meeting.status === 'done' && !transcribing.has(meeting.id));
  // Transcription ouverte : l'enregistreur se réduit à « Nouvel enregistrement », ses réglages ne concernent pas cette réunion.
  document.body.classList.toggle('viewing', !DOCK && !!meeting);
  renderMeetings();
  if (!meeting) return;
  $('view-title').textContent = label(meeting);
  const busy = transcribing.has(meeting.id);
  $('view-transcribe').hidden = meeting.status !== 'pending' || busy;
  $('view-transcribe').textContent = meeting.segments.length ? 'Transcrire la suite' : 'Transcrire';
  $('view-stop').hidden = !busy;
  $('view-redo').hidden = true;
  $('view-retranscribe').textContent = meeting.status === 'pending' ? 'Recommencer du début' : 'Retranscrire';
  // « À transcrire » : recommencer n'a de sens qu'avec du texte déjà rendu, ou après un arrêt (participants, modèle à changer).
  if (!busy && (meeting.status === 'done' || (meeting.status === 'pending' && (meeting.segments.length || stoppedHere.has(meeting.id))))) {
    chunkList(meeting.id).then((list) => {
      if (state.shownId !== meeting.id || transcribing.has(meeting.id)) return;
      $('view-redo').hidden = !canRestart(meeting, list);
      // Arrêtée avant tout texte : les deux boutons feraient la même chose.
      if (!$('view-redo').hidden && !meeting.segments.length) $('view-transcribe').hidden = true;
    }).catch(() => {});
  }
  if (!busy) {
    $('view-status').textContent = meeting.status === 'pending' && meeting.segments.length
      ? `Transcription incomplète : une partie du son (souvent la fin, après une coupure de la transcription en direct) attend encore d'être transcrite (${comboLabel(comboOf(meeting))}) : cliquez sur « Transcrire la suite ».`
      : meeting.status === 'pending' ? `Le son de cette réunion attend d'être transcrit (${comboLabel(comboOf(meeting))}) : cliquez sur « Transcrire ».`
      : meeting.status === 'recording' ? 'Enregistrement en cours.'
        : meeting.model ? `Transcrit avec : ${comboLabel(comboOf(meeting))}.` : '';
    if (backedUp(meeting)) $('view-status').textContent = `${$('view-status').textContent} Sauvegardée sur GitHub.`.trim();
  }
  renderPublish(meeting);
  renderNotes(meeting);
  deduced.delete(meeting.id);
  renderViewPeople(meeting);
  renderTranscript(meeting);
  if (meeting.people === undefined) {
    const before = peopleText(meeting);
    loadPeople(meeting).then((text) => { if (text !== before && state.shownId === meeting.id) { renderViewPeople(meeting); renderTranscript(meeting); } });
  }
  if (scroll) $('view').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

const renderTranscript = (meeting) => $('view-transcript').replaceChildren(...(meeting.segments.length
  ? meeting.segments.map((seg) => segmentRow(meeting, seg, true))
  : [el('p', { className: 'pending', textContent: 'Aucune parole transcrite pour le moment.' })]));

// ---------- Participants de la réunion affichée (meeting.people), à part de ceux du prochain enregistrement ----------

function renderViewPeople(meeting) {
  // En cours d'enregistrement : la liste est celle des boutons « qui parle ».
  $('view-people-row').hidden = meeting.status === 'recording';
  $('view-people').dataset.meeting = meeting.id;
  $('view-people').value = peopleText(meeting);
  viewPeopleUi.render();
  $('view-group').hidden = !state.settings.groups.length;
  $('view-group').replaceChildren(el('option', { value: '', textContent: 'Reprendre un groupe…' }),
    ...[...state.settings.groups].sort((a, b) => a.name.localeCompare(b.name)).map((g) => el('option', { value: g.id, textContent: g.name })));
}
/** Liste corrigée à la main : elle fait foi, une personne retirée ne revient pas par la recherche dans toutes les voix. */
function setMeetingPeople(meeting, text) {
  if (peopleText(meeting) === text) return;
  meeting.people = text;
  if (splitPeople(text).some((n) => !sameName(n, state.settings.userName))) delete meeting.openVoices;
  else if (state.settings.voicesAll !== false) meeting.openVoices = true;
  persist();
  if (state.shownId === meeting.id) renderTranscript(meeting); // choix de la personne et couleurs
}
$('view-people').addEventListener('change', (e) => {
  const meeting = state.meetings.find((m) => m.id === e.target.dataset.meeting);
  if (meeting) setMeetingPeople(meeting, e.target.value);
});
$('view-group').addEventListener('change', (e) => {
  const meeting = shown();
  const group = state.settings.groups.find((g) => g.id === e.target.value);
  if (meeting && group) { setMeetingPeople(meeting, group.people); renderViewPeople(meeting); }
});

// ---------- Précisions : ce que la transcription fait mal comprendre (m.notes, ajoutées aussi depuis le chat) ----------

const NOTE_MAX = 600;
/** Précisions de la réunion : modifiables (vider le texte la retire), supprimables, et une saisie pour en ajouter. */
function renderNotes(meeting) {
  const box = $('view-notes');
  if (!meeting.segments.length) { box.replaceChildren(); return; }
  const save = (list) => {
    if (list.length) meeting.notes = list; else delete meeting.notes;
    persist();
    renderNotes(meeting);
  };
  const rows = (meeting.notes || []).map((n, i) => {
    const input = el('input', { type: 'text', value: n.text, maxLength: NOTE_MAX, className: 'note-text', title: 'Précision jointe à chaque lecture de la transcription par Mia' });
    const commit = () => {
      const text = input.value.trim();
      if (text === n.text) return;
      save(text ? meeting.notes.map((x, j) => (j === i ? { ...x, text } : x)) : meeting.notes.filter((_, j) => j !== i));
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') { input.value = n.text; input.blur(); } });
    const drop = el('button', { type: 'button', className: 'seg-edit', title: 'Supprimer cette précision' }, icon('trash'));
    drop.addEventListener('click', () => save(meeting.notes.filter((_, j) => j !== i)));
    return el('div', { className: 'note row' }, input, drop);
  });
  const add = el('input', { type: 'text', maxLength: NOTE_MAX, className: 'note-text', placeholder: 'Ajouter une précision…' });
  add.addEventListener('keydown', (e) => {
    const text = add.value.trim();
    if (e.key !== 'Enter' || !text) return;
    save([...(meeting.notes || []), { text, at: Date.now() }]);
    $('view-notes').lastElementChild?.focus();
  });
  box.replaceChildren(el('div', { className: 'notes-head muted small', textContent: 'Précisions',
    title: 'Ce que la transcription fait mal comprendre : Mia les joint à chaque lecture de la transcription (questions, recherche, comptes rendus), et elles priment sur elle. Une correction de sens faite dans le chat s\'ajoute ici.' }), ...rows, add);
}

// ---------- Publier : confier la transcription au chat de Mia, avec le skill de la destination ----------

let windowId = null;
chrome.windows?.getCurrent().then((w) => { windowId = w.id; }).catch(() => {});

async function renderPublish(meeting) {
  const box = $('view-publish');
  const field = box.querySelector('.cr-url');
  const mia = await getSettings().catch(() => null);
  if (state.shownId !== meeting.id) return;
  const ready = meeting.status === 'done' && meeting.segments.length;
  // Conversation née d'une publication : on peut y revenir pour poser des questions sur la réunion.
  // Conversation de publication : celle du bouton « Publier », sinon celle d'un lot « Comptes rendus du jour ».
  const convs = await allConversations().catch(() => []);
  const conv = meetingConv(meeting, convs);
  if (state.shownId !== meeting.id) return;
  const editing = box.querySelector('.cr-url');
  if (editing && editing !== field) return; // adresse en cours de saisie, ouverte entre-temps
  // Page publiée relevée dans cette conversation (champ facultatif crUrl, absent des réunions plus anciennes).
  const found = !meeting.crUrl && conv && publishedUrl(meetingMessages(conv, meeting.id), mia || {});
  if (found) { meeting.crUrl = found; persist(); }
  const ask = el('button', { textContent: 'Conversation du compte rendu', title: 'Rouvre la conversation de Mia où le compte rendu a été rédigé, avec la transcription' });
  ask.addEventListener('click', () => openChat({ id: crypto.randomUUID(), convId: conv.id }));
  // Discussion sur cette réunion seule : rouvre la précédente s'il y en a une, sinon une nouvelle avec la
  // transcription jointe et la saisie prête (rien n'est envoyé).
  const again = convs.some((c) => c.id === discussConvId(meeting) && (c.messages?.length || c.old));
  const discuss = el('button', { className: 'with-icon discuss', title: again ? 'Rouvre la conversation de Mia déjà menée sur cette réunion' : 'Ouvre une nouvelle conversation de Mia avec la transcription de cette réunion jointe' });
  discuss.append(icon('sparkles'), again ? 'Reprendre la discussion' : 'Discuter de cette réunion');
  discuss.addEventListener('click', async () => (convFirst(mia, 'meetings') ? openContext(talkContext(meeting)) : openChat({ id: crypto.randomUUID(), ...discussPending(meeting, mia || {}, state.settings || {}, await allConversations().catch(() => convs)) })));
  // Compte rendu déjà publié : plus de bouton de publication (une correction se fait dans sa conversation).
  box.replaceChildren(...askCard(meeting, mia), ...crLink(meeting), ...(ready ? [discuss] : []), ...(conv ? [ask] : []), ...(mia && ready && !meeting.crUrl ? publishTargets(mia).map((t) => {
    const skill = mia.publish?.[t.id]?.skill;
    const b = el('button', { className: 'with-icon', title: `Confie la transcription au chat de Mia${skill ? ` avec le skill /${skill}` : ''} : il rédige le compte rendu, vous le montre, et ne le publie sur ${t.label} qu'après votre validation.` });
    b.append(icon('sparkles'), `Publier sur ${t.label}`);
    b.dataset.target = t.id;
    b.addEventListener('click', () => publish(meeting, t.id, mia));
    return b;
  }) : []));
}

/** Réunion dont la publication du compte rendu reste à décider (champ facultatif crAsk, posé en fin de transcription). */
const asking = (m) => m.crAsk && !m.crUrl && !m.chatId;

/** Même question en notification (l'onglet peut être fermé) ; les boutons sont traités par le service worker. */
function notifyAsk(meeting, mia) {
  const buttons = crAskButtons(publishTargets(mia));
  chrome.notifications?.create(crAskId(meeting.id, buttons), {
    type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), requireInteraction: true,
    title: 'Publier le compte rendu ?', message: `${meeting.title || label(meeting)} : transcription terminée.`,
    buttons: buttons.map(({ title }) => ({ title })),
  }, () => void chrome.runtime.lastError);
}

const talkContext = (meeting) => meetingContext({ ...meeting, title: meeting.title || label(meeting) });
/** Tout en conversation : la réunion vient de finir, un clic en ouvre la conversation (traité par le service worker). */
function notifyTalk(meeting) {
  if (DOCK && document.visibilityState === 'visible') return; // la transcription arrive sous les yeux
  chrome.notifications?.create(`talk:${meeting.id}`, {
    type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), requireInteraction: true,
    title: 'Parler de la réunion ?', message: `${meeting.title || label(meeting)} : transcription terminée. Cliquez pour en parler avec Mia.`,
  }, () => void chrome.runtime.lastError);
}

/** « Publier le compte rendu ? » : une destination (brouillon montré, validation) ou « Non ». */
function askCard(meeting, mia) {
  const targets = mia ? publishTargets(mia) : [];
  if (!asking(meeting) || !targets.length) return [];
  const answer = () => { delete meeting.crAsk; persist(); clearCrAsk(meeting.id).catch(() => {}); };
  const no = el('button', { className: 'small', textContent: 'Non' });
  no.addEventListener('click', () => { answer(); renderPublish(meeting); renderBatch(); });
  return [el('span', { className: 'cr-offer row' }, el('span', { textContent: 'Publier le compte rendu ?' }), ...targets.map((t) => {
    const b = el('button', { className: 'small primary', textContent: t.label });
    b.dataset.ask = t.id;
    b.addEventListener('click', () => { answer(); publish(meeting, t.id, mia); });
    return b;
  }), no)];
}

/** Lien vers le compte rendu publié, et champ pour le coller ou le corriger à la main. */
function crLink(meeting) {
  const out = [];
  if (meeting.crUrl) out.push(el('a', { className: 'button', href: meeting.crUrl, target: '_blank', rel: 'noopener', textContent: 'Compte rendu publié', title: meeting.crUrl }));
  const edit = el('button', { className: 'small', textContent: meeting.crUrl ? 'Modifier le lien' : 'Lier un compte rendu', title: 'Adresse de la page Confluence ou Notion du compte rendu de cette réunion' });
  edit.addEventListener('click', () => {
    const input = el('input', { type: 'url', value: meeting.crUrl || '', placeholder: 'Adresse de la page du compte rendu', className: 'cr-url' });
    const save = () => {
      const url = docUrl(input.value);
      if (input.value.trim() && !url) { input.setCustomValidity('Adresse https://… attendue'); input.reportValidity(); return; }
      if (url) meeting.crUrl = url; else delete meeting.crUrl;
      persist();
      renderPublish(meeting);
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') renderPublish(meeting); });
    input.addEventListener('input', () => input.setCustomValidity(''));
    const ok = el('button', { className: 'small primary', textContent: 'Enregistrer' });
    ok.addEventListener('click', save);
    edit.replaceWith(input, ok);
    input.focus();
  });
  out.push(edit);
  return out;
}

// Ouvre le panneau de Mia (dans le geste de l'utilisateur) et lui confie une demande.
const openChat = (pending) => askPanel(windowId, pending);

function publish(meeting, target, mia) {
  const { chatId, pending } = publishPending({ ...meeting, title: meeting.title || label(meeting) }, target, mia);
  openChat({ id: crypto.randomUUID(), ...pending });
  clearCrAsk(meeting.id).catch(() => {});
  meeting.chatId = chatId; // champ facultatif : absent sur les réunions plus anciennes
  delete meeting.crAsk;
  persist();
  $('view-copied').textContent = 'Envoyé au chat de Mia : relisez le compte rendu avant de le publier.';
  setTimeout(() => { if (state.shownId === meeting.id) renderPublish(meeting); }, 1500);
}

/**
 * Fin d'une transcription, selon le réglage « À la fin d'une transcription » (afterTranscript) : proposer de publier le
 * compte rendu (crAsk : carte dans la réunion, repère « CR ? » dans la liste), ou rien. Une seule fois par réunion (champ
 * facultatif autoPublished, nom historique).
 */
async function afterTranscription(meeting) {
  if (!meeting || meeting.status !== 'done' || !meeting.segments?.length || meeting.crUrl || meeting.chatId || meeting.autoPublished) return;
  const mia = await getSettings().catch(() => null);
  if (!mia) return;
  const mode = afterTranscript(mia);
  const talk = convFirst(mia, 'meetings'); // tout en conversation : on propose d'en parler, le compte rendu s'y demande
  if (mode === 'none' || !publishTargets(mia).length) {
    if (talk) { meeting.autoPublished = true; await persist(); notifyTalk(meeting); }
    return;
  }
  meeting.autoPublished = true;
  meeting.crAsk = true;
  await persist();
  if (talk) notifyTalk(meeting); else notifyAsk(meeting, mia);
  renderBatch();
  if (state.shownId === meeting.id) renderPublish(meeting);
}

const transcribing = new Set();
const progress = new Map(); // réunion → { done, total } de sa transcription après coup, pour l'onglet
const running = new Map(); // réunion → moteur de sa transcription après coup, pour l'arrêter
const stoppedHere = new Set(); // réunions dont la transcription a été arrêtée ici
/** Tout le texte peut-il être refait ? Il faut encore le son de chaque prise de parole (effacé au fil de l'eau si « son gardé » vaut 0). */
function canRestart(meeting, list) {
  const kept = new Set(list.map((c) => c.t));
  return list.length > 0 && meeting.segments.every((seg) => kept.has(seg.t));
}
/** Transcription arrêtée par l'utilisateur : le dire, et comment repartir. */
async function sayAborted(meeting) {
  const restart = canRestart(meeting, await chunkList(meeting.id).catch(() => []));
  if (state.shownId !== meeting.id || transcribing.has(meeting.id)) return;
  // Bloc d'une conversation : les participants et le modèle sont repliés derrière « Options ».
  if (DOCK) { document.body.classList.add('options'); $('dock-options').setAttribute('aria-expanded', 'true'); }
  $('view-status').className = 'muted small';
  $('view-status').textContent = restart
    ? `Transcription arrêtée, le son est conservé. Corrigez les participants ou le modèle, puis « Recommencer du début »${meeting.segments.length ? ' ; « Transcrire la suite » garde le texte déjà obtenu' : ''}.`
    : 'Transcription arrêtée. Le son déjà transcrit a été effacé (réglage « Garder le son ») : seule la suite peut être transcrite.';
  // Cadre à la hauteur limitée : participants et boutons de reprise, tout en bas, restent sous les yeux une fois le cadre agrandi.
  if (DOCK) setTimeout(() => window.scrollTo(0, document.documentElement.scrollHeight), 150);
}

/** Transcription après coup : tout le son en attente d'une réunion. */
async function transcribeMeeting(meeting, combo = comboOf(meeting)) {
  if (transcribing.has(meeting.id)) return;
  transcribing.add(meeting.id);
  const say = (text, error = false) => { if (state.shownId === meeting.id) { $('view-status').textContent = text; $('view-status').className = error ? 'error' : 'muted small'; } };
  stoppedHere.delete(meeting.id);
  showMeeting(state.shownId);
  say(`Préparation de la transcription (${comboLabel(combo)})…`);
  const transcriber = startTranscriber(engineSettings(combo), say);
  running.set(meeting.id, transcriber);
  progress.set(meeting.id, { done: 0, total: 0 }); paintTab();
  let failure = null;
  try {
    const list = await loadPeople(meeting);
    meeting.people ??= list; // réunion d'avant ce champ : liste fixée avant de transcrire
    await transcriber.ready;
    await drain(meeting, transcriber, (done, total) => {
      say(`Transcription : ${done} / ${total} prises de parole…`);
      progress.set(meeting.id, { done, total }); paintTab();
      if (state.shownId === meeting.id) $('view-transcript').replaceChildren(...meeting.segments.map((seg) => segmentRow(meeting, seg, true)));
    });
    meeting.status = 'done';
    await persist();
    afterTranscription(meeting);
  } catch (e) {
    failure = e;
  }
  transcriber.close();
  running.delete(meeting.id);
  progress.delete(meeting.id); paintTab();
  transcribing.delete(meeting.id);
  if (failure?.aborted) stoppedHere.add(meeting.id);
  showMeeting(state.shownId);
  if (failure?.aborted) await sayAborted(meeting);
  else if (failure) say(`Transcription interrompue : ${failure.message} Le son restant est conservé sur cet ordinateur ; réessayez avec « Transcrire ».`, true);
  else say(`Transcrit avec : ${comboLabel(combo)}.`);
}

$('view-transcribe').addEventListener('click', () => { const m = shown(); if (m) transcribeMeeting(m); });
$('view-stop').addEventListener('click', () => running.get(state.shownId)?.abort());
// Retranscrire (ou recommencer après un arrêt) : à partir du son gardé, avec la combinaison choisie à côté du bouton, ou celle
// des Options dans le bloc d'une conversation.
$('view-retranscribe').addEventListener('click', async () => {
  const m = shown();
  if (!m || transcribing.has(m.id)) return;
  const combo = DOCK ? defaultCombo() : comboById($('view-combo').value);
  const list = await chunkList(m.id);
  if (!canRestart(m, list)) return showMeeting(m.id);
  const names = await loadPeople(m);
  if (m.segments.length && !confirm(`Retranscrire « ${label(m)} » avec « ${combo.name} » (${combo.model}${combo.language ? `, langue ${combo.language}` : ', langue automatique'}) ?\nParticipants : ${peopleOf(m).join(', ') || 'aucun'}.\nLa transcription actuelle et vos corrections de prénoms seront remplacées.`)) return;
  m.people ??= names; // réunion d'avant ce champ : déduite de la transcription, qui va être effacée
  await markChunks(list.map((c) => c.key), false);
  m.segments = [];
  m.status = 'pending';
  m.model = combo.model;
  m.language = combo.language;
  await persist();
  renderMeetings();
  transcribeMeeting(m);
});
$('view-close').addEventListener('click', () => showMeeting(null));
$('rec-new').addEventListener('click', () => { showMeeting(null); window.scrollTo(0, 0); $('rec-title').focus(); });
$('view-rename').addEventListener('click', async () => {
  const m = shown();
  if (!m) return;
  const title = prompt('Nouveau titre de la réunion (vide : « Réunion ») :', m.title || '');
  if (title === null || title.trim() === (m.title || '')) return;
  m.title = title.trim();
  await persist();
  showMeeting(m.id);
});
$('view-copy').addEventListener('click', () => { const m = shown(); if (m) copy(fullText(m), $('view-copied')); });
$('view-download').addEventListener('click', () => {
  const m = shown();
  if (!m) return;
  const a = el('a', { href: URL.createObjectURL(new Blob([fullText(m)], { type: 'text/plain;charset=utf-8' })), download: `${(m.title || 'reunion').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60)}-${new Date(m.startedAt).toISOString().slice(0, 10)}.txt` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
/** Supprime une réunion : son gardé et transcription. */
async function removeMeeting(m) {
  if (rec && rec.meeting === m) return;
  await dropChunks(m.id);
  state.meetings = state.meetings.filter((x) => x.id !== m.id);
  await tombstoneMeetings([m.id]);
  await persist();
  showMeeting(null);
}
$('view-rename').prepend(icon('pen'));
$('view-close').append(icon('x'));
$('rec-new').prepend(icon('mic'));
$('day-prev').append(icon('prev'));
$('day-next').append(icon('next'));
$('day-today').addEventListener('click', () => goToDay(null));
$('day-pick').append(icon('calendar'));
$('day-pick').addEventListener('click', () => {
  if (!$('day-cal').hidden) return closeCalendar();
  const d = new Date(shownDay());
  calMonth = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  $('day-cal').hidden = false;
  renderCalendar();
});
// Un clic dans le calendrier ne remonte pas : changer de mois le redessine, et le bouton cliqué n'y est plus.
$('day-cal').addEventListener('click', (e) => e.stopPropagation());
document.addEventListener('click', (e) => { if (!$('day-cal').hidden && !e.target.closest('.day-cal-wrap')) closeCalendar(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCalendar(); });

$('view-delete').addEventListener('click', async () => {
  const m = shown();
  if (!m || (rec && rec.meeting === m)) return;
  // Réunion déjà envoyée au dépôt : la suppression part aussi dans le dépôt et sur les autres ordinateurs.
  const where = recSynced[m.id] ? 'de cet ordinateur, du dépôt GitHub de synchronisation et de vos autres ordinateurs' : 'de cet ordinateur';
  if (!confirm(`Supprimer « ${label(m)} » ?\n\nLe son, la transcription et les précisions seront supprimés ${where}. Un compte rendu publié ou gardé n'est pas touché.`)) return;
  await removeMeeting(m);
});

// ---------- Enregistrement ----------

// Onglet marqué par l'enregistrement ou l'avancement de la transcription (lib/tabprogress.js, « Fonctions à l'essai »).
const tabMark = tabProgress(tabDocument());
/** Où en est cette page : enregistrement, fin de la transcription en direct, transcriptions après coup (cumulées), ou rien. */
function tabState() {
  if (rec?.finishing) return { done: rec.finishing - rec.waiting, total: rec.finishing };
  if (rec) return { rec: rec.paused ? 'paused' : 'on' };
  if (!progress.size) return null;
  const all = [...progress.values()];
  return { done: all.reduce((n, p) => n + p.done, 0), total: all.reduce((n, p) => n + p.total, 0) };
}
let tabKept = false;
function paintTab() {
  const now = tabState();
  tabMark.show(state.mia?.experimental?.tabProgress ? now : null);
  // Économiseur de mémoire de Chrome : un onglet qui enregistre ou transcrit n'est pas déchargé (sans interrupteur).
  if (!!now !== tabKept) keepTab(!!now);
}
async function keepTab(on) {
  tabKept = on;
  try {
    const tab = await chrome.tabs.getCurrent();
    if (tab) await chrome.tabs.update(tab.id, { autoDiscardable: !on });
  } catch { /* navigateur sans ce réglage : comme avant */ }
}

function showError(text) {
  $('rec-error').textContent = text;
  $('rec-error').hidden = !text;
}

function renderSpeakers() {
  const buttons = () => people().map((name, i) => {
    const b = tint(el('button', { textContent: name, className: rec.speaker === name ? 'on' : '', title: i < 9 ? `Touche ${i + 1}` : '' }), name, rec.meeting);
    b.addEventListener('click', () => pickSpeaker(name));
    return b;
  });
  const add = (win) => {
    const b = el('button', { className: 'add-person', textContent: '+ Ajouter', title: 'Ajouter une personne oubliée : elle devient la personne qui parle' });
    b.addEventListener('click', () => addPerson(win));
    return b;
  };
  $('rec-speakers').replaceChildren(...buttons(), add(window));
  if (pip) pip.document.getElementById('pip-speakers').replaceChildren(...buttons(), add(pip));
}
const pickSpeaker = (name) => { if (!rec) return; rec.clickedAt = Date.now(); changeSpeaker(rec.speaker === name ? '' : name); renderSpeakers(); };

/** Personne oubliée en cours de réunion : ajoutée aux participants (pas au groupe enregistré) et désignée. */
function addPerson(win) {
  if (!rec) return;
  const doc = win.document;
  const container = doc.getElementById('pip-speakers') || doc.getElementById('rec-speakers');
  const input = doc.createElement('input');
  input.className = 'add-person-input';
  input.placeholder = 'Prénom…';
  let done = false;
  const commit = async () => {
    if (done) return; done = true;
    const name = input.value.trim();
    if (name && rec) {
      if (!people().includes(name)) {
        await saveSettings({ people: [state.settings.people.trim(), name].filter(Boolean).join('\n') });
        $('people').value = state.settings.people; peopleUi.render();
        renderGroups();
      }
      if (rec.speaker !== name) changeSpeaker(name);
    }
    renderSpeakers();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape') { done = true; renderSpeakers(); } });
  input.addEventListener('blur', commit);
  const addBtn = container.querySelector('.add-person');
  if (addBtn) addBtn.replaceWith(input); else container.append(input);
  input.focus();
}

// ---------- Fenêtre flottante ----------
// Les boutons « qui parle » dans une fenêtre Picture-in-Picture : toujours au premier plan, hors de
// l'onglet, donc absente d'un partage d'onglet ou de fenêtre. Touches 1 à 9 : la personne ; 0 : personne.

let pip = null;
async function openFloating() {
  if (!rec) return;
  if (pip) { pip.focus(); return; }
  try {
    pip = await documentPictureInPicture.requestWindow({ width: 280, height: Math.min(520, 150 + people().length * 44) });
  } catch (e) {
    showError(`Fenêtre flottante indisponible : ${e.message}`);
    return;
  }
  const doc = pip.document;
  doc.title = 'Mia — qui parle ?';
  for (const link of document.querySelectorAll('link[rel=stylesheet]')) doc.head.append(Object.assign(doc.createElement('link'), { rel: 'stylesheet', href: link.href }));
  doc.body.className = 'pip';
  const pause = doc.createElement('button');
  pause.id = 'pip-pause';
  pause.addEventListener('click', () => $('rec-pause').click());
  doc.body.append(
    Object.assign(doc.createElement('div'), { className: 'row pip-head', innerHTML: '<span class="dot"></span><strong id="pip-clock"></strong><span class="spacer"></span>' }),
    Object.assign(doc.createElement('div'), { id: 'pip-speakers' }),
    Object.assign(doc.createElement('p'), { className: 'hint', textContent: 'Cliquez sur la personne qui parle (touches 1 à 9, 0 : personne).' }));
  doc.querySelector('.pip-head').append(pause);
  doc.addEventListener('keydown', (e) => {
    if (!rec || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '0') pickSpeaker(rec.speaker);
    const name = people()[Number(e.key) - 1];
    if (/^[1-9]$/.test(e.key) && name) pickSpeaker(name);
  });
  pip.addEventListener('pagehide', () => { pip = null; $('rec-float').textContent = '↗ Fenêtre flottante'; });
  $('rec-float').textContent = '↗ Fenêtre flottante ouverte';
  renderSpeakers();
  renderFloatingState();
}
function renderFloatingState() {
  if (!pip || !rec) return;
  pip.document.body.classList.toggle('paused', rec.paused);
  pip.document.getElementById('pip-pause').textContent = rec.paused ? 'Reprendre' : 'Pause';
  pip.document.getElementById('pip-clock').textContent = $('rec-clock').textContent;
}
const closeFloating = () => { pip?.close(); pip = null; };
$('rec-float').hidden = !('documentPictureInPicture' in window);
$('rec-float').addEventListener('click', openFloating);

// ---------- Mia pendant la réunion : questions à voix haute, recherches proposées ----------
// Deux interrupteurs propres à chaque transcription (session.ask, session.leads), décochés au départ, modifiables pendant.
// « Mia, … » dans la transcription en direct : la question part au chat de Mia (panneau) avec les 10 dernières
// minutes ; en mode voix, la réponse revient ici et son début est lu par une voix locale. Ce qui est capté
// pendant que Mia parle (et juste après) est attribué à « Mia » et ne déclenche rien.
const ASK_NAMES = () => (state.mia?.todoTriggers || 'Mia').split(',').map((n) => n.trim()).filter(Boolean);
const askOn = (session) => !!(session?.ask && session.transcriber);

const askSetting = () => (state.mia?.meetingAsk?.mode === 'chat' ? 'chat' : 'voice');

function setupAsk(session) {
  session.askMode = session.askSetting = askSetting();
  session.ttsUntil = 0;
  session.awaitAsk = null;
  Object.assign(session, { ask: $('opt-ask').checked, leads: $('opt-leads').checked, leadsFrom: 0, leadsAt: 0, leadsSeen: [], leadsShown: [], leadsRun: null });
  $('live-ask').checked = session.ask;
  $('live-leads').checked = session.leads;
  $('rec-ask').hidden = !session.transcriber; // en différé, rien n'est transcrit pendant la réunion
  paintAskMode(session);
  askHint(session);
  paintLeads(session);
}
/** Ce que Mia fait en ce moment dans cette réunion, tant qu'aucune question n'a été posée. */
function askHint(session) {
  const name = ASK_NAMES()[0] || 'Mia';
  $('rec-ask-status').title = '';
  $('rec-ask-status').textContent = session.ask ? `Dites « ${name}, … » pour poser une question.` : session.leads ? 'Mia suit la discussion et proposera des recherches ici.' : '';
}
function paintAskMode(session) {
  $('rec-ask-mode').hidden = !session.ask;
  $('rec-ask-mode').textContent = session.askMode === 'voice' ? 'Réponse à voix haute' : 'Réponse dans le chat';
}
function setAskMode(session, mode) {
  session.askMode = mode;
  if (mode === 'chat') session.voice?.stop();
  paintAskMode(session);
}
$('rec-ask-mode').addEventListener('click', () => { if (rec) setAskMode(rec, rec.askMode === 'voice' ? 'chat' : 'voice'); });
/** « Réponse par défaut » changée dans les réglages pendant la réunion : suivie aussitôt. Un autre réglage ne touche pas au choix fait ici. */
function followAskSetting(session) {
  const mode = askSetting();
  if (session.askSetting === mode) return;
  session.askSetting = mode;
  setAskMode(session, mode);
}

$('live-ask').addEventListener('change', (e) => {
  if (!rec) return;
  rec.ask = e.target.checked;
  rec.awaitAsk = null;
  if (rec.ask) needChat(); else rec.voice?.stop();
  paintAskMode(rec); askHint(rec);
});
$('live-leads').addEventListener('change', (e) => {
  if (!rec) return;
  rec.leads = e.target.checked;
  if (rec.leads) { rec.leadsAt = 0; lookForLeads(rec); } else stopLeads(rec);
  askHint(rec);
});
/** Les réponses s'affichent dans le chat : le panneau s'ouvre, dans le geste du clic (inutile dans la conversation de la réunion). */
function needChat() { if (!DOCK) openSidePanel(windowId); }

function stopLeads(session) {
  session.leadsRun?.abort();
  session.leadsRun = null;
  session.leadsShown = [];
  paintLeads(session);
}
/** Lit ce qui vient de se dire, s'il y en a assez, et propose au plus deux recherches. Une panne n'arrête rien. */
async function lookForLeads(session) {
  const { segments } = session.meeting;
  if (!session.leads || !session.transcriber || session.stopping || session.leadsRun || !leadsDue(segments, { from: session.leadsFrom, at: session.leadsAt })) return;
  const run = session.leadsRun = new AbortController();
  const from = session.leadsFrom;
  const count = segments.length;
  session.leadsAt = Date.now();
  try {
    const found = await findLeads(state.mia, segments.slice(0, count), { from, seen: session.leadsSeen, signal: run.signal });
    if (session.leadsRun !== run || rec !== session) return;
    session.leadsFrom = count;
    session.leadsSeen.push(...found);
    session.leadsShown = [...found, ...session.leadsShown].slice(0, LEADS_SHOWN);
    paintLeads(session);
  } catch (e) {
    if (session.leadsRun === run && rec === session) $('rec-ask-status').textContent = `Recherches à proposer : ${e.message} Nouvel essai dans quelques minutes.`;
  } finally { if (session.leadsRun === run) session.leadsRun = null; }
}
function paintLeads(session) {
  const box = $('rec-leads');
  box.hidden = !session.leadsShown.length;
  box.replaceChildren(...session.leadsShown.map((lead) => {
    const drop = () => { session.leadsShown = session.leadsShown.filter((l) => l !== lead); paintLeads(session); };
    const go = el('button', { type: 'button', className: 'go', title: lead.question }, icon('search'), el('span', { textContent: lead.label }));
    const no = el('button', { type: 'button', className: 'no', title: 'Écarter' }, icon('x'));
    no.setAttribute('aria-label', `Écarter : ${lead.label}`);
    go.addEventListener('click', () => { drop(); needChat(); toChat(session, leadRequest(lead), lead.question); $('rec-ask-status').textContent = `Recherche lancée : ${lead.label}`; });
    no.addEventListener('click', drop);
    return el('span', { className: 'lead' }, go, no);
  }));
}

function onLiveSegment(meeting, seg) {
  const session = rec;
  lookForLeads(session);
  if (!askOn(session)) return;
  // La voix de Mia repasse dans le micro : on la reconnaît à l'heure, sans la traiter comme une question.
  if (Date.now() < session.ttsUntil) { if (!seg.speaker) seg.speaker = 'Mia'; return; }
  let found = parseAsk(seg.text, ASK_NAMES());
  const waiting = session.awaitAsk && Date.now() - session.awaitAsk.at < 12000 ? session.awaitAsk : null;
  session.awaitAsk = null;
  if (!found && waiting) found = { kind: 'ask', question: `${waiting.question} ${seg.text}`.trim() };
  if (!found) return;
  if (found.kind === 'name') { session.awaitAsk = { at: Date.now(), question: found.question }; return; }
  if (found.kind === 'todo') {
    $('rec-ask-status').textContent = `Tâche notée pour le compte rendu : « ${found.question} »`;
    if (session.askMode === 'voice') say(session, 'C’est noté.');
    return;
  }
  ask(session, meeting, found.question);
}

function ask(session, meeting, question) {
  const voice = session.askMode === 'voice';
  const requestId = crypto.randomUUID();
  session.askRequest = requestId;
  $('rec-ask-status').textContent = `Question envoyée à Mia : « ${question} »`;
  return toChat(session, askPrompt(question, { voice }), question, voice ? { meetingId: meeting.id, requestId } : null);
}
/** Envoie une demande au chat (`shown` : ce qu'affiche la bulle, sans la consigne) : dans la conversation de la réunion si l'enregistreur y est intégré, sinon dans une à part. */
async function toChat(session, text, shown, voiceReply = null) {
  const { meeting } = session;
  // Le chat qui contient ce bloc y joint lui-même ce qui s'est dit depuis la demande précédente (dockAsk).
  if (DOCK) { parent.postMessage({ type: 'mia:dock-ask', text, shown, voiceReply }, location.origin); return; }
  if (!meeting.askConvId) { meeting.askConvId = crypto.randomUUID(); persist(); } // champ facultatif
  // Première question de la réunion : nouvelle conversation (même après un rechargement de cette page).
  const first = !(await allConversations().catch(() => [])).some((c) => c.id === meeting.askConvId);
  await chrome.storage.session.set({ pending: {
    id: crypto.randomUUID(), mode: 'global', autoSend: true,
    ...(first ? { fresh: true, newConv: { id: meeting.askConvId, title: `Questions — ${label(meeting)}` } } : { convId: meeting.askConvId }),
    text, shown,
    attachments: [{ kind: 'text', name: 'Transcription des 10 dernières minutes', text: recentTranscript(meeting.segments, session.samples / RATE, 10) || '(rien de transcrit pour l’instant)' }],
    ...(voiceReply ? { voiceReply } : {}),
    ...(windowId !== null ? { windowId } : {}),
  } });
  // Panneau fermé : Mia ouvre une fenêtre compagne pour répondre.
  chrome.runtime.sendMessage({ type: 'mia:ensure-panel', windowId }).catch(() => {});
}

/** Lit un texte avec la voix de Mia (voix du système, Piper ou Kokoro : toujours sur l'ordinateur). */
function say(session, text) {
  session.voice?.stop();
  session.ttsUntil = Number.POSITIVE_INFINITY;
  session.voice = speakText(text, state.mia, {
    onEnd: () => { if (rec === session) session.ttsUntil = Date.now() + 2500; },
    onError: (message) => { if (message) $('rec-ask-status').textContent = message; },
  });
  return true;
}
// Chrome charge la liste des voix après coup.
globalThis.speechSynthesis?.addEventListener?.('voiceschanged', () => {});

chrome.storage.onChanged.addListener((changes, area) => {
  const r = area === 'session' && changes.voiceReply?.newValue;
  if (!r || !rec || rec.meeting.id !== r.meetingId || rec.askRequest !== r.requestId) return;
  const text = speakable(r.text);
  if (!text) { $('rec-ask-status').textContent = 'Mia n’a pas pu répondre : voir le chat.'; return; }
  $('rec-ask-status').textContent = `Mia : ${text}`;
  $('rec-ask-status').title = text;
  if (rec.askMode === 'voice') say(rec, text);
});

function renderLive() {
  const box = $('rec-transcript');
  const rows = rec.meeting.segments.slice(-60).map((seg) => segmentRow(rec.meeting, seg, false));
  if (!rec.transcriber) rows.push(el('p', { className: 'pending', textContent: `${rec.stored} prise(s) de parole enregistrée(s). La transcription se fera à la fin de la réunion.` }));
  else if (rec.waiting) rows.push(el('p', { className: 'pending', textContent: `Transcription en cours (${rec.waiting})…` }));
  else if (!rows.length) rows.push(el('p', { className: 'pending', textContent: 'La transcription apparaît ici au fil des prises de parole.' }));
  box.replaceChildren(...rows);
  box.scrollTop = box.scrollHeight;
  const fresh = rec.meeting.segments.length - rec.copied;
  $('live-copy-new').disabled = !fresh;
  $('live-copy-new').textContent = fresh ? `Copier la suite (${fresh})` : 'Copier la suite';
  $('live-copy-all').disabled = !rec.meeting.segments.length;
}

$('live-copy-new').addEventListener('click', () => {
  if (!rec) return;
  const part = rec.meeting.segments.slice(rec.copied);
  rec.copied = rec.meeting.segments.length;
  copy(transcriptText(part, { times: state.settings.times }), $('live-copied'));
  renderLive();
});
$('live-copy-all').addEventListener('click', () => {
  if (!rec) return;
  rec.copied = rec.meeting.segments.length;
  copy(fullText(rec.meeting), $('live-copied'));
  renderLive();
});

/**
 * Changement de personne. On clique souvent une ou deux secondes après le début de la nouvelle prise de
 * parole : si une pause récente existe, c'est là que passe la frontière, pour ne pas couper un mot en
 * deux ni attribuer le début de la phrase à la personne précédente.
 */
function changeSpeaker(next, src = 'click') {
  const c = rec.chunk;
  const teams = src === 'teams' && !!next;
  if (c.silence >= 3) {
    flushChunk(); // la personne précédente a fini sa phrase
  } else if (c.frames.length && !c.gap && c.frames.length <= 30) {
    c.speaker = next; c.teams = teams; // la prise de parole vient de commencer : elle revient à la nouvelle personne
  } else if (c.gap > 1 && c.frames.length - c.gap <= 30) {
    const cut = c.gap - 1; // une trame de silence sert d'amorce
    const tail = { frames: c.frames.slice(cut), speech: c.speech - c.speechAtGap, silence: c.silence, chunkT: c.chunkT + cut * FRAME_SEC, speaker: next, teams, gap: 0, speechAtGap: 0 };
    c.frames = c.frames.slice(0, cut);
    c.speech = c.speechAtGap;
    flushChunk();
    rec.chunk = tail;
  } else {
    flushChunk();
  }
  rec.speaker = next;
  rec.speakerSrc = next ? src : '';
  // La prochaine prise de parole de la personne cliquée servira à apprendre sa voix (Teams : voir drain).
  rec.pendingClick = src === 'click' ? next : '';
}

/** Teams désigne la personne qui parle : participant ajouté au besoin, puis comme un clic. */
async function teamsSpeaker(session, raw) {
  if (rec !== session || session.paused || !session.teams) return;
  // Un clic récent sur un bouton « qui parle » prime sur Teams pendant 5 s.
  if (session.speakerSrc === 'click' && Date.now() - (session.clickedAt || 0) < 5000) return;
  if (!raw) { if (session.speakerSrc === 'teams') { changeSpeaker('', 'teams'); renderSpeakers(); } return; }
  const { name, known } = resolveTeamsName(raw, {
    people: people(), userName: state.settings.userName, dir: directory(), shorten: state.settings.firstNames !== false, voiceNames: await voiceNames(),
  });
  if (!name || rec !== session) return;
  if (!known && !people().some((n) => sameName(n, name))) await addParticipant(name, session.meeting);
  if (session.speaker !== name) { changeSpeaker(name, 'teams'); renderSpeakers(); }
}

/**
 * Ligne « Qui parle via Teams » de l'enregistreur : affichée tant que la fonction est cochée (ou que
 * la lecture tourne). Son interrupteur démarre ou arrête la lecture de Teams en pleine réunion ; les passages déjà
 * rangés gardent leur attribution.
 */
function paintTeamsRow(session) {
  const row = $('rec-teams-row');
  row.hidden = !((state.mia?.experimental?.teamsSpeaker && state.mia?.services?.m365?.enabled) || session?.teams);
  $('rec-teams-on').checked = !!session?.teams;
  if (!session?.teams) $('rec-teams').textContent = 'Désactivé : vos clics et les voix décident';
}

function startTeamsWatch(session) {
  if (session.teams) return;
  $('rec-teams').textContent = 'Recherche de la réunion…';
  session.teams = watchTeams({
    onSpeaker: (raw) => teamsSpeaker(session, raw),
    onState: ({ tab, call, speakers, via }) => {
      if (rec !== session || !session.teams) return;
      $('rec-teams').textContent = !tab ? 'Aucun onglet Teams ouvert (la réunion doit être dans Teams web)'
        : !call ? 'Pas de réunion en cours dans l’onglet Teams'
          : speakers.length === 1 ? `${cleanTeamsName(speakers[0])} parle${via === 'captions' ? ' (sous-titres)' : ''}`
            : speakers.length > 1 ? `${speakers.length} personnes parlent, la voix décide` : 'Réunion suivie';
    },
  });
  paintTeamsRow(session);
}

/** Arrête la lecture de Teams : la personne qu'elle avait désignée est rendue aux voix. */
function stopTeamsWatch(session) {
  session.teams?.stop();
  session.teams = null;
  if (rec === session && session.speakerSrc === 'teams') { changeSpeaker('', 'teams'); renderSpeakers(); }
  paintTeamsRow(session);
}

$('rec-teams-on').addEventListener('change', (e) => {
  if (!rec) return;
  if (e.target.checked) startTeamsWatch(rec); else stopTeamsWatch(rec);
});

/** L'ordinateur refuse d'enregistrer (disque plein, base en erreur) : dit tout de suite, dans la page et par une notification. */
let storageWarned = 0;
function storageFailed(error) {
  const full = error?.name === 'QuotaExceededError';
  const text = `${full ? 'Plus de place sur le disque' : `Écriture impossible (${error?.message || error})`} : ${rec ? 'ce qui se dit n’est plus enregistré. Libérez de l’espace, Mia réessaie toute seule.' : 'la dernière modification n’est pas enregistrée.'}`;
  showError(text);
  if (rec) $('rec-status').textContent = text;
  if (Date.now() - storageWarned < 60000) return;
  storageWarned = Date.now();
  alertUser('Enregistrement en danger', text);
}
const alertUser = (title, message) => chrome.notifications?.create(`rec-alert:${Date.now()}`, { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), requireInteraction: true, title, message }, () => void chrome.runtime.lastError);
/** Range une prise de parole ; en échec, elle reste en mémoire et repart avec la suivante. Rend vrai si tout est rangé. */
async function storeChunks(session) {
  while (session.unsaved.length) {
    try { await chunks('readwrite', (s) => s.add(session.unsaved[0])); } catch (e) { storageFailed(e); return false; }
    session.unsaved.shift();
    if (storageWarned && !session.unsaved.length) { storageWarned = 0; showError(''); if (rec === session) $('rec-status').textContent = 'Son de nouveau enregistré.'; }
  }
  return true;
}
/**
 * File des écritures du son : une à la fois, dans l'ordre des prises de parole, sans passer par la file de transcription
 * (qui peut attendre le moteur longtemps). Rend vrai si tout ce qui a été capté jusque-là est sur le disque.
 */
function saveAudio(session) {
  session.saving = session.saving.then(() => storeChunks(session));
  return session.saving;
}

/** Le moteur a lâché, ou ne répond plus, en cours de réunion : on continue d'enregistrer, la transcription se fera après. */
function degrade(session, error) {
  if (!session.transcriber) return;
  session.transcriber.close();
  session.transcriber = null;
  session.failed = error;
  session.waiting = 0;
  if (error.aborted) return; // arrêt demandé : dit par stopRecording
  if (rec === session) $('rec-status').textContent = `Transcription indisponible (${error.message}) : ${session.stopping ? 'le son est conservé, la réunion reste à transcrire.' : "l'enregistrement continue, le son est conservé."}`;
}

/** Range ce qui a été capté depuis la dernière coupure, et le transcrit si le direct est actif. */
function flushChunk() {
  const { frames, speech, chunkT, speaker, teams } = rec.chunk;
  rec.chunk = { frames: [], speech: 0, silence: 0, chunkT: 0, speaker: '', teams: false, gap: 0, speechAtGap: 0 };
  if (speech < 3) return; // moins de 300 ms de voix : bruit
  const clicked = !!speaker && rec.pendingClick === speaker;
  if (clicked) rec.pendingClick = '';
  const samples = new Float32Array(frames.reduce((n, f) => n + f.length, 0));
  let offset = 0;
  for (const f of frames) { samples.set(f, offset); offset += f.length; }
  const session = rec;
  const { meeting } = session;
  session.unsaved.push({ meetingId: meeting.id, t: Math.round(chunkT), speaker, clicked, ...(teams && speaker ? { teams: true } : {}), wav: encodeWav(samples, RATE) });
  session.stored++;
  if (session.transcriber) session.waiting++; // en attente de transcription, jusqu'à ce que `drain` l'ait rendue
  renderLive();
  // Le son d'abord, tout de suite ; la transcription suit dans sa file, un morceau à la fois et dans l'ordre.
  const saved = saveAudio(session);
  session.queue = session.queue.then(async () => {
    // Pas rangée (disque plein) : elle reste en mémoire et repart, son comme transcription, avec la suivante.
    if (await saved) {
      try {
        const { transcriber } = session;
        if (!transcriber) return; // différé, ou moteur en panne : le son attend
        await transcriber.ready;
        // Le son étant rangé sans attendre, un passage peut transcrire plusieurs prises de parole : le compteur suit chacune.
        await drain(meeting, transcriber, () => { session.waiting = Math.max(0, session.waiting - 1); if (rec === session) { renderLive(); paintTab(); } });
      } catch (e) {
        degrade(session, e);
      }
    }
    if (rec === session) renderLive();
  });
}

/**
 * Après « Terminer » : attend la fin de la transcription en direct en montrant où elle en est (« 3 sur 12 », temps écoulé).
 * L'attente est bornée par la garde du moteur, resserrée : un moteur muet laisse la réunion « à transcrire », son gardé.
 */
async function finishLive(session) {
  const total = session.waiting; // prises de parole encore à transcrire
  const since = Date.now();
  const tell = () => {
    if (rec !== session || !session.transcriber) return; // moteur abandonné : le message qui le dit reste affiché
    $('rec-status').textContent = `Fin de la transcription : ${session.engineReady ? `${total - session.waiting} sur ${total}` : 'démarrage du moteur'} · ${clock((Date.now() - since) / 1000)}`;
  };
  let tick = 0;
  if (session.transcriber && total) {
    session.finishing = total; paintTab(); // l'onglet passe du point rouge à l'avancement
    session.transcriber.hurry(); tell(); tick = setInterval(tell, 1000);
    // La réunion est finie : « Pause » et « Terminer » laissent la place à l'arrêt de la transcription.
    $('rec-pause').hidden = $('rec-stop').hidden = true;
    $('rec-abort').hidden = false;
  }
  await session.queue;
  clearInterval(tick);
  $('rec-pause').hidden = $('rec-stop').hidden = false;
  $('rec-abort').hidden = true;
}

function onFrame(frame) {
  if (!rec || rec.paused) return;
  rec.samples += frame.length;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  const rms = Math.sqrt(sum / frame.length);
  // Le seuil de voix suit le bruit de fond de la salle.
  rec.noise = rms < rec.noise ? rms : rec.noise + (rms - rec.noise) * 0.002;
  const voiced = rms > Math.max(0.0025, rec.noise * 3);
  $('rec-level').style.width = `${Math.min(100, Math.round(rms * 600))}%`;
  $('rec-clock').textContent = clock(rec.samples / RATE);
  if (pip) pip.document.getElementById('pip-clock').textContent = $('rec-clock').textContent;

  const c = rec.chunk;
  if (!c.frames.length) {
    // Le silence d'avant la prise de parole n'est pas transcrit ; on garde 100 ms d'amorce.
    if (!voiced) { rec.preRoll = frame; return; }
    c.chunkT = (rec.samples - frame.length) / RATE;
    c.speaker = rec.speaker;
    c.teams = rec.speakerSrc === 'teams';
    if (rec.preRoll) c.frames.push(rec.preRoll);
  }
  c.frames.push(frame);
  if (voiced) {
    // Reprise après une pause d'au moins 300 ms : frontière possible entre deux personnes.
    if (c.silence >= 3) { c.gap = c.frames.length - 1; c.speechAtGap = c.speech; }
    c.speech++; c.silence = 0;
  } else c.silence++;
  const length = c.frames.length * FRAME_SEC;
  // Coupure à la fin d'une phrase (1,5 s de silence), à la première respiration après 12 s, ou à 28 s.
  if (c.silence >= 15 || (length >= 12 && c.silence >= 4) || length >= 28) { rec.preRoll = null; flushChunk(); }
}

// Bloc intégré à la conversation d'une réunion (?dock=<id de la conversation>) : la réunion enregistrée porte cet identifiant.
const DOCK = new URLSearchParams(location.search).get('dock') || '';
const recLock = (id) => `mia-rec:${id}`;
let starting = false; // un second clic pendant la demande du micro lancerait deux captures mêlées
async function startRecording() {
  if (starting || rec) return;
  starting = true;
  $('rec-start').disabled = true;
  try { await openRecording(); } catch (e) { showError(e.message); } finally { starting = false; $('rec-start').disabled = false; }
}
const askMic = (withTab) => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: withTab, noiseSuppression: true, autoGainControl: true } });
/** Micro perdu en pleine réunion (casque débranché, veille) : Mia le dit et reprend avec le micro disponible. */
function watchMic(session, stream, withTab) {
  const [track] = stream.getAudioTracks();
  let quiet = 0;
  track.addEventListener('mute', () => { quiet = setTimeout(() => { if (rec === session) { $('rec-status').textContent = 'Le micro ne capte plus rien : vérifiez-le.'; alertUser('Micro muet', 'Le micro de la réunion ne capte plus rien depuis 10 secondes.'); } }, 10000); });
  track.addEventListener('unmute', () => clearTimeout(quiet));
  track.addEventListener('ended', async () => {
    clearTimeout(quiet);
    if (rec !== session || session.stopping) return;
    try {
      const again = await askMic(withTab);
      if (rec !== session || session.stopping) { again.getTracks().forEach((t) => t.stop()); return; }
      session.ctx.createMediaStreamSource(new MediaStream(again.getAudioTracks())).connect(session.node);
      session.streams.push(again);
      watchMic(session, again, withTab);
      $('rec-status').textContent = 'Micro débranché : l’enregistrement continue avec le micro disponible.';
      alertUser('Changement de micro', 'Le micro s’est coupé pendant la réunion. L’enregistrement continue avec le micro disponible.');
    } catch {
      if (withTab) {
        $('rec-status').textContent = 'Micro perdu : seul le son de l’onglet est enregistré.';
        alertUser('Micro perdu', 'Votre voix n’est plus enregistrée, seul le son de l’onglet l’est. Rebranchez un micro, puis relancez l’enregistrement.');
      } else {
        alertUser('Enregistrement arrêté', 'Le micro s’est coupé et aucun autre n’est disponible. Ce qui a été dit jusque-là est gardé.');
        await stopRecording();
        showError('Le micro s’est coupé pendant la réunion : la suite n’a pas été enregistrée.');
      }
    }
  });
}
async function openRecording() {
  showError('');
  const streams = [];
  let mic;
  const withTab = state.settings.tab;
  try {
    if (withTab) {
      // Le navigateur demande quel onglet ou écran partager ; seul son audio est utilisé.
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      if (!display.getAudioTracks().length) {
        display.getTracks().forEach((t) => t.stop());
        throw new Error("Aucun son partagé : choisissez un onglet et cochez « Partager aussi l'audio de l'onglet ».");
      }
      streams.push(display);
    }
    mic = await askMic(withTab);
    streams.push(mic);
  } catch (e) {
    streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    showError(e.name === 'NotAllowedError' ? "Micro ou partage refusé : autorisez le micro pour Mia (icône à gauche de la barre d'adresse), puis réessayez." : e.message);
    return;
  }
  let ctx; let node;
  try {
    ctx = new AudioContext({ sampleRate: RATE });
    await ctx.audioWorklet.addModule('pcm-worklet.js');
    node = new AudioWorkletNode(ctx, 'pcm-frames', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    for (const s of streams) ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(node);
  } catch (e) {
    // La capture n'a pas pu démarrer : le micro (et l'onglet partagé) ne restent pas ouverts ; l'erreur est affichée par startRecording.
    streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    ctx?.close().catch(() => {});
    throw e;
  }

  const combo = defaultCombo();
  const meeting = { id: crypto.randomUUID(), ...(DOCK ? { convId: DOCK } : {}), title: $('rec-title').value.trim(), startedAt: Date.now(), durationSec: 0, segments: [], people: state.settings.people, status: 'recording', model: combo.model, language: combo.language };
  // Aucun participant indiqué (vous mis à part) : reconnaissance parmi toutes les voix pour toute la réunion (champ facultatif).
  if (state.settings.voicesAll !== false && !people().some((n) => !sameName(n, state.settings.userName))) meeting.openVoices = true;
  rec = {
    meeting, ctx, node, streams, speaker: '', speakerSrc: '', pendingClick: '', paused: false, samples: 0, noise: 0.01, preRoll: null,
    chunk: { frames: [], speech: 0, silence: 0, chunkT: 0, speaker: '', teams: false, gap: 0, speechAtGap: 0 },
    queue: Promise.resolve(), saving: Promise.resolve(true), unsaved: [], waiting: 0, stored: 0, copied: 0, failed: null, stopping: false, engineReady: false,
    // En différé, le moteur n'est lancé qu'à la fin : rien ne tourne pendant la réunion.
    transcriber: state.settings.deferred ? null : startTranscriber(engineSettings(combo), (status) => { $('rec-status').textContent = status; }),
  };
  const session = rec;
  $('rec-status').textContent = session.transcriber ? 'Préparation de la transcription…' : 'Transcription à la fin de la réunion';
  session.transcriber?.ready.then(
    (info) => { session.engineReady = true; if (rec === session && session.transcriber && !session.stopping) $('rec-status').textContent = info; },
    (e) => { degrade(session, e); if (rec === session) renderLive(); },
  );
  node.port.onmessage = (e) => onFrame(e.data);
  // Si le partage d'onglet est arrêté depuis le navigateur, la réunion est terminée.
  if (withTab) streams[0].getTracks().forEach((t) => t.addEventListener('ended', () => { if (rec === session && !session.stopping) stopRecording(); }));
  watchMic(session, mic, withTab);
  state.meetings.unshift(meeting);
  // Verrou tenu pendant l'enregistrement : un autre enregistreur qui s'ouvre sait que cette réunion n'est pas interrompue.
  navigator.locks.request(recLock(meeting.id), () => new Promise((done) => { session.unlock = done; }));
  await persist();
  setupAsk(session);
  if ((state.mia?.experimental?.teamsSpeaker && state.mia?.services?.m365?.enabled)) startTeamsWatch(session); else paintTeamsRow(session);
  $('rec-idle').hidden = true;
  $('rec-live').hidden = false;
  $('rec-live').classList.remove('paused');
  $('rec-pause').textContent = 'Pause';
  paintTab();
  renderSpeakers();
  renderLive();
  renderMeetings();
}

async function stopRecording() {
  const session = rec;
  if (!session || session.stopping) return;
  session.stopping = true;
  session.voice?.stop();
  session.teams?.stop();
  session.teams = null;
  $('rec-teams-row').hidden = true;
  stopLeads(session);
  $('rec-ask').hidden = true;
  $('opt-ask').checked = $('opt-leads').checked = false; // la prochaine transcription se règle à part
  $('rec-stop').disabled = true;
  if (session.transcriber) $('rec-status').textContent = 'Fin de la transcription…';
  flushChunk();
  session.node.port.onmessage = null;
  session.streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
  await session.ctx.close().catch(() => {});
  await finishLive(session);
  if (session.unsaved.length) await saveAudio(session);
  session.transcriber?.close();
  const { meeting } = session;
  const remaining = (await pendingKeys(meeting.id).catch(() => [])).length;
  meeting.status = remaining ? 'pending' : 'done';
  meeting.durationSec = Math.round(session.samples / RATE);
  session.unlock?.();
  rec = null;
  closeFloating();
  paintTab();
  $('rec-stop').disabled = false;
  $('rec-live').hidden = true;
  $('rec-idle').hidden = false;
  $('rec-title').value = '';
  if (session.unsaved.length) {
    // Toujours pas de place : le son en mémoire se télécharge, plutôt que d'être perdu avec la page.
    const lost = session.unsaved;
    await persist();
    showError(`${lost.length} prise(s) de parole n'ont pas pu être enregistrées sur cet ordinateur. Ne fermez pas cette page : `);
    const save = el('button', { type: 'button', className: 'small', textContent: 'Télécharger leur son' });
    save.addEventListener('click', () => { for (const [i, c] of lost.entries()) { const a = el('a', { href: URL.createObjectURL(new Blob([c.wav], { type: 'audio/wav' })), download: `${meeting.title || 'reunion'}-${i + 1}.wav` }); a.click(); } });
    $('rec-error').append(save);
    renderMeetings();
    return;
  }
  if (!meeting.segments.length && !remaining) {
    await dropChunks(meeting.id).catch(() => {});
    state.meetings = state.meetings.filter((m) => m.id !== meeting.id);
    await persist();
    showError("Aucune parole n'a été captée : vérifiez le micro choisi dans le navigateur.");
    renderMeetings();
    return;
  }
  await persist();
  afterTranscription(meeting);
  const stopped = session.failed?.aborted && remaining;
  if (stopped) stoppedHere.add(meeting.id);
  showMeeting(meeting.id, true);
  if (stopped) await sayAborted(meeting);
  else if (session.failed && !session.failed.aborted) {
    $('view-status').textContent = `La transcription s'est interrompue (${session.failed.message}). Tout le son est conservé sur cet ordinateur : ${session.failed.silent ? 'cliquez sur « Transcrire » pour réessayer' : "corrigez l'installation (réglages), puis cliquez sur « Transcrire »"}.`;
    $('view-status').className = 'error';
  } else if (remaining) await transcribeMeeting(meeting);
}

$('rec-start').addEventListener('click', () => {
  // Questions à Mia : le panneau doit être ouvert pour y répondre ; on l'ouvre dans le geste du clic.
  if ($('opt-ask').checked) needChat();
  startRecording();
});
$('rec-stop').addEventListener('click', stopRecording);
$('rec-abort').addEventListener('click', () => rec?.transcriber?.abort());
$('rec-pause').addEventListener('click', () => {
  if (!rec) return;
  if (!rec.paused) flushChunk();
  rec.paused = !rec.paused;
  $('rec-live').classList.toggle('paused', rec.paused);
  $('rec-pause').textContent = rec.paused ? 'Reprendre' : 'Pause';
  renderFloatingState();
  paintTab();
});
// Cadre retiré de sa page (autre conversation) : l'onglet, qui reste, reprend son icône et son titre.
window.addEventListener('pagehide', () => { tabMark.show(null); if (tabKept) keepTab(false); });
window.addEventListener('beforeunload', (e) => { if (rec) { e.preventDefault(); e.returnValue = ''; } });

// ---------- Réglages ----------

/** Corrige un prénom partout : voix apprise, participants, votre prénom et transcriptions déjà faites. */
async function renameEverywhere(from) {
  const voices = await getVoices();
  const to = (prompt(`Nouveau nom pour « ${from} » (voix apprise, liste des participants et transcriptions) :`, from) || '').trim();
  if (!to || to === from) return;
  if (voices[to] && !confirm(`« ${to} » a déjà une voix apprise : fusionner les deux voix sous « ${to} » ?`)) return;
  await renameVoice(from, to);
  // Les séparateurs de chaque liste (retours à la ligne, virgules) sont gardés ; une fusion ne laisse pas deux fois le même prénom.
  const fix = (text) => [...new Set(text.split(/([\n,;])/).map((t) => (t.trim() === from ? t.replace(from, to) : t)).join('').split('\n'))].join('\n');
  await saveSettings({ people: fix(state.settings.people), groups: state.settings.groups.map((g) => ({ ...g, people: fix(g.people) })), ...(state.settings.userName.trim() === from ? { userName: to } : {}) });
  $('people').value = state.settings.people; peopleUi.render();
  renderGroups();
  for (const m of state.meetings) for (const seg of m.segments) if (seg.speaker === from) seg.speaker = to;
  await persist();
  if (rec) renderSpeakers();
  showMeeting(state.shownId);
}

const CHECKS = [['opt-tab', 'tab'], ['opt-deferred', 'deferred'], ['opt-voices', 'voices'], ['opt-times', 'times']];
const FIELDS = [['people', 'people']];

// Participants en pastilles ; la zone de texte cachée #people reste la valeur de référence.
const peopleUi = mountPeople({ box: $('people-chips'), field: $('people'), shorten: () => state.settings.firstNames, nicknames: () => state.settings.nicknames, suggest: knownFullNames, remember: (full, nick) => { rememberPerson(full, nick).catch(() => {}); } });
const viewPeopleUi = mountPeople({ box: $('view-people-chips'), field: $('view-people'), shorten: () => state.settings.firstNames, nicknames: () => state.settings.nicknames, suggest: knownFullNames, remember: (full, nick) => { rememberPerson(full, nick).catch(() => {}); } });
const voiceNames = async () => Object.keys(await getVoices());
// Prénom, prénoms seulement, diminutifs et durée du son se règlent dans les réglages de Mia (onglet Transcription) :
// l'enregistreur les relit à chaque changement, sans toucher au reste de ses réglages.
const SHARED = ['userName', 'firstNames', 'nicknames', 'keepAudioDays', 'voicesAll'];
async function followShared(recSettings = {}) {
  const was = state.settings.firstNames;
  state.settings = { ...state.settings, ...Object.fromEntries(SHARED.filter((k) => k in recSettings).map((k) => [k, recSettings[k]])) };
  // Case cochée : la liste affichée passe aussitôt aux prénoms (ou diminutifs) ; décochée : aux noms complets de l'annuaire.
  if (state.settings.firstNames !== was) {
    const list = splitPeople(state.settings.people);
    const dir = directory();
    const shownVoices = (await voiceNames()).map((k) => displayOfKey(k, dir));
    const next = state.settings.firstNames
      ? withNicknames(list, state.settings.nicknames, (l) => firstNames(l, [...shownVoices, ...parseNicknames(state.settings.nicknames).values()]))
      : list.map((n) => findPerson(n, dir)?.full || n);
    // Noms complets réduits : leur identité entre dans l'annuaire, pour revenir aux noms complets plus tard.
    if (state.settings.firstNames) {
      for (const [i, full] of list.entries()) if (/\S\s+\S/.test(full) && !full.includes('@') && full !== next[i]) await rememberPerson(full, next[i]).catch(() => {});
    }
    await saveSettings({ people: unique(next).join('\n') });
    $('people').value = state.settings.people; peopleUi.render();
    renderGroups();
    if (rec) renderSpeakers();
  }
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.recSettings) followShared(changes.recSettings.newValue);
  if (changes.voices || changes.tombstones) chrome.storage.local.get(['voices', 'tombstones']).then(followVoices);
});

// ---------- Groupes de participants ----------
// Pour les réunions qui reviennent avec les mêmes personnes (cérémonies du sprint…). Choisir un groupe
// remplit la liste des participants ; la modifier ensuite ne change le groupe que sur « Mettre à jour ».

const groupOf = () => state.settings.groups.find((g) => g.id === state.settings.groupId);
const samePeople = (a, b) => a.split(/[\n,;]/).map((n) => n.trim()).filter(Boolean).join('\n') === b.split(/[\n,;]/).map((n) => n.trim()).filter(Boolean).join('\n');
function renderGroups() {
  const current = groupOf();
  $('group').replaceChildren(el('option', { value: '', textContent: state.settings.groups.length ? '— choisir un groupe —' : 'Aucun groupe enregistré' }),
    ...[...state.settings.groups].sort((a, b) => a.name.localeCompare(b.name)).map((g) => el('option', { value: g.id, textContent: g.name, selected: g.id === current?.id })));
  $('group').disabled = !state.settings.groups.length;
  $('group-delete').hidden = !current;
  const changed = current && !samePeople(current.people, $('people').value);
  $('group-save').textContent = changed ? `Mettre à jour « ${current.name} »` : 'Enregistrer comme groupe';
  $('group-save').hidden = !!current && !changed;
}
$('group').addEventListener('change', async (e) => {
  const group = state.settings.groups.find((g) => g.id === e.target.value);
  await saveSettings({ groupId: group?.id || '', ...(group ? { people: group.people } : {}) });
  $('people').value = state.settings.people; peopleUi.render();
  renderGroups();
  if (rec) renderSpeakers();
});
$('people').addEventListener('input', renderGroups);
$('group-save').addEventListener('click', async () => {
  const people = $('people').value.trim();
  if (!people) { $('people').focus(); return; }
  const current = groupOf();
  if (current && !samePeople(current.people, people)) {
    await saveSettings({ people, groups: state.settings.groups.map((g) => (g.id === current.id ? { ...g, people } : g)) });
  } else {
    const name = (prompt('Nom du groupe (ex. : Cérémonies du sprint) :', '') || '').trim();
    if (!name) return;
    const same = state.settings.groups.find((g) => g.name.toLowerCase() === name.toLowerCase());
    if (same && !confirm(`Le groupe « ${same.name} » existe déjà : remplacer ses participants ?`)) return;
    const group = same ? { ...same, people } : { id: crypto.randomUUID(), name, people };
    await saveSettings({ people, groupId: group.id, groups: [...state.settings.groups.filter((g) => g.id !== group.id), group] });
  }
  renderGroups();
});
$('group-delete').addEventListener('click', async () => {
  const current = groupOf();
  if (!current || !confirm(`Supprimer le groupe « ${current.name} » ? Les participants affichés restent.`)) return;
  await saveSettings({ groupId: '', groups: state.settings.groups.filter((g) => g.id !== current.id) });
  renderGroups();
});

// ---------- Combinaisons modèle / langue ----------

function renderComboSelects() {
  fillComboSelect($('rec-combo'), state.mia);
  fillComboSelect($('view-combo'), state.mia);
}
function renderCombos() {
  renderComboSelects();
}
// La combinaison choisie avant d'enregistrer devient celle par défaut, partout dans Mia.
$('rec-combo').addEventListener('change', async (e) => { state.mia = await saveMiaSettings({ transcription: asDefault(comboById(e.target.value)) }); });
/**
 * Réunions écrites ailleurs que par cette page (synchronisation avec le dépôt GitHub) : celles qu'on ne connaît pas
 * sont ajoutées, une copie plus récente remplace la nôtre, une réunion supprimée ailleurs (tombstone) disparaît.
 * Une réunion en cours d'enregistrement ou de transcription ici n'est jamais touchée.
 */
async function followMeetings(list) {
  const { tombstones = {} } = await chrome.storage.local.get('tombstones');
  const busy = busyHere;
  const known = new Map(state.meetings.map((m) => [m.id, m]));
  let changed = false;
  for (const m of list) {
    const cur = known.get(m.id);
    if (cur && busy(cur)) takeOutside(cur, m);
    if (!cur) { state.meetings.push(m); changed = true; } else if (!busy(cur) && (m.updatedAt || 0) > (cur.updatedAt || 0)) { Object.assign(cur, m); changed = true; }
  }
  const gone = state.meetings.filter((m) => !busy(m) && tombstones[m.id] >= (m.updatedAt || m.startedAt || 0) && !list.some((x) => x.id === m.id));
  if (gone.length) { state.meetings = state.meetings.filter((m) => !gone.includes(m)); changed = true; }
  list.forEach(seeOutside);
  if (!changed) return;
  state.meetings.sort((a, b) => b.startedAt - a.startedAt);
  const ids = new Set(state.meetings.map((m) => m.id));
  for (const id of lastJson.keys()) if (!ids.has(id)) lastJson.delete(id);
  for (const m of state.meetings) if (!busy(m)) lastJson.set(m.id, jsonOf(m));
  renderMeetings();
  if (state.shownId && !state.meetings.some((m) => m.id === state.shownId)) showMeeting(null);
  // Précision ajoutée depuis le chat : affichée, sauf pendant une saisie dans cette zone.
  else if (shown() && !$('view-notes').contains(document.activeElement)) renderNotes(shown());
  if (shown() && !busy(shown()) && $('view-people').value !== peopleText(shown())) renderViewPeople(shown()); // corrigés sur un autre ordinateur
}

// Combinaisons modifiées ailleurs (réglages, page Sprint, synchronisation).
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings && state.mia) getSettings().then((s) => { state.mia = s; renderCombos(); paintAsk(); paintTab(); if (rec) { paintTeamsRow(rec); followAskSetting(rec); } });
  if (area === 'local' && changes.githubSyncStatus && state.meetings) loadSynced().then(() => { renderMeetings(); if (state.shownId) showMeeting(state.shownId); });
  if (area === 'local' && changes.recMeetings && state.meetings) followMeetings(changes.recMeetings.newValue || []);
  // Compte rendu publié par le chat : le lien est relevé sans attendre un clic.
  if (area === 'local' && convChanges(changes) && state.mia && state.meetings.some((m) => m.chatId && !m.crUrl)) renderBatch();
  // Publication en cours dans le chat : le lien de la page apparaît dès que Mia la donne.
  const shown = area === 'local' && convChanges(changes) && state.meetings?.find((m) => m.id === state.shownId);
  if (shown?.chatId && !shown.crUrl && !document.querySelector('#view-publish .cr-url')) renderPublish(shown);
});
for (const [id, key] of CHECKS) $(id).addEventListener('change', (e) => saveSettings({ [key]: e.target.checked }));
// Mia pendant la réunion : choisi pour chaque transcription, donc jamais enregistré. Il lui faut la transcription en
// direct : grisé en transcription différée, avec la raison à côté.
const paintAsk = () => {
  const off = !!state.settings.deferred;
  for (const id of ['opt-ask', 'opt-leads']) { $(id).disabled = off; if (off) $(id).checked = false; }
  $('mia-opts').classList.toggle('off', off);
  $('mia-opts-why').hidden = !off;
};
$('opt-deferred').addEventListener('change', () => setTimeout(paintAsk));
for (const [id, key] of FIELDS) $(id).addEventListener('change', (e) => saveSettings({ [key]: e.target.type === 'number' ? Math.max(0, Number(e.target.value) || 0) : e.target.value }));

$('install-copy').addEventListener('click', () => navigator.clipboard.writeText($('install').textContent));
$('test').addEventListener('click', async () => {
  const out = $('test-result');
  out.textContent = 'Démarrage du moteur…';
  const transcriber = startTranscriber(engineSettings(), (status) => { out.textContent = status; });
  try {
    const info = await transcriber.ready;
    // Une seconde de silence suffit à vérifier que le moteur répond.
    await transcriber.transcribe(encodeWav(new Float32Array(RATE)));
    out.textContent = `✓ ${info} : prêt`;
  } catch (e) {
    out.textContent = `✗ ${e.message}`;
  } finally {
    transcriber.close();
  }
});

// ---------- Démarrage ----------

(async () => {
  $('version').textContent = `v${versionLabel()}`;
  // Clic sur la version : les nouveautés de Mia.
  $('version').title = 'Voir les nouveautés';
  $('version').classList.add('version-link');
  $('version').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('changelog/changelog.html') }));
  $('install').textContent = devInstallCommand(chrome.runtime.id, { transcription: true });
  // Version distribuée : la transcription s'installe avec les outils de Mia (installateur macOS / Linux).
  if (toolsInstaller()) {
    $('install-intro').textContent = "À installer une fois avec les outils de Mia : lancez l'installateur et acceptez la transcription locale (environ 1 Go). Déjà installés : relancez-le.";
    $('install-row').replaceChildren(Object.assign(document.createElement('a'), { href: toolsInstaller(), target: '_blank', rel: 'noopener', textContent: 'Télécharger les outils de Mia ↗' }));
  }
  chrome.storage.local.get('recEngineOk').then(({ recEngineOk }) => showEngineState(recEngineOk ?? null)).catch(() => {});
  await load();
  // Un enregistrement interrompu (onglet fermé, navigateur quitté) : son reste à transcrire, rien n'est perdu.
  // Une réunion « à transcrire » dont il ne reste plus de son en attente (transcription finie sans être notée) : transcrite.
  const held = new Set((await navigator.locks.query()).held.map((l) => l.name));
  for (const m of [...state.meetings]) {
    if (m.status !== 'recording' && m.status !== 'pending') continue;
    if (held.has(recLock(m.id))) continue; // en cours dans un autre onglet
    const left = await pendingKeys(m.id).then((k) => k.length, () => -1);
    if (left) { if (m.status === 'recording') m.status = 'pending'; } else if (m.segments.length) m.status = 'done';
    else if (m.status === 'recording') {
      // Son déjà marqué transcrit mais aucun texte : gardée, « Retranscrire » repart de ce son.
      if (await chunkList(m.id).then((c) => c.length, () => 1)) m.status = 'done';
      else state.meetings = state.meetings.filter((x) => x !== m);
    }
  }
  await persist();
  purgeOldAudio().catch(() => {});
  // Voix rangées sous un prénom (avant l'annuaire) : rattachées au nom complet de l'agenda quand il n'y a pas de doute.
  autoLink().catch(() => {});
  for (const [id, key] of CHECKS) $(id).checked = state.settings[key];
  paintAsk();
  for (const [id, key] of FIELDS) $(id).value = state.settings[key];
  peopleUi.render();
  // Ouverture depuis le tableau de bord : titre et participants de la réunion pré-remplis ; « embed » : affichage
  // réduit au module d'enregistrement, intégré dans l'onglet de la réunion.
  const params = new URLSearchParams(location.search);
  if (params.get('embed')) document.body.classList.add('embed');
  if (DOCK) {
    document.body.classList.add('dock');
    $('dock-options').addEventListener('click', () => { const on = document.body.classList.toggle('options'); $('dock-options').setAttribute('aria-expanded', String(on)); });
    // Conversation ouverte en arrière-plan avant la réunion : ses participants ne remplacent ceux du réglage qu'une fois affichée.
    if (document.hidden) await new Promise((r) => { document.addEventListener('visibilitychange', r, { once: true }); });
  }
  if (params.get('title')) $('rec-title').value = params.get('title').slice(0, 200);
  const asked = (params.get('people') || '').split('\n').map((n) => n.trim()).filter(Boolean);
  // Voix rangées sous le nom complet : comparées sous leur nom affiché.
  const voices = (await voiceNames()).map((k) => displayOfKey(k, directory()));
  const shortened = state.settings.firstNames ? withNicknames(asked, state.settings.nicknames, (l) => firstNames(l, voices)) : asked;
  // Participants de l'agenda réduits au prénom : leur identité (nom complet) entre dans l'annuaire.
  for (const [i, full] of asked.entries()) {
    if (/\S\s+\S/.test(full) && !full.includes('@') && full !== shortened[i]) await rememberPerson(full, shortened[i]).catch(() => {});
  }
  let invited = unique(shortened);
  const elsewhere = (await navigator.locks.query()).held.some((l) => l.name.startsWith(recLock('')));
  if (invited.length && !rec && !elsewhere) {
    await saveSettings({ people: invited.join('\n'), groupId: '' });
    $('people').value = state.settings.people; peopleUi.render();
  }
  renderGroups();
  renderCombos();
  renderMeetings();
  // Ouverture directe d'une réunion (lien depuis « Mes sujets »).
  if (params.get('meeting')) showMeeting(params.get('meeting'), true);
  // Son de cette conversation resté à transcrire : proposé dans son bloc.
  const left = DOCK && state.meetings.find((m) => m.convId === DOCK && m.status === 'pending');
  if (left) showMeeting(left.id);
})();
