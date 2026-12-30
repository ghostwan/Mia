// Nouveautés de Mia : CHANGELOG.md (racine de l'extension) affiché version par version, la version installée
// mise en avant.
import { renderMarkdown } from '../lib/markdown.js';
import { versionLabel } from '../lib/config.js';
import { updateState, pendingOf } from '../lib/selfupdate.js';
import { getSettings } from '../lib/storage.js';
import { askPanel } from '../lib/panel.js';
import { changeRequest } from '../lib/changeask.js';
import { icon } from '../sidepanel/icons.js';

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };
const current = chrome.runtime.getManifest().version;
// Build entre deux releases (4ᵉ nombre) : ce qu'il apporte est dans « Prochaine version ».
const build = current.split('.').length > 3;
document.getElementById('current').append(el('span', { className: 'long', textContent: 'Version installée : ' }), versionLabel(current));

/** Découpe le Markdown en versions : [{ title, body }]. */
export function releases(md) {
  return md.split(/^## /m).slice(1).map((block) => {
    const [title, ...rest] = block.split('\n');
    // Les lignes de suite d'une puce (indentées) rejoignent la puce : pas de retour à la ligne forcé.
    return { title: title.trim(), body: rest.join('\n').replace(/\n[ \t]+(?=\S)/g, ' ').trim() };
  });
}

/** La version installée fait-elle partie de ce titre (« 1.31.0 — … » ou « 1.27.0 → 1.27.2 — … ») ? */
const covers = (title, v) => {
  const [a, b] = (title.split(' — ')[0].match(/\d+(\.\d+)+/g) || []);
  if (!b) return a === v;
  const n = (x) => x.split('.').map(Number).reduce((s, p) => s * 1000 + p, 0);
  const pad = (x) => (x.split('.').length < 3 ? `${x}.0` : x);
  return n(pad(a)) <= n(v) && n(v) <= n(pad(b));
};

// ---------- « En savoir plus » : un clic sur une nouveauté ouvre une conversation avec Mia (à l'essai, lib/changeask.js) ----------
let windowId = null;
chrome.windows.getCurrent().then((w) => { windowId = w.id; }, () => {});
const canAsk = getSettings().then((s) => !!s.experimental?.changeAsk, () => false);
let guide = null; // lu une fois, au premier clic
const readGuide = () => (guide ||= fetch(chrome.runtime.getURL('docs/GUIDE.md')).then((r) => r.text()).catch(() => ''));

/** Rend cliquables les nouveautés d'une section (puces de premier niveau). */
async function askable(box, version, coming = false) {
  if (!await canAsk) return;
  for (const li of box.querySelectorAll(':scope > ul > li')) {
    const change = li.textContent.trim();
    // Le panneau s'ouvre avant tout await, dans le geste de l'utilisateur ; la question le rejoint une fois le guide lu.
    const ask = () => askPanel(windowId, readGuide().then((md) => changeRequest({ change, version, guide: md, coming })));
    const button = el('button', { type: 'button', className: 'ask', title: 'Demander à Mia ce que ça change', ariaLabel: `Demander à Mia : ${change}` }, icon('chat'));
    button.addEventListener('click', (e) => { e.stopPropagation(); ask(); });
    li.classList.add('askable');
    li.append(button);
    // Toute la ligne se clique, sauf un lien ou un passage que l'on sélectionne.
    li.addEventListener('click', (e) => { if (!e.target.closest('a') && getSelection().isCollapsed) ask(); });
  }
}

const log = document.getElementById('log');
try {
  const md = await (await fetch(chrome.runtime.getURL('CHANGELOG.md'))).text();
  const list = releases(md);
  const next = build && list.find((r) => /^Prochaine version/.test(r.title));
  const base = current.split('.').slice(0, 3).join('.');
  log.replaceChildren(...list.map(({ title, body }) => {
    const now = next ? next.title === title : covers(title, base);
    const card = el('section', { className: `release${now ? ' now' : ''}` },
      el('h2', { textContent: title }, ...(now ? [el('span', { className: 'pill', textContent: 'installée' })] : [])));
    card.insertAdjacentHTML('beforeend', renderMarkdown(body));
    askable(card, title);
    return card;
  }));
} catch (e) {
  log.replaceChildren(el('p', { className: 'muted', textContent: `Nouveautés illisibles : ${e.message}` }));
}

// ---------- Mise à jour depuis le dépôt (mode développement, lib/selfupdate.js) ----------
// Prête : ce qu'elle apporte, et le bouton qui l'applique. Faite : ce qu'il y a à tester.
async function renderUpdate() {
  const box = document.getElementById('update');
  const s = await updateState();
  const ready = pendingOf(s, current);
  const done = !ready && s.last?.to === current ? s.last : null;
  const blocked = !ready && s.state === 'blocked';
  box.hidden = !ready && !done && !blocked;
  if (box.hidden) return;
  const it = ready || done || s;
  const parts = [el('h2', { textContent: ready ? `Mise à jour prête : ${versionLabel(it.to)}` : done ? 'À tester dans cette version' : 'Mise à jour en attente' })];
  if (s.message) parts.push(el('p', { className: 'why', textContent: s.message }));
  if (ready) {
    const go = el('button', { type: 'button', className: 'go', textContent: 'Mettre à jour et recharger' });
    go.addEventListener('click', async () => {
      go.disabled = true; go.textContent = 'Mise à jour en cours…';
      await chrome.runtime.sendMessage({ type: 'mia:self-update', op: 'apply' }).catch(() => {});
      renderUpdate();
    });
    parts.push(el('div', { className: 'row' }, go, el('span', { className: 'muted', textContent: 'Vos onglets de Mia se rouvriront au même endroit.' })));
  }
  if (it.notes?.length) { const list = el('div', { className: 'notes' }); list.innerHTML = renderMarkdown(it.notes.map((n) => `- ${n}`).join('\n')); askable(list, versionLabel(it.to), !!ready); parts.push(list); }
  if (it.commits?.length) {
    parts.push(el('details', { open: !it.notes?.length }, el('summary', { textContent: `${it.commits.length} commit${it.commits.length > 1 ? 's' : ''}` }), el('ul', {}, ...it.commits.map((c) => el('li', { textContent: c })))));
  }
  box.replaceChildren(...parts);
}
renderUpdate();
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.selfUpdate) renderUpdate(); });
