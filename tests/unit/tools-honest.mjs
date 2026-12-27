// Résultats d'outils qui disent leurs limites : saisie Tempo arrêtée en route, lecture impossible, liste coupée, appel coupé.
import lib from '../lib.js';
const { verify, same } = lib;
const store = { settings: { features: { services: true }, services: { jira: { enabled: true, baseUrl: 'https://j.test' }, tempo: { enabled: true, defaultIssue: 'ABC-1', hoursPerDay: 7 } } } };
globalThis.chrome = { runtime: { getURL: (p = '') => `chrome-extension://x/${p}`, getManifest: () => ({ version: '1' }) }, storage: { local: { get: async (k) => (k == null ? store : Object.fromEntries([k].flat().filter((x) => typeof x === 'string' && x in store).map((x) => [x, store[x]]))), set: async (o) => Object.assign(store, o) }, session: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } }, tabs: { query: async () => [] } };
let worklogs = 'ok'; let count = 15; const posted = [];
globalThis.fetch = async (url, opt = {}) => {
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  if (opt.method === 'POST') { const b = JSON.parse(opt.body); if (b.started === '2026-01-07') return json({ message: 'Période close' }, 400); posted.push(b.started); return json({}); }
  if (/user\/schedule/.test(url)) return json({ days: [{ date: '2026-01-05', requiredSeconds: 25200, type: 'WORKING_DAY' }] });
  if (/worklogs/.test(url)) return worklogs === 'ok' ? json([{ started: '2026-01-05', timeSpentSeconds: 25200 }]) : json({}, 403);
  if (/search/.test(url)) return json({ issues: Array.from({ length: count }, (_, i) => ({ key: `ABC-${i}`, fields: { summary: 's' } })) });
  return json({ key: 'moi', id: '1' });
};
const { getToolkit } = await import('../../lib/tools.js');
const { getSettings } = await import('../../lib/storage.js');
const kit = await getToolkit(await getSettings(), {});
const run = (n, a) => kit.run(n, a, { validated: true });

let out = await run('tempo_fill_timesheet', { entries: ['05', '06', '07', '08'].map((d) => ({ date: `2026-01-${d}` })) });
same('Tempo : saisies faites avant l’échec', posted, ['2026-01-05', '2026-01-06']);
verify('Tempo : le modèle sait ce qui est déjà saisi', /^Erreur/.test(out) && /à ne PAS refaire :\n2026-01-05 .*\n2026-01-06/.test(out), '| et ce qui ne l’est pas', /Pas saisi : 2026-01-07, 2026-01-08/.test(out));
verify('Tempo : échec dès le premier jour, erreur simple', /^Erreur : Tempo a répondu 400/.test(await run('tempo_fill_timesheet', { entries: [{ date: '2026-01-07' }] })));
verify('Tempo : heures lues', /saisi 7 h ✓/.test(await run('tempo_timesheet_read', { from: '2026-01-05', to: '2026-01-05' })));
worklogs = 'refus';
out = await run('tempo_timesheet_read', { from: '2026-01-05', to: '2026-01-05' });
verify('Tempo : heures illisibles, jamais annoncées à 0', /saisi : inconnu/.test(out) && /ATTENTION/.test(out) && !/manque/.test(out));

// Liste coupée : dite au modèle ; liste courte ou vide : rien d'ajouté.
verify('Jira : 15 résultats, limite dite', /\[Liste limitée à 15 résultats/.test(await run('jira_search', { query: 'x' })));
count = 3; verify('Jira : 3 résultats, rien d’ajouté', !/limitée/.test(await run('jira_search', { query: 'x' })));
count = 0; same('Jira : aucun résultat', await run('jira_search', { query: 'x' }), 'Aucun ticket trouvé.');

// Appel d'outil coupé au milieu de ses arguments : jamais exécuté à vide.
const { toolArgs } = await import('../../lib/tools.js');
const cut = { function: { name: 'cr_save', arguments: '{"title":"Point","content":"Déc' } };
const bad = toolArgs(cut);
verify('appel coupé : erreur pour le modèle', /^Erreur/.test(bad.error), '| renvoyé valide au fournisseur', cut.function.arguments === '{}');
same('appel complet', toolArgs({ function: { arguments: '{"a":1}' } }), { args: { a: 1 } });
same('sans argument', toolArgs({ function: { arguments: '' } }), { args: {} });

// Réponse arrêtée par la longueur maximale (fournisseurs compatibles OpenAI).
const { chatTurn } = await import('../../lib/providers.js');
Object.assign(store.settings, { provider: 'custom', custom: { baseUrl: 'https://m.test/v1' }, model: { custom: 'm' } });
globalThis.fetch = async () => new Response('data: {"choices":[{"delta":{"content":"Début"},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
same('réponse coupée signalée', (await chatTurn({ messages: [{ role: 'user', content: 'x' }] })).truncated, true);
