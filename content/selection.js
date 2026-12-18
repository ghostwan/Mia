// Bulle de sélection : actions rapides sur le texte sélectionné, avec remplacement
// direct dans les champs éditables. Isolée dans un shadow DOM pour ne pas subir le CSS des pages.
(() => {
  if (window.__miaSelection) return;
  window.__miaSelection = true;

  const ACTIONS = [
    { id: 'expliquer', label: '💡 Expliquer' },
    { id: 'resumer', label: '📝 Résumer' },
    { id: 'traduire', label: '🌍 Traduire' },
    { id: 'reformuler', label: '✍️ Reformuler', rewrite: true },
    { id: 'corriger', label: '✅ Corriger', rewrite: true },
    { id: 'raccourcir', label: '✂️ Raccourcir', rewrite: true },
  ];

  let enabled = true;
  let host; let root; let ui;
  let current = null; // { text, field, start, end, range, x, y }
  let port = null;
  let lastSent = '';

  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };

  chrome.storage.local.get('settings').then(({ settings }) => { enabled = settings?.selectionBubble !== false; });
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings) {
      enabled = changes.settings.newValue?.selectionBubble !== false;
      if (!enabled) hide();
    }
  });

  function readSelection() {
    const el = document.activeElement;
    if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|url|email|)$/.test(el.type)))) {
      const { selectionStart: s, selectionEnd: e } = el;
      if (s != null && e > s) return { text: el.value.slice(s, e), field: el, start: s, end: e };
      return null;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const text = sel.toString();
    if (!text.trim()) return null;
    const range = sel.getRangeAt(0).cloneRange();
    const node = range.commonAncestorContainer;
    const elem = node.nodeType === 1 ? node : node.parentElement;
    return { text, range, editable: !!elem?.isContentEditable };
  }

  function ensureUi() {
    if (host) return;
    host = document.createElement('mia-selection');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;';
    root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      #ui{font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1c1b22}
      .box{position:fixed;background:#fff;border:1px solid #d9d6e3;border-radius:10px;box-shadow:0 6px 24px rgba(20,10,60,.18)}
      .bubble{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;cursor:pointer;font-size:15px;color:#6d3df5;padding:0}
      .bubble:hover{background:#f3effe}
      .menu{padding:4px;display:flex;flex-direction:column;min-width:170px}
      button{font:inherit;color:inherit;background:none;border:0;text-align:left;padding:6px 10px;border-radius:6px;cursor:pointer}
      button:hover{background:#f3effe}
      .sep{height:1px;background:#ebe8f2;margin:4px 0}
      .card{width:360px;max-width:calc(100vw - 24px);display:flex;flex-direction:column}
      .out{padding:12px 14px;max-height:260px;overflow:auto;white-space:pre-wrap;word-break:break-word}
      .out.err{color:#b3261e}
      .bar{display:flex;gap:4px;padding:6px;border-top:1px solid #ebe8f2;justify-content:flex-end}
      .bar button{padding:5px 10px;border:1px solid #d9d6e3}
      .bar .primary{background:#6d3df5;border-color:#6d3df5;color:#fff}
      .bar .primary:hover{background:#5a2de0}
      .bar button[disabled]{opacity:.5;cursor:default}
      @media (prefers-color-scheme:dark){
        #ui{color:#ece9f5}.box{background:#24222c;border-color:#3b3847}
        button:hover,.bubble:hover{background:#34304a}.sep{background:#3b3847}
        .bar{border-color:#3b3847}.bar button{border-color:#4a4658}.bubble{color:#b79cff}
      }
    </style><div id="ui"></div>`;
    ui = root.getElementById('ui');
    // Évite que cliquer dans la bulle fasse perdre la sélection de la page.
    host.addEventListener('mousedown', (e) => e.preventDefault());
    document.documentElement.appendChild(host);
  }

  function place(box) {
    const w = box.offsetWidth; const h = box.offsetHeight;
    const x = Math.min(Math.max(8, current.x), innerWidth - w - 8);
    let y = current.y + 8;
    if (y + h > innerHeight - 8) y = Math.max(8, current.y - h - 28);
    box.style.left = `${x}px`; box.style.top = `${y}px`;
  }

  function hide() {
    port?.disconnect(); port = null;
    if (ui) ui.replaceChildren();
    current = null;
  }

  function showBubble() {
    ensureUi();
    const b = document.createElement('button');
    b.className = 'box bubble'; b.title = 'Mia'; b.textContent = '✦';
    b.addEventListener('click', showMenu);
    ui.replaceChildren(b);
    place(b);
  }

  function showMenu() {
    const menu = document.createElement('div');
    menu.className = 'box menu';
    for (const a of ACTIONS) {
      const btn = document.createElement('button');
      btn.textContent = a.label;
      btn.addEventListener('click', () => run(a));
      menu.appendChild(btn);
    }
    menu.appendChild(Object.assign(document.createElement('div'), { className: 'sep' }));
    const ask = document.createElement('button');
    ask.textContent = '✦ Demander à Mia…';
    ask.addEventListener('click', () => { openChat({ selection: current.text, autoSend: false }); hide(); });
    menu.appendChild(ask);
    ui.replaceChildren(menu);
    place(menu);
  }

  function openChat(pending) {
    if (alive()) chrome.runtime.sendMessage({ type: 'mia:open', pending }).catch(() => {});
  }

  function run(action) {
    const target = current;
    const card = document.createElement('div');
    card.className = 'box card';
    const out = Object.assign(document.createElement('div'), { className: 'out', textContent: '…' });
    const bar = Object.assign(document.createElement('div'), { className: 'bar' });
    const mk = (label, fn, cls = '') => {
      const b = Object.assign(document.createElement('button'), { textContent: label, className: cls });
      b.addEventListener('click', fn); bar.appendChild(b); return b;
    };
    let result = '';
    mk('Fermer', hide);
    mk('Ouvrir dans le chat', () => { openChat({ text: `/${action.id}`, selection: target.text, autoSend: true }); hide(); });
    const copy = mk('Copier', () => { navigator.clipboard.writeText(result); copy.textContent = 'Copié ✓'; });
    const canReplace = action.rewrite && (target.field || target.editable);
    const replace = canReplace ? mk('Remplacer', () => { replaceSelection(target, result); hide(); }, 'primary') : null;
    copy.disabled = true; if (replace) replace.disabled = true;
    card.append(out, bar);
    ui.replaceChildren(card);
    place(card);

    if (!alive()) { out.textContent = "L'extension a été mise à jour : rechargez la page."; out.classList.add('err'); return; }
    port = chrome.runtime.connect({ name: 'mia-inline' });
    port.onMessage.addListener((m) => {
      if (m.text != null) { result = m.text; out.textContent = result; out.scrollTop = out.scrollHeight; }
      if (m.error) { out.textContent = m.error; out.classList.add('err'); }
      if (m.done) { copy.disabled = false; if (replace) replace.disabled = false; }
      place(card);
    });
    port.postMessage({ action: action.id, text: target.text });
  }

  function replaceSelection(target, text) {
    if (target.field) {
      const el = target.field;
      el.focus();
      el.setSelectionRange(target.start, target.end);
      // execCommand conserve l'annulation (Ctrl+Z) et prévient les frameworks ; setRangeText en secours.
      if (!document.execCommand('insertText', false, text)) {
        el.setRangeText(text, target.start, target.end, 'end');
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      }
    } else if (target.range) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(target.range);
      if (!document.execCommand('insertText', false, text)) {
        target.range.deleteContents();
        target.range.insertNode(document.createTextNode(text));
      }
    }
  }

  function notifyPanel(text) {
    if (text === lastSent || !alive()) return;
    lastSent = text;
    chrome.runtime.sendMessage({ type: 'mia:selection', text: text.slice(0, 20000) }).catch(() => {});
  }

  let timer;
  function onSelectionSettled(e) {
    if (e && host && e.composedPath().includes(host)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const sel = readSelection();
      notifyPanel(sel?.text.trim() || '');
      if (ui?.querySelector('.card, .menu')) return; // une action est en cours
      if (!sel || sel.text.trim().length < 3 || !enabled) { if (ui) ui.replaceChildren(); current = null; return; }
      let x; let y;
      if (sel.range) {
        const rects = sel.range.getClientRects();
        const r = rects[rects.length - 1] || sel.range.getBoundingClientRect();
        x = r.right; y = r.bottom;
      } else {
        const r = sel.field.getBoundingClientRect();
        x = e?.clientX ?? r.left + 20; y = e?.clientY ?? r.top + 20;
      }
      current = { ...sel, x, y };
      showBubble();
    }, 180);
  }

  document.addEventListener('mouseup', onSelectionSettled, true);
  document.addEventListener('keyup', (e) => { if (e.shiftKey || e.key === 'Shift' || (e.key === 'a' && (e.ctrlKey || e.metaKey))) onSelectionSettled(); }, true);
  document.addEventListener('mousedown', (e) => { if (host && !e.composedPath().includes(host)) hide(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); }, true);
  document.addEventListener('scroll', () => { if (ui?.querySelector('.bubble')) ui.replaceChildren(); }, { capture: true, passive: true });
})();
