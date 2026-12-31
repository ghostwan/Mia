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
    tagline: 'Mia vous aide à vous replonger dans le code.',
    items: [
      {
        icon: 'code', art: 'pair', tint: '#6d3df5', size: 'hero',
        title: 'Développer avec Mia',
        text: 'Ouvrez un dépôt dans une conversation : Mia dit où il en est, vérifie votre poste, cherche le problème, puis propose un changement à la fois, en couleurs. Appliquez, discutez ou refusez ; elle compile, teste, lit les journaux, filme l’écran de l’appareil pour montrer que ça marche, puis prépare commit et merge request.',
        setting: { path: 'experimental.code', experimental: true },
        settings: 'functions/exp-code',
      },
    ],
  },
  {
    version: '2.5.0',
    tagline: 'Mia se méfie des textes piégés, vous mène du ticket à la feuille de temps, et se réveille toute seule sur le téléphone.',
    items: [
      {
        icon: 'shield', art: 'access', tint: '#0f9d76', size: 'hero',
        title: 'Protégée contre les consignes cachées',
        text: 'Une page web ou un mail d’inconnu peut cacher un texte écrit pour détourner Mia. Après une telle lecture, elle vous montre l’adresse qu’elle veut ouvrir, la routine qu’elle veut créer ou ce qu’elle veut écrire dans une page. Vos services, Teams, WhatsApp et vos expéditeurs de confiance ne déclenchent rien.',
        setting: { path: 'guard.enabled' },
        settings: 'functions/guard-sec',
      },
      {
        icon: 'topics', art: 'topics', tint: '#6d3df5', size: 'half',
        title: 'Vos sujets en une ligne chacun',
        text: 'Une barre d’étapes propre à chaque sujet, du développement au voyage, et une seule alerte : on vous attend, ou c’est bloqué. Un clic ouvre la conversation du sujet.',
        setting: { path: 'experimental.topics', experimental: true },
        settings: 'functions/exp-topics',
      },
      {
        icon: 'settings', art: 'chatset', tint: '#6d3df5', size: 'half',
        title: 'Des réglages allégés',
        text: 'L’essentiel seulement, rangé entre Fonctions, Services et Personnalisation. Le reste se demande à Mia ou se cherche, et « Modifiés par moi » liste ce que vous avez changé, avec « Rétablir ».',
        settings: 'functions',
      },
      {
        icon: 'temp', art: 'temp', tint: '#495057', size: 'half',
        title: 'Une question, sans laisser de trace',
        text: 'Le fantôme en haut du chat ouvre une conversation temporaire : ni historique, ni synchronisation, ni mémoire. Elle disparaît en la fermant, ou se garde d’un clic si elle devient utile.',
      },
      {
        icon: 'history', art: 'archive', tint: '#6d3be0', size: 'half',
        title: 'Vos conversations, sans limite de temps',
        text: 'Avec votre dépôt GitHub, les plus anciennes y restent et se relisent d’un clic. « Regarde ce qu’on a fait l’an dernier » : Mia parcourt la période entière.',
      },
      {
        icon: 'text-color', art: 'annotate', tint: '#c92a2a', size: 'half',
        title: 'Annotez ses réponses',
        text: 'Sélectionnez un passage : gras, italique, souligné ou couleur. Votre brouillon garde vos repères, et Mia les comprend : « ne reporte pas dans le doc les parties en rouge ».',
      },
      {
        icon: 'pin', art: 'places', tint: '#e0662a', size: 'half',
        title: 'Vos lieux sur une carte',
        text: 'Une adresse, des restaurants, les étapes d’un trajet : Mia les place sur une carte dans sa réponse. Déplacez-la, zoomez, ouvrez un lieu dans Google Maps. Fond OpenStreetMap, ou Google Maps avec votre clé.',
        setting: { path: 'maps.enabled' },
        settings: 'more/maps-on',
      },
      {
        icon: 'table', art: 'sortable', tint: '#0f9d76', size: 'half',
        title: 'Des tableaux que l’on explore',
        text: 'Un clic sur un en-tête trie la colonne, dates et montants compris. La loupe filtre les lignes, la flèche les enregistre en CSV, prêtes pour Excel. Rien n’est redemandé au modèle.',
      },
      {
        icon: 'sort', art: 'triage', tint: '#6d3df5', size: 'half',
        title: 'Ce qui vous attend, trié en une fois',
        text: '« Qu’est-ce qui m’attend ? » : Mia liste les demandes de vos mails et messages et propose une décision pour chacune. Corrigez, validez : les tâches s’ajoutent, les brouillons se préparent. Rien ne part sans votre accord.',
      },
      {
        icon: 'note', art: 'codoc', tint: '#6d3df5', size: 'half',
        title: 'Un document écrit à deux',
        text: 'Transformez une réponse en document. Vous y écrivez, Mia le modifie sur place quand vous le demandez et surligne ce qui a changé. Chaque version se reprend d’un clic.',
        setting: { path: 'experimental.trial', experimental: true },
        settings: 'functions/exp-trial',
      },
      {
        icon: 'flag', art: 'ticket', tint: '#257de0', size: 'half',
        title: 'Vos tickets en carte',
        text: 'Statut, porteur, dernier commentaire, lus en direct dans Jira. Changez le statut ou prenez le ticket en deux clics, sans ouvrir d’onglet. Les merge requests GitLab aussi, en lecture.',
      },
      {
        icon: 'check', art: 'pageact', tint: '#d6336c', size: 'half',
        title: 'Confiez-lui un onglet',
        text: '« Piloter cet onglet » : Mia clique, écrit et navigue seule, tant que l’onglet reste sur ce site. Elle s’arrête avant d’envoyer, de publier, de supprimer ou de payer.',
        setting: { path: 'experimental.pageActions' },
        settings: 'functions/exp-page-actions',
      },
      {
        icon: 'server', art: 'wake', tint: '#12b886', size: 'half',
        title: 'Sur le téléphone, Mia réveille sa machine',
        text: 'Votre Codespace dort ? Ouvrez Mia : elle montre où en est le réveil, puis affiche le chat dès qu’il est prêt. Avec un jeton GitHub, gardé sur le téléphone, plus besoin d’ouvrir le Codespace. Expérimental : voir le guide.',
      },
      {
        icon: 'play', art: 'host', tint: '#6d3df5',
        title: 'Animer une réunion d’un clic',
        text: '« Animer » ouvre l’appel et, dans sa propre fenêtre, la page de la réunion : board du sprint, rétro, document. Collez son lien une fois, il revient à chaque séance.',
        settings: 'functions/exp-dashboard',
      },
      {
        icon: 'eye', art: 'sources', tint: '#0f9d76',
        title: 'Voyez ce que Mia a consulté',
        text: 'Mia a lu Teams, Outlook ou une page web pour vous répondre ? Un bloc replié montre les messages, mails et pages sur lesquels elle s’appuie. Ouvrez l’original d’un clic.',
      },
      {
        icon: 'timer', art: 'focus', tint: '#6d3df5',
        title: 'Le temps passé, mesuré puis saisi',
        text: '« Je démarre sur PROJ-12 » lance un minuteur en haut du chat. À l’arrêt, vérifiez la durée et saisissez-la dans Tempo d’un clic.',
        setting: { path: 'experimental.focusTimer' },
        settings: 'more/exp-focus-timer',
      },
      {
        icon: 'timer', art: 'dayend', tint: '#257de0',
        title: 'Votre journée, prête pour Tempo',
        text: 'Chaque soir, à votre heure, Mia reconstitue la journée d’après vos réunions et vos tickets. Corrigez une durée ou un ticket, puis saisissez tout d’un clic.',
        settings: 'services/tempo-evening',
      },
      {
        icon: 'calendar', art: 'headinfo', tint: '#257de0',
        title: 'L’heure, la semaine et le sprint en tête',
        text: 'Heure, date, numéro de semaine, sprint en cours et son thème, lus dans Jira : choisissez vos repères. Ils s’affichent en haut de Mia quand il reste de la place.',
        settings: 'perso/head-info',
      },
      {
        icon: 'mic', art: 'tabprog', tint: '#e0662a',
        title: 'La transcription avance, ça se voit',
        text: 'Changez d’onglet : un anneau se remplit sur l’icône de Mia, avec le pourcentage, et un point rouge signale un enregistrement en cours. Chrome ne met plus cet onglet en veille.',
        setting: { path: 'experimental.trial', experimental: true },
        settings: 'functions/exp-trial',
      },
    ],
  },
  {
    version: '2.4.0',
    tagline: 'Des réponses sur lesquelles on agit, des rappels dans votre agenda, et toutes les versions de Mia à parcourir une par une.',
    items: [
      {
        icon: 'checklist', art: 'widgets', tint: '#6d3df5', size: 'hero',
        title: 'Répondre d’un clic, corriger sur place',
        text: 'Quand il lui manque une précision, Mia propose deux à cinq réponses : un clic envoie la vôtre. Un mail ou un message à envoyer arrive en brouillon, que vous corrigez directement dans la réponse avant de le copier, de l’ouvrir dans votre messagerie ou de le faire envoyer tel quel.',
      },
      {
        icon: 'timeline', art: 'meetings', size: 'half', tint: '#6d3df5',
        title: 'Mes réunions, en fil ou jour par jour',
        text: 'Une seule page pour votre agenda : toutes vos réunions à la suite, ou la journée avec sa semaine. Remontez aux semaines passées, avancez vers les suivantes ; un clic ouvre la fiche de la réunion, ou sa conversation.',
        setting: { path: 'experimental.dashboard' },
        settings: 'functions/exp-dashboard',
      },
      {
        icon: 'calendar', art: 'remind', size: 'half', tint: '#0f9d76',
        title: 'Rappels à heure dite, dans votre agenda',
        text: '« Rappelle-moi demain à 14 h d’appeler le dentiste » : Mia crée un court événement dans Google Agenda ou Outlook, qui vous prévient à l’heure, sur le téléphone aussi. Avec le module Liste de tâches ; sans heure, le rappel reste une tâche.',
        settings: 'services',
      },
      {
        icon: 'settings', art: 'chatset', size: 'half', tint: '#6d3df5',
        title: 'Vos réglages, depuis le chat',
        text: '« Active le suivi de sujets », « mets le chat en large », « utilise le français pour la dictée » : Mia trouve le réglage et vous montre le changement, avant et après. Rien ne bouge avant votre clic. Synchronisation, jetons et autorisations de l’agent restent dans les réglages.',
      },
      {
        icon: 'todo', art: 'todotab', tint: '#c2571a', size: 'half',
        title: 'Vos tâches, cochées depuis l’onglet de Mia',
        text: 'Chaque tâche rappelée à l’accueil a sa case, avec « Annuler » en cas d’erreur. En cochant, notez ce que vous en avez tiré : Mia relit cette note quand vous lui reparlez du sujet. La priorité se choisit en un clic.',
        setting: { path: 'newTabTodos' },
        settings: 'perso/nt-todos',
      },
      {
        icon: 'todo', art: 'actions', tint: '#0f9d76',
        title: 'Les actions d’une réunion, prêtes à suivre',
        text: 'Les actions à mener deviennent une liste : cochez, corrigez le porteur et l’échéance, ajoutez à votre to-do en un clic, ou préparez le ticket Jira.',
      },
      {
        icon: 'chat', art: 'signal', tint: '#3a76f0',
        title: 'Signal dans Mia',
        text: 'Demandez ce que vous avez reçu sur Signal, ou faites préparer une réponse : rien ne part sans votre validation. Mia s’associe à votre compte par un QR code, comme Signal Desktop, avec signal-cli ; votre téléphone reste l’appareil principal.',
        setting: { path: 'experimental.signal', experimental: true },
        settings: 'services/exp-signal',
      },
      {
        icon: 'calendar', art: 'slots', tint: '#257de0',
        title: 'Des créneaux de réunion à cliquer',
        text: '« Trouve-moi 30 minutes avec Paul » : Mia affiche les créneaux. Choisissez-en un, puis faites créer la réunion ou ouvrez-la déjà remplie dans Outlook ou Google Agenda.',
      },
      {
        icon: 'terminal', art: 'terminal', tint: '#3d4756',
        title: 'Une commande de terminal, sans quitter Mia',
        text: 'Tapez « !git status » dans la saisie : la commande s’exécute sur votre ordinateur sans passer par le modèle, et sa sortie s’affiche dans la conversation. Mia vous propose une commande ? Un clic sur « Lancer » l’exécute. Elle relit la sortie à votre message suivant.',
        setting: { path: 'experimental.terminal' },
        settings: 'functions/exp-terminal',
      },
      {
        icon: 'plug', art: 'm365card', tint: '#2f6fe4',
        title: 'Outlook et Teams : une seule fonction',
        text: 'Activez-la si vous les utilisez : la carte liste les accès dans l’ordre où Mia les essaie (application Entra, Work IQ, session d’un onglet, lecture des pages en dernier recours), dit lequel sert et regroupe toutes les cases. Désactivée, Mia ne touche plus à rien de Microsoft.',
        settings: 'services/svc-m365',
      },
      {
        icon: 'pulse', art: 'health', tint: '#0f9d76',
        title: 'État de Mia : ce qui marche sur cet ordinateur',
        text: 'Une page vérifie en quelques secondes les outils de Mia, l’agent et ses connecteurs, le modèle, la transcription, le micro et la synchronisation. Chaque ligne dit si tout est en ordre, et quoi faire sinon. Bouton « État de Mia », en tête des réglages.',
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
        setting: { path: 'experimental.convFirst' },
        settings: 'functions/exp-conv-first',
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
        text: 'Des points à éclaircir avec quelqu’un ? Suivez votre discussion avec une personne, ou le fil d’un canal par le lien d’un message, en haut du chat : dès qu’on vous a répondu, Mia dit ce qui est tranché et ce qu’il vous reste à demander. Elle lit seulement, c’est vous qui écrivez dans Teams.',
        setting: { path: 'experimental.teamsDiscuss' },
        settings: 'more/exp-teams-discuss',
      },
      {
        icon: 'pin', art: 'rooms', tint: '#d6336c', size: 'half',
        title: 'Une salle pour chaque réunion',
        text: 'Mia repère dans Outlook vos réunions récurrentes sans salle et trouve celles qui sont libres, sur un ou plusieurs sites, la même chaque semaine si possible. Elle prépare ensuite chaque réservation ; c’est vous qui envoyez.',
        setting: { path: 'experimental.rooms' },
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
        settings: 'more/usage-history',
      },
      {
        icon: 'plug', art: 'access', tint: '#d6336c',
        title: 'L’accès qui manque, proposé',
        text: 'Un site à consulter avec votre session, un outil à activer : elle vous le propose dans le chat, avec la raison. Vous autorisez ou refusez, et chaque clic reste à valider.',
        setting: { path: 'experimental.proposeAccess', experimental: true },
        settings: 'functions/exp-propose-access',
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
        setting: { path: 'experimental.apps' },
        settings: 'functions/exp-apps',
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
        settings: 'perso/details',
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
        settings: 'more/share-enabled',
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
        setting: { path: 'experimental.apps' },
        settings: 'functions/exp-apps',
      },
      {
        icon: 'mic', art: 'speakers', tint: '#e8710a',
        title: 'Qui parle, dans Teams',
        text: 'En réunion Teams web, Mia lit qui a la parole et apprend sa voix au passage.',
        setting: { path: 'experimental.teamsSpeaker' },
        settings: 'services/exp-teams-speaker',
      },
      {
        icon: 'translate', art: 'translate', tint: '#d6336c',
        title: 'Traduire la page',
        text: 'En place, selon le sens et le vocabulaire du domaine plutôt que mot à mot. Un clic revient à l’original.',
      },
      {
        icon: 'download', art: 'fullshot', tint: '#0b8a9e',
        title: 'Capture de la page entière',
        text: 'Le bouton Capture fait défiler la page, ou la zone principale de Jira et Confluence, et joint tout au message.',
      },
    ],
  },
  {
    version: '2.0.0',
    tagline: 'Mia devient publique : elle s’installe en quelques clics, sur macOS, Windows et Linux.',
    items: [
      {
        icon: 'rocket', art: 'install', tint: '#6d3df5', size: 'hero',
        title: 'Mia pour tout le monde',
        text: 'Première version publique. Un installateur pose les outils de Mia (CLI Copilot, Claude Code, transcription locale avec son propre Python), sans droits administrateur, et dit pourquoi en cas d’échec. Si vous avez déjà un dépôt Mia, vos réglages sont restaurés dès l’installation.',
      },
      {
        icon: 'chat', art: 'meetchat', tint: '#e8710a', size: 'half',
        title: 'Discuter d’une réunion',
        text: '« Discuter de cette réunion » ouvre un chat avec sa transcription jointe, prêt pour vos questions. Dans le chat, @ propose aussi vos réunions transcrites.',
      },
      {
        icon: 'at', art: 'cite', tint: '#257de0', size: 'half',
        title: '@ pour citer, / pour un skill',
        text: '@ joint un autre onglet, l’historique, une ancienne conversation ou une réunion. / lance un skill : résumer, comparer vos onglets, traduire, rédiger une description de PR, ou les vôtres.',
      },
    ],
  },
  // ---- Avant la 2.0 : versions virtuelles. Mia sortait alors une version par fonctionnalité (0.1 → 1.178.1, dépôt privé) ;
  // elles sont regroupées ici en huit étapes, 1.0 à 1.7 (mêmes titres dans CHANGELOG.md). Seules figurent les fonctions
  // que Mia a toujours : ce qui a été retiré depuis (suivi de sprint, Google Drive, Dropbox…) n'y est pas.
  {
    version: '1.7.0',
    tagline: 'Des priorités dans la to-do, des comptes rendus au cas par cas, et le bon site en quelques lettres.',
    items: [
      {
        icon: 'flag', art: 'prio', tint: '#c2571a', size: 'hero',
        title: 'Une to-do qui sait ce qui presse',
        text: 'Priorité haute, normale ou basse, punaise pour garder une tâche en haut, date de création, et « Corriger » pour la reformuler dans le chat. Sur le nouvel onglet, Mia rappelle ce qui est en retard, pour aujourd’hui ou de priorité haute.',
        setting: { path: 'newTabTodos' },
        settings: 'perso/nt-todos',
      },
      {
        icon: 'note', art: 'crask', tint: '#0f9d76', size: 'half',
        title: 'Compte rendu : Mia demande, vous décidez',
        text: 'À la fin d’une transcription, Mia demande s’il faut publier le compte rendu : Confluence, Notion, ou non. Une notification suffit, même page d’enregistrement fermée. La transcription reste la mémoire de la réunion.',
      },
      {
        icon: 'pen', art: 'fixsrc', tint: '#6d3df5', size: 'half',
        title: 'Corriger Mia corrige la source',
        text: 'Un nom mal transcrit entre dans le lexique, pour toutes vos réunions. Un contresens devient une précision gardée avec la réunion, qui accompagne chaque lecture de sa transcription.',
      },
      {
        icon: 'star', art: 'autofav', tint: '#e8710a',
        title: 'Le bon site en quelques lettres',
        text: '« amazon » ouvre amazon.fr, « confl » votre Confluence : Mia apprend les sites où vous allez, et Entrée ouvre le site deviné ou envoie la question au chat.',
        setting: { path: 'experimental.favorites' },
        settings: 'functions/exp-favorites',
      },
      {
        icon: 'calendar', art: 'recdays', tint: '#257de0',
        title: 'Vos réunions, jour par jour',
        text: 'La page d’enregistrement montre les réunions du jour, avec un calendrier pour revenir sur une journée passée et une zone « Précisions » par réunion.',
      },
      {
        icon: 'split', art: 'splitview', tint: '#0b8a9e',
        title: 'Les sites à côté de Mia',
        text: 'Mia ouverte dans un onglet affiche les sites qu’elle ouvre à sa gauche, en écran partagé, plutôt que dans un nouvel onglet.',
        setting: { path: 'experimental.splitView' },
        settings: 'more/exp-split-view',
      },
    ],
  },
  {
    version: '1.6.0',
    tagline: 'La mémoire de vos réunions : transcriptions synchronisées, questions sur ce qui s’est dit, et une fiche par sujet suivi.',
    items: [
      {
        icon: 'topics', art: 'topics', tint: '#6d3df5', size: 'hero',
        title: 'Mes sujets : où en est chacun, d’un coup d’œil',
        text: 'Donnez un nom : Mia suit le sujet d’après vos réunions, pages, messages et tickets, et vous signale quand on vous attend ou que c’est bloqué. Le reste se demande dans sa conversation.',
        setting: { path: 'experimental.topics', experimental: true },
        settings: 'functions/exp-topics',
      },
      {
        icon: 'search', art: 'askmeet', tint: '#e8710a', size: 'half',
        title: 'Vos réunions répondent',
        text: 'Posez une question : Mia cherche dans vos transcriptions et vos comptes rendus, ne lit que les passages utiles, et répond avec la réunion, la date et la personne qui l’a dit.',
      },
      {
        icon: 'spell', art: 'lexicon', tint: '#0f9d76', size: 'half',
        title: 'Lexique de transcription',
        text: 'Donnez vos projets, acronymes et noms avec ce que le moteur écrit à la place. Mia les rétablit dans les nouvelles transcriptions, et les retrouve dans les anciennes.',
        settings: 'transcription/lexicon-sec',
      },
      {
        icon: 'branch', art: 'syncmeet', tint: '#257de0',
        title: 'Transcriptions sur tous vos ordinateurs',
        text: 'Le texte de chaque réunion rejoint votre dépôt, jamais le son. Une coche verte dit qu’il est sauvegardé ; une correction ou une suppression se propage.',
        settings: 'sync/gh-transcripts',
      },
      {
        icon: 'share', art: 'people2', tint: '#d6336c',
        title: 'Les personnes suivent aussi',
        text: 'Noms complets et noms affichés arrivent sur vos autres ordinateurs, et les voix exportées emportent leur identité.',
        settings: 'transcription/people-sec',
      },
      {
        icon: 'download', art: 'restore', tint: '#0b8a9e',
        title: 'Retrouver Mia sur un nouvel ordinateur',
        text: 'L’assistant de démarrage demande d’abord si vous avez déjà un dépôt Mia : vos réglages et vos données en reviennent.',
        settings: 'sync',
      },
    ],
  },
  {
    version: '1.5.0',
    tagline: 'Une to-do qui se remplit seule et se traite avec Mia, des voix rangées par personne, et le bon modèle pour chaque tâche.',
    items: [
      {
        icon: 'todo', art: 'todofill', tint: '#c2571a', size: 'hero',
        title: 'La to-do se met à jour toute seule',
        text: '/todo lit vos conversations Teams, vos mails du jour, vos réunions et vos tickets Jira, et relève ce qu’on vous demande et ce que vous avez promis. Mia annonce d’abord où elle va chercher, et s’y tient.',
        settings: 'functions/feat-todo',
      },
      {
        icon: 'sparkles', art: 'treat', tint: '#6d3df5', size: 'half',
        title: 'Traiter une tâche avec Mia',
        text: 'Un bouton sur chaque tâche : Mia lit sa source, propose la suite et prépare la réponse ou le brouillon. La tâche monte dans « En cours », et rien ne part sans vous.',
      },
      {
        icon: 'mic', art: 'persons', tint: '#e8710a', size: 'half',
        title: 'Une voix par personne',
        text: 'Chaque personne a son identité et son nom affiché : deux Thomas ne se confondent plus. Sans participant indiqué, Mia reconnaît qui parle parmi toutes vos voix apprises.',
        settings: 'transcription/people-sec',
      },
      {
        icon: 'scale', art: 'taskmodel', tint: '#257de0', size: 'half',
        title: 'Un modèle par fonction',
        text: 'Un modèle moins cher pour les comptes rendus et la to-do, sans changer celui du chat. Chaque modèle affiche son coût en requêtes premium.',
        settings: 'model/task-models',
      },
      {
        icon: 'compact', art: 'compact', tint: '#0b8a9e', size: 'half',
        title: 'Compacter la conversation',
        text: 'Un clic résume les échanges passés pour alléger la suite ; ils restent lisibles. Avec la CLI Copilot, un contexte long d’un million de jetons.',
      },
      {
        icon: 'check', art: 'crcard', tint: '#0f9d76',
        title: 'Valider un compte rendu d’un clic',
        text: 'Sous le compte rendu, une carte : « Oui, publier » ou « Non, modifier ». Plus besoin d’écrire « je valide ».',
      },
      {
        icon: 'folder', art: 'teamsfiles', tint: '#d6336c',
        title: 'Les PDF et Word partagés dans Teams',
        text: 'Demandez de lire ou résumer les fichiers de la conversation Teams ouverte : Mia les télécharge avec votre session et les analyse.',
      },
      {
        icon: 'laptop', art: 'todomd', tint: '#3d4756',
        title: 'Votre to-do sur le téléphone',
        text: 'Elle est lisible dans votre dépôt de synchronisation, depuis GitHub Mobile.',
      },
    ],
  },
  {
    version: '1.4.0',
    tagline: 'Mia travaille pendant que vous faites autre chose : routines, pages surveillées, recherche web.',
    items: [
      {
        icon: 'timeline', art: 'routines', tint: '#6d3df5', size: 'hero',
        title: 'Routines planifiées',
        text: '« Chaque lundi à 9 h, mes PR en attente », « chaque vendredi, ma revue de semaine » : Mia exécute la demande seule, en lecture seule, et dépose le résultat dans une conversation, avec une notification. Le brief du jour en est une.',
        setting: { path: 'experimental.routines', experimental: true },
        settings: 'functions/exp-routines',
      },
      {
        icon: 'eye', art: 'watch', tint: '#e8710a', size: 'half',
        title: 'Surveiller une page',
        text: '« Préviens-moi quand ce ticket, cette PR ou ce prix change » : Mia relit la page et vous envoie une notification avec ce qui a changé.',
        setting: { path: 'experimental.watch', experimental: true },
        settings: 'functions/exp-watch',
      },
      {
        icon: 'globe', art: 'web', tint: '#257de0', size: 'half',
        title: 'Recherche web',
        text: 'Mia cherche dans vos outils quand le sujet touche votre travail, sur le web sinon, et cite ses sources web à part.',
        setting: { path: 'webSearch' },
        settings: 'functions/web-search',
      },
      {
        icon: 'plug', art: 'mcp', tint: '#2f6fe4',
        title: 'Tous vos connecteurs, sans liste à tenir',
        text: 'Ceux de la CLI Copilot ou de Claude Code servent à Mia. Leurs lectures passent, leurs écritures vous sont montrées, avec « Autoriser pour cette conversation ».',
        settings: 'model',
      },
      {
        icon: 'pages', art: 'apps1', tint: '#d6336c',
        title: 'Applications locales',
        text: '« Crée-moi une app de suivi de l’équipe » : Mia écrit les fichiers après votre validation, sert l’app sur votre ordinateur et la retouche à la demande.',
        setting: { path: 'experimental.apps' },
        settings: 'functions/exp-apps',
      },
      {
        icon: 'sparkles', art: 'selfimprove', tint: '#6d3df5',
        title: 'Mia s’améliore elle-même',
        text: '« Corrige ça sur Mia » : l’agent modifie le code de Mia en suivant ses règles, chaque action validée, puis propose de la recharger.',
        setting: { path: 'experimental.selfImprove' },
        settings: 'model/exp-self-improve',
      },
      {
        icon: 'spell', art: 'grammar', tint: '#0f9d76',
        title: 'Correcteur pendant la saisie',
        text: 'Les fautes sont soulignées dans les champs des pages, un clic propose la correction. Français, anglais, espagnol, italien.',
        setting: { path: 'experimental.grammar' },
        settings: 'functions/exp-grammar',
      },
      {
        icon: 'clipboard', art: 'pdf', tint: '#0b8a9e',
        title: 'Joindre un PDF',
        text: 'Mia en lit le texte, page par page, et le transmet au modèle.',
      },
      {
        icon: 'refresh', art: 'selfreload', tint: '#3d4756',
        title: '« Recharge-toi »',
        text: 'Après une mise à jour de son dossier, Mia se recharge elle-même, ou d’un clic droit sur son icône.',
      },
    ],
  },
  {
    version: '1.3.0',
    tagline: 'Mia prend la parole, agit dans les pages et s’installe sans terminal.',
    items: [
      {
        icon: 'check', art: 'pageact', tint: '#d6336c', size: 'hero',
        title: 'Agir dans les pages',
        text: 'Mia remplit, choisit, fait défiler et clique pour vous. Chaque clic vous est montré et validé, sauf dans un onglet que vous lui confiez pour la conversation ; jamais de mot de passe.',
        setting: { path: 'experimental.pageActions' },
        settings: 'functions/exp-page-actions',
      },
      {
        icon: 'speaker', art: 'voice', tint: '#e8710a', size: 'half',
        title: 'La voix de Mia',
        text: 'Un bouton lit chaque réponse à voix haute, avec des voix naturelles téléchargées une fois puis utilisées hors ligne, ou celle de l’ordinateur.',
        settings: 'perso/speech-engine',
      },
      {
        icon: 'download', art: 'wizard', tint: '#0f9d76', size: 'half',
        title: 'Prête en quelques clics',
        text: 'Un assistant règle le modèle, les fonctions et la synchronisation au premier lancement. Un installateur pose la CLI Copilot, Claude Code et la transcription locale.',
      },
      {
        icon: 'timeline', art: 'status', tint: '#6d3df5', size: 'half',
        title: 'Vous voyez ce que fait Mia',
        text: 'Une ligne d’état dit l’étape en cours et depuis combien de temps ; le détail des étapes se déplie sous la réponse.',
      },
      {
        icon: 'pulse', art: 'meter', tint: '#257de0', size: 'half',
        title: 'Jauge de contexte et de forfait',
        text: 'Un rond près du modèle montre la place prise par la conversation, vos requêtes premium Copilot ou vos limites Claude.',
        settings: 'perso/details',
      },
      {
        icon: 'quote', art: 'quote', tint: '#0b8a9e',
        title: 'Citer un passage',
        text: 'Sélectionnez du texte dans une réponse, puis « Citer » : le passage part avec votre message.',
      },
      {
        icon: 'expand', art: 'switcher', tint: '#3d4756',
        title: 'Sélecteur d’onglets avec miniatures',
        text: '⌥ Tab sur Mac, Alt+Q ailleurs : vos onglets en vignettes, les plus récents d’abord.',
        setting: { path: 'experimental.tabSwitcher' },
        settings: 'functions/exp-tab-switcher',
      },
      {
        icon: 'link', art: 'crlink', tint: '#c2571a',
        title: 'Chaque réunion garde son compte rendu',
        text: 'Le lien vers la page publiée sur Confluence ou Notion reste avec la réunion. « Copie-moi le compte rendu » le met en forme pour Teams et Outlook.',
      },
    ],
  },
  {
    version: '1.2.0',
    tagline: 'Mia à la carte : des modules à activer, un panneau par onglet, vos skills et vos pages.',
    items: [
      {
        icon: 'settings', art: 'modules', tint: '#6d3df5', size: 'hero',
        title: 'Mia à la carte',
        text: 'Sans rien cocher, Mia est un chat qui lit vos onglets. La liste de tâches, le tableau de bord des réunions et chaque service (Jira, Confluence, Outlook et Teams, GitLab, BigQuery, Datadog) s’activent séparément, selon ce que vous utilisez.',
        settings: 'services',
      },
      {
        icon: 'pages', art: 'mypages', tint: '#d6336c', size: 'half',
        title: 'Mes pages',
        text: 'Listes, comparatifs, tableaux de bord : Mia crée des pages web autonomes, rangées en vignettes. « Ajoute une colonne prix » la retouche, et elle garde son lien.',
      },
      {
        icon: 'zap', art: 'skillchat', tint: '#0f9d76', size: 'half',
        title: 'Vos skills, créés en le demandant',
        text: 'Créez, modifiez ou supprimez un skill depuis le chat. Un skill intégré modifié devient votre version, avec « Rétablir l’original ».',
        settings: 'memory',
      },
      {
        icon: 'outline', art: 'pertab', tint: '#257de0',
        title: 'Un panneau par onglet',
        text: 'Mia s’ouvre sur l’onglet où vous cliquez, et sa conversation revient quand vous y retournez.',
      },
      {
        icon: 'history', art: 'history', tint: '#0b8a9e',
        title: 'Historique des conversations',
        text: 'Filtre par mots et par origine ; renommer, archiver, supprimer.',
      },
      {
        icon: 'mic', art: 'dictation', tint: '#e8710a',
        title: 'Dictée',
        text: 'Le micro de la saisie transcrit votre voix sur l’ordinateur, sans rien envoyer ailleurs.',
        settings: 'transcription',
      },
      {
        icon: 'copy', art: 'copyfmt', tint: '#6d3df5',
        title: 'Copier avec la mise en forme',
        text: 'Une réponse collée dans Teams, Outlook ou Word garde titres, listes et tableaux ; ou en Markdown, au choix.',
      },
      {
        icon: 'reply', art: 'steer', tint: '#c2571a',
        title: 'Préciser sans l’arrêter',
        text: 'Tapez pendant que Mia travaille : elle en tient compte. Une notification prévient quand elle attend votre validation.',
      },
      {
        icon: 'table', art: 'whiteboard', tint: '#0f9d76',
        title: 'Tableaux blancs Confluence',
        text: 'Mia lit les post-it et sait qui a écrit quoi.',
      },
    ],
  },
  {
    version: '1.1.0',
    tagline: 'Les comptes rendus en un clic, vos données dans votre dépôt GitHub, et Mia en pleine page.',
    items: [
      {
        icon: 'note', art: 'crpublish', tint: '#0f9d76', size: 'hero',
        title: 'De la réunion au compte rendu publié',
        text: 'Mia rédige le compte rendu d’une transcription dans le chat et le publie sur Confluence ou Notion après votre validation. Ensuite : un résumé en cinq lignes, vos questions sur la réunion, et /reunions pour interroger tous vos comptes rendus.',
      },
      {
        icon: 'branch', art: 'sync', tint: '#257de0', size: 'half',
        title: 'Vos données dans votre dépôt GitHub privé',
        text: 'Conversations, pages, skills, mémoire et réglages suivent sur tous vos ordinateurs, en fichiers lisibles. Jetons et empreintes vocales seulement si vous le cochez.',
        settings: 'sync',
      },
      {
        icon: 'terminal', art: 'agents', tint: '#3d4756', size: 'half',
        title: 'Copilot CLI ou Claude Code',
        text: 'L’agent local se choisit. Avec la CLI Copilot, reprenez dans Mia une session commencée ailleurs.',
        settings: 'model',
      },
      {
        icon: 'home', art: 'newtab', tint: '#6d3df5',
        title: 'Mia en pleine page',
        text: 'Chaque nouvel onglet (⌘T) ouvre Mia, avec des raccourcis vers vos outils.',
        setting: { path: 'newTab' },
        settings: 'perso/newtab',
      },
      {
        icon: 'calendar', art: 'prep', tint: '#e8710a',
        title: 'Une fiche avant chaque réunion',
        text: 'Le tableau de bord liste vos réunions du jour et prépare chacune : objectif, ce qu’on sait déjà, points à aborder. Un clic lance l’enregistrement.',
        setting: { path: 'experimental.dashboard' },
        settings: 'functions/exp-dashboard',
      },
      {
        icon: 'star', art: 'favs', tint: '#c2571a',
        title: 'Favoris rapides',
        text: 'Quelques lettres dans la saisie de Mia ouvrent le bon favori ou la bonne page, sans appel au modèle.',
        setting: { path: 'experimental.favorites' },
        settings: 'functions/exp-favorites',
      },
    ],
  },
  {
    version: '1.0.0',
    tagline: 'Les fondations : un chat qui lit vos onglets, vos outils de travail et vos réunions.',
    items: [
      {
        icon: 'chat', art: 'sidebar', tint: '#6d3df5', size: 'hero',
        title: 'Deux chats : cette page, et tout le reste',
        text: 'Le panneau de Mia suit l’onglet : résumer, expliquer, extraire un tableau, relire un diff. Le chat global cherche lui-même dans vos onglets, votre historique et vos services, enchaîne les recherches et cite ses sources.',
      },
      {
        icon: 'mic', art: 'recorder', tint: '#e8710a', size: 'half',
        title: 'Vos réunions, transcrites sur votre ordinateur',
        text: 'Mia enregistre le micro et le son d’un onglet Teams ou Meet, transcrit sans rien envoyer ailleurs et reconnaît les voix qu’elle a apprises, une couleur par personne.',
        settings: 'transcription',
      },
      {
        icon: 'plug', art: 'services', tint: '#2f6fe4', size: 'half',
        title: 'Vos outils de travail',
        text: 'Jira, Confluence, GitLab, BigQuery, Datadog et Tempo, avec votre session. Chaque écriture vous est montrée avant d’être faite.',
        settings: 'services',
      },
      {
        icon: 'server', art: 'providers', tint: '#257de0',
        title: 'Votre modèle',
        text: 'GitHub Copilot par sa CLI, API Claude, GitHub Models ou tout modèle compatible OpenAI.',
        settings: 'model',
      },
      {
        icon: 'laptop', art: 'm365', tint: '#0f9d76',
        title: 'Outlook et Teams sans configuration',
        text: 'Mia lit vos mails, vos conversations et votre agenda par la session d’un onglet ouvert, ou par Work IQ.',
        settings: 'services/svc-m365',
      },
      {
        icon: 'link', art: 'mcp0', tint: '#d6336c',
        title: 'Connecteurs MCP',
        text: 'Work IQ, Atlassian, Notion, Google Workspace : avec la CLI Copilot, Mia se sert de vos connecteurs.',
        settings: 'model',
      },
      {
        icon: 'todo', art: 'todo0', tint: '#c2571a',
        title: 'Une liste de tâches',
        text: '« Rappelle-moi de… » dans le chat, ou « Mia, … » en réunion : la tâche est notée, et vous la cochez.',
        settings: 'functions/feat-todo',
      },
      {
        icon: 'brain', art: 'memory', tint: '#6d3df5',
        title: 'Mémoire',
        text: 'Mia retient ce que vous lui demandez de retenir, et vous pouvez le relire ou le corriger.',
        settings: 'memory',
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
