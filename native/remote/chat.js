// Mia à distance — affichage, sur le téléphone, du chat tenu par le Chrome distant (native/remote/mirror.mjs).
// Cette page ne fait tourner aucune conversation : elle dessine la page du chat décrite par le serveur et lui
// renvoie les gestes. Elle peut dormir, se couper ou se recharger sans rien interrompre.
(() => {
  const SVG = 'http://www.w3.org/2000/svg';
  const EXT = /chrome-extension:\/\/[a-p]{32}\//g;
  const here = (v) => String(v).replace(EXT, '/'); // adresse dans l'extension → adresse servie ici
  const URLS = new Set(['src', 'href', 'style', 'srcset', 'poster', 'action']);
  const nodes = new Map(); // identifiant → élément
  const idOf = (n) => { for (let el = n?.nodeType === 1 ? n : n?.parentElement; el; el = el.parentElement) if (el.miaId) return el; return null; };

  // ---------- Taille du texte de cet appareil (même réglage que les autres pages de Mia) ----------
  const textSize = () => { try { const v = Number(localStorage.getItem('mia-remote-text')); return [1, 1.1, 1.2, 1.35, 1.5].includes(v) ? v : 1; } catch { return 1; } };
  function applyTextSize() {
    const size = textSize();
    const content = size === 1 ? 'width=device-width, initial-scale=1' : `width=${Math.round(screen.width / size)}`;
    const meta = document.querySelector('meta[name="viewport"]');
    if (meta.content !== content) meta.content = content;
  }
  applyTextSize();
  window.addEventListener('storage', (e) => { if (e.key === 'mia-remote-text') applyTextSize(); });

  // ---------- État : bandeau du bas ----------
  const status = document.createElement('div');
  status.id = 'mia-status'; status.hidden = true;
  function note(text, link, action) {
    status.replaceChildren(document.createTextNode(text || ''));
    for (const { label, run } of [action || []].flat()) { const b = document.createElement('button'); b.textContent = label; b.addEventListener('click', run); status.append(b); }
    if (link) { const a = document.createElement('a'); a.href = link.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = link.label; a.addEventListener('click', () => note('')); status.append(a); }
    status.hidden = !text;
    if (!status.isConnected) document.documentElement.append(status);
    // Au-dessus de la saisie, qui reste utilisable (une installation dure plusieurs minutes).
    const top = document.getElementById('input')?.closest('footer, form, .composer')?.getBoundingClientRect().top;
    status.style.bottom = top > window.innerHeight / 3 ? `${Math.round(window.innerHeight - top + 8)}px` : '';
  }

  // ---------- Envoi des gestes : file ordonnée, un lot à la fois ----------
  let queue = []; let sending = false; let me = '';
  const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } })();
  const size = () => ({ w: window.innerWidth, h: window.innerHeight, dark: matchMedia('(prefers-color-scheme: dark)').matches, tz: zone });
  async function post(body) {
    for (let wait = 300; ; wait = Math.min(wait * 2, 4000)) {
      try {
        const r = await fetch('/__mia/mirror/input', { method: 'POST', headers: { 'content-type': 'application/json', 'x-mia-remote': '1' }, body: JSON.stringify(body) });
        if (r.status === 401) { location.href = '/'; return; }
        if (r.ok || r.status === 400) return; // 400 : geste refusé, inutile de le renvoyer
      } catch { /* réseau coupé : nouvel essai */ }
      await new Promise((ok) => setTimeout(ok, wait));
    }
  }
  async function flush() {
    if (sending || !queue.length) return;
    sending = true;
    const events = queue.splice(0);
    await post({ events });
    sending = false;
    flush();
  }
  function send(e) {
    // Saisie : seule la dernière valeur d'un champ compte.
    const last = queue[queue.length - 1];
    if (e.t === 'input' && !e.change && last?.t === 'input' && last.id === e.id && !last.change) queue[queue.length - 1] = e; else queue.push(e);
    queueMicrotask(flush);
  }

  // ---------- Dessin de la page décrite par le serveur ----------
  function setAttr(el, name, value) {
    if (/^on/i.test(name)) return;
    if (name === 'data-mia-top') { el.miaTop = Number(value) || 0; return; }
    if (name === 'data-mia-canvas' && el.localName === 'canvas' && value) { const img = new Image(); img.onload = () => { el.width = img.width; el.height = img.height; el.getContext('2d').drawImage(img, 0, 0); }; img.src = value; return; }
    if (value === null) {
      el.removeAttribute(name);
      if (name === 'checked') el.checked = false; else if (name === 'selected') el.selected = false;
      if (name === 'open' && el.localName === 'dialog' && el.open) el.close();
      return;
    }
    // Fenêtre modale : ouverte par showModal(), pour retrouver son voile et sa place.
    if (name === 'open' && el.localName === 'dialog') { el.miaModal = true; if (el.isConnected && !el.open) el.showModal(); return; }
    try { el.setAttribute(name, URLS.has(name) ? here(value) : value); } catch { return; }
    if (name === 'value' && 'value' in el && document.activeElement !== el) el.value = value;
    else if (name === 'checked') el.checked = true;
    else if (name === 'selected') el.selected = true;
    else if (name === 'target' && el.localName === 'a') el.rel = 'noopener';
  }
  function build(d) {
    if (typeof d === 'string') return document.createTextNode(d);
    const [tag, id, attrs, kids, svg] = d;
    const el = svg ? document.createElementNS(SVG, tag) : document.createElement(tag);
    el.miaId = id; nodes.set(id, el);
    for (const [name, value] of Object.entries(attrs)) setAttr(el, name, value);
    if (tag === 'textarea') el.value = kids[0] || '';
    else for (const k of kids) el.append(build(k));
    return el;
  }
  /** Après l'insertion : fenêtres modales et positions de défilement. */
  function settle(root) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (el.miaModal && !el.open) { try { el.showModal(); } catch { el.setAttribute('open', ''); } }
      if (el.miaTop) { el.scrollTop = el.miaTop; el.miaTop = 0; }
    }
  }
  function full(m) {
    nodes.clear();
    document.title = m.title || 'Mia';
    for (const [name, value] of Object.entries(m.html || {})) if (name !== 'style') document.documentElement.setAttribute(name, value);
    // Feuilles de style du chat : les mêmes fichiers, servis ici.
    // Déjà en place (retour sur la page, reconnexion) : gardées, pour ne pas redessiner la page sans style.
    const sheets = JSON.stringify(m.head || []);
    const loading = [];
    if (sheets !== styled) {
      styled = sheets;
      for (const old of document.head.querySelectorAll('[data-mia-style]')) old.remove();
      for (const s of m.head || []) {
        const n = s.href ? Object.assign(document.createElement('link'), { rel: 'stylesheet', href: here(s.href) }) : Object.assign(document.createElement('style'), { textContent: here(s.css) });
        n.dataset.miaStyle = '1';
        if (s.href) loading.push(new Promise((ok) => { n.onload = n.onerror = ok; }));
        document.head.append(n);
      }
    }
    restoring = true;
    const body = build(m.body);
    document.body.replaceWith(body);
    settle(body);
    note('');
    followMic();
    // Place dans la conversation : celle où l'on était sur cet appareil, sinon le dernier message. Posée une fois
    // les feuilles de style chargées (avant, la page n'a pas encore sa hauteur).
    Promise.race([Promise.all(loading), new Promise((ok) => setTimeout(ok, 2000))]).then(() => requestAnimationFrame(() => {
      const list = document.getElementById('messages');
      if (list) {
        const saved = place();
        list.scrollTop = saved && saved.k === talk() && saved.bottom > 80 ? saved.top : list.scrollHeight;
      }
      restoring = false;
    }));
  }
  let styled = ''; let restoring = false;
  // Repère de la conversation affichée (son premier message) et place gardée sur cet appareil.
  const talk = () => (document.querySelector('#messages .msg')?.textContent || '').trim().slice(0, 80);
  const place = () => { try { return JSON.parse(localStorage.getItem('mia-remote-place') || 'null'); } catch { return null; } };
  let placing = 0;
  document.addEventListener('scroll', (e) => {
    if (e.target?.id !== 'messages' || restoring || placing) return;
    placing = setTimeout(() => {
      placing = 0;
      const el = document.getElementById('messages');
      if (!el || restoring) return;
      try { localStorage.setItem('mia-remote-place', JSON.stringify({ k: talk(), top: el.scrollTop, bottom: el.scrollHeight - el.scrollTop - el.clientHeight })); } catch { /* stockage refusé */ }
    }, 250);
  }, true);
  let resync = false;
  function apply(ops) {
    // Listes défilantes collées en bas (réponse en cours d'écriture) : elles le restent.
    const stuck = new Set();
    for (const op of ops) {
      for (let el = nodes.get(op[1]), i = 0; el && i < 14; el = el.parentElement, i++) {
        if (el.scrollHeight - el.clientHeight > 4 && el.scrollHeight - el.scrollTop - el.clientHeight < 80) stuck.add(el);
      }
    }
    for (const [kind, id, a, b] of ops) {
      const el = nodes.get(id);
      if (!el) { resync = true; continue; }
      if (kind === 'a') setAttr(el, a, b);
      else if (kind === 'p') { if (el[a] !== b) el[a] = b; } else if (kind === 'c') {
        if (el.localName === 'textarea') { if (el.value !== a[0]) el.value = a[0] || ''; continue; }
        const kids = [];
        for (const k of a) { const n = typeof k === 'number' ? nodes.get(k) : build(k); if (n) kids.push(n); else resync = true; }
        let cur = el.firstChild;
        for (const k of kids) { if (k === cur) cur = cur.nextSibling; else el.insertBefore(k, cur); }
        while (cur) { const next = cur.nextSibling; cur.remove(); cur = next; }
        for (const k of kids) if (k.nodeType === 1 && typeof a[kids.indexOf(k)] !== 'number') settle(k);
      }
    }
    for (const el of stuck) el.scrollTop = el.scrollHeight;
    followMic();
    if (nodes.size > 20000) for (const [id, el] of nodes) if (!el.isConnected) nodes.delete(id);
    // Élément inconnu d'ici (page redessinée entre-temps) : on redemande l'arbre complet.
    if (resync) { resync = false; connect(); }
  }

  // ---------- Ce qui se fait sur le téléphone ----------
  function openHere(url) {
    const u = here(url);
    if (u.startsWith('/')) { location.assign(u); return; }
    if (!window.open(u, '_blank', 'noopener')) note('Lien prêt :', { url: u, label: 'Ouvrir' });
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); } catch {
      const t = Object.assign(document.createElement('textarea'), { value: text }); document.documentElement.append(t); t.select();
      try { document.execCommand('copy'); } catch { /* copie refusée */ } t.remove();
    }
  }
  async function sendFiles(input) {
    const files = [];
    for (const f of [...input.files].slice(0, 10)) {
      if (f.size > 15e6) { note(`« ${f.name} » dépasse 15 Mo : non envoyé.`); continue; }
      const bytes = new Uint8Array(await f.arrayBuffer()); let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      files.push({ name: f.name, type: f.type, data: btoa(bin) });
    }
    if (files.length) send({ t: 'files', id: input.miaId, files });
    input.value = '';
  }
  // Dictée, le micro est ici. Avec le moteur de transcription installé sur la machine, le son y part et le texte revient par
  // l'affichage du chat (lib/phonemic.js, sidepanel/dictate.js). Sinon, la reconnaissance vocale du téléphone écrit dans la saisie.
  // Le texte s'écrit pendant la parole : lib/speech.js. La langue vient des réglages de Mia, pas du téléphone.
  let speech = null; let speechFailed = false; let sendAfter = 0; let tools = null;
  let asr = { state: 'absent' }; let mic = null; let polling = 0;
  const micButton = () => document.getElementById('btn-dictate');
  async function readAsr(method = 'GET') {
    clearTimeout(polling);
    const before = asr.state;
    try { const r = await fetch('/__mia/asr', { method, cache: 'no-store', headers: { 'x-mia-remote': '1' } }); if (r.ok) asr = await r.json(); } catch { /* serveur injoignable : relu plus tard */ }
    if (asr.state === 'installing') {
      const s = asr.seconds || 0;
      note(`Installation de la dictée précise… ${asr.step}, ${s < 60 ? `${s} s` : `${Math.floor(s / 60)} min`}`);
      polling = setTimeout(readAsr, 3000);
    } else if (before === 'installing' && asr.state === 'ready') { delete micButton()?.dataset.micFailed; note('Dictée précise prête : touchez le micro.'); setTimeout(() => note(''), 6000);
    } else if ((before === 'installing' || method === 'POST') && asr.state === 'failed') note(`Dictée non installée : ${asr.error}`, null, [{ label: 'Réessayer', run: () => readAsr('POST') }, { label: 'Fermer', run: () => note('') }]);
  }
  // Moteur préparé à l'ouverture du chat et au retour dessus, sur un appareil qui a déjà dicté : il est long à charger.
  const USED = 'mia-remote-dicte';
  function warmAsr() {
    const b = micButton();
    try { if (asr.state === 'ready' && b && !('browser' in b.dataset) && !b.dataset.micFailed && !document.hidden && localStorage.getItem(USED)) send({ t: 'mic', id: b.miaId, warm: true }); } catch { /* stockage refusé */ }
  }
  readAsr().then(() => { setTimeout(warmAsr, 1500); });
  /** Après une dictée par le navigateur, ou s'il n'en est pas capable (Brave) : proposer le moteur de la machine, plus jamais si la réponse est non. Rend vrai si affiché. */
  function offerAsr() {
    if ('browser' in (micButton()?.dataset || {}) || (asr.state !== 'absent' && asr.state !== 'failed')) return false;
    try { if (localStorage.getItem('mia-remote-asr') === 'non') return false; } catch { /* stockage refusé */ }
    note('Dictée plus précise : installer le moteur sur la machine (1 Go) ?', null, [
      { label: 'Installer', run: () => readAsr('POST') },
      { label: 'Non merci', run: () => { note(''); try { localStorage.setItem('mia-remote-asr', 'non'); } catch { /* stockage refusé */ } } }]);
    return true;
  }
  /** Le son part vers la machine jusqu'au prochain appui. */
  async function record() {
    const mine = mic = { id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, seen: false, input: null };
    const tell = (e) => { const b = micButton(); if (b) send({ t: 'mic', id: b.miaId, mic: mine.id, ...e }); };
    micButton().classList.add('on');
    try {
      const { openMic } = await import('/lib/phonemic.js');
      // Le début est annoncé avant le premier son ; un appui pendant l'ouverture du micro annule.
      const input = await openMic({ onAudio: (pcm) => { if (!mine.told) { mine.told = true; tell({ on: true }); setTimeout(() => { if (mic === mine && !mine.seen) { stopRecord(); note('Une dictée est déjà en cours sur un autre appareil.'); setTimeout(() => note(''), 5000); } }, 10000); } tell({ pcm }); }, onLevel: paintWave });
      mine.input = input;
      try { localStorage.setItem(USED, '1'); } catch { /* stockage refusé */ }
      if (mic !== mine) await input.stop();
    } catch (e) {
      if (mic === mine) mic = null;
      micButton()?.classList.remove('on');
      note(e.name === 'NotAllowedError' ? 'Micro refusé : autorisez-le pour ce site, puis réessayez.' : `Micro indisponible (${e.message}).`);
      setTimeout(() => note(''), 5000);
    }
  }
  async function stopRecord(andSend = false) {
    const mine = mic;
    if (!mine || mine.stopping) return;
    mine.stopping = true;
    await mine.input?.stop();
    const b = micButton();
    if (mine.told && b) send({ t: 'mic', id: b.miaId, mic: mine.id, on: false, send: andSend });
    else { b?.classList.remove('on'); const go = document.getElementById('btn-send'); if (andSend && go) send({ t: 'click', id: go.miaId }); }
    if (mic === mine) mic = null;
  }
  function paintWave(level) {
    const bars = [...document.querySelectorAll('#dictate-wave i')];
    bars.forEach((b, i) => { b.style.height = i < bars.length - 1 ? bars[i + 1].style.height : `${Math.round(3 + level * 17)}px`; });
  }
  /** La machine a mis fin à la dictée (panne du moteur, cinq minutes, page rechargée) : le micro se coupe. */
  function followMic() {
    if (!mic) return;
    const now = micButton()?.dataset.mic;
    if (now === mic.id) mic.seen = true; else if (mic.seen) stopRecord();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopRecord(); else setTimeout(warmAsr, 500); });
  if (window.SpeechRecognition || window.webkitSpeechRecognition) {
    Promise.all([import('/lib/speech.js'), import('/lib/dictation.js')]).then(([a, b]) => { tools = { ...a, ...b }; }).catch((e) => console.warn('Mia à distance : dictée indisponible', e));
  }
  function dictate(button) {
    if (mic) { stopRecord(); return true; }
    if (!speech && !('browser' in button.dataset) && !button.dataset.micFailed && navigator.mediaDevices && window.AudioWorkletNode && (asr.state === 'ready' || 'server' in button.dataset)) { record(); return true; }
    const Speech = !speechFailed && tools && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!Speech && offerAsr()) return true;
    if (!Speech && 'browser' in button.dataset) { note('Dictée du navigateur indisponible ici : utilisez la touche micro du clavier, ou choisissez le moteur de Mia (Réglages → Transcription).'); setTimeout(() => note(''), 7000); return true; }
    if (!Speech || !document.getElementById('input')) return false;
    if (speech) { speech.stop(); return true; }
    let said = '';
    try {
      speech = tools.listen(Speech, {
        lang: tools.speechLang(button.dataset.speech || 'fr'),
        write(text, live) {
          const input = document.getElementById('input'); // la page a pu être redessinée
          const placed = tools.placeDictation(input.value, live, text, input.selectionStart);
          if (!placed) return null;
          input.value = placed.value;
          input.selectionStart = input.selectionEnd = placed.caret;
          said = placed.live.text.trim();
          send({ t: 'input', id: input.miaId, value: input.value });
          return placed.live;
        },
        onError(code) {
          if (code !== 'not-allowed') { speechFailed = true; if (offerAsr()) return; }
          note(code === 'not-allowed' ? 'Micro refusé : autorisez-le pour ce site, puis réessayez.' : 'Dictée du navigateur indisponible ici : utilisez la touche micro du clavier.');
          setTimeout(() => note(''), 5000);
        },
        onEnd() {
          speech = null; document.getElementById('btn-dictate')?.classList.remove('on');
          const input = document.getElementById('input');
          if (said && input) send({ t: 'spoken', id: input.miaId, text: said });
          // Envoi demandé pendant la dictée : il part une fois les derniers mots écrits.
          if (sendAfter) { const id = sendAfter; sendAfter = 0; send({ t: 'click', id }); }
          if (said) offerAsr();
        },
      });
    } catch { speechFailed = true; return false; }
    button.classList.add('on');
    return true;
  }

  // ---------- Gestes de l'utilisateur ----------
  const field = (el) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
  document.addEventListener('click', (e) => {
    const el = idOf(e.target);
    if (!el) return;
    const open = el.closest('[data-mia-open]');
    if (open) { e.preventDefault(); location.assign(open.dataset.miaOpen); return; }
    const link = el.closest('a[href]');
    if (link) {
      const href = link.getAttribute('href');
      if (/^(https?:|mailto:|tel:)/i.test(href)) { link.target = '_blank'; link.rel = 'noopener'; return; } // s'ouvre ici, dans le navigateur du téléphone
      if (href.startsWith('/')) return; // page de Mia servie ici
      e.preventDefault();
    }
    // Envoyer pendant la dictée : un seul appui arrête le micro et envoie ce qui a été dit.
    const go = el.closest('#btn-send');
    if (go && mic) { e.preventDefault(); stopRecord(true); return; }
    if (go && speech) { e.preventDefault(); sendAfter = go.miaId; speech.stop(); return; }
    const dict = el.closest('#btn-dictate');
    if (dict && dictate(dict)) { e.preventDefault(); return; }
    // Champs : leur état part par « input » et « change » ; un appui sur un libellé produit de lui-même celui de son champ.
    if (field(el)) return;
    if (el.closest('label') && !el.closest('button, a')) return;
    send({ t: 'click', id: el.miaId });
  }, true);
  document.addEventListener('dblclick', (e) => { const el = idOf(e.target); if (el && !field(el)) send({ t: 'dblclick', id: el.miaId }); }, true);
  document.addEventListener('input', (e) => {
    const el = idOf(e.target);
    if (!el) return;
    if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio' || el.type === 'file')) return;
    if (field(el)) send({ t: 'input', id: el.miaId, value: el.value });
    else { const host = el.closest('[contenteditable]'); if (host?.miaId) send({ t: 'text', id: host.miaId, value: host.textContent }); }
  }, true);
  document.addEventListener('change', (e) => {
    const el = idOf(e.target);
    if (!el || !field(el)) return;
    if (el.type === 'file') { sendFiles(el); return; }
    send(el.type === 'checkbox' || el.type === 'radio' ? { t: 'input', id: el.miaId, checked: el.checked, change: true } : { t: 'input', id: el.miaId, value: el.value, change: true });
  }, true);
  const KEYS = new Set(['Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
  document.addEventListener('keydown', (e) => {
    const el = idOf(e.target);
    if (!el || e.isComposing) return;
    const empty = e.key === 'Backspace' && 'value' in el && !el.value; // retour arrière dans un champ vide : retire une puce
    if (!KEYS.has(e.key) && !empty && !(e.ctrlKey || e.metaKey)) return;
    if ((e.ctrlKey || e.metaKey) && /^[acvxz]$/i.test(e.key)) return; // copier, coller… : affaire du téléphone
    // Entrée et Tabulation : c'est la page distante qui décide (envoyer, valider un choix, ou aller à la ligne).
    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement || el.isContentEditable))) e.preventDefault();
    if (e.key === 'Enter' && e.shiftKey) return; // à la ligne : fait ici, la valeur suit par « input »
    send({ t: 'key', id: el.miaId, key: e.key, code: e.code, shift: e.shiftKey, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey });
  }, true);
  document.addEventListener('focusin', (e) => { const el = idOf(e.target); if (el && (field(el) || el.isContentEditable)) send({ t: 'focus', id: el.miaId }); }, true);
  document.addEventListener('focusout', (e) => { const el = idOf(e.target); if (el && (field(el) || el.isContentEditable)) send({ t: 'blur', id: el.miaId }); }, true);
  document.addEventListener('submit', (e) => e.preventDefault(), true);
  // Défilement : la page distante le suit de loin (elle charge la suite d'une liste quand on approche du bout).
  let scrolling = 0;
  document.addEventListener('scroll', (e) => {
    const el = e.target;
    if (!el?.miaId || scrolling) return;
    scrolling = setTimeout(() => { scrolling = 0; if (el.isConnected && el.scrollHeight) send({ t: 'scroll', id: el.miaId, at: el.scrollTop / el.scrollHeight }); }, 400);
  }, true);

  // ---------- Flux du serveur ----------
  let source; let resized = 0; let opened = 1; // ouvert ou retrouvé par l'utilisateur, pas une reconnexion automatique
  function connect() {
    source?.close();
    const s = size();
    const q = location.search.replace(/[?&]direct=[01]/, '').replace(/^&/, '?');
    source = new EventSource(`/__mia/mirror/watch?w=${s.w}&h=${s.h}&dark=${s.dark ? 1 : 0}&tz=${encodeURIComponent(zone)}&q=${encodeURIComponent(q)}&opened=${opened}`);
    opened = 0;
    source.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'ops') apply(m.ops);
      else if (m.t === 'full') full(m);
      else if (m.t === 'you') { me = m.id; seen(); if (q) history.replaceState(null, '', location.pathname); } else if (m.t === 'title') document.title = m.title;
      else if (m.t === 'open') openHere(m.url);
      else if (m.t === 'note') { note(m.text); setTimeout(() => note(''), 12000); }
      else if (m.t === 'copy') copy(m.text);
      else if (m.t === 'pick') nodes.get(m.id)?.click();
      else if (m.t === 'dialog') {
        const value = m.kind === 'prompt' ? prompt(m.message, m.value) : m.kind === 'confirm' ? confirm(m.message) : (alert(m.message), true);
        post({ dialog: { accept: value !== null && value !== false, value: typeof value === 'string' ? value : '' } });
      } else if (m.t === 'gone') { note('Mia redémarre…'); setTimeout(() => location.reload(), 1500); }
    };
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) { clearTimeout(retry); retry = setTimeout(connect, 1500); } else note('Reconnexion…');
      checkAsleep();
    };
  }
  // Machine endormie : l'adresse répond, mais pas Mia. La recharger montre la page de réveil. D'office au retour sur
  // le chat, sinon sur un appui : une page restée affichée ne doit pas rallumer la machine toute seule.
  let retry = 0; let checking = false; let back = 0;
  async function checkAsleep() {
    if (checking || document.hidden || !navigator.serviceWorker?.controller) return;
    checking = true;
    try {
      const r = await fetch('/__mia/ping', { cache: 'no-store', redirect: 'manual' });
      if (!r.headers.get('x-mia')) {
        if (Date.now() - back < 10000) location.reload();
        else note('La machine de Mia dort.', null, { label: 'Réveiller', run: () => location.reload() });
      }
    } catch { /* pas de réseau : la reconnexion suffit */ } finally { checking = false; }
  }
  connect();
  window.addEventListener('resize', () => { clearTimeout(resized); resized = setTimeout(() => post({ size: size() }), 200); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => post({ size: size() }));
  // Retour au premier plan après une longue absence : le flux a pu être coupé sans que le navigateur le voie.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) back = Date.now();
    if (!document.hidden && source.readyState !== EventSource.OPEN) { opened = 1; connect(); }
    else if (me) seen();
  });
  // Le serveur sait si le chat est affiché : sinon, il prévient par une notification quand Mia a répondu.
  const seen = (visible = !document.hidden) => fetch('/__mia/mirror/input', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-mia-remote': '1' }, body: JSON.stringify({ me, visible }) }).catch(() => {});
  window.addEventListener('pagehide', () => { if (me) seen(false); });

  // ---------- Mise à jour de Mia depuis cet appareil ----------
  async function update() {
    note('Mise à jour de Mia…');
    try {
      const r = await fetch('/__mia/update', { method: 'POST', headers: { 'x-mia-remote': '1' } });
      const body = await r.json();
      if (!r.ok) { note(body.message || 'Mise à jour impossible.'); setTimeout(() => note(''), 8000); return; }
    } catch { /* le serveur redémarre déjà */ }
    note('Mia redémarre, une vingtaine de secondes…');
    // La page revient d'elle-même quand le serveur répond de nouveau.
    for (let i = 0; i < 90; i++) {
      await new Promise((ok) => setTimeout(ok, 2000));
      try { if ((await fetch('/__mia/update', { cache: 'no-store' })).ok) { location.reload(); return; } } catch { /* pas encore */ }
    }
    note('Mia ne répond pas : relancez le serveur sur la machine.');
  }
  async function checkUpdate() {
    try {
      const s = await (await fetch('/__mia/update', { cache: 'no-store' })).json();
      if (s.available && status.hidden) note(`Nouvelle version de Mia${s.title ? ` : ${s.title}` : ''}`, null, { label: 'Mettre à jour', run: update });
    } catch { /* serveur injoignable */ }
  }
  setTimeout(checkUpdate, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });

  // ---------- Notifications : demandées au premier envoi (il faut un geste), puis l'appareil s'abonne ----------
  async function subscribe(ask) {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
      if (Notification.permission === 'default' && ask) await Notification.requestPermission();
      if (Notification.permission !== 'granted') return;
      const reg = await navigator.serviceWorker.register('/__mia/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const key = await (await fetch('/__mia/push/key')).text();
      const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await fetch('/__mia/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json', 'x-mia-remote': '1' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
    } catch (e) { console.warn('Mia à distance : notifications indisponibles', e); }
  }
  // Toujours là, même sans notifications : c'est lui qui montre la page de réveil quand la machine dort.
  navigator.serviceWorker?.register('/__mia/sw.js', { scope: '/' }).catch((e) => console.warn('Mia à distance : page de réveil indisponible', e));
  subscribe(false);
  let asked = false;
  document.addEventListener('click', (e) => { if (!asked && e.target.closest?.('#btn-send')) { asked = true; subscribe(true); } }, true);
  document.addEventListener('keydown', (e) => { if (!asked && e.key === 'Enter' && e.target.id === 'input') { asked = true; subscribe(true); } }, true);
  window.miaMirror = { get id() { return me; } };
})();
