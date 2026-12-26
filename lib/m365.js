// Microsoft 365 (Outlook, Teams) via Microsoft Graph.
// Connexion OAuth 2.0 « authorization code + PKCE » avec une application Entra ID
// enregistrée par l'utilisateur ou son entreprise (type « Application monopage »).
import { getSettings, microsoftOn } from './storage.js';
import { sessionGraphToken, graphSessionFetch, m365SessionStatus } from './m365session.js';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const NO_APP = 'mia:no-registered-app';
const authority = (tenant) => `https://login.microsoftonline.com/${encodeURIComponent(tenant || 'organizations')}/oauth2/v2.0`;
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const m365RedirectUri = () => chrome.identity.getRedirectURL();

export async function m365Status() {
  const settings = await getSettings();
  // Outlook et Teams non utilisés : aucun accès, même avec une application encore connectée.
  if (!microsoftOn(settings)) return { connected: false, mode: 'off', account: '' };
  const { m365Auth } = await chrome.storage.local.get('m365Auth');
  if (m365Auth?.refreshToken || (m365Auth?.expiresAt || 0) > Date.now()) {
    return { connected: true, mode: 'app', account: m365Auth.account || '' };
  }
  // À défaut d'application Entra, la session d'un onglet Teams/Outlook ouvert peut suffire — mais seulement
  // si son jeton couvre les mails/chats. Le jeton d'annuaire que Teams garde en cache ne suffit pas.
  if (settings.services.m365.session === false) return { connected: false, mode: 'none', account: '' };
  const s = await m365SessionStatus().catch(() => ({ available: false, limited: false }));
  return { connected: s.available, mode: s.available ? 'session' : (s.limited ? 'session-limited' : 'none'), account: s.account || '' };
}

export const m365Logout = () => chrome.storage.local.remove('m365Auth');

async function tokenRequest(m365, params) {
  const res = await fetch(`${authority(m365.tenant)}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: m365.clientId, ...params }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`Microsoft a refusé la connexion : ${String(data.error_description || data.error || res.status).split('\n')[0].slice(0, 300)}`);
  }
  return data;
}

async function store(data, previous = {}) {
  const auth = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || previous.refreshToken || '',
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    account: previous.account || '',
  };
  await chrome.storage.local.set({ m365Auth: auth });
  return auth;
}

export async function m365Login() {
  const { services: { m365 } } = await getSettings();
  if (!m365.clientId) throw new Error("Renseignez d'abord l'identifiant de l'application (client ID).");
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = crypto.randomUUID();
  const scope = `${m365.scopes} offline_access openid profile`;
  const url = `${authority(m365.tenant)}/authorize?${new URLSearchParams({
    client_id: m365.clientId, response_type: 'code', redirect_uri: m365RedirectUri(), response_mode: 'query',
    scope, state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
  })}`;
  const redirect = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
  const params = new URL(redirect).searchParams;
  if (params.get('error')) {
    const desc = params.get('error_description') || params.get('error') || '';
    // AADSTS90094 / AADSTS65001 : l'organisation exige le consentement d'un administrateur.
    if (/AADSTS90094|AADSTS65001|admin/i.test(desc)) {
      throw new Error("Votre organisation demande l'accord d'un administrateur pour ces autorisations. Sur l'écran Microsoft, utilisez « Demander l'approbation » si le bouton apparaît, ou transmettez à votre IT l'identifiant de l'application et les permissions (en lecture seule). Vous pouvez aussi réessayer avec moins de permissions (Options avancées).");
    }
    throw new Error(`Connexion refusée : ${desc.split('\n')[0].slice(0, 300)}`);
  }
  if (params.get('state') !== state || !params.get('code')) throw new Error('Réponse de connexion inattendue.');
  const data = await tokenRequest(m365, {
    grant_type: 'authorization_code', code: params.get('code'), redirect_uri: m365RedirectUri(), code_verifier: verifier, scope,
  });
  const auth = await store(data);
  try {
    const me = await graphFetch('/me?$select=displayName,userPrincipalName');
    auth.account = me.userPrincipalName || me.displayName || '';
    await chrome.storage.local.set({ m365Auth: auth });
  } catch { /* le nom du compte est purement informatif */ }
  return auth;
}

async function accessToken() {
  const { m365Auth } = await chrome.storage.local.get('m365Auth');
  if (!m365Auth) { const e = new Error(NO_APP); e.code = NO_APP; throw e; }
  if (m365Auth.expiresAt - 60000 > Date.now()) return m365Auth.accessToken;
  if (!m365Auth.refreshToken) throw new Error('Session Microsoft 365 expirée : reconnectez-vous dans les réglages de Mia.');
  const { services: { m365 } } = await getSettings();
  try {
    const data = await tokenRequest(m365, { grant_type: 'refresh_token', refresh_token: m365Auth.refreshToken, scope: `${m365.scopes} offline_access` });
    return (await store(data, m365Auth)).accessToken;
  } catch (e) {
    throw new Error(`Session Microsoft 365 expirée : reconnectez-vous dans les réglages de Mia. (${e.message})`);
  }
}

export async function graphFetch(path, { method = 'GET', body, headers = {}, raw = false } = {}) {
  let token;
  try {
    token = await accessToken();
  } catch (e) {
    // Pas d'application Entra connectée : on bascule sur la session d'un onglet Microsoft ouvert.
    if (e.code === NO_APP) return graphSessionFetch(path, { method, body, headers, raw });
    throw e;
  }
  const res = await fetch(`${GRAPH}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.ok && raw) return res.text();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint = res.status === 403 ? " — permission manquante : vérifiez les autorisations de l'application (consentement administrateur éventuel)" : '';
    const err = new Error(`Microsoft Graph ${res.status} : ${String(data.error?.message || '').slice(0, 250)}${hint}`);
    err.status = res.status;
    throw err;
  }
  return data;
}
