// « Quoi de neuf » : les points forts de chaque version (whatsnew/highlights.js), présentés en grand, une section
// par version, avec de quoi activer sur place la fonction qu'ils présentent. Ouverte une fois par le service worker
// après le passage à une nouvelle version (?from=version précédente : ce qui est arrivé depuis), ou à la main
// depuis la page des nouveautés (toutes les versions).
import { highlightsFor, baseVersion, cmpVersion } from './highlights.js';
import { icon } from '../sidepanel/icons.js';
import { getSettings, saveSettings } from '../lib/storage.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c != null)); return n; };
const div = (className, ...children) => el('div', { className }, ...children);
const span = (className, textContent = '') => el('span', { className, textContent });
const styled = (node, style) => { node.style.cssText = style; return node; };

/** Vignettes : maquettes simplifiées de l'interface, sans image à maintenir. */
const ART = {
  tokens: () => div('mock', el('strong', { textContent: 'Tokens par jour' }), div('columns', ...[[30, 14, 10], [44, 20, 0], [26, 10, 16], [58, 24, 12], [36, 12, 8], [22, 16, 0], [48, 18, 14]]
    .map((c, i) => styled(div('column', ...c.map((h) => styled(el('i'), `height:${h}px`))), `animation-delay:${0.1 + i * 0.07}s`))), span('pill', 'Pour réduire : compacter')),
  tabicons: () => div('tabs', ...[['#e8710a', 'rocket', 'Projet Lune'], ['#d6336c', 'heart', 'Cadeaux de Noël'], ['#1c1b22', 'book', 'Notes de lecture']]
    .map(([c, ic, label], i) => styled(div('tabchip', styled(div('ticon', icon(ic)), `--c:${c}`), label), `--c:${c};animation-delay:${0.1 + i * 0.12}s`))),
  defmodel: () => div('mock', div('field', el('b', { textContent: 'Par défaut' }), span('val', 'Sonnet')),
    div('field', el('b', { textContent: 'Routines' }), span('val', 'Par défaut')), div('field', el('b', { textContent: 'Cette conversation' }), span('pick', 'Opus'))),
  reload: () => div('tabs', styled(div('spin', icon('refresh')), ''), ...[['#0f9d76', 'chat', 'Conversation'], ['#6d3df5', 'todo', 'To-do'], ['#257de0', 'chart', 'Tableau de bord']]
    .map(([c, ic, label], i) => styled(div('tabchip', styled(div('ticon', icon(ic)), `--c:${c}`), label), `--c:${c};animation-delay:${0.5 + i * 0.15}s`))),
  launch: () => div('launch', ...[['todo', 'To-do', '#6d3df5'], ['chart', 'Tableau', '#257de0'], ['pages', 'Suivi', '#d6336c']]
    .map(([ic, label, c], i) => styled(div('lbtn', styled(div('ticon', icon(ic)), `--c:${c}`), span('', label)), `animation-delay:${0.1 + i * 0.12}s`))),
  rename: () => div('mock', span('ask', 'Appelle cette conversation Projet Lune'),
    div('tabchip renamed', styled(div('ticon', icon('mia')), '--c:var(--tint)'), span('', 'Projet Lune'))),
  draft: () => div('mock', div('draft', ...[['Login', 'ok', 'nickel'], ['Géofencing', 'ko', 'marche pas en arrière-plan'], ['Timeline', 'todo', '']]
    .flatMap(([name, st, note], i) => [span('', name), styled(span(`st ${st}`, { ok: 'OK', ko: 'KO', todo: '' }[st]), `animation-delay:${0.2 + i * 0.2}s`), span('note', note)])), span('btn', 'Reporter…')),
  visuals: () => div('mock', el('strong', { textContent: 'Tickets par version' }), div('columns', ...[70, 52, 34, 22].map((h) => styled(div(''), `width:26px;height:${h}px;border-radius:4px 4px 0 0;background:var(--tint)`))),
    styled(span('', '« Sous réserve d’un préavis de 30 jours »'), 'display:block;padding-left:8px;border-left:3px solid var(--tint)')),
  talk: () => div('talk', div('from', ...[['#257de0', 'link', 'Spec paiement'], ['#e8710a', 'todo', 'Relire le contrat'], ['#0f9d76', 'calendar', 'Point projet']]
    .map(([c, ic, label], i) => styled(div('tabchip', styled(div('ticon', icon(ic)), `--c:${c}`), label), `--c:${c};animation-delay:${0.1 + i * 0.12}s`))),
  span('arrow'), div('mock', span('said', 'J’ai lu la spec : deux points restent à trancher.'), span('ask', 'Lesquels ?'), div('line'), styled(div('line'), 'width:62%'))),
  phone: () => div('mock', div('tabchip', styled(div('ticon', icon('server')), '--c:var(--tint)'), span('', 'Mia à distance')),
    span('ask', 'Prépare ma réunion de 14 h'), span('pill', 'Mia a répondu')),
  meeting: () => div('mock', div('tabchip', styled(div('ticon', icon('mic')), '--c:var(--tint)'), span('', 'Point projet, en cours')),
    span('ask', 'Mia, cherche la date de la recette'), span('', 'Le 14 janvier, d’après la spec.')),
  discuss: () => div('mock', el('strong', { textContent: 'Discussion avec Alice' }), div('draft', ...[['Budget', 'ok', 'validé'], ['Date de livraison', 'todo', 'à demander']]
    .flatMap(([name, st, note]) => [span('', name), span(`st ${st}`, st === 'ok' ? 'OK' : ''), span('note', note)]))),
  rooms: () => div('mock', el('strong', { textContent: 'Daily, 09:30' }), div('draft', ...[['Mar. 12', 'ok', 'Salle Ada'], ['Jeu. 14', 'ok', 'Salle Ada'], ['Mar. 19', 'todo', 'recherche…']]
    .flatMap(([day, st, note]) => [span('', day), span(`st ${st}`, st === 'ok' ? 'OK' : ''), span('note', note)]))),
  pins: () => div('mock', div('tabchip', styled(div('ticon', icon('pushpin')), '--c:var(--tint)'), span('', 'Tests de l’application'), span('pill', '4 sur 13')),
    div('line'), styled(div('line'), 'width:80%'), styled(div('line'), 'width:55%')),
  widgets: () => div('mock', el('strong', { textContent: 'Pour quelle période ?' }), span('pill', 'Cette semaine'), span('pill', 'Ce mois-ci'), span('pill', 'Depuis janvier')),
  access: () => div('mock', el('strong', { textContent: 'Accéder à boutique.fr ?' }), styled(div('line'), 'width:80%'), styled(div('line'), 'width:55%'), span('btn', 'Autoriser')),
  request: () => div('mock', div('line'), styled(div('line'), 'width:72%'), span('pill', '2,4 k tokens'),
    div('bars', ...[['Consignes', 38], ['Page jointe', 92], ['Historique', 55], ['Outils', 70], ['Lu en cache', 46]]
      .flatMap(([label, w], i) => [span('', label), styled(span('bar'), `width:${w}%;animation-delay:${0.3 + i * 0.12}s`)]))),
  skill: () => div('mock', div('code', ...[['---', ''], ['name: ', 'revue-pr'], ['description: ', 'relire une PR'], ['---', ''], ['# ', 'Consignes'], ['1. ', 'Lire le diff…']]
    .flatMap(([k, v], i) => [span('n', String(i + 1)), el('span', {}, span('k', k), v)]))),
  colors: () => div('tabs', ...[['#e8710a', 'Sprint 42'], ['#0f9d76', 'Revue d’archi'], ['#6d3df5', 'Vacances']]
    .map(([c, label], i) => styled(div('tabchip', span('dot'), label), `--c:${c};animation-delay:${0.1 + i * 0.12}s`))),
  env: () => div('mock', el('strong', { textContent: 'Ce skill a besoin de :' }), div('field', el('b', { textContent: 'JIRA_TOKEN' }), span('', '••••••••')),
    div('field', el('b', { textContent: 'JIRA_URL' }), span('', '••••••')), span('btn', 'Lancer')),
  sidebar: () => div('mock browser', div('page', styled(div('line'), 'width:60%'), div('line'), styled(div('line'), 'width:85%'), div('line'), styled(div('line'), 'width:40%')),
    div('side', div('bub me'), div('bub'), styled(div('bub'), 'width:80%'), div('bub me'))),
  catalog: () => div('cat', ...[['#0f9d76', 'zap', 'Revue de PR', 'Skill', ''], ['#6d3df5', 'pages', 'Suivi d’équipe', 'App', 'MAJ'], ['#1a73e8', 'table', 'Comparatif', 'Page', '']]
    .map(([c, ic, name, kind, up], i) => styled(div('item', styled(div('sq', icon(ic)), `--c:${c}`), el('b', { textContent: name }), span('', kind),
      up ? span('tag up', 'MAJ') : span('tag', 'Installer')), `animation-delay:${0.1 + i * 0.12}s`))),
  models: () => div('chips', ...['Gemini', 'OpenRouter', 'Groq', 'Mistral', 'Ollama']
    .map((n, i) => styled(el('span', { className: 'chip' }, n, el('em', { textContent: i === 4 ? 'local' : 'gratuit' })), `animation-delay:${0.08 * i}s`))),
  app: () => div('mock win', div('bar3', el('i'), el('i'), el('i')),
    div('diff', el('div', { textContent: '  <h1>Suivi d’équipe</h1>' }), el('div', { className: 'del', textContent: '- <button>Ajouter</button>' }),
      el('div', { className: 'add', textContent: '+ <button>Ajouter une tâche</button>' }), el('div', { textContent: '  <ul id="taches"></ul>' }))),
  speakers: () => div('people', ...[['#0f9d76', 'AL', 'Alice', false], ['#e8710a', 'BM', 'Bruno', true], ['#6d3df5', 'CS', 'Chloé', false]]
    .map(([c, ini, name, talk]) => div(`who${talk ? ' talk' : ''}`, styled(div('av', ini), `--c:${c}`), talk ? div('waves', el('i'), el('i'), el('i'), el('i')) : span('', name)))),
  translate: () => div('mock tr', span('src', 'The rollout is gated behind a feature flag.'), span('arrow', ''), span('dst', 'Le déploiement est conditionné à un feature flag.')),
  fullshot: () => div('long', styled(div('line'), 'width:55%'), div('block'), div('line'), styled(div('line'), 'width:80%'), div('block'), div('line'), styled(div('line'), 'width:65%'), div('block'), span('scan')),
};

// ---- Vignettes des versions d'avant la 2.0 : quelques gabarits, remplis par carte.
const chatArt = (ask, said, pill) => () => div('mock', span('ask', ask), said ? span('', said) : null, pill ? span('pill', pill) : null);
const chipsArt = (rows) => () => div('tabs', ...rows.map(([c, ic, label], i) => styled(div('tabchip', styled(div('ticon', icon(ic)), `--c:${c}`), label), `--c:${c};animation-delay:${0.1 + i * 0.12}s`)));
const fieldsArt = (title, rows, btn) => () => div('mock', title ? el('strong', { textContent: title }) : null,
  ...rows.map(([k, v, pick]) => div('field', el('b', { textContent: k }), span(pick ? 'pick' : 'val', v))), btn ? span('btn', btn) : null);
const rowsArt = (title, rows, btn) => () => div('mock', el('strong', { textContent: title }),
  div('draft', ...rows.flatMap(([name, st, note]) => [span('', name), span(`st ${st}`, { ok: 'OK', ko: 'KO' }[st] || ''), span('note', note)])), btn ? span('btn', btn) : null);
const cloudArt = (names, tags = []) => () => div('chips', ...names.map((n, i) => styled(el('span', { className: 'chip' }, n, tags[i] ? el('em', { textContent: tags[i] }) : null), `animation-delay:${0.08 * i}s`)));
const launchArt = (list) => () => div('launch', ...list.map(([ic, label, c], i) => styled(div('lbtn', styled(div('ticon', icon(ic)), `--c:${c}`), span('', label)), `animation-delay:${0.1 + i * 0.12}s`)));
const textArt = (title, widths, pill, btn) => () => div('mock', title ? el('strong', { textContent: title }) : null, ...widths.map((w) => styled(div('line'), `width:${w}%`)),
  pill ? span('pill', pill) : null, btn ? span('btn', btn) : null);
const peopleArt = (list) => () => div('people', ...list.map(([c, ini, name, talk]) => div(`who${talk ? ' talk' : ''}`, styled(div('av', ini), `--c:${c}`), talk ? div('waves', el('i'), el('i'), el('i'), el('i')) : span('', name))));
Object.assign(ART, {
  // 2.0
  install: launchArt([['laptop', 'macOS', '#6d3df5'], ['laptop', 'Windows', '#257de0'], ['laptop', 'Linux', '#0f9d76']]),
  meetchat: chatArt('Qu’a-t-on décidé pour la recette ?', 'Recette le 14 janvier, portée par Alice.', 'Point projet · transcription jointe'),
  cite: fieldsArt('', [['@', 'onglet, historique, réunion'], ['/', 'resumer, comparer, traduire']]),
  // 1.7
  prio: rowsArt('Aujourd’hui', [['Relire le contrat', 'ko', 'haute · en retard'], ['Répondre à Paul', 'ok', 'faite'], ['Réserver la salle', 'todo', 'basse']]),
  crask: () => div('mock', el('strong', { textContent: 'Publier le compte rendu ?' }), cloudArt(['Confluence', 'Notion', 'Non'])()),
  fixsrc: () => div('mock tr', span('src', 'Mael présente la roadmap'), span('arrow', ''), span('dst', 'Maelle présente la roadmap')),
  autofav: fieldsArt('', [['confl', 'Accueil de Confluence', true], ['ama', 'amazon.fr'], ['dai', 'Daily, salle Teams']]),
  recdays: rowsArt('Mardi 15', [['09:30', 'ok', 'Daily'], ['11:00', 'ok', 'Point projet'], ['15:00', 'todo', 'Comité, à transcrire']]),
  splitview: () => div('mock browser', div('page', styled(div('line'), 'width:60%'), div('line'), styled(div('line'), 'width:85%'), div('line')), div('side', div('bub me'), div('bub'), styled(div('bub'), 'width:80%'))),
  // 1.6
  topics: rowsArt('Mes sujets', [['Paiement en ligne', 'ko', 'Léa vous attend · 3 j'], ['Voyage au Portugal', 'todo', 'réservations'], ['Refonte de l’accueil', 'ok', 'livré']]),
  askmeet: chatArt('Qui devait relancer le fournisseur ?', 'Bruno, d’ici vendredi.', 'Comité du 12/12 · Bruno'),
  lexicon: fieldsArt('Lexique', [['ZHA', 'ZH, the hache'], ['Maelle', 'Mael']]),
  syncmeet: chipsArt([['#0f9d76', 'check', 'Daily · sauvegardée'], ['#0f9d76', 'check', 'Point projet · sauvegardée'], ['#e8710a', 'refresh', 'Comité · en cours']]),
  people2: peopleArt([['#0f9d76', 'AL', 'Alice', false], ['#e8710a', 'BM', 'Bruno', false], ['#6d3df5', 'CS', 'Chloé', false]]),
  restore: () => div('mock', el('strong', { textContent: 'Avez-vous déjà un dépôt Mia ?' }), cloudArt(['Oui, restaurer', 'Nouvelle installation'])()),
  // 1.5
  todofill: chipsArt([['#257de0', 'chat', 'Teams · « tu peux relire ? »'], ['#e8710a', 'note', 'Mail · devis à valider'], ['#0f9d76', 'mic', 'Réunion · envoyer le plan']]),
  treat: chatArt('Traiter : répondre à Paul', 'J’ai lu son message. Voici un brouillon de réponse.', 'En cours'),
  persons: peopleArt([['#0f9d76', 'TD', 'Thomas', false], ['#e8710a', 'TM', 'Thomas', true], ['#6d3df5', 'CS', 'Chloé', false]]),
  taskmodel: fieldsArt('', [['Chat', 'Opus · 15×'], ['Comptes rendus', 'Sonnet · 1×', true], ['To-do', 'Haiku · 0,3×', true]]),
  compact: textArt('', [90, 70], 'Conversation compactée'),
  crcard: textArt('Publier ce compte rendu ?', [85, 60], '', 'Oui, publier'),
  teamsfiles: chipsArt([['#b3261e', 'note', 'Cahier des charges.pdf'], ['#257de0', 'note', 'Planning.docx']]),
  todomd: fieldsArt('todo.md', [['[ ]', 'Relire le contrat'], ['[x]', 'Répondre à Paul']]),
  // 1.4
  routines: rowsArt('Routines', [['Lun. 09:00', 'ok', 'Mes PR en attente'], ['Tous les jours', 'ok', 'Brief du jour'], ['Ven. 17:00', 'todo', 'Revue de semaine']]),
  watch: textArt('Ticket PAY-142', [80], 'Statut : En revue → Terminé'),
  web: chatArt('Quelle version de Kotlin est sortie ?', '', 'Sources web : 3'),
  mcp: cloudArt(['Work IQ', 'Atlassian', 'Notion', 'Google', 'GitHub']),
  apps1: () => div('mock win', div('bar3', el('i'), el('i'), el('i')), div('diff', el('div', { textContent: '  <h1>Suivi d’équipe</h1>' }), el('div', { className: 'add', textContent: '+ <ul id="taches"></ul>' }))),
  selfimprove: chatArt('Corrige ça sur Mia', 'Fait : le bouton est aligné. Recharger Mia ?', 'Recharger'),
  grammar: () => div('mock tr', span('src', 'Je vous envoi le document'), span('arrow', ''), span('dst', 'Je vous envoie le document')),
  pdf: chipsArt([['#b3261e', 'note', 'Contrat.pdf · 12 pages']]),
  selfreload: () => div('tabs', styled(div('spin', icon('refresh')), ''), styled(div('tabchip', styled(div('ticon', icon('mia')), '--c:#6d3df5'), 'Mia · à jour'), '--c:#6d3df5;animation-delay:.5s')),
  // 1.3
  annotate: chatArt('Publie sans les parties en rouge', 'Page prête, sans vos deux passages en rouge.', 'Publier ?'),
  pageact: textArt('Cliquer sur « Ajouter au panier » ?', [80, 55], '', 'Valider'),
  voice: () => div('people', div('who talk', styled(div('av', '✦'), '--c:var(--tint)'), div('waves', el('i'), el('i'), el('i'), el('i')))),
  wizard: rowsArt('Premier lancement', [['Synchronisation', 'ok', 'dépôt retrouvé'], ['Modèle', 'ok', 'Copilot CLI'], ['Fonctions', 'todo', 'à choisir']]),
  status: textArt('', [70], 'Lit vos mails du jour… 12 s'),
  meter: () => div('mock', div('bars', ...[['Consignes', 22], ['Conversation', 58], ['Libre', 20]].flatMap(([label, w], i) => [span('', label), styled(span('bar'), `width:${w}%;animation-delay:${0.3 + i * 0.12}s`)])), span('pill', '42 requêtes premium')),
  quote: () => div('mock', styled(span('', '« Sous réserve d’un préavis de 30 jours »'), 'display:block;padding-left:8px;border-left:3px solid var(--tint)'), span('btn', 'Citer')),
  switcher: launchArt([['chat', 'Mia', '#6d3df5'], ['note', 'Spec', '#257de0'], ['calendar', 'Agenda', '#e8710a']]),
  crlink: chipsArt([['#0f9d76', 'link', 'CR 12/12 – Comité'], ['#257de0', 'copy', 'Copié pour Teams']]),
  // 1.2
  modules: fieldsArt('Fonctions et services', [['Liste de tâches', 'activée', true], ['Jira', 'activé', true], ['Datadog', 'désactivé'], ['GitLab', 'désactivé']]),
  mypages: launchArt([['table', 'Comparatif', '#d6336c'], ['chart', 'Suivi', '#257de0'], ['checklist', 'Liste', '#0f9d76']]),
  skillchat: chatArt('Crée un skill /revue pour relire une PR', 'Skill /revue enregistré.', '/revue'),
  pertab: chipsArt([['#257de0', 'note', 'Spec · sa conversation'], ['#e8710a', 'cart', 'Boutique · sa conversation']]),
  history: fieldsArt('', [['Rechercher', 'budget'], ['Hier', 'Budget 2027', true], ['12/12', 'Budget : arbitrages', true]]),
  dictation: () => div('people', div('who talk', styled(div('av', icon('mic')), '--c:var(--tint)'), div('waves', el('i'), el('i'), el('i'), el('i')))),
  copyfmt: cloudArt(['Teams', 'Outlook', 'Word', 'Markdown']),
  steer: chatArt('Plutôt sur les trois derniers mois', '', 'Mia en tient compte'),
  whiteboard: cloudArt(['Idée A', 'Risque', 'À creuser', 'Décision'], ['Alice', 'Bruno', 'Chloé', 'Alice']),
  // 1.1
  crpublish: rowsArt('CR 25/11 – Point projet', [['Rédigé', 'ok', 'dans le chat'], ['Validé', 'ok', 'par vous'], ['Publié', 'ok', 'sur Confluence']], 'Ouvrir la page'),
  sync: cloudArt(['Conversations', 'Pages', 'Skills', 'Mémoire', 'Réglages']),
  agents: cloudArt(['Copilot CLI', 'Claude Code']),
  newtab: launchArt([['todo', 'To-do', '#6d3df5'], ['calendar', 'Réunions', '#257de0'], ['mic', 'Enregistrer', '#e8710a']]),
  prep: textArt('Point projet · dans 15 min', [85, 70, 50], 'Fiche prête', 'Enregistrer'),
  favs: fieldsArt('', [['jir', 'Tableau Jira', true], ['dr', 'Drive de l’équipe']]),
  // 1.0
  recorder: peopleArt([['#0f9d76', 'AL', 'Alice', false], ['#e8710a', 'BM', 'Bruno', true], ['#6d3df5', 'CS', 'Chloé', false]]),
  services: cloudArt(['Jira', 'Confluence', 'GitLab', 'BigQuery', 'Datadog', 'Tempo']),
  providers: cloudArt(['GitHub Copilot', 'Claude', 'GitHub Models', 'Compatible OpenAI']),
  m365: chipsArt([['#257de0', 'note', 'Outlook · 4 mails du jour'], ['#6d3df5', 'chat', 'Teams · 2 mentions'], ['#0f9d76', 'calendar', 'Agenda · 3 réunions']]),
  mcp0: cloudArt(['Work IQ', 'Atlassian', 'Notion', 'Google Workspace']),
  todo0: rowsArt('To-do', [['Appeler le dentiste', 'todo', ''], ['Envoyer le devis', 'ok', 'fait']]),
  memory: chatArt('Retiens que je préfère des réponses courtes', 'C’est noté.'),
});

// ---- Vignettes de la 2.4.
Object.assign(ART, {
  actions: fieldsArt('Actions à mener', [['Paul', 'Maquette · vendredi'], ['Léa', 'Devis · lundi']], 'Ajouter à ma to-do'),
  meetings: fieldsArt('Mes réunions', [['09:30', 'Daily de l’équipe'], ['11:00', 'Revue d’architecture', true], ['14:00', 'Point 1:1']]),
  signal: chatArt('Qu’ai-je reçu sur Signal ?', '3 messages de Léa', 'Réponse à valider'),
  triage: fieldsArt('À traiter', [['Paul', 'Répondre', true], ['Léa', 'To-do'], ['Fournisseur', 'Ignorer']], 'Valider'),
  slots: fieldsArt('30 min avec Paul', [['Mardi', '10:00'], ['Mardi', '14:30', true], ['Mercredi', '09:00']], 'Créer la réunion'),
  terminal: chatArt('!git status', 'Sur la branche master, rien à valider', 'Sans passer par le modèle'),
  remind: chatArt('Rappelle-moi demain à 14 h d’appeler le dentiste', null, 'Dans votre agenda · demain 14:00'),
  chatset: fieldsArt('Suivi de sujets', [['Avant', 'Désactivé'], ['Après', 'Activé', true]], 'Appliquer'),
  todotab: fieldsArt('À faire aujourd’hui', [['Relire la PR', 'Haute', true], ['Appeler Paul', 'Note']]),
  m365card: cloudArt(['Application Entra', 'Work IQ', 'Onglet ouvert', 'Lecture des pages'], ['1', '2', '3', '4']),
  health: rowsArt('État de Mia', [['Outils de Mia', 'ok', 'en ordre'], ['Modèle', 'ok', 'en ordre'], ['Micro', 'ko', 'à autoriser']]),
});

// ---- Vignettes de la prochaine version.
Object.assign(ART, {
  pair: fieldsArt('PanierViewModel.kt', [['7 −', 'articles.sumOf { it.prix }'], ['7 +', 'it.prix * it.quantite', true]], 'Appliquer'),
});

// ---- Vignettes de la 2.5.
Object.assign(ART, {
  temp: chatArt('Une idée de cadeau pour Léa ?', 'Un atelier de poterie.', 'Rien n’est gardé'),
  archive: fieldsArt('', [['Rechercher', 'l’an dernier'], ['Mars', 'Refonte de l’accueil', true], ['Juin', 'Voyage au Portugal', true]]),
  places: chipsArt([['#e0662a', 'pin', 'Musée d’art moderne'], ['#257de0', 'pin', 'Café du marché'], ['#0f9d76', 'pin', 'Gare centrale']]),
  sortable: fieldsArt('', [['Dépense', 'Montant', true], ['Billets', '420 €'], ['Hôtel', '310 €'], ['Repas', '95 €']]),
  codoc: () => div('mock', el('strong', { textContent: 'Note de cadrage' }), styled(div('line'), 'width:85%'), styled(div('line'), 'width:60%;background:var(--tint);opacity:.45'), styled(div('line'), 'width:72%'), span('pill', 'Version 3')),
  ticket: fieldsArt('PROJ-12 · Écran de paiement', [['Statut', 'En revue', true], ['Porteur', 'Alice']], 'Prendre le ticket'),
  focus: fieldsArt('', [['PROJ-12', '01:24:10', true], ['Durée', '1 h 25']], 'Saisir dans Tempo'),
  dayend: fieldsArt('Votre journée · 7 h 30', [['PROJ-12', '4 h 30'], ['Réunions', '2 h'], ['PROJ-18', '1 h']], 'Saisir tout'),
  host: launchArt([['play', 'Appel', '#257de0'], ['table', 'Board', '#6d3df5']]),
  headinfo: cloudArt(['09:41', 'Mar. 29 décembre', 'Semaine 53', 'Sprint 42']),
  sources: chipsArt([['#6d3df5', 'chat', 'Teams · Léa, 10:12'], ['#257de0', 'note', 'Mail · Devis'], ['#0f9d76', 'link', 'Page · Tarifs']]),
  tabprog: chipsArt([['#e0662a', 'mic', '64 % · Point projet'], ['#257de0', 'note', 'Spec paiement']]),
  wake: rowsArt('Réveil de la machine', [['Codespace', 'ok', 'allumé'], ['Mia', 'ok', 'prête'], ['Chat', 'todo', 'ouverture…']]),
});

/** Réglage à un chemin (« experimental.requestView ») : lecture, et patch pour saveSettings. */
const read = (s, path) => path.split('.').reduce((o, k) => o?.[k], s);
const patchFor = (path, value) => path.split('.').reduceRight((v, k) => ({ [k]: v }), value);
const openSettings = (where) => chrome.tabs.create({ url: chrome.runtime.getURL(`options/options.html#${where}`) });

function card(item, settings) {
  const art = div('art', ART[item.art]?.() || icon(item.icon, 'i big'), item.setting?.experimental ? span('badge', 'Expérimental') : null);
  art.querySelector('.tr .arrow, .talk .arrow')?.append(icon('next'));
  const row = div('row');
  if (item.setting) {
    const box = el('input', { type: 'checkbox', checked: !!read(settings, item.setting.path) });
    box.dataset.path = item.setting.path;
    const label = span('', '');
    const show = () => { label.textContent = box.checked ? 'Activé' : 'Activer'; };
    box.addEventListener('paint', show);
    // Un même réglage peut figurer sur plusieurs cartes (la fonction a évolué d'une version à l'autre) : elles suivent toutes.
    const all = (on) => document.querySelectorAll('.toggle input').forEach((b) => { if (b.dataset.path === box.dataset.path) { b.checked = on; b.dispatchEvent(new Event('paint')); } });
    box.addEventListener('change', async () => {
      const on = box.checked; all(on);
      try { await saveSettings(patchFor(item.setting.path, on)); } catch (e) { all(!on); label.textContent = `Échec : ${e.message}`; }
    });
    show();
    row.append(el('label', { className: 'toggle' }, box, label));
  }
  if (item.settings) row.append(el('button', { type: 'button', className: 'link', textContent: 'Voir dans les réglages', onclick: () => openSettings(item.settings) }, icon('next')));
  const c = el('article', { className: `card ${item.size || ''}`.trim() }, art,
    div('body', el('h3', {}, icon(item.icon), el('span', { textContent: item.title })),
      el('p', { textContent: item.text }), row.childNodes.length ? row : null));
  c.style.setProperty('--tint', item.tint || 'var(--accent)');
  return c;
}

/** CHANGELOG.md découpé en versions : [{ title, version, date, bullets }]. */
async function changelog() {
  try {
    const md = await (await fetch(chrome.runtime.getURL('CHANGELOG.md'))).text();
    return md.split(/^## /m).slice(1).map((block) => {
      const [title, ...rest] = block.split('\n');
      const [name, date = ''] = title.trim().split(' — ');
      return { title: name, version: (name.match(/\d+\.\d+\.\d+/g) || []).at(-1) || '', date, bullets: rest.filter((l) => /^- /.test(l)).length };
    });
  } catch { return []; }
}

const short = (v) => { const [a, b, c] = baseVersion(v).split('.'); return c === '0' ? `${a}.${b}` : `${a}.${b}.${c}`; };
/** Nombre qui défile jusqu'à sa valeur. */
function countUp(node, to) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { node.textContent = to; return; }
  const t0 = performance.now();
  const step = (t) => { const k = Math.min(1, (t - t0) / 1100); node.textContent = Math.round(to * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

const params = new URLSearchParams(location.search);
const from = params.get('from') || '';
const current = chrome.runtime.getManifest().version;
const groups = highlightsFor(current, from);
const [settings, log] = await Promise.all([getSettings(), changelog()]);

// Entrée du changelog de chaque groupe : « Prochaine version » pour ce qui n'est pas publié.
const entryOf = (g) => (g.upcoming ? log.find((r) => /^Prochaine version/.test(r.title))
  : log.find((r) => r.version && cmpVersion(r.version, g.version) === 0) || log.find((r) => /^Prochaine version/.test(r.title)));

// Ouverte à la main (sans version précédente) : toutes les versions, une par page, la plus récente d'abord.
// L'en-tête reste celui d'un « quoi de neuf » : la version installée et ce qu'elle apporte.
const showcase = !from;
$('title').textContent = showcase || groups[0]?.upcoming ? 'Quoi de neuf dans Mia' : `Mia ${short(current)}`;
$('eyebrow').textContent = showcase ? `Mia ${short(current)}` : `Mise à jour installée · depuis la ${short(from)}`;
$('tagline').textContent = groups[0]?.tagline || 'Pas de point fort à présenter pour cette version : le détail est dans toutes les nouveautés.';

// Mise à jour : le nombre de nouveautés (puces du changelog). Vitrine : le nombre de fonctionnalités présentées.
const cards = groups.flatMap((g) => g.items);
const total = showcase ? cards.length : groups.reduce((n, g) => n + (entryOf(g)?.bullets || 0), 0);
// Un réglage présent sur plusieurs cartes ne compte qu'une fois.
const toTry = new Set(cards.filter((it) => it.setting).map((it) => it.setting.path)).size;
const what = showcase ? ['fonctionnalité', 'fonctionnalités'] : ['nouveauté', 'nouveautés'];
const stats = [[total, what[+(total > 1)]], [groups.length, groups.length > 1 ? 'versions' : 'version'], [toTry, 'à activer ici']].filter(([n]) => n > 0);
$('stats').replaceChildren(...stats.map(([n, label], i) => { const b = el('b', { textContent: '0' }); countUp(b, n); return styled(div('stat', b, span('', label)), `animation-delay:${0.15 + i * 0.1}s`); }));

const label = (g) => (g.upcoming ? 'Prochaine version' : `Mia ${short(g.version)}`);
const sections = groups.map((g, i) => {
  const entry = entryOf(g);
  const items = [...g.items].sort((a, b) => (b.size === 'hero') - (a.size === 'hero'));
  return el('section', { className: 'release', id: `v${i}` },
    div('rhead', el('h2', { textContent: label(g) }), entry?.date ? span('when', entry.date) : null,
      entry?.bullets ? el('a', { className: 'count', href: '../changelog/changelog.html', textContent: `${entry.bullets} nouveautés en détail` }) : null,
      g.tagline && groups.length > 1 && i > 0 ? el('p', { textContent: g.tagline }) : null),
    div('grid', ...items.map((it) => card(it, settings))));
});
$('sections').replaceChildren(...sections);

// Chaque carte entre une fois, quand elle arrive à l'écran (en cascade dans une même rangée).
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  document.body.classList.add('reveal');
  const seen = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e, i) => { e.target.style.transitionDelay = `${i * 0.08}s`; e.target.classList.add('in'); seen.unobserve(e.target); });
  }, { rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('.card, .rhead').forEach((n) => seen.observe(n));
}

// Une centaine de cartes animées : seules celles qui sont à l'écran (ou près d'y arriver) jouent leurs animations.
if ('IntersectionObserver' in window) {
  document.body.classList.add('lazy');
  const live = new IntersectionObserver((entries) => entries.forEach((e) => e.target.classList.toggle('live', e.isIntersecting)), { rootMargin: '200px 0px' });
  document.querySelectorAll('.card').forEach((n) => live.observe(n));
}

// Plusieurs versions : navigation collée en haut, la version visible mise en avant.
if (groups.length > 1) {
  const nav = $('versions');
  // Beaucoup de versions (vitrine complète) : le numéro seul, et la barre défile.
  const links = groups.map((g, i) => el('a', { href: `#v${i}`, textContent: groups.length > 5 && !g.upcoming ? short(g.version) : label(g) }));
  nav.replaceChildren(...links); nav.hidden = false;
  const mark = (i) => links.forEach((a, k) => { a.classList.toggle('on', k === i); if (k === i) nav.scrollTo({ left: a.offsetLeft - nav.clientWidth / 2 + a.offsetWidth / 2 }); });
  if (showcase) {
    // Vitrine : une version par page (une centaine de cartes à la suite serait indigeste) ; la barre sert d'onglets.
    const step = (dir) => el('button', { type: 'button', className: `step ${dir}` }, dir === 'prev' ? icon('prev') : null, span('to'), dir === 'next' ? icon('next') : null);
    const [prev, next, pos] = [step('prev'), step('next'), span('pos')];
    const pager = el('nav', { className: 'pager', ariaLabel: 'Version précédente ou suivante' }, prev, pos, next);
    $('sections').after(pager);
    let at = 0;
    // Haut de la page de version, sous la barre collée (dont offsetTop suit le défilement : on mesure le contenu).
    const head = () => Math.max(0, $('sections').getBoundingClientRect().top + scrollY - nav.offsetHeight - 8);
    const show = (i, top) => {
      at = Math.max(0, Math.min(sections.length - 1, i));
      sections.forEach((s, k) => { s.hidden = k !== at; });
      mark(at);
      for (const [b, k] of [[prev, at - 1], [next, at + 1]]) { b.hidden = !groups[k]; if (groups[k]) b.querySelector('.to').textContent = label(groups[k]); }
      pos.textContent = `${at + 1} sur ${sections.length}`;
      if (top) scrollTo({ top: head(), behavior: 'instant' });
      history.replaceState(null, '', at ? `#v${at}` : location.pathname + location.search);
    };
    links.forEach((a, i) => a.addEventListener('click', (e) => { e.preventDefault(); show(i, scrollY > head()); }));
    prev.addEventListener('click', () => show(at - 1, true));
    next.addEventListener('click', () => show(at + 1, true));
    show(Number(location.hash.slice(2)) || 0);
  } else {
    links.forEach((a, i) => a.addEventListener('click', (e) => { e.preventDefault(); sections[i].scrollIntoView({ behavior: 'smooth' }); }));
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) mark(sections.indexOf(e.target));
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach((s) => io.observe(s));
    // Revenu en haut de page : la première version.
    addEventListener('scroll', () => { if (scrollY < 40) mark(0); }, { passive: true });
    links[0].classList.add('on');
  }
}

// Après une mise à jour : le lien vers la vitrine complète.
$('showcase').hidden = showcase;
const optOut = $('whats-new');
optOut.checked = settings.whatsNew !== false;
optOut.addEventListener('change', () => saveSettings({ whatsNew: optOut.checked }));
$('done').addEventListener('click', async () => {
  const tab = await chrome.tabs.getCurrent().catch(() => null);
  if (tab?.id != null) chrome.tabs.remove(tab.id); else window.close();
});
