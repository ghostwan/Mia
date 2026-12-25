// « État de Mia » (diagnostic/) : ce qui marche sur ce poste, vérifié en lecture seule. Rien n'est enregistré ni
// synchronisé : l'état est propre à l'ordinateur et se relit à chaque ouverture.
//   - Cet ordinateur : outils de Mia (hôte natif), agent local et ses connecteurs, modèle, synchronisation, micro.
//   - Outlook et Teams, seulement si la fonction est activée (microsoftOn) : l'accès qui sert (lib/microsoft.js), la
//     lecture de secours jouée pour de vrai dans la fenêtre de Mia (fil Activité, conversations, boîte de réception), et
//     les repères que Mia cherche dans les onglets déjà ouverts (PAGE_CHECKS).
// Le rapport (reportText) ne contient ni nom, ni adresse, ni texte de page : états, versions et nombres seulement.
import { hostRequest } from './host.js';
import { versionLabel, DEV_COPY } from './config.js';
import { microsoftOn } from './storage.js';
import { accessRows } from './microsoft.js';

export const STATES = { ok: 'En ordre', warn: 'À regarder', fail: 'En échec', off: 'Non vérifié', run: 'En cours' };

// ---------- Repères des pages ----------

/**
 * Repères cherchés dans les pages, par fonction de Mia. Ils répètent ceux du fichier `src` (les sondes injectées sont
 * autonomes, sans import) : `tests/unit/diagnostic.mjs` vérifie que chacun s'y trouve encore, mot pour mot.
 *   marks : { id, label, sel?, text?: { sel, re }, opt? } — trouvé par le sélecteur, ou par un élément de `text.sel` dont le
 *     libellé correspond à `text.re`. `opt` : Mia a un repli, l'absence ne casse rien.
 *   gate : id du repère sans lequel la fonction ne s'applique pas (pas de réunion en cours…) ; where : l'adresse attendue.
 */
export const PAGE_CHECKS = [
  { id: 'teams-chat', app: 'teams', src: 'lib/teamschat.js', label: 'Suivre une discussion Teams', need: 'Affichez une conversation qui contient des messages.',
    marks: [
      { id: 'messages', label: 'messages', sel: '[data-tid="chat-pane-message"], [data-mid], [data-tid="chat-pane-item"]' },
      { id: 'body', label: 'texte des messages', sel: '[id^="content-"], [data-tid="message-body-content"]', opt: true },
      { id: 'author', label: 'auteur', sel: '[data-tid="message-author-name"], [class*="__author"]', opt: true },
      { id: 'title', label: 'nom de la conversation', sel: '[data-tid="chat-title"], [data-tid*="chat-header"] h1, [data-tid*="chat-header"] h2', opt: true },
    ] },
  { id: 'teams-list', app: 'teams', src: 'lib/context.js', label: 'Lire mes conversations Teams', need: 'Affichez la liste des conversations.',
    marks: [
      { id: 'nav', label: 'bouton « Conversation »', sel: '[id*="86fcd49b-61a2-4701-b771-54728cd291fb"]', text: { sel: 'button, [role="button"], [role="tab"]', re: '^(conversation|chat)s?\\b' } },
      { id: 'list', label: 'liste des conversations', sel: '[role="treeitem"], [role="listitem"], [role="option"]' },
      { id: 'pane', label: 'panneau des messages', sel: '[data-tid="message-pane-list-viewport"], [role="log"]', opt: true },
    ] },
  { id: 'teams-activity', app: 'teams', src: 'lib/context.js', label: 'Lire le fil Activité et les mentions', need: 'Affichez Teams avec sa barre d’applications.',
    marks: [
      { id: 'nav', label: 'bouton « Activité »', sel: '[id*="14d6962d-6eeb-4f48-8890-de55454bb136"]', text: { sel: 'button, [role="button"], [role="tab"]', re: '^(activité|activity)\\b' } },
    ] },
  { id: 'teams-speaker', app: 'teams', src: 'lib/teamsspeaker.js', label: 'Savoir qui parle en réunion', need: 'Affichez les sous-titres de la réunion.',
    gate: 'call', gateOff: 'Pas de réunion en cours dans cet onglet.',
    marks: [
      { id: 'call', label: 'réunion en cours', sel: '[data-tid="hangup-main-btn"], [data-tid="call-hangup"], #hangup-button, [data-tid="call-composite"], [data-tid="closed-caption-text"]' },
      { id: 'captions', label: 'sous-titres', sel: '[data-tid="closed-caption-text"]' },
      { id: 'outline', label: 'contour de voix', sel: '[data-tid="voice-level-stream-outline"]', opt: true },
    ] },
  { id: 'outlook-inbox', app: 'outlook', src: 'lib/context.js', label: 'Lire ma boîte de réception', need: 'Affichez la boîte de réception.',
    where: { re: '/mail', off: 'Le courrier n’est pas affiché dans cet onglet.' },
    marks: [
      { id: 'list', label: 'liste des mails', sel: '[role="listbox"] [role="option"], [role="grid"] [role="row"]' },
      { id: 'folder', label: 'dossier « Boîte de réception »', text: { sel: '[role="treeitem"], [role="link"], a, button', re: '^(boîte de réception|boite de reception|inbox)\\b' }, opt: true },
    ] },
  { id: 'outlook-calendar', app: 'outlook', src: 'lib/rooms.js', label: 'Trouver des salles dans le calendrier Outlook', need: 'Affichez le calendrier en vue Semaine, avec au moins une réunion.',
    where: { re: 'calendar|calendrier', off: 'Le calendrier n’est pas affiché dans cet onglet.' },
    marks: [
      { id: 'events', label: 'réunions de la semaine', text: { sel: '[aria-label]', re: '\\d{1,2}[:h]\\d{2}\\D{1,14}\\d{1,2}[:h]\\d{2}' } },
    ] },
];
export const APPS = { teams: 'Teams', outlook: 'Outlook' };

/**
 * Injectée dans chaque cadre de l'onglet (autonome) : nombre d'éléments trouvés par repère. Ne lit que des libellés, pour
 * les comparer ; rien n'en sort que des nombres.
 */
export function pageMarks(checks) {
  const counts = {};
  for (const c of checks) {
    for (const m of c.marks) {
      let n = 0;
      try {
        if (m.sel) n = document.querySelectorAll(m.sel).length;
        if (!n && m.text) {
          const re = new RegExp(m.text.re, 'i');
          for (const el of [...document.querySelectorAll(m.text.sel)].slice(0, 4000)) {
            const label = (el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
            const shown = (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 300);
            if (re.test(label) || re.test(shown)) n++;
          }
        }
      } catch { n = -1; }
      counts[`${c.id}.${m.id}`] = n;
    }
  }
  return counts;
}

/** Nombres de tous les cadres d'un onglet réunis (un sélecteur refusé, -1, ne compte pas). */
export function sumCounts(frames = []) {
  const out = {};
  for (const f of frames) for (const [k, n] of Object.entries(f || {})) out[k] = (out[k] || 0) + Math.max(0, n);
  return out;
}

/** État d'une fonction d'après les repères trouvés dans un onglet. */
export function judgePage(check, counts, url = '') {
  const found = (m) => (counts[`${check.id}.${m.id}`] || 0) > 0;
  const tech = check.marks.map((m) => `${m.id}=${counts[`${check.id}.${m.id}`] || 0}`).join(' ');
  if (check.where && !new RegExp(check.where.re, 'i').test(url)) return { state: 'off', detail: check.where.off, tech };
  if (check.gate && !found(check.marks.find((m) => m.id === check.gate))) return { state: 'off', detail: check.gateOff, tech };
  const marks = check.marks.filter((m) => m.id !== check.gate);
  const missing = marks.filter((m) => !m.opt && !found(m));
  const fallback = marks.filter((m) => m.opt && !found(m));
  const seen = `${marks.filter(found).length} repère${marks.length > 1 ? 's' : ''} sur ${marks.length}`;
  if (missing.length) {
    return { state: 'warn', detail: `Non reconnu : ${missing.map((m) => m.label).join(', ')} (${seen}).`,
      hint: `${check.need} Si c’est déjà le cas, la page a changé : cette fonction est à revoir.`, tech };
  }
  return { state: 'ok', detail: fallback.length ? `Reconnu (${seen} ; repli pour : ${fallback.map((m) => m.label).join(', ')}).` : `Reconnu (${seen}).`, tech };
}

const RANK = { ok: 3, warn: 2, off: 1, fail: 0 };
/** Fonctions d'une application (Teams, Outlook) dans les onglets de l'utilisateur : le meilleur état vu, onglet par onglet. */
async function checkApp(app) {
  const { WORK_TABS, openedWorkTabs } = await import('./worktabs.js');
  const checks = PAGE_CHECKS.filter((c) => c.app === app);
  const mine = openedWorkTabs();
  const tabs = (await chrome.tabs.query({})).filter((t) => WORK_TABS[app].match.test(t.url || '') && !mine.has(t.id));
  if (!tabs.length) {
    return [{ id: app, state: 'off', label: APPS[app], detail: `Aucun onglet ${APPS[app]} ouvert : repères non comptés.`, hint: `Pour vérifier aussi ${checks.map((c) => c.label.toLowerCase()).join(', ')} : ouvrez ${APPS[app]} sur le bon écran, puis relancez.`, tech: 'aucun onglet' }];
  }
  const best = new Map();
  for (const tab of tabs) {
    let counts = null; let error = '';
    try {
      const frames = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: pageMarks, args: [checks.map(({ id, marks }) => ({ id, marks }))] });
      counts = sumCounts(frames.map((f) => f.result));
    } catch (e) { error = e.message; }
    for (const c of checks) {
      const r = counts ? judgePage(c, counts, tab.url || '') : { state: 'fail', detail: `Page illisible (${error}).`, tech: 'illisible' };
      if (!best.has(c.id) || RANK[r.state] > RANK[best.get(c.id).state]) best.set(c.id, r);
    }
  }
  return checks.map((c) => ({ id: c.id, label: c.label, ...best.get(c.id) }));
}

// ---------- Cet ordinateur ----------

const OS = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };
const isCli = (settings) => settings.provider === 'copilot-cli';
const ago = (t, now = Date.now()) => {
  const min = Math.max(0, Math.round((now - t) / 60000));
  if (min < 2) return 'à l’instant';
  if (min < 90) return `il y a ${min} min`;
  if (min < 36 * 60) return `il y a ${Math.round(min / 60)} h`;
  return `il y a ${Math.round(min / 1440)} jours`;
};

async function checkHost(ctx) {
  try {
    const d = await hostRequest('diag', {}, 6000);
    ctx.host = d;
    const facts = [d.version && `copie ${versionLabel(d.version)}`, `Node ${String(d.node).replace(/^v/, '')}`, OS[d.platform] || d.platform].filter(Boolean).join(' · ');
    return { state: 'ok', detail: `Installés (${facts}).` };
  } catch (e) {
    if (/ne répond pas/.test(e.message)) {
      ctx.host = 'old';
      return { state: 'warn', detail: 'Installés, dans une version antérieure à cette page.', hint: 'Relancez l’installateur des outils de Mia : un ancien hôte peut couper les connecteurs ou ignorer des réglages récents.', open: 'model', tech: 'hôte ancien' };
    }
    if (/n'est pas installé/.test(e.message)) {
      return { state: isCli(ctx.settings) ? 'fail' : 'warn', detail: 'Non installés.', hint: 'Nécessaires pour Copilot CLI, Claude Code, la transcription locale et les applications locales.', open: 'model', tech: 'absent' };
    }
    return { state: 'fail', detail: e.message, open: 'model' };
  }
}

function checkTranscription(ctx) {
  if (!ctx.host) return { state: 'off', detail: 'Les outils de Mia ne sont pas installés : pas de transcription locale.', open: 'transcription', tech: 'sans hôte' };
  if (ctx.host === 'old') return { state: 'off', detail: 'Inconnu : l’hôte installé ne sait pas le dire.', open: 'transcription', tech: 'hôte ancien' };
  if (ctx.host.python && ctx.host.worker) return { state: 'ok', detail: 'Moteur local installé.' };
  return { state: 'warn', detail: 'Moteur local non installé : les réunions ne peuvent pas être transcrites.', hint: 'Relancez l’installateur des outils de Mia en acceptant la transcription locale.', open: 'transcription', tech: `python=${!!ctx.host.python} worker=${!!ctx.host.worker}` };
}

async function checkAgent(ctx) {
  const { AcpClient, cliOptions, cliEngine, agentLabel } = await import('./acp.js');
  let client;
  try {
    client = await new AcpClient().connect({ ...cliOptions(ctx.settings), allowAll: false });
    const { models = [] } = await client.newSession();
    ctx.agent = true;
    return { state: 'ok', detail: `${agentLabel(client.info, client.engineVersion, cliEngine(ctx.settings))} démarre et ouvre une session (${models.length} modèle${models.length > 1 ? 's' : ''}).` };
  } catch (e) {
    return { state: 'fail', detail: e.message, open: 'model' };
  } finally { client?.close(); }
}

async function checkConnectors(ctx) {
  if (!ctx.agent) return { state: 'off', detail: 'Non lus : l’agent n’a pas démarré.', tech: 'sans agent' };
  const { listMcpServers } = await import('./acp.js');
  try {
    const rows = (await listMcpServers(ctx.settings, { waitMs: 9000 })).filter((r) => r.status !== 'disabled');
    const names = (list) => list.map((r) => r.label || r.name).join(', ');
    const up = rows.filter((r) => r.status === 'connected');
    const down = rows.filter((r) => r.status !== 'connected');
    const tech = `${up.length} connectés, ${down.length} en défaut`;
    if (!rows.length) return { state: 'off', detail: 'Aucun connecteur MCP actif.', open: 'model', tech };
    if (down.length) {
      const why = (r) => (r.status === 'needs-auth' ? 'connexion à refaire' : r.status === 'pending' ? 'ne répond pas encore' : 'en échec');
      return { state: 'warn', detail: `${up.length} sur ${rows.length} connectés. À voir : ${down.map((r) => `${r.label || r.name} (${why(r)})`).join(', ')}.`, hint: 'Un connecteur en défaut prive Mia de ses outils : reconnectez-le depuis un terminal, ou désactivez-le.', open: 'model', tech };
    }
    return { state: 'ok', detail: `${up.length} connecté${up.length > 1 ? 's' : ''} : ${names(up)}.`, tech };
  } catch (e) {
    return { state: 'warn', detail: e.message, open: 'model' };
  }
}

async function checkModel() {
  const { listModels } = await import('./providers.js');
  try {
    const models = await listModels({ refresh: true });
    if (!models.length) return { state: 'warn', detail: 'Le fournisseur répond, sans proposer de modèle.', open: 'model', tech: '0 modèle' };
    return { state: 'ok', detail: `Le fournisseur répond (${models.length} modèle${models.length > 1 ? 's' : ''}).`, tech: `${models.length} modèles` };
  } catch (e) {
    return { state: 'fail', detail: e.message, open: 'model' };
  }
}

async function checkSync() {
  const { githubConfig, githubConfigured, githubSyncStatus } = await import('./githubsync.js');
  if (!(await githubConfigured())) return { state: 'off', detail: 'Non réglée : vos données restent sur cet ordinateur.', open: 'sync', tech: 'non réglée' };
  const { repo, token } = await githubConfig();
  let res;
  try {
    res = await fetch(`https://api.github.com/repos/${repo}`, { cache: 'no-store', headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
  } catch { return { state: 'fail', detail: 'GitHub est injoignable depuis cet ordinateur.', open: 'sync', tech: 'réseau' }; }
  if (res.status === 401) return { state: 'fail', detail: 'Jeton refusé (expiré ou révoqué).', hint: 'Créez-en un nouveau dans les réglages de synchronisation.', open: 'sync', tech: '401' };
  if (res.status === 404) return { state: 'fail', detail: 'Dépôt introuvable, ou jeton sans accès à ce dépôt.', open: 'sync', tech: '404' };
  if (!res.ok) return { state: 'fail', detail: `GitHub répond ${res.status}.`, open: 'sync', tech: String(res.status) };
  const info = await res.json().catch(() => ({}));
  const last = await githubSyncStatus();
  const when = last.lastSync ? `Dernière synchronisation ${ago(last.lastSync)}.` : 'Pas encore synchronisé depuis cet ordinateur.';
  if (info.private === false) return { state: 'fail', detail: 'Le dépôt de synchronisation est public : vos données y sont lisibles par tous.', hint: 'Passez-le en privé dans ses réglages GitHub.', open: 'sync', tech: 'dépôt public' };
  if (info.permissions && info.permissions.push === false) return { state: 'warn', detail: 'Dépôt lisible, mais le jeton ne peut pas y écrire.', hint: 'Donnez au jeton le droit « Contents : read & write ».', open: 'sync', tech: 'lecture seule' };
  if (last.error) return { state: 'warn', detail: `Dépôt joignable, mais la dernière synchronisation a échoué : ${last.error}`, open: 'sync', tech: 'dernière en échec' };
  return { state: 'ok', detail: `Dépôt privé joignable, en écriture. ${when}`, tech: last.lastSync ? 'synchronisé' : 'jamais synchronisé' };
}

async function checkMic() {
  try {
    const { state } = await navigator.permissions.query({ name: 'microphone' });
    if (state === 'granted') return { state: 'ok', detail: 'Autorisé pour Mia.' };
    if (state === 'denied') return { state: 'fail', detail: 'Refusé pour Mia : ni dictée ni enregistrement.', hint: 'Autorisez le micro pour l’extension dans les réglages de site du navigateur.', tech: 'refusé' };
    return { state: 'off', detail: 'Pas encore demandé : le navigateur posera la question à la première dictée.', tech: 'à demander' };
  } catch { return { state: 'off', detail: 'Le navigateur ne dit pas si le micro est autorisé.', tech: 'inconnu' }; }
}

/** Accès à Outlook et Teams qui sert en ce moment, et pourquoi les précédents ne servent pas. */
async function checkAccess(ctx) {
  const { m365Status } = await import('./m365.js');
  const rows = accessRows(ctx.settings, await m365Status().catch(() => ({})));
  const at = rows.findIndex((r) => r.state === 'ok');
  const before = rows.slice(0, at).map((r) => `${r.label.toLowerCase()} (${r.state === 'off' ? 'désactivé' : 'indisponible'})`);
  const tech = rows.map((r) => `${r.id}=${r.state}`).join(' ');
  const last = rows[at].id === 'pages';
  return { state: 'ok', tech,
    detail: `Mia passe par : ${rows[at].label.toLowerCase()}${last ? ', son dernier recours' : ''}.${before.length ? ` Avant lui : ${before.join(', ')}.` : ''}`,
    hint: last ? 'La lecture des pages marche sans accord de votre organisation, mais elle est plus lente et dépend de l’écran de Teams et d’Outlook : elle est vérifiée ci-dessous.' : '',
    open: 'services' };
}

/** Résultat d'une lecture réelle (lib/context.js) : nombres seulement, jamais ce qui a été lu. */
export function judgeRead(r, app, { what, need = 'count' }) {
  const error = r?.error || (!r && 'Aucune réponse.');
  if (error) {
    if (/demande une connexion/.test(error)) return { state: 'warn', detail: `${app} demande une connexion.`, hint: `Connectez-vous dans la fenêtre que Mia a ouverte, puis relancez.`, tech: 'connexion demandée' };
    if (/Aucun onglet/.test(error)) return { state: 'off', detail: `Aucun onglet ${app} ouvert : Mia lit vos onglets, sans ouvrir sa fenêtre.`, hint: `Ouvrez ${app}, ou laissez Mia ouvrir sa fenêtre (Réglages → Fonctions & services → Outlook et Teams).`, open: 'services', tech: 'aucun onglet' };
    return { state: 'fail', detail: scrub(error.split(/(?<=[.:]) /)[0]), hint: `Si ${app} s’affiche normalement dans le navigateur, la page a changé : cette lecture est à revoir.`, tech: 'échec' };
  }
  const n = r.count || 0;
  const tech = `count=${n}${'scoped' in r ? ` scoped=${!!r.scoped}` : ''}`;
  if (need === 'scoped' ? !r.scoped : !n) return { state: 'warn', detail: `Page ouverte, mais ${what}.`, hint: `Si ${app} s’affiche normalement dans le navigateur, la page a changé : cette lecture est à revoir.`, tech };
  return { state: 'ok', detail: `Lu : ${n} ${n > 1 ? 'éléments' : 'élément'}.`, tech };
}

/** Lecture de secours jouée pour de vrai, comme le font la to-do et le chat : dans la fenêtre de Mia (réglage todoTabs). */
async function checkRead(app, ctx) {
  const { readTeamsActivity, readTeamsChats, readOutlookInbox } = await import('./context.js');
  const own = ctx.settings.todoTabs !== false;
  const safe = (p) => p.catch((e) => ({ error: e.message }));
  if (app === 'outlook') {
    return [{ id: 'read-inbox', label: 'Lecture réelle : boîte de réception', ...judgeRead(await safe(readOutlookInbox({ own, max: 20 })), APPS.outlook, { what: 'aucun mail reconnu' }) }];
  }
  // Même onglet Teams pour les deux lectures : l'une après l'autre.
  const activity = judgeRead(await safe(readTeamsActivity({ own })), APPS.teams, { what: 'le fil Activité n’a pas été reconnu', need: 'scoped' });
  const chats = judgeRead(await safe(readTeamsChats({ open: [], own })), APPS.teams, { what: 'aucune conversation reconnue' });
  return [{ id: 'read-activity', label: 'Lecture réelle : fil Activité et mentions', ...activity }, { id: 'read-chats', label: 'Lecture réelle : conversations Teams', ...chats }];
}

// ---------- Déroulé ----------

export const GROUPS = [['poste', 'Cet ordinateur'], ['pages', 'Outlook et Teams']];

/** Lignes prévues, dans l'ordre d'affichage ; `step` dit ce que Mia fait pendant la vérification. */
export function planChecks(settings) {
  const agent = settings.copilotCli?.engine === 'claude' ? 'Claude Code' : 'Copilot CLI';
  return [
    { id: 'host', group: 'poste', label: 'Outils de Mia', step: 'Appel de l’hôte natif' },
    ...(isCli(settings)
      ? [{ id: 'agent', group: 'poste', label: agent, step: `Démarrage de ${agent}` }, { id: 'connectors', group: 'poste', label: 'Connecteurs MCP', step: 'Lecture des connecteurs' }]
      : [{ id: 'model', group: 'poste', label: 'Modèle', step: 'Appel du fournisseur' }]),
    { id: 'transcription', group: 'poste', label: 'Transcription', step: 'Lecture de l’installation' },
    { id: 'mic', group: 'poste', label: 'Micro', step: 'Lecture de l’autorisation' },
    { id: 'sync', group: 'poste', label: 'Synchronisation', step: 'Appel du dépôt GitHub' },
    // Outlook et Teams non utilisés (suite Google…) : rien à vérifier de ce côté.
    ...(microsoftOn(settings) ? [
      { id: 'access', group: 'pages', label: 'Accès utilisé', step: 'Recherche du meilleur accès' },
      { id: 'read-teams', group: 'pages', label: 'Lecture réelle de Teams', step: 'Ouverture de Teams, lecture du fil Activité et des conversations' },
      { id: 'read-outlook', group: 'pages', label: 'Lecture réelle d’Outlook', step: 'Ouverture d’Outlook, lecture de la boîte de réception' },
      { id: 'teams', group: 'pages', label: 'Teams', step: 'Lecture de l’onglet Teams' },
      { id: 'outlook', group: 'pages', label: 'Outlook', step: 'Lecture de l’onglet Outlook' },
    ] : []),
  ];
}

/**
 * Joue toutes les vérifications. `onRows(id, lignes)` : résultat d'une ligne prévue (une application donne une ligne par
 * fonction). L'hôte, l'agent et ses connecteurs se suivent (un seul agent lancé à la fois) ; le reste va en parallèle.
 */
export async function runDiagnostic(settings, onRows) {
  const plan = planChecks(settings);
  const ctx = { settings };
  const done = async (id, fn) => {
    const row = plan.find((p) => p.id === id);
    if (!row) return;
    let out;
    try { out = await fn(); } catch (e) { out = { state: 'fail', detail: e.message }; }
    onRows(id, Array.isArray(out) ? out.map((r) => ({ group: row.group, ...r })) : [{ ...row, ...out }]);
  };
  const chain = (async () => {
    await done('host', () => checkHost(ctx));
    await done('transcription', () => checkTranscription(ctx));
    await done('agent', () => checkAgent(ctx));
    await done('connectors', () => checkConnectors(ctx));
  })();
  // Les onglets déjà ouverts sont lus avant que Mia n'ouvre sa fenêtre ; celle-ci est refermée à la fin (sauf page de connexion).
  const pages = (async () => {
    if (!plan.some((p) => p.id === 'access')) return;
    await Promise.all([done('access', () => checkAccess(ctx)), done('teams', () => checkApp('teams')), done('outlook', () => checkApp('outlook'))]);
    const { openedWorkTabs, closeOpenedWorkTabs, setWorkTabsTitle } = await import('./worktabs.js');
    const since = openedWorkTabs();
    setWorkTabsTitle('Mia · État');
    try { await Promise.all([done('read-teams', () => checkRead('teams', ctx)), done('read-outlook', () => checkRead('outlook', ctx))]); } finally {
      setWorkTabsTitle('');
      await closeOpenedWorkTabs({ since }).catch(() => {});
    }
  })();
  await Promise.all([chain, pages, done('model', checkModel), done('mic', checkMic), done('sync', checkSync)]);
}

/** « 5 en ordre, 2 à regarder, 1 en échec » : ce qui n'a pas pu être vérifié est dit à part. */
export function summary(rows) {
  const n = (s) => rows.filter((r) => r.state === s).length;
  const parts = [[n('ok'), 'en ordre'], [n('warn'), 'à regarder'], [n('fail'), 'en échec'], [n('off'), n('off') > 1 ? 'non vérifiés' : 'non vérifié']];
  return parts.filter(([k]) => k).map(([k, t]) => `${k} ${t}`).join(', ');
}

/** Dossier personnel et adresses retirés d'un message d'erreur avant de le mettre dans le rapport. */
export const scrub = (text) => String(text || '')
  .replace(/(\/Users\/|\/home\/|[A-Za-z]:\\Users\\)[^/\\\s»"')]+/g, '~')
  .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '(adresse)')
  .replace(/https?:\/\/[^\s»"')]+/g, '(lien)');

/** Rapport à copier : une ligne par vérification, sans nom, adresse ni texte de page. */
export function reportText(rows, { version = chrome.runtime.getManifest().version, dev = DEV_COPY, browser = '', at = new Date() } = {}) {
  const head = `État de Mia ${versionLabel(version)}${dev ? ' (copie du dépôt)' : ''}, le ${new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(at)}${browser ? `\n${browser}` : ''}`;
  const lines = GROUPS.flatMap(([group, title]) => {
    const list = rows.filter((r) => r.group === group);
    return list.length ? ['', title, ...list.map((r) => `- [${STATES[r.state] || r.state}] ${r.label} : ${scrub(r.tech || r.detail)}`)] : [];
  });
  return [head, `${rows.length} vérifications : ${summary(rows)}.`, ...lines].join('\n');
}
