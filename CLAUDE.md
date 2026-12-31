# Mia

Extension Chrome (Manifest V3) en JavaScript natif : pas de build, pas de dépendance.

## Conventions

- **Mia est en 1.0 et utilisée en production : les données stockées sont à préserver.** Tout
  changement de format (`chrome.storage`, fichier de synchronisation, IndexedDB) s'accompagne d'une
  migration des données existantes, jouée au démarrage et testée sur des données à l'ancien format.
  Un champ ajouté doit avoir une valeur par défaut pour les enregistrements qui ne l'ont pas.
- Interface, commentaires et messages en français.
- Toute écriture vers un service externe (Jira, Confluence…) passe par une validation explicite
  de l'utilisateur dans le chat.
- Jetons et clés d'API ne sont jamais synchronisés ni envoyés ailleurs qu'à leur propre service. Seule
  exception : le dépôt GitHub privé de synchronisation, si l'utilisateur coche l'option « jetons et clés »
  (décochée par défaut). Le jeton GitHub de synchronisation lui-même n'est jamais envoyé.
- Empreintes vocales (données biométriques) : jamais envoyées à un modèle ni à un service tiers. Elles
  ne quittent l'appareil que par l'export/import manuel des voix, ou vers le dépôt GitHub privé de
  synchronisation si l'utilisateur coche l'option « empreintes vocales » (décochée par défaut).
- **Toute fonctionnalité qui produit des données les synchronise** avec le dépôt de synchronisation (mia-data),
  dans le même commit : données de `chrome.storage` par `lib/sync.js` / `lib/githubsync.js` ; fichiers sur
  disque par l'hôte natif, sur le modèle des applications locales (`apps/` du dépôt). Pas de donnée qui reste
  sur un seul ordinateur, sauf ce qui lui est propre (chemins locaux, caches, captures d'écran d'un appareil) et les exceptions ci-dessus.
- Un seul service de synchronisation : le dépôt GitHub privé (Google Drive et Dropbox ont été retirés ; ne pas les réintroduire).
- **Nouvelle fonctionnalité** (qui n'existe pas encore) : la classer selon la section « Réglages » ci-dessous et proposer
  ce classement à l'utilisateur avant de la coder.
- Modules : sans module coché, Mia offre le socle façon Dia ; `settings.features.todo|services`
  (`feature()` / `diaBase()` dans `lib/storage.js`) gardent les boutons, outils, skills et prompts. Une
  fonction liée à un module se branche sur lui, pas sur un nouvel interrupteur. Chaque service a son
  interrupteur `settings.services.<x>.enabled` (`serviceOn()`) ; `feature(s,'services')` = au moins un service actif.

## Réglages : en ajouter le moins possible

Par défaut, une fonction n'a **pas de case**. Suivre cet ordre et s'arrêter au premier qui convient :

1. **Toujours active, sans interrupteur** (`ALWAYS` de `lib/storage.js`) : elle n'agit que si on s'en sert, n'envoie rien de
   nouveau dehors et coûte peu de texte à chaque requête du modèle.
2. **À l'essai** (`TRIAL`) : même genre, mais pas encore testée par l'utilisateur. Elle rejoint l'interrupteur unique « Fonctions à l'essai »
   (désactivé, badge Expérimental), sans case à elle ; quand il l'a testée et dit qu'elle marche, elle passe en 1.
3. **Active, réglable par le chat et la recherche** (onglet sans bouton `more` de `options.html`) : elle peut gêner quelqu'un ou
   envoie peu de données. Inactive par défaut si elle change un geste établi (Entrée, clic sur un lien). Ce qui s'affiche de
   soi-même se coupe aussi sur place (« Ne plus proposer »).
4. **Réglage visible** (Fonctions, Services…) seulement si elle agit seule, envoie des données à un tiers, demande une
   autorisation ou un paramétrage, ou change un usage établi. Désactivée par défaut tant qu'elle est expérimentale.

- Une option de plus sur un sujet déjà réglé **se fond dans le réglage existant** (liste de choix, pastilles `.pills`), jamais
  une case à côté. Pas de sous-case pour un détail que presque personne ne changera : choisir le bon comportement.
- **Badge Expérimental** = l'utilisateur ne l'a pas testée, ou elle marche mal. Lui seul le fait retirer ; le retirer ne change pas
  l'état par défaut de la fonction.
- Onglets : **Fonctions** = ce que Mia sait faire ; **Services** = comptes et outils extérieurs ; **Personnalisation** =
  apparence et façon de parler.
- Tout réglage passe par `SWITCHES` ou `VALUES` de `lib/settingstool.js` (chat, « Modifiés par moi », « Rétablir »), ou par
  `LOCKED` + `BY_HAND` s'il élargit ce que l'agent fait ou ce qui sort de l'ordinateur.
- Changer un défaut : `saveSettings` enregistre tous les réglages, un refus enregistré se garde donc. Réunir ou retirer des
  réglages : reprendre les anciennes valeurs dans `withSimple`, avec un cas dans `unit/settings-simple.mjs`.

## Contexte et attentes de l'utilisateur

- Deux usages : **pro** (team lead : Jira, Confluence, Teams/Outlook, comptes rendus sur Confluence)
  et **perso** (comptes rendus sur Notion, agenda Google). Une fonction doit marcher dans les deux, sans
  supposer un environnement d'entreprise.
- Il utilise surtout le mode **Copilot CLI** (ACP) avec des connecteurs MCP (Work IQ, Atlassian, Notion,
  Google) ; il consulte aussi depuis son mobile (GitHub Mobile, Copilot). Les skills partagés vivent dans un
  dépôt privé au format `.github/skills/<id>/SKILL.md`, lisible aussi par les clients Copilot ; les anciens
  comptes rendus sont archivés en Markdown dans un dépôt privé de documents.
- Il compare Mia à **Dia** : il aime ce qui est **succinct et efficace** (brief court, réponses sans
  remplissage). Préférer moins d'informations mieux choisies.
- Interface **moderne et soignée** : tailles homogènes, rien qui déborde ou passe à la ligne dans le panneau
  étroit (vérifier par capture à ~380 et ~470 px de large).

## Pièges déjà rencontrés (à ne pas refaire)

- **Aucune écriture dans `chrome.storage` au démarrage** du service worker (« migration » comprise) : elle
  écrase les réglages posés juste après l'installation (course déjà vue avec `ensureCombos`). Migrer à la
  lecture (cf. `withFeatures`) ou seulement quand des données à l'ancien format existent.
- Noms de classes CSS génériques (`.actions`…) : vérifier qu'ils ne sont pas déjà pris (la barre d'en-tête
  est devenue invisible à cause des actions des messages).
- Une suggestion ou un bouton qui envoie un texte incomplet au modèle : pré-remplir la saisie à la place.
- Une écriture validée par l'utilisateur montre d'abord ce qui sera écrit (aperçu dans la carte de
  confirmation), pas seulement le nom de l'outil.
- Avant d'ajouter une source, un réglage ou un outil, vérifier ce qui existe déjà (`lib/tools.js`,
  `lib/storage.js` DEFAULT_SETTINGS) plutôt que de dupliquer.
- Ne pas lancer la suite complète en continuant de modifier le code : elle teste un mélange d'états ;
  la relancer une fois les changements terminés.
- Captures Playwright : elles retirent le focus de la saisie (et ferment les menus) ; les faire à la fin.
- macOS : l'hôte natif est lancé par launchd via `native/mia-relay.mjs` (contournement de la quarantaine de
  Copilot / Gatekeeper). Ne pas changer ce lancement sans le faire tester par l'utilisateur sur son Mac.

## Interface

- **Textes d'aide des réglages** : toujours derrière l'icône « i » d'information, jamais en paragraphe visible
  sous le champ. Il suffit de les écrire en `<span class="hint">` dans le `<label>` (ou `<p class="hint">` après
  un titre) : la fin de `options/options.js` les replie derrière l'icône. Ne pas ajouter `.keep` (aide
  toujours visible) ni d'`id` (traité comme un message dynamique) à un texte d'aide.
- **Tâche longue** : Mia ne doit jamais avoir l'air bloquée. Toute attente montre ce qu'elle fait et où elle en est
  (étape en cours au libellé parlant, « 3 sur 12 », temps écoulé de la ligne d'état `liveStatus`) ; un outil long
  annonce son avancement dans son libellé (`prepare` + `label` de `lib/tools.js`).
- **Icônes** : toujours des icônes vectorielles SVG homogènes (24 × 24, trait 1,8, `currentColor`), comme
  le jeu de `sidepanel/icons.js` — jamais d'emoji ni de symbole Unicode en guise d'icône. Ajouter une
  icône manquante à ce jeu plutôt que d'en dessiner une à part.

## Git

- Branche unique : `master` (dépôt public `ghostwan/Mia` ; les contributions extérieures arrivent par pull request
  depuis un fork). Tout le travail du mainteneur s'y fait et s'y pousse ; pas de branche `dev`.
  Toute session part de `master` à jour, même si l'espace de travail est sur une autre branche (y
  revenir avant de coder), sauf demande contraire explicite de l'utilisateur.
- **Contributeur (pas le mainteneur)** : seul le mainteneur pousse sur `master`. Avant de coder, vérifier le droit
  d'écriture (`gh api repos/ghostwan/Mia --jq .permissions.push`) ; s'il n'est pas `true` (ou invérifiable), ne pas
  travailler sur `master` : partir de `master` à jour, créer une branche `mia/<sujet>`, y committer (même règles,
  sans monter le build ni la version : le mainteneur le fait à la fusion), la pousser sur son fork et proposer une
  pull request vers `ghostwan/Mia`. Vaut aussi pour l'auto-amélioration de Mia : la copie locale tourne sur la
  branche, rien n'est bloqué en attendant la fusion.
- **Après chaque fonctionnalité ou correction** : lancer les tests touchés, **monter le numéro de build** (4ᵉ nombre
  de la version de `manifest.json` : `2.0.0` → `2.0.0.1` → `2.0.0.2`… ; il s'affiche « 2.0.0 · build 2 » et
  déclenche le badge « MAJ » des copies du dépôt), **mettre à jour `CHANGELOG.md`** (affiché dans Mia au clic sur la version) dans la section `## Prochaine version` en tête (la
  créer si besoin). **Une puce = un changement, en quelques mots** (une dizaine, une seule phrase, sans mode d'emploi ni
  chemin de réglage : « Quoi de neuf » et `docs/GUIDE.md` expliquent) ; ne garder une consigne que si l'utilisateur doit agir : une retouche ou un
  correctif d'une fonction pas encore publiée se fond dans la puce de cette fonction, réécrite pour décrire le
  résultat final ; pas de puce « corrigé » pour un défaut que l'utilisateur n'a jamais eu. Ensuite, committer avec
  un message en français, puis pousser sur `master`. Un commit par sujet ; ne pas laisser de travail non poussé.
- **Release officielle** (action « Release officielle », sur `master`) : uniquement à la demande explicite de
  l'utilisateur. C'est seulement là que la vraie version monte : `manifest.json` passe à trois nombres (mineure
  s'il y a une fonctionnalité, correctif sinon, sans build ; l'action refuse une version à quatre nombres) et
  `## Prochaine version` devient `## x.y.z — JJ/MM/AAAA`, dans un commit poussé avant de lancer l'action.
  **Dans ce même commit, mettre à jour le « Quoi de neuf » de la release** (`whatsnew/highlights.js`, groupe
  `version: 'next'`, qui prend le numéro x.y.z) : relire toute la section du CHANGELOG qui part, garder tous les
  points forts qui comptent pour l'utilisateur, sans nombre maximal (jamais en sacrifier un pour faire de la place ; une carte `size: 'hero'` en tête), réécrire `tagline` et
  textes pour la version finale, `setting` sur ce qui s'active dans les réglages (expérimental compris), vignette
  `art` pour chaque carte (en ajouter une à `ART` de `whatsnew/whatsnew.js` au besoin) ; retirer ce qui a été
  abandonné (une fonction retirée sort aussi des versions passées : la vitrine ne montre que ce que Mia sait faire). Vérifier la page par capture (`tests/e2e/whatsnew.js`, ~1180 et 380 px) avant de pousser.
- **Points forts « Quoi de neuf »** : entre deux releases, une fonctionnalité marquante s'ajoute aussi au groupe
  `'next'` de `whatsnew/highlights.js` (avec `setting` si elle s'active dans les réglages) ; la release relit l'ensemble.
- Tâches : issues GitHub étiquetées `copilot` (modèle « Tâche pour Copilot »). « Traite les issues » = les
  coder une par une sur `master` (un commit par issue, `Closes #n` dans le message).
- Agent cloud (pas de dialogue en direct) : en cas de doute, prendre l'option la plus prudente (« Fonctions à
  l'essai », ou désactivée par défaut) et lister les questions en tête de la PR sous « ❓ À valider ».
- Le dépôt ne contient aucun nom de collègue, nom d'entreprise, identifiant interne ni jeton. Les skills
  personnels de l'utilisateur (noms, ID de pages) ne sont jamais committés.

## Extension

- Mia à la racine du dépôt. Son `manifest.json` porte la `key` de release : identifiant fixe
  `miaaejifbjokdhceagmhfddbdpnogpop` sur tous les ordinateurs, dépôt comme zip (sinon Chrome Sync mélange les
  raccourcis de deux identifiants). Ne pas retirer ni changer cette `key` : les données de Mia y sont liées. Le
  mode développement se reconnaît à `DEV_COPY` (`lib/config.js`, mis à false par `release/build.sh`), pas à l'identifiant.
- `native/` : hôte natif (pont ACP, outils MCP de Mia, moteur de transcription).
- **Firefox (bêta, au cas où)** : Chrome d'abord, Firefox au mieux. Mia tourne aussi dans Firefox
  (`release/build-firefox.sh`, adaptations dans `lib/firefox.js`, `IS_FIREFOX`). Une nouvelle fonction n'a pas à
  marcher dans Firefox ; si c'est simple, passer par `lib/firefox.js`, sinon noter la limite dans `PASSATION.md`
  (section Bêta Firefox). `unit/firefox-lint.mjs` ne bloque jamais : il signale « Firefox à revoir ».

## Reprendre le projet

- Lire `PASSATION.md` au besoin : carte du code, ce qui n'a jamais été vérifié en réel, pistes, décisions
  déjà prises. `docs/GUIDE.md` décrit chaque fonction côté utilisateur.
- **Documentation à jour dans le même commit que le code** : `docs/GUIDE.md` pour l'usage, `PASSATION.md` pour la
  carte du code, les points à vérifier en réel et les décisions (retirer ce qui est réglé ou obsolète, ne pas
  y tenir de journal des commits). `CLAUDE.md` (ce fichier) reste court : règles durables seulement.
- `README.md` : vitrine du dépôt public (succinct, captures `docs/*.png` refaites à chaque release officielle). Une
  fonction visible qui arrive, change ou disparaît s'y reflète ; une capture nouvelle s'ajoute à
  `tests/tools/readme-shots.js`. Les releases sont publiées dans ce même dépôt.
- `AGENTS.md` et `.github/copilot-instructions.md` sont des liens vers ce fichier (lus par Copilot) : ne
  modifier que `CLAUDE.md`.
- L'utilisateur est développeur Android senior et manager : répondre en français, aller droit au but.
- Tests : `cd tests && npm install && npx playwright install chromium && npm test` (détails dans
  `tests/README.md`). Fichiers lancés en parallèle (`-j N`, `-j 1` = en série) ; `npm run quick` (≈ 1 min)
  saute le moteur de transcription et l'audio en temps réel. Lancer les tests touchés (`node run.js <filtre>`)
  avant chaque commit ; ajouter un scénario pour toute nouvelle fonctionnalité. Un nouveau test qui écoute un
  port fixe est automatiquement isolé des autres fichiers sur ce port ; préférer `listen(0)`. Attendre un état
  (`waitForSelector`/`waitForFunction`) plutôt qu'un délai fixe. Vérifier avec `verify` / `same` de
  `tests/lib.js` (jamais un simple `console.log` d'un résultat) : `run.js` signale alors toute condition non remplie.
- Tests e2e qui redirigent un domaine (`--host-resolver-rules`) : ajouter `--no-proxy-server`.
- Profil de test vierge = installation neuve = aucun module : un test qui utilise les outils to-do ou
  services doit activer `settings.features` (ou poser des réglages à l'ancien format, migrés « tout activé »).
