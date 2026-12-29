// Publier une transcription de réunion en un clic : la page d'enregistrement confie la transcription
// au chat de Mia, avec le skill choisi pour la destination (Confluence au travail, Notion en perso).
// Mia rédige, montre le brouillon, et ne publie qu'après validation explicite.

import { locked, exclusive } from './lock.js';
import { serviceOn, cliConnector, getSettings } from './storage.js';
import { fullText } from '../record/text.js';
import { correctMeeting } from './lexicon.js';
import { parseDirectory } from './people.js';

/** Destinations disponibles selon les services connectés. */
export function publishTargets(settings = {}) {
  const targets = [];
  // Confluence : par les outils de Mia (URL renseignée, module « services » activé) ou par le connecteur Atlassian.
  if ((settings.services?.confluence?.baseUrl && serviceOn(settings, 'confluence')) || cliConnector(settings, 'atlassian')) {
    targets.push({ id: 'confluence', label: 'Confluence' });
  }
  // Notion : uniquement par le connecteur MCP Notion de la CLI Copilot.
  if (cliConnector(settings, 'notion')) targets.push({ id: 'notion', label: 'Notion' });
  return targets;
}

/** Page parente Confluence (id et clé d'espace) tirée d'une URL de page ou d'une clé d'espace. */
export function confluenceParent(where = '') {
  const w = where.trim();
  const id = /\/pages\/(\d+)/.exec(w)?.[1] || /[?&]pageId=(\d+)/.exec(w)?.[1] || '';
  const space = /\/spaces\/([^/?#]+)/.exec(w)?.[1] || (!id && /^~?[\w-]+$/.test(w) ? w : '');
  return { id, space: space ? decodeURIComponent(space) : '' };
}

const isoDay = (t) => new Date(t || Date.now()).toISOString().slice(0, 10);

/**
 * Message envoyé au chat : skill choisi (s'il y en a un) + consigne de publication.
 * @returns {string}
 */
export function publishRequest(target, meeting = {}, settings = {}) {
  const conf = settings.publish?.[target] || {};
  const skill = (conf.skill || '').trim();
  const title = meeting.title || 'Réunion';
  const day = isoDay(meeting.startedAt);
  const d = new Date(meeting.startedAt || Date.now());
  const pageTitle = `CR ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} – ${title}`;
  const write = skill
    ? `Rédige le compte rendu de la réunion « ${title} » du ${day} à partir de la transcription jointe, en suivant les consignes ci-dessus.`
    : `Rédige le compte rendu de la réunion « ${title} » du ${day} à partir de la transcription jointe : synthèse en quelques phrases, décisions, actions (responsable, échéance si elle est dite), points ouverts. N'invente rien : ce qui n'est pas dans la transcription n'y figure pas.`;
  let where;
  if (target === 'confluence') {
    const cf = settings.services?.confluence || {};
    const parent = confluenceParent(cf.meetings);
    const place = parent.id
      ? ` sous la page parente ${parent.id}${parent.space ? ` (espace ${parent.space})` : ' (lis-la avec confluence_get_page pour connaître son espace)'}`
      : parent.space ? ` dans l'espace ${parent.space}` : " (demande-moi l'espace ou la page parente si tu ne les connais pas)";
    // En mode Copilot CLI avec le connecteur Atlassian, on préfère ses outils : ils savent créer des live docs.
    const tool = cliConnector(settings, 'atlassian')
      ? "avec l'outil de création de page Confluence de ton connecteur Atlassian (à défaut, confluence_create_page)"
      : "avec confluence_create_page (ou l'outil de création de page Confluence de ton connecteur Atlassian)";
    where = `Puis publie-le sur Confluence ${tool}${place}, avec le titre « ${pageTitle} »${cf.meetingsLabel ? ` et, si l'outil le permet, l'étiquette « ${cf.meetingsLabel} »` : ''}.`;
  } else {
    const page = (conf.page || '').trim();
    where = `Puis publie-le dans Notion avec l'outil de création de page de ton connecteur Notion${page ? `, comme sous-page de ${page}` : " (demande-moi où le ranger si tu ne le sais pas)"}, avec le titre « ${pageTitle} ».`;
  }
  // Validation par carte (Oui / Non) : celle de l'outil de Mia, ou la demande d'autorisation de la CLI. Seule la CLI
  // lancée avec « tout autoriser » n'en montre pas : la validation se fait alors par écrit.
  const card = !(settings.provider === 'copilot-cli' && settings.copilotCli?.allowAll);
  const validate = card
    ? "Ne me montre pas de brouillon dans le chat et ne me demande pas de valider par écrit : appelle directement l'outil de publication avec le compte rendu complet. Mia m'affiche une carte de validation avec son contenu et rien n'est publié sans mon accord. Si je refuse, demande-moi en une ligne ce que je veux changer, puis relance la publication avec la version corrigée."
    : 'Avant toute publication, montre-moi le compte rendu complet et attends ma validation explicite.';
  // Après la publication, la conversation devient le fil de questions sur cette réunion.
  const after = "Une fois la page publiée, termine par : le lien de la page ; un résumé en cinq lignes au plus (les décisions qui comptent, ce qui m'attend, ce qui reste ouvert, les points ⚠️ à confirmer) ; puis une ligne m'invitant à poser mes questions. Pour mes questions suivantes dans cette conversation, réponds à partir de la transcription jointe et du compte rendu, en distinguant ce qui a été dit de ce que tu en déduis, et en signalant ce que la transcription bruitée rend incertain.";
  return [skill ? `/${skill}` : '', write, where, validate, after].filter(Boolean).join(' ');
}

/**
 * À la fin d'une transcription : 'ask' (proposer de publier le compte rendu, par défaut) ou 'none'. La publication
 * automatique a été retirée : un réglage 'auto', ou l'ancienne case `publish.auto`, vaut 'ask' (rien n'est réécrit).
 */
export const afterTranscript = (settings = {}) => (settings.publish?.after === 'none' ? 'none' : 'ask');

/** Adresse d'une page de compte rendu (Confluence, Notion) tapée ou collée : nettoyée, sinon ''. */
export function docUrl(text = '') {
  const url = String(text).trim().replace(/[)\].,;>»"']+$/, '');
  try { return /^https:$/.test(new URL(url).protocol) ? url : ''; } catch { return ''; }
}

/**
 * Page publiée d'après la conversation de publication : la dernière adresse Confluence (`/wiki/…/pages/…`,
 * ou sur le serveur réglé) ou Notion donnée par Mia, hors page parente des comptes rendus. '' si aucune.
 */
export function publishedUrl(messages = [], settings = {}) {
  const cf = settings.services?.confluence || {};
  const host = (() => { try { return new URL(cf.baseUrl).host; } catch { return ''; } })();
  const parent = confluenceParent(cf.meetings || '').id;
  let found = '';
  for (const m of messages) {
    if (m.role !== 'assistant' || m.error) continue;
    for (const raw of String(m.text || '').match(/https:\/\/[^\s<>"'`)\]]+/g) || []) {
      const url = docUrl(raw);
      let u; try { u = new URL(url); } catch { continue; }
      const confluence = /\/pages\/\d+/.test(u.pathname) && (u.host === host || /\.atlassian\.net$/.test(u.host));
      const notion = /(^|\.)notion\.(so|site)$/.test(u.host) && u.pathname.length > 1;
      if ((confluence && confluenceParent(url).id !== parent) || notion) found = url;
    }
  }
  return found;
}

// « Oui, publier » vaut pour le brouillon affiché, à l'endroit prévu : une publication au contenu ou à la cible différents
// (texte changé, consigne cachée dans un document lu) repasse par une carte.
const words = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const squash = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const urlsOf = (s) => (String(s ?? '').match(/https?:\/\/[^\s<>"'`)\]]+/g) || []).map((u) => u.replace(/[.,;:!?]+$/, ''));
const wholeWord = (text, v) => new RegExp(`(^|[^\\p{L}\\p{N}])${String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu').test(text);
/** Identifiant cité dans un texte : tel quel, ou sans ses tirets (Notion : l'adresse d'une page les omet). */
const cites = (text, v) => wholeWord(text, v) || (squash(v).length >= 20 && squash(text).includes(squash(v)));
/** Ce qu'une demande de création de page écrit, et où : titres, pages parentes, espaces, textes (outil de Mia ou connecteur). */
export function publishParts(args = {}) {
  const out = { title: [], parent: [], space: [], texts: [] };
  const walk = (v, key, depth) => {
    if (depth > 8 || v == null || v === '') return;
    if (typeof v === 'object') { for (const [k, x] of Object.entries(v)) walk(x, Array.isArray(v) ? key : k, depth + 1); return; }
    if (/^(page_?)?title$/i.test(key)) out.title.push(String(v));
    else if (/parent|ancestor|^(page|database|data_?source)_?id$/i.test(key) && !/type$/i.test(key)) out.parent.push(String(v));
    else if (/^space(_?(key|id))?$/i.test(key)) out.space.push(String(v));
    else if (/content|body|markdown|text|children/i.test(key) || words(v).split(' ').length >= 5) out.texts.push(String(v));
  };
  walk(args, '', 0);
  return out;
}
/**
 * La publication demandée est-elle celle du brouillon accepté ? '' si oui, sinon ce qui diffère (au moindre doute, une carte).
 * @param {string} draft réponse affichée sous « Oui, publier »
 * @param {object} args arguments de l'outil de création de page
 * @param {string[]} said ce que l'utilisateur a demandé (titre, emplacement) et ses réglages de publication
 */
export function publishDiffers(draft, args = {}, said = []) {
  // Couleurs posées par l'utilisateur : des repères (« pas ce qui est en rouge »). La carte montre ce qui part vraiment.
  if (/<span color="/.test(draft)) return 'le brouillon a des passages en couleur : vérifiez ce qui part';
  const { title, parent, space, texts } = publishParts(args);
  const shown = ` ${words(draft)} `;
  const lines = texts.join('\n').split('\n').map(words).filter((l) => l && !['markdown', 'html', 'storage', 'wiki', 'adf'].includes(l));
  if (!lines.length) return 'son contenu n’a pas pu être comparé';
  if (lines.some((l) => !shown.includes(` ${l} `))) return 'le texte n’est pas exactement celui du brouillon';
  if (texts.flatMap(urlsOf).some((u) => !urlsOf(draft).includes(u))) return 'un lien a changé';
  if (lines.join(' ').length < shown.length * 0.6) return 'une partie du brouillon manque';
  const asked = [draft, ...said].join('\n');
  if (title.some((t) => !` ${words(asked)} `.includes(` ${words(t)} `))) return 'le titre a changé';
  // Page parente donnée : c'est elle qui compte (le connecteur Atlassian y ajoute un identifiant d'espace inconnu de Mia).
  const where = parent.length ? parent : space;
  if (!where.length) return 'l’emplacement n’est pas précisé';
  if (where.some((v) => !cites(asked, v))) return 'l’emplacement n’est pas celui demandé';
  return '';
}

/** Nom de la pièce jointe portant la transcription. */
export const transcriptName = (meeting = {}) => `Transcription – ${meeting.title || 'Réunion'} – ${isoDay(meeting.startedAt)}.txt`;

/**
 * Transcription d'une réunion enregistrée jointe au chat (« Discuter de cette réunion », mention @) : texte corrigé par le
 * lexique, précisions comprises, avec l'identifiant de la réunion pour les outils (meeting_note, cr_save…).
 */
export function meetingAttachment(meeting, settings = {}, recSettings = {}) {
  const text = fullText(correctMeeting(meeting, settings?.transcription?.lexicon), { times: recSettings.times !== false, people: parseDirectory(recSettings.nicknames) });
  return { kind: 'text', name: transcriptName(meeting), text: `Réunion enregistrée « ${meeting.title || 'sans titre'} » (id ${meeting.id}).\n\n${text}` };
}

/** Conversation « Discuter de cette réunion » : une par réunion, d'identifiant fixe pour la retrouver. */
export const discussConvId = (meeting = {}) => `reunion-${meeting.id}`;

/**
 * « Discuter de cette réunion » : rouvre la discussion déjà menée sur cette réunion (comme le chat d'un onglet),
 * sinon en ouvre une nouvelle, transcription jointe et saisie prête (rien n'est envoyé).
 */
export const discussPending = (meeting, settings, recSettings, convs = []) => (
  convs.some((c) => c.id === discussConvId(meeting) && (c.messages?.length || c.old))
    ? { convId: discussConvId(meeting) }
    : {
      mode: 'global', fresh: true,
      newConv: { id: discussConvId(meeting), title: `Réunion : ${meeting.title || 'sans titre'}` },
      attachments: [meetingAttachment(meeting, settings, recSettings)],
    });

/** Conversation d'un compte rendu lancé dans un ancien lot (une conversation par réunion), toujours reconnue. */
export const batchChatId = (meeting = {}) => `cr-${meeting.id}`;

/**
 * Conversation où le compte rendu d'une réunion a été confié en dernier : celle du bouton « Publier » (`chatId`),
 * celle d'un ancien lot (`cr-<id>`), ou une série de comptes rendus (champ `crBatch`) qui la contient. Une réunion
 * relancée dans une nouvelle série appartient à la plus récente.
 */
export const meetingConv = (meeting = {}, convs = []) => convs
  .filter((c) => (meeting.chatId && c.id === meeting.chatId) || c.id === batchChatId(meeting) || c.crBatch?.items?.some((i) => i.id === meeting.id))
  .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];

/**
 * Messages d'une conversation qui portent sur la réunion : dans une série, de sa demande (marquée `crMeeting`)
 * à la demande de la réunion suivante ; sinon toute la conversation.
 */
export function meetingMessages(conv, meetingId) {
  const list = conv?.messages || [];
  if (!conv?.crBatch) return list;
  const from = list.findIndex((m) => m.crMeeting === meetingId);
  if (from < 0) return [];
  const next = list.findIndex((m, i) => i > from && m.crMeeting);
  return list.slice(from, next < 0 ? undefined : next);
}

/**
 * Demande au panneau pour rédiger et publier le compte rendu d'une réunion (nouvelle conversation, transcription jointe).
 * Partagée par l'enregistreur (bouton « Publier ») et le service worker (bouton de la notification de fin de transcription).
 * @returns {{ chatId: string, pending: object }}
 */
export function publishPending(meeting, target, settings) {
  const chatId = crypto.randomUUID();
  return {
    chatId,
    pending: {
      mode: 'global', autoSend: true, fresh: true, crMeeting: meeting.id,
      newConv: { id: chatId, title: `Réunion : ${meeting.title || 'sans titre'}` },
      text: publishRequest(target, meeting, settings),
      attachments: [{ kind: 'text', name: transcriptName(meeting), text: fullText(meeting) }],
    },
  };
}

/** Le compte rendu de cette réunion est confié à une conversation déjà ouverte sur elle : l'enregistreur y relèvera la page publiée. */
export const crInConversation = locked(async (meetingId, convId) => {
  const { recMeetings = [] } = await chrome.storage.local.get('recMeetings');
  const m = recMeetings.find((x) => x.id === meetingId);
  if (!m) return null;
  delete m.crAsk;
  Object.assign(m, { chatId: convId, updatedAt: Date.now() });
  await chrome.storage.local.set({ recMeetings });
  await clearCrAsk(meetingId).catch(() => {});
  return m;
});

/**
 * Notification « Publier le compte rendu ? » : boutons (deux au plus) selon les destinations, et identifiant
 * `crask:<choix des boutons>:<réunion>` qui permet au service worker d'ouvrir le panneau sans rien relire d'abord.
 */
export const CR_ASK_PREFIX = 'crask:';
export const crAskId = (meetingId, buttons) => `${CR_ASK_PREFIX}${buttons.map((b) => b.id).join(',')}:${meetingId}`;
/** { meetingId, choices } d'un identifiant de notification, ou null. */
export function parseCrAskId(id = '') {
  if (!id.startsWith(CR_ASK_PREFIX)) return null;
  const rest = id.slice(CR_ASK_PREFIX.length);
  const at = rest.indexOf(':');
  return at < 0 ? null : { choices: rest.slice(0, at).split(','), meetingId: rest.slice(at + 1) };
}
/** Retire la notification d'une réunion (question tranchée ailleurs). */
export async function clearCrAsk(meetingId) {
  const all = await chrome.notifications?.getAll?.().catch(() => ({})) || {};
  for (const id of Object.keys(all)) if (parseCrAskId(id)?.meetingId === meetingId) chrome.notifications.clear(id);
}
export function crAskButtons(targets = []) {
  return targets.length > 1 ? targets.slice(0, 2).map((t) => ({ id: t.id, title: t.label })) : [...targets.map((t) => ({ id: t.id, title: `Publier sur ${t.label}` })), { id: 'no', title: 'Non' }];
}

/**
 * Réponse à « Publier le compte rendu ? » hors de l'enregistreur (bouton de la notification) : retire crAsk de la réunion
 * et, pour une destination, lui associe la conversation (chatId) et rend la demande à confier au panneau. null sinon.
 */
export async function answerCrAsk(meetingId, choice) {
  const settings = await getSettings();
  return exclusive(async () => {
  const { recMeetings = [] } = await chrome.storage.local.get('recMeetings');
  const m = recMeetings.find((x) => x.id === meetingId);
  if (!m || m.crUrl || m.chatId) return null;
  delete m.crAsk;
  let pending = null;
  if (publishTargets(settings).some((t) => t.id === choice)) {
    const r = publishPending(m, choice, settings);
    m.chatId = r.chatId;
    pending = r.pending;
  }
  m.updatedAt = Date.now(); // l'enregistreur ouvert et la synchronisation reprennent cette version
  await chrome.storage.local.set({ recMeetings });
  return pending;
  });
}
