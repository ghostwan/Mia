// Mode auto (« Piloter cet onglet ») : dans l'onglet confié par l'utilisateur, et tant qu'il reste sur le même site
// (origine exacte), Mia clique, écrit et navigue sans carte. Ce fichier dit quand elle doit quand même s'arrêter.
// Le filet des actions difficiles à annuler lit les libellés : il est imparfait (icône sans nom, langue absente) et une
// page malveillante peut mentir sur les siens. Il complète le choix de l'utilisateur, il ne le remplace pas.

const plain = (s) => String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[’']/g, ' ').replace(/[_\-/.]+/g, ' ').replace(/\s+/g, ' ').trim();

const HARD = new RegExp(`\\b(${[
  // supprimer
  'supprim\\w*', 'suppression', 'effacer?', 'delete\\w*', 'deletion', 'remove', 'erase', 'destroy', 'discard', 'trash', 'corbeille', 'purger?', 'reset', 'reinitialis\\w*',
  'revo(quer|ke)', 'resili\\w*', 'unsubscribe', 'se desabonner', 'annuler (la|le|l|ma|mon|mes|cette|cet|ce)', 'cancel (order|subscription|booking|my|the|this)', 'loschen', 'eliminar', 'borrar',
  // envoyer, publier, valider
  '(r?envoyer|envoi)', 'send', 'resend', 'publi(er|sh|car)', 'diffuser', 'soumettre', 'submit', 'valider', 'confirm(er|ar|ed)?', 'approuver', 'approve', 'merge', 'fusionner',
  'deploy(er)?', 'deployer', 'signer', 'senden', 'enviar', 'veroffentlichen',
  // payer
  'pay(er|ez|ment|ments)?', 'paiement', 'achat', 'acheter', 'buy', 'purchase', 'checkout', 'commander', 'place (your )?order', 'order now', 'passer (la |ma )?commande', 'reserver', 'book now',
  's abonner', 'subscribe', 'donate', 'faire un don', 'virement', 'transfer(er|t)?', 'kaufen', 'bezahlen', 'comprar', 'pagar',
].join('|')})\\b`);
// Mots trop courants pour être cherchés dans une phrase : seulement quand ils sont tout le libellé.
const ALONE = /^(post|poster|comment|commenter|reply|repondre|tweet)$/;
const SEARCH = /\b(recherch\w*|chercher|search|filtr\w*|filter)\b/;

/** Le libellé annonce-t-il un envoi, une publication, une suppression ou un paiement ? */
export const irreversible = (text) => { const t = plain(text); return ALONE.test(t) || HARD.test(t); };

const SEND = /\b(r?envoyer|envoi|send|resend|publi(er|sh|car)|diffuser|soumettre|submit|senden|enviar|post|poster|reply|repondre|comment|commenter|tweet)\b/;
/** Le libellé annonce-t-il l'envoi d'un message ? La carte montre alors ce qui partira. */
export const sends = (text) => SEND.test(plain(text));

const HARD_WHY = 'cette action semble difficile à annuler (envoi, publication, suppression ou paiement)';

function leaves(target, origin) {
  if (!target || /^javascript:/i.test(target)) return false;
  try { return new URL(target).origin !== origin; } catch { return false; }
}

/**
 * Raison de demander quand même une validation en mode auto, ou ''.
 * @param {'click'|'key'|'fill'|'select'} op
 * @param {object} out description de l'élément (act('describe') de lib/pageactions.js)
 * @param {{origin: string, value?: string, key?: string}} o site de l'onglet, valeur choisie, touche
 */
export function pilotStop(op, out, { origin, value, key } = {}) {
  if (!out?.ok) return ''; // élément introuvable : l'action échouera d'elle-même, sans rien toucher
  if (out.origin !== origin) return 'l’élément est dans un cadre qui vient d’un autre site';
  if (op === 'fill') return '';
  if (op === 'select') return irreversible(value) ? HARD_WHY : '';
  if (op === 'key' && key !== 'Enter' && key !== ' ') return '';
  const typing = out.kind === 'field';
  if (typing && !(op === 'key' && key === 'Enter')) return ''; // clic ou espace dans un champ
  if (leaves(out.target, origin)) return 'elle mène hors du site';
  if (typing) {
    if (out.search || SEARCH.test(plain(out.hint))) return '';
    if (!out.submit) return 'Entrée peut envoyer ce qui est écrit';
    return irreversible(out.submit) ? HARD_WHY : '';
  }
  return irreversible(out.hint) ? HARD_WHY : '';
}

/** Chargement d'une adresse du même site dans l'onglet piloté : raison de s'arrêter, ou ''. */
export function pilotUrlStop(url, origin) {
  try {
    const u = new URL(url);
    if (u.origin !== origin) return 'elle mène hors du site';
    let words = u.pathname + ' ' + u.search;
    try { words = decodeURIComponent(words); } catch { /* adresse mal encodée : lue telle quelle */ }
    return irreversible(words.replace(/[?&=+]/g, ' ')) ? HARD_WHY : '';
  } catch { return 'l’adresse est illisible'; }
}

/** L'onglet confié est-il bien celui de l'action, encore sur le site confié ? */
export const piloting = (grant, at) => !!grant && !!at?.origin && grant.tabId === at.tabId && grant.origin === at.origin;
