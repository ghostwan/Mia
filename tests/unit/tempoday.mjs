// Proposition Tempo du soir : répartition au quart d'heure dont la somme vaut le temps manquant, réponse du modèle, bloc
// ```tempo, échéance rattrapée quatre jours, Tempo injoignable réessayé sans modèle, garde contre une double saisie.
import lib from '../lib.js';
const { verify, same } = lib;
const DAY = '2026-01-09'; // un vendredi
const at = (s) => new Date(s).getTime();
const store = {
  settings: { provider: 'custom', custom: { baseUrl: 'https://m.test/v1' }, model: { custom: 'mock' }, features: { services: true }, services: { jira: { enabled: true, baseUrl: 'https://j.test' }, tempo: { enabled: true, defaultIssue: 'GEN-1', hoursPerDay: 7, comment: 'Divers' } } },
  focus: [{ id: 'focus:1', issue: 'PROJ-12', title: 'Connexion', startedAt: at(`${DAY}T09:00`), since: null, ms: 7200000, endedAt: at(`${DAY}T11:00`), updatedAt: 1 }],
  dashboardAgendaDays: { [new Date(`${DAY}T12:00`).toDateString()]: { source: 'Google Agenda', day: new Date(`${DAY}T12:00`).toDateString(), at: Date.now(), pick: 'auto', events: [{ id: 'e', subject: 'Point équipe', start: at(`${DAY}T11:00`), end: at(`${DAY}T12:00`), attendees: ['A'] }] } },
};
globalThis.chrome = {
  runtime: { getURL: (p = '') => `chrome-extension://x/${p}`, getManifest: () => ({ version: '1' }) },
  storage: { local: { get: async (k) => (k == null ? store : Object.fromEntries([k].flat().filter((x) => typeof x === 'string' && x in store).map((x) => [x, store[x]]))), set: async (o) => { Object.assign(store, o); }, remove: async () => {} }, session: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } },
  tabs: { query: async () => [] }, history: { search: async () => [{ url: 'https://j.test/browse/PROJ-9?x=1', title: 'PROJ-9 Panne', lastVisitTime: at(`${DAY}T15:00`) }, { url: 'https://autre.test/browse/ZZZ-1', title: 'ailleurs', lastVisitTime: 1 }] },
};
let sheet = { type: 'WORKING_DAY', done: 0 }; let up = true; let asked = []; let answer = {}; const posted = [];
globalThis.fetch = async (url, opt = {}) => {
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  if (/chat\/completions/.test(url)) {
    asked.push(JSON.parse(opt.body));
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(answer) } }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
  }
  if (opt.method === 'POST') { posted.push(JSON.parse(opt.body)); return json({}); }
  if (!up) throw new Error('hors VPN');
  if (/user\/schedule/.test(url)) return json({ days: [{ date: '2026-01-08', requiredSeconds: 25200, type: 'WORKING_DAY' }, { date: DAY, requiredSeconds: 25200, type: sheet.type }] });
  if (/worklogs/.test(url)) return json([...(sheet.done ? [{ started: DAY, timeSpentSeconds: sheet.done, issue: { key: 'GEN-1' } }] : []), { started: '2026-01-08', timeSpentSeconds: 3600, issue: { key: 'TEAM-3' }, comment: 'Point équipe' }]);
  if (/issue\/FAUX/.test(url)) return json({}, 404);
  if (/rest\/api\/2\/issue\//.test(url)) return json({ id: '7', fields: { summary: `Titre ${/issue\/([^?]+)/.exec(url)[1]}` } });
  if (/search/.test(url)) return /updatedBy/.test(decodeURIComponent(url)) ? json({ errorMessages: ['fonction inconnue'] }, 400) : json({ issues: [{ key: 'PROJ-12', fields: { summary: 'Connexion', status: { name: 'En cours' } } }] });
  return json({ key: 'moi', name: 'moi', id: '1' });
};
const { settle, parseAnswer, proposeDay, logDay } = await import('../../lib/tempoday.js');
const R = await import('../../lib/routines.js');
const { widgetBlocks, parseTimes, timesSrc, plainWidgets, widgetLines } = await import('../../lib/widgets.js');
const { getSettings } = await import('../../lib/storage.js');

const row = (issue, minutes, from = 'x') => ({ issue, minutes, comment: '', from });
const brief = (rows) => rows.map((r) => [r.issue, r.minutes]);
const sum = (rows) => rows.reduce((n, r) => n + r.minutes, 0);
same('reste sur le ticket par défaut', brief(settle([row('A-1', 118), row('', 62)], 420, { issue: 'GEN-1' })), [['A-1', 120], ['', 60], ['GEN-1', 240]]);
same('journée vide : tout sur le ticket par défaut', brief(settle([], 420, { issue: 'GEN-1' })), [['GEN-1', 420]]);
same('trop d’heures : ramenées au temps manquant', brief(settle([row('A-1', 480), row('B-1', 360)], 420)), [['A-1', 240], ['B-1', 180]]);
same('journée de 7 h 24 : reliquat ajouté à une ligne', brief(settle([row('A-1', 240), row('B-1', 195)], 444)), [['A-1', 249], ['B-1', 195]]);
for (const [rows, total] of [[[5, 5, 5, 500], 30], [[100, 200, 300], 445], [Array(20).fill(20), 420], [[7], 16]]) {
  const out = settle(rows.map((m, i) => row(`A-${i}`, m)), total);
  verify(`somme exacte (${total})`, sum(out) === total && out.every((r) => r.minutes > 0));
}
same('réponse du modèle nettoyée', parseAnswer('Voici :\n```json\n{"saisies":[{"ticket":"proj-1","heures":1.5,"commentaire":"a\\nb"},{"ticket":"pas une clé","heures":1},{"ticket":"X-1","heures":0}]}\n```').rows, [{ issue: 'PROJ-1', minutes: 90, comment: 'a b', from: '' }, { issue: '', minutes: 60, comment: '', from: '' }]);
let err = ''; try { parseAnswer('désolé'); } catch (e) { err = e.message; } verify('réponse illisible : dite', /illisible/.test(err));

// Proposition complète.
answer = { saisies: [{ ticket: 'PROJ-12', heures: 2, commentaire: 'Connexion', source: 'minuteur' }, { ticket: 'FAUX-1', heures: 1, commentaire: 'Réunion', source: 'agenda' }], note: '' };
let out = await proposeDay({ at: at(`${DAY}T18:00`) });
const facts = asked[0].messages.find((m) => m.role === 'user').content;
verify('relevé : minuteur, agenda, tickets, habitudes', /PROJ-12 · Connexion \| 2 h/.test(facts) && /11:00–12:00 Point équipe/.test(facts) && /PROJ-9 \|/.test(facts) && /TEAM-3 \| Point équipe/.test(facts) && /peut-être par quelqu'un d'autre/.test(facts) && !/ZZZ/.test(facts), facts);
const outils = (asked[0].tools || []).map((t) => t.function.name);
verify('outils de lecture seulement', outils.includes('tempo_timesheet_read') && !outils.includes('tempo_fill_timesheet'));
let block = parseTimes(widgetBlocks(out.text)[0].src);
same('ticket inventé et reste sur le ticket par défaut', block.rows.map((r) => [r.issue, r.minutes, r.title, r.done]), [['PROJ-12', 120, 'Titre PROJ-12', false], ['GEN-1', 60, 'Titre GEN-1', false], ['GEN-1', 240, 'Titre GEN-1', false]]);
same('jour, requis, déjà saisi', [block.day, block.required, block.logged], [DAY, 420, 0]);
verify('autres jours incomplets signalés', /jeudi 8 janvier \(6 h\)/.test(out.text), out.text);
same('bloc relu à l’identique', parseTimes(timesSrc(block)), block);
verify('hors du chat : texte simple', /- 2 h sur PROJ-12 Titre PROJ-12 : Connexion \(pas saisi\)/.test(plainWidgets(out.text)));
verify('rien d’écrit dans Tempo', posted.length === 0);

// Rien à proposer, sans appel au modèle ; congé ; minuteur en marche.
asked = [];
sheet = { type: 'NON_WORKING_DAY', done: 0 }; verify('jour non ouvré', /pas un jour ouvré/.test((await proposeDay({ at: at(`${DAY}T18:00`) })).quiet));
sheet = { type: 'WORKING_DAY', done: 25200 }; verify('journée complète', /déjà complet/.test((await proposeDay({ at: at(`${DAY}T18:00`) })).quiet));
same('modèle pas appelé', asked.length, 0);
sheet.done = 0; answer = { absent: true };
out = await proposeDay({ at: at(`${DAY}T18:00`) }); verify('absent : pas de bloc', /absent/.test(out.text) && !widgetBlocks(out.text).length);
store.focus.push({ id: 'focus:2', issue: 'PROJ-9', title: '', startedAt: at(`${DAY}T17:00`), since: null, ms: 3600000, endedAt: null, updatedAt: 1 });
answer = { saisies: [] }; out = await proposeDay({ at: at(`${DAY}T18:00`) });
same('minuteur en cours : son temps laissé de côté', [sum(parseTimes(widgetBlocks(out.text)[0].src).rows), /minuteur tourne encore sur PROJ-9/.test(out.text)], [360, true]);
store.focus.pop();

// Saisie : double saisie signalée, puis écrite si confirmée ; minuteur marqué.
const settings = await getSettings();
const seen = []; const rows = [{ issue: 'PROJ-12', minutes: 120, comment: 'Connexion' }];
sheet.done = 3600;
verify('temps saisi entre-temps : averti, rien d’écrit', /déjà 1 h/.test(await logDay(settings, { day: DAY, rows, known: 0 })) && !posted.length);
same('confirmé : écrit', [await logDay(settings, { day: DAY, rows, known: 0, sure: true, onRow: (i) => seen.push(i) }), seen, posted.map((p) => [p.started, p.timeSpentSeconds, p.comment])], ['', [0], [[DAY, 7200, 'Connexion']]]);
same('minuteur marqué comme saisi', store.focus[0].logged, 120);

// Routine : désactivée au départ, indépendante de l'option expérimentale, rattrapée du vendredi au lundi, réessayée si Tempo est injoignable.
same('par défaut', [(await R.getTempoRoutine()).enabled, (await R.getTempoRoutine()).time], [false, '18:00']);
const r = await R.upsertRoutine({ ...R.TEMPO_ROUTINE, enabled: true, createdAt: at('2026-01-01T00:00'), lastRunAt: at('2026-01-08T18:01') });
same('due le lundi matin, pour le vendredi', (await R.dueRoutines(at('2026-01-12T09:00'))).map((x) => R.lastOccurrence(x, at('2026-01-12T09:00'))), [at(`${DAY}T18:00`)]);
store.settings = { ...store.settings, services: { ...store.settings.services, tempo: { ...store.settings.services.tempo, enabled: false } } };
same('Tempo coupé : pas lancée', (await R.dueRoutines(at('2026-01-12T09:00'))).length, 0);
store.settings.services.tempo.enabled = true;
up = false; asked = [];
let run = await R.runRoutine(r, { now: at(`${DAY}T18:02`), at: at(`${DAY}T18:00`) });
verify('injoignable : dit une fois', /VPN/.test(run.error) && run.routine && !asked.length, run.error);
run = await R.runRoutine((await R.dueRoutines(at(`${DAY}T18:07`)))[0], { now: at(`${DAY}T18:07`), at: at(`${DAY}T18:00`) });
verify('réessayé, sans seconde notification', run.error && run.routine === null);
up = true; sheet.done = 0; answer = { saisies: [] };
run = await R.runRoutine((await R.dueRoutines(at(`${DAY}T18:12`)))[0], { now: at(`${DAY}T18:12`), at: at(`${DAY}T18:00`) });
same('revenu : proposé, plus due', [run.error, (await R.dueRoutines(at(`${DAY}T18:20`))).length, run.routine.lastSummary], ['', 0, '7 h à saisir pour le vendredi 9 janvier. Corrigez au besoin, puis validez.']);
verify('consigne du chat seulement avec Tempo', /```tempo/.test(widgetLines(settings).join()) && !/```tempo/.test(widgetLines({}).join()));
