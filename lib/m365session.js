// Accès à Microsoft 365 (Outlook, Teams) en réutilisant la session du navigateur, sans application Entra.
// Teams et Outlook obtiennent déjà, pour ton compte, des jetons d'accès qu'ils gardent dans la page
// (cache MSAL). Mia lit ce jeton dans l'onglet ouvert, le garde en mémoire le temps de l'appel et
// l'envoie uniquement à Microsoft (graph.microsoft.com). Il n'est jamais écrit sur le disque ni synchronisé.
// C'est la voie « comme Dia » : rien n'est inscrit dans ton organisation, Mia n'a aucun droit de plus
// que les pages Teams/Outlook que tu as déjà ouvertes.

const GRAPH = 'https://graph.microsoft.com/v1.0';
const GRAPH_AUD = ['https://graph.microsoft.com', '00000003-0000-0000-c000-000000000000'];
// Hôtes des pages Microsoft dont on peut relire le cache de jetons.
const MS_TABS = ['https://teams.microsoft.com/*', 'https://teams.live.com/*', 'https://teams.cloud.microsoft/*',
  'https://outlook.office.com/*', 'https://outlook.office365.com/*', 'https://outlook.live.com/*',
  'https://*.sharepoint.com/*', 'https://m365.cloud.microsoft/*', 'https://www.office.com/*'];

// Exécutée dans le monde principal de la page : lit les jetons d'accès mis en cache par les applications
// Microsoft, dans localStorage, sessionStorage et IndexedDB (MSAL, OWA, Teams). Autonome, asynchrone.
async function harvestTokens() {
  const decode = (jwt) => {
    try {
      const p = JSON.parse(decodeURIComponent(escape(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))));
      return { aud: Array.isArray(p.aud) ? p.aud[0] : p.aud, scp: p.scp || (Array.isArray(p.roles) ? p.roles.join(' ') : '') || '', exp: p.exp || 0, upn: p.upn || p.preferred_username || p.unique_name || '', appid: p.appid || p.azp || '' };
    } catch { return null; }
  };
  const out = [];
  const seen = new Set();
  const FRAME = location.host; // le cadre d'où vient le jeton (Teams v2 charge son contenu dans des sous-cadres)
  const add = (secret, metaExp, metaTarget, where) => {
    if (typeof secret !== 'string' || secret.split('.').length !== 3 || seen.has(secret)) return;
    const d = decode(secret);
    if (!d) return;
    seen.add(secret);
    out.push({ secret, aud: d.aud || '', scopes: d.scp || metaTarget || '', expiresOn: d.exp ? d.exp * 1000 : (metaExp ? Number(metaExp) * 1000 : 0), account: d.upn, appId: d.appid, where: `${FRAME}·${where}` });
  };
  // Une valeur quelconque : entrée MSAL structurée, objet contenant un jeton, ou jeton brut.
  const consume = (val, where) => {
    if (val == null) return;
    if (typeof val === 'string') {
      if (val[0] === '{' && /secret|AccessToken/i.test(val)) { try { consume(JSON.parse(val), where); return; } catch { /* texte */ } }
      if (/^eyJ[\w-]+\.eyJ/.test(val)) add(val, 0, '', where);
      return;
    }
    if (typeof val !== 'object') return;
    if (val.credentialType === 'AccessToken' && val.secret) { add(val.secret, val.expiresOn, val.target, where); return; }
    if (typeof val.secret === 'string') add(val.secret, val.expiresOn || val.expiresin, val.target || val.scope, where);
    for (const k of ['accessToken', 'access_token', 'token', 'AccessToken', 'rawToken']) if (typeof val[k] === 'string') add(val[k], val.expiresOn, val.scope, where);
    // Objet « sac » de MSAL : les valeurs sont elles-mêmes des entrées.
    if (!val.secret && !val.credentialType) for (const v of Object.values(val)) if (v && (typeof v === 'object' || (typeof v === 'string' && v.length > 40))) consume(v, where);
  };
  for (const [store, name] of [[window.localStorage, 'localStorage'], [window.sessionStorage, 'sessionStorage']]) {
    try { for (let i = 0; i < store.length; i++) consume(store.getItem(store.key(i)), name); } catch { /* accès refusé */ }
  }
  // IndexedDB : OWA et certaines versions de Teams y cachent les jetons.
  try {
    const dbs = (await indexedDB.databases?.()) || [];
    for (const { name } of dbs) {
      if (!name) continue;
      await new Promise((resolve) => {
        let done = false; const finish = () => { if (!done) { done = true; resolve(); } };
        const req = indexedDB.open(name);
        req.onerror = finish;
        req.onsuccess = () => {
          const db = req.result;
          const stores = [...db.objectStoreNames];
          if (!stores.length) { db.close(); return finish(); }
          let left = stores.length;
          const step = () => { if (--left <= 0) { db.close(); finish(); } };
          for (const s of stores) {
            try {
              const g = db.transaction(s, 'readonly').objectStore(s).getAll();
              g.onsuccess = () => { for (const v of g.result || []) consume(v, `IndexedDB:${name}/${s}`); step(); };
              g.onerror = step;
            } catch { step(); }
          }
        };
        setTimeout(finish, 2500); // ne jamais bloquer la page
      });
    }
  } catch { /* IndexedDB indisponible */ }
  return out;
}

// Mémoire du service worker uniquement : jamais chrome.storage, jamais de synchronisation.
let cached = null; // { secret, expiresOn, account, scopes }

// Portées réellement utiles à Mia (mails, messages, agenda, réunions). Le seul jeton Graph que Teams
// garde en cache ne couvre que l'annuaire (User.Read, Organization.Read) : inutilisable pour ces données.
const USEFUL_SCOPES = /\b(Mail\.|MailboxItem|Chat\.|ChannelMessage|Team\.|Calendars\.|OnlineMeeting|People\.Read|Presence\.Read)/i;
export const tokenIsUseful = (t) => !!t && USEFUL_SCOPES.test(t.scopes || '');

function pickGraph(tokens) {
  const usable = tokens.filter((t) => GRAPH_AUD.includes(t.aud) && t.expiresOn - 60000 > Date.now());
  // Priorité aux jetons aux portées utiles, puis au plus de portées, puis à la durée restante.
  usable.sort((a, b) => (tokenIsUseful(b) - tokenIsUseful(a)) || (b.scopes.split(' ').length - a.scopes.split(' ').length) || (b.expiresOn - a.expiresOn));
  return usable[0] || null;
}

async function tokensFromTab(tabId) {
  // Tous les cadres : Teams v2 garde le jeton ic3 dans un sous-cadre (teams.microsoft.com, *.office.com),
  // dont le stockage est propre à son origine et invisible depuis le cadre principal.
  try {
    const frames = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, world: 'MAIN', func: harvestTokens });
    const all = [];
    for (const f of frames) if (Array.isArray(f.result)) all.push(...f.result);
    const seen = new Set();
    return all.filter((t) => !seen.has(t.secret) && seen.add(t.secret));
  } catch {
    try { const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: harvestTokens }); return Array.isArray(result) ? result : []; } catch { return []; }
  }
}

async function msTabs() {
  const tabs = await chrome.tabs.query({ url: MS_TABS });
  return tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
}

/** Jeton Graph tiré de la session d'un onglet Microsoft ouvert, ou null. Mis en cache en mémoire. */
export async function sessionGraphToken({ force = false } = {}) {
  if (!force && cached && cached.expiresOn - 60000 > Date.now()) return cached;
  for (const tab of await msTabs()) {
    const pick = pickGraph(await tokensFromTab(tab.id));
    if (pick) { cached = pick; return cached; }
  }
  cached = null;
  return null;
}

/** État de l'accès par session, sans exposer le jeton. `available` seulement si les droits couvrent mails/chats. */
export async function m365SessionStatus() {
  const token = await sessionGraphToken().catch(() => null);
  const useful = tokenIsUseful(token);
  // Un jeton présent mais limité à l'annuaire ne sert à rien pour les mails/chats : on ne l'annonce pas comme utilisable.
  return { available: useful, limited: !!token && !useful, account: token?.account || '', scopes: token?.scopes || '' };
}

/** Appel Graph authentifié par le jeton de session. Rejoue une fois avec un jeton frais sur 401. */
export async function graphSessionFetch(path, { method = 'GET', body, headers = {}, raw = false, retry = true } = {}) {
  const token = await sessionGraphToken();
  if (!token) {
    throw new Error("Aucun onglet Microsoft connecté : ouvre Teams ou Outlook dans un onglet (déjà authentifié) pour que Mia réutilise ta session.");
  }
  const res = await fetch(`${GRAPH}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token.secret}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && retry) { cached = null; return graphSessionFetch(path, { method, body, headers, raw, retry: false }); }
  if (res.ok && raw) return res.text();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint = res.status === 403 ? " — la session ouverte n'a pas cette portée (le jeton de Teams/Outlook ne couvre pas cette donnée)" : '';
    const err = new Error(`Microsoft Graph ${res.status} : ${String(data.error?.message || '').slice(0, 250)}${hint}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Rapport lisible : par onglet Microsoft, les jetons trouvés (audience, portées, expiration), sans les secrets. */
export async function m365SessionDiagnostic() {
  const tabs = await msTabs();
  if (!tabs.length) return "Aucun onglet Microsoft ouvert. Ouvre Teams ou Outlook (connecté) dans un onglet, puis relance.";
  const lines = [];
  for (const tab of tabs) {
    const tokens = await tokensFromTab(tab.id);
    const host = (() => { try { return new URL(tab.url).host; } catch { return tab.url; } })();
    if (!tokens.length) { lines.push(`• ${host} : aucun jeton lisible dans la page (cache chiffré, ou page non connectée).`); continue; }
    const rows = tokens.map((t) => {
      const who = GRAPH_AUD.includes(t.aud) ? 'Graph' : (t.aud || '?');
      const left = t.expiresOn ? `${Math.max(0, Math.round((t.expiresOn - Date.now()) / 60000))} min` : 'inconnue';
      return `    - ${who} · portées : ${t.scopes.slice(0, 200) || '(aucune)'} · expire dans ${left}${t.where ? ` · ${t.where}` : ''}`;
    });
    const graph = pickGraph(tokens);
    lines.push(`• ${host} : ${tokens.length} jeton(s)${graph ? ', dont un Graph utilisable' : ', aucun Graph utilisable'} :\n${rows.join('\n')}`);
  }
  return lines.join('\n');
}

export const clearSessionToken = () => { cached = null; };
