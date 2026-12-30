// « Tout en conversation » (settings.experimental.convFirst) : cliquer sur un élément (lien, tâche,
// réunion enregistrée ou de l'agenda) ouvre une conversation nourrie de son contenu, au lieu de l'élément lui-même. Un élément = une conversation :
// le même clic, plus tard ou sur un autre ordinateur, y revient.
//
// Contexte : { kind, ref, title, url?, at? } — kind : clé de CONTEXT_KINDS ; ref : adresse, id de tâche ou de réunion.
// Réunion de l'agenda (event) : aussi { start, end, people, organizer, location, desc, free? }, pour vivre sans l'agenda ; sa
// transcription (meeting) rejoint la même conversation : la réunion enregistrée porte son identifiant (`convId`).
// Une conversation garde les siens dans `contexts` (facultatif, absent des conversations d'avant), synchronisés avec elle.
// Le contenu lu part au modèle dans le champ `api` de la question, comme une page jointe. Dernier relevé des liens, pour
// dire ce qui a changé : clé locale « contextSnaps », cache propre à cet ordinateur (jamais synchronisé).
// Ajouter un contexte : une entrée de CONTEXT_KINDS et sa lecture dans READERS. Pas de DOM ici (service worker compris).
import { locked } from './lock.js';
import { getSettings } from './storage.js';
import { allConversations, readOldConversation } from './oldchats.js';
import { getTabContext, renderContextBlocks } from './context.js';
import { readWatched, normalizeText, lineDiff } from './watch.js';
import { LOGIN, WORK_TABS } from './worktabs.js';
import { getTodos, todoFacts } from './todos.js';
import { topicToMarkdown, stepsOf, cadreOf } from './topicsdata.js';
import { meetingAttachment, discussConvId } from './publish.js';
import { changeFiles } from './changeask.js';
import { pdfToText } from './pdf.js';
import { cleanJoinLink, eventPage } from './joinlink.js';
import { cachedPrep, canReadAttendees, readOutlookAttendees, dayKey } from './dashboard.js';

const PAGE_MAX = 40000;
const FILE_MAX = 200000;
const SNAPS_MAX = 60;
const DIFF_MAX = 12000;

// L'ouverture ne déroule pas une grille : Mia s'imprègne du contenu, le montre en deux ou trois phrases, et laisse la main.
const OPEN = "Imprègne-toi de ce contenu selon ce qu'il est, pour que nous puissions en parler ensuite : c'est moi qui mènerai la conversation. Si comprendre l'essentiel demande un élément lié (ticket parent, page citée, discussion), va le lire avec tes outils, sans élargir au-delà. Réponds seulement en deux ou trois phrases : ce que c'est et ce qui en fait le cœur, avec les mots du sujet. Pas de résumé complet, pas de liste, pas de rubriques toutes faites (nouveautés, actions, attentes), pas de propositions de suite ni de question finale. N'invente rien.";

/** label : nom affiché ; icon : sidepanel/icons.js ; ask : ma question, telle qu'elle s'affiche ; request : ce que le modèle reçoit. */
export const CONTEXT_KINDS = {
  link: {
    label: 'Page', icon: 'link', ask: 'Parlons de cette page.',
    request: `Je veux parler avec toi de cette page, sans l'ouvrir. Selon sa nature, retiens ce qui compte pour en discuter : une spec (besoin, règles, cas limites, zones floues), un ticket (demande, état, échanges), une merge request (intention, changements, remarques), un article (thèse, arguments), une documentation (ce qu'elle permet, comment), un tableau de bord (ce qu'il mesure), une discussion (positions, points en suspens), ou autre chose. ${OPEN}`,
    add: "Voici une page de plus pour cette conversation. Imprègne-t'en et dis-moi en une ou deux phrases ce que c'est et son lien avec ce dont nous parlons, sans la résumer.",
  },
  todo: {
    label: 'Tâche', icon: 'todo', ask: 'Parlons de cette tâche.',
    request: "Je veux avancer sur cette tâche avec toi. Lis ce qui est joint et va chercher avec tes outils ce qui permet de la réaliser (ticket, page, mail, message, réunion). Réponds en quelques phrases : ce qu'il y a à faire, les éléments que tu as trouvés (en liens), ce qui manque éventuellement. Adapte-toi à la tâche, sans rubriques toutes faites, puis laisse-moi la main. Toute écriture me sera soumise ; ne marque pas la tâche comme faite sans mon accord. N'invente rien.",
  },
  topic: {
    label: 'Sujet', icon: 'topics', ask: 'Où en est ce sujet ?',
    request: "Je suis ce sujet et je veux en parler avec toi. Commence par deux phrases au plus : où il en est, et ce qui m'attend ou le bloque, s'il y a quelque chose. Appuie-toi sur ce qui est joint, sans relancer de recherche pour cette première réponse. Ensuite, c'est moi qui mène : va chercher le détail (réunions, Confluence, Teams, mails, Jira) quand je le demande, avec la source de ce que tu avances. Si je te dis que quelque chose est faux ou réglé, ou quoi chercher, corrige le sujet avec topic_fix ; son état du jour se relit avec topics_list.",
    add: "Voici l'état du jour de ce sujet. Cherche aussi ce qui est nouveau depuis notre dernier échange et dis-le-moi en quelques phrases, avec les sources ; s'il n'y a rien, dis-le simplement.",
  },
  change: {
    label: 'Nouveauté', icon: 'sparkles', ask: 'À quoi correspond ce changement ?',
    request: "Cette nouveauté est un changement de Mia, l'extension de navigateur dans laquelle tu réponds ; je veux en parler avec toi. Dis en deux ou trois phrases ce qu'elle change pour moi, comment m'en servir et, s'il faut l'activer, où. Appuie-toi sur les passages du guide de Mia joints, en ignorant ceux qui parlent d'autre chose. S'il n'y en a pas, ou s'ils n'en disent rien, dis-le au lieu de deviner. Puis laisse-moi la main.",
  },
  meeting: {
    label: 'Réunion', icon: 'mic', ask: 'Parlons de cette réunion.',
    request: `Voici la transcription d'une réunion à laquelle j'ai participé ; je veux en parler avec toi. ${OPEN}`,
    joined: 'La réunion est terminée. Parlons de ce qui s’est dit.',
    add: `La réunion dont nous parlions a eu lieu : voici sa transcription. Rapproche-la de ce que nous en avions dit avant. ${OPEN}`,
  },
  event: {
    label: 'Réunion', icon: 'calendar', ask: 'Parlons de cette réunion.',
    request: "Cette réunion arrive et je veux en parler avec toi, avant, pendant et après : sa transcription rejoindra cette conversation. Imprègne-toi du sujet : cherche avec tes outils, en lecture seule, ce qui s'y rapporte vraiment (échanges récents avec ces participants, compte rendu de la fois précédente, tickets ou documents cités). Réponds en quelques phrases, selon ce qu'est cette réunion : son sujet et ce que tu as trouvé d'utile, en liens. Si tu ne trouves rien, dis-le en une phrase. Pas de rubriques toutes faites ni de question finale, puis laisse-moi la main. N'invente rien.",
    past: "Cette réunion de mon agenda a eu lieu ; je n'en ai pas de transcription ici. Imprègne-toi du sujet : cherche avec tes outils, en lecture seule, ce qui s'y rapporte vraiment (compte rendu, échanges depuis, tickets cités). Réponds en quelques phrases avec ce que tu as trouvé, en liens, puis laisse-moi la main. N'invente rien, surtout pas ce qui s'y est dit.",
  },
};

/** Le mode est-il actif, pour `what` (links, todos, meetings, replies) ou en général ? Activé dans les réglages et pas repassé en mode Normal (`on`). */
export const convFirst = (settings, what) => !!settings?.experimental?.convFirst && settings.convFirst?.on !== false && (!what || !!settings.convFirst?.[what]);

const TRACKING = /^(utm_\w+|fbclid|gclid|mc_[ce]id)$/i;
/** Adresse comparable : sans ancre (sauf routes « #/ »), sans paramètres de suivi ni barre finale. */
export function cleanLink(url) {
  try {
    const u = new URL(url);
    if (!/^#[!/]/.test(u.hash)) u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    return u.href.replace(/\/$/, '');
  } catch { return String(url || ''); }
}
// Réunion récurrente : l'agenda peut donner le même identifiant à toutes ses séances, le jour les distingue.
export const contextKey = (ctx) => `${ctx?.kind}:${ctx?.kind === 'link' ? cleanLink(ctx.ref) : ctx?.ref}${ctx?.kind === 'event' ? `@${dayKey(ctx.start)}` : ''}`;

/** Accueil d'un site (« github.com ») : on y va, on n'en parle pas. */
export function isHomePage(url) {
  try { const u = new URL(url); return u.pathname === '/' && !u.search && !u.hash; } catch { return false; }
}

/** Texte découpé autour de ses adresses http(s) : [{ text, url? }]. La ponctuation qui suit une adresse n'en fait pas partie. */
export function splitLinks(text) {
  const src = String(text || '');
  const parts = [];
  let from = 0;
  for (const { 0: raw, index } of src.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) {
    let u = raw.replace(/[.,;:!?…»]+$/, '');
    while (/[)\]]$/.test(u) && (u.match(/[)\]]/g) || []).length > (u.match(/[([]/g) || []).length) u = u.slice(0, -1);
    try { if (!new URL(u).hostname) continue; } catch { continue; }
    if (index > from) parts.push({ text: src.slice(from, index) });
    parts.push({ text: u, url: u });
    from = index + u.length;
  }
  if (from < src.length) parts.push({ text: src.slice(from) });
  return parts;
}

/** Adresses http(s) écrites dans un message, sans doublon. */
export function linksIn(text, max = 3) {
  const found = splitLinks(text).filter((p) => p.url).map((p) => p.url);
  return [...new Map(found.map((u) => [cleanLink(u), u])).values()].slice(0, max);
}

export const linkContext = (url, title = '') => ({ kind: 'link', ref: url, url, title: title || shortLink(url) });
export const todoContext = (todo) => ({ kind: 'todo', ref: todo.id, title: todo.title, ...(/^https?:/.test(todo.url || '') ? { url: todo.url } : {}) });
export const meetingContext = (meeting) => ({ kind: 'meeting', ref: meeting.id, title: meeting.title || 'Réunion sans titre', ...(meeting.convId ? { convId: meeting.convId } : {}) });
/** Réunion de l'agenda (lib/dashboard.js) en contexte. */
export const eventContext = (e) => ({
  kind: 'event', ref: String(e.id), title: String(e.subject || 'Réunion').slice(0, 200), start: Number(e.start) || 0, end: Number(e.end) || 0,
  people: (e.attendees || []).slice(0, 60), organizer: e.organizer || '', location: e.location || '', desc: String(e.preview || '').slice(0, 2000),
  ...(cleanJoinLink(e.joinUrl) ? { url: cleanJoinLink(e.joinUrl) } : {}), ...(eventPage(e.pageUrl) ? { pageUrl: eventPage(e.pageUrl) } : {}),
});
/** Réunion qui n'est pas à l'agenda, à enregistrer maintenant. */
export const freeMeetingContext = (now = Date.now()) => ({ ...eventContext({ id: `libre-${crypto.randomUUID()}`, subject: `Réunion de ${clock(now)}`, start: now, end: now + 3600000 }), free: true });
const clock = (t) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(t);
/** Sujet suivi (lib/topics.js) en contexte. */
export const topicContext = (topic) => ({ kind: 'topic', ref: topic.id, title: topic.name });
/** Nouveauté de Mia (une ligne de CHANGELOG.md) en contexte : son texte la désigne, d'une version à l'autre. */
export const changeContext = (text) => { const title = String(text).replace(/\s+/g, ' ').trim(); return { kind: 'change', ref: title, title }; };
const dayMonth = (t) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(t);

/** Lien pour rejoindre, jusqu'à une heure après la fin prévue : une réunion déborde, ou on y revient après une coupure. */
export const joinUrlOf = (ctx, now = Date.now()) => (ctx?.kind === 'event' && now < ctx.end + 3600000 ? cleanJoinLink(ctx.url) : '');

/** Même séance, même si l'agenda relu par un modèle a changé son identifiant (même intitulé, même heure). */
export const sameEvent = (a, b) => a?.kind === 'event' && b?.kind === 'event' && (contextKey(a) === contextKey(b) || (a.start === b.start && a.title === b.title));
export const shortLink = (url) => { try { const u = new URL(url); return `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : decodeURI(u.pathname)}`.slice(0, 90); } catch { return String(url || '').slice(0, 90); } };

/**
 * Conversation de cet élément : la plus récente, sans les archivées. Un lien doit en être le sujet (premier contexte) ; une
 * tâche ou une réunion, y figurer.
 */
export function contextConv(ctx, convs = []) {
  const key = contextKey(ctx);
  const about = (c) => (ctx.kind === 'link' ? c.contexts?.slice(0, 1) : c.contexts)?.some((k) => contextKey(k) === key || sameEvent(k, ctx));
  return convs.filter((c) => !c.archived && (c.messages?.length || c.old) // ancienne, gardée dans le dépôt : relue à l'ouverture
    && (about(c) || (ctx.kind === 'meeting' && (c.id === ctx.convId || c.id === discussConvId({ id: ctx.ref })))))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] || null;
}
/** Champs d'une nouvelle conversation sur ce contexte : une réunion garde l'identifiant de « Discuter de cette réunion ». */
export const contextConvFields = (ctx, convs = []) => {
  const id = ctx.kind === 'meeting' && discussConvId({ id: ctx.ref });
  return { ...(id && !convs.some((c) => c.id === id) ? { id } : {}), title: ctx.kind === 'meeting' ? `Réunion : ${ctx.title}` : ctx.kind === 'event' ? `${ctx.title} · ${dayMonth(ctx.start)}` : ctx.title };
};

// ---------- Ouvrir la conversation d'un élément ----------

const chatUrl = (params) => chrome.runtime.getURL(`sidepanel/sidepanel.html?${new URLSearchParams(params)}`);

/** Contexte demandé par l'adresse d'un onglet de Mia (openContext), ou null. */
export function askedContext(search) {
  const p = new URLSearchParams(search);
  const kind = p.get('ctx'); const ref = p.get('ref');
  if (!Object.hasOwn(CONTEXT_KINDS, kind || '') || !ref || (kind === 'link' && !/^https?:\/\//i.test(ref))) return null;
  if (kind === 'event') {
    try {
      const e = JSON.parse(p.get('data'));
      const list = Array.isArray(e.people) ? e.people.map(String) : [];
      return e.start ? { ctx: { ...eventContext({ ...e, id: ref, subject: p.get('titre'), attendees: list, preview: e.desc, joinUrl: e.url }), ...(e.free ? { free: true } : {}) }, refresh: false } : null;
    } catch { return null; }
  }
  return { ctx: kind === 'link' ? linkContext(ref, p.get('titre')) : { kind, ref, title: p.get('titre') || CONTEXT_KINDS[kind].label, ...(p.get('url') ? { url: p.get('url') } : {}) }, refresh: p.get('maj') === '1' };
}

/** Affiche une conversation : l'onglet Mia qui la montre déjà, sinon un nouveau. */
export async function openConversation(id, place = {}) {
  // Mia à distance : l'onglet trouvé serait celui du Chrome distant, pas celui du téléphone.
  if (globalThis.__MIA_REMOTE) return chrome.tabs.create({ url: chatUrl({ conv: id }), ...place });
  const tab = (await chrome.tabs.query({ url: chrome.runtime.getURL('sidepanel/sidepanel.html*') })).find((t) => new URL(t.url).searchParams.get('conv') === id);
  if (!tab) return chrome.tabs.create({ url: chatUrl({ conv: id }), ...place });
  await chrome.tabs.update(tab.id, { active: true });
  chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  return tab;
}

/**
 * Ouvre la conversation de l'élément : son onglet s'il est déjà affiché, sinon un nouvel onglet Mia, qui reprend la
 * conversation menée sur lui ou en commence une. `refresh` : y demander aussitôt ce qui a changé.
 */
export async function openContext(ctx, { refresh = false, ...place } = {}) {
  const conv = contextConv(ctx, await allConversations());
  if (conv && !refresh) return openConversation(conv.id, place);
  if (ctx.kind === 'event') {
    const { kind, ref, title, ...data } = ctx;
    return chrome.tabs.create({ url: chatUrl({ ctx: kind, ref, titre: title, data: JSON.stringify(data) }), ...place });
  }
  return chrome.tabs.create({ url: chatUrl({ ctx: ctx.kind, ref: ctx.ref, titre: ctx.title || '', ...(ctx.url && ctx.kind !== 'link' ? { url: ctx.url } : {}), ...(refresh ? { maj: '1' } : {}) }), ...place });
}

// ---------- Lire un contexte ----------

const SIGN_IN = /\/(login|signin|sign-in|sso|saml2?|oauth2?|authorize|authenticate)(\/|$|\?|\.)/i;
/** L'adresse demandée a-t-elle mené à une page de connexion ? */
export const wantsLogin = (asked, final) => LOGIN.test(final || '') || (!!final && cleanLink(final) !== cleanLink(asked) && !SIGN_IN.test(asked) && SIGN_IN.test(new URL(final).pathname));

/** Contenu d'une adresse : { title, url, text, links }. Onglet déjà ouvert sur elle, sinon API ou onglet en arrière-plan. */
export async function readLink(url, settings) {
  if (/\.pdf$/i.test(new URL(url).pathname)) {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`le PDF ne se télécharge pas (${res.status})`);
    const out = await pdfToText(await res.arrayBuffer());
    const text = String(out?.text ?? out ?? '').trim();
    if (!text) throw new Error('le PDF ne contient pas de texte (document scanné ?)');
    return { title: decodeURIComponent(new URL(url).pathname.split('/').pop()), url, text: text.slice(0, FILE_MAX) };
  }
  const key = cleanLink(url);
  const open = (await chrome.tabs.query({})).find((t) => t.status === 'complete' && !t.discarded && cleanLink(t.url) === key);
  if (open) {
    const ctx = await getTabContext(open, PAGE_MAX);
    if (!ctx.error && ctx.text) return ctx;
  }
  const page = await readWatched(url, settings, { max: PAGE_MAX });
  if (wantsLogin(url, page.url)) throw new Error('la page demande de se connecter');
  if (!page.text?.trim()) throw new Error('la page est vide');
  return { url, ...page };
}

/** Transcription d'une réunion en cours d'enregistrement, depuis la prise de parole n° `from` : { file, count }, ou null. */
export async function liveTranscript(convId, from = 0) {
  const { recMeetings = [], recSettings = {} } = await chrome.storage.local.get(['recMeetings', 'recSettings']);
  const m = recMeetings.find((x) => x.convId === convId && x.status === 'recording');
  if (!m || m.segments.length <= from) return null;
  const file = meetingAttachment({ ...m, segments: m.segments.slice(from) }, await getSettings(), recSettings);
  return { count: m.segments.length, file: { ...file, name: from ? 'Réunion en cours, suite de la transcription' : 'Réunion en cours, transcription jusqu’ici' } };
}

/** Rattache une réunion enregistrée à la conversation de cette réunion : sa transcription l'y rejoindra. */
export const linkMeeting = locked(async (meetingId, convId) => {
  const { recMeetings = [] } = await chrome.storage.local.get('recMeetings');
  const m = recMeetings.find((x) => x.id === meetingId);
  if (!m || m.convId === convId) return;
  Object.assign(m, { convId, updatedAt: Date.now() });
  await chrome.storage.local.set({ recMeetings });
});

async function readMeeting(id, settings) {
  const { recMeetings = [], recSettings = {} } = await chrome.storage.local.get(['recMeetings', 'recSettings']);
  const m = recMeetings.find((x) => x.id === id);
  if (!m) throw new Error("cette réunion n'est pas sur cet ordinateur");
  if (!m.segments?.length) throw new Error("cette réunion n'est pas encore transcrite");
  return { title: m.title, file: meetingAttachment(m, settings, recSettings) };
}

/** Source d'une tâche, lue d'avance quand c'est possible ; le reste (mails, messages) est laissé aux outils du modèle. */
async function readSource(todo, settings) {
  const url = todo.url || '';
  if (url.startsWith(chrome.runtime.getURL('record/'))) return { files: [(await readMeeting(new URL(url).searchParams.get('meeting'), settings)).file] };
  if (/^https?:/.test(url) && !Object.values(WORK_TABS).some((w) => w.match.test(url))) return { tabs: [await readLink(url, settings)] };
  const conv = todo.convId && await readOldConversation(todo.convId).catch(() => null);
  if (conv && (!conv.private || todo.private)) return { files: [{ name: `Conversation d'origine « ${conv.title || 'sans titre'} »`, text: conv.messages.map((m) => `${m.role === 'user' ? 'Moi' : 'Mia'} : ${m.text}`).join('\n\n').slice(-PAGE_MAX) }] };
  return {};
}

const sameSubject = (a, b) => { const k = (s) => String(s || '').toLowerCase().replace(/[\d/.-]+/g, ' ').replace(/\s+/g, ' ').trim(); return !!k(a) && k(a) === k(b); };
const LAST_MAX = 20000;
/** Séance précédente du même intitulé, enregistrée ici depuis moins de 45 jours : sa transcription, pour faire le lien. */
async function previousSession(ctx, settings) {
  const { recMeetings = [], recSettings = {} } = await chrome.storage.local.get(['recMeetings', 'recSettings']);
  const m = recMeetings.filter((x) => x.segments?.length && x.startedAt < ctx.start - 3600000 && ctx.start - x.startedAt < 45 * 86400000 && sameSubject(x.title, ctx.title))
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  if (!m) return [];
  const file = meetingAttachment(m, settings, recSettings);
  return [{ name: `Séance précédente du ${dayMonth(m.startedAt)}`, text: `${m.crUrl ? `Compte rendu : ${m.crUrl}\n\n` : ''}${file.text.slice(0, LAST_MAX)}` }];
}

const READERS = {
  async event(ctx, settings) {
    const event = { id: ctx.ref, subject: ctx.title, start: ctx.start, end: ctx.end, attendees: ctx.people || [], organizer: ctx.organizer };
    let { people = [], url } = ctx; let warning;
    // Agenda lu dans un onglet Outlook : la grille ne donne pas les participants, on les lit sur l'événement.
    if (ctx.end > Date.now() && await canReadAttendees(event, ctx.start).catch(() => false)) {
      try { ({ attendees: people, joinUrl: url } = await readOutlookAttendees({ ...event, joinUrl: url }, ctx.start)); } catch (e) { warning = `Participants illisibles dans Outlook (${e.message}).`; }
    }
    const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'short' }).format(ctx.start);
    const card = [`Réunion de mon agenda (identifiant ${ctx.ref}) : ${ctx.title}`, `Quand : ${when} – ${clock(ctx.end)}`, ctx.organizer && `Organisée par : ${ctx.organizer}`,
      `Participants : ${people.join(', ') || 'non connus'}`, ctx.location && `Lieu : ${ctx.location}`, ctx.desc && `Invitation :\n${ctx.desc}`].filter(Boolean).join('\n');
    const prep = await cachedPrep(event).catch(() => null);
    return { title: ctx.title, people, joinUrl: cleanJoinLink(url), warning, request: ctx.end < Date.now() ? CONTEXT_KINDS.event.past : '',
      files: [{ name: 'Réunion', text: card }, ...(prep ? [{ name: 'Fiche de préparation déjà rédigée', text: prep }] : []), ...await previousSession(ctx, settings)] };
  },
  async link(ctx, settings) {
    const page = await readLink(ctx.ref, settings);
    return { title: page.title, tabs: [page], text: normalizeText(page.text, PAGE_MAX) };
  },
  async todo(ctx, settings) {
    const todo = (await getTodos()).find((t) => t.id === ctx.ref && !t.deleted);
    if (!todo) throw new Error("cette tâche n'est plus dans la to-do");
    const card = { name: 'Tâche de ma to-do', text: [`Tâche (identifiant ${todo.id}) : ${todo.title}`, ...todoFacts(todo)].join('\n') };
    const source = await readSource(todo, settings).catch((e) => ({ warning: `Source de la tâche illisible (${e.message}) : essaie avec tes outils ou connecteurs.` }));
    return { title: todo.title, private: !!todo.private, tabs: source.tabs, files: [card, ...(source.files || [])], warning: source.warning };
  },
  async topic(ctx, settings) {
    const topic = ((await chrome.storage.local.get('topics')).topics || []).find((t) => t.id === ctx.ref);
    if (!topic) throw new Error("ce sujet n'est plus suivi");
    const card = [topicToMarkdown(topic), `Identifiant : ${topic.id}`, `Étapes possibles : ${stepsOf(topic).join(', ')}`, cadreOf(settings) === 'perso' && 'Sujet personnel : ne le cherche pas dans les outils du travail (Jira, Confluence, Teams…), sauf si je le demande.', topic.keywords && `Mots-clés : ${topic.keywords}`, topic.people && `Personnes : ${topic.people}`].filter(Boolean).join('\n');
    const old = topic.ancienne && { name: `Ancienne fiche détaillée du ${dayMonth(topic.ancienne.at)}, plus tenue à jour`, text: topicToMarkdown({ ...topic, fiche: topic.ancienne }) };
    return { title: topic.name, files: [{ name: 'Sujet suivi', text: card }, ...(old ? [old] : [])] };
  },
  async change(ctx) {
    const read = async (file) => (await fetch(chrome.runtime.getURL(file))).text();
    const [guide, changelog] = await Promise.all([read('docs/GUIDE.md'), read('CHANGELOG.md')]);
    return { title: ctx.title, files: changeFiles(ctx.ref, { guide, changelog }) };
  },
  async meeting(ctx, settings) {
    const { title, file } = await readMeeting(ctx.ref, settings);
    return { title, files: [file] };
  },
};

/**
 * Lit un contexte : { title, blocks, private, warning, text }. Illisible, il ne bloque pas la conversation : `error`, et un
 * bloc qui dit au modèle d'essayer ses propres outils (connecteur du service…), puis d'expliquer simplement quoi faire.
 */
export async function loadContext(ctx, settings) {
  try {
    const { tabs = [], files = [], warning, ...out } = await READERS[ctx.kind](ctx, settings || await getSettings());
    return { ...out, title: out.title || ctx.title, warning, blocks: [renderContextBlocks({ tabs, files }), warning && `[${warning}]`].filter(Boolean).join('\n\n') };
  } catch (e) {
    return { title: ctx.title, error: e.message, blocks: `[${CONTEXT_KINDS[ctx.kind].label} « ${ctx.title} »${ctx.url ? ` (${ctx.url})` : ''} : je n'ai pas pu la lire (${e.message}). Essaie avec un outil ou un connecteur de ce service. Si tu n'y arrives pas non plus, dis-le en une phrase avec ce que je dois faire (me connecter au site, par exemple), sans deviner le contenu.]` };
  }
}

// ---------- Ce qui a changé ----------

export const saveSnap = locked(async (ctx, text) => {
  const { contextSnaps = {} } = await chrome.storage.local.get('contextSnaps');
  const next = Object.entries({ ...contextSnaps, [contextKey(ctx)]: { at: Date.now(), text } }).sort((a, b) => b[1].at - a[1].at).slice(0, SNAPS_MAX);
  await chrome.storage.local.set({ contextSnaps: Object.fromEntries(next) });
});

/** Demande « Quoi de neuf ? » d'un lien relu, d'après son relevé précédent (absent sur un autre ordinateur). Pure. */
export function changesRequest(snap, text, now = Date.now()) {
  const end = " Ne me redis pas ce que je sais déjà ; dis surtout ce que cela change pour moi. Bref.";
  if (!snap) return `Voici cette page telle qu'elle est maintenant. Compare-la à ce que nous en avons dit et dis-moi ce qui a changé.${end}`;
  const since = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' }).format(snap.at || now);
  const { added, removed } = lineDiff(snap.text, text);
  if (!added.length && !removed.length) return `Je viens de relire cette page : rien n'a changé depuis le ${since}. Dis-le-moi en une phrase.`;
  const block = (tag, lines) => (lines.length ? `<${tag}>\n${lines.join('\n').slice(0, DIFF_MAX)}\n</${tag}>` : '');
  return [`Je viens de relire cette page. Lignes changées depuis le ${since} :`, block('retire', removed), block('ajoute', added),
    `Dis-moi ce qui a changé, en ignorant ce qui n'est que mise en page, compteur ou date relative.${end}`].filter(Boolean).join('\n\n');
}

/** Relit un lien : { request, blocks, error, title }. Le nouveau relevé remplace l'ancien. */
export async function rereadContext(ctx, settings) {
  const got = await loadContext(ctx, settings);
  if (got.error) return { ...got, request: 'Dis-moi ce qui a changé sur cette page.' };
  const { contextSnaps = {} } = await chrome.storage.local.get('contextSnaps');
  const snap = contextSnaps[contextKey(ctx)];
  const request = changesRequest(snap, got.text);
  await saveSnap(ctx, got.text);
  // Relevé précédent connu : les lignes changées suffisent, la page est déjà dans la conversation.
  return { ...got, blocks: snap ? '' : got.blocks, request };
}
