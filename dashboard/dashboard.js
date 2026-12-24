// Tableau de bord (expérimental) : la liste des réunions du jour (ou d'un autre jour de la semaine), et l'onglet sur mesure d'une réunion
// (informations, fiche de préparation, module de transcription pré-rempli avec les participants).
import { getSettings, getConversations } from '../lib/storage.js';
import { askPanel } from '../lib/panel.js';
import { dayEvents, readOutlookAttendees, canReadAttendees, cachedDay, dayKey, parseDayKey, weekDays, workWeek, findEvent, isImportant, everyone, ensurePrep, cachedPrep, dashboardEnabled, meetingPageUrl, markSeen } from '../lib/dashboard.js';
import { renderMarkdown, enableImagePreviews } from '../lib/markdown.js';
import { cleanSelectionCopy } from '../lib/clipboard.js';
import { icon } from '../sidepanel/icons.js';
import { convFirst, openContext, eventContext } from '../lib/convcontext.js';
enableImagePreviews(); // images des réponses : chargées au clic seulement
cleanSelectionCopy('#m-prep');

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c != null && c !== '')); return n; };
const hm = (t) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(t);
const day = (t) => new Date(t).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

/** Indicateur d'attente animé, avec les secondes écoulées (la lecture par un modèle prend parfois une minute). */
function loading(text) {
  const t0 = Date.now();
  const secs = el('span', { className: 'secs' });
  const timer = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); secs.textContent = s >= 3 ? `${s} s` : ''; }, 1000);
  const label = el('span', { textContent: text });
  return { box: el('div', { className: 'loading', role: 'status' }, el('span', { className: 'spinner' }), label, secs), stop: () => clearInterval(timer), say: (t) => { label.textContent = t; } };
}

let windowId = null;
chrome.windows.getCurrent().then((w) => { windowId = w.id; }).catch(() => {});

// ---------- Liste du jour ----------

// Jour affiché (paramètre « day » de l'adresse, aujourd'hui par défaut).
const params = new URLSearchParams(location.search);
let shownDay = parseDayKey(params.get('day')) ?? Date.now();
const isToday = (t) => new Date(t).toDateString() === new Date().toDateString();
const dayTitle = (t) => (isToday(t) ? "Aujourd'hui" : day(t).replace(/^./, (c) => c.toUpperCase()));
let reading = 0; // dernière lecture lancée : une lecture plus ancienne (changement de jour entre-temps) n'affiche rien

/** Les jours de la semaine affichée (semaine de travail ou entière, selon les réglages), le jour choisi en surbrillance. */
function renderWeek(settings) {
  const fmt = (t, o) => new Date(t).toLocaleDateString('fr-FR', o);
  const days = weekDays(shownDay, { work: workWeek(settings) });
  $('week').style.gridTemplateColumns = `repeat(${days.length}, 1fr)`;
  $('week').replaceChildren(...days.map((t) => {
    const b = el('button', { type: 'button', className: `wday${isToday(t) ? ' today' : ''}`, title: day(t) },
      el('span', { className: 'wd', textContent: fmt(t, { weekday: 'short' }) }), el('span', { className: 'dn', textContent: fmt(t, { day: 'numeric' }) }));
    if (dayKey(t) === dayKey(shownDay)) b.setAttribute('aria-current', 'date');
    b.addEventListener('click', () => selectDay(t));
    return b;
  }));
}

function selectDay(t) {
  if (dayKey(t) === dayKey(shownDay)) return;
  shownDay = t;
  history.replaceState(null, '', isToday(t) ? 'dashboard.html' : `dashboard.html?day=${dayKey(t)}`);
  $('events').replaceChildren(); $('source').replaceChildren();
  showDay();
}

async function showDay({ refresh = false } = {}) {
  $('day').hidden = false;
  const settings = await getSettings();
  if (!dashboardEnabled(settings)) {
    note('Le tableau de bord est une fonction expérimentale : activez-la dans Réglages → Expérimental.');
    return;
  }
  // Barre des jours décochée (Réglages) : seulement la journée en cours, comme avant son arrivée.
  const week = settings.dashboard?.week !== false;
  if (!week && !isToday(shownDay)) { shownDay = Date.now(); history.replaceState(null, '', 'dashboard.html'); }
  const date = shownDay, mine = ++reading;
  $('day-title').textContent = dayTitle(date);
  document.title = isToday(date) ? 'Mia — tableau de bord' : `Mia — ${day(date)}`;
  $('week').hidden = !week;
  if (week) renderWeek(settings);
  // Réunions déjà connues pour ce jour (même périmées) : affichées tout de suite, remplacées à l'arrivée des nouvelles.
  if (!$('events').querySelector('.event')) {
    const old = await cachedDay(date);
    if (mine !== reading) return;
    if (old?.events?.length) await renderDay(old, settings);
  }
  const shown = !!$('events').querySelector('.event');
  const wait = loading(shown ? 'Mise à jour…' : 'Lecture de votre agenda…');
  if (shown) $('source').replaceChildren(wait.box);
  else {
    $('day-note').hidden = true;
    $('events').replaceChildren(wait.box, ...[1, 2, 3].map(() => el('div', { className: 'skeleton' })));
  }
  $('refresh').disabled = true;
  let agenda;
  try { agenda = await dayEvents({ date, refresh }); } catch (e) {
    if (mine !== reading) return;
    if (!shown) $('events').replaceChildren();
    $('source').replaceChildren();
    note(`Agenda illisible : ${e.message}`);
    return;
  } finally { wait.stop(); if (mine === reading) $('refresh').disabled = false; }
  if (mine !== reading) return;
  if (agenda.missing) {
    $('events').replaceChildren();
    $('source').replaceChildren();
    const why = {
      m365: 'Microsoft 365 n’est pas connecté (Réglages → Services).',
      workiq: 'le connecteur Work IQ n’est pas connecté dans la CLI Copilot (Réglages → Modèle → Copilot CLI → serveurs MCP).',
      google: 'le connecteur Google n’est pas connecté dans la CLI Copilot (Réglages → Modèle → Copilot CLI → serveurs MCP).',
      outlook: 'aucun onglet Outlook n’est ouvert sur le calendrier. Ouvrez-en un, ou cochez « Ouvrir Outlook dans une fenêtre à part si besoin » (Réglages → Fonctions & services → Tableau de bord).',
    }[agenda.pick];
    note(why ? `Agenda indisponible : ${why}` : "Aucune source d'agenda : connectez Microsoft 365 (Réglages → Services), ou passez en mode Copilot CLI avec le connecteur Work IQ ou Google, ou ouvrez Outlook sur le calendrier dans un onglet.");
    return;
  }
  await renderDay(agenda, settings);
}

async function renderDay(agenda, settings) {
  $('day-note').hidden = true;
  $('source').textContent = agenda.source ? `Source : ${agenda.source}` : '';
  const now = Date.now();
  const lead = (settings.dashboard?.lead ?? 15) * 60000;
  // Fiches déjà rédigées : consultables avant l'heure.
  const ready = new Set((await Promise.all(agenda.events.map(async (e) => ((await cachedPrep(e)) ? e.id : null)))).filter(Boolean));
  const badge = (e, important) => {
    if (ready.has(e.id)) return ['fiche prête', 'ready'];
    if (!important) return ['ignorée', 'off'];
    if (e.end < now) return ['passée', 'off'];
    return e.start - lead > now ? [`fiche à ${hm(e.start - lead)}`, ''] : ['à préparer', ''];
  };
  $('events').replaceChildren(...(agenda.events.length ? agenda.events.map((e) => {
    const important = isImportant(e, settings);
    const [label, kind] = badge(e, important);
    const who = e.attendees.length ? `${e.attendees.length} participant(s)${e.organizer ? ` · ${e.organizer}` : ''}` : 'sans autre participant';
    const link = el('a', { className: `event${e.end < now ? ' past' : ''}`, href: meetingPageUrl(e.id, isToday(e.start) ? '' : dayKey(e.start)) },
      el('span', { className: 't', textContent: `${hm(e.start)} – ${hm(e.end)}` }),
      el('span', { className: 'what' }, el('span', { className: 's', textContent: e.subject }),
        el('span', { className: 'meta muted small' },
          e.location ? el('span', { className: 'room', title: e.location }, icon('pin', 'ico'), el('span', { textContent: e.location })) : null,
          el('span', { className: 'who', textContent: who }))),
      el('span', { className: `badge${kind ? ` ${kind}` : ''}`, textContent: label }));
    // Tout en conversation (expérimental) : la réunion ouvre sa conversation plutôt que sa fiche.
    if (convFirst(settings, 'meetings')) link.addEventListener('click', (ev) => { if (!ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); openContext(eventContext(e)); } });
    return link;
  }) : [el('p', { className: 'muted', textContent: isToday(shownDay) ? "Aucune réunion aujourd'hui." : 'Aucune réunion ce jour-là.' })]));
}

function note(text) { $('day-note').textContent = text; $('day-note').hidden = false; }
$('refresh').addEventListener('click', () => showDay({ refresh: true }));

// ---------- Onglet d'une réunion ----------

async function showMeeting(id) {
  $('meeting').hidden = false;
  $('to-day').hidden = false;
  if (!isToday(shownDay)) { $('to-day').href = `dashboard.html?day=${dayKey(shownDay)}`; $('to-day').textContent = `← ${dayTitle(shownDay)}`; }
  const wait = loading('Lecture de votre agenda…');
  $('m-when').replaceChildren(wait.box);
  const event = await findEvent(id, shownDay).catch(() => null).finally(wait.stop);
  $('m-when').replaceChildren();
  if (!event) {
    $('m-subject').textContent = isToday(shownDay) ? 'Réunion introuvable dans l’agenda du jour' : `Réunion introuvable dans l’agenda du ${day(shownDay)}`;
    return;
  }
  // Fiche consultée par l'utilisateur (onglet au premier plan) : elle ne s'ouvrira plus d'elle-même.
  const seen = () => { if (document.visibilityState === 'visible') markSeen(event).catch(() => {}); };
  seen(); document.addEventListener('visibilitychange', seen);
  document.title = `${hm(event.start)} · ${event.subject}`;
  $('m-subject').textContent = event.subject;
  $('m-when').textContent = `${day(event.start)} · ${hm(event.start)} – ${hm(event.end)}`;
  $('m-meta').textContent = [event.organizer && `Organisée par ${event.organizer}`, event.location].filter(Boolean).join(' · ');
  const paintJoin = () => { if (event.joinUrl) { $('m-join').href = event.joinUrl; $('m-join').hidden = false; } };
  paintJoin();
  const tick = () => {
    const min = Math.round((event.start - Date.now()) / 60000);
    $('m-countdown').textContent = min > 0 ? `dans ${min} min` : Date.now() < event.end ? 'en cours' : 'terminée';
  };
  tick(); setInterval(tick, 30000);
  const userName = (await getSettings()).userName;
  let people = everyone(event, userName);
  const rec = chrome.runtime.getURL(`record/recorder.html?title=${encodeURIComponent(event.subject)}&people=${encodeURIComponent(people.join('\n'))}`);
  const paintPeople = () => $('m-people').replaceChildren(...(event.attendees.length ? people.map((n) => el('span', { textContent: n })) : [el('span', { textContent: 'Aucun autre participant' })]));
  paintPeople();
  // Agenda lu dans un onglet Outlook : la grille ne donne pas les participants. Ils sont lus d'eux-mêmes sur la fiche
  // de l'événement à l'ouverture de la page ; le bouton sert à réessayer après un échec.
  let peopleRead = null;
  if (await canReadAttendees(event, shownDay).catch(() => false)) {
    const btn = $('m-read-people'); btn.hidden = false;
    const readPeople = async () => {
      btn.disabled = true; $('m-people-note').hidden = false;
      $('m-people-note').replaceChildren(el('span', { className: 'spinner' }), el('span', { textContent: 'Lecture des participants dans Outlook…' }));
      try {
        const got = await readOutlookAttendees(event, shownDay);
        event.attendees = got.attendees; event.joinUrl = got.joinUrl; paintJoin();
        people = everyone(event, userName); paintPeople();
        const url = chrome.runtime.getURL(`record/recorder.html?title=${encodeURIComponent(event.subject)}&people=${encodeURIComponent(people.join('\n'))}`);
        $('m-rec').src = `${url}&embed=1`; $('m-rec-open').href = url;
        $('m-people-note').hidden = true; btn.hidden = true;
      } catch (e) { $('m-people-note').textContent = `Lecture impossible : ${e.message}`; btn.disabled = false; }
    };
    btn.addEventListener('click', readPeople);
    peopleRead = readPeople();
  }
  if (event.preview) { $('m-desc').textContent = event.preview; $('m-desc-box').hidden = false; }

  // Module de transcription, pré-rempli avec le titre et les participants.
  $('m-rec').src = `${rec}&embed=1`;
  $('m-rec-open').href = rec;

  // Discuter de la réunion dans le chat de Mia.
  $('m-chat').addEventListener('click', () => {
    const prep = $('m-prep').dataset.text || '';
    askPanel(windowId, {
      mode: 'global', fresh: true, autoSend: false,
      newConv: { id: crypto.randomUUID(), title: `Réunion : ${event.subject}` },
      attachments: [{ kind: 'text', name: `Réunion – ${event.subject}`, text: `Identifiant de la réunion (pour meeting_prep_read et meeting_prep_update) : ${event.id}\nObjet : ${event.subject}\nQuand : ${day(event.start)} ${hm(event.start)}–${hm(event.end)}\nOrganisée par : ${event.organizer}\nParticipants : ${event.attendees.join(', ')}\n\n${event.preview}\n\n${prep ? `Fiche de préparation :\n${prep}` : ''}` }],
      text: '',
    });
  });

  // Fiche à rédiger : elle attend les participants lus dans Outlook (sinon elle les ignorerait).
  if (peopleRead && !(await cachedPrep(event))) {
    const wait = loading('Lecture des participants avant la préparation…');
    $('m-prep').replaceChildren(wait.box);
    await peopleRead; wait.stop();
  }
  await renderPrep(event);
  // Fiche modifiée depuis le chat : l'afficher sans recharger la page.
  chrome.storage.onChanged.addListener(async (ch, area) => {
    if (area !== 'local' || !ch.dashboardPreps) return;
    const text = ch.dashboardPreps.newValue?.[event.id]?.text;
    if (text && text !== $('m-prep').dataset.text) { $('m-prep').innerHTML = renderMarkdown(text); $('m-prep').dataset.text = text; }
  });
  $('m-prep-again').addEventListener('click', () => renderPrep(event, { again: true }));
}

async function renderPrep(event, { again = false } = {}) {
  const box = $('m-prep');
  const show = (text) => { box.innerHTML = renderMarkdown(text); box.dataset.text = text; };
  const cached = again ? null : await cachedPrep(event);
  if (cached) return show(cached);
  // Pendant la préparation : roue et durée jusqu'à la fiche terminée, étapes de Mia en direct, fiche écrite au fil de l'eau.
  const wait = loading('Mia prépare la réunion…');
  const steps = el('ul', { className: 'prep-steps' });
  const draft = el('div', { className: 'prep-draft' });
  box.replaceChildren(wait.box, steps, draft);
  $('m-prep-again').disabled = true;
  const rows = new Map();
  const onStep = (s) => {
    let li = rows.get(s.id);
    if (!li) { li = el('li'); rows.set(s.id, li); steps.append(li); }
    li.className = s.state;
    li.replaceChildren(s.state === 'run' ? el('span', { className: 'spinner' }) : icon(s.state === 'ok' ? 'check' : 'x', 'ico'), el('span', { textContent: s.text, title: s.text }));
  };
  try {
    show(await ensurePrep(event, { again, onStep, onDelta: (_, full) => { wait.say('Mia rédige la fiche…'); draft.innerHTML = renderMarkdown(full); } }));
  } catch (e) {
    box.replaceChildren(el('p', { className: 'wait', textContent: `Préparation impossible : ${e.message}` }));
  } finally { wait.stop(); $('m-prep-again').disabled = false; }
}

const id = params.get('event');
if (id) showMeeting(id); else showDay();
