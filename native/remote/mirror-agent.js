// Mia à distance — agent du chat tenu par le Chrome distant. Ce script est injecté dans la vraie page du chat
// (chrome-extension://…/sidepanel/sidepanel.html), ouverte dans le Chromium du serveur : la conversation y
// tourne même quand le téléphone dort. Il décrit la page au téléphone (arbre complet, puis changements) et
// y rejoue ce que l'utilisateur fait (appuis, saisie, touches, fichiers). Émission par __miaMirror(JSON).
(() => {
  if (globalThis.__miaMirrorIn || !/^chrome-extension:/.test(location.protocol)) return;
  const emit = (m) => { try { globalThis.__miaMirror(JSON.stringify(m)); } catch { /* serveur absent */ } };
  const SKIP = new Set(['SCRIPT', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'EMBED']);

  // ---------- Identifiants des éléments ----------
  let seq = 0;
  const ids = new WeakMap(); const nodes = new Map(); const sent = new WeakSet();
  const idOf = (el) => { let id = ids.get(el); if (!id) { id = ++seq; ids.set(el, id); nodes.set(id, new WeakRef(el)); } return id; };
  const byId = (id) => { const el = nodes.get(id)?.deref(); return el?.isConnected ? el : null; };

  // ---------- Description d'un nœud : [balise, identifiant, attributs, enfants, espace SVG] ou texte ----------
  function attrs(el) {
    const out = {};
    for (const a of el.attributes) if (!/^on/i.test(a.name)) out[a.name] = a.value;
    // L'état des champs vit dans des propriétés, pas dans les attributs.
    if (el instanceof HTMLInputElement) {
      if (el.type === 'checkbox' || el.type === 'radio') { if (el.checked) out.checked = ''; else delete out.checked; } else if (el.type !== 'file' && el.type !== 'password') out.value = el.value;
    } else if (el instanceof HTMLOptionElement) { if (el.selected) out.selected = ''; else delete out.selected; } else if (el instanceof HTMLCanvasElement) {
      try { out['data-mia-canvas'] = el.toDataURL(); } catch { /* dessin illisible */ }
    }
    return out;
  }
  function describe(node) {
    if (node.nodeType === 3) return node.data;
    if (node.nodeType !== 1 || SKIP.has(node.tagName)) return null;
    sent.add(node);
    const kids = node instanceof HTMLTextAreaElement ? [node.value] : children(node);
    return [node.localName, idOf(node), attrs(node), kids, node.namespaceURI === 'http://www.w3.org/2000/svg' ? 1 : 0];
  }
  const children = (el) => { const out = []; for (const c of el.childNodes) { const d = describe(c); if (d !== null) out.push(d); } return out; };
  /** Enfants d'un élément déjà connu du téléphone : les éléments connus par leur seul identifiant. */
  function childList(el) {
    if (el instanceof HTMLTextAreaElement) return [el.value];
    const out = [];
    for (const c of el.childNodes) {
      if (c.nodeType === 1 && sent.has(c)) out.push(idOf(c));
      else { const d = describe(c); if (d !== null) out.push(d); }
    }
    return out;
  }
  const full = () => ({
    t: 'full', title: document.title, html: attrs(document.documentElement), body: describe(document.body),
    // Feuilles de style de la page (fichiers et blocs), dans l'ordre.
    head: [...document.head.querySelectorAll('link[rel~="stylesheet"], style')].map((n) => (n.localName === 'link' ? { href: n.href } : { css: n.textContent })),
  });

  // ---------- Changements : regroupés, envoyés par petits lots ----------
  const dirtyKids = new Set(); const dirtyAttrs = new Map(); const dirtyProps = new Map();
  let timer = 0; let watchers = 0;
  const later = () => { if (!timer && watchers) timer = setTimeout(flush, 25); };
  function flush() {
    timer = 0;
    const ops = [];
    for (const [el, names] of dirtyAttrs) {
      if (!el.isConnected || !sent.has(el)) continue;
      for (const name of names) if (!/^on/i.test(name)) ops.push(['a', idOf(el), name, el.getAttribute(name)]);
    }
    for (const el of dirtyKids) if (el.isConnected && sent.has(el)) ops.push(['c', idOf(el), childList(el)]);
    for (const [el, props] of dirtyProps) {
      if (!el.isConnected || !sent.has(el)) continue;
      for (const name of props) ops.push(['p', idOf(el), name, el[name]]);
    }
    dirtyKids.clear(); dirtyAttrs.clear(); dirtyProps.clear();
    if (ops.length) emit({ t: 'ops', ops });
  }
  new MutationObserver((list) => {
    for (const m of list) {
      const el = m.type === 'attributes' ? m.target : (m.type === 'characterData' ? m.target.parentNode : m.target);
      if (!el || el.nodeType !== 1) continue;
      if (!document.body) continue;
      if (el === document.head || el.parentNode === document.head) { if (el.localName !== 'title') emit(full()); else emit({ t: 'title', title: document.title }); continue; }
      if (document.head?.contains(el)) continue;
      if (m.type === 'attributes') { if (!dirtyAttrs.has(el)) dirtyAttrs.set(el, new Set()); dirtyAttrs.get(el).add(m.attributeName); } else dirtyKids.add(el);
    }
    later();
  }).observe(document, { // à l'injection, la page n'a pas encore d'élément racine
    subtree: true, childList: true, attributes: true, characterData: true });

  // Valeur d'un champ changée par la page (saisie vidée après l'envoi, case cochée…) : aucun changement
  // d'arbre ne le dit, les propriétés sont donc surveillées.
  let quiet = false; // changement venu du téléphone : il le connaît déjà
  const native = {};
  for (const [proto, name] of [[HTMLTextAreaElement.prototype, 'value'], [HTMLInputElement.prototype, 'value'], [HTMLInputElement.prototype, 'checked'], [HTMLSelectElement.prototype, 'value'], [HTMLSelectElement.prototype, 'selectedIndex']]) {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    native[`${proto.constructor.name}.${name}`] = d;
    Object.defineProperty(proto, name, { ...d, set(v) {
      d.set.call(this, v);
      if (quiet || (this.type === 'file')) return;
      if (!dirtyProps.has(this)) dirtyProps.set(this, new Set());
      dirtyProps.get(this).add(name === 'selectedIndex' ? 'value' : name);
      later();
    } });
  }
  const setNative = (el, name, v) => { quiet = true; try { native[`${el.constructor.name}.${name}`]?.set.call(el, v); } finally { quiet = false; } };

  // ---------- Ce qui doit se passer sur le téléphone, pas ici ----------
  const EXT = `chrome-extension://${chrome.runtime.id}/`;
  const openThere = (url) => emit({ t: 'open', url: String(url) });
  const create = chrome.tabs.create.bind(chrome.tabs);
  // Un onglet à montrer (page de Mia, lien) s'ouvre sur le téléphone ; un onglet de travail (active: false) reste ici.
  chrome.tabs.create = (o = {}, cb) => {
    const url = String(o.url || '');
    if (url.startsWith(EXT) || (o.active !== false && /^https?:/i.test(url))) { openThere(url); const tab = { id: -1, url, active: true }; cb?.(tab); return Promise.resolve(tab); }
    return create(o, cb);
  };
  chrome.runtime.openOptionsPage = () => { openThere(`${EXT}options/options.html`); return Promise.resolve(); };
  window.open = (url) => { if (url) openThere(new URL(url, location.href).href); return null; };
  try { navigator.clipboard.writeText = (text) => { emit({ t: 'copy', text: String(text) }); return Promise.resolve(); }; } catch { /* presse-papiers figé */ }
  // Choix d'un fichier : la fenêtre s'ouvre sur le téléphone, qui renvoie le contenu.
  const click = HTMLElement.prototype.click;
  HTMLInputElement.prototype.click = function miaClick() { if (this.type === 'file' && watchers) emit({ t: 'pick', id: idOf(this) }); else click.call(this); };

  // ---------- Gestes du téléphone ----------
  const mouse = (el, type) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window }));
  function act(e) {
    const el = e.id ? byId(e.id) : null;
    if (e.t === 'click' && el) {
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true }));
      mouse(el, 'mousedown'); mouse(el, 'mouseup');
      if (el instanceof HTMLElement) click.call(el); else mouse(el, 'click');
    } else if (e.t === 'dblclick' && el) mouse(el, 'dblclick');
    else if (e.t === 'input' && el) {
      if ('checked' in e) setNative(el, 'checked', e.checked); else setNative(el, 'value', e.value);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
      if (e.change) el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (e.t === 'mic' && el) { // micro du téléphone : début, son, fin (sidepanel/dictate.js)
      el.dispatchEvent(new CustomEvent('mia:mic', { detail: { mic: String(e.mic), on: !!e.on, pcm: e.pcm, send: !!e.send, warm: !!e.warm } }));
    } else if (e.t === 'spoken' && el) { // fin d'une dictée sur le téléphone : lexique et mention « dicté » (sidepanel.js)
      el.dispatchEvent(new CustomEvent('mia:spoken', { detail: String(e.text || '') }));
    } else if (e.t === 'text' && el) { // zone modifiable (titre d'une conversation…)
      el.textContent = e.value; el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    } else if (e.t === 'key' && el) {
      const init = { key: e.key, code: e.code, shiftKey: !!e.shift, ctrlKey: !!e.ctrl, metaKey: !!e.meta, altKey: !!e.alt, bubbles: true, cancelable: true, composed: true };
      const free = el.dispatchEvent(new KeyboardEvent('keydown', init));
      el.dispatchEvent(new KeyboardEvent('keyup', init));
      // Ce que le navigateur aurait fait d'une vraie touche, si la page ne l'a pas prise.
      if (free && e.key === 'Enter' && !e.ctrl && !e.meta) {
        if (el instanceof HTMLTextAreaElement) { el.value += '\n'; el.dispatchEvent(new InputEvent('input', { bubbles: true })); } else if (el instanceof HTMLInputElement && el.form) el.form.requestSubmit();
        else if (el.isContentEditable) el.blur();
      }
    } else if (e.t === 'focus' && el) { try { el.focus({ preventScroll: true }); } catch { /* non focalisable */ } } else if (e.t === 'blur' && el) el.blur();
    else if (e.t === 'files' && el) {
      const data = new DataTransfer();
      for (const f of e.files || []) data.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
      el.files = data.files;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (e.t === 'scroll' && el) el.scrollTop = el.scrollHeight * e.at;
  }

  // Fin d'une réponse, ou carte qui attend une validation : annoncées au serveur, qui prévient le téléphone s'il
  // n'affiche pas le chat.
  let wasLive = false; let cards = 0;
  // Regardé à chaque changement de la page (une réponse courte ne dure qu'un instant).
  const watchTurn = () => {
    const live = !!document.querySelector('.msg.assistant.live');
    const pending = document.querySelectorAll('.msg .confirm');
    const title = document.getElementById('btn-conv')?.textContent.trim() || '';
    if (pending.length > cards) emit({ t: 'notify', title: 'Mia attend votre validation', body: pending[pending.length - 1].querySelector('strong')?.textContent.trim().slice(0, 140) || title });
    else if (wasLive && !live) {
      const text = [...document.querySelectorAll('.msg.assistant .body')].at(-1)?.textContent.trim().replace(/\s+/g, ' ') || '';
      emit({ t: 'notify', title: 'Mia a répondu', body: text.slice(0, 140) });
    }
    wasLive = live; cards = pending.length;
  };
  new MutationObserver(watchTurn).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });

  // Repères de Mia à distance : pastille sur le logo (classe lue par la feuille de style du téléphone) et bouton
  // « Onglets distants », qui s'ouvre sur le téléphone (data-mia-open).
  const dress = () => {
    document.documentElement.classList.add('mia-remote');
    const before = document.getElementById('btn-history');
    if (!before || document.getElementById('btn-remote')) return;
    const b = document.createElement('button');
    b.id = 'btn-remote'; b.className = 'icon'; b.title = 'Onglets du navigateur distant (se connecter à Outlook, Teams…)'; b.setAttribute('aria-label', 'Onglets distants');
    b.dataset.miaOpen = '/__mia/screen.html';
    b.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="7.5" width="13" height="13" rx="2.5"/><path d="M8 7.5V6a2.5 2.5 0 0 1 2.5-2.5H18A2.5 2.5 0 0 1 20.5 6v7.5A2.5 2.5 0 0 1 18 16h-1.5"/></svg>';
    before.before(b);
    window.dispatchEvent(new Event('resize'));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', dress); else dress();

  globalThis.__miaMirrorIn = (json) => {
    const m = JSON.parse(json);
    if (m.t === 'hello') {
      if (document.readyState !== 'complete') return 'pas prête'; // page décrite une fois chargée : ses boutons répondent
      watchers = m.watchers; flush(); emit({ ...full(), to: m.to });
    } else if (m.t === 'watchers') watchers = m.watchers;
    else if (m.t === 'events') for (const e of m.events) { try { act(e); } catch (err) { console.warn('Mia à distance : geste non rejoué', e.t, err); } }
    return 'ok';
  };
})();
