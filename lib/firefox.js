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
 * sécurité de l'extension à tous ses cadres : la même page est servie par l'hôte natif sur 127.0.0.1 (même échange
 * de messages, scripts compris, cadre isolé par l'attribut sandbox). Sans hôte natif : rendu statique, sans scripts.
 */
export function showIsolated(frame, src, html, external = false) {
  if (!IS_FIREFOX) { frame.src = src; return; }
  frame.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
  sandboxUrl().then((url) => { frame.src = url; }, () => {
    frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
    const strict = external ? '' : '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">';
    frame.srcdoc = strict + String(html || '');
  });
}

// Adresse du cadre servi par l'hôte natif, demandée une fois par page (l'hôte le lance au besoin).
let sandbox = null;
function sandboxUrl() {
  sandbox ||= (async () => {
    const { hostRequest } = await import('./host.js');
    const html = await (await fetch(chrome.runtime.getURL('viewer/sandbox.html'))).text();
    return (await hostRequest('pages', { op: 'sandbox', html }, 15000)).url;
  })();
  return sandbox;
}
