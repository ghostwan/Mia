// Bêta Firefox : adapte les API propres à Chrome que Mia utilise. Sans effet dans Chrome.
// Importé en premier par background.js (et les pages qui en ont besoin) : les autres modules gardent `chrome.*`.

/** Mia tourne-t-elle dans Firefox ? (`browser.runtime.getBrowserInfo` n'existe que là.) */
export const IS_FIREFOX = typeof globalThis.browser !== 'undefined' && typeof globalThis.browser.runtime?.getBrowserInfo === 'function';

if (IS_FIREFOX && !chrome.sidePanel && globalThis.browser.sidebarAction) {
  // Panneau latéral → barre latérale de Firefox. Elle est propre à la fenêtre (pas à l'onglet) : les réglages par
  // onglet de Chrome sont ignorés. open/close doivent rester appelés dans le geste de l'utilisateur, sans await avant.
  const bar = globalThis.browser.sidebarAction;
  const done = () => Promise.resolve();
  chrome.sidePanel = {
    setPanelBehavior: done,
    setOptions: done,
    open: () => bar.open(),
    close: () => bar.close(),
  };
}

/**
 * Affiche une page générée dans un cadre isolé. Chrome : viewer/sandbox.html (page « sandbox » du manifeste, qui
 * reçoit le HTML par message et exécute ses scripts). Firefox n'a pas de page « sandbox » et applique la règle de
 * sécurité de l'extension à tous ses cadres : la page s'affiche sans ses scripts (bêta : rendu statique, cases à
 * cocher non mémorisées).
 */
export function showIsolated(frame, src, html, external = false) {
  if (!IS_FIREFOX) { frame.src = src; return; }
  frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
  const strict = external ? '' : '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">';
  frame.srcdoc = strict + String(html || '');
}
