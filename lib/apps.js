// Applications locales (expérimental) : sites avec serveur rangés dans un dossier (par défaut apps/ du dépôt de
// sauvegarde), chacun décrit par <id>/app.json { name, description, start: [commande, …arguments], url }.
// L'hôte natif lit et lance ces apps (native/mia-host.mjs, appsOp) ; l'extension ne lui envoie jamais de
// commande, seulement l'id de l'app et l'empreinte de son app.json autorisée par l'utilisateur dans les
// réglages (settings.apps.approved[id]). Si app.json change, l'autorisation tombe d'elle-même.
// Seule l'interface de Mia (réglages, « Mes pages ») lance une app, jamais une page générée.
import { hostRequest } from './skillsrepo.js';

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

/** Lance l'app au besoin puis l'ouvre : dans son onglet s'il est déjà ouvert (rechargé, `reuse`), sinon dans un nouvel onglet. */
export async function openApp(settings, id, { reuse = false, active = true } = {}) {
  const r = await startApp(settings, id);
  const [tab] = reuse ? await chrome.tabs.query({ url: `${r.url.replace(/\/$/, '')}/*` }).catch(() => []) : [];
  if (tab) await chrome.tabs.reload(tab.id);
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
 */
export function planAppsSync(local, remote, base = {}) {
  const plan = { push: [], pull: [], removeRemote: [], removeLocal: [], next: {} };
  for (const path of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const l = local[path], r = remote[path], b = base[path];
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
