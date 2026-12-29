// Agir dans une page (option « Agir dans les pages ») : Mia liste les éléments utilisables de
// l'onglet, numérotés, puis clique, remplit, choisit, appuie sur une touche ou fait défiler. Chaque clic (et
// Entrée / Espace, qui peuvent valider un formulaire) passe par une carte de validation qui montre l'élément.
// Mode auto (lib/pilot.js) : dans l'onglet confié par l'utilisateur, sur le même site, les cartes sont levées.
// Jamais de mot de passe : Mia s'arrête et laisse l'utilisateur le saisir.

import { pilotStop, pilotUrlStop, sends } from './pilot.js';

const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// ---------- Fonctions injectées dans la page (autonomes : sérialisées par chrome.scripting) ----------

/** Liste les éléments interactifs visibles, numérotés par l'attribut data-mia-ref (renuméroté à chaque appel). */
function collect(max) {
  const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=menuitem],[role=menuitemcheckbox],[role=option],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=textbox],[role=searchbox],[contenteditable=""],[contenteditable=true]';
  const roots = [document];
  for (let i = 0; i < roots.length; i++) roots[i].querySelectorAll('*').forEach((e) => { if (e.shadowRoot) roots.push(e.shadowRoot); });
  for (const r of roots) r.querySelectorAll('[data-mia-ref]').forEach((e) => e.removeAttribute('data-mia-ref'));
  const found = [];
  for (const r of roots) r.querySelectorAll(SEL).forEach((e) => found.push(e));
  const text = (e) => (e?.innerText || e?.textContent || '').replace(/\s+/g, ' ').trim();
  const label = (e) => {
    const by = e.getAttribute('aria-labelledby');
    const labelled = by && by.split(/\s+/).map((id) => text(e.getRootNode().getElementById?.(id))).filter(Boolean).join(' ');
    return e.getAttribute('aria-label') || labelled || (e.labels?.[0] && text(e.labels[0]))
      || (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName) ? '' : text(e))
      || e.getAttribute('placeholder') || e.getAttribute('title') || e.querySelector?.('img[alt]')?.alt || e.getAttribute('name') || '';
  };
  const kind = (e) => {
    const role = e.getAttribute('role');
    if (role) return role;
    if (e.tagName === 'INPUT') return `champ ${e.type || 'text'}`;
    return { A: 'lien', BUTTON: 'bouton', SELECT: 'liste', TEXTAREA: 'zone de texte', SUMMARY: 'dépliant' }[e.tagName] || (e.isContentEditable ? 'zone de texte' : e.tagName.toLowerCase());
  };
  const lines = [];
  let n = 0;
  const seen = new Set();
  for (const e of found) {
    if (n >= max) break;
    const rect = e.getBoundingClientRect();
    const style = getComputedStyle(e);
    if (rect.width < 1 || rect.height < 1 || style.visibility === 'hidden' || style.display === 'none') continue;
    // Un lien ou bouton déjà listé englobe souvent un élément au même libellé : un seul suffit.
    const l = label(e).slice(0, 120);
    if (e.parentElement?.closest?.('[data-mia-ref]') && seen.has(l)) continue;
    seen.add(l);
    n += 1;
    e.setAttribute('data-mia-ref', String(n));
    const marks = [];
    if (e.tagName === 'SELECT') marks.push(`choix : ${e.selectedOptions?.[0]?.text || ''} ; options : ${[...e.options].slice(0, 15).map((o) => o.text.trim()).join(' | ')}`);
    else if (e.type === 'password') marks.push('mot de passe');
    else if (['checkbox', 'radio'].includes(e.type)) marks.push(e.checked ? 'coché' : 'non coché');
    else if ('value' in e && e.tagName !== 'BUTTON' && e.value) marks.push(`valeur : ${String(e.value).slice(0, 80)}`);
    const aria = e.getAttribute('aria-checked') || e.getAttribute('aria-selected') || e.getAttribute('aria-expanded');
    if (aria) marks.push(`état : ${aria}`);
    if (e.disabled || e.getAttribute('aria-disabled') === 'true') marks.push('désactivé');
    if (rect.bottom < 0 || rect.top > innerHeight) marks.push('hors écran');
    lines.push(`[${n}] ${kind(e)} « ${l || '(sans libellé)'} »${marks.length ? ` (${marks.join(', ')})` : ''}`);
  }
  return { title: document.title, url: location.href, lines, total: found.length, scroll: Math.round(scrollY), height: document.documentElement.scrollHeight };
}

/** Agit sur l'élément numéroté : describe, click, fill (promesse), select, key, scroll. */
function act(op, ref, value) {
  const roots = [document];
  for (let i = 0; i < roots.length; i++) roots[i].querySelectorAll('*').forEach((e) => { if (e.shadowRoot) roots.push(e.shadowRoot); });
  const find = () => { for (const r of roots) { const e = r.querySelector(`[data-mia-ref="${ref}"]`); if (e) return e; } return null; };
  const text = (e) => (e?.innerText || e?.textContent || '').replace(/\s+/g, ' ').trim();
  const name = (e) => e.getAttribute('aria-label') || (e.labels?.[0] && text(e.labels[0])) || text(e) || e.getAttribute('placeholder') || e.getAttribute('title') || e.getAttribute('name') || e.tagName.toLowerCase();
  if (op === 'scroll' && ref == null) {
    scrollBy({ top: (value === 'haut' ? -0.8 : 0.8) * innerHeight });
    return { ok: true, text: `Défilement vers le ${value === 'haut' ? 'haut' : 'bas'} : position ${Math.round(scrollY)} / ${document.documentElement.scrollHeight}.` };
  }
  const e = ref == null ? document.activeElement : find();
  if (!e) return { ok: false, text: `Élément [${ref}] introuvable : la page a changé, relis-la avec page_elements.` };
  const desc = `${e.tagName === 'A' ? 'lien' : e.tagName === 'BUTTON' ? 'bouton' : e.getAttribute('role') || e.tagName.toLowerCase()} « ${name(e).slice(0, 120)} »`;
  if (op === 'describe') {
    // Pour le mode auto : ce que l'action annonce (libellés), où elle mène, et ce qu'Entrée enverrait.
    const link = e.closest('a[href]');
    const hint = (x) => {
      const said = [x.getAttribute('aria-label'), text(x), x.getAttribute('title'), x.getAttribute('data-tooltip'), x.tagName === 'INPUT' && /^(submit|button|image|reset)$/.test(x.type) ? x.value || x.alt : '',
        x.labels?.[0] && text(x.labels[0]), x.getAttribute('placeholder'), ...[...x.querySelectorAll('img[alt],svg[aria-label]')].slice(0, 3).map((i) => i.getAttribute('alt') || i.getAttribute('aria-label')), x.querySelector('svg title')?.textContent]
        // Lien au texte long : un titre d'article, pas une commande.
        .filter((t) => t && !(link && t.length > 60)).map((t) => t.trim()).filter(Boolean);
      return [...new Set(said.length || link ? said : [x.id, x.getAttribute('name'), x.getAttribute('data-testid')].filter(Boolean))].join(' | ').slice(0, 600);
    };
    const field = e.isContentEditable || ['TEXTAREA', 'SELECT'].includes(e.tagName) || /^(textbox|searchbox|combobox)$/.test(e.getAttribute('role') || '')
      || (e.tagName === 'INPUT' && !/^(submit|button|image|reset|checkbox|radio|file)$/.test(e.type));
    const form = e.closest('form');
    const sends = (x) => (x.tagName === 'BUTTON' && x.type === 'submit') || (x.tagName === 'INPUT' && /^(submit|image)$/.test(x.type));
    const submit = field && e.tagName === 'INPUT' && form ? [...form.elements].find(sends) : null;
    const action = form && (submit || sends(e)) ? new URL((submit || e).getAttribute('formaction') || form.getAttribute('action') || location.href, document.baseURI).href : '';
    // Message qu'un bouton d'envoi (ou Entrée) ferait partir : la zone de texte elle-même, sinon la plus proche du bouton. null : aucune.
    const AREA = 'textarea,[contenteditable=""],[contenteditable=true]';
    const shows = (x) => { const r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !x.disabled && !x.readOnly; };
    let areas = field ? (e.isContentEditable || e.tagName === 'TEXTAREA' ? [e] : []) : [];
    for (let p = e, i = 0; !field && p && p !== document.body && i < 15 && !areas.length; i++, p = p.parentElement || p.getRootNode().host) areas = [...p.querySelectorAll(AREA)].filter(shows);
    const draft = areas.length ? areas.map((x) => String(x.value ?? x.innerText ?? '').replace(/[\u200b\ufeff]/g, '').trim()).filter(Boolean).join('\n') : null;
    return { ok: true, draft, text: desc, password: e.type === 'password', href: e.href || '',
      origin: self.origin, kind: field ? 'field' : link ? 'link' : 'other', hint: hint(e), target: link?.href || action, submit: submit ? hint(submit) || 'submit' : '',
      search: e.type === 'search' || /^(searchbox|combobox)$/.test(e.getAttribute('role') || '') || !!e.closest('[role=search],search') };
  }
  e.scrollIntoView({ block: 'center', inline: 'nearest' });
  if (op === 'scroll') return { ok: true, text: `${desc} affiché.` };
  if (op === 'click') {
    const r = e.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, view: window };
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) e.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, at));
    e.focus?.();
    e.click();
    return { ok: true, text: `Clic sur ${desc}.` };
  }
  if (op === 'fill') {
    // L'élément listé peut être l'enveloppe de la vraie zone de saisie.
    const plainField = (x) => ['INPUT', 'TEXTAREA'].includes(x.tagName);
    let into = plainField(e) || e.isContentEditable ? e : e.querySelector('[contenteditable=""],[contenteditable=true],textarea,input');
    if (!into) return { ok: false, text: `Erreur : ${desc} n'est pas un champ de texte.` };
    if (into.type === 'password') return { ok: false, text: "Champ de mot de passe : Mia n'y écrit jamais. Demande à l'utilisateur de le saisir lui-même." };
    while (!plainField(into) && into.parentElement?.isContentEditable) into = into.parentElement;
    const want = String(value ?? '');
    const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
    const now = () => String(plainField(into) ? into.value : into.innerText ?? '');
    const flat = (s) => s.replace(/[\s\u200b\ufeff]+/g, '');
    const taken = () => flat(now()) === flat(want);
    // Un éditeur riche tient son propre état : il peut refuser le texte, ou l'effacer juste après.
    const settle = async () => {
      for (let i = 0; i < 6; i++) { await wait(100); if (taken()) { await wait(150); if (taken()) return true; } }
      return false;
    };
    return (async () => {
      const before = now();
      into.focus();
      if (plainField(into)) {
        const proto = into.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(into, value);
        into.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        into.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
        await wait(50);
      } else {
        // Sélection, puis un instant : l'éditeur apprend la sélection par un événement différé.
        const select = async () => { into.focus(); document.execCommand('selectAll'); await wait(80); };
        await select();
        // D'abord un collage : un éditeur riche (Teams, Outlook…) le traite lui-même. Un texte inséré dans la page peut, lui,
        // s'afficher sans que l'éditeur le connaisse : il enverrait un message vide.
        let handled = false;
        if (want) {
          const clipboardData = new DataTransfer();
          clipboardData.setData('text/plain', want);
          handled = !into.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true, composed: true }));
        }
        // Collage pris en charge mais sans effet : pas de second moyen, il pourrait n'écrire que dans la page.
        if (handled) await settle();
        else {
          if (want) document.execCommand('insertText', false, want); else document.execCommand('delete');
          await settle();
        }
      }
      const got = now().trim();
      if (flat(got) === flat(want)) return { ok: true, text: `${desc} rempli : « ${got.slice(0, 120)} ».` };
      if (!flat(got) || flat(got) === flat(before)) return { ok: false, unfilled: true, text: `Erreur : ${desc} n'a pas pris le texte (${flat(got) ? 'son contenu n’a pas changé' : 'il est toujours vide'}). Ne réessaie pas et n'envoie rien : donne le texte à l'utilisateur et demande-lui de le coller lui-même.` };
      return { ok: true, text: `${desc} contient maintenant : « ${got.slice(0, 500)} ». Ce n'est pas exactement le texte demandé : vérifie avant de continuer.` };
    })();
  }
  if (op === 'select') {
    if (e.tagName !== 'SELECT') return { ok: false, text: `${desc} n'est pas une liste simple : ouvre-la avec page_click puis clique l'option.` };
    const want = String(value).trim().toLowerCase();
    const opt = [...e.options].find((o) => o.value.toLowerCase() === want || o.text.trim().toLowerCase() === want)
      || [...e.options].find((o) => o.text.trim().toLowerCase().includes(want));
    if (!opt) return { ok: false, text: `Option « ${value} » absente de ${desc}.` };
    e.value = opt.value;
    e.dispatchEvent(new Event('input', { bubbles: true }));
    e.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, text: `${desc} : « ${opt.text.trim()} » choisi.` };
  }
  if (op === 'key') {
    e.focus?.();
    const init = { key: value, code: value === ' ' ? 'Space' : value, bubbles: true, cancelable: true, composed: true };
    const go = e.dispatchEvent(new KeyboardEvent('keydown', init));
    e.dispatchEvent(new KeyboardEvent('keyup', init));
    // Entrée dans un champ de formulaire : envoi comme le ferait le navigateur, si la page ne l'a pas empêché.
    if (go && value === 'Enter' && e.form && e.tagName === 'INPUT') e.form.requestSubmit?.();
    return { ok: true, text: `Touche ${value === ' ' ? 'Espace' : value} sur ${desc}.` };
  }
  return { ok: false, text: `Action inconnue : ${op}` };
}

// ---------- Côté extension ----------

/** Attend la fin du chargement de l'onglet (au plus « ms »), puis un court délai pour les pages qui se dessinent. */
export async function waitLoaded(tabId, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return;
    if (tab.status === 'complete') break;
    await new Promise((r) => setTimeout(r, 150));
  }
  await new Promise((r) => setTimeout(r, 400));
}

/** Onglet visé : celui donné, sinon l'onglet affiché de la dernière fenêtre de navigation utilisée. */
export async function targetTab(a) {
  if (a.tab_id != null) return chrome.tabs.get(Number(a.tab_id));
  const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
  const [tab] = await chrome.tabs.query({ active: true, ...(win ? { windowId: win.id } : { lastFocusedWindow: true }) });
  if (!tab) throw new Error('aucun onglet affiché');
  return tab;
}
/** Numéro d'élément : « 12 » (page) ou « 3.7 » (élément 7 du cadre 3). */
function splitRef(ref) {
  const m = /^(\d+)\.(\d+)$/.exec(String(ref ?? '').trim());
  return m ? { frameId: Number(m[1]), local: m[2] } : { frameId: 0, local: ref == null ? null : String(ref).trim() };
}
async function inPage(a, func, args, { frameId = 0, allFrames = false } = {}) {
  let tab = await targetTab(a);
  if (tab.status !== 'complete') { await waitLoaded(tab.id, 8000); tab = await chrome.tabs.get(tab.id); }
  if (!/^https?:|^file:/.test(tab.url || '')) return { tab, out: { ok: false, text: 'Page interne du navigateur : Mia ne peut pas y agir.' } };
  const res = await chrome.scripting.executeScript({ target: { tabId: tab.id, ...(allFrames ? { allFrames: true } : { frameIds: [frameId] }) }, func, args });
  return { tab, out: allFrames ? res : res[0]?.result };
}
/** Action sur l'élément visé, dans son cadre. */
function onRef(a, op, value) {
  const { frameId, local } = splitRef(a.ref);
  return inPage(a, act, [op, local, value], { frameId });
}
// Onglets où une saisie vient d'échouer : un envoi y est refusé tant que la zone de texte est vide.
const unfilled = new Map();
const EMPTY = "Erreur : la zone de saisie est vide, le texte n'a pas été pris. Rien n'a été envoyé. Donne le texte à l'utilisateur et demande-lui de le coller lui-même.";
/** Message que l'action ferait partir (« » : zone vide), ou null si elle n'envoie rien. */
const draftOf = (op, out, key) => (out?.ok && out.draft != null && (op === 'key' && out.kind === 'field' ? key === 'Enter' : out.kind !== 'field' && sends(out.hint)) ? out.draft : null);
const nothingToSend = (tab, draft) => draft === '' && Date.now() - (unfilled.get(tab.id) || 0) < 600000;
const run = (op) => async (a) => {
  const { tab, out } = await onRef(a, op, a.value ?? a.key ?? a.direction ?? null);
  if (op === 'fill' && tab) { if (out?.unfilled) unfilled.set(tab.id, Date.now()); else if (out?.ok) unfilled.delete(tab.id); }
  return out?.text || 'Aucun résultat.';
};

// Ce que la carte a montré (onglet, site, élément) : l'action validée ne vaut que pour cela. La page a pu changer entre-temps.
const shown = new Map();
const askKey = (a, op) => `${op}|${a.tab_id ?? ''}|${a.ref ?? ''}|${a.key ?? ''}`;
const originOf = (url) => { try { return new URL(url).origin; } catch { return ''; } };
const runShown = (op) => async (a) => {
  const seen = shown.get(askKey(a, op));
  shown.delete(askKey(a, op));
  if (!seen) return run(op)(a);
  const at = { ...a, tab_id: seen.tabId };
  const { tab, out } = seen.tabId == null ? {} : await onRef(at, 'describe', null);
  if (out && !out.ok) return out.text;
  if (!out || out.text !== seen.text || originOf(tab.url) !== seen.origin) return "Erreur : la page ou l'élément a changé depuis la validation, rien n'a été fait. Relis la page avec page_elements, puis redemande.";
  const draft = draftOf(op, out, a.key);
  if (nothingToSend(tab, draft)) return EMPTY;
  if (seen.draft != null && draft !== seen.draft) return "Erreur : le message a changé depuis la validation, rien n'a été envoyé. Relis la page avec page_elements, puis redemande.";
  return run(op)(at);
};

/**
 * Mode auto : où l'action aurait lieu, et la raison de demander quand même. Lu par le panneau juste avant chaque action
 * (la précédente a pu changer la page) ; l'action faite ensuite est exactement celle décrite ici (runShown).
 */
const pilotFor = (op, saw) => (a) => async () => {
  // Une carte décrit déjà l'élément (`saw`) : seul celui-là sera touché, même si la page a changé depuis.
  shown.set(askKey(a, op), saw || {});
  const { tab, out } = await onRef(a, 'describe', null);
  const origin = /^https?:/.test(tab.url || '') ? originOf(tab.url) : '';
  // Actions préparées ensemble : une saisie a pu avoir lieu depuis, la carte (dessinée juste après) montre le message à jour.
  if (saw && saw.draft != null && out?.ok && out.text === saw.text) saw.draft = draftOf(op, out, a.key) ?? '';
  if (!saw) shown.set(askKey(a, op), { tabId: tab.id, origin: originOf(tab.url), text: out?.ok ? out.text : null });
  return { tabId: tab.id, origin, host: origin && new URL(origin).host, stop: pilotStop(op, out, { origin, value: a.value, key: a.key }) };
};
/** Même chose pour navigate_tab : une adresse du site confié, dans l'onglet confié. */
export const pilotNavigate = (a) => async () => {
  const tab = await targetTab(a);
  const url = /^https?:\/\//i.test(a.url) ? a.url : `https://${a.url}`;
  const origin = originOf(url);
  // `offer: false` : cette carte a déjà son bouton de confiance, et c'est depuis la page qu'on la confie.
  return { tabId: tab.id, origin, host: origin && new URL(origin).host, stop: pilotUrlStop(url, origin), offer: false, pin: { tab_id: tab.id } };
};

/** Carte de validation d'un clic ou d'une touche : la page et l'élément visé. */
async function confirmOn(a, verb, op, pilot) {
  let page = '';
  let element = `[${a.ref}]`;
  let domain = '';
  let saw = {};
  shown.set(askKey(a, op), saw);
  try {
    const { tab, out } = await onRef(a, 'describe', null);
    page = `${clip(tab.title, 60)} — ${clip(tab.url, 100)}`;
    domain = new URL(tab.url).hostname;
    saw = { tabId: tab.id, origin: originOf(tab.url), text: out?.ok ? out.text : null, draft: draftOf(op, out, a.key) };
    if (nothingToSend(tab, saw.draft)) return { failed: true, refused: EMPTY };
    shown.set(askKey(a, op), saw);
    if (out?.ok) element = `${out.text}${out.href ? ` → ${clip(out.href, 100)}` : ''}`;
  } catch { /* onglet fermé : la carte montre le numéro */ }
  return {
    title: `${verb} dans la page ?`,
    action: verb,
    note: "Mia agit dans la page avec votre session : un clic peut créer, modifier ou envoyer quelque chose sur le site.",
    // Bouton de la carte, le temps de la conversation : confier l'onglet (mode auto), sinon les clics sur ce site.
    ...(pilot ? { pilot: pilotFor(op, saw)(a) } : domain ? { trust: domain } : {}),
    fields: [
      { key: 'page', label: 'Page', show: () => page || '(onglet affiché)' },
      { key: 'element', label: 'Élément', show: () => element },
      ...(saw.draft != null ? [{ key: 'draft', label: 'Message', long: true, rows: 4, show: () => saw.draft || '(zone de saisie vide)' }] : []),
      ...(a.key ? [{ key: 'key', label: 'Touche', show: () => (a.key === ' ' ? 'Espace' : a.key) }] : []),
    ],
  };
}

/** Élément visé, pour l'étape affichée dans le chat (« bouton « Créer » » plutôt que « [4] »). */
const prepare = async (a) => {
  try { const { out } = await onRef(a, 'describe', null); return out?.ok ? out : null; } catch { return null; }
};
const named = (a, x) => (x?.text || `l'élément [${a.ref}]`);

const TAB = { tab_id: { type: 'number', description: "Onglet (facultatif : l'onglet affiché)" } };
const REF = { ref: { type: 'string', description: "Numéro de l'élément donné par page_elements, tel quel (ex. « 12 », ou « 3.7 » pour un élément dans un cadre)" } };

/** `pilot` : proposer le mode auto (« Agir dans les pages » cochée). */
export function pageActionTools(fn, { pilot = false } = {}) {
  const auto = (op) => (pilot ? { pilot: pilotFor(op) } : {});
  return {
    page_elements: {
      def: fn('page_elements', "Liste les éléments utilisables de la page et de ses cadres (liens, boutons, champs, listes, cases…), numérotés, avec leur libellé et leur état. Un numéro « 3.7 » désigne un élément d'un cadre : passe-le tel quel. À appeler avant d'agir, puis après chaque action qui change la page : les numéros sont renouvelés à chaque appel.", { ...TAB }),
      label: () => 'Éléments de la page',
      max: 16000,
      run: async (a) => {
        // Toute la page, cadres compris : la console Google, par exemple, affiche son contenu dans un cadre.
        const { out: frames, tab } = await inPage(a, collect, [150], { allFrames: true });
        if (!Array.isArray(frames)) return frames?.text || 'Page illisible.';
        const main = frames.find((f) => f.frameId === 0)?.result;
        if (!main) return 'Page illisible.';
        const parts = [];
        let count = 0;
        for (const f of [...frames].sort((x, y) => (x.frameId === 0 ? -1 : y.frameId === 0 ? 1 : x.frameId - y.frameId))) {
          const lines = (f.result?.lines || []).slice(0, Math.max(0, 220 - count));
          if (!lines.length) continue;
          count += lines.length;
          parts.push(f.frameId === 0 ? lines.join('\n')
            : `Cadre ${f.frameId} (${f.result.url}) :\n${lines.map((l) => l.replace(/^\[(\d+)\]/, `[${f.frameId}.$1]`)).join('\n')}`);
        }
        return `Page : ${main.title}\nURL : ${main.url}\nOnglet : ${tab.id} | position ${main.scroll} / ${main.height}\n\n${parts.join('\n\n') || '(aucun élément utilisable visible)'}${count >= 220 ? '\n[… liste tronquée : fais défiler ou précise]' : ''}`;
      },
    },
    page_click: {
      def: fn('page_click', "Clique sur un élément de la page (numéro donné par page_elements). L'utilisateur valide chaque clic, ou a mis l'onglet en mode auto.", { ...REF, ...TAB }, ['ref']),
      prepare,
      label: (a, x) => `Clic sur ${named(a, x)}`,
      confirm: (a) => confirmOn(a, 'Cliquer', 'click', pilot),
      run: runShown('click'),
    },
    page_fill: {
      def: fn('page_fill', "Remplace le contenu d'un champ de texte de la page (numéro donné par page_elements), et vérifie que le texte y est. Jamais pour un mot de passe.", { ...REF, value: { type: 'string', description: 'Texte à saisir' }, ...TAB }, ['ref', 'value']),
      prepare,
      // Jamais la valeur tentée dans un champ de mot de passe, même dans l'étape affichée.
      label: (a, x) => (x?.password ? `Saisie refusée dans ${named(a, x)} (mot de passe)` : `Saisie dans ${named(a, x)} : « ${clip(a.value, 40)} »`),
      ...auto('fill'),
      run: runShown('fill'),
    },
    page_select: {
      def: fn('page_select', "Choisit une option d'une liste déroulante simple (élément « liste » de page_elements), par son texte ou sa valeur. Pour une liste dessinée par le site, ouvre-la avec page_click puis clique l'option.", { ...REF, value: { type: 'string', description: "Texte ou valeur de l'option" }, ...TAB }, ['ref', 'value']),
      prepare,
      label: (a, x) => `Choix « ${clip(a.value, 40)} » dans ${named(a, x)}`,
      ...auto('select'),
      run: runShown('select'),
    },
    page_key: {
      def: fn('page_key', "Appuie sur une touche dans un élément (ou l'élément actif) : Enter, Escape, Tab, ArrowDown, ArrowUp, ' ' (espace). Entrée et Espace sont validés par l'utilisateur.", { key: { type: 'string', enum: ['Enter', 'Escape', 'Tab', 'ArrowDown', 'ArrowUp', ' '], description: 'Touche' }, ref: { type: 'number', description: "Numéro de l'élément (facultatif : l'élément actif)" }, ...TAB }, ['key']),
      label: (a) => `Touche ${a.key === ' ' ? 'Espace' : a.key}${a.ref != null ? ` sur l'élément [${a.ref}]` : ''}`,
      confirm: (a) => (a.key === 'Enter' || a.key === ' ' ? confirmOn(a, `Appuyer sur ${a.key === ' ' ? 'Espace' : 'Entrée'}`, 'key', pilot) : undefined),
      run: runShown('key'),
    },
    page_scroll: {
      def: fn('page_scroll', "Fait défiler la page d'un écran vers le bas ou le haut, ou jusqu'à un élément (numéro).", { direction: { type: 'string', enum: ['bas', 'haut'], description: 'Sens (sans numéro)' }, ...REF, ...TAB }),
      label: (a) => (a.ref != null ? `Défilement jusqu'à l'élément [${a.ref}]` : `Défilement vers le ${a.direction === 'haut' ? 'haut' : 'bas'}`),
      run: run('scroll'),
    },
  };
}
