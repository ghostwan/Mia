// Gestes communs à la visionneuse et à « Mes pages » : télécharger une page, demander à Mia de la retoucher.
import { openSidePanel } from '../lib/panel.js';

let windowId = null;
chrome.windows.getCurrent().then((w) => { windowId = w.id; }, () => {});

export function downloadPage(page) {
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([page.html], { type: 'text/html' })),
    download: `${page.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'page'}.html`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/**
 * Ouvre le chat de Mia avec une demande pré-remplie (jamais envoyée d'office : c'est à l'utilisateur de dire
 * ce qu'il veut changer). Sans page : demande d'une nouvelle page.
 */
export function askMia(page) {
  openSidePanel(windowId); // avant tout await, dans le geste de l'utilisateur
  const text = page
    ? `Retouche ma page « ${page.title} » (id ${page.id}) : `
    : 'Crée-moi une page web qui ';
  chrome.storage.session.set({ pending: {
    id: crypto.randomUUID(), ...(windowId !== null ? { windowId } : {}), mode: 'global', fresh: !page, autoSend: false, text,
  } });
}

/** App locale : retouche par Mia (read_app → update_app, validée dans la carte) ; demande pré-remplie, non envoyée. */
export function askMiaApp(app) {
  openSidePanel(windowId); // avant tout await, dans le geste de l'utilisateur
  chrome.storage.session.set({ pending: {
    id: crypto.randomUUID(), ...(windowId !== null ? { windowId } : {}), mode: 'global', fresh: false, autoSend: false,
    text: `Retouche mon app « ${app.name} » (id ${app.id}) : `,
  } });
}

/** Page reçue d'un catalogue : la refaire avec ses propres données, d'après sa recette (demande pré-remplie, non envoyée). */
export function askRecipe(page) {
  openSidePanel(windowId);
  const text = `Crée-moi une page web « ${page.title} » à partir de mes propres données, d'après cette recette : ${page.recipe}`;
  chrome.storage.session.set({ pending: {
    id: crypto.randomUUID(), ...(windowId !== null ? { windowId } : {}), mode: 'global', fresh: true, autoSend: false, text,
  } });
}
