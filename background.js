// Service worker : ouverture du panneau, barre d'adresse, menus contextuels,
// et réponses « en ligne » pour la bulle de sélection des pages.
import { IS_FIREFOX } from './lib/firefox.js'; // en premier : adapte les API de Chrome absentes de Firefox
import { exclusive } from './lib/lock.js';
import { datadogApi } from './lib/analytics.js';
import { chatStream } from './lib/providers.js';
import { getSettings, saveSettings, feature, getConversation } from './lib/storage.js';
import { highlightsFor, baseVersion } from './whatsnew/highlights.js';
import { ensureCombos } from './lib/asrcombos.js';
import { buildSystemPrompt, splitMemories } from './lib/prompt.js';
import { convEdited, migrateConversations } from './lib/convstore.js';
import { sweepTempSessions } from './lib/tempchat.js';
import { syncNow, anySyncConfigured, SYNCED_SECTIONS } from './lib/sync.js';
import { LOGIN_NOTE, leaveSignedOut, loginDone, showLogin, SWEEP, sweepMiaTabs } from './lib/worktabs.js';
import { servePulse } from './lib/pulse.js';
import { openDueMeetings, dashboardEnabled, meetingPageUrl, findEvent, todayEvents } from './lib/dashboard.js';
import { checkShortcuts } from './lib/shortcuts.js';
import { reloadMia, rememberTabs, reopenTabs } from './lib/reload.js';
import { checkUpdate, applyUpdate, presentUpdate, openUpdatePage, updateState, pendingOf } from './lib/selfupdate.js';
import { initSwitcher } from './lib/switcher.js';
import { checkGrammar } from './lib/grammar.js';
import { checkDueWatches, getWatches } from './lib/watch.js';
import { getRoutines, dueRoutines, runRoutine, lastOccurrence, routineAllowed } from './lib/routines.js';
import { isDevMode } from './lib/selfimprove.js';
import { refreshDue } from './lib/topics.js';
import { watchTabMarks } from './lib/tabmarks.js';
import { answerCrAsk, parseCrAskId } from './lib/publish.js';
import { translateTab, DEFAULT_LANG } from './lib/pagetranslate.js';
import { sessionOf, SESSION_NOTE } from './lib/worksession.js';
import { convFirst, openConversation, openContext, linkContext, meetingContext, eventContext } from './lib/convcontext.js';

initSwitcher(); // sélecteur d'onglets : ordre récent et miniatures

// ---------- Ouverture du panneau ----------
// Certains navigateurs Chromium (Arc…) acceptent l'API du panneau latéral sans rien afficher.
// Mia ouvre donc le panneau elle-même, vérifie qu'il répond, et sinon ouvre une fenêtre compagne.
const PANEL_URL = chrome.runtime.getURL('sidepanel/sidepanel.html');
let noPanel = false; // retenu pour la session : évite d'attendre à chaque clic
chrome.storage.session.get('noPanel').then((s) => { noPanel = !!s.noPanel; });
try { chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {}); } catch { noPanel = true; }

// Répond { panel, companion } si un panneau (ou une fenêtre compagne) accompagne cette fenêtre.
const panelAlive = (windowId) => chrome.runtime.sendMessage({ type: 'mia:panel?', windowId }).then((r) => (r?.panel ? r : null), () => null);

// Un vrai panneau latéral a répondu : la fenêtre compagne n'était qu'un repli (panneau lent à charger).
function panelWorks() {
  if (!noPanel) return;
  noPanel = false;
  chrome.storage.session.set({ noPanel: false });
}

async function openCompanion(windowId) {
  noPanel = true;
  chrome.storage.session.set({ noPanel: true });
  const win = windowId != null ? await chrome.windows.get(windowId).catch(() => null) : null;
  const width = 440;
  const url = win ? `${PANEL_URL}?for=${win.id}` : PANEL_URL;
  // Collée au bord droit de la fenêtre ; si l'écran refuse cet emplacement, sans position ; sinon un onglet.
  const attempts = [{ left: Math.max(0, (win?.left || 0) + (win?.width || 0) - width), top: win?.top, height: win?.height }, { height: 800 }];
  for (const place of win?.width ? attempts : attempts.slice(1)) {
    try { await chrome.windows.create({ url, type: 'popup', width, ...place }); return; } catch { /* essai suivant */ }
  }
  await chrome.tabs.create({ url });
}

// Panneau par onglet, comme dans Dia : il ne s'affiche que sur les onglets où on l'a ouvert (les autres,
// nouveaux onglets compris, le désactivent). Liste gardée en session : le service worker peut redémarrer.
const openTabs = new Set();
const saveOpen = () => chrome.storage.session.set({ panelTabs: [...openTabs] }).catch(() => {});
// Chemin propre à l'onglet : avec le chemin global, Chrome garderait le même panneau d'un onglet à l'autre.
const setTabPanel = (tabId, enabled) => {
  const opts = enabled ? { tabId, enabled, path: `sidepanel/sidepanel.html?tab=${tabId}` } : { tabId, enabled };
  try { chrome.sidePanel.setOptions(opts).catch(() => {}); } catch { /* API absente */ }
};
// Réveillé par un clic ou le raccourci, le service worker n'a pas encore relu la liste : showPanel l'attend.
const tabsLoaded = chrome.storage.session.get('panelTabs').then((s) => new Set(s.panelTabs || []), () => new Set());
let tabsReady = false;
tabsLoaded.then(async (stored) => {
  tabsReady = true;
  for (const id of stored) openTabs.add(id);
  // Panneau global (celui du manifeste) coupé : il s'afficherait sur tous les onglets sans réglage propre,
  // nouveaux onglets compris. Seuls les onglets activés par panelOnTab ont un panneau.
  try { chrome.sidePanel.setOptions({ enabled: false }).catch(() => {}); } catch { /* API absente */ }
  if (noPanel) return;
  for (const tab of await chrome.tabs.query({})) if (!openTabs.has(tab.id)) setTabPanel(tab.id, false);
});
chrome.tabs.onCreated.addListener((tab) => { if (!noPanel) setTabPanel(tab.id, false); });

// Firefox : le nouvel onglet n'est pas remplacé par le manifeste (une extension ne peut pas renvoyer vers
// about:newtab, le réglage ne pourrait pas être décoché). Réglage coché : la page Nouvel onglet de Firefox est
// aussitôt remplacée par Mia ; décoché : elle reste. Un onglet tout juste ouvert (⌘T) est remplacé par un nouvel
// onglet Mia : redirigé, il garderait le focus dans la barre d'adresse au lieu de la saisie de Mia.
if (IS_FIREFOX) {
  const NEW_TAB = /^about:(newtab|home)$/;
  const fresh = new Set(); // onglets ouverts à l'instant, encore sans page
  const toMia = async (tabId) => {
    const { settings } = await chrome.storage.local.get('settings');
    if (settings?.newTab === false) return;
    const url = chrome.runtime.getURL('newtab/newtab.html');
    if (!fresh.delete(tabId)) return chrome.tabs.update(tabId, { url }).catch(() => {});
    try {
      const tab = await chrome.tabs.get(tabId);
      await chrome.tabs.create({ url, index: tab.index, windowId: tab.windowId, active: tab.active });
      await chrome.tabs.remove(tabId);
    } catch { chrome.tabs.update(tabId, { url }).catch(() => {}); }
  };
  chrome.tabs.onCreated.addListener((tab) => {
    if (!tab.url || /^about:(blank|newtab|home)$/.test(tab.url)) { fresh.add(tab.id); setTimeout(() => fresh.delete(tab.id), 5000); }
    if (NEW_TAB.test(tab.url || '')) toMia(tab.id);
  });
  chrome.tabs.onUpdated.addListener((tabId, change) => { if (NEW_TAB.test(change.url || '')) toMia(tabId); });
}
chrome.tabs.onActivated.addListener(({ tabId }) => { if (!noPanel) setTabPanel(tabId, openTabs.has(tabId)); });
chrome.tabs.onRemoved.addListener((tabId) => { if (openTabs.delete(tabId)) saveOpen(); });
// Fermé par sa croix (Chrome 142+) : le prochain raccourci le rouvre du premier coup.
try { chrome.sidePanel.onClosed?.addListener(({ tabId }) => { if (tabId != null && openTabs.delete(tabId)) saveOpen(); }); } catch { /* API absente */ }

// Sans await : setOptions doit précéder sidePanel.open, dans le geste de l'utilisateur.
function panelOnTab(tabId, on) {
  if (on) openTabs.add(tabId); else openTabs.delete(tabId);
  saveOpen(); setTabPanel(tabId, on);
}

// Referme le panneau de l'onglet avec l'animation de Chrome (comme sa croix), sans le désactiver d'un coup.
function closeTabPanel(tabId, windowId) {
  if (openTabs.delete(tabId)) saveOpen();
  const viaPanel = () => chrome.runtime.sendMessage({ type: 'mia:panel-toggle', windowId, tabId }).catch(() => {});
  try { if (chrome.sidePanel.close) return chrome.sidePanel.close({ tabId }).catch(viaPanel); } catch { /* API absente */ }
  viaPanel();
}

/**
 * Affiche Mia à côté de la fenêtre donnée. `open` : tenter le panneau latéral (à appeler dans le geste
 * de l'utilisateur, avant tout await). `toggle` : un second clic referme le panneau.
 */
async function showPanel(windowId, { open = true, toggle = false, tabId } = {}) {
  // Firefox : une barre latérale par fenêtre, ouverte ou basculée dans le geste de l'utilisateur ; hors geste
  // (refusée), la fenêtre compagne prend le relais.
  if (IS_FIREFOX) {
    if (!open) return;
    const bar = globalThis.browser.sidebarAction;
    try { return await (toggle ? bar.toggle() : bar.open()); } catch { return openCompanion(windowId); }
  }
  if (windowId == null) return openCompanion(null);
  const onTab = tabId != null && !noPanel;
  const known = onTab && openTabs.has(tabId);
  const waking = !tabsReady;
  // Panneau ouvert sur cet onglet : un second appui le masque sur cet onglet seulement.
  if (toggle && known) return closeTabPanel(tabId, windowId);
  if (onTab && !known) panelOnTab(tabId, true);
  const wasOpen = panelAlive(windowId); // interrogé avant l'ouverture : seul un panneau déjà là répond
  let failed = open && noPanel;
  if (open && !noPanel) {
    const where = onTab ? { tabId, windowId } : { windowId };
    try { chrome.sidePanel.open(where).catch(() => { failed = true; }); } catch { failed = true; }
  }
  // Service worker réveillé par ce geste : la liste relue dit si le panneau était déjà ouvert ici.
  if (toggle && onTab && waking && (await tabsLoaded).has(tabId)) return closeTabPanel(tabId, windowId);
  const was = await wasOpen;
  if (was) {
    if (!was.companion) panelWorks();
    // La fenêtre compagne revient au premier plan (ou se referme au second clic).
    if ((toggle && !onTab) || was.companion) chrome.runtime.sendMessage({ type: 'mia:panel-toggle', windowId }).catch(() => {});
    return;
  }
  // La page appelante a déjà ouvert le panneau (open: false) : on lui laisse le temps de charger.
  const tries = open ? 8 : noPanel ? 8 : 20;
  for (let i = 0; i < tries && !failed; i++) {
    await new Promise((r) => setTimeout(r, 250));
    const now = await panelAlive(windowId);
    if (now) { if (!now.companion) panelWorks(); return; }
  }
  return openCompanion(windowId);
}

// Raccourcis clavier du manifeste.
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === 'copy-url') { copyTabUrl(tab); return; }
  if (command === 'open-full') { chrome.tabs.create({ url: PANEL_URL, ...(tab?.index != null ? { index: tab.index + 1 } : {}) }); return; }
  if (command === 'open-todo' && feature(await getSettings(), 'todo')) {
    // Ouvre la liste de tâches : on réutilise l'onglet s'il est déjà ouvert, sinon on en crée un.
    const url = chrome.runtime.getURL('todo/todo.html');
    const [open] = await chrome.tabs.query({ url });
    if (open) { await chrome.tabs.update(open.id, { active: true }); chrome.windows.update(open.windowId, { focused: true }); }
    else chrome.tabs.create({ url });
  }
});

// Copier l'adresse de l'onglet (⌘⇧C, comme Dia) : copie dans la page elle-même (elle a le focus), sinon par un
// document offscreen (pages internes du navigateur, pages de Mia) ; bulle « Lien copié » sur la page quand c'est possible.
async function copyTabUrl(tab) {
  tab = tab?.url ? tab : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  const url = tab?.url;
  if (!url) return false;
  const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, args: [url], func: async (text) => {
    const t = Object.assign(document.createElement('textarea'), { value: text });
    t.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    const back = document.activeElement;
    document.documentElement.append(t); t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* repli */ }
    t.remove(); back?.focus?.();
    if (!ok) ok = await navigator.clipboard.writeText(text).then(() => true, () => false);
    if (ok) {
      document.getElementById('mia-copied')?.remove();
      const el = Object.assign(document.createElement('div'), { id: 'mia-copied', textContent: 'Lien copié' });
      el.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:8px 16px;border-radius:10px;background:#1f1d2b;color:#fff;font:500 13px system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25);transition:opacity .3s;pointer-events:none';
      document.documentElement.append(el);
      setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 1200);
    }
    return ok;
  } }).catch(() => []);
  if (res?.result) return true;
  // Firefox : la page d'arrière-plan a un DOM, elle copie elle-même (pas de document offscreen).
  if (IS_FIREFOX) return navigator.clipboard.writeText(url).then(() => true, () => false);
  const doc = chrome.runtime.getURL('offscreen/clipboard.html');
  const open = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [doc] });
  if (!open.length) await chrome.offscreen.createDocument({ url: doc, reasons: ['CLIPBOARD'], justification: "Copier l'adresse de l'onglet" }).catch(() => {});
  return !!(await chrome.runtime.sendMessage({ type: 'mia:clip', text: url }).catch(() => null))?.ok;
}
globalThis.copyTabUrl = copyTabUrl; // pour les tests (le clavier n'atteint pas les commandes en headless)

chrome.action.onClicked.addListener((tab) => { showPanel(tab?.windowId, { toggle: true, tabId: tab?.id }); checkDiskVersion(); });

// ---------- Mode développement (Mia chargée depuis son dépôt, pas depuis le zip publié) ----------
// Clic droit sur l'icône → « Recharger Mia ». Le manifest.json du dossier est relu chaque minute : s'il annonce
// une autre version que celle qui tourne (après un git pull), l'icône porte le badge « MAJ ».
// Le zip publié est aussi chargé « non empaqueté » avec le même identifiant : DEV_COPY (lib/config.js) le distingue.
const RELOAD_MENU = 'mia-reload';
const DEV_CHECK = 'mia-dev-check';
// Rechargement demandé (menu ci-dessus, « recharge-toi » dans le chat) : les onglets de Mia reviennent ensuite.
// Ordres réservés aux pages de Mia : un script injecté dans un site ne les donne jamais, un site compromis pourrait essayer.
const fromMia = (sender) => !!sender?.url?.startsWith(chrome.runtime.getURL(''));
chrome.runtime.onMessage.addListener((msg, sender) => { if (msg?.type === 'mia:reload' && fromMia(sender)) reloadMia(); });
// Onglets rouverts, puis ce que la mise à jour apporte s'il y en a eu une.
reopenTabs().catch((e) => console.warn('Réouverture des onglets', e)).then(presentUpdate).catch((e) => console.warn('Nouveautés', e));
Object.assign(globalThis, { rememberTabs, reopenTabs, reloadMia }); // pour les tests
const devMode = isDevMode();
async function checkDiskVersion() {
  if (!(await devMode)) return null;
  const running = chrome.runtime.getManifest().version;
  let disk;
  try { disk = (await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json()).version; } catch { return null; } // fichier en cours d'écriture
  // Version plus récente dans le dossier (git pull fait à la main), ou dans le dépôt (lib/selfupdate.js).
  const ready = pendingOf(await updateState());
  if (ready) disk = ready.to;
  const stale = !!disk && disk !== running;
  if (!stale) { await paintShortcutBadge(); } else {
    await chrome.action.setBadgeText({ text: 'MAJ' });
    await chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
    await chrome.action.setTitle({ title: ready ? `Ouvrir Mia\nMise à jour ${disk} prête (${running} chargée) : clic droit → Mettre à jour Mia` : `Ouvrir Mia\nVersion ${disk} dans le dossier (${running} chargée) : clic droit → Recharger Mia` });
  }
  chrome.contextMenus.update(RELOAD_MENU, { title: ready ? `Mettre à jour Mia (${running} → ${disk})` : stale ? `Recharger Mia (${running} → ${disk})` : 'Recharger Mia' }, () => void chrome.runtime.lastError);
  return { running, disk, stale };
}
globalThis.checkDiskVersion = checkDiskVersion; // pour les tests

// Raccourcis perdus (réinstallation de Mia) : badge « ! » et info-bulle ; le détail et le lien sont dans les réglages.
let lostShortcuts = [];
async function paintShortcutBadge() {
  const lost = lostShortcuts.length;
  await chrome.action.setBadgeText({ text: lost ? '!' : '' });
  if (lost) await chrome.action.setBadgeBackgroundColor({ color: '#b45309' });
  await chrome.action.setTitle({ title: lost ? `Ouvrir Mia\nRaccourcis clavier perdus : ${lostShortcuts.map((l) => l.description).join(', ')}. Réglages → Personnalisation pour les rétablir.` : 'Ouvrir Mia' });
}
async function refreshShortcutBadge() {
  lostShortcuts = await checkShortcuts().catch(() => lostShortcuts);
  if ((await chrome.action.getBadgeText({})) !== 'MAJ') await paintShortcutBadge();
}
globalThis.refreshShortcutBadge = refreshShortcutBadge; // pour les tests
// Pas d'écriture dans le stockage au tout début du démarrage : la vérification attend quelques secondes.
setTimeout(() => refreshShortcutBadge(), 5000);
chrome.runtime.onMessage.addListener((msg) => { if (msg?.type === 'mia:shortcuts-changed') refreshShortcutBadge(); });
devMode.then(async (dev) => {
  if (!dev) return;
  if (!(await chrome.alarms.get(DEV_CHECK))) chrome.alarms.create(DEV_CHECK, { periodInMinutes: 1 });
  checkDiskVersion();
});
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === DEV_CHECK) checkDiskVersion(); });

// Mise à jour depuis le dépôt : vérifiée tous les quarts d'heure (et au réveil de l'ordinateur, l'alarme étant alors en retard).
const SELF_UPDATE = 'mia-self-update';
devMode.then(async (dev) => { if (dev && !(await chrome.alarms.get(SELF_UPDATE))) chrome.alarms.create(SELF_UPDATE, { delayInMinutes: 1, periodInMinutes: 15 }); });
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === SELF_UPDATE) checkUpdate().catch((e) => console.warn('Mise à jour', e)); });
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.selfUpdate) checkDiskVersion(); });
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'mia:self-update' || !fromMia(sender)) return undefined;
  devMode.then((dev) => (dev ? (msg.op === 'apply' ? applyUpdate() : checkUpdate({ manual: true })) : { message: 'Réservé à Mia chargée depuis son dépôt.' }))
    .then(reply, (e) => reply({ message: e.message }));
  return true;
});
async function updateFromHere() {
  const s = await applyUpdate();
  if (s.message) openUpdatePage(); // pas faite : la page dit pourquoi
}
// Synchronisation qui attend quelque chose de l'utilisateur (clé à ressaisir, applications disparues) : dit une fois, à
// l'apparition ; un clic ouvre les réglages de synchronisation, où cela se règle.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.githubSyncStatus) return;
  const { oldValue: was = {}, newValue: now = {} } = changes.githubSyncStatus;
  const keys = (now.keysCleared || []).filter((k) => !was.keysCleared?.includes(k));
  const gone = (now.appsMissing || []).filter((id) => !was.appsMissing?.includes(id));
  if (gone.length) chrome.notifications.create('sync-note:apps', { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), title: gone.length > 1 ? `${gone.length} applications ont disparu de cet ordinateur` : 'Une application a disparu de cet ordinateur', message: `${gone.slice(0, 5).join(', ')} : rien n’est supprimé ailleurs. Cliquez pour les remettre ici, ou les supprimer partout.` });
  if (keys.length) chrome.notifications.create('sync-note:keys', { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), title: 'Clé à ressaisir sur cet ordinateur', message: `${keys.join(', ')} : l’adresse du service a changé sur un autre ordinateur. L’ancienne clé ne lui a pas été envoyée.` });
});
chrome.notifications.onClicked.addListener((id) => { if (id.startsWith('sync-note:')) { chrome.notifications.clear(id); chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html#sync') }); } });
chrome.notifications.onClicked.addListener((id) => { if (id === 'self-update') { chrome.notifications.clear(id); openUpdatePage(); } });
chrome.notifications.onButtonClicked.addListener((id, index) => { if (id === 'self-update') { chrome.notifications.clear(id); if (index === 0) updateFromHere(); else openUpdatePage(); } });

// Les API de modèles (GitHub Models, Ollama…) refusent parfois l'en-tête Origin d'une extension : on le
// retire pour ces hôtes uniquement. Microsoft, lui, l'exige : on n'y touche pas ailleurs.
// Jira et Confluence refusent l'origine d'une extension, mais Jira Cloud refuse aussi un POST sans Origin
// (403 « XSRF check failed ») : on leur présente leur propre origine.
async function installOriginRule() {
  const settings = await getSettings();
  const domains = ['github.com', 'github.ai', 'api.anthropic.com'];
  // L'API Datadog s'authentifie par clés : l'Origin d'une extension n'y a pas sa place.
  if (settings.services.datadog.site) domains.push(new URL(datadogApi(settings.services.datadog.site)).hostname);
  for (const url of [settings.custom.baseUrl, settings.transcription.api.baseUrl, settings.services.gitlab.baseUrl]) {
    try { domains.push(new URL(url).hostname); } catch { /* non configuré */ }
  }
  const atlassianSites = new Set(); // origines, port compris : Jira et Confluence partagent parfois le même hôte
  for (const url of [settings.services.jira.baseUrl, settings.services.confluence.baseUrl]) {
    try { atlassianSites.add(new URL(url).origin); } catch { /* non configuré */ }
  }
  const rule = (id, priority, target, header) => ({
    id,
    priority,
    action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Origin', ...header }] },
    condition: { initiatorDomains: [IS_FIREFOX ? location.hostname : chrome.runtime.id], /* Firefox : UUID interne */ ...target, resourceTypes: ['xmlhttprequest'] },
  });
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1, 2, 3],
    addRules: [
      rule(1, 1, { requestDomains: domains }, { operation: 'remove' }),
      ...[...atlassianSites].map((origin, i) => rule(2 + i, 2, { urlFilter: `|${origin}/` }, { operation: 'set', value: origin })),
    ],
  });
}
installOriginRule().catch((e) => console.warn('Règle réseau non installée', e));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) { syncTranslateMenu(); syncTalkMenu(); installOriginRule().catch(() => {}); scheduleDashboard().catch(() => {}); scheduleWatch().catch(() => {}); scheduleRoutines().catch(() => {}); }
});

/** Ouvre « Quoi de neuf » après le passage de `from` à la version installée, si elle a des points forts. */
async function openWhatsNew(from) {
  const current = chrome.runtime.getManifest().version;
  if (baseVersion(from) === baseVersion(current) || !highlightsFor(current, from).length) return;
  if ((await getSettings()).whatsNew === false) return;
  chrome.tabs.create({ url: chrome.runtime.getURL(`whatsnew/whatsnew.html?from=${encodeURIComponent(from)}`) });
}
globalThis.openWhatsNew = openWhatsNew; // pour les tests (Chromium de Playwright : pas d'onInstalled « update »)

chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'ask', title: 'Demander à Mia : « %s »', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'expliquer', title: 'Expliquer avec Mia', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'resumer', title: 'Résumer cette page avec Mia', contexts: ['page'] });
    chrome.contextMenus.create({ id: 'tab-icon', title: 'Changer l\'icône de cet onglet…', contexts: ['page'], documentUrlPatterns: ['http://*/*', 'https://*/*'] });
    devMode.then((dev) => { if (dev) { chrome.contextMenus.create({ id: RELOAD_MENU, title: 'Recharger Mia', contexts: ['action'] }); checkDiskVersion(); } });
    syncTranslateMenu(); syncTalkMenu();
  });
  // Installation neuve : l'assistant de configuration (les réglages complets restent à un clic).
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('welcome/welcome.html') });
  // Passage à une nouvelle version (pas un simple build) : « Quoi de neuf » une fois, s'il y a des points forts
  // à présenter et que l'utilisateur ne l'a pas désactivé. Lecture seule des réglages (rien n'est écrit ici).
  if (reason === 'update' && previousVersion) openWhatsNew(previousVersion).catch((e) => console.warn('Quoi de neuf', e));
  // Les onglets déjà ouverts reçoivent le sélecteur d'onglets sans avoir à être rechargés
  // (Chrome n'injecte les scripts du manifeste que dans les pages chargées ensuite).
  chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).then((tabs) => {
    for (const tab of tabs) chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content/switcher.js'] }).catch(() => {});
  });
});

// Transmet une demande au panneau (qui la lit au démarrage ou via storage.onChanged).
async function queue(pending, windowId) {
  await chrome.storage.session.set({ pending: { id: crypto.randomUUID(), ...(windowId != null ? { windowId } : {}), ...pending } });
}

// sidePanel.open exige un geste utilisateur : showPanel l'appelle avant tout await.
function openPanel(tab, pending) {
  return Promise.all([showPanel(tab?.windowId, { tabId: tab?.id }), queue({ ...(tab?.id != null ? { tabId: tab.id } : {}), ...pending }, tab?.windowId)]);
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'ask') openPanel(tab, { mode: 'page', selection: info.selectionText, autoSend: false });
  if (info.menuItemId === 'expliquer') openPanel(tab, { mode: 'page', text: '/expliquer', selection: info.selectionText, autoSend: true });
  if (info.menuItemId === 'resumer') openPanel(tab, { mode: 'page', text: '/resumer', autoSend: true });
  if (info.menuItemId === 'tab-icon') openPanel(tab, { tabIcon: true });
  if (info.menuItemId === RELOAD_MENU) updateState().then((s) => (pendingOf(s) ? updateFromHere() : reloadMia()));
  if (info.menuItemId === TALK_LINK) openContext(linkContext(info.linkUrl), beside(tab)).catch(() => {});
  if (info.menuItemId === TALK_PAGE && tab?.url) openContext(linkContext(tab.url, tab.title), beside(tab)).catch(() => {});
  if (info.menuItemId === TRANSLATE_MENU && tab?.id != null) translatePage(tab.id).catch(() => {});
});

// ---------- Tout en conversation (lib/convcontext.js) ----------
// Clic droit sur un lien ou une page : sa conversation s'ouvre dans l'onglet suivant.
const TALK_LINK = 'mia-talk-link';
const TALK_PAGE = 'mia-talk-page';
const beside = (tab) => (tab?.index != null ? { index: tab.index + 1, windowId: tab.windowId } : {});
function syncTalkMenu() {
  getSettings().then((s) => {
    const on = convFirst(s, 'links');
    const web = ['http://*/*', 'https://*/*'];
    for (const item of [
      { id: TALK_LINK, title: 'Parler de ce lien avec Mia', contexts: ['link'], targetUrlPatterns: web },
      { id: TALK_PAGE, title: 'Parler de cette page avec Mia', contexts: ['page'], documentUrlPatterns: web },
    ]) {
      chrome.contextMenus.remove(item.id, () => {
        void chrome.runtime.lastError;
        if (on) chrome.contextMenus.create(item, () => void chrome.runtime.lastError);
      });
    }
  }).catch(() => {});
}
syncTalkMenu();
// Fin de transcription : la notification de l'enregistreur ouvre la conversation de la réunion.
chrome.notifications.onClicked.addListener(async (id) => {
  if (!id.startsWith('talk:')) return;
  chrome.notifications.clear(id);
  const { recMeetings = [] } = await chrome.storage.local.get('recMeetings');
  const m = recMeetings.find((x) => x.id === id.slice(5));
  if (m) openContext(meetingContext(m)).catch(() => {});
});

// ---------- Séances de travail avec Mia (lib/worksession.js) : à l'heure dite, leur conversation est à un clic ----------
chrome.alarms.onAlarm.addListener(async (alarm) => {
  const id = sessionOf(alarm.name);
  const conv = id && await getConversation(id).catch(() => null);
  if (!conv || conv.archived) return;
  const late = Date.now() - alarm.scheduledTime > 30 * 60000; // ordinateur éteint à l'heure dite
  chrome.notifications.create(SESSION_NOTE + id, { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), requireInteraction: !late, title: (late ? `Séance passée : ${conv.title}` : `C’est l’heure : ${conv.title}`).slice(0, 100), message: 'Mia a préparé le sujet. Cliquez pour commencer.' });
});
chrome.notifications.onClicked.addListener((id) => { if (id.startsWith(SESSION_NOTE)) { chrome.notifications.clear(id); openConversation(id.slice(SESSION_NOTE.length)).catch(() => {}); } });

// ---------- Traduction de la page en place (lib/pagetranslate.js) ----------
// Lancée par le bouton du panneau (message mia:translate-page) ou le clic droit ; elle se poursuit ici, panneau
// fermé ou non. La page montre son avancement dans un bandeau.
const TRANSLATE_MENU = 'mia-translate';
function syncTranslateMenu() {
  getSettings().then((s) => {
    const on = !!s.experimental?.pageTranslate;
    chrome.contextMenus.remove(TRANSLATE_MENU, () => {
      void chrome.runtime.lastError;
      if (on) chrome.contextMenus.create({ id: TRANSLATE_MENU, title: 'Traduire cette page avec Mia', contexts: ['page'] }, () => void chrome.runtime.lastError);
    });
  }).catch(() => {});
}
syncTranslateMenu();
async function translatePage(tabId) {
  const s = await getSettings();
  if (!s.experimental?.pageTranslate) return { error: 'Traduction de la page désactivée dans les réglages' };
  const lang = (s.translate?.lang || '').trim() || DEFAULT_LANG;
  try {
    return await translateTab(tabId, lang, ({ messages, signal }) => chatStream({ messages, signal, onDelta: () => {}, meter: { use: 'translate' } }));
  } catch (e) {
    const error = /Cannot access|cannot be scripted|chrome:\/\/|extensions gallery/i.test(e.message) ? 'Chrome ne permet pas de modifier cette page' : e.message;
    chrome.notifications.create({ type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), title: 'Traduction impossible', message: error });
    return { error };
  }
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  // Pages de Mia seulement (panneau, y compris ouvert en onglet), pas les scripts injectés dans les sites.
  if (msg?.type !== 'mia:translate-page' || msg.tabId == null || !fromMia(sender)) return;
  // Réponse immédiate : la traduction se poursuit, son avancement s'affiche dans la page.
  translatePage(msg.tabId).catch(() => {});
  reply({ ok: true });
});

// Barre d'adresse : « mia <question> ».
chrome.omnibox.setDefaultSuggestion({ description: 'Demander à Mia : %s' });
chrome.omnibox.onInputEntered.addListener(async (text) => {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  // Une question tapée dans la barre d'adresse lance une recherche globale.
  openPanel(tab, { mode: 'global', text, autoSend: true });
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === 'mia:open') openPanel(sender.tab, { mode: 'page', ...msg.pending });
  // Une page de Mia a tenté d'ouvrir le panneau elle-même : on vérifie qu'il est bien là.
  if (msg?.type === 'mia:ensure-panel' && fromMia(sender)) {
    if (msg.tabId != null && !noPanel) panelOnTab(msg.tabId, true);
    showPanel(msg.windowId, { open: false });
  }
});

// ---------- Correcteur pendant la saisie ----------
// content/grammar.js envoie le texte du champ ; la requête part d'ici (pas de CORS ni de CSP de la page).
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === 'mia:grammar') {
    getSettings().then((s) => checkGrammar(msg.text, s)).then(reply, (e) => reply({ error: e.message }));
    return true;
  }
  if (msg?.type === 'mia:grammar-learn' && typeof msg.word === 'string' && msg.word.trim()) {
    getSettings().then((s) => {
      const word = msg.word.trim().slice(0, 100);
      const list = s.grammar.dictionary || [];
      return list.some((w) => w.toLowerCase() === word.toLowerCase()) ? null : saveSettings({ grammar: { dictionary: [...list, word] } });
    }).then(() => reply({ ok: true }), (e) => reply({ error: e.message }));
    return true;
  }
});

// ---------- Actions en ligne (bulle de sélection) ----------

const INLINE_ACTIONS = {
  expliquer: 'Explique ce passage simplement, en quelques phrases.',
  resumer: 'Résume ce passage en quelques points clés.',
  traduire: "Traduis ce texte en français ; s'il est déjà en français, traduis-le en anglais. Réponds uniquement avec la traduction.",
  reformuler: 'Reformule ce texte pour le rendre plus clair et fluide, dans la même langue et le même ton. Réponds uniquement avec le texte réécrit, sans guillemets ni commentaire.',
  corriger: "Corrige l'orthographe, la grammaire et la typographie de ce texte sans changer le style ni la langue. Réponds uniquement avec le texte corrigé, sans guillemets ni commentaire.",
  raccourcir: 'Raccourcis ce texte en gardant l’essentiel, dans la même langue. Réponds uniquement avec le texte réécrit, sans guillemets ni commentaire.',
};

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'mia-inline') return;
  const abort = new AbortController();
  port.onDisconnect.addListener(() => abort.abort());
  port.onMessage.addListener(async ({ action, text }) => {
    try {
      const instruction = INLINE_ACTIONS[action];
      if (!instruction) throw new Error('Action inconnue');
      const settings = await getSettings();
      const system = await buildSystemPrompt({ ...settings, memoryEnabled: false });
      await chatStream({
        signal: abort.signal, meter: { use: 'inline' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: `<selection>\n${text.slice(0, 20000)}\n</selection>\n\n${instruction}` },
        ],
        onDelta: (_, full) => port.postMessage({ text: splitMemories(full).text }),
      });
      port.postMessage({ done: true });
    } catch (e) {
      if (!abort.signal.aborted) port.postMessage({ error: e.message });
    }
  });
});

// Combinaisons modèle + langue de la transcription : créées à partir de l'ancien réglage (1.26).
ensureCombos().catch(() => {});
// Brief du matin et fiches de l'agenda du module Sprint (retiré en 1.93) : leurs anciennes alarmes ne servent plus.
chrome.alarms.clear('mia-brief'); chrome.alarms.clear('mia-agenda');

// ---------- Tableau de bord : onglet sur mesure avant chaque réunion importante ----------

const DASHBOARD = 'mia-dashboard';
async function scheduleDashboard() {
  if (dashboardEnabled(await getSettings())) { if (!(await chrome.alarms.get(DASHBOARD))) chrome.alarms.create(DASHBOARD, { periodInMinutes: 5, delayInMinutes: 0.2 }); } else chrome.alarms.clear(DASHBOARD);
}
scheduleDashboard().catch(() => {});
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== DASHBOARD) return;
  try {
    const s = await getSettings();
    const notify = s.dashboard?.notify !== false;
    const talk = convFirst(s, 'meetings');
    for (const { event, opened } of await openDueMeetings()) {
      if (!notify) continue;
      const at = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(event.start);
      chrome.notifications.create(`tdb:${event.id}`.slice(0, 500), {
        type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: `${event.subject}`.slice(0, 100), message: talk ? `Réunion à ${at} : sa conversation est prête, cliquez pour l’ouvrir et l’enregistrer.` : `Réunion à ${at} : ${opened ? 'votre onglet de préparation est prêt' : 'la fiche de préparation est prête (cliquez pour l’ouvrir)'}.`,
      });
    }
  } catch (e) {
    console.warn('Tableau de bord', e.message);
  }
});
chrome.notifications.onClicked.addListener(async (id) => {
  if (!id.startsWith('tdb:')) return;
  if (convFirst(await getSettings(), 'meetings')) {
    chrome.notifications.clear(id);
    const event = await findEvent(id.slice(4)).catch(() => null);
    if (event) { openContext(eventContext(event)).catch(() => {}); return; }
  }
  // L'onglet de la réunion s'il est déjà ouvert, sinon on l'ouvre (ouverture automatique décochée).
  const url = meetingPageUrl(id.slice(4));
  const [tab] = await chrome.tabs.query({ url: chrome.runtime.getURL('meetings/meetings.html*') }).then((tabs) => tabs.filter((t) => t.url === url));
  if (tab) { chrome.tabs.update(tab.id, { active: true }); chrome.windows.update(tab.windowId, { focused: true }); }
  else chrome.tabs.create({ url });
  chrome.notifications.clear(id);
});

// ---------- Connexion demandée par Teams ou Outlook (lib/worktabs.js) ----------
// Un clic sur la notification affiche la page de connexion ; une fois faite, l'onglet se referme et l'agenda est relu.
chrome.notifications.onClicked.addListener((id) => {
  if (!id.startsWith(LOGIN_NOTE)) return;
  showLogin(id.slice(LOGIN_NOTE.length)).catch((e) => console.warn('Connexion', e.message));
});
// Onglets de Mia en arrière-plan : leur rythme, et leur fermeture si la page qui les a ouverts a disparu.
servePulse();
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === SWEEP) sweepMiaTabs(); });
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== 'complete' || !/^https:/.test(tab.url || '')) return;
  await leaveSignedOut(tab);
  if (await loginDone(tab) !== 'outlook') return;
  await chrome.storage.session.remove('agendaFailed');
  if (dashboardEnabled(await getSettings())) todayEvents().catch((e) => console.warn('Agenda après connexion', e.message));
});

// ---------- Surveiller une page (expérimental) : notification et résumé à chaque changement ----------

const WATCH = 'mia-watch';
// Un réveil toutes les 5 minutes relit les pages dont l'échéance est passée (chacune a sa fréquence).
async function scheduleWatch() {
  const on = (await getSettings()).experimental?.watch && (await getWatches()).length;
  if (on) { if (!(await chrome.alarms.get(WATCH))) chrome.alarms.create(WATCH, { periodInMinutes: 5, delayInMinutes: 1 }); } else chrome.alarms.clear(WATCH);
}
scheduleWatch().catch(() => {});
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.watches) scheduleWatch().catch(() => {}); });
let watching = false; // une seule tournée à la fois (une lecture peut durer plus qu'un réveil)
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== WATCH || watching) return;
  if (!(await getSettings()).experimental?.watch) return;
  watching = true;
  try {
    for (const w of await checkDueWatches()) {
      chrome.notifications.create(`watch:${w.id}:${w.changedAt}`, {
        type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: `Changement : ${w.title}`.slice(0, 100), message: w.summary.slice(0, 300),
      });
    }
  } catch (e) {
    console.warn('Surveillance des pages', e.message);
  } finally {
    watching = false;
  }
});
chrome.notifications.onClicked.addListener(async (id) => {
  if (!id.startsWith('watch:')) return;
  chrome.notifications.clear(id);
  const w = (await getWatches()).find((x) => x.id === id.split(':')[1]);
  if (!w) return;
  // Tout en conversation : ce qui a changé s'explique dans la conversation de la page.
  if (convFirst(await getSettings(), 'links')) { openContext(linkContext(w.url, w.title), { refresh: true }).catch(() => {}); return; }
  // L'onglet de la page s'il est ouvert (rechargé), sinon un nouvel onglet.
  const tab = (await chrome.tabs.query({})).find((t) => t.url === w.url);
  if (tab) { chrome.tabs.update(tab.id, { active: true }); chrome.tabs.reload(tab.id); chrome.windows.update(tab.windowId, { focused: true }); }
  else chrome.tabs.create({ url: w.url });
});

// ---------- Routines planifiées (expérimental) : demandes relancées à heure fixe ----------

const ROUTINES = 'mia-routines';
// Un réveil toutes les 5 minutes lance les routines dont l'échéance est passée (rattrapage dans les 12 h).
async function scheduleRoutines() {
  const settings = await getSettings();
  const on = (await getRoutines()).some((r) => r.enabled && routineAllowed(r, settings));
  if (on) { if (!(await chrome.alarms.get(ROUTINES))) chrome.alarms.create(ROUTINES, { periodInMinutes: 5, delayInMinutes: 1 }); } else chrome.alarms.clear(ROUTINES);
}
scheduleRoutines().catch(() => {});
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes.routines || changes.settings)) scheduleRoutines().catch(() => {}); });

function notifyRoutine({ routine, error }) {
  if (!routine) return;
  chrome.notifications.create(`routine:${routine.id}:${routine.lastRunAt}`, {
    type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: (error ? `Routine en échec : ${routine.name}` : routine.name).slice(0, 100),
    message: (error || routine.lastSummary || 'Résultat prêt.').slice(0, 300),
  });
}
let routineRunning = false; // une routine à la fois
async function runDueRoutines() {
  if (routineRunning) return;
  routineRunning = true;
  try {
    for (const r of await dueRoutines()) notifyRoutine(await runRoutine(r, { at: lastOccurrence(r) }));
  } catch (e) {
    console.warn('Routines', e.message);
  } finally {
    routineRunning = false;
  }
}
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === ROUTINES) runDueRoutines(); });
// « Lancer maintenant » (réglages) : exécutée ici, pour survivre à la fermeture de la page.
// Relance demandée depuis l'en-tête du panneau (« synchro en échec ») : faite ici, le panneau peut se fermer entre-temps.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'mia:sync-now' || !fromMia(sender)) return undefined;
  syncNow().then((status) => reply({ error: '', status }), (e) => reply({ error: e.message }));
  return true;
});
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'mia:routine-run' || !fromMia(sender)) return undefined;
  getRoutines().then((list) => list.find((r) => r.id === msg.id))
    .then((r) => (r ? runRoutine(r) : { error: 'Routine introuvable.' }))
    .then((res) => { notifyRoutine(res); reply({ error: res.error || '', quiet: res.quiet || '' }); }, (e) => reply({ error: e.message }));
  return true;
});
chrome.notifications.onClicked.addListener(async (id) => {
  if (!id.startsWith('routine:')) return;
  chrome.notifications.clear(id);
  const r = (await getRoutines()).find((x) => x.id === id.split(':')[1]);
  // La conversation de la routine, en pleine page.
  if (r) chrome.tabs.create({ url: chrome.runtime.getURL(`sidepanel/sidepanel.html?conv=${encodeURIComponent(r.convId)}`) });
});

// ---------- Suivi de sujets (expérimental) : fiches mises à jour une fois par jour ----------

const TOPICS = 'mia-topics';
// Un réveil toutes les heures et au démarrage du navigateur : le premier de la journée met les fiches à jour (lib/topics.js).
async function scheduleTopics() {
  if ((await getSettings()).experimental?.topics) { if (!(await chrome.alarms.get(TOPICS))) chrome.alarms.create(TOPICS, { periodInMinutes: 60, delayInMinutes: 2 }); } else chrome.alarms.clear(TOPICS);
}
scheduleTopics().catch(() => {});
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.settings) scheduleTopics().catch(() => {}); });
async function runTopics() {
  try {
    const { done, moved, errors, retry } = await refreshDue();
    if (!done && (!errors.length || retry)) return; // tout a échoué : nouvel essai dans une heure, dit s'il échoue encore
    if (!moved.length && !errors.length) return; // rien de nouveau : on ne dérange pas
    chrome.notifications.create(`topics:${Date.now()}`, {
      type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: moved.length ? `Sujets suivis : ${moved.length} ont bougé` : !done ? 'Sujets suivis : mise à jour impossible' : `Sujets suivis : ${errors.length} non mis à jour`,
      message: (moved.length ? moved.slice(0, 4).join(' · ') : errors[0]).slice(0, 300),
    });
  } catch (e) {
    console.warn('Sujets suivis', e.message);
  }
}
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === TOPICS) runTopics(); });
chrome.runtime.onStartup.addListener(() => { runTopics(); });
chrome.notifications.onClicked.addListener((id) => {
  if (!id.startsWith('topics:')) return;
  chrome.notifications.clear(id);
  chrome.tabs.create({ url: chrome.runtime.getURL('topics/topics.html') });
});

// ---------- Synchronisation (dépôt GitHub, si configuré) ----------

const SYNC_SOON = 'mia-sync-soon';
const SYNC_PERIODIC = 'mia-sync';

// Créée seulement si absente : la recréer à chaque réveil du service worker remettait le compte à 15 minutes.
chrome.alarms.get(SYNC_PERIODIC).then((a) => { if (!a) chrome.alarms.create(SYNC_PERIODIC, { periodInMinutes: 15 }); });
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== SYNC_SOON && alarm.name !== SYNC_PERIODIC) return;
  if (await anySyncConfigured()) syncNow().catch((e) => console.warn('Synchronisation', e.message));
});

// Applications locales : leurs données (data/*.json, écrites par l'app sur le disque) ne passent pas par chrome.storage.
// Quitter ou fermer l'onglet d'une app demande une synchronisation ; sinon la synchronisation périodique les emporte.
const APP_TAB = /^http:\/\/(localhost|127\.0\.0\.1):4[89]\d\d\//;
async function leftAppTab(tabId, url) {
  const { appTabs = [] } = await chrome.storage.session.get('appTabs');
  const was = appTabs.includes(tabId);
  const is = url != null && APP_TAB.test(url);
  if (is === was) return;
  await chrome.storage.session.set({ appTabs: is ? [...appTabs, tabId] : appTabs.filter((t) => t !== tabId) });
  if (was) chrome.alarms.create(SYNC_SOON, { delayInMinutes: 0.1 });
}
// Conversations à l'ancien format (une seule liste, jusqu'à la 2.4) : converties. Rien n'est écrit s'il n'y en a pas.
exclusive(migrateConversations).catch((e) => console.warn('Conversations', e.message));
sweepTempSessions().catch((e) => console.warn('Conversation temporaire', e.message)); // sans effet s'il n'y en a pas
watchTabMarks(); // icônes et noms d'onglets choisis par l'utilisateur
chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.url) leftAppTab(tabId, info.url); });
chrome.tabs.onRemoved.addListener((tabId) => { leftAppTab(tabId, null); });

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local') return;
  // Une écriture accompagnée de syncStamps vient de la synchronisation elle-même : rien à renvoyer.
  if (changes.syncStamps) return;
  const edited = SYNCED_SECTIONS.filter((key) => changes[key]);
  if (edited.length) {
    await exclusive(async () => {
      const { syncStamps = {} } = await chrome.storage.local.get('syncStamps');
      for (const key of edited) syncStamps[key] = Date.now();
      await chrome.storage.local.set({ syncStamps });
    });
  }
  if (edited.length || convEdited(changes) || changes.pages || changes.todos || changes.sprints || changes.meetings || changes.recMeetings || changes.crDocs || changes.topics || changes.favorites || changes.tabMarks || changes.focus || changes.meetingKits || changes.repoNotes || changes.voices
    // Agenda et fiches du tableau de bord : seulement si l'option de synchronisation est cochée.
    || ((changes.dashboardAgenda || changes.dashboardAgendaDays || changes.dashboardPreps) && (await getSettings()).sync?.github?.agenda)) chrome.alarms.create(SYNC_SOON, { delayInMinutes: 0.5 });
});

// ---------- Fin de transcription : notification « Publier le compte rendu ? » (posée par l'enregistreur) ----------
// Traitée ici : l'onglet de l'enregistreur peut être fermé. Une destination ouvre le panneau (dans le geste) et lui
// confie la rédaction ; « Non » retire la question de la réunion ; un clic sur la notification ouvre la réunion.

let focusedWindow = null;
chrome.windows.onFocusChanged.addListener((id) => { if (id !== chrome.windows.WINDOW_ID_NONE) focusedWindow = id; });

chrome.notifications.onButtonClicked.addListener(async (id, index) => {
  const ask = parseCrAskId(id);
  if (!ask) return;
  chrome.notifications.clear(id);
  const choice = ask.choices[index] || 'no';
  if (choice === 'no') return answerCrAsk(ask.meetingId, 'no');
  // sidePanel.open exige le geste : avant tout await quand la fenêtre est connue.
  let windowId = focusedWindow;
  const shown = windowId != null ? showPanel(windowId) : null;
  if (windowId == null) { windowId = (await chrome.windows.getLastFocused().catch(() => null))?.id ?? null; showPanel(windowId); }
  const pending = await answerCrAsk(ask.meetingId, choice);
  if (pending) await queue(pending, windowId);
  await shown;
});
chrome.notifications.onClicked.addListener((id) => {
  const ask = parseCrAskId(id);
  if (!ask) return;
  chrome.notifications.clear(id);
  chrome.tabs.create({ url: chrome.runtime.getURL(`record/recorder.html?meeting=${encodeURIComponent(ask.meetingId)}`) });
});
