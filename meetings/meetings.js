// Mes réunions (tout en conversation, expérimental) : passées, en cours et à venir sur un même fil. Un clic ouvre la
// conversation de la réunion : on la prépare, on l'enregistre, puis on revient sur ce qui s'est dit, au même endroit.
import { getSettings, getConversations } from '../lib/storage.js';
import { dashboardEnabled, isImportant, weeksAgenda } from '../lib/dashboard.js';
import { convFirst, openContext, openConversation, freeMeetingContext, linkMeeting } from '../lib/convcontext.js';
import { meetingLine, matchesLine } from '../lib/meetingline.js';
import { icon } from '../sidepanel/icons.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c != null && c !== '')); return n; };
const hm = (t) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(t);
const DAY = 86400000;
const midnight = (t) => new Date(t).setHours(0, 0, 0, 0);
const dayName = (t) => {
  const n = Math.round((midnight(t) - midnight(Date.now())) / DAY);
  if (n >= -1 && n <= 1) return ['Hier', "Aujourd'hui", 'Demain'][n + 1];
  return new Date(t).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};

let settings = null; let events = []; let meetings = []; let convs = [];
let back = 14;    // jours passés affichés
let ahead = 0;    // semaines suivantes chargées
let placed = false; // la page s'est déjà placée sur « Maintenant »

async function openRow(r) {
  // Enregistrée mais pas transcrite, sans conversation : l'enregistreur termine la transcription.
  if (!r.conv && r.meeting && !r.meeting.segments?.length) return chrome.tabs.create({ url: chrome.runtime.getURL(`record/recorder.html?meeting=${encodeURIComponent(r.meeting.id)}`) });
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
  const mark = (on, name, title) => (on ? el('span', { className: 'on', title }, icon(name, 'ico')) : null);
  const b = el('button', { type: 'button', className: `lrow ${when}${r === next ? ' next' : ''}${r.event && !r.meeting && !r.conv && !isImportant(r.event, settings) ? ' off' : ''}`,
    title: r.conv ? 'Reprendre la conversation de cette réunion' : r.start > now ? 'Préparer cette réunion avec Mia' : 'Parler de cette réunion avec Mia' },
  el('span', { className: 't', textContent: hm(r.start) }),
  el('span', { className: 'what' }, el('span', { className: 's', textContent: r.title }), who ? el('span', { className: 'who muted small', textContent: who, title: r.people.join(', ') }) : null),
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
  const from = midnight(now) - back * DAY;
  // Une recherche porte sur tout le passé, pas seulement sur les jours affichés.
  const rows = all.filter((r) => (q ? matchesLine(r, q) : r.start >= from));
  const next = all.find((r) => r.end > now && !(r.event && !isImportant(r.event, settings)));
  const out = []; let day = null; let box = null; let nowDone = false;
  const nowLine = () => { nowDone = true; return el('div', { className: 'now', id: 'now', textContent: `Maintenant · ${hm(now)}` }); };
  const open = (t) => { day = midnight(t); box = el('section', { className: `lday${day === midnight(now) ? ' today' : ''}` }, el('h2', { textContent: dayName(t) })); out.push(box); };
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
  $('older').hidden = !!q || !all.some((r) => r.start < from);
  $('later').hidden = !!q || !dashboardEnabled(settings) || ahead >= 2;
  if (!placed && !q) { placed = true; goNow('auto'); }
}
const goNow = (behavior = 'smooth') => $('now')?.scrollIntoView({ block: 'center', behavior });

function note(text, link) {
  $('note').replaceChildren(text, ...(link ? [' ', link] : []));
  $('note').hidden = !text;
}

let reading = 0;
/** Agenda : ce qui est en cache d'abord, puis la lecture (parfois longue, par un modèle). */
async function readAgenda({ refresh = false } = {}) {
  if (!dashboardEnabled(settings)) {
    note('Vos réunions à venir s’affichent ici une fois l’agenda branché.', el('a', { href: '../options/options.html#services/exp-dashboard', target: '_blank', textContent: 'Activer le tableau de bord' }));
    return;
  }
  const mine = ++reading;
  const now = Date.now();
  const coming = Array.from({ length: ahead + 1 }, (_, i) => now + i * 7 * DAY);
  const past = (await weeksAgenda([now - 7 * DAY], { read: false })).events;
  const cached = (await weeksAgenda(coming, { read: false })).events;
  if (mine !== reading) return;
  events = [...past, ...(cached.length ? cached : events.filter((e) => e.start >= midnight(now)))]; render();
  const t0 = Date.now();
  const tick = () => { const s = Math.round((Date.now() - t0) / 1000); $('progress').textContent = `Lecture de l’agenda…${s >= 3 ? ` ${s} s` : ''}`; };
  tick(); const timer = setInterval(tick, 1000);
  $('refresh').disabled = $('later').disabled = true;
  try {
    const got = await weeksAgenda(coming, { refresh });
    if (mine !== reading) return;
    if (got.events.length || !got.error) events = [...past, ...got.events];
    note(got.error ? `Agenda illisible : ${got.error}` : got.missing && !got.events.length ? 'Aucune source d’agenda disponible : voir Réglages → Fonctions & services → Tableau de bord.' : '');
    render();
  } finally {
    clearInterval(timer);
    if (mine === reading) { $('progress').textContent = ''; $('refresh').disabled = $('later').disabled = false; }
  }
}

$('filter').addEventListener('input', render);
$('go-now').addEventListener('click', () => { $('filter').value = ''; render(); goNow(); });
$('older').addEventListener('click', () => {
  // La lecture reste sur la même réunion quand les plus anciennes s'ajoutent au-dessus.
  const before = document.documentElement.scrollHeight;
  back += 28; render();
  scrollBy(0, document.documentElement.scrollHeight - before);
});
$('later').addEventListener('click', () => { ahead += 1; readAgenda().catch((e) => note(e.message)); });
$('refresh').addEventListener('click', () => readAgenda({ refresh: true }).catch((e) => note(e.message)));
$('record').addEventListener('click', () => openContext(freeMeetingContext()));

const local = async () => {
  const { recMeetings = [] } = await chrome.storage.local.get('recMeetings');
  [meetings, convs] = [recMeetings, await getConversations().catch(() => [])];
};
(async () => {
  settings = await getSettings();
  // Mode Normal ou Conversation choisi dans une autre page de Mia : la page suit.
  chrome.storage.onChanged.addListener(async (ch, area) => {
    if (area === 'local' && ch.settings && convFirst(await getSettings(), 'meetings') !== convFirst(settings, 'meetings')) location.reload();
  });
  if (!convFirst(settings, 'meetings')) { $('off').hidden = false; for (const n of document.querySelectorAll('.line-tools, .more, .top button')) n.hidden = true; return; }
  await local();
  render();
  chrome.storage.onChanged.addListener(async (ch, area) => {
    if (area !== 'local' || !(ch.recMeetings || ch.conversations)) return;
    await local(); render();
  });
  setInterval(render, 60000);
  await readAgenda();
})().catch((e) => note(e.message));
