// Outils du chat qui posent un visuel dans la réponse (lib/visuals.js) : extrait vérifié d'une page ou d'un document, capture
// d'une zone de page, image générée. `ctx.show(visuel)` le range dans la réponse en cours, `ctx.docs()` donne les documents
// joints à la conversation ; hors du chat, ces outils n'existent pas (getToolkit).
import { getTabContext } from './context.js';
import { inHiddenTab } from './websearch.js';
import { waitLoaded } from './pageactions.js';
import { newVisualId, visualMark, findPassage, keyLength, passageUrl } from './visuals.js';
import { fitImage } from './pageimages.js';
import { generateImage, imageModel, IMAGE_SERVICES } from './imagegen.js';

const READ_MAX = 400_000;
const PASSAGE_MAX = 1500;
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
const samePage = (a, b) => { const bare = (u) => String(u || '').split('#')[0].replace(/\/$/, ''); return !!bare(a) && bare(a) === bare(b); };
const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const isWeb = (url) => /^https?:/.test(url || '');

/** Pose le visuel et dit au modèle comment le placer. */
function place(ctx, visual, said) {
  const v = { id: newVisualId(), at: Date.now(), ...visual };
  ctx.show(v);
  return `${said} Pour le placer dans ta réponse, écris cette ligne, seule, à l'endroit voulu :\n${visualMark(v)}\nL'utilisateur le voit : ne le recopie pas et ne le décris pas en entier.`;
}

const openTab = async (url) => (await chrome.tabs.query({})).filter((t) => samePage(t.url, url)).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];

/** Textes où chercher le passage, du plus sûr au moins sûr ; lus un à un. */
async function* sources(a, ctx) {
  const docs = ctx.docs?.() || [];
  const page = async (tab) => {
    const c = await getTabContext(tab, READ_MAX);
    if (c.error) throw new Error(c.error);
    return { title: c.title, url: c.url, text: [c.text, c.transcript].filter(Boolean).join('\n\n') };
  };
  if (a.file) {
    const name = String(a.file).toLowerCase();
    const files = docs.filter((d) => d.kind === 'fichier');
    const named = files.filter((d) => d.title.toLowerCase() === name);
    yield* named.length ? named : files.filter((d) => d.title.toLowerCase().includes(name));
    return;
  }
  if (a.tab_id != null || a.url) {
    const tab = a.tab_id != null ? await chrome.tabs.get(Number(a.tab_id)).catch(() => null) : await openTab(a.url);
    if (tab) yield await page(tab);
    const url = a.url || tab?.url;
    yield* docs.filter((d) => samePage(d.url, url)); // tel que lu avec la question : la page a pu changer depuis
    if (!tab && isWeb(url) && ctx.settings.webSearch !== false) yield await inHiddenTab({ url }, page);
    return;
  }
  yield* [...docs].reverse();
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (isWeb(active?.url)) yield await page(active);
}

/**
 * Exécutée dans la page : trouve la zone à capturer, la fait défiler à l'écran et rend son rectangle ; `op` 'back' remet la
 * page où elle était. Doit rester autonome.
 */
async function locate(op, quote, zone) {
  const KEY = '__miaCapture';
  if (op === 'back') { for (const [el, top, left] of window[KEY] || []) { el.scrollTop = top; el.scrollLeft = left; } delete window[KEY]; return true; }
  const settled = () => new Promise((done) => { const t = setTimeout(done, 400); requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); done(); }, 150))); });
  const screen = { x: 0, y: 0, w: innerWidth, h: innerHeight, vw: innerWidth };
  if (!quote) return screen;
  const SAME = { '’': "'", '‘': "'", '“': '"', '”': '"', '«': '"', '»': '"', '–': '-', '—': '-', '‑': '-' };
  const flat = (s) => s.replace(/[\s\u200b-\u200d\u2060\ufeff\u00ad]/g, '').replace(/[’‘“”«»–—‑]/g, (c) => SAME[c]).toLowerCase();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.data.trim() && n.parentElement && !n.parentElement.closest('script, style, noscript, template') && n.parentElement.getClientRects().length ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const nodes = []; let all = '';
  for (let n = walker.nextNode(); n; n = walker.nextNode()) { nodes.push([all.length, n]); all += flat(n.data); }
  const want = flat(quote);
  const at = want ? all.indexOf(want) : -1;
  if (at < 0) return { missing: true };
  const nodeAt = (i) => nodes.findLast(([from]) => from <= i)[1];
  const range = document.createRange();
  range.setStartBefore(nodeAt(at)); range.setEndAfter(nodeAt(at + want.length - 1));
  let el = range.commonAncestorContainer; if (el.nodeType !== 1) el = el.parentElement;
  while (el.parentElement && getComputedStyle(el).display.startsWith('inline')) el = el.parentElement;
  const near = (sel) => { for (let e = el; e && e !== document.body; e = e.parentElement) { if (e.matches(sel)) return e; const inside = [...e.querySelectorAll(sel)].find((x) => x.getBoundingClientRect().width > 60); if (inside) return inside; } return null; };
  const table = 'table, [role="table"], [role="grid"]', figure = 'figure, img, svg, canvas, picture, video';
  let box = el, until = null;
  if (zone === 'tableau') box = near(table);
  else if (zone === 'figure') { box = near(figure); box = box?.closest('figure') || box; }
  else if (zone === 'section') {
    const title = el.closest('h1, h2, h3, h4, h5, h6');
    box = title || el.closest('section, article, [role="region"]') || el;
    if (title) {
      // Du titre jusqu'au titre suivant de même rang, ou au bas de l'écran.
      const heads = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')];
      until = heads.slice(heads.indexOf(title) + 1).find((h) => h.tagName <= title.tagName && h.getClientRects().length) || document.documentElement;
    }
  } else box = el.closest(table) || el.closest('figure, pre, blockquote') || el;
  if (!box) return { missing: true, zone };
  const moved = [];
  for (let e = box.parentElement; e; e = e.parentElement) moved.push([e, e.scrollTop, e.scrollLeft]);
  const main = document.scrollingElement; if (main && !moved.some(([e]) => e === main)) moved.push([main, main.scrollTop, main.scrollLeft]);
  window[KEY] = moved;
  box.scrollIntoView({ behavior: 'instant', inline: 'nearest', block: until || box.getBoundingClientRect().height > innerHeight * 0.8 ? 'start' : 'center' });
  await settled();
  const r = box.getBoundingClientRect();
  let { left, right, top, bottom } = r;
  if (until) {
    const p = box.parentElement.getBoundingClientRect(); left = Math.min(left, p.left); right = Math.max(right, p.right);
    bottom = until === document.documentElement ? innerHeight : until.getBoundingClientRect().top;
  }
  const PAD = 10;
  const x = Math.max(0, left - PAD), y = Math.max(0, top - PAD);
  return { x, y, w: Math.min(innerWidth, right + PAD) - x, h: Math.min(innerHeight, bottom + PAD) - y, vw: innerWidth, partial: bottom > innerHeight + 4 || top < -4 };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function captureZone(tab, quote, zone) {
  const run = async (...args) => (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: locate, args }))[0]?.result;
  // Chrome ne capture que l'onglet affiché : un autre onglet l'est le temps de la capture.
  const [front] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  const away = front?.id !== tab.id;
  if (away) { await chrome.tabs.update(tab.id, { active: true }); await waitLoaded(tab.id).catch(() => {}); await sleep(400); }
  try {
    const rect = await run('find', quote || '', zone || '');
    if (!rect || rect.missing) return { missing: true };
    if (rect.w < 8 || rect.h < 8) return { missing: true };
    const [now] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
    if (now?.id !== tab.id) throw new Error("l'onglet affiché a changé pendant la capture.");
    const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    const k = bitmap.width / rect.vw;
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(rect.w * k)), Math.max(1, Math.round(rect.h * k)));
    canvas.getContext('2d').drawImage(bitmap, Math.round(rect.x * k), Math.round(rect.y * k), canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return { src: await fitImage(await canvas.convertToBlob({ type: 'image/png' })), partial: rect.partial };
  } finally {
    await run('back', '', '').catch(() => {});
    if (away && front) await chrome.tabs.update(front.id, { active: true }).catch(() => {});
  }
}

export const visualTools = (fn) => ({
  show_excerpt: {
    def: fn('show_excerpt', "Montre dans la réponse l'extrait exact d'une page web ou d'un document, avec sa source et un lien vers le passage. Mia vérifie le passage mot pour mot dans la source. À utiliser quand la formulation d'origine compte (preuve, clause, chiffre, définition) ou à la demande ; un ou deux extraits courts, pas plus. Source : tab_id, url ou file ; sans elle, les documents et pages de la conversation.", {
      quote: { type: 'string', description: 'Passage recopié mot pour mot de la source, sans le traduire ni le corriger (une à quelques phrases ; « […] » pour sauter une partie)' },
      tab_id: { type: 'number', description: "Identifiant de l'onglet (voir list_tabs ou les blocs <onglet>)" },
      url: { type: 'string', description: 'Adresse de la page' },
      file: { type: 'string', description: 'Nom du document joint à la conversation' },
      title: { type: 'string', description: 'Titre court (défaut : celui de la source)' },
    }, ['quote']),
    label: (a) => `Extrait : « ${clip(a.quote, 60)} »`,
    run: async (a, ctx) => {
      if (keyLength(a.quote) < 8) throw new Error('passage trop court pour être retrouvé sans ambiguïté.');
      if (String(a.quote).length > PASSAGE_MAX) throw new Error(`passage trop long (${PASSAGE_MAX} caractères au plus) : garde l'essentiel, avec « […] » pour sauter une partie.`);
      let read = 0;
      for await (const s of sources(a, ctx)) {
        read++;
        const text = findPassage(s.text, a.quote);
        if (!text || text.length > PASSAGE_MAX * 1.5) continue;
        const url = isWeb(s.url) ? s.url : '';
        return place(ctx, { kind: 'excerpt', title: clip(a.title || s.title || host(url) || 'Extrait', 120), from: clip(s.title, 160), url, link: passageUrl(url, text), text }, 'Passage vérifié dans la source.');
      }
      if (!read) throw new Error('source introuvable : donne tab_id, url ou le nom du document joint (file).');
      throw new Error("ce passage n'est pas mot pour mot dans la source : relis-la et recopie-le exactement, ou renonce à l'extrait. Ne le présente pas comme une citation.");
    },
  },
  show_capture: {
    def: fn('show_capture', "Montre dans la réponse une image d'une zone d'une page ouverte dans un onglet, avec sa mise en forme (tableau, graphique, schéma, maquette). À utiliser quand la mise en forme compte ou à la demande ; pour du texte, préfère show_excerpt. La page doit être ouverte (open_tab sinon). Tu ne vois pas l'image toi-même.", {
      tab_id: { type: 'number', description: "Identifiant de l'onglet (défaut : l'onglet affiché)" },
      quote: { type: 'string', description: 'Texte affiché dans la zone voulue, mot pour mot (titre, légende, cellule) ; sans lui, tout ce qui est à l\'écran' },
      zone: { type: 'string', enum: ['bloc', 'tableau', 'figure', 'section', 'ecran'], description: "Ce qu'il faut cadrer autour de ce texte (défaut : bloc)" },
      title: { type: 'string', description: 'Légende courte' },
    }),
    label: (a) => `Capture : ${a.title || a.quote ? `« ${clip(a.title || a.quote, 60)} »` : "partie affichée de l'onglet"}`,
    run: async (a, ctx) => {
      const tab = a.tab_id != null ? await chrome.tabs.get(Number(a.tab_id)).catch(() => null) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
      if (!tab) throw new Error('onglet introuvable (voir list_tabs).');
      if (!isWeb(tab.url)) throw new Error("cet onglet n'est pas une page web : précise tab_id (voir list_tabs).");
      const shot = await captureZone(tab, a.zone === 'ecran' ? '' : a.quote, a.zone);
      if (shot.missing) throw new Error("zone introuvable dans la page affichée : recopie un texte visible mot pour mot, change de zone, ou zone « ecran » pour ce qui est à l'écran.");
      return place(ctx, { kind: 'capture', title: clip(a.title || tab.title || host(tab.url), 120), from: clip(tab.title, 160), url: tab.url, src: shot.src }, `Capture faite${shot.partial ? ' (zone plus haute que l\'écran : seulement sa partie visible, dis-le)' : ''}.`);
    },
  },
});

export const imageTools = (fn) => ({
  generate_image: {
    def: fn('generate_image', "Génère une image (photo, illustration, visuel) à partir d'une description, avec le service choisi par l'utilisateur, et la montre dans la réponse. Seulement à sa demande : chaque image lui est facturée. Pour un schéma, un plan ou une icône, dessine plutôt en ```svg ; pour des chiffres, ```graphique. Il valide la description avant l'envoi.", {
      prompt: { type: 'string', description: 'Description complète : sujet, cadrage, style, lumière, couleurs, texte à écrire. Aucun nom de projet interne, de client ni de collègue' },
      format: { type: 'string', enum: ['carre', 'paysage', 'portrait'], description: 'Défaut : carre' },
      title: { type: 'string', description: 'Légende courte' },
    }, ['prompt']),
    label: (a) => `Image : « ${clip(a.title || a.prompt, 60)} »`,
    check: (a) => { if (!String(a.prompt || '').trim()) throw new Error("décris l'image."); },
    confirm: async (a, { settings }) => {
      const { name } = IMAGE_SERVICES[settings.images.service];
      const model = await imageModel(settings);
      return {
        title: 'Générer cette image ?', action: "Générer l'image",
        note: `Cette description, et elle seule, part à ${name}, qui facture l'image à votre clé. Vous pouvez la corriger.`,
        fields: [{ key: 'prompt', label: 'Description', long: true }, { key: 'service', label: 'Modèle', show: () => `${name} · ${model}` }],
      };
    },
    run: async (a, ctx) => {
      const { src, model } = await generateImage(ctx.settings, a);
      return place(ctx, { kind: 'image', title: clip(a.title || a.prompt, 120), prompt: String(a.prompt).slice(0, 4000), from: `${IMAGE_SERVICES[ctx.settings.images.service].name} · ${model}`, src }, 'Image générée.');
    },
  },
});
