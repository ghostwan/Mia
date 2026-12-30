// Séances de travail avec Mia (à l'essai, experimental.workSlots) : des créneaux libres de l'agenda, une tâche qui presse, et une conversation
// déjà préparée qui attend à l'heure dite.
// - work_slots (lecture) : temps libre des prochains jours et tâches de la to-do, à rapprocher par le modèle ; il propose dans un bloc
//   ```creneaux « seance » (lib/widgets.js), une tâche par bloc.
// - work_session (validé) : crée la conversation (contexte « event », donc retrouvée depuis la réunion quand l'agenda est relu, et la tâche),
//   avec la préparation de Mia ; ouvre le formulaire de l'agenda, rempli : l'utilisateur l'enregistre ; pose un rappel à l'heure (alarme).
// Rien d'autre n'est stocké : la séance est sa conversation, synchronisée comme les autres. L'alarme est propre à l'ordinateur.
import { CALENDARS, parseStart, reminderCalendar, reminderUrl, reminderWhen } from './reminders.js';
import { feature, saveConversation } from './storage.js';

export const workSlotsOn = (settings) => !!settings?.experimental?.workSlots;
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
const MIN = 60_000; const QUARTER = 15 * MIN;
const HOURS = { start: 9, lunch: [12.5, 13.5], end: 18 };
const hm = (t) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(t);
const at = (day, hours) => { const d = new Date(day); d.setHours(0, Math.round(hours * 60), 0, 0); return d.getTime(); };
const iso = (t) => { const d = new Date(t); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

/** Temps libre d'un jour, entre 9 h et 18 h, hors déjeuner, au quart d'heure ; jamais avant `now` + 10 min. Un événement de 8 h ou plus (journée entière) ne bloque pas. */
export function freeSlots(events, day, { now = Date.now(), minutes = 60 } = {}) {
  const busy = [[at(day, HOURS.lunch[0]), at(day, HOURS.lunch[1])], ...events.filter((e) => e.end > e.start && e.end - e.start < 8 * 60 * MIN && !/^(annulée?|canceled|cancelled)(?!\p{L})/iu.test(e.subject || '')).map((e) => [e.start, e.end])].sort((a, b) => a[0] - b[0]);
  const up = (t) => Math.ceil(t / QUARTER) * QUARTER; const out = []; let from = up(Math.max(at(day, HOURS.start), now + 10 * MIN)); const end = at(day, HOURS.end);
  for (const [a, b] of [...busy, [end, end]]) { const to = Math.min(a, end); if (to - from >= minutes * MIN) out.push({ start: from, end: to }); from = Math.max(from, up(b)); }
  return out;
}
/** Jours ouvrés à venir, aujourd'hui compris s'il reste du temps. */
export function workDays(count, now = Date.now()) {
  const out = []; for (let i = 0; out.length < count && i < 14; i++) { const d = new Date(now); d.setDate(d.getDate() + i); d.setHours(12, 0, 0, 0); if (d.getDay() % 6 && at(d, HOURS.end) > now + 40 * MIN) out.push(d.getTime()); }
  return out;
}
/** Tâches ouvertes qui méritent une séance : en retard, échéance proche, en cours, épinglées, puis priorité. */
export function pressing(todos, now = Date.now(), max = 12) {
  const today = iso(now).slice(0, 10); const soon = iso(now + 7 * 86400000).slice(0, 10);
  const score = (t) => (t.due && t.due < today ? 100 : t.due && t.due <= soon ? 80 - Math.round((Date.parse(t.due) - Date.parse(today)) / 86400000) * 4 : 0) + (t.doing ? 30 : 0) + (t.pinned ? 20 : 0) + (/^(haute|high|urgent)/i.test(t.priority || '') ? 25 : 0);
  return todos.filter((t) => !t.done && !t.deleted && !t.private).map((t) => ({ t, s: score(t) })).sort((a, b) => b.s - a.s || (b.t.createdAt || 0) - (a.t.createdAt || 0)).slice(0, max).map((x) => x.t);
}

const ALARM = 'mia-seance:';
export const sessionOf = (name) => (String(name).startsWith(ALARM) ? name.slice(ALARM.length) : '');
export const SESSION_NOTE = 'seance:';

/** Conversation d'une séance : la demande, puis la préparation de Mia, avec la réunion et la tâche en contexte. */
export function sessionConversation({ id, title, start, minutes, prep, todo }, { eventContext, todoContext }) {
  const event = eventContext({ id: `seance-${id}`, subject: title, start, end: start + minutes * MIN, preview: 'Séance de travail avec Mia' });
  const when = reminderWhen(new Date(start)); const ask = `Préparons notre séance de travail « ${title} », ${when}.`;
  return { id, mode: 'global', title: `${title} · ${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(start)}`, sent: {}, pageKeys: [], contexts: [event, ...(todo ? [todoContext(todo)] : [])], ...(todo?.private ? { private: true } : {}),
    messages: [{ role: 'user', text: ask, api: `${ask}\nC'est une séance à deux, de ${minutes} minutes${todo ? `, sur ma tâche (id ${todo.id}) « ${todo.title} »` : ''}. Quand je reviendrai ici, reprends ta préparation : vérifie ce qui a changé depuis, puis on avance en échange, pas à ma place.` }, { role: 'assistant', text: prep }] };
}

const GRANT = Symbol('validé');
export const sessionTools = (fn) => ({
  work_slots: {
    long: true,
    def: fn('work_slots', "Pour proposer à l'utilisateur des séances de travail avec toi (« trouve-moi du temps », « quand avancer sur… », « propose-moi des créneaux ») : temps libre de son agenda sur les prochains jours ouvrés, et tâches de sa to-do qui pressent. La réponse dit comment les présenter.", {
      days: { type: 'integer', description: 'Jours ouvrés à regarder, 1 à 5 (3 par défaut)' }, minutes: { type: 'integer', description: 'Durée minimale d’un créneau (60 par défaut)' } }, []),
    max: 14000,
    label: () => 'Temps libre et tâches qui pressent',
    run: async (a, ctx) => {
      const { dayEvents } = await import('./dashboard.js'); const { getTodos } = await import('./todos.js'); // imports tardifs : dashboard.js importe tools.js
      const now = Date.now(); const minutes = Math.min(240, Math.max(15, Math.round(Number(a.minutes)) || 60)); const days = workDays(Math.min(5, Math.max(1, Math.round(Number(a.days)) || 3)), now); const lines = [];
      for (const day of days) {
        const name = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(day); ctx.progress?.(`Lecture de l’agenda : ${name}`);
        try { const got = await dayEvents({ date: day, now }); const free = freeSlots(got.events || [], day, { now, minutes }); lines.push(`- ${name} : ${free.map((s) => `${iso(s.start)} → ${hm(s.end)}`).join(' ; ') || 'rien de libre'} (${(got.events || []).length} réunion(s))`); } catch (e) { lines.push(`- ${name} : agenda illisible (${e.message}). Ne le suppose pas libre.`); }
      }
      const todos = feature(ctx.settings, 'todo') ? pressing(await getTodos(), now) : [];
      return [`Temps libre d'au moins ${minutes} min (9 h – 18 h, hors déjeuner) :\n${lines.join('\n')}`,
        todos.length ? `Tâches ouvertes, les plus pressantes d'abord :\n${todos.map((t) => `- id ${t.id} | ${clip(t.title, 140)}${t.due ? ` | échéance ${t.due}` : ''}${t.doing ? ' | en cours' : ''}${t.priority ? ` | ${t.priority}` : ''}${t.requester ? ` | attendue par ${clip(t.requester, 40)}` : ''}`).join('\n')}` : '',
        `Regarde aussi ce qu'il a dit prendre récemment en réunion (daily…), avec tes outils de réunions, et ses tickets en cours si tu y as accès : un engagement passe avant une tâche sans échéance.
Propose 1 à 3 tâches au plus, celles qui gagnent vraiment à être faites à deux (code, bug, écriture, décision), pas un simple message à envoyer. Pour chacune : une phrase, pourquoi elle et pourquoi maintenant, puis un bloc
\`\`\`creneaux
{"seance":true,"titre":"Objet court","tache":"id de la tâche, s'il y en a un","duree":60,"creneaux":[{"debut":"2026-01-13T14:00","note":"avant l'échéance de jeudi"}]}
\`\`\`
avec 1 à 3 créneaux pris dans le temps libre ci-dessus, jamais le même pour deux tâches, ni un jour férié ou de congé ; laisse-lui de l'air. Quand il en choisit un : cherche de quoi préparer le sujet, puis appelle work_session.`].filter(Boolean).join('\n\n');
    },
  },
  work_session: {
    def: fn('work_session', "Réserve une séance de travail avec toi, quand l'utilisateur a choisi un créneau : crée sa conversation avec ta préparation, et ouvre le formulaire de son agenda, rempli. Avant de l'appeler, réfléchis vraiment au sujet : lis la tâche, le ticket, les échanges ou le code concernés, avec tes outils.", {
      title: { type: 'string', description: 'Objet court, sans « séance »' }, start: { type: 'string', description: 'Début, heure locale, AAAA-MM-JJTHH:MM' }, minutes: { type: 'integer', description: 'Durée (60 par défaut)' }, todo_id: { type: 'string', description: 'Tâche de la to-do' },
      prep: { type: 'string', description: 'Ta préparation, en Markdown, courte : ce qu’il faut obtenir à la fin, ce que tu as trouvé (avec liens), les pistes et ta préférence, ce que tu ne sais pas, et la première question à lui poser' }, calendar: { type: 'string', enum: Object.keys(CALENDARS), description: 'À omettre, sauf si l’outil dit que l’agenda n’est pas connu' } }, ['title', 'start', 'prep']),
    label: (a) => `Séance de travail : ${clip(a.title, 70)}`,
    check: (a, { settings }) => {
      if (!String(a.title || '').trim() || !String(a.prep || '').trim()) throw new Error('title et prep sont obligatoires.');
      const start = parseStart(a.start); if (!start) throw new Error('start : AAAA-MM-JJTHH:MM.'); if (start.getTime() < Date.now()) throw new Error(`ce créneau est déjà passé (${reminderWhen(start)}).`);
      if (!CALENDARS[a.calendar] && !reminderCalendar(settings)) throw new Error("l'agenda de l'utilisateur n'est pas connu : demande-lui Google Agenda ou Outlook, puis rappelle l'outil avec calendar.");
    },
    confirm: async (a) => {
      const { cachedDay } = await import('./dashboard.js'); const start = parseStart(a.start).getTime(); const minutes = Math.min(480, Math.max(15, Math.round(Number(a.minutes)) || 60)); const end = start + minutes * MIN;
      const clash = ((await cachedDay(start).catch(() => null))?.events || []).find((e) => e.start < end && e.end > start && e.end - e.start < 8 * 60 * MIN);
      return { title: 'Réserver cette séance avec Mia ?', action: 'Réserver', refused: "L'utilisateur n'a pas réservé cette séance. Demande-lui un autre moment, ou laisse.",
        note: `${clash ? `Attention, « ${clip(clash.subject, 60)} » est au même moment. ` : ''}Mia crée la conversation, puis ouvre le formulaire de votre agenda : à vous de l’enregistrer.`,
        fields: [{ key: 'title', label: 'Objet' }, { key: 'when', label: 'Quand', show: () => `${reminderWhen(new Date(start))}, ${minutes} min` }, { key: 'prep', label: 'Préparation de Mia', long: true, rows: 10 }], pin: { [GRANT]: { start, minutes } } };
    },
    run: async (a, ctx) => {
      const g = a[GRANT]; if (!g) throw new Error("non validé par l'utilisateur.");
      const { eventContext, todoContext } = await import('./convcontext.js'); const { getTodos } = await import('./todos.js');
      const title = clip(a.title, 160); if (!title) throw new Error('objet vide.'); const todo = a.todo_id ? (await getTodos()).find((t) => t.id === a.todo_id && !t.deleted) : null;
      const conv = sessionConversation({ id: crypto.randomUUID(), title, ...g, prep: String(a.prep).trim(), todo }, { eventContext, todoContext });
      await saveConversation(conv); await chrome.alarms?.create(ALARM + conv.id, { when: g.start });
      const url = chrome.runtime.getURL(`sidepanel/sidepanel.html?conv=${encodeURIComponent(conv.id)}`); const calendar = CALENDARS[a.calendar] ? a.calendar : reminderCalendar(ctx.settings);
      // L'invitation ne porte que le lien : la préparation peut citer des choses qui n'ont pas à partir dans l'agenda.
      await chrome.tabs.create({ url: reminderUrl({ calendar, title, start: new Date(g.start), minutes: g.minutes, details: `Séance de travail avec Mia. Sa conversation, prête, dans Chrome : ${url}` }) });
      return `Conversation prête : [${title}](${url}). Formulaire ouvert dans ${CALENDARS[calendar]} (${reminderWhen(new Date(g.start))}, ${g.minutes} min) : dis à l'utilisateur, en une phrase, de l'enregistrer. Mia le préviendra à l'heure dite sur cet ordinateur ; s'il déplace l'événement dans son agenda, ce rappel-là ne suivra pas.`;
    },
  },
});
