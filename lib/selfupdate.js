// Mise à jour de Mia depuis son dépôt (mode développement seulement, jamais dans le zip publié) : l'hôte natif récupère
// les nouveaux commits de la branche suivie (git fetch), Mia l'annonce, et un clic les applique (avance rapide) puis la recharge.
// Les fichiers du dossier ne changent qu'au clic : les pages déjà ouvertes mêleraient sinon l'ancien code et le nouveau.
// État dans la clé locale « selfUpdate » (propre à l'ordinateur, jamais synchronisée) :
//   { at, state, message, branch, to, notes, commits, notified, last: { from, to, notes, commits, at, shown } }
import { hostRequest } from './host.js';
import { getSettings } from './storage.js';
import { versionLabel } from './config.js';
import { recordingNow, reloadMia } from './reload.js';

const KEY = 'selfUpdate';
const running = () => chrome.runtime.getManifest().version;
export const updateState = async () => (await chrome.storage.local.get(KEY))[KEY] || {};
/** Mise à jour prête à être appliquée, ou null. */
export const pendingOf = (s, now = running()) => (s?.state === 'ready' && s.to && s.to !== now ? s : null);
const save = async (patch) => { const next = { ...await updateState(), ...patch }; await chrome.storage.local.set({ [KEY]: next }); return next; };

const NOTE = 'self-update';
const notify = (title, message, buttons = []) => chrome.notifications.create(NOTE, { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), requireInteraction: true, title, message: message.slice(0, 300), ...(buttons.length ? { buttons: buttons.map((b) => ({ title: b })) } : {}) }, () => void chrome.runtime.lastError);
/** Première phrase d'une nouveauté, pour la notification. */
const short = (note) => note.replace(/[*`]/g, '').split(/ : |\. |, /)[0].slice(0, 70);

let checking = null;
/** Interroge le dépôt. `manual` : demandé par l'utilisateur, même si la vérification automatique est coupée. */
export function checkUpdate({ manual = false } = {}) {
  checking ||= (async () => {
    const settings = await getSettings();
    if (!manual && settings.selfUpdate?.auto === false) return updateState();
    let r;
    try { r = await hostRequest('selfUpdate', { op: 'check', dir: settings.selfImprove?.dir || '', running: running() }, 90000); } catch (e) {
      // Une panne passagère (réseau, hôte occupé) n'efface pas une mise à jour déjà trouvée.
      const known = pendingOf(await updateState());
      return save({ at: Date.now(), message: e.message, ...(known ? {} : { state: 'error' }) });
    }
    const before = await updateState();
    const s = await save({ at: Date.now(), state: r.state, message: r.message || '', branch: r.branch, to: r.to, notes: r.notes, commits: r.commits });
    // Annoncée une fois par version, et une fois par blocage : pas à chaque vérification.
    const mark = `${r.state} ${r.to}`;
    if (before.notified !== mark && (pendingOf(s) || r.state === 'blocked')) {
      await save({ notified: mark });
      if (r.state === 'blocked') notify('Mise à jour de Mia en attente', r.message);
      else notify(`Mise à jour de Mia : ${versionLabel(r.to)}`, r.notes.length ? r.notes.map((n) => `• ${short(n)}`).slice(0, 4).join('\n') : `${r.commits.length} changement${r.commits.length > 1 ? 's' : ''} à tester.`, ['Mettre à jour', 'Voir ce qui change']);
    }
    if (!pendingOf(s) && r.state !== 'blocked') chrome.notifications.clear(NOTE, () => void chrome.runtime.lastError);
    return s;
  })().finally(() => { checking = null; });
  return checking;
}

/** Applique la mise à jour et recharge Mia. @returns l'état, avec `message` si elle n'a pas pu se faire */
export async function applyUpdate() {
  if (await recordingNow().catch(() => false)) return { ...await updateState(), message: 'Une réunion est en cours d’enregistrement : arrêtez-la, puis mettez à jour.' };
  const settings = await getSettings();
  let r;
  try { r = await hostRequest('selfUpdate', { op: 'apply', dir: settings.selfImprove?.dir || '', running: running() }, 90000); } catch (e) { return save({ message: e.message }); }
  if (r.state !== 'ready') return save({ state: r.state, message: r.message || '' });
  await save({ state: 'ready', message: '', to: r.to, notes: r.notes, commits: r.commits });
  chrome.notifications.clear(NOTE, () => void chrome.runtime.lastError);
  await reloadMia();
  return updateState();
}

export const updatePage = () => chrome.runtime.getURL('changelog/changelog.html');
/** Page des nouveautés, dans son onglet s'il est déjà ouvert. */
export async function openUpdatePage() {
  const [tab] = await chrome.tabs.query({ url: `${updatePage()}*` });
  if (tab) { await chrome.tabs.update(tab.id, { active: true }); await chrome.tabs.reload(tab.id); } else await chrome.tabs.create({ url: updatePage() });
}
/** Au démarrage : Mia vient-elle de passer à la version annoncée ? Ce qu'il y a à tester s'affiche, une fois. */
export async function presentUpdate() {
  const s = await updateState();
  if (s.state !== 'ready' || s.to !== running()) return false;
  await save({ state: 'uptodate', last: { to: s.to, notes: s.notes || [], commits: s.commits || [], at: Date.now() } });
  await openUpdatePage();
  return true;
}
