// Accès centralisé à chrome.storage. Chaque domaine a sa propre clé pour éviter
// que deux contextes (panneau, options, service worker) ne s'écrasent mutuellement.
import { readConversations, readConversation, writeConversation } from './convstore.js';
import { locked, withTombstones, stampOf, textKey } from './lock.js';
import { spliceMessages } from './exchange.js';

// Anciens défauts du dossier des apps (vide = automatique, un dossier par dépôt de synchronisation : lib/apps.js).
const APPS_OLD_DIRS = ['~/workspace/projects/personal/mia-data/apps', '~/.mia/applications'];

export const DEFAULT_SETTINGS = {
  // 'copilot-cli' | 'anthropic' | 'models' | 'custom'. Ancien fournisseur 'copilot' (retiré) : voir withProvider.
  provider: 'copilot-cli',
  anthropic: { apiKey: '' },
  models: { pat: '', org: '' },
  custom: { baseUrl: '', apiKey: '' },
  model: { 'copilot-cli': '', anthropic: 'claude-opus-5-5', models: 'openai/gpt-4.1', custom: '' },
  // Modèle propre à certaines fonctions (TASK_MODELS), par fournisseur comme `model` ; vide = celui du chat.
  // `default` : le chat et toutes les autres fonctions ; vide = le dernier choisi dans le chat (`model`).
  taskModels: { default: {}, cr: {}, todo: {}, live: {}, topics: {} },
  // Mode Copilot CLI : tous les connecteurs MCP de la CLI sont actifs, sauf ceux de mcpOff (coupés pour Mia).
  // Rien n'est stocké ici : l'authentification (OAuth/Entra) reste entre la CLI, le connecteur et son service.
  // engine : agent local lancé par l'hôte natif, 'copilot' (CLI GitHub Copilot) ou 'claude' (Claude Code).
  copilotCli: { engine: 'copilot', allowAll: false, shellWrite: false, longContext: false, longConfirm: true, workdir: '', mcpOff: [], workiqOff: false },
  customInstructions: '',
  memoryEnabled: true,
  webSearch: true,                    // outils web_search / web_read (recherche dans un onglet en arrière-plan, moteur des réglages)
  choices: true,                      // questions à choix cliquables dans les réponses (lib/widgets.js) ; absent des anciens réglages : vrai
  // Carte des lieux dans les réponses (lib/maps.js) : enabled absent des anciens réglages = vrai ; apiKey : clé Google Maps
  // (secret, facultative) ; vide : fond OpenStreetMap.
  maps: { enabled: true, apiKey: '' },
  drafts: true,                       // brouillons à corriger sur place dans les réponses (lib/widgets.js) ; absent : vrai
  liveTables: true,                   // tri, filtre et export CSV des tableaux des réponses (lib/tabletools.js) ; absent des anciens réglages : vrai
  visuals: true,                      // graphiques, dessins, extraits et captures dans les réponses (lib/visuals.js) ; absent des anciens réglages : vrai
  // Génération d'images (lib/imagegen.js) : service 'gemini' | 'openai', clé (secret), modèle (vide = le plus récent du service).
  images: { enabled: false, service: 'gemini', apiKey: '', model: '' },
  // Fonctions propres à Mia, activables une à une. Rien d'activé = le socle façon Dia (chat lié à l'onglet,
  // chat plein écran, skills, mémoire, enregistreur simple, actions sur le navigateur).
  //   todo     : to-do list (page, outils, /todo, /tache, raccourci)
  //   services : ancien interrupteur global des services de travail, remplacé par services.<x>.enabled ; lu
  //              seulement par la migration (withServices). feature(s, 'services') = au moins un service actif.
  // Installation neuve : tout désactivé. Réglages d'avant les modules : voir getSettings (migration à la lecture).
  // L'ancien module « sprint » (retiré en 1.93) peut rester dans les réglages enregistrés : il n'est plus lu.
  features: { todo: false, services: false },
  diaMode: false, // ancien interrupteur « Mode Dia » (avant les modules) : lu seulement par la migration
  // Publication d'une transcription en un clic depuis la page d'enregistrement : skill appliqué selon la
  // destination (Confluence au travail, Notion en perso) ; page parente Notion facultative.
  // after : à la fin d'une transcription, 'ask' | 'none' (absent, ou ancien 'auto' : 'ask', voir afterTranscript() de
  // lib/publish.js). Anciens champs auto (publication automatique, retirée), offerDelete et internalCr : ignorés.
  publish: { confluence: { skill: '' }, notion: { skill: '', page: '' } },
  // Variables d'environnement des skills ({ NOM: valeur }), saisies dans Mia quand l'ordinateur ne les définit pas :
  // secrets (lib/sync.js), passées à l'agent local seulement. Absent des réglages d'avant : {}.
  skillEnv: {},
  // Dépôt de skills : dossier du clone git local d'un dépôt privé partagé avec les clients Copilot.
  // Partage de skills, pages et apps par des catalogues (dépôts git GitHub / GitLab, lib/catalog.js) : activé par
  // défaut ; role = métier de l'utilisateur (filtre du catalogue) ; catalogs = [{ id, name, url, forge }] (forge
  // vide = devinée d'après l'adresse). Absent des réglages d'avant : ces valeurs par défaut s'appliquent.
  share: { enabled: true, role: '', catalogs: [] },
  selectionBubble: true,
  quoteBar: true,                     // « Citer » à la sélection dans une réponse de Mia
  sortFixes: true,                    // correction dans une réponse : le modèle trie lexique, précision de réunion ou reformulation
  notifyAsk: true,                    // notification quand Mia attend une validation et que le chat n'est pas sous les yeux
  replyTime: false,                   // afficher sous chaque réponse le temps mis à la générer
  whatsNew: true,                     // ouvrir « Quoi de neuf » (whatsnew/) après le passage à une nouvelle version
  // Repères dans l'en-tête de Mia, si la place le permet (lib/headinfo.js) : on = l'option, puis chaque repère. sprint et goal
  // (son thème) viennent du service Jira ; teams = équipes suivies, valeurs du champ Team [{ field, id, name }], vide = ses tickets. Absent des anciens réglages : ces valeurs, donc rien d'affiché.
  headInfo: { on: false, time: true, date: true, week: true, sprint: true, goal: true, teams: [] },
  replyTokens: false,                 // afficher sous chaque réponse les tokens consommés par l'échange
  showDetails: false,
  // Détails techniques, un seul choix : 'none' | 'usage' (temps, tokens, jauge) | 'all' (+ étapes, requête envoyée). Il décide de
  // replyTime, replyTokens, usage.meter, showDetails et experimental.requestView (withSimple).
  details: 'none',
  // Jauge d'usage : occupation du contexte (rond près du modèle) ; githubToken (secret, jamais synchronisé) et
  // copilotAllowance (requêtes premium incluses par mois) pour la consommation du forfait Copilot.
  // history : historique de la consommation en tokens (lib/tokenlog.js, page usage/), actif par défaut (absent des anciens réglages : vrai).
  // extensionUrl : portail où demander une extension du budget Copilot (vide = rien d'affiché ; changé à la main seulement).
  usage: { meter: false, history: true, githubToken: '', copilotAllowance: 300, extensionUrl: '' },                 // détail technique sous les réponses : arguments, commandes, résultats, réflexion de l'agent
  copyChoice: false,                  // le bouton Copier propose le format (mis en forme ou Markdown)
  newTab: true,
  chatColor: '',                      // couleur des conversations (accent du chat) : nom de lib/colors.js, vide = violet de Mia
  fullPageBottom: 10,                 // espace (px) sous la zone de saisie en pleine page
  fullPageWidth: 'normal',            // largeur du chat en pleine page : narrow (680 px), normal (860), wide (1100), full                       // ⌘T / Ctrl+T ouvre Mia en pleine page (sinon la page Nouvel onglet de Chrome)
  // Raccourcis affichés sur le chat du nouvel onglet (pleine page), pour les fonctions activées qui ont une page.
  // apps : applications locales, { id: nom affiché } ('' = retiré) ; le nom évite d'interroger l'hôte natif à chaque onglet.
  newTabShortcuts: { todo: false, dashboard: false, record: false, apps: {} },
  newTabTodos: false,  // chat du nouvel onglet : rappel des tâches pressantes (retard, aujourd'hui, priorité haute, demain)
  // Sources de /todo dans ce profil (lib/todosources.js) : { ids, sites } ; null = jamais choisies, Mia demande à la prochaine collecte.
  todoSources: null,
  // Ouvrir Teams et Outlook dans un onglet en arrière-plan : un seul réglage, qui décide de todoTabs, dashboard.openCalendar et
  // dashboard.openTeams (withSimple).
  msBackground: true,
  todoTabs: true,
  language: '', // vide = langue de l'utilisateur
  // enabled : interrupteur du service (Réglages → Services). Réglages d'avant les interrupteurs :
  // calculé à la lecture (withServices), rien n'est écrit au démarrage.
  services: {
    jira: { enabled: false, baseUrl: '' },        // ex. https://monentreprise.atlassian.net
    // Tempo (saisie de temps dans Jira) : session du navigateur en Data Center / Server, `token` en Cloud (lib/tempocloud.js).
    // enabled : active les outils ; hoursPerDay/defaultIssue/comment : gabarit de remplissage.
    tempo: { enabled: false, hoursPerDay: 7, defaultIssue: '', comment: '', token: '' },
    confluence: { enabled: false, baseUrl: '', meetings: '', meetingsLabel: '' },  // (ancien todoPage, miroir de la to-do retiré : ignoré) meetings : page parente ou espace des comptes rendus, meetingsLabel : leur étiquette (skill « Mes réunions »)
    // Export Firebase Analytics : Mia prépare la requête dans l'onglet de la console, l'utilisateur l'exécute.
    bigquery: { enabled: false, project: '', dataset: '', docs: '', console: 'https://console.cloud.google.com/bigquery' },
    gitlab: { enabled: false, baseUrl: '', projects: '', token: '' }, // session du navigateur ; jeton personnel (droit api) en repli
    datadog: { enabled: false, site: '', apiKey: '', appKey: '' }, // site : ex. app.datadoghq.eu ; clés facultatives (sinon lecture par l'onglet)
    // enabled : « j'utilise Outlook et Teams » (sans lui, rien de Microsoft nulle part) ; session : réutiliser la session d'un onglet pour Graph.
    m365: { enabled: false, session: true, clientId: '', tenant: 'organizations', scopes: 'User.Read Mail.Read Chat.Read Calendars.Read' },
  },
  // Dépôt GitHub privé (option) : jeton propre à cet appareil ; voices/private/full/secrets : ce qu'il reçoit en plus.
  sync: { github: { repo: '', branch: '', token: '', voices: false, agenda: false, private: false, full: false, secrets: false, transcripts: true, chatDays: 60 } },
  // Protection contre les consignes cachées (lib/guard.js) : active par défaut (absente des anciens réglages : active).
  // sites : hôtes où une requête peut partir sans validation ; senders : adresses ou domaines dont les mails sont de confiance.
  guard: { enabled: true, sites: [], senders: [] },
  userName: '',                      // nom de l'utilisateur tel qu'il apparaît dans les transcriptions
  meetingAsk: { mode: 'voice' }, // questions à Mia en réunion (activées pour chaque transcription, dans l'enregistreur) : réponse à voix haute ou dans le chat
  // Voix de Mia (lecture des réponses, réponses en réunion) : moteur system (Chrome) | piper | kokoro (lib/voice.js).
  speech: { engine: 'system', piperVoice: 'fr_FR-siwis-medium', kokoroVoice: 'ff_siwis', systemVoice: '', speed: 1 },
  todoTriggers: 'Mia',  // noms auxquels l'utilisateur s'adresse en réunion pour dicter une tâche
  topicsCadre: 'pro', // suivi de sujets : usage de ce profil Chrome, 'pro' | 'perso' (cadreOf de lib/topicsdata.js) ; jamais synchronisé
  // Fonctions activables une à une. Badge « Expérimental » : seulement celles que l'utilisateur n'a pas testées, ou qui marchent mal.
  // grammar : correcteur d'orthographe et de grammaire pendant la saisie dans les pages (content/grammar.js).
  // watch : surveiller des pages (lib/watch.js), notification et résumé à chaque changement.
  // routines : routines planifiées (lib/routines.js), dont le brief du jour façon Dia.
  // mcpSuggest : puce proposant le connecteur MCP du site visité (lib/mcpsuggest.js), mode CLI.
  // proposeAccess : Mia propose dans le chat un site ou un outil qui lui manque (lib/access.js).
  // apps : applications locales (lib/apps.js), sites avec serveur lancés par l'hôte natif depuis « Mes pages ».
  // focusTimer : minuteur de focus en haut du chat (lib/focus.js).
  // actionList, slots, ticketCard : liste d'actions, créneaux de réunion, carte de ticket dans les réponses (lib/widgets.js) ; triage : tri des messages reçus.
  // convFirst : tout en conversation (lib/convcontext.js), réglé par `convFirst` ci-dessous.
  // meetingKit : bouton « Animer » d'une réunion, l'appel et sa page (lib/meetingkit.js).
  // docs : une réponse devient un document écrit à deux (lib/doc.js). tabProgress : avancement d'une transcription sur
  // l'icône de l'onglet (lib/tabprogress.js). remoteAwake : Codespace gardé allumé pendant l'usage de Mia à distance (native/remote/awake.mjs).
  // terminal : commandes de terminal tapées dans le chat (lib/terminal.js) ; propre à chaque ordinateur, jamais synchronisé.
  // trial : « Fonctions à l'essai », un interrupteur pour toutes celles de TRIAL (pas encore testées).
  experimental: { trial: false, convFirst: false, dashboard: false, favorites: false, tabSwitcher: false, openUrl: false, pageActions: false, grammar: false, watch: false, routines: false, mcpSuggest: true, apps: false, selfImprove: false, topics: false, splitView: false, fullShot: true, pageTranslate: true, teamsSpeaker: false, teamsDiscuss: true, rooms: false, requestView: false, proposeAccess: false, actionList: true, slots: true, ticketCard: true, triage: true, focusTimer: true, signal: false, terminal: false, meetingKit: true, docs: false, tabProgress: false, remoteAwake: false, workSlots: false, code: false },
  // Développer avec Mia (experimental.code, lib/code.js) : dossier des projets, propre à cet ordinateur.
  // skills : où Mia en cherche pendant une session (lib/codeskills.js) ; skillSources : dépôts GitHub approuvés pour la communauté.
  code: { dir: '', skills: 'catalogs', skillSources: 'android/skills' },
  // Salles de réunion (lib/rooms.js) : salles habituelles, en toutes lettres (« Paris : PAR-Room-3. ; Lille : LIL-Room- »).
  rooms: { sites: '' },
  // Tout en conversation : ce qui ouvre une conversation. links = adresses saisies dans Mia et clic droit ;
  // todos = tâches ; meetings = réunions transcrites ; replies = liens des réponses de Mia (non : ils ouvrent la page).
  // on = mode affiché, choisi dans l'en-tête de Mia (Normal / Conversation) ; coupé, tout se comporte comme sans la fonction.
  convFirst: { on: true, links: true, todos: true, meetings: true, replies: false },
  // Traduction de la page (lib/pagetranslate.js) : langue cible, en toutes lettres.
  translate: { lang: 'français' },
  // Applications locales : dossier des apps (une par sous-dossier avec app.json) ; approved =
  // { id: empreinte SHA-256 de l'app.json autorisé } (vide = retirée). Les apps sont synchronisées avec le dépôt
  // GitHub de synchronisation (dossier apps/, lib/githubsync.js) : le dossier ne doit pas être une copie git de ce dépôt.
  // dir vide : automatique (~/.mia/applications/<propriétaire>-<dépôt>), propre au dépôt et donc au profil.
  apps: { dir: '', approved: {} },
  // Mode développement : Mia vérifie seule si son dépôt a du nouveau (lib/selfupdate.js) ; appliqué sur un clic.
  selfUpdate: { auto: true },
  // Connecteurs que l'utilisateur ne veut plus se voir proposer (« Ne plus proposer » de la puce), par identifiant.
  mcpSuggestHidden: [],
  // Correcteur : server = serveur LanguageTool (vide = service public), language = 'auto' ou code
  // LanguageTool, exclude = sites où il ne s'active pas, dictionary = mots jamais signalés.
  grammar: { server: '', language: 'auto', exclude: '', dictionary: [] },
  // Favoris rapides, sources des suggestions : mia = favoris de Mia (étoile ☆) ; chrome = favoris de Chrome
  // (autorisation « bookmarks » demandée à l'activation) ; history = historique de navigation ; google = ligne
  // « Rechercher sur Google » ; chats = anciennes conversations de Mia (titre et contenu des messages).
  // chromeFolders = dossiers de Chrome proposés (chemins, cf. lib/favorites.js) ; vide = tous.
  // google = ligne de recherche web (nom historique), moteur choisi dans engine (SEARCH_ENGINES de lib/favorites.js).
  // guess = deviner où l'on veut aller : décide de smartEnter et auto (withSimple).
  // smartEnter = Entrée ouvre le site ou le favori deviné (guessIntent), une question part au chat (absent = non).
  // auto = favoris automatiques : raccourcis appris (clé « shortcuts ») et sites tapés dans la barre d'adresse.
  // remove = croix pour supprimer une suggestion (favori de Mia ou de Chrome, page de l'historique de Chrome),
  // confirmRemove = avec confirmation (absent = oui).
  favorites: { mia: true, chrome: false, chromeFolders: [], history: false, auto: false, smartEnter: false, google: true, engine: 'chrome', chats: false, remove: true, confirmRemove: true, guess: false },
  // ⌘ / Ctrl + Entrée dans le chat : to = 'mia' (envoyer, comme Entrée), un moteur de SEARCH_ENGINES, ou 'custom' = url,
  // une adresse où %s est remplacé par le texte saisi (lib/favorites.js, ctrlEnterUrl).
  ctrlEnter: { to: 'mia', url: '' },
  // Tableau de bord : onglet ouvert « lead » minutes avant les réunions ayant au moins « minAttendees » autres
  // participants, sauf celles dont l'objet contient un des mots de « skip ».
  dashboard: { lead: 15, minAttendees: 1, skip: 'déjeuner, lunch, focus, perso, bloqué, ooo', source: 'auto', autoOpen: true, notify: true, week: true, openCalendar: false, openTeams: true, weekDays: 'full', view: '' },     // fiche préparée « lead » minutes avant chaque réunion de l'agenda Outlook
  transcription: {
    engine: 'local',                      // 'local' (hôte natif, Parakeet) | 'api' (serveur compatible OpenAI)
    model: 'nemo-parakeet-tdt-0.6b-v3',   // modèle du moteur local
    language: '',                         // vide = détection automatique
    // Combinaisons modèle + langue [{ id, name, model, language }] et celle par défaut (lib/asrcombos.js) ;
    // vide : créées au démarrage à partir de model / language. model et language recopient celle par défaut.
    combos: [],
    comboId: '',
    dictationComboId: '',                 // combinaison de la dictée du chat ; vide = celle par défaut
    phoneDictation: 'machine',            // dictée du téléphone (Mia à distance) : 'machine' (moteur de Mia, sinon le navigateur) | 'browser' (toujours le navigateur)
    // Lexique { enabled, entries: [{ term, variants }] } : vos termes et ce que le moteur écrit à la place (lib/lexicon.js).
    lexicon: { enabled: true, entries: [] },
    voices: true,                         // reconnaître qui parle d'après les voix apprises (moteur local uniquement)
    deferred: false,                      // vrai : transcrire à la fin de la réunion plutôt qu'en direct
    api: { baseUrl: '', apiKey: '', model: 'whisper-1' },
  },
};

function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && typeof base[k] === 'object'
      ? merge(base[k], v) : v;
  }
  return out;
}

/** Fonctions utiles à tous et sans conséquence : toujours actives, sans interrupteur. Un ancien refus enregistré est ignoré. */
export const ALWAYS = {
  visuals: true, liveTables: true, choices: true, drafts: true, quoteBar: true,
  favorites: { remove: true, confirmRemove: true },
  dashboard: { week: true },
  experimental: { meetingKit: true, actionList: true, slots: true, ticketCard: true, triage: true, pageTranslate: true, fullShot: true },
  transcription: { lexicon: { enabled: true } },
};
/** Fonctions à l'essai (experimental.trial) : une fois vérifiée en réel, une fonction quitte cette liste pour ALWAYS. */
export const TRIAL = ['docs', 'tabProgress', 'remoteAwake', 'workSlots'];
/**
 * Réglages allégés, calculés à la lecture : fonctions sans interrupteur, et réglages réunis en un seul. Un réglage réuni
 * absent de `stored` (réglages plus anciens) se déduit des anciens, qui en découlent ensuite : le code continue de les lire.
 */
export function withSimple(merged, stored) {
  const exp = merged.experimental || {};
  const fav = merged.favorites || {};
  const trial = stored?.experimental?.trial ?? TRIAL.some((k) => !!exp[k]);
  const usage = !!(merged.replyTime || merged.replyTokens || merged.usage?.meter);
  const details = stored?.details ?? (merged.showDetails || exp.requestView ? 'all' : usage ? 'usage' : 'none');
  const msBackground = stored?.msBackground ?? (merged.todoTabs !== false && merged.dashboard?.openTeams !== false);
  const guess = stored?.favorites?.guess ?? !!(fav.auto || fav.smartEnter);
  return merge(merged, merge(ALWAYS, {
    details, replyTime: details !== 'none', replyTokens: details !== 'none', usage: { meter: details !== 'none' }, showDetails: details === 'all',
    msBackground, todoTabs: msBackground, dashboard: { openCalendar: msBackground, openTeams: msBackground },
    favorites: { guess, auto: guess, smartEnter: guess },
    experimental: { trial, requestView: details === 'all', ...Object.fromEntries(TRIAL.map((k) => [k, trial])) },
  }));
}

export async function getSettings() {
  const { settings, cliMcp } = await chrome.storage.local.get(['settings', 'cliMcp']);
  const out = withSimple(withApps(withProvider(withMicrosoft(withServices(withFeatures(merge(DEFAULT_SETTINGS, settings), settings), settings), settings))), settings);
  // Connecteurs réellement présents dans la CLI de cet ordinateur (clé locale « cliMcp », jamais synchronisée) :
  // propriété non énumérable, donc jamais réenregistrée avec les réglages.
  const seen = cliMcp?.[out.copilotCli?.engine === 'claude' ? 'claude' : 'copilot']?.servers;
  if (Array.isArray(seen)) Object.defineProperty(out, 'mcpSeen', { value: seen, enumerable: false });
  return out;
}

const CONNECTOR_UP = new Set(['connected', 'pending']);
/**
 * Le connecteur MCP dont le nom contient `name` est-il utilisable par Mia en mode CLI ? Tous les connecteurs de
 * la CLI sont actifs : il suffit qu'il ne soit pas coupé pour Mia et — si la liste de la CLI de cet ordinateur est
 * connue — qu'il y soit présent et connecté. Liste inconnue (jamais lue, Claude Code) : supposé présent.
 * (L'ancien champ copilotCli.connectors, liste blanche, est simplement ignoré.)
 */
export function cliConnector(settings, name) {
  if (settings?.provider !== 'copilot-cli') return false;
  const cli = settings.copilotCli || {};
  // Comparaison sans casse, espaces ni tirets : « Work IQ » (connecteur GitHub), « workiq » (plugin), « work-iq ».
  const flat = (v) => String(v || '').toLowerCase().replace(/[\s_-]+/g, '');
  // Work IQ désactivé pour Mia (en attendant l'autorisation de l'IT) : jamais utilisable, même branché dans la CLI.
  if (flat(name) === 'workiq' && (cli.workiqOff || !microsoftOn(settings))) return false;
  const has = (v) => flat(v).includes(flat(name));
  const seen = settings.mcpSeen;
  if (!Array.isArray(seen)) return true;
  const off = (cli.mcpOff || []).map((o) => o.name.toLowerCase());
  return seen.some((s) => (has(s.name) || has(s.label)) && CONNECTOR_UP.has(s.status) && !off.includes(s.name.toLowerCase()));
}

export const MCP_TTL = 24 * 3600000;
/** Mémorise la liste des serveurs MCP lue dans la CLI (propre à cet ordinateur). */
export async function saveMcpSeen(engine, servers) {
  const { cliMcp = {} } = await chrome.storage.local.get('cliMcp');
  await chrome.storage.local.set({ cliMcp: { ...cliMcp, [engine]: { at: Date.now(), servers: servers.map(({ name, label, status }) => ({ name, label, status })) } } });
}
export const mcpSeenAt = async (engine) => (await chrome.storage.local.get('cliMcp')).cliMcp?.[engine]?.at || 0;

/**
 * Ancien fournisseur « GitHub Copilot » sans la CLI (retiré), migré à la lecture : un réglage enregistré
 * 'copilot' passe sur la CLI Copilot. Des réglages sans fournisseur (défaut 'copilot' jusqu'à la 1.65) prennent
 * déjà le défaut 'copilot-cli'. Les anciennes clés (settings.copilot, experimental.copilotApi, copilotAuth…)
 * restent stockées sans être lues.
 */
export function withProvider(merged) {
  return merged.provider === 'copilot' ? { ...merged, provider: 'copilot-cli' } : merged;
}

/** Services de travail activables un à un (Tempo dépend de Jira et garde sa propre case). */
export const SERVICES = ['jira', 'confluence', 'gitlab', 'bigquery', 'datadog', 'm365'];
const configured = {
  jira: (s) => !!s.services.jira.baseUrl?.trim(),
  confluence: (s) => !!s.services.confluence.baseUrl?.trim(),
  gitlab: (s) => !!s.services.gitlab.baseUrl?.trim(),
  bigquery: (s) => !!s.services.bigquery.project?.trim(),
  datadog: (s) => !!s.services.datadog.site?.trim(),
  m365: () => true, // la session d'un onglet Teams / Outlook suffit, sans rien configurer
};
/**
 * Migration des réglages d'avant les interrupteurs par service, calculée à la lecture : un service reste actif
 * s'il était configuré et que les services de travail étaient activés.
 */
export function withServices(merged, stored) {
  const services = { ...merged.services };
  for (const name of SERVICES) {
    if (typeof stored?.services?.[name]?.enabled === 'boolean') continue;
    const on = configured[name](merged) && !!merged.features?.services;
    services[name] = { ...services[name], enabled: on };
  }
  return { ...merged, services };
}
/** Le service est-il activé ? */
export const serviceOn = (settings, name) => !!settings?.services?.[name]?.enabled;

/**
 * Outlook et Teams, une seule fonction. Avant, `services.m365.enabled` voulait dire « passer par Microsoft Graph », et Teams
 * et Outlook se lisaient sans lui (Work IQ, onglets) dès que la to-do ou le tableau de bord étaient là. Il veut dire
 * maintenant « j'utilise Outlook et Teams » ; `session` reprend l'ancien sens. Calculé à la lecture pour des réglages
 * enregistrés sans `session` : la fonction reste active là où Mia lisait déjà Teams ou Outlook, sauf agenda Google choisi.
 */
export function withMicrosoft(merged, stored) {
  if (!stored || typeof stored.services?.m365?.session === 'boolean') return merged;
  const graph = !!merged.services.m365.enabled;
  const source = stored.dashboard?.source;
  const exp = merged.experimental || {};
  const read = feature(merged, 'todo') || exp.dashboard || stored.experimental?.teamsDiscuss || exp.rooms || exp.teamsSpeaker || ['m365', 'workiq', 'outlook'].includes(source);
  return { ...merged, services: { ...merged.services, m365: { ...merged.services.m365, enabled: graph || (source !== 'google' && !!read), session: graph } } };
}
/** L'utilisateur se sert-il d'Outlook et de Teams ? Sinon : ni outil, ni source, ni fenêtre, ni vérification Microsoft. */
export const microsoftOn = (settings) => serviceOn(settings, 'm365');

/**
 * Dossier des apps : un ancien défaut (apps/ d'une copie git du dépôt de sauvegarde avant la 1.132,
 * ~/.mia/applications en 1.132) devient l'automatique, calculé à la lecture ; l'hôte natif recopie les apps de
 * l'ancienne copie git à la première utilisation.
 */
export function withApps(merged) {
  if (!APPS_OLD_DIRS.includes(merged.apps?.dir)) return merged;
  return { ...merged, apps: { ...merged.apps, dir: '' } };
}

export const FEATURES = ['todo', 'services'];
/**
 * Migration des réglages d'avant les modules, calculée à la lecture (rien n'est écrit au démarrage) : l'ancien
 * « Mode Dia » donne tout désactivé, sinon tout reste activé comme avant. Le premier enregistrement de
 * réglages fixe ensuite le résultat.
 */
export function withFeatures(merged, stored) {
  if (!stored || stored.features) return merged;
  const on = !stored.diaMode;
  return { ...merged, features: Object.fromEntries(FEATURES.map((f) => [f, on])) };
}
/** Le module est-il activé ? */
// Réglages à l'ancien format (sans « features ») : même règle que la migration ci-dessus.
// « services » : au moins un service de travail activé (les interrupteurs remplacent l'ancienne case globale).
export const feature = (settings, name) => {
  if (name === 'services' && settings?.features) return SERVICES.some((s) => serviceOn(settings, s) && (s !== 'm365' || settings.services.m365.session !== false)); // Outlook et Teams par les seules pages : pas un service connecté
  return settings?.features ? !!settings.features[name] : !!settings && !settings.diaMode;
};
/** Aucun module : Mia se comporte comme Dia (prompt neutre, outils du navigateur seulement). */
export const diaBase = (settings) => !FEATURES.some((f) => feature(settings, f));

/** Réglages « Modèle par fonction » : default = chat et toutes les fonctions non listées, cr = comptes rendus, todo = mise à jour de la to-do. */
export const TASK_MODELS = ['default', 'cr', 'todo', 'live'];
/** Modèle choisi pour la fonction avec le fournisseur actif ; '' = celui du chat. */
export const taskModel = (settings, task) => settings?.taskModels?.[task]?.[settings?.provider] || '';
/** Modèle de tout ce qui n'a pas le sien : celui des réglages, sinon le dernier choisi dans le chat. */
export const defaultModel = (settings) => taskModel(settings, 'default') || settings?.model?.[settings?.provider] || '';

export const saveSettings = locked(async (patch) => {
  const merged = merge(await getSettings(), patch);
  const next = withSimple(merged, merged);
  await chrome.storage.local.set({ settings: next });
  return next;
});

/**
 * Renomme un skill perso (même place dans la liste) ; le skill de publication des comptes rendus suit. Rend false si
 * le nouvel identifiant est déjà pris.
 */
export async function renameCustomSkill(from, to) {
  const list = await getCustomSkills();
  if (from === to) return true;
  if (list.some((s) => s.id === to)) return false;
  await saveCustomSkills(list.map((s) => (s.id === from ? { ...s, id: to } : s)));
  const settings = await getSettings();
  const publish = Object.fromEntries(['confluence', 'notion'].filter((t) => settings.publish?.[t]?.skill === from).map((t) => [t, { skill: to }]));
  if (Object.keys(publish).length) await saveSettings({ publish });
  return true;
}

/** Variables d'environnement des skills, remplacées en entier (saveSettings fusionne et ne retirerait rien). */
export const saveSkillEnv = locked(async (skillEnv) => {
  const next = { ...(await getSettings()), skillEnv };
  await chrome.storage.local.set({ settings: next });
  return next;
});

async function getList(key) {
  return (await chrome.storage.local.get(key))[key] || [];
}

export const getMemories = () => getList('memories');
export const MEMORIES_MAX = 500;
/**
 * Ajoute des souvenirs (déjà connus : ignorés). Mémoire pleine : rien n'est oublié à la place, les nouveaux sont refusés.
 * @returns {Promise<{ added: string[], full: boolean }>}
 */
export const addMemories = locked(async (texts) => {
  const list = await getMemories();
  const known = new Set(list.map((m) => m.text.toLowerCase()));
  const added = []; let full = false;
  for (const text of texts) {
    const t = text.trim();
    if (!t || known.has(t.toLowerCase())) continue;
    if (list.length >= MEMORIES_MAX) { full = true; continue; }
    list.push({ id: crypto.randomUUID(), text: t, ts: Date.now() });
    known.add(t.toLowerCase());
    added.push(t);
  }
  if (added.length) await chrome.storage.local.set({ memories: list });
  return { added, full };
});
/** Retire des souvenirs, avec leur trace : la synchronisation ne les ramène pas d'un autre ordinateur. */
async function dropMemories(list, gone) {
  await chrome.storage.local.set({ memories: list.filter((m) => !gone.includes(m)), tombstones: await withTombstones(gone.filter((m) => m.id).map((m) => ({ id: m.id, stamp: stampOf(m) }))) });
}
/** Remplace le texte d'un souvenir (modifié à la main dans les réglages) ; vide, il est oublié. */
export const updateMemory = locked(async (id, text) => {
  const t = String(text || '').trim();
  const list = await getMemories();
  if (!t) return dropMemories(list, list.filter((m) => m.id === id));
  await chrome.storage.local.set({ memories: list.map((m) => (m.id === id ? { ...m, text: t, updatedAt: Date.now() } : m)) });
});
export const deleteMemory = locked(async (id) => { const list = await getMemories(); await dropMemories(list, list.filter((m) => m.id === id)); });
export const clearMemories = locked(async () => { const list = await getMemories(); await dropMemories(list, list); });

// Skills lus en dernier par cette page : ce qui manque ensuite à la liste enregistrée a été retiré ici, ce qui n'y était pas
// a été ajouté ailleurs entre-temps (synchronisation, autre page) et reste.
let skillsRead = null;
export const getCustomSkills = async () => { const list = await getList('customSkills'); skillsRead = new Set(list.map((s) => s.id)); return list; };
/** Enregistre la liste des skills perso ; un skill modifié est daté (`updatedAt`, facultatif), un skill retiré laisse sa trace. */
export const saveCustomSkills = locked(async (list) => {
  const now = Date.now();
  const stored = await getList('customSkills');
  const before = new Map(stored.map((s) => [s.id, s]));
  const same = (a, b) => JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 });
  const next = list.map((s) => { const old = before.get(s.id); return old && same(old, s) ? old : { ...s, updatedAt: now }; });
  const kept = new Set(next.map((s) => s.id));
  const missing = stored.filter((s) => !kept.has(s.id));
  const removed = missing.filter((s) => !skillsRead || skillsRead.has(s.id));
  await chrome.storage.local.set({
    customSkills: [...next, ...missing.filter((s) => !removed.includes(s))],
    ...(removed.length ? { tombstones: await withTombstones(removed.map((s) => ({ id: `skill:${s.id}`, stamp: stampOf(s) }))) } : {}),
  });
  skillsRead = kept;
});

/** Conversations de cet ordinateur (une clé chacune : lib/convstore.js) ; les plus anciennes, gardées dans le dépôt : lib/oldchats.js. */
export const getConversations = () => readConversations();
/** Une seule conversation, sans lire les autres ; null si elle n'est pas sur cet ordinateur. */
export const getConversation = (id) => readConversation(id);
// Nombre de messages que chaque conversation ouverte ici connaissait à sa dernière lecture ou écriture : au-delà, ce sont
// des échanges ajoutés ailleurs (autre panneau, autre ordinateur), à garder.
const seen = new WeakMap();
/** À appeler quand une conversation enregistrée est ouverte dans cette page. */
export const seenConversation = (conv) => { if (conv) seen.set(conv, conv.messages?.length || 0); return conv; };
/** `replace` : les échanges d'ici remplacent ceux enregistrés, sans reprendre ce qui aurait été ajouté ailleurs (« /clear »). */
export const saveConversation = locked(async (conv, { replace } = {}) => {
  if (conv.temp) return; // conversation temporaire (lib/tempchat.js) : aucune trace
  // abort/live/lastError sont l'état d'une réponse, sent dépend des onglets ouverts : non persistés.
  const { abort, live, sent, queued, lastError, ...rest } = conv;
  const prev = await readConversation(conv.id);
  // Continuée ailleurs depuis que cette page l'a lue : les échanges ajoutés là-bas sont repris avant les nôtres.
  const base = seen.get(conv);
  const foreign = !replace && prev && base !== undefined ? prev.messages.slice(base) : [];
  if (foreign.length) {
    // Réponse arrivée ici entre-temps : elle reste avec sa question, les échanges venus d'ailleurs passent avant les deux.
    let at = Math.min(base, conv.messages.length);
    if (conv.messages[at]?.role === 'assistant' && conv.messages[at - 1]?.role === 'user') { at--; while (at > 0 && conv.messages[at].precision) at--; }
    conv.messages.splice(at, 0, ...foreign);
    rest.messages = conv.messages;
  }
  // Archivée depuis un autre panneau pendant qu'elle restait ouverte ici : l'archivage est conservé.
  if (!('archived' in rest) && prev?.archived) rest.archived = prev.archived;
  seenConversation(conv);
  await writeConversation(conv.id, { ...rest, updatedAt: Math.max(Date.now(), stampOf(prev) + 1) }, { front: true });
});
// Une ancienne conversation peut n'être plus que dans le dépôt (lib/oldchats.js) : la retoucher la ramène d'abord ici, hors du verrou.
let recall = null;
export const setRecall = (fn) => { recall = fn; };
const onConversation = (fn) => { const run = locked(fn); return async (id, ...args) => { if (recall && !(await readConversation(id))) await recall(id); return run(id, ...args); }; };
/** Archive (date d'archivage) ou désarchive (false) une conversation : masquée de l'historique, rien n'est supprimé. */
export const archiveConversation = onConversation(async (id, archived) => {
  const conv = await readConversation(id);
  if (!conv) return;
  // Nouvelle date : l'archivage se synchronise comme une modification.
  await writeConversation(id, { ...conv, archived: archived ? Date.now() : false, updatedAt: Date.now() }, { front: true });
});
/** Renomme une conversation sans changer sa place dans l'historique (nouvelle date pour la synchronisation). */
export const renameConversation = onConversation(async (id, title) => {
  const conv = await readConversation(id);
  if (conv) await writeConversation(id, { ...conv, title, updatedAt: Date.now() });
});
/** Repères d'une conversation : `color` (de l'icône ; null : violet de Mia) et/ou `glyph` (null : étoile ; 'perso' : tracé `glyphSvg` et description `glyphText`, lib/convicon.js) ; nouvelle date pour la synchronisation. */
export const markConversation = onConversation(async (id, marks) => {
  const conv = await readConversation(id);
  if (conv) await writeConversation(id, { ...conv, ...marks, updatedAt: Date.now() });
});
/**
 * Case cochée, ou cellule de tableau remplie (`filled` : tableaux touchés, par leur ligne d'en-tête), dans une réponse : seul le texte de ce message change (`before` → `after`), sans toucher au
 * reste ni à la place dans l'historique. `ticks` (facultatif) : cases changées dont Mia n'est pas encore informée.
 */
// La réponse retouchée est datée (`editedAt`) et garde l'empreinte de son texte d'origine (`origin`) : la synchronisation
// fusionne alors réponse par réponse (mergeEdits, lib/sync.js). Champs facultatifs : absents = jamais retouchée.
// `doc` (facultatif) : la réponse est un document (lib/doc.js) récrit par passages entiers, null : elle redevient une simple réponse.
// Ce qui visait l'ancien texte (`filled`, `api`) est alors oublié.
export const tickConversation = onConversation(async (id, { index, before, after, ticks, filled, editedAt, doc }) => {
  const conv = await readConversation(id);
  if (!conv) return;
  const at = conv.messages[index]?.text === before ? index : conv.messages.findIndex((m) => m.role === 'assistant' && m.text === before);
  if (at < 0) return;
  const own = (m) => { if (doc === undefined) return m; const { doc: _doc, filled: _filled, api: _api, ...rest } = m; return doc ? { ...rest, doc } : rest; };
  const messages = conv.messages.map((m, i) => (i === at ? { ...own(m), text: after, editedAt: editedAt || Date.now(), origin: m.origin || textKey(before), ...(filled ? { filled } : {}) } : m));
  await writeConversation(id, { ...conv, messages, ticks, updatedAt: Date.now() });
});
/**
 * Épingle (date) ou désépingle une réponse, retrouvée par sa place et son texte ; sans changer la place de la conversation
 * dans l'historique. Renvoie false si la réponse n'est plus là.
 */
export const pinReply = onConversation(async (id, { index, text, pinned }) => {
  const conv = await readConversation(id);
  if (!conv) return false;
  const at = conv.messages[index]?.text === text ? index : conv.messages.findIndex((m) => m.role === 'assistant' && m.text === text);
  if (at < 0) return false;
  const messages = conv.messages.map((m, i) => {
    if (i !== at) return m;
    const { pinned: _old, ...rest } = m;
    return pinned ? { ...rest, pinned } : rest;
  });
  await writeConversation(id, { ...conv, messages, updatedAt: Date.now() });
  return true;
});
/** Suite donnée à une demande d'outil de Mia (lib/codeask.js), dans la réponse qui la porte. Renvoie false si elle n'est plus là. */
export const settleAsk = onConversation(async (id, { ask, status }) => {
  const conv = await readConversation(id);
  if (!conv?.messages?.some((m) => m.code?.some((p) => p.id === ask))) return false;
  const messages = conv.messages.map((m) => (m.code?.some((p) => p.id === ask) ? { ...m, code: m.code.map((p) => (p.id === ask ? { ...p, status } : p)) } : m));
  await writeConversation(id, { ...conv, messages, updatedAt: Date.now() });
  return true;
});
/**
 * Échange (une question et sa réponse) retiré d'une conversation, ou remis à sa place (annulation), sans changer la place de la
 * conversation dans l'historique : `remove` / `insert` sont ses messages, retrouvés à `index` ou par leur texte
 * (lib/exchange.js) ; `ticks` : cases changées restant à signaler, recalées. Une conversation vidée n'est plus gardée
 * (trace de suppression, comme deleteConversation). Renvoie false si la conversation enregistrée ne s'y prête pas
 * (absente, échange introuvable) : rien n'est écrit.
 */
export const spliceConversation = onConversation(async (id, { index, remove = [], insert = [], ticks } = {}) => {
  const conv = await readConversation(id);
  const messages = conv && spliceMessages(conv.messages, { index, remove, insert });
  if (!messages) return false;
  if (!messages.length) {
    await writeConversation(id, null, { extra: { tombstones: await withTombstones([{ id, stamp: stampOf(conv) }]) } });
    return true;
  }
  // Session de la CLI reprise par cette conversation : elle garde l'ancien historique, on n'y revient pas.
  const { ticks: _ticks, acpSessionId: _session, ...rest } = conv;
  const next = { ...rest, messages, ...(ticks?.length ? { ticks } : {}), updatedAt: Math.max(Date.now(), stampOf(conv) + 1) };
  await writeConversation(id, next);
  return true;
});
/** Supprime une conversation, d'ici et du dépôt (trace de suppression), y compris une ancienne que cet ordinateur n'a plus. */
export const deleteConversation = locked(async (id) => {
  const { oldConvs } = await chrome.storage.local.get('oldConvs');
  const old = oldConvs?.items?.find((x) => x.id === id);
  // Sa fiche reste jusqu'à la synchronisation, qui retire son fichier du dépôt ; la trace suffit à la masquer (getOldConversations).
  await writeConversation(id, null, { extra: { tombstones: await withTombstones([{ id, stamp: Math.max(stampOf(await readConversation(id)), stampOf(old)) }]) } });
});

// Pages web générées par le chat (tableaux de bord, comparatifs…), regroupées dans « Mes pages » (viewer/pages.html).
// Champs facultatifs : summary (une ligne pour la galerie ; absent des pages d'avant la 1.61, vide par défaut) ;
// source et recipe (page installée depuis un catalogue partagé, lib/catalog.js ; absents = page locale).
export const PAGES_MAX = 100;
export const getPages = () => getList('pages');
export const savePage = locked(async (page) => {
  const list = (await getPages()).filter((x) => x.id !== page.id);
  list.unshift({ ...page, updatedAt: Date.now() });
  await chrome.storage.local.set({ pages: list.slice(0, PAGES_MAX) });
});
export const updatePageState = locked(async (id, state) => {
  const list = await getPages();
  const page = list.find((x) => x.id === id);
  if (!page) return;
  page.state = state;
  page.updatedAt = Date.now();
  await chrome.storage.local.set({ pages: list });
});
export const deletePage = locked(async (id) => {
  const list = await getPages();
  await chrome.storage.local.set({ pages: list.filter((x) => x.id !== id), tombstones: await withTombstones([{ id, stamp: stampOf(list.find((x) => x.id === id)) }]) });
});
