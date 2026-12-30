// Synchronisation entre appareils via un dépôt GitHub privé (lib/githubsync.js).
// Synchronisés : réglages (sans les secrets), skills, mémoire, conversations, pages générées,
// to-do, sprints, réunions transcrites, comptes rendus et sujets (texte uniquement), sauf ce qui vient des 1 to 1.
// Jamais synchronisés : jetons et clés (sauf option du dépôt privé), empreintes vocales (idem), 1 to 1.
import { getSettings, withFeatures, withSimple, DEFAULT_SETTINGS, PAGES_MAX, MEMORIES_MAX } from './storage.js';
import { exclusive, stampOf, textKey } from './lock.js';
import { readConversations, planConversations } from './convstore.js';
import { githubConfigured, githubSync, skillToMd } from './githubsync.js';

// shortcuts : favoris automatiques appris (lib/favorites.js), fusionnés champ par champ comme les réglages (mergeFields).
const SECTIONS = ['settings', 'customSkills', 'memories', 'shortcuts'];
const BY_ITEM = ['customSkills', 'memories']; // sections fusionnées élément par élément (mergeMemories, mergeSkills), plus en bloc
const BY_FIELD = SECTIONS.filter((k) => !BY_ITEM.includes(k)); // réglages et raccourcis : un objet, fusionné champ par champ
const TOMBSTONE_TTL = 90 * 86400000;

// ---------- Fusion ----------

/** Fusionne deux listes par identifiant : la version la plus récente gagne, les suppressions sont respectées. */
export function mergeItems(local = [], remote = [], tombstones = {}, limit = 300) {
  const map = new Map();
  for (const item of remote) map.set(item.id, item);
  // À date égale, la copie locale est conservée : elle seule contient le contexte complet des pages.
  for (const item of local) { const cur = map.get(item.id); if (!cur || stampOf(item) >= stampOf(cur)) map.set(item.id, item); }
  return [...map.values()]
    .filter((item) => !(tombstones[item.id] >= stampOf(item)))
    .sort((a, b) => stampOf(b) - stampOf(a))
    .slice(0, limit);
}

// Réponses retouchées par l'utilisateur (cases cochées, cellules, corrections : `editedAt` et `origin`, posés par
// tickConversation) : fusion réponse par réponse. La conversation la plus récente gagne toujours, mais une réponse retouchée
// plus récemment de l'autre côté est reprise, si c'est bien la même (même place, même texte d'origine : pas une réponse
// régénérée depuis). Champs absents (conversations d'avant) = jamais retouchée.
const originOf = (m) => m.origin || textKey(m.text);
/** `win` avec les retouches plus récentes de `lose`, et ce qu'il reste à en signaler au modèle (`ticks`) ; `win` tel quel s'il n'y en a pas. */
export function mergeEdits(win, lose) {
  const theirs = lose?.messages || [];
  const taken = [];
  const messages = (win.messages || []).map((m, i) => {
    const o = theirs[i];
    if (m.role !== 'assistant' || o?.role !== 'assistant' || !(o.editedAt > (m.editedAt || 0)) || originOf(o) !== originOf(m)) return m;
    taken.push(i);
    // Document (lib/doc.js) : ses versions suivent son texte.
    return { ...m, text: o.text, editedAt: o.editedAt, origin: originOf(o), ...(o.filled ? { filled: o.filled } : {}), ...(o.doc ? { doc: o.doc } : {}) };
  });
  if (!taken.length) return win;
  const { ticks: mine = [], ...rest } = win;
  const ticks = [...mine.filter((t) => !taken.includes(t.index)), ...(lose.ticks || []).filter((t) => taken.includes(t.index))];
  // Date avancée : la copie fusionnée remplace celle du dépôt, puis celle de l'autre ordinateur.
  return { ...rest, messages, ...(ticks.length ? { ticks } : {}), updatedAt: stampOf(win) + 1 };
}

// Conversation continuée sur deux ordinateurs entre deux synchronisations : la plus récente gagnait en entier, les échanges de
// l'autre étaient perdus. Avec les réponses connues des deux côtés à la dernière synchronisation (`base` : empreintes, gardées
// ici par lib/githubsync.js), on sait que chacun n'a fait qu'ajouter : les deux suites sont gardées, celle d'ici d'abord. Si
// l'un a repris la conversation plus haut (question modifiée, réponse régénérée), rien n'est réuni : la plus récente gagne.
const turnKey = (m) => `${m.role === 'user' ? 'u' : 'a'}${originOf(m)}`;
export const turnKeys = (conv) => (conv?.messages || []).map(turnKey);
/** Échanges : une question et ce qui la suit, jusqu'à la question suivante. */
function exchanges(messages) {
  const out = [];
  for (const m of messages) { if (m.role === 'user' || !out.length) out.push([]); out.at(-1).push(m); }
  return out;
}
/** Même échange, l'un pouvant n'avoir encore que le début (réponse pas encore arrivée). */
const sameExchange = (a, b) => { const [x, y] = [a.map(turnKey), b.map(turnKey)]; return x.slice(0, y.length).every((k, i) => y[i] === k); };
/** Réunit deux suites : celle d'ici, puis les échanges de là-bas qu'elle n'a pas ; un échange commun est pris dans sa version complète. */
function joinTails(here, there) {
  const [mine, theirs] = [exchanges(here), exchanges(there)];
  const pairs = new Map(); // place ici → place là-bas
  const left = new Set(theirs.keys());
  mine.forEach((e, i) => { for (const j of left) if (sameExchange(e, theirs[j])) { pairs.set(i, j); left.delete(j); break; } });
  // Tout ce qui est ici est déjà là-bas : l'ordre du dépôt (déjà réuni par l'autre ordinateur) est repris.
  if (pairs.size === mine.length) {
    const back = new Map([...pairs].map(([i, j]) => [j, i]));
    return theirs.flatMap((e, j) => (back.has(j) && mine[back.get(j)].length > e.length ? mine[back.get(j)] : e));
  }
  return [...mine.map((e, i) => (pairs.has(i) && theirs[pairs.get(i)].length > e.length ? theirs[pairs.get(i)] : e)), ...[...left].map((j) => theirs[j])].flat();
}
/** `win` (copie la plus récente) avec les échanges ajoutés de l'autre côté ; `win` lui-même s'il n'y en a pas ou si l'on ne sait pas. */
export function mergeTurns(win, mine, theirs, base) {
  const n = base?.length;
  const extends_ = (c) => { const keys = turnKeys(c); return keys.length >= n && base.every((k, i) => keys[i] === k); };
  if (!n || !extends_(mine) || !extends_(theirs)) return win;
  const tail = joinTails(mine.messages.slice(n), theirs.messages.slice(n));
  const messages = [...win.messages.slice(0, n), ...tail];
  if (messages.length === win.messages.length && messages.every((m, i) => turnKey(m) === turnKey(win.messages[i]))) return win;
  const ticks = win.ticks?.map((t) => ({ ...t, index: messages.indexOf(win.messages[t.index]) })).filter((t) => t.index >= 0);
  return { ...win, messages, ...(ticks ? { ticks } : {}), updatedAt: Math.max(stampOf(mine), stampOf(theirs)) + 1 };
}
/** Copie reçue, allégée pour le voyage : les images et le contenu des pages encore gardés ici sont rendus à ses messages. */
export function keepContext(win, mine) {
  if (win === mine || !mine?.messages) return win;
  let changed = false;
  const messages = (win.messages || []).map((m, i) => {
    const o = mine.messages[i];
    if (!o || turnKey(o) !== turnKey(m) || m.editedAt || o.editedAt) return m;
    const back = Object.fromEntries(['api', 'images'].filter((k) => m[k] === undefined && o[k] !== undefined).map((k) => [k, o[k]]));
    if (!Object.keys(back).length) return m;
    changed = true;
    return { ...m, ...back };
  });
  return changed ? { ...win, messages } : win;
}

export function mergeTombstones(a = {}, b = {}, now = Date.now()) {
  const out = {};
  for (const [id, ts] of [...Object.entries(a), ...Object.entries(b)]) {
    if (now - ts < TOMBSTONE_TTL) out[id] = Math.max(out[id] || 0, ts);
  }
  return out;
}

// Les secrets ne quittent jamais l'appareil.
// Clés et jetons rangés dans les réglages. Le jeton du dépôt GitHub de synchronisation ne quitte jamais l'appareil.
const SECRET_PATHS = ['anthropic.apiKey', 'models.pat', 'custom.apiKey', 'transcription.api.apiKey',
  'services.datadog.apiKey', 'services.datadog.appKey', 'services.gitlab.token', 'services.tempo.token', 'usage.githubToken', 'images.apiKey', 'maps.apiKey'];
// Clé → adresse (ou service) à qui elle est destinée : si l'adresse reçue d'un autre ordinateur mène ailleurs, la clé d'ici
// ne la suit pas (elle serait envoyée à un autre serveur). À ressaisir : `lostKeys`, dit à l'utilisateur.
const KEY_TARGET = {
  'custom.apiKey': ['custom.baseUrl', 'Compatible OpenAI'], 'transcription.api.apiKey': ['transcription.api.baseUrl', 'transcription en ligne'],
  'services.tempo.token': ['services.jira.baseUrl', 'Tempo'],
  'services.gitlab.token': ['services.gitlab.baseUrl', 'GitLab'], 'services.datadog.apiKey': ['services.datadog.site', 'Datadog'],
  'services.datadog.appKey': ['services.datadog.site', 'Datadog'], 'images.apiKey': ['images.service', 'génération d’images'],
};
const originOfUrl = (v) => { const t = String(v || '').trim(); try { return new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`).origin; } catch { return t.toLowerCase(); } };
/** La clé `path` d'ici vaut-elle encore pour l'adresse des réglages `next` ? Adresse vidée : la clé n'est envoyée nulle part, gardée. */
function keyFits(path, local, next) {
  const target = KEY_TARGET[path]?.[0];
  const to = target && getPath(next, target);
  return !to || originOfUrl(to) === originOfUrl(getPath(local, target));
}
/** Clés présentes dans `before` et absentes de `after` : noms des services. */
export const lostKeys = (before, after) => [...new Set(Object.entries(KEY_TARGET).filter(([path]) => getPath(before, path) && !getPath(after, path)).map(([, [, name]]) => name))];
/** Services de `names` dont la clé manque encore. */
export const stillMissing = (names = [], settings) => names.filter((name) => Object.entries(KEY_TARGET).some(([path, [, n]]) => n === name && !getPath(settings, path)));
const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
function setPath(obj, path, value) {
  const keys = path.split('.');
  const out = { ...obj };
  let cur = out;
  for (const k of keys.slice(0, -1)) { cur[k] = { ...(cur[k] || {}) }; cur = cur[k]; }
  cur[keys[keys.length - 1]] = value;
  return out;
}

// Dossiers choisis sur cet ordinateur : ils n'ont de sens que sur lui, ni envoyés ni reçus. De même le terminal du
// chat : l'activer ici n'ouvre pas un terminal sur les autres ordinateurs (dont Mia à distance).
// Développer avec Mia : de même, l'accès aux dépôts de code se donne ordinateur par ordinateur.
// topicsCadre : un profil Chrome pour le travail et un autre pour le reste peuvent partager le même dépôt.
// Autorisations de l'agent et applications approuvées : données ordinateur par ordinateur, sinon qui peut écrire dans le
// dépôt de synchronisation pourrait y déposer une application avec son autorisation de s'exécuter.
const LOCAL_PATHS = ['copilotCli.workdir', 'apps.dir', 'experimental.code', 'code.dir', 'experimental.terminal', 'copilotCli.allowAll', 'copilotCli.shellWrite', 'apps.approved', 'topicsCadre'];
const unset = (path) => (path === 'apps.approved' ? {} : '');
/**
 * `there` : réglages déjà dans le dépôt. Les dossiers qu'une version d'avant (build 32) y a déposés sont laissés tels quels :
 * vidés, ils effaceraient ceux d'un ordinateur resté à cette version. Les versions à jour ne les lisent plus.
 */
function withoutSecrets(settings, { secrets = false } = {}, there = null) {
  let out = settings;
  for (const path of LOCAL_PATHS) if (getPath(out, path) || getPath(there, path)) out = setPath(out, path, getPath(there, path) || unset(path));
  // Dossier du dépôt de Mia (ancien réglage, lib/selfimprove.js) : un chemin ne vaut que sur son ordinateur.
  if (out.selfImprove) { out = { ...out }; delete out.selfImprove; }
  if (!secrets) for (const path of SECRET_PATHS) out = setPath(out, path, '');
  if (out.sync?.github) out = setPath(out, 'sync.github.token', '');
  // Variables des skills : des jetons le plus souvent, traitées comme les autres secrets.
  if (!secrets && out.skillEnv) out = { ...out, skillEnv: {} };
  return out;
}
/** Réglages reçus : les secrets de cet appareil sont gardés (ceux reçus ne comblent qu'un vide, si `secrets`). */
function keepLocalSecrets(remote, local, { secrets = false } = {}) {
  let out = {
    ...remote,
    // Le dépôt GitHub est celui de cet ordinateur : sans lui, plus de synchronisation.
    sync: {
      ...remote.sync,
      github: local.sync?.github?.repo ? local.sync.github : { ...(remote.sync?.github || {}), token: local.sync?.github?.token || '' },
    },
    transcription: {
      ...remote.transcription,
      // Un appareil resté sur une version sans combinaisons modèle + langue (avant la 1.26) n'efface pas celles d'ici.
      ...(!remote.transcription?.combos?.length && local.transcription?.combos?.length ? { combos: local.transcription.combos, comboId: local.transcription.comboId } : {}),
    },
  };
  for (const path of SECRET_PATHS) out = setPath(out, path, (keyFits(path, local, remote) && getPath(local, path)) || (secrets && getPath(remote, path)) || '');
  for (const path of LOCAL_PATHS) if (getPath(out, path) || getPath(local, path)) out = setPath(out, path, getPath(local, path) || unset(path));
  if (local.selfImprove) out.selfImprove = local.selfImprove; else delete out.selfImprove; // chemin d'un autre ordinateur : ignoré
  // Variables des skills : celles d'ici ; avec l'option, la version reçue (plus récente) si elle en a.
  const has = (o) => o && typeof o === 'object' && Object.keys(o).length > 0;
  const skillEnv = secrets && has(remote.skillEnv) ? remote.skillEnv : has(local.skillEnv) ? local.skillEnv : null;
  if (skillEnv) out.skillEnv = skillEnv; else delete out.skillEnv;
  return out;
}

// ---------- Réglages : fusion à trois, champ par champ ----------
// Avant, la section la plus récente gagnait en bloc : un modèle choisi dans le chat sur un ordinateur effaçait le lexique
// complété entre-temps sur un autre. Avec les réglages échangés à la dernière synchronisation (`base`, gardés sur cet
// ordinateur par lib/githubsync.js), on sait qui a changé quoi : le côté le plus récent sert de point de départ, et les champs
// que l'autre côté est seul à avoir changés depuis y sont reportés. Sans base (première synchronisation après la mise à
// jour, ordinateur qui rejoint) : en bloc, comme avant.
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);
// Comparaison de contenu, sans tenir compte de l'ordre des clés (il diffère d'un ordinateur à l'autre).
const stable = (v) => JSON.stringify(v, (k, x) => (plain(x) ? Object.fromEntries(Object.keys(x).sort().map((n) => [n, x[n]])) : x));
const same = (a, b) => stable(a) === stable(b);

// Jamais reportés d'un côté à l'autre : secrets, chemins locaux et réglage du dépôt gardent leur traitement (withoutSecrets,
// keepLocalSecrets). Arbre des chemins : true = champ gardé à part, objet = groupe qui en contient.
const APART = {};
for (const path of [...SECRET_PATHS, ...LOCAL_PATHS, 'sync.github', 'selfImprove', 'skillEnv']) {
  const keys = path.split('.');
  let node = APART;
  for (const k of keys.slice(0, -1)) node = node[k] ||= {};
  node[keys[keys.length - 1]] = true;
}

/**
 * `win` (côté le plus récent) avec les champs que `lose` est seul à avoir changés depuis `base` : un champ changé d'un seul
 * côté est gardé, changé des deux côtés celui de `win` reste, retiré d'un côté et inchangé de l'autre il est retiré.
 * Descend dans les objets ; toute autre valeur est prise en entier. Limite assumée : un tableau (lexique, listes) est une
 * valeur entière, le même tableau modifié des deux côtés reste donc « le plus récent gagne », comme avant.
 * Rend `win` lui-même (même référence) s'il n'y a rien à reporter. `apart` : sous-arbre de APART pour ce niveau.
 */
export function mergeFields(base, win, lose, apart) {
  // Groupe qui contient un champ gardé à part : toujours parcouru champ par champ, jamais remplacé ni retiré d'un bloc.
  const group = (v) => plain(v) || (!!apart && v === undefined);
  if (group(win) && group(lose) && (win || lose)) {
    const [w, l, b] = [win || {}, lose || {}, plain(base) ? base : {}];
    let out = w;
    for (const k of new Set([...Object.keys(w), ...Object.keys(l)])) {
      const sub = own(apart, k);
      if (sub === true || k === '__proto__') continue;
      const v = mergeFields(own(b, k), own(w, k), own(l, k), sub);
      if (v === own(w, k)) continue;
      if (out === w) out = { ...w };
      if (v === undefined) delete out[k]; else out[k] = v;
    }
    return out === w ? win : out;
  }
  if (apart) return win;
  return same(win, base) && !same(lose, base) ? lose : win;
}

/**
 * Réglages d'ici sans les valeurs par défaut jamais échangées (absentes de `base`) : readLocal et saveSettings les ajoutent à
 * chaque nouvelle version de Mia, ce n'est pas un changement fait sur cet ordinateur (sinon il écraserait le réglage choisi
 * ailleurs, ou partirait dans le dépôt sans raison). Rend `local` lui-même s'il n'y a rien à retirer.
 */
function withoutDefaults(local, base, defaults) {
  if (!plain(local) || !plain(defaults)) return local;
  let out = local;
  for (const k of Object.keys(local)) {
    const [v, b, d] = [local[k], own(base, k), own(defaults, k)];
    if (d === undefined) continue;
    let next = b === undefined && same(v, d) ? undefined : withoutDefaults(v, plain(b) ? b : {}, d);
    if (b === undefined && plain(next) && !Object.keys(next).length) next = undefined;
    if (next === v) continue;
    if (out === local) out = { ...local };
    if (next === undefined) delete out[k]; else out[k] = next;
  }
  return out;
}

/** Empreintes vocales : la plus récente gagne pour chaque personne ; un oubli (« voice:<nom> ») est respecté. */
/**
 * Agenda du tableau de bord : { days: { [jour]: lecture }, preps: { [id]: fiche } }. Pour chaque jour et chaque fiche,
 * la version la plus récente l'emporte (un ordinateur sans accès à l'agenda ne remplace donc jamais une lecture) ;
 * mêmes durées de garde que sur un appareil (jours : voir `keepsDay`, fiches des dernières 24 heures).
 */
export function mergeAgenda(local = {}, remote = {}, now = Date.now()) {
  const newest = (a, b, keep) => {
    const out = {};
    for (const src of [a || {}, b || {}]) {
      for (const [k, v] of Object.entries(src)) if (v && keep(k, v) && (!out[k] || (v.at || 0) > (out[k].at || 0))) out[k] = v;
    }
    return Object.fromEntries(Object.entries(out).sort(([x], [y]) => x.localeCompare(y)));
  };
  return {
    days: newest(remote.days, local.days, (k) => keepsDay(k, now)),
    preps: newest(remote.preps, local.preps, (k, p) => p.start > now - 86400000),
  };
}
/** Jours d'agenda gardés : deux semaines passées, et la semaine en cours plus les deux suivantes en entier (« Mes réunions »). */
export const keepsDay = (day, now = Date.now()) => { const d = Date.parse(day) - now; return d > -15 * 86400000 && d < 21 * 86400000; };
/** Agenda gardé sur cet appareil (clés du tableau de bord) → section synchronisée, et retour. */
export async function agendaLocal() {
  const { dashboardAgenda, dashboardAgendaDays = {}, dashboardPreps = {} } = await chrome.storage.local.get(['dashboardAgenda', 'dashboardAgendaDays', 'dashboardPreps']);
  return { days: { ...dashboardAgendaDays, ...(dashboardAgenda?.day ? { [dashboardAgenda.day]: dashboardAgenda } : {}) }, preps: dashboardPreps };
}
export function agendaKeys(agenda, now = Date.now()) {
  const today = new Date(now).toDateString();
  const { [today]: dashboardAgenda, ...dashboardAgendaDays } = agenda?.days || {};
  return { ...(dashboardAgenda ? { dashboardAgenda } : {}), dashboardAgendaDays, dashboardPreps: agenda?.preps || {} };
}

export function mergeVoices(local = {}, remote = {}, tombstones = {}) {
  const out = {};
  for (const name of new Set([...Object.keys(remote), ...Object.keys(local)])) {
    const l = local[name], r = remote[name];
    const best = !r || (l && (l.at || 0) >= (r.at || 0)) ? l : r;
    if (best && !((tombstones[`voice:${name}`] || 0) >= (best.at || 0))) out[name] = best;
  }
  return out;
}

// Version allégée d'une conversation : le texte échangé, sans le contenu brut des pages ni les images.
export function slimConversation({ abort, live, sent, messages, ...rest }) {
  return { ...rest, messages: (messages || []).map(({ api, images, consulted, ...m }) => m) };
}

/**
 * Fusion pure de l'état local et de l'état distant.
 * @returns {{ local: object, remote: object }} ce qu'il faut écrire de chaque côté
 */
/**
 * @param {{first?: boolean, extras?: {voices?: boolean, private?: boolean, full?: boolean, secrets?: boolean}}} [options]
 *   first : cet ordinateur ne s'est encore jamais synchronisé avec cette destination ;
 *   extras : ce que la destination reçoit en plus (dépôt GitHub privé uniquement) ;
 *   convBase : { [id]: empreintes des messages } à la dernière synchronisation, de même ;
 *   fieldsBase : { settings, shortcuts } échangés à la dernière synchronisation (rendus par l'appel précédent), ou null.
 * @returns {{ local: object, remote: object, fieldsBase: object, convBase: object }} à écrire de chaque côté, et la base du prochain appel
 */
/**
 * Favoris de Mia (lib/favorites.js) : fusion par favori, suppressions respectées. Un favori sans updatedAt (ancien
 * format) est daté de son ajout. Une même adresse ajoutée sur deux ordinateurs n'est gardée qu'une fois (la plus
 * récente). Ordre d'affichage : du plus récemment ajouté au plus ancien.
 */
export function mergeFavorites(local = [], remote = [], tombstones = {}) {
  const dated = (list) => list.map((f) => (f.updatedAt ? f : { ...f, updatedAt: f.addedAt || 0 }));
  const seen = new Set();
  return mergeItems(dated(local), dated(remote), tombstones, 1000)
    .filter((f) => { const u = String(f.url || '').replace(/\/$/, ''); if (seen.has(u)) return false; seen.add(u); return true; })
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

// Souvenirs et skills : fusion à trois, avec le contenu de la dernière synchronisation (`base`) pour savoir qui a changé quoi.
// Pas de date à comparer : un ordinateur resté à une version précédente de Mia n'en écrit pas.
/** Que garder d'un élément : 'l' (ici), 'r' (dépôt) ou '' (retiré d'un côté, inchangé de l'autre). Contenus comparables, undefined = absent. */
function pick3(base, l, r, remoteNewer) {
  if (l === undefined) return r !== base ? 'r' : '';
  if (r === undefined) return l !== base ? 'l' : '';
  if (l === r || r === base) return 'l';
  return l === base || remoteNewer ? 'r' : 'l'; // changé des deux côtés : la section la plus récente
}
/** Souvenirs des deux côtés réunis, un même texte gardé une fois ; du plus ancien au plus récent. `base` : liste de la dernière synchronisation, ou null. */
export function mergeMemories(local = [], remote = [], tombstones = {}, { base = null, remoteNewer = false } = {}) {
  const byId = (list) => new Map((list || []).map((m) => (m.id ? m : { ...m, id: `m:${m.text}` })).map((m) => [m.id, m]));
  const [l, r, b] = [byId(local), byId(remote), byId(base)];
  const seen = new Set();
  return [...new Set([...r.keys(), ...l.keys()])].map((id) => {
    const side = pick3(b.get(id)?.text, l.get(id)?.text, r.get(id)?.text, remoteNewer);
    // Même texte des deux côtés : la copie du dépôt, pour que tous les ordinateurs gardent la même.
    return side === 'l' && r.get(id)?.text === l.get(id).text ? r.get(id) : side === 'l' ? l.get(id) : side === 'r' ? r.get(id) : null;
  }).filter((m) => m && !(tombstones[m.id] >= stampOf(m)))
    .sort((x, y) => (x.ts || 0) - (y.ts || 0))
    .filter((m) => { const t = String(m.text || '').toLowerCase(); if (!t || seen.has(t)) return false; seen.add(t); return true; }).slice(-MEMORIES_MAX);
}
/**
 * Skills perso des deux côtés réunis (trace d'un retrait : « skill:<id> »). `shas` : id → { base, l, r }, empreintes du SKILL.md à la
 * dernière synchronisation, ici et dans le dépôt (lib/githubsync.js) ; sans elles, l'égalité de contenu suffit. `remoteStamp` :
 * date de la section du dépôt, un skill recréé après son retrait n'est pas effacé par l'ancienne trace.
 */
export function mergeSkills(local = [], remote = [], tombstones = {}, { shas = {}, remoteNewer = false, remoteStamp = 0 } = {}) {
  const mine = new Map(local.map((s) => [s.id, s])); const theirs = new Map(remote.map((s) => [s.id, s]));
  return [...new Set([...theirs.keys(), ...mine.keys()])].map((id) => { // ordre du dépôt d'abord : le même partout
    const l = mine.get(id); const r = theirs.get(id);
    const x = shas[id] || {};
    const side = pick3(x.base, l && (x.l ?? skillToMd(l)), r && (x.r ?? skillToMd(r)), remoteNewer);
    if (!side) return null;
    if (tombstones[`skill:${id}`] >= Math.max(l ? stampOf(l) : 0, r ? remoteStamp : 0, 1)) return null;
    if (side === 'l') return l;
    // Ce que le SKILL.md ne transporte pas (icône…) est gardé d'ici.
    return { ...(l?.icon ? { icon: l.icon } : {}), ...(l?.local ? { local: l.local } : {}), ...r };
  }).filter(Boolean);
}
// Contenu tel que le dépôt le garde, pour savoir s'il y a du nouveau à y écrire.
const canon = (key, list) => JSON.stringify((list || []).map((x) => (key === 'customSkills' ? skillToMd(x) : [x.id, x.text])));

export function mergeState(local, remote, now = Date.now(), { first = false, extras = {}, skillShas = {}, memoriesBase = null, fieldsBase = null, convBase = null } = {}) {
  const stamps = { ...(local.syncStamps || {}) };
  const rStamps = remote.stamps || {};
  const nextLocal = {};
  const nextRemote = { version: 1, stamps: {} };

  for (const key of BY_FIELD) {
    // Un ordinateur qui rejoint la synchronisation reçoit ce qui existe déjà : ses réglages, tout juste
    // saisis pour se connecter, ne doivent pas écraser ceux des autres ordinateurs.
    const joining = first && remote[key] !== undefined;
    const remoteNewer = remote[key] !== undefined && (joining || (rStamps[key] || 0) > (stamps[key] || 0));
    let value = remoteNewer ? remote[key] : local[key];
    // Fusion champ par champ (mergeFields), si l'on connaît l'état de la dernière synchronisation et qu'un côté a bougé
    // depuis (dates différentes). `mixed` : l'autre côté avait changé d'autres champs, le résultat part des deux côtés.
    const base = !joining && local[key] !== undefined && remote[key] !== undefined && (rStamps[key] || 0) !== (stamps[key] || 0) ? own(fieldsBase, key) : undefined;
    let mixed = false;
    if (plain(base)) {
      const mine = key === 'settings' ? withoutDefaults(local[key], base, DEFAULT_SETTINGS) : local[key];
      const [win, lose] = remoteNewer ? [remote[key], mine] : [mine, remote[key]];
      const merged = mergeFields(base, win, lose, key === 'settings' ? APART : undefined);
      mixed = merged !== win;
      if (mixed) value = merged;
    }
    if (remoteNewer) {
      // Dépôt complété par des champs d'ici : date avancée, pour que les autres ordinateurs le reprennent (ceux d'une version
      // d'avant ne comparent que les dates).
      stamps[key] = mixed ? Math.max(now, (rStamps[key] || 0) + 1) : rStamps[key] || now;
    }
    // Reçu ici : le dépôt est plus récent, ou il avait changé d'autres champs que cet ordinateur (qui garde sa date, plus récente).
    if (remoteNewer || mixed) nextLocal[key] = key === 'settings' ? keepLocalSecrets(value, local.settings || {}, extras) : value;
    if (value !== undefined) {
      nextRemote[key] = key === 'settings' ? withoutSecrets(value, extras, remote[key]) : value;
      // Rien de changé ici depuis (même date) : la copie du dépôt reste telle quelle. Deux versions de Mia n'ont pas les mêmes
      // réglages par défaut, et se la réécriraient sans fin.
      if (key === 'settings' && !remoteNewer && remote[key] && stamps[key] && rStamps[key] === stamps[key]) nextRemote[key] = { ...withoutSecrets(remote[key], extras, remote[key]), ...(remote[key].selfImprove ? { selfImprove: remote[key].selfImprove } : {}) }; // laissé jusqu'au prochain changement de réglages : une version d'avant le réécrirait
      // Un état local jamais horodaté (première synchronisation) prend la date du jour.
      nextRemote.stamps[key] = stamps[key] || (stamps[key] = now);
    }
  }

  const tombstones = mergeTombstones(local.tombstones, remote.tombstones, now);
  for (const key of BY_ITEM) {
    if (local[key] === undefined && remote[key] === undefined) continue;
    const newer = (rStamps[key] || 0) > (stamps[key] || 0) || (first && remote[key] !== undefined);
    nextLocal[key] = nextRemote[key] = key === 'memories' ? mergeMemories(local[key], remote[key], tombstones, { base: memoriesBase, remoteNewer: newer })
      : mergeSkills(local[key], remote[key], tombstones, { shas: skillShas, remoteNewer: newer, remoteStamp: rStamps[key] || 0 });
    // Du nouveau pour le dépôt : daté d'aujourd'hui, pour qu'un ordinateur à une version d'avant (section en bloc) le prenne.
    const news = canon(key, nextRemote[key]) !== canon(key, remote[key]);
    stamps[key] = nextRemote.stamps[key] = (news ? now : Math.max(stamps[key] || 0, rStamps[key] || 0)) || now;
  }
  const convById = (list) => new Map((list || []).map((c) => [c.id, c]));
  const [mine, theirs] = [convById(local.conversations), convById(remote.conversations)];
  const conversations = mergeItems(local.conversations, remote.conversations, tombstones, Infinity) // sans limite : au-delà de CONVERSATIONS_MAX, les anciennes passent dans old-conversations/ (lib/oldchats.js)
    .map((c) => {
      const [l, r] = [mine.get(c.id), theirs.get(c.id)];
      if (!l || !r) return c;
      return mergeEdits(mergeTurns(keepContext(c, l), l, r, own(convBase, c.id)), c === l ? r : l);
    });
  const pages = mergeItems(local.pages, remote.pages, tombstones, PAGES_MAX);
  const todos = mergeItems(local.todos, remote.todos, {}, 3000);
  const sprints = mergeItems(local.sprints, remote.sprints, tombstones, 100);
  const meetings = mergeItems(local.meetings, remote.meetings, tombstones, 400);
  const crs = mergeItems(local.crDocs, remote.crs, tombstones, 2000); // CR gardés dans le dépôt (lib/crdocs.js) : crDocs ici, crs/ là-bas
  const topics = mergeItems(local.topics, remote.topics, tombstones, 100); // sujets suivis (lib/topics.js)
  const people = mergeItems(local.people, remote.people, tombstones, 2000); // annuaire des personnes (lib/directory.js) : pont fait par githubSync, jamais écrit tel quel
  const usage = mergeItems(local.usage, remote.usage, {}, 2000); // consommation (lib/tokenlog.js) : un élément par mois et par ordinateur, pont fait par githubSync
  const favorites = mergeFavorites(local.favorites, remote.favorites, tombstones);
  // Favoris : écrits ici seulement s'il y en a, ou s'il y en avait (rien à écrire sur un appareil qui n'en a jamais eu).
  if (favorites.length || local.favorites) nextLocal.favorites = favorites;
  if (favorites.length || remote.favorites) nextRemote.favorites = favorites;
  // Icônes et noms choisis pour des onglets (lib/tabmarks.js) : même règle.
  const tabMarks = mergeItems(local.tabMarks, remote.tabMarks, tombstones, 1000);
  if (tabMarks.length || local.tabMarks) nextLocal.tabMarks = tabMarks;
  if (tabMarks.length || remote.tabMarks) nextRemote.tabMarks = tabMarks;
  // Minuteur de focus (lib/focus.js) : même règle, session par session.
  const focus = mergeItems(local.focus, remote.focus, tombstones, 1000);
  if (focus.length || local.focus) nextLocal.focus = focus;
  if (focus.length || remote.focus) nextRemote.focus = focus;
  // Page gardée pour animer une réunion (lib/meetingkit.js) : même règle, réunion par réunion.
  const meetingKits = mergeItems(local.meetingKits, remote.meetingKits, tombstones, 500);
  if (meetingKits.length || local.meetingKits) nextLocal.meetingKits = meetingKits;
  if (meetingKits.length || remote.meetingKits) nextRemote.meetingKits = meetingKits;
  // Fiches des dépôts de code (lib/reponotes.js) : même règle, note par note.
  const repoNotes = mergeItems(local.repoNotes, remote.repoNotes, tombstones, 2000);
  if (repoNotes.length || local.repoNotes) nextLocal.repoNotes = repoNotes;
  if (repoNotes.length || remote.repoNotes) nextRemote.repoNotes = repoNotes;
  Object.assign(nextLocal, { people, conversations, pages, todos, sprints, meetings, tombstones, syncStamps: stamps, ...(crs.length || local.crDocs ? { crDocs: crs } : {}), ...(topics.length || local.topics ? { topics } : {}) });
  if (usage.length) nextLocal.usage = nextRemote.usage = usage;
  // Ce qui vient d'un 1 to 1 (réunion, fil de la personne, tâches) ne quitte l'appareil que sur option.
  // Sans l'option, ce qu'un autre appareil a déjà déposé reste en place.
  const shared = (list, remoteList = []) => {
    if (extras.private) return list;
    const kept = new Set(list.filter((x) => x.private).map((x) => x.id));
    return [...list.filter((x) => !x.private), ...remoteList.filter((x) => kept.has(x.id))];
  };
  // Conversations allégées, sauf option ; une version complète déjà déposée et inchangée n'est pas appauvrie.
  const remoteConv = new Map((remote.conversations || []).map((c) => [c.id, c]));
  const outConv = (c) => {
    if (extras.full) { const { abort, live, sent, ...rest } = c; return rest; }
    const r = remoteConv.get(c.id);
    return r && stampOf(r) === stampOf(c) ? r : slimConversation(c);
  };
  // Chats inactifs depuis plus de `chatDays` jours : plus envoyés. Une copie déjà dans le dépôt y reste telle quelle (et
  // disparaît si le chat est supprimé ici, la fusion ayant déjà appliqué les suppressions) ; sans date, jamais écarté.
  const cutoff = extras.chatDays > 0 ? now - extras.chatDays * 86400000 : 0;
  const outConversations = shared(conversations, remote.conversations).flatMap((c) => {
    if (!cutoff || !stampOf(c) || stampOf(c) >= cutoff) return [outConv(c)];
    return remoteConv.has(c.id) ? [remoteConv.get(c.id)] : [];
  });
  Object.assign(nextRemote, { conversations: outConversations, pages, todos: shared(todos, remote.todos), sprints, meetings: extras.transcripts === false ? (remote.meetings || []) : shared(meetings, remote.meetings), tombstones, ...(crs.length ? { crs } : {}), ...(topics.length ? { topics } : {}), ...(people.length ? { people } : {}) });
  // Empreintes vocales : seulement vers une destination qui les accepte ; sinon, celles déjà déposées restent.
  if (extras.voices) {
    nextLocal.voices = nextRemote.voices = mergeVoices(local.voices, remote.voices, tombstones);
  } else if (remote.voices) nextRemote.voices = remote.voices;
  // Agenda et fiches de préparation du tableau de bord : même règle (option), ce qui est déjà déposé reste.
  if (extras.agenda) {
    nextLocal.agenda = nextRemote.agenda = mergeAgenda(local.agenda, remote.agenda, now);
  } else if (remote.agenda) nextRemote.agenda = remote.agenda;
  // Base de la prochaine fusion champ par champ : ce qui vient d'être échangé, sans aucun secret (gardée sur cet ordinateur).
  const nextBase = {};
  for (const key of BY_FIELD) if (nextRemote[key] !== undefined) nextBase[key] = key === 'settings' ? withoutSecrets(nextRemote[key]) : nextRemote[key];
  return { local: nextLocal, remote: nextRemote, fieldsBase: nextBase, convBase: Object.fromEntries(conversations.filter((c) => c.messages?.length).map((c) => [c.id, turnKeys(c)])) };
}

// ---------- Synchronisation ----------

// Les conversations ont une clé chacune (lib/convstore.js) : lues et écrites à part.
export const LOCAL_KEYS = [...SECTIONS, 'pages', 'todos', 'sprints', 'meetings', 'crDocs', 'topics', 'favorites', 'tabMarks', 'focus', 'meetingKits', 'repoNotes', 'tombstones', 'syncStamps', 'voices'];

/** Applique l'état fusionné à cet appareil, en n'écrivant que ce qui a changé. À appeler sous le verrou (lib/lock.js). */
export async function applyLocal(mergedLocal) {
  // On n'écrit que ce qui a réellement changé, pour ne pas relancer une synchronisation en boucle.
  const { agenda, conversations, ...sections } = mergedLocal;
  const keys = agenda ? agendaKeys(agenda) : {};
  const before = await chrome.storage.local.get([...LOCAL_KEYS, ...Object.keys(keys)]);
  const patch = {};
  for (const [key, value] of Object.entries({ ...sections, ...keys })) {
    if (JSON.stringify(before[key]) !== JSON.stringify(value)) patch[key] = value;
  }
  const convs = conversations ? await planConversations(conversations) : { set: {}, remove: [] };
  Object.assign(patch, convs.set);
  // syncStamps accompagne toujours l'écriture : c'est ce qui signale un changement venu de la synchronisation.
  // Les réglages remplacés sont gardés de côté sur cet ordinateur, pour pouvoir y revenir.
  if (patch.settings && before.settings) patch.settingsBackup = { at: Date.now(), settings: before.settings };
  if (Object.keys(patch).length) await chrome.storage.local.set({ ...patch, syncStamps: mergedLocal.syncStamps });
  if (convs.remove.length) await chrome.storage.local.remove(convs.remove); // après la nouvelle liste : jamais de conversation listée sans contenu
}

export async function readLocal() {
  const local = await chrome.storage.local.get(LOCAL_KEYS);
  // Réglages d'avant les modules : envoyés migrés, sinon les valeurs par défaut (aucun module) éteindraient tout ailleurs.
  // De même pour les réglages réunis (withSimple) : déduits des anciens, jamais remplacés par leur valeur par défaut.
  local.settings = withSimple(withFeatures({ ...DEFAULT_SETTINGS, ...(local.settings || {}) }, local.settings), local.settings);
  local.agenda = await agendaLocal();
  local.conversations = await readConversations();
  return local;
}

// ---------- Service de synchronisation ----------
// Choix propre à cet appareil (clé locale « syncProvider », jamais synchronisée) : 'none' ou 'github'.
// Les anciennes valeurs 'google' et 'dropbox' (services retirés) sont lues comme « dépôt GitHub s'il est configuré, sinon aucun ».
const LEGACY_KEYS = ['googleAuth', 'dropboxAuth', 'syncStatus', 'dropboxStatus'];

export async function syncProvider() {
  const stored = await chrome.storage.local.get(['syncProvider', ...LEGACY_KEYS]);
  const chosen = stored.syncProvider;
  const legacy = LEGACY_KEYS.some((k) => stored[k] !== undefined);
  if (legacy) await chrome.storage.local.remove(LEGACY_KEYS); // jetons des services retirés : plus utiles
  if (chosen === 'none' || chosen === 'github') return chosen;
  const migrated = (await githubConfigured()) ? 'github' : 'none';
  if (chosen !== undefined || legacy) await chrome.storage.local.set({ syncProvider: migrated });
  return migrated;
}
export const setSyncProvider = (provider) => chrome.storage.local.set({ syncProvider: provider });

let running = null;
/** Synchronise avec le dépôt GitHub s'il est choisi et configuré ; rend son état (settingsReceived…). */
export function syncNow() {
  // Une seule synchronisation à la fois par contexte.
  running ||= (async () => {
    if ((await syncProvider()) === 'github' && await githubConfigured()) return githubSync();
    return null;
  })().finally(() => { running = null; });
  return running;
}

/**
 * Synchronisation demandée depuis une page (réglages, accueil, panneau) : faite par le service worker, pour qu'il
 * n'y en ait qu'une à la fois dans le profil (deux contextes qui écrivent en même temps se gênaient : « conflit »).
 * Dans le service worker lui-même : directe. @returns l'état de la synchronisation (githubSyncStatus) ou null.
 */
export async function requestSync() {
  if (typeof document === 'undefined') return syncNow();
  const reply = await chrome.runtime.sendMessage({ type: 'mia:sync-now' });
  if (reply?.error) throw new Error(reply.error);
  return reply?.status ?? null;
}

/** La synchronisation est-elle prête ? */
export async function anySyncConfigured() {
  return (await syncProvider()) === 'github' && githubConfigured();
}

export const settingsBackup = async () => (await chrome.storage.local.get('settingsBackup')).settingsBackup || null;
/** Remet les réglages d'avant la dernière synchronisation qui les a remplacés (ils repartent vers les autres ordinateurs). */
export async function restoreSettings() {
  const backup = await settingsBackup();
  if (!backup) return;
  await exclusive(() => chrome.storage.local.set({ settings: backup.settings }));
  await chrome.storage.local.remove('settingsBackup');
}

export const SYNCED_SECTIONS = SECTIONS;

// ---------- Transcriptions de l'enregistreur (recMeetings) ↔ liste « meetings » du dépôt GitHub ----------
// Les réunions de l'enregistreur sont rangées dans recMeetings (page d'enregistrement). Pour le dépôt, elles rejoignent la
// liste « meetings » avec le marqueur `rec` : le texte seulement (le son reste sur l'ordinateur), et seulement celles
// dont la transcription est terminée. Les réunions sans marqueur (ancienne clé « meetings ») ne sont pas touchées.
const REC_STATUS = 'done';
/** Horodatage d'une réunion de l'enregistreur : sa dernière modification, sinon sa fin. */
export const recStamp = (m) => m.updatedAt || (m.startedAt || 0) + (m.durationSec || 0) * 1000;
export const recToSync = (recMeetings = []) => recMeetings
  .filter((m) => m?.id && m.status === REC_STATUS && m.segments?.length)
  .map((m) => ({ ...m, rec: true, updatedAt: recStamp(m) }));

/**
 * Après fusion : sépare les réunions de l'enregistreur (marqueur `rec`) des autres, et rend la nouvelle liste
 * recMeetings : réunions fusionnées + celles de cet ordinateur pas encore transcrites (jamais envoyées).
 */
export function splitMeetings(merged = [], recMeetings = [], tombstones = {}) {
  const rec = merged.filter((m) => m.rec).map(({ rec: _, ...m }) => m);
  const ids = new Set(rec.map((m) => m.id));
  // Une réunion d'ici que la fusion n'a pas gardée (limite de la liste) n'est retirée que si elle a été supprimée ailleurs.
  const deleted = (m) => tombstones[m.id] >= (m.updatedAt || m.startedAt || 0);
  const mine = recMeetings.filter((m) => !ids.has(m.id) && !deleted(m));
  return {
    legacy: merged.filter((m) => !m.rec),
    rec: [...rec, ...mine].sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0)),
  };
}
