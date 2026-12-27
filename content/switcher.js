// Sélecteur d'onglets avec miniatures (expérimental, settings.experimental.tabSwitcher), façon Dia :
// ⌥ Tab ou ⌥ Q sur Mac, Alt+Q ailleurs (Ctrl+Tab est réservé par Chrome, Alt+Tab par Windows). La touche ⌥/Alt maintenue, chaque appui
// avance (Maj : recule) ; la relâcher bascule sur l'onglet choisi, Échap annule.
// L'affichage est une page de l'extension (switcher/switcher.html) dans un cadre : la page visitée ne voit ni
// les titres ni les miniatures des autres onglets. Ce script ne fait que lire le clavier et piloter le cadre.
(() => {
  if (window.__miaSwitcher || window.top !== window) return;
  window.__miaSwitcher = true;
  document.querySelectorAll('mia-switcher').forEach((old) => old.remove());

  // ⌥ Tab (Mac) ou Alt+Q, acceptés partout : sur Mac, ⌥ Q sert de repli si ⌥ Tab n'arrive pas à la page.
  const isTrigger = (e) => e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'Tab' || e.code === 'KeyQ' || e.key === 'Tab');
  const token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  let on = false;
  let host = null;
  let ready = false;
  let queue = [];

  // Pages de Mia (chargent ce script elles-mêmes) : seulement ouvertes dans un onglet, pas dans le panneau latéral.
  let inTab = location.protocol !== 'chrome-extension:';
  if (!inTab) chrome.tabs?.getCurrent?.().then((t) => { inTab = !!t; }).catch(() => {});
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  const tell = (action) => {
    if (!ready) { queue.push(action); return; }
    chrome.runtime.sendMessage({ type: 'mia:switcher-key', token, action }).catch(() => {});
  };

  function open(back) {
    host = document.createElement('mia-switcher');
    const root = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`:host { all: initial; }
      iframe { position: fixed; inset: 0; width: 100vw; height: 100vh; border: 0; z-index: 2147483647; background: transparent; color-scheme: light dark; }`);
    root.adoptedStyleSheets = [sheet];
    const frame = document.createElement('iframe');
    frame.src = `${chrome.runtime.getURL('switcher/switcher.html')}#${token}${back ? '&back' : ''}`;
    root.append(frame);
    ready = false; queue = [];
    document.documentElement.append(host);
  }
  function close() { host?.remove(); host = null; ready = false; queue = []; }

  // Écoute sur window en capture : avant les sites qui interceptent le clavier sur document.
  window.addEventListener('keydown', (e) => {
    if (!e.isTrusted || !on || !inTab || !alive()) return; // touche simulée par la page : ignorée
    if (isTrigger(e)) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!host) open(e.shiftKey); else tell(e.shiftKey ? 'prev' : 'next');
      return;
    }
    if (host && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); tell('cancel'); close(); }
    else if (host && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); tell(e.key === 'ArrowRight' ? 'next' : 'prev'); }
  }, true);
  window.addEventListener('keyup', (e) => {
    if (e.isTrusted && host && e.key === 'Alt') { e.preventDefault(); tell('commit'); }
  }, true);
  window.addEventListener('blur', () => { if (host && !document.hasFocus()) setTimeout(() => { if (host && !document.hasFocus() && document.activeElement?.tagName !== 'MIA-SWITCHER') close(); }, 100); });

  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (msg?.token !== token) return;
    if (msg.type === 'mia:switcher?') respond({ ok: !!host });
    if (msg.type === 'mia:switcher-ready') {
      ready = true;
      const pending = queue; queue = [];
      pending.forEach(tell);
    }
    if (msg.type === 'mia:switcher-close') close();
  });

  const apply = (settings) => { on = !!settings?.experimental?.tabSwitcher; if (!on) close(); };
  chrome.storage.local.get('settings').then(({ settings }) => apply(settings)).catch(() => {});
  chrome.storage.onChanged.addListener((c) => { if (c.settings && alive()) apply(c.settings.newValue); });
})();
