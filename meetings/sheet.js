// Mes réunions, fiche d'une réunion (Mia normale) : informations, fiche de préparation, module de transcription pré-rempli
// avec les participants.
import { getSettings } from '../lib/storage.js';
import { askPanel } from '../lib/panel.js';
import { readOutlookAttendees, canReadAttendees, parseDayKey, findEvent, everyone, ensurePrep, cachedPrep, markSeen } from '../lib/dashboard.js';
import { renderMarkdown, enableImagePreviews } from '../lib/markdown.js';
import { cleanSelectionCopy } from '../lib/clipboard.js';
import { icon } from '../sidepanel/icons.js';
import { eventContext } from '../lib/convcontext.js';
import { kitOn } from '../lib/meetingkit.js';
import { showKit } from './kit.js';
import { $, el, hm, longDay, isToday, dayTitle, dayUrl, loading } from './ui.js';
enableImagePreviews(); // images des réponses : chargées au clic seulement
cleanSelectionCopy('#m-prep');

let windowId = null;
chrome.windows.getCurrent().then((w) => { windowId = w.id; }).catch(() => {});
// Jour de la réunion (paramètre « day » de l'adresse, aujourd'hui par défaut).
const params = new URLSearchParams(location.search);
const shownDay = parseDayKey(params.get('day')) ?? Date.now();

export async function showMeeting(id) {
  $('meeting').hidden = false;
  $('to-day').hidden = false;
  if (!isToday(shownDay)) { $('to-day').href = dayUrl(shownDay); $('to-day').textContent = `← ${dayTitle(shownDay)}`; }
  const wait = loading('Lecture de votre agenda…');
  $('m-when').replaceChildren(wait.box);
  const event = await findEvent(id, shownDay, { title: params.get('titre') || '', start: Number(params.get('debut')) }).catch(() => null).finally(wait.stop);
  $('m-when').replaceChildren();
  if (!event) {
    $('m-subject').textContent = isToday(shownDay) ? 'Réunion introuvable dans l’agenda du jour' : `Réunion introuvable dans l’agenda du ${longDay(shownDay)}`;
    return;
  }
  // Fiche consultée par l'utilisateur (onglet au premier plan) : elle ne s'ouvrira plus d'elle-même.
  const seen = () => { if (document.visibilityState === 'visible') markSeen(event).catch(() => {}); };
  seen(); document.addEventListener('visibilitychange', seen);
  document.title = `${hm(event.start)} · ${event.subject}`;
  $('m-subject').textContent = event.subject;
  $('m-when').textContent = `${longDay(event.start)} · ${hm(event.start)} – ${hm(event.end)}`;
  $('m-meta').textContent = [event.organizer && `Organisée par ${event.organizer}`, event.location].filter(Boolean).join(' · ');
  const paintJoin = () => { if (event.joinUrl) { $('m-join').href = event.joinUrl; $('m-join').hidden = false; } };
  paintJoin();
  const tick = () => {
    const min = Math.round((event.start - Date.now()) / 60000);
    $('m-countdown').textContent = min > 0 ? `dans ${min} min` : Date.now() < event.end ? 'en cours' : 'terminée';
  };
  tick(); setInterval(tick, 30000);
  const settings = await getSettings();
  const { userName } = settings;
  // Animer : l'appel et la page de la réunion. Repris quand l'heure tourne ou que le lien de l'appel arrive d'Outlook.
  const paintKit = () => showKit($('m-kit'), kitOn(settings) ? eventContext(event) : null);
  paintKit(); setInterval(paintKit, 30000);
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
        event.attendees = got.attendees; event.joinUrl = got.joinUrl; paintJoin(); paintKit();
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
      attachments: [{ kind: 'text', name: `Réunion – ${event.subject}`, text: `Identifiant de la réunion (pour meeting_prep_read et meeting_prep_update) : ${event.id}\nObjet : ${event.subject}\nQuand : ${longDay(event.start)} ${hm(event.start)}–${hm(event.end)}\nOrganisée par : ${event.organizer}\nParticipants : ${event.attendees.join(', ')}\n\n${event.preview}\n\n${prep ? `Fiche de préparation :\n${prep}` : ''}` }],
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

