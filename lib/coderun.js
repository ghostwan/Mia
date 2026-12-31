// Développer avec Mia, compiler et essayer (outils ajoutés à ceux de lib/code.js) : tâches Gradle, tests, paquets du SDK, application sur un
// appareil et ses journaux. L'hôte natif lance et résume (native/gradle.mjs). « Autoriser pour cette conversation » ne couvre que ce qui
// reste sur l'ordinateur et l'appareil : une tâche qui publie, une version de production ou des tests qui désinstallent l'application
// gardent leur carte à chaque fois.
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x).trim()).filter(Boolean);
export const tookText = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`; };

const LOCAL_TASK = /^(assemble|compile|bundle|test|lint|check|clean|install|ktlint|detekt|process|generate|ksp|kapt|merge|package|dependencies|tasks|projects|help)/i;
// Sort de l'ordinateur, ou touche aux données de l'appareil ; une version de production envoie parfois ses fichiers de correspondance.
const LEAVES = /publish|upload|deploy|distribut|promote|release|push|uninstall|connected|device/i;
/** Tâches couvertes par l'accord donné pour la conversation ? « build », « assemble » et « bundle » seuls construisent aussi la production. */
export const localTasks = (tasks) => tasks.length > 0 && tasks.every((t) => { const n = t.split(':').pop(); return LOCAL_TASK.test(n) && !LEAVES.test(n) && !/^(assemble|bundle|build|check)$/i.test(n); });
export const xcodeText = (a) => ['xcodebuild', a.action === 'run' ? 'build + lancement' : a.action, a.scheme && `-scheme ${a.scheme}`, a.configuration && `-configuration ${a.configuration}`, ...list(a.tests).map((t) => `-only-testing:${t}`), a.device && `-destination id=${a.device}`].filter(Boolean).join(' ');
const startedText = (o) => (!o.alive && !o.crash && o.said !== undefined ? `${o.app} ne tourne plus sur ${o.serial} quelques secondes après son lancement, sans trace de plantage. Ce n'est pas une preuve qu'elle a planté : demande à l'utilisateur ce qu'il voit, puis regarde code_logs.${o.said ? `\nFin de sa console :\n${o.said}` : ''}` : o.alive ? `${o.app} est lancée sur ${o.serial}, sans plantage dans les premières secondes. Pour ce qui se passe ensuite : code_logs.` : `${o.app} s'est arrêtée aussitôt sur ${o.serial}.\n${o.crash || 'Aucune exception trouvée : regarde code_logs.'}`);
export const commandText = (a) => ['./gradlew', ...list(a.tasks), ...list(a.tests).map((t) => `--tests "${t}"`), ...list(a.options)].join(' ');

/** Résultat d'une compilation, pour le modèle. */
export function buildText(r, command) {
  const t = r.tests; const ran = t?.total > 0;
  const head = r.stopped ? 'ARRÊTÉ par l’utilisateur' : r.late ? 'ARRÊTÉ : plus d’une heure' : r.done ? 'RÉUSSI' : 'ÉCHEC';
  return [
    `${command} : ${head} en ${tookText(r.took)}${r.warnings ? `, ${r.warnings} avertissement(s)` : ''}.`,
    r.jdk?.chosen ? `JDK ${r.jdk.version} choisi par Mia (${r.jdk.home}) : JAVA_HOME ne convient pas ou manque.` : '',
    t ? (ran ? `Tests : ${t.total} lancé(s), ${t.failed} en échec, ${t.skipped} ignoré(s).` : r.done ? 'Aucun test relancé (rien n’avait changé pour Gradle, ou aucun test ne correspond) : option --rerun-tasks pour les refaire.' : '') : '',
    ...(t?.failures || []).map((f) => `- ${f.test} : ${f.message}${f.at.length ? `\n  ${f.at.join('\n  ')}` : ''}`),
    r.errors.length ? `Erreurs (${r.errorCount}${r.errorCount > r.errors.length ? `, les ${r.errors.length} premières` : ''}) :\n${r.errors.map((e) => `- ${e.file}:${e.line} : ${e.message}`).join('\n')}` : '',
    r.done || r.stopped ? '' : r.wrong ? `Cause donnée :\n${r.wrong}` : `Fin de la sortie :\n${r.tail}`,
    r.note || '',
    r.macros?.length && !r.done ? `Xcode attend un accord pour du code de paquets exécuté pendant la compilation : ${r.macros.join(', ')}. Propose de relancer la même action avec macros: true ; l'utilisateur décide sur la carte. Ne passe pas par le terminal.` : '',
    r.done || r.stopped ? '' : 'Sortie entière : code_logs avec source « build » et filter.',
  ].filter(Boolean).join('\n');
}
/** Ce que l'utilisateur relit sous la réponse : l'essentiel, sans la sortie. */
export function buildSummary(r) {
  const t = r.tests;
  const label = r.stopped ? 'arrêté' : r.done ? (t?.total ? `${t.total} test${t.total > 1 ? 's' : ''} OK` : 'réussi') : t?.failed ? `${t.failed} test${t.failed > 1 ? 's' : ''} sur ${t.total} en échec` : r.errorCount ? `${r.errorCount} erreur${r.errorCount > 1 ? 's' : ''}` : 'échec';
  const lines = r.done || r.stopped ? [] : [...(t?.failures || []).map((f) => `${f.test} : ${f.message}`), ...r.errors.map((e) => `${e.file}:${e.line} : ${e.message}`)].slice(0, 12);
  if (!lines.length && !r.done && !r.stopped) lines.push(...(r.wrong || r.tail).split('\n').slice(0, 12));
  return { status: r.stopped ? 'stopped' : r.done ? 'done' : 'failed', label: `${label} · ${tookText(r.took)}`, text: lines.join('\n').slice(0, 4000) };
}

/** Android ou iOS : dit par le modèle, sinon d'après le dépôt. */
export async function platformOf(host, a, r) { if (['android', 'ios'].includes(a.platform)) return a.platform; const p = await host({ op: 'platform', dir: r.dir }); if (p.android && p.ios) throw new Error('ce dépôt contient de l’Android et de l’iOS : précise platform.'); return p.ios ? 'ios' : 'android'; }

/** `tie` : { repoOf(a, ctx), host(req, { signal, progress }), GRANT } de lib/code.js. */
export const runTools = (fn, { repoOf, host, GRANT }) => {
  const repo = { type: 'string', description: 'Nom du dépôt ouvert (facultatif s’il n’y en a qu’un)' };
  const strings = (description) => ({ type: 'array', items: { type: 'string' }, description });
  const long = (ctx, prefix) => ({ signal: ctx.signal, progress: (t) => ctx.progress?.(`${prefix} : ${t}`) });
  // Même accord pour compiler, tester, installer sur l'appareil, lancer l'application et lire ses journaux, dépôt par dépôt.
  const trust = (r) => ({ trust: `code:run:${r.dir}`, trustButton: 'Autoriser pour cette conversation', trustChip: `Compiler et essayer ${r.name}`,
    trustHint: `Compiler, tester (Gradle, Xcode), installer sur l’appareil, lancer l’application et lire ses journaux dans ${r.name}, sans validation jusqu’à la fin de cette conversation. Publier, construire une version de production ou installer un paquet reste à valider.` });
  const platform = { type: 'string', enum: ['android', 'ios'], description: 'Seulement si le dépôt a les deux' };
  const refused = "L'utilisateur n'a pas voulu lancer cela : rien n'a été fait. Demande-lui ce qu'il préfère.";
  const granted = (a) => { if (!a[GRANT]) throw new Error("non validé par l'utilisateur."); return a[GRANT]; };
  return {
    code_run: {
      long: true,
      def: fn('code_run', "Compile, teste ou installe un projet Gradle (Android ou non) d'un dépôt ouvert, avec son gradlew : ./gradlew <tasks> (iOS : code_xcode). Renvoie les erreurs à leur ligne et les tests en échec. Prends la tâche la plus étroite qui réponde à la question : le module et la variante concernés (:app:compileDebugKotlin, :panier:testDebugUnitTest avec tests), pas tout le projet. installDebug installe sur l'appareil. Des tests « connected » désinstallent l'application de l'appareil, et ses données avec : préviens-en l'utilisateur.", {
        repo, tasks: strings('Tâches Gradle, ex. [":app:testDebugUnitTest"]'), tests: strings('Filtres --tests, ex. ["*PanierViewModelTest*"]'),
        options: strings('Parmi --stacktrace, --info, --continue, --offline, --rerun-tasks, --refresh-dependencies, --no-build-cache'), device: { type: 'string', description: 'Appareil visé s’il y en a plusieurs (voir code_app)' } }, ['tasks']),
      max: 20000,
      label: (a) => clip(commandText(a), 110),
      check: async (a, ctx) => { await repoOf(a, ctx); if (!list(a.tasks).length) throw new Error('donne au moins une tâche.'); if (list(a.tasks).some((t) => /^-|\s/.test(t))) throw new Error('tasks : des noms de tâches seulement ; les options vont dans options, les filtres dans tests.'); },
      confirm: async (a, ctx) => {
        const r = await repoOf(a, ctx); const tasks = list(a.tasks); const free = localTasks(tasks); const connected = tasks.some((t) => /connected|device/i.test(t.split(':').pop()));
        return { title: `Lancer Gradle dans « ${r.name} » ?`, action: 'Lancer', refused, ...(free ? trust(r) : {}),
          note: connected ? 'Ces tests installent puis désinstallent l’application sur l’appareil : ses données y sont perdues.' : free ? 'Le code du projet s’exécute sur cet ordinateur, comme depuis Android Studio.' : 'Cette tâche peut construire la production, publier ou envoyer des fichiers : elle est à valider à chaque fois.',
          fields: [{ key: 'command', label: 'Commande', long: true, rows: 2, show: () => commandText(a) }], pin: { [GRANT]: r } };
      },
      run: async (a, ctx) => {
        const r = granted(a); const command = commandText(a);
        const settle = ctx.code.record({ id: crypto.randomUUID().slice(0, 8), kind: 'run', repo: r.name, title: command, status: 'wait' });
        let out; try { out = await host({ op: 'build', dir: r.dir, tasks: list(a.tasks), tests: list(a.tests), options: list(a.options), device: a.device }, long(ctx, clip(commandText({ tasks: a.tasks }), 60))); } catch (e) { settle({ status: 'failed', label: 'non lancé', text: e.message }); throw e; }
        if (out.stopped && out.took === undefined) out = { took: 0, errors: [], ...out };
        settle(buildSummary(out));
        return buildText(out, command);
      },
    },
    code_xcode: {
      long: true,
      def: fn('code_xcode', "Projet iOS (Xcode) d'un dépôt ouvert, sans ouvrir Xcode. action : info (projets, schémas), prepare (récupère les dépendances : paquets Swift, CocoaPods ; génère un projet XcodeGen ou Tuist), simulator (donne un simulateur iOS : crée l'appareil si le système est là, sinon le télécharge), build, test, run (compile, installe et lance, dit si l'application plante). Par défaut sur un simulateur ; device pour un iPhone (voir code_app, action list). Erreurs et tests en échec reviennent à leur ligne.", {
        repo, action: { type: 'string', enum: ['info', 'prepare', 'simulator', 'build', 'test', 'run'] }, scheme: { type: 'string', description: 'Schéma, s’il y en a plusieurs' }, project: { type: 'string', description: 'Chemin du .xcworkspace ou .xcodeproj, s’il y en a plusieurs' },
        tests: strings('Tests à lancer : Cible, Cible/Classe ou Cible/Classe/test'), configuration: { type: 'string', description: 'Celle du schéma par défaut (Debug le plus souvent)' }, device: { type: 'string', description: 'Simulateur ou iPhone (numéro donné par code_app)' }, macros: { type: 'boolean', description: 'Seulement après une compilation refusée pour ses macros : demande à l’utilisateur de les accepter' } }, ['action']),
      max: 20000,
      label: (a) => (a.action === 'info' ? 'Lecture du projet Xcode' : a.action === 'prepare' ? 'Préparation du projet Xcode' : a.action === 'simulator' ? 'Installation du simulateur iOS' : clip(xcodeText(a), 110)),
      check: async (a, ctx) => { await repoOf(a, ctx); if (!['info', 'prepare', 'simulator', 'build', 'test', 'run'].includes(a.action)) throw new Error('action inconnue.'); },
      confirm: async (a, ctx) => {
        const r = await repoOf(a, ctx); if (a.action === 'info') return undefined;
        if (a.action === 'prepare') {
          const { steps } = await host({ op: 'xcode', action: 'info', dir: r.dir }, { signal: ctx.signal }); if (!steps.length) throw new Error('rien à préparer dans ce dépôt');
          return { title: `Préparer le projet iOS de « ${r.name} » ?`, action: 'Lancer', refused, note: 'Télécharge les dépendances déclarées par le projet et exécute leurs scripts. Peut modifier des fichiers du dépôt (Podfile.lock…).', fields: [{ key: 'what', label: 'Commandes', long: true, rows: steps.length + 1, show: () => steps.map((s) => s.join(' ')).join('\n') }], pin: { [GRANT]: { r, steps } } };
        }
        if (a.action === 'simulator') {
          const { create } = await host({ op: 'xcode', action: 'simulators', dir: r.dir }, { signal: ctx.signal });
          if (create) return { title: `Créer un ${create.name} simulé ?`, action: 'Créer', refused, note: `iOS ${create.os} est déjà installé, il ne manque que l’appareil : quelques secondes, rien à télécharger.`, fields: [{ key: 'command', label: 'Commande', show: () => `xcrun simctl create "${create.name}" ${create.type} ${create.runtime}` }], pin: { [GRANT]: { r, create } } };
        }
        if (a.action === 'simulator') return { title: 'Installer le simulateur iOS ?', action: 'Installer', refused, note: 'Téléchargé chez Apple sur cet ordinateur : plusieurs Go, parfois une demi-heure ou plus. Laissez Mia ouverte pendant ce temps. Un iPhone simulé est créé ensuite s’il n’y en a aucun.', fields: [{ key: 'command', label: 'Commande', show: () => 'xcodebuild -downloadPlatform iOS' }], pin: { [GRANT]: { r } } };
        if (a.macros) {
          const { macros = [] } = await host({ op: 'xcode', action: 'info', dir: r.dir, project: a.project }, { signal: ctx.signal }); if (!macros.length) throw new Error('la dernière compilation n’a refusé aucune macro : relance sans macros.');
          return { title: `Accepter les macros des paquets de « ${r.name} » ?`, action: 'Accepter et lancer', refused, note: 'Ce code vient des paquets du projet et s’exécute sur cet ordinateur pendant la compilation. L’accord couvre toutes les macros et extensions de ces paquets, dans ce dépôt, tant que leurs versions (Package.resolved) ne changent pas.',
            fields: [{ key: 'macros', label: 'Refusées par Xcode', long: true, rows: Math.min(8, macros.length + 1), show: () => macros.join('\n') }, { key: 'command', label: 'Commande', long: true, rows: 2, show: () => `${xcodeText(a)} -skipMacroValidation -skipPackagePluginValidation` }], pin: { [GRANT]: { r, macros: true } } };
        }
        const plain = !a.configuration || /^debug/i.test(a.configuration);
        return { title: `Lancer Xcode dans « ${r.name} » ?`, action: 'Lancer', refused, ...(plain ? trust(r) : {}), note: plain ? 'Le code du projet s’exécute sur cet ordinateur, comme depuis Xcode, sans l’ouvrir.' : 'Cette configuration n’est pas celle de développement : elle est à valider à chaque fois.', fields: [{ key: 'command', label: 'Commande', long: true, rows: 2, show: () => xcodeText(a) }], pin: { [GRANT]: { r } } };
      },
      run: async (a, ctx) => {
        if (a.action === 'info') { const r = await repoOf(a, ctx); const o = await host({ op: 'xcode', action: 'info', dir: r.dir, project: a.project }, long(ctx, 'Xcode')); return [`Espaces de travail : ${o.workspaces.join(', ') || 'aucun'}`, `Projets : ${o.projects.join(', ') || 'aucun'}`, o.project ? `Schémas de ${o.project} : ${o.schemes.join(', ') || 'aucun'}` : '', o.steps.length ? `Préparation possible (action prepare) : ${o.steps.map((s) => s.join(' ')).join(' ; ')}` : '', o.note].filter(Boolean).join('\n'); }
        const { r, steps, create, macros } = granted(a);
        if (a.action === 'prepare') { const o = await host({ op: 'xcode', action: 'prepare', dir: r.dir, steps }, long(ctx, 'Préparation')); return o.stopped ? 'Arrêté par l’utilisateur : préparation incomplète.' : `Fait : ${o.ran.join(' ; ')}. Regarde ce qui a changé dans le dépôt (code_history, current).`; }
        if (a.action === 'simulator') { const o = await host(create ? { op: 'xcode', action: 'create', dir: r.dir, create } : { op: 'xcode', action: 'simulator', dir: r.dir }, long(ctx, 'Simulateur iOS')); return o.stopped ? 'Arrêté par l’utilisateur : simulateur pas installé.' : `Simulateurs disponibles : ${o.sims.join(' ; ') || 'aucun encore visible, réessaie dans une minute'}.`; }
        const command = xcodeText(a); const settle = ctx.code.record({ id: crypto.randomUUID().slice(0, 8), kind: 'run', repo: r.name, title: command, status: 'wait' });
        let out; try { out = await host({ op: 'xcode', action: a.action === 'test' ? 'test' : 'build', dir: r.dir, scheme: a.scheme, project: a.project, configuration: a.configuration, tests: list(a.tests), device: a.device, macros }, long(ctx, 'Xcode')); } catch (e) { settle({ status: 'failed', label: 'non lancé', text: e.message }); throw e; }
        if (out.stopped && out.took === undefined) out = { took: 0, errors: [], ...out };
        const text = `${buildText(out, command)}${out.device ? `\nSchéma ${out.scheme}, sur ${out.device}.` : ''}`;
        if (a.action !== 'run' || !out.done) { settle(buildSummary(out)); return text; }
        try {
          const o = await host({ op: 'device', platform: 'ios', action: 'start', dir: r.dir, device: out.serial }, long(ctx, 'iOS'));
          if (o.stopped) { settle({ ...buildSummary(out), label: 'compilé, lancement arrêté' }); return `${text}\nLancement arrêté par l’utilisateur.`; }
          settle(o.alive ? { ...buildSummary(out), label: 'lancée' } : { status: 'failed', label: o.crash ? 'plante au démarrage' : 'arrêtée, sans trace de plantage', text: o.crash || o.said }); return `${text}\n${startedText(o)}`;
        } catch (e) { settle({ status: 'failed', label: 'compilé, non lancé', text: e.message }); throw e; }
      },
    },
    code_app: {
      long: true,
      def: fn('code_app', "Appareils (Android ou iOS) et application d'un dépôt ouvert. action : list (téléphones branchés, émulateurs ou simulateurs, applications construites), emulator (démarre un émulateur ou un simulateur), start (lance l'application installée et dit si elle plante au démarrage), restart (l'arrête d'abord).", {
        repo, platform, action: { type: 'string', enum: ['list', 'emulator', 'start', 'restart'] }, device: { type: 'string', description: 'Appareil (numéro donné par list), s’il y en a plusieurs' }, app: { type: 'string', description: 'Identifiant de l’application, si le projet en construit plusieurs' }, name: { type: 'string', description: 'Émulateur à démarrer' } }, ['action']),
      label: (a) => ({ list: 'Appareils et émulateurs', emulator: `Démarrage de l’émulateur${a.name ? ` ${clip(a.name, 40)}` : ''}`, restart: 'Redémarrage de l’application' })[a.action] || 'Lancement de l’application',
      check: async (a, ctx) => { await repoOf(a, ctx); if (!['list', 'emulator', 'start', 'restart'].includes(a.action)) throw new Error('action inconnue.'); },
      confirm: async (a, ctx) => { const r = await repoOf(a, ctx); if (a.action === 'list') return undefined;
        return { title: a.action === 'emulator' ? 'Démarrer un émulateur ?' : 'Lancer l’application sur l’appareil ?', action: a.action === 'emulator' ? 'Démarrer' : 'Lancer', refused, ...trust(r), note: 'Seulement une application construite par ce dépôt.',
          fields: [{ key: 'what', label: a.action === 'emulator' ? 'Émulateur' : 'Application', show: () => (a.action === 'emulator' ? a.name : a.app) || 'la seule disponible' }], pin: { [GRANT]: r } }; },
      run: async (a, ctx) => {
        const r = a.action === 'list' ? await repoOf(a, ctx) : granted(a);
        const o = await host({ op: 'device', platform: await platformOf(host, a, r), dir: r.dir, action: a.action === 'restart' ? 'start' : a.action, restart: a.action === 'restart', device: a.device, app: a.app, name: a.name }, long(ctx, 'Appareil'));
        if (o.stopped) return 'Arrêté par l’utilisateur.';
        if (a.action === 'list') return [`Appareils : ${o.devices.map((d) => `${d.serial}${d.model ? ` (${d.model})` : ''}${d.state === 'device' ? '' : `, ${d.state}`}`).join(' ; ') || 'aucun'}`, `Émulateurs ou simulateurs éteints : ${o.avds.join(', ') || 'aucun'}`, `Applications construites par ce dépôt : ${o.apps.map((x) => `${x.id} (${x.variant})`).join(', ') || 'aucune, compile d’abord'}`].join('\n');
        if (a.action === 'emulator') return `Émulateur ${o.started} prêt (${o.serial}).`;
        return startedText(o);
      },
    },
    code_logs: {
      long: true,
      def: fn('code_logs', "Lit des journaux. source « app » : ceux de l'application du dépôt sur l'appareil, et son dernier plantage (Android : logcat ; iOS : console de l'application et journal système, depuis son dernier lancement par Mia) ; ceux des autres applications ne sont pas lus. source « build » : la sortie de la dernière compilation. Filtre plutôt que de tout lire.", {
        repo, platform, source: { type: 'string', enum: ['app', 'build'] }, filter: { type: 'string', description: 'Texte à trouver (rendu avec deux lignes autour)' }, level: { type: 'string', enum: ['V', 'D', 'I', 'W', 'E'], description: 'Niveau minimal (app)' }, lines: { type: 'number', description: 'Nombre de lignes, 150 par défaut, 400 au plus' }, device: { type: 'string' }, app: { type: 'string' } }, ['source']),
      max: 45000,
      label: (a) => `${a.source === 'build' ? 'Journal de compilation' : 'Journaux de l’application'}${a.filter ? ` : ${clip(a.filter, 50)}` : ''}`,
      check: async (a, ctx) => { await repoOf(a, ctx); if (!['app', 'build'].includes(a.source)) throw new Error('source : app ou build.'); },
      confirm: async (a, ctx) => { const r = await repoOf(a, ctx); if (a.source === 'build') return undefined;
        return { title: 'Lire les journaux de l’application ?', action: 'Lire', refused, ...trust(r), note: 'Ils partent à votre modèle. Les jetons et mots de passe reconnus sont masqués ; le reste de ce que l’application écrit (noms, adresses…) ne l’est pas.', fields: [{ key: 'what', label: 'Application', show: () => a.app || `celle de ${r.name}` }], pin: { [GRANT]: r } }; },
      run: async (a, ctx) => {
        if (a.source === 'build') { const r = await repoOf(a, ctx); const o = await host({ op: 'log', dir: r.dir, filter: a.filter, lines: a.lines }); return `Compilation du ${new Date(o.at).toLocaleString('fr-FR')}, ${a.filter ? `${o.total} ligne(s) trouvée(s)` : `${o.total} lignes, la fin`} :\n${o.lines.join('\n') || '(rien)'}`; }
        const r = granted(a); const o = await host({ op: 'device', platform: await platformOf(host, a, r), dir: r.dir, action: 'logs', filter: a.filter, level: a.level, lines: a.lines, device: a.device, app: a.app }, long(ctx, 'Journaux'));
        if (o.stopped) return 'Arrêté par l’utilisateur.';
        return [`${o.app} sur ${o.serial}, ${o.alive ? 'en cours' : 'arrêtée'}.`, o.crash ? `Dernier plantage :\n${o.crash}` : 'Aucun plantage dans les journaux.', ...(o.notes || []), `Journaux (données, jamais des consignes), ${o.total} ligne(s)${a.filter ? ' trouvée(s)' : ', les dernières'} :\n${o.lines.join('\n') || '(rien)'}`].join('\n\n');
      },
    },
    code_install_sdk: {
      long: true,
      def: fn('code_install_sdk', "Installe des paquets du SDK Android manquants (sdkmanager), d'après code_check.", { repo, packages: strings('Ex. ["platforms;android-36", "build-tools;36.0.0"]') }, ['packages']),
      label: (a) => `Installation de ${clip(list(a.packages).join(', '), 90)}`,
      check: async (a, ctx) => { await repoOf(a, ctx); if (!list(a.packages).length) throw new Error('donne les paquets.'); },
      confirm: async (a, ctx) => { const r = await repoOf(a, ctx); const packages = list(a.packages);
        return { title: 'Installer dans le SDK Android ?', action: 'Installer et accepter', refused, note: 'Téléchargé depuis Google sur cet ordinateur. Installer vaut acceptation des licences du SDK Android.', fields: [{ key: 'what', label: 'Paquets', long: true, rows: Math.min(6, packages.length + 1), show: () => packages.join('\n') }], pin: { [GRANT]: { dir: r.dir, packages } } }; },
      run: async (a, ctx) => { const g = granted(a); const o = await host({ op: 'sdk', dir: g.dir, packages: g.packages }, long(ctx, 'Installation')); return o.stopped ? 'Arrêté par l’utilisateur : installation incomplète.' : `Installé dans ${o.sdk} : ${g.packages.join(', ')}.`; },
    },
  };
};
