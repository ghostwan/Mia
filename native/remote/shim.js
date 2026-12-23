// Mia à distance — couche chrome.* du téléphone. Chargée avant les scripts de chaque page de Mia servie par
// native/remote/server.mjs : les pages tournent dans le navigateur du téléphone, et leurs appels chrome.*
// (stockage, onglets, hôte natif, requêtes vers les autres sites) sont exécutés par la vraie Mia du Chrome
// distant. window.__MIA_REMOTE (identifiant, manifeste, onglet du pont) est posé par le serveur.
(() => {
  const R = window.__MIA_REMOTE;
  // Chat ouvert en direct (?direct=1) : le paramètre reste dans l'adresse quand la page la réécrit, sinon un
  // rechargement servirait l'affichage du chat distant.
  if (/[?&]direct=1\b/.test(location.search)) {
    for (const k of ['replaceState', 'pushState']) {
      const f = history[k].bind(history);
      history[k] = (state, title, url) => {
        if (url != null) { const n = new URL(url, location.href); if (n.pathname === location.pathname) n.searchParams.set('direct', '1'); url = n.href; }
        return f(state, title, url);
      };
    }
  }
  const EXT = `chrome-extension://${R.id}`;
  const HERE = location.origin;
  // Identifiant de cette page : donné par le serveur avec la copie des réglages (R.snap), sinon tiré ici.
  const client = R.client || (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`).replace(/[^\w-]/g, '');
  const nativeFetch = window.fetch.bind(window);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  // ---------- Envoi : une file ordonnée, un lot à la fois (rejoué tel quel si le réseau coupe) ----------
  let nextId = 1; let batchNo = 0; let queue = []; let sending = false; let lastEvent = 0; let dead = false;
  const pending = new Map(); // id → { resolve, reject }
  /** Adresse d'une page de Mia vue du téléphone → adresse dans l'extension, pour le Chrome distant. */
  const toExt = (v) => (typeof v === 'string' && v.startsWith(`${HERE}/`) ? EXT + v.slice(HERE.length) : v);
  const encode = (ops) => JSON.stringify(ops, (k, v) => (typeof v === 'function' ? { __miaFn: v.toString() } : toExt(v)));

  function restart() {
    if (dead) return;
    dead = true;
    location.reload();
  }
  async function flush() {
    if (sending || !queue.length || dead) return;
    sending = true;
    const body = `{"c":"${client}","n":${++batchNo},"a":${lastEvent},"ops":${encode(queue.splice(0))}}`;
    for (let wait = 300; !dead; wait = Math.min(wait * 2, 5000)) {
      try {
        // keepalive : un lot en route arrive même si la page se ferme (limité à 64 ko par le navigateur).
        const r = await nativeFetch('/__mia/ops', { method: 'POST', headers: { 'content-type': 'application/json', 'x-mia-remote': '1' }, body, keepalive: body.length < 60000 });
        if (r.ok) break;
        if (r.status === 401) { dead = true; location.href = '/'; return; }
        if (r.status === 410) return restart(); // le serveur ne connaît plus ce téléphone (redémarré)
      } catch { /* réseau coupé : nouvel essai */ }
      await sleep(wait);
    }
    sending = false;
    flush();
  }
  const push = (op) => { queue.push(op); queueMicrotask(flush); };
  const request = (op) => new Promise((resolve, reject) => { const id = nextId++; pending.set(id, { resolve, reject }); push({ id, ...op }); });
  const call = (path, args) => request({ k: 'call', path, args });

  // ---------- chrome.storage : copie locale, tenue à jour par les changements du Chrome distant ----------
  const areas = {};
  for (const name of ['local', 'session']) {
    let ready; const whenReady = new Promise((r) => { ready = r; });
    areas[name] = { data: null, ready, whenReady, writing: new Map(), listeners: new Set() };
    // Copie arrivée avec la page : les réglages se lisent tout de suite, sans attendre le flux d'événements.
    if (R.snap) { areas[name].data = R.snap[name] || {}; ready(); }
  }
  const allStorageListeners = new Set();
  const hold = (a, keys, d) => { for (const k of keys) { const n = (a.writing.get(k) || 0) + d; if (n > 0) a.writing.set(k, n); else a.writing.delete(k); } };
  /**
   * Écriture : appliquée tout de suite à la copie, puis envoyée dans la file ordonnée, sans faire attendre la
   * page (un aller-retour de moins par enregistrement) ; les changements reçus entre-temps sur ces clés sont ignorés.
   */
  async function write(a, name, method, arg, keys, apply) {
    await a.whenReady;
    apply();
    hold(a, keys, 1);
    call(`storage.${name}.${method}`, arg === undefined ? [] : [arg]).catch((e) => console.error(`Mia à distance : écriture refusée (${method}) :`, e.message)).finally(() => hold(a, keys, -1));
  }
  function storageArea(name) {
    const a = areas[name];
    const asList = (keys) => (typeof keys === 'string' ? [keys] : keys);
    const api = {
      async get(keys, cb) {
        if (typeof keys === 'function') { cb = keys; keys = null; }
        await a.whenReady;
        let out = {};
        if (keys == null) out = clone(a.data);
        else if (typeof keys === 'string' || Array.isArray(keys)) { for (const k of asList(keys)) if (k in a.data) out[k] = clone(a.data[k]); } else for (const [k, d] of Object.entries(keys)) out[k] = k in a.data ? clone(a.data[k]) : d;
        cb?.(out);
        return out;
      },
      async set(items, cb) { const copy = clone(items) || {}; await write(a, name, 'set', copy, Object.keys(copy), () => Object.assign(a.data, clone(copy))); cb?.(); },
      async remove(keys, cb) { const list = [...asList(keys)]; await write(a, name, 'remove', list, list, () => { for (const k of list) delete a.data[k]; }); cb?.(); },
      async clear(cb) { await write(a, name, 'clear', undefined, ['*'], () => { a.data = {}; }); cb?.(); },
      onChanged: { addListener: (fn) => a.listeners.add(fn), removeListener: (fn) => a.listeners.delete(fn), hasListener: (fn) => a.listeners.has(fn) },
    };
    return new Proxy(api, { get: (t, p) => (p in t || typeof p !== 'string' ? t[p] : node(['storage', name, p])) });
  }
  function storageChanged(area, changes) {
    const a = areas[area];
    if (!a) return;
    if (a.data && !a.writing.has('*')) {
      for (const [k, ch] of Object.entries(changes)) {
        if (a.writing.has(k)) continue;
        if ('newValue' in ch) a.data[k] = ch.newValue; else delete a.data[k];
      }
    }
    for (const fn of [...a.listeners]) run(fn, [changes]);
    for (const fn of [...allStorageListeners]) run(fn, [changes, area]);
  }

  // ---------- Événements et ports ----------
  const run = (fn, args) => { try { const r = fn(...args); r?.catch?.((e) => console.error(e)); return r; } catch (e) { console.error(e); return undefined; } };
  const events = new Map(); // chemin → { listeners, api }
  function eventFor(path) {
    if (events.has(path)) return events.get(path).api;
    const listeners = new Set();
    const api = {
      addListener(fn) { if (!listeners.size) push({ k: 'sub', path }); listeners.add(fn); },
      removeListener(fn) { listeners.delete(fn); if (!listeners.size) push({ k: 'unsub', path }); },
      hasListener: (fn) => listeners.has(fn),
    };
    events.set(path, { listeners, api });
    return api;
  }
  const localEvent = () => { const s = new Set(); return { addListener: (fn) => s.add(fn), removeListener: (fn) => s.delete(fn), hasListener: (fn) => s.has(fn), fire: (...a) => { for (const fn of [...s]) run(fn, a); } }; };
  const ports = new Map();
  function openPort(native, args) {
    const id = nextId++;
    const port = { name: native ? args[0] : (args.find((x) => x && typeof x === 'object')?.name || ''), onMessage: localEvent(), onDisconnect: localEvent(), open: true };
    port.postMessage = (m) => { if (!port.open) throw new Error('Attempting to use a disconnected port object'); push({ k: 'port.post', id, m }); };
    port.disconnect = () => { if (!port.open) return; port.open = false; ports.delete(id); push({ k: 'port.close', id }); };
    ports.set(id, port);
    push({ k: 'port.open', id, native, args });
    return port;
  }

  // ---------- Requêtes vers les autres sites : faites par le Chrome distant (droits de l'extension) ----------
  const fetches = new Map();
  const toB64 = (buf) => { const bytes = new Uint8Array(buf); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const fromB64 = (b) => Uint8Array.from(atob(b), (ch) => ch.charCodeAt(0));
  window.fetch = async (input, init) => {
    const raw = typeof input === 'string' ? input : input?.url || String(input);
    const mapped = raw.startsWith(`${EXT}/`) ? HERE + raw.slice(EXT.length) : raw;
    if (new URL(mapped, location.href).origin === HERE) return nativeFetch(mapped === raw ? input : mapped, init);
    const req = new Request(input, init);
    const body = req.method === 'GET' || req.method === 'HEAD' ? null : toB64(await req.arrayBuffer());
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const f = { resolve, reject, controller: null, started: false };
      fetches.set(id, f);
      req.signal?.addEventListener('abort', () => {
        if (!fetches.has(id)) return;
        fetches.delete(id);
        push({ k: 'fetch.abort', id });
        const err = new DOMException('The operation was aborted.', 'AbortError');
        if (f.started) { try { f.controller.error(err); } catch { /* flux déjà fermé */ } } else reject(err);
      });
      push({ k: 'fetch', id, url: req.url, init: { method: req.method, headers: [...req.headers], body, credentials: req.credentials, redirect: req.redirect, cache: req.cache } });
    });
  };
  function fetchEvent(m) {
    const f = fetches.get(m.id);
    if (!f) return;
    if (m.ev === 'head') {
      f.started = true;
      const empty = [101, 204, 205, 304].includes(m.status);
      const stream = empty ? null : new ReadableStream({ start(c) { f.controller = c; } });
      const res = new Response(stream, { status: m.status >= 200 && m.status <= 599 ? m.status : 200, statusText: m.statusText, headers: m.headers });
      Object.defineProperty(res, 'url', { value: m.url });
      Object.defineProperty(res, 'redirected', { value: !!m.redirected });
      f.resolve(res);
      if (empty) f.controller = { enqueue() {}, close() {}, error() {} };
    } else if (m.ev === 'chunk') f.controller?.enqueue(fromB64(m.b));
    else if (m.ev === 'end') { fetches.delete(m.id); try { f.controller?.close(); } catch { /* déjà fermé */ } } else if (m.ev === 'error') {
      fetches.delete(m.id);
      const err = m.name === 'AbortError' ? new DOMException(m.e, 'AbortError') : new TypeError(m.e || 'Failed to fetch');
      if (f.started) { try { f.controller?.error(err); } catch { /* déjà fermé */ } } else f.reject(err);
    }
  }

  // ---------- Réception : un seul flux ordonné (résultats, événements, ports, stockage) ----------
  function receive(m) {
    if (m.t === 'res') {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if ('e' in m) p.reject(new Error(m.e)); else p.resolve(m.v);
    } else if (m.t === 'ev') {
      const e = events.get(m.path);
      if (!e) return;
      // Message d'une autre page de Mia : la réponse n'est pas relayée (aucune page ne l'attend du téléphone).
      const args = m.path === 'runtime.onMessage' ? [...m.args, () => {}] : m.args;
      for (const fn of [...e.listeners]) run(fn, args);
    } else if (m.t === 'port') {
      const port = ports.get(m.id);
      if (!port) return;
      if (m.ev === 'msg') port.onMessage.fire(m.m, port);
      else { port.open = false; ports.delete(m.id); lastError = m.e ? { message: m.e } : undefined; port.onDisconnect.fire(port); lastError = undefined; }
    } else if (m.t === 'storage') storageChanged(m.area, m.changes);
    else if (m.t === 'snap') { const a = areas[m.area]; if (a && !a.data) { a.data = m.v || {}; a.ready(); } } else if (m.t === 'fetch') fetchEvent(m);
  }
  const source = new EventSource(`/__mia/events?c=${client}`);
  source.onmessage = (e) => { lastEvent = Number(e.lastEventId) || lastEvent; try { receive(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  source.addEventListener('reset', restart); // événements perdus (longue absence, serveur redémarré) : on repart de l'état enregistré
  setInterval(() => { if (!queue.length && !sending) nativeFetch('/__mia/ops', { method: 'POST', headers: { 'content-type': 'application/json', 'x-mia-remote': '1' }, body: `{"c":"${client}","n":0,"a":${lastEvent},"ops":[]}` }).then((r) => { if (r.status === 410) restart(); }, () => {}); }, 15000);
  if (!R.snap) push({ k: 'snapshot' });
  delete R.snap;

  // ---------- Ce qui se fait sur le téléphone plutôt que dans le Chrome distant ----------
  let lastError; let lastClick = 0;
  window.addEventListener('click', () => { lastClick = Date.now(); }, true);
  const own = (url) => { // adresse d'une page de Mia → adresse servie ici, sinon null
    if (typeof url !== 'string') return null;
    if (url.startsWith(`${EXT}/`)) return HERE + url.slice(EXT.length);
    return url.startsWith(`${HERE}/`) ? url : null;
  };
  /** Ouvre sur le téléphone les pages de Mia, et les liens que l'utilisateur vient de toucher. */
  function openHere(url) {
    const mine = own(url);
    if (!mine && !(/^https?:/i.test(url || '') && Date.now() - lastClick < 1500)) return false;
    if (!window.open(mine || url, '_blank')) location.assign(mine || url);
    return true;
  }
  const local = {
    'runtime.getURL': (p = '') => `${HERE}/${String(p).replace(/^\//, '')}`,
    'runtime.getManifest': () => clone(R.manifest),
    'runtime.connect': (...args) => openPort(false, args),
    'runtime.connectNative': (...args) => openPort(true, args),
    'runtime.openOptionsPage': async () => { openHere(`${HERE}/${R.manifest.options_ui?.page || 'options/options.html'}`); },
    'runtime.reload': () => call('runtime.reload', []).catch(() => {}),
    'i18n.getUILanguage': () => navigator.language,
    // Un onglet d'arrière-plan (active: false) est un onglet de travail de Mia (agenda à lire, recherche…) : il
    // s'ouvre dans le Chrome distant, même juste après un appui ; seul un onglet à montrer vient sur le téléphone.
    'tabs.create': (o = {}, cb) => { if ((o.active !== false || own(o.url)) && openHere(o.url)) { const tab = { id: -1, url: o.url, active: true }; cb?.(tab); return Promise.resolve(tab); } return invoke('tabs.create', cb ? [o, cb] : [o]); },
    'tabs.update': (...args) => {
      // L'onglet « de Mia » est celui du pont : y naviguer, c'est naviguer sur le téléphone.
      const [id, o] = typeof args[0] === 'object' ? [R.tabId, args[0]] : args;
      if (id === R.tabId && o?.url) { location.assign(own(o.url) || o.url); return Promise.resolve({ id, url: o.url }); }
      return invoke('tabs.update', args);
    },
    'tabs.remove': (ids, cb) => { const rest = [].concat(ids).filter((i) => i !== R.tabId && i !== -1); if (!rest.length) { cb?.(); return Promise.resolve(); } return invoke('tabs.remove', cb ? [rest, cb] : [rest]); },
    'search.query': (o = {}, cb) => { if (o.tabId === R.tabId || o.disposition === 'CURRENT_TAB') { location.assign(`https://www.google.com/search?q=${encodeURIComponent(o.text || '')}`); return Promise.resolve(); } return invoke('search.query', cb ? [o, cb] : [o]); },
  };

  // ---------- L'objet chrome : tout le reste part tel quel au Chrome distant ----------
  /** Appel distant ; un dernier argument fonction est un rappel à l'ancienne (chrome.runtime.lastError en cas d'échec). */
  function invoke(path, args) {
    const cb = typeof args.at(-1) === 'function' && !/\.executeScript$/.test(path) ? args.at(-1) : null;
    const p = call(path, cb ? args.slice(0, -1) : args);
    if (!cb) return p;
    p.then((v) => cb(v), (e) => { lastError = { message: e.message }; try { cb(); } finally { lastError = undefined; } });
    return undefined;
  }
  const nodes = new Map();
  function node(path) {
    const key = path.join('.');
    if (nodes.has(key)) return nodes.get(key);
    let value;
    if (key === 'runtime.id') value = R.id;
    else if (key === 'storage.onChanged') value = { addListener: (fn) => allStorageListeners.add(fn), removeListener: (fn) => allStorageListeners.delete(fn), hasListener: (fn) => allStorageListeners.has(fn) };
    else if (key === 'storage.local' || key === 'storage.session') value = storageArea(path[1]);
    else if (key in local) value = local[key];
    else if (/^on[A-Z]/.test(path.at(-1))) value = eventFor(key);
    else {
      value = new Proxy(function chromeApi() {}, {
        get(_, prop) {
          if (typeof prop !== 'string' || prop === 'then') return undefined;
          if (key === 'runtime' && prop === 'lastError') return lastError;
          return node([...path, prop]);
        },
        apply: (_, __, args) => invoke(key, args),
        has: () => true,
      });
    }
    nodes.set(key, value);
    return value;
  }
  window.chrome = new Proxy({}, { get: (_, prop) => (typeof prop === 'string' ? node([prop]) : undefined), has: () => true });
  document.documentElement.classList.add('mia-remote');
  // Repère de session à distance : une pastille verte au coin du logo de Mia (en-tête du chat).
  const mark = document.createElement('style');
  mark.textContent = 'html.mia-remote .brand .logo { position: relative; overflow: visible; }'
    + ' html.mia-remote .brand .logo::after { content: ""; position: absolute; right: -4px; bottom: -4px; width: 9px; height: 9px; border-radius: 50%; background: #12b886; box-shadow: 0 0 0 2px var(--panel, #fff); }';
  document.head.append(mark);
  // ---------- Taille du texte, propre à cet appareil (localStorage : ni partagée, ni synchronisée) ----------
  // La page entière est agrandie par la largeur de la zone d'affichage : la mise en page de Mia se replie
  // comme dans un panneau plus étroit. Sans effet sur un ordinateur, où le zoom du navigateur fait ce travail.
  const SIZES = [1, 1.1, 1.2, 1.35, 1.5];
  const TEXT_KEY = 'mia-remote-text';
  const textSize = () => { try { const v = Number(localStorage.getItem(TEXT_KEY)); return SIZES.includes(v) ? v : 1; } catch { return 1; } };
  function applyTextSize() {
    const size = textSize();
    let meta = document.querySelector('meta[name="viewport"]');
    if (!meta) { meta = document.createElement('meta'); meta.name = 'viewport'; document.head.append(meta); }
    const content = size === 1 ? 'width=device-width, initial-scale=1' : `width=${Math.round(screen.width / size)}`;
    if (meta.content !== content) meta.content = content;
    const label = document.getElementById('mia-remote-text-value');
    if (label) label.textContent = `${Math.round(size * 100)} %`;
  }
  function setTextSize(step) {
    const next = SIZES[Math.max(0, Math.min(SIZES.length - 1, SIZES.indexOf(textSize()) + step))];
    try { localStorage.setItem(TEXT_KEY, String(next)); } catch { /* stockage refusé : réglage non gardé */ }
    applyTextSize();
  }
  applyTextSize();
  window.addEventListener('storage', (e) => { if (e.key === TEXT_KEY) applyTextSize(); }); // changé dans une autre page de Mia
  window.addEventListener('orientationchange', () => setTimeout(applyTextSize, 300));
  document.addEventListener('DOMContentLoaded', () => {
    applyTextSize(); // la page peut déclarer sa propre zone d'affichage après ce script
    // Réglages, onglet Personnalisation : le choix de la taille, en tête.
    const title = document.querySelector('.tabpane[data-tab="perso"] h2');
    if (!title) return;
    const box = document.createElement('div');
    box.className = 'row'; box.id = 'mia-remote-text';
    box.innerHTML = '<span style="flex:1">Texte de cet appareil</span><button type="button" class="small" data-step="-1" aria-label="Réduire le texte">A−</button>'
      + '<strong id="mia-remote-text-value" style="min-width:3.2em;text-align:center"></strong><button type="button" class="small" data-step="1" aria-label="Agrandir le texte">A+</button>';
    box.style.cssText = 'margin:0 0 14px;flex-wrap:nowrap';
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-step]'); if (b) setTextSize(Number(b.dataset.step)); });
    title.after(box);
    applyTextSize();
  });

  // Même repère sur l'icône de l'onglet : l'icône de la page est redessinée avec la pastille, et de nouveau
  // chaque fois que Mia la change (couleur ou icône de la conversation).
  const badged = new WeakMap(); // <link> → adresse de l'icône déjà marquée
  const badge = (link) => {
    const href = link.href;
    if (!href || badged.get(link) === href) return;
    const img = new Image();
    img.onload = () => {
      if (link.href !== href) return; // changée entre-temps : le prochain passage s'en charge
      const size = 64; const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
      const g = canvas.getContext('2d');
      g.drawImage(img, 0, 0, size, size);
      g.beginPath(); g.arc(size - 15, size - 15, 15, 0, 2 * Math.PI); g.fillStyle = '#fff'; g.fill();
      g.beginPath(); g.arc(size - 15, size - 15, 11, 0, 2 * Math.PI); g.fillStyle = '#12b886'; g.fill();
      const url = canvas.toDataURL('image/png');
      badged.set(link, url);
      link.removeAttribute('type'); link.href = url;
    };
    img.src = href;
  };
  const badgeAll = () => {
    const links = document.querySelectorAll('link[rel~="icon"]');
    if (!links.length && document.readyState !== 'loading') { const l = document.createElement('link'); l.rel = 'icon'; l.href = '/icons/icon48.png'; document.head.append(l); return; }
    links.forEach(badge);
  };
  new MutationObserver(badgeAll).observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
  document.addEventListener('DOMContentLoaded', badgeAll);

  // ---------- Dans le chat : accès aux onglets du Chromium distant (s'y connecter à Outlook, Teams…) ----------
  document.addEventListener('DOMContentLoaded', () => {
    const brand = document.querySelector('.topbar .brand');
    if (brand) brand.title = 'Mia à distance : elle tourne sur une autre machine, cette page n’en est que l’affichage';
    const before = document.getElementById('btn-history');
    if (!before || !before.closest('.topactions')) return;
    const b = document.createElement('button');
    b.id = 'btn-remote'; b.className = 'icon'; b.title = 'Onglets distants : les pages ouvertes dans le navigateur où tourne Mia (pour s’y connecter à Outlook, Teams…)';
    b.setAttribute('aria-label', 'Onglets distants');
    b.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="7.5" width="13" height="13" rx="2.5"/><path d="M7.5 7.5v-2a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/></svg>';
    b.addEventListener('click', () => { location.href = '/__mia/screen.html'; });
    before.before(b);
    window.dispatchEvent(new Event('resize')); // l'en-tête replie ses icônes s'il manque de place
  });
})();
