// Skills : raccourcis « /nom » qui injectent un prompt réutilisable.
// context: 'tabs' ajoute tous les onglets de la fenêtre, 'history' ajoute l'historique récent.
import { getCustomSkills, getSettings, feature, serviceOn, cliConnector } from './storage.js';
import { publishTargets } from './publish.js';
import { frontMatter, envNames } from './catalogdata.js';

export const BUILTIN_SKILLS = [
  { id: 'resumer', icon: '📝', name: 'Résumer', description: 'Résumé structuré de la page ou de la vidéo',
    prompt: "Résume le contenu fourni (page, vidéo ou sélection). Commence par une phrase de synthèse, puis les points clés en liste à puces, puis ce qu'il faut retenir. Pour une vidéo, cite les horodatages utiles." },
  { id: 'expliquer', icon: '💡', name: 'Expliquer', description: 'Explication simple et pédagogique',
    prompt: "Explique simplement le contenu fourni (ou la sélection s'il y en a une), comme à quelqu'un d'intelligent qui découvre le sujet. Définis le jargon et donne un exemple concret." },
  { id: 'analyser', icon: '🔎', name: 'Analyser', description: 'Analyse critique : arguments, biais, limites',
    prompt: "Analyse le contenu de façon critique : thèse principale, arguments et preuves, biais ou angles morts, points contestables, et ce qu'il faudrait vérifier." },
  { id: 'comparer', icon: '⚖️', name: 'Comparer', description: 'Tableau comparatif des onglets ouverts', context: 'tabs',
    prompt: 'Compare les onglets fournis dans un tableau Markdown (une colonne par onglet, une ligne par critère pertinent), puis donne une recommandation argumentée.' },
  { id: 'recap', icon: '🗓️', name: 'Récap', description: "Récapitulatif de ma navigation récente", context: 'history',
    prompt: "À partir de mon historique de navigation, fais un récapitulatif de ce sur quoi j'ai travaillé : regroupe par thème ou projet, cite les pages importantes sous forme de liens, et termine par les sujets qui semblent rester en suspens." },
  { id: 'reformuler', icon: '✍️', name: 'Reformuler', description: 'Réécrire plus clairement',
    prompt: 'Reformule le texte (la sélection, sinon le texte que je donne) pour le rendre plus clair et fluide, en gardant le sens, le ton et la langue. Donne uniquement le texte réécrit.' },
  { id: 'corriger', icon: '✅', name: 'Corriger', description: 'Orthographe, grammaire, typographie',
    prompt: "Corrige l'orthographe, la grammaire et la typographie du texte sans changer le style. Donne le texte corrigé, puis la liste courte des corrections." },
  { id: 'repondre', icon: '↩️', name: 'Répondre', description: 'Rédiger une réponse au message affiché',
    prompt: "Rédige une réponse au message ou fil de discussion affiché (mail, ticket, commentaire). Ton professionnel et direct, dans la langue du message. S'il manque une information pour répondre, signale-le entre crochets." },
  { id: 'traduire', icon: '🌍', name: 'Traduire', description: 'Traduire (français par défaut)',
    prompt: "Traduis le texte (la sélection, sinon la page) en français, ou dans la langue que j'indique. S'il est déjà en français, traduis-le en anglais. Donne uniquement la traduction." },
  { id: 'tableau', icon: '📊', name: 'Tableau', description: 'Extraire les données en tableau',
    prompt: 'Extrais les informations structurées du contenu et présente-les dans un tableau Markdown clair.' },
  { id: 'sommaire', icon: '📑', name: 'Sommaire', description: 'Plan détaillé du contenu',
    prompt: 'Produis le sommaire détaillé du contenu : sections, sous-sections, et une ligne de description pour chacune.' },
  { id: 'citations', icon: '❝', name: 'Citations', description: 'Les passages les plus marquants',
    prompt: 'Relève les 5 à 8 citations les plus marquantes du contenu, mot pour mot, chacune suivie d’une ligne expliquant son intérêt.' },
  { id: 'actions', icon: '☑️', name: 'Actions', description: 'Liste des actions à mener',
    prompt: 'Extrais du contenu la liste des actions à mener, avec responsable et échéance quand ils sont mentionnés, sous forme de cases à cocher.' },
  { id: 'review', icon: '🧐', name: 'Revue de code', description: 'Relire le code ou le diff affiché',
    prompt: "Fais une revue du code ou du diff affiché : bugs probables d'abord, puis risques (concurrence, sécurité, performance), puis lisibilité. Cite les lignes concernées et propose un correctif pour chaque point." },
  { id: 'pr', icon: '🔀', name: 'Description de PR', description: 'Rédiger la description de la pull request',
    prompt: 'Rédige la description de la pull request affichée : contexte, changements principaux, points d’attention pour le relecteur, plan de test. Format Markdown.' },
  { id: 'quiz', icon: '🎓', name: 'Quiz', description: 'Me tester sur le contenu',
    prompt: 'Prépare un quiz de 5 questions sur le contenu pour vérifier ma compréhension. Pose les questions, puis donne les réponses à la fin, séparées par une ligne horizontale.' },
  { id: 'todo', needs: 'todo', icon: '📋', name: 'To-do', description: 'Mettre à jour ma to-do list depuis tous mes outils', context: 'none',
    prompt: "Mets à jour ma to-do list. 1) Lis l'existant avec todo_list : tout ce qui y figure, y compris fait, archivé ou supprimé, ne doit jamais être rajouté. 2) Cherche ce qui me demande une action, en parallèle et avec tous les outils disponibles : **toutes mes conversations Teams du jour** (discussions privées, de groupe et canaux où un message a été échangé aujourd'hui : lis-les en entier, avec ton connecteur Work IQ, teams_search ou mon onglet Teams) et **tous les mails reçus aujourd'hui** dans ma boîte de réception (Work IQ, outlook_search avec « received>=AAAA-MM-JJ » à la date du jour, ou mon onglet Outlook) ; mes mentions Teams récentes (teams_mentions) ; mes réunions enregistrées par Mia avec **recorded_meeting_actions** (sans ids ni days : seulement les nouvelles depuis la dernière collecte ; rappelle-le tant qu'il en reste ; jamais la transcription entière, recorded_meeting_excerpt pour le contexte d'un passage), en tenant compte des précisions de chaque réunion, source « reunion » et pour url le lien de la réunion qu'il donne — **ne cherche pas de comptes rendus** (Confluence, Notion) : les réunions enregistrées suffisent ; mes tickets Jira ouverts et ceux où je suis mentionné (jira_search en JQL, avec comments à vrai pour les tickets suivis) ; les pages Confluence où je suis mentionné (confluence_search en CQL) ; mes mails qui attendent une action (outlook_search) ; mes conversations Mia récentes (list_conversations, puis read_conversation si besoin) ; les transcriptions ou fichiers joints à ce message. Si outlook_search ou teams_mentions ne font pas partie de tes outils, c'est que Microsoft 365 n'est pas accessible : passe par Outlook et Teams sur le web (tab_outlook_inbox, tab_teams_chats, tab_search avec app : Mia les ouvre dans sa propre fenêtre), sans me demander de changer d'onglet. Si Work IQ, outlook_search ou teams_search expire ou échoue, **ne réessaie pas** : passe aussitôt par les onglets. Outlook : appelle tab_outlook_inbox pour lister ma boîte de réception (Prioritaire et Autres), relève dans chaque mail du jour, non lu ou marqué d'un drapeau ce qu'on me demande ; pour un mail dont l'aperçu ne suffit pas, tab_search (app outlook) sur son objet puis read_tab ; complète avec tab_search (app outlook) « isflagged:true » pour les drapeaux plus anciens. Teams : appelle tab_teams_chats pour lister mes conversations, puis tab_teams_chats avec open sur chaque conversation qui a bougé aujourd'hui ou est non lue (8 au plus par appel, rappelle-le pour les suivantes) pour lire ce que les gens m'ont demandé et ce que j'ai promis ; pour mes mentions dans les canaux, appelle tab_teams_activity (le fil Activité filtré sur @Mentions) au lieu de chercher mon nom par mots-clés ; si Outlook ou Teams ne s'ouvre pas, signale-le dans le résumé au lieu de les ignorer. Dans une transcription, relève en priorité les tâches que j'ai dictées en m'adressant à l'assistant. Critères de recherche : aujourd'hui, dans mes conversations Teams et mes mails reçus — tout ce qu'on m'a demandé, les questions qui attendent ma réponse, et ce que j'ai moi-même promis de faire (« je m'en occupe », « je regarde », « je te renvoie… ») ; sur les 14 derniers jours sauf indication contraire : Teams — les messages qui me mentionnent et les messages privés qui me sont adressés, quand ils contiennent une question ou une demande restée sans réponse de ma part ; mails — ceux dont je suis destinataire direct (pas en copie), non lus ou marqués d'un drapeau, ou contenant une question, une demande ou une échéance, auxquels je n'ai pas répondu (ignore les notifications automatiques et les lettres d'information) ; Jira — les tickets non résolus qui me sont assignés (assignee = currentUser() AND resolution = Unresolved), ceux que je suis et qui ont bougé (watcher = currentUser() AND updated >= -14d) pour y lire les commentaires qui m'interpellent, et les relectures ou validations qu'on attend de moi ; Confluence — les pages et commentaires qui me mentionnent, les relectures demandées ; réunions — ce qu'on m'a demandé et ce que j'ai promis (« je m'en occupe », « tu peux… »), et ce que j'ai dicté ; pas les actions des autres. 3) Ne retiens que ce qui me demande réellement une action, sans rien inventer, puis appelle todo_add une seule fois avec uniquement les tâches nouvelles et open_page à vrai. Pour chaque tâche : source, source_label, url de l'élément d'origine (le lien direct s'il figure dans les liens de la page ou le résultat de l'outil ; sinon l'URL de l'onglet ou de l'application où tu l'as lu, jamais une adresse inventée), requester, due si connue, priority seulement si elle est claire (high : urgence dite, quelqu'un de bloqué qui m'attend, échéance sous 2 jours, demande de mon responsable ; low : « quand tu as le temps », simple suggestion ; sinon ne la mets pas), details (une phrase de contexte ou la citation) et une key stable. 4) Termine par un résumé court : tâches ajoutées, puis pour chaque source ce que tu as réellement cherché (requête ou onglet lu, période) et sa limite (source non consultée, recherche par mots-clés donc non exhaustive, seulement ce que l'onglet affichait), et le lien vers la to-do list." },
  { id: 'tache', needs: 'todo', icon: '➕', name: 'Tâche', description: 'Ajouter une tâche à ma to-do (ex. : /tache Relancer Léa)', local: 'todo',
    prompt: "Relève dans le contexte fourni (page, sélection, pièces jointes) les actions qui me concernent et ajoute-les à ma to-do list avec todo_add, en renseignant leur provenance et le lien d'origine. Confirme en une ligne par tâche." },
  { id: 'compact', icon: '🗜️', name: 'Compacter', description: 'Résumer la conversation pour alléger ce qui est envoyé au modèle (ex. : /compact garder les liens Jira)', local: 'compact', context: 'none',
    prompt: "Résume la conversation ci-dessous pour qu'elle puisse continuer sans son historique complet : l'objectif de l'utilisateur, les faits établis et les décisions, ce qui a été produit (liens, identifiants, chiffres, extraits utiles recopiés mot pour mot), puis ce qui reste en cours ou à faire. Sois concis, en Markdown, sans préambule ni conclusion." },
  { id: 'reunions', icon: '🗂️', name: 'Mes réunions', description: 'Interroger mes comptes rendus de réunion (Confluence ou Notion)', context: 'none', docs: true,
    prompt: "Réponds à ma demande à partir de mes comptes rendus de réunion.\n{{reunions}}\nMéthode : 1) cherche les comptes rendus pertinents (sujet, personnes, période ; plusieurs recherches si besoin, en élargissant si rien ne sort) ; 2) lis en entier ceux qui comptent ; 3) réponds en recoupant les réunions, dans l'ordre chronologique quand l'historique compte (une décision peut en remplacer une autre), en distinguant ce qui a été décidé, ce qui reste ouvert et qui doit faire quoi ; 4) cite chaque compte rendu utilisé par un lien avec sa date. N'invente rien : si les comptes rendus ne disent rien sur le sujet, dis-le. Si je te demande de compléter une page (l'onglet affiché, une page Confluence ou Notion), propose le contenu à ajouter en indiquant d'où vient chaque élément ; toute écriture passe par ma validation." },
  { id: 'salles', experimental: 'rooms', icon: '🚪', name: 'Salles', description: "Trouver des salles libres pour mes réunions récurrentes (ex. : /salles jusqu'à fin janvier)", context: 'none',
    prompt: "Trouve des salles pour mes réunions qui n'en ont pas, avec rooms_find. Sauf précision de ma part : toutes mes réunions récurrentes, d'aujourd'hui à dans six semaines, avec mes salles habituelles ; si tu ne connais pas le début du nom des salles, demande-le-moi d'abord. Ne réserve rien avant que je te le demande." },
  { id: 'sujets', experimental: 'topics', icon: '🎯', name: 'Mes sujets', description: 'Ouvrir le suivi de mes sujets (où en est chaque sujet, qui m\'attend)', local: 'topics', context: 'none', prompt: '' },
  { id: 'retenir', icon: '🧠', name: 'Retenir', description: 'Mémoriser une information me concernant',
    prompt: "Mémorise l'information suivante me concernant pour nos prochaines conversations, et confirme en une phrase." },
];

/**
 * Skills de l'ancien dépôt de skills (cache « repoSkills ») : encore proposés tant que la migration vers un catalogue
 * (migrateSkillsRepo, lib/catalog.js) n'est pas passée, pour ne rien perdre en attendant.
 */
async function legacyRepoSkills(settings) {
  const dir = String(settings.skillsRepo?.dir || '').trim();
  if (!dir) return [];
  const { repoSkills } = await chrome.storage.local.get('repoSkills');
  return repoSkills?.dir === dir ? repoSkills.skills || [] : [];
}

/** Tous les skills : ceux créés dans Mia (ou installés d'un catalogue) l'emportent, puis les skills intégrés. */
export async function getAllSkills() {
  const custom = (await getCustomSkills()).map((s) => ({ icon: '⚡', ...s, custom: true }));
  const ids = new Set(custom.map((s) => s.id));
  const repo = (await legacyRepoSkills(await getSettings()).catch(() => []))
    .filter((s) => !ids.has(s.id))
    .map((s) => ({ icon: '📚', ...s, description: s.description || s.name, repo: true }));
  for (const s of repo) ids.add(s.id);
  // Skills intégrés liés à un module de Mia (to-do) : proposés seulement si le module est activé ;
  // comptes rendus (docs) : seulement si un service de documents est connecté (Confluence ou Notion).
  const settings = await getSettings();
  return [...custom, ...repo, ...BUILTIN_SKILLS.filter((s) => !ids.has(s.id) && skillAvailable(s, settings))];
}

/** Skill intégré disponible avec ces réglages (module activé, service de documents connecté). */
export const skillAvailable = (skill, settings) => (!skill.needs || feature(settings, skill.needs))
  && (!skill.experimental || !!settings.experimental?.[skill.experimental])
  && (!skill.docs || publishTargets(settings).length > 0);

export const builtinSkill = (id) => BUILTIN_SKILLS.find((s) => s.id === id);

/**
 * Création ou modification d'un skill personnel (depuis le chat).
 * Un skill perso qui porte l'identifiant d'un skill intégré le remplace : il en garde l'icône, le contexte et
 * le comportement local (to-do, note), et sa suppression rétablit l'original.
 * @returns {{ list: object[], skill: object, replaces: 'builtin'|'custom'|null }}
 */
export function upsertCustomSkill(list = [], { id, name, description = '', prompt, context, env } = {}) {
  const key = slugify(String(id || name || ''));
  if (!key) throw new Error('Identifiant du skill manquant.');
  if (!String(prompt || '').trim()) throw new Error('Consignes du skill manquantes.');
  const prev = list.find((s) => s.id === key);
  const base = builtinSkill(key);
  const inherited = base ? { icon: base.icon, context: base.context, local: base.local } : {};
  const skill = Object.fromEntries(Object.entries({
    ...inherited, ...prev, id: key,
    name: String(name || prev?.name || base?.name || key).trim(),
    description: String(description || prev?.description || base?.description || '').trim(),
    prompt: String(prompt).trim(),
    ...(context !== undefined ? { context: context || undefined } : {}),
    ...(env !== undefined ? { env: envNames(env).length ? envNames(env) : undefined } : {}),
  }).filter(([, v]) => v !== undefined && v !== ''));
  return { list: [...list.filter((s) => s.id !== key), skill], skill, replaces: prev ? 'custom' : base ? 'builtin' : null };
}

export function slugify(name) {
  return name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/**
 * Où chercher les comptes rendus (skill « Mes réunions ») : filtre CQL tiré des réglages Confluence.
 * Page parente (URL avec /pages/<id>) → ancestor ; clé ou URL d'espace → space ; étiquette → label.
 */
export function meetingsScope(confluence = {}) {
  const where = (confluence.meetings || '').trim();
  const label = (confluence.meetingsLabel || '').trim();
  const parts = [];
  const page = /\/pages\/(\d+)/.exec(where)?.[1] || /[?&]pageId=(\d+)/.exec(where)?.[1];
  const space = page ? '' : (/\/spaces\/([^/?#]+)/.exec(where)?.[1] || (/^~?[\w-]+$/.test(where) ? where : ''));
  if (page) parts.push(`ancestor = ${page}`);
  else if (space) parts.push(`space = "${decodeURIComponent(space)}"`);
  if (label) parts.push(`label = "${label.replace(/"/g, '')}"`);
  return parts.join(' AND ');
}

/**
 * Sources de « Mettre à jour ma to-do » (/todo), annoncées avant la recherche : où Mia va chercher, d'après les
 * services et connecteurs réglés. `recorded` : nombre de réunions enregistrées par Mia ces 14 derniers jours.
 */
export function todoSources(settings = {}, { recorded } = {}) {
  const cli = settings.provider === 'copilot-cli';
  const ms365 = serviceOn(settings, 'm365'); // Outlook et Teams utilisés ; sinon aucune source Microsoft
  const m365 = ms365 && (settings.services.m365.session !== false || !!settings.services.m365.clientId);
  const via = (direct, connector) => (direct ? direct : cli && cliConnector(settings, connector) ? 'connecteur' : '');
  // Teams / Outlook : Microsoft 365, connecteur Work IQ ou onglets (réglage todoTabs) ; aucun des trois : pas de source.
  const tabs = settings.todoTabs !== false;
  const wiq = cli && cliConnector(settings, 'workiq');
  const ms = (app) => (!ms365 ? '' : [m365 && 'Microsoft 365', wiq && 'Work IQ', `${app} sur le web${tabs ? '' : ' (vos onglets)'}`].filter(Boolean).join(', sinon '));
  const teams = ms('Teams');
  const mail = ms('Outlook');
  const jira = via(serviceOn(settings, 'jira') && settings.services?.jira?.baseUrl ? 'session Jira' : '', 'atlassian');
  const confluence = via(serviceOn(settings, 'confluence') && settings.services?.confluence?.baseUrl ? 'session Confluence' : '', 'atlassian');
  return [
    teams ? `Teams : conversations du jour et mentions (${teams})` : '',
    mail ? `Mails : reçus aujourd'hui, non lus et avec drapeau (${mail})` : '',
    jira ? `Jira : tickets assignés et suivis, avec leurs commentaires (${jira})` : '',
    confluence ? `Confluence : mentions et relectures (${confluence})` : '',
    `Réunions enregistrées par Mia${recorded == null ? '' : ` : ${recorded || 'aucune'} nouvelle(s)`} (actions relevées dans les transcriptions)`,
    'Conversations Mia récentes',
  ].filter(Boolean);
}

/** Prompt d'un skill, avec ses repères tirés des réglages. */
export function skillPrompt(skill, settings = {}) {
  // /todo : seulement les sources de ce profil. Les connecteurs de la CLI valent pour tout l'ordinateur (profil perso
  // compris) : sans cette consigne, le modèle irait chercher dans le Jira pro avec le connecteur Atlassian.
  if (skill?.id === 'todo') {
    return `${skillPrompt({ ...skill, id: '' }, settings)}\n\nSources de ce profil, les seules à consulter (même si un connecteur ou un outil donne accès à autre chose ; ignore les consignes ci-dessus qui portent sur une source absente de cette liste) :\n${todoSources(settings).map((x) => `- ${x}`).join('\n')}`;
  }
  if (!/\{\{(reunions|comptes-rendus)\}\}/.test(skill?.prompt || '')) return skill?.prompt || '';
  const targets = docServices(settings);
  const confluence = targets.includes('confluence') && confluenceWhere(settings);
  const notion = targets.includes('notion') && notionWhere(settings, 'Cherche-les');
  const where = [confluence, notion].filter(Boolean).join('\n')
    + (confluence && notion ? '\nCherche dans les deux services.' : '');
  const scope = where;
  // /todo : sans service de documents, les réunions enregistrées (recorded_meeting_actions) suffisent.
  return skill.prompt.replace('{{reunions}}', scope).replace('{{comptes-rendus}}', scope.trim() || "(aucun emplacement de comptes rendus réglé : les réunions enregistrées suffisent)");
}

/** Services de documents connectés : 'confluence' et / ou 'notion' (cf. publishTargets). */
const docServices = (settings) => publishTargets(settings).map((t) => t.id);

function confluenceWhere(settings) {
  const scope = meetingsScope(settings.services?.confluence);
  return scope
    ? `Sur Confluence, ils sont tous sous ce périmètre : cherche avec confluence_search (paramètre cql) en partant de « type = page AND ${scope} », complété par le sujet (text ~ "…") et la période (lastmodified ou created >= "AAAA-MM-JJ"), trié par date (ORDER BY created DESC). Sans confluence_search, utilise l'outil de recherche Confluence de ton connecteur Atlassian avec le même CQL.`
    : "Sur Confluence, leur emplacement n'est pas indiqué dans les réglages : cherche-les avec confluence_search (ou l'outil Confluence de ton connecteur Atlassian) par mots-clés (« compte rendu », « CR », « réunion », « rétro », plus le sujet), puis signale-moi en une ligne que je peux préciser leur page parente ou leur espace dans les réglages (Services → Confluence) pour des recherches plus sûres.";
}

function notionWhere(settings, verb) {
  const page = (settings.publish?.notion?.page || '').trim();
  return page
    ? `Sur Notion : ${verb.toLowerCase()} avec l'outil de recherche de ton connecteur Notion, sous la page ${page} (et ses sous-pages), par sujet et par période.`
    : `Sur Notion : ${verb.toLowerCase()} avec l'outil de recherche de ton connecteur Notion par mots-clés (« compte rendu », « CR », « réunion », plus le sujet).`;
}

/**
 * Skills trouvés dans des fichiers du disque (un SKILL.md, ou un dossier entier) : chaque SKILL.md donne un skill,
 * identifié par le nom de son dossier (sinon par son nom) ; un autre fichier .md choisi seul en donne un aussi.
 * `files` : [{ path (chemin relatif, « / »), text }]. Rend [{ id, name, description, prompt, context?, path }].
 */
export function skillsFromFiles(files = []) {
  const picked = files.filter((f) => /(^|\/)SKILL\.md$/i.test(f.path) || (!f.path.includes('/') && /\.md$/i.test(f.path)));
  const out = new Map();
  for (const f of picked) {
    const { meta, body } = frontMatter(String(f.text || ''));
    if (!body) continue;
    const parts = f.path.split('/');
    const folder = /^SKILL\.md$/i.test(parts.at(-1)) ? parts.at(-2) || '' : parts.at(-1).replace(/\.md$/i, '');
    const id = slugify(String(folder || meta.name || '')).slice(0, 64);
    if (!id || out.has(id)) continue;
    const context = ['tabs', 'history'].includes(meta['mia-context']) ? meta['mia-context'] : '';
    const env = envNames(meta['mia-env']);
    out.set(id, { id, name: String(meta.name || folder || id).slice(0, 80), description: String(meta.description || '').slice(0, 300), prompt: body, ...(context ? { context } : {}), ...(env.length ? { env } : {}), path: f.path });
  }
  return [...out.values()];
}
