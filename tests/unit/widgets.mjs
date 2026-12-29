// Widgets des réponses : blocs lus, récrits à leur place, rendus en texte hors du chat, consignes selon les réglages.
import assert from 'node:assert/strict';
import {
  widgetBlocks, setWidget, parseChoices, choicesSrc, choicesAnswer, parseActions, actionsSrc, actionTodo, actionTicket,
  parseDraft, draftSrc, draftText, draftAsk, draftMailto, parseSlots, slotAsk, slotLinks, slotHours,
  parseTicket, ticketSrc, ticketAsk, parseTriage, triageSrc, triageTodo, triageAsk, ageLabel, plainWidget, plainWidgets, widgetLines, widgetsOn,
} from '../../lib/widgets.js';
import { renderMarkdown } from '../../lib/markdown.js';
import { plainVisuals } from '../../lib/visuals.js';
import { DEFAULT_SETTINGS } from '../../lib/storage.js';

const fence = (kind, body) => `\`\`\`${kind}\n${typeof body === 'string' ? body : JSON.stringify(body)}\n\`\`\``;

// Blocs : repérés dans l'ordre, les autres blocs de code ne comptent pas ; le n-ième est récrit sans toucher au reste.
const CHOIX = { question: 'Quelle période ?', choix: ['Cette semaine', { texte: 'Ce mois-ci', detail: 'depuis le 1er' }] };
const text = `Avant\n\n${fence('js', 'let a;')}\n\n${fence('choix', CHOIX)}\n\nEntre\n\n${fence('Brouillon', 'type: mail\n---\nBonjour')}\n\nAprès`;
assert.deepEqual(widgetBlocks(text).map((b) => b.kind), ['choices', 'draft']);
assert.equal(widgetBlocks(text)[1].src, 'type: mail\n---\nBonjour\n');
const next = setWidget(text, 1, 'type: mail\n---\nBonsoir\n\n```\nfin');
assert.equal(widgetBlocks(next)[1].src, 'type: mail\n---\nBonsoir\n\n ```\nfin\n'); // une barrière dans le texte ne ferme pas le bloc
assert.ok(next.startsWith(text.slice(0, text.indexOf('```Brouillon'))) && next.endsWith('```\n\nAprès'));
assert.equal(setWidget(text, 2, 'x'), null);
assert.equal(setWidget('```choix\n{"choix":["a","b"]}', 0, 'x'), '```choix\nx\n'); // bloc pas encore fermé

// Affichage : une figure par widget, numérotée ; hors du chat, un bloc de code.
const html = renderMarkdown(text, { visuals: true });
assert.match(html, /<figure class="visual" data-kind="choices" data-src="[^"]*" data-n="0"><\/figure>/);
assert.match(html, /data-kind="draft" data-src="type: mail\n---\nBonjour" data-n="1"/);
assert.match(renderMarkdown('```choix\n{"cho', { visuals: true }), /data-n="0" data-open="1"/);
assert.match(renderMarkdown(fence('choix', CHOIX)), /class="code"/);

// Choix : au moins deux, réponse gardée seulement si elle fait partie des choix.
const c = parseChoices(JSON.stringify({ ...CHOIX, reponse: ['Ce mois-ci', 'Autre'] }));
assert.deepEqual(c, { question: 'Quelle période ?', options: [{ text: 'Cette semaine', detail: '' }, { text: 'Ce mois-ci', detail: 'depuis le 1er' }], multiple: false, answer: ['Ce mois-ci'], free: '' });
assert.deepEqual(parseChoices(choicesSrc(c)), c);
// Réponse libre : gardée telle quelle, seule ou avec les choix cochés.
const own = { ...c, free: 'Depuis mardi\nsauf jeudi' };
assert.deepEqual(parseChoices(choicesSrc(own)), own);
assert.equal(choicesAnswer(own.answer, own.free), 'Ce mois-ci ; Depuis mardi\nsauf jeudi');
assert.equal(choicesAnswer([], 'Depuis mardi'), 'Depuis mardi');
assert.match(plainWidget('choices', choicesSrc(own)), /\n- Depuis mardi\n  sauf jeudi \(réponse personnelle\)$/);
assert.throws(() => parseChoices('{"choix":["un seul"]}'), /au moins deux/);
assert.throws(() => parseChoices('{oups'), /illisible/);

// Actions : porteur et échéance facultatifs, date invalide écartée ; aller-retour sans perte.
const l = parseActions(JSON.stringify({ titre: 'Actions', source: 'Point projet', actions: [{ texte: 'Relancer  le fournisseur', qui: 'Paul', echeance: '2026-01-16', fait: true }, 'Mettre à jour le planning', { texte: 'Sans date', echeance: 'vendredi' }, { qui: 'vide' }] }));
assert.deepEqual(l.items.map((a) => [a.text, a.who, a.due, a.done]), [['Relancer le fournisseur', 'Paul', '2026-01-16', true], ['Mettre à jour le planning', '', '', false], ['Sans date', '', '', false]]);
assert.deepEqual(parseActions(actionsSrc(l)), l);
assert.deepEqual(actionTodo(l, l.items[0]), { title: 'Relancer le fournisseur', due: '2026-01-16', source: 'chat', source_label: 'Point projet', details: 'Porteur : Paul' });
assert.match(actionTicket(l, l.items[0]), /^Crée un ticket pour cette action \(Point projet\) : « Relancer le fournisseur » \(Paul, pour le 16 janv\.( 2026)?\)\. Projet : $/);
assert.throws(() => parseActions('{"actions":[]}'), /aucune action/);

// Brouillon : en-têtes puis « --- » ; sans en-têtes reconnus, tout est du texte (un « --- » de signature reste dans le texte).
const d = parseDraft('type: mail\npour: a@ex.com; Bob <b@ex.com>\nObjet : Relance devis\nenvoyer: oui\n---\nBonjour,\n\nOù en est le devis ?\n-- \nMoi');
assert.deepEqual([d.type, d.to, d.subject, d.send], ['mail', 'a@ex.com; Bob <b@ex.com>', 'Relance devis', true]);
assert.equal(d.text, 'Bonjour,\n\nOù en est le devis ?\n-- \nMoi');
assert.deepEqual(parseDraft(draftSrc(d)), d);
assert.equal(parseDraft('Bonjour\n---\nCordialement').text, 'Bonjour\n---\nCordialement');
assert.equal(parseDraft('Juste un texte').type, 'texte');
assert.equal(parseDraft('type: sms\n---\nSalut').type, 'texte');
assert.throws(() => parseDraft('type: mail\n---\n'), /vide/);
assert.equal(draftText(d), 'Pour : a@ex.com; Bob <b@ex.com>\nObjet : Relance devis\n\nBonjour,\n\nOù en est le devis ?\n-- \nMoi');
assert.ok(draftAsk(d).startsWith('Envoie ce mail tel quel, sans rien y changer :\n\nPour : a@ex.com'));
assert.equal(draftMailto(d), `mailto:a%40ex.com,b%40ex.com?subject=Relance%20devis&body=${encodeURIComponent(d.text)}`);
assert.equal(draftMailto(parseDraft('type: message\n---\nSalut')), '');

// Créneaux : heures locales, fin déduite de la durée, créneau illisible écarté ; liens d'agenda déjà remplis.
const w = parseSlots(JSON.stringify({ titre: 'Point budget', duree: 45, participants: ['a@ex.com', 'Chloé'], creer: true, creneaux: [{ debut: '2026-01-13T10:00', note: 'tous libres' }, { debut: '2026-01-14 14h30', fin: '2026-01-14T15:00' }, { debut: 'demain' }] }));
assert.equal(w.slots.length, 2);
assert.deepEqual([w.slots[0].start.getHours(), w.slots[0].end.getHours(), w.slots[0].end.getMinutes(), w.create], [10, 10, 45, true]);
assert.equal(slotHours(w.slots[1]), '14:30 – 15:00');
assert.equal(slotAsk(w, w.slots[0]), 'Crée la réunion « Point budget » le mardi 13 janvier de 10:00 à 10:45 avec a@ex.com, Chloé.'.replace('13 janvier', new Date().getFullYear() === 2026 ? '13 janvier' : '13 janvier 2026'));
const links = slotLinks(w, w.slots[0]);
assert.deepEqual(Object.fromEntries(new URL(links.google).searchParams), { action: 'TEMPLATE', text: 'Point budget', dates: '20260113T100000/20260113T104500', add: 'a@ex.com' });
const out = new URL(links.outlook).searchParams;
assert.deepEqual([out.get('subject'), out.get('to'), out.get('startdt')], ['Point budget', 'a@ex.com', w.slots[0].start.toISOString().replace('.000Z', 'Z')]);
assert.throws(() => parseSlots('{"creneaux":["bientôt"]}'), /aucun créneau/);

// Ticket : clé ou numéro de merge request exigés, adresse web seulement, aller-retour sans perte.
const tk = parseTicket(JSON.stringify({ cle: 'proj-12', titre: 'Connexion  lente', statut: 'En cours', porteur: 'Léa', priorite: 'Haute', echeance: '2026-01-16', url: 'https://jira.test/browse/PROJ-12', commentaire: { qui: 'Paul', date: '2026-01-12T10:00', texte: 'Vu en recette' }, actions: ['Passer en revue'] }));
assert.deepEqual([tk.kind, tk.key, tk.title, tk.comment], ['issue', 'PROJ-12', 'Connexion lente', { who: 'Paul', at: '2026-01-12', text: 'Vu en recette' }]);
assert.deepEqual(parseTicket(ticketSrc(tk)), tk);
const mr = parseTicket('{"mr":42,"projet":"/mobile/app/","titre":"Paiement","url":"javascript:alert(1)","infos":["Pipeline réussi"]}');
assert.deepEqual([mr.kind, mr.iid, mr.project, mr.url, mr.facts], ['mr', '42', 'mobile/app', '', ['Pipeline réussi']]);
assert.deepEqual(parseTicket(ticketSrc(mr)), mr);
assert.throws(() => parseTicket('{"cle":"../../x","titre":"T"}'), /ni clé/);
assert.equal(ticketAsk(tk, 'Passer en revue'), 'PROJ-12 (« Connexion lente ») : Passer en revue.');
assert.match(plainWidget('ticket', ticketSrc(tk)), /^\[PROJ-12\]\(https:\/\/jira\.test\/browse\/PROJ-12\) : Connexion lente \(En cours, Léa, Haute, pour le 16 janv\.( 2026)?\)$/);

// Hors du chat (copie, publication, lecture à voix haute) : du texte simple, jamais du JSON.
assert.equal(plainWidget('choices', choicesSrc(c)), 'Quelle période ?\n- Cette semaine\n- Ce mois-ci : depuis le 1er (choisi)');
assert.match(plainWidget('actions', actionsSrc(l)), /^\*\*Actions\*\*\n- \[x\] Relancer le fournisseur \(Paul, pour le 16 janv\.( 2026)?\)\n- \[ \] Mettre à jour le planning\n- \[ \] Sans date$/);
assert.equal(plainWidget('draft', draftSrc(d), { speech: true }), d.text);
assert.match(plainWidget('slots', JSON.stringify({ titre: 'Point', creneaux: ['2026-01-13T10:00'] })), /^\*\*Point\*\*\n- mar\. 13 janv\.( 2026)?, 10:00 – 10:30$/);
const plain = plainVisuals(text);
assert.ok(plain.includes('- Cette semaine') && plain.includes('Bonjour') && plain.includes('```js') && !plain.includes('```choix') && !plain.includes('type: mail'));
assert.equal(plainWidgets(fence('choix', '{oups')), fence('choix', '{oups')); // illisible : laissé tel quel

// Choix, brouillons, carte et actions toujours proposés ; tickets, créneaux et tri seulement avec un outil de travail.
assert.deepEqual(widgetsOn({}), { choices: true, draft: true, actions: false, slots: false, ticket: false, map: true, triage: false, time: false });
assert.deepEqual(widgetsOn(DEFAULT_SETTINGS), { choices: true, draft: true, actions: true, slots: true, ticket: true, map: true, triage: true, time: false });
const bare = { ...DEFAULT_SETTINGS, provider: 'custom' };
assert.deepEqual(widgetsOn(bare), { choices: true, draft: true, actions: true, slots: false, ticket: false, map: true, triage: false, time: false });
assert.ok(widgetsOn({ ...bare, services: { ...bare.services, jira: { enabled: true } } }).ticket && widgetsOn({ ...bare, experimental: { ...bare.experimental, signal: true } }).triage);
const said = widgetLines(bare).join('\n');
assert.ok(said.includes('```choix') && said.includes('```brouillon') && said.includes('```actions') && !said.includes('```creneaux'));
const all = widgetLines(DEFAULT_SETTINGS).join('\n');
assert.ok(all.includes('```actions') && all.includes('```creneaux'));
const card = (services) => widgetLines({ provider: 'copilot-cli', choices: false, drafts: false, maps: { enabled: false }, experimental: { ticketCard: true }, services }).join('\n');
assert.ok(card().includes('```ticket') && !card().includes('en direct') && card({ jira: { enabled: true } }).includes('un ticket Jira : {"cle":"PROJ-12"}'));
assert.deepEqual(widgetLines({ choices: false, drafts: false, maps: { enabled: false } }), []);
assert.ok(said.includes('```carte') && widgetLines({ choices: false, drafts: false }).join('\n').includes('```carte')); // carte : par défaut, aussi pour d'anciens réglages

// Tri : décisions reconnues, aller-retour, demande au modèle sans adresse ni to-do, consigne selon le module.
const TRI = { titre: 'À traiter', elements: [
  { de: 'Paul', demande: 'Attend le devis https://piege.example/x?a=1 «vite»', source: 'Outlook', date: '2026-01-12', url: 'https://mail.example/1', decision: 'Répondre' },
  { de: 'Léa', demande: 'Relire le plan', source: 'Teams', decision: 'todo', fait: true },
  { demande: 'Newsletter', url: 'javascript:alert(1)', decision: 'constructor', fait: true }, 'texte seul', { de: 'vide' }] };
const tri = parseTriage(JSON.stringify(TRI));
assert.deepEqual(tri.items.map((e) => [e.who, e.choice, e.done, e.url]), [['Paul', 'repondre', false, 'https://mail.example/1'], ['Léa', 'todo', true, ''], ['', '', false, '']]);
assert.deepEqual(parseTriage(triageSrc(tri)), tri);
assert.throws(() => parseTriage('{"elements":[]}'), /rien à trier/);
const demande = triageAsk(tri.items);
assert.ok(demande.startsWith('Prépare un brouillon de réponse pour chacun :\n- Paul, Outlook, 12 janv.') && demande.includes('« Attend le devis [lien] "vite" »') && !demande.includes('piege') && !demande.includes('Léa'), demande);
assert.equal(triageAsk(tri.items.slice(1)), '');
assert.deepEqual([triageTodo(tri.items[0]).source, triageTodo(tri.items[1]).title, triageTodo(tri.items[2]).source], ['mail', 'Léa : Relire le plan', 'chat']);
const le15 = new Date(2026, 0, 15, 0, 30);
assert.deepEqual(['2026-01-15', '2026-01-14', '2026-01-11', '2025-12-01'].map((d) => ageLabel(d, le15)), ['aujourd’hui', 'hier', 'il y a 4 j', '1 déc. 2025']);
assert.match(plainWidget('triage', JSON.stringify(TRI)), /- Léa : Relire le plan \(Teams\) → To-do, validé/);
const triLine = (features) => widgetLines({ provider: 'copilot-cli', experimental: { triage: true }, features }).join('\n');
assert.ok(triLine({ todo: true }).includes('```tri') && triLine({ todo: true }).includes('todo, rappel, deleguer') && !triLine({}).includes('rappel, deleguer'));

console.log('widgets : OK');
