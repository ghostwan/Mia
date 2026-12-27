// Applications locales (expérimental) : sites avec serveur rangés dans un dossier (par défaut apps/ du dépôt de
// sauvegarde), chacun décrit par <id>/app.json { name, description, start: [commande, …arguments], url }.
// L'hôte natif lit et lance ces apps (native/mia-host.mjs, appsOp) ; l'extension ne lui envoie jamais de
// commande, seulement l'id de l'app et l'empreinte de son app.json autorisée par l'utilisateur dans les
// réglages (settings.apps.approved[id]). Si app.json change, l'autorisation tombe d'elle-même.
// Seule l'interface de Mia (réglages, « Mes pages ») lance une app, jamais une page générée.
import { hostRequest } from './host.js';

export const appsEnabled = (settings) => !!settings?.experimental?.apps;
/**
 * Dossier des apps : celui choisi, sinon un dossier par dépôt de synchronisation GitHub. Deux profils Chrome
 * partagent l'hôte natif : sur des dépôts différents, leurs apps ne se mélangent pas.
 */
export function appsDir(settings) {
  const chosen = (settings?.apps?.dir || '').trim();
  if (chosen) return chosen;
  const repo = (settings?.sync?.github?.repo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '');
  return `~/.mia/applications/${/^[\w.-]+\/[\w.-]+$/.test(repo) ? repo.replace('/', '-') : 'local'}`;
}
const approvedHash = (settings, id) => settings?.apps?.approved?.[id] || '';

/** Apps du dossier, avec leur état : approved (autorisée telle quelle), changed (app.json modifié depuis). */
export async function listApps(settings) {
  const { apps, dir } = await hostRequest('apps', { op: 'list', dir: appsDir(settings) }, 20000);
  return {
    dir,
    apps: apps.map((a) => {
      const ok = approvedHash(settings, a.id);
      return { ...a, approved: !a.problem && !!ok && ok === a.hash, changed: !a.problem && !!ok && ok !== a.hash };
    }),
  };
}

/** Lance l'app si son serveur ne répond pas (autorisation exigée par l'hôte), et renvoie son adresse. */
export const startApp = (settings, id) => hostRequest('apps', { op: 'start', dir: appsDir(settings), id, hash: approvedHash(settings, id) }, 30000);

/** Arrête une app lancée par Mia. */
export const stopApp = (settings, id) => hostRequest('apps', { op: 'stop', dir: appsDir(settings), id }, 15000);

/**
 * Lance l'app au besoin puis l'ouvre dans un nouvel onglet. Si elle est déjà ouverte : `reuse` recharge son onglet,
 * `focus` y revient sans le recharger.
 */
export async function openApp(settings, id, { reuse = false, focus = false, active = true } = {}) {
  const r = await startApp(settings, id);
  const [tab] = reuse || focus ? await chrome.tabs.query({ url: `${r.url.replace(/\/$/, '')}/*` }).catch(() => []) : [];
  if (tab && focus) {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else if (tab) await chrome.tabs.reload(tab.id);
  else await chrome.tabs.create({ url: r.url, active });
  return r;
}

/**
 * Écrit les fichiers d'une app générée par Mia (après validation dans le chat) : `create` pour une nouvelle app.
 * L'hôte écrit lui-même app.json (nom, description, serveur, adresse) ; l'app écrite est autorisée telle quelle.
 */
export async function writeApp(settings, { create = false, id, name, description, files = [], remove = [], start, source }) {
  // source : provenance (catalogue partagé, lib/catalog.js) ; omise = gardée, null = retirée.
  const r = await hostRequest('apps', { op: 'write', dir: appsDir(settings), create, id, name, description, files, remove, ...(start !== undefined ? { start } : {}), ...(source !== undefined ? { source } : {}) }, 30000);
  return r.app;
}

/** Fichiers texte d'une app (contenu null pour les autres). */
export const readApp = (settings, id) => hostRequest('apps', { op: 'read', dir: appsDir(settings), id }, 20000);

/** Autorisation (ou retrait) : on retient l'empreinte de l'app.json montré à l'utilisateur. */
export const approvalPatch = (id, hash) => ({ apps: { approved: { [id]: hash || '' } } });

/** Raccourci d'une app sur le chat du nouvel onglet : son nom, ou '' pour le retirer. */
export const shortcutPatch = (id, name) => ({ newTabShortcuts: { apps: { [id]: name || '' } } });
/** Apps à montrer en raccourci : cochées et encore autorisées, par nom. */
export const appShortcuts = (settings) => (appsEnabled(settings) ? Object.entries(settings.newTabShortcuts?.apps || {}) : [])
  .filter(([id, name]) => name && approvedHash(settings, id))
  .map(([id, name]) => ({ id, name }))
  .sort((a, b) => a.name.localeCompare(b.name, 'fr'));

// ---------- Synchronisation avec le dépôt GitHub (dossier apps/ du dépôt, lib/githubsync.js) ----------

/** Fichiers des apps (chemins « <id>/<fichier> » et empreintes git), sans leur contenu. */
export const appsSyncFiles = (settings) => hostRequest('apps', { op: 'files', dir: appsDir(settings) }, 30000);
/** Contenu d'un fichier, en base64. */
export const appsGetFile = async (settings, path) => (await hostRequest('apps', { op: 'get', dir: appsDir(settings), path }, 20000)).base64;
/** Écrit des fichiers reçus ({ path, base64 }) et en retire d'autres. */
export const appsPutFiles = (settings, files, remove = []) => hostRequest('apps', { op: 'put', dir: appsDir(settings), files, remove }, 30000);

/**
 * Plan de synchronisation fichier par fichier, à partir des empreintes locales, distantes et de la dernière
 * synchronisation (base). Un côté inchangé depuis la base reçoit l'autre ; modifié des deux côtés, l'ordinateur
 * l'emporte (la version du dépôt reste dans son historique). Sans base (première fois), rien n'est supprimé.
 * `next` : empreintes communes après la synchronisation, base de la suivante.
 * Une app entière disparue d'ici (dossier vidé, déplacé, ménage) n'est supprimée ailleurs que sur demande : elle reste au dépôt,
 * dans `missing`, jusqu'à la réponse de l'utilisateur (`choices` : id → 'remove' supprimée partout, 'restore' remise ici).
 */
export function planAppsSync(local, remote, base = {}, choices = {}) {
  const plan = { push: [], pull: [], removeRemote: [], removeLocal: [], next: {}, missing: [] };
  const idOf = (path) => path.split('/')[0];
  const here = new Set(Object.keys(local).map(idOf));
  const gone = new Set(Object.keys(base).filter((p) => remote[p] && !here.has(idOf(p))).map(idOf));
  plan.missing = [...gone].filter((id) => !choices[id]).sort();
  for (const path of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const l = local[path], r = remote[path], b = base[path];
    if (gone.has(idOf(path))) {
      const choice = choices[idOf(path)];
      if (choice === 'remove') plan.removeRemote.push(path);
      else if (choice === 'restore') { plan.pull.push(path); plan.next[path] = r; }
      else if (b) plan.next[path] = b;
      continue;
    }
    if (l === r) { if (l) plan.next[path] = l; continue; }
    if (l === b) {
      if (r) { plan.pull.push(path); plan.next[path] = r; } else plan.removeLocal.push(path);
    } else if (l) { plan.push.push(path); plan.next[path] = l; }
    // Supprimé ici mais modifié sur le dépôt : la modification l'emporte.
    else if (r === b) plan.removeRemote.push(path);
    else { plan.pull.push(path); plan.next[path] = r; }
  }
  return plan;
}

// Réponses aux apps disparues d'ici (clé « appsGone », propre à cet ordinateur), appliquées à la synchronisation suivante.
export const appsChoices = async () => (await chrome.storage.local.get('appsGone')).appsGone || {};
export const chooseApp = async (id, choice) => chrome.storage.local.set({ appsGone: { ...await appsChoices(), [id]: choice } });

/**
 * Retouches ciblées d'une app (update_app) : remplacements « old → new » appliqués aux fichiers actuels, dans l'ordre.
 * Chaque old doit apparaître exactement une fois dans le fichier tel qu'il est à ce moment. Rend les fichiers
 * complets à écrire ; lève une erreur lisible par le modèle sinon (rien n'est écrit).
 */
export async function resolveAppEdits(settings, id, edits = [], files = []) {
  if (!Array.isArray(edits) || !edits.length) return [];
  const current = new Map(((await readApp(settings, id)).files || []).map((f) => [f.path, f.content]));
  const whole = new Set((files || []).map((f) => f.path));
  const out = new Map();
  for (const e of edits) {
    const path = String(e?.path || '').replace(/^\.\//, '');
    if (whole.has(path)) throw new Error(`${path} : donné à la fois dans files et dans edits ; choisir l'un des deux.`);
    const text = out.has(path) ? out.get(path) : current.get(path);
    if (typeof text !== 'string') throw new Error(`${path} : fichier introuvable ou non textuel ; pour le créer, le donner en entier dans files.`);
    const old = String(e?.old ?? '');
    if (!old) throw new Error(`${path} : old vide ; donner le passage exact à remplacer.`);
    const n = text.split(old).length - 1;
    if (n !== 1) {
      const start = old.slice(0, 80).replace(/\s+/g, ' ');
      throw new Error(`${path} : le passage « ${start}${old.length > 80 ? '…' : ''} » apparaît ${n} fois (il doit apparaître exactement une fois) ; ${n ? 'élargir le passage' : 'relire le fichier avec read_app'}.`);
    }
    out.set(path, text.replace(old, () => String(e?.new ?? '')));
  }
  return [...out].map(([path, content]) => ({ path, content }));
}
