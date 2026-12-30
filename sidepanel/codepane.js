// Développer avec Mia, page large : en pleine page, la conversation à gauche et le code à droite. Le volet montre la carte qui attend
// (changement, commit), puis tous les changements et commandes de la conversation, et la fiche des dépôts ouverts. Dans un panneau
// étroit, rien ne change : cartes et propositions restent dans le fil.
import { codeOn, openRepos } from '../lib/code.js';
import { notesOf, addNote, editNote, removeNote } from '../lib/reponotes.js';
import { proposalNodes } from './codeview.js';
import { mountLogs } from './logview.js';
import { icon } from './icons.js';

/** `ctx` : { el, pane, button, full(), settings(), conv(), nodes (options de proposalNodes), ask(question, fichier), redraw(), banner(text) }. */
export function mountCodePane(ctx) {
  const { el, pane, button } = ctx; const wide = matchMedia('(min-width: 1000px)');
  const closed = new Set(); const forced = new Set(); // conversations dont le volet a été fermé, ou ouvert, à la main
  let tab = 'changes'; let sig = ''; let shown = ''; let repos = []; let reposOf = ''; let editing = ''; let focusId = '';

  const logs = mountLogs({ el, repos: () => reposFor(ctx.conv()), ask: ctx.ask, banner: ctx.banner });
  // Bord gauche à glisser : largeur gardée en part de la fenêtre, propre à cet ordinateur (elle dépend de l'écran). Double-clic : par défaut.
  const RATIO = 'codePaneRatio'; const DEFAULT = 0.52; let ratio = DEFAULT; const CHAT_MIN = 380; const PANE_MIN = 380;
  const edge = el('div', { className: 'cp-edge', role: 'separator', tabIndex: 0, title: 'Glisser pour changer la largeur (double-clic : par défaut)', ariaLabel: 'Largeur du volet du code', ariaOrientation: 'vertical' });
  const size = (r) => { const w = innerWidth; ratio = Math.min((w - CHAT_MIN) / w, Math.max(PANE_MIN / w, r)); document.body.style.setProperty('--code-w', `${Math.round(ratio * w)}px`); edge.setAttribute('aria-valuenow', String(Math.round(ratio * 100))); };
  const keep = () => chrome.storage.local.set({ [RATIO]: ratio }).catch(() => {});
  let chosen = DEFAULT; chrome.storage.local.get(RATIO).then((s) => { chosen = Number(s[RATIO]) || DEFAULT; size(chosen); }, () => {}); size(DEFAULT); addEventListener('resize', () => size(chosen));
  const set = (r) => { size(r); chosen = ratio; };
  edge.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); edge.setPointerCapture(e.pointerId); edge.classList.add('on'); });
  edge.addEventListener('pointermove', (e) => { if (edge.hasPointerCapture(e.pointerId)) set((innerWidth - e.clientX) / innerWidth); });
  for (const end of ['pointerup', 'pointercancel']) edge.addEventListener(end, () => { if (edge.classList.contains('on')) { edge.classList.remove('on'); keep(); } });
  edge.addEventListener('dblclick', () => { set(DEFAULT); keep(); });
  edge.addEventListener('keydown', (e) => { const by = { ArrowLeft: 0.03, ArrowRight: -0.03 }[e.key]; if (by) { e.preventDefault(); set(ratio + by); keep(); } });
  const able = () => ctx.full() && wide.matches && codeOn(ctx.settings());
  const entries = (conv) => [...(conv?.messages || []), ...(conv?.live ? [conv.live] : [])].flatMap((m) => (m.code || []).map((p) => ({ p, m })));
  const pending = (conv) => { const n = conv?.live?.confirmNode; return n?.classList.contains('proposal') ? n : null; };
  const reposFor = (conv) => (reposOf === conv?.id ? repos : []);
  const open = (conv) => able() && !!conv && !closed.has(conv.id) && (forced.has(conv.id) || !!pending(conv) || entries(conv).length > 0);

  async function loadRepos(conv) {
    const list = conv.temp ? conv.tempRepos || [] : await openRepos(conv.id).catch(() => []);
    const next = await Promise.all(list.map(async (r) => ({ ...r, notes: await notesOf(r).catch(() => []) })));
    if (ctx.conv()?.id !== conv.id) return; repos = next; reposOf = conv.id; sig = ''; paint();
  }

  const act = (name, title, run) => { const b = el('button', { type: 'button', className: 'icon', title, ariaLabel: title }, icon(name)); b.addEventListener('click', run); return b; };
  const attempt = async (run) => { try { await run(); } catch (e) { ctx.banner(`Fiche non modifiée : ${e.message}`); } };
  function noteForm(value, save, cancel) {
    const area = el('textarea', { rows: 2, value, maxLength: 600, ariaLabel: 'Note', placeholder: 'Script, version, adresse, piège…' }); const ok = el('button', { type: 'button', className: 'primary', textContent: 'Enregistrer', disabled: !value });
    area.addEventListener('input', () => { ok.disabled = !area.value.trim(); }); const go = () => { if (area.value.trim()) attempt(() => save(area.value)); };
    area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } }); ok.addEventListener('click', go);
    const no = cancel && el('button', { type: 'button', textContent: 'Annuler' }); no?.addEventListener('click', cancel);
    return el('div', { className: 'note-form' }, area, el('div', { className: 'confirm-bar' }, ...(no ? [no] : []), ok));
  }
  const sheet = (list) => (list.length ? list.map((r) => el('section', { className: 'repo-sheet' }, el('h3', { textContent: r.name, title: r.dir }),
    ...(r.notes.length ? [el('ul', {}, ...r.notes.map((n) => el('li', {}, ...(editing === n.id
      ? [noteForm(n.text, async (t) => { editing = ''; await editNote(n.id, t); }, () => { editing = ''; sig = ''; paint(); })]
      : [el('span', { textContent: n.text }), act('pen', 'Corriger cette note', () => { editing = n.id; sig = ''; paint(); }), act('trash', 'Retirer cette note', () => attempt(() => removeNote(n.id)))]))))]
      : [el('p', { className: 'muted', textContent: 'Rien encore. Mia y note ce qui a coûté du temps à trouver : la fois suivante, elle le sait.' })]),
    noteForm('', (t) => addNote(r, t)))) : [el('p', { className: 'muted', textContent: 'Aucun dépôt ouvert dans cette conversation.' })]);

  function paint() {
    const conv = ctx.conv(); const has = able() && (reposFor(conv).length > 0 || entries(conv).length > 0);
    if (able() && conv && reposOf !== conv.id && shown !== conv.id) { shown = conv.id; loadRepos(conv); }
    button.hidden = !has; const on = open(conv); button.setAttribute('aria-pressed', String(on)); pane.hidden = !on; document.body.classList.toggle('with-code', on);
    if (tab === 'logs' && !reposFor(conv).length) tab = 'changes';
    logs.show(on && tab === 'logs', conv?.id);
    if (!on) { sig = ''; return; }
    const list = entries(conv); const card = pending(conv); const sheets = reposFor(conv);
    const next = JSON.stringify([conv.id, tab, editing, list.map(({ p }) => [p.id, p.status, p.label]), sheets.map((r) => [r.name, r.notes.map((n) => [n.id, n.updatedAt])]), focusId]) + (card ? 'carte' : '');
    if (next === sig && (!card || pane.contains(card))) return; sig = next;
    const pick = (id, text) => { const b = el('button', { type: 'button', role: 'tab', textContent: text }); b.setAttribute('aria-selected', String(tab === id)); b.addEventListener('click', () => { tab = id; focusId = ''; paint(); }); return b; };
    const count = sheets.reduce((n, r) => n + r.notes.length, 0);
    const head = el('div', { className: 'cp-head' }, el('div', { className: 'cp-tabs', role: 'tablist' }, pick('changes', 'Changements'), ...(sheets.length ? [pick('logs', 'Journaux')] : []), pick('sheet', `Fiche${count ? ` (${count})` : ''}`)), act('x', 'Fermer le volet du code', () => toggle(false)));
    const body = el('div', { className: 'cp-body' });
    if (card) body.append(card); // la carte qui attend, toujours en tête, quel que soit l'onglet
    if (tab === 'logs') { body.classList.add('with-logs'); body.append(logs.node); } else if (tab === 'sheet') body.append(...sheet(sheets));
    else {
      const nodes = list.toReversed().flatMap(({ p, m }) => { const [n] = proposalNodes({ code: [p] }, m === conv.live, ctx.nodes()); if (n) n.dataset.code = p.id; return n ? [n] : []; });
      const wanted = nodes.find((n) => n.dataset.code === focusId) || (!card && nodes.find((n) => n.tagName === 'DETAILS')); if (wanted?.tagName === 'DETAILS') wanted.open = true;
      body.append(...nodes); if (!nodes.length && !card) body.append(el('p', { className: 'muted', textContent: 'Les changements proposés et les commandes lancées s’affichent ici.' }));
      if (focusId) queueMicrotask(() => wanted?.scrollIntoView({ block: 'nearest' }));
    }
    pane.replaceChildren(edge, head, body); if (tab === 'logs') logs.node.querySelector('.log-lines').scrollTop = 1e9;
  }
  function toggle(on) { const id = ctx.conv()?.id; if (!id) return; (on ? closed : forced).delete(id); (on ? forced : closed).add(id); if (on && !entries(ctx.conv()).length && !pending(ctx.conv())) tab = 'sheet'; ctx.redraw(); }
  button.addEventListener('click', () => toggle(pane.hidden));
  wide.addEventListener('change', () => { if (ctx.full()) ctx.redraw(); });
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes.codeRepos || changes.repoNotes) && able() && ctx.conv()) loadRepos(ctx.conv()); });

  return {
    paint, able,
    /** La carte de cette réponse s'affiche-t-elle dans le volet plutôt que dans le fil ? */
    takes: (conv, node) => !!node?.classList.contains('proposal') && able() && !closed.has(conv?.id),
    /** Une ligne du fil cliquée : son détail dans le volet. Faux sans volet possible. */
    focus(id) { if (!able()) return false; tab = 'changes'; focusId = id; closed.delete(ctx.conv()?.id); sig = ''; if (pane.hidden) ctx.redraw(); else paint(); return true; },
  };
}
