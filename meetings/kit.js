// Ligne « Animer » d'une réunion, commune à sa fiche (sheet.js) et à sa conversation (sidepanel/sidepanel.js) : un bouton ouvre
// l'appel et la page de la réunion, gardée d'une séance à l'autre. Données : lib/meetingkit.js.
import { getKits, pageFor, savePage } from '../lib/meetingkit.js';
import { joinUrlOf } from '../lib/convcontext.js';
import { icon } from '../sidepanel/icons.js';

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter(Boolean)); return n; };
const button = (className, title, ...children) => el('button', { type: 'button', className, title }, ...children);
const cards = new Map(); // boîte → carte affichée

/** Séance à venir, en cours ou finie depuis moins d'une heure : elle peut encore s'animer. */
const live = (ctx) => Date.now() < ctx.end + 3600000;

/**
 * Affiche la ligne dans `box` pour la réunion `ctx` (eventContext), ou la retire (null). Rappelé sans changement, ne touche à
 * rien. `lead` (conversation) : { when, hint, open }, nom et heure de la réunion en tête de ligne ; un seul bouton y tient lieu
 * de « Rejoindre » et d'« Animer ».
 */
export function showKit(box, ctx, lead = null) {
  const old = cards.get(box);
  if (!ctx) { cards.delete(box); box.hidden = true; box.replaceChildren(); return; }
  const sign = JSON.stringify([ctx.ref, ctx.start, ctx.title, ctx.desc, joinUrlOf(ctx), live(ctx)]);
  if (old?.sign === sign) { old.lead = lead; const when = box.querySelector('.kit-when'); if (when) when.textContent = lead?.when || ''; return; }
  const card = { box, ctx, sign, lead, draft: old?.ctx.ref === ctx.ref ? old.draft : null }; // draft : texte en cours de saisie, null = pas de saisie
  cards.set(box, card);
  paint(card);
}
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.meetingKits) for (const card of cards.values()) paint(card); });

async function paint(card, { focus = false, error = '' } = {}) {
  const turn = card.turn = (card.turn || 0) + 1;
  const { box, ctx } = card;
  const page = pageFor(await getKits(), ctx);
  if (cards.get(box) !== card || card.turn !== turn) return;
  const typing = focus || box.contains(document.activeElement);
  box.replaceChildren(...(card.draft === null ? row(card, page) : form(card, page)), ...(error ? [el('p', { className: 'kit-err', role: 'alert', textContent: error })] : []));
  box.hidden = false;
  if (typing) box.querySelector('input')?.focus();
}

function row(card, page) {
  const edit = (title, className, ...children) => {
    const b = button(className, title, ...children);
    b.addEventListener('click', () => { card.draft = page?.url || ''; paint(card, { focus: true }); });
    return b;
  };
  const join = joinUrlOf(card.ctx);
  // Toujours là, même sans page ni appel connus : il ouvre ce qu'il a, et demande la page s'il n'a rien.
  const what = [join && 'l’appel', page && `« ${page.name} »`].filter(Boolean).join(' et ');
  const go = live(card.ctx) && button('kit-go', what ? `Ouvrir ${what}` : 'Indiquer la page à ouvrir', card.lead && join && !page ? 'Rejoindre' : 'Animer');
  // L'appel dans un onglet d'ici, au premier plan ; la page dans sa propre fenêtre, à partager sans montrer le reste. L'appel
  // d'abord : ouvert après, il pourrait se loger dans la fenêtre de la page (chat détaché, sans onglets).
  if (go) go.addEventListener('click', async () => {
    if (!what) { card.draft = ''; paint(card, { focus: true }); return; }
    if (join) await chrome.tabs.create({ url: join });
    if (page) await chrome.windows.create({ url: page.url, focused: !join });
  });
  const title = card.lead && button('kit-page kit-title', `${card.ctx.title}\n${card.lead.hint}`, icon('calendar'), el('span', { className: 't', textContent: card.ctx.title }), el('small', { className: 'kit-when', textContent: card.lead.when }));
  if (title) title.addEventListener('click', () => card.lead.open());
  if (!page) return [el('div', { className: 'kit-row' }, title, edit('Page à ouvrir avec l’appel (board, rétro, document…), gardée pour les prochaines séances', 'kit-page kit-new', icon('plus'), el('span', { className: 't', textContent: card.lead ? 'Ajouter une page' : 'Ajouter la page à animer' })), go)];
  const open = button('kit-page', page.url, icon('link'), el('span', { className: 't', textContent: page.name }), page.invite && el('small', { textContent: 'dans l’invitation' }));
  open.addEventListener('click', () => chrome.tabs.create({ url: page.url }));
  return [el('div', { className: 'kit-row' }, title, open, edit('Changer la page', 'kit-icon', icon('pen')), go)];
}

function form(card, page) {
  const label = 'Lien du board, de la rétro, du document…';
  const url = el('input', { placeholder: label, ariaLabel: label, spellcheck: false, autocomplete: 'off', value: card.draft });
  url.addEventListener('input', () => { card.draft = url.value; });
  const save = async (text) => {
    card.draft = null;
    try { await savePage(card.ctx.title, text); paint(card); } catch (e) { card.draft = text; paint(card, { focus: true, error: e.message }); }
  };
  const close = () => { card.draft = null; paint(card); };
  const drop = page && !page.invite && button('kit-icon', 'Retirer la page', icon('trash'));
  if (drop) drop.addEventListener('click', () => save(''));
  const cancel = button('kit-icon', 'Annuler', icon('x'));
  cancel.addEventListener('click', close);
  const f = el('form', { className: 'kit-row' }, url, el('button', { className: 'kit-save', textContent: 'Garder', title: 'Garder cette page pour toutes les séances de cette réunion' }), drop, cancel);
  f.addEventListener('submit', (e) => { e.preventDefault(); if (url.value.trim()) save(url.value); });
  f.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  return [f];
}
