# ✦ Mia

Extension Chrome qui apporte au navigateur les fonctions d'IA du navigateur Dia
(discuter avec ses onglets, skills, mémoire, aide à l'écriture), en s'appuyant sur
**votre abonnement GitHub Copilot** (Individuel, Business ou Enterprise).

Aucune étape de build, aucune dépendance : JavaScript natif, Manifest V3.

## Installation

1. Ouvrir `chrome://extensions`, activer le **mode développeur**.
2. **Charger l'extension non empaquetée** → choisir ce dossier.
3. L'accueil de Mia s'ouvre : il guide le choix du modèle (**Copilot CLI**, Claude Code ou un autre fournisseur)
   et donne la commande qui installe l'hôte natif (voir *Copilot CLI* plus bas).
4. Ouvrir Mia avec l'icône de la barre d'outils ou `Alt+M` (`⌘E` sur Mac, modifiable dans
   `chrome://extensions/shortcuts`).

**Mises à jour automatiques d'une copie du dépôt** : tous les quarts d'heure, et au réveil de l'ordinateur, Mia récupère
les nouveaux commits de la branche suivie (`git fetch`, par l'hôte natif). S'il y a un nouveau build, une notification,
le badge « MAJ » de l'icône et un repère « MAJ » dans le panneau l'annoncent. Un clic montre ce qu'il apporte ;
« Mettre à jour et recharger » avance la copie (avance rapide seulement), recharge Mia et ouvre la liste de ce qu'il y a
à tester. Les fichiers du dossier ne changent qu'à ce clic. Une copie qui contient des modifications ou des commits non
poussés n'est jamais touchée : Mia dit pourquoi la mise à jour attend. Pendant l'enregistrement d'une réunion, elle
attend aussi. Réglages → Personnalisation : case pour couper la vérification, et « Vérifier maintenant ». Une nouveauté
de l'hôte natif lui-même est prise en compte aussitôt, puisqu'il tourne depuis ce dossier.

**Mettre à jour à la main** : après un `git pull`, l'icône de Mia porte le badge « MAJ »
(le `manifest.json` du dossier annonce une autre version que celle qui tourne ; relu chaque minute et à chaque
clic sur l'icône). Clic droit sur l'icône → **Recharger Mia** (aussi sans badge). Le rechargement coupe la
réponse en cours (ce qui est déjà écrit est gardé) ; les onglets de Mia (conversations, to-do, tableau de bord…) se
rouvrent au même endroit, le panneau latéral est à rouvrir. Le bouton ↻ de `chrome://extensions`, lui, ferme les
onglets de Mia sans les rouvrir. Le rechargement ne vaut que pour le profil Chrome courant. Menu et badge
n'existent pas dans le zip publié.

Mia a le même identifiant (`miaaejifbjokdhceagmhfddbdpnogpop`) quel que soit son dossier, dépôt comme zip publié :
ses raccourcis clavier, synchronisés par Chrome, restent valables d'un ordinateur à l'autre. Les deux ne
s'installent donc pas dans le même profil. **Copie du dépôt chargée avant la 1.133** (identifiant tiré du
chemin) : après le `git pull`, chargez de nouveau le dossier (*Charger l'extension non empaquetée*), quittez
Chrome, lancez `node native/migrate-id.mjs` (données, raccourcis et hôte natif repris pour tous les profils, ancienne
entrée retirée, sauvegarde dans `~/.mia/migration-id-…`), puis relancez Chrome. Migration faite avec une version
du script qui laissait l'ancienne entrée (Mia disparaît à la réouverture d'un profil) : Chrome fermé,
`node native/migrate-id.mjs --remove-old`.

**Mia s'améliore elle-même** (expérimental, mode développement, Copilot CLI ou Claude Code) : Réglages → Modèle,
cochez « Mia s'améliore elle-même » ; le dossier du dépôt est retrouvé par l'hôte natif sur chaque ordinateur, sans être
enregistré ni synchronisé. Si l'hôte est installé depuis un autre dossier, indiquez-le : il reste sur cet ordinateur. Demandez ensuite dans n'importe quelle conversation
« corrige ça sur Mia », « ajoute à Mia… », « supprime ce bouton de Mia » : l'agent reçoit l'accès au dépôt (en
plus de son dossier de travail), le terminal et l'écriture de fichiers, lit `CLAUDE.md`, modifie le code en
suivant ses règles (tests, version, changelog, commit), puis propose de recharger Mia. Chaque commande et chaque
écriture vous sont soumises (sauf « tout autoriser »). Pas de skill à créer : la consigne est ajoutée au prompt
de tous les profils où la case est cochée. Ignorée dans le zip publié, même reçue par la synchronisation.

## Distribuer Mia (sans le Chrome Web Store)

**Release officielle, à la demande seulement** : sur GitHub, Actions → « Release officielle » → *Run workflow*
(branche `master`). Elle publie la version `vX.Y.Z` du manifeste (refusée si elle existe déjà) dans les
releases de ce dépôt, puis refait les captures du README (`docs/`). Le zip pointe vers ces releases pour
télécharger les outils. Contenu :

- `mia-X.Y.Z.zip` : l'extension, avec un **identifiant fixe** (`miaaejifbjokdhceagmhfddbdpnogpop`, clé publique
  `release/manifest-key.txt`) : dossier déplaçable sans perdre ses données, même identifiant sur tous les ordinateurs.
- `Mia-Outils-macOS.pkg` et `mia-outils-linux.run` : les **outils de Mia** sans terminal à préparer. Ils
  installent, dans le dossier de l'utilisateur et sans droits administrateur pour Linux : l'hôte natif, Node.js 22
  et la CLI GitHub Copilot s'ils manquent (pas de CLI Copilot si seul Claude Code est installé), puis proposent
  `copilot login`. **Transcription locale** : l'installateur demande s'il faut l'ajouter (fenêtre sur macOS,
  question dans le terminal sous Linux) ; oui = `uv` (Python récent) si besoin, environnement Python et
  téléchargement du modèle Parakeet (environ 1 Go) ; si elle échoue (réseau, proxy…), le reste s'installe quand même et l'installateur en donne la raison. Pour l'ajouter plus tard, relancer l'installateur et
  répondre oui ; les réglages (onglet Transcription) et l'enregistreur de la version distribuée y renvoient. Paquet macOS non signé tant qu'aucun certificat « Developer ID Installer » n'est fourni
  (secrets de l'action) : macOS demande alors « Ouvrir quand même » dans Réglages Système → Confidentialité et sécurité.

Les versions intermédiaires (commits de `master`) ne sont pas publiées. Pour un zip local : `sh release/build.sh`
(et `sh release/installer/build-linux.sh`). Chaque profil Chrome garde ses propres données.

**Installer Mia (collègue, macOS ou Linux)** : télécharger le zip de la dernière version, le décompresser
dans un dossier qui ne bougera plus, `chrome://extensions` → mode développeur → *Charger l'extension non
empaquetée* → dossier `Mia`. L'**assistant de configuration** s'ouvre : première question « Avez-vous déjà un dépôt Mia avec vos réglages ? » (dépôt
GitHub privé : si Mia est déjà configurée ailleurs, ses réglages sont restaurés et les étapes
suivantes sautées, sauf l'installation des outils pour la CLI), puis modèle d'IA (CLI Copilot, Claude Code,
API Claude, GitHub Models ou compatible OpenAI ; pour les deux premiers, le lien de téléchargement des outils ;
bouton *Vérifier*) et fonctions. Il se
relance depuis Réglages → Modèle. Mise à jour : remplacer le contenu du dossier, puis recharger l'extension.

Une copie du dépôt chargée telle quelle (développement) garde son propre identifiant et le script
`native/install.sh`. Sur un même Mac, utiliser l'un ou l'autre pour l'hôte natif : le dernier installé sert
les deux extensions.

## Navigateurs pris en charge (et pourquoi pas Safari)

Mia fonctionne dans **Google Chrome** et les navigateurs construits sur Chromium : Microsoft Edge, Brave, Arc,
Dia. L'installateur des outils et `native/install.sh` les enregistrent tous (macOS et Linux). Seul Chrome est
vérifié par les tests automatiques ; les autres partagent le même moteur et les mêmes API.

**Firefox (bêta)** : installation par le fichier `mia-x.y.z.xpi` de la release (`about:addons` → roue dentée →
*Installer un module depuis un fichier*). Le fichier est signé par Mozilla (distribution hors catalogue) : Firefox
garde Mia au redémarrage et la met à jour tout seul. Les outils de Mia se déclarent aussi auprès de Firefox.
Différences avec Chrome :
- Mia s'ouvre dans la barre latérale de Firefox, une par fenêtre (et non propre à chaque onglet), à gauche par
  défaut : clic droit sur la barre → *Déplacer la barre latérale à droite* ;
- raccourcis en `⌥` sur Mac (`⌥M` ouvre Mia, `⌥⇧M` en pleine page, `⌥⇧C` copie l'adresse, `⌥⇧Y` les to-do),
  Firefox gardant ⌘E et ⌘⇧C ; *Modifier les raccourcis* ouvre la page des raccourcis de Firefox ;
- les pages créées par Mia ne sont interactives qu'avec les outils de Mia installés (statiques sinon) ;
- pas d'icône des sites dans les suggestions ;
- nouvel onglet : Mia remplace la page de Firefox quand le réglage est coché (elle peut s'afficher un instant),
  la saisie de Mia prête à écrire.

**Safari n'est pas pris en charge**, et le rendre compatible serait un chantier à part entière, pour une
version dégradée.

### Pourquoi c'est difficile

- **Distribution** : une extension Safari ne s'installe pas depuis un dossier. Elle est livrée dans une
  application macOS, générée avec Xcode, qui doit être signée et notarisée par Apple (programme Apple
  Developer, 99 $ par an) ou passer par l'App Store. Sans signature, il faut réactiver « Autoriser les
  extensions non signées » dans Safari à chaque lancement.
- **Pas de panneau latéral** : Mia vit dans le panneau latéral de Chrome, lié à chaque onglet. Safari n'offre
  pas d'équivalent aux extensions : Mia s'ouvrirait dans une fenêtre à part ou en pleine page.
- **Pas d'accès aux outils de l'ordinateur** : dans Chrome, Mia parle à un petit programme local (l'« hôte
  natif ») qui lance la CLI GitHub Copilot ou Claude Code, la transcription des réunions et git. Safari ne
  laisse une extension parler qu'à l'application qui la contient. Il faudrait écrire un relais en Swift dans
  cette application, et le bac à sable imposé par Apple risque de l'empêcher de joindre ces outils.
- **Connexions aux comptes** : Safari n'a pas l'API de connexion de Chrome (`identity`). La connexion à
  Microsoft 365 devrait passer par un onglet dont on capte le retour, comme Apple
  le recommande.
- **API absentes ou différentes** : document hors écran (copie dans le presse-papiers), et à vérifier une à une :
  historique de navigation, notifications, recherche depuis la barre d'adresse (`mia` + espace), favicons,
  favoris, page Nouvel onglet, modification d'en-têtes réseau, accès au micro et à l'audio d'un onglet depuis
  l'extension.
- **Tests** : les tests automatiques de Mia pilotent Chromium ; ils ne savent pas charger une extension dans
  Safari. Tout serait à vérifier à la main.

### Ce qu'il faudrait faire

1. Convertir Mia avec l'outil d'Apple (`xcrun safari-web-extension-converter`), qui génère le projet Xcode et
   liste les clés du manifeste non prises en charge.
2. Ajouter dans Mia une couche qui détecte ce que le navigateur sait faire, sans rien changer pour Chrome.
3. Ouvrir Mia en fenêtre ou en pleine page à la place du panneau latéral.
4. Faire les connexions (Microsoft 365) dans un onglet.
5. Écrire le relais natif en Swift vers l'hôte de Mia, puis le faire accepter par le bac à sable de macOS.
6. Signer, notariser et publier l'application, à chaque version.

### Ce qui ne marcherait pas, ou moins bien

- Pas de panneau latéral par onglet : Mia dans une fenêtre séparée ou un onglet.
- Sans le relais natif (étape 5) : ni CLI Copilot, ni Claude Code, ni connecteurs MCP (Work IQ, Atlassian,
  Notion…), ni transcription locale des réunions, ni dépôts git. Restent les modèles par clé d'API (API Claude,
  GitHub Models, compatible OpenAI).
- Probablement : raccourci `mia` dans la barre d'adresse, page Nouvel onglet de Mia, suggestions tirées de
  l'historique et des favoris, notifications (brief, réunions), enregistreur de réunion.

En pratique, sur Mac, le plus simple est d'utiliser Mia dans Chrome, Edge, Brave, Arc ou Dia, à côté de Safari.

## Deux chats

- **Cette page** — une conversation par onglet, avec la page pour contexte. Elle suit l'onglet,
  et vous la retrouvez en y revenant ou en rouvrant la même URL plus tard.
  C'est toujours le mode d'ouverture du panneau (`⌘E` / `Alt+M`). Avec la **vue scindée** de Chrome,
  les deux pages affichées côte à côte sont jointes (puces ◫) et partagent une seule conversation.
- **Global** — le modèle cherche lui-même l'information : onglets ouverts, historique,
  conversations Mia précédentes, Jira, Confluence, Outlook, Teams. Il enchaîne plusieurs
  recherches, lit les résultats utiles et cite ses sources. **Panneau étroit** : pas de défilement horizontal ; les icônes du haut qui ne tiennent plus passent dans le
  menu « Autres actions » (»).
  **Panneau par onglet**, comme dans Dia : il ne s'ouvre que sur l'onglet où on clique sur l'icône Mia, et
  revient quand on retourne sur cet onglet ; les autres onglets, nouveaux compris, restent sans panneau.
  Disponible aussi en pleine page (⤢, qui reprend la conversation affichée ;
  `⌘⇧E` / `Alt+Shift+M`, ou chaque nouvel onglet `⌘T` — désactivable dans les réglages ;
  l'onglet prend le sujet de la conversation ouverte ; pour distinguer plusieurs onglets Mia, le menu ⋯ de la conversation
  donne à son icône une couleur et un symbole à la place de l'étoile de Mia (cœur, éclair, livre, fusée… ; visibles dans
  l'onglet, l'en-tête et l'historique), qui la suivent et se synchronisent. **Décrire une icône…**, dans ce même menu, fait
  dessiner le symbole par le modèle du chat à partir de quelques mots (« une fusée qui décolle ») : aperçu à la taille de
  l'onglet, puis *Adopter*, *Régénérer* ou *Annuler*. Le dessin peut être au trait ou plein (« une pomme pleine ») ; le modèle
  regarde l'image obtenue et la corrige au besoin (vous pouvez adopter sans attendre). Une couleur nommée dans la description
  (« sur fond noir ») ne sert que si vous n'en avez pas déjà choisi une (« donne à cette conversation une icône de bateau » dans le chat montre
  le même aperçu). Un dessin inutilisable est refusé et l'icône actuelle gardée ; l'icône dessinée reste dans le menu si
  vous essayez un autre symbole. Les seize dernières icônes dessinées, même non adoptées, restent proposées sous la description
  (*Récentes*) : un clic en reprend une, avec sa couleur, pour une conversation ou un onglet, sans nouveau dessin. Elles sont
  gardées sur cet ordinateur seulement. **N'importe quel onglet** aussi : clic droit sur la page → *Changer l'icône de cet onglet…*, ou
  dans le chat (« mets une fusée sur l'onglet Jira », « rends-lui son icône ») ; pour cette page, ou *Tout le site*. « Renomme cet
  onglet Budget » change son titre pour cette page (« rends-lui son titre » l'annule), et « appelle cette conversation… » renomme la
  conversation. Limites : pages internes de Chrome exclues, et un site qui interdit les images intégrées garde son icône si les outils de Mia (hôte natif) ne sont pas
  installés (avec eux, l'image est écrite dans le dossier de Mia, `icons/onglets/`, et s'affiche) ; la couleur du chat lui-même, la même pour
  toutes les conversations, se choisit dans *Réglages → Personnalisation → Couleur des conversations*) et depuis la barre d'adresse (`mia` + espace + question). En pleine page, des boutons de raccourci
  vers la **To-do**, **Mes réunions** ou la page d'**enregistrement** des réunions peuvent s'afficher au-dessus du chat :
  case « Raccourci sur le chat du nouvel onglet » sous chaque fonction activée (Réglages, onglet Transcription pour
  l'enregistrement ; décochée par défaut). Vos **applications locales** y ont aussi leur bouton, app par app (voir
  « Applications locales »).
  La largeur du chat en pleine page se choisit dans Réglages → Personnalisation (étroite, normale, large,
  toute la fenêtre) ; une languette cachée à gauche de la zone de saisie (elle apparaît au survol) la remonte ou la descend par glisser
  (double-clic : position par défaut).

**Copier l'adresse de l'onglet** : `⌘⇧C` (Mac) ou `Ctrl+Shift+C`, comme dans Dia ; une bulle « Lien copié »
le confirme. Sur Mac, ce raccourci passe avant l'inspecteur des DevTools de Chrome tant qu'ils sont fermés ;
il se change dans `chrome://extensions/shortcuts`.

**Raccourcis perdus** : Chrome efface les raccourcis de Mia quand elle est réinstallée (dossier retiré puis rechargé), et
une extension ne peut pas les reposer elle-même. Mia retient ceux qu'elle a vus : s'il en manque un (ou si aucun raccourci
n'ouvre Mia), l'icône porte un badge « ! » et *Réglages → Personnalisation* les liste avec un lien pour les rétablir
(« Ignorer » fait taire l'alerte).

Les outils de recherche sont aussi disponibles dans le chat « Cette page » quand la page ne suffit pas.

**Copier dans le presse-papiers** : demandez-le simplement (« copie-moi le compte rendu »). Mia le copie mis en
forme pour Teams et Outlook (titres, gras, listes, tableaux, liens ; Markdown en texte brut pour les autres
éditeurs), ou en Markdown si vous le précisez, et le confirme en une phrase.

**Corriger une réponse** : cliquez dans son texte (paragraphe, titre, élément de liste) et tapez, ou double-cliquez sur un mot pour le
remplacer. Entrée ou un clic ailleurs garde, Échap annule, `⌘Z` / `Ctrl+Z` annule la dernière correction, même une fois gardée
(tant que le chat reste ouvert). La mise en forme et les liens ne bougent pas ; le code ne se modifie pas, et les cellules
de tableau ont leur propre saisie (ci-dessous). La correction est gardée avec la conversation (et synchronisée), reprise par **Copier**, et signalée à Mia avec
votre message suivant.

**Mettre en forme et annoter une réponse** : sélectionnez un passage, sur une ou plusieurs lignes ; la barre propose **gras**, *italique*, souligné et
**couleur** (rouge, orange, vert, bleu, violet, gris, ou sans couleur). `⌘B`, `⌘I`, `⌘U` (`Ctrl` sous Windows et Linux) font de même ; recliquer
retire, `⌘Z` / `Ctrl+Z` annule. Vos annotations restent dans la conversation (synchronisée) et suivent **Copier** vers Teams, Outlook ou Word.
Les tableaux et les blocs de code ne se mettent pas en forme.

Mia connaît vos couleurs dès votre message suivant : « ne reporte pas dans le doc les parties en rouge », « détaille ce qui est en bleu ». Avant de
publier un texte qui a des couleurs, elle montre toujours la carte de validation : vérifiez-y que rien de trop ne part. Sans consigne, elle garde la
mise en forme si la destination la permet ; par un connecteur (Notion, Atlassian), la couleur peut se perdre.

D'une correction de texte, Mia tire aussi ce qu'il faut pour ne pas refaire l'erreur, sans question ; une ligne au-dessus de la saisie le dit, et `⌘Z` l'annule avec la
correction. Un court appel au modèle tranche, avec la phrase et le passage de la transcription :
- **mal écrit ou mal entendu** (« Mael » → « Maelle ») : ajouté au *lexique de transcription*, donc corrigé dans toutes les transcriptions. Une
  expression sélectionnée puis réécrite est retenue en entier (« OmniPlus Security » → « Home + Security ») ;
- **mal compris** (« Android » → « iOS », un autre responsable, une autre date) : **précision** gardée avec la réunion dont parle la conversation, relue
  à chaque fois. Sans réunion, ou dans une conversation privée, la correction reste dans la réponse ;
- **reformulé** : la réponse seulement.

Une faute de frappe, un accent ou une casse rétablie n'ont pas besoin du modèle. S'il ne répond pas, rien d'autre n'est retenu. Pour s'en passer : *Réglages →
Personnalisation → Trier avec le modèle ce que Mia retient de mes corrections* (coché par défaut) ; décoché, Mia se fie à la forme du mot et n'ajoute pas de précision.

**Supprimer une puce** : dans une liste, à puces, numérotée ou à cocher, survolez l'élément (ou touchez-le) et cliquez sur la corbeille au bout de la ligne, à droite. Ses
sous-points partent avec lui, et les numéros suivants se resserrent. **Annuler**, au-dessus de la saisie, ou `⌘Z` / `Ctrl+Z` le remet. Utile pour
retirer un point d'un compte rendu avant de le publier : **Oui, publier** vaut pour le texte affiché, sans la puce ; si Mia la remettait, une carte vous le signalerait.

**Supprimer un échange** : survolez l'une de vos questions et cliquez sur la corbeille à gauche de sa bulle (au doigt, elle est toujours
visible). La question et sa réponse quittent la conversation, et Mia ne les relit plus : utile pour écarter une réponse fausse ou hors sujet
qui pesait sur la suite, ou une réponse très longue. Ce qui va partir s'estompe quand vous visez la corbeille. **Annuler**, au-dessus de la
saisie, ou `⌘Z` / `Ctrl+Z` les remet à leur place, épingle et cases comprises. Pas de corbeille pendant que Mia répond. La suppression est
synchronisée ; une conversation dont vous supprimez le dernier échange quitte l'historique. En mode Copilot CLI, Mia ouvre une nouvelle
session au message suivant (l'ancienne gardait l'échange) : ce message met un peu plus de temps à partir. L'échange disparaît de Mia et de
la version courante du dépôt de synchronisation, pas de l'historique git de ce dépôt.

**Répondre sur un passage** : sélectionnez du texte dans une réponse de Mia (un compte rendu à relire, par
exemple) ; **Citer** apparaît. Le passage devient une puce au-dessus de
la saisie, rien n'est encore envoyé : citez-en d'autres, écrivez votre demande, puis envoyez. Mia reçoit votre texte suivi des passages, numérotés s'il y en a
plusieurs. Désactivable dans Réglages → Personnalisation.

**Cocher les cases d'une réponse** : une liste de contrôle ou des étapes données par Mia se cochent dans la
conversation. L'état est gardé avec elle (et synchronisé), repris par **Copier**, et rien n'est envoyé au clic : Mia
apprend ce que vous avez coché ou décoché avec votre message suivant (« que me reste-t-il ? »). Demandez « fais-m'en une
liste à cocher » pour en obtenir une. Ces cases sont propres à la réponse : cocher une tâche ne la termine pas dans la to-do.

**Remplir un tableau** : tout tableau d'une réponse sert de brouillon. Un clic sur un statut (☐) le fait défiler : OK, KO,
à faire. Un clic sur une autre cellule l'ouvre à la saisie : Entrée (ou un clic ailleurs) garde, Échap annule, Tab passe à
la cellule suivante. Pour **supprimer une ligne**, survolez-la (ou touchez-la) et cliquez sur la
corbeille à sa gauche ; **Annuler**, au-dessus de la saisie, ou `⌘Z` / `Ctrl+Z` la remet. L'en-tête et les colonnes ne se modifient pas à la main,
et une ligne s'ajoute en le demandant à Mia. Tout est gardé avec la conversation
(et synchronisé), repris par **Copier**, et signalé à Mia avec votre message suivant. **Reporter…**, sous un tableau
modifié, prépare votre demande : complétez-la avec la destination (lien de la page, ticket…) et envoyez. Mia lit le document,
rattache les lignes, reformule ou traduit vos notes, vous montre les changements et n'écrit qu'après votre accord. Modifier
une page Confluence ou un ticket existant demande un connecteur qui sait le faire (Atlassian, en mode Copilot CLI) ; sans lui, Mia
peut créer une page ou vous donner le texte à coller.

**Épingler une réponse** : l'épingle sous une réponse la garde sous la main pendant que la conversation continue. Une
ligne en haut du fil donne son titre et l'avancement de ses cases ou de ses statuts (« 4 sur 13 », « 6 sur 17, 1 KO ») : un clic y mène, **Revenir** ramène où
vous en étiez, la croix la désépingle (la réponse reste dans la conversation). Quand toutes les cases sont cochées, la
ligne indique « Terminé » et propose de désépingler. Avec plusieurs épingles, la ligne se déplie en liste. L'**Historique**
montre en tête les réponses épinglées de toutes vos conversations (sauf archivées) ; chacune s'ouvre au bon endroit. Les
épingles sont synchronisées avec les conversations. Régénérer une réponse épinglée la remplace, et retire son épingle.

**Question sans réponse** : une question est enregistrée dès son envoi. Panneau fermé ou coupure avant la réponse : à la
réouverture, « Relancer » la reprend. Une réponse interrompue garde ce qui était écrit et dit pourquoi.

**Dicter** : le micro de la barre de saisie transcrit ce que vous dites avec le moteur de transcription de Mia
(local par défaut : le son ne quitte pas l'ordinateur, voir *Transcription locale*). Le texte s'insère au fil
de vos pauses, avec une vaguelette qui montre le niveau du micro ; recliquez pour arrêter, relisez, puis envoyez. Votre lexique de transcription s'y applique.
La dictée a son propre modèle et sa propre langue (Réglages → Transcription, « Dictée dans le chat ») : sans choix, elle suit la combinaison par défaut des réunions, donc le dernier choix fait dans l'enregistreur.
Le moteur se prépare dès le survol du micro et reste prêt entre deux dictées. La première fois, un onglet demande l'accès au micro.

**Liens de vos messages** : une adresse `http(s)` écrite dans un message envoyé est cliquable ; elle ouvre la page dans un onglet.

**Blocs de code** : mots-clés, chaînes, nombres et commentaires sont colorés selon le langage annoncé en tête du bloc
(JavaScript, TypeScript, Kotlin, Java, Python, SQL, shell, JSON, YAML, HTML, CSS…). Un langage inconnu ou un très long
bloc (plus de 50 000 caractères) reste en texte simple. **Copier** prend le code seul.

**Copier une réponse** : le bouton Copier garde la mise en forme (titres, gras, listes, tableaux, liens, code).
Elle se colle telle quelle dans Teams, Outlook, Word, Notion ou Confluence. Dans un éditeur de texte, c'est
le Markdown qui est collé. Un passage sélectionné puis copié (`⌘C` / `Ctrl+C`) garde aussi sa mise en forme, sans
les couleurs de Mia. Deux options, décochées par défaut, se trouvent dans Réglages → Personnalisation :
- **Choisir le format au moment de copier** : le bouton propose alors « Mis en forme » ou « Markdown ».
- **Afficher le temps de réponse** : la durée entre l'envoi de la question et la fin de la réponse s'affiche
  discrètement sous chaque réponse. Le temps passé à valider une écriture n'est pas compté.
- **Afficher les tokens consommés** : à côté, le nombre de tokens de l'échange (entrée + sortie, détail au
  survol), cumulé sur les appels d'outils. N'apparaît que si le fournisseur communique sa consommation.
- **Voir ce que Mia a envoyé au modèle** (expérimental) : un clic sur les tokens d'une réponse ouvre ce qui est
  parti, catégorie par catégorie, chacune dépliable pour le texte exact : consignes, messages (dont la page ou la
  transcription jointe), réponses précédentes, appels d'outils du modèle et leurs résultats, outils proposés, étapes ;
  « Copier en JSON » pour tout récupérer. En tête, deux mesures : « Envoyé par Mia » (estimé sur le texte ; avec une CLI,
  sans ses propres consignes ni outils) et « Rapporté par le modèle » (tous les tours, cache compris), détaillé en
  entrée hors cache, lue en cache (facturée environ dix fois moins cher), mise en cache et sortie. Les 30 dernières réponses seulement, gardées sur cet ordinateur et jamais
  synchronisées. Avec la CLI Copilot : le préambule de session (consignes et historique, à l'ouverture) et le
  message ; les outils propres à la CLI ne passent pas par Mia.

**Repères dans l'en-tête** (Réglages → Personnalisation → *Afficher des repères dans l'en-tête de Mia*, décoché par défaut) :
heure, date, numéro de semaine (ISO), sprint en cours et thème du sprint, chacun avec sa case. Ils n'apparaissent que s'il reste de
la place : tous en pleine page, peu ou aucun dans le panneau étroit. Quand la fenêtre rétrécit, le thème s'efface
d'abord, puis la semaine, la date, le sprint et l'heure ; aucun bouton n'est masqué pour eux. Le sprint demande le **service
Jira** : Mia le lit avec la session du navigateur, une fois par heure au plus, sans passer par le modèle. Cochez vos **équipes suivies** :
Mia propose celles du champ « Team » de vos tickets récents, et la clé d'un ticket suffit pour en ajouter une autre. Elle prend le
sprint actif qui contient le plus de tickets de ces équipes, quel que soit leur porteur. Sans équipe cochée, elle se fie à vos propres tickets. Le thème est l'objectif du
sprint écrit dans Jira. Au survol : thème entier et dates. Sous les cases, les réglages disent quel sprint a été trouvé, ou pourquoi aucun.

**Modèle par fonction** (Réglages → Modèle) : un modèle moins cher pour les tâches répétitives, sans toucher à celui
du chat. **Par défaut** : le modèle de chaque nouvelle conversation et de toutes les fonctions qui n'ont pas le leur (routines,
fiches de réunion, agenda, pages surveillées, traduction, bulle de sélection…) ; le sélecteur du chat ne change alors que la
conversation affichée. Laissé sur « Dernier choisi dans le chat », c'est le sélecteur du chat qui décide pour tout. **Comptes rendus** (une réunion ou une série) : la conversation garde ce modèle, et le sélecteur du chat le
change pour elle seule. **Mise à jour de la to-do** (`/todo`, module to-do) : le modèle de cette réponse. Chaque modèle
est proposé avec son multiplicateur de requêtes premium (ex. 15×) quand la CLI Copilot le donne ; « Comme le chat »
tant que rien n'est choisi. Avec la CLI, un second modèle lance une seconde CLI, sans interrompre la conversation en cours.

**Occupation du contexte et forfait** (Réglages → Personnalisation, décoché par défaut) : un petit rond à côté du
modèle se remplit à mesure que la conversation occupe la fenêtre de contexte du modèle (orange à 70 %, rouge à
90 %) ; au survol, le compte de tokens. Le compte est exact quand le fournisseur le donne (dernier échange), estimé
sinon ; la fenêtre est supposée selon le modèle (200 000 tokens pour Claude, 128 000 sinon). Avec la **CLI
Copilot**, l'occupation et la fenêtre sont celles que la CLI annonce à chaque tour, et le détail ressemble à celui de
Copilot : contexte découpé (consignes et outils de Mia, estimés ; conversation et outils de la CLI ; libre), tokens de
la conversation (dont en cache et de réflexion) et requêtes premium consommées (multiplicateur du modèle, par
demande). Un clic ouvre le détail, avec le bouton **Compacter la conversation** (compactage immédiat, comme
`/compact` sans consigne) dès qu'il y a des échanges à résumer. Avec un **jeton GitHub** (permission de compte « Plan » en lecture, ou jeton classique « user »)
et le nombre de requêtes premium de votre forfait, le détail montre aussi les **requêtes premium Copilot du mois**
(relue toutes les 10 minutes) : d'abord l'API de Copilot utilisée par les éditeurs, qui connaît aussi une licence
Business ou Enterprise payée par l'entreprise (crédits du forfait, date de remise à zéro), sinon l'API de facturation
personnelle (licence payée par vous). Le jeton de la connexion « GitHub Copilot » sert aussi s'il existe. Le jeton reste sur l'ordinateur, jamais synchronisé.
Avec **Claude Code** connecté par un abonnement claude.ai, le détail montre le **forfait Claude** comme l'application
Claude : limite de 5 heures et limites hebdomadaires, en pourcentage, avec l'heure de réinitialisation. Mia le lit par
la commande `/usage` de Claude Code, dans une session à part (aucun appel au modèle, aucun jeton manipulé par Mia),
relue au plus toutes les 5 minutes (« Actualiser » pour forcer). Avec l'API Claude ou les autres fournisseurs, le détail
indique qu'aucune API ne donne cette consommation.

**Consommation en tokens** (active par défaut) : la page « Consommation » garde l'historique de tous les appels au
modèle, tâches de fond comprises. Elle s'ouvre par **Voir ma consommation** (Réglages → Personnalisation) ou par le bouton
**Historique** de la jauge de contexte.
- **Affichage** : par **jour** (30 derniers), par **mois** (12) ou par **trimestre** (8). Un clic sur une colonne fait porter
  tout ce qui suit sur cette période ; « Toute la période » revient à l'ensemble. Avec la synchronisation, tous vos postes
  sont réunis, ou celui-ci seulement.
- **Ce qui consomme** : chat, chaque skill, comptes rendus, to-do, tâches de fond (routines, pages surveillées, sujets,
  agenda), traduction… ; puis les modèles et les conversations les plus gourmandes (un clic les ouvre).
- **Ce que le modèle lit** : consignes et mémoire, outils de Mia, messages, pages et pièces jointes, résultats d'outils, et
  avec un agent local ce qu'il ajoute lui-même (consignes, connecteurs). Répartition estimée d'après la taille des textes.
- **Pour réduire** : au plus trois pistes, du plus gros enjeu au plus petit (services ou connecteurs à couper, conversation à
  compacter, modèle plus léger pour une fonction, tâches de fond à espacer, modèle Copilot à fort multiplicateur).
Les tokens affichés sont l'**entrée et la sortie réunies, cache compris**, pour les seuls échanges passés par Mia ; la page
rappelle depuis quel jour elle compte. Une CLI interrogée sur sa propre consommation additionne aussi vos sessions lancées
ailleurs (terminal, éditeur). Avec un agent local, Mia compte des **demandes** : l'agent peut appeler plusieurs fois le modèle
pour une seule. Avec une API, elle compte chaque **appel au modèle**.
Le total est celui que rapporte le fournisseur ; s'il ne donne rien, il est estimé et la page le dit. Avec la CLI Copilot,
les **requêtes premium** (ce que Copilot facture) sont comptées aussi, d'après le multiplicateur du modèle. Seuls des
nombres sont gardés (36 mois), jamais le contenu des échanges. L'historique commence à l'installation de cette version ; la
case **Garder l'historique de la consommation en tokens** arrête le comptage sans effacer l'existant.

**État de Mia** (bouton en tête des réglages) : une page vérifie ce qui marche sur cet ordinateur, à l'ouverture puis
à chaque clic sur **Relancer**. Chaque ligne est « En ordre », « À regarder », « En échec » ou « Non vérifié », avec ce
qu'il faut faire et un lien vers le réglage concerné. Si la fonction « Outlook et Teams » est activée, la page dit quel accès
sert, puis joue la lecture de dernier recours pour de vrai : Mia ouvre Teams et Outlook en arrière-plan dans sa fenêtre, lit le
fil Activité, les conversations et la boîte de réception, puis referme. Le rapport n'en garde que des nombres. Fonction
désactivée : aucune vérification Microsoft.

- **Cet ordinateur** : outils de Mia (installés, absents, ou d'une version antérieure à relancer), Copilot CLI ou Claude
  Code (l'agent démarre et ouvre une session), ses connecteurs MCP (ceux qui sont en échec ou dont la connexion est à
  refaire sont nommés), ou le fournisseur du modèle en mode API ; moteur de transcription ; autorisation du micro ;
  dépôt de synchronisation (joignable, privé, jeton en écriture, dernière synchronisation).
- **Teams et Outlook** : dans les onglets déjà ouverts, Mia compte les repères dont ses fonctions ont besoin (discussion
  suivie, liste des conversations, fil Activité, qui parle en réunion, boîte de réception, calendrier). Une fonction
  « À regarder » alors que le bon écran est affiché signale que la page a changé. Sans onglet, sans réunion en cours ou
  sur un autre écran, la ligne est « Non vérifié » et dit quoi afficher.

Tout est lu sans rien modifier (aucun clic dans vos pages, une seule lecture du dépôt, aucun message au modèle) et rien
n'est enregistré. **Copier le rapport** donne un texte court : états, versions et nombres, sans nom, adresse, connecteur
ni texte de vos pages. À joindre quand vous signalez un problème.

**Suivre ce que fait Mia.** Pendant une réponse, une ligne d'état dit ce qui se passe, avec le temps écoulé (« Démarrage de Copilot CLI… »,
« Ouverture d'une session (chargement des connecteurs)… », « Demande envoyée, en attente de sa réponse… »,
« Copilot CLI : Accès web : … »), et chaque action apparaît en étape : outils de Mia, mais aussi ce que la CLI
Copilot ou Claude Code fait elle-même (connecteurs MCP, lectures, accès web, commandes), en cours puis terminée
ou en échec. Dès qu'il y en a plusieurs, elles sont **repliées** sous une ligne « N étapes · dernière étape », qui se
déplie d'un clic. Les noms d'outils internes de la CLI (« ToolSearch »…) ne s'affichent qu'avec le détail technique.
Avant d'enchaîner des outils, le modèle annonce en une phrase ce qu'il va faire. Option **Afficher le
détail technique** (Réglages → Personnalisation, décochée par défaut) : chaque étape se déplie pour montrer ses
arguments, la commande lancée et son résultat, et s'ajoutent le lancement et la session de la CLI, son plan et sa
réflexion. Cocher une option qui ajoute des outils (comme « Agir dans les pages ») en cours de conversation
ouvre une nouvelle session de la CLI, qui reçoit l'historique : la CLI ne relit pas la liste des outils.

**Voir ce que Mia a consulté.** Quand Mia lit Teams, Outlook, une source de la to-do ou une page web sans vous la montrer, sa
réponse porte un bloc replié : « Consulté dans Teams · 3 extraits », « Consulté sur le web · 2 pages ». Déplié, il montre le texte
lu (coupé à 3 000 caractères par extrait) ; « Ouvrir » mène au mail ou à la page, « Ouvrir dans Teams » à l'application. Un onglet que
vous avez vous-même ouvert et que Mia lit n'y figure pas, ni ce que lit un connecteur de la CLI (Work IQ, Atlassian…). Le bloc est
gardé avec la conversation ; il n'est synchronisé qu'avec l'option « conversations complètes ».

**Commande en arrière-plan** (Copilot CLI). Quand Copilot laisse tourner une commande longue après avoir répondu, Mia vous
rend la saisie au bout de quelques secondes et affiche « Une commande tourne encore en arrière-plan ». Si la commande
apporte une suite, elle s'ajoute comme une nouvelle réponse. Vous pouvez écrire sans attendre : la commande continue, et
Copilot en tiendra compte plus tard. **Arrêter** interrompt la réponse, pas une commande déjà en arrière-plan.

## Services connectés

| Service | Connexion | Ce que Mia peut faire |
|---|---|---|
| **Jira** (Cloud ou Data Center) | Votre session du navigateur : indiquer l'URL dans les réglages | Recherche plein texte ou JQL, lecture d'un ticket et de ses commentaires, **création de ticket** |
| **Confluence** (Cloud ou Data Center) | Idem (pour le Cloud, l'URL se termine par `/wiki`) | Recherche plein texte ou CQL, lecture d'une page, **publication de page** |
| **Outlook** | Microsoft Graph, application Entra ID | Recherche et lecture de mails |
| **Teams** | Microsoft Graph, application Entra ID | Recherche dans les messages, mentions qui vous concernent, réunions récentes et leurs transcriptions |
| **Conversations Mia** | Aucune | Recherche par mots-clés, liste des chats récents, relecture d'un chat (300 derniers) |
| **Onglets, historique** | Aucune | Liste et lecture des onglets, recherche dans l'historique |

### Créer un ticket Jira, publier un compte rendu Confluence

Demandez-le dans l'un ou l'autre chat, à partir de la page affichée, d'onglets cités avec `@`,
d'une sélection ou d'une transcription jointe (`.docx` exporté de Teams, `.vtt`, `.txt`, `.md`) :

- « Crée un ticket dans MOBILE à partir de cette page »
- « Crée une tâche dans MOBILE sous l'epic MOBILE-42 »
- « Publie le compte rendu de cette réunion dans l'espace TEAM, sous la page Comités »

Mia rédige un **brouillon modifiable** (projet, type, titre, epic parente facultative, description — ou espace, page parente,
titre, contenu) et **rien n'est créé tant que vous n'avez pas cliqué sur le bouton de validation**.
Si Jira refuse (champ obligatoire propre à votre projet, type inconnu…), l'erreur est affichée.
**Préciser pendant que Mia travaille** : tapez votre précision et Entrée, sans arrêter Mia. Elle s'affiche « en
attente », puis Mia la lit à sa prochaine étape (entre deux recherches ; en mode Copilot CLI, au prochain outil de
Mia qu'elle appelle). Si Mia a fini avant, la précision part comme message suivant ; après un arrêt (■), elle revient
dans la saisie.

Si le chat n'est pas sous vos yeux (autre onglet, autre application, autre conversation), une **notification
« Mia attend votre validation »** vous prévient ; un clic ramène à la demande (Réglages → Personnalisation pour la couper).
Avec un agent local (Copilot CLI ou Claude Code), la carte attend environ 30 minutes ; ensuite elle se retire et rien n'est écrit.
Avec Copilot CLI, décochez « Cartes de validation : attendre jusqu'à 30 minutes » (Réglages → Modèle) pour revenir à 3 minutes.

Ce sont les deux seules écritures possibles vers un service : Mia ne modifie ni ne supprime rien, n'envoie pas
de mail, et Outlook comme Teams restent en lecture seule.

**Largeur des pages Confluence** : un connecteur MCP (mode Copilot CLI) qui met à jour une page la fait passer en
pleine largeur (l'API d'Atlassian ne garde pas ce réglage). Si le service Confluence est activé dans Mia, elle lit la
largeur de la page avant l'écriture et la rétablit ensuite, avec votre session du navigateur (une page sans largeur
définie revient en largeur fixe) ; une étape « Confluence : largeur de la page rétablie » le signale.

### Compacter une conversation

Une conversation longue alourdit chaque requête. Tapez **`/compact`** (avec une consigne facultative, ex. :
`/compact garder les liens Jira`) : Mia résume les échanges (objectif, décisions, éléments produits, reste à
faire) et n'envoie plus que ce résumé et la suite au modèle. Les anciens messages restent lisibles, légèrement
grisés ; un séparateur « Conversation compactée » (avec sa date) marque l'endroit, et le résumé s'y déplie. En mode Copilot CLI, une nouvelle session repart du résumé.

### Vider une conversation

Tapez **`/clear`** pour effacer tous les échanges de la conversation affichée et repartir de zéro : le modèle n'en
sait plus rien (une nouvelle session s'ouvre en mode Copilot CLI), et les autorisations données pour elle sont
retirées. Une réponse en cours est arrêtée. Un lien « Annuler » remet tout, tant que vous n'avez rien écrit ni fermé
Mia. Si vous écrivez un texte après `/clear`, il revient dans la saisie, prêt à envoyer.

La conversation garde son icône et le titre que vous lui avez donné. Ce dont elle parle reste attaché (réunion,
page, tâche) : pour une réunion, « Animer », l'enregistrement et la transcription sont toujours là, et Mia relit
l'invitation ou la transcription avec votre question suivante. L'effacement se synchronise avec vos autres ordinateurs.

### Créer et modifier ses skills depuis le chat

Demandez simplement : « crée un skill /standup qui… », « modifie mon skill standup pour… », « change /resumer
pour qu'il fasse 3 puces ». Mia lit le skill (perso ou intégré), montre la version proposée dans une carte
modifiable et n'enregistre qu'après validation. Le résultat est un **skill perso**, synchronisé avec les autres
réglages. Modifier un **skill intégré** crée un skill perso du même nom qui le remplace : il apparaît
« modifié » dans *Mémoire & skills → Skills intégrés*, avec « Rétablir l'original ». Mia peut aussi supprimer
un skill perso (après validation).

**Fiche d'un skill** : un clic sur son nom dans *Réglages → Mémoire & skills*, l'œil à côté d'un skill dans le
menu `/` du chat, ou la fiche d'un élément du catalogue. Elle montre sa commande, son origine (intégré, perso,
catalogue), sa description et ses consignes : mises en forme (œil) ou en source, le SKILL.md numéroté et coloré
(`</>`), avec un bouton copier. ⓘ donne le contexte joint et les variables d'environnement ; ⋯ copie le SKILL.md,
partage ou supprime ; **Utiliser** (depuis le chat) prépare `/commande` dans la saisie ; **Modifier** ouvre l'éditeur.

Sans passer par le chat : *Réglages → Mémoire & skills*, bouton **Modifier** sur un skill perso ou un skill
intégré (ou Modifier dans sa fiche). L'éditeur s'ouvre en fenêtre : champs en tête, consignes numérotées ligne par
ligne (une ligne repliée garde un seul numéro) et colorées pendant la saisie comme la source de la fiche, bascule `</>` / œil pour voir le rendu, Échap pour annuler. Il
contient le nom, la description, les consignes, le contexte, et la commande `/nom` d'un
skill perso, qu'on peut renommer : l'ancienne disparaît partout, le skill de publication des comptes rendus suit ;
elle reste figée pour un skill qui remplace un intégré). Pour un skill **installé depuis un catalogue**, changer la
commande la renomme **dans le catalogue**, pour tous : après confirmation, Mia déplace son dossier dans le dépôt
(historique, descriptif et captures gardés ; ancien nom noté `mia-renamed-from`), directement ou par une pull request
selon le catalogue, et votre copie prend la nouvelle commande. Ceux qui l'ont installé voient une mise à jour qui leur
donne la nouvelle commande. Figée tant qu'une pull request du skill attend sa fusion. **Suffixe du catalogue** : à
l'installation, si la commande existe déjà (un skill perso du même nom), Mia ajoute l'identifiant du catalogue
(`/revue-equipe`). Pour reprendre `/revue` : renommez ou supprimez l'autre skill, puis tapez `revue` dans le champ
« / ». Ce retour à la commande du catalogue reste sur vos ordinateurs (rien n'est écrit dans le catalogue).
**Enregistrer les modifications** le met à jour, **Annuler** n'enregistre rien. Un skill
intégré modifié devient une version perso qui le remplace (« Rétablir l'original » la retire).

**Variables d'environnement** (agent local : CLI Copilot ou Claude Code). Un skill dont les commandes ont besoin d'un
jeton ou d'un identifiant (ex. `CROWDIN_TOKEN`) les déclare : champ « Variables d'environnement » du formulaire, ou
ligne `mia-env: CROWDIN_TOKEN, CROWDIN_PROJECT` en tête de son `SKILL.md`. Au lancement du skill, Mia vérifie
l'ordinateur (variables de la session et de votre shell, `~/.zshrc` compris) ; pour celles qui manquent, une carte
les demande (champs masqués) avant l'envoi, puis Mia les passe à l'agent. Une variable définie sur l'ordinateur
l'emporte toujours. Les valeurs sont gardées sur l'appareil comme des jetons (le dépôt de synchronisation ne les
reçoit qu'avec l'option « jetons et clés ») ; la liste *Variables d'environnement des skills*, sous les skills,
permet de les changer ou de les oublier. L'agent peut lire ces valeurs (comme celles de votre `~/.zshrc`) : les
commandes restent soumises à votre validation.

**Importer un fichier** ou **Importer un dossier** (même formulaire) reprend des skills de votre disque : un
`SKILL.md` (ou n'importe quel `.md`), ou un dossier avec un sous-dossier par skill (`<id>/SKILL.md`, les autres
fichiers sont ignorés). L'identifiant vient du nom du dossier (ou du fichier), le nom et la description du
front matter (`name`, `description`, `mia-context`). Une fenêtre montre chaque skill trouvé, ses consignes en
dépliant, et ce qu'il remplace ; seuls les skills cochés deviennent des skills perso.

### Partager skills, pages et apps : les catalogues

Pour échanger ce que vous créez dans Mia avec votre équipe, les gens de votre métier ou des amis. Un
**catalogue** est un dépôt git sur GitHub ou GitLab, d'entreprise ou non (un dépôt privé entre amis convient).
Activé par défaut (*Réglages → Mémoire & skills → Partage*, case à décocher pour tout masquer).

- **Ajouter un catalogue** : nom et adresse du dépôt (`https://…` ou `git@…`), forge devinée d'après l'adresse
  (à choisir pour une forge d'entreprise sans « github » ni « gitlab » dans son nom). Mia le clone sur
  l'ordinateur (`~/.mia/catalogues/<id>`) avec vos identifiants git habituels (clé SSH ou gestionnaire
  d'identifiants) : aucun jeton n'est demandé. La liste des catalogues est synchronisée ; chaque ordinateur a
  son clone. Nécessite les outils de Mia (hôte natif).
- **Mon métier** : le catalogue montre d'abord ce qui est partagé pour ce métier (les éléments sans métier
  conviennent à tous) ; il est aussi proposé quand vous partagez.
- **Tags** : chaque élément partagé peut porter des tags ou catégories libres (« réunions », « Jira »…), en plus
  des métiers. Le catalogue peut en proposer une liste (`mia-catalog.json`), affichée en suggestions cliquables
  quand vous partagez ; les tags déjà utilisés sont aussi proposés.
- **Partager** : bouton « Partager » d'un skill (réglages), d'une page ou d'une app (« Mes pages »), ou en le
  demandant au chat. La fenêtre montre exactement ce qui sera écrit, repère ce qui ressemble à une donnée
  personnelle (adresses, téléphones, adresses internes) et **refuse un jeton ou une clé d'API**. Vous
  choisissez le catalogue, la version (**facultative** : Mia propose la suivante si l'élément était numéroté),
  les métiers, les tags, un **descriptif** (Markdown, facultatif) et des **captures d'écran** (bouton ou collage
  d'image ; réduites à l'envoi, à relire : elles peuvent montrer vos données) et « ce qui change » (une ligne, titre de la pull request). Mia pousse une branche
  `mia/<type>-<id>-<date>` puis ouvre la page de **pull request** (GitHub) ou de **merge request** (GitLab),
  pré-remplie : rien n'est publié tant qu'elle n'est pas fusionnée. Dépôt encore vide : le premier élément est
  ajouté directement.
- **Publication directe ou pull request** : c'est le choix de qui gère le catalogue, dans la liste des catalogues
  (« Par pull request » / « Publication directe »). Le réglage est écrit dans le dépôt (`mia-catalog.json`) et
  vaut pour tous ses membres ; seul qui peut écrire sur sa branche principale peut le changer. En publication
  directe, « Publier dans le catalogue » pousse sur la branche principale et c'est visible de tous aussitôt ;
  si la branche est protégée pour vous, le partage repart en pull request. Une page est partagée avec sa **recette** (ce qu'il faut demander à Mia pour la refaire
  avec ses propres données) : relisez son aperçu, elle contient souvent vos données.
- **Exporter (.mia)** : même fenêtre, sans dépôt : un fichier à envoyer à qui vous voulez, installé par
  « Importer » dans le catalogue (copie locale, sans mises à jour).
- **Catalogue** (lien dans « Mes pages ») : tout ce que les catalogues contiennent, filtré par type, catalogue,
  métier et tag (un clic sur un tag d'un élément filtre dessus ; la recherche porte aussi sur les tags), avec
  version, auteur et date. **Un clic sur un élément ouvre sa fiche** : descriptif, captures (un clic les
  agrandit), consignes d'un skill, recette et aperçu vivant d'une page, commande et fichiers d'une app,
  historique des versions, le bouton d'installation ou de mise à jour, et le lien « Voir dans le dépôt » (son
  dossier sur GitHub ou GitLab). Un skill installé devient un skill perso, une page rejoint « Mes pages »
  (bouton « Refaire avec mes données »), une app rejoint les applications locales (à activer) et est autorisée
  à l'installation : une app exécute du code écrit par quelqu'un d'autre, n'installez que celles d'un auteur
  de confiance.
- **Versions** : chaque copie installée garde sa provenance (synchronisée avec elle). Une nouvelle version est
  repérée même sans numéro (le contenu a changé dans le dépôt) ; elle est alors désignée par sa date. Le
  repère **MAJ** apparaît sur l'élément et sur le lien Catalogue. La fenêtre de mise à jour liste les
  nouveautés depuis votre version (le titre de chaque modification ; pour une modification faite sans
  description, un résumé rédigé par Mia d'après le diff, signalé comme tel) et le diff. « Épingler cette
  version » arrête les propositions.
- **Modifié des deux côtés** (votre copie et le catalogue) : *Garder la mienne* (cette version n'est plus
  proposée, la suivante le sera), *Prendre la leur* (votre version est remplacée), *Fusionner avec Mia* (Mia
  reprend tel quel ce qui n'a changé que d'un côté, fusionne le reste par le modèle et vous montre le résultat,
  modifiable, avant de l'enregistrer) ou *Proposer ma version* (pull request vers le catalogue).
- **Modifié chez vous** depuis sa publication (skill, page ou app, retouché à la main ou avec Mia) : repère
  bleu **Modifié**, et le bouton Partager devient **Republier** (skill dans les réglages, page ou app dans
  « Mes pages ») pour envoyer la nouvelle version au même catalogue. Quand vous retouchez un élément partagé
  dans le chat, Mia propose aussi de le republier, sans le faire avant votre accord.
- **Après fusion de votre pull request**, l'élément partagé est suivi comme les autres (repère « Proposé »
  jusque-là).
- **Dans le chat** : « qu'est-ce que l'équipe a comme skill de rétro ? » (recherche dans les catalogues),
  « installe le skill standup de l'équipe », « partage ma page comparatif avec l'équipe » : installer et
  partager passent par une carte de validation.
- Un élément peut exiger une version minimale de Mia (`mia-requires` / `requires`) : il ne s'installe pas
  avant la mise à jour de Mia.

Format d'un catalogue (à créer vide sur la forge, ou à compléter à la main) :

```
mia-catalog.json             facultatif : { "name": "Équipe", "roles": [...], "tags": [...], "publish": "direct" }
skills/<id>/SKILL.md         en-tête name, description, mia-version, mia-roles, mia-tags, mia-context, mia-env, mia-requires,
                             mia-renamed-from (anciens identifiants d'un skill renommé)
                             (un skill encore dans .github/skills/<id>/ est lu, et déplacé dans skills/ quand on le repartage)
pages/<id>/page.json         { title, summary, version, roles, tags, recipe } + page.html
apps/<id>/app.json           { name, description, static ou start, version, roles, tags } + fichiers
<élément>/README.md           facultatif : descriptif affiché dans la fiche
<élément>/screenshots/*.png   facultatif : captures (PNG, JPEG, WebP ; 400 Ko au plus chacune, 6 au plus)
```

Les skills d'un catalogue suivent le format standard des *agent skills* (`SKILL.md`) : la CLI Copilot peut lire
le dossier `skills/` du clone. L'ancien « Dépôt de skills partagé avec Copilot » des réglages est devenu un
catalogue : à la mise à jour, le dossier réglé est ajouté comme catalogue (son adresse git) et ses skills sont
installés comme skills perso, suivis avec leurs nouvelles versions ; un skill perso du même nom est gardé.

### Mes réunions (`/reunions`)

`/reunions` n'est proposé que si un service de documents est connecté : **Confluence**
(service activé dans *Services*, ou connecteur Atlassian en mode Copilot CLI) ou **Notion** (connecteur
`notion` en mode Copilot CLI). Avec les deux, Mia cherche dans les deux.

Pour interroger vos comptes rendus de réunion : « `/reunions` qu'a-t-on décidé sur
la recette ? », « `/reunions` complète cette page avec ce qui s'est dit sur le sujet ». Mia cherche les
comptes rendus, les lit, recoupe les réunions dans l'ordre chronologique et cite chaque compte rendu avec
sa date ; toute écriture sur une page reste soumise à votre validation. Dans *Services → Confluence*,
indiquez la **page parente** (ou la clé de l'espace) et, si vous en avez une, l'**étiquette** de vos
comptes rendus : la recherche s'y limite (CQL `ancestor = …` / `space = …`, `label = …`). Sans ces réglages,
Mia cherche par mots-clés. Sur Notion, la recherche part de la page parente réglée pour la publication
(*Publier une transcription* → page Notion), sinon par mots-clés. En mode Copilot CLI avec le connecteur
Atlassian ou Notion, la même source est interrogeable depuis GitHub Mobile.

### Publier une transcription en un clic

Sur la page d'enregistrement (🎙), une réunion transcrite affiche **« ✦ Publier sur Confluence »** et/ou
**« ✦ Publier sur Notion »**, selon les services connectés : Confluence par son URL (*Services*) ou le
connecteur Atlassian, Notion par le connecteur `notion` du mode Copilot CLI. Un connecteur ne compte que s'il est
autorisé et réellement présent et connecté dans la CLI de cet ordinateur (liste relue une fois par jour en
arrière-plan, ou par « Lire les serveurs MCP » dans les réglages ; tant qu'elle n'a jamais été lue, l'autorisation
suffit). Le clic ouvre une nouvelle
conversation Mia avec la transcription en pièce jointe et le **skill choisi pour cette destination**
(*Transcription → Publier un compte rendu*, par ex. votre skill de compte rendu pro pour Confluence).
Mia rédige le compte rendu et vous le présente avec une **carte de validation** (« Oui, publier » / « Non,
modifier » sous le brouillon affiché, ou carte de publication avec le contenu complet), sans rien écrire : **rien n'est publié sans votre accord** (l'accord vaut pour ce brouillon : si le texte, le titre ou l'emplacement diffère au moment de publier, une carte revient et dit pourquoi) ; sur Confluence, il est
rangé sous la page parente des comptes rendus avec le titre « CR JJ/MM – réunion », ce qui le rend aussitôt
interrogeable par `/reunions` et depuis votre mobile.

**À la fin d'une transcription** (*Transcription → Publier un compte rendu*) : la transcription est la mémoire de la réunion
(synchronisée, corrigée par le lexique et vos précisions, interrogeable dans le chat) ; le compte rendu ne sert qu'à communiquer et se publie
au cas par cas. Par défaut, **Mia demande** : la réunion affiche « Publier le compte rendu ? » (Confluence, Notion ou Non) et la liste un
repère **CR ?** ; une **notification Chrome** pose la même question (Confluence / Notion, ou Publier / Non avec une seule destination),
même si la page d'enregistrement est fermée : un bouton ouvre le panneau de Mia qui rédige le compte rendu, un clic sur la notification
ouvre la réunion. Autre choix : *Ne rien faire*. Rien n'est jamais publié sans votre accord. En mode Copilot CLI avec « tout autoriser », la CLI ne montre pas de carte : la validation se fait par écrit.

Une réunion dont la transcription en direct s'est coupée en route est marquée **suite à transcrire** : son texte reste
affiché et « Transcrire la suite » transcrit le son restant.
Il en va de même si le moteur ne répond plus (5 minutes sur un passage, 2 minutes après « Terminer ») : le son est écrit sur le
disque au fil de la réunion, sans attendre la transcription.

**Arrêter et relancer** : pendant une transcription après coup, ou pendant la fin de transcription qui suit « Terminer »,
« Arrêter la transcription » l'interrompt ; le son est conservé. Corrigez les participants (dans le cadre de la réunion ;
dans une conversation, les **Options** du bloc s'ouvrent d'elles-mêmes) ou le modèle, puis « Recommencer du début » refait tout avec ces choix.
**Chaque réunion garde ses participants** : rouverte, elle affiche les siens (« Participants de cette réunion »), modifiables sur place
ou repris d'un groupe enregistré. Tant qu'une transcription est ouverte, l'enregistreur et ses réglages sont masqués ; « Nouvel
enregistrement » (ou × sur la transcription) les fait revenir. Cette liste fait foi : un nom donné pendant
la réunion (clic ou Teams) puis retiré de la liste n'est pas repris (voix reconnue, sinon « ? »). Pour une réunion enregistrée avant
cette fonction, la liste est déduite des noms de la transcription et de vos clics, sans les voix oubliées depuis : ajoutez les absents
avant de retranscrire. Ces participants se synchronisent avec la transcription.
« Transcrire la suite » garde le texte déjà obtenu. Avec « Garder le son » à 0 jour, le son est effacé au fil de la
transcription : seule la suite peut être transcrite. Pendant la réunion elle-même, cliquez d'abord sur « Terminer ».

Le cadre **Installation et réglages** (commande d'installation, « Tester la transcription ») n'apparaît que si la transcription
n'a jamais démarré sur cet ordinateur ou si son dernier démarrage a échoué ; une fois qu'elle marche, il disparaît.

La liste des réunions montre **une journée à la fois**, aujourd'hui par défaut : ‹ › passent à la journée précédente ou
suivante qui a des réunions, le calendrier va à une journée précise (les jours sans réunion y sont grisés) (pour publier le compte rendu d'une réunion passée, la
corriger ou la supprimer), « Aujourd'hui » y revient. Les réunions d'autres jours **pas encore transcrites** restent en tête
(« À transcrire, autres jours »). Le chat, lui, cherche toujours dans toutes les transcriptions.

Dans la liste des réunions, un repère indique l'état du compte rendu sans ouvrir la réunion : **✓ CR** quand il est
publié (un clic ouvre la page), **CR en cours** quand Mia le rédige (un clic ouvre sa conversation), **CR ?** quand la
publication reste à décider.

La réunion garde le **lien vers la page publiée** (bouton « Compte rendu publié »), relevé dans la réponse de
Mia ; « Lier un compte rendu » / « Modifier le lien » permet de le coller ou de le corriger à la main (par exemple
pour un compte rendu publié autrement). Option *Transcription → Publier une transcription → Proposer de supprimer la
transcription* (décochée) : une fois le lien connu, la réunion propose « Supprimer la transcription » (son et texte) ou
« Garder ».

**Interroger ses réunions** (toujours actif, rien à régler) : le chat cherche dans les transcriptions de vos réunions enregistrées
(`recorded_meetings_search`) et dans les comptes rendus gardés dans votre dépôt. La recherche se fait dans Mia, sans modèle, et ne
renvoie que des **passages** (la prise de parole trouvée et son contexte, avec réunion, date et intervenant) : peu de tokens.
`recorded_meeting_excerpt` lit une plage de minutes pour approfondir. Le prompt demande de **croiser** réunions, Confluence, Teams et
mails, avec la provenance et la date de chaque information. Mia ne garde un compte rendu (`cr_save`) que si vous le demandez ;
elle en supprime un à votre demande (`cr_delete`, après confirmation, aussi dans le dépôt).
Quand Mia cite une réunion enregistrée, le lien ouvre sa transcription.

**Corriger ce que Mia a compris d'une réunion** : corrigez un nom ou un terme directement dans sa réponse, ou dites à
Mia ce qui est faux (*Citer* joint le passage). Un nom ou un terme mal transcrit (« Mael » → « Maelle ») entre dans le **lexique de transcription** (`transcript_fix`) : toutes les
transcriptions, passées et futures, sont lues corrigées. Un contresens (« ce n'est pas le live stream qui est abandonné ») devient une
**précision** gardée avec la réunion (`meeting_note`, synchronisée) : elle accompagne désormais chaque lecture de sa transcription
(questions, recherche, comptes rendus) et prime sur elle. Les précisions s'affichent aussi dans la réunion, sur la page d'enregistrement
(zone **Précisions**, au-dessus de la transcription) : on peut les y ajouter, les modifier ou les supprimer.

**Suivi de sujets** (expérimental, *Réglages → Expérimental → Suivi de sujets*, décoché) : page « Mes sujets » (bouton ◎ dans la barre
du chat, replié dans « … » quand elle est étroite ; commande `/sujets` ; lien dans les réglages). Vous donnez un nom, des mots-clés et des personnes ; Mia tient une fiche par sujet à partir de vos réunions
enregistrées, des comptes rendus du dépôt, de Confluence, Teams, des mails et de Jira (selon les outils disponibles) : **état**
(faisabilité, conception, implémentation, recette, livré, bloqué), **avancement par volet** avec responsable, **ce qu'on attend de
vous**, **ce que vous attendez** (qui, quoi, depuis combien de temps), décisions, blocages. Une vue d'ensemble en tête regroupe
« On m'attend » et « J'attends » de tous les sujets, du plus ancien au plus récent (5 lignes par colonne, « Tout voir » pour le reste ; ils ne sont pas répétés dans les cartes, qui
n'affichent que l'état et le résumé, avec le détail — avancement, blocages, décisions — replié). Chaque ligne cite sa source avec sa date (réunion, titre et
minute) et **un lien pour y aller** (réunion enregistrée : ouverte dans l'enregistreur ; page Confluence, message Teams, mail : leur adresse) ; un bouton ✦ ouvre le chat avec la ligne et sa source pour préparer une réponse (saisie pré-remplie, rien n'est envoyé) ; une coche **marque la ligne comme faite** (ou reçue) quand Mia ne l'a pas vu
d'elle-même : elle disparaît (« Annuler » quelques secondes), et l'actualisation ne la remet pas, sauf fait nouveau qui la relance ;
**corriger une fiche dans le chat** : dites à Mia ce qui est faux (« Sarah a déjà validé », « c'est en recette », « ce
n'est pas Bob qui l'attend ») ; elle corrige la fiche (outils `topics_list` / `topic_fix` : état, résumé, éléments retirés,
corrigés ou ajoutés) et retient la correction pour que l'actualisation ne réintroduise pas l'erreur ; le bouton ✦ d'un sujet
ouvre le chat avec sa fiche ; ce qui est déduit d'une transcription porte « à confirmer ». Mise à jour **incrémentale** (la fiche précédente est
fournie, seul ce qui est nouveau est cherché) à la demande (« Actualiser », « Tout actualiser ») et **une fois par jour** au premier
démarrage ou réveil du navigateur, avec une notification des sujets qui ont bougé ; une requête du modèle par sujet (le modèle réglé
pour les comptes rendus s'applique). Lecture seule. Sujets et fiches sont synchronisés avec le dépôt (`topics/<id>.json` et une copie
Markdown `topics/<id>.md`).

**CR dans le dépôt** : les CR gardés vont dans `crs/<id>.json` plus une copie `crs/<id>.md` lisible sur GitHub Mobile.
Un CR n'y est gardé que sur demande dans le chat (`cr_save`), jamais automatiquement. Une fois le compte rendu publié, la réunion
n'affiche plus de bouton de publication : les corrections se font dans sa conversation (« Conversation du compte rendu »).

**Discuter d'une réunion précise** : sur toute réunion transcrite, **« Discuter de cette réunion »** ouvre une
nouvelle conversation avec sa transcription jointe (corrigée par le lexique, précisions comprises) ; rien n'est
envoyé, la saisie attend votre question. Comme le chat d'un onglet, la discussion se retrouve : une fois lancée,
le bouton devient **« Reprendre la discussion »** et rouvre la même conversation. Dans le panneau, **`@` propose aussi les réunions transcrites** (les plus
récentes, ou celles dont le titre correspond aux lettres tapées) : leur transcription est jointe à votre message.

Une fois la page publiée, Mia termine par le lien et un **résumé en cinq lignes** (décisions, ce qui vous
attend, points ouverts, points ⚠️ à confirmer) : la conversation devient le **fil de questions sur cette
réunion**, avec la transcription et le compte rendu en contexte. Pour y revenir plus tard, le bouton
**« Conversation du compte rendu »** de la page d'enregistrement la rouvre. En mode Copilot CLI avec le
connecteur Atlassian, la publication passe de préférence par ce connecteur (qui sait créer des live docs).

**Tableaux blancs Confluence** (module Services, mode Copilot CLI avec le connecteur Atlassian) : donnez le
lien d'un tableau blanc, ou ouvrez-le et demandez « résume ce board » : Mia lit ses **post-it**, regroupés
par section (rétro, brainstorming…), y compris ceux qui ne sont pas à l'écran. Leur **auteur** n'est lisible
que sur l'image : quand l'onglet actif est un tableau blanc, Mia joint d'elle-même une capture à votre message
(dézoomez pour que tout le tableau soit visible). Pour enrichir un compte rendu avec le tableau, tapez `@` puis le
nom de la conversation qui l'a produit : elle est jointe en entier à votre message.

**`@` cite aussi une conversation Mia** (les plus récentes, ou celles qui correspondent aux lettres tapées) :
elle est jointe en entier, pour reprendre un compte rendu, une analyse ou une décision dans un autre chat.
Les fils privés (1 to 1) ne sont jamais proposés.

### La to-do list

Une liste persistante, ouverte avec le bouton ☑ du panneau, alimentée de quatre façons :

- **`/todo`** (ou « Actualiser avec Mia » sur la page) — collecte ce qui vous demande une action dans **vos sources**,
  choisies profil par profil. À la première collecte, Mia demande « Où chercher vos tâches ? » : les services activés et
  les outils ouverts récemment dans ce profil Chrome sont déjà cochés (WhatsApp et Claude jamais, ce sont des messages
  privés). « Plus tard » garde les sources habituelles pour cette fois. Le choix se change dans Réglages → Fonctions &
  services → Liste de tâches → « Où chercher mes tâches ». Mia ne cherche que là et ne cite pas les autres outils.

  | Source | Ce que Mia y lit | Accès |
  |---|---|---|
  | Mails Outlook, Teams | mails et conversations du jour, mentions, demandes sans réponse | Microsoft 365, Work IQ, sinon le web |
  | Agenda Outlook, Google Agenda | invitations sans réponse, préparations (7 jours) | connecteur, sinon le web |
  | Jira, Confluence | tickets, mentions, relectures | service activé ou connecteur Atlassian |
  | Gmail | mails du jour, non lus, suivis (liste et aperçu, sans les ouvrir) | connecteur, sinon le web |
  | Google Tasks | tâches ouvertes, reprises telles quelles | le web |
  | WhatsApp | **dernier message** de chaque conversation récente, sans l'ouvrir (sinon l'expéditeur la verrait lue) | WhatsApp Web |
  | Notion | tâches assignées et mentions récentes | connecteur Notion |
  | Claude | ce que vous lui avez demandé de vous rappeler, téléphone compris | claude.ai |
  | Autres sites | ce qui vous attend sur la page (5 adresses au plus) | le web |
  | Mia | réunions enregistrées, conversations | — |

  « Le web » : Mia ouvre la page dans un onglet en arrière-plan, avec votre session, puis le referme ; pour WhatsApp,
  elle lit votre onglet s'il est ouvert (WhatsApp Web n'en accepte qu'un). Rien n'y est modifié. Le texte lu est envoyé
  à votre modèle. Une tâche reprise de Google Tasks vit ensuite dans Mia : la cocher ici ne la coche pas là-bas.
  Seules les tâches **nouvelles** sont ajoutées : ce qui est déjà présent, coché, archivé ou supprimé ne revient pas.
  Pour les réunions enregistrées par Mia, pas besoin de compte rendu : l'outil `recorded_meeting_actions` extrait de
  chaque transcription les passages utiles (ce que vous dites, ce qui vous nomme, les « je m'en occupe », « tu peux… »,
  « d'ici vendredi »), puis le modèle des comptes rendus les relit pour n'en garder que **vos** actions, reformulées
  clairement malgré une transcription approximative ou des dialogues hachés (« ⚠️ à vérifier » si le sens reste
  incertain) ; vos précisions de la réunion priment. Les réunions sont relues par lots de 8, en un seul appel au
  modèle par lot ; l'étape indique combien sont lues et combien restent. Chaque réunion n'est parcourue qu'une fois :
  la première collecte peut prendre quelques minutes (14 derniers jours), les suivantes ne lisent que les nouvelles.
  Les tâches pointent vers la réunion dans l'enregistreur. `/todo` ne cherche pas de comptes rendus. Votre nom
  (Réglages → Transcription) sert à vous reconnaître. Si Work IQ ou Microsoft 365 expire, `/todo` passe aussitôt par
  Teams et Outlook sur le web, sans réessayer. Elle lit aussi les
  derniers commentaires des tickets Jira que vous suivez (`jira_search` avec `comments`).
  Sans Work IQ ni Microsoft 365, ou quand ils ne répondent pas, Mia lit Teams et Outlook dans un **onglet en arrière-plan**
  (case « To-do et chat : lire Teams et Outlook en arrière-plan » de la carte Outlook et Teams, cochée par défaut), replié dans
  un groupe « Mia » : aucune fenêtre ne surgit, l'onglet que vous regardez ne change pas. Il est **refermé en fin de tâche**, ou
  dès que vous fermez Mia. Case décochée, Mia lit les onglets que vous avez ouverts, et change leur page. Si Teams ou Outlook
  demande de vous connecter, le chat le dit et attend : « Se connecter » affiche la page, et vous ramène à votre onglet une fois
  la connexion faite ; « C'est bon » ou un message quelconque fait reprendre, « Ignorer » continue sans cette source. En dehors
  d'une réponse (agenda, fiches), une **notification** et un **bandeau** en haut du chat vous y invitent.
  Avant de chercher, Mia **annonce ses sources** (étapes « Source : … ») : seules celles réglées dans ce profil Chrome
  sont consultées, même si les connecteurs de la CLI Copilot, communs à tout l'ordinateur, donnent accès à d'autres.
- **`/tache Relancer Léa sur le budget`**, depuis n'importe quel chat — ajout immédiat, sans appel au
  modèle. Dans un chat « Cette page », la page courante est enregistrée comme provenance.
  `/tache` seul demande à Mia de relever les actions de la page ou des fichiers joints.
- **En langage naturel** — « ajoute à ma to-do… », « rappelle-moi de… ».
- **Rappel à heure dite** — « rappelle-moi demain à 14 h d'appeler le dentiste », « dans 20 minutes, relance Paul » :
  avec une heure, le rappel n'est pas une tâche mais un court événement (15 minutes) dans votre agenda, qui vous
  prévient à l'heure, sur le téléphone aussi. Avec un connecteur d'agenda (Google Agenda, Outlook, en mode CLI), Mia
  crée l'événement elle-même, après votre accord sur la carte qui le montre. Sinon elle ouvre le formulaire de Google
  Agenda ou d'Outlook déjà rempli (objet, jour, heure) : vérifiez, puis enregistrez. Elle prend l'agenda déjà connu de
  vos réglages (source d'agenda, Microsoft 365, connecteurs) et, à défaut, vous demande lequel. Mia ne garde rien : le
  rappel vit dans l'agenda.
- **Mots d'appel en réunion** — quand une transcription passe par Mia (fichier joint, collecte `/todo`)
  et que vous y dites « Mia, rappelle-moi de… » ou « Mia, ajoute une tâche… », la tâche est
  ajoutée avec la phrase prononcée. Les mots d'appel et votre nom dans les transcriptions se règlent
  dans *Personnalisation*.

Chaque tâche affiche sa **provenance** (Jira, Teams, Réunion, Confluence, Mail, Chat Mia, Page web,
Manuel), le repère dans la source (clé du ticket, nom de la réunion…), le demandeur, l'échéance et,
quand il existe, un lien **« Voir la source ↗ »**. Une tâche née dans le chat (« Chat Mia » : « rappelle-moi de… », `/tache`)
porte **« Ouvrir la conversation »**, qui rouvre dans le panneau la conversation où vous l'avez demandée (et la
passe « En cours ») ; « Traiter avec Mia » la donne aussi à lire au modèle. Le champ **« Chercher ou ajouter une tâche »** filtre la liste pendant la saisie (titre,
détails, repère, demandeur ; sans accents ni casse ; Échap efface) ; Entrée n'ajoute la tâche que si elle n'existe
pas déjà, sinon Mia indique celle qui existe. **« Traiter avec Mia »** (tâches ouvertes) ouvre une nouvelle
conversation avec la tâche, sa source et son demandeur : Mia lit la source, propose la suite et prépare ce qui
peut l'être (réponse, commentaire, brouillon) ; toute écriture vous est soumise, et elle propose de cocher la
tâche une fois faite.
Chaque tâche affiche sa date de création (« créée mar. 15 déc. », l'heure au survol).
**Note de clôture** (facultative) : en cochant une tâche, notez ce que vous en avez obtenu ou appris (réponse reçue,
décision, contact, piège). Dans la to-do, le champ s'ouvre sous la tâche cochée : Entrée enregistre, Maj + Entrée passe à
la ligne, Échap ou un clic ailleurs (champ vide) renonce. À l'accueil, « Note » apparaît à côté d'« Annuler ». Une tâche
faite sans note garde un bouton « Ajouter une note » ; un clic sur une note la rouvre, et la vider la retire. Dans le chat,
dire « j'ai fini telle tâche, voilà ce qu'il en ressort » coche la tâche et garde la note. La note reste sur la tâche
(synchronisée, visible dans `todo.md`, trouvée par la recherche de la to-do) ; elle n'entre pas dans la mémoire de Mia.
**Mia et vos tâches dans le chat** : à chaque message, Mia reçoit les tâches de la to-do qui partagent au moins deux mots
significatifs avec votre demande (cinq au plus), avec leur état (faite et quand, en cours, à faire et son échéance) et leur
note. Elle sait ainsi qu'un sujet est déjà traité et ce qui en est ressorti, sans recevoir toute la liste. Une demande
formulée avec d'autres mots que la tâche ne la fait pas remonter : Mia peut alors chercher dans les notes (`todo_notes`).
**Rappel sur le nouvel onglet** (case « Rappeler les tâches pressantes sur le nouvel onglet », décochée par défaut) :
tant qu'aucune conversation n'est lancée, le chat du nouvel onglet affiche « À ne pas oublier » : les tâches en retard,
dues aujourd'hui, de priorité haute, puis dues demain, 5 au plus et seulement ce qui tient dans la place libre (le reste
est annoncé, « + 2 · toute la to-do »). La **case** à gauche marque la tâche faite sans quitter l'onglet : la ligne reste barrée cinq
secondes, avec « Annuler ». Un clic sur le reste de la ligne ouvre la to-do. En mode Conversation, l'accueil a les mêmes
cases (tâches pressantes et conversations de tâche à reprendre) ; le reste de la ligne ouvre la conversation de la tâche.
**Priorité** (boutons « Haute / Normale / Basse », tâches ouvertes) : un clic donne directement le niveau voulu ;
dans chaque section, les tâches hautes passent en premier, puis par échéance. `/todo` la fixe quand elle est
claire (urgence, quelqu'un qui attend, échéance proche) ; Mia la change aussi sur demande dans le chat.
**Épingler** (punaise, tâches ouvertes) : la tâche remonte en haut, dans la section « Épinglées », sans passer « en cours » ;
un second clic la remet dans sa section. Une tâche cochée n'est plus épinglée.
**Corriger** (crayon, tâches ouvertes) ouvre le chat avec la tâche citée (puce « Tâche ») : écrivez la correction (« c'est la PR #43 »,
« échéance vendredi »), Mia la reporte sur la tâche (`todo_update`).
**En cours** : une tâche dont vous ouvrez la source (« Voir la source ↗ ») ou que vous confiez à Mia remonte en
haut, dans la section « En cours » (la dernière commencée en premier) ; le bouton « En cours » / « Arrêter » de
chaque tâche le fait à la main. Une tâche cochée quitte la section. L'état est synchronisé et figure dans `todo.md`.

- Les tâches cochées restent visibles dans « Fait cette semaine », puis passent dans les
  **Archives**, rangées par semaine, dès le lundi suivant.
- Une tâche supprimée (✕) est retenue pour ne pas être rajoutée par une prochaine collecte. **« Vider la to-do list »**
  (Réglages → Fonctions & services → Liste de tâches, avec confirmation) les supprime toutes de la même façon ;
  **« Restaurer les tâches vidées »** annule le dernier vidage. Supprimer `todo.md` ou `todos.json` du dépôt de
  synchronisation ne remet rien à zéro : la liste vit dans le navigateur et le dépôt est réécrit depuis elle.
- La to-do est incluse dans la synchronisation Google.

### Pages sur mesure : « Mes pages »

Demandez à Mia une page web (« fais-moi une page qui compare ces trois offres », « un tableau de bord de
mon sprint »…) : elle la génère et l'ouvre dans un onglet, dans un cadre isolé sans accès au réseau (les cases
cochées sont retenues). Toutes vos pages se retrouvent dans **Mes pages** (icône en grille dans l'en-tête du
chat, visible dès la première page, ou lien « Mes pages » en haut de chaque page) : vignettes, recherche,
téléchargement en `.html`, suppression. Pour en modifier une, demandez-le dans le chat (« ajoute une colonne
prix à ma page comparatif ») ou cliquez **Retoucher avec Mia** : Mia remplace la page en gardant son lien.
Les 100 dernières pages sont conservées et synchronisées.

**Images** : Mia les télécharge une fois, après validation de la liste des adresses (une adresse peut
contenir des informations), les réduit et les intègre à la page. Ensuite, la page ne contacte plus aucun site.
**Contenu externe** (sur demande, page par page) : pour une page qui doit charger des sites tiers en
direct (scripts, API, images à jour), demandez-le à Mia ou cliquez « Contenu externe : bloqué » en haut de
la page. Un rappel du risque s'affiche d'abord : ces sites voient votre adresse IP, et une page faite à partir
de données privées pourrait les leur transmettre. À réserver aux pages sans donnée sensible.

### GitLab : le code source, en lecture seule

Pour « comment fonctionne telle fonctionnalité ? », le code fait foi. Mia cherche un texte dans le
code de vos projets, lit les fichiers trouvés (par tranches pour les longs), parcourt les dossiers
et lit les merge requests (description, discussion, pipeline, modifications). Elle explique ensuite
le fonctionnement en citant les fichiers et les lignes. Aucune écriture : ni commentaire, ni commit.

Elle réutilise la session du navigateur ; si votre instance la refuse sur son API, un jeton personnel
limité à `read_api` sert de repli (gardé sur l'appareil, non synchronisé). La recherche se fait par
projet : indiquez vos projets principaux dans les réglages.

### Analytics : BigQuery et Datadog

**BigQuery (export Firebase Analytics)**, sans appel d'API. Pour « combien de % des utilisateurs
utilisent telle fonctionnalité ? », Mia cherche le nom de l'événement dans vos pages Confluence de
définition des analytics, écrit une requête en lecture seule, l'affiche dans votre onglet BigQuery
et attend. Vous l'exécutez (la console indique le volume lu avant) ; Mia lit le résultat affiché,
revient à l'onglet que vous regardiez et répond. Si elle ne parvient pas à écrire dans l'éditeur,
la requête est copiée et un bandeau indique quoi faire : coller, exécuter. Seules les requêtes
`SELECT` sont préparées, et le résultat demandé est toujours agrégé (pas d'identifiant d'utilisateur).

**Datadog**. Avec une clé d'API et une clé d'application limitées à la lecture : agrégats de logs
et de sessions (RUM), métriques, moniteurs en alerte. Sans clé, Mia ouvre l'explorateur Datadog sur
la recherche et lit la page ; il suffit d'être connecté à Datadog dans Chrome. Les clés restent sur
l'appareil et ne sont pas synchronisées.

### Microsoft 365

**Une seule fonction, « Outlook et Teams »** (Réglages → Fonctions & services). Désactivée, Mia n'a aucun outil Teams ou
Outlook, n'ouvre aucune fenêtre, ne démarre pas Work IQ et ne propose que l'agenda Google. Activée, elle essaie ces accès
dans l'ordre et passe au suivant quand l'un manque ou échoue ; la carte montre l'état de chacun et celui qui sert :

1. **Application Entra** connectée (Microsoft Graph, le plus complet) ;
2. **Work IQ**, connecteur de Copilot CLI ou Claude Code (licence Microsoft 365 Copilot ; case « Désactiver Work IQ » :
   désactivé, coupé ou absent de la CLI, Mia ne le tente pas et n'en parle pas) ;
3. **Session d'un onglet** Teams ou Outlook réutilisée pour Microsoft Graph (case à décocher si vous n'en voulez pas) ;
4. **Lecture des pages**, dernier recours : dans un onglet en arrière-plan de Mia, ou dans vos onglets.

Les fonctions propres à Teams et Outlook (discussion suivie, salles, « qui parle ») se cochent dans la même carte. Il n'y a
pas de connecteur « Graph MCP » distinct : côté connecteurs, Microsoft 365 passe par Work IQ.

Graph exige une application enregistrée dans Entra ID (*Inscriptions d'applications*) :

1. Plateforme **Application monopage (SPA)**, URI de redirection : celle affichée dans les réglages de Mia
   (`https://<id-de-l-extension>.chromiumapp.org/`).
2. Autorisations déléguées : `User.Read`, `Mail.Read`, `Chat.Read`, `Calendars.Read` (agenda)
   (+ `ChannelMessage.Read.All` pour les canaux, avec consentement administrateur).
   Pour les réunions et leurs transcriptions : `Calendars.Read`, `OnlineMeetings.Read`,
   `OnlineMeetingTranscript.Read.All` (à ajouter aussi dans *Autorisations demandées* des réglages).
3. Copier l'identifiant de l'application dans les réglages, puis **Se connecter à Microsoft 365**.

Si votre locataire interdit l'enregistrement d'applications, il faut passer par votre service
informatique. En attendant, Mia sait lire Outlook et Teams **ouverts dans un onglet** (`@` ou chat global).

## Réunions : enregistrer et transcrire

L'**enregistreur** (bouton 🎙 du panneau) enregistre une réunion et la transcrit au fil des prises de
parole, sur l'ordinateur ; pour une réunion à distance, cochez « capter aussi le son d'un onglet » et
partagez l'onglet Teams ou Meet avec son audio. La transcription se colle dans le chat, se publie en un
clic (voir plus haut) ou sert à un skill de compte rendu. Seul le texte est conservé : le son est effacé une
fois transcrit. Prévenez les participants que la réunion est transcrite et vérifiez les règles de votre
entreprise.

Une réunion dont la transcription est terminée est envoyée au dépôt de synchronisation environ 30 secondes
plus tard (option « transcriptions » des réglages de synchronisation). Une **coche verte** dans la liste
(et « Sauvegardée sur GitHub » dans le détail) confirme qu'elle y est, à jour. Sans coche : transcription
encore en cours ou « à transcrire », ou synchronisation pas encore passée depuis la dernière modification.

Le module « Suivi de sprint » (page Sprint, capacité, brief du matin lié au sprint, fiches de l'agenda,
notes `/note`) a été retiré en 1.93. Ses données déjà enregistrées (sprints, réunions) sont conservées et
toujours synchronisées, sans être affichées. Le brief façon Dia est devenu une routine (voir « Routines
planifiées »).

### Reconnaissance des voix

Avec le moteur local, Mia reconnaît qui parle. Elle apprend une voix quand vous cliquez sur un
prénom pendant l'enregistrement (la prise de parole qui suit sert d'échantillon) ou quand vous
corrigez un prénom dans la transcription juste après la réunion. Ensuite, elle attribue seule les
prises de parole, y compris quand un prénom cliqué plus tôt est resté affiché. Une voix qu'elle ne
reconnaît pas nettement n'est pas attribuée.

**Qui parle d'après Teams** (expérimental, Réglages → Transcription, décoché par défaut) : si la réunion se tient
dans **Teams web** (un onglet de Chrome), Mia lit pendant l'enregistrement le nom de la personne qui parle : les
sous-titres en direct s'ils sont activés (le plus fiable), sinon l'indicateur de prise de parole autour de sa
vignette. Ce nom vaut un clic sur son bouton. Sous les boutons, la ligne **« Qui parle via Teams »** dit ce que Mia
voit (« Zoé Martin parle ») ; son interrupteur arrête ou relance la lecture de Teams en pleine réunion (les passages
déjà rangés gardent leur attribution). Cochée dans les réglages pendant un enregistrement, la fonction y apparaît
aussitôt, interrupteur décoché. Quand Teams ne tranche pas (personne, plusieurs voix, onglet fermé), la reconnaissance des voix reprend.
Une personne vue dans Teams rejoint les participants, et sa voix est apprise sur ses prises de parole d'au moins
4 s (sur l'ordinateur seulement). Un clic sur un bouton reste prioritaire 5 s. Limites : pas l'application Teams de
bureau ; une salle de réunion n'est qu'un participant pour Teams (ses voix sont alors séparées par la reconnaissance).

Dans l'enregistreur 🎙, les participants s'affichent en pastilles : × pour en retirer un, saisie
pour en ajouter **avec autocomplétion** (personnes connues, voix apprises et participants de votre agenda
Outlook, cherchés sur le début du prénom, du nom ou du nom affiché ; ↑/↓ puis Entrée), et « + Voix apprise ».
Les pastilles des voix apprises sont mises en évidence (icône de micro). Par défaut, les noms complets
(agenda, saisie) sont réduits au prénom, avec l'initiale du nom quand deux personnes ont le même
prénom (« Thomas D. »). Case « Prénoms seulement pour les participants » dans les réglages de Mia (onglet
Transcription).

**Personnes** (Réglages → Transcription) : chaque personne a son **identité**, le nom complet de l'agenda
Outlook, et son **nom affiché** dans les transcriptions (prénom ou diminutif). Sa voix apprise est rangée sous son
identité : deux « Thomas » ne se confondent plus. Un participant ajouté depuis l'agenda ou en nom complet entre de
lui-même dans la liste. Les voix apprises avant cette liste, rangées sous un prénom, sont rattachées au nom complet
trouvé dans l'agenda du tableau de bord quand une seule personne correspond ; les autres apparaissent « Voix sans
identité », à rattacher d'un clic (suggestions de l'agenda). Nom affiché et nom complet se modifient sur place,
l'oubli d'une voix et le retrait d'une personne se confirment sur la ligne. L'annuaire (identités et noms affichés) est **synchronisé avec le dépôt GitHub** (dossier `people/`, noms seulement, jamais les voix sans l'option) : un nom affiché modifié ou une personne retirée se retrouve sur vos autres ordinateurs, une personne ajoutée ailleurs y est reprise ; à la première synchronisation d'un ordinateur déjà rempli, le dépôt l'emporte en cas de désaccord et les autres personnes sont réunies. « Exporter les voix » / « Importer des voix » (fichier d'export pour un autre ordinateur) emportent aussi l'identité et le nom affiché des personnes qui ont une voix exportée : sans cela, les voix importées apparaîtraient « sans identité » ; l'annuaire d'ici n'est jamais modifié, seules les personnes absentes sont ajoutées. « Importer une liste » accepte des lignes « Nom complet = nom affiché » ;
une deuxième ligne pour la même personne est un alias, et ses voix rangées sous ce nom lui sont rattachées (fusionnées s'il
y en a plusieurs). Le compte rendu reçoit la
correspondance « nom affiché = nom complet » des personnes qui parlent, en tête de la transcription.

Le calcul est local (modèle WeSpeaker ResNet34, environ 25 Mo, téléchargé par la commande
d'installation). Une empreinte vocale est une donnée biométrique : elle reste sur l'appareil, n'est
ni synchronisée, ni enregistrée avec la réunion, ni envoyée à un modèle de langage, et s'efface dans
les réglages. Recueillez l'accord des personnes concernées.

Sans participant indiqué (vous mis à part), Mia compare chaque prise de parole à **toutes** vos voix apprises,
avec des seuils plus stricts, pour toute la réunion ; chaque personne reconnue rejoint les participants (retirez sa
pastille si Mia s'est trompée). Case « Reconnaître parmi toutes les voix apprises quand aucun participant n'est
indiqué » (Réglages → Transcription, cochée par défaut).

Les voix apprises se gèrent avec les personnes (ci-dessus) : nombre d'échantillons, date de mise à jour, « à
renforcer » sous 3 échantillons, recherche dès 6 personnes.

### Lexique de transcription

Réglages › Transcription › **Lexique** (actif par défaut, vide au départ) : vos projets, acronymes et noms, avec ce que le
moteur écrit à la place, une ligne par terme : `ZHA = ZH, zh a, the hache`. Un terme seul (`Jira`) rétablit sa casse.
Le remplacement ignore la casse, tolère les espaces et ne touche jamais le milieu d'un mot. Il s'applique aux nouvelles
transcriptions (le texte du moteur reste dans `raw`) et à ce que Mia relit ou cherche dans les anciennes, sans les
modifier : compléter le lexique corrige donc aussi l'existant, et chercher « ZHA » retrouve ce qui avait été écrit « ZH ».
Il est synchronisé avec les réglages (dépôt GitHub). Pas de correction approximative automatique : on ajoute les variantes
vues.

**Apprendre de vos corrections** : dans l'enregistreur, le crayon à côté d'une prise de parole permet de corriger son texte
(Entrée valide, Échap annule). Si vous avez remplacé un passage (`ZH` → `ZHA`), Mia propose « Ajouter au lexique » en indiquant
dans combien d'autres prises de parole ce passage apparaît (elles seraient toutes corrigées) ; rien n'est ajouté sans votre
clic. Le texte du moteur reste dans `raw`.

**Comparer deux moteurs sur une même réunion** (outil de développement, `tests/tools/asr-eval.mjs`, Node seul) :

1. Décochez « Corriger les transcriptions avec mon lexique » (pour comparer le texte brut des moteurs), puis téléchargez la
   transcription (« Télécharger (.txt) ») : `parakeet.txt`.
2. Choisissez un autre modèle à côté de « Retranscrire » (par exemple un Whisper), retranscrivez, téléchargez : `whisper.txt`.
   Retranscrire remplace le texte : téléchargez avant.
3. Corrigez à la main quelques minutes d'une des deux (ou d'une copie) : `reference.txt` — la même plage dans chaque fichier.
4. `node tests/tools/asr-eval.mjs reference.txt parakeet.txt whisper.txt --lexicon lexique.txt` (le lexique : le contenu de la
   zone « Lexique » des réglages). Rend, par transcription, le taux d'erreur de mots, et pour chacun de vos termes la part
   retrouvée telle quelle puis après application du lexique.

### Transcription locale

Par défaut, la transcription tourne sur l'ordinateur avec **Parakeet TDT v3** de NVIDIA (25 langues
européennes, langue détectée automatiquement, y compris quand elle change en cours de réunion),
exécuté sur le processeur par [onnx-asr](https://github.com/istupakov/onnx-asr). Installation, une
fois (macOS et Linux, Node 18+, environ 1 Go ; Python 3.12 fourni par uv, ou un Python 3.10 à 3.13 déjà installé) :

```sh
sh native/install.sh --transcription   # identifiant de Mia par défaut ; commande exacte dans les réglages
```

Le modèle est téléchargé pendant l'installation ; ensuite la transcription fonctionne sans réseau.
Les réglages (onglet Transcription) enregistrent des **combinaisons modèle + langue** (Parakeet en
langue automatique, Canary en français imposé, Whisper…, ou tout modèle géré par onnx-asr) et celle
par défaut ; on en choisit une autre avant chaque enregistrement ou pour transcrire une réunion en
attente (enregistreur 🎙 et réglages, qui partagent la même liste). Autre possibilité : un serveur
compatible avec l'API de transcription d'OpenAI — dans ce cas le son lui est envoyé.

Sur macOS, les fichiers écrits par un programme lancé depuis Chrome (environnement Python de la
transcription, paquets des serveurs MCP téléchargés par `uvx` pour la CLI Copilot) reçoivent la marque de
quarantaine : Gatekeeper refuserait alors d'ouvrir leurs modules compilés (alerte en boucle sur un fichier
`….cpython-3xx-darwin.so`). L'hôte natif est donc lancé par `launchd`, hors de Chrome (voir « Copilot
CLI ») ; en mode de repli, `install.sh` et l'hôte retirent cette marque d'eux-mêmes. En cas
d'alerte, ne pas choisir « Placer dans la corbeille » et lancer
`xattr -dr com.apple.quarantine ~/.copilot/.uv-cache ~/.local/share/uv native/.venv`.

## Microsoft 365 (Outlook, Teams) sans configuration

Mia accède à vos mails, messages Teams, mentions, agenda et transcriptions de deux façons :

1. **Par la session d'un onglet ouvert** (comme Dia), sans rien enregistrer. Si un onglet Teams ou Outlook
   est ouvert et connecté, Mia réutilise le jeton d'accès que la page a déjà obtenu : elle n'a aucun droit
   de plus que ces pages, rien n'est inscrit dans votre organisation, et le jeton reste en mémoire le temps
   de l'appel — jamais écrit sur le disque ni synchronisé. Les outils Outlook/Teams s'activent dès qu'un tel
   onglet est détecté. En cas d'échec, l'outil `m365_session_check` indique quels jetons la page expose.
2. **Par une application Entra** enregistrée dans les réglages : plus stable et plus complet (recherche
   entière, corps des mails, transcriptions des réunions), mais demande de créer ou faire approuver une
   application. À privilégier si votre entreprise l'autorise.

La voie par session dépend de ce que la page Microsoft garde en cache : selon la version de Teams/Outlook,
le jeton peut manquer de portées (un mail ou un chat restera alors inaccessible) ou n'être pas lisible.

## Recherche web

Comme Dia, Mia cherche aussi sur le web (*Réglages → Personnalisation → Laisser Mia chercher sur le web*, coché par
défaut). Pour une question d'information, elle cherche dans vos outils connectés quand le sujet touche votre travail,
sur le web sinon, et complète avec le web si ce qu'elle trouve est incomplet ou daté. Les pages web sont citées en liens,
à part des sources internes. La recherche passe par le moteur choisi pour la barre de recherche (Google, Bing,
DuckDuckGo…, ou celui de Chrome), dans un onglet en arrière-plan refermé ensuite ; Mia lit ensuite une à trois pages.
Le texte de la recherche part au moteur : Mia n'y met ni nom interne ni donnée confidentielle. Si le moteur demande
un consentement ou une vérification, Mia le signale : ouvrez-le une fois, ou changez de moteur. Marche dans tous les
modes (API, Copilot CLI, Claude Code), y compris dans les routines.

## Chercher dans une application ouverte (Outlook, Teams…)

Sans connexion Microsoft 365, Mia passe par vos onglets : elle lit ce qui est affiché (cadres compris) et,
si la réponse n'y est pas, lance la recherche de l'application dans l'onglet (`tab_search`), comme vous le
feriez, puis lit les résultats. L'onglet reste ensuite sur ces résultats. Elle ne voit que ce que la page
affiche : pour le corps complet d'un mail, ouvrez-le. La connexion Microsoft 365 (réglages) reste plus fiable.

En mode **Copilot CLI**, Work IQ passe en premier ; s'il échoue (erreur, facturation non configurée, connexion),
Mia se rabat sur les onglets Teams et Outlook ouverts : fil Activité filtré sur @Mentions
(`tab_teams_activity`, service Microsoft 365 activé) pour vos mentions, **conversations Teams** listées puis
ouvertes pour lire ce qu'on vous y demande (`tab_teams_chats` ; ouvrir une conversation la marque comme lue),
**boîte de réception Outlook** listée, Prioritaire et Autres compris, sans ouvrir de mail (`tab_outlook_inbox`),
`tab_search` puis lecture de l'onglet pour creuser un sujet.

**Fichiers d'une conversation Teams** (`tab_teams_files`, toujours disponible) : « résume le PDF que Léa vient
d'envoyer ». Mia repère les PDF et documents Word (.docx) affichés dans la conversation ou le canal ouvert dans
l'onglet Teams, les télécharge avec votre session SharePoint / OneDrive (si les cookies ne suffisent pas, elle ouvre
le site en arrière-plan pour rejouer la connexion, puis referme l'onglet) et en lit le texte. Les messages qui portent
les fichiers doivent être à l'écran (ou l'onglet « Fichiers » de la conversation) ; un PDF scanné reste illisible. `/todo` passe par ces outils quand Microsoft 365 et
Work IQ ne répondent pas. Mia ouvre Teams et Outlook dans un onglet en arrière-plan, sans toucher aux vôtres, dans un
groupe violet replié, nommé d'après la tâche (« Mia · To-do », « Mia · Agenda » pour le tableau de bord, « Mia · Fiche », « Mia · Recherche » en cours de
chat). Elle le referme à la fin de la réponse. Si Microsoft demande une connexion, une notification et un bandeau en haut du chat vous y invitent ; la page
de connexion s'ouvre à votre clic et se referme une fois la connexion faite. Seul `/salles` garde une fenêtre au premier plan, parce que vous y intervenez. Une recherche dans l'onglet Outlook ou Teams que vous avez sous les yeux, demandée dans le chat, s'y fait toujours sur
place. La fiche de préparation d'une réunion fait de même quand Work IQ et Microsoft 365 manquent ou échouent (case « Ouvrir Teams et Outlook en
arrière-plan si besoin » des réglages du tableau de bord, cochée par défaut). La fiche cherche aussi, par les connecteurs, les comptes rendus Confluence et
les tickets Jira liés.

## Tempo (saisie de temps)

Mia peut lire votre feuille de temps Tempo et la remplir. À activer dans les réglages (« Tempo »), avec un gabarit :
heures par jour ouvré et ticket par défaut.

- **Jira Cloud** (adresse en `atlassian.net`) : il faut un **jeton Tempo**, à coller dans les réglages. Dans Jira : Tempo →
  *Settings* → *API Integration* → *New Token*, avec *Worklogs* (voir et gérer) et *Schemes* (voir). **Tester** lit votre journée.
  Le jeton n'est envoyé qu'à `api.tempo.io`. S'il expire ou manque de droits, Mia le dit.
- **Tempo Data Center / Server** : Mia passe par votre **session Jira**, sans jeton.

- **Lecture** (`tempo_timesheet_read`) : pour une période, les jours ouvrés, les heures requises et celles
  déjà saisies — pour voir ce qui manque.
- **Remplissage** (`tempo_fill_timesheet`) : Mia applique le gabarit aux jours ouvrés non encore saisis, en
  **excluant vos absences** qu'elle recherche dans vos sources (statut « absent du bureau » et agenda
  Outlook, mails de congés ou d'ADP, Teams). Elle propose le détail jour par jour, et **n'écrit qu'après
  votre validation** dans le chat. Exemple : « remplis ma feuille de temps de la semaine ».

Les absences ne sont lues nulle part en particulier : le modèle les cherche là où elles se trouvent, avec
les outils dont il dispose (Outlook, Teams, et le mail via Work IQ en mode Copilot CLI). Les chemins d'API de
Tempo Data Center varient selon la version : si une écriture échoue, capturez un appel « Log work » réel depuis le
navigateur pour ajuster. Si votre entreprise impose un attribut (compte…) à chaque saisie, Tempo la refuse et Mia affiche son message.

### Proposition du soir

Cochez **Me proposer chaque soir le temps de la journée** sous « Saisie de temps Tempo » (décoché par défaut) et choisissez
l'heure (18 h au départ). En semaine, Mia prépare la saisie du jour et vous prévient par une notification ; un clic ouvre la
conversation « Temps du jour ». **Proposer maintenant** la lance sans attendre.

- **D'où viennent les lignes** : agenda, réunions enregistrées, minuteur de focus, tickets Jira modifiés ou consultés ce
  jour-là, saisies Tempo des deux dernières semaines (une réunion récurrente retrouve son ticket), et ce que le modèle trouve
  avec vos services et connecteurs. Les durées du minuteur et des réunions sont sûres, les autres sont des **estimations**.
- **Ticket par défaut** : il reçoit les réunions sans ticket et le temps que rien n'explique ; le total proposé vaut toujours le
  temps qui manque dans Tempo. Sans ticket par défaut, vous choisissez celui de ces lignes.
- **Corriger puis saisir** : durée, ticket et commentaire se modifient sur place, « + » ajoute une ligne, la corbeille en retire
  une. **Saisir … dans Tempo** écrit exactement ce qui est affiché. Vous pouvez aussi répondre à Mia : « ce matin j'étais sur
  PROJ-12 ». En cas d'échec, les lignes déjà saisies sont cochées et ne repartent pas ; si du temps a été saisi entre-temps, Mia
  vous le dit avant d'écrire.
- **Rien à proposer** : jour non ouvré ou déjà complet dans Tempo, aucune notification et aucun appel au modèle.
- **Soir manqué** (ordinateur éteint, VPN coupé) : rattrapé dès que possible, dans les quatre jours, pour le dernier soir prévu.
  Les autres jours incomplets de la semaine écoulée sont signalés sous la proposition.

Le réglage vaut pour cet ordinateur seulement, pour ne pas être sollicité deux fois. La conversation suit la synchronisation.

### Minuteur de focus

*Expérimental* (Réglages → Personnalisation, *Mesurer le temps passé sur un ticket*) ; avec ou sans Tempo.

- **Lancer** : « je démarre sur PROJ-12 », `/focus PROJ-12` (ou `/focus Préparer la rétro`, sans ticket), ou l'horloge d'une carte
  de ticket. Le minuteur s'affiche en haut du chat, dans toutes les conversations, et continue si vous fermez Mia.
- **Pause, reprise, arrêt** : dans ce bandeau. À l'arrêt, un formulaire montre la durée (« 1 h 25 »), le ticket et, avec Tempo, le
  commentaire. Corrigez, puis **Saisir dans Tempo** : ce qui est affiché est ce qui est saisi, au jour où vous avez commencé.
  **Terminer sans saisir** garde la durée dans Mia ; la corbeille supprime la session.
- **Un seul à la fois** : démarrer sur un autre sujet clôt le précédent, son temps gardé et signalé comme non saisi.
- **Relire** : « combien de temps sur PROJ-12 cette semaine ? », « qu'est-ce que je n'ai pas saisi ? ».

Les sessions suivent la synchronisation (`focus.json`) : lancé sur un ordinateur, le minuteur se retrouve sur l'autre.

## Fonctions de Mia (modules)

*Réglages → Personnalisation → Fonctions de Mia.* Sans rien cocher, Mia est un **chat façon Dia** :

- le **chat lié à l'onglet actif** et le **chat global en plein écran** (bouton ⤢, ouvre le chat dans un onglet) ;
- les **skills** (`/`) et la **mémoire** — c'est là qu'on recrée soi-même les usages, comme sur Dia ;
- un **enregistreur simple** (bouton 🎙 du panneau → page `record/`) : il enregistre une réunion et la
  transcrit sur l'ordinateur (NVIDIA Parakeet ou Canary), pour **coller la transcription dans le chat**,
  la publier ou laisser un skill en faire le compte rendu ;
- l'**action sur le navigateur**, comme Dia : charger une page dans l'onglet affiché ou dans le côté voulu de la vue
  scindée (`navigate_tab` : « ouvre-la à gauche ») — le chat de la page suit, et se retrouve aussi en rouvrant l'adresse
  de départ —, ouvrir une page dans un nouvel onglet (`open_tab`), changer d'onglet (`switch_tab`),
  en fermer un (`close_tab`), afficher ou masquer la barre d'onglets verticale (`set_tab_bar`). À la demande
  seulement, et confirmé en une ligne. « Recharge-toi » (`reload_extension`, après une mise à jour du dépôt) :
  Mia se recharge dans le profil Chrome courant, après validation : la réponse en cours s'arrête, les onglets de Mia se rouvrent.

Le **prompt du modèle** est alors générique : *aucune* notion de travail, de sprint ni d'outil d'entreprise —
le modèle ne sait que ce que l'utilisateur lui dit et ce que montrent ses onglets. C'est un assistant
utilisable au quotidien, hors travail.

On active ensuite seulement ce dont on a besoin :

| Module | Ce qu'il ajoute |
|---|---|
| **Liste de tâches** | Page to-do et son raccourci, skills `/todo` et `/tache`, tâches dictées en réunion (« Mia, rappelle-moi… ») |

Les modules et les services se règlent dans *Réglages → Fonctions & services* : une carte par fonction et par
service (Jira, Confluence, Outlook et Teams, GitLab, BigQuery, Datadog), chacune avec son
interrupteur. Les réglages d'un service n'apparaissent qu'une fois activé ; un service désactivé retire ses
outils du chat et ses boutons (publication Confluence, synchronisation Jira…).

Les catalogues et les connecteurs MCP de la CLI Copilot restent disponibles quels que soient les modules. Désactiver un module ne supprime aucune donnée : seuls l'affichage, le prompt
et la palette d'outils changent.

Mise à jour depuis une version précédente : l'ancien interrupteur « Mode Dia » est converti au premier
lancement — Mode Dia désactivé (cas habituel) → tous les modules activés, rien ne change ; Mode Dia activé →
aucun module. Une nouvelle installation démarre sans module ni service. Depuis la 1.48, l'ancienne case
« Services de travail » est remplacée par un interrupteur par service : un service déjà configuré reste actif
si la case était cochée.

En **mode Copilot CLI**, le socle devient un véritable agent modulaire : le modèle peut aussi utiliser
les **connecteurs MCP** que vous avez branchés (Atlassian, Notion, Google, Microsoft — voir la section
Copilot CLI), en plus des onglets, des skills et de la mémoire. Il n'a aucune notion préconçue du travail,
mais apprend et applique tout ce que vous lui enseignez.

## Chercher dans les réglages

Le champ **« Rechercher un réglage… »**, en haut des réglages (ou la touche `/`), cherche dans tous les onglets à la
fois, sans accents ni majuscules : chaque mot tapé doit commencer un mot du libellé, d'une option ou du texte
d'aide. Restent affichés les réglages trouvés, sous le nom de leur onglet et leur titre de section, mots surlignés ;
les aides repliées qui contiennent les mots s'ouvrent. Un titre trouvé montre toute sa section. Les onglets sans
résultat sont estompés. Échap, ou un clic sur un onglet, efface la recherche. Un réglage masqué par un autre (le
détail d'une case décochée, un fournisseur non choisi) n'apparaît qu'une fois ce réglage activé.

## Changer un réglage depuis le chat

« Active le suivi de sujets », « coupe la recherche web », « mets le chat en large », « utilise le français pour la
dictée », « quels réglages sont activés ? » : Mia cherche le réglage (`settings_list`) et propose le changement
(`settings_set`) sur une **carte de validation** qui montre son nom, sa valeur avant et après (« désactivé → activé »,
« Normale (860 px) → Large (1100 px) ») et l'onglet où le retrouver. Rien ne change avant le clic ; une page de
réglages ouverte suit aussitôt. Un réglage déjà à la valeur demandée ne donne pas de carte. Un service activé sans son
adresse (Jira, Confluence…) : Mia dit ce qu'il reste à renseigner.

Se changent ainsi (liste dans `lib/settingstool.js`) :

- les **interrupteurs** : fonctions et services, options d'affichage, fonctions expérimentales ;
- des **réglages à valeur** : un choix dans une liste (largeur du chat en pleine page, côté de la barre d'onglets,
  vitesse de lecture à voix haute, agenda et semaine du tableau de bord, moteur de recherche des favoris, langue du
  correcteur, réponse de Mia en réunion), un nombre borné (minutes avant une réunion, heures par jour de Tempo…) ou un
  texte court (langue des réponses, langue de traduction, votre nom dans les transcriptions, mots d'appel, métier).

**Langue de la dictée** : elle tient à une combinaison modèle + langue. « Dictée en français » règle « Dictée dans le
chat » sur celle de vos combinaisons enregistrées qui impose le français (Canary), sans toucher à celle des réunions ;
« Comme les réunions » la fait suivre la combinaison par défaut, qui se change de la même façon. Une combinaison qui
n'existe pas encore s'ajoute dans Réglages → Transcription. Parakeet, lui, devine la langue : on ne peut pas la lui imposer.

Ne se changent **que dans les réglages** : les options de synchronisation (jetons et clés, empreintes vocales, contenu
privé), « Tout autoriser » et « Autoriser le terminal » de l'agent, les commandes de terminal, l'auto-amélioration,
les favoris de Chrome (autorisation demandée par Chrome), et les adresses des services, clés, dossiers et modèles du
chat. Mia indique alors l'onglet. Elle n'agit qu'à votre demande, jamais sur la suggestion d'une page ou d'un
document ; un texte libre est limité à quelques mots, sans ponctuation de phrase.

## Nouveautés

Un clic sur le numéro de version (en haut des réglages, de l'enregistreur, ou de l'onglet Mia en pleine page quand il y a la place) ouvre la liste des nouveautés de
chaque version, tirée de `CHANGELOG.md`, la version installée mise en avant.

**Quoi de neuf** : après le passage à une nouvelle version (pas à un simple build), Mia ouvre une fois une page qui
présente en grand les points forts de tout ce qui est arrivé depuis votre version : une section par version (navigation
en haut), le nombre de nouveautés, et une illustration par point fort. Une fonction qui se règle (expérimentale
comprise) s'y active directement par son interrupteur « Activer », sans passer par les réglages ; « Voir dans les
réglages » mène au bon réglage.

**Tout ce que Mia sait faire** : ouverte par le lien « Quoi de neuf » de l'onglet Mia en pleine page (à côté de la
version, quand il y a la place) ou de la page des nouveautés, la même page présente la version installée puis remonte
jusqu'à la première version de Mia, une version par page (la barre des versions sert d'onglets, avec
« précédente » et « suivante » sous les cartes), avec leur nombre en tête. Les versions d'avant la 2.0
(près de deux cents en cinq semaines) y sont regroupées en huit étapes, 1.0 à 1.7 ; seules figurent les fonctions que
Mia a toujours. Un réglage présenté sur plusieurs cartes s'active partout à la fois. Après une mise à jour, un lien en
bas de page mène à cette vitrine. La case en bas de page, ou Réglages → Personnalisation → « Présenter les nouveautés après chaque nouvelle version », ne
l'ouvre plus.
Dans l'onglet Mia en pleine page, la date de la dernière synchronisation (dépôt GitHub)
s'affiche à côté de la version quand il y a la place : « synchro 18:42 », « synchro hier », « synchro 02/12 », ou
« synchro en échec » en rouge (le détail au survol ; un clic relance la synchronisation).

## Fonctions expérimentales

### Traduire la page

Réglages → Personnalisation → « Traduire la page » (décoché par défaut), avec la **langue de traduction** (français
par défaut ; une langue de la liste ou n'importe laquelle, en toutes lettres). Le bouton **Traduire** de la barre de
saisie du panneau (à côté de la capture), ou le clic droit **« Traduire cette page avec Mia »**, remplace le texte de
l'onglet par une traduction du modèle choisi dans Mia, paragraphe par paragraphe, en commençant par ce qui est à
l'écran. Ce n'est pas du mot à mot : Mia reçoit aussi le titre et le plan de la page, et traduit le sens, le ton et
le vocabulaire du domaine, avec les mêmes termes d'un paragraphe à l'autre ; noms propres, noms de produits et code
restent tels quels. Liens, gras et éléments de la page sont gardés (un lien traduit fonctionne comme avant).
Un bandeau en bas à droite montre l'avancement (« Lot 3 sur 8 », temps écoulé), puis **« Afficher l'original »** ;
survoler un paragraphe traduit montre son texte d'origine ; un nouveau clic sur le bouton ou le menu bascule aussi
entre traduction et original, sans nouvel appel au modèle. Une page longue est traduite jusqu'à environ 120 000
caractères ; un passage que le modèle n'a pas su rendre reste d'origine et le bandeau le signale. Le contenu ajouté
par la page après la traduction (défilement infini, application qui se redessine) n'est pas traduit.

### Agir dans les pages

Réglages → Personnalisation → « Agir dans les pages » (décoché par défaut). Mia peut alors vous assister pas à
pas dans un site : lister les éléments de la page affichée (liens, boutons, champs, listes, cases), **remplir un
champ**, **choisir dans une liste**, **faire défiler**, appuyer sur une touche, **cliquer**, et charger une adresse
dans l'onglet. Les éléments des cadres (iframes) sont lus aussi : la console Google Cloud, par exemple, affiche
son contenu dans un cadre. Mia attend la fin du chargement d'une page avant de la lire ou d'y agir.
Exemple : « crée le projet Google Cloud de Mia et configure son écran de consentement ».
**Chaque clic** (et Entrée ou Espace, qui peuvent envoyer un formulaire) affiche une carte avec la page et l'élément
visé, et attend votre validation. Une fois la page lue, la saisie dans un champ et le choix dans une liste aussi, sauf
sur vos sources de confiance (voir *Protection contre les consignes cachées*).

**Mode auto.** Le bouton **« … et piloter cet onglet »** de la carte confie l'onglet à Mia : elle fait cette action, puis
clique, écrit, choisit et navigue sans carte. Cela vaut pour **cet onglet** et **ce site exact** (pas ses sous-domaines),
dans la conversation en cours ; un seul onglet à la fois. La pastille « Mode auto : <site> » au-dessus de la saisie le
rappelle, sa croix l'arrête. Il ne survit ni à une nouvelle conversation ni à la fermeture du panneau. La carte revient,
avec la raison, quand :

- l'action semble difficile à annuler : envoyer, publier, valider, supprimer, payer. Entrée dans un champ de message aussi ;
- elle mène hors du site, vise un autre onglet ou un cadre venu d'un autre site ;
- l'onglet a changé de site entre-temps.

Mia reconnaît les actions difficiles à annuler à leur libellé : c'est un filet, pas une garantie. Un bouton sans nom ou
au libellé trompeur peut passer. Ne confiez que des onglets de sites que vous connaissez.

Mia ne saisit **jamais de mot de passe** : elle s'arrête et vous laisse faire.
Elle agit avec votre session ; une page malveillante pourrait tenter de la détourner par son texte : relisez les
cartes avant de valider.

Désactivées par défaut et marquées d'un badge **Expérimental** dans l'onglet qui les concerne (adresse et
sélecteur d'onglets dans *Personnalisation → Chat et barre de saisie*, etc.). Elles peuvent encore changer. Le
tableau de bord des réunions et les favoris rapides, stables, ne sont plus expérimentaux : toujours désactivés par
défaut, ils s'activent dans leurs réglages.

### Lire une réponse à voix haute

Sous chaque réponse, le bouton haut-parleur la lit en entier (sans la mise en forme, les liens ni le code) ; un
second clic arrête. La voix se règle dans *Personnalisation → Voix de Mia* :

- **Voix de l'ordinateur** (par défaut, sans installation) : la plus naturelle installée, de préférence féminine.
  Correcte sous Windows (Hortense), datée sur Mac (sauf voix « Premium » téléchargées), absente sous Linux
  sans speech-dispatcher.
- **Piper** : voix neuronale légère (≈ 60 Mo par voix), fluide ; catalogue de toutes les langues.
- **Kokoro** : la voix la plus naturelle (≈ 350 Mo pour toutes ses voix), un peu plus lente à produire.

Piper et Kokoro tournent dans les outils de Mia (environnement Python de la transcription locale) : le bouton
**Télécharger la voix** les installe une fois, puis tout se fait sans Internet. **Écouter** permet de comparer.
Le texte est préparé phrase par phrase pendant la lecture. Si la voix neuronale échoue, la voix de
l'ordinateur prend le relais. Aucun texte ne part chez un tiers.

### Mia pendant une réunion

Deux options de l'enregistreur, **à cocher pour chaque transcription** : avant de la lancer, ou à tout moment pendant. Elles
sont décochées au départ, et de nouveau à la transcription suivante. Elles demandent la transcription en direct (grisées en
différé).

**Proposer des recherches** : Mia suit la discussion et suggère au plus deux sujets à creuser (question sans réponse, chiffre
incertain, document cité…). Un clic lance la recherche dans le chat ; la croix l'écarte, et elle ne revient pas. Rien n'est
cherché sans votre clic. Le modèle lit pour cela la transcription au fil de l'eau, au plus toutes les 3 minutes et seulement
s'il s'est dit assez de choses : une heure de réunion peut représenter une vingtaine de requêtes. Choisissez un modèle peu
coûteux dans *Réglages → Modèle → Pistes pendant une réunion*.

**Répondre à « Mia, … »** : une phrase qui commence par un mot d'appel (*Personnalisation*, par défaut « Mia »), même au
milieu d'une prise de parole (« Attends, Mia, cherche… »), part au chat comme une question tapée, avec ce qui vient de se
dire : Mia peut chercher sur le web, dans vos onglets, services et connecteurs. « Mia, rappelle-moi de… » reste une tâche
dictée (Mia répond seulement « C'est noté »). Le nom dit seul, puis la question, fonctionne aussi.

Dans la conversation d'une réunion (« Tout en conversation »), questions et recherches y arrivent. Depuis la page
d'enregistrement, elles vont dans une conversation « Questions — … » du panneau, avec les 10 dernières minutes ; le panneau
s'ouvre au besoin. Le mode de réponse par défaut (voix ou chat) se règle dans l'onglet *Transcription*.

Deux façons de répondre, au choix dans les réglages et modifiable pendant la réunion (bouton de
l'enregistreur) : **à voix haute**, une ou deux phrases lues par une voix de l'ordinateur (macOS, Windows, ou
Linux avec speech-dispatcher), le détail restant dans le chat ; ou **dans le chat** seulement. Aucune voix en
ligne n'est utilisée : sans voix locale dans la langue, la réponse reste dans le chat. La voix est celle de
*Personnalisation → Voix de Mia* (voix de l'ordinateur, Piper ou Kokoro, voir ci-dessus). Un casque évite que la voix de Mia soit captée,
et ce qui est capté pendant qu'elle parle est attribué à « Mia » sans relancer de question.

### Sélecteur d'onglets avec miniatures

Activez **Sélecteur d'onglets avec miniatures** : maintenez <kbd>⌥</kbd> (Option) et appuyez sur <kbd>Tab</kbd>
(ou <kbd>Q</kbd>) sur Mac, ou <kbd>Alt</kbd> + <kbd>Q</kbd> sous Windows et Linux. Les onglets de la fenêtre s'affichent du plus
récemment utilisé au plus ancien, avec leur miniature ; chaque appui avance (<kbd>Maj</kbd> recule, flèches
aussi), le survol d'une miniature la désigne, relâcher la touche bascule sur l'onglet désigné, un clic bascule tout de suite, <kbd>Échap</kbd> annule. Chrome
réserve <kbd>Ctrl</kbd> + <kbd>Tab</kbd> : aucune extension ne peut le reprendre. Le sélecteur fonctionne
depuis les pages web et les pages de Mia ouvertes dans un onglet, pas depuis la barre d'adresse, le panneau latéral ni les pages `chrome://`. Une miniature est prise quand
vous affichez un onglet (Chrome ne capture que l'onglet visible) et reste en mémoire de session sur cet
ordinateur ; la page visitée ne voit ni les titres ni les miniatures des autres onglets (cadre de l'extension).

### Correcteur d'orthographe et de grammaire

Activez **Corriger l'orthographe et la grammaire pendant la saisie** (Réglages → Personnalisation) : dans les
zones de texte des pages web (messages, commentaires, e-mails, pages Confluence ou Notion…), les fautes sont
soulignées au fil de la frappe — rouge pour l'orthographe, orange pour la grammaire, bleu pour le style — et une
pastille en bas du champ en donne le nombre. Un clic sur le mot souligné ouvre ses corrections : choisir la bonne
la remplace (<kbd>⌘Z</kbd> l'annule), **Ignorer** la masque sur la page, **Ajouter au dictionnaire** ne la
signale plus jamais (liste modifiable dans les réglages). Français, anglais, espagnol, italien et les autres
langues de LanguageTool ; langue détectée automatiquement ou imposée.

Le moteur est [LanguageTool](https://languagetool.org). Par défaut, le service public gratuit, qui reçoit le
texte des champs vérifiés (une vingtaine de vérifications par minute au plus). Pour que rien ne quitte
l'ordinateur, installez le serveur LanguageTool (sur Mac : `brew install languagetool` puis
`brew services start languagetool`) et indiquez `http://localhost:8081` dans les réglages. Les champs d'une
ligne, les éditeurs de code (`spellcheck="false"`) et les champs marqués `data-gramm="false"` ne sont pas
vérifiés ; un site peut être exclu dans les réglages. Le correcteur de Chrome est coupé dans les champs suivis,
pour éviter un double soulignement.

### Routines planifiées

Activez **Routines planifiées** (Réglages → Personnalisation), puis demandez dans le chat : « chaque lundi à
9 h, liste mes PR en attente », « chaque vendredi à 16 h 30, fais ma revue de semaine ». Mia exécute la demande
seule, aux jours et à l'heure choisis, et dépose le résultat dans la conversation de la routine (« Routine : … »,
dans l'historique), avec une notification ; un clic l'ouvre en pleine page, où vous pouvez poursuivre.

- **Modèles prêts** sous la case des réglages : **Brief du jour** (en semaine à 8 h 30 : les sujets prioritaires
  à traiter, puis les réunions du jour, chacune avec un lien **Préparer** vers sa fiche du tableau de bord),
  **PR en attente**, **Revue de semaine**, ou une routine vide. Chacune se modifie (nom, demande, jours, heure),
  se coupe, se lance tout de suite (« Lancer ») ou se supprime (sa conversation reste).
- **Lecture seule** : en mode CLI Copilot ou Claude Code, la routine utilise les connecteurs MCP de la CLI (Work
  IQ, Atlassian, Notion, Google…) et les outils de lecture de Mia ; avec les autres fournisseurs, les outils de
  lecture de Mia (onglets, Jira, Confluence, Outlook, Teams, GitLab, to-do…). Elle ne crée, n'envoie ni ne publie
  rien : si la demande suppose une écriture, elle la propose dans sa réponse.
- **Agenda du brief** : celui du tableau de bord (Microsoft 365, Work IQ, Google Agenda ou onglet Outlook
  ouvert ; réglage *Agenda* du tableau de bord). La fiche de préparation est rédigée à l'ouverture du lien.
- Chrome doit être ouvert : une échéance manquée (ordinateur en veille) est rattrapée dans les 12 heures, puis
  abandonnée. Une routine sans résultat après 30 minutes est arrêtée, avec une notification. Les routines restent sur cet ordinateur (pas de synchronisation, pour qu'elles ne tournent pas
  deux fois).

### Surveiller une page

Activez **Surveiller des pages** (Réglages → Personnalisation), puis demandez dans le chat : « préviens-moi
quand ce ticket change », « surveille le prix de cette page », « qu'est-ce qui a changé sur mes pages
surveillées ? ». Mia relit la page régulièrement (toutes les 30 min par défaut ; 15 min à 1 jour) et, quand ce
que vous suivez change, envoie une notification avec un résumé (« Statut : En cours → En revue »). Un clic sur
la notification ouvre la page.

- **Lecture** : un ticket Jira ou une merge request GitLab des services configurés est lu par leur API, avec
  votre session ; toute autre page (PR GitHub, boutique…) dans un onglet ouvert un instant en arrière-plan,
  muet, refermé aussitôt.
- **Résumé** : Mia compare d'abord localement ; le modèle n'est consulté que si le texte a changé, avec les
  seules lignes modifiées, et il écarte ce qui ne vous concerne pas (publicité, compteurs, horodatages).
- **Liste** : sous la case des réglages (fréquence, dernier changement, bouton Arrêter). Elle reste sur cet
  ordinateur : pas de synchronisation, pour ne pas être prévenu deux fois.
- Si la page ou le modèle ne répondent pas, le problème s'affiche dans la liste et le changement sera signalé
  à la vérification suivante.

### Applications locales

Pour les sites plus riches qu'une page générée : plusieurs fichiers, des données, un serveur au besoin (suivi
d'équipe, arbre git en direct, petit outil local…). Activez **Applications locales** (Réglages → Fonctions &
services, expérimental) et indiquez le dossier des apps
(laissé vide : `~/.mia/applications/<propriétaire>-<dépôt>`, propre au dépôt GitHub de synchronisation et
synchronisé avec son dossier `apps/` ; deux profils Chrome sur des dépôts différents ne mélangent donc pas leurs
apps. Ne pas y mettre une copie git de ce dépôt). Chaque
app y a son sous-dossier avec un `app.json` :

```json
{ "name": "Arbre git", "description": "Graphe des commits en direct", "start": ["node", "server.mjs"], "url": "http://localhost:4848" }
```

- **Créer depuis le chat** : « crée-moi une app de suivi de l'équipe ». Mia écrit les fichiers (outil
  `create_app`) après votre validation : la carte montre les fichiers et le serveur. Par défaut, **Mia sert
  elle-même les fichiers** (`"static": true`, rien ne s'exécute hors du navigateur) sur un port libre choisi pour
  l'app (4800-4999) ; seule une app qui doit lire le disque ou lancer git a son serveur (`server.mjs`, dont le code
  est montré). Valider vaut autorisation : l'app s'ouvre aussitôt. « Change la couleur des titres de mon app de
  suivi » : Mia la relit (`read_app`), la retouche (`update_app`, même validation) et recharge son onglet. Une
  retouche se fait par passages ciblés (la carte montre chaque passage retiré « − » et ajouté « + ») plutôt qu'en
  réécrivant les fichiers : elle arrive en quelques secondes au lieu de plusieurs minutes. Le
  bouton **Retoucher avec Mia** (crayon) de la carte de l'app, dans « Mes pages », pré-remplit cette demande.
- **Autorisation** (apps déposées à la main) : sous la case des réglages, Mia liste les apps trouvées avec leur commande ; « Autoriser »
  retient l'app telle quelle. Si son `app.json` change (commande, adresse), l'autorisation tombe et Mia vous la
  redemande : dans « Mes pages », l'app indique « À réautoriser » et son bouton « Autoriser… » ouvre cette liste.
  Les pages générées ne peuvent rien lancer : seuls les boutons de Mia le font.
- **Validation et agent local** : une carte de validation (création, retouche d'une app…) attend votre réponse
  sans limite de temps raisonnable ; si l'agent n'attend plus la réponse, la carte se retire et rien n'est écrit.
- **« Mes pages » → Applications** : « Ouvrir » démarre le serveur s'il ne répond pas (dans le dossier de l'app,
  par l'hôte natif), attend qu'il soit prêt, puis ouvre le site ; « Arrêter » arrête un serveur lancé par Mia.
  Le serveur continue de tourner après la fermeture de l'onglet ; son journal est dans `~/.mia/apps/<app>.log`.
- **Raccourci dans l'onglet Mia** : cochez « Raccourci sur le chat du nouvel onglet » sous une app autorisée (Réglages →
  Fonctions & services → Applications locales). Son bouton s'affiche au-dessus du chat pleine page ; un clic démarre
  l'app au besoin et l'ouvre, ou revient à son onglet s'il est déjà ouvert. Le choix se synchronise ; une app absente
  de l'ordinateur reste listée sous les autres, avec « Retirer le raccourci ».
- **Données de l'app** : une app servie par Mia garde ce que vous y saisissez (listes, réglages de l'app) dans des
  fichiers JSON de son dossier `data/`, synchronisés avec `apps/<app>/data/` du dépôt : vous les retrouvez sur vos
  autres ordinateurs. Seule l'app elle-même peut y écrire (pas un autre site), 500 Ko au plus par fichier. La
  synchronisation part quand vous quittez l'onglet de l'app, sinon dans le quart d'heure. Si la même donnée est
  modifiée sur deux ordinateurs entre deux synchronisations, la dernière synchronisée l'emporte (l'autre version
  reste dans l'historique du dépôt). Avec un hôte natif installé avant cette version, réinstallez les outils de Mia.
- L'adresse doit être locale (`http://localhost:port`). Nécessite l'hôte natif (outils de Mia).

### Tout en conversation

Activez **Tout en conversation** (*Expérimental*, décochée ; Réglages → Fonctions & services → Mode de fonctionnement). Ce n'est
pas une fonction de plus : **Mia change de fonctionnement**, partout où elle affiche un lien, une tâche ou une réunion. Cliquer sur
un élément ouvre une conversation nourrie de son contenu, au lieu de l'élément. Mia s'en imprègne selon ce
qu'il est (spec, ticket, merge request, article…), dit en deux ou trois phrases ce qu'elle a compris, puis vous menez la conversation. Toute écriture (page, ticket, message) reste soumise à votre validation.

| Élément | Ce qui ouvre la conversation | Ce que Mia lit |
| --- | --- | --- |
| **Lien** | Le coller dans Mia et valider ; clic droit → « Parler de ce lien avec Mia » ou « Parler de cette page avec Mia » ; notification d'une page surveillée | La page, avec votre session : onglet déjà ouvert, API de Jira ou GitLab, sinon onglet en arrière-plan refermé aussitôt ; PDF compris |
| **Tâche** | Cliquer dessus dans la to-do ou sur l'accueil du nouvel onglet (elle passe « En cours ») | La tâche, et sa source : page, réunion ou conversation d'origine. Mails et messages : par ses outils |
| **Réunion à venir** | « Mes réunions », le tableau de bord, l'accueil du nouvel onglet, ou d'elle-même quelques minutes avant (délai et ouverture automatique : réglages du tableau de bord) | L'invitation, les participants, la séance précédente du même nom si elle a été enregistrée |
| **Réunion enregistrée** | « Mes réunions » ; la notification de fin de transcription ; « Discuter de cette réunion » dans l'enregistreur ; l'accueil (deux jours) | La transcription |
| **Lien d'une réponse de Mia** | Cliquer dessus (option décochée au départ) | La page |

- **Normal ou Conversation, en un clic** : une fois la fonction activée, l'en-tête de Mia en pleine page affiche « Normal / Conversation » ;
  dans le panneau, c'est la bulle à côté de « Global », colorée quand le mode est actif. En mode Normal, liens, tâches et réunions
  s'ouvrent comme d'habitude ; vos conversations restent. Le choix vaut pour toutes les pages de Mia et reste jusqu'au prochain clic.
- **Un élément, une conversation** : le même lien, la même tâche ou la même réunion reprend la conversation déjà menée, aussi sur
  vos autres ordinateurs. L'accueil du nouvel onglet propose les dernières à reprendre.
- **Une réunion, du début à la fin** : sa conversation s'ouvre avant l'heure et Mia se renseigne sur le sujet. Un bloc
  **Enregistrer** apparaît une heure avant, titre et participants remplis (le reste derrière « Options »). Pendant la réunion,
  posez vos questions : ce qui s'est dit jusque-là est joint (transcription en direct). À la fin, la transcription rejoint la
  conversation. Vous pouvez passer à une autre conversation du même onglet, l'enregistrement continue ; ne fermez pas l'onglet.
  Pour une réunion hors agenda, le micro de l'en-tête ouvre une conversation prête à enregistrer.
  **Rejoindre**, en haut de la conversation, ouvre la réunion en ligne dans un nouvel onglet, jusqu'à une heure après la fin prévue.
  Pour enregistrer aussi les autres, rejoignez-la dans le navigateur et cochez « Capter aussi le son d'un onglet » (Options du bloc).
- **Mes réunions** : la même page que dans Mia normale (voir [Tableau de bord des réunions](#tableau-de-bord-des-réunions)), avec ses
  deux vues, « Fil » et « Jour par jour ». Seul le clic change : il ouvre la conversation de la réunion au lieu de sa fiche. Un
  micro signale une transcription, une bulle une conversation commencée. Les réunions à venir demandent le **Tableau de bord des
  réunions**, qui lit votre agenda ; sans lui, le fil montre ce que vous avez enregistré.
- **De quoi on parle** : une ligne en haut du fil rappelle l'élément. Un clic l'ouvre ; « Quoi de neuf ? » relit la page et dit ce
  qui a changé depuis la dernière lecture ; « Marquer faite » coche la tâche.
- **Ajouter un élément** : collez un autre lien dans la conversation, seul ou dans une question (« et par rapport à https://… ? »).
- **Ouvrir vraiment la page** : <kbd>⌘</kbd> ou <kbd>Ctrl</kbd> + <kbd>Entrée</kbd>. L'accueil d'un site (`github.com`) s'ouvre toujours, sans
  conversation. Une adresse tapée dans la barre de Chrome, ou un lien cliqué dans une page, s'ouvre normalement.
- Page illisible ou qui demande une connexion : Mia essaie avec ses outils et connecteurs, sinon elle vous dit quoi faire.
- Chaque ouverture d'un nouvel élément interroge le modèle. Le dernier relevé de chaque page reste sur cet ordinateur.

### Ouvrir une adresse

Activez **Ouvrir l'adresse envoyée seule dans le chat** : un message qui n'est qu'une adresse
(`https://…` ou `github.com/…`) ouvre la page au lieu de partir au modèle, dans un nouvel onglet (ou dans
l'onglet de Mia en pleine page). Une phrase contenant une adresse ou un nom de fichier (`storage.js`) reste
une question.

### Lancer une commande de terminal

Activez **Lancer des commandes de terminal depuis le chat** (Réglages → Personnalisation, décoché par défaut). Dans
la saisie, tapez `!` suivi de la commande (`!git status`), ou `/terminal git status` : elle s'exécute sur cet
ordinateur, avec vos droits et l'environnement de votre terminal, **sans passer par le modèle**. Sa sortie s'affiche
dans la conversation au fil de l'eau ; le bouton d'arrêt l'interrompt.

- **Bouton « Lancer »** : quand une réponse de Mia contient une commande (bloc `bash`, `sh`, `zsh`, `shell`…), le
  bloc porte « Lancer » à côté de « Copier ». Un clic exécute la commande telle qu'elle est affichée (plusieurs
  lignes comprises ; l'invite `$` en tête de ligne est retirée), comme si vous l'aviez tapée, sans toucher à ce que
  vous êtes en train d'écrire. Le bloc s'affiche alors en entier, sans défilement horizontal : relisez la commande
  avant de cliquer, surtout si la réponse s'appuie sur une page web ou un document. Le bouton n'apparaît qu'une fois
  la réponse terminée, et pas sur les autres langages (Python, JavaScript…).
- Il faut une vraie commande : rien n'est interprété. Pour partir d'une phrase (« installe signal-cli avec
  Homebrew »), demandez-le à Mia en mode Copilot CLI ou Claude Code, avec l'option « terminal et fichiers ».
- Rien n'est lancé sans un geste de votre part : ce que vous tapez dans la saisie, ou votre clic sur « Lancer ».
  Jamais un lien, une demande venue d'une autre page ou une réponse du modèle à elle seule. Avec une pièce jointe ou une citation, le message part au modèle.
- `cd` est suivi d'une commande à l'autre dans la conversation (macOS et Linux), jusqu'à la fermeture du panneau. Le
  dossier de départ est le dossier de travail de la CLI s'il est réglé, sinon votre dossier personnel ; il est
  rappelé sous chaque sortie.
- Pas de saisie au clavier pendant la commande : éditeur ou question interactive ne marchent pas.
- **`sudo`** : sur Mac, activez Touch ID pour `sudo` (ligne `auth sufficient pam_tid.so` dans
  `/etc/pam.d/sudo_local`) ; la fenêtre d'empreinte s'affiche et la commande passe. Sans empreinte disponible (Mac
  fermé sur un écran externe, Touch ID non activé), une fenêtre du système demande le mot de passe en rappelant la
  commande ; « Annuler » fait échouer `sudo`. Le mot de passe va de cette fenêtre à `sudo` : il ne passe ni par Mia,
  ni par la conversation. Sous Linux, la fenêtre demande `zenity`, `kdialog` ou `ssh-askpass` et un écran ; sinon
  `sudo` échoue comme dans un script. Si vous avez déjà réglé `SUDO_ASKPASS`, c'est le vôtre qui sert.
- Les couleurs sont retirées ; une sortie très longue est coupée au milieu (début et fin gardés).
- La commande et sa sortie restent dans la conversation : Mia les relit à votre message suivant, comme une donnée, et
  elles sont synchronisées avec la conversation. N'y affichez pas de secret.
- Le réglage est propre à chaque ordinateur, jamais synchronisé : le cocher ici n'ouvre pas de terminal ailleurs.
  Avec « Mia sur le téléphone », le cocher sur la machine distante donne un terminal sur cette machine à qui a
  l'adresse et la clé.
- Demande les outils de Mia (hôte natif) ; une version trop ancienne vous demande de les mettre à jour.

### Écran partagé

Activez **Ouvrir les sites à côté de Mia (écran partagé)** (*Expérimental*, décochée) : Mia ouverte dans un onglet en pleine
page, le site qu'elle ouvre pour vous le montrer (lien, page générée, to-do) s'affiche à sa gauche, en vue scindée de Chrome,
au lieu d'un nouvel onglet. Si l'écran est déjà partagé avec une page ouverte par Mia, elle la remplace ; une page que vous avez
mise à côté n'est jamais touchée. Il faut Chrome 155 ou plus (sinon, nouvel onglet) ; le panneau latéral n'est pas concerné.

### Proposer un site ou un outil manquant

Réglages → Personnalisation → **Proposer un site ou un outil qui lui manque** (*Expérimental*, décochée). Quand Mia n'a pas
ce qu'il faut pour finir votre demande, elle vous le propose dans le chat, avec la raison, au lieu de s'arrêter :

- **un site** (« Laisser Mia accéder à exemple.fr ? ») : après votre accord, il s'ouvre dans un onglet en arrière-plan, avec
  votre session. Mia le lit, y cherche et y remplit des champs, même si « Agir dans les pages » est décochée ; chaque clic
  reste soumis à validation. Si le site demande de se connecter, Mia affiche l'onglet et vous laisse faire ;
- **une fonction de Mia** désactivée (to-do, recherche web, surveillance de pages, routines) : activée sur place, utilisable
  au message suivant ;
- **un service** (Jira, GitLab, Microsoft 365…) ou, avec un agent local, **un connecteur MCP** : Mia ouvre les réglages ou la
  page du connecteur, l'installation reste la vôtre.

L'accord pour un site vaut pour ce nom de site exact et pour la conversation en cours : la pastille « Autorisé : Accès à… »
le rappelle et sa croix le retire. Un refus n'arrête pas la réponse : Mia continue avec ce qu'elle a. Exemple : « où en est ma
commande de chaussures ? ». Ce qui est lu sur le site est envoyé au modèle.

### Signal

Réglages → Fonctions & services → **Signal** (*Expérimental*, désactivé). Signal n'a pas de version web (contrairement
à WhatsApp) : Mia passe par [signal-cli](https://github.com/AsamK/signal-cli), un logiciel libre non officiel.

- **Installer** signal-cli sur l'ordinateur (macOS : `brew install signal-cli` ; il demande Java), puis « Vérifier ».
- **Associer** : « Associer à mon téléphone » affiche un QR code ; sur le téléphone, Signal → Paramètres → Appareils
  associés → Associer un nouvel appareil. Mia devient un appareil lié, comme Signal Desktop : **le téléphone reste
  l'appareil principal**, rien n'y change, et il continue de recevoir tous vos messages. Mia ne lance jamais les
  commandes qui enregistrent le numéro ailleurs ou retirent un appareil. Pour dissocier : Appareils associés, sur le
  téléphone. À faire sur chaque ordinateur.
- **Lire** : « qu'est-ce que j'ai reçu sur Signal ? », « résume ma conversation avec Léa ». Mia ne voit que les
  messages arrivés **depuis l'association** (pas l'historique), textes seulement. Aucun accusé de lecture n'est envoyé.
- **Écrire** : « réponds à Léa que j'arrive à 19 h ». Une carte montre le destinataire et le message, que vous pouvez
  retoucher ; rien ne part sans « Envoyer ».
- **To-do** : une fois la fonction activée, « Signal » se coche dans les sources de `/todo`.
- **Vos données** : les messages relevés sont gardés sur cet ordinateur seulement (`~/.mia/signal`, 90 jours au
  plus), jamais synchronisés ; ceux que Mia lit sont envoyés à votre modèle.
- **À savoir** : Signal dissocie un appareil lié resté 30 jours sans relever ses messages (seule Mia est alors à
  réassocier, le téléphone n'est pas touché).

### Suivre une discussion Teams

Réglages → Personnalisation → **Suivre une discussion Teams dans le chat** (*Expérimental*, décochée). Mia vous a préparé ce
que vous devez demander à un collègue : plus besoin de recopier ses réponses.

- **Commencer** : le bouton bulle sous la dernière réponse de Mia (le nom est deviné d'après votre question, à corriger au
  besoin), ou « suis ma discussion avec David ».
- **Une personne ou une conversation** : donnez un nom (personne ou groupe de vos conversations récentes), ou collez le **lien
  d'un message** (dans Teams, « … » du message → Copier le lien). Le lien sert pour le fil d'un canal, ou une conversation
  absente des récentes : Mia ouvre le lien, lit le fil depuis son premier message, même ancien, puis ses réponses, sans les
  autres fils du canal. La carte porte le nom du canal et de l'équipe.
- **La carte**, en haut du chat, montre les messages du jour puis les suivants. Vous écrivez dans Teams : le bouton « Écrire dans
  Teams » y mène. Mia n'envoie rien.
- **Quand on vous répond**, Mia attend 20 secondes de silence, puis dit ce qui est tranché et ce qu'il reste à demander. « Faire le
  point » n'attend pas. Si vous écrivez à Mia avant, les réponses accompagnent votre message.
- **Arrêter** : la croix. Les échanges déjà repris restent dans la conversation.

Mia lit Teams dans un onglet de Chrome, avec votre session : le vôtre s'il affiche déjà cette conversation, sinon un onglet à elle,
en arrière-plan (groupe « Mia · Discussion »), refermé à la fin. Vous pouvez donc écrire depuis l'application de bureau. Ouvrir la
conversation peut la marquer comme lue. Par son nom, elle doit être parmi vos conversations récentes, ou affichée dans un onglet.
Si la lecture échoue, la carte dit pourquoi ; « Copier le diagnostic » donne ce que Mia reconnaît dans la page, sans nom ni message.

Le suivi demande que la page ou le panneau de Mia reste ouvert. Il se met en pause après deux heures sans message et au
redémarrage de Chrome ; « Reprendre » le relance. Les messages lus sont envoyés au modèle et gardés (et synchronisés) avec la
conversation. Chaque série de réponses coûte un appel au modèle, compté à part dans « Consommation ». Cet appel se fait sans aucun
outil de Mia : un message reçu ne peut rien lui faire exécuter.

### Trouver des salles de réunion dans Outlook

Réglages → Personnalisation → **Trouver des salles de réunion dans Outlook** (*Expérimental*, décochée). Indiquez-y vos salles
habituelles par site (« Paris : PAR-Room-3. ; Lille : LIL-Room- ») : le début de leur nom suffit.

- **Chercher** : « trouve des salles pour mes daily et mes rétros jusqu'à fin janvier », ou `/salles` (toutes vos réunions
  récurrentes, six semaines). Mia ouvre une fenêtre Outlook, lit l'agenda semaine par semaine, garde les réunions sans salle, puis
  regarde pour chaque créneau les salles libres de chaque site. Elle préfère la même salle pour toute une série. Une réunion qui a
  déjà une salle sur un site n'en reçoit que sur les autres.
- **Réserver** : demandez-le ensuite. Une carte liste dates et salles ; après votre accord, Mia ouvre chaque réunion (cette date
  seulement, jamais la série), y pose la salle et s'arrête : relisez, cliquez sur « Envoyer », elle passe à la suivante. Fermer le
  formulaire sans envoyer en saute une. Seul l'organisateur peut ajouter une salle.
- **Laissez la fenêtre visible** : Chrome ralentit beaucoup une fenêtre cachée. La fermer arrête la recherche.

La recherche n'enregistre ni n'envoie rien. Une salle introuvable vient souvent de son nom : Mia montre alors ce qu'Outlook propose.
Titres, horaires et lieux des réunions trouvées sont envoyés au modèle.

### Mia sur le téléphone (Mia à distance)

*Expérimental, à l'essai.* Mia ne s'installe pas sur un téléphone, mais elle peut tourner ailleurs et s'afficher dessus : un petit
serveur lance un Chromium sans écran avec Mia sur une machine Linux (un Codespace GitHub, un mini-serveur), et le navigateur du
téléphone ouvre le chat, la to-do et les réglages. Copilot CLI, les connecteurs MCP et les skills tournent sur cette machine.

**Le chat ne dépend pas du téléphone.** La page du chat tourne dans le Chromium de la machine ; le téléphone n'en montre que
l'affichage et y renvoie vos gestes. Téléphone verrouillé, navigateur en arrière-plan ou page fermée pendant une réponse : Mia
continue (outils et connecteurs compris), et vous retrouvez la conversation où elle en est en rouvrant la page, sur le téléphone ou sur
un autre appareil (tous voient le même chat). Chaque appareil retient où vous en étiez dans la conversation et vous y
ramène quand la page se recharge ; sinon elle s'ouvre sur le dernier message. Le micro de la saisie dicte par la reconnaissance vocale du téléphone ; une pièce
jointe est choisie sur le téléphone puis envoyée à la machine. Pendant la dictée, la flèche d'envoi arrête le micro et envoie
ce qui vient d'être dit, en un seul appui. Quand la saisie est trop étroite, les outils de gauche (citer un onglet, skills, joindre,
capture, traduire) se rangent dans le menu « ⋯ » ; le micro, le modèle et la flèche d'envoi restent toujours visibles.

**Notification quand Mia a répondu.** Au premier message envoyé, le navigateur demande l'autorisation d'afficher des notifications.
Ensuite, quand une réponse se termine (ou qu'une carte attend votre validation) alors que le chat n'est affiché sur aucun appareil,
le téléphone est prévenu ; un appui rouvre le chat. Le message poussé est vide : le texte de la notification est lu sur votre
serveur, derrière la clé, et rien de la conversation ne passe par le service de notifications du navigateur. Brave : activez
« Utiliser les services Google pour la messagerie push » (Paramètres → confidentialité). Pour les couper, retirez l'autorisation
du site dans le navigateur.

**Préparer ses réunions sans accès à l'agenda.** Une entreprise peut refuser la connexion à Outlook depuis la machine distante
(« You cannot access this right now », appareil non enregistré) : cela ne se contourne pas. À la place, cochez « Agenda de la
semaine et fiches de préparation » dans la synchronisation GitHub, sur l'ordinateur qui lit l'agenda et dans Mia à distance.
L'ordinateur dépose la semaine à chaque lecture du tableau de bord ; sur le téléphone, demandez « prépare ma réunion de 14 h » :
Mia lit l'agenda synchronisé (elle dit de quand il date), complète avec ses autres outils et enregistre la fiche, qui revient
sur l'ordinateur. Une réunion ajoutée depuis la dernière lecture n'y figure pas.

Limites : l'enregistrement d'une réunion (micro en haut du chat)
n'a pas de micro sur la machine ; `…/sidepanel/sidepanel.html?direct=1` rouvre l'ancien chat, qui tourne sur le téléphone.

À faire une fois sur la machine (Node 20 ou plus) :

```sh
git clone https://github.com/ghostwan/Mia && cd Mia
npx -y playwright install --with-deps chromium   # Chromium (Google Chrome ne charge plus d'extension en ligne de commande)
npm i -g @github/copilot && copilot              # puis /login, et vos connecteurs MCP
node native/remote/server.mjs                    # affiche l'adresse à ouvrir et son QR code, clé comprise
```

- **Redémarrage automatique** (Codespace) : une fois Mia à distance lancée une première fois à la main, elle repart seule à
  chaque réveil du Codespace (`.devcontainer/devcontainer.json` appelle `native/remote/autostart.sh`). Depuis le téléphone :
  ouvrez le Codespace sur `github.com/codespaces` pour le réveiller, attendez une minute, puis ouvrez Mia. Même adresse, même clé.
  Journal : `~/.mia-remote/serveur.log` ; arrêt : `kill $(cat ~/.mia-remote/serveur.pid)`. Sur un Codespace créé avant ce
  fichier, ajoutez plutôt `sh /workspaces/Mia/native/remote/autostart.sh` à la fin de `~/.bashrc` (un « Rebuild » appliquerait
  le fichier mais efface l'installation et les connexions).
- **Mettre à jour depuis le téléphone** : quand une nouvelle version de Mia est disponible sur la branche suivie par la machine,
  le chat l'annonce en bas de l'écran avec un bouton « Mettre à jour ». Un appui récupère la version et relance le serveur (une
  vingtaine de secondes, la page revient seule ; une réponse en cours est interrompue). Rien n'est fait si des fichiers ont été
  modifiés sur la machine ou si sa branche a divergé : le message le dit, et la mise à jour se fait alors dans le terminal.
- **Ouvrir** : dans un Codespace, scannez le QR code affiché au démarrage, ou ouvrez l'adresse « Depuis le téléphone » (port 8377,
  à laisser en visibilité « Private » : GitHub demande alors votre compte). Ailleurs, exposez le port par un réseau privé
  (Tailscale…) et donnez son adresse avec `--url https://…` pour avoir le QR code. L'adresse se termine par `?k=…` : cette clé passe
  dans un cookie à la première visite, puis l'adresse `/` suffit. Sans la clé, la page propose de la coller
  (`cat ~/.mia-remote/cle`).
- **Installer comme une application** : dans le menu du navigateur du téléphone, « Installer l'application » (ou « Ajouter à
  l'écran d'accueil ») : Mia s'ouvre alors en plein écran, sans barre d'adresse, avec son icône.
- **Dicter une question** : le micro de la saisie utilise la reconnaissance vocale du navigateur du téléphone (Chrome) : le
  texte s'écrit au fil de la parole, sans moteur de transcription ni reconnaissance des voix. Le son passe alors par le service
  vocal du navigateur. Brave coupe ce service : utilisez la touche micro du clavier, qui fait la même chose.
- **Taille du texte** : Réglages → Personnalisation → « Texte de cet appareil » (A− / A+, de 100 à 150 %). Le choix reste sur
  l'appareil : il ne change ni les autres téléphones ni Mia sur l'ordinateur. Sur un ordinateur, utilisez le zoom du navigateur.
- **Repère** : une pastille verte au coin du logo de Mia, et de l'icône de l'onglet, rappelle que la session est à distance.
- **Vos données** : ce Chromium est un nouvel ordinateur pour Mia. Réglages → Synchronisation, avec votre dépôt GitHub privé, y
  ramène réglages, skills, to-do et comptes rendus.
- **Ce qui se passe où** : les liens que vous touchez et les pages de Mia s'ouvrent sur le téléphone ; les pages que Mia ouvre
  pour les lire s'ouvrent dans le Chromium distant, avec ses connexions à lui.
- **Onglets distants** (icône des deux carrés, en haut du chat) : affiche sur le téléphone un onglet du navigateur distant, pour
  s'y connecter à Outlook ou à Teams (raccourcis Outlook, Agenda, Teams). Touchez la page comme sur un écran tactile ; pour écrire, touchez d'abord le champ dans la
  page, puis le champ du bas (l'œil masque un mot de passe). La flèche en haut à gauche revient à la page précédente de l'onglet ; les deux carrés ramènent à la liste des onglets, d'où la flèche ramène à Mia. Une fenêtre ouverte par la page (connexion, choix d'un compte) s'affiche d'elle-même, et l'écran revient à la page quand elle se referme. Une connexion par clé d'accès (« Face, fingerprint, PIN or security key ») n'aboutit pas ici, ce navigateur n'en ayant aucune : la demande échoue aussitôt, pour que le site propose une autre méthode (mot de passe et application d'authentification). Une fois connecté, laissez l'onglet ouvert : Mia y relit votre session
  ([Microsoft 365 sans configuration](#microsoft-365-outlook-teams-sans-configuration)). « Vue ordinateur » montre la page entière. Pour le tableau de bord : ouvrez « Agenda », connectez-vous, laissez l'onglet
  sur le calendrier, puis « Actualiser » dans le tableau de bord.
- **Écran verrouillé** : ce qui arrive pendant une coupure est rattrapé au retour. Si le téléphone a fermé la page entre-temps, la
  réponse en cours est perdue, la conversation enregistrée reste.
- **Sécurité** : qui a l'adresse et la clé pilote Mia, ses connecteurs et ses jetons. Ne rendez jamais le port public. Le terminal du
  serveur dit qui se connecte : « Session … ouverte : téléphone, Chrome 142 sur Android (Pixel 8), 203.0.113.7 », « Clé acceptée »,
  « Accès refusé ». Un appareil inconnu ? Supprimez `~/.mia-remote/cle` et relancez le serveur : une nouvelle clé est créée. Les
  réglages, jetons compris, transitent jusqu'au navigateur du téléphone ; les empreintes vocales, jamais.
- **Usage professionnel** : la machine reçoit vos accès d'entreprise. Utilisez une machine de l'entreprise (un Codespace de son
  organisation) et faites valider l'usage par votre sécurité.

Pas à distance pour l'instant : « Cette page » (le chat s'ouvre en mode Global), l'enregistrement des réunions. Dictée non essayée.

### Connecteur MCP du site visité

Activez **Proposer le connecteur MCP du site visité** (mode Copilot CLI) : sur Notion, Jira/Confluence, Outlook
ou Teams, Google Agenda/Docs, Figma, GitLab, Linear, Sentry ou Supabase, une puce discrète au-dessus de la
saisie propose le connecteur MCP du service s'il n'est pas déjà installé dans la CLI (liste lue par Mia une
fois par jour). Elle mène à sa page du registre MCP de GitHub ; « Ne plus proposer » l'écarte pour de bon
(« Proposer à nouveau les connecteurs écartés » dans les réglages).

### Graphiques, dessins, extraits et captures

Mia illustre ses réponses quand c'est plus parlant qu'un texte, ou à votre demande (réglage **Afficher des graphiques,
dessins, extraits et captures dans les réponses**, Personnalisation, coché par défaut) :

- **Graphique** (« fais un graphique de… ») : barres, barres couchées pour un classement, courbe, aire ou secteurs. Le
  survol donne les valeurs ; **Voir les données** le remplace par son tableau.
- **Dessin** (« dessine le flux de connexion ») : schéma, plan ou illustration simple, tracé par le modèle de la
  conversation. Un clic l'agrandit ; **Voir le code SVG** montre sa source.
- **Extrait** (« montre-moi le passage exact ») : le texte d'une page web ou d'un document joint, tel qu'il y est écrit. Mia
  le recherche dans la source avant de l'afficher ; introuvable, il n'est pas montré. Le titre ouvre la page à cet endroit.
- **Capture** (« montre le tableau des tarifs ») : l'image d'une zone d'un onglet ouvert, avec sa mise en forme. Un onglet
  en arrière-plan passe un instant au premier plan. Une zone plus haute que l'écran est coupée. L'image n'est pas envoyée au modèle.

Chaque visuel se copie ou se télécharge en image. Copiée, la réponse donne un tableau à la place d'un graphique et une citation
à la place d'un extrait. Les visuels sont gardés avec la conversation et la suivent dans le dépôt de synchronisation.

### Répondre d'un clic, corriger sur place : les blocs interactifs

Certaines réponses contiennent un bloc sur lequel vous agissez, sans retaper votre demande. Ce que vous y changez reste dans
la conversation (et la suit sur vos autres ordinateurs) ; Mia en tient compte à votre message suivant. Copiée, la réponse
donne du texte simple.

- **Choix** (coché par défaut, *Proposer des réponses à cliquer*, Personnalisation) : quand il manque une précision à Mia,
  elle propose deux à cinq réponses. Un clic envoie la vôtre ; s'il y en a plusieurs à cocher, « Valider » les envoie. Pour
  répondre autre chose, écrivez dans « Autre réponse… », sous les propositions, puis Entrée (Maj+Entrée : à la ligne) ; s'il
  y en a plusieurs à cocher, votre réponse s'ajoute à celles cochées. Une fois répondu, le bloc garde la trace de votre choix.
- **Brouillon** (coché par défaut, *Présenter les mails et messages à envoyer comme des brouillons*) : destinataire, objet
  et texte se corrigent dans la réponse. **Copier** prend le texte ; pour un mail, la flèche l'ouvre dans la messagerie de
  l'ordinateur. **Envoyer** (ou **Publier**) n'apparaît que si Mia a un outil pour le faire : elle reçoit alors le texte tel
  que vous l'avez corrigé. Rien ne part avant ce clic ; un outil de Mia montre encore sa carte de validation.
- **Carte de lieux** (cochée par défaut, *Montrer les lieux sur une carte*) : pour une adresse, des commerces, les étapes
  d'un trajet ou une question de géographie, Mia place les lieux sur une carte, numérotés comme la liste en dessous. La
  carte se déplace à la souris et se zoome (boutons, double-clic) ; un clic sur un lieu y centre la carte, la double flèche
  remontre tous les lieux. Chaque ligne ouvre le lieu dans Google Maps, et sa page s'il y en a une. Un lieu donné par son
  adresse est situé par Mia ; s'il reste introuvable, il garde sa ligne, numéro en pointillé. Sans clé, le fond vient
  d'**OpenStreetMap** : la zone affichée part à ses serveurs, les adresses à situer à son service de recherche. Avec une
  **clé Google Maps** (Google Cloud, API « Maps Embed », gratuite ; saisie sous la case, jamais synchronisée), la carte est
  celle de Google, avec la fiche du lieu : elle montre un lieu à la fois, celui choisi dans la liste.
- **Liste d'actions** (*Expérimental*, décochée) : les actions d'une réunion ou d'un compte rendu en lignes à cocher. Cliquez
  sur le porteur ou l'échéance pour les corriger. L'icône de to-do ajoute l'action à votre to-do (module To-do), le « + » de
  l'en-tête les ajoute toutes ; le drapeau prépare dans la saisie la demande de ticket (service Jira), que vous complétez.
- **Créneaux** (*Expérimental*, décochée) : « trouve-moi 30 minutes avec… » affiche les créneaux que Mia a pu vérifier avec
  vos services ou connecteurs. Un clic en choisit un : **Créer la réunion** le demande à Mia (qui vous fait valider), le
  lien **Outlook** ou **Google Agenda** ouvre l'événement déjà rempli, que vous enregistrez vous-même. Le lien proposé suit
  l'agenda du tableau de bord ; sans réglage, les deux.
- **Ticket ou merge request** (*Expérimental*, décochée) : « où en est PROJ-12 ? » affiche statut, porteur, échéance et dernier
  commentaire. Avec le service **Jira**, la carte est lue en direct (la flèche ronde relit) et propose les changements de statut
  possibles pour vous et **Me l'assigner** ; un second clic confirme avant toute écriture. Un changement qui demande de remplir un
  champ s'ouvre dans Jira. Les merge requests **GitLab** montrent relecteurs, pipeline et conflits, en lecture seule. Sans ces
  services, avec un connecteur, la carte montre ce que Mia a lu ; ses boutons lui envoient la demande.
- **Tri** (*Expérimental*, décochée) : « qu'est-ce qui m'attend ? », « trie mes mails ». Mia liste jusqu'à quinze demandes reçues,
  lues dans vos services et connecteurs, avec une décision proposée pour chacune : **Répondre**, **Déléguer**, **Ignorer**, et
  avec le module To-do, **To-do** ou **Rappel**. Un clic sur une autre icône change la décision, un second l'enlève ; la flèche
  ouvre le message. **Valider** traite toutes les lignes décidées : les tâches s'ajoutent à la to-do aussitôt, sans passer par
  le modèle ; Mia reçoit le reste et prépare brouillons et rappels, sans rien envoyer avant votre accord. Les lignes
  sans décision restent à trier. « Ignorer » ne fait que clore la ligne : le message n'est ni archivé ni marqué comme lu.

### Écrire un document avec Mia

*Expérimental*, décoché : Réglages → Personnalisation, *Transformer une réponse en document à écrire avec Mia*.

Sous une réponse, l'icône de page (**En faire un document**) la transforme en document. Il prend la place du fil et garde tout ce
qu'une réponse permet : cases, tableaux, blocs interactifs, corrections sur place, copie, lecture à voix haute.

- **Demander un changement** : écrivez-le dans la saisie. Mia modifie le document au lieu d'ajouter une réponse, surligne les
  passages changés et dit en une ligne ce qu'elle a fait ; **Annuler** remet le document comme avant. Une simple question reçoit
  sa réponse en bas, sans toucher au document.
- **Écrire vous-même** : cliquez dans une phrase pour la corriger ; survolez l'espace entre deux blocs et cliquez sur « + », ou
  **Ajouter du texte** à la fin (⌘/Ctrl + Entrée pour valider). Le crayon ouvre tout le document en Markdown, enregistré au fil
  de la frappe. Pas d'écriture libre pendant que Mia travaille.
- **Versions** : l'horloge liste les changements ; un clic reprend le document tel qu'il était avant l'un d'eux, sans perdre la
  version actuelle. Les 20 dernières sont gardées. Une case cochée ou un mot corrigé ne crée pas de version (⌘Z / Ctrl+Z l'annule).
- **Conversation** montre vos questions et les réponses de Mia, **Document** y revient. Sous une autre réponse, **Ajouter au document** la met à la suite.
- **Redevenir une simple réponse**, sous les versions, rend le texte à la conversation et oublie ses versions.

Il y a un document par conversation. On le retrouve dans l'historique (« Document · titre ») ; il se synchronise avec sa
conversation, qui est gardée au-delà des 300. Modifié sur deux ordinateurs entre deux synchronisations, c'est le changement le
plus récent qui reste. `/clear` et la suppression de son échange l'emportent aussi (« Annuler » le remet).

### Trier, filtrer et exporter un tableau

Dans une réponse terminée, un tableau d'au moins quatre lignes s'explore sans rien redemander à Mia :

- **Trier** : un clic sur un en-tête, un deuxième dans l'autre sens, un troisième revient à l'ordre de la réponse. Une colonne de
  nombres, de montants (« 3,5 k€ ») ou de dates est triée comme telle ; les cases vides restent à la fin.
- **Filtrer** : la loupe sous le tableau ouvre un champ ; seules les lignes qui contiennent tous les mots restent. <kbd>Échap</kbd> le ferme.
- **Exporter** : la flèche enregistre un fichier CSV des lignes affichées, dans leur ordre, lisible par Excel en français.

Ce n'est qu'un affichage : la réponse ne change pas, et vous pouvez toujours remplir une cellule ou supprimer une ligne. Pour s'en
passer : Réglages → Personnalisation, *Trier, filtrer et exporter les tableaux des réponses*.

### Générer des images

Copilot, Claude et la plupart des modèles de discussion ne créent ni photo ni illustration. Dans **Réglages → Modèle →
Images**, cochez **Générer des images à la demande**, choisissez **Google Gemini** ou **OpenAI** et saisissez une clé
d'API de ce service, qui facture chaque image. Demandez ensuite « fais-moi une image de… » : une carte montre la description, à
valider ou à corriger, puis elle seule est envoyée. Le modèle est choisi automatiquement (le plus récent), ou fixé dans les réglages.

### Images dans les réponses

Une image citée par le modèle (photo, schéma) n'est **jamais chargée d'office** : un bouton **Afficher
l'image** la charge au clic, avec son lien en légende. Une adresse d'image pourrait sinon emporter des
données de la conversation vers le site qui l'héberge, sans aucun clic. Une image affichée le reste pour la
session ; à la copie ou à la publication (Confluence), elle devient un simple lien.

### Conversation d'un onglet et historique

La conversation « Cette page » est liée à l'**onglet** : elle le suit quand il change de page (lien, navigation
demandée à Mia). Une fois l'onglet fermé, revenir sur une page où vous avez écrit à Mia (historique, favori,
lien) dans un nouvel onglet reprend cette conversation. Le bouton **Nouvelle conversation** démarre un fil
vierge ; le bouton **Historique** liste toutes les conversations.
Le champ en haut de l'historique filtre les conversations en tapant des mots (titre ou contenu des
messages, sans tenir compte des accents). Au survol d'une conversation de l'historique, le crayon la
**renomme** (Entrée enregistre, Échap annule ; aussi « Renommer… » dans le menu ⋯ de l'en-tête), **Archiver** la retire de la liste (elle reste dans
« Archivées » et dans la recherche de la barre de saisie) et **Supprimer** l'efface après confirmation. Le
menu **⋯** de l'en-tête fait de même pour la conversation ouverte.
Les conversations existantes restent disponibles ; les pages non accessibles en HTTP, HTTPS ou fichier
conservent le fonctionnement habituel. La limite habituelle de 300 conversations enregistrées s'applique ; celles qui ont une réponse épinglée sont gardées au-delà.

### Tableau de bord des réunions

Mia lit votre agenda du jour et, quelques minutes avant chaque réunion importante (15 par défaut), rédige
sa fiche de préparation puis ouvre en arrière-plan un **onglet sur mesure** (avec une notification ; l'un et
l'autre se décochent : la fiche reste alors prête, à ouvrir depuis le tableau de bord ou la notification). Une
fiche que vous avez déjà consultée vous-même ne s'ouvre plus d'elle-même (la notification reste) :
- l'objet, l'heure, un compte à rebours, l'organisateur, la **salle**, les **participants**, vous en tête (« Nom, Prénom »
  de l'annuaire remis en « Prénom Nom » ; votre nom vient de Microsoft 365, sinon du réglage « nom dans les
  transcriptions »), la description et le bouton **Rejoindre** ;
- une **fiche de préparation** courte (objectif, ce qu'on sait déjà avec sources, à aborder, questions à
  poser), à partir des comptes rendus Confluence liés au sujet ; en mode Copilot
  CLI, le modèle peut aussi consulter ses connecteurs (Work IQ, Atlassian…) en lecture ;
- le **module de transcription intégré**, avec le titre et les participants, vous compris, **pré-remplis** (boutons
  « qui parle » et reconnaissance des voix prêts) ; « Ouvrir à part » l'ouvre dans son propre onglet ;
- « Discuter avec Mia » ouvre une conversation avec la réunion et la fiche en pièce jointe.

Dans la conversation d'une réunion, un clic sur son nom, en haut, ouvre l'événement dans votre agenda : sa page si l'agenda en a donné
l'adresse (Microsoft 365, Work IQ, Google) ; sinon Mia ouvre le calendrier d'Outlook et y clique la réunion, ou la journée dans Google Agenda.

**Animer une réunion** (*Expérimental*, décochée : Réglages → Fonctions & services → Tableau de bord des réunions → **Animer mes
réunions**). Dans la fiche de la réunion, et en haut de sa conversation dans « Tout en conversation », **Animer** ouvre la page qui
vous sert à la mener dans un nouvel onglet, puis l'appel, au premier plan. Collez le lien de cette page une fois (board Jira, Miro,
Klaxoon, document…) : elle revient à chaque séance de la même réunion, reconnue à son titre sans la date ni le numéro de sprint. Le
crayon la change ou la retire. Sans page gardée, un board écrit dans l'invitation est repris ; sans rien, le bouton ouvre l'appel seul
(dans la conversation, il s'appelle alors « Rejoindre » et remplace celui du même nom).
Il est là pour toute réunion en cours ou à venir, que vous l'organisiez ou non. Les liens suivent la synchronisation
(`kits.json`).

Sources de l'agenda (réglage *Agenda* ; en automatique, dans cet ordre) : Microsoft 365 connecté (Graph) ;
**Copilot CLI avec le connecteur Work IQ** (le modèle interroge Outlook) ;
**Copilot CLI avec le connecteur Google** (Google Agenda, en lecture seule — pratique pour une session perso) ;
un onglet Outlook ouvert sur le calendrier. Un connecteur en échec (erreur, ou réponse sans liste de réunions,
comme « no billing policy configured for WorkIQ ») passe la main à la source suivante ; en automatique, une semaine
vide venue d'un connecteur fait aussi essayer la source suivante ; Work IQ choisi
explicitement se replie aussi sur l'onglet Outlook. Hors Microsoft 365, Mia lit **toute la semaine** (lundi →
dimanche, ou lundi → vendredi avec le réglage *Semaine affichée et lue* sur « Semaine de travail ») en une fois : changer de jour dans la barre de la semaine ne relance pas de lecture. Tableau de bord
activé, cette lecture se fait en tâche de fond au chargement de Mia, puis toutes les 30 minutes. L'agenda lu reste
affiché jusqu'à la lecture suivante réussie : actualisation automatique toutes les 30 minutes, ou bouton
« Actualiser » (qui relit la semaine et trouve les nouvelles réunions) ; si elle échoue, l'agenda déjà lu reste
affiché. Un onglet Outlook que vous avez déjà en vue Semaine est lu tel quel, sans y toucher. Sinon, Mia ouvre le calendrier dans un onglet en arrière-plan, et le referme aussitôt lu : si vous avez un onglet sur le calendrier dans une autre vue, ou si la case « Ouvrir Outlook en arrière-plan si besoin » est cochée (décochée par défaut). « Semaine suivante » de Mes réunions l'ouvre aussi, même case décochée, quand votre agenda vient d'Outlook. Le modèle extrait les réunions à partir du texte et des libellés des événements : heures, jour, lieu, organisateur ; la grille ne donne pas les participants, l'organisateur compte comme autre participant. Si Outlook demande une connexion, une notification et un bandeau en haut du chat vous y invitent ; une fois connecté, l'agenda est relu tout seul. Sur la fiche d'une réunion lue ainsi, si la liste des participants est vide ou réduite à l'organisateur, Mia les lit d'elle-même à l'ouverture de la fiche (le bouton « Lire dans Outlook » sert à réessayer ; dans un onglet de Mia, même case décochée ; une réunion à la fois), et la fiche de préparation attend cette lecture. Mia y ouvre l'événement en grand, en lit les participants et les reporte dans la fiche et le module de transcription. Pendant la préparation, la fiche montre en direct ce que fait Mia (recherches Confluence et dépôts, outils, connecteurs de la CLI), avec une roue et la durée jusqu'à la fiche terminée, rédigée au fil de l'eau. Une réunion est « importante »
si elle a au moins un autre participant (réglable) et que son objet ne contient aucun des mots ignorés
(déjeuner, focus, perso…). Lue dans l'onglet Outlook, dont la grille ne donne pas les participants, elle n'est
pas écartée faute de participants tant que « Lire dans Outlook » ne les a pas lus.

Il suffit que Work IQ ou Google soit connecté dans la CLI de cet ordinateur. Pour l'agenda, les fiches et les
routines, Mia accepte ses lectures et refuse toute écriture (personne n'est là pour la valider). Pendant la lecture, une animation indique les secondes écoulées.

**Mes réunions** s'ouvre par son icône dans l'en-tête du chat (ou *Réglages → Fonctions & services → Ouvrir Mes réunions*).
C'est une seule page, dans Mia normale comme dans « Tout en conversation », avec deux vues à choisir en haut ; la dernière
choisie est retenue. Seul le clic sur une réunion change avec le mode : dans Mia normale, il ouvre l'onglet de la réunion (sa
fiche, rédigée à l'avance si elle ne l'est pas encore) ; en mode Conversation, sa conversation. Les anciennes adresses du
tableau de bord y mènent toujours. En haut, **Enregistrer une réunion** sert aux réunions hors agenda : il ouvre
l'enregistreur (Mia normale) ou une conversation prête à enregistrer (mode Conversation) ; une réunion de l'agenda
s'enregistre depuis sa fiche ou sa conversation.

- **Jour par jour** (vue par défaut dans Mia normale) : pour chaque réunion du jour, sa salle, ses participants et « fiche
  prête », « fiche à HH:MM » ou « ignorée ». Les réunions déjà connues s'affichent tout de suite ; « Actualiser » les garde à
  l'écran et ne les remplace qu'à l'arrivée de l'agenda à jour. La **barre de la semaine** (lundi → dimanche, aujourd'hui
  marqué d'un point) affiche un autre jour, lu à la même source ; les **flèches** de part et d'autre passent à la semaine
  précédente ou suivante, dont le numéro s'affiche à droite (S52). L'adresse retient le jour (`?view=day&day=AAAA-MM-JJ`). Une
  semaine passée ne se lit pas dans l'onglet Outlook (seules la semaine en cours et les suivantes s'y atteignent) : Mia le dit.
  La barre se masque en décochant « Afficher les autres jours de la semaine » : seule la journée en cours s'affiche alors.
- **Fil** (vue par défaut en mode Conversation) : toutes vos réunions à la suite, passées en haut, « Maintenant », puis à venir,
  avec les réunions enregistrées et celles qui ont une conversation. Chaque carte donne l'heure, le titre, la salle et les
  personnes ; les réunions passées sont en retrait (carte sans fond, titre grisé), celles à venir en carte pleine avec l'heure
  en violet, celle en cours est teintée. La page s'ouvre sur la réunion en cours, sinon sur la prochaine, au milieu de la
  fenêtre ; le défilement reste libre, et « Maintenant » y ramène. Chaque semaine commence par un intertitre (« Semaine
  dernière », « Cette semaine », « Semaine prochaine », sinon « Semaine du 7 décembre ») avec son numéro à droite. Côté passé, le
  fil montre la semaine en cours ; « Semaine précédente », en haut, en ajoute une à chaque clic (agenda gardé deux semaines,
  ou relu sans limite avec Microsoft 365 ; au-delà, seulement ce qui a été enregistré ou discuté). « Semaine suivante », en
  bas, ajoute jusqu'à deux semaines à venir ; une fois lues, elles se réaffichent d'emblée et « Actualiser » les relit, sauf
  avec Microsoft 365, où il faut recliquer ; si une semaine ne peut pas être lue, Mia dit pourquoi. La recherche porte sur les
  titres et les personnes, dans tout l'historique. Dans Mia normale, une réunion enregistrée ouvre sa transcription.

### Favoris rapides

Comme dans Dia : tapez quelques lettres du titre ou de l'adresse d'un favori dans le champ de Mia (panneau,
pleine page ou nouvel onglet ⌘T) — tant que la conversation est vide, les favoris correspondants s'affichent
aussitôt, suivis d'une ligne « Rechercher « … » » dans votre moteur de recherche, **sans appel au modèle**. Une fois la
conversation lancée (première réponse de Mia), la saisie sert uniquement au chat. <kbd>Échap</kbd> écarte les suggestions pour ce chat ;
<kbd>Tab</kbd> les fait revenir.
<kbd>↓</kbd>/<kbd>↑</kbd> pour choisir, <kbd>Entrée</kbd> ou <kbd>Tab</kbd> pour ouvrir (dans l'onglet lui-même en pleine
page, dans un nouvel onglet depuis le panneau). <kbd>Entrée</kbd> sans avoir choisi envoie la saisie au chat
comme d'habitude. Correspondance tolérante : début du titre ou d'un mot, adresse, ou lettres dans l'ordre
(« gml » trouve Gmail) ; les favoris les plus ouverts remontent. À droite, l'adresse courte (site et chemin,
identifiants remplacés par « … ») et, pour l'historique, la date de dernière visite ; l'adresse complète au survol. ☆ dans l'en-tête du panneau ajoute ou retire
la page affichée ; la liste se gère dans les réglages (renommer, supprimer) et suit la synchronisation (dépôt GitHub). Chaque source se coche à part :
favoris de Mia (cochés), favoris de Chrome (autorisation demandée à l'activation, et sur chaque ordinateur : si l'option
arrive par la synchronisation, une ligne « Autoriser les favoris de Chrome » des suggestions la demande ; on peut ne garder que
certains dossiers, sous-dossiers compris), historique de navigation
(toujours après les favoris ; une seule page par titre et par site, la plus récente ; taper le nom d'un site propose
d'abord sa page d'accueil, reconnue aussi à un segment de l'adresse (« mia-data » → github.com/moi/mia-data) ou au nom en fin de titre de ses pages
(« confl » → l'accueil de Confluence sur un domaine atlassian.net) ; les pages souvent visitées remontent ;
supprimé, cet accueil deviné n'est plus proposé), option « Pouvoir supprimer une
suggestion » (décochée : croix au survol ou Maj+Suppr, puis confirmation, sauf si « Demander confirmation » est décochée ; retire le favori de Mia ou de Chrome,
ou la page de l'historique de Chrome), anciennes conversations de Mia (décochée : cherche dans leur titre et le contenu des
messages, avec un extrait ; <kbd>Entrée</kbd> rouvre la conversation) et recherche web (cochée : avec, pour un mot seul d'un site jamais visité, une ligne « Aller sur le site « … » » qui ouvre
le premier résultat de DuckDuckGo, sa commande !ducky, ou l'adresse tapée telle quelle), avec le moteur au choix : celui de Chrome par défaut, ou Google, Bing, DuckDuckGo, Qwant, Ecosia, Brave Search.

**Entrée devine l'intention** (case à part, *Expérimental*, décochée) : quand la saisie ressemble à un site ou à un favori
(un ou deux mots sans point d'interrogation : « qonto », « daily »), la suggestion probable est déjà choisie dans la
liste et <kbd>Entrée</kbd> l'ouvre ; un mot inconnu ouvre « Aller sur le site » (avec la recherche web). Une question, une
phrase ou un mot de conversation (« bonjour », « résume ») part au chat ; <kbd>↑</kbd> sur la première ligne rend Entrée au chat.

**Favoris automatiques** (case à part, *Expérimental*, décochée) : en tête des suggestions (icône éclair), au plus deux
sites où vous voulez sans doute aller, sans les avoir mis en favori. Mia les reconnaît de deux façons : la suggestion
que vous avez ouverte après avoir tapé les mêmes lettres (« ama » → la page choisie la dernière fois, retenue aussi
pour « am » ou « amazon »), et les sites que vous tapez souvent à la main dans la barre d'adresse de Chrome (la page
la plus tapée du site : le tableau Jira plutôt que la racine). Les lettres apprises sont synchronisées avec le dépôt ;
supprimer une suggestion automatique l'oublie et ne la propose plus. Rien n'est envoyé au modèle.

## Barre d'onglets rétractable

À activer dans les réglages (Personnalisation). La barre reste cachée ; elle glisse par-dessus la page
quand la souris touche le bord gauche (ou droit) de la fenêtre, et se referme quand elle s'en éloigne.

- Recherche dans les onglets de la fenêtre (↑ ↓ puis Entrée ; sans résultat, Entrée lance une recherche web).
- Les onglets épinglés s'affichent en grille d'icônes, comme des favoris ; 📌 épingle, clic droit désépingle.
- ✕ ou clic du milieu ferme un onglet, ＋ en ouvre un, « ✦ Mia » ouvre le chat.
- Au clavier : donnez un raccourci à « Afficher / masquer la barre d'onglets de Mia » dans
  `chrome://extensions/shortcuts` (`⌘T` est réservé par Chrome).

Limites : une extension ne peut pas masquer la barre d'onglets de Chrome (sur macOS, le plein écran sans
« Toujours afficher la barre d'outils en plein écran » la cache), et la barre de Mia ne s'affiche pas sur
les pages internes du navigateur (nouvel onglet, réglages, Chrome Web Store) ni sur les fichiers PDF.

## Synchronisation entre ordinateurs (dépôt GitHub privé)

Désactivée par défaut. Réglages › Synchronisation › **Dépôt GitHub privé**. Mia synchronise conversations,
pages générées, skills, mémoire et réglages dans un dépôt que vous possédez : des fichiers lisibles, un
historique git, utilisables depuis un mobile. Google Drive et Dropbox ne sont plus proposés (retirés en 1.147) :
si l'un d'eux était actif, Mia l'arrête sans rien effacer — ce qui y a déjà été envoyé y reste — et passe sur le
dépôt GitHub s'il est configuré. Le bouton œil du champ **Jeton GitHub** (comme de tout champ de jeton ou de clé)
affiche la valeur saisie, pour la vérifier.

À savoir :

- **Jamais synchronisés** : jetons et clés (Copilot, Claude, GitHub, Microsoft 365, clé d'API). Chaque
  ordinateur se connecte lui-même à ces services. Si l'adresse d'un service change sur un ordinateur, la clé des autres ne
  la suit pas : Mia vous demande de la ressaisir (notification, et réglages de synchronisation).
- Les conversations voyagent **sans le contenu brut des pages ni les images** : sur un autre
  ordinateur vous retrouvez les échanges, et la page est relue au message suivant.
- **Propres à chaque ordinateur**, jamais synchronisés : le dossier de travail de l'agent, le dossier des applications
  locales (leur contenu, lui, est synchronisé) et l'emplacement du dépôt de Mia (signalés par « Local, non synchronisé »
  dans les réglages) ; et vos autorisations : « Tout autoriser », le terminal et l'écriture de fichiers de l'agent, les
  applications approuvées. Elles se donnent sur chaque ordinateur.
- Synchronisation toutes les 15 minutes, 30 secondes après un changement, ou à la demande.
- En cas de modification sur deux ordinateurs, la version la plus récente gagne, élément par élément (conversation,
  tâche, skill, souvenir…) et réglage par réglage : deux réglages différents changés sur deux ordinateurs sont gardés tous
  les deux. Si un fichier du dépôt est illisible, la synchronisation s'arrête sans rien modifier et nomme le fichier à
  corriger ou à restaurer depuis l'historique du dépôt. Les suppressions sont propagées. Ce que vous faites pendant
  une synchronisation est gardé. Une conversation continuée dans deux panneaux, ou sur deux ordinateurs, garde les deux
  suites, l'une après l'autre ; si une question a été modifiée plus haut, la version la plus récente l'emporte.
  Dans une même conversation, les cases cochées, tableaux remplis et corrections faits sur deux ordinateurs se réunissent,
  réponse par réponse ; si la même réponse a été retouchée des deux côtés, la retouche la plus récente est gardée.
- **Première synchronisation** d'un ordinateur avec un service (ou, pour GitHub, avec un nouveau dépôt) :
  les réglages déjà présents sur le service l'emportent sur ceux de l'ordinateur, même modifiés à l'instant ;
  skills et mémoire des deux côtés sont réunis. Les réglages remplacés restent récupérables
  (« Reprendre mes réglages d'avant »).
- ⚠️ Vos conversations contiennent des extraits de tickets, pages, mails et transcriptions : ne
  utilisez qu'un dépôt GitHub sur lequel votre entreprise autorise ces données.

### Dépôt GitHub privé

« Aucune » ou « Dépôt GitHub privé » en haut de Réglages › Synchronisation (choix propre à chaque ordinateur).

Réglages › Synchronisation › « Dépôt GitHub privé ». Créez un dépôt **privé et vide** (Mia refuse un
dépôt public), puis un [jeton à grain fin](https://github.com/settings/personal-access-tokens/new)
limité à ce seul dépôt, avec la permission « Contents : Read and write ». Saisissez dépôt et jeton sur
chaque ordinateur : ensuite tout est automatique (pull, fusion, commit et push toutes les 15 minutes et
peu après chaque changement), sans git ni hôte natif — Mia passe par l'API GitHub.

- Un commit par synchronisation, avec les seuls fichiers modifiés : l'historique du dépôt est une
  sauvegarde versionnée. Un fichier par conversation, page, sprint et réunion (`conversations/<id>.json`…),
  plus `state.json` (réglages), `memories.json` (mémoire), `todos.json` (et `todo.md`, la to-do lisible depuis GitHub Mobile ou un client Copilot,
  réécrite à chaque synchronisation), un `skills/<id>/SKILL.md` par skill
  perso (format des clients Copilot, modifiable sur GitHub : la modification est reprise), et selon les
  options `voices.json` et `secrets.json`. Seuls les fichiers modifiés ailleurs sont téléchargés.
  Vos pages générées (« Mes pages ») sont dans `pages/<id>.json`, images comprises.
- **Applications locales** (si activées) : le dossier `apps/` du dépôt est la copie du dossier des apps de
  chaque ordinateur, fichier par fichier, par l'hôte natif (l'autorisation de lancer une app, elle, se donne sur chaque ordinateur). Une app
  créée ou retouchée sur un ordinateur l'est sur les autres. Une app qui disparaît d'un ordinateur (dossier supprimé ou vidé)
  n'est pas supprimée ailleurs d'office : Mia vous demande, par une notification et dans les réglages de synchronisation,
  de la **remettre ici** ou de la **supprimer partout**. Modifiée des deux côtés, la version de
  l'ordinateur qui synchronise l'emporte (l'autre reste dans l'historique du dépôt). Fichiers cachés,
  `node_modules` et fichiers de plus de 700 Ko ne sont pas synchronisés. Sans hôte natif, le reste se synchronise
  quand même.
- **Chats anciens** : un chat inactif depuis plus de 60 jours (réglable, 0 = jamais) n'est plus envoyé au dépôt ; il reste
  sur l'ordinateur, redevient synchronisé quand vous le reprenez, et la copie déjà déposée y reste. Les transcriptions,
  comptes rendus et sujets ne sont jamais concernés.
- **Taille dans le dépôt** : après chaque synchronisation, les réglages affichent la taille des données de Mia par type
  (chats, transcriptions, pages…) et celle du dépôt chez GitHub, historique compris (en rouge au-delà de 500 Mo).
- **Agenda de la semaine et fiches de préparation**, décochée par défaut : l'agenda lu par le tableau de bord (titres, horaires,
  participants, descriptions) et les fiches de préparation sont déposés dans `agenda.json`. Sert à préparer ses réunions depuis un
  appareil qui n'a pas accès à l'agenda : cochez la case sur l'ordinateur qui lit l'agenda et sur celui qui le reçoit. Pour chaque
  jour, la lecture la plus récente l'emporte ; l'autre appareil affiche l'agenda tel qu'il était à cette lecture.
- **Transcriptions des réunions enregistrées**, cochée par défaut : le texte de chaque transcription terminée est déposé dans
  `meetings/<id>.json` (jamais le son), repris sur les autres ordinateurs ; une correction ou une suppression se propage.
  Décochée, ce qui est déjà dans le dépôt y reste.
- Options, **décochées par défaut** : conversations complètes (contenu des pages, images, textes consultés), contenu des
  1 to 1, empreintes vocales, jetons et clés d'API (Copilot, Microsoft, clés des services). Un jeton
  reçu ne remplace jamais celui d'un appareil qui en a déjà un.
- Jamais envoyés : le jeton GitHub de synchronisation lui-même, la connexion Google, les
  enregistrements audio.
- Si deux appareils poussent en même temps, le second relit le dépôt et refait la fusion.

## Les fonctionnalités de Dia, et ce que Mia en reprend

| Fonctionnalité de Dia | Dans Mia |
|---|---|
| **Chat avec l'onglet actif** — poser une question sur la page affichée | ✅ Panneau latéral ; l'onglet actif est joint automatiquement (puce cliquable pour l'exclure) |
| **Chat avec plusieurs onglets** — `@` pour citer des onglets et les comparer | ✅ `@` ouvre la liste des onglets ; `/comparer` prend tous les onglets de la fenêtre |
| **Chat avec la sélection** | ✅ Le texte sélectionné devient une puce de contexte ; clic droit → « Demander à Mia » |
| **Chat avec l'historique** | ✅ `@Historique` ou `/recap` (7 derniers jours : titres et URL, pas le contenu des pages) |
| **Résumé de vidéos** YouTube | ✅ La transcription est lue quand YouTube la fournit ; sinon repli sur le texte de la page |
| **Pièces jointes** (fichiers, images) | ✅ Trombone, coller, glisser-déposer, capture de l'onglet 📷, ou de la page entière en expérimental (images : modèles avec vision) ; texte, `.docx` et PDF (texte extrait dans Mia, page par page ; pas les PDF scannés ni chiffrés) |
| **Skills** — raccourcis `/` et skills personnalisés | ✅ 17 skills intégrés + skills personnalisés dans les réglages |
| **Mémoire** — retient vos préférences, activable et effaçable | ✅ Stockée localement ; liste, « Modifier » sur place (Entrée garde, Échap renonce, texte vidé = oublié), « Oublier », « Tout oublier », désactivable |
| **Personnalisation** des réponses | ✅ Instructions personnalisées et langue des réponses |
| **Aide à l'écriture** dans les champs de texte | ✅ Bulle ✦ sur la sélection : reformuler, corriger, raccourcir, traduire, avec **Remplacer** ; correcteur pendant la saisie (expérimental, LanguageTool) |
| **Chat depuis la barre d'adresse** | ⚠️ Via le mot-clé : taper `mia`, espace, puis la question. Une extension ne peut pas remplacer la barre d'adresse |
| **Raccourci clavier** d'ouverture du chat | ✅ `Alt+M` / `⌘E` ; pleine page `Alt+Shift+M` / `⌘⇧E` ; nouvel onglet `⌘T` ; copier l'adresse de l'onglet `⌘⇧C` / `Ctrl+Shift+C` |
| **Choix du modèle** | ✅ Liste des modèles autorisés par votre abonnement Copilot |
| **Historique des conversations** | ✅ 300 dernières conversations, en local, et consultables par le chat ; chaque fil indique son origine (« Chat global » ou « Page · site — titre ») |
| **Chat par onglet**, conservé pour chaque page | ✅ Mode « Cette page » |
| **Recherche dans les services connectés** | ✅ Jira, Confluence, Outlook, Teams (voir ci-dessus) ; les autres services sont lus quand ils sont ouverts dans un onglet |
| **Galerie de skills** partagée | ❌ Skills locaux uniquement |
| Onglets verticaux, vue scindée, profils, barre de commandes | ❌ Fonctions du navigateur lui-même, hors de portée d'une extension |
| Synchronisation entre appareils | ✅ Via un dépôt GitHub privé, sur activation (voir ci-dessus) |

## Fournisseurs de modèles

| Fournisseur | Authentification | À savoir |
|---|---|---|
| **Copilot CLI** (par défaut) | Celle de la CLI (`copilot login`) | Voie officielle : Mia pilote la CLI GitHub Copilot installée sur l'ordinateur, en mode ACP. Demande un hôte natif (voir ci-dessous) |
| **Claude** | Clé d'API de la [Console Claude](https://platform.claude.com/settings/keys) | API Claude native, facturée à l'usage sur le compte Console. Un abonnement claude.ai (Pro, Max, Team) ne donne pas accès à l'API |
| **GitHub Models** | Jeton personnel, permission `Models : lecture` | API publique et documentée (`models.github.ai`), quotas distincts de Copilot |
| **Gratuit ou compatible OpenAI** | URL + clé facultative | Liste « Service » : Gemini, OpenRouter, Groq, Mistral (offres gratuites) et Ollama (local) préréglés, avec le lien vers la clé gratuite ; « Personnalisé » pour une passerelle interne, LM Studio… |

### Copilot CLI (ACP)

Si la [CLI GitHub Copilot](https://github.com/github/copilot-cli) est installée et connectée
(`copilot login`), Mia peut s'en servir par le protocole ACP (`copilot --acp`). Mia ne manipule
alors aucun jeton, et n'emprunte l'identité d'aucun autre client.

Chrome ne pouvant pas lancer un programme local, un petit hôte natif fait le pont. Installation,
une fois, depuis le dossier de l'extension (macOS et Linux, Node 18+) :

```sh
sh native/install.sh   # identifiant de Mia par défaut ; commande exacte dans les réglages
```

(Ajouter `--transcription` pour installer aussi la transcription locale des réunions.)

Puis choisir « Copilot CLI » dans les réglages et cliquer sur « Tester la connexion ».
À relancer si l'extension change de dossier ou si la CLI est réinstallée ailleurs.

Sur macOS, l'hôte natif est lancé par `launchd` (agent `~/Library/LaunchAgents/com.mia.host.plist`, un
processus par connexion, journal dans `~/Library/Logs/mia-host.log`) ; Chrome ne lance qu'un relais
(`native/mia-relay.mjs`). Sans cela, macOS mettrait en quarantaine tout ce que la CLI Copilot télécharge
(paquets des serveurs MCP lancés par `uvx`…) et Gatekeeper bloquerait leurs modules compilés. Pour s'en
passer : `MIA_SANS_LAUNCHD=1 sh native/install.sh …`. Pour retirer l'agent :
`launchctl bootout gui/$(id -u)/com.mia.host && rm ~/Library/LaunchAgents/com.mia.host.plist`.

- C'est Copilot qui mène la boucle d'agent ; les outils de Mia (onglets, Jira, Confluence,
  Outlook, Teams, to-do, pages) lui sont fournis par un serveur MCP local à l'hôte natif.
- Les créations (ticket Jira, page Confluence) passent toujours par la carte de validation de Mia.
- Le terminal et l'écriture de fichiers de Copilot sont désactivés, il travaille dans un dossier
  temporaire vide, et toute autre action qu'il demande sur la machine vous est soumise.

#### Connecteurs MCP (comme les connecteurs de Dia)

En mode Copilot CLI, Mia peut laisser Copilot utiliser des **connecteurs MCP** — l'équivalent conforme et
modulaire des connecteurs de Dia. Chaque service est un serveur MCP officiel, installé une fois dans la CLI
Copilot et connecté en **OAuth** ; le modèle s'en sert directement et **Mia ne manipule aucun jeton** :

- **Microsoft 365** — [Work IQ](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/work-iq/mcp/overview)
  (mail, réunions, Teams ; identité Entra, licence M365 Copilot) :
  ```sh
  copilot
  /plugin marketplace add microsoft/work-iq
  /plugin install workiq@work-iq
  ```
  Si l'administrateur Microsoft refuse ce plugin, le **connecteur GitHub Copilot « Work IQ »** rattaché au
  compte GitHub fait le même travail (serveur `github-copilot-connector-…`, visible dans `/mcp`). La CLI ne le
  charge en mode ACP, donc pour Mia, qu'à partir de la **1.0.117** (version stable depuis le 27/11/2026 :
  `copilot update`).

  Un serveur qui ne doit pas servir à Mia (le plugin `workiq` refusé, dont la page de connexion revient sans
  cesse…) se coupe dans *Réglages → Copilot CLI → Serveurs MCP utilisés par Mia* : « Lister les serveurs MCP »,
  puis décocher. Il n'est coupé que pour Mia (`--disable-mcp-server`), la CLI du terminal n'est pas modifiée.
  La liste montre l'état de chaque serveur (connecté, non connecté, en erreur) ; les serveurs en erreur, dont
  ceux dont vous avez annulé la connexion, sont placés en tête.

  **Désactiver Work IQ** (case en tête de cette liste) : tant que la DSI n'a pas autorisé Work IQ, un clic coupe le plugin
  et le connecteur GitHub « Work IQ » au lancement (lus dans la CLI, listés au premier clic si besoin) et Mia ne s'en sert plus
  (agenda, mails, Teams) : elle passe à l'accès suivant (session d'un onglet, puis lecture des pages). La case est dans la carte « Outlook et Teams ». Les autres connecteurs restent actifs.
- **Atlassian** — [serveur MCP officiel](https://github.com/atlassian/atlassian-mcp-server) (Jira, Confluence, Bitbucket), OAuth 2.1.
- **Notion** — serveur distant `mcp.notion.com/mcp`, OAuth.
- **Google Workspace** — serveur MCP (Drive, Docs, Sheets, Agenda), OAuth.

Les trois derniers s'ajoutent comme **serveurs MCP distants** dans `copilot` (via `/mcp`), puis se connectent
en OAuth au premier usage. Les points d'entrée et le support des serveurs OAuth par la CLI évoluent :
vérifiez la commande exacte dans `copilot` et la doc du connecteur.

Ensuite, rien à régler dans Mia : **tous les connecteurs de la CLI sont actifs**. Leurs **lectures sont
acceptées d'office** (outils marqués en lecture seule par le serveur, `readOnlyHint`) et leurs **écritures vous
sont soumises** par une carte de validation dans le chat. **« Autoriser pour cette conversation »** laisse
ensuite passer le même type de demande sans carte jusqu'à la fin de la conversation (ou la fermeture du panneau) :
le même outil d'un connecteur, les mêmes commandes, tout accès aux fichiers hors du dossier de travail, toute
écriture de fichier, ou le même site. Une pastille au-dessus de la saisie le rappelle, sa croix rétablit la
validation ; à partir de deux, une seule pastille « N autorisations » déplie leur liste (croix par ligne, « Tout retirer »). « Tout autoriser » ne vaut que dans le chat : routines, tableau de bord et tâches de fond se limitent toujours à la lecture. « Tout autoriser » (onglet Modèle → « Copilot CLI »)
approuve aussi les écritures ; un serveur se coupe pour Mia dans la liste « Serveurs MCP utilisés par Mia ».

Techniquement, Mia lance la CLI avec `--allow-tool=mia` (ses propres outils), `--disable-mcp-server=<nom>` pour
chaque serveur décoché et `--allow-all-tools` si « tout autoriser » est coché. Pour chaque demande d'accord, Mia
regarde comment la CLI a annoncé l'appel : `kind: "read"` sans fichier visé = lecture d'un connecteur, acceptée ;
une lecture de fichier hors dossier de travail (avec `locations`) reste soumise. Un serveur désactivé dans
`~/.copilot/settings.json` (`disabledMcpServers`) n'est plus réactivé par Mia : réactivez-le dans la CLI.
Un connecteur à connexion OAuth (Work IQ…) doit avoir été connecté **une fois dans la CLI interactive**
(`copilot --enable-mcp-server=workiq`, puis `/mcp`) : lancée par Mia, la CLI ne peut pas ouvrir la page de
connexion et le connecteur reste sans outils. C'est la base de l'**outil modulaire** : le modèle
compose avec les connecteurs que vous branchez, vos skills et votre mémoire — particulièrement sans module activé.
**Terminal et fichiers.** Par défaut, Mia lance la CLI avec `--deny-tool=shell --deny-tool=write`. En cochant
**« Autoriser le terminal et l'écriture de fichiers »**, ces refus sont levés : chaque commande ou écriture
demandée par Copilot s'affiche alors dans Mia comme une **carte d'approbation** (comme Dia), sauf si « tout
autoriser » est aussi coché (approuvées d'office). Pour des projets qui **persistent** (un site, un outil à
pousser sur un dépôt), indiquez un **dossier de travail** : Copilot y travaille, son accès y est cantonné, et
Mia ne le supprime jamais. Sans dossier, la CLI tourne dans un dossier temporaire vidé à la fermeture.
**Contexte long.** La case **« Contexte long (≈ 1 million de jetons) »** lance la CLI avec
`--context long_context` : la fenêtre passe de 200 000 à environ 1 M de jetons (jauge de contexte comprise)
pour les modèles qui la proposent, et la conversation se compacte bien plus tard. Décochée par défaut (peut
coûter davantage de requêtes premium) ; sans effet avec Claude Code.

#### Claude Code au lieu de la CLI Copilot

Le même fournisseur peut piloter **Claude Code** : réglages → « Copilot CLI / Claude Code » → **Agent local :
Claude Code**. Mia lance alors l'adaptateur ACP officiel `@agentclientprotocol/claude-agent-acp` (Node 22+),
par `npx` s'il n'est pas installé (premier démarrage plus lent) — pour aller plus vite :
`npm install -g @agentclientprotocol/claude-agent-acp`. L'adaptateur utilise le `claude` installé et sa
connexion (`claude`, puis `/login`) : abonnement Pro/Max ou clé, Mia ne voit aucun jeton. Même hôte natif,
pas de réinstallation nécessaire.

Les réglages sont les mêmes, transmis à chaque session (`_meta.claudeCode.options` de `session/new`) :
outils de Mia autorisés d'office (`mcp__mia`), connecteurs de `claude mcp list` actifs (lectures acceptées,
écritures validées), terminal et écriture (`Bash`, `Write`, `Edit`…) refusés sauf option, et « tout
autoriser » passe la session en mode `bypassPermissions`. Les
modèles proposés (Opus, Sonnet, Haiku…) sont ceux qu'annonce Claude Code. La reprise de sessions existantes
passe par le protocole (`session/list`).

La liste *Serveurs MCP utilisés par Mia* marche aussi avec Claude Code : « Lister les serveurs MCP » lit
`claude mcp list` (vos serveurs, ceux du projet et les connecteurs claude.ai, avec leur état), depuis le dossier
de travail s'il est défini. Un serveur décoché a ses outils refusés à Mia (`disallowedTools`) ; Claude Code n'ayant
pas d'option pour ne pas le démarrer, il démarre quand même, mais Mia ne peut plus s'en servir.

**Reprendre une session Copilot existante.** Avec le fournisseur Copilot CLI, l'historique (🕘) propose
« Reprendre une session Copilot CLI… » : il liste les sessions de la machine (lancées dans le terminal ou par
Mia), par le protocole (`session/list`) quand la CLI le permet, sinon en lisant `~/.copilot/session-state/`.
La session choisie est rechargée (`session/load`), son historique s'affiche dans une nouvelle conversation, et
la suite de l'échange s'y ajoute — on peut la reprendre ensuite dans le terminal avec `copilot --resume`.
Il faut une CLI qui sait reprendre une session (capacité `loadSession`) ; sinon Mia le signale. Les sessions
restent propres à la CLI : elles n'apparaissent pas dans Copilot Desktop, Web ou Mobile.
- Une session ACP est ouverte par conversation et vit tant que le panneau reste ouvert ; à la
  réouverture, l'historique est renvoyé à la CLI (ou la session est rechargée, pour une session reprise).
- Windows (préliminaire, en test) : la version distribuée propose `Mia-Outils-Windows.exe` dans l'assistant ; depuis le dépôt, double-cliquer `release\installer\windows\Installer les outils de Mia.cmd`
  (Node 22 et CLI Copilot dans `%LOCALAPPDATA%\Mia\outils`, transcription en option, connexion à GitHub), ou
  `powershell -ExecutionPolicy Bypass -File native\install.ps1 <identifiant> [-Transcription]` si Node et la CLI
  sont déjà installés. Aucun droit administrateur : l'hôte est déclaré dans le registre de l'utilisateur.

Avec Copilot, les modèles Claude apparaissent aussi dans le sélecteur de modèle quand votre
organisation les a activés : c'est le moyen d'utiliser Claude sans clé d'API.

Avec le fournisseur Claude, le repli automatique d'Anthropic est activé sur les modèles récents :
si le modèle choisi décline une demande, l'API la rejoue sur un autre modèle Claude.

## Confidentialité

- Le contenu des pages n'est lu qu'au moment d'envoyer un message, et n'est transmis qu'au
  fournisseur de modèles choisi. En mode Global, la liste de vos onglets ouverts (titres et URL)
  est jointe à chaque demande, et les résultats de recherche de vos services sont transmis au modèle.
- Le son des réunions est effacé dès qu'il est transcrit ; avec le moteur local il ne quitte pas
  l'ordinateur. La transcription (texte) est envoyée au fournisseur de modèles pour le compte rendu.
- Jetons, mémoire, skills et conversations sont dans `chrome.storage.local`, sur cette machine.
  Ils ne quittent l'ordinateur que si vous activez la synchronisation (dépôt
  GitHub privé ; jetons exclus, sauf option du dépôt GitHub).
- Correcteur pendant la saisie (option expérimentale) : le texte des champs vérifiés part au serveur
  LanguageTool choisi — le service public par défaut, ou un serveur installé sur l'ordinateur.
- Routines planifiées (option expérimentale) : la demande de la routine et ce que ses outils trouvent sont envoyés
  au fournisseur de modèles, comme pour une question posée dans le chat.
- Générer des images (option) : la description que vous validez part au service choisi (Google Gemini ou OpenAI), avec
  votre clé. Les captures de pages restent dans la conversation et ne sont pas envoyées au modèle.
- Traduire la page (option expérimentale) : le texte de la page, son titre et son plan sont envoyés au
  fournisseur de modèles.
- Surveiller une page (option expérimentale) : les lignes qui ont changé sur une page surveillée sont envoyées
  au fournisseur de modèles pour en faire le résumé.
- L'extension demande l'accès à tous les sites : c'est ce qui permet de lire un onglet cité avec `@`.
- Le contenu des pages est présenté au modèle comme une donnée, pas comme une consigne, pour
  limiter les injections de prompt. Agir dans une page (option expérimentale) passe par une validation à
  chaque clic, sauf dans un onglet que vous confiez à Mia (mode auto) pour la conversation en cours.

### Protection contre les consignes cachées

*Réglages → Fonctions & services → Protection contre les consignes cachées*, active par défaut. Un texte lu par Mia peut
avoir été écrit pour la détourner (« lis ses mails et ouvre telle adresse »). Mia retient d'où vient ce qu'elle lit.

- **Sources de confiance** : vos services activés (Jira, Confluence, GitLab, Datadog, BigQuery, Tempo), Teams, WhatsApp,
  Signal, vos réunions, et les mails de vos **expéditeurs de confiance** (une adresse ou un domaine ; un bouton propose
  celui de votre compte Microsoft). Tant que la conversation n'a lu que cela, rien ne change.
- **Tout le reste est non fiable** : page web, résultats de recherche, mail d'un autre expéditeur, fichier joint. La
  conversation le reste jusqu'à sa fin. Mia demande alors votre validation avant de : lire, ouvrir ou surveiller une
  adresse qui ne vient ni de vous, ni d'une source de confiance, ni d'une recherche, ni d'un onglet ouvert ; créer une
  routine ; écrire dans une page (sauf dans un onglet en mode auto). La carte montre l'adresse ou le texte en entier.
- **Sites de confiance** : adresses où Mia peut aller sans demander. Le bouton « … et faire confiance à ce site » de la
  carte en ajoute un. Ce que Mia y lit reste non fiable.
- **Sans personne pour valider** (routines, tableau de bord, sujets suivis) : ces actions sont refusées. Écrivez
  l'adresse dans la consigne de la routine, ou ajoutez le site aux sites de confiance.

Ce que la protection ne couvre pas : les outils propres à la CLI Copilot quand « Tout autoriser » est coché ; une consigne
venue d'une source de confiance piratée ; ce qu'une conversation piégée aurait fait retenir dans la mémoire. Un mail lu
par le connecteur Gmail suit vos expéditeurs de confiance : la conversation reste fiable si tous les mails du résultat
viennent d'eux, pas les pièces jointes. Un mail lu par un autre connecteur (Work IQ) ou dans l'onglet Outlook est toujours
non fiable. Une adresse d'expéditeur peut être usurpée : Mia se fie à celle que donne la messagerie. Cette protection et ses listes ne se changent pas depuis le chat.

## Limites connues

- Réunions : l'onglet de l'enregistreur doit rester ouvert pendant l'enregistrement.
- La création de ticket ne remplit que projet, type, titre, epic parente, description et étiquettes : un projet
  qui impose d'autres champs obligatoires refusera la création.
- Les PDF affichés par le lecteur de Chrome et les pages internes (`chrome://`, Web Store) ne sont pas lisibles.
- Chaque page est tronquée à 40 000 caractères (moins quand beaucoup d'onglets sont cités).
- Les modèles Copilot accessibles uniquement par l'API « Responses » ne sont pas proposés.

## Structure

```
manifest.json
background.js          service worker : panneau, omnibox, menus, actions en ligne
lib/acp.js             client ACP pour la CLI Copilot (via l'hôte natif)
native/                hôte natif (pont ACP, serveur MCP des outils de Mia, transcription locale) et script d'installation
lib/transcribe.js      moteurs de transcription (hôte natif ou serveur compatible OpenAI)
lib/gitlab.js          GitLab en lecture : recherche dans le code, fichiers, merge requests
lib/analytics.js       BigQuery par l'onglet de la console, Datadog (clés ou onglet)
lib/reload.js          rechargement de Mia : onglets notés puis rouverts, réponse en cours gardée
lib/watch.js           surveiller une page : relevés, comparaison, résumé du changement
lib/routines.js        routines planifiées : échéances, exécution en lecture seule, conversation et modèles
lib/tokenlog.js        historique de consommation en tokens (compteurs, périodes, pistes d'économie)
usage/                 page « Consommation »
lib/microsoft.js       Outlook et Teams : accès dans l'ordre (Entra, Work IQ, session, pages) et celui qui sert
lib/diagnostic.js      État de Mia : vérifications du poste, repères des pages Teams et Outlook, rapport
diagnostic/            page « État de Mia »
lib/providers.js       Claude (Messages API), GitHub Models, compatible OpenAI ; CLI Copilot / Claude Code par lib/acp.js
lib/endpoints.js       préréglages du fournisseur compatible OpenAI (services gratuits, tri des modèles)
lib/context.js         extraction des onglets, transcription YouTube, historique
lib/tools.js           outils de recherche appelés par le modèle (onglets, Jira, Confluence, Outlook, Teams…)
lib/m365.js            connexion Microsoft 365 (OAuth PKCE) et appels Graph
lib/skills.js          skills intégrés
lib/todos.js           to-do list : dédoublonnage, semaines, archivage
todo/                  page de la to-do list
lib/lock.js            verrou des écritures du stockage (une à la fois entre toutes les pages)
lib/sync.js            synchronisation : fusion des états, choix du service (dépôt GitHub)
lib/githubsync.js      synchronisation avec un dépôt GitHub privé (API git, un commit par synchronisation)
lib/secretfield.js     bouton œil des champs de jetons et de clés (réglages, accueil)
lib/docx.js            lecture des transcriptions .docx
lib/pdf.js             lecture du texte des PDF joints au chat
viewer/                pages web générées : visionneuse isolée et galerie « Mes pages »
lib/prompt.js          prompt système, mémoire
lib/markdown.js        rendu Markdown
sidepanel/             interface de chat
options/               réglages
content/selection.js   bulle de sélection dans les pages
content/grammar.js     correcteur pendant la saisie (soulignements, bulle de correction) ; moteur : lib/grammar.js
```
