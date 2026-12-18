// Nouveautés de Mia : CHANGELOG.md (racine de l'extension) affiché version par version, la version installée
// mise en avant.
import { renderMarkdown } from '../lib/markdown.js';
import { versionLabel } from '../lib/config.js';

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };
const current = chrome.runtime.getManifest().version;
// Build entre deux releases (4ᵉ nombre) : ce qu'il apporte est dans « Prochaine version ».
const build = current.split('.').length > 3;
document.getElementById('current').textContent = `Version installée : ${versionLabel(current)}`;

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
    return card;
  }));
} catch (e) {
  log.replaceChildren(el('p', { className: 'muted', textContent: `Nouveautés illisibles : ${e.message}` }));
}
