// Document Mia affiché dans le chat (expérimental, lib/doc.js) : il prend la place du fil. Tous les messages restent dans la page,
// à leur rang (épingles, corrections, annulation s'y fient) : la feuille de style n'en montre que le document et, collée en bas,
// la dernière réponse de Mia. La barre du haut mène aux échanges, aux versions et à l'écriture libre.
import { renderMarkdown } from '../lib/markdown.js';
import { docsOn, docMessage, docTitle, pushVersion, applyEdits, insertAfter } from '../lib/doc.js';
import { pinTitle } from '../lib/pins.js';
import { icon } from './icons.js';

const inert = (src) => { const t = document.createElement('template'); t.innerHTML = renderMarkdown(src, { tasks: true, visuals: true }); return t.content; };
const blockCount = (src) => inert(src).children.length;
/** Ce qui se surligne : les blocs, et dans une liste ou un tableau, chaque puce ou ligne. */
const units = (root) => [...root.children].flatMap((b) => (b.matches('ul, ol') ? [...b.children] : b.matches('.table-wrap') ? [...b.querySelectorAll('tr')] : [b]));
const unitKey = (n) => `${n.tagName}|${n.matches('figure') ? n.outerHTML : n.textContent.replace(/\s+/g, ' ').trim()}`;
const when = (at) => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(at);

/**
 * `ctx` : { el, settings(), conv(), messagesEl, bar, render(options), store(conv, msg, before, doc), edits (corrections annulables),
 *   note(text, mark, ms, undo), banner(text), busy(conv), finish() (ferme les corrections sur place) }.
 */
export function mountDocs(ctx) {
  const { el, messagesEl, bar } = ctx;
  const inThread = new Set();       // conversations dont on regarde les échanges plutôt que le document
  const quiet = new WeakSet();      // dernières réponses masquées par l'utilisateur
  let flash = null;                 // { msg, before } : passages à surligner, jusqu'au message suivant
  let menu = false;                 // liste des versions dépliée
  let writing = null;               // écriture en cours : { conv, msg, block (null : tout le document), area, node, base, doc, timer }
  let shown = null;                 // { conv, inDoc } du dernier affichage

  const docOf = (conv) => (docsOn(ctx.settings()) ? docMessage(conv) : null);
  const inDoc = (conv) => !!docOf(conv) && !inThread.has(conv.id);

  /** Nouveau texte du document, l'ancien rangé dans ses versions. Rend le correctif annulable. */
  function write(conv, msg, text, { by, label, show = true, version = true, quietly = false }) {
    const was = msg.text;
    if (text === was) return null;
    const doc = version ? pushVersion(msg.doc, { text: was, by, label }) : msg.doc;
    const index = conv.messages.indexOf(msg);
    // Repérés par leur ligne dans l'ancien texte : plus valables. Mia reçoit de toute façon le document à jour.
    if (conv.ticks) conv.ticks = conv.ticks.filter((t) => t.index !== index);
    for (let i = ctx.edits.length - 1; i >= 0; i--) if (ctx.edits[i].msg === msg && !ctx.edits[i].doc) ctx.edits.splice(i, 1);
    delete msg.filled; delete msg.api;
    msg.text = text; msg.doc = doc;
    ctx.store(conv, msg, was, doc);
    if (quietly) return null;
    if (show) flash = { msg, before: was };
    const edit = { conv, msg, at: Date.now(), doc: { was, now: text } };
    ctx.edits.push(edit);
    if (ctx.conv() === conv) { ctx.render({ stay: true }); if (show) reveal(); }
    return edit;
  }

  function undo(edit) {
    const { conv, msg, doc: { was, now } } = edit;
    const at = ctx.edits.indexOf(edit);
    if (at >= 0) ctx.edits.splice(at, 1);
    commit();
    if (!conv.messages.includes(msg) || msg.text !== now) { ctx.banner('Annulation impossible : le document a changé depuis. Ses versions précédentes sont dans la barre du document.'); return; }
    const versions = msg.doc?.versions || [];
    if (msg.doc && versions.at(-1)?.text === was) msg.doc = { ...msg.doc, versions: versions.slice(0, -1) };
    flash = null;
    write(conv, msg, was, { version: false, quietly: true });
    ctx.note('Changement annulé', 'history', 3000);
    if (ctx.conv() === conv) ctx.render({ stay: true });
  }

  /** Amène à l'écran le premier passage changé, s'il n'y est pas. */
  function reveal() {
    const first = messagesEl.querySelector('.doc-page .doc-new');
    if (!first || !inDoc(ctx.conv())) return;
    const [a, b] = [first.getBoundingClientRect(), messagesEl.getBoundingClientRect()];
    if (a.top < b.top || a.top > b.top + b.height * 0.6) messagesEl.scrollTop += a.top - b.top - b.height * 0.25;
  }

  // ---------- Ouvrir, fermer ----------
  function make(conv, msg) {
    if (docMessage(conv)) return;
    ctx.finish();
    msg.doc = { at: Date.now(), versions: [] };
    delete msg.api;
    ctx.store(conv, msg, msg.text, msg.doc);
    inThread.delete(conv.id);
    ctx.render();
  }
  function unmake(conv, msg) {
    commit();
    menu = false; flash = null;
    delete msg.doc; delete msg.api;
    ctx.store(conv, msg, msg.text, null);
    ctx.render();
  }
  /** Une autre réponse de la conversation, à la suite du document. */
  function add(conv, reply) {
    commit(); ctx.finish();
    const msg = docOf(conv);
    if (!msg) return;
    inThread.delete(conv.id);
    quiet.add(reply);
    const edit = write(conv, msg, `${msg.text.trimEnd()}\n\n${reply.text.trim()}`, { by: 'moi', label: `Ajout de « ${pinTitle(reply.text).slice(0, 60)} »` });
    if (edit) ctx.note('Réponse ajoutée au document', 'note', 9000, () => { if (ctx.edits.includes(edit)) undo(edit); });
  }
  function toggle(conv, doc) {
    commit();
    if (doc) inThread.delete(conv.id); else inThread.add(conv.id);
    menu = false;
    if (ctx.conv() === conv) ctx.render();
  }

  // ---------- Changement demandé à Mia ----------
  /** `reply` : la réponse en cours, qui portera « Annuler ». Plusieurs changements dans une même réponse s'annulent ensemble. */
  function edit(conv, args, reply) {
    commit(); ctx.finish();
    const msg = docOf(conv);
    if (!msg) return "Erreur : aucun document n'est ouvert dans cette conversation.";
    const before = msg.text;
    const next = applyEdits(before, args);
    const first = ctx.edits.findLast((x) => x.doc && x.reply === reply && x.msg === msg && x.doc.now === before);
    const again = first && msg.doc.versions?.at(-1)?.text === first.doc.was;
    if (reply) reply.docEdit = true;
    const made = write(conv, msg, next, { by: 'mia', label: String(args.summary || '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Changement de Mia', version: !again });
    if (made) {
      made.reply = reply;
      if (first) {
        made.doc.was = first.doc.was;
        ctx.edits.splice(ctx.edits.indexOf(first), 1);
        if (ctx.conv() === conv) { flash = { msg, before: first.doc.was }; ctx.render({ stay: true }); reveal(); }
      }
    }
    return "Fait : le document affiché est à jour. Dis en une phrase ce qui a changé, sans recopier le texte.";
  }

  // ---------- Écrire soi-même ----------
  const fit = (area) => { const top = messagesEl.scrollTop; area.style.height = 'auto'; area.style.height = `${area.scrollHeight + 2}px`; messagesEl.scrollTop = top; };
  function open(conv, msg, block) {
    commit(); ctx.finish();
    if (ctx.busy(conv)) { ctx.note('Mia travaille sur le document : vous pourrez y écrire dès qu’elle aura fini', 'info', 4000); return; }
    const whole = block === null;
    const area = el('textarea', { className: `doc-area${whole ? ' whole' : ''}`, value: whole ? msg.text : '', rows: whole ? 12 : 3, spellcheck: true,
      ariaLabel: whole ? 'Texte du document' : 'Texte à ajouter', placeholder: 'Écrivez ici. « ## » pour un titre, « - » pour une puce, « - [ ] » pour une case' });
    writing = { conv, msg, block, area, base: msg.text, doc: msg.doc, node: area };
    const mine = writing;
    if (!whole) {
      const ok = el('button', { type: 'button', className: 'primary', textContent: 'Ajouter', title: 'Ajouter au document (⌘ ou Ctrl + Entrée)' });
      const no = el('button', { type: 'button', textContent: 'Annuler' });
      ok.addEventListener('click', () => commit());
      no.addEventListener('click', cancel);
      mine.node = el('div', { className: 'doc-write' }, area, el('div', { className: 'doc-write-acts' }, ok, no));
    }
    area.addEventListener('input', () => {
      fit(area);
      if (!whole) return;
      // Écrit au fil de la frappe : un panneau fermé ne perd rien.
      clearTimeout(mine.timer);
      mine.timer = setTimeout(() => { if (writing === mine) keep(mine); }, 1200);
    });
    area.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); commit(); }
      if (e.key === 'Escape' && (whole || !area.value.trim())) { e.preventDefault(); if (whole) commit(); else cancel(); }
    });
    ctx.render({ stay: true });
    fit(area);
    area.focus({ preventScroll: true });
    if (!whole) mine.node.scrollIntoView({ block: 'nearest' });
    if (whole) area.setSelectionRange(0, 0);
  }
  /** Texte entier : enregistré sans rien redessiner. Vide, il n'est pas gardé. */
  function keep(w) {
    if (!w.conv.messages.includes(w.msg) || !w.area.value.trim()) return;
    write(w.conv, w.msg, w.area.value, { by: 'moi', label: 'Écrit à la main', quietly: true });
  }
  /** Ferme l'écriture ouverte en gardant ce qui est écrit. */
  function commit() {
    if (!writing) return;
    const w = writing;
    writing = null;
    clearTimeout(w.timer);
    const { conv, msg, block, area } = w;
    if (!conv.messages.includes(msg)) return;
    if (block === null) {
      if (!area.value.trim()) ctx.banner('Un document ne peut pas être vide : son texte d’avant est gardé.');
      keep(w);
      if (msg.text !== w.base) { flash = null; ctx.edits.push({ conv, msg, at: Date.now(), doc: { was: w.base, now: msg.text } }); }
    } else if (area.value.trim()) { flash = null; write(conv, msg, insertAfter(msg.text, block, area.value, blockCount), { by: 'moi', label: 'Texte ajouté', show: false }); }
    if (ctx.conv() === conv) ctx.render({ stay: true });
  }
  function cancel() {
    const w = writing;
    if (!w) return;
    writing = null;
    clearTimeout(w.timer);
    if (w.block === null && w.msg.text !== w.base && w.conv.messages.includes(w.msg)) {
      w.msg.doc = w.doc;
      write(w.conv, w.msg, w.base, { version: false, quietly: true });
    }
    ctx.render({ stay: true });
  }

  // ---------- Versions ----------
  function restore(conv, msg, v) {
    commit(); ctx.finish();
    menu = false;
    const edit = write(conv, msg, v.text, { by: 'moi', label: `Retour à la version du ${when(v.at)}` });
    if (!edit) { paintBar(conv); return; }
    ctx.note('Version reprise', 'history', 9000, () => { if (ctx.edits.includes(edit)) undo(edit); });
  }

  // ---------- Affichage ----------
  function paintBar(conv) {
    const msg = docOf(conv);
    bar.hidden = !msg;
    if (!msg) { bar.replaceChildren(); return; }
    const doc = inDoc(conv);
    const versions = msg.doc.versions || [];
    const button = (props, ...kids) => el('button', { type: 'button', ...props }, ...kids);
    const title = button({ className: 'pin-go', title: doc ? 'Revenir en haut du document' : 'Afficher le document' }, icon('note'), el('span', { className: 't', textContent: docTitle(conv, msg) }));
    title.addEventListener('click', () => { if (inDoc(conv)) messagesEl.scrollTop = 0; else toggle(conv, true); });
    const row = el('div', { className: 'pin-row' }, title);
    if (doc && writing?.msg === msg && writing.block === null) {
      const no = button({ className: 'icon', title: 'Abandonner ce que je viens d’écrire', ariaLabel: 'Abandonner' }, icon('x'));
      no.addEventListener('click', cancel);
      const ok = button({ className: 'pin-text doc-done', textContent: 'Terminer', title: 'Garder et relire (Échap)' });
      ok.addEventListener('click', () => commit());
      row.append(no, ok);
    } else {
      if (doc) {
        const more = button({ className: `icon doc-versions${menu ? ' on' : ''}`, title: 'Versions du document', ariaLabel: 'Versions du document', ariaExpanded: String(menu) }, icon('history'));
        more.addEventListener('click', () => { menu = !menu; paintBar(conv); });
        const pen = button({ className: 'icon doc-pen', title: 'Écrire dans tout le document', ariaLabel: 'Écrire dans tout le document' }, icon('pen'));
        pen.addEventListener('click', () => open(conv, msg, null));
        row.append(more, pen);
      }
      const sw = button({ className: 'pin-text doc-switch', textContent: doc ? 'Conversation' : 'Document', title: doc ? 'Revoir la conversation : vos questions et les réponses de Mia' : 'Revenir au document' });
      sw.addEventListener('click', () => toggle(conv, !doc));
      row.append(sw);
    }
    const list = doc && menu && el('div', { className: 'pin-list doc-list' },
      ...(versions.length ? [...versions].reverse().map((v) => {
        const b = button({ className: 'pin-go', title: 'Reprendre le document tel qu’il était avant ce changement. La version actuelle est gardée.' },
          icon(v.by === 'mia' ? 'sparkles' : 'pen'), el('span', { className: 't', textContent: `Avant : ${v.label}` }), el('span', { className: 'pin-state', textContent: when(v.at) }));
        b.addEventListener('click', () => restore(conv, msg, v));
        return b;
      }) : [el('p', { className: 'doc-none', textContent: 'Aucune version précédente pour l’instant.' })]),
      (() => { const b = button({ className: 'pin-go doc-off-btn', title: 'Le texte actuel reste dans la conversation ; ses versions sont oubliées' }, icon('chat'), el('span', { className: 't', textContent: 'Redevenir une simple réponse' })); b.addEventListener('click', () => unmake(conv, msg)); return b; })());
    bar.replaceChildren(row, ...(list ? [list] : []));
  }

  /** À appeler avant de redessiner `conv` ; rend la position de lecture à garder dans le document, ou null pour suivre l'usage du fil. */
  function before(conv) {
    if (writing && (writing.conv !== conv || !conv.messages.includes(writing.msg) || !inDoc(conv))) { const w = writing; commit(); if (writing === w) writing = null; }
    const doc = inDoc(conv);
    const top = doc ? (shown?.conv === conv.id && shown.inDoc ? messagesEl.scrollTop : 0) : null;
    if (shown?.conv !== conv.id) menu = false;
    shown = { conv: conv.id, inDoc: doc };
    messagesEl.classList.toggle('doc-view', doc);
    paintBar(conv);
    return { top, focus: !!writing && document.activeElement === writing.area };
  }
  /** Une fois les messages en place : le document, et la dernière réponse en bas. */
  function after(conv, was) {
    if (!inDoc(conv)) return;
    const at = conv.messages.indexOf(docOf(conv));
    const last = conv.messages.length - 1;
    conv.messages.forEach((m, i) => {
      const node = messagesEl.children[i];
      const reply = i === last && i !== at && m.role === 'assistant' && !m.compact && !m.cleared && !conv.live && !quiet.has(m);
      node.classList.toggle('doc-page', i === at);
      node.classList.toggle('doc-reply', reply);
      if (reply) dressReply(conv, m, node);
    });
    if (was.focus && writing) writing.area.focus({ preventScroll: true });
  }
  function dressReply(conv, m, node) {
    const close = el('button', { type: 'button', className: 'icon doc-close', title: 'Masquer cette réponse (elle reste dans la conversation)', ariaLabel: 'Masquer' }, icon('x'));
    close.addEventListener('click', () => { quiet.add(m); ctx.render({ stay: true }); });
    const edit = m.docEdit && ctx.edits.findLast((x) => x.doc && x.reply === m);
    const acts = [];
    if (edit && docOf(conv)?.text === edit.doc.now) {
      const b = el('button', { type: 'button', className: 'doc-undo', textContent: 'Annuler', title: 'Remettre le document comme avant cette réponse' });
      b.addEventListener('click', () => undo(edit));
      acts.push(b);
    }
    node.classList.toggle('short', !!m.docEdit);
    node.append(el('div', { className: 'doc-reply-acts' }, ...acts, close));
  }

  /** Corps d'un message, avant que ses ajouts (tableaux, visuels) n'y prennent place : rang des blocs, passages changés. */
  function mark(body, conv, msg) {
    if (msg !== docOf(conv) || !inDoc(conv)) return;
    [...body.children].forEach((b, i) => { b.dataset.block = i; });
    if (flash?.msg !== msg) return;
    const old = new Set(units(inert(flash.before)).map(unitKey));
    for (const n of units(body)) if (!old.has(unitKey(n))) n.classList.add('doc-new');
  }
  /** Document affiché : où écrire, entre deux blocs et à la fin. */
  function dress(node, body, conv, msg) {
    if (msg !== docOf(conv) || !inDoc(conv)) return;
    if (writing?.msg === msg && writing.block === null) { body.replaceWith(writing.node); requestAnimationFrame(() => { if (writing) fit(writing.area); }); return; }
    const blocks = [...body.children].filter((b) => b.dataset.block !== undefined);
    const place = (i) => {
      if (writing?.msg === msg && writing.block === i) return writing.node;
      const b = el('button', { type: 'button', title: 'Écrire ici', ariaLabel: 'Écrire ici' }, icon('plus'));
      b.addEventListener('click', (e) => { e.stopPropagation(); open(conv, msg, i); });
      return el('div', { className: 'doc-ins' }, b);
    };
    blocks.forEach((b, i) => b.before(place(i - 1)));
    const end = blocks.length - 1;
    if (writing?.msg === msg && writing.block === end) { body.after(writing.node); return; }
    const more = el('button', { type: 'button', className: 'doc-more' }, icon('plus'), el('span', { textContent: 'Ajouter du texte' }));
    more.addEventListener('click', () => open(conv, msg, end));
    body.after(more);
  }

  /** Bouton sous une réponse : en faire un document, ou l'ajouter à celui de la conversation. */
  function action(conv, msg) {
    if (!docsOn(ctx.settings()) || msg.compact || msg.cleared || msg.docEdit || !msg.text?.trim() || msg === docMessage(conv)) return null;
    const there = !!docMessage(conv);
    const label = there ? 'Ajouter au document' : 'En faire un document';
    const b = el('button', { type: 'button', className: 'to-doc', title: there ? label : `${label} : vous et Mia le modifiez ensuite sur place`, ariaLabel: label }, icon('note'));
    b.addEventListener('click', () => (docMessage(conv) ? add(conv, msg) : make(conv, msg)));
    return b;
  }

  window.addEventListener('pagehide', () => { if (writing?.block === null) keep(writing); });
  return { docOf, inDoc, title: (conv) => docTitle(conv), edit, undo, commit, toggle, before, after, mark, dress, action,
    /** Message envoyé : l'écriture en cours est gardée, les surlignages ont été vus. */
    sending: () => { commit(); flash = null; menu = false; } };
}
