// Participants d'une réunion (enregistreur de Mia) :
// prénoms seuls, voix déjà apprises mises en évidence et proposées à l'ajout.
// La liste reste stockée en texte, un participant par ligne (champ caché `field`) : rien ne change dans les données.
import { getVoices } from './voices.js';

const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
/**
 * Clé d'un nom pour retrouver une personne : minuscules, sans accents ni ponctuation, mots dans l'ordre
 * alphabétique. « Erwan LEMOAL », « LEMOAL Erwan » et « Lemoal, Erwan » ont la même clé.
 */
export const nameKey = (s) => fold(String(s || '')).replace(/[(),.;:'’"]/g, ' ').split(/[\s-]+/).filter(Boolean).sort().join(' ');
/** Même personne (ordre des mots, casse, accents et ponctuation ignorés). */
export const sameName = (a, b) => !!nameKey(a) && nameKey(a) === nameKey(b);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const isUpper = (w) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase();

/** Sans doublon, casse et accents ignorés (le premier est gardé). */
export const unique = (list) => list.filter((n, i) => list.findIndex((x) => fold(x) === fold(n)) === i);

/** Liste d'un texte de participants (retours à la ligne, virgules ou points-virgules), sans doublon. */
export const splitPeople = (text) => [...new Set((text || '').split(/[\n,;]/).map((n) => n.trim()).filter(Boolean))];

/** Prénom et nom d'un participant : « Jean Dupont », « Dupont, Jean », « DUPONT Jean », « jean.dupont@… ». */
export function nameParts(full) {
  let s = full.replace(/\s*[([].*?[)\]]\s*/g, ' ').trim();
  if (/^[^\s@]+@[^\s@]+$/.test(s)) s = s.split('@')[0].split(/[._-]+/).map(cap).join(' ');
  if (s.includes(',')) {
    const [last, rest] = s.split(',').map((p) => p.trim());
    return { first: rest.split(/\s+/)[0] || last, last };
  }
  const words = s.split(/\s+/).filter(Boolean);
  // Format « NOM Prénom » de certains annuaires : le nom en capitales vient en premier.
  const i = words.length > 1 && isUpper(words[0]) && !isUpper(words[1]) ? words.findIndex((w) => !isUpper(w)) : 0;
  return { first: words[i] || s, last: words.filter((_, j) => j !== i).join(' ') };
}

/**
 * Réduit chaque participant à son prénom ; deux mêmes prénoms gardent l'initiale du nom (« Thomas D. »).
 * Un nom qui est celui d'une voix apprise est gardé tel quel, pour qu'elle reste reconnue.
 * Renvoie un nom par entrée, dans le même ordre (doublons compris).
 */
export function firstNames(list, voiceNames = []) {
  const known = new Map(voiceNames.map((v) => [fold(v), v]));
  const parts = list.map((full) => (known.has(fold(full)) ? { keep: known.get(fold(full)) } : nameParts(full)));
  const count = {};
  for (const p of parts) if (!p.keep) count[fold(p.first)] = (count[fold(p.first)] || 0) + 1;
  return parts.map((p) => {
    if (p.keep) return p.keep;
    const short = count[fold(p.first)] > 1 && p.last ? `${p.first} ${p.last.charAt(0).toUpperCase()}.` : p.first;
    return known.get(fold(short)) || short;
  });
}

/** Diminutifs saisis en texte, un par ligne « Nom complet = diminutif » : { nom complet (sans casse ni accents) → diminutif }. */
export function parseNicknames(text) {
  const map = new Map();
  for (const line of String(text || '').split('\n')) {
    const [full, nick] = line.split(/\s*(?:=|→|->)\s*/);
    if (full?.trim() && nick?.trim()) map.set(fold(full), nick.trim());
  }
  return map;
}

/** Remplace par leur diminutif les participants qui en ont un ; `rest` (ex. firstNames) traite les autres. */
export function withNicknames(list, text, rest = (l) => l) {
  const map = parseNicknames(text);
  const nick = list.map((n) => map.get(fold(n)));
  const others = rest(list.filter((_, i) => !nick[i]));
  let j = 0;
  return list.map((_, i) => nick[i] || others[j++]);
}

/**
 * Annuaire des personnes : le champ des diminutifs, une ligne « Nom complet = nom affiché » (format inchangé).
 * Le nom complet (celui de l'agenda Outlook) est l'identité : les voix apprises y sont rangées ; le nom affiché
 * sert dans la transcription et les boutons « qui parle ».
 * @returns {{full: string, nick: string}[]}
 */
export function parseDirectory(text) {
  const out = [];
  const seen = new Set(); // clés déjà vues : comparer chaque ligne à toutes les autres coûtait des secondes sur un gros annuaire
  for (const line of String(text || '').split('\n')) {
    const [full, nick] = line.split(/\s*(?:=|→|->)\s*/).map((x) => x?.trim());
    if (!full || !nick) continue;
    const key = nameKey(full);
    if (key && seen.has(key)) continue;
    seen.add(key);
    out.push({ full, nick });
  }
  return out;
}
export const formatDirectory = (list) => list.map((p) => `${p.full} = ${p.nick}`).join('\n');

/** Personne de l'annuaire désignée par son nom affiché ou son nom complet. */
export const findPerson = (name, dir) => dir.find((p) => sameName(p.full, name)) || dir.find((p) => sameName(p.nick, name));

/** Clé de voix (identité) d'un nom affiché : le nom complet de l'annuaire s'il est connu, sinon le nom tel quel. */
export const voiceKey = (name, dir) => findPerson(name, dir)?.full || name;

/** Nom affiché d'une clé de voix : celui de l'annuaire pour un nom complet connu, sinon la clé. */
export const displayOfKey = (key, dir) => dir.find((p) => sameName(p.full, key))?.nick || key;

/**
 * Voix candidates pour des noms affichés (participants) : Map clé de voix → nom affiché. Une voix encore rangée
 * sous le nom affiché (données d'avant l'annuaire) reste reconnue.
 */
export function voiceCandidates(names, dir, voices) {
  const map = new Map();
  const keys = Object.keys(voices);
  for (const name of names) {
    const id = voiceKey(name, dir);
    const key = keys.find((k) => sameName(k, id)) || keys.find((k) => sameName(k, name));
    if (key) map.set(key, name);
  }
  return map;
}

/**
 * Migration des voix rangées sous un nom affiché (avant l'annuaire) : chaque voix dont le nom est le nom affiché
 * d'une seule personne connue (annuaire, sinon noms complets de l'agenda, prénom ou « Prénom N. ») passe sous son
 * nom complet, et la personne venue de l'agenda entre dans l'annuaire. Inconnue ou ambiguë (deux « Thomas ») :
 * laissée telle quelle, à rattacher à la main. Ne modifie rien : renvoie le nouvel annuaire et les renommages.
 * @returns {{ dir: {full, nick}[], renames: [string, string][] }}
 */
export function linkVoices(voiceKeys, dir, knownFull = []) {
  const out = [...dir];
  const renames = [];
  const isFull = (k) => out.some((p) => sameName(p.full, k));
  for (const key of voiceKeys) {
    if (isFull(key)) continue;
    let person = null;
    const inDir = out.filter((p) => sameName(p.nick, key));
    if (inDir.length) person = inDir.length === 1 ? inDir[0] : null;
    else {
      const cands = knownFull.filter((f, i) => f && !isFull(f) && !sameName(f, key) && knownFull.findIndex((g) => sameName(g, f)) === i);
      const shown = firstNames(cands);
      const hits = cands.filter((_, i) => sameName(shown[i], key));
      if (hits.length === 1) { person = { full: hits[0], nick: key }; out.push(person); }
    }
    if (!person || voiceKeys.some((k) => sameName(k, person.full))) continue;
    renames.push([key, person.full]);
  }
  return { dir: out, renames };
}

const MIC = '<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v3"/>';
const X = '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>';
const svg = (paths) => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const make = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };

/**
 * Pastilles des participants au-dessus du champ caché `field` : × pour retirer, saisie pour ajouter (avec
 * autocomplétion : annuaire, voix apprises et noms donnés par `suggest()`, ex. participants de l'agenda), liste
 * des voix apprises pour en choisir. Chaque changement écrit dans `field` et déclenche « input » et « change »,
 * comme une saisie à la main. `shorten()` : réduire aux prénoms ce qui est ajouté ; `remember(nom complet, nom affiché)` :
 * appelé quand un nom complet hors annuaire est réduit, pour garder l'identité.
 * @returns {{ render: () => Promise<void> }} à rappeler quand `field` est modifié par le code
 */
export function mountPeople({ box, field, shorten = () => false, nicknames = () => '', suggest = async () => [], remember = () => {} }) {
  // Voix rangées sous le nom complet (annuaire) : affichées et comparées sous leur nom affiché.
  let voiceNames = [];
  /** Nom affiché de chaque voix : l'annuaire est lu une seule fois par appel, jamais par voix. */
  const shownNames = () => { const dir = parseDirectory(nicknames()); return new Map(voiceNames.map((v) => [v, displayOfKey(v, dir)])); };
  const write = (list) => {
    field.value = list.join('\n');
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('change'));
    draw();
  };
  const add = (text) => {
    const list = splitPeople(field.value);
    // Noms complets (case « Prénoms seulement » décochée) : ni prénom réduit, ni diminutif.
    const dir = shorten() ? parseDirectory(nicknames()) : [];
    const nick = shorten() ? parseNicknames(nicknames()) : new Map();
    const keep = splitPeople(text).map((orig) => ({ orig, name: nick.get(fold(orig)) || orig })).filter((x) => !list.some((n) => fold(n) === fold(x.name)));
    if (!keep.length) return;
    // Prénoms : calculés avec la liste en place, pour repérer un même prénom (initiale du nom) ; un diminutif est gardé tel quel.
    let names = keep.map((x) => x.name);
    if (shorten()) names = firstNames([...list, ...names], [...shownNames().values(), ...nick.values()]).slice(list.length);
    names = names.map((n, i) => {
      const { orig } = keep[i];
      // Nom affiché déjà pris par une autre personne de l'annuaire : initiale du nom en plus.
      if (nick.has(fold(orig)) || !dir.some((p) => sameName(p.nick, n) && !sameName(p.full, orig))) return n;
      const { first, last } = nameParts(orig);
      return last ? `${first} ${last.charAt(0).toUpperCase()}.` : n;
    });
    keep.forEach((x, i) => { if (/\S\s+\S/.test(x.orig) && !x.orig.includes('@') && !nick.has(fold(x.orig)) && fold(x.orig) !== fold(names[i])) remember(x.orig, names[i]); });
    write(unique([...list, ...names]));
  };
  const input = make('input', { className: 'people-add', placeholder: 'Ajouter…', autocomplete: 'off', role: 'combobox' });
  // Autocomplétion : une personne par nom complet, cherchée sur le début de chaque mot (prénom, nom, diminutif).
  const menu = make('ul', { className: 'people-suggest', role: 'listbox', hidden: true });
  let pool = null; let options = []; let sel = -1;
  const words = (n) => fold(n).split(/[\s.,'’-]+/).filter(Boolean);
  async function candidates() {
    const out = []; const seen = new Set();
    const push = (full, nick = '') => { if (!full || seen.has(fold(full))) return; seen.add(fold(full)); out.push({ full, nick: nick && fold(nick) !== fold(full) ? nick : '' }); };
    for (const p of parseDirectory(nicknames())) push(p.full, p.nick);
    for (const [v, name] of shownNames()) push(v, name);
    for (const n of await suggest().catch(() => [])) push(String(n || '').trim());
    return out;
  }
  const hide = () => { options = []; sel = -1; menu.hidden = true; menu.replaceChildren(); };
  function paintMenu() {
    menu.hidden = !options.length;
    menu.replaceChildren(...options.map((c, i) => {
      const li = make('li', { className: i === sel ? 'on' : '', role: 'option' }, make('span', { textContent: c.nick || c.full }), ...(c.nick ? [make('small', { textContent: c.full })] : []));
      li.addEventListener('mousedown', (e) => { e.preventDefault(); choose(i); });
      return li;
    }));
  }
  async function showMenu() {
    const q = fold(input.value);
    if (!q) { hide(); return; }
    pool ||= await candidates();
    if (fold(input.value) !== q) return;
    const taken = new Set(splitPeople(field.value).map(fold));
    options = pool.filter((c) => !taken.has(fold(c.full)) && !(c.nick && taken.has(fold(c.nick))))
      .filter((c) => [c.full, c.nick].some((n) => n && (fold(n).startsWith(q) || words(n).some((w) => w.startsWith(q)))))
      .slice(0, 8);
    sel = options.length ? 0 : -1;
    paintMenu();
  }
  function choose(i) {
    const c = options[i];
    if (!c) return;
    input.value = '';
    hide();
    add(c.full);
    setTimeout(() => input.focus());
  }
  input.addEventListener('input', showMenu);
  input.addEventListener('focus', () => { pool = null; });
  input.addEventListener('keydown', (e) => {
    if (!menu.hidden && options.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length; paintMenu(); return; }
      if ((e.key === 'Enter' || e.key === 'Tab') && sel >= 0) { e.preventDefault(); choose(sel); return; }
      if (e.key === 'Escape') { e.preventDefault(); hide(); return; }
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ';') { e.preventDefault(); add(input.value); input.value = ''; }
    else if (e.key === 'Backspace' && !input.value) { const list = splitPeople(field.value); if (list.length) write(list.slice(0, -1)); }
  });
  input.addEventListener('blur', () => { hide(); if (input.value.trim()) { add(input.value); input.value = ''; } });
  input.addEventListener('paste', (e) => { const t = e.clipboardData.getData('text'); if (/[\n,;]/.test(t)) { e.preventDefault(); add(t); } });
  const pick = make('select', { className: 'people-voices', title: 'Ajouter une personne dont la voix est déjà apprise' });
  pick.addEventListener('change', () => { if (pick.value) add(pick.value); pick.value = ''; });

  function draw() {
    const list = splitPeople(field.value);
    const shown = shownNames();
    const known = new Set([...shown].flat().map(fold));
    const chips = list.map((name) => {
      const voice = known.has(fold(name));
      const drop = make('button', { type: 'button', className: 'chip-x', title: `Retirer ${name}`, innerHTML: svg(X) });
      drop.addEventListener('click', () => write(list.filter((n) => n !== name)));
      return make('span', { className: `chip${voice ? ' voice' : ''}`, title: voice ? 'Voix apprise : reconnue automatiquement' : '' },
        ...(voice ? [make('span', { className: 'chip-mic', innerHTML: svg(MIC) })] : []), make('span', { textContent: name }), drop);
    });
    const taken = new Set(list.map(fold));
    const left = voiceNames.filter((v) => !taken.has(fold(shown.get(v))) && !taken.has(fold(v)));
    pick.replaceChildren(make('option', { value: '', textContent: left.length ? '+ Voix apprise' : 'Aucune autre voix' }), ...left.map((v) => make('option', { value: v, textContent: shorten() ? shown.get(v) : v })));
    pick.disabled = !left.length;
    pick.hidden = !voiceNames.length;
    // Redessiner déplace le champ de saisie, ce qui lui retire le focus : rendu aussitôt (retours arrière successifs).
    const typing = box.ownerDocument.activeElement === input;
    box.replaceChildren(...chips, input, pick, menu);
    if (typing) input.focus();
  }
  async function render() {
    pool = null;
    voiceNames = Object.keys(await getVoices()).sort((a, b) => a.localeCompare(b));
    draw();
  }
  box.addEventListener('click', (e) => { if (e.target === box) input.focus(); });
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.voices) render(); });
  render();
  return { render };
}
