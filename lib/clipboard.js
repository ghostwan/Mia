// Copie dans le presse-papiers depuis une page de Mia (panneau, pleine page).
// « rich » : HTML mis en forme pour Teams, Outlook, Word, Notion… (clipboardHtml), avec le Markdown en texte brut
// pour les éditeurs qui ne lisent pas le HTML ; « markdown » : le Markdown seul.
import { clipboardHtml } from './markdown.js';

/** Repli sans focus (réponse du modèle en cours, autre fenêtre au premier plan) : permission clipboardWrite. */
function execCopy(text, html) {
  const onCopy = (e) => {
    e.preventDefault();
    if (html) e.clipboardData.setData('text/html', html);
    e.clipboardData.setData('text/plain', text);
  };
  document.addEventListener('copy', onCopy, { once: true });
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* ok reste faux */ }
  document.removeEventListener('copy', onCopy);
  return ok;
}

/** @returns {Promise<boolean>} vrai si le texte est dans le presse-papiers */
export async function copyText(text, format = 'rich') {
  if (typeof document === 'undefined') return false;
  const html = format === 'markdown' ? '' : `<meta charset="utf-8"><div>${clipboardHtml(text)}</div>`;
  try {
    if (html && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      })]);
    } else await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return execCopy(text, html);
  }
}
