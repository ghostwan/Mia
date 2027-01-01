// Développer avec Mia, page large : en pleine page, la conversation à gauche et le code à droite. Le volet montre la carte qui attend
// (changement, commit), puis tous les changements et commandes de la conversation, et la fiche des dépôts ouverts. Dans un panneau
// étroit, rien ne change : cartes et propositions restent dans le fil.
import { codeOn, openRepos, host } from '../lib/code.js';
import { notesOf, addNote, editNote, removeNote, repoKey, sheetsElsewhere } from '../lib/reponotes.js';
import { proposalNodes, fileNode, counts } from './codeview.js';
import { mountLogs } from './logview.js';
import { icon } from './icons.js';

/** `ctx` : { el, pane, button, full(), settings(), conv(), nodes (options de proposalNodes), ask(question, fichier), send(texte), redraw(), banner(text) }. */
export function mountCodePane(ctx) {
  const { el, pane, button } = ctx; const wide = matchMedia('(min-width: 1000px)');
  const closed = new Set(); const forced = new Set(); // conversations dont le volet a été fermé, ou ouvert, à la main
  let tab = 'changes'; let sig = ''; let shown = ''; let repos = []; let away = []; let reposOf = ''; let editing = ''; let focusId = '';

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
    const other = await sheetsElsewhere(list, conv.codeAt, entries(conv).filter(({ p }) => p.kind === 'note').map(({ p }) => p)).catch(() => []);
    if (ctx.conv()?.id !== conv.id) return; repos = next; away = other; reposOf = conv.id; sig = ''; paint();
  }

  // ---------- Modifications en cours ----------
  // L'état réel des dépôts ouverts (git diff), relu quand il a pu changer : onglet ouvert, retour sur la fenêtre (après un éditeur), changement
  // appliqué, commande ou commit de Mia, bouton. Pas de relecture en boucle.
  let work = []; let workOf = ''; let workSeen = ''; let workRun = 0; let workBusy = false; const unfolded = new Set();
  async function loadWork(conv) {
    const mine = ++workRun; workBusy = true; const list = reposFor(conv);
    const next = await Promise.all(list.map((r) => host({ op: 'changes', dir: r.dir }).then((c) => ({ ...r, ...c }), (e) => ({ ...r, files: [], error: e.message }))));
    if (mine !== workRun) return; workBusy = false; if (ctx.conv()?.id !== conv.id) return; work = next; workOf = conv.id; sig = ''; paint();
  }
  function workNodes(conv) {
    const now = workOf === conv.id ? work : []; const talk = (text, title, words) => { const b = el('button', { type: 'button', textContent: text, title }); b.addEventListener('click', () => ctx.send(words)); return b; };
    return now.map((r) => {
      const many = now.length > 1 ? ` dans « ${r.name} »` : ''; const all = r.files.map((f) => f.patch).join('\n');
      return el('section', { className: 'work' }, el('div', { className: 'work-head' }, el('strong', { textContent: 'Modifications en cours', title: r.dir }), el('span', { className: 'muted', textContent: `${r.name}${r.branch ? ` · ${r.branch}` : ''}` }), ...(r.files.length ? [counts(all)] : []), act('refresh', 'Relire les modifications', () => loadWork(ctx.conv()))),
        ...(r.error ? [el('p', { className: 'muted', textContent: `Illisibles : ${r.error}` })] : r.files.length ? [
          ...r.files.map((f) => { const key = `${r.dir}|${f.path}`; const n = fileNode(f, unfolded.has(key)); n.addEventListener('toggle', () => { if (n.open) unfolded.add(key); else unfolded.delete(key); }); return n; }),
          ...(r.total > r.files.length ? [el('p', { className: 'muted', textContent: `${r.total - r.files.length} autre(s) fichier(s) non montré(s).` })] : []),
          el('div', { className: 'work-bar' }, talk('Relire avec Mia', 'Mia lit ces modifications et dit ce qu’elle en pense', `Relis mes modifications en cours${many} : erreurs, oublis, cas limites. Ne change rien sans me le proposer.`), talk('Préparer un commit', 'Mia propose un commit, que vous validez', `Prépare un commit de mes modifications en cours${many}. Si elles mélangent plusieurs sujets, propose de les séparer.`)),
        ] : [el('p', { className: 'muted', textContent: 'Aucune : tout est enregistré dans git.' })]));
    });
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
  // Chemin distant, auquel Mia reconnaît le dépôt d'un ordinateur à l'autre.
  const sub = (r) => { const key = r.key || repoKey(r); const t = [...(!key.startsWith('dossier:') ? [key] : r.dir ? ['sans dépôt distant'] : []), ...(r.dir ? [] : ['pas ouvert ici'])].join(' · '); return [el('span', { className: 'muted', textContent: t, title: t })]; };
  const sheet = (list) => (list.length ? [el('p', { className: 'muted', textContent: 'Synchronisée entre vos ordinateurs, d’après l’adresse distante du dépôt.' }), ...list.map((r) => el('section', { className: 'repo-sheet' }, el('h3', { title: r.dir || '' }, r.name, ...sub(r)),
    ...(r.notes.length ? [el('ul', {}, ...r.notes.map((n) => el('li', {}, ...(editing === n.id
      ? [noteForm(n.text, async (t) => { editing = ''; await editNote(n.id, t); }, () => { editing = ''; sig = ''; paint(); })]
      : [el('span', { textContent: n.text }), act('pen', 'Corriger cette note', () => { editing = n.id; sig = ''; paint(); }), act('trash', 'Retirer cette note', () => attempt(() => removeNote(n.id)))]))))]
      : [el('p', { className: 'muted', textContent: 'Rien encore. Mia y note ce qui a coûté du temps à trouver : la fois suivante, elle le sait.' })]),
    noteForm('', (t) => addNote(r, t))))] : [el('p', { className: 'muted', textContent: 'Aucun dépôt ouvert dans cette conversation.' })]);

  function paint() {
    const conv = ctx.conv(); const has = able() && (reposFor(conv).length > 0 || entries(conv).length > 0);
    if (able() && conv && reposOf !== conv.id && shown !== conv.id) { shown = conv.id; loadRepos(conv); }
    button.hidden = !has; const on = open(conv); button.setAttribute('aria-pressed', String(on)); pane.hidden = !on; document.body.classList.toggle('with-code', on);
    if (tab === 'logs' && !reposFor(conv).length) tab = 'changes';
    logs.show(on && tab === 'logs', conv?.id);
    if (!on) { sig = ''; return; }
    const list = entries(conv); const card = pending(conv); const sheets = reposFor(conv); const notes = [...sheets, ...(reposOf === conv.id ? away : [])];
    // Ce qui a pu toucher aux fichiers depuis la dernière lecture.
    const seen = JSON.stringify([conv.id, sheets.map((r) => r.dir), list.filter(({ p }) => p.kind !== 'note' && p.kind !== 'ask').map(({ p }) => [p.id, p.status])]);
    if (tab === 'changes' && seen !== workSeen) { workSeen = seen; loadWork(conv); }
    const next = JSON.stringify([conv.id, tab, workOf, workRun, workBusy ? 0 : 1, editing, list.map(({ p }) => [p.id, p.status, p.label]), notes.map((r) => [r.name, r.url, r.notes.map((n) => [n.id, n.updatedAt])]), focusId]) + (card ? 'carte' : '');
    if (next === sig && (!card || pane.contains(card))) return; sig = next;
    const pick = (id, text) => { const b = el('button', { type: 'button', role: 'tab', textContent: text }); b.setAttribute('aria-selected', String(tab === id)); b.addEventListener('click', () => { if (id === 'changes' && tab !== id) workSeen = ''; tab = id; focusId = ''; paint(); }); return b; };
    const count = notes.reduce((n, r) => n + r.notes.length, 0);
    const head = el('div', { className: 'cp-head' }, el('div', { className: 'cp-tabs', role: 'tablist' }, pick('changes', 'Changements'), ...(sheets.length ? [pick('logs', 'Journaux')] : []), pick('sheet', `Fiche${count ? ` (${count})` : ''}`)), act('x', 'Fermer le volet du code', () => toggle(false)));
    const body = el('div', { className: 'cp-body' });
    if (card) body.append(card); // la carte qui attend, toujours en tête, quel que soit l'onglet
    if (tab === 'logs') { body.classList.add('with-logs'); body.append(logs.node); } else if (tab === 'sheet') body.append(...sheet(notes));
    else {
      const nodes = list.toReversed().flatMap(({ p, m }) => { const [n] = proposalNodes({ code: [p] }, m === conv.live, ctx.nodes()); if (n) n.dataset.code = p.id; return n ? [n] : []; });
      const wanted = nodes.find((n) => n.dataset.code === focusId) || (!card && nodes.find((n) => n.tagName === 'DETAILS')); if (wanted?.tagName === 'DETAILS') wanted.open = true;
      body.append(...workNodes(conv)); if (nodes.length) body.append(el('strong', { className: 'work-title', textContent: 'Dans cette conversation' }), ...nodes);
      else if (!card && !sheets.length) body.append(el('p', { className: 'muted', textContent: 'Les changements proposés et les commandes lancées s’affichent ici.' }));
      if (focusId) queueMicrotask(() => wanted?.scrollIntoView({ block: 'nearest' }));
    }
    pane.replaceChildren(edge, head, body); if (tab === 'logs') logs.node.querySelector('.log-lines').scrollTop = 1e9;
  }
  function toggle(on) { const id = ctx.conv()?.id; if (!id) return; (on ? closed : forced).delete(id); (on ? forced : closed).add(id); if (on && !entries(ctx.conv()).length && !pending(ctx.conv()) && tab === 'logs') tab = 'changes'; workSeen = ''; ctx.redraw(); }
  button.addEventListener('click', () => toggle(pane.hidden));
  addEventListener('focus', () => { if (!pane.hidden && tab === 'changes' && ctx.conv() && !workBusy) loadWork(ctx.conv()); });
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
