// Traduction de la page en place (expérimental) : le texte de l'onglet est remplacé, paragraphe par paragraphe, par
// une traduction contextuelle du modèle choisi dans Mia (sens, ton et vocabulaire du domaine plutôt que mot à mot).
// Lancée par le bouton du panneau ou le clic droit « Traduire cette page avec Mia » ; un nouveau lancement, ou le
// bandeau posé dans la page, bascule entre la traduction et l'original.
//
// Côté page (pageTranslateStep, injectée par chrome.scripting) : chaque bloc de texte devient un segment, ses
// éléments en ligne (liens, gras…) des balises numérotées <t1>…</t1> et ses éléments à garder tels quels (code,
// images, blocs imbriqués) des marques <k2/>. Le modèle traduit le texte en gardant ces balises, et le bloc est
// reconstruit à partir des éléments d'origine (liens et écouteurs conservés). L'original est gardé pour y revenir.

/** Langue cible par défaut. */
export const DEFAULT_LANG = 'français';

/** Fonction lancée dans la page (autonome : pas d'accès au reste du module). */
export function pageTranslateStep(op, arg) {
  const T = window.__miaTr;
  const BANNER = 'mia-translate-banner';
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

  function banner() {
    let host = document.getElementById(BANNER);
    if (!host) {
      host = document.createElement('div');
      host.id = BANNER;
      host.setAttribute('translate', 'no');
      host.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647';
      const root = host.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>
        .b{display:flex;align-items:center;gap:10px;max-width:min(440px,calc(100vw - 32px));padding:8px 8px 8px 14px;border-radius:12px;
          background:#1f1d2b;color:#fff;font:500 13px/1.35 system-ui,-apple-system,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25)}
        .t{flex:1;min-width:0}.s{display:block;color:#c9c4ff;font-size:12px;font-weight:400}
        button{all:unset;cursor:pointer;padding:5px 10px;border-radius:8px;background:#5b3df5;color:#fff;font:600 12px system-ui,sans-serif;white-space:nowrap}
        button.x{background:transparent;padding:4px 6px;line-height:0}button.x:hover{background:rgba(255,255,255,.12)}
        button[hidden]{display:none}</style>
        <div class="b"><span class="t"><span class="m"></span><span class="s"></span></span><button class="tg" hidden></button>
        <button class="x" title="Fermer" aria-label="Fermer"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>`;
      root.querySelector('.x').addEventListener('click', () => host.remove());
      root.querySelector('.tg').addEventListener('click', () => pageTranslateStep('toggle'));
      document.documentElement.append(host);
    }
    return host.shadowRoot;
  }
  function paint() {
    const S = window.__miaTr;
    if (!S) return;
    const root = banner();
    const elapsed = Math.round((Date.now() - S.started) / 1000);
    const tg = root.querySelector('.tg');
    if (S.running) {
      root.querySelector('.m').textContent = `Mia traduit la page en ${S.lang}…`;
      root.querySelector('.s').textContent = `Lot ${Math.min(S.done + 1, S.total)} sur ${S.total} · ${elapsed} s`;
      tg.hidden = true;
      return;
    }
    const orig = S.showing === 'orig';
    root.querySelector('.m').textContent = orig ? 'Page d’origine' : `Traduite en ${S.lang} par Mia`;
    root.querySelector('.s').textContent = S.failed ? `${S.failed} passage${S.failed > 1 ? 's' : ''} non traduit${S.failed > 1 ? 's' : ''}${S.error ? ` (${S.error})` : ''}`
      : S.truncated ? 'Page longue : le début seulement' : '';
    tg.hidden = false;
    tg.textContent = orig ? 'Afficher la traduction' : 'Afficher l’original';
  }

  if (op === 'collect') {
    if (T) return { existing: true, running: !!T.running };
    const SKIP = 'script,style,noscript,template,textarea,input,select,option,pre,code,kbd,samp,var,svg,math,canvas,iframe,object,video,audio,[contenteditable=""],[contenteditable="true"],[translate="no"],.notranslate,#' + BANNER;
    const inlineCache = new Map();
    const isInline = (el) => {
      if (!inlineCache.has(el)) inlineCache.set(el, /^inline/.test(getComputedStyle(el).display) && el.tagName !== 'BR');
      return inlineCache.get(el);
    };
    // Bloc d'un nœud texte : son premier ancêtre qui n'est pas en ligne.
    const units = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (/\p{L}/u.test(n.data) && !n.parentElement?.closest(SKIP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      let el = n.parentElement;
      while (el && el !== document.body && isInline(el)) el = el.parentElement;
      if (el && el !== document.body) units.add(el);
    }
    const blocks = [];
    let total = 0, truncated = false;
    const vh = innerHeight;
    // Les blocs visibles d'abord, puis ceux en dessous, puis ceux au-dessus : la traduction se voit tout de suite.
    const ordered = [...units].map((el) => ({ el, top: el.getBoundingClientRect().top }))
      .sort((a, b) => (a.top < 0 ? 1e9 - a.top : a.top) - (b.top < 0 ? 1e9 - b.top : b.top));
    const state = { blocks: new Map(), showing: 'tr', running: true, lang: arg.lang, done: 0, total: 0, started: Date.now(), failed: 0 };
    let next = 0;
    for (const { el } of ordered) {
      const inl = [], keep = [];
      const ser = (node) => [...node.childNodes].map((c) => {
        if (c.nodeType === 3) return esc(c.data);
        if (c.nodeType !== 1) return '';
        if (c.matches(SKIP) || !isInline(c) || units.has(c) || !c.childNodes.length) { keep.push(c); return `<k${keep.length}/>`; }
        inl.push(c);
        const n = inl.length;
        return `<t${n}>${ser(c)}</t${n}>`;
      }).join('');
      const src = ser(el).replace(/\s+/g, ' ').trim();
      // Bloc qui mêle un peu de texte à beaucoup d'éléments, ou à un cadre ou une vidéo (rechargés s'ils sont
      // déplacés) : laissé tel quel.
      if (keep.length > 12 || keep.some((k) => k.matches('iframe,video,audio,object,embed') || k.querySelector?.('iframe,video,audio,object,embed'))) continue;
      const plain = src.replace(/<[^>]+>/g, '');
      if (!/\p{L}/u.test(plain) || plain.length > 6000) continue;
      if (total + src.length > arg.maxChars) { truncated = true; break; }
      total += src.length;
      const id = String(++next);
      state.blocks.set(id, { el, inl, keep, orig: [...el.childNodes], inlOrig: inl.map((e) => [...e.childNodes]), inlTr: [], tr: null, title: el.getAttribute('title') });
      blocks.push({ id, src });
    }
    state.truncated = truncated;
    window.__miaTr = state;
    const outline = [...document.querySelectorAll('h1,h2,h3')].map((h) => h.textContent.trim()).filter(Boolean).slice(0, 30).join(' / ').slice(0, 1500);
    return { blocks, title: document.title, host: location.hostname, outline, truncated };
  }
  if (!T) return null;
  if (op === 'progress') { Object.assign(T, arg); paint(); return true; }
  if (op === 'apply') {
    for (const [id, text] of Object.entries(arg.items || {})) {
      const b = T.blocks.get(id);
      if (!b || typeof text !== 'string' || !b.el.isConnected) continue;
      // Reconstruction : <tN> = l'élément en ligne d'origine lui-même (liens et écouteurs gardés), vidé puis rempli du
      // texte traduit (une copie s'il revient deux fois) ; <kN/> = élément d'origine gardé tel quel.
      // Texte d'origine (infobulle), relevé avant que les éléments en ligne ne soient vidés.
      const before = b.el.textContent.replace(/\s+/g, ' ').trim();
      const out = document.createDocumentFragment();
      const stack = [out];
      const used = new Set();
      let ok = true;
      for (const m of text.matchAll(/<(\/?)([tk])(\d+)(\/?)>|[^<]+|</g)) {
        const top = stack.at(-1);
        if (!m[2]) { top.append(unesc(m[0])); continue; }
        const n = Number(m[3]) - 1;
        if (m[2] === 'k') {
          if (b.keep[n] && !used.has(`k${n}`)) { used.add(`k${n}`); top.append(b.keep[n]); } else ok = false;
        } else if (!m[1]) {
          if (!b.inl[n]) { ok = false; continue; }
          const again = used.has(`t${n}`);
          used.add(`t${n}`);
          const el = again ? b.inl[n].cloneNode(false) : b.inl[n];
          if (!again) el.replaceChildren();
          el.dataset.miaT = String(n);
          top.append(el); stack.push(el);
        } else if (stack.length > 1 && stack.at(-1).dataset?.miaT === String(n)) {
          delete stack.pop().dataset.miaT;
        } else ok = false;
      }
      if (stack.length > 1) ok = false;
      if (!ok) {
        // Balises perdues par le modèle : le texte seul, puis les éléments à garder qui manquent.
        b.inl.forEach((e, i) => { delete e.dataset.miaT; e.replaceChildren(...b.inlOrig[i]); });
        used.clear();
        out.replaceChildren(unesc(text.replace(/<[^>]+>/g, '')));
        b.keep.forEach((k) => out.append(' ', k));
      } else b.keep.forEach((k, i) => { if (!used.has(`k${i}`)) out.append(k); });
      out.querySelectorAll?.('[data-mia-t]').forEach((e) => delete e.dataset.miaT);
      b.el.replaceChildren(out);
      b.tr = [...b.el.childNodes];
      b.inlTr = b.inl.map((e, i) => (used.has(`t${i}`) ? [...e.childNodes] : null));
      if (!b.title) b.el.title = before.slice(0, 400);
    }
    return true;
  }
  if (op === 'done') { Object.assign(T, arg, { running: false }); paint(); return true; }
  if (op === 'toggle') {
    if (T.running) return T.showing;
    T.showing = T.showing === 'orig' ? 'tr' : 'orig';
    for (const b of T.blocks.values()) {
      if (!b.tr || !b.el.isConnected) continue;
      const orig = T.showing === 'orig';
      b.inl.forEach((e, i) => { if (b.inlTr[i]) e.replaceChildren(...(orig ? b.inlOrig[i] : b.inlTr[i])); });
      b.el.replaceChildren(...(orig ? b.orig : b.tr));
      if (b.title == null) { if (T.showing === 'orig') b.el.removeAttribute('title'); else b.el.title = b.orig.map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim().slice(0, 400); }
    }
    paint();
    return T.showing;
  }
  return null;
}

/** Lots de segments : environ maxChars de texte source chacun. */
export function batches(blocks, maxChars = 3000, maxItems = 40) {
  const out = [];
  let cur = [], size = 0;
  for (const b of blocks) {
    if (cur.length && (size + b.src.length > maxChars || cur.length >= maxItems)) { out.push(cur); cur = []; size = 0; }
    cur.push(b); size += b.src.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Consigne de traduction contextuelle. */
export function translatePrompt(lang) {
  return [
    `Tu traduis une page web en ${lang}, comme le ferait un traducteur humain de langue maternelle ${lang} : pas mot à mot.`,
    "Rends le sens et l'intention plutôt que la lettre : tournures et expressions idiomatiques naturelles, ton et registre de la page conservés,",
    'vocabulaire du domaine de la page (déduit de son titre et de son plan), mêmes termes d\'un segment à l\'autre.',
    'Ne traduis pas les noms propres, noms de produits, identifiants, code ni adresses. Un segment déjà en',
    `${lang} est rendu tel quel.`,
    'Les balises <t1>…</t1> (mise en forme, liens) entourent le texte traduit correspondant, et chaque marque <k2/> (élément gardé tel quel)',
    "reste présente une fois ; leur ordre peut changer si la langue l'exige. Garde &lt; &gt; &amp; tels quels.",
    'Réponds uniquement avec un objet JSON {"identifiant": "traduction", …} reprenant chaque identifiant reçu, sans commentaire.',
  ].join(' ');
}

/** Réponse du modèle : l'objet JSON des traductions, ou null. */
export function parseTranslations(text) {
  const s = String(text || '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const o = JSON.parse(s.slice(a, b + 1));
    return o && typeof o === 'object' && !Array.isArray(o) ? o : null;
  } catch { return null; }
}

const running = new Set();

/**
 * Traduit l'onglet (ou bascule original / traduction s'il l'est déjà). turn({ messages, signal }) renvoie le texte
 * du modèle (chatStream). Lots traduits trois par trois ; un lot en échec laisse ses passages d'origine.
 */
export async function translateTab(tabId, lang, turn, { concurrency = 3, maxChars = 120000 } = {}) {
  const step = async (op, arg = null) => (await chrome.scripting.executeScript({ target: { tabId }, func: pageTranslateStep, args: [op, arg] }))[0]?.result;
  if (running.has(tabId)) return { running: true };
  const page = await step('collect', { lang, maxChars });
  if (page?.existing) return page.running ? { running: true } : { showing: await step('toggle') };
  const list = batches(page?.blocks || []);
  if (!list.length) { await step('done', { failed: 0, error: 'aucun texte à traduire' }); return { empty: true }; }
  running.add(tabId);
  let done = 0, failed = 0, error = '';
  await step('progress', { done, total: list.length });
  const ticker = setInterval(() => step('progress', {}).catch(() => {}), 1000);
  const context = `Page : ${page.title || '(sans titre)'} (${page.host})${page.outline ? `\nPlan : ${page.outline}` : ''}`;
  try {
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const batch = list[next++];
        const items = Object.fromEntries(batch.map((b) => [b.id, b.src]));
        let out = null;
        try {
          const text = await turn({ messages: [
            { role: 'system', content: translatePrompt(lang) },
            { role: 'user', content: `${context}\n\nSegments à traduire en ${lang} (JSON) :\n${JSON.stringify(items)}` },
          ] });
          out = parseTranslations(text);
          if (!out) throw new Error('réponse du modèle illisible');
        } catch (e) { error = e.message; }
        const got = out ? Object.fromEntries(Object.entries(out).filter(([id]) => id in items)) : {};
        failed += batch.length - Object.keys(got).length;
        if (Object.keys(got).length) await step('apply', { items: got });
        await step('progress', { done: ++done, total: list.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));
  } finally {
    clearInterval(ticker);
    running.delete(tabId);
    await step('done', { failed, error: failed ? error : '' }).catch(() => {});
  }
  return { failed, total: page.blocks.length };
}
