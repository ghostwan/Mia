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

/** Refuser, Discuter (avec un champ pour le dire) ou accepter : les boutons d'une carte. */
function choices(label, choose) {
  const refuse = el('button', { type: 'button', textContent: 'Refuser' });
  const talk = el('button', { type: 'button', textContent: 'Discuter' });
  const ok = el('button', { type: 'button', className: 'primary', textContent: label });
  const say = el('textarea', { rows: 3, placeholder: 'Votre remarque, question ou contre-proposition', ariaLabel: 'Votre remarque' });
  const back = el('button', { type: 'button', textContent: 'Retour' });
  const send = el('button', { type: 'button', className: 'primary', textContent: 'Envoyer', disabled: true });
  const bar = el('div', { className: 'confirm-bar' }, refuse, talk, ok);
  const reply = el('div', { className: 'p-reply', hidden: true }, say, el('div', { className: 'confirm-bar' }, back, send));
  const discuss = (on) => { reply.hidden = !on; bar.hidden = on; if (on) { say.focus(); reply.scrollIntoView({ block: 'nearest' }); } };
  const submit = () => { if (say.value.trim()) choose('discuss', say.value); };
  ok.addEventListener('click', () => choose('apply'));
  refuse.addEventListener('click', () => choose('refuse'));
  talk.addEventListener('click', () => discuss(true));
  back.addEventListener('click', () => discuss(false));
  say.addEventListener('input', () => { send.disabled = !say.value.trim(); });
  say.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
  send.addEventListener('click', submit);
  return { ok, nodes: [bar, reply] };
}

/** Carte d'une proposition. `done()` : la décision est prise (proposal.decide l'a reçue). */
export function proposalCard(p, done) {
  const { nodes } = choices(p.created ? 'Créer le fichier' : 'Appliquer', (decision, comment) => { p.decide(decision, comment); done(); });
  return el('div', { className: 'confirm proposal' },
    el('div', { className: 'p-head' }, icon('code'), el('strong', { title: `${p.repo}/${p.path}` }, fileName(p.path)), counts(p.patch)),
    el('div', { className: 'p-repo', textContent: `${p.created ? 'Nouveau fichier' : 'Changement proposé'} · ${p.repo}` }),
    el('p', { textContent: p.why }), patchNode(p.patch, p.path), ...nodes);
}

const STATES = { A: 'nouveau', D: 'supprimé' };
/** Carte d'un commit : branche, auteur, message à corriger au besoin, et chaque fichier avec sa différence. */
export function commitCard(c, done) {
  const message = el('textarea', { value: c.message, rows: Math.min(8, c.message.split('\n').length + 1), ariaLabel: 'Message du commit' });
  const { ok, nodes } = choices('Committer', (decision, comment) => { c.decide(decision, { comment, message: message.value }); done(); });
  message.addEventListener('input', () => { ok.disabled = !message.value.trim(); });
  const files = c.files.map((f) => el('details', { className: 'proposal-kept', open: c.files.length === 1 },
    el('summary', { title: f.path }, icon('code'), el('span', { className: 'p-name' }, fileName(f.path)), counts(f.patch), ...(STATES[f.state] ? [el('small', { textContent: STATES[f.state] })] : [])),
    el('div', { className: 'p-body' }, patchNode(f.patch, f.path))));
  const fact = (name, value) => el('div', { className: 'p-fact', title: value }, el('span', { textContent: name }), el('b', { textContent: value }));
  const warn = [c.onMain && `« ${c.branch} » est la branche principale : pour une merge request, demandez d’abord une branche.`, c.leaks?.length && `Une clé ou un jeton semble écrit dans ${c.leaks.join(', ')} : à retirer avant de committer.`].filter(Boolean);
  return el('div', { className: 'confirm proposal commit' },
    el('div', { className: 'p-head' }, icon('branch'), el('b', { className: 'p-title', textContent: `Commit dans ${c.repo}` })),
    fact('Branche', c.branch), fact('Auteur', c.author), ...warn.map((text) => el('p', { className: 'p-warn' }, icon('alert'), el('span', { textContent: text }))),
    el('label', {}, 'Message', message), el('div', { className: 'p-files' }, ...files), ...nodes);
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
