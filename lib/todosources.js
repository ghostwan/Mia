// Sources de /todo, choisies profil par profil (settings.todoSources : null = jamais choisies, sinon { ids, sites }).
// Mia pose la question à la première collecte (carte du chat) ; le choix se change dans Réglages → Liste de tâches.
// Chaque source fournit sa ligne d'annonce et sa consigne : le modèle ne reçoit que celles du profil.
import { serviceOn, cliConnector, microsoftOn } from './storage.js';
import { ensureWorkTab, workTab } from './worktabs.js';
import { getTabContext } from './context.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cli = (settings, name) => settings.provider === 'copilot-cli' && cliConnector(settings, name);
// Accès à Outlook et Teams dans l'ordre de lib/microsoft.js ; '' si la fonction « Outlook et Teams » est désactivée.
const microsoft = (settings, app) => {
  if (!microsoftOn(settings)) return '';
  const m = settings.services.m365;
  return [(m.session !== false || m.clientId) && 'Microsoft 365', cli(settings, 'workiq') && 'Work IQ', `${app} sur le web${settings.todoTabs === false ? ' (vos onglets)' : ''}`].filter(Boolean).join(', sinon ');
};
const atlassian = (settings, name, label) => (serviceOn(settings, name) && settings.services?.[name]?.baseUrl ? `session ${label}` : cli(settings, 'atlassian') ? 'connecteur' : '');
const onWeb = (label, connector) => (settings) => [(cli(settings, connector) || cli(settings, 'google')) && 'connecteur Google', `${label} sur le web`].filter(Boolean).join(', sinon ');

/**
 * seen : adresse reconnue dans les onglets et l'historique ; site : page lue par todo_source_read ; via : accès
 * disponible ('' : aucun) ; what : ligne d'annonce ; how : consigne ; personal : jamais coché d'avance ;
 * needs : proposée seulement si cette fonction des réglages est activée.
 */
export const TODO_SOURCES = [
  { id: 'outlook', label: 'Mails Outlook', seen: ['outlook.office.com', 'outlook.office365.com', 'outlook.live.com', 'outlook.cloud.microsoft'], via: (s) => microsoft(s, 'Outlook'),
    what: "Mails : reçus aujourd'hui, non lus et avec drapeau",
    how: (w) => `tous les mails reçus aujourd'hui dans ma boîte de réception (${w ? 'Work IQ, ou ' : ''}outlook_search avec « received>=AAAA-MM-JJ » à la date du jour), et ceux des 14 derniers jours dont je suis destinataire direct (pas en copie), non lus, marqués d'un drapeau, ou contenant une question, une demande ou une échéance sans réponse de ma part. Ignore les notifications automatiques et les lettres d'information. Si outlook_search ne fait pas partie de tes outils, ou si ${w ? 'Work IQ ou ' : ''}outlook_search expire ou échoue, **ne réessaie pas** : passe aussitôt par Outlook sur le web, sans me demander de changer d'onglet : tab_outlook_inbox liste ma boîte (Prioritaire et Autres) ; pour un mail dont l'aperçu ne suffit pas, tab_search (app outlook) sur son objet puis read_tab ; complète avec tab_search (app outlook) « isflagged:true » pour les drapeaux plus anciens. source « mail »` },
  { id: 'teams', label: 'Teams', seen: ['teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft'], via: (s) => microsoft(s, 'Teams'),
    what: 'Teams : conversations du jour et mentions',
    how: (w) => `toutes mes conversations Teams du jour (discussions privées, de groupe et canaux où un message a été échangé aujourd'hui : lis-les en entier, avec ${w ? 'Work IQ, ' : ''}teams_search ou Teams sur le web) ; sur 14 jours, mes mentions (teams_mentions) et les messages privés qui contiennent une question ou une demande restée sans réponse de ma part. Si teams_mentions ne fait pas partie de tes outils, ou si ${w ? 'Work IQ ou ' : ''}teams_search expire ou échoue, **ne réessaie pas** : passe aussitôt par Teams sur le web : tab_teams_chats liste mes conversations, puis tab_teams_chats avec open lit chacune de celles qui ont bougé aujourd'hui ou sont non lues (8 au plus par appel, rappelle-le pour les suivantes) ; pour mes mentions dans les canaux, tab_teams_activity au lieu de chercher mon nom par mots-clés. source « teams »` },
  { id: 'ocal', label: 'Agenda Outlook', site: true, seen: ['outlook.office.com/calendar', 'outlook.live.com/calendar'], via: (s) => (microsoftOn(s) ? [cli(s, 'workiq') && 'Work IQ', 'Outlook sur le web'].filter(Boolean).join(', sinon ') : ''),
    what: 'Agenda Outlook : invitations et préparations à venir',
    how: (w) => `mes événements des 7 prochains jours (${w ? 'Work IQ, sinon ' : ''}todo_source_read avec source « ocal ») : seulement ce qui me demande une action (invitation sans réponse, préparation annoncée dans l'événement, démarche à faire avant) ; un simple rendez-vous n'est pas une tâche. source « agenda »` },
  { id: 'jira', label: 'Jira', seen: ['atlassian.net/browse', 'atlassian.net/jira'], via: (s) => atlassian(s, 'jira', 'Jira'),
    what: 'Jira : tickets assignés et suivis, avec leurs commentaires',
    how: "mes tickets non résolus (assignee = currentUser() AND resolution = Unresolved), ceux que je suis et qui ont bougé (watcher = currentUser() AND updated >= -14d) pour y lire les commentaires qui m'interpellent, ceux où je suis mentionné, et les relectures ou validations qu'on attend de moi (jira_search en JQL avec comments à vrai, sinon ton connecteur Atlassian). source « jira »" },
  { id: 'confluence', label: 'Confluence', seen: ['atlassian.net/wiki'], via: (s) => atlassian(s, 'confluence', 'Confluence'),
    what: 'Confluence : mentions et relectures',
    how: 'les pages et commentaires qui me mentionnent et les relectures demandées, sur 14 jours (confluence_search en CQL, sinon ton connecteur Atlassian). source « confluence »' },
  { id: 'gmail', label: 'Gmail', site: true, seen: ['mail.google.com'], via: onWeb('Gmail', 'gmail'),
    what: 'Gmail : mails du jour, non lus et suivis',
    how: "si l'un de tes connecteurs sait chercher dans Gmail, utilise-le ; sinon, ou s'il échoue, todo_source_read avec source « gmail » (query : syntaxe de recherche Gmail). Trois recherches : « in:inbox newer_than:1d », « in:inbox is:unread newer_than:14d », « is:starred ». Retiens les demandes, questions, échéances, factures et démarches qui m'attendent ; ignore publicités, notifications automatiques et lettres d'information. Ne marque, n'archive et n'envoie rien. source « mail », url = le lien du mail" },
  { id: 'gcal', label: 'Google Agenda', site: true, seen: ['calendar.google.com'], via: onWeb('Google Agenda', 'calendar'),
    what: 'Google Agenda : invitations et préparations à venir',
    how: "mes événements des 7 prochains jours, avec ton connecteur Google Agenda, sinon todo_source_read avec source « gcal » : seulement ce qui me demande une action (invitation sans réponse, préparation annoncée dans l'événement, démarche à faire avant) ; un simple rendez-vous n'est pas une tâche. source « agenda »" },
  { id: 'gtasks', label: 'Google Tasks', site: true, seen: ['tasks.google.com', 'calendar.google.com/calendar/u/0/r/tasks'], via: () => 'Google Tasks sur le web',
    what: 'Google Tasks : tâches ouvertes',
    how: "mes tâches ouvertes, avec todo_source_read source « gtasks » (ou un connecteur qui lit Google Tasks) : ce sont déjà des tâches, reprends-les toutes avec leur titre exact et leur échéance, sauf celles déjà dans la liste. Ne modifie rien dans Google Tasks. source « gtasks »" },
  { id: 'whatsapp', label: 'WhatsApp', site: true, personal: true, seen: ['web.whatsapp.com'], via: () => 'WhatsApp Web',
    what: 'WhatsApp : liste des conversations récentes, sans les ouvrir',
    how: "todo_source_read avec source « whatsapp » : liste des conversations récentes, avec leur dernier message seulement (les ouvrir les marquerait comme lues auprès de l'expéditeur). Retiens un dernier message qui me pose une question ou me demande quelque chose ; s'il est coupé, garde-le tel quel. Dis dans le résumé que seul le dernier message de chaque conversation a été lu. source « whatsapp »" },
  { id: 'signal', label: 'Signal', personal: true, needs: (s) => !!s.experimental?.signal, via: (s) => (s.experimental?.signal ? 'signal-cli sur cet ordinateur' : ''),
    what: 'Signal : conversations récentes',
    how: "signal_conversations (sans query) relève mes messages Signal et liste mes conversations récentes avec leur dernier message ; pour celles dont le dernier message me pose une question ou me demande quelque chose, signal_read donne le contexte (5 conversations au plus). Retiens ce qu'on me demande et ce que j'ai promis. N'envoie rien. source « signal »" },
  { id: 'notion', label: 'Notion', seen: ['notion.so', 'app.notion.com'], via: (s) => (cli(s, 'notion') ? 'connecteur Notion' : ''),
    what: 'Notion : tâches et mentions récentes',
    how: "avec ton connecteur Notion, en lecture seule : les tâches ouvertes qui me sont assignées et les pages ou commentaires qui me mentionnent. Ne retiens que ce qui a été créé ou modifié ces 30 derniers jours : le reste n'est peut-être plus à jour. source « notion »" },
  { id: 'claude', label: 'Claude', site: true, personal: true, seen: ['claude.ai'], via: () => 'claude.ai',
    what: 'Claude : ce que vous lui avez demandé de vous rappeler',
    how: "todo_source_read avec source « claude » liste mes conversations récentes avec Claude (titre et lien), y compris celles du téléphone. Ouvre avec open celles des 14 derniers jours dont le titre évoque un rappel, une chose à faire, un achat, un rendez-vous ou une démarche (5 au plus). Retiens ce que J'AI demandé de me rappeler ou dit devoir faire, pas les conseils de Claude. source « claude », url = le lien de la conversation" },
  { id: 'recordings', label: 'Réunions enregistrées', always: true, via: () => 'Mia',
    what: 'Réunions enregistrées par Mia',
    how: "mes réunions enregistrées par Mia avec **recorded_meeting_actions** (sans ids ni days : seulement les nouvelles depuis la dernière collecte ; rappelle-le tant qu'il en reste ; jamais la transcription entière, recorded_meeting_excerpt pour le contexte d'un passage), en tenant compte des précisions de chaque réunion : ce qu'on m'a demandé, ce que j'ai promis et ce que j'ai dicté à l'assistant, pas les actions des autres. **Ne cherche pas de comptes rendus** : les réunions enregistrées suffisent. source « reunion », url = le lien de la réunion" },
  { id: 'chats', label: 'Conversations Mia', always: true, via: () => 'Mia',
    what: 'Conversations Mia récentes',
    how: 'mes conversations Mia récentes (list_conversations, puis read_conversation si besoin). source « chat »' },
];
const byId = new Map(TODO_SOURCES.map((s) => [s.id, s]));

/** Adresse d'un site ajouté à la main : https, sans identifiants ; '' si elle n'est pas utilisable. */
export function siteUrl(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return u.protocol === 'https:' && u.hostname.includes('.') && !u.username ? u.href : '';
  } catch { return ''; }
}

/** Identifiants des sources du profil. Jamais choisies : celles d'avant ce réglage (Microsoft, Atlassian, Mia). */
export function todoSourceIds(settings = {}) {
  const chosen = settings.todoSources?.ids;
  if (Array.isArray(chosen)) return TODO_SOURCES.filter((s) => chosen.includes(s.id)).map((s) => s.id);
  return ['outlook', 'teams', 'jira', 'confluence', 'recordings', 'chats'].filter((id) => byId.get(id).via(settings));
}
const sitesOf = (settings) => (settings.todoSources?.sites || []).map(siteUrl).filter(Boolean);

/** Lignes annoncées avant la recherche. `recorded` : nombre de réunions enregistrées pas encore parcourues. */
export function todoSources(settings = {}, { recorded } = {}) {
  return [...todoSourceIds(settings).map((id) => {
    const s = byId.get(id);
    if (id === 'recordings') return `${s.what}${recorded == null ? '' : ` : ${recorded || 'aucune'} nouvelle(s)`} (actions relevées dans les transcriptions)`;
    if (id === 'chats') return s.what;
    return `${s.what} (${s.via(settings) || 'aucun accès : service ou connecteur à activer'})`;
  }), ...sitesOf(settings).map((url) => `${new URL(url).hostname} : à faire affiché sur la page`)];
}

/** Consignes de recherche, une par source du profil. */
export function todoSourcesPrompt(settings = {}) {
  const lines = todoSourceIds(settings).map((id) => {
    const s = byId.get(id); const via = s.via(settings);
    // Consigne en fonction : elle ne cite Work IQ que s'il est utilisable (ni coupé, ni absent de la CLI).
    const how = typeof s.how === 'function' ? s.how(cli(settings, 'workiq')) : s.how;
    return via ? `- ${s.label} (accès : ${via}) : ${how}.` : `- ${s.label} : choisi, mais ni service ni connecteur disponible. Ne cherche pas ; dis-le en une ligne dans le résumé.`;
  });
  for (const url of sitesOf(settings)) lines.push(`- ${new URL(url).hostname} : todo_source_read avec source « ${url} » ; retiens ce qui attend une action de ma part. source « page ».`);
  return lines.join('\n') || '- (aucune source choisie : dis-moi de les choisir dans Réglages → Fonctions & services → Liste de tâches)';
}

/** Pages web que todo_source_read peut lire dans ce profil. */
export const readableSources = (settings) => (settings.todoSources ? [...todoSourceIds(settings).filter((id) => byId.get(id).site), ...sitesOf(settings)] : []);
const MICROSOFT = ['outlook', 'teams', 'ocal'];
/**
 * Réglages à enregistrer pour ce choix. « Outlook et Teams » est une seule fonction (services.m365.enabled) : choisir l'une
 * de ses sources l'active. `seen` (question du chat) : ni choisie, ni vue dans ce profil, elle se désactive, pour que Mia
 * n'y touche nulle part.
 */
export function sourcesPatch(settings, chosen, seen) {
  const used = chosen.ids.some((id) => MICROSOFT.includes(id));
  const unused = !used && seen && !MICROSOFT.some((id) => seen.has(id)) && !settings.services?.m365?.clientId;
  return { todoSources: chosen, ...((used && !microsoftOn(settings)) || (unused && microsoftOn(settings)) ? { services: { m365: { enabled: used } } } : {}) };
}

/** Sources vues dans ce profil Chrome (onglets, historique de 30 jours) : lu sur place, rien n'est envoyé. */
export async function seenSources() {
  const tabs = (await chrome.tabs.query({}).catch(() => [])).map((t) => t.url || '');
  const startTime = Date.now() - 30 * 86400000;
  const at = (url, place) => { try { const u = new URL(url); const [host, ...path] = place.split('/'); return (u.hostname === host || u.hostname.endsWith(`.${host}`)) && u.pathname.startsWith(`/${path.join('/')}`); } catch { return false; } };
  const found = await Promise.all(TODO_SOURCES.map(async (s) => {
    for (const place of s.seen || []) {
      if (tabs.some((u) => at(u, place))) return s.id;
      const hits = await chrome.history.search({ text: place, startTime, maxResults: 20 }).catch(() => []);
      if (hits.some((h) => at(h.url, place))) return s.id;
    }
    return null;
  }));
  return new Set(found.filter(Boolean));
}

/** Sources cochées d'avance dans la question : Mia, services activés, et outils vus dans ce profil (sauf messages privés). */
export function suggestedSources(settings, seen) {
  const service = { jira: 'jira', confluence: 'confluence' }; // Outlook et Teams : activés d'office pour d'anciens réglages, donc seulement s'ils servent ici
  return TODO_SOURCES.filter((s) => s.always || (service[s.id] && serviceOn(settings, service[s.id])) || (seen.has(s.id) && !s.personal)).map((s) => s.id);
}

/**
 * Cases à cocher des sources, communes au chat et aux réglages. `value()` rend { ids, sites }, ou null si une
 * adresse saisie n'est pas valable (le champ est alors signalé).
 */
export function sourcePicker({ ids, sites = [], seen = new Set(), settings = {}, onChange }) {
  const node = document.createElement('div'); node.className = 'todo-src';
  const boxes = TODO_SOURCES.filter((s) => !s.needs || s.needs(settings) || ids.includes(s.id)).map((s) => {
    const label = document.createElement('label'); const box = document.createElement('input');
    box.type = 'checkbox'; box.value = s.id; box.checked = ids.includes(s.id);
    const name = document.createElement('span'); name.textContent = s.label;
    label.append(box, name);
    if (seen.has(s.id)) label.title = 'Ouvert récemment dans ce profil';
    node.append(label);
    return box;
  });
  const other = document.createElement('input');
  other.type = 'text'; other.className = 'todo-src-sites'; other.value = sites.join(', ');
  other.placeholder = 'Autres sites (adresses web)'; other.ariaLabel = other.placeholder;
  node.append(other);
  const value = () => {
    const typed = other.value.split(/[\s,]+/).filter(Boolean);
    const urls = typed.map(siteUrl);
    const ok = urls.every(Boolean);
    other.setAttribute('aria-invalid', String(!ok));
    return ok ? { ids: boxes.filter((b) => b.checked).map((b) => b.value), sites: [...new Set(urls)].slice(0, 5) } : null;
  };
  if (onChange) node.addEventListener('change', () => { const v = value(); if (v) onChange(v); });
  return { node, value };
}

// ---------- Lecture des pages web (todo_source_read) ----------

/** Exécutée dans la page : attend que le texte affiché ne bouge plus (12 s au plus). */
async function settled() {
  let last = ''; let same = 0;
  for (let i = 0; i < 24 && same < 3; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const now = document.body?.innerText || '';
    same = now === last && now.length > 40 ? same + 1 : 0; last = now;
  }
}

/** Exécutée dans Gmail : mails de la liste affichée, sans en ouvrir aucun. */
function gmailRows() {
  return [...document.querySelectorAll('tr.zA')].filter((r) => r.getClientRects().length).slice(0, 60).map((r) => {
    const id = r.querySelector('[data-legacy-thread-id]')?.getAttribute('data-legacy-thread-id');
    const flags = [r.classList.contains('zE') && 'non lu', r.querySelector('.T-KT-Jp') && 'suivi'].filter(Boolean).join(', ');
    return `- ${flags ? `[${flags}] ` : ''}${(r.innerText || '').replace(/\s*\n\s*/g, ' | ').trim()}${id ? ` → ${location.origin}${location.pathname}#all/${id}` : ''}`;
  });
}

/** Exécutée dans WhatsApp Web : conversations de la liste (nom, heure, dernier message, non lu), sans en ouvrir aucune. */
async function whatsappRows() {
  const pane = document.querySelector('#pane-side');
  if (!pane) return null;
  const got = new Set(); const start = pane.scrollTop;
  pane.scrollTop = 0;
  for (let i = 0; i < 8 && got.size < 50; i++) {
    await new Promise((r) => setTimeout(r, 400));
    for (const row of pane.querySelectorAll('[role="listitem"], [role="row"]')) {
      if (row.querySelector('[role="listitem"], [role="row"]')) continue;
      const text = (row.innerText || '').replace(/\s*\n\s*/g, ' | ').trim();
      if (text) got.add(`- ${row.querySelector('[aria-label*="non lu" i], [aria-label*="unread" i]') ? '[non lu] ' : ''}${text}`);
    }
    if (pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2) break;
    pane.scrollTop += pane.clientHeight * 0.9;
  }
  pane.scrollTop = start;
  return [...got].slice(0, 50);
}

const run = async (tabId, func) => (await chrome.scripting.executeScript({ target: { tabId }, func }))[0]?.result;
const queues = new Map(); // source → lecture en cours : deux recherches demandées ensemble partagent le même onglet

/** Lit une source web du profil. @returns { text, url, links } ou { error } */
export function readTodoSource(settings, args) {
  const kind = String(args.source || '');
  const next = (queues.get(kind) || Promise.resolve()).then(() => read(settings, kind, args)).catch((e) => ({ error: `Lecture impossible (${e.message}).` }));
  queues.set(kind, next);
  return next;
}

async function read(settings, kind, { query = '', open = '' }) {
  if (!readableSources(settings).includes(kind)) return { error: `Source « ${kind} » absente de ce profil. Sources lisibles : ${readableSources(settings).join(', ') || 'aucune'}.` };
  const site = workTab(kind);
  let target = '';
  if (open) {
    if (['gmail', 'whatsapp'].includes(kind)) return { error: `${site.label} : ouvrir un message le marquerait comme lu. Tiens-t'en à la liste.` };
    const url = siteUrl(open);
    if (!url || !site.match.test(url)) return { error: `open doit être une adresse de ${site.label}.` };
    target = url;
  } else if (kind === 'gmail') target = `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(query || 'in:inbox newer_than:1d')}`;
  // WhatsApp Web n'accepte qu'une fenêtre par navigateur : celui de l'utilisateur, s'il est ouvert, sans changer sa page.
  let tab = kind === 'whatsapp' ? (await chrome.tabs.query({})).find((t) => site.match.test(t.url || '')) : null;
  if (!tab) {
    const r = await ensureWorkTab(kind);
    if (r?.login) return { error: `${site.label} demande une connexion : une notification l'a dit à l'utilisateur. Continue sans cette source et dis-le dans le résumé ; ne retente pas.` };
    if (!r?.tab) return { error: `${site.label} n'a pas pu être ouvert.` };
    tab = r.tab;
    target ||= workTab(kind).url;
    if (tab.url !== target && (open || kind === 'gmail' || !r.opened)) {
      await chrome.tabs.update(tab.id, { url: target });
      await wait(1500);
      for (let i = 0; i < 40 && (await chrome.tabs.get(tab.id)).status !== 'complete'; i++) await wait(500);
    }
  }
  await run(tab.id, settled);
  tab = await chrome.tabs.get(tab.id);
  if (!site.match.test(tab.url || '')) return { error: `${site.label} a renvoyé vers une autre page (connexion ?) : dis-le dans le résumé.` };
  if (kind === 'whatsapp') {
    const rows = await run(tab.id, whatsappRows);
    if (!rows) return { error: "WhatsApp Web n'affiche pas ses conversations : l'utilisateur doit ouvrir web.whatsapp.com dans ce profil et y associer son téléphone (QR code). Dis-le dans le résumé ; ne retente pas." };
    return { url: tab.url, text: rows.join('\n') || '(aucune conversation affichée)', links: [] };
  }
  if (kind === 'gmail') {
    const rows = await run(tab.id, gmailRows);
    if (rows?.length) return { url: tab.url, text: rows.join('\n'), links: [] };
  }
  const page = await getTabContext(tab, 60000);
  if (page.error) return page;
  // Une conversation se lit par la fin, une liste par le début.
  const text = open && kind === 'claude' ? page.text.slice(-15000) : page.text.slice(0, 15000);
  return { url: page.url, text, links: page.links || [] };
}
