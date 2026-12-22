// Réponses épinglées : `pinned` (date) sur un message de la conversation, facultatif (absent = non épinglée, comme dans
// les conversations d'avant). La réponse reste à sa place : rien n'est copié. Fonctions pures, sans DOM.
import { renderMarkdown } from './markdown.js';

export const CONVERSATIONS_MAX = 300;
export const pinnedMessages = (conv) => (conv?.messages || []).filter((m) => m.pinned);

/** Les `max` premières conversations de la liste, et celles d'après qui ont une réponse épinglée. */
export const keepConversations = (list, max = CONVERSATIONS_MAX) => list.filter((c, i) => i < max || pinnedMessages(c).length > 0);

const plain = (line) => line
  .replace(/^\s*(?:>\s?)*(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]\]\s+)?/, '')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/(\*\*|__|~~|`)/g, '')
  .replace(/(^|[^\w*])[*_](\S(?:.*?\S)?)[*_](?![\w*])/g, '$1$2')
  .replace(/\s+/g, ' ').trim();

/** Titre d'une réponse : son premier intertitre (« ## … » ou ligne toute en gras), sinon sa première ligne. */
export function pinTitle(text) {
  const lines = String(text || '').replace(/^```[^\n]*\n[\s\S]*?(?:^```[ \t]*$|(?![\s\S]))/gm, '').split('\n').filter((l) => l.trim());
  const head = lines.find((l) => /^#{1,6}\s+\S/.test(l) || /^\s*\*\*[^*]+\*\*\s*:?\s*$/.test(l));
  return plain(head || lines.find((l) => plain(l) && !/^[\s|:*_-]+$/.test(l)) || '').replace(/\s*:$/, '').slice(0, 120) || 'Réponse de Mia';
}

/** Avancement des cases à cocher : { done, total }, ou null s'il n'y en a pas (celles d'un bloc de code ne comptent pas). */
export function taskProgress(text) {
  const boxes = renderMarkdown(String(text || ''), { tasks: true }).match(/<input type="checkbox" data-line="\d+"( checked)?>/g);
  return boxes ? { done: boxes.filter((b) => b.includes(' checked')).length, total: boxes.length } : null;
}
