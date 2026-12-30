// Synchronisation avec un dépôt GitHub privé.
// Chaque synchronisation produit au plus un commit : l'historique du dépôt sert aussi de sauvegarde versionnée.
// Tout passe par l'API GitHub avec un jeton à grain fin limité à ce dépôt (« Contents : read & write ») :
// ni git ni hôte natif. Le jeton ne quitte jamais cet appareil.
//
// Contenu du dépôt :
//   state.json            réglages, horodatages, suppressions, ordre des skills (skillOrder)
//   skills/<id>/SKILL.md  skills perso, au format des clients Copilot (modifiables sur GitHub)
//   memories.json         mémoire
//   favorites.json        favoris de Mia (☆)
//   tabmarks.json         icônes et noms choisis pour des onglets (lib/tabmarks.js)
//   focus.json            sessions du minuteur de focus (lib/focus.js)
//   kits.json             page gardée pour animer chaque réunion (lib/meetingkit.js)
//   repos.json            fiches des dépôts de code (lib/reponotes.js)
//   todos.json            to-do
//   todo.md               to-do lisible (GitHub Mobile, clients Copilot), réécrite à chaque synchronisation
//   voices.json           empreintes vocales (option)
//   agenda.json           agenda de la semaine et fiches de préparation du tableau de bord (option)
//   secrets.json          jetons de connexion Copilot et Microsoft (option « jetons et clés »)
//   conversations/<id>.json, pages/<id>.json, sprints/<id>.json, meetings/<id>.json
//                         (meetings/ : transcriptions de l'enregistreur, texte seul ; option « transcriptions », cochée par défaut)
//   old-conversations/<id>.json, old-conversations.json
//                         anciennes conversations, retirées des ordinateurs, et leurs fiches (lib/oldchats.js)
//   usage/<mois>-<appareil>.json  consommation en tokens (lib/tokenlog.js) : des compteurs, un fichier par mois et par ordinateur
//   apps/<id>/…           applications locales (si activées), copie du dossier des apps de l'ordinateur (hôte natif)
import { getSettings } from './storage.js';
import { envNames } from './catalogdata.js';
import { appsEnabled, appsDir, appsSyncFiles, appsGetFile, appsPutFiles, planAppsSync, appsChoices } from './apps.js';
import { exclusive, stampOf } from './lock.js';
import { mergeState, readLocal, applyLocal, slimConversation, recToSync, splitMeetings, lostKeys, stillMissing } from './sync.js';
import { OLD_DIR, OLD_INDEX, splitEchoes, planOld, settleOld } from './oldchats.js';
import { renderTodosMarkdown } from './todos.js';
import { crToMarkdown } from './crdocs.js';
import { topicToMarkdown } from './topicsdata.js';
import { getDirectory, peopleToSync, peopleFromSync, peopleSnapshot } from './directory.js';
import { formatDirectory } from './people.js';
import { usageToSync, usageFromSync, keptMonths } from './tokenlog.js';

const API = 'https://api.github.com';
const LISTS = ['conversations', 'pages', 'sprints', 'meetings', 'crs', 'topics', 'people', 'usage'];
const MANAGED = /^(state|todos|voices|agenda|secrets|memories|favorites|tabmarks|focus|kits|repos)\.json$|^todo\.md$|^(conversations|pages|sprints|meetings|crs|topics|people|usage|sites)\/|^skills\/[^/]+\/SKILL\.md$/;
// sites/ : copie HTML des pages écrite par la 1.65.0, abandonnée ; gardé ici pour que la synchronisation la retire du dépôt.
const EXPORT_ONLY = /^todo\.md$|^sites\/|^(crs|topics)\/.*\.md$/;
// copilotAuth : connexion de l'ancien fournisseur « GitHub Copilot » sans la CLI (retiré), plus lue ; gardée telle
// quelle dans secrets.json pour ne rien perdre des données des appareils qui l'ont encore.
const AUTH_KEYS = ['copilotAuth', 'm365Auth'];
const INLINE_MAX = 400_000; // au-delà, le fichier part en « blob » séparé plutôt que dans l'arbre
const APP_ID = /^[A-Za-z0-9][\w.-]{0,63}$/;
const APP_FILES_MAX = 2000; // fichiers listés par l'hôte (syncFiles de native/mia-host.mjs)
const APP_FILE_MAX = 700_000; // même limite que l'hôte natif (un message de l'hôte fait 1 Mo au plus)

/** « https://github.com/moi/depot.git » → « moi/depot ». */
export const cleanRepo = (repo) => (repo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '');

export async function githubConfig() {
  const gh = (await getSettings()).sync?.github || {};
  return { repo: cleanRepo(gh.repo), branch: (gh.branch || '').trim(), token: (gh.token || '').trim(),
    extras: { voices: !!gh.voices, agenda: !!gh.agenda, private: !!gh.private, full: !!gh.full, secrets: !!gh.secrets, transcripts: gh.transcripts !== false,
      // Âge (jours sans activité) au-delà duquel un chat n'est plus envoyé au dépôt ; 0 = jamais. Défaut 60, y compris pour un réglage antérieur.
      chatDays: Number.isFinite(gh.chatDays) && gh.chatDays >= 0 ? gh.chatDays : 60 } };
}
export async function githubConfigured() {
  const { repo, token } = await githubConfig();
  return /^[\w.-]+\/[\w.-]+$/.test(repo) && !!token;
}
export async function githubSyncStatus() {
  return (await chrome.storage.local.get('githubSyncStatus')).githubSyncStatus || {};
}

/** Un fichier JSON du dépôt, lu à la demande. `key` : « dépôt#branche » où il a été déposé. */
export async function fetchSyncFile(key, path) {
  const { repo, token } = await githubConfig();
  const [from, branch] = String(key || '').split('#');
  if (!token || from !== repo) throw new Error(`Cette conversation est gardée dans le dépôt GitHub ${from || 'de synchronisation'} : reliez-le dans Réglages → Synchronisation pour la rouvrir.`);
  const gh = client(token);
  // L'API « contents » ne rend pas le contenu au-delà de 1 Mo : seulement l'empreinte, lue ensuite.
  const { sha } = await gh(`/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`);
  try { return JSON.parse(fromBase64((await gh(`/repos/${repo}/git/blobs/${sha}`)).content)); } catch (e) {
    if (e.status) throw e;
    throw new Error(`Fichier illisible dans le dépôt : ${path}.`);
  }
}

class Conflict extends Error {}

function client(token) {
  return async (path, options = {}) => {
    const res = await fetch(path.startsWith('http') ? path : `${API}${path}`, {
      ...options,
      // GitHub laisse le navigateur garder ses réponses 60 s : relue du cache, la tête de la branche serait celle d'avant
      // notre dernier commit, et l'ancienne version des apps, prise pour une nouveauté, écraserait celle du disque.
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    if (res.ok) return res.status === 204 ? null : res.json();
    const detail = (await res.json().catch(() => ({}))).message || '';
    const err = new Error(
      res.status === 401 ? 'Dépôt GitHub : jeton refusé (expiré ou révoqué). Créez-en un nouveau dans les réglages de synchronisation.'
        : res.status === 403 && /rate limit/i.test(detail) ? 'Dépôt GitHub : quota d’appels dépassé, nouvel essai à la prochaine synchronisation.'
          : res.status === 404 ? 'Dépôt GitHub introuvable, ou jeton sans accès à ce dépôt (droit « Contents : read & write »).'
            : `GitHub ${res.status}${detail ? ` : ${detail.slice(0, 200)}` : ''}`);
    err.status = res.status;
    throw err;
  };
}

const utf8 = new TextEncoder();
const fromBase64 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, '')), (c) => c.charCodeAt(0)));
const toBase64 = (text) => { const bytes = utf8.encode(text); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

/** Empreinte git d'un fichier (sha1 de « blob <taille>\0<contenu> ») : sans appel, on sait s'il a changé. */
export async function gitBlobSha(text) {
  const body = utf8.encode(text);
  const head = utf8.encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head); all.set(body, head.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const fileName = (id) => `${String(id).replace(/[^\w.-]/g, '_')}.json`;
const json = (value) => `${JSON.stringify(value, null, 1)}\n`;

// ---------- Skills en SKILL.md (en-tête name/description, puis les consignes) ----------

const yamlLine = (v) => JSON.stringify(String(v || '').replace(/\s+/g, ' ').trim());
const skillDir = (id) => String(id).replace(/[^\w.-]/g, '_');

export function skillToMd(s) {
  const head = [`name: ${yamlLine(s.name || s.id)}`, `description: ${yamlLine(s.description)}`];
  if (skillDir(s.id) !== s.id) head.push(`mia-id: ${yamlLine(s.id)}`);
  if (s.context) head.push(`mia-context: ${yamlLine(s.context)}`);
  if (envNames(s.env).length) head.push(`mia-env: ${yamlLine(envNames(s.env).join(', '))}`);
  // Provenance d'un skill installé depuis un catalogue partagé (lib/catalog.js) : JSON sur une ligne.
  if (s.source && typeof s.source === 'object') head.push(`mia-source: ${JSON.stringify(s.source)}`);
  return `---\n${head.join('\n')}\n---\n\n${String(s.prompt || '').trim()}\n`;
}

export function skillFromMd(dir, text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  const meta = {};
  for (const line of (m ? m[1] : '').split(/\r?\n/)) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    try { if (/^".*"$/.test(v)) v = JSON.parse(v); } catch { /* gardé tel quel */ }
    meta[kv[1]] = v.replace(/^'(.*)'$/, '$1');
  }
  const prompt = (m ? m[2] : text).trim();
  if (!prompt) return null;
  let source = null;
  try { source = meta['mia-source'] ? JSON.parse(meta['mia-source']) : null; } catch { /* provenance illisible : skill local */ }
  return { id: meta['mia-id'] || dir, name: meta.name || dir, description: meta.description || '', prompt,
    ...(meta['mia-context'] ? { context: meta['mia-context'] } : {}), ...(envNames(meta['mia-env']).length ? { env: envNames(meta['mia-env']) } : {}),
    ...(source && typeof source === 'object' ? { source } : {}) };
}

/** État distant (format de mergeState) → fichiers du dépôt. */
export function toFiles(remote, auth) {
  const { conversations = [], pages = [], todos = [], sprints = [], meetings = [], crs = [], topics = [], people = [], usage = [], voices, agenda, customSkills, memories, favorites, tabMarks, focus, meetingKits, repoNotes, ...state } = remote;
  // todo.md : copie lisible de la to-do (jamais relue, todos.json fait foi).
  const files = { 'todos.json': json(todos), 'todo.md': renderTodosMarkdown(todos) };
  if (customSkills) {
    state.skillOrder = customSkills.map((x) => x.id);
    for (const x of customSkills) files[`skills/${skillDir(x.id)}/SKILL.md`] = skillToMd(x);
  }
  if (memories) files['memories.json'] = json(memories);
  if (favorites) files['favorites.json'] = json(favorites);
  if (tabMarks) files['tabmarks.json'] = json(tabMarks);
  if (focus) files['focus.json'] = json(focus);
  if (meetingKits) files['kits.json'] = json(meetingKits);
  if (repoNotes) files['repos.json'] = json(repoNotes);
  files['state.json'] = json(state);
  if (voices && Object.keys(voices).length) files['voices.json'] = json(voices);
  if (agenda && (Object.keys(agenda.days || {}).length || Object.keys(agenda.preps || {}).length)) files['agenda.json'] = json(agenda);
  if (auth) files['secrets.json'] = json(auth);
  const lists = { conversations, pages, sprints, meetings, crs, topics, people, usage };
  for (const key of LISTS) for (const item of lists[key]) files[`${key}/${fileName(item.id)}`] = json(item);
  for (const cr of crs) files[`crs/${fileName(cr.id).replace(/\.json$/, '.md')}`] = crToMarkdown(cr); // copie lisible, jamais relue
  for (const t of topics) files[`topics/${fileName(t.id).replace(/\.json$/, '.md')}`] = topicToMarkdown(t);
  return files;
}

// Un fichier JSON du dépôt qui existe mais ne se lit pas (JSON invalide, marqueurs de conflit, mauvais type) n'est jamais
// pris pour « absent » : la fusion à trois lirait « absent du dépôt + inchangé ici » comme une suppression faite ailleurs, et
// effacerait skills et souvenirs ici, dans le dépôt, puis sur les autres ordinateurs. La synchronisation s'arrête donc avant
// toute écriture. Même règle pour les fichiers par élément (conversations/…, pages/…) : sans copie locale, un fichier ignoré
// serait retiré du dépôt au commit suivant ; l'erreur le laisse en place, à corriger ou à restaurer depuis l'historique.
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const SINGLE_FILES = [['todos.json', 'todos', Array.isArray], ['voices.json', 'voices', isObject], ['agenda.json', 'agenda', isObject],
  ['memories.json', 'memories', Array.isArray], ['favorites.json', 'favorites', Array.isArray], ['tabmarks.json', 'tabMarks', Array.isArray], ['focus.json', 'focus', Array.isArray], ['kits.json', 'meetingKits', Array.isArray], ['repos.json', 'repoNotes', Array.isArray]];
/** Contenu JSON d'un fichier du dépôt, undefined s'il n'y est pas ; illisible ou d'un autre type que prévu : noté dans `bad`. */
function parseFile(contents, path, shape, bad) {
  if (contents[path] === undefined) return undefined;
  try { const value = JSON.parse(contents[path]); if (shape(value)) return value; } catch { /* noté ci-dessous */ }
  bad.push(path);
  return undefined;
}
function unreadable(paths) {
  const names = `${paths.slice(0, 3).join(', ')}${paths.length > 3 ? ` et ${paths.length - 3} autre(s)` : ''}`;
  return new Error(paths.length > 1
    ? `Fichiers illisibles dans le dépôt : ${names}. Rien n’a été modifié. Corrigez-les ou restaurez-les depuis l’historique du dépôt, puis relancez la synchronisation.`
    : `Fichier illisible dans le dépôt : ${names}. Rien n’a été modifié. Corrigez-le ou restaurez-le depuis l’historique du dépôt, puis relancez la synchronisation.`);
}

/** Fichiers du dépôt → état distant, et jetons déposés (secrets.json, `auth`). Erreur si un fichier présent est illisible. */
function readFiles(contents) {
  const bad = [];
  // Fichier absent (premier dépôt, ancien format) : cas normal, rien à lire.
  const remote = { ...parseFile(contents, 'state.json', isObject, bad) };
  // Skills : un SKILL.md chacun, dans l'ordre de skillOrder. Sans skillOrder, ancien format (skills dans state.json).
  const { skillOrder } = remote;
  delete remote.skillOrder;
  if (Array.isArray(skillOrder)) {
    const skills = [];
    for (const [path, text] of Object.entries(contents)) {
      const dir = /^skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1];
      const skill = dir && skillFromMd(dir, text);
      if (skill) skills.push(skill);
    }
    const rank = (id) => { const i = skillOrder.indexOf(id); return i < 0 ? Infinity : i; };
    remote.customSkills = skills.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  }
  for (const [path, key, shape] of SINGLE_FILES) {
    const value = parseFile(contents, path, shape, bad);
    if (value !== undefined) remote[key] = value;
  }
  for (const key of LISTS) {
    remote[key] = [];
    for (const path of Object.keys(contents)) {
      if (!path.startsWith(`${key}/`) || !path.endsWith('.json')) continue; // copies lisibles (.md) et fichiers étrangers : jamais relus
      const item = parseFile(contents, path, isObject, bad);
      if (item) remote[key].push(item);
    }
  }
  const auth = parseFile(contents, 'secrets.json', isObject, bad);
  if (bad.length) throw unreadable(bad);
  return { remote, auth };
}
/** Fichiers du dépôt → état distant (format de mergeState). */
export const fromFiles = (contents) => readFiles(contents).remote;

/** « apps/<id>/<fichier> » → « <id>/<fichier> », ou null (hors apps, fichier caché, node_modules). */
export function appPath(path) {
  const m = /^apps\/(.+)$/.exec(path);
  const segs = m ? m[1].split('/') : [];
  if (segs.length < 2 || !APP_ID.test(segs[0])) return null;
  return segs.slice(1).every((x) => /^[\w.\- ]+$/.test(x) && !x.startsWith('.') && x !== 'node_modules') ? m[1] : null;
}

/**
 * Applications locales ↔ dossier apps/ du dépôt, fichier par fichier (planAppsSync). Les fichiers reçus sont écrits
 * aussitôt par l'hôte natif ; ceux à envoyer rendent les entrées de l'arbre du prochain commit.
 */
async function syncApps(gh, repo, settings, treeItems, base) {
  const { files, skipped } = await appsSyncFiles(settings);
  const remote = {};
  for (const t of treeItems) {
    const rel = t.type === 'blob' && appPath(t.path);
    if (rel && !(t.size > APP_FILE_MAX) && !skipped.includes(rel)) remote[rel] = t.sha;
  }
  const local = Object.fromEntries(files.map((f) => [f.path, f.sha]));
  const plan = planAppsSync(local, remote, base, await appsChoices());
  // Liste coupée par l'hôte (2000 fichiers) : ce qui y manque n'a pas été supprimé.
  if (files.length >= APP_FILES_MAX) { for (const path of plan.removeRemote) plan.next[path] = base[path] || remote[path]; plan.removeRemote = []; }
  const received = [];
  await inPool(plan.pull, 6, async (path) => {
    received.push({ path, base64: (await gh(`/repos/${repo}/git/blobs/${remote[path]}`)).content.replace(/\n/g, '') });
  });
  for (let i = 0; i < Math.max(received.length, plan.removeLocal.length ? 1 : 0); i += 20) {
    await appsPutFiles(settings, received.slice(i, i + 20), i ? [] : plan.removeLocal);
  }
  const treeEntries = [];
  await inPool(plan.push, 4, async (path) => {
    const blob = await gh(`/repos/${repo}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: await appsGetFile(settings, path), encoding: 'base64' }) });
    treeEntries.push({ path: `apps/${path}`, mode: '100644', type: 'blob', sha: blob.sha });
  });
  for (const path of plan.removeRemote) treeEntries.push({ path: `apps/${path}`, mode: '100644', type: 'blob', sha: null });
  return { treeEntries, next: plan.next, missing: plan.missing, count: new Set(Object.keys(plan.next).map((p) => p.split('/')[0]).filter((id) => !plan.missing.includes(id))).size };
}

async function inPool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(size, queue.length) }, async () => { while (queue.length) await fn(queue.shift()); }));
}

let running = null;
export function githubSync() {
  running ||= (async () => {
    for (let attempt = 0; ; attempt++) {
      // Dépôt modifié entre la lecture et l'écriture (autre ordinateur) : on relit et on réessaie, un peu plus tard
      // à chaque fois pour ne pas retomber sur la synchronisation de l'autre.
      try { return await doGithubSync(); } catch (e) { if (!(e instanceof Conflict) || attempt >= 3) throw e; }
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1) + Math.random() * 1000));
    }
  })().catch(async (e) => {
    const previous = await githubSyncStatus();
    await chrome.storage.local.set({ githubSyncStatus: { ...previous, error: e.message } });
    throw e;
  }).finally(() => { running = null; });
  return running;
}

async function doGithubSync() {
  const { repo, branch: wanted, token, extras } = await githubConfig();
  const gh = client(token);
  const info = await gh(`/repos/${repo}`);
  if (!info.private) throw new Error(`Le dépôt ${repo} est public : Mia ne synchronise qu’avec un dépôt privé.`);
  const branch = wanted || info.default_branch || 'main';

  // Dépôt vide : un premier commit (README) crée la branche, l'API des arbres en a besoin.
  let head = null;
  try { head = (await gh(`/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`)).object.sha; } catch (e) {
    if (e.status !== 404 && e.status !== 409) throw e;
    if (info.size !== 0 && e.status === 404 && wanted) throw new Error(`Branche « ${branch} » introuvable dans ${repo}.`);
    await gh(`/repos/${repo}/contents/README.md`, { method: 'PUT', body: JSON.stringify({ message: 'Mia : création du dépôt de synchronisation', branch, content: toBase64('# Mia\n\nDonnées synchronisées par l’extension Mia. Ne pas modifier à la main.\n') }) });
    head = (await gh(`/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`)).object.sha;
  }
  const commit = await gh(`/repos/${repo}/git/commits/${head}`);
  const tree = await gh(`/repos/${repo}/git/trees/${commit.tree.sha}?recursive=1`);
  // Liste coupée par l'API (dépôt trop volumineux) : les fichiers manquants passeraient pour supprimés ailleurs.
  if (tree.truncated) throw new Error('Dépôt GitHub : liste des fichiers incomplète (dépôt trop volumineux pour être lu en une fois). Rien n’a été modifié. Allégez le dépôt (fichiers étrangers à Mia, dossiers d’applications volumineux), puis relancez la synchronisation.');
  const entries = Object.fromEntries(tree.tree.filter((t) => t.type === 'blob' && MANAGED.test(t.path)).map((t) => [t.path, t.sha]));

  // Fichiers inchangés depuis la dernière synchronisation : leur contenu a déjà été fusionné ici, la copie
  // locale en tient lieu (pas de téléchargement). Seuls les fichiers modifiés ailleurs sont lus.
  const cacheKey = `${repo}#${branch}`;
  const { githubSyncCache: cache = {} } = await chrome.storage.local.get('githubSyncCache');
  const known = cache.key === cacheKey ? cache.shas || {} : {};
  // Réglages et raccourcis échangés à la dernière synchronisation (sans secrets) : base de leur fusion champ par champ.
  // Un cache : absent (mise à jour de Mia, autre dépôt), la section la plus récente gagne en bloc, comme avant.
  const fieldsBase = cache.key === cacheKey ? cache.fields || null : null;
  const convBase = cache.key === cacheKey ? cache.convs || null : null; // messages de chaque conversation, connus des deux côtés
  // État de cet ordinateur, dans la forme attendue par la fusion. Relu juste avant d'écrire : les téléchargements durent, et
  // ce qui a été fait pendant (tâche, réponse, suppression) ne doit pas être remplacé par l'état d'avant.
  const gather = async () => {
  const local = await readLocal();
  // Transcriptions de l'enregistreur (option, cochée par défaut) : elles voyagent dans la liste « meetings » (cf. recToSync).
  const { recMeetings = [] } = extras.transcripts ? await chrome.storage.local.get('recMeetings') : {};
  if (extras.transcripts) local.meetings = [...(local.meetings || []), ...recToSync(recMeetings)];
  // Annuaire des personnes (recSettings.nicknames) : éléments « people » datés d'après le cliché de la synchronisation précédente.
  const dirBefore = await getDirectory();
  const { peopleSnapshot: snapshot = null } = await chrome.storage.local.get('peopleSnapshot');
  const mine = peopleToSync(dirBefore, snapshot);
  local.people = mine.items;
  local.tombstones = { ...(local.tombstones || {}), ...mine.removed };
  local.usage = await usageToSync();
  return { local, recMeetings, dirBefore, snapshot };
  };
  const { local } = await gather();
  const localById = Object.fromEntries(LISTS.map((key) => [key, new Map((local[key === 'crs' ? 'crDocs' : key] || []).map((x) => [fileName(x.id), x]))]));
  const contents = {};
  const toFetch = [];
  for (const [path, sha] of Object.entries(entries)) {
    if (EXPORT_ONLY.test(path)) continue;
    const [key, name] = path.split('/');
    if (name && known[path] === sha) {
      const item = localById[key]?.get(name);
      // Sans l'option « conversations complètes », la copie locale est allégée comme à l'envoi.
      // Élément privé sans l'option « 1 to 1 » : le dépôt garde la version déposée, sa copie d'ici n'en tient pas lieu
      // (ce qui a été écrit depuis partirait malgré la case décochée).
      if (item && !(item.private && !extras.private)) { contents[path] = JSON.stringify(key === 'conversations' && !extras.full ? slimConversation(item) : item); continue; }
    }
    toFetch.push(path);
  }
  await inPool(toFetch, 8, async (path) => {
    contents[path] = fromBase64((await gh(`/repos/${repo}/git/blobs/${entries[path]}`)).content);
  });
  // Lus et vérifiés avant toute écriture, ici comme dans le dépôt : un fichier illisible arrête tout (cf. readFiles).
  const { remote, auth: remoteAuth } = readFiles(contents);
  // Anciennes conversations (lib/oldchats.js) : leurs fiches seulement, celles d'ici si le fichier n'a pas changé. Une fiche sans
  // fichier ne sert plus ; une fiche connue ici dont le fichier est toujours là est gardée, même si la liste du dépôt l'a perdue.
  const oldFiles = Object.fromEntries(tree.tree.filter((t) => t.type === 'blob' && (t.path === OLD_INDEX || t.path.startsWith(OLD_DIR))).map((t) => [t.path, t.sha]));
  const { oldConvs } = await chrome.storage.local.get('oldConvs');
  const knownCards = oldConvs?.key === cacheKey ? oldConvs.items || [] : [];
  let cards = knownCards;
  if (oldFiles[OLD_INDEX] && !(cache.key === cacheKey && cache.oldIndex === oldFiles[OLD_INDEX])) {
    const bad = [];
    const theirs = parseFile({ [OLD_INDEX]: fromBase64((await gh(`/repos/${repo}/git/blobs/${oldFiles[OLD_INDEX]}`)).content) }, OLD_INDEX, Array.isArray, bad);
    if (bad.length) throw unreadable(bad);
    const ids = new Set(theirs.map((x) => x.id));
    cards = [...theirs, ...knownCards.filter((x) => !ids.has(x.id))];
  }
  cards = cards.filter((x) => x?.id && oldFiles[OLD_DIR + fileName(x.id)]);
  remote.usage = keptMonths(remote.usage);
  // État de la dernière synchronisation, pour savoir qui a changé quoi (fusion à trois des skills et des souvenirs), y compris
  // depuis GitHub à la main ou un ordinateur à une version précédente : empreintes des SKILL.md, et souvenirs d'alors.
  let memoriesBase = null;
  if (known['memories.json']) {
    try { memoriesBase = JSON.parse(known['memories.json'] === entries['memories.json'] ? contents['memories.json'] : fromBase64((await gh(`/repos/${repo}/git/blobs/${known['memories.json']}`)).content)); } catch { /* ancien contenu introuvable : tout est réuni */ }
    if (!Array.isArray(memoriesBase)) memoriesBase = null;
  }
  const skillShasOf = async (mine = [], theirs = []) => Object.fromEntries(await Promise.all([...new Map([...theirs, ...mine].map((x) => [x.id, x])).keys()].map(async (id) => {
    const path = `skills/${skillDir(id)}/SKILL.md`;
    const l = mine.find((x) => x.id === id);
    return [id, { base: known[path], l: l && await gitBlobSha(skillToMd(l)), r: entries[path] }];
  })));

  // Première synchronisation avec CE dépôt (et cette branche) : un profil qui change de dépôt reçoit ce
  // qui s'y trouve, ses réglages tout juste modifiés n'écrasent pas ceux des autres ordinateurs.
  const { githubSyncStatus: last } = await chrome.storage.local.get('githubSyncStatus');
  const first = !last?.lastSync || last.repo !== repo || last.branch !== branch;
  // Fusion et écriture d'un trait, sous le verrou du stockage, à partir de l'état du moment.
  const merged = await exclusive(async () => {
  const { local, recMeetings, dirBefore, snapshot } = await gather();
  const { fresh, echoes } = splitEchoes(remote.conversations, cards, new Set(local.conversations.map((c) => c.id)));
  const merged = mergeState(local, { ...remote, conversations: fresh }, Date.now(), { first, extras, memoriesBase, fieldsBase, convBase, skillShas: await skillShasOf(local.customSkills, remote.customSkills) });
  // Clés laissées de côté (adresse du service changée ailleurs) : notées tout de suite, pour survivre à un nouvel essai.
  const lost = merged.local.settings ? lostKeys(local.settings, merged.local.settings) : [];
  const cleared = [...new Set([...stillMissing(last?.keysCleared, merged.local.settings || local.settings), ...lost])];
  if (lost.length) await chrome.storage.local.set({ githubSyncStatus: { ...last, keysCleared: cleared } });
  merged.keysCleared = cleared;
  if (extras.transcripts) {
    const { rec, legacy } = splitMeetings(merged.local.meetings, recMeetings, merged.local.tombstones);
    merged.local.meetings = legacy;
    // Écrite à part : l'enregistreur ouvert relit recMeetings et y ajoute les réunions reçues (record/recorder.js).
    if (JSON.stringify(rec) !== JSON.stringify(recMeetings)) await chrome.storage.local.set({ recMeetings: rec });
  }
  // Annuaire reçu : écrit dans les réglages de l'enregistreur seulement s'il a changé.
  const mergedPeople = merged.local.people || [];
  delete merged.local.people; // pas une clé de stockage
  const dirAfter = peopleFromSync(dirBefore, mergedPeople);
  if (formatDirectory(dirAfter) !== formatDirectory(dirBefore)) {
    const { recSettings = {} } = await chrome.storage.local.get('recSettings');
    await chrome.storage.local.set({ recSettings: { ...recSettings, nicknames: formatDirectory(dirAfter) } });
  }
  const snapshotNow = peopleSnapshot(mergedPeople);
  if (JSON.stringify(snapshotNow) !== JSON.stringify(snapshot)) await chrome.storage.local.set({ peopleSnapshot: snapshotNow });
  // Consommation : chaque ordinateur garde la main sur ses mois, seuls ceux des autres sont écrits (rangés à part).
  await usageFromSync(merged.local.usage);
  delete merged.local.usage; // pas une clé de stockage
  await applyLocal(merged.local);
  const { convKept = {} } = await chrome.storage.local.get('convKept');
  const { tombstones } = merged.local;
  merged.old = planOld({ local: merged.local.conversations, outgoing: [...merged.remote.conversations, ...echoes.filter((c) => !(tombstones[c.id] >= stampOf(c)))],
    remoteIds: new Set(remote.conversations.map((c) => c.id)), cards, tombstones, kept: convKept, privates: extras.private, slim: extras.full ? (c) => c : slimConversation });
  merged.remote.conversations = merged.old.outgoing;
  return merged;
  });

  // Jetons de connexion (option) : reçus seulement si cet appareil n'en a pas.
  let auth = null;
  if (extras.secrets) {
    const theirs = remoteAuth || {};
    const mine = await chrome.storage.local.get(AUTH_KEYS);
    const missing = Object.fromEntries(AUTH_KEYS.filter((k) => !mine[k] && theirs[k]).map((k) => [k, theirs[k]]));
    if (Object.keys(missing).length) await chrome.storage.local.set(missing);
    auth = Object.fromEntries(AUTH_KEYS.map((k) => [k, mine[k] || theirs[k]]).filter(([, v]) => v));
    if (!Object.keys(auth).length) auth = null;
  } else if (remoteAuth) auth = remoteAuth; // déposés par un autre appareil : laissés

  // Un seul commit avec les fichiers modifiés et supprimés.
  const files = toFiles(merged.remote, auth);
  const shas = {};
  const changes = [];
  for (const [path, text] of Object.entries(files)) {
    shas[path] = await gitBlobSha(text);
    if (entries[path] !== shas[path]) changes.push({ path, text });
  }
  const removed = Object.keys(entries).filter((path) => !(path in files));
  // Anciennes conversations : hors des fichiers que Mia compare un à un (une version d'avant n'y touche pas non plus).
  const { old } = merged;
  const oldTexts = Object.fromEntries(old.write.map(({ id, conv }) => [OLD_DIR + fileName(id), json(conv)]));
  if (old.cards.length || oldFiles[OLD_INDEX]) oldTexts[OLD_INDEX] = json(old.cards);
  let oldIndex = oldFiles[OLD_INDEX];
  for (const [path, text] of Object.entries(oldTexts)) {
    const sha = await gitBlobSha(text);
    if (path === OLD_INDEX) oldIndex = sha;
    if (oldFiles[path] !== sha) changes.push({ path, text });
  }
  removed.push(...old.remove.map((id) => OLD_DIR + fileName(id)).filter((path) => oldFiles[path] && !(path in oldTexts)));
  // Taille du dépôt par dossier (contenu après cette synchronisation) ; repoKb : taille GitHub, historique compris (peut retarder).
  const sizes = Object.fromEntries(tree.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t.size || 0]));
  for (const [path, text] of Object.entries({ ...files, ...oldTexts })) sizes[path] = new TextEncoder().encode(text).length;
  for (const path of removed) delete sizes[path];
  const groups = {};
  for (const [path, n] of Object.entries(sizes)) { const g = path === OLD_INDEX ? OLD_DIR.slice(0, -1) : path.includes('/') ? path.split('/')[0] : 'autres'; groups[g] = (groups[g] || 0) + n; }
  const size = { total: Object.values(groups).reduce((a, b) => a + b, 0), groups, repoKb: info.size || 0 };

  // Applications locales (si activées) : une erreur (hôte natif absent…) n'empêche pas le reste.
  const settings = await getSettings();
  let apps = null;
  if (appsEnabled(settings)) {
    const dir = appsDir(settings);
    const base = cache.key === cacheKey && cache.appsDir === dir ? cache.apps || {} : {};
    try { apps = { dir, ...(await syncApps(gh, repo, settings, tree.tree, base)) }; } catch (e) {
      apps = { dir, error: e.message, treeEntries: [], next: base };
    }
  }
  const appEntries = apps?.treeEntries || [];

  let newHead = head;
  if (changes.length || removed.length || appEntries.length) {
    const treeEntries = [...appEntries];
    await inPool(changes, 6, async ({ path, text }) => {
      if (text.length <= INLINE_MAX) { treeEntries.push({ path, mode: '100644', type: 'blob', content: text }); return; }
      const blob = await gh(`/repos/${repo}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: toBase64(text), encoding: 'base64' }) });
      treeEntries.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
    });
    for (const path of removed) treeEntries.push({ path, mode: '100644', type: 'blob', sha: null });
    const newTree = await gh(`/repos/${repo}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: commit.tree.sha, tree: treeEntries }) });
    const summary = `${changes.length} modifié(s), ${removed.length} supprimé(s)${appEntries.length ? `, ${appEntries.length} fichier(s) d’apps` : ''}`;
    const created = await gh(`/repos/${repo}/git/commits`, { method: 'POST', body: JSON.stringify({ message: `Mia : synchronisation (${summary})`, tree: newTree.sha, parents: [head] }) });
    try {
      await gh(`/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: created.sha, force: false }) });
    } catch (e) {
      if (e.status === 422 || e.status === 409) throw new Conflict('Le dépôt a changé pendant la synchronisation (autre ordinateur) : nouvel essai à la prochaine synchronisation.');
      throw e;
    }
    newHead = created.sha;
  }
  const appsCache = apps ? { apps: apps.next, appsDir: apps.dir } : cache.key === cacheKey ? { apps: cache.apps, appsDir: cache.appsDir } : {};
  // Commit fait : les anciennes qu'il a rangées quittent l'ordinateur. Avant le cache : interrompue ici, la prochaine synchronisation relit leurs fiches.
  const gone = await settleOld(cacheKey, old.cards, old.drop);
  await chrome.storage.local.set({ githubSyncCache: { key: cacheKey, shas, fields: merged.fieldsBase, convs: merged.convBase, oldIndex, ...appsCache } });
  // Réponses appliquées (apps disparues) : une prochaine disparition redemandera.
  if (apps && !apps.error && Object.keys(await appsChoices()).length) await chrome.storage.local.remove('appsGone');
  const status = { lastSync: Date.now(), error: '', commit: newHead, repo, branch, conversations: merged.local.conversations.length - gone, ...(old.cards.length ? { oldConversations: old.cards.length } : {}), size,
    settingsReceived: merged.local.settings !== undefined,
    ...(merged.keysCleared.length ? { keysCleared: merged.keysCleared } : {}),
    // Transcriptions de l'enregistreur présentes dans le dépôt après cette synchronisation (id → horodatage) : la page d'enregistrement s'en sert pour son indicateur « sauvegardée ».
    ...(extras.transcripts ? { recSynced: Object.fromEntries((merged.remote.meetings || []).filter((m) => m.rec).map((m) => [m.id, m.updatedAt || 0])) } : {}),
    ...(apps ? { apps: apps.error ? undefined : apps.count, appsError: apps.error || '' } : {}),
    ...((apps?.error ? last?.appsMissing : apps?.missing)?.length ? { appsMissing: apps.error ? last.appsMissing : apps.missing } : {}) };
  await chrome.storage.local.set({ githubSyncStatus: status });
  return status;
}
