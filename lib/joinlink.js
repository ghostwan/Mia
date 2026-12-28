// Lien pour rejoindre une réunion en ligne, retrouvé dans une invitation. Fonctions pures, sans DOM.

// Services connus : un lien quelconque de l'invitation (document, aide Teams, numéro d'appel) n'est pas la réunion.
const MEETING = [
  /^https:\/\/teams\.(microsoft|live)\.com\/(l\/meetup-join|meet)\//i,
  /^https:\/\/teams\.cloud\.microsoft\/(l\/meetup-join|meet)\//i,
  /^https:\/\/meet\.google\.com\/[a-z]{3,4}-[a-z]{3,4}-[a-z]{3,4}/i,
  /^https:\/\/([\w-]+\.)?zoom\.us\/(j|w|my|s)\//i,
  /^https:\/\/[\w.-]+\.webex\.com\/(meet|join|[\w.-]+\/j\.php)/i,
  /^https:\/\/whereby\.com\/[\w-]+/i,
];
/** Page de l'événement dans un agenda : elle montre la réunion, elle ne la rejoint pas. */
const CALENDAR = /^https:\/\/(outlook\.(office|office365|live)\.com|outlook\.cloud\.microsoft|www\.google\.com\/calendar|calendar\.google\.com)(\/|$)/i;

/** Adresse d'un événement précis dans son agenda (Outlook, Google), sinon '' : la page d'accueil de l'agenda ne compte pas. */
export const eventPage = (url) => (CALENDAR.test(url || '') && /[?&](itemid|eid)=.|\/(item|eventedit)\/./i.test(url) ? url : '');

/** Adresse d'origine d'un lien réécrit par la protection d'Outlook (« Safe Links »). */
function unwrap(url) {
  try {
    const u = new URL(url);
    return /\.safelinks\.protection\.outlook\.com$/i.test(u.hostname) ? u.searchParams.get('url') || url : url;
  } catch { return url; }
}

/** Premier lien de réunion en ligne trouvé dans un texte (ou une liste d'adresses), sinon ''. */
export function findJoinLink(text) {
  for (const raw of String(text || '').replace(/&amp;/g, '&').match(/https:\/\/[^\s<>"'`\\]+/gi) || []) {
    const url = unwrap(raw.replace(/[.,;:!?)\]»]+$/, ''));
    if (MEETING.some((m) => m.test(url))) return url;
  }
  return '';
}

/** Lien donné par l'agenda : gardé s'il est en https et ne mène pas à la page de l'événement. */
export const cleanJoinLink = (url) => (/^https:\/\//i.test(url || '') && !CALENDAR.test(unwrap(url)) ? unwrap(url) : '');
