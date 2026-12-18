// Mia Lite : enregistrer une réunion, la transcrire sur cet ordinateur (en direct ou après coup),
// reconnaître les voix, et copier le texte pour le coller ailleurs. Aucun modèle de langage, aucun réseau.
import { createTranscriber, encodeWav } from '../lib/transcribe.js';
import { getVoices, identify, learnVoice, forgetVoice, renameVoice, exportVoices, importVoices } from '../lib/voices.js';
import { transcriptText, fullText as fullTextOf, dateFr } from './text.js';
import { mountPeople, firstNames, splitPeople, unique } from '../lib/people.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== ''));
  return node;
};

const RATE = 16000;
const FRAME_SEC = 0.1; // le worklet livre des trames de 100 ms

// ---------- Données ----------
// Clés propres à Mia Lite (liteSettings, liteMeetings, base « mia-lite-audio »), distinctes de celles de Mia :
// les deux extensions ne se marchent pas dessus même si on charge Mia Lite depuis le dossier de Mia. Les voix
// apprises (clé « voices ») ont le même format que dans Mia.

const DEFAULTS = {
  // Ancien réglage unique modèle + langue (jusqu'à la 1.2) : lu une fois pour créer les combinaisons.
  model: 'nemo-parakeet-tdt-0.6b-v3',
  language: '',
  combos: null,     // combinaisons enregistrées [{ id, name, model, language }] ; null = à créer (migration)
  comboId: '',      // combinaison choisie la dernière fois avant d'enregistrer
  deferred: false,  // vrai : transcrire à la fin plutôt qu'en direct
  voices: true,     // reconnaître qui parle d'après les voix apprises
  tab: false,       // capter aussi le son d'un onglet
  times: true,      // heure de chaque prise de parole dans le texte copié
  keepAudioDays: 7, // son gardé après transcription, pour pouvoir retranscrire (0 : effacé aussitôt)
  userName: '',
  people: '',       // participants, un par ligne
  firstNames: true, // réduire les participants ajoutés (agenda, saisie) à leur prénom
  groups: [],       // groupes de participants enregistrés [{ id, name, people }]
  groupId: '',      // groupe choisi ('' : participants libres)
};

const state = { settings: { ...DEFAULTS }, meetings: [], shownId: null };
let rec = null; // enregistrement en cours

// ---------- Modèles ----------
// Modèles proposés, tous exécutés sur cet ordinateur par onnx-asr (téléchargés une fois au premier usage).
export const CATALOGUE = [
  { model: 'nemo-parakeet-tdt-0.6b-v3', language: '', name: 'Rapide, langue automatique', title: 'NVIDIA Parakeet TDT v3', size: '≈ 650 Mo',
    pros: 'Le plus rapide ; très bon en français et dans 24 autres langues européennes ; ponctuation et majuscules.',
    cons: 'Devine la langue à chaque prise de parole : une phrase courte ou truffée de mots anglais peut sortir en anglais. Impossible d\'imposer la langue.' },
  { model: 'nemo-canary-1b-v2', language: 'fr', name: 'Français imposé', title: 'NVIDIA Canary 1B v2', size: '≈ 1 Go',
    pros: 'Langue imposée : plus de bascule en anglais. Précision au niveau de Parakeet, voire meilleure en français. 25 langues européennes.',
    cons: 'Environ deux fois plus lent que Parakeet. Une seule langue par réunion : en réunion bilingue, les passages dans l\'autre langue sont mal transcrits, voire traduits.' },
  { model: 'nemo-canary-1b-v2', language: 'en', name: 'Anglais imposé (Canary)', title: 'NVIDIA Canary 1B v2, en anglais', size: '≈ 1 Go',
    pros: 'Pour les réunions entièrement en anglais, avec un accent marqué : la langue ne change pas en cours de route.',
    cons: 'Plus lent que Parakeet ; le français y est mal transcrit, voire traduit.' },
  { model: 'nemo-parakeet-tdt-0.6b-v2', language: '', name: 'Anglais seulement (Parakeet v2)', title: 'NVIDIA Parakeet TDT v2', size: '≈ 650 Mo',
    pros: 'Le plus précis en anglais, et rapide.',
    cons: 'Anglais uniquement : le français est inutilisable.' },
  { model: 'whisper-base', language: 'fr', name: 'Léger (Whisper base)', title: 'OpenAI Whisper base', size: '≈ 150 Mo',
    pros: 'Petit et léger : pour un ordinateur peu puissant ou peu de place disque. 99 langues, langue imposable.',
    cons: 'Nettement moins précis que Parakeet et Canary ; peut inventer des phrases pendant les silences.' },
];
const comboKey = (c) => `${c.model}|${c.language || ''}`;
const newCombo = ({ name, model, language }) => ({ id: crypto.randomUUID(), name: name.trim() || model, model: model.trim(), language: (language || '').trim() });

/** Combinaisons enregistrées ; la première fois, Parakeet et Canary en français, plus l'ancien réglage s'il différait. */
function migrateCombos(settings) {
  if (Array.isArray(settings.combos) && settings.combos.length) return settings;
  const combos = CATALOGUE.slice(0, 2).map(newCombo);
  const old = { model: (settings.model || '').trim() || DEFAULTS.model, language: (settings.language || '').trim() };
  let current = combos.find((c) => comboKey(c) === comboKey(old));
  if (!current) { current = newCombo({ name: 'Mon réglage', ...old }); combos.push(current); }
  return { ...settings, combos, comboId: current.id };
}
const combos = () => state.settings.combos;
const defaultCombo = () => combos().find((c) => c.id === state.settings.comboId) || combos()[0];
const comboById = (id) => combos().find((c) => c.id === id) || defaultCombo();
/** Combinaison avec laquelle transcrire une réunion : celle choisie avant de l'enregistrer, sinon celle par défaut. */
const comboOf = (meeting) => (meeting.model ? { model: meeting.model, language: meeting.language || '' } : defaultCombo());
const comboLabel = (c) => {
  const saved = combos().find((x) => comboKey(x) === comboKey(c));
  return saved ? saved.name : `${c.model}${c.language ? ` (${c.language})` : ''}`;
};

async function load() {
  const { liteSettings, liteMeetings } = await chrome.storage.local.get(['liteSettings', 'liteMeetings']);
  // Un réglage ajouté dans une version ultérieure prend sa valeur par défaut.
  state.settings = migrateCombos({ ...DEFAULTS, ...(liteSettings || {}) });
  if (!liteSettings?.combos?.length) await chrome.storage.local.set({ liteSettings: state.settings });
  state.meetings = (liteMeetings || []).sort((a, b) => b.startedAt - a.startedAt);
}
async function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  await chrome.storage.local.set({ liteSettings: state.settings });
}
// Les écritures se suivent : une correction pendant une transcription n'écrase rien.
let writes = Promise.resolve();
function persist() {
  writes = writes.then(() => chrome.storage.local.set({ liteMeetings: state.meetings })).catch(() => {});
  return writes;
}

/** Réglages au format attendu par lib/transcribe.js (moteur local uniquement). */
const engineSettings = (combo = defaultCombo()) => ({ transcription: { engine: 'local', model: combo.model || DEFAULTS.model, language: combo.language || '' } });

const people = () => [...new Set([state.settings.userName, ...state.settings.people.split(/[\n,;]/)].map((n) => n.trim()).filter(Boolean))];

// ---------- Son en attente de transcription ----------
// Chaque prise de parole est d'abord rangée sur le disque (IndexedDB). Une fois transcrite, elle est marquée
// `done` et gardée quelques jours (réglage keepAudioDays) pour pouvoir retranscrire la réunion, puis effacée.
// Un onglet fermé ou un moteur en panne ne fait donc rien perdre. Les morceaux enregistrés avant la 1.2
// n'ont pas `done` : ils sont en attente, ce qu'ils étaient (les morceaux transcrits étaient effacés).

const audioDb = new Promise((resolve, reject) => {
  const open = indexedDB.open('mia-lite-audio', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('chunks', { autoIncrement: true }).createIndex('meeting', 'meetingId');
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});
async function chunks(mode, run) {
  const store = (await audioDb).transaction('chunks', mode).objectStore('chunks');
  return new Promise((resolve, reject) => {
    const request = run(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const chunkKeys = (meetingId) => chunks('readonly', (s) => s.index('meeting').getAllKeys(IDBKeyRange.only(meetingId)));
/** Morceaux d'une réunion, sans charger le son : [{ key, done }]. */
function chunkList(meetingId) {
  return audioDb.then((db) => new Promise((resolve, reject) => {
    const list = [];
    const cursor = db.transaction('chunks', 'readonly').objectStore('chunks').index('meeting').openCursor(IDBKeyRange.only(meetingId));
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) return resolve(list);
      list.push({ key: c.primaryKey, done: !!c.value.done });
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

/** Transcrit, dans l'ordre, le son en attente d'une réunion ; chaque morceau est marqué transcrit (ou effacé) aussitôt. */
async function drain(meeting, transcriber, onProgress) {
  const keys = await pendingKeys(meeting.id);
  for (let i = 0; i < keys.length; i++) {
    const chunk = await chunks('readonly', (s) => s.get(keys[i]));
    const { text: raw, emb } = await transcriber.analyze(chunk.wav, { voice: state.settings.voices });
    const text = raw.trim();
    let { speaker } = chunk;
    let auto = false;
    if (emb && text) {
      voiceMemo.set(`${meeting.id}:${chunk.t}`, emb);
      if (chunk.clicked && speaker) {
        // Vous venez d'indiquer qui parle : échantillon sûr de sa voix, s'il dure au moins deux secondes.
        if (chunk.wav.length >= 44 + 4 * RATE) { await learnVoice(speaker, emb); renderVoices(); }
      } else {
        // Sinon la voix décide : elle prime sur un prénom cliqué il y a longtemps et resté affiché.
        const hit = identify(emb, await getVoices(), people());
        if (hit) { speaker = hit.name; auto = true; }
      }
    }
    if (text) {
      meeting.segments.push({ t: chunk.t, speaker, text, ...(auto ? { auto: true } : {}) });
      await persist();
    }
    await chunkTranscribed(keys[i]);
    onProgress?.(i + 1, keys.length);
  }
}

// ---------- Texte ----------

const clock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const label = (m) => `${m.title || 'Réunion'} — ${dateFr(m.startedAt)}`;

const fullText = (m) => fullTextOf(m, { times: state.settings.times });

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
  const order = [...new Set([...people(), ...(meeting?.segments || []).map((s) => s.speaker).filter(Boolean)])];
  const i = order.indexOf(name);
  node.classList.add('spk');
  node.style.setProperty('--h', HUES[(i < 0 ? order.length : i) % HUES.length]);
  return node;
}

function segmentRow(meeting, seg, editable) {
  let who = seg.speaker ? el('b', { textContent: `${seg.speaker} : ` }) : '';
  if (editable) {
    const names = ['', ...new Set([...people(), seg.speaker].filter(Boolean))];
    who = el('select', { title: 'Corriger la personne qui parle' }, ...names.map((n) => el('option', { value: n, textContent: n || '?', selected: n === seg.speaker })));
    who.addEventListener('change', async () => {
      seg.speaker = who.value;
      delete seg.auto;
      tint(row, seg.speaker, meeting);
      await persist();
      // Une correction est un échantillon sûr : la voix est apprise si son empreinte est encore en mémoire.
      const emb = voiceMemo.get(`${meeting.id}:${seg.t}`);
      if (emb && who.value && state.settings.voices) { await learnVoice(who.value, emb); renderVoices(); }
    });
  }
  const row = tint(el('p', {}, el('time', { textContent: clock(seg.t) }), who, editable ? ' ' : '', seg.text), seg.speaker, meeting);
  return row;
}

const STATUS = { recording: '● en cours', pending: 'à transcrire', done: '' };

function renderMeetings() {
  $('meetings').replaceChildren(...(state.meetings.length ? state.meetings.map((m) => {
    const row = el('div', { className: `meeting${m.id === state.shownId ? ' on' : ''}` },
      el('span', { className: 't', textContent: label(m) }),
      el('span', { className: 'badge', textContent: transcribing.has(m.id) ? 'transcription…' : STATUS[m.status] || '' }),
      el('span', { className: 'muted small', textContent: m.durationSec ? `${Math.max(1, Math.round(m.durationSec / 60))} min` : '' }));
    row.addEventListener('click', () => showMeeting(m.id, true));
    return row;
  }) : [el('p', { className: 'muted', textContent: 'Aucune réunion enregistrée pour le moment.' })]));
}

const shown = () => state.meetings.find((m) => m.id === state.shownId);

function showMeeting(id, scroll = false) {
  const meeting = state.meetings.find((m) => m.id === id);
  state.shownId = meeting ? id : null;
  $('view').hidden = !meeting;
  renderMeetings();
  if (!meeting) return;
  $('view-title').textContent = label(meeting);
  const busy = transcribing.has(meeting.id);
  $('view-transcribe').hidden = meeting.status !== 'pending' || busy;
  $('view-redo').hidden = true;
  if (meeting.status === 'done' && !busy) {
    chunkList(meeting.id).then((list) => { if (state.shownId === meeting.id && !transcribing.has(meeting.id)) $('view-redo').hidden = !list.length; }).catch(() => {});
  }
  if (!busy) {
    $('view-status').textContent = meeting.status === 'pending' ? `Le son de cette réunion attend d'être transcrit (${comboLabel(comboOf(meeting))}) : cliquez sur « Transcrire ».`
      : meeting.status === 'recording' ? 'Enregistrement en cours.'
        : meeting.model ? `Transcrit avec : ${comboLabel(comboOf(meeting))}.` : '';
  }
  $('view-transcript').replaceChildren(...(meeting.segments.length
    ? meeting.segments.map((seg) => segmentRow(meeting, seg, true))
    : [el('p', { className: 'pending', textContent: 'Aucune parole transcrite pour le moment.' })]));
  if (scroll) $('view').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

const transcribing = new Set();

/** Transcription après coup : tout le son en attente d'une réunion. */
async function transcribeMeeting(meeting, combo = comboOf(meeting)) {
  if (transcribing.has(meeting.id)) return;
  transcribing.add(meeting.id);
  const say = (text, error = false) => { if (state.shownId === meeting.id) { $('view-status').textContent = text; $('view-status').className = error ? 'error' : 'muted small'; } };
  showMeeting(state.shownId);
  say(`Préparation de la transcription (${comboLabel(combo)})…`);
  const transcriber = createTranscriber(engineSettings(combo), say);
  let failure = null;
  try {
    await transcriber.ready;
    await drain(meeting, transcriber, (done, total) => {
      say(`Transcription : ${done} / ${total} prises de parole…`);
      if (state.shownId === meeting.id) $('view-transcript').replaceChildren(...meeting.segments.map((seg) => segmentRow(meeting, seg, true)));
    });
    meeting.status = 'done';
    await persist();
  } catch (e) {
    failure = e;
  }
  transcriber.close();
  transcribing.delete(meeting.id);
  showMeeting(state.shownId);
  if (failure) say(`Transcription interrompue : ${failure.message} Le son restant est conservé sur cet ordinateur ; réessayez avec « Transcrire ».`, true);
  else say(`Transcrit avec : ${comboLabel(combo)}.`);
}

$('view-transcribe').addEventListener('click', () => { const m = shown(); if (m) transcribeMeeting(m); });
// Retranscrire : avec la combinaison choisie à côté du bouton, à partir du son gardé.
$('view-retranscribe').addEventListener('click', async () => {
  const m = shown();
  if (!m || transcribing.has(m.id)) return;
  const combo = comboById($('view-combo').value);
  if (!confirm(`Retranscrire « ${label(m)} » avec « ${combo.name} » (${combo.model}${combo.language ? `, langue ${combo.language}` : ', langue automatique'}) ?\nLa transcription actuelle et vos corrections de prénoms seront remplacées.`)) return;
  const list = await chunkList(m.id);
  if (!list.length) return showMeeting(m.id);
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
$('view-delete').addEventListener('click', async () => {
  const m = shown();
  if (!m || (rec && rec.meeting === m) || !confirm(`Supprimer « ${label(m)} » et sa transcription ?`)) return;
  await dropChunks(m.id);
  state.meetings = state.meetings.filter((x) => x.id !== m.id);
  await persist();
  showMeeting(null);
});

// ---------- Enregistrement ----------

/** Pastille sur l'icône de l'extension : visible depuis n'importe quel onglet. */
function badge(mode) {
  const look = { rec: ['REC', '#e5484d', 'Mia Lite — enregistrement en cours'], paused: ['❚❚', '#8b8798', 'Mia Lite — enregistrement en pause'], off: ['', '#8b8798', 'Ouvrir Mia Lite'] }[mode];
  chrome.action.setBadgeText({ text: look[0] });
  chrome.action.setBadgeBackgroundColor({ color: look[1] });
  chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
  chrome.action.setTitle({ title: look[2] });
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
const pickSpeaker = (name) => { if (!rec) return; changeSpeaker(rec.speaker === name ? '' : name); renderSpeakers(); };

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
  doc.title = 'Mia Lite — qui parle ?';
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
function changeSpeaker(next) {
  const c = rec.chunk;
  if (c.silence >= 3) {
    flushChunk(); // la personne précédente a fini sa phrase
  } else if (c.frames.length && !c.gap && c.frames.length <= 30) {
    c.speaker = next; // la prise de parole vient de commencer : elle revient à la nouvelle personne
  } else if (c.gap > 1 && c.frames.length - c.gap <= 30) {
    const cut = c.gap - 1; // une trame de silence sert d'amorce
    const tail = { frames: c.frames.slice(cut), speech: c.speech - c.speechAtGap, silence: c.silence, chunkT: c.chunkT + cut * FRAME_SEC, speaker: next, gap: 0, speechAtGap: 0 };
    c.frames = c.frames.slice(0, cut);
    c.speech = c.speechAtGap;
    flushChunk();
    rec.chunk = tail;
  } else {
    flushChunk();
  }
  rec.speaker = next;
  rec.pendingClick = next; // la prochaine prise de parole de cette personne servira à apprendre sa voix
}

/** Le moteur a lâché en cours de réunion : on continue d'enregistrer, la transcription se fera après. */
function degrade(session, error) {
  if (!session.transcriber) return;
  session.transcriber.close();
  session.transcriber = null;
  session.failed = error;
  session.waiting = 0;
  if (rec === session) $('rec-status').textContent = `Transcription indisponible (${error.message}) : l'enregistrement continue, le son est conservé.`;
}

/** Range ce qui a été capté depuis la dernière coupure, et le transcrit si le direct est actif. */
function flushChunk() {
  const { frames, speech, chunkT, speaker } = rec.chunk;
  rec.chunk = { frames: [], speech: 0, silence: 0, chunkT: 0, speaker: '', gap: 0, speechAtGap: 0 };
  if (speech < 3) return; // moins de 300 ms de voix : bruit
  const clicked = !!speaker && rec.pendingClick === speaker;
  if (clicked) rec.pendingClick = '';
  const samples = new Float32Array(frames.reduce((n, f) => n + f.length, 0));
  let offset = 0;
  for (const f of frames) { samples.set(f, offset); offset += f.length; }
  const session = rec;
  const { meeting } = session;
  const stored = chunks('readwrite', (s) => s.add({ meetingId: meeting.id, t: Math.round(chunkT), speaker, clicked, wav: encodeWav(samples, RATE) }));
  session.stored++;
  const live = !!session.transcriber;
  if (live) session.waiting++;
  renderLive();
  session.queue = session.queue.then(async () => {
    try {
      await stored;
      const { transcriber } = session;
      if (!transcriber) return; // différé, ou moteur en panne : le son attend
      await transcriber.ready;
      await drain(meeting, transcriber);
    } catch (e) {
      degrade(session, e);
    }
    if (live && session.transcriber) session.waiting--;
    if (rec === session) renderLive();
  });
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

async function startRecording() {
  showError('');
  const streams = [];
  try {
    const withTab = state.settings.tab;
    if (withTab) {
      // Le navigateur demande quel onglet ou écran partager ; seul son audio est utilisé.
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      if (!display.getAudioTracks().length) {
        display.getTracks().forEach((t) => t.stop());
        throw new Error("Aucun son partagé : choisissez un onglet et cochez « Partager aussi l'audio de l'onglet ».");
      }
      streams.push(display);
    }
    streams.push(await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: withTab, noiseSuppression: true, autoGainControl: true } }));
  } catch (e) {
    streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    showError(e.name === 'NotAllowedError' ? "Micro ou partage refusé : autorisez le micro pour Mia Lite (icône à gauche de la barre d'adresse), puis réessayez." : e.message);
    return;
  }
  const ctx = new AudioContext({ sampleRate: RATE });
  await ctx.audioWorklet.addModule('pcm-worklet.js');
  const node = new AudioWorkletNode(ctx, 'pcm-frames', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
  for (const s of streams) ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(node);

  const combo = defaultCombo();
  const meeting = { id: crypto.randomUUID(), title: $('rec-title').value.trim(), startedAt: Date.now(), durationSec: 0, segments: [], status: 'recording', model: combo.model, language: combo.language };
  rec = {
    meeting, ctx, node, streams, speaker: '', pendingClick: '', paused: false, samples: 0, noise: 0.01, preRoll: null,
    chunk: { frames: [], speech: 0, silence: 0, chunkT: 0, speaker: '', gap: 0, speechAtGap: 0 },
    queue: Promise.resolve(), waiting: 0, stored: 0, copied: 0, failed: null, stopping: false,
    // En différé, le moteur n'est lancé qu'à la fin : rien ne tourne pendant la réunion.
    transcriber: state.settings.deferred ? null : createTranscriber(engineSettings(combo), (status) => { $('rec-status').textContent = status; }),
  };
  const session = rec;
  $('rec-status').textContent = session.transcriber ? 'Préparation de la transcription…' : 'Transcription à la fin de la réunion';
  session.transcriber?.ready.then(
    (info) => { if (rec === session && session.transcriber) $('rec-status').textContent = info; },
    (e) => { degrade(session, e); if (rec === session) renderLive(); },
  );
  node.port.onmessage = (e) => onFrame(e.data);
  // Si le partage d'onglet est arrêté depuis le navigateur, la réunion est terminée.
  streams[0].getTracks().forEach((t) => t.addEventListener('ended', () => { if (rec === session && !session.stopping) stopRecording(); }));
  state.meetings.unshift(meeting);
  await persist();
  $('rec-idle').hidden = true;
  $('rec-live').hidden = false;
  $('rec-live').classList.remove('paused');
  $('rec-pause').textContent = 'Pause';
  badge('rec');
  renderSpeakers();
  renderLive();
  renderMeetings();
}

async function stopRecording() {
  const session = rec;
  if (!session || session.stopping) return;
  session.stopping = true;
  $('rec-stop').disabled = true;
  if (session.transcriber) $('rec-status').textContent = 'Fin de la transcription…';
  flushChunk();
  session.node.port.onmessage = null;
  session.streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
  await session.ctx.close().catch(() => {});
  await session.queue;
  session.transcriber?.close();
  const { meeting } = session;
  const remaining = (await pendingKeys(meeting.id).catch(() => [])).length;
  meeting.status = remaining ? 'pending' : 'done';
  meeting.durationSec = Math.round(session.samples / RATE);
  rec = null;
  closeFloating();
  badge('off');
  $('rec-stop').disabled = false;
  $('rec-live').hidden = true;
  $('rec-idle').hidden = false;
  $('rec-title').value = '';
  if (!meeting.segments.length && !remaining) {
    await dropChunks(meeting.id).catch(() => {});
    state.meetings = state.meetings.filter((m) => m.id !== meeting.id);
    await persist();
    showError("Aucune parole n'a été captée : vérifiez le micro choisi dans le navigateur.");
    renderMeetings();
    return;
  }
  await persist();
  showMeeting(meeting.id, true);
  if (session.failed) {
    $('view-status').textContent = `La transcription s'est interrompue (${session.failed.message}). Tout le son est conservé sur cet ordinateur : corrigez l'installation (réglages), puis cliquez sur « Transcrire ».`;
    $('view-status').className = 'error';
  } else if (remaining) await transcribeMeeting(meeting);
}

$('rec-start').addEventListener('click', startRecording);
$('rec-stop').addEventListener('click', stopRecording);
$('rec-pause').addEventListener('click', () => {
  if (!rec) return;
  if (!rec.paused) flushChunk();
  rec.paused = !rec.paused;
  $('rec-live').classList.toggle('paused', rec.paused);
  $('rec-pause').textContent = rec.paused ? 'Reprendre' : 'Pause';
  renderFloatingState();
  badge(rec.paused ? 'paused' : 'rec');
});
// Onglet fermé en plein enregistrement : la pastille ne doit pas rester (le service worker fait de même).
window.addEventListener('pagehide', () => { if (rec) badge('off'); });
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
  $('user-name').value = state.settings.userName;
  for (const m of state.meetings) for (const seg of m.segments) if (seg.speaker === from) seg.speaker = to;
  await persist();
  if (rec) renderSpeakers();
  showMeeting(state.shownId);
  renderVoices();
}

async function renderVoices() {
  const voices = await getVoices();
  const names = Object.keys(voices).sort();
  $('voices').replaceChildren(...(names.length ? names.map((name) => {
    const drop = el('button', { className: 'small danger', textContent: 'Oublier cette voix' });
    drop.addEventListener('click', async () => { await forgetVoice(name); renderVoices(); });
    const rename = el('button', { className: 'small', textContent: 'Renommer' });
    rename.addEventListener('click', () => renameEverywhere(name));
    return el('p', {}, el('span', { textContent: `${name} — ${voices[name].n} échantillon(s)` }), rename, drop);
  }) : [el('p', { className: 'muted small', textContent: 'Aucune voix apprise pour le moment.' })]));
}

const CHECKS = [['opt-tab', 'tab'], ['opt-deferred', 'deferred'], ['opt-voices', 'voices'], ['opt-times', 'times'], ['opt-first-names', 'firstNames']];
const FIELDS = [['people', 'people'], ['user-name', 'userName'], ['keep-audio', 'keepAudioDays']];

// Participants en pastilles ; la zone de texte cachée #people reste la valeur de référence.
const peopleUi = mountPeople({ box: $('people-chips'), field: $('people'), shorten: () => state.settings.firstNames });
const voiceNames = async () => Object.keys(await getVoices());
// Case cochée : la liste affichée passe aussitôt aux prénoms.
$('opt-first-names').addEventListener('change', async (e) => {
  if (!e.target.checked) return;
  await saveSettings({ people: unique(firstNames(splitPeople(state.settings.people), await voiceNames())).join('\n') });
  $('people').value = state.settings.people; peopleUi.render();
  renderGroups();
  if (rec) renderSpeakers();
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

function comboOptions(select, selectedId) {
  select.replaceChildren(...combos().map((c) => el('option', { value: c.id, textContent: `${c.name} — ${c.model}${c.language ? ` (${c.language})` : ''}`, selected: c.id === selectedId })));
}
function renderCombos() {
  comboOptions($('rec-combo'), defaultCombo().id);
  comboOptions($('view-combo'), defaultCombo().id);
  $('combos').replaceChildren(...combos().map((c) => {
    const drop = el('button', { className: 'small danger', textContent: 'Supprimer', disabled: combos().length < 2 });
    drop.addEventListener('click', async () => {
      const rest = combos().filter((x) => x.id !== c.id);
      await saveSettings({ combos: rest, comboId: state.settings.comboId === c.id ? rest[0].id : state.settings.comboId });
      renderCombos();
    });
    return el('p', { className: 'combo' }, el('strong', { textContent: c.name }), ' ', el('code', { textContent: c.model }), ' ',
      el('span', { className: 'muted small', textContent: c.language ? `langue ${c.language}` : 'langue automatique' }), ' ', drop);
  }));
  $('catalogue').replaceChildren(...CATALOGUE.map((m) => {
    const saved = combos().some((c) => comboKey(c) === comboKey(m));
    const add = el('button', { className: 'small', textContent: saved ? 'Déjà enregistré' : 'Ajouter', disabled: saved });
    add.addEventListener('click', async () => { await saveSettings({ combos: [...combos(), newCombo(m)] }); renderCombos(); });
    return el('div', { className: 'model' },
      el('div', { className: 'row' }, el('strong', { textContent: m.title }), el('span', { className: 'muted small', textContent: `${m.language ? `langue ${m.language}` : 'langue automatique'} · ${m.size}` }), el('span', { className: 'spacer' }), add),
      el('p', { className: 'small', textContent: `✓ ${m.pros}` }),
      el('p', { className: 'small muted', textContent: `✗ ${m.cons}` }));
  }));
}
$('rec-combo').addEventListener('change', (e) => saveSettings({ comboId: e.target.value }));
$('combo-add').addEventListener('click', async () => {
  const model = $('combo-model').value.trim();
  if (!model) { $('combo-model').focus(); return; }
  const combo = newCombo({ name: $('combo-name').value, model, language: $('combo-language').value });
  if (combos().some((c) => comboKey(c) === comboKey(combo))) { $('combo-error').textContent = 'Cette combinaison est déjà enregistrée.'; return; }
  $('combo-error').textContent = '';
  await saveSettings({ combos: [...combos(), combo] });
  for (const id of ['combo-name', 'combo-model', 'combo-language']) $(id).value = '';
  renderCombos();
});
for (const [id, key] of CHECKS) $(id).addEventListener('change', (e) => saveSettings({ [key]: e.target.checked }));
for (const [id, key] of FIELDS) $(id).addEventListener('change', (e) => saveSettings({ [key]: e.target.type === 'number' ? Math.max(0, Number(e.target.value) || 0) : e.target.value }));

$('install-copy').addEventListener('click', () => navigator.clipboard.writeText($('install').textContent));

$('voices-export').addEventListener('click', async () => {
  const data = await exportVoices();
  const count = Object.keys(data.voices).length;
  if (!count) { $('voices-io').textContent = 'Aucune voix à exporter.'; return; }
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })), download: `voix-mia-${new Date().toISOString().slice(0, 10)}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  $('voices-io').textContent = `${count} voix exportée(s).`;
});
$('voices-import').addEventListener('click', () => $('voices-file').click());
$('voices-file').addEventListener('change', async (e) => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const { added, merged } = await importVoices(JSON.parse(await file.text()));
    $('voices-io').textContent = `${added} ajoutée(s), ${merged} fusionnée(s).`;
    renderVoices();
  } catch (err) { $('voices-io').textContent = `Import impossible : ${err.message}`; }
});
$('test').addEventListener('click', async () => {
  const out = $('test-result');
  out.textContent = 'Démarrage du moteur…';
  const transcriber = createTranscriber(engineSettings(), (status) => { out.textContent = status; });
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
  $('version').textContent = `v${chrome.runtime.getManifest().version}`;
  $('install').textContent = `sh native/install.sh ${chrome.runtime.id} --transcription`;
  badge('off'); // une pastille restée d'une session interrompue
  await load();
  // Un enregistrement interrompu (onglet fermé, navigateur quitté) : son reste à transcrire, rien n'est perdu.
  for (const m of [...state.meetings]) {
    if (m.status !== 'recording') continue;
    const left = (await pendingKeys(m.id).catch(() => [])).length;
    if (left) m.status = 'pending';
    else if (m.segments.length) m.status = 'done';
    else state.meetings = state.meetings.filter((x) => x !== m);
  }
  await persist();
  purgeOldAudio().catch(() => {});
  for (const [id, key] of CHECKS) $(id).checked = state.settings[key];
  for (const [id, key] of FIELDS) $(id).value = state.settings[key];
  peopleUi.render();
  renderGroups();
  renderCombos();
  renderMeetings();
  renderVoices();
})();
