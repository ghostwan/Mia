# Passation — état du code de Mia

À lire après `CLAUDE.md` (règles) quand on a besoin de savoir où est quoi, ce qui reste ouvert et ce qui a été
décidé. `docs/GUIDE.md` décrit chaque fonction côté utilisateur. **À tenir à jour dans le même commit que le code.**

État : branche unique `master` (dépôt public `ghostwan/Mia`) ; les versions publiées sont les releases officielles de ce dépôt.

## Comment Mia est développée

Surtout dans un bac à sable cloud, **sans accès aux vrais services** : tout est vérifié contre des services
simulés (`tests/` : faux Jira/Confluence/Graph, faux onglets Teams/Outlook, fausse CLI Copilot, dépôts git
locaux). Un agent qui tourne **sur le poste de l'utilisateur** peut vérifier en réel (navigateur connecté, vraie
CLI Copilot, hôte natif) : lecture seule d'abord, toute écriture avec son accord.

## Carte du code

Une à deux lignes par fichier : rôle, points d'entrée, clés de stockage (avec défaut ou migration), test. Le détail
se lit dans le code (`grep` du nom cité).

| Fichier | Rôle |
| --- | --- |
| `background.js` | Service worker. **Panneau par onglet** : panneau global coupé à chaque démarrage, `sidePanel.setOptions({ tabId, path: 'sidepanel/sidepanel.html?tab=<id>' })` (chemin propre à l'onglet, sinon Chrome le partage), `panelOnTab` / `closeTabPanel`, onglets ouverts en session `panelTabs` ; fenêtre compagne `?for=windowId` en repli. Raccourcis, alarmes (synchro, tableau de bord, `mia-routines`, `mia-watch`), notifications. Mode dev (`isDevMode` : `installType` development et `DEV_COPY` de `lib/config.js`, la `key` étant aussi dans le dépôt) : menu `mia-reload`, `checkDiskVersion` (badge « MAJ »). Test : `e2e/dev-reload.js`. |
| `sidepanel/` | Le chat (onglet, global, pleine page, `newtab/`). `send` → `complete` (boucle d'outils, ou `completeWithCopilotCli`) ; `askConfirmation` (cartes de validation, `trustedSites` en mémoire, `notifyAsk` si la carte n'est pas visible) ; demandes des autres pages par `chrome.storage.session.pending` (`askPanel` de `lib/panel.js`, `windowId`/`tabId` facultatifs). Précisions pendant la réponse : `queuePrecision` / `takePrecisions` (`precision: true`). Étapes `addStep` / `finishStep` (texte = ancien format, ou `{ text, detail, state, tech }`). Champs facultatifs des messages, sans migration : `took`, `waited`, `tokens`, `premium`, `compact`, `archived`, `color` (conversation : nom de `CONV_COLORS`, absent/null = violet ; `applyConvColor` pose `--accent`/`--accent-soft`/`--user` et teinte l'icône d'onglet `tintedIcon`, test `e2e/conv-color.js`). `/compact` : `modelMessages` n'envoie que ce qui suit le dernier résumé. `icons.js` = **le jeu d'icônes**. Variables des skills : `askSkillEnv` (carte avant l'envoi, mode CLI, `envCheck` de l'hôte) et `skillEnvOptions` (`env` saisies dans Mia + `envNames` déclarés, passés au `start` de l'hôte ; `agentEnv`/`loginShellEnv` de `native/` : ordinateur, puis shell de connexion, puis Mia ; tests `unit/skill-env.mjs`, `e2e/skill-env.js`). `dictate.js` : dictée (micro via `mic.html`). `fitTopbar` : icônes de l'en-tête repliées dans `#btn-more`. **Modèle par fonction** : `taskModels.<cr|todo>[fournisseur]` (`taskModel()`, `lib/storage.js`, vide = comme le chat) ; `turnModel` choisit le modèle d'un échange, `conv.model`/`conv.modelProvider` (facultatifs) fixent celui d'une conversation de comptes rendus et `syncModelPicker` l'affiche dans le sélecteur. CLI : pool de liaisons ACP par jeu d'options (`getAcp`, `ACP_MAX` = 2, la moins récente inoccupée refermée), `acpSessions` = `{ client, id }` ; un échange sur une autre liaison ouvre une session neuve avec l'historique. Tests : `e2e/task-models.js`, `e2e/copilot-cli.js` (« modèle par fonction »). |
| `options/` | Réglages en onglets ; une carte `.svc` par fonction (corps masqué tant que l'interrupteur est décoché) ; `.hint` repliés derrière « i » (fin de `options.js`) ; recherche dans les réglages `options/search.js` (blocs = enfants des onglets, conteneurs sans rôle parcourus ; surlignage par `CSS.highlights`, test `e2e/settings-search.js`). Défaut du fournisseur `copilot-cli` ; l'ancien « copilot » est migré à la lecture par `withProvider`. Variables des skills : `renderSkillEnv` (liste, `saveSkillEnv` remplace `settings.skillEnv` en entier). Renommer un skill perso (`#skill-id`) : la liste `customSkills` est synchronisée en entier, l'ancien `skills/<id>/` disparaît donc de mia-data sans tombstone ; figé si `source` (catalogue) ou id d'un intégré ; `publish.<cible>.skill` suit (test `e2e/skills-edit.js`). |
| `lib/teamsspeaker.js` | « Qui parle » d'après l'onglet Teams (expérimental `teamsSpeaker`) : sonde injectée dans tous les cadres toutes les 400 ms (`watchTeams`), nom rattaché aux participants (`resolveTeamsName`) ; l'enregistreur appelle `changeSpeaker(nom, 'teams')`, le passage porte `teams: true` et garde ce nom à la transcription (la voix ne le remplace pas). Interrupteur `#rec-teams-on` de l'enregistreur : `startTeamsWatch` / `stopTeamsWatch` en cours de réunion. |
| `todo/`, `record/`, `changelog/`, `welcome/` | Module to-do ; enregistreur de réunion (`?title=&people=&embed=1`) ; page des nouveautés (`CHANGELOG.md`) ; assistant de premier lancement (synchro d'abord, puis modèle et modules ; `onboarding.done`). |
| `dashboard/` + `lib/dashboard.js` | Tableau de bord expérimental : agenda (source `dashboard.source` m365 / workiq / google / outlook, `auto` essaie dans l'ordre), semaine `?day=`, fiches de préparation (`ensurePrep`, `prepareMeeting`). Caches : `dashboardAgenda` (jour), `dashboardAgendaDays` (± 8 jours), `dashboardPreps`, `dashboardSeen`. Onglet Outlook : `weekView`, `eventLabels`, `readOutlookAttendees` ; `attendeesUnknown` / `attendeesRead` facultatifs. Tâches de fond : `readOnlyPermission` (lectures seulement). |
| `tabbar/`, `content/`, `viewer/` | Barre d'onglets verticale ; bulle sur la sélection ; pages web créées par le chat (`create_web_page` / `update_web_page`, stockage `pages` ≤ 100, synchronisé, images intégrées par `lib/pageimages.js`, `external` facultatif = réseau autorisé dans `sandbox.html`). `sites/` du dépôt GitHub : ancien format, dans `MANAGED` pour être supprimé. |
| `lib/storage.js` | Réglages (`DEFAULT_SETTINGS` fusionnés), conversations (écritures sérialisées `serialConv`), mémoire, skills perso. **Modules** `feature()` / `diaBase()` / `withFeatures()` ; **services** `serviceOn()` / `withServices()` ; `cliConnector` (connecteur CLI utilisable : pas dans `mcpOff`, connecté dans `mcpSeen` = clé locale `cliMcp`). Migrations à la lecture, jamais au démarrage. |
| `lib/confluencewidth.js` | Largeur d'une page Confluence mise à jour par un connecteur MCP (mode CLI) : `widthGuard` lit `content-appearance-published` à l'annonce de l'appel (`UPDATE_PAGE`, `pageIdOf`), la rétablit (publiée et brouillon) une fois l'appel réussi ; service Confluence de Mia requis. Branché dans `completeWithCopilotCli` (sidepanel). Test : `e2e/copilot-cli.js` (`MAJ_PAGE`). |
| `lib/tools.js` | **Tous les outils du modèle** et leurs garde-fous (`confirm` avec aperçu `show:`, éventuellement fonction des arguments). `getToolkit` filtre selon modules et services. Le plus gros fichier. |
| `lib/config.js` (version) | `versionLabel` : version du manifeste à trois nombres pour une release, quatre entre deux releases (4ᵉ = build monté à chaque changement) affichée « 2.0.0 · build 3 » (réglages, enregistreur, nouveautés) ou « 2.0.0+3 » (en-tête pleine page) ; la page des nouveautés met alors en avant `## Prochaine version`. |
| `lib/prompt.js` | Prompt système : socle façon Dia (`buildDiaPrompt`) sans module, sinon consignes selon les outils présents ; `boardCapture` (capture d'un tableau blanc Confluence). |
| `lib/providers.js`, `lib/acp.js`, `lib/endpoints.js` | Modèles : Copilot, Anthropic, GitHub Models, compatible OpenAI (préréglages des services gratuits dans `endpoints.js` : déduits de `custom.baseUrl`, rien de stocké en plus ; changer de service efface la clé ; modèles gratuits triés en tête), agent local par ACP (CLI Copilot ou Claude Code). `acp.js` : `AcpClient`, `acpOneShot` (relance une fois si « Connected Connectors could not be loaded »), `mcpReadOnly` (lectures MCP `kind: "read"` acceptées d'office), `cliTrust` (clés « autoriser pour cette conversation », test `unit/cli-trust.mjs`), `listMcpServers` (commande `/mcp`, ou `claude mcp list` par l'hôte), `claudeSessionOptions` (`mcpOff` → `disallowedTools`), modèles `cliModels` (`fetchCliModels`), `claudeUsage` (forfait Claude par `/usage`). |
| `lib/usage.js` | Jauge (`settings.usage.meter`) : `contextUsage` (exact par `conv.cliContext` en CLI, sinon tokens rapportés ou estimation), `copilotQuota` (API `copilot_internal/user`, sinon facturation ; cache `copilotQuota` 10 min ; jeton `usage.githubToken` dans `SECRET_PATHS`), `parseClaudeUsage` (Markdown de `/usage` de l'adaptateur Claude Code ; cache `claudeQuota` 5 min ; API marquée expérimentale par Anthropic, vérifiée avec l'adaptateur 0.115). Affichage : `fillMeterPop`. |
| `lib/skills.js`, `lib/host.js` | Skills intégrés (`needs` = module, `docs` = service de documents), perso (modifier un intégré = perso du même `id`), installés d'un catalogue (`source`). `hostRequest` (`lib/host.js`) : échange avec l'hôte natif. L'ancien dépôt de skills (`settings.skillsRepo.dir`, cache `repoSkills`) est migré par `migrateSkillsRepo` (`lib/catalog.js`, à l'ouverture du panneau et des réglages : catalogue + skills installés, opération `legacy-skills` de l'hôte, en lecture seule) ; son cache reste proposé en attendant. `todoSources` : sources de /todo annoncées et seules permises (les connecteurs CLI valent pour tout l'ordinateur). |
| `lib/todos.js` | To-do : rappel du nouvel onglet : `reminders` (choix et ordre) affiché par `newTabTodos` de `sidepanel/sidepanel.js` (réglage `newTabTodos`, ajusté à la place libre, recalculé au redimensionnement et à chaque changement de `todos`) ; priorité : champ facultatif `priority` ('high' | 'low', absent = normale ; `PRIORITIES` / `priorityOf` / `priorityRank`), tri dans chaque section, outils `todo_add` / `todo_update` ; réunions → `recorded_meeting_actions` (`lib/tools.js`) : `actionPassages` (`lib/crdocs.js`, sans modèle) puis `cleanActions` (modèle `cr`, `readOnlyAsk` avec `noTools`, UN appel par lot de 8 réunions, réponse découpée par « ## id »), champ facultatif `todoScanned` sur la réunion (synchronisé avec elle) ; épingler : champ facultatif `pinned` (horodatage, `pinTodo` / `isPinned`, retiré quand la tâche est faite, section « Épinglées » de la page et de `todo.md`) ; « Corriger… » de la page (`todo/todo.js`) → `pending.quotes` [{ text, todoId }] → citation `todoId` dans le chat (`quotesBlock`), corrigée par `todo_update` ; `clearTodos` (`deleted` + `cleared`), `restoreCleared`, `renderTodosMarkdown` (`todo.md` du dépôt GitHub), « en cours » = champ `doing` (horodatage, absent = non ; `startTodo` / `stopTodo`, effacé quand la tâche est cochée), « Traiter avec Mia » (`treatPrompt`). Tests : `e2e/todo-sources.js`, `e2e/todo-worktabs.js`, `e2e/todo-treat.js`. |
| `lib/splitview.js` | Écran partagé (`experimental.splitView`) : `openBeside(url)` ouvre à côté de l'onglet Mia en pleine page (`tabs.create({ splitWithTabId })`, Chrome 155+) ou remplace l'autre côté s'il a été ouvert par Mia (`miaSplitTabs` en session) ; sinon nouvel onglet. Utilisé par `open_tab`, les pages générées et la page to-do. Test `e2e/split-view.js`. |
| `lib/worktabs.js` | Onglets Teams/Outlook ouverts en arrière-plan (`ensureWorkTab`, réglage `todoTabs`, absent = vrai) : d'avance par /todo seulement sans M365 ni Work IQ, sinon à la demande par `runInWorkTab` (`lib/context.js`) ; ceux de Mia sont rangés dans un groupe nommé d'après la tâche (`groupWorkTab`, titre posé par `setWorkTabsTitle` dans `complete`, permission `tabGroups`) et refermés en fin de réponse (`closeOpenedWorkTabs`, sauf un onglet encore sur la page de connexion), connexion demandée → `showTab` bascule sur l'onglet. Le tableau de bord (`outlookTab`, `lib/dashboard.js`) fait de même pour son onglet Outlook (groupe « Mia · Agenda »). Page de connexion Microsoft → `waitForLogin` (panneau) : carte qui attend la connexion (`waitWorkTab`), « C'est bon », « Ignorer » ou un message tapé (`conv.loginWait`). |
| `lib/context.js`, `lib/m365.js`, `lib/m365session.js` | Lecture des onglets (cadres compris), recherche dans une appli ouverte, fil Activité Teams ; Graph par une appli Entra, sinon par la session d'un onglet. |
| `lib/publish.js` | Publication d'un compte rendu (Confluence par Mia ou le connecteur Atlassian, Notion par le connecteur). Lien publié : `crUrl` facultatif de `recMeetings` (`publishedUrl`). `crValidateCard`, `conv.crApproved` / `crAutoApprove`. Les anciennes séries (`conv.crBatch`, conversations `cr-<id>`) ne se créent plus mais sont toujours relues par `meetingConv` / `meetingMessages`. Réunions et CR : outils toujours actifs `recorded_meetings_search` (passages, `passages()` de `lib/crdocs.js`), `recorded_meeting_excerpt`, `cr_save`, `cr_read` ; (`CRS` de `lib/tools.js`, test `e2e/cr-internal.js`). Fin de transcription : `afterTranscript(settings)` = `publish.after` ('ask' par défaut | 'none' | 'auto' ; absent → l'ancien `publish.auto` vaut 'auto'), lu par `maybeAutoPublish` (recorder) : 'ask' pose `crAsk` sur la réunion (carte `askCard`, repère « CR ? », notification `notifyAsk` d'identifiant `crAskId` traitée dans `background.js` par `answerCrAsk` + `publishPending`), 'auto' → `pending.crAutoApprove`, la conversation reçoit `crAutoApprove`, `crAfterReply` valide d'office un brouillon montré. Chat sur une réunion précise : `meetingAttachment` (transcription corrigée par le lexique, avec `(id …)`) partagé par `discussPending` (bouton « Discuter de cette réunion » de l'enregistreur, conversation `reunion-<id>` (`discussConvId`), rouverte si elle existe, sinon nouvelle sans envoi) et les mentions `@` `{ meetingId }` du panneau (`mentionedMeetings`), test `e2e/discuss-meeting.js`. |
| `lib/people.js`, `lib/directory.js` | Annuaire = `recSettings.nicknames` (« Nom complet = nom affiché ») : `nameKey` / `sameName` (comparer des personnes sans ordre, casse ni accents : à utiliser partout), `voiceKey`, `voiceCandidates`, `linkVoices` / `autoLink` (migration des voix sous un prénom, écrite seulement s'il y a à migrer, jamais au démarrage), `importPeople`. Voix de tous (`recSettings.voicesAll`, vrai) : `identify(…, { strict })`. Test : `e2e/rec-voices-all.js`. |
| `lib/lexicon.js` | Lexique de transcription (`settings.transcription.lexicon` { enabled, entries: [{ term, variants }] }, synchronisé avec les réglages). `compileLexicon`/`applyLexicon` : regex unique, variantes les plus longues d'abord, frontières de mot Unicode. Appliqué à l'écriture dans le recorder (`seg.raw` garde le texte du moteur) et à la lecture dans `lib/tools.js` (`correctMeeting` : transcription, extrait, recherche) pour les anciennes. Pas de flou. Apprentissage : `learnVariants` (diff par mots entre l'ancien et le nouveau texte, 1 à 4 mots de chaque côté) → barre « Ajouter au lexique » (`proposeLexicon`, recorder) après correction d'une prise de parole (`editSegment`, crayon, texte du moteur gardé dans `raw`). Attention : dans le recorder `state.settings` = recSettings, les réglages de Mia sont `state.mia`. Comparaison de moteurs : `tests/tools/asr-eval.mjs` (WER + rappel des termes du lexique, avec et sans lexique ; procédure dans le README). Piste non réalisée : guider le moteur lui-même (Whisper `prompt` via faster-whisper, sherpa-onnx hotwords) — onnx-asr n'a pas d'amorçage par vocabulaire ; à ne tenter que si le lexique ne suffit pas. |
| `lib/directory.js` (annuaire dans `recSettings.nicknames`, synchronisé avec le dépôt GitHub : liste `people` (`people/person-<clé>.json`), pont `peopleToSync`/`peopleFromSync` dans `githubSync`, dates déduites du cliché `peopleSnapshot` de la synchro précédente (sans cliché : dépôt prioritaire), suppressions par tombstone `person-<clé>` ; l'export/import manuel des voix l'emporte aussi via `exportVoicesWithPeople` / `importVoicesWithPeople`), `lib/asrcombos.js`, `lib/transcribe.js`, `lib/voices.js` | Modèle + langue de transcription, transcription, empreintes vocales. |
| `lib/sync.js`, `lib/githubsync.js` | Synchro : dépôt GitHub seul (`syncProvider` : none / github ; Google Drive et Dropbox retirés en 1.147, les anciennes valeurs stockées se lisent « github si configuré, sinon none » et `syncProvider()` supprime leurs jetons `googleAuth`/`dropboxAuth`). Un commit par synchro, **toujours fait par le service worker** (pages : `requestSync` → message `mia:sync-now`, une seule synchro à la fois dans le profil) ; dépôt modifié entre lecture et écriture → jusqu'à 4 essais espacés (`Conflict`) ; skills en `skills/<id>/SKILL.md` + `skillOrder` (sans lui = ancien format dans `state.json`), un SKILL.md modifié sur GitHub gagne ; « première synchro » (`mergeState` `first`) = le service gagne. Applications locales : `apps/<id>/…` du dépôt ↔ dossier des apps par l'hôte (`appsOp` `files`/`get`/`put`), plan fichier par fichier à trois états (`planAppsSync`, base = `githubSyncCache.apps`, liée au dossier), l'ordinateur gagne en cas de conflit ; erreur d'hôte → `appsError`, le reste passe. Chats inactifs : `sync.github.chatDays` (défaut 60, 0 = jamais ; `extras.chatDays`) → `mergeState` n'envoie pas les chats plus vieux que ça (la copie déjà au dépôt est gardée telle quelle, sans date = jamais écarté). Taille : `githubSyncStatus.size` {total, groups par dossier, repoKb = `info.size` GitHub} affichée sous les réglages. Transcriptions de l'enregistreur : `recMeetings` ↔ `meetings/<id>.json` (`recToSync` / `splitMeetings`, marqueur `rec`, seulement `status: 'done'`, option `sync.github.transcripts` cochée par défaut ; l'ancienne clé `meetings` n'est pas touchée) ; `updatedAt` posé par `persist()` du recorder départage deux copies, suppressions par tombstone, `followMeetings` reprend les réunions reçues dans la page ouverte ; `githubSyncStatus.recSynced` (id → `recStamp`) alimente la coche « sauvegardée » de la liste de l'enregistreur (`backedUp`). CR internes : `crDocs` ↔ `crs/<id>.json` + `crs/<id>.md` (export seul, `EXPORT_ONLY`), `lib/crdocs.js`. Corrections du chat sur une réunion enregistrée : `transcript_fix` (lexique `transcription.lexicon`, `addToLexicon`) et `meeting_note` (`recMeetings[].notes` = [{ text, at }], facultatif, `updatedAt` posé pour l'enregistreur ouvert et la synchro ; `notesText` de `record/text.js` les joint à `fullText`, `searchCrs` les cherche et les affiche ; zone « Précisions » de l'enregistreur : `renderNotes`, rafraîchie par `followMeetings`). Cadre « Installation et réglages » : clé locale `recEngineOk` (propre à l'ordinateur, non synchronisée), posée par `startTranscriber` au démarrage du moteur (vrai / faux) ; absent ou faux → cadre affiché (`showEngineState`). Liste de l'enregistreur : une journée (`state.day`, null = aujourd'hui suivi), `renderDayNav` / `goToDay`, mini-calendrier `renderCalendar` (jours sans réunion désactivés), réunions d'autres jours non transcrites (`waiting`) dans `#meetings-waiting` ; `showMeeting` passe à la journée de la réunion ouverte (test `e2e/rec-days.js`) ; `cr_save` seulement sur demande, `cr_delete` (confirmation, `removeCrDoc` + tombstone). Sujets suivis : `topics` ↔ `topics/<id>.json` + `.md` (`lib/topicsdata.js` pur, `lib/topics.js`, page `topics/`). |
| `lib/requestlog.js` | Requête envoyée au modèle (expérimental `requestView`) : `complete()` de sidepanel garde à la fin `messages` + outils (API) ou `msg.cliSent` (préambule ACP + message, posé par `cliTurn`), plus les étapes ; clé locale `requestLogs` (30 dernières, textes coupés à 60 000 caractères, **hors synchro** : pas dans `LOCAL_KEYS`) ; la réponse porte `reqId` (absent = rien de gardé). Vue : `showSentRequest` (overlay `#sent-view`), ouverte par le bouton des tokens, avec l'usage du message (`msg.tokens`). Convention des tokens : `input` = tout ce que lit le modèle, cache compris (`cached` lu, `written` écrit, en détail) ; Claude Code par ACP suit Anthropic (`inputTokens` hors cache) et `acpUsage` (`lib/acp.js`) l'ajoute, Copilot CLI l'inclut déjà (repéré par `totalTokens`). |
| `lib/meetask.js`, `lib/voice.js` | Questions à Mia en réunion (expérimental `meetingAsk`, case `#opt-ask` de l'enregistreur, plus dans les réglages : `parseAsk`, réponse par `voiceReply`) ; voix de Mia (`settings.speech` : système, Piper ou Kokoro par `native/mia-speak.py`, voix dans `~/.cache/mia/voix`). Tests : `unit/meetask.mjs`, `e2e/meeting-ask.js`, `e2e/speech-neural.js`. |
| `lib/routines.js` | Routines planifiées (expérimental, clé locale `routines` non synchronisée, `normalize`). `executeRoutine` : outils `READ_ONLY`, toute autorisation de la CLI refusée ; résultat dans la conversation `routine-<id>`. Tests : `unit/routines.mjs`, `e2e/routines.js`. |
| `lib/watch.js` | Surveiller une page (expérimental, clé locale `watches`) : `readWatched` (API Jira/GitLab, sinon onglet muet), `lineDiff`, modèle appelé seulement s'il y a une différence. Tests : `unit/watch.mjs`, `e2e/watch.js`. |
| `lib/apps.js` | Applications locales (expérimental `apps`), dossier vide = automatique `~/.mia/applications/<propriétaire>-<dépôt>` (`appsDir`, un par dépôt car l'hôte est commun aux profils Chrome ; anciens défauts migrés à la lecture par `withApps`, apps de l'ancien `mia-data/apps` recopiées une fois par l'hôte) : `create_app` / `update_app` → hôte `appsOp` ; un appel d'outil MCP abandonné par l'agent (connexion HTTP fermée ou `notifications/cancelled`) est annulé par l'hôte (`cancelCall` → `mcpCancel`), ce qui retire la carte de validation (`AcpClient.callAborts`, `onToolCall(…, { signal })`) ; l'hôte lance l'agent avec `MCP_TOOL_TIMEOUT` = 30 min (Claude Code abandonnait au bout de 60 s ; équivalent pour la CLI Copilot à vérifier) (`update_app` : `edits` = remplacements ciblés appliqués par `resolveAppEdits`, vérifiés avant la carte par `check` de l'outil → `toolkit.check`, refus renvoyé au modèle sans carte) (`app.json` écrit par l'hôte, empreinte sha256 dans `apps.approved`, `''` = retirée) ; app `static` servie par l'hôte (`--serve-static`), qui accepte aussi `PUT` / `DELETE` de `data/*.json` (`appDataWrite` : Host et Origin `localhost|127.0.0.1:<port>` de l'app, corps JSON de 500 Ko au plus, écriture atomique par fichier caché) → synchronisés avec `apps/<id>/data/` comme tout le dossier ; quitter ou fermer l'onglet d'une app (ports 4800-4999, `appTabs` en session) déclenche `mia-sync-soon` (`background.js`) ; deux ordinateurs qui modifient le même fichier entre deux synchros : l'ordinateur qui synchronise l'emporte (`planAppsSync`) ; un hôte installé avant cette version répond 405 aux écritures (réinstaller les outils) ; état dans `~/.mia/apps/<id>.pid|.log`. L'extension n'envoie jamais de commande. Tests : `unit/apps-host.mjs`, `unit/app-data.mjs`, `e2e/apps.js`, `e2e/app-data.js`. |
| `viewer/skillsheet.*` | Fiche d'un skill (`openSkillSheet` : aperçu Markdown ↔ source SKILL.md numérotée et colorée par `highlight`, ⓘ, ⋯) et `skillCard` (aussi dans la fiche du catalogue, `openDetailDialog`) ; `lineEditor` : numéros de ligne autour du textarea des consignes (miroir caché, de hauteur nulle, pour mesurer les lignes repliées) et coloration pendant la saisie (couche `.sk-hl` peinte par `highlight` sous le textarea au texte transparent ; pas de gras dans la couche, il décalerait le curseur), bascule aperçu. Réglages : `viewSkill`, et le formulaire `.skill-form` déplacé dans une fenêtre pendant `editSkill` (revient sous la liste à la fermeture) ; `#memory/skill=<id>` ouvre l'éditeur (bouton Modifier de la fiche dans le panneau). Panneau : œil dans le menu `/` (`showSkillSheet`). Test `e2e/skill-sheet.js`. |
| `lib/catalog.js`, `lib/catalogdata.js`, `viewer/catalog.*`, `viewer/share.*` | **Partage par catalogues** (activé par défaut, `settings.share` = { enabled, role, catalogs: [{ id, name, url, forge }] }, synchronisé). Un catalogue = un dépôt git GitHub / GitLab cloné par l'hôte dans `~/.mia/catalogues/<id>` (`catalogOp` de `native/mia-host.mjs` : `sync` remet le clone sur la branche principale, `list`, `get` à une révision, `history`, `diff`, `publish` sur une branche `mia/…`, ou sur la principale si dépôt vide ou `mia-catalog.json` `publish: "direct"` (refus de la forge : repli sur la branche, `directRefused`) ; `rename` d'un skill (`git mv` vers `skills/<to>`, `mia-renamed-from` ajouté au SKILL.md, même envoi que `publish` par `commitAndPush` ; `renameInCatalog` côté extension, déclenché par le champ « / » des réglages ; `catalogView` retrouve une copie par `renamedFrom` et pointe `source.item` sur le nouvel id, `installItem` renomme la copie si l'id est libre ; test `e2e/catalog-rename.js`) ; `configure` écrit ce mode sur la principale ; `forget`). Format : `skills/<id>/SKILL.md` (l'ancien `.github/skills/<id>` est lu, suivi dans l'historique — `historyPaths` — et déplacé dans `skills/` au repartage ; `mia-version`, `mia-roles`, `mia-tags`, `mia-requires`, `mia-forked-from`), `pages/<id>/page.json`+`page.html` (`recipe`, `tags`), `mia-catalog.json` (`roles`, `tags` proposés) ; pour tout élément `README.md` (descriptif) et `screenshots/` (captures, seul binaire accepté par `publish`, en base64 ; lues par l'opération `media`), hors du contenu et de son empreinte (`isExtraFile`), jamais installés, `apps/<id>/app.json`+fichiers (jamais d'`url`). Pur et testé dans Node (`catalogdata.js`) : `toFiles`/`fromFiles`, `canonical` (empreinte du contenu), `itemState`, `prUrl` (compare GitHub / merge request GitLab), `privacyFindings`, `planMerge`, fichier `.mia`. Copie installée = skill perso (`source` dans le `SKILL.md` de mia-data : `mia-source`), page (`source`, `recipe`) ou app (`source` dans `app.json`, gardé par `writeApp` de l'hôte) ; `source` = { catalog, item, type, tree (arbre git du dossier = détection d'une nouvelle version, numéro facultatif), commit (départ du changelog), hash (contenu du catalogue à cette version), pinned, ignore, pending }. Cache local `catalogCache` (liste, non synchronisé), `catalogSummaries` (résumés de changelog par le modèle). Fusion : `mergeWithMia` (base = fichiers à `source.commit`). Métiers, tags, descriptif et captures non précisés au partage : ceux du catalogue gardés (`withCatalogMeta` ; le dossier de l'élément est réécrit à chaque partage). Fiche d'un élément : `openDetailDialog` (`viewer/share.js`, aperçu de page par `sandbox.html`). Outils du chat `catalog_search`, `catalog_install`, `catalog_share` (cartes de validation) avec au moins un catalogue. Tests : `unit/catalog.mjs`, `unit/catalog-host.mjs`, `e2e/catalog.js`. |
| `lib/selfimprove.js` | Auto-amélioration (expérimental, **mode dev seulement**, CLI seulement) : `addDirs` + `shellWrite` pour la CLI, consigne en fin de prompt ; dossier détecté par l'hôte (`selfDirOp`). Tests : `unit/selfimprove.mjs`, `e2e/self-improve.js`. |
| `lib/pageactions.js` | Actions dans les pages (expérimental) : `page_elements` (`data-mia-ref`, cadres compris), `page_click` (validé, « faire confiance » par site et par conversation), `page_fill` (jamais de mot de passe)… |
| `lib/grammar.js` + `content/grammar.js` | Correcteur pendant la saisie (expérimental, LanguageTool) : calque `mia-grammar` en shadow DOM, remplacement par `execCommand('insertText')` limité aux caractères changés. Tests : `unit/grammar.mjs`, `e2e/grammar.js`. |
| `lib/todos.js` (conversation d'origine) | Tâche « Chat Mia » : champ facultatif `convId` (outil `todo_add` via `ctx.excludeConvId`, `/tache` du panneau) ; `todoConv` le résout, avec repli sur le titre unique pour les tâches plus anciennes ; lien « Ouvrir la conversation » de `todo/todo.js` (`askPanel({ convId })`). |
| `lib/pagetranslate.js` | Traduction de la page en place (expérimental, `experimental.pageTranslate`, langue `translate.lang`) : bouton `btn-translate` du panneau ou clic droit `mia-translate` → message `mia:translate-page` → `translateTab` dans le service worker (lots de ~3 000 caractères, 3 en parallèle, `chatStream`). Côté page, `pageTranslateStep` : blocs = premier ancêtre non « inline » des textes, éléments en ligne en `<tN>` (l'élément d'origine est réutilisé : écouteurs gardés), éléments à garder en `<kN/>` ; original gardé pour la bascule ; bandeau en shadow DOM. Test `e2e/page-translate.js`. |
| `lib/fullshot.js` | Capture de la page entière (expérimental, `experimental.fullShot`, bouton Capture du panneau) : défilement de la fenêtre ou du plus grand conteneur défilant, éléments fixes masqués après le premier écran, une image par tranche de 3 écrans, 12 écrans au plus. Test : `e2e/full-shot.js`. |
| `lib/switcher.js` | Sélecteur d'onglets (expérimental, ⌥ Tab / Alt+Q) : ordre récent et miniatures en session ; `content/switcher.js` + `switcher/switcher.html`. Test : `e2e/tab-switcher.js`. |
| `lib/websearch.js` | `web_search` / `web_read` (réglage `webSearch`, absent = vrai) par un onglet en arrière-plan ; `blocked` repère consentement et anti-robot. |
| `lib/teamsfiles.js` | Fichiers PDF / Word de la conversation Teams ouverte (`tab_teams_files`) : repérés dans la page, téléchargés par les cookies puis, à défaut, depuis un onglet SharePoint caché (SSO). Test : `e2e/teams-files.js`. |
| `lib/pdf.js` | Texte d'un PDF joint, sans dépendance (Flate seulement, refuse chiffrés et scannés). Tests : `unit/pdf.mjs`, `e2e/chat-pdf.js`. |
| `lib/favorites.js`, `lib/mcpsuggest.js` | favoris rapides (`favorites`, synchronisés dans `favorites.json` par `mergeFavorites` de `lib/sync.js` : fusion par favori, `tombstones` à la suppression ; favoris Chrome filtrés par `chromeFolders`) ; favoris automatiques (`favorites.auto` : raccourcis appris dans la clé synchronisée `shortcuts`, section de `lib/sync.js` en dernier écrit gagnant, et pages au `typedCount` ≥ 2 dans l'historique, lues au plus une fois par minute ; une page choisie une fois dans l'autocomplétion de Chrome compte comme tapée) ; suggestion du connecteur MCP du site visité (`MCP_CATALOG`, `mcpSuggestHidden`). |
| `native/` | Hôte natif Node, sans shell : pont ACP (CLI Copilot, ou `claude-agent-acp` pour Claude Code), serveur MCP des outils de Mia, transcription (Python, Parakeet), git (`skills`, `repo` : identifiants git de la machine), apps. macOS : lancé par launchd (`com.mia.host`), Chrome ne lance que `mia-relay.mjs` (quarantaine Gatekeeper) ; son environnement n'a ni `GH_TOKEN` ni le PATH du terminal. `platform.mjs` : différences entre systèmes (test `unit/platform.mjs`). Windows : `install.ps1`, workflow `windows.yml`. |
| `release/` | `build.sh` : zip distribué (`DEV_COPY` à false ; `key` déjà dans le manifeste du dépôt, identifiant `RELEASE_ID` partout ; `native/migrate-id.mjs` migre une ancienne copie à identifiant tiré du chemin ; dépôt des releases injecté par `MIA_RELEASE_REPO`). `installer/` : outils de Mia pour macOS (`.pkg`), Linux (`.run`), Windows (Inno Setup, non signé), cœur commun `install-tools.sh` (`--engine copilot,claude`) ; transcription facultative (Python 3.12 géré par uv, `UV_PYTHON_PREFERENCE=only-managed`, quel que soit le Python du terminal : onnxruntime n'a pas de paquets au-delà de 3.13 ; un `.venv` hors 3.10–3.13 est recréé) : son échec n'arrête pas l'installation (`transcription-erreur.txt` dans le dossier des outils, affiché par le `postinstall` macOS ; Windows : nouvel essai de `install.ps1` sans `-Transcription`, non vérifié sous Windows). `release.yml` : release officielle, à la demande seulement ; publiée dans les releases de ce dépôt ; elle appelle `readme-public.yml`, qui refait sur macOS les captures du README (`docs/*.png`, `tests/tools/readme-shots.js`) et les committe sur `master` ; lançable seul. |

## Jamais vérifié en réel (testé seulement en simulation)

1. **CLI Copilot réelle** : connecteurs MCP (Work IQ, Atlassian, Notion, Google) et « tout autoriser » ; lectures
   acceptées d'office par `kind: "read"` (vérifié avec la CLI 1.0.118 sur `mcp-atlassian` seulement : Work IQ,
   Notion, Google marquent-ils leurs lectures `readOnlyHint` ?) ; hôte natif à mettre à jour (`native/install.sh`) :
   un ancien hôte ajoute encore `--disable-builtin-mcps` et coupe les connecteurs ; liens du registre
   `github.com/mcp/<dépôt>` des suggestions de connecteurs (`lib/mcpsuggest.js`) non vérifiés ;
   carte d'approbation du terminal / de l'écriture ; **reprise de session** (`loadSession`, `session/list`,
   ou lecture de `~/.copilot/session-state/` : `<id>/workspace.yaml` + `events.jsonl`, ou `<id>.jsonl`) ;
   `--no-custom-instructions` désactive-t-il aussi les skills de la CLI ?
2. **Tableau de bord** : agenda via Work IQ et via Google (réponse JSON demandée au modèle), qualité des fiches.
3. **Publication** d'une transcription sur le vrai Confluence (page parente, live doc via Atlassian) et Notion ;
   `/reunions` (CQL `ancestor = …`).
4. **Migration de l'ancien dépôt de skills** sur un vrai clone (adresse SSH/HTTPS d'origin, skills installés).
5. **Microsoft 365 par les onglets** : fil Activité Teams, recherche Outlook, agenda lu dans l'onglet ; l'appli
   Entra « Mia » attend l'approbation de l'administrateur (sans elle, le jeton de session ne voit que l'annuaire).
6. Jira, Confluence, Tempo, GitLab, BigQuery, Datadog réels ;
   transcription et voix réelles.
7. macOS : un téléchargement par `uvx` depuis Mia ne doit porter aucune marque de quarantaine
   (`xattr -lr ~/.copilot/.uv-cache | grep -c quarantine`) ; l'hôte lancé par launchd n'a pas les droits
   d'accès de Chrome (Documents/Bureau peuvent déclencher une demande d'accès pour `node`).
8. Coller une réponse copiée (format mis en forme) dans Teams et Outlook : tableaux, cases ☑/☐, blocs de code.
9. Prénoms seuls de l'enregistreur sur de vrais invités de l'agenda (Work IQ, Google) : formats « Nom, Prénom »,
   « NOM Prénom », adresses e-mail.
10. Dictée du chat dans le vrai panneau latéral : demande d'accès au micro par l'onglet `sidepanel/mic.html`,
    découpage aux pauses (seuils de `sidepanel/dictate.js`) avec Parakeet réel.
11. Raccourcis perdus : Chrome efface les raccourcis d'une extension réinstallée (dossier retiré puis rechargé ; vu le 26/11 et le 30/11) ; un rechargement simple devrait les garder (non vérifié : en test, recharger une extension chargée par la ligne de commande la désactive). `lib/shortcuts.js` les retient (`shortcutsSeen`) et signale les perdus (badge « ! », alerte des réglages).
12. `⌘⇧C` dans le vrai Chrome sur Mac : raccourci attribué après mise à jour de l'extension (sinon le poser dans
    `chrome://extensions/shortcuts`), priorité sur l'inspecteur des DevTools ; le clavier n'atteint pas les commandes en headless.
13. Tokens réels : la CLI Copilot (ACP) renvoie-t-elle `usage` dans la réponse à `session/prompt` ? L'API Copilot
    et Ollama acceptent-ils `stream_options.include_usage` ?
15. Outils de Mia sur un vrai Mac : paquet non signé (Gatekeeper), dialogues `osascript` depuis `postinstall`,
    PATH du shell de connexion, agent launchd, Terminal ouvert pour `copilot login` ; détection « déjà connecté »
    (`logged_in_users` de `~/.copilot/config.json`, format supposé). Linux vérifié en conteneur (Node et CLI
    téléchargés, hôte joint par le zip) ; jamais sur un vrai bureau.
16. Actions dans les pages sur de vrais sites (console Google Cloud : composants Angular, listes dessinées par
    le site, contenu en cadre) : un clic synthétique suffit-il partout ?
17. Jauge d'usage : format réel du rapport de requêtes premium (champs `usageItems`, `grossQuantity`), jeton à
    grain fin « Plan » accepté ou non ; tokens rapportés par la CLI Copilot.
18. **Windows** : outils par `install-tools.ps1` dans Chrome/Edge réel (seul le workflow sur machine neuve est vérifié), connexion `copilot login`, CLI Copilot et Claude Code sous Windows, transcription (`onnx-asr` sous Windows), dépôts de skills (Git for Windows). Avertissement SmartScreen de l'`.exe` non signé (vérifié seulement en installation silencieuse).
19. Correcteur pendant la saisie sur de vrais éditeurs (Teams, Outlook web, Confluence, Jira, Notion, Gmail) :
    position des soulignements, remplacement accepté par l'éditeur ; serveur LanguageTool installé par Homebrew.
20. Surveiller une page sur de vrais sites : PR GitHub et boutiques lues par l'onglet d'arrière-plan (texte
    stable ? bruit filtré par le modèle ?), onglet qui apparaît un instant dans la barre ; résumé avec la CLI
    Copilot depuis le service worker ; notification sur macOS.
21. Routines en réel : CLI Copilot depuis le service worker avec les connecteurs (Work IQ, GitHub pour les PR,
    Google Agenda), demandes d'autorisation de la CLI refusées sans bloquer la lecture ? avec « tout autoriser »,
    seule la consigne empêche une écriture par un connecteur ; brief du jour sur un vrai agenda.
22. Rechargement de Mia (« Recharger Mia » sur l'icône, outil `reload_extension`) : `chrome.runtime.reload()`
    ne se teste pas dans le Chromium de Playwright (l'extension ne revient pas). À vérifier dans Chrome réel :
    Mia revient, badge effacé, menu toujours là après le rechargement (recréé par `onInstalled` « update » ?).
23. Auto-amélioration (`lib/selfimprove.js`) : `--add-dir` de la vraie CLI Copilot, `additionalDirectories` bien
    transmis par l'adaptateur ACP de Claude Code (`_meta.claudeCode.options`), consigne suivie (CLAUDE.md lu, tests,
    commit) ; hôte installé par les outils de Mia (copie sans le code) : détection impossible, dossier à saisir.
24. Questions à Mia en réunion : délai, écho sans casque ; voix Piper/Kokoro : installation automatique des paquets sur Mac et Windows, lecture sans saccade.
25. Applications locales (macOS) : un serveur détaché (propre à l'app ou statique de Mia) survit à la fin de l'hôte lancé par launchd ; app créée depuis le chat en mode Copilot CLI.
26. Tableau de bord, onglet Outlook : libellé du bouton « Afficher l'événement » et lieu d'affichage supposés (lecture des participants).
27. Publication en série avec la CLI : la CLI demande bien l'autorisation pour l'outil de création de page Atlassian / Notion, et la page publiée figure dans sa réponse (passage automatique à la réunion suivante).
28. Recherche web : jamais essayée sur les vrais moteurs, ni avec le moteur de Chrome (`chrome.search.query`).
29. /todo : carte de connexion à Outlook/Teams (page de connexion Microsoft réelle, détection de la connexion faite).
30. `tab_teams_chats` / `tab_outlook_inbox` (`lib/context.js`) : testés sur de fausses pages seulement ; repères supposés de Teams (application Conversation, liste à gauche, panneau des messages) et d'Outlook (dossier Boîte de réception, `listbox`/`option`, onglets Prioritaire/Autres).
31. Largeur Confluence rétablie : nom réel de l'outil et de l'argument d'identifiant (`pageId`…) des connecteurs Atlassian, et écriture des propriétés de contenu par la session du navigateur (non vérifiés en réel).
32. Modèle par fonction en mode CLI : deux CLI Copilot ouvertes en même temps (compte rendu pendant une conversation) — démarrage, connecteurs MCP chargés dans les deux, mémoire.
33. `tab_teams_files` : testé sur une fausse page ; repères supposés des cartes de fichier de Teams (nom en `title`/`aria-label`, adresse en lien ou attribut), adresses de téléchargement SharePoint (`download=1`, `download.aspx`) et passage du SSO dans l'onglet caché non vérifiés en réel.
34. Transcriptions synchronisées et publication automatique : testées avec un faux GitHub et un faux modèle. Non vérifié en réel : ouverture du panneau latéral sans geste de l'utilisateur à la fin d'une transcription (sinon la demande attend dans `chrome.storage.session` et la fenêtre compagne), publication Confluence sans carte avec le vrai connecteur Atlassian ; taille du dépôt après plusieurs mois de transcriptions (pas de rétention pour l'instant).
35. Réunions et CR : outils `recorded_meetings_search` / `cr_*` en mode Copilot CLI (bien exposés ? coût réel en requêtes), rédaction par le chat. Échecs connus avant ce travail : `e2e/skills-viewer.js` et `e2e/todo-collect.js` (timeouts).
36. Suivi de sujets (expérimental) : corrections depuis le chat → outils `topics_list` / `topic_fix` (`lib/tools.js`, groupe `TOPICS`), `fixFiche` de `lib/topics.js` (numéros de la fiche visible), champ facultatif `topic.corrections` redonné au modèle (`<corrections_utilisateur>`). attentes marquées faites → champ facultatif `topic.done` (`markDone` de `lib/topics.js`, `isDone` / `visibleFiche` de `lib/topicsdata.js`, rapprochement par qui + mots de « quoi », oubli après 90 j, liste `<deja_fait>` donnée au modèle). `refreshTopic` (modèle + `readOnlyAsk` de `lib/routines.js`, `READ_ONLY` étendu aux outils de réunions) testé avec un faux modèle seulement ; qualité des fiches avec les vrais connecteurs (Work IQ, Atlassian) et fiabilité du « qui attend qui » tiré des transcriptions non vérifiées ; mise à jour quotidienne du service worker (`runTopics`, `topicsLastRun`, réveil à l'ouverture du navigateur) non observée en réel ; le JSON de la fiche est lu avec tolérance (`parseFiche`), une réponse illisible garde la fiche précédente. Les sources portent un `url` (http(s) ou `mia-meeting:<id>` → `record/recorder.html?meeting=<id>`, voir `sourceHref` dans `topics/topics.js`) : le modèle ne fournit pas toujours le lien, à vérifier en réel.
37. `/todo` et réunions : `recorded_meeting_actions` testé avec un faux modèle ; à vérifier en réel la qualité des actions relevées (oublis, actions des autres), le repérage de l'utilisateur sans nom réglé, et en Copilot CLI la relecture sans outils (`acpOneShot` sans `tools`).
38. Lexique de transcription : testé avec l'hôte factice et des textes écrits à la main ; efficacité réelle sur les erreurs de Parakeet avec accent français (acronymes dits à l'anglaise, termes techniques) non mesurée, gain de la barre d'apprentissage (variantes proposées, faux positifs sur des mots courants) non observé.
40. Traduction de la page (expérimental) : testée avec un faux modèle sur une page statique. À vérifier en réel : qualité et
   respect des balises avec Copilot CLI et Claude, durée sur une longue page, applications qui se redessinent (React,
   Jira, Confluence) et pages en vue scindée.
41. **Qui parle d'après Teams** (expérimental, `lib/teamsspeaker.js`) : la page de Teams web n'est pas documentée ; les
   indices (`data-tid="closed-caption-text"` / `"author"` des sous-titres, aria-label « en train de parler », contour
   `data-tid="voice-level-stream-outline"`, bouton `hangup-main-btn`) sont testés sur une fausse page seulement. À
   vérifier dans une vraie réunion (onglet en arrière-plan compris) ; sinon relever le DOM réel et ajuster la sonde.
39. Capture de la page entière (expérimental) : testée sur des pages simples. À vérifier en réel sur Jira, Confluence et Teams (choix du bon conteneur défilant, listes virtualisées qui déchargent ce qui sort de l'écran, en-têtes collants restés visibles) et la lisibilité des images pour le modèle.
40. Catalogues partagés : testés avec des dépôts locaux seulement. À vérifier en réel : clone et push par SSH et HTTPS (gestionnaire d'identifiants) sur github.com, GitHub Enterprise, gitlab.com et un GitLab d'entreprise ; pages de pull / merge request pré-remplies (titre, branche) ; fusion « squash » ou « rebase » sur la forge (l'élément partagé doit repasser « à jour ») ; hôte natif sous Windows (git dans le PATH de l'hôte) ; durée de lecture d'un gros catalogue (un `git log` par élément).
42. Services gratuits du fournisseur compatible OpenAI (`lib/endpoints.js`) : testés avec un faux OpenRouter seulement. À vérifier en réel avec une vraie clé : Gemini (identifiants `models/…` acceptés au chat, appels d'outils en streaming), Groq, Mistral, OpenRouter `:free` (fiabilité des outils sur les petits modèles) et Ollama (CORS local).
43. Variables d'environnement des skills (`mia-env`) : testées avec un faux shell et un faux agent. À vérifier sur le Mac
    de l'utilisateur : lecture de l'environnement de `$SHELL -ilc` depuis l'hôte lancé par launchd (oh-my-zsh, temps
    de démarrage < 6 s), et variable reçue par les commandes du terminal de la CLI Copilot et de Claude Code. Un hôte
    installé avant cette version ignore `envCheck` et `start.env` : la carte s'affiche mais la variable ne passe pas.
44. Renommer un skill dans son catalogue : testé sur un dépôt git local. À vérifier sur une vraie forge (GitHub, GitLab) :
    page de pull request ouverte, renommage vu comme tel dans la revue, et mise à jour reçue par un collègue.

- Panneau par onglet (chemin `?tab=`) non vérifié en réel : fermeture par la croix suivie par `sidePanel.onClosed` (Chrome 142+ seulement).

- Tableaux blancs Confluence hors CLI : l'API publique ne donne pas leur contenu ; seul le connecteur
  Atlassian (Rovo, `getConfluenceContent` en `svg`) le fait, d'où la consigne de `lib/prompt.js` limitée au
  mode Copilot CLI. Pour un outil direct, repérer dans l'onglet Réseau l'adresse qui charge le tableau, puis
  convertir le SVG (`data-type="sticky"`, `belongs-to` vers la `section`) en Markdown. Le SVG du connecteur
  n'a pas l'auteur des post-it : tableau dessiné dans un `<canvas>` (iframe), aucune requête HTTP ne contient
  le texte (sans doute binaire par la connexion de collaboration). D'où la capture automatique (`boardCapture`
  dans `lib/prompt.js`, appelée par `send`) quand l'onglet actif est un tableau blanc.
- Garder la liste des modèles de la CLI d'un redémarrage de Chrome à l'autre.
- Outils créés par Mia dans un dépôt (`tools/<id>/index.html`) : enregistrer, lister, ouvrir.
- Profils « Travail » / « CSE » cloisonnant dépôts, skills et mémoire ; refuser de publier un compte rendu CSE
  sur une page non restreinte.
- Tests e2e : remplacer l'affichage des vérifications par des assertions (`npm test` deviendrait fiable seul).
- Tests en échec ou instables connus (11/2026, en série comme en parallèle) : `unit/publish.mjs` ('' !== 'confluence'),
  `unit/githubsync.mjs` (« modifié et supprimé à la main sur GitHub : repris », instable), `e2e/meetings-skill.js`
  (`page.fill` dépasse 30 s).
- Tests les plus longs (≈ 2 min, chemin critique de `npm test`) : ceux qui rejouent leur
  audio en temps réel (`dictation`…) ; des enregistrements de test plus courts raccourciraient toute la suite.

### Applications locales pour non-techniciens (feuille de route, 02/12/2026)

Objectif de l'utilisateur, une fois Mia stable : des PM / TPO **non techniques** génèrent des sites locaux
sur mesure (suivi d'équipe, tableaux de bord…) **sans programmation ni terminal**. Point de départ : les
Applications locales de la 1.106.0 (`lib/apps.js`, `appsOp` de l'hôte, section Applications de « Mes pages »),
qui supposent encore quelqu'un capable d'écrire un serveur et de juger une commande. Remplace la piste
« Outils créés par Mia dans un dépôt » ci-dessus. Ordre conseillé : 2 (le serveur statique de Mia en est un début), puis 3 ; le reste ensuite.

1. Créer et retoucher une app depuis le chat : fait (`create_app` / `update_app`). Reste : un aperçu plus lisible
   que le texte des fichiers dans la carte de validation.
2. **Serveur générique fourni par Mia + permissions déclarées**, à la place de « autoriser une commande »
   (`node server.mjs` n'a pas de sens pour un PM, et c'est du code arbitraire). L'hôte sert les fichiers
   statiques de l'app et expose une petite API ; `app.json` déclare des **capacités** montrées en français à
   l'autorisation, façon permissions d'app mobile : « lire l'historique git de ce dossier », « lire les
   tickets Jira du projet X », « lire les fichiers de ce dossier »… Aucun code de l'app ne s'exécute hors du
   navigateur ; plus de dépendance à Node ni de paquets. Garder `start` (mode actuel) pour les développeurs,
   derrière une mention « avancé ». Premier cas de migration : `apps/git-tree` (mia-data) avec une capacité
   « git en lecture ».
3. **Données des outils de l'équipe** : les apps passent par les connecteurs de Mia (session du navigateur
   pour Jira/Confluence, connecteurs MCP de la CLI, agenda du tableau de bord), en lecture seule par défaut,
   jamais de jeton dans l'app. Toute écriture = validation dans Mia, comme pour le chat.
4. **Zéro maintenance** : port attribué automatiquement (pas de conflit entre apps), arrêt des serveurs
   inutilisés, erreurs en français avec « Demander à Mia de corriger » (journal `~/.mia/apps/<id>.log` joint).
5. **Partage dans l'équipe** : fait par les catalogues (`lib/catalog.js`, avec export / import `.mia`) ; l'app est
   réautorisée à l'installation (commande et fichiers montrés). Reste : les capacités déclarées (étape 2).
6. **Parc des PM** : Windows probablement majoritaire (hôte natif encore préliminaire sous Windows),
   installation des outils de Mia sans droits administrateur, note claire pour la DSI (ce qui tourne en
   local, ce qui sort du poste).

À vérifier d'abord en réel (macOS) : un serveur lancé détaché par l'hôte (lui-même lancé par launchd via
`mia-relay.mjs`) survit à la fin de l'hôte.

## Bêta Firefox

Chrome d'abord, Firefox au mieux (usage « au cas où ») : une fonction n'a pas à marcher dans Firefox ; le contrôle
`unit/firefox-lint.mjs` ne bloque pas, et une signature refusée par Mozilla ne bloque pas la release Chrome.

- `sh release/build-firefox.sh` → `dist/Mia-firefox` (manifeste transformé : page d'arrière-plan, `sidebar_action`,
  `gecko.id`, sans `sandbox`/`offscreen`/`favicon`/`native/`). Charger par `about:debugging` → « Ce Firefox » →
  « Charger un module complémentaire temporaire… », ou `npx web-ext run -s dist/Mia-firefox`.
- `lib/firefox.js` : `IS_FIREFOX`, `chrome.sidePanel` simulé sur `browser.sidebarAction` (barre latérale par fenêtre,
  pas par onglet), `showIsolated()` pour les pages générées. `showPanel` (background.js) : sous Firefox, bascule ou
  ouvre la barre latérale dans le geste de l'utilisateur ; hors geste (refus), fenêtre compagne.
- Raccourci d'ouverture : `_execute_sidebar_action` dans le manifeste Firefox (commande native qui bascule la
  barre latérale) ; `isMainCommand` (lib/shortcuts.js) reconnaît les deux noms. Raccourcis Firefox en Alt (⌥M ouvre
  Mia) : Firefox ne laisse pas une extension prendre les siens (⌘E rechercher la sélection, ⌘⇧C inspecteur). La barre latérale s'ouvre à gauche
  par défaut : réglage de Firefox (« Déplacer la barre latérale à droite », ou `sidebar.position_start` à false),
  hors de portée d'une extension. Piège : un module temporaire de même version garde son ancien manifeste
  (cache de démarrage) ; relancer Firefox avec un profil neuf ou après avoir vidé `startupCache`.
- Hôte natif : `native/install.sh` / `install.ps1` déclarent aussi `com.mia.host` pour Firefox (manifeste à
  `allowed_extensions` : `~/Library/Application Support/Mozilla/NativeMessagingHosts`, `~/.mozilla/native-messaging-hosts`,
  registre `HKCU\Software\Mozilla\NativeMessagingHosts`), même lanceur que Chrome (relais launchd sur macOS).
  Vérifié sur macOS : Mia dans Firefox joint l'hôte (`selfDir`).
- Vérifié dans Firefox 158 (pilotage par le protocole de débogage) : installation sans erreur, panneau, réglages,
  accueil, nouvel onglet, Mes pages, tableau de bord, to-do ; page générée affichée.
- Pages générées : Firefox n'a pas de page « sandbox » et applique la règle de sécurité de l'extension à tous ses
  cadres. `showIsolated()` demande à l'hôte (`pages` / `sandbox`) de servir `viewer/sandbox.html` sur
  `http://127.0.0.1:4790/` (serveur détaché `--serve-sandbox`, page relue à chaque requête, en-têtes `x-mia: sandbox`
  et `frame-ancestors moz-extension:`), cadre avec l'attribut `sandbox` : même échange de messages que Chrome,
  scripts compris (vérifié : page, vignettes). Sans hôte : rendu statique, sans scripts. Décision : servir par
  l'hôte plutôt qu'une page hébergée en ligne (rien ne dépend d'un site).
- Pages internes : Firefox refuse d'ouvrir `chrome://` comme `about:addons` depuis une extension. « Modifier les
  raccourcis » appelle `browser.commands.openShortcutSettings()` (vérifié), « recharger Mia » `runtime.reload()`.
  Nouvel onglet : Firefox refuse aussi `about:newtab` / `about:home` ; la version Firefox ne remplace donc pas le
  nouvel onglet (`chrome_url_overrides` retiré au build) : background.js remplace `about:newtab` par Mia quand le
  réglage « Mia dans chaque nouvel onglet » est coché ; décoché, la page de Firefox reste. Onglet tout juste ouvert
  (⌘T) : remplacé par un onglet Mia créé à sa place (`tabs.create` + `remove`), car un onglet redirigé garde le focus
  dans la barre d'adresse ; l'onglet retiré, vide, n'entre pas dans les onglets récemment fermés (vérifié, Firefox 162).
- Autres différences : pas d'icônes de sites dans les suggestions (pas de `/_favicon/`) ; copie d'adresse sans
  document offscreen.
- Installation durable : signature « non listée » de Mozilla (`release/sign-firefox.sh`, `web-ext sign --channel
  unlisted`) → `.xpi` signé, gardé par Firefox, et `updates.json` (le manifeste pointe `update_url` vers la dernière
  release : mises à jour automatiques). Action « Release officielle » : job `firefox`, sauté sans les secrets
  `AMO_JWT_ISSUER` / `AMO_JWT_SECRET` (clé d'API d'un compte développeur addons.mozilla.org, au nom du mainteneur).
  Essai hors release : `.github/workflows/firefox-sign.yml` (étiquette `firefox-essai-*`, version x.y.z.<n° d'exécution>,
  artefact `.xpi`). Signature acceptée par Mozilla (essai 2.1.0.3, 20/12/2026) ; mises à jour automatiques actives à partir de la première release qui joint `updates.json`.
  Le module temporaire (about:debugging) disparaît au redémarrage : réservé au développement.
- Recherche web : Google sert à Firefox des liens opaques relatifs (`/goto?url=<code>`, sans l'adresse réelle) ;
  `resultLinks` (lib/websearch.js) les garde (titre + domaine de `<cite>`), `web_read` suit la redirection.
- Icônes d'onglet : Firefox n'affiche pas l'icône de l'extension sur ses pages ; chaque page ouverte en onglet
  déclare `<link rel="icon">`.
- Pas encore vérifié : ouverture de la barre latérale par le bouton et le raccourci (geste de l'utilisateur ;
  ⌘E est déjà un raccourci de Firefox), installateurs Linux et Windows pour Firefox, agent local et transcription
  depuis Firefox, audio des réunions, plusieurs fenêtres, `identity`. Pas de tests automatiques Firefox. Publication : signature AMO.

## Décisions prises (à ne pas défaire sans l'utilisateur)

- **Partage par catalogues** (19/12/2026) : activé par défaut, désactivable ; partager = une pull request
  (merge request) par défaut ; publication directe sur la branche principale si qui gère le catalogue le choisit
  (réglage dans le dépôt, pas dans Mia : il vaut pour tous ; la protection de branche de la forge reste l'arbitre) ; GitHub et GitLab,
  d'entreprise ou non (amis compris). Numéro de version **facultatif** : la nouvelle version se repère au contenu
  (arbre git), et chaque mise à jour montre ses nouveautés (titre des commits, sinon résumé du diff par le modèle).
  Conflit : garder, prendre, fusionner avec Mia (fusion par le modèle, relue avant d'être enregistrée), proposer.
  Le « Dépôt de skills partagé avec Copilot » a été retiré (doublon) : migré en catalogue, ses skills installés.

- **Modules** au lieu de l'ancien « Mode Dia » : `settings.features.todo|services`. Aucun module =
  socle façon Dia (prompt générique, sans vocabulaire métier). Migration à la lecture (`withFeatures`, et
  `feature()` pour les réglages passés tels quels) : réglages sans `features` → tout activé, sauf si l'ancien
  `diaMode` était vrai ; installation neuve → aucun module.
- Le chat de Mia n'a ni terminal ni écriture de fichiers par défaut (il lit du contenu non fiable). En mode
  CLI, l'option « terminal et fichiers » les ouvre, chaque action validée par une carte.
- Comptes rendus : titre « CR JJ/MM – sujet » ; après publication, résumé en 5 lignes et fil de questions.
- **Miroir Confluence de la to-do retiré (1.127)** à la demande de l'utilisateur, qui ne s'en servait pas : la copie
  lisible est `todo.md` du dépôt de synchronisation GitHub (`renderTodosMarkdown`, `EXPORT_ONLY`, jamais relue). Ancien
  réglage `services.confluence.todoPage` ignoré.
- Raccourcis : `⌘E` / `Alt+M` ouvre Mia, `⌘⇧Y` / `Alt+Shift+Y` ouvre les tâches (module to-do) ; la barre
  d'onglets n'a pas de raccourci par défaut.
- **Module Sprint retiré (1.93)** à la demande de l'utilisateur, qui ne fait plus de suivi de sprint : page
  Sprint, capacité, brief lié au sprint, fiches de l'agenda, `/note`, recherche pendant la réunion, 1 to 1. Les
  clés `sprints`, `meetings`, `preps` et les réglages `features.sprint`, `brief`, `agenda`, `liveSearch`,
  `sprintNaming` restent tels quels dans le stockage (et `sprints`/`meetings` dans la synchronisation) : rien
  n'est effacé ni migré. Anciennes alarmes `mia-brief`/`mia-agenda` effacées au démarrage. Ne pas réintroduire
  sans l'utilisateur ; le brief façon Dia passe par les routines.
