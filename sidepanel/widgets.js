// Affichage des widgets d'une réponse (lib/widgets.js) : choix, liste d'actions, brouillon, créneaux, ticket, carte, tri, temps à saisir. Posés comme les visuels
// dans une `<figure class="visual">` ; ce que l'utilisateur change est récrit dans le bloc par `ctx.change`.
import { icon } from './icons.js';
import {
  parseChoices, choicesSrc, choicesAnswer, parseActions, actionsSrc, actionTodo, actionTicket, dayLabel,
  parseDraft, draftSrc, draftType, draftText, draftAsk, draftMailto, parseSlots, slotDay, slotHours, slotAsk, sessionAsk, slotLinks,
  parseTicket, ticketSrc, ticketName, ticketAsk, parseMap, placeName,
  parseTriage, triageSrc, triageTodo, triageAsk, ageLabel, DECISIONS,
  parseTimes, timesSrc, timesTotal, timesDay,
} from '../lib/widgets.js';
import { ISSUE, parseDuration, durationText } from '../lib/focus.js';
import { located, fit, tiles, place, pan, zoomed, tileUrl, mapsLink, embedUrl, placeQueries, locate } from '../lib/maps.js';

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
const typed = new Map(); // bloc → réponse en cours d'écriture : un fil redessiné ne l'efface pas
function choices(fig, src, ctx) {
  const c = parseChoices(src);
  // On répond au dernier message, une fois : ensuite le bloc garde la trace de ce qui a été choisi.
  const open = ctx.active && ctx.last && !c.answer.length && !c.free;
  const picked = new Set(c.answer);
  const answer = (text = '') => {
    c.answer = c.options.map((o) => o.text).filter((t) => picked.has(t));
    c.free = text;
    typed.delete(src);
    ctx.change(choicesSrc(c));
    ctx.send(choicesAnswer(c.answer, c.free));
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
      ready();
    });
    return b;
  });
  // Réponse libre : seule, ou en plus des choix cochés quand il peut y en avoir plusieurs.
  const field = open && el('textarea', { rows: 1, value: typed.get(src) || '', placeholder: 'Autre réponse…', ariaLabel: 'Écrire une autre réponse' });
  const own = () => (field ? field.value.trim() : '');
  const submit = () => { if (own() || (c.multiple && picked.size)) answer(own()); };
  const go = ok || (open && tool('plane', 'Envoyer cette réponse', submit));
  const ready = () => { go.disabled = !own() && !(c.multiple && picked.size); };
  if (open) {
    if (ok) ok.addEventListener('click', submit); else go.className = 'w-send';
    field.addEventListener('input', () => { if (field.value) typed.set(src, field.value); else typed.delete(src); ready(); });
    field.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault(); submit();
    });
    ready();
    options.push(el('div', { className: 'w-free' }, field, !ok && go));
  } else if (c.free) options.push(el('button', { type: 'button', className: 'w-option on', disabled: true }, el('span', { className: 'w-text', textContent: c.free }), icon('check')));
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
    ...(d.to || d.type === 'mail' ? [field('Pour', 'to')] : []), ...(d.subject || d.type === 'mail' ? [field('Objet', 'subject')] : []), body);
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
      if (w.work) {
        const book = ctx.active && el('button', { type: 'button', className: 'w-main' }, icon('calendar'), 'Réserver avec Mia');
        if (book) book.addEventListener('click', () => ctx.send(sessionAsk(w, s)));
        bar.replaceChildren(...(book ? [book] : [])); bar.hidden = !book;
        return;
      }
      const links = slotLinks(w, s);
      const create = w.create && ctx.active && ctx.last && el('button', { type: 'button', className: 'w-main' }, icon('calendar'), 'Créer la réunion');
      if (create) create.addEventListener('click', () => ctx.send(slotAsk(w, s)));
      bar.replaceChildren(...ctx.calendars.map((c) => link(links[c], c === 'google' ? 'Google Agenda' : 'Outlook', 'external')), ...(create ? [create] : []));
      bar.hidden = false;
    });
    return b;
  });
  const about = [w.work ? `${w.minutes} min avec Mia` : `${w.minutes} min`, w.people.length && `avec ${w.people.join(', ')}`].filter(Boolean).join(' · ');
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

// ---------- Carte de lieux ----------
const MAP_H = 220;
const MAP_VIEWS = 30;
const mapViews = new Map(); // bloc → { view, picked } : un fil redessiné garde la carte là où l'utilisateur l'a laissée
/** Carte OpenStreetMap dessinée ici : tuiles, repères numérotés, déplacement à la souris, zoom. */
function osmMap(frame, places, { id, picked }) {
  const layer = el('div', { className: 'w-map-tiles' });
  const pins = places.map((p, i) => {
    const b = el('button', { type: 'button', className: 'w-map-pin', textContent: String(i + 1), title: placeName(p), ariaLabel: placeName(p), hidden: true });
    b.addEventListener('click', (e) => { e.stopPropagation(); pick(i); picked(i); });
    return b;
  });
  const note = el('div', { className: 'w-map-note', role: 'status', hidden: true });
  const say = (text) => { note.textContent = text; note.hidden = !text; };
  const credit = el('a', { className: 'w-map-credit', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener noreferrer', textContent: '© OpenStreetMap' });
  credit.addEventListener('click', (e) => e.stopPropagation());
  const kept = mapViews.get(id);
  let view = kept?.view || null; let moved = !!kept; let on = kept?.picked ?? -1; let width = 0;
  const shown = new Map(); // tuile → image
  const remember = () => {
    mapViews.delete(id); mapViews.set(id, { view, picked: on });
    for (const k of [...mapViews.keys()].slice(0, Math.max(0, mapViews.size - MAP_VIEWS))) mapViews.delete(k);
  };
  const draw = () => {
    if (!view || !width) return;
    const want = tiles(view, width, MAP_H);
    const ids = new Set(want.map((t) => t.id));
    for (const [k, img] of shown) if (!ids.has(k)) { img.remove(); shown.delete(k); }
    for (const t of want) {
      let img = shown.get(t.id);
      if (!img) {
        img = el('img', { alt: '', draggable: false, decoding: 'async' });
        img.addEventListener('error', () => { img.hidden = true; }); // hors ligne ou serveur filtré : fond uni, repères gardés
        img.src = tileUrl(t);
        layer.append(img); shown.set(t.id, img);
      }
      img.style.transform = `translate(${t.left}px, ${t.top}px)`;
    }
    places.forEach((p, i) => {
      pins[i].hidden = !located(p);
      if (!located(p)) return;
      const at = place(view, width, MAP_H, p);
      pins[i].style.transform = `translate(${at.left}px, ${at.top}px)`;
      pins[i].classList.toggle('on', i === on);
    });
  };
  const frameAll = () => { if (width) view = fit(places, width, MAP_H); };
  const move = (next) => { view = next; moved = true; remember(); draw(); };
  const pick = (i) => {
    on = i;
    if (located(places[i]) && view) return move({ lat: places[i].lat, lon: places[i].lon, zoom: Math.max(view.zoom, 15) });
    draw();
  };
  const tools = el('div', { className: 'w-map-tools' },
    tool('plus', 'Zoomer', () => view && move(zoomed(view, 1))), tool('minus', 'Dézoomer', () => view && move(zoomed(view, -1))),
    places.length > 1 && tool('expand', 'Voir tous les lieux', () => { on = -1; picked(-1); frameAll(); moved = false; mapViews.delete(id); draw(); }));
  frame.append(layer, ...pins, tools, note, credit);
  // Déplacement à la souris ; un double-clic zoome.
  let drag = null;
  frame.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !view || e.target.closest('button, a')) return;
    drag = { x: e.clientX, y: e.clientY }; frame.setPointerCapture(e.pointerId); frame.classList.add('dragging');
  });
  frame.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const next = pan(view, drag.x - e.clientX, drag.y - e.clientY);
    drag = { x: e.clientX, y: e.clientY };
    move(next);
  });
  const drop = () => { drag = null; frame.classList.remove('dragging'); };
  frame.addEventListener('pointerup', drop); frame.addEventListener('pointercancel', drop);
  frame.addEventListener('dblclick', (e) => { if (view && !e.target.closest('button, a')) move(zoomed(view, 1)); });
  new ResizeObserver(() => {
    const w = frame.clientWidth;
    if (!w || w === width) return;
    width = w;
    if (!moved || !view) frameAll();
    draw();
  }).observe(frame);
  // Lieux donnés par leur adresse : cherchés un par un (une demande par seconde), la carte se cadre à mesure.
  const missing = places.filter((p) => !located(p));
  (async () => {
    let n = 0;
    for (const p of missing) {
      n++;
      if (!frame.isConnected && n > 1) return; // fil redessiné : la carte suivante reprend, avec ce qui est déjà trouvé
      say(missing.length > 1 ? `Recherche des adresses… ${n} sur ${missing.length}` : 'Recherche de l’adresse…');
      try {
        let at = null;
        for (const q of placeQueries(p)) { at = await locate(q); if (at) break; }
        if (at) Object.assign(p, at); else p.lost = true;
      } catch { for (const q of missing) if (!located(q)) q.lost = true; break; } // service injoignable : inutile d'insister
      if (!moved) frameAll();
      draw(); picked(on);
    }
    say(places.some(located) ? '' : 'Lieux non situés : la recherche d’adresse n’a rien donné.');
    picked(on);
  })();
  return { pick };
}
function map(fig, src, ctx) {
  const m = parseMap(src);
  const places = m.places.map((p) => ({ ...p }));
  const frame = el('div', { className: 'w-map' });
  const rows = places.map((p, i) => {
    const about = [p.note, p.name && p.address].filter(Boolean).join(' · ');
    const b = el('button', { type: 'button', className: 'w-place', ariaPressed: 'false' },
      el('span', { className: 'w-pin', textContent: String(i + 1) }),
      el('span', { className: 'w-place-text' }, el('span', { className: 'w-text', textContent: placeName(p) }), about && el('small', { textContent: about, title: about })));
    b.addEventListener('click', () => { show.pick(i); mark(i); });
    const out = (href, name, title) => {
      const a = el('a', { className: 'w-tool', href, target: '_blank', rel: 'noopener noreferrer', title, ariaLabel: title }, icon(name));
      a.addEventListener('click', (e) => e.stopPropagation());
      return a;
    };
    return el('li', {}, b, el('span', { className: 'visual-tools' }, p.url && out(p.url, 'link', 'Ouvrir la page du lieu'), out(mapsLink(p), 'external', 'Ouvrir dans Google Maps')));
  });
  const mark = (on) => rows.forEach((li, i) => {
    li.firstChild.setAttribute('aria-pressed', String(i === on));
    li.classList.toggle('lost', !!places[i].lost);
    li.firstChild.title = places[i].lost ? 'Non situé sur la carte' : '';
  });
  let show;
  if (ctx.mapKey) {
    // Clé Google Maps : carte intégrée de Google, un lieu à la fois (celui choisi dans la liste).
    const view = el('iframe', { className: 'w-map-frame', title: 'Carte Google Maps', referrerPolicy: 'no-referrer-when-downgrade', allowFullscreen: true });
    show = { pick: (i) => { view.src = embedUrl(ctx.mapKey, places[i]); } };
    frame.append(view);
    frame.classList.add('google');
    show.pick(0); mark(0);
  } else {
    show = osmMap(frame, places, { id: src, picked: mark });
    mark(mapViews.get(src)?.picked ?? -1);
  }
  const count = places.length > 1 ? `${places.length} lieux` : '';
  fig.append(head('pin', m.title || (places.length > 1 ? 'Carte' : placeName(places[0])), el('span', { className: 'w-count', textContent: count })), frame, el('ul', { className: 'w-places' }, ...rows));
}

// ---------- Temps d'une journée (Tempo) ----------
// Ce qui est montré est ce qui est saisi, ligne par ligne ; une ligne saisie est gardée telle quelle, jamais renvoyée.
function time(fig, src, ctx) {
  const t = parseTimes(src);
  const can = ctx.active && !!ctx.time;
  const list = el('ul', { className: 'w-times' });
  const count = el('span', { className: 'w-count' });
  const note = el('span', { className: 'w-hint', role: 'status' });
  const go = el('button', { type: 'button', className: 'w-main' });
  const left = () => t.rows.filter((r) => !r.done);
  let busy = false; let sure = false;
  const commit = () => ctx.change(timesSrc(t));
  const say = (text, bad) => { note.textContent = text; note.classList.toggle('w-problem', !!bad); };
  const paint = () => {
    const sum = timesTotal(t.rows) + (t.logged || 0);
    count.textContent = t.required ? `${durationText(sum)} sur ${durationText(t.required)}` : durationText(sum);
    count.classList.toggle('over', !!t.required && sum > t.required);
    count.title = [t.logged ? `dont ${durationText(t.logged)} déjà dans Tempo` : '', t.logged === null ? 'Heures déjà saisies inconnues' : ''].filter(Boolean).join('');
    go.textContent = sure ? 'Saisir quand même' : `Saisir ${durationText(timesTotal(left()))} dans Tempo`;
    go.disabled = busy || !left().length;
    bar.hidden = !can || !left().length;
  };
  const edited = () => { sure = false; say(''); paint(); commit(); };
  const row = (r) => {
    const ro = !can || r.done || busy;
    const field = (cls, value, label, read) => {
      const input = el('input', { type: 'text', className: cls, value, readOnly: ro, spellcheck: cls === 'w-time-note', ariaLabel: label, title: label, placeholder: cls === 'w-time-issue' ? 'PROJ-123' : cls === 'w-time-note' ? 'Commentaire' : '' });
      input.addEventListener('change', () => { if (ro) return; input.classList.toggle('bad', !read(input.value, input)); edited(); });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
      return input;
    };
    const about = el('span', { className: 'w-time-about' });
    const describe = () => {
      // Plusieurs lignes sur le même ticket : c'est leur origine qui les distingue.
      const same = t.rows.filter((x) => x.issue === r.issue).length > 1;
      about.textContent = (same ? [r.from, r.title] : [r.title, r.from]).filter(Boolean).join(' · '); about.title = about.textContent;
    };
    describe();
    // Une valeur illisible n'est jamais remplacée en silence : la ligne reste à corriger, et la saisie l'attend.
    const span = field('w-time-span', r.minutes ? durationText(r.minutes) : '', 'Durée', (v, input) => { const m = parseDuration(v); r.minutes = m || 0; if (m) input.value = durationText(m); return !!m; });
    const issue = field('w-time-issue', r.issue, 'Ticket', (v, input) => {
      const key = v.trim().toUpperCase(); const ok = ISSUE.test(key);
      if (key !== r.issue) { r.title = ''; describe(); }
      r.issue = ok ? key : ''; if (ok) input.value = key;
      return ok;
    });
    const comment = field('w-time-note', r.comment, 'Commentaire', (v) => { r.comment = v.replace(/\s+/g, ' ').trim().slice(0, 300); return true; });
    const end = r.done ? el('span', { className: 'w-in-todo', title: 'Saisi dans Tempo' }, icon('check'))
      : can && tool('trash', 'Retirer cette ligne', () => { if (busy) return; t.rows.splice(t.rows.indexOf(r), 1); fill(); edited(); });
    return el('li', { className: r.done ? 'done' : '' }, el('div', { className: 'w-time-top' }, span, issue, about, el('span', { className: 'visual-tools' }, end)), comment);
  };
  const fill = () => list.replaceChildren(...t.rows.map(row));
  const add = can && tool('plus', 'Ajouter une ligne', () => {
    if (busy) return;
    t.rows.push({ issue: '', title: '', minutes: Math.max(0, (t.required || 0) - (t.logged || 0) - timesTotal(t.rows)), comment: '', from: '', done: false });
    fill(); edited(); list.lastChild.querySelector('.w-time-issue').focus();
  });
  go.addEventListener('click', async () => {
    if (busy) return;
    const rows = left();
    const wrong = rows.find((r) => !r.issue || !r.minutes);
    if (wrong) {
      const li = list.children[t.rows.indexOf(wrong)];
      const input = li.querySelector(wrong.issue ? '.w-time-span' : '.w-time-issue');
      input.classList.add('bad'); input.focus();
      return say(wrong.issue ? 'Durée à écrire « 1 h 30 » ou « 45 min ».' : 'Choisissez le ticket de cette ligne.', true);
    }
    busy = true; fill(); paint(); say('Vérification de Tempo…');
    try {
      const warning = await ctx.time({ day: t.day, rows, sure, known: (t.logged || 0) + timesTotal(t.rows.filter((r) => r.done)), onRow: (i) => { rows[i].done = true; commit(); say(`Saisie dans Tempo… ${i + 1} sur ${rows.length}`); } });
      if (warning) { sure = true; say(warning, true); } else { sure = false; say(''); }
    } catch (e) {
      sure = false; say(e.message || String(e), true);
    }
    busy = false; fill(); paint();
  });
  const bar = el('div', { className: 'w-bar' }, note, go);
  fill(); paint();
  if (t.logged === null && can && left().length) say('Heures déjà saisies inconnues : vérifiez dans Tempo.');
  fig.append(head('timer', `Temps du ${timesDay(t.day)}`, count, el('span', { className: 'visual-tools' }, add)), list, bar);
}

// ---------- Tri des messages reçus ----------
function triage(fig, src, ctx) {
  const l = parseTriage(src);
  // Sans le module Liste de tâches, ni to-do ni rappel : une telle proposition redevient « à décider ».
  const allowed = Object.keys(DECISIONS).filter((k) => ctx.todo || !DECISIONS[k].todo);
  for (const e of l.items) if (!e.done && !allowed.includes(e.choice)) e.choice = '';
  const ready = () => l.items.filter((e) => e.choice && !e.done);
  const count = el('span', { className: 'w-count' });
  const hint = el('span', { className: 'w-hint', role: 'status' });
  const go = el('button', { type: 'button', className: 'w-main' });
  const bar = el('div', { className: 'w-bar' }, hint, go);
  let busy = false;
  const row = (e) => {
    const about = [e.source, e.at && ageLabel(e.at)].filter(Boolean).join(' · ');
    const name = e.who || e.text;
    const open = e.url && el('a', { className: 'w-tool', href: e.url, target: '_blank', rel: 'noopener noreferrer', title: 'Ouvrir le message', ariaLabel: `Ouvrir le message : ${name}` }, icon('external'));
    if (open) open.addEventListener('click', (ev) => ev.stopPropagation());
    const buttons = allowed.map((k) => {
      const b = el('button', { type: 'button', className: 'w-decide', title: DECISIONS[k].name, ariaLabel: DECISIONS[k].name }, icon(DECISIONS[k].icon), el('span', { textContent: DECISIONS[k].name }));
      b.addEventListener('click', () => { if (busy) return; e.choice = e.choice === k ? '' : k; mark(); paint(); ctx.change(triageSrc(l)); });
      return b;
    });
    const mark = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(allowed[i] === e.choice)));
    const choice = e.done || !ctx.active
      ? e.choice && el('div', { className: 'w-decided' }, icon(e.done ? 'check' : DECISIONS[e.choice].icon), DECISIONS[e.choice].name)
      : el('div', { className: 'w-decisions', role: 'group', ariaLabel: `Décision : ${name}` }, ...buttons);
    mark();
    return el('li', { className: e.done ? 'done' : '' },
      el('div', { className: 'w-from' }, e.who && el('b', { textContent: e.who, title: e.who }), about && el('small', { textContent: about, title: about }), open && el('span', { className: 'visual-tools' }, open)),
      el('div', { className: 'w-text', textContent: e.text }), choice);
  };
  const rows = el('ul', { className: 'w-triage' });
  const paint = () => {
    const done = l.items.filter((e) => e.done).length; const left = l.items.length - done; const n = ready().length;
    count.textContent = done ? `${done} sur ${l.items.length}` : `${l.items.length} élément${l.items.length > 1 ? 's' : ''}`;
    bar.hidden = !ctx.active || !left;
    go.textContent = n > 1 ? `Valider les ${n} décisions` : 'Valider';
    go.disabled = busy || !n;
    hint.textContent = n === left ? '' : left - n > 1 ? `${left - n} à décider` : '1 à décider';
  };
  const list = () => { rows.replaceChildren(...l.items.map(row)); paint(); };
  go.addEventListener('click', async () => {
    const batch = ready();
    if (busy || !batch.length) return;
    busy = true; paint();
    try {
      const tasks = batch.filter((e) => e.choice === 'todo');
      const res = tasks.length ? await ctx.todo(tasks.map(triageTodo)) : null;
      const old = (res?.skipped || []).filter((s) => s.reason !== 'déjà présente');
      if (old.length) ctx.warn(`Pas ajouté à la to-do : ${old.map((s) => `« ${s.title} » (${s.reason})`).join(', ')}.`);
    } catch (err) { busy = false; paint(); return ctx.warn(`Tâches non ajoutées : ${err.message || err}`); }
    for (const e of batch) e.done = true;
    busy = false; list();
    ctx.change(triageSrc(l));
    const text = triageAsk(batch);
    if (text) ctx.send(text);
  });
  list();
  fig.append(head('sort', l.title || 'À traiter', count), rows, bar);
}

const SHOW = { choices, actions, draft, slots, ticket, map, triage, time };
const WAIT = { choices: ['checklist', 'Mia prépare les choix…'], actions: ['checklist', 'Mia liste les actions…'], draft: ['pen', 'Mia rédige le brouillon…'], slots: ['calendar', 'Mia prépare les créneaux…'], ticket: ['flag', 'Mia prépare la carte…'], map: ['pin', 'Mia prépare la carte des lieux…'], triage: ['sort', 'Mia trie vos messages…'], time: ['timer', 'Mia prépare la saisie de temps…'] };

/**
 * Remplit un widget. `ctx` : active (réponse terminée et gardée), last (dernier message de la conversation), writing,
 * change(src), send(texte), fill(texte), warn(texte), redraw(), todo(tâches) et ticket (absents sans le module), calendars,
 * mapKey : clé Google Maps (vide : carte OpenStreetMap) ;
 * time({ day, rows, known, sure, onRow }) : saisit dans Tempo, ou rend un avertissement à confirmer (absent sans Tempo) ;
 * focus({ issue, title, url }) : lance le minuteur (absent si décoché) ; ticketLive(ticket) : { read, move, assign, recent } quand Mia lit elle-même le service, null sinon.
 */
export function showWidget(fig, src, ctx) {
  const kind = fig.dataset.kind;
  fig.classList.add('widget', `widget-${kind}`); // jamais le nom seul : `.actions` est la barre d'actions des messages
  // Le brouillon s'écrit sous les yeux de l'utilisateur ; les autres attendent d'être complets.
  // La carte attend la fin de la réponse : redessinée à chaque mot, elle rechargerait son fond et ses adresses.
  if (ctx.writing && (kind === 'map' || (fig.dataset.open && kind !== 'draft'))) {
    fig.classList.add('pending');
    fig.append(icon(WAIT[kind][0]), WAIT[kind][1]);
    return;
  }
  try { SHOW[kind](fig, src, ctx); } catch (e) {
    if (!(fig.dataset.open && ctx.writing)) throw e;
    fig.replaceChildren(icon(WAIT[kind][0]), WAIT[kind][1]); fig.classList.add('pending');
  }
}
