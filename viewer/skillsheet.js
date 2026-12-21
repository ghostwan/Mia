// Fiche d'un skill (réglages, panneau, catalogue) : titre /commande, origine, description, consignes en Markdown rendu
// ou en source SKILL.md numérotée et colorée, copier, Modifier, menu ⋯. Et l'éditeur des consignes (numéros de ligne,
// bascule Éditer / Aperçu) du formulaire des réglages.
import { icon } from '../sidepanel/icons.js';
import { renderMarkdown } from '../lib/markdown.js';

function h(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (/^aria[A-Z]/.test(k)) n.setAttribute(`aria-${k.slice(4).toLowerCase()}`, v);
    else if (k === 'role' || k === 'style') n.setAttribute(k, v);
    else n[k] = v;
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k);
  return n;
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const quote = (v) => JSON.stringify(String(v ?? ''));

/** SKILL.md d'un skill (vue source) : en-tête lisible, sans la provenance interne. */
export function skillSource(s) {
  const head = [`name: ${quote(s.name || s.id)}`, `description: ${quote(s.description || '')}`];
  if (s.context) head.push(`mia-context: ${quote(s.context)}`);
  if (s.env?.length) head.push(`mia-env: ${quote(s.env.join(', '))}`);
  return `---\n${head.join('\n')}\n---\n\n${String(s.prompt || '').trim()}\n`;
}

/** Origine affichée sous le titre : intégré, perso, catalogue « X », dépôt. */
export function skillOrigin(s, settings, kind = '') {
  if (s.source?.catalog) {
    const name = (settings?.share?.catalogs || []).find((c) => c.id === s.source.catalog)?.name || s.source.catalog;
    return `du catalogue « ${name} »${s.source.version ? ` · v${s.source.version}` : ''}${s.source.pending ? ' · en attente de fusion' : ''}`;
  }
  if (s.repo) return 'du dépôt de skills';
  return s.custom || kind === 'custom' ? 'Skill perso' : 'Skill intégré';
}

// Coloration de la source : en-tête YAML (clé, valeur), titres, listes, blocs de code, `code` et **gras**.
function inline(t) {
  return esc(t).replace(/`([^`]+)`/g, '<span class="sk-c">`$1`</span>').replace(/\*\*([^*]+)\*\*/g, '<span class="sk-b">**$1**</span>');
}
export function highlight(text) {
  const lines = text.replace(/\n$/, '').split('\n');
  let front = lines[0] === '---' ? 1 : 0;
  let fence = false;
  return lines.map((l, i) => {
    if (front) {
      if (i > 0 && l === '---') { front = 0; return '<span class="sk-p">---</span>'; }
      if (i === 0) return '<span class="sk-p">---</span>';
      const kv = /^([\w-]+):(\s*)(.*)$/.exec(l);
      return kv ? `<span class="sk-k">${esc(kv[1])}</span>:${kv[2]}<span class="sk-s">${esc(kv[3])}</span>` : esc(l);
    }
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return `<span class="sk-f">${esc(l)}</span>`; }
    if (fence) return `<span class="sk-code">${esc(l)}</span>`;
    if (/^#{1,6}\s/.test(l)) return `<span class="sk-h">${esc(l)}</span>`;
    const li = /^(\s*)([-*+]|\d+[.)])(\s.*)$/.exec(l);
    if (li) return `${li[1]}<span class="sk-p">${esc(li[2])}</span>${inline(li[3])}`;
    return inline(l);
  });
}

let lastMode = 'preview';
/**
 * Carte des consignes : aperçu Markdown ou source numérotée, bouton copier.
 * `text` = Markdown à rendre (consignes) ; `source` = fichier à montrer en source (SKILL.md complet).
 */
export function skillCard(text, source = text) {
  const body = h('div', { className: 'sk-body' });
  const eye = h('button', { type: 'button', className: 'sk-seg-btn', title: 'Aperçu', ariaLabel: 'Aperçu' }, icon('eye'));
  const code = h('button', { type: 'button', className: 'sk-seg-btn', title: 'Source (SKILL.md)', ariaLabel: 'Source' }, icon('code'));
  const copy = h('button', { type: 'button', className: 'sk-icon-btn', title: 'Copier le SKILL.md', ariaLabel: 'Copier' }, icon('copy'));
  const show = (mode) => {
    lastMode = mode;
    eye.classList.toggle('on', mode === 'preview'); code.classList.toggle('on', mode === 'source');
    eye.setAttribute('aria-pressed', mode === 'preview'); code.setAttribute('aria-pressed', mode === 'source');
    if (mode === 'preview') {
      const md = h('div', { className: 'sk-md' });
      md.innerHTML = renderMarkdown(text || '');
      body.replaceChildren(md);
    } else {
      body.replaceChildren(h('ol', { className: 'sk-src' }, ...highlight(source).map((html) => { const li = h('li'); li.innerHTML = html || ' '; return li; })));
    }
  };
  eye.addEventListener('click', () => show('preview'));
  code.addEventListener('click', () => show('source'));
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(source); copy.replaceChildren(icon('check')); setTimeout(() => copy.replaceChildren(icon('copy')), 1400); } catch { /* presse-papiers refusé */ }
  });
  const card = h('div', { className: 'sk-card' }, h('div', { className: 'sk-tools' }, h('span', { className: 'sk-seg', role: 'group' }, eye, code), copy), body);
  show(lastMode);
  return card;
}

/** Menu ⋯ : [{ label, icon, run, danger }]. */
function moreMenu(items) {
  const btn = h('button', { type: 'button', className: 'sk-icon-btn', title: 'Plus d’actions', ariaLabel: 'Plus d’actions' }, icon('more'));
  const menu = h('div', { className: 'sk-menu', role: 'menu', hidden: true });
  for (const it of items) {
    const b = h('button', { type: 'button', role: 'menuitem', className: it.danger ? 'danger' : '' }, it.icon ? icon(it.icon) : null, it.label);
    b.addEventListener('click', () => { menu.hidden = true; it.run(); });
    menu.append(b);
  }
  btn.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.hidden = true; });
  return h('span', { className: 'sk-more' }, btn, menu);
}

/** Fenêtre de base : en-tête (titre, boutons, fermer), corps. Rend { dlg, head, body, close }. */
export function sheetDialog(title, { className = '' } = {}) {
  const dlg = h('dialog', { className: `sk-sheet ${className}`.trim() });
  const close = h('button', { type: 'button', className: 'sk-icon-btn sk-close', title: 'Fermer', ariaLabel: 'Fermer' }, icon('x'));
  close.addEventListener('click', () => dlg.close());
  const actions = h('div', { className: 'sk-actions' });
  const head = h('div', { className: 'sk-head' }, h('h2', { textContent: title, title }), actions, close);
  const body = h('div', { className: 'sk-main' });
  dlg.append(head, body);
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) { dlg.close(); return; } // clic sur le fond
    // « Copier » d'un bloc de code de l'aperçu.
    const cc = e.target.closest?.('.copy-code');
    if (cc) {
      e.preventDefault();
      navigator.clipboard.writeText(cc.closest('.code')?.querySelector('code')?.textContent || '').then(() => { cc.textContent = 'Copié'; setTimeout(() => { cc.textContent = 'Copier'; }, 1400); }).catch(() => {});
    }
  });
  dlg.tabIndex = -1;
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  dlg.focus(); // le focus va à la fenêtre (Échap ferme), pas au premier bouton
  return { dlg, head, actions, body, close: () => dlg.close() };
}

/**
 * Fiche d'un skill. `origin` : ligne sous le titre ; `onEdit` : bouton Modifier ; `onUse` : bouton Utiliser (chat) ;
 * `menu` : actions du menu ⋯ ; `source` : SKILL.md à montrer (sinon reconstruit) ; `details` : lignes de ⓘ.
 */
export function openSkillSheet(s, { origin = '', onEdit = null, onUse = null, menu = [], source = null, details = [] } = {}) {
  const d = sheetDialog(`/${s.id}`);
  const src = source || skillSource(s);
  const info = [s.name && s.name !== s.id ? `Nom : ${s.name}` : '', s.context ? `Contexte joint : ${s.context === 'tabs' ? 'onglets choisis' : s.context === 'history' ? 'historique' : s.context}` : '',
    s.env?.length ? `Variables d'environnement : ${s.env.join(', ')}` : '', ...details].filter(Boolean);
  const infoBox = h('ul', { className: 'sk-info', hidden: true }, ...info.map((t) => h('li', { textContent: t })));
  if (info.length) {
    const ib = h('button', { type: 'button', className: 'sk-icon-btn', title: 'Détails', ariaLabel: 'Détails' }, icon('info'));
    ib.addEventListener('click', () => { infoBox.hidden = !infoBox.hidden; ib.classList.toggle('on', !infoBox.hidden); });
    d.actions.append(ib);
  }
  if (onUse) {
    const use = h('button', { type: 'button', className: 'sk-btn', title: `Préparer /${s.id} dans la saisie` }, 'Utiliser');
    use.addEventListener('click', () => { d.close(); onUse(); });
    d.actions.append(use);
  }
  if (onEdit) {
    const edit = h('button', { type: 'button', className: 'sk-btn sk-edit-btn' }, 'Modifier');
    edit.addEventListener('click', () => { d.close(); onEdit(); });
    d.actions.append(edit);
  }
  d.actions.append(moreMenu([{ label: 'Copier le SKILL.md', icon: 'copy', run: () => navigator.clipboard.writeText(src).catch(() => {}) }, ...menu]));
  d.body.append(...(origin ? [h('p', { className: 'sk-origin', textContent: origin })] : []), infoBox,
    ...(s.description ? [h('p', { className: 'sk-desc', textContent: s.description })] : []), skillCard(s.prompt, src));
  return d;
}

/**
 * Éditeur des consignes autour d'un <textarea> : numéros de ligne (alignés même quand une ligne passe à la ligne),
 * coloration Markdown (couche colorée sous un texte transparent, même rendu que la source du catalogue),
 * bascule Éditer / Aperçu. Rend { sync } à appeler quand la valeur change par programme.
 */
export function lineEditor(ta) {
  const wrap = h('div', { className: 'sk-edit' });
  const gutter = h('div', { className: 'sk-gutter', ariaHidden: 'true' });
  const mirror = h('div', { className: 'sk-mirror', ariaHidden: 'true' });
  const hl = h('div', { className: 'sk-hl', ariaHidden: 'true' });
  const preview = h('div', { className: 'sk-md sk-edit-preview', hidden: true });
  const edit = h('button', { type: 'button', className: 'sk-seg-btn on', title: 'Éditer', ariaLabel: 'Éditer' }, icon('code'));
  const eye = h('button', { type: 'button', className: 'sk-seg-btn', title: 'Aperçu', ariaLabel: 'Aperçu' }, icon('eye'));
  const box = h('div', { className: 'sk-edit-box' });
  ta.replaceWith(box);
  wrap.append(gutter, hl, ta, mirror);
  ta.classList.add('sk-hl-ta');
  box.append(h('div', { className: 'sk-tools' }, h('span', { className: 'sk-label', textContent: 'Consignes' }), h('span', { className: 'sk-seg', role: 'group' }, edit, eye)), wrap, preview);
  // Couche colorée : mêmes dimensions que la zone de texte (barre de défilement exclue), même défilement.
  const paint = () => {
    hl.innerHTML = `${highlight(`${ta.value}\n`).join('\n')}\n `;
    hl.style.width = `${ta.clientWidth}px`; hl.style.height = `${ta.clientHeight}px`;
    hl.scrollTop = ta.scrollTop;
  };
  const sync = () => {
    if (wrap.hidden || !ta.clientWidth) return;
    paint();
    const cs = getComputedStyle(ta);
    mirror.style.width = `${ta.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)}px`;
    mirror.replaceChildren(...ta.value.split('\n').map((l) => h('div', { textContent: l || ' ' })));
    const heights = [...mirror.children].map((x) => x.getBoundingClientRect().height);
    gutter.replaceChildren(...heights.map((ht, i) => h('div', { textContent: String(i + 1), style: `height:${ht}px` })),
      h('div', { style: `height:${parseFloat(cs.paddingBottom) + ta.clientHeight}px` }));
    gutter.style.paddingTop = cs.paddingTop;
    gutter.scrollTop = ta.scrollTop;
  };
  const mode = (m, focus = true) => {
    edit.classList.toggle('on', m === 'edit'); eye.classList.toggle('on', m === 'preview');
    wrap.hidden = m !== 'edit'; preview.hidden = m === 'edit';
    if (m === 'preview') preview.innerHTML = renderMarkdown(ta.value || '');
    else { sync(); if (focus) ta.focus(); }
  };
  edit.addEventListener('click', () => mode('edit'));
  eye.addEventListener('click', () => mode('preview'));
  ta.addEventListener('input', sync);
  ta.addEventListener('scroll', () => { gutter.scrollTop = ta.scrollTop; hl.scrollTop = ta.scrollTop; });
  new ResizeObserver(sync).observe(ta);
  return { sync: () => mode('edit', false), box };
}
