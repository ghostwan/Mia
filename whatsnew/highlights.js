// Points forts de chaque version, présentés par la page « Quoi de neuf » (whatsnew.html) qui s'ouvre une fois
// après le passage à une nouvelle version (pas à un simple build) : tout ce qui est arrivé depuis la version
// précédente, une section par version. Tout ce qui compte pour l'utilisateur y est, sans
// nombre maximal ; les retouches et corrections restent dans CHANGELOG.md.
//
// version : 'next' tant que la version n'est pas publiée. La release officielle revoit ce groupe (choix des points
// forts, textes, vignettes : voir CLAUDE.md, « Release officielle ») et lui donne son numéro (x.y.z).
// tagline : la phrase qui résume la version.
// Élément :
//   icon     : nom d'icône de sidepanel/icons.js
//   art      : vignette dessinée par whatsnew.js (ART), sinon grande icône
//   tint     : couleur d'accent de la carte
//   size     : 'hero' (toute la largeur, en tête), 'half' (moitié) ; sinon un tiers
//   setting  : { path: 'experimental.requestView', experimental?: true } → interrupteur « Activer » sur la carte
//   settings : 'onglet' ou 'onglet/id' des réglages → bouton « Voir dans les réglages »
// Pas de DOM ici : le service worker importe ce fichier.
export const HIGHLIGHTS = [
  {
    version: 'next',
    tagline: 'Les réponses de Mia deviennent des blocs sur lesquels on agit, et vos rappels arrivent dans votre agenda.',
    items: [
      {
        icon: 'checklist', art: 'widgets', tint: '#6d3df5', size: 'hero',
        title: 'Répondre d’un clic, corriger sur place',
        text: 'Quand il lui manque une précision, Mia propose deux à cinq réponses : un clic envoie la vôtre. Un mail ou un message à envoyer arrive en brouillon, que vous corrigez directement dans la réponse avant de le copier, de l’ouvrir dans votre messagerie ou de le faire envoyer tel quel.',
        settings: 'perso/choices',
      },
      {
        icon: 'todo', tint: '#0f9d76',
        title: 'Les actions d’une réunion, prêtes à suivre',
        text: 'Les actions à mener deviennent une liste : cochez, corrigez le porteur et l’échéance, ajoutez à votre to-do en un clic, ou préparez le ticket Jira.',
        setting: { path: 'experimental.actionList', experimental: true },
        settings: 'perso/exp-action-list',
      },
      {
        icon: 'timeline', tint: '#6d3df5',
        title: 'Mes réunions, en fil ou jour par jour',
        text: 'Une seule page pour votre agenda : toutes vos réunions à la suite, ou la journée avec sa semaine. Remontez aux semaines passées, avancez vers les suivantes ; un clic ouvre la fiche de la réunion, ou sa conversation.',
        setting: { path: 'experimental.dashboard' },
        settings: 'services/exp-dashboard',
      },
      {
        icon: 'chat', tint: '#3a76f0',
        title: 'Signal dans Mia',
        text: 'Demandez ce que vous avez reçu sur Signal, ou faites préparer une réponse : rien ne part sans votre validation. Mia s’associe à votre compte par un QR code, comme Signal Desktop, avec signal-cli ; votre téléphone reste l’appareil principal.',
        setting: { path: 'experimental.signal', experimental: true },
        settings: 'services/exp-signal',
      },
      {
        icon: 'calendar', tint: '#257de0',
        title: 'Des créneaux de réunion à cliquer',
        text: '« Trouve-moi 30 minutes avec Paul » : Mia affiche les créneaux. Choisissez-en un, puis faites créer la réunion ou ouvrez-la déjà remplie dans Outlook ou Google Agenda.',
        setting: { path: 'experimental.slots', experimental: true },
        settings: 'perso/exp-slots',
      },
      {
        icon: 'terminal', tint: '#3d4756',
        title: 'Une commande de terminal, sans quitter Mia',
        text: 'Tapez « !git status » dans la saisie : la commande s’exécute sur votre ordinateur sans passer par le modèle, et sa sortie s’affiche dans la conversation. Mia vous propose une commande ? Un clic sur « Lancer » l’exécute. Elle relit la sortie à votre message suivant.',
        setting: { path: 'experimental.terminal', experimental: true },
        settings: 'perso/exp-terminal',
      },
      {
        icon: 'calendar', tint: '#0f9d76',
        title: 'Rappels à heure dite, dans votre agenda',
        text: '« Rappelle-moi demain à 14 h d’appeler le dentiste » : Mia crée un court événement dans Google Agenda ou Outlook, qui vous prévient à l’heure, sur le téléphone aussi. Avec le module Liste de tâches ; sans heure, le rappel reste une tâche.',
        settings: 'services',
      },
      {
        icon: 'settings', tint: '#6d3df5',
        title: 'Vos réglages, depuis le chat',
        text: '« Active le suivi de sujets », « mets le chat en large », « utilise le français pour la dictée » : Mia trouve le réglage et vous montre le changement, avant et après. Rien ne bouge avant votre clic. Synchronisation, jetons et autorisations de l’agent restent dans les réglages.',
      },
      {
        icon: 'todo', tint: '#c2571a',
        title: 'Une to-do qui connaît vos outils',
        text: 'Mia vous demande où chercher vos tâches : Outlook, Teams et Jira au travail ; Gmail, Google Tasks, WhatsApp ou vos conversations avec Claude à la maison. Chaque profil Chrome garde ses sources, et Mia ne cherche que là.',
        settings: 'services/todo-sources-row',
      },
      {
        icon: 'plug', tint: '#2f6fe4',
        title: 'Outlook et Teams : une seule fonction',
        text: 'Activez-la si vous les utilisez : la carte liste les accès dans l’ordre où Mia les essaie (application Entra, Work IQ, session d’un onglet, lecture des pages en dernier recours), dit lequel sert et regroupe toutes les cases. Désactivée, Mia ne touche plus à rien de Microsoft.',
        settings: 'services/svc-m365',
      },
      {
        icon: 'pulse', tint: '#0f9d76',
        title: 'État de Mia : ce qui marche sur cet ordinateur',
        text: 'Une page vérifie en quelques secondes les outils de Mia, Copilot CLI ou Claude Code et leurs connecteurs, le modèle, la transcription, le micro, la synchronisation et, si vous utilisez Outlook et Teams, l’accès qui sert et une vraie lecture en arrière-plan. Chaque ligne dit si tout est en ordre, et quoi faire sinon. Rien n’est modifié ; le rapport à copier ne contient ni nom ni texte de vos pages. Bouton « État de Mia », en tête des réglages.',
      },
    ],
  },
  {
    version: '2.3.0',
    tagline: 'Tout peut devenir une conversation, la réponse devient votre espace de travail, et Mia vous suit sur le téléphone.',
    items: [
      {
        icon: 'chat', art: 'talk', tint: '#6d3df5', size: 'hero',
        title: 'Tout en conversation : Mia change de fonctionnement',
        text: 'Un clic n’ouvre plus le lien, la tâche ou la réunion : il ouvre une conversation à son sujet. Mia lit le contenu, vous dit ce qu’elle en a compris, et vous avancez ensemble. Chaque élément garde sa conversation ; pour une réunion, c’est la même avant, pendant et après. L’en-tête de Mia ramène au mode normal, et inversement, d’un clic.',
        setting: { path: 'experimental.convFirst', experimental: true },
        settings: 'services/exp-conv-first',
      },
      {
        icon: 'table', art: 'draft', tint: '#0f9d76', size: 'half',
        title: 'Remplissez le tableau, Mia le met au propre',
        text: 'Un clic passe un statut à OK ou KO, un autre ouvre une cellule pour y noter ce que vous voulez, comme ça vient. C’est votre brouillon, dans la conversation. Puis « Reporter… » : Mia reformule, traduit et complète la page Confluence ou le ticket, après votre accord. Un nom mal écrit dans une réponse ? Corrigez-le dans le texte : Mia le retient pour vos transcriptions.',
      },
      {
        icon: 'server', art: 'phone', tint: '#12b886', size: 'half',
        title: 'Mia sur le téléphone',
        text: 'Mia tourne sur une machine Linux (un Codespace, par exemple) et son chat s’ouvre dans le navigateur du téléphone, avec vos connecteurs et vos skills. La réponse continue téléphone verrouillé, une notification prévient quand elle est prête, le micro dicte. Avec l’agenda de la semaine synchronisé, vous y préparez vos réunions. Expérimental : voir le guide.',
        settings: 'sync/gh-agenda',
      },
      {
        icon: 'chart', art: 'visuals', tint: '#257de0', size: 'half',
        title: 'Des réponses qui montrent',
        text: 'Un graphique à partir de vos chiffres, un schéma, l’extrait exact d’une page ou d’un document avec le lien qui y mène, la capture d’un tableau. Et, avec une clé Gemini ou OpenAI, des images sur demande.',
        settings: 'model/images-sec',
      },
      {
        icon: 'mic', art: 'meeting', tint: '#e8710a', size: 'half',
        title: 'Mia participe à la réunion',
        text: 'Dites « Mia, cherche… », même au milieu d’une phrase : elle cherche pendant que la discussion continue. Elle peut aussi suggérer un ou deux sujets à creuser ; un clic lance la recherche. Deux options à cocher pour chaque transcription, avant ou pendant.',
      },
      {
        icon: 'reply', art: 'discuss', tint: '#6d3df5', size: 'half',
        title: 'Suivre une discussion Teams',
        text: 'Des points à éclaircir avec quelqu’un ? Suivez votre discussion en haut du chat : dès que la personne a répondu, Mia dit ce qui est tranché et ce qu’il vous reste à demander. Elle lit seulement, c’est vous qui écrivez dans Teams.',
        setting: { path: 'experimental.teamsDiscuss', experimental: true },
        settings: 'services/exp-teams-discuss',
      },
      {
        icon: 'pin', art: 'rooms', tint: '#d6336c', size: 'half',
        title: 'Une salle pour chaque réunion',
        text: 'Mia repère dans Outlook vos réunions récurrentes sans salle et trouve celles qui sont libres, sur un ou plusieurs sites, la même chaque semaine si possible. Elle prépare ensuite chaque réservation ; c’est vous qui envoyez.',
        setting: { path: 'experimental.rooms', experimental: true },
        settings: 'services/exp-rooms',
      },
      {
        icon: 'pushpin', art: 'pins', tint: '#0b8a9e', size: 'half',
        title: 'Une réponse à garder ? Épinglez-la',
        text: 'Elle reste en haut du fil pendant que la conversation continue, avec l’avancement de ses cases à cocher. Un clic y mène, un autre vous ramène où vous en étiez.',
      },
      {
        icon: 'chart', art: 'tokens', tint: '#257de0', size: 'half',
        title: 'Où partent vos tokens',
        text: 'Par jour, mois ou trimestre : quelle fonction, quel modèle et quelle conversation consomment, avec des pistes concrètes pour réduire. Des nombres seulement, jamais le contenu de vos échanges.',
        settings: 'perso/usage-history',
      },
      {
        icon: 'plug', art: 'access', tint: '#d6336c',
        title: 'L’accès qui manque, proposé',
        text: 'Un site à consulter avec votre session, un outil à activer : elle vous le propose dans le chat, avec la raison. Vous autorisez ou refusez, et chaque clic reste à valider.',
        setting: { path: 'experimental.proposeAccess', experimental: true },
        settings: 'perso/exp-propose-access',
      },
      {
        icon: 'rocket', art: 'tabicons', tint: '#e8710a',
        title: 'L’icône que vous décrivez',
        text: '« Une fusée qui décolle » : Mia la dessine, la relit et la corrige au besoin. Pour une conversation (menu ⋯), ou pour n’importe quel onglet (clic droit), sur tous vos ordinateurs.',
      },
      {
        icon: 'scale', art: 'defmodel', tint: '#6d3df5',
        title: 'Un modèle par défaut',
        text: 'Celui des nouvelles conversations et des tâches de fond. Un gros modèle choisi pour une question difficile ne s’impose plus aux routines ni aux comptes rendus.',
        settings: 'model/task-model-default',
      },
      {
        icon: 'refresh', art: 'reload', tint: '#0f9d76',
        title: 'Recharger sans rien perdre',
        text: 'Conversations, to-do, tableau de bord se rouvrent au même endroit, et une réponse en cours est gardée.',
      },
      {
        icon: 'pages', art: 'launch', tint: '#d6336c',
        title: 'Vos apps sur l’accueil',
        text: 'Une application locale gagne son raccourci à côté de la to-do et du tableau de bord.',
        setting: { path: 'experimental.apps', experimental: true },
        settings: 'services/exp-apps',
      },
      {
        icon: 'pen', art: 'rename', tint: '#0b8a9e',
        title: 'Renommer depuis le chat',
        text: '« Appelle cette conversation Projet Lune », « renomme cet onglet Budget » : c’est fait, sur tous vos ordinateurs.',
      },
    ],
  },
  {
    version: '2.2.0',
    tagline: 'Des skills qu’on lit et qu’on écrit d’un coup d’œil, une couleur par conversation, la transparence sur ce que Mia envoie au modèle, et Mia dans Firefox.',
    items: [
      {
        icon: 'eye', art: 'request', tint: '#6d3df5', size: 'hero',
        title: 'Voir ce que Mia a envoyé au modèle',
        text: 'Un clic sur les tokens d’une réponse montre tout ce qui est parti : consignes, page jointe, historique, outils et leurs résultats, catégorie par catégorie, avec ce que le modèle a lu en cache. Gardé sur cet ordinateur, pour les 30 dernières réponses.',
        setting: { path: 'experimental.requestView', experimental: true },
        settings: 'perso/exp-request-view',
      },
      {
        icon: 'book', art: 'skill', tint: '#0f9d76', size: 'half',
        title: 'Fiche et éditeur de skill',
        text: 'Les consignes mises en forme, ou le SKILL.md numéroté et coloré. Modifier ouvre un éditeur en fenêtre, coloré pendant la saisie, avec aperçu. La commande /nom se renomme, jusque dans son catalogue.',
        settings: 'memory',
      },
      {
        icon: 'palette', art: 'colors', tint: '#e8710a', size: 'half',
        title: 'Une couleur par conversation',
        text: 'Menu ⋯ → pastilles : l’icône de la conversation prend la couleur choisie, sur tous vos ordinateurs. Plusieurs onglets Mia se distinguent enfin d’un coup d’œil.',
      },
      {
        icon: 'plug', art: 'env', tint: '#1a73e8', size: 'half',
        title: 'Jetons des skills sans terminal',
        text: 'Un skill déclare ses variables d’environnement ; au lancement, Mia demande seulement celles qui manquent, les garde comme un jeton et les passe à l’agent.',
        settings: 'memory',
      },
      {
        icon: 'globe', art: 'sidebar', tint: '#d6336c', size: 'half',
        title: 'Mia dans Firefox (bêta)',
        text: 'Un fichier .xpi signé par Mozilla accompagne chaque version et se met à jour tout seul. Mia s’ouvre dans la barre latérale (⌥M sur Mac, Alt+M ailleurs).',
      },
    ],
  },
  {
    version: '2.1.0',
    tagline: 'Partager ses skills, ses pages et ses apps, des modèles gratuits, et des réunions où Mia sait qui parle.',
    items: [
      {
        icon: 'catalog', art: 'catalog', tint: '#0f9d76', size: 'hero',
        title: 'Catalogues partagés',
        text: 'Un bouton « Partager » publie un skill, une page ou une app dans un dépôt GitHub ou GitLab d’équipe, de métier ou entre amis, après un aperçu. Le catalogue s’installe en un clic, signale les nouvelles versions avec leurs nouveautés, et fusionne avec Mia quand chacun a modifié de son côté.',
        settings: 'memory/share-enabled',
      },
      {
        icon: 'server', art: 'models', tint: '#1a73e8', size: 'half',
        title: 'Des modèles gratuits',
        text: 'Gemini, OpenRouter, Groq, Mistral ou Ollama en local : l’adresse se remplit seule, un lien mène à la clé gratuite, et les modèles gratuits passent en premier.',
        settings: 'model',
      },
      {
        icon: 'pages', art: 'app', tint: '#6d3df5', size: 'half',
        title: 'Applications locales',
        text: 'Retouchées bien plus vite (seuls les passages concernés changent, montrés avant validation), avec leurs données synchronisées sur tous vos ordinateurs.',
        setting: { path: 'experimental.apps', experimental: true },
        settings: 'services/exp-apps',
      },
      {
        icon: 'mic', art: 'speakers', tint: '#e8710a',
        title: 'Qui parle, dans Teams',
        text: 'En réunion Teams web, Mia lit qui a la parole et apprend sa voix au passage.',
        setting: { path: 'experimental.teamsSpeaker', experimental: true },
        settings: 'services/exp-teams-speaker',
      },
      {
        icon: 'translate', art: 'translate', tint: '#d6336c',
        title: 'Traduire la page',
        text: 'En place, selon le sens et le vocabulaire du domaine plutôt que mot à mot. Un clic revient à l’original.',
        setting: { path: 'experimental.pageTranslate', experimental: true },
        settings: 'perso/exp-page-translate',
      },
      {
        icon: 'download', art: 'fullshot', tint: '#0b8a9e',
        title: 'Capture de la page entière',
        text: 'Le bouton Capture fait défiler la page, ou la zone principale de Jira et Confluence, et joint tout au message.',
        setting: { path: 'experimental.fullShot', experimental: true },
        settings: 'perso/exp-full-shot',
      },
    ],
  },
];

const num = (v) => String(v).split('.').slice(0, 3).map(Number);
/** Compare deux versions sur leurs trois premiers nombres (le build est ignoré). */
export function cmpVersion(a, b) {
  const [x, y] = [num(a), num(b)];
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
/** Version publiée (trois nombres) d'une version de manifeste. */
export const baseVersion = (v) => String(v).split('.').slice(0, 3).join('.');

/**
 * Groupes de points forts à présenter quand on passe de `from` à `current` (versions du manifeste), du plus
 * récent au plus ancien. 'next' vaut pour la version installée : un build (ce qui n'est pas encore publié,
 * `upcoming`), ou une release dont le numéro n'a pas encore été reporté ici. Sans `from` : toutes les versions
 * (page ouverte à la main : la vitrine complète).
 */
export function highlightsFor(current, from = '', list = HIGHLIGHTS) {
  const base = baseVersion(current);
  const build = String(current).split('.').length > 3;
  const known = list.filter((g) => g.version !== 'next' && cmpVersion(g.version, base) <= 0)
    .sort((a, b) => cmpVersion(b.version, a.version));
  const next = list.find((g) => g.version === 'next');
  const groups = next && (build || !known.some((g) => cmpVersion(g.version, base) === 0))
    ? [{ ...next, version: base, upcoming: build }, ...known] : known;
  if (!from) return groups;
  return groups.filter((g) => cmpVersion(g.version, from) > 0);
}
