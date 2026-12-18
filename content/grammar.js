// Correcteur d'orthographe et de grammaire pendant la saisie (expérimental, Réglages → Personnalisation).
// Les fautes du champ en cours (zone de texte ou zone éditable) sont soulignées dans un calque posé par-dessus
// la page, sans toucher au contenu du champ ; un clic sur une faute ouvre ses corrections. La vérification passe
// par le service worker (lib/grammar.js, serveur LanguageTool).
(() => {
  if (window.__miaGrammar) return;
  window.__miaGrammar = true;
  document.querySelectorAll('mia-grammar').forEach((old) => old.remove()); // reste d'une version précédente

  const DELAY = 900;       // pause de frappe avant vérification
  const MIN_TEXT = 3;
  const BLOCK = /^(P|DIV|LI|UL|OL|H[1-6]|BLOCKQUOTE|PRE|TR|TABLE|SECTION|ARTICLE|HEADER|FOOTER|DD|DT|FIGCAPTION)$/;
  const KIND_LABEL = { spelling: 'Orthographe', grammar: 'Grammaire', style: 'Style' };

  let conf = null;          // réglages lus dans chrome.storage (null = désactivé)
  let field = null;         // champ suivi : textarea ou racine éditable
  let matches = [];         // fautes du texte vérifié
  let checked = '';         // texte auquel correspondent les fautes
  let segs = [];            // zone éditable : morceaux de texte { node, start }
  let timer = 0; let seq = 0; let error = '';
  let host; let root; let layer; let pill; let pop = null; let raf = 0; let mirror = null;
  const ignored = new Set(); // fautes ignorées pour la page (règle + mot)
  const touched = new Set(); // champs dont on a coupé le correcteur de Chrome
  const resize = new ResizeObserver(() => schedulePaint());

  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };

  function excluded(settings) {
    const hosts = String(settings?.grammar?.exclude || '').split(/[\s,;]+/).map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean);
    const here = location.hostname.toLowerCase();
    return hosts.some((h) => here === h || here.endsWith(`.${h}`));
  }
  function apply(settings) {
    conf = settings?.experimental?.grammar && !excluded(settings) ? settings : null;
    if (!conf) { detach(); for (const el of touched) el.removeAttribute('spellcheck'); touched.clear(); }
    else if (checked) { // dictionnaire modifié : les mots ajoutés disparaissent
      const dict = (conf.grammar?.dictionary || []).map((w) => w.toLowerCase());
      matches = matches.filter((m) => !(m.kind === 'spelling' && dict.includes(m.word.toLowerCase())));
      schedulePaint();
    }
  }
  chrome.storage.local.get('settings').then(({ settings }) => {
    apply(settings);
    if (conf) { const el = target(document.activeElement); if (el) attach(el); }
  });
  chrome.storage.onChanged.addListener((changes) => { if (changes.settings) apply(changes.settings.newValue); });

  // ---------- Champ suivi ----------

  /** Champ à corriger pour l'élément qui a le focus, ou null. */
  function target(el) {
    if (!el || el === host) return null;
    if (el.tagName === 'TEXTAREA') { if (el.readOnly || el.disabled) return null; }
    else if (el.isContentEditable) { while (el.parentElement?.isContentEditable) el = el.parentElement; }
    else return null;
    if (el.getAttribute('spellcheck') === 'false' && !touched.has(el)) return null; // éditeur de code, champ technique
    if (el.closest('[data-gramm="false"], [data-lt-active="false"], [data-mia-grammar="false"]')) return null;
    return el;
  }

  function attach(el) {
    if (field === el) return;
    detach();
    field = el;
    if (el.getAttribute('spellcheck') !== 'false') { el.setAttribute('spellcheck', 'false'); touched.add(el); } // pas de double soulignement
    resize.observe(el);
    check(0);
  }
  function detach() {
    clearTimeout(timer); seq++;
    if (field) resize.unobserve(field);
    field = null; matches = []; checked = ''; segs = []; error = '';
    closePop();
    if (layer) layer.replaceChildren();
    if (pill) pill.hidden = true;
  }

  // ---------- Texte du champ ----------

  /** Texte d'une zone éditable, avec la position de chaque nœud de texte (les blocs deviennent des retours à la ligne). */
  function extract(rootEl) {
    let text = ''; const out = [];
    const nl = () => { if (text && !text.endsWith('\n')) text += '\n'; };
    const walk = (node) => {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) { out.push({ node: n, start: text.length }); text += n.data; }
        else if (n.nodeType === 1) {
          if (n.tagName === 'BR') { text += '\n'; continue; }
          if (/^(SCRIPT|STYLE|TEMPLATE)$/.test(n.tagName)) continue;
          if (n.getAttribute('contenteditable') === 'false') { text += ' '; continue; } // mention, pièce jointe…
          const block = BLOCK.test(n.tagName);
          if (block) nl();
          walk(n);
          if (block) nl();
        }
      }
    };
    walk(rootEl);
    return { text, segs: out };
  }
  const readText = () => (field.tagName === 'TEXTAREA' ? { text: field.value, segs: [] } : extract(field));

  /** Position dans le texte → point du DOM (zone éditable). */
  function point(offset, end) {
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i]; const len = s.node.data.length;
      if (offset >= s.start && (offset < s.start + len || (end && offset === s.start + len))) return { node: s.node, offset: offset - s.start };
    }
    return null;
  }
  function domRange(m) {
    const a = point(m.offset, false); const b = point(m.offset + m.length, true);
    if (!a || !b || !a.node.isConnected || !b.node.isConnected) return null;
    const r = document.createRange();
    try { r.setStart(a.node, a.offset); r.setEnd(b.node, b.offset); } catch { return null; }
    return r.toString() === m.word ? r : null; // le contenu a changé depuis la vérification
  }

  // ---------- Vérification ----------

  function check(delay = DELAY) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!field || !conf || !alive()) return;
      const read = readText();
      if (read.text.trim().length < MIN_TEXT) { matches = []; checked = read.text; segs = read.segs; error = ''; paint(); return; }
      if (read.text === checked) { segs = read.segs; paint(); return; }
      const id = ++seq;
      const res = await chrome.runtime.sendMessage({ type: 'mia:grammar', text: read.text }).catch((e) => ({ error: e.message }));
      if (id !== seq || !field) return;
      const now = readText();
      if (now.text !== read.text) { check(); return; } // l'utilisateur a continué de taper
      segs = now.segs; checked = now.text;
      error = res?.error || '';
      matches = error ? [] : (res?.matches || []).filter((m) => !ignored.has(`${m.rule}|${m.word}`));
      paint();
    }, delay);
  }

  // ---------- Affichage ----------

  function ensureUi() {
    if (host) return;
    host = document.createElement('mia-grammar');
    host.style.cssText = 'all:initial;position:fixed;top:0;left:0;width:0;height:0;z-index:2147483646;';
    root = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet(); // feuille construite : la politique de sécurité de la page ne la bloque pas
    sheet.replaceSync(`
      :host { all: initial; }
      .layer { position: fixed; inset: 0; pointer-events: none; }
      .clip { position: fixed; overflow: hidden; pointer-events: none; }
      .mark { position: absolute; height: 2px; border-radius: 1px; background: #e5484d; opacity: .85; }
      .mark.grammar { background: #f0a020; } .mark.style { background: #3e8ef7; }
      .pill { position: fixed; min-width: 20px; height: 20px; padding: 0 6px; box-sizing: border-box; border-radius: 10px; border: 0;
        font: 600 11px/20px system-ui, -apple-system, "Segoe UI", sans-serif; color: #fff; background: #e5484d; cursor: pointer;
        box-shadow: 0 1px 4px rgba(0,0,0,.25); pointer-events: auto; text-align: center; }
      .pill.grammar { background: #f0a020; } .pill.style { background: #3e8ef7; } .pill.err { background: #8a8796; }
      .pill[hidden] { display: none; }
      .pop { position: fixed; width: 300px; max-width: calc(100vw - 16px); box-sizing: border-box; padding: 10px 12px 8px;
        background: #fff; color: #1c1b22; border: 1px solid #d9d6e3; border-radius: 10px; box-shadow: 0 6px 24px rgba(20,10,60,.18);
        font: 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; pointer-events: auto; }
      .kind { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: #6b6878; }
      .kind::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #e5484d; }
      .kind.grammar::before { background: #f0a020; } .kind.style::before { background: #3e8ef7; }
      .msg { margin: 4px 0 8px; overflow-wrap: anywhere; }
      .subs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
      button { font: inherit; cursor: pointer; border-radius: 6px; }
      .sub { border: 0; background: #6d3df5; color: #fff; padding: 3px 10px; font-weight: 600; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .sub:hover { background: #5a2de0; }
      .bar { display: flex; gap: 4px; border-top: 1px solid #ebe8f2; padding-top: 6px; }
      .bar button { border: 0; background: none; color: #6b6878; padding: 3px 6px; font-size: 12px; }
      .bar button:hover { background: #f3effe; color: #1c1b22; }
      @media (prefers-color-scheme: dark) {
        .pop { background: #24222c; color: #ece9f5; border-color: #3b3847; }
        .kind, .bar button { color: #a9a5b8; } .bar { border-color: #3b3847; }
        .bar button:hover { background: #34304a; color: #ece9f5; }
      }`);
    root.adoptedStyleSheets = [sheet];
    layer = Object.assign(document.createElement('div'), { className: 'layer' });
    pill = Object.assign(document.createElement('button'), { className: 'pill', hidden: true });
    pill.addEventListener('click', () => { const m = visible()[0]; if (m) openPop(m); });
    root.append(layer, pill);
    host.addEventListener('mousedown', (e) => e.preventDefault()); // le champ garde le focus et la sélection
    document.documentElement.append(host);
  }

  const visible = () => matches.filter((m) => !ignored.has(`${m.rule}|${m.word}`));

  /** Rectangles (coordonnées de la fenêtre) d'une faute dans une zone de texte : copie invisible du champ. */
  function textareaRects(m) {
    const ta = field; const cs = getComputedStyle(ta);
    if (!mirror) { mirror = document.createElement('div'); }
    const st = mirror.style;
    st.cssText = 'position:fixed;top:0;left:-99999px;visibility:hidden;overflow:hidden;white-space:pre-wrap;overflow-wrap:break-word;word-wrap:break-word;border:0;box-sizing:content-box;';
    for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'fontStretch', 'letterSpacing', 'wordSpacing', 'lineHeight', 'textTransform', 'textIndent', 'tabSize', 'direction', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']) st[p] = cs[p];
    st.width = `${ta.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)}px`;
    const span = document.createElement('span');
    span.textContent = ta.value.slice(m.offset, m.offset + m.length);
    mirror.replaceChildren(ta.value.slice(0, m.offset), span, `${ta.value.slice(m.offset + m.length)} `);
    root.append(mirror);
    const base = mirror.getBoundingClientRect(); const box = ta.getBoundingClientRect();
    const dx = box.left + ta.clientLeft - ta.scrollLeft - base.left; const dy = box.top + ta.clientTop - ta.scrollTop - base.top;
    const rects = [...span.getClientRects()].map((r) => new DOMRect(r.left + dx, r.top + dy, r.width, r.height));
    mirror.remove();
    return rects;
  }
  function rectsOf(m) {
    if (field.tagName === 'TEXTAREA') return field.value.slice(m.offset, m.offset + m.length) === m.word ? textareaRects(m) : [];
    const r = domRange(m);
    return r ? [...r.getClientRects()].filter((x) => x.width > 0) : [];
  }

  function schedulePaint() { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); }

  function paint() {
    if (!field || !conf) return;
    ensureUi();
    if (!field.isConnected) { detach(); return; }
    const box = field.getBoundingClientRect();
    const clip = Object.assign(document.createElement('div'), { className: 'clip' });
    Object.assign(clip.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    const list = visible();
    list.forEach((m, i) => {
      for (const r of rectsOf(m)) {
        const mark = Object.assign(document.createElement('div'), { className: `mark ${m.kind}` });
        mark.dataset.i = i;
        Object.assign(mark.style, { left: `${r.left - box.left}px`, top: `${r.bottom - box.top - 2}px`, width: `${r.width}px` });
        clip.append(mark);
      }
    });
    layer.replaceChildren(clip);
    // Pastille en bas à droite du champ : nombre de fautes (ou service en erreur).
    const worst = list.find((m) => m.kind === 'spelling') || list.find((m) => m.kind === 'grammar') || list[0];
    pill.hidden = !list.length && !error;
    pill.className = `pill ${error ? 'err' : worst?.kind || ''}`;
    pill.textContent = error ? '!' : String(list.length);
    pill.title = error || `${list.length} correction${list.length > 1 ? 's' : ''} proposée${list.length > 1 ? 's' : ''} par Mia`;
    pill.style.left = `${Math.max(4, box.right - 28)}px`;
    pill.style.top = `${Math.max(4, Math.min(innerHeight - 24, box.bottom - 26))}px`;
    if (pop && !list.includes(pop.match)) closePop();
  }

  // ---------- Bulle de correction ----------

  function closePop() { pop?.el.remove(); pop = null; }

  function openPop(m) {
    closePop();
    const rects = rectsOf(m);
    const anchor = rects[rects.length - 1] || field.getBoundingClientRect();
    const el = Object.assign(document.createElement('div'), { className: 'pop' });
    el.append(
      Object.assign(document.createElement('div'), { className: `kind ${m.kind}`, textContent: m.title && m.title.length < 40 ? m.title : KIND_LABEL[m.kind] }),
      Object.assign(document.createElement('div'), { className: 'msg', textContent: m.message }),
    );
    if (m.replacements.length) {
      const subs = Object.assign(document.createElement('div'), { className: 'subs' });
      for (const value of m.replacements) {
        const b = Object.assign(document.createElement('button'), { className: 'sub', textContent: value || '(supprimer)', title: value });
        b.addEventListener('click', () => replace(m, value));
        subs.append(b);
      }
      el.append(subs);
    }
    const bar = Object.assign(document.createElement('div'), { className: 'bar' });
    const ignore = Object.assign(document.createElement('button'), { textContent: 'Ignorer' });
    ignore.addEventListener('click', () => { ignored.add(`${m.rule}|${m.word}`); closePop(); paint(); });
    bar.append(ignore);
    if (m.kind === 'spelling') {
      const learn = Object.assign(document.createElement('button'), { textContent: 'Ajouter au dictionnaire' });
      learn.addEventListener('click', () => {
        ignored.add(`${m.rule}|${m.word}`); closePop(); paint();
        if (alive()) chrome.runtime.sendMessage({ type: 'mia:grammar-learn', word: m.word }).catch(() => {});
      });
      bar.append(learn);
    }
    el.append(bar);
    root.append(el);
    const w = el.offsetWidth; const h = el.offsetHeight;
    el.style.left = `${Math.min(Math.max(8, anchor.left), innerWidth - w - 8)}px`;
    el.style.top = `${anchor.bottom + 6 + h > innerHeight - 8 ? Math.max(8, anchor.top - h - 6) : anchor.bottom + 6}px`;
    pop = { el, match: m };
  }

  /** Partie qui change vraiment entre le mot et sa correction (« ils est » → « il est » : seulement le « s »). */
  function diff(word, value) {
    let a = 0; while (a < word.length && a < value.length && word[a] === value[a]) a++;
    let b = 0; while (b < word.length - a && b < value.length - a && word[word.length - 1 - b] === value[value.length - 1 - b]) b++;
    return { from: a, to: word.length - b, text: value.slice(a, value.length - b) };
  }

  function replace(m, value) {
    const el = field;
    closePop();
    el.focus();
    // Remplacer le moins possible : Chrome, en remplaçant une sélection qui touche un élément voisin (gras, lien),
    // avale l'espace et déplace le texte dans cet élément.
    const d = diff(m.word, value);
    const insert = () => (d.text ? document.execCommand('insertText', false, d.text) : document.execCommand('delete'));
    if (el.tagName === 'TEXTAREA') {
      if (el.value.slice(m.offset, m.offset + m.length) !== m.word) { check(0); return; }
      el.setSelectionRange(m.offset + d.from, m.offset + d.to);
      // execCommand garde l'annulation (Ctrl+Z) et prévient les frameworks ; setRangeText en secours.
      if (!insert()) {
        el.setRangeText(d.text, m.offset + d.from, m.offset + d.to, 'end');
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: d.text }));
      }
    } else {
      const full = domRange(m);
      const a = full && point(m.offset + d.from, false); const b = full && point(m.offset + d.to, true);
      if (!a || !b) { check(0); return; }
      const r = document.createRange(); r.setStart(a.node, a.offset); r.setEnd(b.node, b.offset);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      if (!insert()) { r.deleteContents(); if (d.text) r.insertNode(document.createTextNode(d.text)); el.dispatchEvent(new InputEvent('input', { bubbles: true })); }
    }
    // Les fautes suivantes se décalent : on retire celle-ci et on revérifie.
    const delta = value.length - m.length;
    matches = matches.filter((x) => x !== m).map((x) => (x.offset > m.offset ? { ...x, offset: x.offset + delta } : x));
    checked = '';
    if (el.tagName !== 'TEXTAREA') segs = extract(el).segs;
    paint();
    check();
  }

  // ---------- Événements ----------

  document.addEventListener('focusin', (e) => {
    if (!conf) return;
    const el = target(e.composedPath()[0]);
    if (el) attach(el);
  }, true);
  document.addEventListener('input', (e) => {
    if (!conf || !field) return;
    const el = e.composedPath()[0];
    if (el !== field && !field.contains(el)) return;
    // Pendant la frappe, les soulignements ne correspondent plus au texte : on les cache jusqu'à la vérification.
    if (readText().text !== checked) { layer?.replaceChildren(); closePop(); }
    check();
  }, true);
  // Clic sur un mot souligné : sa bulle de correction.
  document.addEventListener('click', (e) => {
    if (!conf || !field || e.composedPath().includes(host)) return;
    const el = e.composedPath()[0];
    if (el !== field && !field.contains(el)) { closePop(); return; }
    const hit = visible().find((m) => rectsOf(m).some((r) => e.clientX >= r.left - 1 && e.clientX <= r.right + 1 && e.clientY >= r.top - 2 && e.clientY <= r.bottom + 3));
    if (hit) openPop(hit); else closePop();
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop) { closePop(); e.stopPropagation(); } }, true);
  document.addEventListener('scroll', () => { if (field) { closePop(); schedulePaint(); } }, { capture: true, passive: true });
  addEventListener('resize', () => { if (field) schedulePaint(); });
})();
