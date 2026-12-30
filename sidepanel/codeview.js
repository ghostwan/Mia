// Changements de code proposés par Mia (lib/code.js) : différence en couleurs, carte Appliquer / Discuter / Refuser, et propositions
// gardées sous la réponse, repliées, avec ce qu'elles sont devenues.
import { highlightCode } from '../lib/highlight.js';
import { readPatch, patchCounts, statusText } from '../lib/code.js';
import { icon } from './icons.js';

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };
const SIGNS = { '-': '−', '+': '+', ' ': '' };
const NAMES = { '-': 'retiré', '+': 'ajouté' };

/** Différence, une ligne par rangée : numéro, signe, code. Les lignes longues passent à la ligne (panneau étroit). */
export function patchNode(patch, path) {
  const lang = String(path).split('/').pop().split('.').pop();
  return el('div', { className: 'patch', role: 'group', ariaLabel: `Différence de ${path}` }, ...readPatch(patch).map((r) => {
    if (r.kind === '@') return el('div', { className: 'p-gap', ariaHidden: 'true', textContent: '⋯' });
    if (r.kind === '…') return el('div', { className: 'p-gap', textContent: r.text });
    const code = el('code'); code.innerHTML = highlightCode(r.text, lang) || ' ';
    const row = el('div', { className: `p-row${r.kind === '+' ? ' add' : r.kind === '-' ? ' del' : ''}` }, el('span', { className: 'p-no', textContent: r.no }), el('span', { className: 'p-sign', textContent: SIGNS[r.kind] }), code);
    if (NAMES[r.kind]) row.title = NAMES[r.kind];
    return row;
  }));
}

function counts(patch) {
  const { added, removed } = patchCounts(patch);
  return el('span', { className: 'p-counts' }, el('span', { className: 'add', textContent: `+${added}` }), ' ', el('span', { className: 'del', textContent: `−${removed}` }));
}
const fileName = (path) => el('bdi', { textContent: path });

/** Carte d'une proposition. `done()` : la décision est prise (proposal.decide l'a reçue). */
export function proposalCard(p, done) {
  const refuse = el('button', { type: 'button', textContent: 'Refuser' });
  const talk = el('button', { type: 'button', textContent: 'Discuter' });
  const ok = el('button', { type: 'button', className: 'primary', textContent: p.created ? 'Créer le fichier' : 'Appliquer' });
  const say = el('textarea', { rows: 3, placeholder: 'Votre remarque, question ou contre-proposition', ariaLabel: 'Votre remarque' });
  const back = el('button', { type: 'button', textContent: 'Retour' });
  const send = el('button', { type: 'button', className: 'primary', textContent: 'Envoyer', disabled: true });
  const bar = el('div', { className: 'confirm-bar' }, refuse, talk, ok);
  const reply = el('div', { className: 'p-reply', hidden: true }, say, el('div', { className: 'confirm-bar' }, back, send));
  const decide = (decision, comment) => { p.decide(decision, comment); done(); };
  const discuss = (on) => { reply.hidden = !on; bar.hidden = on; if (on) { say.focus(); reply.scrollIntoView({ block: 'nearest' }); } };
  const submit = () => { if (say.value.trim()) decide('discuss', say.value); };
  ok.addEventListener('click', () => decide('apply'));
  refuse.addEventListener('click', () => decide('refuse'));
  talk.addEventListener('click', () => discuss(true));
  back.addEventListener('click', () => discuss(false));
  say.addEventListener('input', () => { send.disabled = !say.value.trim(); });
  say.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
  send.addEventListener('click', submit);
  return el('div', { className: 'confirm proposal' },
    el('div', { className: 'p-head' }, icon('code'), el('strong', { title: `${p.repo}/${p.path}` }, fileName(p.path)), counts(p.patch)),
    el('div', { className: 'p-repo', textContent: `${p.created ? 'Nouveau fichier' : 'Changement proposé'} · ${p.repo}` }),
    el('p', { textContent: p.why }), patchNode(p.patch, p.path), bar, reply);
}

const opened = new WeakSet();
/** Commande lancée : son résultat, et ses erreurs dépliables. */
function runNode(p) {
  const head = [icon(p.status === 'done' ? 'check' : 'terminal'), el('span', { className: 'p-name' }, fileName(p.title)), el('small', { textContent: statusText(p) })];
  const title = `${p.repo} : ${p.title}`;
  if (!p.text) return el('div', { className: `proposal-kept run ${p.status}`, title }, el('div', { className: 'p-line' }, ...head));
  const box = el('details', { className: `proposal-kept run ${p.status}`, open: opened.has(p) }, el('summary', { title }, ...head), el('div', { className: 'p-body' }, el('pre', { textContent: p.text })));
  box.addEventListener('toggle', () => { if (box.open) opened.add(p); else opened.delete(p); });
  return box;
}
/** Propositions d'une réponse ; pendant qu'elle s'écrit, celle qui attend est déjà dans sa carte. */
export const proposalNodes = (msg, streaming) => (msg.code || []).filter((p) => !streaming || p.status !== 'wait').map((p) => {
  if (p.kind === 'run') return runNode(p);
  const box = el('details', { className: `proposal-kept ${p.status}`, open: opened.has(p) },
    el('summary', { title: `${p.repo}/${p.path}` }, icon('code'), el('span', { className: 'p-name' }, fileName(p.path)), counts(p.patch), el('small', { textContent: statusText(p) })),
    el('div', { className: 'p-body' }, el('p', { textContent: p.why }), ...(p.comment ? [el('p', { className: 'p-comment', textContent: p.status === 'failed' ? p.comment : `Vous : ${p.comment}` })] : []), patchNode(p.patch, p.path)));
  box.addEventListener('toggle', () => { if (box.open) opened.add(p); else opened.delete(p); });
  return box;
});
