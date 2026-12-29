// Mes réunions : une seule page pour Mia normale et « Tout en conversation ». Deux vues des mêmes réunions, le fil (passées,
// en cours et à venir à la suite, ce fichier) et le jour par jour (day.js), plus la fiche d'une réunion (sheet.js). Seul ce
// qu'ouvre un clic change avec le mode : la fiche de la réunion, ou sa conversation (`openEvent` de ui.js, `openRow` ici).
import { getSettings, saveSettings } from '../lib/storage.js';
import { allConversations } from '../lib/oldchats.js';
import { convChanges } from '../lib/convstore.js';
import { dashboardEnabled, isImportant, weekDays, weeksAgenda } from '../lib/dashboard.js';
import { m365Status } from '../lib/m365.js';
import { convFirst, openContext, openConversation, freeMeetingContext, linkMeeting } from '../lib/convcontext.js';
import { meetingLine, matchesLine } from '../lib/meetingline.js';
import { icon } from '../sidepanel/icons.js';
import { $, el, hm, DAY, midnight, openEvent } from './ui.js';
import { showDay } from './day.js';
import { showMeeting } from './sheet.js';

const dayName = (t) => {
  const n = Math.round((midnight(t) - midnight(Date.now())) / DAY);
  if (n >= -1 && n <= 1) return ['Hier', "Aujourd'hui", 'Demain'][n + 1];
  return new Date(t).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};

/** Numéro de semaine ISO (celle du jeudi : la semaine 1 contient le 4 janvier). */
const weekNumber = (t) => {
  const thu = new Date(weekDays(t)[0]); thu.setDate(thu.getDate() + 3);
  return 1 + Math.floor((Date.UTC(thu.getFullYear(), thu.getMonth(), thu.getDate()) - Date.UTC(thu.getFullYear(), 0, 1)) / DAY / 7);
};
/** Intertitre d'une semaine du fil : « Cette semaine », « Semaine dernière », « Semaine prochaine », sinon « Semaine du 7 décembre ». */
const weekTitle = (t) => {
  const n = Math.round((midnight(weekDays(t)[0]) - midnight(weekDays(Date.now())[0])) / (7 * DAY));
  if (n >= -1 && n <= 1) return ['Semaine dernière', 'Cette semaine', 'Semaine prochaine'][n + 1];
  const d = new Date(weekDays(t)[0]);
  return `Semaine du ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })}`;
};

let settings = null; let events = []; let meetings = []; let convs = [];
let back = 0;     // semaines passées affichées, en plus de celle en cours (« Semaine précédente »)
let past = [];    // leur agenda : lu en cache, ou directement avec Microsoft 365
let direct = false; // Microsoft 365 connecté : l'agenda passé se lit sans modèle, aussi loin qu'on veut
const BACK_CACHE = 2; // semaines passées gardées en cache (`keepsDay` de lib/sync.js)
let ahead = 0;    // semaines suivantes affichées
const AHEAD_MAX = 2;
const asked = new Set([0]); // semaines à lire ; les autres, déjà lues un autre jour, viennent du cache (« Actualiser » les relit)
let loading = false; // lecture d'une semaine de plus en cours : le bouton en montre l'avancement
let failed = 0;   // semaine suivante qui n'a pas pu être lue : le prochain clic insiste
let placed = false; // la page ne se replace plus seule : l'agenda est affiché, ou l'utilisateur a pris la main sur le défilement

const talk = () => convFirst(settings, 'meetings');
async function openRow(r) {
  const recorder = () => chrome.tabs.create({ url: chrome.runtime.getURL(`record/recorder.html?meeting=${encodeURIComponent(r.meeting.id)}`) });
  // Enregistrée mais pas transcrite, sans conversation : l'enregistreur termine la transcription.
  if (!r.conv && r.meeting && !r.meeting.segments?.length) return recorder();
  // Mia normale : la transcription d'une réunion enregistrée, sinon la fiche de la réunion (ou sa conversation, s'il ne reste qu'elle).
  if (!talk()) return r.meeting?.segments?.length ? recorder() : r.event ? openEvent(settings, r.event) : r.conv ? openConversation(r.conv.id) : null;
  // Enregistrée à part (enregistreur) alors que la réunion avait déjà sa conversation : elle l'y rejoint.
  if (r.conv && r.meeting?.segments?.length) await linkMeeting(r.meeting.id, r.conv.id);
  return r.conv ? openConversation(r.conv.id) : openContext(r.ctx);
}

function rowNode(r, now, next) {
  const live = r.meeting?.status === 'recording';
  // Passée, en cours ou à venir : l'aspect de la carte le dit, même sans « Maintenant » (recherche). Un enregistrement n'a pas encore de durée.
  const when = live || (r.end > now && r.start <= now) ? 'live' : r.start > now ? 'coming' : 'past';
  const state = live ? ['enregistrement', 'ready'] : when === 'live' ? ['en cours', 'ready']
    : r.meeting && r.meeting.status !== 'done' ? ['à transcrire', ''] : r === next && r.start - now < 90 * 60000 ? [`dans ${Math.max(1, Math.round((r.start - now) / 60000))} min`, ''] : null;
  const who = r.people?.length ? r.people.slice(0, 4).join(', ') + (r.people.length > 4 ? ` et ${r.people.length - 4} autres` : '') : '';
  const room = r.event?.location || '';
  const mark = (on, name, title) => (on ? el('span', { className: 'on', title }, icon(name, 'ico')) : null);
  const b = el('button', { type: 'button', className: `lrow ${when}${r === next ? ' next' : ''}${r.event && !r.meeting && !r.conv && !isImportant(r.event, settings) ? ' off' : ''}`,
    title: !talk() ? (r.meeting?.segments?.length ? 'Ouvrir la transcription de cette réunion' : r.event ? 'Ouvrir la fiche de cette réunion' : 'Reprendre la conversation de cette réunion')
      : r.conv ? 'Reprendre la conversation de cette réunion' : r.start > now ? 'Préparer cette réunion avec Mia' : 'Parler de cette réunion avec Mia' },
  el('span', { className: 't', textContent: hm(r.start) }),
  el('span', { className: 'what' }, el('span', { className: 's', textContent: r.title }),
    room || who ? el('span', { className: 'meta muted small' },
      room ? el('span', { className: 'room', title: room }, icon('pin', 'ico'), el('span', { textContent: room })) : null,
      who ? el('span', { className: 'who', textContent: who, title: r.people.join(', ') }) : null) : null),
  el('span', { className: 'marks' }, state ? el('span', { className: `badge ${state[1]}`, textContent: state[0] }) : null,
    mark(r.meeting?.segments?.length, 'mic', 'Transcrite'), mark(r.conv, 'chat', 'Conversation commencée')));
  b.dataset.key = r.key;
  b.addEventListener('click', () => openRow(r));
  return b;
}

function render() {
  const now = Date.now();
  const q = $('filter').value.trim();
  const all = meetingLine({ events, meetings, convs });
  // Passé affiché : depuis le lundi de la semaine en cours ; les semaines d'avant, à la demande.
  const monday = new Date(weekDays(now)[0]); monday.setDate(monday.getDate() - back * 7);
  const from = midnight(monday);
  // Une recherche porte sur tout le passé, pas seulement sur les jours affichés.
  const rows = all.filter((r) => (q ? matchesLine(r, q) : r.start >= from));
  const next = all.find((r) => r.end > now && !(r.event && !isImportant(r.event, settings)));
  const out = []; let day = null; let week = null; let box = null; let nowDone = false;
  const nowLine = () => { nowDone = true; return el('div', { className: 'now', id: 'now', textContent: `Maintenant · ${hm(now)}` }); };
  const open = (t) => {
    // Changement de semaine : un intertitre sépare les deux.
    const w = midnight(weekDays(t)[0]);
    if (w !== week) { week = w; out.push(el('div', { className: 'lweek', role: 'heading', ariaLevel: '2', title: `Semaine ${weekNumber(t)}` }, weekTitle(t), el('span', { className: 'num', textContent: `S${weekNumber(t)}` }))); }
    day = midnight(t); box = el('section', { className: `lday${day === midnight(now) ? ' today' : ''}` }, el('h3', { textContent: dayName(t) })); out.push(box);
  };
  for (const r of rows) {
    if (!q && !nowDone && r.end > now) {
      if (midnight(r.start) > midnight(now) && day !== midnight(now)) open(now);
      if (midnight(r.start) === midnight(now) && day !== midnight(now)) open(now);
      box.append(nowLine());
    }
    if (midnight(r.start) !== day) open(r.start);
    box.append(rowNode(r, now, next));
  }
  if (!q && !nowDone) { if (day !== midnight(now)) open(now); box.append(nowLine()); }
  if (q && !rows.length) out.push(el('p', { className: 'muted', textContent: 'Aucune réunion ne correspond.' }));
  $('line').replaceChildren(...out);
  $('older').hidden = !!q || !(all.some((r) => r.start < from) || (dashboardEnabled(settings) && (direct || back < BACK_CACHE)));
  $('later').hidden = !!q || !dashboardEnabled(settings) || (ahead >= AHEAD_MAX && !loading);
  // À l'ouverture, la page suit la réunion visée tant que le fil se remplit (agenda en cache, puis relu).
  if (!placed && !q) goNow('auto');
}
/** Au milieu de la fenêtre : la réunion en cours, sinon la prochaine, sinon la ligne « Maintenant ». */
const goNow = (behavior = 'smooth') => ($('line').querySelector('.lrow.live, .lrow.next') || $('now'))?.scrollIntoView({ block: 'center', behavior });
for (const n of ['wheel', 'touchstart', 'pointerdown', 'keydown']) addEventListener(n, () => { placed = true; }, { passive: true });

function note(text, link, id = 'note') {
  for (const n of ['note', 'later-note']) { $(n).replaceChildren(...(n === id ? [text, ...(link ? [' ', link] : [])] : [])); $(n).hidden = n !== id || !text; }
}

const weekName = (t) => `la semaine du ${new Date(weekDays(t)[0]).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
const settingsLink = (textContent) => el('a', { href: '../options/options.html#services/exp-dashboard', target: '_blank', textContent });
/** Message après une lecture (près du bouton « Semaine suivante » s'il s'agit d'elle) : ce qui n'a pas pu être lu et pourquoi, ou une semaine demandée mais vide. */
function sayRead(got, lost, week) {
  const at = week || lost ? 'later-note' : 'note';
  if (got.error) return note(`Agenda illisible${lost ? ` pour ${weekName(lost)}` : ''} : ${got.error}`, null, at);
  if (got.missing && !got.events.length) return note('Aucune source d’agenda disponible.', settingsLink('Réglages du tableau de bord'));
  if (lost) {
    const why = got.source === 'onglet Outlook' ? 'Outlook ne s’est pas ouvert, il demande peut-être une connexion' : 'aucune source d’agenda disponible ne la donne';
    return note(`Impossible de lire ${weekName(lost)}\u00a0: ${why}.`, settingsLink('Choisir la source'), at);
  }
  const days = week ? weekDays(week).map(midnight) : [];
  note(week && !got.events.some((e) => days.includes(midnight(e.start))) ? `Aucune réunion ${weekName(week).replace('la', 'dans la')}.` : '', null, at);
}

let reading = 0;
/** Agenda : ce qui est en cache d'abord, puis la lecture (parfois longue, par un modèle). `more` : une semaine de plus. */
async function readAgenda({ refresh = false, more = false } = {}) {
  if (!dashboardEnabled(settings)) {
    note('Vos réunions à venir s’affichent ici une fois l’agenda branché.', settingsLink('Activer le tableau de bord'));
    return;
  }
  const mine = ++reading;
  $('refresh').disabled = $('later').disabled = true;
  const now = Date.now();
  const week = (i) => now + i * 7 * DAY;
  const target = more ? ++ahead : 0;
  if (more) asked.add(target);
  loading = more;
  // Semaines suivantes déjà lues : affichées d'emblée.
  while (ahead < AHEAD_MAX && !(await weeksAgenda([week(ahead + 1)], { read: false })).unread.length) ahead += 1;
  const shown = Array.from({ length: ahead + 1 }, (_, i) => i);
  const cached = (await weeksAgenda(shown.map(week), { read: false })).events;
  if (mine !== reading) return;
  // Microsoft 365 n'a pas de cache : pendant la lecture, ce qui est déjà affiché reste.
  events = [...past, ...(cached.length ? cached : events.filter((e) => e.start >= midnight(now)))]; render();
  const t0 = Date.now();
  const tick = () => { const s = Math.round((Date.now() - t0) / 1000); $('progress').textContent = `Lecture de l’agenda…${s >= 3 ? ` ${s} s` : ''}`; if (more) $('later').textContent = `Lecture de ${weekName(week(target))}…${s >= 3 ? ` ${s} s` : ''}`; };
  tick(); const timer = setInterval(tick, 1000);
  try {
    const kept = refresh ? [] : shown.filter((i) => !asked.has(i));
    const got = await weeksAgenda(shown.filter((i) => !kept.includes(i)).map(week), { refresh: refresh || (more && failed === target ? [week(target)] : false), open: more ? week(target) : null });
    if (kept.length) got.events.push(...(await weeksAgenda(kept.map(week), { read: false })).events);
    if (mine !== reading) return;
    if (got.events.length || !got.error) events = [...past, ...got.events];
    // Semaine suivante illisible : elle n'est pas comptée comme affichée, le bouton reste pour réessayer.
    failed = shown.find((i) => i && got.unread.includes(week(i))) || 0;
    if (failed) { for (let i = failed; i <= ahead; i++) asked.delete(i); ahead = failed - 1; }
    loading = false;
    sayRead(got, failed && week(failed), target && week(target));
    render();
  } finally {
    clearInterval(timer);
    if (mine === reading) { $('progress').textContent = ''; $('later').textContent = 'Semaine suivante'; $('refresh').disabled = $('later').disabled = loading = false; }
  }
}

$('filter').addEventListener('input', render);
$('go-now').addEventListener('click', () => { $('filter').value = ''; render(); goNow(); });
$('older').addEventListener('click', async () => {
  // Une semaine de plus : son agenda (en cache, ou lu directement avec Microsoft 365), ses enregistrements et ses conversations.
  $('older').disabled = true; $('older').textContent = 'Lecture de la semaine précédente…';
  try {
    if (dashboardEnabled(settings)) {
      const got = await weeksAgenda([Date.now() - (back + 1) * 7 * DAY], { read: 'direct' }).catch(() => ({ events: [] }));
      past = [...got.events, ...past]; events = [...got.events, ...events];
    }
    // La lecture reste sur la même réunion quand les plus anciennes s'ajoutent au-dessus.
    const before = document.documentElement.scrollHeight;
    back += 1; render();
    scrollBy(0, document.documentElement.scrollHeight - before);
  } finally { $('older').disabled = false; $('older').textContent = 'Semaine précédente'; }
});
$('later').addEventListener('click', () => readAgenda({ more: true }).catch((e) => note(e.message)));
$('refresh').addEventListener('click', () => (view === 'day' ? showDay({ refresh: true }) : readAgenda({ refresh: true }).catch((e) => note(e.message))));
// Enregistrer hors agenda : une conversation prête à enregistrer, ou l'enregistreur (Mia normale).
$('record').addEventListener('click', () => (talk() ? openContext(freeMeetingContext()) : chrome.tabs.create({ url: chrome.runtime.getURL('record/recorder.html') })));

const local = async () => {
  const { recMeetings = [] } = await chrome.storage.local.get('recMeetings');
  [meetings, convs] = [recMeetings, await allConversations().catch(() => [])];
};

// ---------- Vues : le fil ou le jour par jour ----------
const VIEWS = ['line', 'day'];
let view = null; let lineStarted = false;
async function show(v, { keep = false } = {}) {
  view = v;
  for (const b of $('views').children) b.setAttribute('aria-selected', String(b.dataset.view === v));
  $('line-view').hidden = v !== 'line'; $('day').hidden = v !== 'day';
  if (v === 'day') { if (keep) history.replaceState(null, '', 'meetings.html?view=day'); return showDay(); }
  if (keep) history.replaceState(null, '', 'meetings.html?view=line');
  document.title = 'Mia — mes réunions';
  if (lineStarted) { render(); return goNow('auto'); }
  lineStarted = true;
  render();
  setInterval(() => { if (view === 'line') render(); }, 60000);
  await readAgenda().finally(() => { placed = true; });
}
for (const b of $('views').children) {
  b.addEventListener('click', () => {
    if (b.dataset.view === view) return;
    // Vue choisie : retenue pour la prochaine ouverture (réglage synchronisé).
    saveSettings({ dashboard: { view: b.dataset.view } }).catch(() => {});
    show(b.dataset.view, { keep: true }).catch((e) => note(e.message));
  });
}

(async () => {
  settings = await getSettings();
  // Mode Normal ou Conversation choisi dans une autre page de Mia : la page suit.
  chrome.storage.onChanged.addListener(async (ch, area) => {
    if (area !== 'local' || !ch.settings) return;
    const next = await getSettings();
    if (convFirst(next, 'meetings') !== talk() || dashboardEnabled(next) !== dashboardEnabled(settings)) location.reload();
  });
  const params = new URLSearchParams(location.search);
  // Fiche d'une réunion : page large, sans les vues.
  if (params.get('event')) { document.querySelector('main').classList.remove('line'); return showMeeting(params.get('event')); }
  for (const id of ['views', 'refresh', 'record']) $(id).hidden = false;
  direct = ['auto', 'm365'].includes(settings.dashboard?.source || 'auto') && !!(await m365Status().catch(() => ({}))).connected;
  await local();
  chrome.storage.onChanged.addListener(async (ch, area) => {
    if (area !== 'local' || !(ch.recMeetings || convChanges(ch))) return;
    await local(); if (lineStarted) render();
  });
  // Vue : celle de l'adresse, sinon la dernière choisie, sinon le fil en conversation et le jour par jour dans Mia normale.
  const asked = params.get('view') || (params.get('day') ? 'day' : settings.dashboard?.view);
  await show(VIEWS.includes(asked) ? asked : talk() ? 'line' : 'day');
})().catch((e) => note(e.message));
