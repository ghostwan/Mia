// Réponses épinglées : `pinned` (date) sur un message de la conversation, facultatif (absent = non épinglée, comme dans
// les conversations d'avant). La réponse reste à sa place : rien n'est copié. Fonctions pures, sans DOM.
import { renderMarkdown, stripStyles } from './markdown.js';

/** Conversations gardées sur l'ordinateur quand un dépôt est relié : les plus anciennes au-delà n'y restent que dans le dépôt (lib/oldchats.js). */
export const CONVERSATIONS_MAX = 300;
export const pinnedMessages = (conv) => (conv?.messages || []).filter((m) => m.pinned);

/** Conversations au-delà des `max` premières, sauf celles qui ont une réponse épinglée ou un document (lib/doc.js) : elles restent sur l'ordinateur. */
export const beyondLimit = (list, max = CONVERSATIONS_MAX) => list.slice(max).filter((c) => !pinnedMessages(c).length && !c?.messages?.some((m) => m.doc));

const plain = (line) => stripStyles(line)
  .replace(/^\s*(?:>\s?)*(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]\]\s+)?/, '')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/(\*\*|__|~~|`)/g, '')
  .replace(/(^|[^\w*])[*_](\S(?:.*?\S)?)[*_](?![\w*])/g, '$1$2')
  .replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();

/** Titre d'une réponse : son premier intertitre (« ## … » ou ligne toute en gras), sinon sa première ligne. */
export function pinTitle(text) {
  const lines = String(text || '').replace(/^```[^\n]*\n[\s\S]*?(?:^```[ \t]*$|(?![\s\S]))/gm, '').split('\n').filter((l) => l.trim());
  const head = lines.find((l) => /^#{1,6}\s+\S/.test(l) || /^\s*\*\*[^*]+\*\*\s*:?\s*$/.test(l));
  return plain(head || lines.find((l) => plain(l) && !/^[\s|:*_-]+$/.test(l)) || '').replace(/\s*:$/, '').slice(0, 120) || 'Réponse de Mia';
}

/** Avancement des cases à cocher et des statuts de tableau : { done, total, ko }, ou null s'il n'y en a pas (bloc de code exclu). */
export function taskProgress(text) {
  const found = renderMarkdown(String(text || ''), { tasks: true }).match(/<input type="checkbox" data-line="\d+"( checked)?>|<button type="button" class="cell-status \w+"/g);
  if (!found) return null;
  const ko = found.filter((b) => b.endsWith(' ko"')).length;
  return { done: ko + found.filter((b) => b.includes(' checked') || b.endsWith(' ok"')).length, total: found.length, ko };
}
