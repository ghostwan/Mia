// Mes réunions, vue jour par jour : les réunions d'un jour, la barre de la semaine pour en changer, et les flèches pour
// passer à la semaine d'avant ou d'après.
import { getSettings } from '../lib/storage.js';
import { dayEvents, cachedDay, dayKey, parseDayKey, weekDays, workWeek, isImportant, cachedPrep, dashboardEnabled } from '../lib/dashboard.js';
import { icon } from '../sidepanel/icons.js';
import { $, el, hm, DAY, longDay, isToday, dayTitle, dayUrl, loading, sheetUrl, openEvent } from './ui.js';

// Jour affiché (paramètre « day » de l'adresse, aujourd'hui par défaut).
const params = new URLSearchParams(location.search);
let shownDay = parseDayKey(params.get('day')) ?? Date.now();
let reading = 0; // dernière lecture lancée : une lecture plus ancienne (changement de jour entre-temps) n'affiche rien

/** Les jours de la semaine affichée (semaine de travail ou entière, selon les réglages), le jour choisi en surbrillance. */
function renderWeek(settings) {
  const fmt = (t, o) => new Date(t).toLocaleDateString('fr-FR', o);
  const days = weekDays(shownDay, { work: workWeek(settings) });
  $('week').style.gridTemplateColumns = `repeat(${days.length}, 1fr)`;
  $('week').replaceChildren(...days.map((t) => {
    const b = el('button', { type: 'button', className: `wday${isToday(t) ? ' today' : ''}`, title: longDay(t) },
      el('span', { className: 'wd', textContent: fmt(t, { weekday: 'short' }) }), el('span', { className: 'dn', textContent: fmt(t, { day: 'numeric' }) }));
    if (dayKey(t) === dayKey(shownDay)) b.setAttribute('aria-current', 'date');
    b.addEventListener('click', () => selectDay(t));
    return b;
  }));
}

// Semaine d'avant ou d'après : le même jour de la semaine, sept jours plus tôt ou plus tard.
for (const [id, step] of [['week-prev', -7], ['week-next', 7]]) {
  $(id).append(icon(id === 'week-prev' ? 'prev' : 'next', 'ico'));
  $(id).addEventListener('click', () => { const d = new Date(shownDay); d.setDate(d.getDate() + step); selectDay(d.getTime()); });
}
/** Numéro de semaine ISO (celle du jeudi). */
const weekNumber = (t) => { const thu = new Date(weekDays(t)[0]); thu.setDate(thu.getDate() + 3); return 1 + Math.floor((Date.UTC(thu.getFullYear(), thu.getMonth(), thu.getDate()) - Date.UTC(thu.getFullYear(), 0, 1)) / DAY / 7); };

function selectDay(t) {
  if (dayKey(t) === dayKey(shownDay)) return;
  shownDay = t;
  history.replaceState(null, '', dayUrl(t));
  $('events').replaceChildren(); $('source').replaceChildren();
  showDay();
}

export async function showDay({ refresh = false } = {}) {
  const settings = await getSettings();
  if (!dashboardEnabled(settings)) {
    note('Vos réunions à venir s’affichent ici une fois l’agenda branché : activez le « Tableau de bord des réunions » dans Réglages → Fonctions & services.');
    return;
  }
  // Barre des jours décochée (Réglages) : seulement la journée en cours, comme avant son arrivée.
  const week = settings.dashboard?.week !== false;
  if (!week && !isToday(shownDay)) { shownDay = Date.now(); history.replaceState(null, '', dayUrl(shownDay)); }
  const date = shownDay, mine = ++reading;
  $('day-title').textContent = dayTitle(date);
  document.title = isToday(date) ? 'Mia — mes réunions' : `Mia — ${longDay(date)}`;
  $('weeknav').hidden = !week;
  $('week-num').textContent = `S${weekNumber(date)}`; $('week-num').title = `Semaine ${weekNumber(date)}`;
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
      outlook: 'aucun onglet Outlook n’est ouvert sur le calendrier. Ouvrez-en un, ou cochez « Ouvrir Outlook en arrière-plan si besoin » (Réglages → Fonctions & services → Tableau de bord).',
    }[agenda.pick];
    // Outlook n'atteint que la semaine en cours et les suivantes (bouton « semaine suivante »).
    const past = weekDays(date)[0] < weekDays(Date.now())[0] && ['auto', 'outlook'].includes(agenda.pick || 'auto');
    note(past ? 'Agenda indisponible pour cette semaine passée : dans l’onglet Outlook, Mia ne lit que la semaine en cours et les suivantes.' : why ? `Agenda indisponible : ${why}` : "Aucune source d'agenda : connectez Microsoft 365 (Réglages → Services), ou passez en mode Copilot CLI avec le connecteur Work IQ ou Google, ou ouvrez Outlook sur le calendrier dans un onglet.");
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
    const link = el('a', { className: `event${e.end < now ? ' past' : ''}`, href: sheetUrl(e) },
      el('span', { className: 't' }, hm(e.start), el('span', { className: 'sep', textContent: ' – ' }), el('span', { className: 'end', textContent: hm(e.end) })),
      el('span', { className: 'what' }, el('span', { className: 's', textContent: e.subject }),
        el('span', { className: 'meta muted small' },
          e.location ? el('span', { className: 'room', title: e.location }, icon('pin', 'ico'), el('span', { textContent: e.location })) : null,
          el('span', { className: 'who', textContent: who }))),
      el('span', { className: `badge${kind ? ` ${kind}` : ''}`, textContent: label }));
    // Fiche ou conversation, selon le mode (⌘ clic : la fiche dans un nouvel onglet).
    link.addEventListener('click', (ev) => { if (!ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); openEvent(settings, e); } });
    return link;
  }) : [el('p', { className: 'muted', textContent: isToday(shownDay) ? "Aucune réunion aujourd'hui." : 'Aucune réunion ce jour-là.' })]));
}

function note(text) { $('day-note').textContent = text; $('day-note').hidden = false; }

