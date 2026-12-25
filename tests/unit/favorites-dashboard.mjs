// Favoris rapides (correspondance, tri, doublons, compteur d'ouvertures) et tableau de bord (réponse du modèle,
// noms des participants, réunions importantes).
import assert from 'node:assert';

let store = {};
globalThis.chrome = {
  storage: { local: {
    get: async (k) => { const keys = k == null ? Object.keys(store) : [].concat(k); return Object.fromEntries(keys.filter((x) => x in store).map((x) => [x, store[x]])); },
    set: async (o) => { Object.assign(store, structuredClone(o)); },
  } },
  bookmarks: { getTree: async () => [{ id: '0', children: [
    { id: '1', title: 'Barre', children: [{ id: '9', title: 'Gmail', url: 'https://mail.google.com/' }, { id: '10', title: 'Jira — tableau', url: 'https://jira.exemple.test/board' },
      { id: '20', title: 'Pro', children: [{ id: '21', title: 'Jenkins', url: 'https://ci.exemple.test/' }, { id: '22', title: 'Équipe', children: [{ id: '23', title: 'Jalons', url: 'https://jalons.exemple.test/' }] }] }] },
    { id: '2', title: 'Autres favoris', children: [{ id: '30', title: 'Jardinage', url: 'https://jardin.exemple.test/' }] }] }] },
  runtime: { getURL: (p) => `chrome-extension://x/${p}` },
};
const fav = await import('../../lib/favorites.js');

await fav.addFavorite({ title: 'Confluence — Comptes rendus', url: 'https://wiki.exemple.test/cr' });
await fav.addFavorite({ title: 'Grafana production', url: 'https://grafana.exemple.test/' });
await fav.addFavorite({ title: 'Gmail', url: 'https://mail.google.com' });
await fav.addFavorite({ title: 'doublon', url: 'https://mail.google.com/' });
assert.strictEqual((await fav.getFavorites()).length, 3, 'même adresse (à la barre finale près) : pas de doublon');
await assert.rejects(fav.addFavorite({ title: 'x', url: 'chrome://settings' }), /pages web/);

const titles = async (q, s = {}) => (await fav.searchFavorites(q, s)).map((f) => f.title);
assert.deepStrictEqual(await titles('gr'), ['Grafana production'], 'début de titre');
assert.deepStrictEqual(await titles('compt'), ['Confluence — Comptes rendus'], 'début d’un mot');
assert.deepStrictEqual(await titles('wiki'), ['Confluence — Comptes rendus'], 'adresse');
assert.deepStrictEqual(await titles('gml'), ['Gmail'], 'lettres dans l’ordre');

// Historique : favoris d'abord, une seule page par titre et par site, adresse courte lisible.
chrome.history = { search: async () => [
  { id: 'h1', title: 'Claude', url: 'https://claude.ai/chat/3f2a1b9c-1d2e-4f00-9a8b-0c1d2e3f4a5b', lastVisitTime: 300 },
  { id: 'h2', title: 'Claude', url: 'https://claude.ai/chat/aa2a1b9c-1d2e-4f00-9a8b-0c1d2e3f4a5b', lastVisitTime: 200 },
  { id: 'h3', title: 'Claude Code', url: 'https://claude.ai/code', lastVisitTime: 100 },
  { id: 'h4', title: 'Grafana', url: 'https://grafana.exemple.test/d/1', lastVisitTime: 100 },
] };
await fav.addFavorite({ title: 'Mon Claude', url: 'https://claude.ai/project/x' });
const hist = await fav.searchFavorites('claude', { favorites: { history: true } });
assert.deepStrictEqual(hist.map((f) => f.title), ['Mon Claude', 'claude.ai', 'Claude', 'Claude Code'], 'favori en tête (même moins pertinent), accueil du site avant ses pages, « Claude » une seule fois');
assert.strictEqual(hist[1].lastOpened, 300, 'la page d’historique gardée est la plus récente');
assert.strictEqual(fav.shortUrl('https://claude.ai/chat/3f2a1b9c-1d2e-4f00-9a8b-0c1d2e3f4a5b?x=1'), 'claude.ai/chat/…');
assert.strictEqual(fav.shortUrl('https://www.exemple.test/a/b/c/d'), 'exemple.test/a/b/c/…');
assert.strictEqual(fav.shortUrl('https://mail.google.com/'), 'mail.google.com');
// Favoris automatiques (option) : sites tapés à la main (typedCount), puis raccourcis appris, en tête.
chrome.history = { search: async ({ text }) => [
  { id: 'a1', title: 'Amazon.fr : commande 123', url: 'https://www.amazon.fr/gp/your-account/order-details?id=1', lastVisitTime: 500, typedCount: 0, visitCount: 9 },
  { id: 'a2', title: 'Amazon.fr', url: 'https://www.amazon.fr/', lastVisitTime: 400, typedCount: 6, visitCount: 6 },
  { id: 'a3', title: 'Tableau — Jira', url: 'https://jira.exemple.test/board/42', lastVisitTime: 300, typedCount: 3 },
  { id: 'a4', title: 'Jira', url: 'https://jira.exemple.test/', lastVisitTime: 350, typedCount: 2 },
  { id: 'a5', title: 'Retro - Confluence', url: 'https://equipe.atlassian.net/wiki/spaces/SE/whiteboard/1', lastVisitTime: 360, typedCount: 1 },
  { id: 'a6', title: 'ADR - Confluence', url: 'https://equipe.atlassian.net/wiki/spaces/HOME/pages/2', lastVisitTime: 360, typedCount: 0 },
].filter((h) => !text || h.url.includes(text) || h.title.toLowerCase().includes(text)) };
fav.resetTypedCache();
const autoOn = { favorites: { history: true, auto: true } };
assert.deepStrictEqual((await fav.searchFavorites('ama', { favorites: { history: true } })).map((f) => f.auto || false)[0], false, 'option décochée : pas de favori automatique');
let found = await fav.searchFavorites('ama', autoOn);
assert.strictEqual(found[0].url, 'https://www.amazon.fr/', 'site tapé dans la barre d’adresse en tête');
assert.ok(found[0].auto && !found.slice(1).some((f) => f.url === 'https://www.amazon.fr/'), 'pas de doublon « accueil du site » de l’historique');
assert.strictEqual((await fav.searchFavorites('jira', autoOn))[0].url, 'https://jira.exemple.test/board/42', 'page la plus tapée du site');
// Tapée une seule fois (choisie dans l'autocomplétion de Chrome) : pas un favori automatique, l'accueil reste proposé.
found = await fav.searchFavorites('confl', autoOn);
assert.ok(!found.some((f) => f.auto) && found.some((f) => f.url === 'https://equipe.atlassian.net/wiki/'), 'accueil de Confluence gardé avec l’option');
// Raccourci appris : « ji » → la page ouverte, même si la saisie suivante est plus courte ou plus longue.
await fav.learnShortcut('Ji', { url: 'https://jira.exemple.test/', title: 'Jira' });
await fav.learnShortcut('ji', { url: 'https://jira.exemple.test/', title: 'Jira' });
assert.deepStrictEqual(store.shortcuts['https://jira.exemple.test/'].keys, { ji: 2 });
assert.strictEqual((await fav.searchFavorites('jir', autoOn))[0].url, 'https://jira.exemple.test/', 'appris avant tapé');
assert.strictEqual((await fav.searchFavorites('jir', autoOn)).filter((f) => f.auto).length, 2, 'deux au plus');
// Supprimer : oublié, et plus proposé depuis l'historique.
await fav.deleteSuggestion({ auto: true, url: 'https://www.amazon.fr/' });
assert.ok(!(await fav.searchFavorites('ama', autoOn)).some((f) => f.auto), 'favori automatique supprimé');
assert.strictEqual(fav.suggestionHome({ auto: true }), 'vos favoris automatiques');
delete store.shortcuts;
// Accueil d'un site reconnu aux titres de ses pages (Confluence sur un domaine atlassian.net) : racine du chemin commun.
const conf = (id, title, path) => ({ id, title, url: `https://equipe.atlassian.net/wiki/spaces/${path}`, lastVisitTime: 10, visitCount: 1 });
let homeOf = fav.siteHome([conf('c1', 'Confluence', 'UD/overview'), conf('c2', 'Retro 49-50 - Confluence', 'SE/pages/1'), conf('c3', 'ADR 004 - Confluence', 'HOME/pages/2')], 'confl');
assert.deepStrictEqual(homeOf.map((f) => [f.title, f.url]), [['Confluence', 'https://equipe.atlassian.net/wiki/']], 'confl → racine /wiki/');
homeOf = fav.siteHome([conf('c2', 'Retro 49-50 - Confluence', 'SE/pages/1')], 'confl');
assert.deepStrictEqual(homeOf, [], 'une seule page : pas d’accueil deviné');
const jira = (id, key) => ({ id, title: `[${key}] Bug - Jira`, url: `https://equipe.atlassian.net/browse/${key}` });
assert.strictEqual(fav.siteHome([jira('j1', 'A-1'), jira('j2', 'A-2')], 'jira')[0].url, 'https://equipe.atlassian.net/', 'chemin d’un élément précis (/browse/) : racine du site');
assert.deepStrictEqual(fav.siteHome([conf('c2', 'Retro 49-50 - Confluence', 'SE/pages/1'), conf('c3', 'Orion 49-50 - Confluence', 'SE/pages/3')], '49'), [], '« 49 » (numéro de sprint) : pas un nom de site');
assert.deepStrictEqual(fav.siteHome([conf('c2', 'Retro Home - Confluence', 'SE/pages/1'), conf('c3', 'Home Orion - Confluence', 'SE/pages/3')], 'home'), [], 'mot du titre qui n’est pas le nom du site : rien');
chrome.history = { search: async () => [conf('c1', 'Confluence', 'UD/overview'), conf('c2', 'Retro 49-50 - Confluence', 'SE/pages/1')] };
assert.deepStrictEqual((await fav.searchFavorites('confl', { favorites: { history: true, mia: false } })).map((f) => f.url),
  ['https://equipe.atlassian.net/wiki/', 'https://equipe.atlassian.net/wiki/spaces/SE/pages/1'], 'accueil en tête, page « Confluence » du même site fondue dedans');
// Supprimer l'accueil deviné : oublié (il n'existe pas dans l'historique de Chrome, qui le recréerait sinon).
const guessed = (await fav.searchFavorites('confl', { favorites: { history: true, mia: false } }))[0];
assert.strictEqual(fav.suggestionHome(guessed), 'vos suggestions');
await fav.deleteSuggestion(guessed);
assert.ok(!(await fav.searchFavorites('confl', { favorites: { history: true, mia: false } })).some((f) => f.site), 'accueil deviné supprimé : plus proposé');
delete store.shortcuts;
// « Aller sur le site » (site jamais visité) : un mot → premier résultat DuckDuckGo ; une adresse → elle-même.
assert.strictEqual(fav.goToSite('facebook').url, 'https://duckduckgo.com/?q=!ducky%20facebook');
assert.deepStrictEqual([fav.goToSite('leboncoin.fr').label, fav.goToSite('leboncoin.fr').url], ['Aller sur leboncoin.fr', 'https://leboncoin.fr']);
assert.strictEqual(fav.goToSite('https://x.exemple.com/a').url, 'https://x.exemple.com/a');
assert.deepStrictEqual([fav.goToSite('météo demain'), fav.goToSite('49'), fav.goToSite('ab')], [null, null, null], 'phrase, nombre, trop court : rien');
assert.strictEqual(fav.goToSite('amazon', [{ url: 'https://www.amazon.fr/' }]), null, 'site déjà suggéré : rien');
assert.strictEqual(fav.goToSite('confl', [{ url: 'https://equipe.atlassian.net/wiki/', site: true }]), null, 'accueil deviné déjà proposé : rien');
// Entrée devine l'intention : favori ou site nets → 'fav', mot seul inconnu → 'site', question ou phrase → null.
assert.strictEqual(fav.guessIntent('daily', [{ title: 'Daily', url: 'https://jira.exemple.test/board' }]), 'fav');
assert.strictEqual(fav.guessIntent('ama', [{ title: 'Commande 123', url: 'https://www.amazon.fr/gp/1' }]), 'fav', 'nom du site');
assert.strictEqual(fav.guessIntent('qonto', []), 'site');
assert.strictEqual(fav.guessIntent('qonto', [{ title: 'Relevé de compte', url: 'https://mail.exemple.test/1' }]), 'site', 'suggestion pas nette : site');
assert.deepStrictEqual(['bonjour', 'résume', 'quel temps fait-il demain', 'météo ?'].map((q) => fav.guessIntent(q, [])), [null, null, null, null]);
// Racine d'un chemin : « mia-data » → github.com/moi/mia-data (visitée), avant ses pages ; « 49 » : rien.
const ghp = (id, path, title, visitCount = 1) => ({ id, title, url: `https://github.com/moi/mia-data${path}`, lastVisitTime: 10, visitCount });
const ghPages = [ghp('g1', '/tree/master/conversations', 'mia-data/conversations at master · moi/mia-data'), ghp('g2', '/blob/master/memories.json', 'mia-data/memories.json at master · moi/mia-data'), ghp('g3', '', 'moi/mia-data: Mia Data', 14)];
assert.deepStrictEqual(fav.siteHome(ghPages, 'mia-data').map((f) => [f.title, f.url]), [['moi/mia-data: Mia Data', 'https://github.com/moi/mia-data']], 'racine du dépôt, titre de la page visitée');
assert.strictEqual(fav.siteHome(ghPages.slice(0, 2), 'mia-d')[0].url, 'https://github.com/moi/mia-data', 'racine jamais visitée mais commune à deux pages');
assert.strictEqual(fav.siteHome(ghPages.slice(0, 1), 'mia-d').length, 0, 'une seule page : rien');
chrome.history = { search: async () => ghPages };
assert.strictEqual((await fav.searchFavorites('mia-data', { favorites: { history: true, mia: false } }))[0].url, 'https://github.com/moi/mia-data', 'racine en tête de l’historique');
delete chrome.history;
await fav.removeFavorite('https://claude.ai/project/x');
assert.deepStrictEqual(await titles('CONFLU'), ['Confluence — Comptes rendus'], 'insensible à la casse');
assert.deepStrictEqual(await titles('zzz'), []);
// Favoris de Chrome : seulement si l'option est cochée, et sans doublon avec ceux de Mia.
assert.deepStrictEqual(await titles('jira'), [], 'Chrome non inclus par défaut');
assert.deepStrictEqual(await titles('jira', { favorites: { chrome: true } }), ['Jira — tableau']);
assert.deepStrictEqual(await titles('gmail', { favorites: { chrome: true } }), ['Gmail'], 'Gmail une seule fois');
// Dossiers de Chrome choisis : leurs sous-dossiers compris ; aucun (ou seulement des dossiers disparus) = tous.
const folders = await fav.chromeFolders();
assert.deepStrictEqual(folders.map((f) => [f.title, f.depth]), [['Barre', 0], ['Pro', 1], ['Équipe', 2], ['Autres favoris', 0]]);
const key = (t) => folders.find((f) => f.title === t).key;
const sorted = async (q, s) => (await titles(q, s)).sort();
assert.deepStrictEqual(await sorted('j', { favorites: { chrome: true } }), ['Jalons', 'Jardinage', 'Jenkins', 'Jira — tableau']);
assert.deepStrictEqual(await sorted('j', { favorites: { chrome: true, chromeFolders: [key('Pro')] } }), ['Jalons', 'Jenkins'], 'dossier et sous-dossiers');
assert.deepStrictEqual(await sorted('j', { favorites: { chrome: true, chromeFolders: [key('Équipe'), key('Autres favoris')] } }), ['Jalons', 'Jardinage']);
assert.deepStrictEqual(await sorted('j', { favorites: { chrome: true, chromeFolders: ['1/Disparu'] } }), ['Jalons', 'Jardinage', 'Jenkins', 'Jira — tableau'], 'dossier disparu : tous');
// Les favoris les plus ouverts passent devant à score égal.
await fav.addFavorite({ title: 'Grafana recette', url: 'https://grafana-recette.exemple.test/' });
await fav.recordOpen('https://grafana-recette.exemple.test/'); await fav.recordOpen('https://grafana-recette.exemple.test/');
assert.deepStrictEqual((await titles('grafana')).slice(0, 2), ['Grafana recette', 'Grafana production']);
await fav.renameFavorite((await fav.getFavorites()).find((f) => f.title === 'Gmail').id, 'Messagerie perso');
assert.deepStrictEqual(await titles('messag'), ['Messagerie perso']);
await fav.removeFavorite('https://wiki.exemple.test/cr');
assert.ok(!(await fav.isFavorite('https://wiki.exemple.test/cr')));

// ---------- Tableau de bord ----------
const dash = await import('../../lib/dashboard.js');
assert.strictEqual(dash.personName('MARTIN, Camille'), 'Camille MARTIN');
assert.strictEqual(dash.personName('Paul Durand'), 'Paul Durand');
const events = dash.parseEvents('Voici :\n```json\n{"events":[{"id":"e1","subject":"Rétro sprint 42","start":"2026-11-27T10:00:00+01:00","end":"2026-11-27T11:00:00+01:00","organizer":"Durand, Paul","attendees":["Martin, Camille","Paul Durand","Martin, Camille"],"joinUrl":"https://teams.exemple.test/j/1"},{"subject":"Sans date","start":"bientôt"},{"id":"e2","subject":"Déjeuner","start":"2026-11-27T12:00:00+01:00","attendees":["Léa"]},{"id":"e3","subject":"Focus","start":"2026-11-27T14:00:00+01:00","attendees":[]},{"id":"e4","subject":"Lien piégé","start":"2026-11-27T15:00:00+01:00","attendees":["A"],"joinUrl":"javascript:alert(1)"}]}\n```');
assert.deepStrictEqual(events.map((e) => e.id), ['e1', 'e2', 'e3', 'e4'], 'réunion sans date valable écartée');
assert.deepStrictEqual(events[0].attendees, ['Camille Martin', 'Paul Durand'], 'noms remis dans l’ordre, sans doublon');
// L'utilisateur en tête des participants affichés : nom Microsoft 365, sinon réglage ; jamais en double.
const ev = (attendees, self) => dash.normalizeEvent({ subject: 'x', start: 0, attendees, self });
assert.deepStrictEqual(dash.everyone(ev(['Léa Petit'], 'Lemoal, Erwan'), 'Erwan'), ['Erwan Lemoal', 'Léa Petit'], 'nom Microsoft 365');
assert.deepStrictEqual(dash.everyone(ev(['Léa Petit', 'Erwan Lemoal']), 'Erwan'), ['Erwan Lemoal', 'Léa Petit'], 'déjà listé par le modèle : remis en tête, pas doublé');
assert.deepStrictEqual(dash.everyone(ev(['Léa Petit', 'LEMOAL Erwan'], 'Erwan Lemoal'), 'Erwan'), ['LEMOAL Erwan', 'Léa Petit'], 'autre ordre et casse : pas doublé');
assert.deepStrictEqual(dash.everyone(ev(['Léa Petit']), 'Erwan'), ['Erwan', 'Léa Petit'], 'réglage à défaut');
assert.deepStrictEqual(dash.everyone(ev(['Léa Petit']), ''), ['Léa Petit'], 'nom inconnu : liste inchangée');
assert.strictEqual(events[0].organizer, 'Paul Durand');
assert.strictEqual(events[0].end - events[0].start, 3600000);
assert.strictEqual(events[3].joinUrl, '', 'seuls les liens https sont gardés');
assert.deepStrictEqual(dash.parseEvents('pas de JSON ici'), []);
// Connecteur en erreur (texte libre) : échec, pas agenda vide ; liste vide explicite acceptée.
assert.throws(() => dash.connectorEvents("Je n'ai pas pu lire l'agenda : The caller tenant does not have a billing policy configured for WorkIQ."), /billing policy/);
assert.deepStrictEqual(dash.connectorEvents('```json\n{"events":[]}\n```'), []);
assert.throws(() => dash.connectorEvents('```json\n{"error":"The caller tenant does not have a billing policy configured for WorkIQ"}\n```'), /billing policy/, 'erreur signalée par le modèle');
assert.strictEqual(dash.weekView('https://outlook.cloud.microsoft/calendar/view/day'), 'https://outlook.cloud.microsoft/calendar/view/week');
assert.strictEqual(dash.weekView('https://outlook.live.com/calendar/0/view/month'), 'https://outlook.live.com/calendar/0/view/week');
assert.strictEqual(dash.weekView('https://outlook.office.com/calendar/view/workweek', { work: true }), 'https://outlook.office.com/calendar/view/workweek', 'semaine de travail gardée');
assert.strictEqual(dash.weekView('https://outlook.office.com/calendar/view/day', { work: true }), 'https://outlook.office.com/calendar/view/workweek');
assert.strictEqual(dash.weekView('https://outlook.office.com/calendar/view/workweek'), 'https://outlook.office.com/calendar/view/week', 'semaine entière voulue : vue Semaine');
assert.strictEqual(dash.weekView('https://outlook.office.com/calendar/view/week', { work: true }), 'https://outlook.office.com/calendar/view/week', 'la vue Semaine contient la semaine de travail');
const thu = new Date(2026, 11, 3, 9).getTime(); const sat = new Date(2026, 11, 5, 9).getTime();
assert.deepStrictEqual(dash.weekDays(thu, { work: true }).map((t) => new Date(t).getDate()), [30, 1, 2, 3, 4], 'lundi → vendredi');
assert.strictEqual(dash.weekDays(thu).length, 7);
assert.strictEqual(dash.weekDays(sat, { work: true }).length, 7, 'week-end demandé : semaine entière');
assert.strictEqual(dash.connectorEvents('{"events":[{"subject":"Point","start":"2026-12-02T10:00:00+01:00"}]}').length, 1);
const settings = { dashboard: { minAttendees: 1, skip: 'déjeuner, focus' } };
assert.deepStrictEqual(events.filter((e) => dash.isImportant(e, settings)).map((e) => e.id), ['e1', 'e4'], 'mots ignorés et réunions sans participant écartés');
const fromGrid = { ...events[2], subject: '1:1 Erwan x Robin', attendees: [], attendeesUnknown: true };
assert.ok(dash.isImportant(fromGrid, settings), 'participants inconnus (onglet Outlook) : pas écartée');
assert.ok(!dash.isImportant({ ...fromGrid, attendeesRead: true }, settings), 'participants lus et aucun : écartée');
assert.ok(!dash.isImportant({ ...fromGrid, subject: 'Déjeuner' }, settings), 'mots ignorés toujours appliqués');
assert.ok(dash.workIqReady({ provider: 'copilot-cli', services: { m365: { enabled: true } }, copilotCli: {} }), 'liste de la CLI inconnue : supposé présent');
assert.ok(!dash.workIqReady({ provider: 'custom', copilotCli: { allowAll: true } }));
// CLI récente : Work IQ en connecteur GitHub « Work IQ » (connecté) et en plugin « workiq » (désactivé).
const cliSeen = (servers, cli) => Object.defineProperty({ provider: 'copilot-cli', services: { m365: { enabled: true } }, copilotCli: cli }, 'mcpSeen', { value: servers });
const wiqPlugin = { name: 'workiq', label: 'workiq', status: 'disabled' };
const wiqConnector = { name: 'github-copilot-connector-7', label: 'Work IQ', status: 'connected' };
assert.ok(dash.workIqReady(cliSeen([wiqPlugin, wiqConnector], { allowAll: true })), 'connecteur « Work IQ » reconnu malgré le plugin désactivé');
assert.ok(!dash.workIqReady(cliSeen([wiqPlugin, wiqConnector], { mcpOff: [{ name: 'github-copilot-connector-7' }] })), 'coupé pour Mia');
assert.ok(!dash.workIqReady(cliSeen([wiqPlugin], { allowAll: true })), 'seul le plugin désactivé : indisponible');
assert.ok(dash.workIqReady(cliSeen([wiqPlugin, wiqConnector], { connectors: '' })), 'ancienne liste blanche vide ignorée');
assert.ok(!dash.workIqReady(cliSeen([], {})), 'absent de la CLI');
const { readOnlyPermission, mcpReadOnly } = await import('../../lib/acp.js');
// Lecture d'un connecteur MCP : annoncée kind « read », demandée kind « other » sans fichier → acceptée d'office.
assert.ok(mcpReadOnly({ kind: 'other', title: 'Get Issue' }, { kind: 'read' }), 'lecture MCP acceptée');
assert.ok(!mcpReadOnly({ kind: 'other' }, { kind: 'other' }), 'écriture MCP soumise');
assert.ok(!mcpReadOnly({ kind: 'other' }, undefined), 'appel non annoncé soumis');
assert.ok(!mcpReadOnly({ kind: 'read', locations: [{ path: '/etc/hosts' }] }, { kind: 'read', locations: [{ path: '/etc/hosts' }] }), 'lecture de fichier soumise');
assert.ok(!mcpReadOnly({ kind: 'other' }, { kind: 'read', locations: [{ path: '/x' }] }), 'fichier annoncé soumis');
const perm = async (title) => readOnlyPermission({ title, kind: 'other' });
assert.deepStrictEqual(await Promise.all(['fetch', 'search_paths', 'retrieve', 'ask', 'get_schema'].map(perm)), [true, true, true, true, true], 'lectures Work IQ acceptées');
assert.deepStrictEqual(await Promise.all(['create_entity', 'update_entity', 'delete_entity', 'do_action', 'call_function', 'send_mail', ''].map(perm)), Array(7).fill(false), 'écritures refusées');
assert.strictEqual(dash.room('Salle Everest; Réunion Microsoft Teams'), 'Salle Everest');
assert.strictEqual(dash.room('Microsoft Teams Meeting'), '');
assert.strictEqual(dash.room('Paris - Everest ; Paris - Kilimandjaro'), 'Paris - Everest · Paris - Kilimandjaro');
assert.strictEqual(dash.normalizeEvent({ subject: 'x', start: 0, location: { displayName: 'Salle A' } }).location, 'Salle A');
console.log('favorites-dashboard : OK');
