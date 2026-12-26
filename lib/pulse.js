// Onglet de Mia en arrière-plan, sans ralentissement. Chrome ne réveille un onglet caché qu'une fois par seconde (minuteries)
// et n'y dessine rien (requestAnimationFrame jamais appelé) : Outlook ou Teams y tournent au ralenti, fenêtre réduite comprise.
// Le service worker, lui, n'est pas freiné : il envoie une impulsion régulière, qui déclenche dans la page les minuteries arrivées
// à échéance. Les minuteries du navigateur restent posées : sans impulsion, la page marche comme d'habitude, en plus lent.
// (/salles, lib/rooms.js, garde sa fenêtre au premier plan : l'utilisateur y a des choses à remplir.)
// Seulement dans les onglets que Mia ouvre et referme, jamais dans ceux de l'utilisateur. La page n'est pas trompée : elle se sait cachée.
export const PULSE = 'mia-pulse';
const EVERY = 25; // ms

/** Service worker : bat la mesure pour chaque onglet qui le demande. */
export function servePulse() {
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== PULSE) return;
    const timer = setInterval(() => { try { port.postMessage(1); } catch { clearInterval(timer); } }, EVERY);
    port.onDisconnect.addListener(() => clearInterval(timer));
  });
}

/** Exécutée dans la page et dans le monde isolé de Mia : doit rester autonome. `connect` : le côté qui reçoit les impulsions. */
export function pulseTimers(name, connect) {
  if (window.miaPulse) return;
  window.miaPulse = true;
  const native = { set: window.setTimeout.bind(window), clear: window.clearTimeout.bind(window), every: window.setInterval.bind(window), stop: window.clearInterval.bind(window), raf: window.requestAnimationFrame.bind(window), caf: window.cancelAnimationFrame.bind(window) };
  const timers = new Map(); const frames = new Map();
  window.setTimeout = (fn, ms = 0, ...args) => {
    if (typeof fn !== 'function') return native.set(fn, ms);
    const run = () => { if (timers.delete(id)) { native.clear(id); fn(...args); } };
    const id = native.set(run, ms);
    timers.set(id, { at: performance.now() + (Number(ms) || 0), run });
    return id;
  };
  window.setInterval = (fn, ms = 0, ...args) => {
    if (typeof fn !== 'function') return native.every(fn, ms);
    const gap = Math.max(4, Number(ms) || 0);
    const t = { at: performance.now() + gap, run: () => { if (timers.has(id) && performance.now() >= t.at - 2) { t.at = performance.now() + gap; fn(...args); } } };
    const id = native.every(t.run, gap);
    timers.set(id, t);
    return id;
  };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); native.clear(id); };
  window.requestAnimationFrame = (fn) => {
    const run = (now) => { if (frames.delete(id)) { native.caf(id); fn(now); } };
    const id = native.raf(run);
    frames.set(id, { at: performance.now() + 16, run });
    return id;
  };
  window.cancelAnimationFrame = (id) => { frames.delete(id); native.caf(id); };
  document.addEventListener(name, () => {
    if (document.visibilityState === 'visible') return; // affiché : le navigateur s'en charge
    const now = performance.now();
    for (const t of [...timers.values(), ...frames.values()]) if (t.at <= now) { try { t.run(now); } catch (e) { native.set(() => { throw e; }, 0); } }
  });
  if (!connect) return;
  const plug = () => {
    try {
      const port = chrome.runtime.connect({ name });
      port.onMessage.addListener(() => document.dispatchEvent(new Event(name)));
      port.onDisconnect.addListener(() => native.set(plug, 1000)); // service worker redémarré
    } catch { /* Mia rechargée : la page reprend le rythme du navigateur */ }
  };
  plug();
}

const pulsed = new Set();
/** Donne le rythme à l'onglet `tabId`, à chaque page qu'il charge, jusqu'à sa fermeture. */
export function pulseTab(tabId) {
  if (pulsed.has(tabId) || !chrome.scripting) return;
  pulsed.add(tabId);
  const inject = () => {
    for (const [world, connect] of [['MAIN', false], ['ISOLATED', true]]) {
      chrome.scripting.executeScript({ target: { tabId }, world, injectImmediately: true, func: pulseTimers, args: [PULSE, connect] }).catch(() => {}); // page pas encore là, ou page de connexion protégée
    }
  };
  const onUpdated = (id, info) => { if (id === tabId && info.status) inject(); };
  const onRemoved = (id) => { if (id !== tabId) return; pulsed.delete(tabId); chrome.tabs.onUpdated.removeListener(onUpdated); chrome.tabs.onRemoved.removeListener(onRemoved); };
  chrome.tabs.onUpdated.addListener(onUpdated);
  chrome.tabs.onRemoved.addListener(onRemoved);
  inject();
}
