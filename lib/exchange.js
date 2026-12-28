// Échange d'une conversation : une question de l'utilisateur et ce qui la suit (précisions envoyées pendant la réponse,
// réponse, suites) jusqu'à la question suivante ou au résumé d'un compactage. Sert à le supprimer, et à le remettre.
// Fonctions pures, sans DOM ni stockage.

const asks = (m) => m?.role === 'user' && !m.precision;
const same = (a, b) => !!a && !!b && a.role === b.role && a.text === b.text;

/** L'échange ouvert par la question à `index` : { start, count }, ou null si ce message n'est pas une question. */
export function exchangeAt(messages = [], index = -1) {
  if (!asks(messages[index])) return null;
  let end = index + 1;
  while (end < messages.length && !asks(messages[end]) && !messages[end].compact) end++;
  return { start: index, count: end - index };
}

/**
 * `messages` sans le bloc `remove` (retrouvé à `index`, sinon ailleurs, par rôle et texte), avec `insert` à sa place ;
 * null si le bloc à retirer n'y est plus.
 */
export function spliceMessages(messages = [], { index = 0, remove = [], insert = [] } = {}) {
  let at = Math.min(Math.max(index, 0), messages.length);
  if (remove.length) {
    const here = (i) => remove.every((m, k) => same(messages[i + k], m));
    if (!here(at)) at = messages.findIndex((_, i) => here(i));
    if (at < 0) return null;
  }
  return [...messages.slice(0, at), ...insert, ...messages.slice(at + remove.length)];
}

/**
 * Ce qui sépare deux versions d'une conversation quand un seul bloc de messages a été retiré ou remis :
 * { at, removed, added } ; null si elles diffèrent autrement.
 */
export function blockChange(was = [], now = []) {
  if (was.length === now.length) return null;
  const [long, short] = was.length > now.length ? [was, now] : [now, was];
  const n = long.length - short.length;
  let at = 0;
  while (at < short.length && same(short[at], long[at])) at++;
  if (!short.slice(at).every((m, i) => same(m, long[at + n + i]))) return null;
  return was.length > now.length ? { at, removed: n, added: [] } : { at, removed: 0, added: now.slice(at, at + n) };
}
