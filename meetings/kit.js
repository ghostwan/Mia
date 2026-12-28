// Bloc « Animer » d'une réunion, commun à sa fiche (sheet.js) et à sa conversation (sidepanel/sidepanel.js) : un bouton ouvre
// l'appel et le board, les liens de la série restent à portée, un board Jira est résumé sur place. Données : lib/meetingkit.js.
import { KINDS, LINKS_MAX, getKits, kitFor, setKind, addLink, removeLink, jiraBoard, readBoard } from '../lib/meetingkit.js';
import { joinUrlOf } from '../lib/convcontext.js';
import { openBeside } from '../lib/splitview.js';
import { icon } from '../sidepanel/icons.js';

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c != null && c !== '' && c !== false)); return n; };
const day = (t, weekday) => new Intl.DateTimeFormat('fr-FR', { ...(weekday ? { weekday: 'long' } : {}), day: 'numeric', month: 'short' }).format(t);
const button = (className, title, ...children) => el('button', { type: 'button', className, title, ariaLabel: title }, ...children);

const cards = new Map(); // boîte → carte affichée
const boards = new Map(); // adresse → { at, data } : relire la conversation ne relit pas Jira
const FRESH = 60000;

/**
 * Affiche le bloc dans `box` pour la réunion `ctx` (eventContext), ou le retire (`ctx` null). Rappelé sans changement, il ne
 * touche à rien : une saisie en cours et les colonnes dépliées restent. `folded` : replié au départ (conversation).
 */
export function showKit(box, ctx, settings, { folded = false } = {}) {
  const old = cards.get(box);
  if (!ctx) { cards.delete(box); box.hidden = true; box.replaceChildren(); return; }
  const jira = settings.services?.jira;
  const sign = JSON.stringify([ctx.ref, ctx.start, ctx.title, ctx.desc, joinUrlOf(ctx), Date.now() < ctx.end + 3600000, !!jira?.enabled, jira?.baseUrl]);
  if (old?.sign === sign) return;
  const same = old?.ctx.ref === ctx.ref;
  const card = { box, ctx, settings, sign, foldable: folded, open: same ? old.open : !folded, adding: !!same && old.adding, draft: same ? old.draft : {}, columns: same ? old.columns : new Map(), error: '' };
  cards.set(box, card);
  paint(card);
}
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.meetingKits) for (const card of cards.values()) paint(card); });

async function paint(card) {
  const turn = card.turn = (card.turn || 0) + 1;
  const { box, ctx } = card;
  const kit = kitFor(await getKits(), ctx);
  if (cards.get(box) !== card || card.turn !== turn) return;
  const kind = KINDS[kit.kind];
  const join = joinUrlOf(ctx); const board = kit.links[0];
  const live = Date.now() < ctx.end + 3600000;
  const typing = box.contains(document.activeElement) && document.activeElement.name;

  const pick = el('select', { className: 'kit-kind', title: 'Type de réunion, retenu pour toute la série', ariaLabel: 'Type de réunion' }, ...Object.entries(KINDS).map(([value, k]) => el('option', { value, textContent: k.label, selected: value === kit.kind })));
  pick.addEventListener('change', () => setKind(ctx.title, pick.value));
  const head = el('div', { className: 'kit-head' }, icon('play'), el('strong', { textContent: 'Animer' }), pick, el('span', { className: 'kit-space' }));
  if (live && (join || board)) {
    const what = [join && 'l’appel', board && board.name].filter(Boolean).join(' et ');
    const go = el('button', { type: 'button', className: 'kit-go', textContent: kind.go, title: `Ouvrir ${what}` });
    go.addEventListener('click', () => launch(join, board?.url));
    head.append(go);
  }
  if (card.foldable) {
    const fold = button('kit-icon kit-fold', card.open ? 'Replier' : 'Voir les liens et le board', icon('next'));
    fold.ariaExpanded = String(card.open);
    fold.addEventListener('click', () => { card.open = !card.open; paint(card); });
    head.append(fold);
  }
  const body = el('div', { className: 'kit-body', hidden: !card.open });
  if (card.open) {
    if (kit.links.length) body.append(el('ul', { className: 'kit-links' }, ...kit.links.map((l, i) => linkRow(card, kit, l, i === 0 && live))));
    body.append(...form(card, kit, kind));
    const jira = kit.links.map((l) => ({ url: l.url, board: jiraBoard(card.settings, l.url) })).find((l) => l.board);
    if (jira?.board.live) body.append(boardBox(card, jira.url, jira.board.id));
    else if (jira) body.append(el('p', { className: 'kit-note', textContent: 'Pour voir le sprint ici, activez le service Jira (Réglages → Fonctions & services).' }));
  }
  box.replaceChildren(head, body);
  box.hidden = false;
  if (typing) box.querySelector(`[name="${typing}"]`)?.focus();
}

/** Le board d'abord, sans prendre l'écran, puis l'appel au premier plan : on le rejoint avant de partager. */
async function launch(join, board) {
  if (board) await openBeside(board, { active: !join });
  if (join) await chrome.tabs.create({ url: join });
}

function linkRow(card, kit, link, first) {
  const go = el('button', { type: 'button', className: 'kit-link', title: link.url }, icon(first ? 'play' : 'link'), el('span', { className: 't', textContent: link.name }),
    // Le board d'une rétro change à chaque séance : sa date dit si c'est encore celui de la fois précédente.
    link.invite ? el('small', { textContent: 'dans l’invitation' }) : kit.kind === 'retro' && link.at ? el('small', { textContent: `ajouté le ${day(link.at)}` }) : null, icon('external'));
  if (first) go.title = `Ouvert par « ${KINDS[kit.kind].go} »\n${link.url}`;
  go.addEventListener('click', () => openBeside(link.url));
  const act = link.invite ? button('kit-icon', 'Garder ce lien pour toute la série', icon('pushpin')) : button('kit-icon', 'Retirer ce lien de la série', icon('trash'));
  act.addEventListener('click', () => (link.invite ? addLink(card.ctx.title, { url: link.url }).catch((e) => { card.error = e.message; card.adding = true; paint(card); }) : removeLink(card.ctx.title, link.url)));
  return el('li', {}, go, act);
}

function form(card, kit, kind) {
  if (!card.adding && kit.links.length) {
    if (kit.links.filter((l) => !l.invite).length >= LINKS_MAX) return [];
    const add = el('button', { type: 'button', className: 'kit-add' }, icon('plus'), 'Ajouter un lien');
    add.addEventListener('click', async () => { card.adding = true; await paint(card); card.box.querySelector('[name="kit-url"]')?.focus(); });
    return [add];
  }
  const url = el('input', { name: 'kit-url', placeholder: kind.ask, ariaLabel: kind.ask, spellcheck: false, autocomplete: 'off', value: card.draft.url || '' });
  const name = el('input', { name: 'kit-name', placeholder: 'Nom (facultatif)', ariaLabel: 'Nom du lien (facultatif)', autocomplete: 'off', value: card.draft.name || '', maxLength: 60 });
  for (const i of [url, name]) i.addEventListener('input', () => { card.draft = { url: url.value, name: name.value }; });
  const f = el('form', { className: 'kit-form' }, url, name, el('button', { className: 'kit-save', textContent: 'Garder', title: 'Garder ce lien pour toutes les séances de cette réunion' }));
  if (kit.links.length) {
    const no = button('kit-icon', 'Annuler', icon('x'));
    no.addEventListener('click', () => { Object.assign(card, { adding: false, draft: {}, error: '' }); paint(card); });
    f.append(no);
  }
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!url.value.trim()) return url.focus();
    const sent = { url: url.value, name: name.value };
    Object.assign(card, { adding: false, draft: {}, error: '' });
    try { await addLink(card.ctx.title, sent); } catch (err) { Object.assign(card, { adding: true, draft: sent, error: err.message }); }
    paint(card);
  });
  return [f, card.error && el('p', { className: 'kit-note err', role: 'alert', textContent: card.error })].filter(Boolean);
}

// ---------- Résumé du board Jira ----------

function boardBox(card, url, id) {
  const out = el('section', { className: 'kit-board', ariaLabel: 'Board Jira' });
  const known = boards.get(url);
  if (known) showBoard(card, out, url, id, known.data);
  if (!known || Date.now() - known.at > FRESH) loadBoard(card, out, url, id);
  return out;
}
const reading = new Map(); // adresse → { promise, step, listeners } : une seule lecture à la fois par board
async function loadBoard(card, out, url, id) {
  const label = el('span', { textContent: reading.get(url)?.step || 'Lecture du board dans Jira…' }); const secs = el('span');
  const t0 = Date.now();
  const timer = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); secs.textContent = s >= 3 ? `${s} s` : ''; }, 1000);
  const wait = el('p', { className: 'kit-note kit-wait', role: 'status' }, el('span', { className: 'kit-spin' }), label, secs);
  out.querySelector('.kit-again')?.setAttribute('disabled', '');
  out.querySelector('.err')?.remove();
  out.append(wait);
  let job = reading.get(url);
  if (!job) {
    job = { step: '', listeners: new Set() };
    job.promise = readBoard(card.settings, id, (t) => { job.step = t; job.listeners.forEach((f) => f(t)); }).finally(() => reading.delete(url));
    reading.set(url, job);
  }
  job.listeners.add((t) => { label.textContent = t; });
  try {
    const data = await job.promise;
    boards.set(url, { at: Date.now(), data });
    showBoard(card, out, url, id, data);
  } catch (e) {
    wait.remove();
    const again = el('button', { type: 'button', className: 'kit-add', textContent: 'Réessayer' });
    again.addEventListener('click', () => loadBoard(card, out, url, id));
    out.querySelector('.kit-again')?.removeAttribute('disabled');
    out.append(el('p', { className: 'kit-note err', role: 'alert' }, `Board illisible : ${e.message} `, again));
  } finally { clearInterval(timer); }
}
function showBoard(card, out, url, id, data) {
  const again = button('kit-icon kit-again', 'Relire le board', icon('refresh'));
  again.addEventListener('click', () => loadBoard(card, out, url, id));
  const [sprint] = data.sprints || [];
  const title = !data.sprints ? 'En cours sur le board' : data.sprints.map((s) => s.name).join(' · ') || 'Aucun sprint en cours';
  const count = !data.total ? '' : data.sprints ? `${data.done} sur ${data.total} terminés` : `${data.total} tickets`;
  const facts = [data.sprints?.length === 1 && sprint.end && `fin ${day(sprint.end, true)}`, data.more ? `${data.total} premiers tickets seulement` : count].filter(Boolean).join(' · ');
  out.replaceChildren(el('div', { className: 'kit-sprint' }, el('div', {}, el('strong', { textContent: title, title }), facts && el('small', { textContent: facts })), again),
    ...data.columns.filter((c) => c.issues.length).map((c) => {
      // Ce dont on parle au daily est déplié : les colonnes en cours. Le choix de l'utilisateur est gardé d'une relecture à l'autre.
      const col = el('details', { open: card.columns.get(c.name) ?? c.doing }, el('summary', {}, icon('next'), el('span', { className: 't', textContent: c.name }), el('small', { textContent: String(c.issues.length) })),
        el('ul', {}, ...c.issues.map((i) => el('li', {}, el('a', { href: i.url, target: '_blank', rel: 'noopener', title: `${i.key} · ${i.title}` }, el('b', { textContent: i.key }), el('span', { className: 't', textContent: i.title })), el('small', { textContent: i.who || 'Non assigné', title: i.who })))));
      col.querySelector('summary').addEventListener('click', () => card.columns.set(c.name, !col.open));
      return col;
    }));
}
