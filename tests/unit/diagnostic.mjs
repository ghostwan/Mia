// État de Mia (lib/diagnostic.js) : repères encore présents dans le code qu'ils décrivent, état d'une fonction d'après
// ce que la page montre, résumé et rapport sans donnée personnelle.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { verify, same } = createRequire(import.meta.url)('../lib.js');
globalThis.chrome = { storage: { local: { get: async () => ({}) }, onChanged: { addListener() {} } }, runtime: { getURL: (p) => p, getManifest: () => ({ version: '2.3.0.5' }) } };
const { PAGE_CHECKS, judgePage, judgeRead, sumCounts, summary, scrub, reportText, planChecks } = await import('../../lib/diagnostic.js');
const { accessRows, usedAccess } = await import('../../lib/microsoft.js');
const { withMicrosoft, withServices, withFeatures, DEFAULT_SETTINGS, cliConnector } = await import('../../lib/storage.js');

// Un repère du diagnostic répète un sélecteur d'une sonde : s'il n'y figure plus mot pour mot, la sonde a changé sans lui.
for (const c of PAGE_CHECKS) {
  const src = readFileSync(new URL(`../../${c.src}`, import.meta.url), 'utf8');
  const lost = c.marks.flatMap((m) => [...(m.sel ? m.sel.split(', ') : []), ...(m.text ? [m.text.sel, m.text.re] : [])]).filter((piece) => !src.includes(piece));
  same(`${c.id} : repères présents dans ${c.src}`, lost, []);
  verify(`${c.id} : au moins un repère obligatoire`, c.marks.some((m) => !m.opt && m.id !== c.gate));
}

const chat = PAGE_CHECKS.find((c) => c.id === 'teams-chat');
same('conversation affichée : en ordre', judgePage(chat, { 'teams-chat.messages': 4, 'teams-chat.body': 4, 'teams-chat.author': 2, 'teams-chat.title': 1 }).state, 'ok');
const partial = judgePage(chat, { 'teams-chat.messages': 4 });
verify('repères facultatifs absents : en ordre, repli signalé', partial.state === 'ok', /repli pour : texte des messages, auteur/.test(partial.detail));
const none = judgePage(chat, {});
verify('aucun message reconnu : à regarder, avec quoi afficher', none.state === 'warn', /Non reconnu : messages/.test(none.detail), /Affichez une conversation/.test(none.hint), /messages=0/.test(none.tech));

const speaker = PAGE_CHECKS.find((c) => c.id === 'teams-speaker');
same('hors réunion : non vérifié', judgePage(speaker, {}).state, 'off');
same('réunion sans sous-titres : à regarder', judgePage(speaker, { 'teams-speaker.call': 1 }).state, 'warn');
same('réunion avec sous-titres : en ordre', judgePage(speaker, { 'teams-speaker.call': 2, 'teams-speaker.captions': 1 }).state, 'ok');

const inbox = PAGE_CHECKS.find((c) => c.id === 'outlook-inbox');
same('Outlook sur le calendrier : boîte de réception non vérifiée', judgePage(inbox, {}, 'https://outlook.office.com/calendar/view/week').state, 'off');
same('Outlook sur le courrier, liste absente : à regarder', judgePage(inbox, {}, 'https://outlook.office.com/mail/').state, 'warn');
same('cadres réunis, sélecteur refusé ignoré', sumCounts([{ a: 2, b: -1 }, { a: 1 }, null]), { a: 3, b: 0 });

const rows = [
  { group: 'poste', label: 'Outils de Mia', state: 'ok', detail: 'Installés (Node 22).' },
  { group: 'poste', label: 'Copilot CLI', state: 'fail', detail: 'CLI Copilot introuvable (« /Users/zoe.martin/bin/copilot »). Voir https://exemple.test/aide ou zoe@exemple.test.' },
  { group: 'poste', label: 'Connecteurs MCP', state: 'warn', detail: '1 sur 2 connectés. À voir : notion-equipe (en échec).', tech: '1 connectés, 1 en défaut' },
  { group: 'pages', label: 'Outlook', state: 'off', detail: 'Aucun onglet Outlook ouvert.', tech: 'aucun onglet' },
];
same('résumé', summary(rows), '1 en ordre, 1 à regarder, 1 en échec, 1 non vérifié');
same('message d’erreur nettoyé', scrub(rows[1].detail), 'CLI Copilot introuvable (« ~/bin/copilot »). Voir (lien) ou (adresse).');
const report = reportText(rows, { version: '2.3.0.5', dev: true, browser: 'Chrome 143', at: new Date(2026, 11, 25, 10, 5) });
verify('rapport : version, états, groupes', report.includes('État de Mia 2.3.0 · build 5 (copie du dépôt)'), report.includes('- [En échec] Copilot CLI'), report.includes('Outlook et Teams'));
verify('rapport : ni dossier personnel, ni adresse, ni nom de connecteur', !/zoe|exemple\.test|notion/.test(report));

const ids = (settings) => planChecks(settings).map((p) => p.id);
const MS = { services: { m365: { enabled: true } } };
verify('agent local : agent et connecteurs, pas de test du fournisseur', ids({ provider: 'copilot-cli' }).includes('connectors'), !ids({ provider: 'copilot-cli' }).includes('model'));
verify('fournisseur par API : modèle seulement', ids({ provider: 'custom' }).includes('model'), !ids({ provider: 'custom' }).includes('agent'));
same('Claude Code nommé', planChecks({ provider: 'copilot-cli', copilotCli: { engine: 'claude' } })[1].label, 'Claude Code');
verify('Outlook et Teams non utilisés : rien de Microsoft à vérifier', !planChecks({ provider: 'custom' }).some((p) => p.group === 'pages'));
verify('Outlook et Teams utilisés : accès, lectures réelles, repères', ['access', 'read-teams', 'read-outlook', 'teams', 'outlook'].every((id) => ids({ provider: 'custom', ...MS }).includes(id)));

// Lecture réelle : nombres seulement, et ce qu'il faut faire quand elle échoue.
same('boîte lue', judgeRead({ count: 12, text: 'secret' }, 'Outlook', { what: 'aucun mail' }), { state: 'ok', detail: 'Lu : 12 éléments.', tech: 'count=12' });
same('aucun mail reconnu : à regarder', judgeRead({ count: 0 }, 'Outlook', { what: 'aucun mail' }).state, 'warn');
same('fil Activité vide mais délimité : en ordre', judgeRead({ count: 0, scoped: true }, 'Teams', { what: 'le fil Activité', need: 'scoped' }).state, 'ok');
same('fil Activité non délimité : à regarder', judgeRead({ count: 3, scoped: false }, 'Teams', { what: 'le fil Activité', need: 'scoped' }).state, 'warn');
same('connexion demandée : à regarder', judgeRead({ error: "Teams demande une connexion : j'ai affiché son onglet. Dis à l'utilisateur de s'y connecter." }, 'Teams', { what: 'x' }).tech, 'connexion demandée');
same('lecture dans les onglets, sans onglet : non vérifié', judgeRead({ error: "Aucun onglet Outlook ouvert : demande à l'utilisateur d'ouvrir Outlook dans un onglet." }, 'Outlook', { what: 'x' }).state, 'off');
const broken = judgeRead({ error: 'Bouton « Activité » introuvable dans cet onglet Teams.' }, 'Teams', { what: 'x' });
verify('repère perdu : en échec, sans consigne destinée au modèle', broken.state === 'fail', broken.detail === 'Bouton « Activité » introuvable dans cet onglet Teams.');

// Accès, du plus complet au dernier recours.
const cli = { provider: 'copilot-cli', copilotCli: {}, todoTabs: true, ...MS };
const seen = (list) => Object.defineProperty({ ...cli }, 'mcpSeen', { value: list });
const states = (settings, status) => accessRows(settings, status).map((r) => `${r.id}=${r.state}`).join(' ');
same('application connectée : première', usedAccess(cli, { mode: 'app', account: 'a' }).id, 'entra');
same('Work IQ connecté dans la CLI', states(seen([{ name: 'workiq', status: 'connected' }]), { mode: 'none' }), 'entra=no workiq=ok session=no pages=ok');
same('Work IQ absent, session utilisable', usedAccess(seen([{ name: 'atlassian', status: 'connected' }]), { mode: 'session' }).id, 'session');
same('Work IQ désactivé, session limitée : lecture des pages', usedAccess({ ...cli, copilotCli: { workiqOff: true } }, { mode: 'session-limited' }).id, 'pages');
same('session coupée dans les réglages', states({ provider: 'custom', services: { m365: { enabled: true, session: false } } }, { mode: 'none' }), 'entra=no workiq=no session=off pages=ok');
same('fonction désactivée : aucun accès', usedAccess({ provider: 'custom', services: { m365: { enabled: false } } }, { mode: 'app' }), null);
verify('fonction désactivée : Work IQ ne sert pas', !cliConnector({ provider: 'copilot-cli', copilotCli: {}, services: { m365: { enabled: false } } }, 'workiq'), cliConnector(cli, 'workiq'));

// Réglages enregistrés avant la fonction unique : elle reste active là où Mia lisait déjà Teams ou Outlook.
const merge = (a, b) => Object.fromEntries(Object.entries({ ...a, ...b }).map(([k, v]) => [k, v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' ? merge(a[k], v) : v]));
const read = (stored) => { const m = stored ? merge(DEFAULT_SETTINGS, stored) : DEFAULT_SETTINGS; return withMicrosoft(withServices(withFeatures(m, stored), stored), stored).services.m365; };
same('installation neuve : désactivée', [read(undefined).enabled, read(undefined).session], [false, true]);
same('ancien service Microsoft 365 actif : fonction et session actives', [read({ features: { todo: false, services: true }, services: { m365: { enabled: true } } }).enabled, read({ features: { todo: false, services: true }, services: { m365: { enabled: true } } }).session], [true, true]);
same('ancien service coupé, to-do active : fonction active, session coupée', (({ enabled, session }) => [enabled, session])(read({ features: { todo: true, services: false }, services: { m365: { enabled: false } } })), [true, false]);
same('ancien format tout activé (sans modules) : active', read({ provider: 'custom' }).enabled, true);
same('agenda Google choisi, service coupé : désactivée', read({ features: { todo: true, services: false }, services: { m365: { enabled: false } }, dashboard: { source: 'google' } }).enabled, false);
same('socle sans module ni fonction Teams : désactivée', read({ features: { todo: false, services: false } }).enabled, false);
same('discussion Teams suivie activée : active', read({ features: { todo: false, services: false }, experimental: { teamsDiscuss: true } }).enabled, true);
same('déjà au nouveau format : laissé tel quel', read({ features: { todo: true, services: false }, services: { m365: { enabled: false, session: true } } }).enabled, false);
