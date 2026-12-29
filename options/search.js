// Recherche dans les réglages : le champ au-dessus des onglets affiche, tous onglets confondus, les réglages dont le
// libellé, la valeur proposée ou le texte d'aide contient les mots tapés (sans accents ni casse), avec leur titre de
// section. Un titre trouvé montre toute sa section. Les aides repliées qui contiennent les mots s'ouvrent, les mots
// sont surlignés (CSS Custom Highlight, sans toucher au DOM). Échap ou un clic sur un onglet efface la recherche.
const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'").toLowerCase();

// Conteneurs sans rôle propre (blocs d'un service, d'un fournisseur…) : on cherche dans leurs enfants.
const WRAPPER = 'div:not(.row):not(.svc):not(.tabs):not(.sub-opts):not(.voices-head):not(.person-new)';
const SKIP = 'script, datalist, template';

function units(container, out = []) {
  for (const c of container.children) {
    if (c.matches(SKIP)) continue;
    if (c.matches(WRAPPER) && c.querySelector('h2, h3, label')) units(c, out); else out.push(c);
  }
  return out;
}
// Un mot tapé doit commencer un mot du texte (« la » ne trouve pas « remplacent »).
const starts = (text, w) => {
  for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + 1)) if (!i || !/[\p{L}\p{N}]/u.test(text[i - 1])) return i;
  return -1;
};
const level = (u) => (u.matches('h2') ? 2 : u.matches('h3') ? 3 : 0);

export function initSettingsSearch({ input, empty, tabs, panes }) {
  // Titre de chaque onglet, affiché au-dessus de ses résultats (une fois par onglet).
  const seen = new Set();
  for (const p of panes) {
    if (seen.has(p.dataset.tab)) continue;
    seen.add(p.dataset.tab);
    p.dataset.title ||= tabs.querySelector(`button[data-tab="${p.dataset.tab}"]`)?.textContent || '';
  }
  const opened = new Set();
  const highlight = 'CSS' in globalThis && CSS.highlights ? CSS.highlights : null;

  function clear() {
    document.body.classList.remove('sf-on');
    document.querySelectorAll('.sf-hide').forEach((e) => e.classList.remove('sf-hide'));
    tabs.querySelectorAll('button').forEach((b) => b.classList.remove('sf-none'));
    opened.forEach((h) => h.classList.add('tip-off'));
    opened.clear();
    highlight?.delete('sf');
    empty.hidden = true;
  }

  function run() {
    clear();
    const words = fold(input.value).split(/\s+/).filter(Boolean);
    if (!words.length) return;
    document.body.classList.add('sf-on');
    const hits = new Set();
    const ranges = [];
    for (const pane of panes) {
      // Réglages affichés selon l'état (fournisseur choisi, case cochée) seulement.
      // (Une aide repliée derrière ⓘ compte comme affichée : on la cherche aussi.)
      const list = units(pane).filter((u) => u.getClientRects().length || (u.classList.contains('tip-off') && !u.hidden));
      const keep = new Set();
      let h2 = null, h3 = null;
      const heads = new Map(); // élément → titres de sa section
      for (const u of list) {
        if (level(u) === 2) { h2 = u; h3 = null; } else if (level(u) === 3) h3 = u;
        heads.set(u, [h2, h3].filter((h) => h && h !== u));
      }
      const text = (u) => fold(`${u.textContent} ${[...u.querySelectorAll('input[placeholder], textarea[placeholder]')].map((i) => i.placeholder).join(' ')} ${[...u.querySelectorAll('option')].map((o) => o.textContent).join(' ')}`);
      list.forEach((u, i) => {
        const t = text(u);
        if (!words.every((w) => starts(t, w) >= 0)) return;
        keep.add(u);
        heads.get(u).forEach((h) => keep.add(h));
        // Titre trouvé : toute sa section.
        const lv = level(u);
        if (lv) for (let j = i + 1; j < list.length && !(level(list[j]) && level(list[j]) <= lv); j++) keep.add(list[j]);
      });
      for (const u of list) if (!keep.has(u)) u.classList.add('sf-hide');
      if (!keep.size) pane.classList.add('sf-hide');
      else {
        hits.add(pane.dataset.tab);
        // Aides repliées qui contiennent les mots : ouvertes le temps de la recherche.
        for (const u of keep) {
          for (const h of u.matches('.hint') ? [u] : u.querySelectorAll('.hint.tip-off')) {
            if (h.classList.contains('tip-off') && words.some((w) => starts(fold(h.textContent), w) >= 0)) { h.classList.remove('tip-off'); opened.add(h); }
          }
          if (highlight) collect(u, words, ranges);
        }
      }
    }
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('sf-none', !hits.has(b.dataset.tab)));
    empty.hidden = hits.size > 0;
    if (highlight && ranges.length) highlight.set('sf', new Highlight(...ranges));
  }

  // Occurrences des mots dans les textes visibles d'un élément.
  function collect(root, words, ranges) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const f = fold(n.data);
      // fold garde la longueur du texte (accents retirés après décomposition) sauf rares ligatures : on vérifie.
      if (f.length !== n.data.length) continue;
      for (const w of words) {
        for (let i = f.indexOf(w); i >= 0; i = f.indexOf(w, i + w.length)) {
          if (i && /[\p{L}\p{N}]/u.test(f[i - 1])) continue;
          const r = new Range(); r.setStart(n, i); r.setEnd(n, i + w.length); ranges.push(r);
        }
      }
    }
  }

  let timer = 0;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 120); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; run(); } });
  // Un onglet choisi pendant une recherche : la recherche s'efface, l'onglet s'affiche.
  tabs.addEventListener('click', () => { if (input.value) { input.value = ''; clear(); } }, true);
  // « / » place le curseur dans la recherche (hors d'un champ).
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
    input.focus();
  });
  return { run, clear, reset: () => { input.value = ''; clear(); } };
}
