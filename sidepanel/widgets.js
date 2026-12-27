// Affichage des widgets d'une réponse (lib/widgets.js) : choix, liste d'actions, brouillon, créneaux, ticket. Posés comme les visuels
// dans une `<figure class="visual">` ; ce que l'utilisateur change est récrit dans le bloc par `ctx.change`.
import { icon } from './icons.js';
import {
  parseChoices, choicesSrc, choicesAnswer, parseActions, actionsSrc, actionTodo, actionTicket, dayLabel,
  parseDraft, draftSrc, draftType, draftText, draftAsk, draftMailto, parseSlots, slotDay, slotHours, slotAsk, slotLinks,
  parseTicket, ticketSrc, ticketName, ticketAsk,
} from '../lib/widgets.js';

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c !== null && c !== false && c !== undefined)); return n; };
const tool = (name, title, run) => {
  const b = el('button', { type: 'button', title, ariaLabel: title }, icon(name));
  b.addEventListener('click', (e) => { e.stopPropagation(); run(b); });
  return b;
};
const head = (name, title, ...rest) => el('div', { className: 'w-head' }, icon(name), el('span', { className: 'w-name', textContent: title, title }), ...rest);
/** Bouton qui montre un instant que c'est fait. */
const flash = (b, name) => { b.replaceChildren(icon('check')); setTimeout(() => b.replaceChildren(icon(name)), 1500); };
/** Lien qui ouvre vraiment la page, même quand les liens des réponses ouvrent une conversation. */
const link = (href, text, name) => {
  const a = el('a', { className: 'w-link', href, target: '_blank', rel: 'noopener noreferrer' }, icon(name), text);
  a.addEventListener('click', (e) => e.stopPropagation());
  return a;
};

// ---------- Choix ----------
function choices(fig, src, ctx) {
  const c = parseChoices(src);
  // On répond au dernier message, une fois : ensuite le bloc garde la trace de ce qui a été choisi.
  const open = ctx.active && ctx.last && !c.answer.length;
  const picked = new Set(c.answer);
  const answer = () => {
    c.answer = c.options.map((o) => o.text).filter((t) => picked.has(t));
    ctx.change(choicesSrc(c));
    ctx.send(choicesAnswer(c.answer));
  };
  const ok = c.multiple && open && el('button', { type: 'button', className: 'w-main', textContent: 'Valider', disabled: true });
  const options = c.options.map((o) => {
    const on = picked.has(o.text);
    const b = el('button', { type: 'button', className: `w-option${on ? ' on' : ''}`, disabled: !open },
      el('span', { className: 'w-text', textContent: o.text }), o.detail && el('small', { textContent: o.detail }), on && icon('check'));
    if (c.multiple) b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', () => {
      if (!c.multiple) { picked.add(o.text); return answer(); }
      if (picked.has(o.text)) picked.delete(o.text); else picked.add(o.text);
      b.classList.toggle('on', picked.has(o.text)); b.setAttribute('aria-pressed', String(picked.has(o.text)));
      ok.disabled = !picked.size;
    });
    return b;
  });
  if (ok) ok.addEventListener('click', answer);
  fig.classList.toggle('closed', !open);
  fig.append(c.question && el('div', { className: 'w-question', textContent: c.question }) || '', el('div', { className: 'w-options' }, ...options),
    ...(ok ? [el('div', { className: 'w-bar' }, el('span', { className: 'w-hint', textContent: 'Plusieurs réponses possibles' }), ok)] : []));
}

// ---------- Liste d'actions ----------
function actions(fig, src, ctx) {
  const l = parseActions(src);
  const count = el('span', { className: 'w-count' });
  const save = () => { count.textContent = `${l.items.filter((a) => a.done).length} sur ${l.items.length}`; };
  const commit = () => { save(); ctx.change(actionsSrc(l)); };
  /** Puce modifiable : au clic, un champ la remplace ; Entrée ou sortie du champ valide, Échap annule. */
  const chip = (a, key, { empty, type, show }) => {
    const b = el('button', { type: 'button', className: `w-chip ${key}`, disabled: !ctx.active });
    const paint = () => { b.textContent = a[key] ? show(a[key]) : empty; b.classList.toggle('none', !a[key]); b.title = a[key] ? `Modifier ${empty.toLowerCase()}` : `Ajouter ${empty.toLowerCase()}`; };
    paint();
    b.addEventListener('click', () => {
      const field = el('input', { type, className: `w-chip-edit ${key}`, value: a[key], ariaLabel: empty });
      let over = false;
      const end = (keep) => {
        if (over) return; over = true;
        const next = type === 'date' ? field.value : field.value.replace(/\s+/g, ' ').trim().slice(0, 80);
        field.replaceWith(b);
        if (keep && next !== a[key]) { a[key] = next; paint(); commit(); }
      };
      field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); end(true); } else if (e.key === 'Escape') { e.stopPropagation(); end(false); } });
      field.addEventListener('blur', () => end(true));
      b.replaceWith(field);
      field.focus();
    });
    return b;
  };
  const todoButton = (a) => tool('todo', 'Ajouter à ma to-do', async (b) => {
    b.disabled = true;
    try { await ctx.todo([actionTodo(l, a)]); a.todo = true; commit(); b.replaceWith(inTodo()); } catch (e) { b.disabled = false; ctx.warn(`Tâche non ajoutée : ${e.message || e}`); }
  });
  const inTodo = () => el('span', { className: 'w-in-todo', title: 'Dans ma to-do' }, icon('check'));
  const rows = l.items.map((a) => {
    const box = el('input', { type: 'checkbox', checked: a.done, disabled: !ctx.active, ariaLabel: a.text });
    const li = el('li', { className: a.done ? 'done' : '' }, box,
      el('div', { className: 'w-action' }, el('span', { className: 'w-text', textContent: a.text }),
        el('div', { className: 'w-meta' }, chip(a, 'who', { empty: 'Porteur', type: 'text', show: (v) => v }), chip(a, 'due', { empty: 'Échéance', type: 'date', show: dayLabel }))),
      ctx.active && el('span', { className: 'visual-tools' },
        ctx.todo && (a.todo ? inTodo() : todoButton(a)),
        ctx.ticket && tool('flag', 'En faire un ticket', () => ctx.fill(actionTicket(l, a)))));
    box.addEventListener('change', () => { a.done = box.checked; li.classList.toggle('done', a.done); commit(); });
    return li;
  });
  save();
  const all = ctx.active && ctx.todo && l.items.some((a) => !a.todo && !a.done) && tool('plus', 'Tout ajouter à ma to-do', async (b) => {
    const left = l.items.filter((a) => !a.todo && !a.done);
    b.disabled = true;
    try { await ctx.todo(left.map((a) => actionTodo(l, a))); for (const a of left) a.todo = true; ctx.change(actionsSrc(l)); ctx.redraw(); } catch (e) { b.disabled = false; ctx.warn(`Tâches non ajoutées : ${e.message || e}`); }
  });
  fig.append(head('checklist', l.title || 'Actions', count, el('span', { className: 'visual-tools' }, all)), el('ul', { className: 'w-actions' }, ...rows));
}

// ---------- Brouillon ----------
function draft(fig, src, ctx) {
  const d = parseDraft(src);
  const type = draftType(d);
  const field = (label, key) => {
    const input = el('input', { type: 'text', value: d[key], readOnly: !ctx.active, spellcheck: false });
    input.addEventListener('change', () => { d[key] = input.value.replace(/\s+/g, ' ').trim(); commit(); });
    return el('label', { className: 'w-field' }, el('span', { textContent: label }), input);
  };
  const body = el('textarea', { className: 'w-body', value: d.text, readOnly: !ctx.active, ariaLabel: 'Texte du brouillon', rows: Math.min(18, Math.max(3, d.text.split('\n').length + 1)) });
  const read = () => { d.text = body.value; };
  const commit = () => { read(); const next = draftSrc(d); if (next !== saved) { saved = next; ctx.change(next); } paintMail(); };
  let saved = draftSrc(d);
  body.addEventListener('change', commit);
  const mail = draftMailto(d) && el('a', { className: 'w-tool', target: '_blank', rel: 'noopener noreferrer', title: 'Ouvrir dans ma messagerie', ariaLabel: 'Ouvrir dans ma messagerie' }, icon('external'));
  const paintMail = () => { if (mail) mail.href = draftMailto(d); };
  if (mail) { paintMail(); mail.addEventListener('click', (e) => { e.stopPropagation(); read(); paintMail(); }); }
  const copy = tool('copy', 'Copier le texte', async (b) => { read(); await navigator.clipboard.writeText(d.type === 'mail' ? d.text.trim() : draftText(d)).then(() => flash(b, 'copy'), () => ctx.warn('Copie impossible.')); });
  fig.append(head('pen', type.name, el('span', { className: 'visual-tools' }, copy, mail)),
    (d.to || d.type === 'mail') && field('Pour', 'to'), (d.subject || d.type === 'mail') && field('Objet', 'subject'), body);
  if (d.send && type.send && ctx.active && ctx.last) {
    const go = el('button', { type: 'button', className: 'w-main' }, icon('plane'), type.send);
    go.addEventListener('click', () => { commit(); if (!d.text.trim()) return body.focus(); ctx.send(draftAsk(d)); });
    fig.append(el('div', { className: 'w-bar' }, el('span', { className: 'w-hint', textContent: 'Corrigez le texte, puis envoyez-le tel quel.' }), go));
  }
}

// ---------- Créneaux ----------
function slots(fig, src, ctx) {
  const w = parseSlots(src);
  const bar = el('div', { className: 'w-bar', hidden: true });
  const buttons = w.slots.map((s) => {
    const b = el('button', { type: 'button', className: 'w-slot', ariaPressed: 'false' },
      el('b', { textContent: slotDay(s) }), el('span', { textContent: slotHours(s) }), s.note && el('small', { textContent: s.note, title: s.note }));
    b.addEventListener('click', () => {
      for (const o of buttons) o.setAttribute('aria-pressed', String(o === b));
      const links = slotLinks(w, s);
      const create = w.create && ctx.active && ctx.last && el('button', { type: 'button', className: 'w-main' }, icon('calendar'), 'Créer la réunion');
      if (create) create.addEventListener('click', () => ctx.send(slotAsk(w, s)));
      bar.replaceChildren(...ctx.calendars.map((c) => link(links[c], c === 'google' ? 'Google Agenda' : 'Outlook', 'external')), ...(create ? [create] : []));
      bar.hidden = false;
    });
    return b;
  });
  const about = [`${w.minutes} min`, w.people.length && `avec ${w.people.join(', ')}`].filter(Boolean).join(' · ');
  fig.append(head('calendar', w.title || 'Créneaux', el('span', { className: 'w-count', textContent: about, title: about })), el('div', { className: 'w-slots' }, ...buttons), bar);
}

// ---------- Ticket ou merge request ----------
function ticket(fig, src, ctx) {
  const said = parseTicket(src);
  let t = { ...said, moves: [] };
  let busy = ''; let problem = ''; let asking = null; // confirmation ouverte : { text, action, run }
  const live = ctx.active && ctx.ticketLive?.(said);
  /** Lit l'état en direct ; `fresh` : sans la mémoire de quelques secondes. */
  const load = async (fresh) => {
    busy = 'Lecture en direct…'; problem = ''; paint();
    try { t = { ...t, ...(await live.read(fresh)) }; if (!/^https?:\/\//i.test(t.url || '')) t.url = said.url; } catch (e) { problem = e.message || String(e); }
    busy = ''; paint();
  };
  const write = async (what, run) => {
    asking = null; busy = what; problem = ''; paint();
    try { await run(); } catch (e) { busy = ''; problem = e.message || String(e); return paint(); }
    await load(true);
    // Le changement entre dans le bloc : gardé avec la conversation, et signalé à Mia au message suivant.
    ctx.change(ticketSrc({ ...t, facts: t.facts || [], actions: said.actions }));
  };
  const button = (text, run, className = 'w-link') => { const b = el('button', { type: 'button', className, textContent: text, disabled: !!busy }); b.addEventListener('click', run); return b; };
  const ask = (text, action, run) => { asking = { text, action, run }; paint(); fig.querySelector('.w-main')?.focus(); };
  const bar = () => {
    if (asking) return [el('span', { className: 'w-hint w-ask', textContent: asking.text }), button('Annuler', () => { asking = null; paint(); }), button(asking.action, asking.run, 'w-main')];
    if (busy) return [el('span', { className: 'w-hint', role: 'status', textContent: busy })];
    const name = ticketName(t);
    const direct = t.live && t.kind === 'issue' ? [
      ...t.moves.slice(0, 8).map((m) => (m.form && t.url ? Object.assign(link(t.url, m.name, 'external'), { title: 'Demande de remplir un champ : à faire dans Jira' })
        : button(m.name, () => ask(`Passer ${name} de « ${t.status} » à « ${m.to} » dans Jira ?`, 'Confirmer', () => write('Changement de statut…', () => live.move(m.id)))))),
      !t.mine && button('Me l’assigner', () => ask(`Vous assigner ${name} dans Jira${t.who ? `, à la place de ${t.who}` : ''} ?`, 'Confirmer', () => write('Assignation…', () => live.assign()))),
    ] : [];
    const viaMia = (!live || problem) && ctx.active ? said.actions.map((a) => button(a, () => ctx.send(ticketAsk(said, a)))) : [];
    return [problem && el('span', { className: 'w-hint w-problem', textContent: problem }), ...direct, ...viaMia].filter(Boolean);
  };
  const paint = () => {
    const name = ticketName(t);
    const go = t.url ? el('a', { className: 'w-name', href: t.url, target: '_blank', rel: 'noopener noreferrer', textContent: name, title: `Ouvrir ${name}` }) : el('span', { className: 'w-name', textContent: name });
    go.addEventListener('click', (e) => e.stopPropagation()); // ouvre la page, même quand les liens ouvrent une conversation
    const facts = [t.who || (t.live && 'Non assigné'), t.priority, t.due && `pour le ${dayLabel(t.due)}`, ...(t.facts || [])].filter(Boolean);
    const buttons = bar();
    fig.replaceChildren(
      el('div', { className: 'w-head' }, icon(t.kind === 'mr' ? 'merge' : 'flag'), go, t.status && el('span', { className: `w-status ${t.tone || ''}`, textContent: t.status, title: t.status }),
        el('span', { className: 'visual-tools' }, ctx.active && ctx.focus && t.kind === 'issue' && tool('timer', 'Démarrer le minuteur sur ce ticket', () => ctx.focus({ issue: t.key, title: t.title, url: t.url })), live && Object.assign(tool('refresh', 'Relire maintenant', () => load(true)), { disabled: !!busy }))),
      el('div', { className: 'w-ticket' }, ...[
        t.title && el('div', { className: 'w-title', textContent: t.title }),
        facts.length && el('div', { className: 'w-facts', textContent: facts.join(' · ') }),
        t.comment && el('div', { className: 'w-comment', title: t.comment.text }, el('b', { textContent: [t.comment.who, t.comment.at && dayLabel(t.comment.at)].filter(Boolean).join(', ') || 'Commentaire' }), ` ${t.comment.text}`),
      ].filter(Boolean)),
      ...(buttons.length ? [el('div', { className: 'w-bar w-moves' }, ...buttons)] : []));
  };
  paint();
  // Dernière réponse : l'état du moment. Plus haut dans le fil, ce qui avait été dit, à relire d'un clic.
  if (live && (ctx.last || live.recent)) load(false);
}

const SHOW = { choices, actions, draft, slots, ticket };
const WAIT = { choices: ['checklist', 'Mia prépare les choix…'], actions: ['checklist', 'Mia liste les actions…'], draft: ['pen', 'Mia rédige le brouillon…'], slots: ['calendar', 'Mia prépare les créneaux…'], ticket: ['flag', 'Mia prépare la carte…'] };

/**
 * Remplit un widget. `ctx` : active (réponse terminée et gardée), last (dernier message de la conversation), writing,
 * change(src), send(texte), fill(texte), warn(texte), redraw(), todo(tâches) et ticket (absents sans le module), calendars,
 * focus({ issue, title, url }) : lance le minuteur (absent si décoché) ; ticketLive(ticket) : { read, move, assign, recent } quand Mia lit elle-même le service, null sinon.
 */
export function showWidget(fig, src, ctx) {
  const kind = fig.dataset.kind;
  fig.classList.add('widget', `widget-${kind}`); // jamais le nom seul : `.actions` est la barre d'actions des messages
  // Le brouillon s'écrit sous les yeux de l'utilisateur ; les autres attendent d'être complets.
  if (fig.dataset.open && ctx.writing && kind !== 'draft') {
    fig.classList.add('pending');
    fig.append(icon(WAIT[kind][0]), WAIT[kind][1]);
    return;
  }
  try { SHOW[kind](fig, src, ctx); } catch (e) {
    if (!(fig.dataset.open && ctx.writing)) throw e;
    fig.replaceChildren(icon(WAIT[kind][0]), WAIT[kind][1]); fig.classList.add('pending');
  }
}
