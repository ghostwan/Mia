# Nouveautés de Mia

## Prochaine version
- Fiche d'un skill, plus lisible : un clic sur son nom (Réglages → Mémoire & skills), l'œil à côté de lui dans le menu `/` du chat ou la fiche du catalogue montre ses consignes mises en forme, ou son SKILL.md en source, numéroté et coloré, avec copier, Modifier et Utiliser. Modifier ouvre un éditeur en fenêtre : champs en tête, consignes numérotées ligne par ligne, et un aperçu.
- Skills qui ont besoin d'un jeton ou d'un identifiant (agent local) : plus besoin de toucher au terminal. Un skill déclare ses variables d'environnement (`mia-env` dans son SKILL.md, ou champ du formulaire) ; au lancement, Mia demande seulement celles que l'ordinateur ne définit pas, les garde comme un jeton et les passe à l'agent. Celles de votre `~/.zshrc` sont désormais vues aussi. Liste modifiable dans Réglages → Mémoire & skills.
- Skills : la commande d'un skill perso (`/nom`) se renomme dans Réglages → Mémoire & skills → Modifier (champ « / ») ; l'ancienne disparaît aussi sur vos autres ordinateurs, et le skill de publication des comptes rendus suit. Pour un skill venu d'un catalogue, changer sa commande la renomme dans le catalogue, pour tout le monde (pull request ou envoi direct, selon le catalogue ; historique et captures gardés) : ceux qui l'ont installé reçoivent la nouvelle commande avec leur mise à jour suivante. Un skill installé avec un suffixe (`/revue-equipe`, parce que `/revue` existait déjà) reprend sa commande du catalogue, une fois celle-ci libérée, sans rien changer au catalogue. La fiche d'un élément du catalogue affiche la commande du skill.
- Couleur d'une conversation (menu ⋯ → pastilles) : l'icône de son onglet et l'accent de la page prennent la couleur choisie, pour distinguer d'un coup d'œil plusieurs onglets Mia. La couleur suit la conversation, sur tous vos ordinateurs.
- Expérimental, « Voir ce que Mia a envoyé au modèle » (Réglages → Personnalisation) : un clic sur les tokens d'une réponse montre tout ce qui est parti au modèle (consignes, page jointe, historique, outils proposés, appels d'outils et résultats), catégorie par catégorie, avec en tête ce que Mia a envoyé et ce que le modèle rapporte (entrée hors cache, lue en cache, mise en cache, sortie). Gardé sur cet ordinateur seulement, pour les 30 dernières réponses.
- Tokens sous les réponses avec Claude Code : le cache est désormais compté (il manquait, d'où des chiffres très bas) ; le détail lu ou mis en cache s'affiche au survol.
- Enregistrement : « Répondre quand on s'adresse à Mia » se coche dans l'enregistreur, au moment de lancer la réunion, et non plus dans les réglages.
- Firefox (bêta) : Mia s'installe aussi dans Firefox, par un fichier `.xpi` signé par Mozilla joint à chaque version, et s'y met à jour toute seule. Elle s'ouvre dans la barre latérale de Firefox (⌥M sur Mac, Alt+M ailleurs) ; les différences avec Chrome sont dans le README. La recherche web y trouve les liens des résultats de Google, et les pages de Mia ont son icône dans les onglets.
- Réglages et accueil : un bouton œil dans chaque champ de jeton ou de clé d'API (dont le jeton GitHub de synchronisation) affiche la valeur saisie pour la vérifier, puis la masque.

## 2.1.0 — 20/12/2026
- Réglages : les aides de l'agent local (outils de Mia, connecteurs MCP, terminal et fichiers, dossier de travail) valent pour Claude Code comme pour la CLI Copilot.
- Agent local : une carte de validation peut attendre votre réponse sans que l'agent abandonne au bout d'une minute. Si l'agent n'attend plus la réponse, la carte se retire et rien n'est écrit : valider une vieille carte ne peut plus remettre une ancienne version d'une app.
- « Mes pages » : une app à (ré)autoriser l'indique en clair (« À réautoriser ») avec un bouton « Autoriser… » qui ouvre directement la liste des apps dans les réglages.
- Retouche d'une application locale bien plus rapide : l'agent ne modifie que les passages concernés au lieu de réécrire les fichiers, et la carte de validation montre chaque passage retiré et ajouté.
- Agent local (Claude Code, Copilot) : quand il rédige longtemps sans rien afficher, la ligne d'état le dit (« rédige la suite… » avec le temps écoulé) au lieu de laisser croire que Mia est bloquée. Il ne lance plus ses essais avec un dossier personnel temporaire, ce qui faisait proposer par macOS de réinitialiser le trousseau.
- Applications locales : une app créée par Mia garde ses données (saisies, réglages de l'app) dans son dossier `data/`, synchronisé avec votre dépôt : vous les retrouvez sur vos autres ordinateurs. Seule l'app peut y écrire.
- Sans abonnement payant : le fournisseur « Gratuit ou compatible OpenAI » propose Gemini, OpenRouter, Groq et Mistral (offres gratuites) et Ollama (local). L'adresse se remplit seule, un lien mène à la clé gratuite et les modèles gratuits sont proposés en premier.
- Catalogues : un skill, une page ou une app partagé que vous avez modifié porte le repère « Modifié » et un bouton « Republier » ; après une retouche dans le chat, Mia propose de republier la nouvelle version.
- Applications locales : pour retoucher une app, l'agent (Claude Code, Copilot) va droit à son dossier et passe par les outils de Mia, avec l'aperçu à valider ; il ne fouille plus le disque et ne modifie plus une ancienne copie dans le dépôt mia-data.
- Réglages : un souvenir ou un élément de liste contenant un lien très long passe à la ligne au lieu de déborder du panneau.
- Réglages → Mémoire & skills : « Importer un fichier » ou « Importer un dossier » reprend des skills de votre disque (SKILL.md, format partagé avec Copilot), avec un aperçu avant de les enregistrer.
- « Mes pages » : bouton « Retoucher avec Mia » sur les applications locales, comme sur les pages.
- Le dépôt de skills partagé avec Copilot devient un catalogue : à la mise à jour, il est ajouté à vos catalogues et ses skills sont installés comme skills perso, avec leurs mises à jour. Le réglage « Dépôt de skills » disparaît.
- Réunions (expérimental) : si la réunion se tient dans Teams web, Mia lit qui parle dans l'onglet Teams (sous-titres ou indicateur de parole) et s'en sert en plus de la reconnaissance des voix ; les personnes vues rejoignent les participants et leur voix s'apprend. Un interrupteur dans l'enregistreur l'active ou l'arrête en pleine réunion.
- Réglages : champ « Rechercher un réglage… » (ou touche /) qui filtre tous les onglets à la fois, mots surlignés.
- To-do : une tâche demandée dans le chat (« rappelle-moi de… ») a un lien « Ouvrir la conversation » qui rouvre la conversation d'origine ; « Traiter avec Mia » la relit aussi.
- Réglages → Mémoire & skills : bouton « Modifier » sur chaque souvenir, pour corriger ce que Mia a retenu.
- Réglages → Mémoire & skills : bouton « Modifier » sur chaque skill (perso, intégré ou du dépôt partagé), pour changer ses consignes sans passer par le chat.
- Traduire la page (expérimental, réglages) : bouton du panneau ou clic droit, la page est traduite en place dans la langue choisie par le modèle de Mia, selon le sens, le ton et le vocabulaire du domaine plutôt que mot à mot ; un clic revient à l'original.
- « Discuter de cette réunion » rouvre la discussion déjà menée sur la réunion, comme le chat d'un onglet (bouton « Reprendre la discussion »).
- Partage de skills, pages et apps par des catalogues (dépôts GitHub ou GitLab, d'équipe, de métier ou entre amis) : bouton « Partager » qui ouvre une pull request (ou publie directement, si qui gère le catalogue l'a choisi) après un aperçu de ce qui sera publié, catalogue filtré par métier et par tags (catégories libres, suggérées par le catalogue), avec une fiche par élément (descriptif, captures d'écran, consignes, aperçu de la page, fichiers de l'app, historique, lien vers le dépôt) pour installer en un clic, nouvelles versions signalées « MAJ » avec leurs nouveautés, et en cas de modification des deux côtés : garder la sienne, prendre la leur ou fusionner avec Mia. Un élément proposé redevient « À jour » dès la fusion de sa pull request, même si le descriptif a été retouché. Aussi en fichier .mia, sans dépôt.
- Capture de la page entière (expérimental, réglages) : le bouton Capture fait défiler la page, ou la zone principale de Jira, Confluence…, et joint toute la page au message, en-têtes fixes compris une seule fois.

## 2.0.0 — 18/12/2026
Première version publique de Mia : voici ce qu'elle sait faire.
- Chat « Cette page » : résumer, expliquer, répondre, extraire un tableau, relire un diff ; la conversation suit l'onglet et se retrouve en rouvrant la même adresse. Une bulle propose de confier à Mia le texte sélectionné.
- Chat « Global » : Mia cherche elle-même dans vos onglets, votre historique, vos anciennes conversations et vos services, enchaîne les recherches et cite ses sources ; une ligne d'état dit ce qu'elle fait et depuis combien de temps.
- Modèles : GitHub Copilot (par la CLI Copilot), Claude Code, API Claude, GitHub Models ou tout modèle compatible OpenAI ; jauge facultative du contexte et du forfait Copilot.
- Skills avec `/` (résumer, comparer vos onglets, traduire, rédiger une description de PR…), les vôtres créés en le demandant à Mia, ou partagés dans un dépôt Git lisible aussi par GitHub Copilot.
- `@` cite un autre onglet, l'historique, une ancienne conversation ou une réunion transcrite ; mémoire de ce que vous demandez de retenir.
- Agir dans les pages (expérimental) : remplir, choisir, cliquer, chaque clic montré et validé ; jamais de mot de passe.
- Mes pages : Mia crée des pages web autonomes (listes, comparatifs, tableaux de bord) à retoucher, télécharger ou partager ; applications locales plus riches en expérimental.
- Enregistreur de réunions : micro et son d'un onglet Teams ou Meet, transcription sur votre ordinateur (Parakeet ou Canary), reconnaissance des voix apprises, lexique pour les noms et acronymes mal entendus, précisions ajoutées depuis le chat.
- Comptes rendus : rédigés dans le chat, publiés sur Confluence ou Notion après validation ; Mia peut le proposer à la fin de chaque transcription.
- Questions sur vos réunions passées : recherche dans les transcriptions et les comptes rendus, ou « Discuter de cette réunion » pour un chat sur une réunion précise.
- Tableau de bord : réunions du jour et fiche de préparation prête quelques minutes avant chacune (objectif, ce qu'on sait déjà, points à aborder) ; un clic lance l'enregistrement avec les bons participants.
- Liste de tâches (module) : alimentée par le chat, vos mails, Teams et vos réunions (« Mia, rappelle-moi de… »), priorités, tâches en cours, rappels sur le nouvel onglet, « Traiter avec Mia ».
- Suivi de sprint (module) : brief du matin, capacité de l'équipe, notes de sprint.
- Services (module) : Jira (tickets créés après validation), Confluence et ses tableaux blancs, Outlook et Teams, GitLab, Tempo, BigQuery, Datadog ; chaque écriture vous est montrée avant d'être faite.
- Connecteurs MCP avec la CLI Copilot ou Claude Code : Work IQ, Atlassian, Notion, Google Workspace…
- Mes sujets (expérimental) : une fiche à jour par sujet suivi (qui vous attend, qui vous attendez, avancement, décisions, blocages), avec ses sources, corrigeable depuis le chat.
- Routines planifiées et surveillance d'une page (expérimental).
- Dictée par le micro de la barre de saisie et lecture des réponses à voix haute, sur votre ordinateur.
- Favoris et suggestions : quelques lettres dans le champ de Mia ouvrent le bon favori ou le bon site, sans appel au modèle ; recherche web en option.
- Raccourcis : ouvrir Mia (`⌘E` / `Alt+M`), copier l'adresse de l'onglet, panneau par onglet, vue scindée.
- Synchronisation facultative dans votre dépôt GitHub privé : conversations, pages, skills, mémoire, réglages, favoris, transcriptions et comptes rendus en Markdown ; jetons et empreintes vocales seulement si vous le cochez. Restauration proposée à l'installation.
- Outils de Mia pour macOS, Windows et Linux : un installateur pose la CLI Copilot, Claude Code et la transcription locale (avec son propre Python), sans droits administrateur, et dit pourquoi en cas d'échec ; depuis le code source, `sh native/install.sh` suffit.
