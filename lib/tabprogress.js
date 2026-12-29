// Avancement d'une transcription sur l'onglet (à l'essai, experimental.tabProgress) : anneau autour du micro et « 42 % · … »
// devant le titre ; point rouge pendant l'enregistrement (durée inconnue : pas de pourcentage), gris en pause.
// L'enregistreur peut être un cadre (conversation, fiche d'une réunion) : c'est l'onglet qui l'affiche qui est marqué.

const MIC = '<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v3"/>';
const mic = (scale, color, width) => `<g transform="translate(${24 - 12 * scale} ${24 - 12 * scale}) scale(${scale})" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${MIC}</g>`;
const svg = (body) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">${body}</svg>`)}`;

/** Pourcentage entier, jamais 100 avant la fin. */
export const percent = ({ done, total }) => (total > 0 ? Math.min(99, Math.max(0, Math.floor((done / total) * 100))) : 0);

/** Icône et début de titre d'un état : { rec: 'on' | 'paused' } ou { done, total }. */
export function tabLook(state) {
  if (state.rec) {
    return { prefix: '', icon: svg(`<rect width="48" height="48" rx="12" fill="#6d3be0"/>${mic(1.6, '#fff', 2.3)}<circle cx="37" cy="37" r="10" fill="${state.rec === 'paused' ? '#adb5bd' : '#e03131'}" stroke="#fff" stroke-width="3"/>`) };
  }
  const p = percent(state);
  const R = 20; const length = 2 * Math.PI * R;
  const arc = p ? `<circle cx="24" cy="24" r="${R}" fill="none" stroke="#6d3be0" stroke-width="8" stroke-dasharray="${((length * p) / 100).toFixed(1)} ${length.toFixed(1)}" transform="rotate(-90 24 24)"/>` : '';
  return { prefix: `${p} % · `, icon: svg(`<circle cx="24" cy="24" r="24" fill="#fff"/><circle cx="24" cy="24" r="${R}" fill="none" stroke="#d9cdf7" stroke-width="8"/>${arc}${mic(1.05, '#5b21d6', 3.2)}`) };
}

/** Document de l'onglet : celui de la page qui contient l'enregistreur, sinon le sien. */
export function tabDocument(win = window) {
  try { return win.top.document || win.document; } catch { return win.document; } // cadre d'une autre origine
}

/**
 * Marque un onglet : show(état) pose icône et titre, show(null) rend ceux de la page. Si la page change les siens entre-temps
 * (autre conversation, titre trouvé), ils sont retenus pour la fin et le titre reste précédé de l'avancement.
 */
export function tabProgress(doc) {
  let page = null; // { title, icon } de la page, tant que l'onglet est marqué
  let look = null;
  let set = null; // ce qui a été posé : { title, icon }
  const link = () => doc.querySelector('link[rel="icon"]');
  const put = () => {
    set = { title: look.prefix + page.title, icon: look.icon };
    if (doc.title !== set.title) doc.title = set.title;
    if (link() && link().getAttribute('href') !== set.icon) link().setAttribute('href', set.icon);
  };
  const observer = new MutationObserver(() => {
    if (!look) return;
    const icon = link()?.getAttribute('href');
    if (doc.title !== set.title) page.title = doc.title;
    if (icon !== set.icon) page.icon = icon;
    put();
  });
  return {
    show(state) {
      if (!state) {
        if (!look) return;
        observer.disconnect();
        look = null;
        if (doc.title === set.title) doc.title = page.title;
        if (page.icon && link()?.getAttribute('href') === set.icon) link().setAttribute('href', page.icon);
        return;
      }
      if (!look) {
        page = { title: doc.title, icon: link()?.getAttribute('href') };
        observer.observe(doc.head, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['href'] });
      }
      look = tabLook(state);
      put();
    },
  };
}
