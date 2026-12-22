// Contenu de la barre d'onglets rétractable. Page de l'extension affichée dans un cadre par content/tabbar.js.
const $ = (id) => document.getElementById(id);
const filter = $('filter');
let self = null;   // l'onglet qui héberge ce cadre
let tabs = [];
let cursor = 0;    // ligne désignée au clavier

const norm = (s) => (s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const hideBar = () => chrome.tabs.sendMessage(self.id, { type: 'mia:tabbar-hide' }, { frameId: 0 }).catch(() => {});

function favicon(tab) {
  if (!tab.favIconUrl || !(/^(https?|data):/.test(tab.favIconUrl) || tab.favIconUrl.startsWith(chrome.runtime.getURL('icons/onglets/')))) { const s = document.createElement('span'); s.className = 'fav'; return s; }
  const img = document.createElement('img');
  img.className = 'fav'; img.src = tab.favIconUrl; img.alt = '';
  img.addEventListener('error', () => { const s = document.createElement('span'); s.className = 'fav'; img.replaceWith(s); });
  return img;
}
function act(label, title, run) {
  const b = document.createElement('button');
  b.textContent = label; b.title = title;
  b.addEventListener('click', (e) => { e.stopPropagation(); run(); });
  return b;
}
const go = async (tab) => { await hideBar(); chrome.tabs.update(tab.id, { active: true }); };

function visible() {
  const words = norm(filter.value).split(/\s+/).filter(Boolean);
  return tabs.filter((t) => words.every((w) => norm(`${t.title} ${t.url}`).includes(w)));
}

function render() {
  const list = visible();
  const searching = !!filter.value.trim();
  // Les onglets épinglés font office de favoris : une grille d'icônes, hors recherche.
  const pinned = searching ? [] : list.filter((t) => t.pinned);
  const rows = searching ? list : list.filter((t) => !t.pinned);
  cursor = Math.max(0, Math.min(cursor, rows.length - 1));
  $('pinned').replaceChildren(...pinned.map((t) => {
    const b = document.createElement('button');
    b.title = `${t.title}\nClic droit : désépingler`; b.classList.toggle('active', t.active); b.append(favicon(t));
    b.addEventListener('click', () => go(t));
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); chrome.tabs.update(t.id, { pinned: false }); });
    return b;
  }));
  $('tabs').replaceChildren(...(rows.length ? rows.map((t, i) => {
    const row = document.createElement('div');
    row.className = 'tab'; row.title = `${t.title}\n${t.url}`;
    row.classList.toggle('active', t.active); row.classList.toggle('cursor', searching && i === cursor);
    const title = document.createElement('span'); title.className = 'title'; title.textContent = t.title || t.url;
    const acts = document.createElement('span'); acts.className = 'acts';
    acts.append(act('📌', t.pinned ? 'Désépingler' : 'Épingler (favori)', () => chrome.tabs.update(t.id, { pinned: !t.pinned })), act('✕', 'Fermer', () => chrome.tabs.remove(t.id)));
    row.append(favicon(t), title);
    if (t.audible) { const s = document.createElement('span'); s.className = 'sound'; s.textContent = '🔊'; row.append(s); }
    row.append(acts);
    row.addEventListener('click', () => go(t));
    row.addEventListener('auxclick', (e) => { if (e.button === 1) chrome.tabs.remove(t.id); });
    return row;
  }) : [Object.assign(document.createElement('p'), { className: 'none', textContent: searching ? 'Aucun onglet ne correspond. Entrée : chercher sur le web.' : 'Aucun autre onglet.' })]));
  $('count').textContent = `${tabs.length} onglet${tabs.length > 1 ? 's' : ''}`;
  $('tabs').querySelector('.cursor')?.scrollIntoView({ block: 'nearest' });
}

let pending = 0;
function refresh() {
  // Les événements d'onglets arrivent en rafale : une seule relecture.
  clearTimeout(pending);
  pending = setTimeout(async () => { tabs = await chrome.tabs.query({ windowId: self.windowId }); render(); }, 60);
}

filter.addEventListener('input', () => { cursor = 0; render(); });
filter.addEventListener('keydown', (e) => {
  const rows = filter.value.trim() ? visible() : visible().filter((t) => !t.pinned);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cursor = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % (rows.length || 1); render(); }
  if (e.key === 'Enter' && filter.value.trim()) {
    if (rows[cursor]) go(rows[cursor]);
    else { hideBar(); chrome.search.query({ text: filter.value.trim(), disposition: 'NEW_TAB' }); }
    filter.value = '';
  }
  if (e.key === 'Escape') { filter.value = ''; render(); hideBar(); }
});
$('new').addEventListener('click', () => chrome.tabs.create({ windowId: self.windowId }));
$('mia').addEventListener('click', async () => { await hideBar(); chrome.runtime.sendMessage({ type: 'mia:open', pending: {} }); });

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === 'mia:tabbar-focus' && sender.tab?.id === self?.id) { filter.focus(); filter.select(); }
});

(async () => {
  self = await chrome.tabs.getCurrent();
  // Ce cadre ne s'affiche que s'il a été créé par Mia dans cet onglet : une page web qui l'intégrerait n'obtient rien.
  const ok = self && await chrome.tabs.sendMessage(self.id, { type: 'mia:tabbar?', token: location.hash.slice(1).split('&')[0] }, { frameId: 0 }).then((r) => r?.ok === true, () => false);
  if (!ok) { document.body.replaceChildren(); return; }
  for (const ev of ['onCreated', 'onRemoved', 'onUpdated', 'onMoved', 'onActivated', 'onAttached', 'onDetached']) chrome.tabs[ev].addListener(refresh);
  refresh();
  if (location.hash.endsWith('&focus')) filter.focus();
})();
