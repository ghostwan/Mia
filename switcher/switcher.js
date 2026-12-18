// Contenu du sélecteur d'onglets, affiché dans un cadre par content/switcher.js (le clavier reste dans la page).
// Il demande au script de la page de confirmer le jeton avant d'afficher quoi que ce soit : une page qui
// chargerait ce cadre d'elle-même n'obtient rien.
const [token, ...flags] = location.hash.slice(1).split('&');
const back = flags.includes('back');
const grid = document.getElementById('grid');
let self = null;
let tabs = [];
let sel = 0;

const host = (u) => { try { const x = new URL(u); return x.protocol === 'chrome-extension:' ? 'Mia' : x.protocol === 'chrome:' ? 'Chrome' : x.hostname.replace(/^www\./, ''); } catch { return ''; } };
const toPage = (type) => chrome.tabs.sendMessage(self.id, { type, token }, { frameId: 0 }).catch(() => {});

function img(src, className) {
  if (!/^(https?|data):/.test(src || '')) return null;
  const i = document.createElement('img');
  i.src = src; i.alt = ''; if (className) i.className = className;
  i.addEventListener('error', () => i.remove());
  return i;
}

function render() {
  const cols = Math.max(1, Math.min(4, tabs.length, Math.floor((innerWidth - 80) / 212)));
  grid.style.setProperty('--cols', cols);
  if (!tabs.length) { grid.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Aucun autre onglet.' })); return; }
  grid.replaceChildren(...tabs.map((t, i) => {
    const card = document.createElement('div');
    card.className = `card${i === sel ? ' sel' : ''}`;
    card.setAttribute('role', 'option');
    card.setAttribute('aria-selected', i === sel);
    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    thumb.append(img(t.thumb, 'shot') || img(t.favIconUrl, 'big') || '');
    const row = document.createElement('div');
    row.className = 'row';
    row.append(img(t.favIconUrl) || Object.assign(document.createElement('span'), { className: 'dot' }),
      Object.assign(document.createElement('span'), { className: 'title', textContent: t.title }));
    card.append(thumb, row, Object.assign(document.createElement('div'), { className: 'site', textContent: host(t.url) }));
    // Survol : désigne la carte (relâcher la touche la choisit) ; clic : bascule tout de suite.
    card.addEventListener('mouseenter', () => select(i));
    card.addEventListener('click', () => { sel = i; commit(); });
    return card;
  }));
  grid.children[sel]?.scrollIntoView({ block: 'nearest' });
}

function select(i) {
  if (i === sel) return;
  grid.children[sel]?.classList.remove('sel');
  sel = i;
  grid.children[sel]?.classList.add('sel');
  grid.children[sel]?.scrollIntoView({ block: 'nearest' });
}

async function commit() {
  const t = tabs[sel];
  // La bascule d'abord : fermer le sélecteur retire ce cadre, et avec lui ce script.
  if (t && t.id !== self.id) await chrome.runtime.sendMessage({ type: 'mia:switcher-go', tabId: t.id }).catch(() => {});
  toPage('mia:switcher-close');
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type !== 'mia:switcher-key' || msg.token !== token) return;
  if (msg.action === 'next' || msg.action === 'prev') {
    select((sel + (msg.action === 'next' ? 1 : -1) + tabs.length) % Math.max(1, tabs.length));
  }
  if (msg.action === 'commit') commit();
  if (msg.action === 'cancel') toPage('mia:switcher-close');
});
document.getElementById('backdrop').addEventListener('click', () => toPage('mia:switcher-close'));

(async () => {
  self = await chrome.tabs.getCurrent();
  const ok = self && await chrome.tabs.sendMessage(self.id, { type: 'mia:switcher?', token }, { frameId: 0 }).then((r) => r?.ok, () => false);
  if (!ok) return;
  tabs = await chrome.runtime.sendMessage({ type: 'mia:switcher-list' }).catch(() => []) || [];
  // Premier appui : l'onglet précédent (le premier de la liste est l'onglet affiché) ; avec Maj : le plus ancien.
  sel = tabs.length > 1 ? (back ? tabs.length - 1 : 1) : 0;
  render();
  toPage('mia:switcher-ready');
})();
addEventListener('resize', render);
