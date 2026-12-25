// État de Mia (lib/diagnostic.js) : repères encore présents dans le code qu'ils décrivent, état d'une fonction d'après
// ce que la page montre, résumé et rapport sans donnée personnelle.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { verify, same } = createRequire(import.meta.url)('../lib.js');
globalThis.chrome = { storage: { local: { get: async () => ({}) }, onChanged: { addListener() {} } }, runtime: { getURL: (p) => p, getManifest: () => ({ version: '2.3.0.5' }) } };
const { PAGE_CHECKS, judgePage, sumCounts, summary, scrub, reportText, planChecks } = await import('../../lib/diagnostic.js');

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
verify('rapport : version, états, groupes', report.includes('État de Mia 2.3.0 · build 5 (copie du dépôt)'), report.includes('- [En échec] Copilot CLI'), report.includes('Teams et Outlook'));
verify('rapport : ni dossier personnel, ni adresse, ni nom de connecteur', !/zoe|exemple\.test|notion/.test(report));

const ids = (settings) => planChecks(settings).map((p) => p.id);
verify('agent local : agent et connecteurs, pas de test du fournisseur', ids({ provider: 'copilot-cli' }).includes('connectors'), !ids({ provider: 'copilot-cli' }).includes('model'));
verify('fournisseur par API : modèle seulement', ids({ provider: 'custom' }).includes('model'), !ids({ provider: 'custom' }).includes('agent'));
same('Claude Code nommé', planChecks({ provider: 'copilot-cli', copilotCli: { engine: 'claude' } })[1].label, 'Claude Code');
