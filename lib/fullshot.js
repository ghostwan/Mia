// Capture de la page entière (expérimental) : Mia fait défiler l'onglet écran par écran, capture chacun et les
// assemble. Le défilement se fait sur la fenêtre ou, dans les applications web (Jira, Confluence, Teams…), sur le
// plus grand conteneur défilant. Les éléments fixes (en-têtes, barres) sont masqués après le premier écran pour ne
// pas se répéter, puis la page est remise dans son état d'origine.

const MAX_SCREENS = 12;      // au-delà, la capture s'arrête (page « infinie »)
const SCREENS_PER_IMAGE = 3; // une image par tranche de 3 écrans : lisible par le modèle une fois réduite
const MAX_WIDTH = 1600;
const CAPTURE_GAP = 600;     // Chrome limite captureVisibleTab à 2 appels par seconde

/** Fonction injectée dans la page : prépare, fait défiler ou restaure selon `op`. */
function pageStep(op, arg) {
  const KEY = '__miaFullShot';
  const doc = document.documentElement;
  if (op === 'init') {
    const winScroll = (document.scrollingElement || doc).scrollHeight > innerHeight + 4;
    let el = null;
    if (!winScroll) {
      let best = 0;
      for (const e of document.querySelectorAll('body *')) {
        if (e.scrollHeight <= e.clientHeight + 40 || e.clientHeight < 150) continue;
        if (!/auto|scroll|overlay/.test(getComputedStyle(e).overflowY)) continue;
        const r = e.getBoundingClientRect();
        const area = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
        if (area > best) { best = area; el = e; }
      }
    }
    const scroller = el || document.scrollingElement || doc;
    const r = el ? el.getBoundingClientRect() : { left: 0, top: 0, width: doc.clientWidth || innerWidth, height: innerHeight };
    const rect = { x: Math.max(0, r.left), y: Math.max(0, r.top), w: Math.min(r.width, innerWidth - Math.max(0, r.left)), h: Math.min(el ? el.clientHeight : r.height, innerHeight - Math.max(0, r.top)) };
    window[KEY] = { scroller, top: scroller.scrollTop, behavior: scroller.style.scrollBehavior, hidden: [] };
    scroller.style.scrollBehavior = 'auto';
    if (!el) doc.style.scrollBehavior = 'auto';
    return { rect, total: scroller.scrollHeight, view: rect.h, vw: innerWidth, scrollable: scroller.scrollHeight > rect.h + 4 };
  }
  const st = window[KEY];
  if (!st) return null;
  if (op === 'hideFixed') {
    for (const e of document.querySelectorAll('body *')) {
      if (e.contains(st.scroller)) continue;
      const pos = getComputedStyle(e).position;
      if (pos !== 'fixed' && pos !== 'sticky') continue;
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      st.hidden.push([e, e.style.visibility]);
      e.style.setProperty('visibility', 'hidden', 'important');
    }
    return true;
  }
  if (op === 'scroll') {
    st.scroller.scrollTop = arg;
    return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => done(st.scroller.scrollTop), 120))));
  }
  if (op === 'restore') {
    for (const [e, v] of st.hidden) e.style.visibility = v;
    st.scroller.scrollTop = st.top;
    st.scroller.style.scrollBehavior = st.behavior;
    doc.style.scrollBehavior = '';
    delete window[KEY];
    return true;
  }
}

const run = async (tabId, op, arg) => {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: pageStep, args: [op, arg ?? null] });
  return res?.result;
};

const loadImage = (url) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Capture la page entière de l'onglet `tab` (actif dans sa fenêtre) et renvoie une liste d'images JPEG (data URL),
 * une par tranche de SCREENS_PER_IMAGE écrans. Page non défilable : une seule capture de l'écran visible.
 * onProgress(i, n) annonce l'écran en cours.
 */
export async function captureFullPage(tab, { onProgress, quality = 80 } = {}) {
  const shoot = () => chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 90 });
  let info;
  try { info = await run(tab.id, 'init'); } catch { info = null; }
  if (!info?.scrollable) {
    if (info) await run(tab.id, 'restore').catch(() => {});
    return [await shoot()];
  }
  const frames = []; // { url, top } : top = position de défilement réelle de l'écran capturé
  const n = Math.min(MAX_SCREENS, Math.ceil(info.total / info.view));
  try {
    let last = 0;
    for (let i = 0; i < n; i++) {
      onProgress?.(i + 1, n);
      const top = await run(tab.id, 'scroll', i * info.view);
      if (i && top <= frames.at(-1).top) break; // plus rien à faire défiler
      const wait = CAPTURE_GAP - (Date.now() - last);
      if (wait > 0) await sleep(wait);
      frames.push({ url: await shoot(), top });
      last = Date.now();
      if (i === 0) await run(tab.id, 'hideFixed');
    }
  } finally {
    await run(tab.id, 'restore').catch(() => {});
  }
  return stitch(frames, info, quality);
}

/** Assemble les écrans : chaque écran ne recouvre que ce qui suit le précédent (dernier écran souvent décalé). */
async function stitch(frames, info, quality) {
  const imgs = await Promise.all(frames.map((f) => loadImage(f.url)));
  const ratio = imgs[0].naturalWidth / info.vw; // pixels de l'image par pixel CSS
  const sx = info.rect.x * ratio, sy = info.rect.y * ratio, sw = info.rect.w * ratio, view = info.view * ratio;
  const scale = Math.min(1, MAX_WIDTH / sw);
  const out = [];
  let covered = frames[0].top; // position CSS jusqu'où la page est déjà dans les images
  for (let start = 0; start < frames.length; start += SCREENS_PER_IMAGE) {
    const group = frames.slice(start, start + SCREENS_PER_IMAGE);
    const first = covered;
    const end = group.at(-1).top + info.view;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(sw * scale);
    canvas.height = Math.round((end - first) * ratio * scale);
    const g = canvas.getContext('2d');
    group.forEach((f, k) => {
      const img = imgs[start + k];
      const skip = (covered - f.top) * ratio; // haut de l'écran déjà présent
      const h = view - skip;
      if (h <= 0) return;
      g.drawImage(img, sx, sy + skip, sw, h, 0, (covered - first) * ratio * scale, sw * scale, h * scale);
      covered = f.top + info.view;
    });
    out.push(canvas.toDataURL('image/jpeg', quality / 100));
  }
  return out;
}
