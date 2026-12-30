// Développer avec Mia, onglet « Journaux » du volet du code : l'application (Android, simulateur, console d'un iPhone) ou la compilation, en
// direct. Les lignes restent ici, en mémoire : ni enregistrées, ni synchronisées, ni envoyées. Rien ne part au modèle sans un clic (« Demander
// à Mia », « Analyser »), et Mia ne suit pas le flux.
import { host } from '../lib/code.js';
import { highlightCode } from '../lib/highlight.js';
import { icon } from './icons.js';

const KEEP = 5000; const SHOWN = 1500; const RANK = 'VDIWEF'; const ASK_LINES = 300;
const PLACE = /([\w$-]+\.(?:kt|java|swift|m|mm|kts)):(\d+)/;
export const rowText = (r) => [r.at, r.level === 'I' || !r.level ? '' : r.level, r.text].filter(Boolean).join(' ');
/** Lignes à montrer : niveau minimal et texte ; un plantage passe toujours le niveau. */
export const visible = (r, { level = 'V', filter = '' } = {}) => (r.crash || RANK.indexOf(r.level || 'I') >= RANK.indexOf(level)) && (!filter || rowText(r).toLowerCase().includes(filter.toLowerCase()));
/** Dernier plantage, avec les quelques lignes qui le précèdent. */
export function crashRows(rows, before = 25) { const end = rows.findLastIndex((r) => r.crash); if (end < 0) return []; let start = end; while (start > 0 && (rows[start - 1].crash || rows.slice(Math.max(0, start - 4), start).some((r) => r.crash))) start--; return rows.slice(Math.max(0, start - before), end + 1); }

/** `ctx` : { el, repos(), ask(question, { name, text }), banner(text) }. */
export function mountLogs(ctx) {
  const { el } = ctx; let rows = []; let drawn = []; let stop = null; let source = 'app'; let repoName = ''; let platform = ''; let paused = false; let lost = 0; let run = 0; let crashSeen = 0; let excerpt = null; const seenPlace = new Map();
  const view = { level: 'V', filter: '' };
  const list = el('div', { className: 'log-lines', role: 'log', ariaLive: 'off', tabIndex: 0 }); const status = el('span', { className: 'log-status', role: 'status' });
  const pick = (label, options, value, change) => { const s = el('select', { ariaLabel: label }, ...options.map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = value; s.addEventListener('change', () => change(s.value)); return s; };
  const button = (name, title, act) => { const b = el('button', { type: 'button', className: 'icon', title, ariaLabel: title }, icon(name)); b.addEventListener('click', act); return b; };
  const sourceBox = pick('Journal', [['app', 'Application'], ['build', 'Compilation']], source, (v) => { source = v; restart(); });
  const repoBox = pick('Dépôt', [], '', (v) => { repoName = v; platform = ''; restart(); }); const platformBox = pick('Plateforme', [['android', 'Android'], ['ios', 'iOS']], 'android', (v) => { platform = v; restart(); }); platformBox.hidden = true;
  const levelBox = pick('Niveau', [['V', 'Tout'], ['I', 'Infos et plus'], ['W', 'Avertissements et plus'], ['E', 'Erreurs']], 'V', (v) => { view.level = v; redraw(); });
  const filterBox = el('input', { type: 'search', placeholder: 'Filtrer', ariaLabel: 'Filtrer les lignes', spellcheck: false }); filterBox.addEventListener('input', () => { view.filter = filterBox.value.trim(); redraw(); });
  const pauseBtn = button('pause', 'Suspendre l’affichage', () => { paused = !paused; pauseBtn.replaceChildren(icon(paused ? 'play' : 'pause')); pauseBtn.title = pauseBtn.ariaLabel = paused ? 'Reprendre l’affichage' : 'Suspendre l’affichage'; if (!paused) redraw(); say(); });
  const clearBtn = button('eraser', 'Vider l’affichage', () => { rows = []; crashSeen = 0; lost = 0; redraw(); });
  const again = el('button', { type: 'button', textContent: 'Reprendre', hidden: true }); again.addEventListener('click', () => restart());
  const askBtn = el('button', { type: 'button', className: 'primary', textContent: 'Demander à Mia' }); const lastBtn = el('button', { type: 'button', textContent: '30 dernières secondes' });
  const crashBox = el('div', { className: 'log-crash', role: 'alert', hidden: true }); const codeBox = el('div', { className: 'log-code', hidden: true });
  const node = el('div', { className: 'logs' }, el('div', { className: 'log-bar' }, sourceBox, repoBox, platformBox, levelBox, filterBox, pauseBtn, clearBtn), el('div', { className: 'log-state' }, status, again), crashBox, codeBox, list, el('div', { className: 'confirm-bar' }, lastBtn, askBtn));

  let said = '';
  const say = (text = said) => { said = text; status.textContent = [text, paused && 'affichage suspendu', lost && `${lost} ligne(s) sautée(s), trop rapides`].filter(Boolean).join(' · '); };
  const repo = () => { const l = ctx.repos(); return l.find((r) => r.name === repoName) || l[0]; };

  // ---------- Affichage ----------
  function line(r) {
    const n = el('div', { className: `log-row l-${r.level || 'I'}${r.crash ? ' crash' : ''}` }); if (r.at) n.append(el('span', { className: 'log-at', textContent: `${r.at} ` }));
    const m = (r.crash || r.level === 'E' || r.level === 'F') && PLACE.exec(r.text);
    if (!m) { n.append(r.text); return n; }
    const link = el('button', { type: 'button', className: 'log-place', textContent: m[0], title: 'Voir cette ligne de code' }); link.addEventListener('click', () => showCode(m[1], Number(m[2]))); n.append(r.text.slice(0, m.index), link, r.text.slice(m.index + m[0].length)); return n;
  }
  const selecting = () => { const s = getSelection(); return !!s && !s.isCollapsed && list.contains(s.anchorNode); };
  const atEnd = () => list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  function redraw() { drawn = rows.filter((r) => visible(r, view)).slice(-SHOWN); list.replaceChildren(...drawn.map(line)); if (!drawn.length) list.append(el('p', { className: 'muted', textContent: rows.length ? 'Aucune ligne ne correspond.' : 'Rien pour l’instant.' })); list.scrollTop = list.scrollHeight; paintCrash(); }
  function add(news) {
    const end = atEnd(); if (!drawn.length) list.replaceChildren(); const fresh = news.filter((r) => visible(r, view)); drawn.push(...fresh); list.append(...fresh.map(line));
    // Une sélection en cours n'est jamais défaite par l'arrivée de lignes.
    if (drawn.length > SHOWN && !selecting()) { const over = drawn.length - SHOWN; drawn.splice(0, over); for (let i = 0; i < over; i++) list.firstChild.remove(); }
    if (!drawn.length) redraw(); else if (end && !selecting()) list.scrollTop = list.scrollHeight;
  }
  function paintCrash() {
    const all = rows.filter((r) => r.crash); crashBox.hidden = !all.length; if (!all.length) return;
    const go = el('button', { type: 'button', className: 'primary', textContent: 'Analyser' }); go.addEventListener('click', () => ask('L’application a planté. Quelle en est la cause, et où dans le code ?', crashRows(rows), 'plantage'));
    const start = all.findLastIndex((r) => /FATAL EXCEPTION|Fatal error: |Terminating app/.test(r.text)); const what = all.slice(Math.max(0, start)).map((r) => r.text.replace(/^AndroidRuntime: /, '')).find((t) => !/^(FATAL EXCEPTION|Process: )/.test(t)) || all.at(-1).text;
    crashBox.replaceChildren(icon('alert'), el('span', { textContent: `Plantage : ${what.slice(0, 200)}`, title: what }), go);
  }
  async function showCode(name, no) {
    const r = repo(); if (!r) return; const mine = excerpt = {}; codeBox.hidden = false; codeBox.replaceChildren(el('p', { className: 'muted', textContent: `Recherche de ${name}…` }));
    const close = button('x', 'Fermer l’extrait', () => { codeBox.hidden = true; excerpt = null; });
    try {
      let path = seenPlace.get(`${r.dir}|${name}`); if (!path) { const { files } = await host({ op: 'files', dir: r.dir, query: name }); const hits = files.filter((f) => f.split('/').pop() === name); if (!hits.length) throw new Error(`${name} n’est pas dans ce dépôt (bibliothèque ?).`); if (hits.length > 1) throw new Error(`plusieurs fichiers ${name} : ${hits.slice(0, 4).join(', ')}`); [path] = hits; seenPlace.set(`${r.dir}|${name}`, path); }
      const { text } = await host({ op: 'read', dir: r.dir, path }); if (excerpt !== mine) return; const lines = text.split(/\r?\n/); const from = Math.max(1, no - 6);
      codeBox.replaceChildren(el('div', { className: 'p-head' }, icon('code'), el('strong', { textContent: `${name}:${no}`, title: path }), close), el('div', { className: 'patch' }, ...lines.slice(from - 1, no + 6).map((t, i) => { const c = el('code'); c.innerHTML = highlightCode(t, name.split('.').pop()) || ' '; return el('div', { className: `p-row${from + i === no ? ' here' : ''}` }, el('span', { className: 'p-no', textContent: from + i }), el('span', { className: 'p-sign' }), c); })));
    } catch (e) { if (excerpt === mine) codeBox.replaceChildren(el('div', { className: 'p-head' }, el('span', { textContent: e.message }), close)); }
  }

  // ---------- Demander à Mia ----------
  /** Lignes sélectionnées à la souris, entières. */
  const selected = () => { if (!selecting()) return []; const range = getSelection().getRangeAt(0); return [...list.children].flatMap((n, i) => (drawn[i] && range.intersectsNode(n) ? [drawn[i]] : [])); };
  function ask(question, picked, what = 'journal') {
    if (!picked.length) { ctx.banner('Aucune ligne à envoyer : sélectionnez-en, ou attendez que l’application écrive.'); return; }
    const kept = picked.slice(-ASK_LINES); const r = repo();
    ctx.ask(question, { name: `${what} · ${source === 'build' ? 'compilation' : 'application'}${r ? ` · ${r.name}` : ''} (${kept.length} lignes)`, text: `${picked.length > kept.length ? `[${picked.length - kept.length} lignes plus anciennes laissées de côté]\n` : ''}${kept.map(rowText).join('\n')}` });
    getSelection()?.removeAllRanges(); askLabel();
  }
  const askLabel = () => { const n = selected().length; askBtn.textContent = n ? `Demander à Mia (${n} ligne${n > 1 ? 's' : ''})` : 'Demander à Mia'; };
  document.addEventListener('selectionchange', () => { if (node.isConnected) askLabel(); });
  askBtn.addEventListener('mousedown', (e) => e.preventDefault()); // garde la sélection
  askBtn.addEventListener('click', () => ask('Que disent ces journaux ? Relie-les au code du dépôt.', selected().length ? selected() : drawn.slice(-100)));
  lastBtn.addEventListener('click', () => ask('Voici ce qui vient de se passer. Qu’est-ce qui ne va pas ?', rows.filter((r) => Date.now() - r.seen < 30000 && visible(r, view))));

  // ---------- Flux ----------
  async function start() {
    const r = repo(); if (!r || stop) return; const ctl = new AbortController(); stop = ctl; const mine = ++run; again.hidden = true; say('Connexion…');
    const names = ctx.repos(); repoBox.hidden = names.length < 2; repoBox.replaceChildren(...names.map((x) => el('option', { value: x.name, textContent: x.name }))); repoBox.value = r.name;
    let why = '';
    try {
      if (source === 'app') { const p = await host({ op: 'platform', dir: r.dir }, { signal: ctl.signal }); if (mine !== run) return; platformBox.hidden = source !== 'app' || !(p.android && p.ios); platform ||= p.ios && !p.android ? 'ios' : 'android'; platformBox.value = platform; } else platformBox.hidden = true;
      const end = await host(source === 'build' ? { op: 'tailBuild', dir: r.dir } : { op: 'device', action: 'tail', platform, dir: r.dir }, { signal: ctl.signal, onLog: ({ rows: got, lost: n = 0 }) => {
        if (mine !== run) return; const news = []; lost += n;
        for (const x of got) { if (x.source) say(x.source); else if (x.reset) { rows = []; news.length = 0; crashSeen = 0; list.replaceChildren(); drawn = []; } else news.push({ ...x, seen: Date.now() }); }
        rows.push(...news); if (rows.length > KEEP) rows.splice(0, rows.length - KEEP); if (!paused) add(news); const c = rows.filter((x) => x.crash).length; if (c !== crashSeen) { crashSeen = c; paintCrash(); } else if (!c) crashBox.hidden = true; if (n) say();
      } });
      if (mine !== run) return; stop = null; if (end.again) return start(); why = end.reason || 'Flux terminé.';
    } catch (e) { if (mine !== run) return; stop = null; why = e.message; }
    if (!ctl.signal.aborted) { say(why); again.hidden = false; }
  }
  const halt = () => { run++; stop?.abort(); stop = null; };
  function restart() { halt(); rows = []; crashSeen = 0; lost = 0; said = ''; codeBox.hidden = true; redraw(); start(); }
  addEventListener('pagehide', halt);
  return { node,
    /** L'onglet s'affiche (le flux démarre) ou se cache (il s'arrête : rien ne tourne pour rien). `key` : conversation ; une autre repart de zéro. */
    show(on, key) { if (!on) { if (stop) halt(); return; } if (this.key !== key) { this.key = key; repoName = ''; platform = ''; restart(); } else if (!stop && again.hidden) { rows = []; redraw(); start(); } } };
}
