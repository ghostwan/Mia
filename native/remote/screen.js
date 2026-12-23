// Mia à distance — page « Onglets distants » du téléphone : liste des onglets du Chromium distant, puis
// écran de l'un d'eux (image en direct, touchers et saisie rejoués là-bas). Voir native/remote/screen.mjs.
(() => {
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const id = params.get('t');
  const post = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mia-remote': '1' }, body: JSON.stringify(body) });
  const ICON_CLOSE = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';

  async function openUrl(url) {
    const r = await post('/__mia/screen/open', { url });
    if (!r.ok) { $('url').setCustomValidity('Adresse invalide'); $('url').reportValidity(); return; }
    location.href = `/__mia/screen.html?t=${encodeURIComponent((await r.json()).id)}`;
  }
  $('url').addEventListener('input', () => $('url').setCustomValidity(''));

  // ---------- Accueil : onglets ouverts, raccourcis ----------
  async function home() {
    $('home').hidden = false;
    $('go').addEventListener('submit', (e) => { e.preventDefault(); openUrl($('url').value); });
    for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => openUrl(b.dataset.open));
    const render = async () => {
      const tabs = await (await fetch('/__mia/screen/tabs')).json();
      $('empty').hidden = tabs.length > 0;
      $('list').replaceChildren(...tabs.map((t) => {
        const li = document.createElement('li');
        const open = document.createElement('button'); open.className = 'open';
        const title = document.createElement('span'); title.textContent = t.title || t.url;
        const host = document.createElement('small'); host.textContent = new URL(t.url).host;
        open.append(title, host);
        open.addEventListener('click', () => { location.href = `/__mia/screen.html?t=${encodeURIComponent(t.id)}`; });
        const close = document.createElement('button'); close.className = 'icon'; close.title = 'Fermer cet onglet'; close.setAttribute('aria-label', 'Fermer cet onglet'); close.innerHTML = ICON_CLOSE;
        close.addEventListener('click', async () => { await post('/__mia/screen/close', { id: t.id }); render(); });
        li.append(open, close);
        return li;
      }));
    };
    await render();
  }

  // ---------- Écran d'un onglet ----------
  function screen() {
    document.body.classList.add('viewing');
    $('stage').hidden = false; $('keys').hidden = false;
    const view = $('view'); const text = $('text');
    let remote = { width: 0, height: 0 }; // taille de la page filmée, en pixels CSS
    let desktop = params.get('d') === '1';
    $('desktop').setAttribute('aria-pressed', String(desktop));

    // Envoi ordonné, un lot à la fois.
    let queue = []; let sending = false;
    async function flush() {
      if (sending || !queue.length) return;
      sending = true;
      const events = queue.splice(0);
      try { await post('/__mia/screen/input', { id, events }); } catch { /* réseau coupé : ces gestes sont perdus */ }
      sending = false;
      flush();
    }
    const send = (e) => { queue.push(e); flush(); };

    let source;
    function connect() {
      source?.close();
      const stage = $('stage').getBoundingClientRect();
      source = new EventSource(`/__mia/screen/watch?t=${encodeURIComponent(id)}&w=${Math.round(stage.width)}&h=${Math.round(stage.height)}&s=${window.devicePixelRatio || 1}&d=${desktop ? 1 : 0}`);
      source.addEventListener('frame', (e) => { view.src = `data:image/jpeg;base64,${e.data}`; });
      source.addEventListener('page', (e) => { const p = JSON.parse(e.data); if (p.width) remote = p; if (p.url && document.activeElement !== $('url')) $('url').value = p.url; });
      const go = (t) => { const q = new URLSearchParams(location.search); q.set('t', t); location.replace(`/__mia/screen.html?${q}`); };
      source.addEventListener('opened', (e) => go(JSON.parse(e.data).id));
      source.addEventListener('closed', (e) => { const back = JSON.parse(e.data || '{}').back; if (back) go(back); else location.href = '/__mia/screen.html'; });
      source.onerror = () => { if (source.readyState === EventSource.CLOSED) location.href = '/__mia/screen.html'; };
    }
    connect();
    // Clavier du téléphone ouvert ou écran tourné : la page distante suit la place disponible.
    let resizing; let lastSize = '';
    new ResizeObserver(() => {
      const r = $('stage').getBoundingClientRect(); const size = `${Math.round(r.width)}x${Math.round(r.height)}`;
      if (size === lastSize) return;
      const first = !lastSize; lastSize = size;
      if (first) return;
      clearTimeout(resizing); resizing = setTimeout(() => send({ k: 'size', width: r.width, height: r.height }), 250);
    }).observe($('stage'));

    // Touchers : positions ramenées à la page filmée.
    const points = (e) => { const r = view.getBoundingClientRect(); const k = remote.width ? remote.width / r.width : 1; return [...e.touches].map((t) => ({ x: (t.clientX - r.left) * k, y: (t.clientY - r.top) * k, id: t.identifier })); };
    let moving = null; let touched = 0; // dernier toucher : la souris simulée qui le suit est ignorée
    view.addEventListener('touchstart', (e) => { e.preventDefault(); touched = Date.now(); typed = ''; text.value = ''; send({ k: 'touch', type: 'touchStart', points: points(e) }); }, { passive: false });
    view.addEventListener('touchmove', (e) => {
      e.preventDefault();
      const pts = points(e);
      if (moving) { moving.points = pts; return; } // un déplacement par image affichée
      moving = { k: 'touch', type: 'touchMove', points: pts };
      requestAnimationFrame(() => { send(moving); moving = null; });
    }, { passive: false });
    const end = (type) => (e) => { e.preventDefault(); touched = Date.now(); if (moving) { send(moving); moving = null; } send({ k: 'touch', type, points: points(e) }); };
    view.addEventListener('touchend', end('touchEnd'), { passive: false });
    view.addEventListener('touchcancel', end('touchCancel'), { passive: false });
    // Souris (essai depuis un ordinateur) : un clic vaut un toucher. Pas celle qu'un navigateur simule après un
    // toucher : elle ferait un second toucher, pris pour un double appui par la page distante.
    view.addEventListener('mousedown', (e) => { if (Date.now() - touched < 1000) return; const r = view.getBoundingClientRect(); const k = remote.width ? remote.width / r.width : 1; const p = [{ x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k, id: 0 }]; typed = ''; text.value = ''; send({ k: 'touch', type: 'touchStart', points: p }); send({ k: 'touch', type: 'touchEnd', points: [] }); });

    // Saisie : le champ du bas est un miroir ; seule la différence avec ce qui a déjà été envoyé part
    // (convient à la correction automatique et à la dictée du clavier).
    let typed = '';
    text.addEventListener('input', () => {
      const now = text.value; let same = 0;
      while (same < typed.length && same < now.length && typed[same] === now[same]) same++;
      for (let i = [...typed.slice(same)].length; i > 0; i--) send({ k: 'key', key: 'Backspace' });
      if (now.length > same) send({ k: 'text', text: now.slice(same) });
      typed = now;
    });
    const key = (name) => { send({ k: 'key', key: name }); typed = ''; text.value = ''; };
    text.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); key('Enter'); } else if (e.key === 'Backspace' && !text.value) { e.preventDefault(); send({ k: 'key', key: 'Backspace' }); }
    });
    $('enter').addEventListener('click', () => key('Enter'));
    $('tab').addEventListener('click', () => key('Tab'));
    $('mask').addEventListener('click', () => { const on = text.type !== 'password'; text.type = on ? 'password' : 'text'; $('mask').setAttribute('aria-pressed', String(on)); text.focus(); });

    $('go').addEventListener('submit', (e) => { e.preventDefault(); send({ k: 'nav', to: $('url').value }); $('url').blur(); });
    // Devant un onglet, la flèche est celle d'un navigateur : page précédente (les onglets et Mia sont à droite).
    $('back').title = 'Page précédente'; $('back').setAttribute('aria-label', 'Page précédente');
    $('back').addEventListener('click', (e) => { e.preventDefault(); send({ k: 'nav', to: 'back' }); });
    $('reload').addEventListener('click', () => send({ k: 'nav', to: 'reload' }));
    $('tabs').addEventListener('click', () => { location.href = '/__mia/screen.html'; });
    $('desktop').addEventListener('click', () => { desktop = !desktop; $('desktop').setAttribute('aria-pressed', String(desktop)); params.set('d', desktop ? '1' : '0'); history.replaceState(null, '', `?${params}`); connect(); });
  }

  if (id) screen(); else home();
})();
