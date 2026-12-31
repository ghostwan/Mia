# Mia — l'assistant IA de votre navigateur

Mia est une extension pour Chrome (et les navigateurs basés sur Chromium : Edge, Brave, Arc, Dia), et pour
Firefox en bêta, qui ajoute un assistant IA à côté de chaque page. Elle lit ce que vous consultez, répond, résume, compare,
rédige, transcrit vos réunions sur votre ordinateur et se branche sur vos outils de travail (Jira,
Confluence, Notion, Microsoft 365…). Elle fonctionne avec **votre abonnement GitHub Copilot**, **Claude
Code**, une clé d'API Claude, tout modèle compatible OpenAI, ou **gratuitement** avec Gemini, OpenRouter, Groq,
Mistral ou Ollama.

**[Télécharger la dernière version](https://github.com/ghostwan/Mia/releases/latest)** · macOS, Windows et Linux · [Guide complet](docs/GUIDE.md)

![Mia résume l'article affiché, dans le panneau à droite de la page](docs/chat-page.png)

## Ce que fait Mia

### Discuter avec la page que vous lisez
Ouvrez Mia (`⌘E` sur Mac, `Alt+M` ailleurs) : le chat « Cette page » a la page pour contexte. Résumer un
article, expliquer un passage, répondre à un mail affiché, extraire un tableau, relire un diff… La
conversation suit l'onglet et se retrouve en rouvrant la même adresse. Sélectionnez du texte : une bulle
propose de le confier à Mia.

### Chercher dans tout ce que vous avez vu
<img src="docs/chat-global.png" alt="Chat global : Mia retrouve les articles lus dans la semaine" width="340" align="right">

Le chat « Global » cherche lui-même dans vos onglets ouverts, votre historique de navigation, vos
conversations passées avec Mia (« ce qu'on a fait l'an dernier ») et, si vous les activez, vos services (Jira, Confluence, Outlook,
Teams…). Il enchaîne les recherches, lit les résultats utiles et cite ses sources.

Pendant qu'il travaille, une ligne d'état dit ce qu'il fait, et ses étapes se déplient d'un clic. Un petit
rond (en option) montre la place prise par la conversation dans le contexte du modèle, et la consommation de
votre forfait Copilot.

<br clear="right">

### Des skills en un caractère
<img src="docs/skills.png" alt="Liste des skills ouverte par /" width="340" align="right">

Tapez `/` : résumer, expliquer, analyser, comparer vos onglets, récapituler votre navigation, reformuler,
corriger, répondre, traduire, extraire un tableau, relire du code, rédiger une description de PR… Créez les
vôtres en le demandant simplement à Mia (ou dans un éditeur qui montre consignes rendues et SKILL.md), ou partagez-les avec votre équipe dans un dépôt Git (format lisible
aussi par GitHub Copilot). Tapez `@` pour citer un autre onglet, une ancienne conversation ou une réunion transcrite.

Un tableau de suivi se remplit dans la conversation (statuts, notes), puis Mia le reporte au propre dans votre page ou votre ticket. Épinglez une réponse (liste à cocher, plan…) pour y revenir d'un clic pendant que la conversation continue.

Des questions à poser à un collègue ? Suivez votre discussion Teams en haut du chat (lecture seule) : Mia tient compte de ses réponses et vous dit ce qu'il reste à demander.

Sur Signal ? Mia lit vos conversations et prépare vos réponses, envoyées après votre validation (expérimental, avec signal-cli ; votre téléphone reste l'appareil principal).

Des réunions récurrentes sans salle ? Mia les repère dans Outlook, trouve les salles libres à chaque date et prépare les réservations ; vous cliquez sur « Envoyer ».

Une question passagère ? La conversation temporaire ne laisse rien derrière elle : ni historique, ni synchronisation, ni mémoire.

Mia retient aussi ce que vous lui demandez de mémoriser (« retiens que je travaille sur l'appli Android »).

<br clear="right">

### Agir dans les pages
![Mia propose de cliquer sur « Créer un identifiant » et attend la validation](docs/page-actions.png)

Mia peut vous assister pas à pas dans un site : remplir des champs, choisir dans des listes, faire défiler,
cliquer. **Chaque clic vous est montré et attend votre validation.** Ou confiez-lui l'onglet : en mode auto,
elle avance seule sur ce site et ne vous redemande que pour envoyer, publier, supprimer ou payer. Mia ne
saisit jamais de mot de passe. À activer dans Réglages → Fonctions.

S'il lui manque un site ou un outil pour finir votre demande, elle peut aussi vous le **proposer dans le chat** : vous
autorisez ou refusez, pour la conversation en cours (option expérimentale, au même endroit).

Une commande à lancer vite ? Tapez `!git status` dans la saisie : elle s'exécute sur votre ordinateur sans passer par le
modèle, et sa sortie s'affiche dans la conversation (option, au même endroit).

### Créer des pages
![Galerie « Mes pages » : pages créées par Mia](docs/pages.png)

Demandez « fais-moi une page avec… » : Mia crée une page web autonome (liste à cocher, tableau comparatif,
tableau de bord), rangée dans « Mes pages », que vous pouvez faire retoucher, télécharger ou partager.

### Suivre sa consommation
La page « Consommation » montre vos tokens par jour, mois ou trimestre : quelle fonction, quel modèle et quelle
conversation consomment, ce que le modèle relit à chaque appel, et des pistes pour réduire.

### Savoir ce qui marche
« État de Mia », en tête des réglages, vérifie en quelques secondes les outils de Mia, l'agent et ses connecteurs, la
synchronisation et, si vous utilisez Outlook et Teams, l'accès qui sert et une vraie lecture en arrière-plan, sans rien modifier. Le rapport à copier ne
contient ni nom ni texte de vos pages.

### Partager avec son équipe ou ses amis
Skills, pages et apps se partagent dans des **catalogues** : des dépôts GitHub ou GitLab, d'entreprise ou
perso. « Partager » (avec descriptif et captures) ouvre une pull request ; chaque élément a sa fiche ; le catalogue filtre par métier et par tag, installe en un clic et propose
les nouvelles versions avec leur changelog. Modifié des deux côtés ? Gardez la vôtre, prenez la leur ou
laissez Mia fusionner.

### Enregistrer et transcrire vos réunions
![Enregistreur de réunion avec les participants](docs/recorder.png)

Mia enregistre une réunion (micro et, au besoin, le son d'un onglet Teams ou Meet), la transcrit **sur
votre ordinateur** (NVIDIA Parakeet ou Canary, aucun son ne part sur Internet) et reconnaît qui parle
d'après les voix apprises. Un lexique corrige vos noms et acronymes mal entendus. Le compte rendu se rédige
ensuite dans le chat, et se publie sur Confluence ou Notion après votre validation. Posez vos questions sur
vos réunions passées : Mia cherche dans les transcriptions et les comptes rendus, ou ouvrez un chat sur une
réunion précise (« Discuter de cette réunion », ou `@` dans le chat). Pendant la réunion, si vous l'activez pour
cette transcription, dites « Mia, cherche… », ou laissez-la proposer des recherches.

### Modules pour le travail (facultatifs)
<img src="docs/settings.png" alt="Réglages : fonctions et services" width="400" align="right">

Sans rien cocher, Mia reste un assistant de navigation simple. Selon vos besoins :

- **Liste de tâches** : to-do alimentée depuis le chat, vos réunions (« Mia, rappelle-moi de… ») et les outils que vous
  choisissez dans chaque profil (Outlook, Teams, Jira ; Gmail, Google Tasks, WhatsApp…), avec priorités, tâches en cours et « Traiter avec Mia ».
  Les tâches pressantes se cochent depuis l'onglet de Mia, avec une note sur ce que vous en avez tiré ; « rappelle-moi demain
  à 14 h de… » crée un rappel dans votre agenda, qui prévient aussi sur le téléphone.
- **Services** : Jira (création de tickets validée), Confluence, Outlook et Teams, GitLab, Tempo, BigQuery,
  Datadog.
- **Connecteurs MCP** avec la CLI Copilot ou Claude Code : Work IQ (Microsoft 365), Atlassian, Notion,
  Google Workspace…

Toute écriture vers un service (ticket, page, publication) vous est soumise avant d'être faite.

<br clear="right">

![Liste de tâches de Mia](docs/todo.png)

### Préparer vos réunions
![Mes réunions, vue jour par jour : les réunions du jour, la prochaine avec sa fiche prête](docs/dashboard.png)

« Mes réunions » (en fil ou jour par jour) lit votre agenda (Microsoft 365, Work IQ, Google Agenda ou votre onglet Outlook) et, quelques
minutes avant chaque réunion, prépare sa fiche : objectif, ce qu'on sait déjà (comptes rendus, tickets,
messages), participants et points à aborder. Un clic lance l'enregistrement avec les bons participants.

![Fiche de préparation d'une réunion : objectif, ce qu'on sait déjà, points à aborder](docs/meeting-prep.png)

### Suivre vos sujets (expérimental)
![Mes sujets : une ligne par sujet, son étape, et qui vous attend](docs/topics.png)

Donnez un nom : Mia suit où en est le sujet d'après vos réunions, pages, messages et tickets. Une ligne par sujet, ses étapes à
lui (un développement, un voyage ou un achat n'ont pas les mêmes) et une seule alerte : quelqu'un vous attend, ou c'est bloqué. Un clic
ouvre sa conversation pour tout le reste. Au travail ou dans un profil personnel. À activer dans Réglages → Fonctions.

### Et aussi
- **Réponses en images** : graphiques, schémas, extrait exact d'une page ou d'un document, capture d'un tableau ; et, avec
  une clé Gemini ou OpenAI, images à la demande.
- **Lieux sur une carte** : adresses, commerces, étapes d'un trajet placés sur une carte dans la réponse (OpenStreetMap,
  ou Google Maps avec votre clé).
- **Réponses sur lesquelles on agit** : choix à cliquer quand il manque une précision, brouillon de mail ou de message à
  corriger sur place, liste d'actions (to-do, ticket), créneaux de réunion, tri des messages
  reçus, carte de ticket Jira et minuteur dont le temps se saisit dans Tempo.
- **Temps du jour** (à activer) : chaque soir, Mia reconstitue votre journée et prépare la saisie Tempo, à corriger et à valider.
- **Repères dans l'en-tête** (à activer) : heure, date, numéro de semaine, sprint en cours et son thème lus dans Jira.
- **Tableaux à explorer** : trier par colonne, filtrer, exporter en CSV, sans rien redemander au modèle.
- **Écrire un document à deux** (expérimental) : une réponse devient un document que vous corrigez et complétez, et que Mia
  modifie sur place quand vous le demandez, avec ses versions.
- **Travailler dans la réponse** : cocher les étapes que Mia vous donne, remplir son tableau de suivi (un clic passe un
  statut à OK ou KO) puis lui demander de le reporter dans Confluence ou Jira, corriger son texte comme dans un document,
  en mettre un passage en couleur pour lui dire quoi en faire.
- **Tout en conversation** (à activer) : un clic sur un lien, une tâche ou une réunion ouvre une conversation à son
  sujet, nourrie de son contenu, au lieu de l'élément.
- **Réglages depuis le chat** : « active le suivi de sujets », « mets le chat en large », « dictée en français » ; Mia
  montre le changement et attend votre validation. Synchronisation, jetons et autorisations de l'agent restent dans les réglages.
- **Dicter** au lieu de taper : le micro de la barre de saisie transcrit sur votre ordinateur.
- **Favoris et suggestions** façon Dia : quelques lettres dans le champ de Mia ouvrent le bon favori ou le bon
  site, sans appel au modèle.
- **Lecture à voix haute** des réponses, avec une voix locale.
- **Traduire la page** en place, selon le contexte plutôt que mot à mot.
- **Applications locales** (à activer), plus riches que les pages.
- **Développer avec Mia** (expérimental), Android et iOS, sans ouvrir d'IDE : ouvrez un dépôt git dans une conversation ; Mia vérifie votre poste, cherche le problème et
  propose un changement à la fois, montré en couleurs, que vous appliquez, discutez ou refusez ; elle compile, teste, lit les journaux,
  filme l'écran de l'appareil, puis prépare commit, envoi et merge request.
- **Expérimental** (à activer) : routines planifiées, surveillance d'une page.

### Mia sur le téléphone
Mia ne s'installe pas sur un téléphone, mais elle peut tourner sur une machine Linux (un Codespace GitHub, un
mini-serveur) et s'afficher dessus : `node native/remote/server.mjs`, un QR code à scanner, une adresse protégée par
une clé. Le chat continue téléphone verrouillé, une notification prévient quand la réponse est prête, le micro dicte.
Un Codespace endormi ? Ouvrir Mia le réveille, puis le chat s'affiche (avec un jeton GitHub gardé sur le téléphone).
Elle se met à jour d'un bouton, sans terminal. Voir le [guide](docs/GUIDE.md#mia-sur-le-téléphone-mia-à-distance).

### Retrouver Mia sur vos autres ordinateurs
Synchronisation facultative dans **votre dépôt GitHub privé** : conversations, pages, skills, mémoire,
réglages, favoris, transcriptions et comptes rendus (en Markdown, lisibles depuis votre mobile) ; en option, l'agenda de la semaine
et les fiches de préparation, pour préparer vos réunions depuis un autre appareil. À
l'installation, Mia propose de restaurer vos réglages depuis ce dépôt. Les jetons, clés d'API et empreintes
vocales n'y vont que si vous le cochez.

## Installation

### Chrome et navigateurs Chromium (Edge, Brave, Arc, Dia)

<img src="docs/welcome.png" alt="Assistant de configuration au premier lancement" width="360" align="right">

1. Téléchargez `mia-x.y.z.zip` depuis la [dernière version](https://github.com/ghostwan/Mia/releases/latest)
   et décompressez-le dans un dossier qui ne bougera plus (par exemple `~/Applications/Mia`).
2. Ouvrez `chrome://extensions` et activez le **mode développeur** (en haut à droite).
3. Cliquez sur **Charger l'extension non empaquetée** et choisissez le dossier `Mia`.
4. L'**assistant de configuration** s'ouvre : choisissez votre modèle d'IA, les fonctions utiles et,
   si vous le souhaitez, la synchronisation.
5. Pour GitHub Copilot ou Claude Code, l'assistant vous fait télécharger les **outils de Mia** :
   - **macOS** : ouvrez `Mia-Outils-macOS.pkg`. Le paquet n'est pas encore signé : si macOS le bloque,
     Réglages Système → Confidentialité et sécurité → « Ouvrir quand même ».
   - **Windows** : ouvrez `Mia-Outils-Windows.exe`. Il n'est pas encore signé : si Windows affiche « Windows a
     protégé votre ordinateur », cliquez sur « Informations complémentaires » puis « Exécuter quand même ».
     Désinstallation : Paramètres → Applications → « Outils de Mia ».
   - **Linux** : `sh mia-outils-linux.run` dans un terminal.

   L'installateur vous demande quels modèles installer (GitHub Copilot, Claude Code, ou les deux) et, en
   option, la transcription locale des réunions (environ 1 Go). Il installe ce qui manque dans votre dossier
   personnel (Node.js, CLI Copilot, Claude Code), sans droit administrateur, puis propose de vous connecter.
   Revenez dans l'assistant et cliquez sur **Vérifier**.

**Mise à jour** : remplacez le contenu du dossier `Mia` par la nouvelle version, puis cliquez sur ↻ dans
`chrome://extensions`. Vos données sont conservées (elles sont liées à l'extension, pas au dossier).

**Pourquoi pas un fichier `.crx` à double-cliquer ?** Chrome refuse d'installer une extension empaquetée
qui ne vient pas du Chrome Web Store (sauf sur les postes gérés par une stratégie d'entreprise). Le dossier
décompressé en mode développeur est la seule voie hors Store.

<br clear="right">

#### Depuis le code source (sans passer par le zip)

Pour suivre la dernière version du code, ou y contribuer :

1. Clonez le dépôt : `git clone https://github.com/ghostwan/Mia.git` (dans un dossier qui ne bougera plus).
2. Dans `chrome://extensions`, mode développeur, **Charger l'extension non empaquetée** et choisissez le dossier
   du dépôt (celui qui contient `manifest.json`).
3. Outils pour GitHub Copilot ou Claude Code, depuis le dossier du dépôt : `sh native/install.sh` (ajoutez
   `--transcription` pour la transcription locale ; Windows :
   `powershell -ExecutionPolicy Bypass -File native\install.ps1 [-Transcription]`). Il faut **Node.js 18+**, la **CLI Copilot** ou **Claude Code** déjà installés et connectés,
   et [uv](https://docs.astral.sh/uv/) pour la transcription.
4. **Mise à jour** : `git pull`. L'icône de Mia affiche alors « MAJ » : clic droit sur l'icône → **Recharger Mia**.

L'extension a le même identifiant (`miaaejifbjokdhceagmhfddbdpnogpop`) qu'elle vienne du zip ou du dépôt : vos
données la suivent. Chargez l'une **ou** l'autre, pas les deux. Ne retirez pas l'ancienne copie de
`chrome://extensions` pour en changer, cela effacerait vos données : remplacez plutôt le contenu de son dossier,
puis cliquez sur ↻.

### Firefox (bêta)

1. Téléchargez `mia-x.y.z.xpi` depuis la [dernière version](https://github.com/ghostwan/Mia/releases/latest).
2. Dans Firefox, ouvrez `about:addons`, cliquez sur la roue dentée → **Installer un module depuis un fichier**,
   puis choisissez le fichier `.xpi`.
3. Pour GitHub Copilot ou Claude Code, installez les **outils de Mia** comme pour Chrome (étape 5 de la section Chrome) :
   ils se déclarent aussi auprès de Firefox s'il est installé.

L'extension est signée par Mozilla (distribution hors catalogue) : Firefox la garde et **se met à jour tout
seul** à chaque nouvelle version. Mia s'ouvre dans la barre latérale de Firefox, à gauche par défaut : clic droit
sur la barre latérale → **Déplacer la barre latérale à droite**.

Ce qui diffère de Chrome :

| | Chrome | Firefox |
|---|---|---|
| Panneau | À droite, propre à chaque onglet | Barre latérale de Firefox, une par fenêtre |
| Raccourcis sur Mac | ⌘E ouvre Mia, ⌘⇧E en pleine page… | ⌥M ouvre Mia, ⌥⇧M en pleine page… (Firefox se réserve ceux de Chrome ; Windows et Linux : identiques, Alt+M…) |
| Pages créées par Mia | Interactives | Interactives avec les outils de Mia, statiques sans eux |
| Icônes des sites dans les suggestions | Oui | Non |
| Mise à jour | Remplacer le dossier | Automatique |

Le reste est identique : vos réglages et votre historique se retrouvent d'un navigateur à l'autre par la
synchronisation GitHub. Encore jamais essayés dans Firefox : transcription des réunions, connexions aux comptes
(Google…) et plusieurs fenêtres ; signalez ce qui coince.

### Modèles d'IA

| Choix | Ce qu'il faut |
|---|---|
| **GitHub Copilot** (recommandé) | Un abonnement Copilot et les outils de Mia (CLI Copilot) |
| **Claude Code** | Un abonnement Claude Pro/Max (ou une clé) et les outils de Mia, qui installent Claude Code si besoin |
| **API Claude** | Une clé de la Console Claude (facturée à l'usage) |
| **GitHub Models** | Un jeton GitHub avec la permission « Models : lecture » |
| **Gratuit ou compatible OpenAI** | Une clé gratuite Gemini, OpenRouter, Groq ou Mistral (préréglés), Ollama en local, une passerelle d'entreprise… |

## Confidentialité

- Le contenu d'une page n'est lu qu'au moment où vous envoyez un message, et n'est transmis qu'au
  fournisseur de modèles que vous avez choisi.
- Le son des réunions est transcrit sur votre ordinateur et effacé ensuite ; seul le texte peut être
  envoyé au modèle pour rédiger un compte rendu.
- Conversations, mémoire, skills, jetons et empreintes vocales restent sur l'ordinateur, sauf si vous
  activez la synchronisation (jetons et voix exclus par défaut).
- Mia demande l'accès à tous les sites : c'est ce qui lui permet de lire l'onglet que vous lui citez.
- Le texte des pages est traité comme une donnée, jamais comme une consigne. Après la lecture d'une page ou d'un mail
  d'inconnu, Mia vous montre l'adresse qu'elle veut ouvrir ou la routine qu'elle veut créer : un texte piégé ne la détourne pas en silence.
- Toute écriture vers un service passe par votre validation ; les clics dans un site aussi, sauf si vous lui confiez l'onglet.

## Navigateurs

Mia fonctionne dans Chrome et les navigateurs basés sur Chromium (Edge, Brave, Arc, Dia), sur macOS,
Windows et Linux, et dans **Firefox** en bêta ([installation et différences](#firefox-bêta)). **Safari n'est pas pris en charge** : une extension Safari doit être livrée dans une application
signée par Apple, et Safari n'a ni panneau latéral pour les extensions, ni accès libre aux outils de
l'ordinateur (CLI Copilot, transcription), ni l'API de connexion aux comptes de Chrome. Un portage
donnerait une version très réduite ; sur Mac, utilisez Mia dans Chrome à côté de Safari.

La prise en charge de Windows est récente : n'hésitez pas à signaler ce qui coince.

## Contribuer

Les propositions sont les bienvenues (issues et pull requests). Seul le mainteneur pousse sur `master` : travaillez
sur une branche de votre fork, puis ouvrez une pull request. Claude Code, GitHub Copilot et l'auto-amélioration de
Mia le font d'eux-mêmes (règle de `CLAUDE.md`), sans vous bloquer : votre copie tourne sur votre branche. Avant de coder :

- [`CLAUDE.md`](CLAUDE.md) : conventions du projet (JavaScript natif sans build ni dépendance, interface et
  messages en français, données des utilisateurs à préserver, écritures externes toujours validées) ; lu aussi
  par Claude Code et GitHub Copilot.
- [`PASSATION.md`](PASSATION.md) : carte du code, ce qui n'a jamais été vérifié en réel, décisions prises.
- [`docs/GUIDE.md`](docs/GUIDE.md) : chaque fonction côté utilisateur, en détail.
- Tests : `cd tests && npm install && npx playwright install chromium && npm test` (détails dans
  [`tests/README.md`](tests/README.md)). Ajoutez un scénario pour toute nouvelle fonction.

---

Les nouveautés de chaque version sont dans les [notes de version](https://github.com/ghostwan/Mia/releases)
et dans Mia (clic sur le numéro de version dans les réglages). Après chaque nouvelle version, une page « Quoi de
neuf » en présente les points forts et permet d'activer sur place une fonction présentée ; ouverte depuis l'onglet de
Mia, elle remonte version par version jusqu'à la première.

Mia est distribuée sous la [licence Apache 2.0](LICENSE).
