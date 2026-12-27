// Barre d'onglets verticale rétractable : cachée, elle glisse depuis le bord de la page au survol.
// Le contenu est une page de l'extension (tabbar/tabbar.html) dans un cadre : la page visitée ne peut ni le lire ni le styler.
(() => {
  if (window.__miaTabbar || window.top !== window) return;
  window.__miaTabbar = true;
  // Reste d'une version précédente de l'extension (rechargée sans recharger la page).
  document.querySelectorAll('mia-tabbar').forEach((old) => old.remove());

  const WIDTH = 300;
  const token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); // prouve au cadre qu'il a bien été créé par Mia, et non par la page
  let conf = { enabled: false, side: 'left' };
  let host; let frame; let shown = false; let timer = 0;

  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };

  function build() {
    if (host || !document.documentElement) return;
    host = document.createElement('mia-tabbar');
    const root = host.attachShadow({ mode: 'closed' });
    const side = conf.side === 'right' ? 'right' : 'left';
    const away = side === 'left' ? '-102%' : '102%';
    // Feuille construite plutôt que balise <style> : la politique de sécurité de la page ne peut pas la bloquer.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :host { all: initial; }
      .bar { position: fixed; top: 0; ${side}: 0; width: ${WIDTH}px; max-width: 90vw; height: 100vh; z-index: 2147483647;
        transform: translateX(${away}); transition: transform .16s ease-out; box-shadow: 0 0 24px rgba(0,0,0,.28); }
      .bar.shown { transform: none; }
      iframe { width: 100%; height: 100%; border: 0; display: block; background: transparent; color-scheme: light dark; }`);
    root.adoptedStyleSheets = [sheet];
    root.innerHTML = '<div class="bar"></div>';
    const bar = root.querySelector('.bar');
    bar.addEventListener('mouseenter', () => clearTimeout(timer));
    bar.addEventListener('mouseleave', () => { clearTimeout(timer); timer = setTimeout(hide, 350); });
    host.bar = bar;
    document.documentElement.append(host);
  }

  function show(focus) {
    if (!conf.enabled || !alive() || document.fullscreenElement) return;
    build();
    if (!frame) {
      // Le cadre n'est créé qu'au premier affichage : aucune charge sur les pages où la barre ne sert pas.
      frame = document.createElement('iframe');
      frame.src = `${chrome.runtime.getURL('tabbar/tabbar.html')}#${token}${focus ? '&focus' : ''}`;
      host.bar.append(frame);
    }
    shown = true;
    host.bar.classList.add('shown');
    if (focus) { frame.focus(); chrome.runtime.sendMessage({ type: 'mia:tabbar-focus' }).catch(() => {}); }
  }
  function hide() {
    shown = false;
    host?.bar.classList.remove('shown');
  }
  function destroy() { host?.remove(); host = frame = null; shown = false; }

  function apply(settings) {
    const next = { enabled: !!settings?.tabBar?.enabled, side: settings?.tabBar?.side === 'right' ? 'right' : 'left' };
    const changed = next.enabled !== conf.enabled || next.side !== conf.side;
    conf = next;
    if (changed) { destroy(); if (conf.enabled) build(); }
  }

  chrome.storage.local.get('settings').then(({ settings }) => apply(settings));
  chrome.storage.onChanged.addListener((changes) => { if (changes.settings && alive()) apply(changes.settings.newValue); });

  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (msg?.type === 'mia:tabbar?') respond({ ok: msg.token === token });
    if (msg?.type === 'mia:tabbar-hide') hide();
    if (msg?.type === 'mia:tabbar-toggle') { if (shown) hide(); else show(true); }
  });
  // Déclenchement : la souris arrive près du bord, ou sort de la page par ce bord (fenêtre non agrandie :
  // on ne s'arrête pas pile sur quelques pixels).
  const EDGE = 12;
  const nearEdge = (x) => (conf.side === 'right' ? x >= window.innerWidth - EDGE : x <= EDGE);
  let arming = 0;
  document.addEventListener('mousemove', (e) => {
    if (!e.isTrusted) return; // geste simulé par la page
    if (shown) {
      // Affichée sans que la souris y soit entrée (sortie de la fenêtre par le bord) : elle se referme quand la souris repart dans la page.
      const far = conf.side === 'right' ? e.clientX < window.innerWidth - WIDTH - 30 : e.clientX > WIDTH + 30;
      if (far) { clearTimeout(timer); timer = setTimeout(hide, 350); }
      return;
    }
    if (!conf.enabled) return;
    if (!nearEdge(e.clientX)) { clearTimeout(arming); arming = 0; return; }
    arming ||= setTimeout(() => { arming = 0; show(false); }, 90);
  }, { capture: true, passive: true });
  document.documentElement.addEventListener('mouseleave', (e) => {
    if (e.isTrusted && conf.enabled && !shown && nearEdge(e.clientX) && e.clientY >= 0 && e.clientY <= window.innerHeight) { clearTimeout(arming); arming = 0; show(false); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && shown) hide(); }, true);
  document.addEventListener('fullscreenchange', () => { if (document.fullscreenElement) hide(); });
})();
