// Changements de code proposés par Mia (lib/code.js) : différence en couleurs, carte Appliquer / Discuter / Refuser, et propositions
// gardées sous la réponse, repliées, avec ce qu'elles sont devenues.
import { highlightCode } from '../lib/highlight.js';
import { readPatch, patchCounts, statusText } from '../lib/code.js';
import { askStatus } from '../lib/codeask.js';
import { captureNode } from './capture.js';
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

export function counts(patch) {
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

/** Un nom seul (« Mia ») ou « Nom <adresse> », jamais un modèle. L'hôte natif refait ce contrôle. */
export const authorOk = (a) => /^[^<>@\n]{1,80}( <[^<>\s@]+@[^<>\s@]+>)?$/.test(a.trim()) && !/^\s*(claude|claude code|(github )?copilot( cli)?|codex|chatgpt|gpt[\w.-]*|gemini|cursor)\s*(\[bot\])?\s*(<|$)/i.test(a) && !/noreply@anthropic\.com|[<+]copilot@/i.test(a);

const STATES = { A: 'nouveau', D: 'supprimé', U: 'conflit' };
/** Un fichier modifié, dépliable : sa différence. */
export const fileNode = (f, open = false) => el('details', { className: 'proposal-kept', open },
  el('summary', { title: f.path }, icon('code'), el('span', { className: 'p-name' }, fileName(f.path)), counts(f.patch), ...(STATES[f.state] ? [el('small', { textContent: STATES[f.state] })] : [])),
  el('div', { className: 'p-body' }, patchNode(f.patch, f.path)));
/** Carte d'un commit : branche, auteur, message à corriger au besoin, et chaque fichier avec sa différence. */
export function commitCard(c, done) {
  const message = el('textarea', { value: c.message, rows: Math.min(8, c.message.split('\n').length + 1), ariaLabel: 'Message du commit' });
  // Dépôt de Mia : « Mia » par défaut, modifiable et retenu sur cet ordinateur ; jamais le nom d'un modèle.
  const names = `authors-${crypto.randomUUID().slice(0, 8)}`;
  const author = c.self ? el('input', { type: 'text', value: c.author || '', placeholder: 'Mia, ou Nom <adresse@exemple.fr>', spellcheck: false, ariaLabel: 'Auteur du commit' }) : null;
  author?.setAttribute('list', names);
  const { ok, nodes } = choices('Committer', (decision, comment) => { c.decide(decision, { comment, message: message.value, author: author?.value || '' }); done(); });
  const ready = () => { ok.disabled = !message.value.trim() || (!!author && !authorOk(author.value)); };
  message.addEventListener('input', ready); author?.addEventListener('input', ready); ready();
  const files = c.files.map((f) => fileNode(f, c.files.length === 1));
  const fact = (name, value) => el('div', { className: 'p-fact', title: value }, el('span', { textContent: name }), el('b', { textContent: value }));
  const warn = [c.onMain && `« ${c.branch} » est la branche principale : pour une merge request, demandez d’abord une branche.`, c.leaks?.length && `Une clé ou un jeton semble écrit dans ${c.leaks.join(', ')} : à retirer avant de committer.`].filter(Boolean);
  return el('div', { className: 'confirm proposal commit' },
    el('div', { className: 'p-head' }, icon('branch'), el('b', { className: 'p-title', textContent: `Commit dans ${c.repo}` })),
    fact('Branche', c.branch), author ? el('label', {}, 'Au nom de', author, el('datalist', { id: names }, ...(c.authors || []).map((value) => el('option', { value })))) : fact('Auteur', c.author), ...warn.map((text) => el('p', { className: 'p-warn' }, icon('alert'), el('span', { textContent: text }))),
    el('label', {}, 'Message', message), el('div', { className: 'p-files' }, ...files), ...nodes);
}

const opened = new WeakSet();
/** Outil que Mia demande : ce qui lui manque, et le prompt à copier pour l'agent qui la développe. `settle(p, état)` l'enregistre. */
function askNode(p, settle, develop) {
  const copy = el('button', { type: 'button', className: 'primary' }, icon('copy'), el('span', { textContent: 'Copier le prompt' }));
  const drop = el('button', { type: 'button', textContent: p.status === 'dropped' ? 'Reprendre' : 'Écarter' });
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(p.prompt); } catch { copy.querySelector('span').textContent = 'Copie impossible : ouvrez le prompt'; return; }
    if (p.status !== 'copied') settle?.(p, 'copied');
    copy.querySelector('span').textContent = 'Copié'; setTimeout(() => { copy.querySelector('span').textContent = 'Copier le prompt'; }, 1500);
  });
  const build = develop && p.status !== 'building' && el('button', { type: 'button', textContent: 'Développer ici', title: 'Mia modifie son propre code, avec votre modèle et ses jetons' });
  if (build) build.addEventListener('click', () => { settle?.(p, 'building'); develop(p); });
  drop.addEventListener('click', () => settle?.(p, p.status === 'dropped' ? 'asked' : 'dropped'));
  const text = el('details', { className: 'p-prompt', open: opened.has(p) }, el('summary', { textContent: 'Voir le prompt' }), el('pre', { textContent: p.prompt }));
  text.addEventListener('toggle', () => { if (text.open) opened.add(p); else opened.delete(p); });
  return el('div', { className: `proposal-kept ask ${p.status}` },
    el('div', { className: 'p-line', title: p.title }, icon('bulb'), el('span', { className: 'p-name', textContent: `Outil demandé : ${p.title}` }), el('small', { textContent: askStatus(p) })),
    ...(p.status === 'dropped' ? [el('div', { className: 'p-body' }, el('div', { className: 'confirm-bar' }, drop))] : [el('div', { className: 'p-body' }, el('p', { textContent: p.need }),
      ...(p.warn ? [el('p', { className: 'p-warn' }, icon('alert'), el('span', { textContent: `À relire avant de transmettre, le dépôt de Mia est public. ${p.warn}` }))] : []), text, el('div', { className: 'confirm-bar' }, drop, ...(build ? [build] : []), copy))]));
}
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
export const proposalNodes = (msg, streaming, { settle, develop, attach, show, aside = false } = {}) => (msg.code || []).filter((p) => !streaming || p.status !== 'wait').map((p) => {
  // Page large : une ligne du fil ouvre son détail dans le volet du code au lieu de se déplier.
  const node = keptNode(p, settle, develop, attach); const line = show && node.querySelector(':scope > summary, :scope > .p-line');
  line?.addEventListener('click', (e) => { if (show(p.id)) e.preventDefault(); });
  if (aside && node.tagName === 'DETAILS') node.open = false; // déplié dans le volet, pas ici
  return node;
});
function keptNode(p, settle, develop, attach) {
  if (p.kind === 'capture') return captureNode(p, { attach });
  if (p.kind === 'run') return runNode(p);
  if (p.kind === 'note') return el('div', { className: 'proposal-kept run note', title: `${p.repo} : ${p.text}` }, el('div', { className: 'p-line' }, icon('book'), el('span', { className: 'p-name', textContent: p.text }), el('small', { textContent: `${p.title} · ${p.repo}` })));
  if (p.kind === 'ask') return askNode(p, settle, develop);
  const box = el('details', { className: `proposal-kept ${p.status}`, open: opened.has(p) },
    el('summary', { title: `${p.repo}/${p.path}` }, icon('code'), el('span', { className: 'p-name' }, fileName(p.path)), counts(p.patch), el('small', { textContent: statusText(p) })),
    el('div', { className: 'p-body' }, el('p', { textContent: p.why }), ...(p.comment ? [el('p', { className: 'p-comment', textContent: p.status === 'failed' ? p.comment : `Vous : ${p.comment}` })] : []), patchNode(p.patch, p.path)));
  box.addEventListener('toggle', () => { if (box.open) opened.add(p); else opened.delete(p); });
  return box;
}
