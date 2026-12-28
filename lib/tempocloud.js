// API de Tempo Cloud (Jira en atlassian.net) : Tempo n'y répond pas dans Jira mais sur son propre serveur, avec un jeton créé
// par l'utilisateur (services.tempo.token). Le jeton n'est envoyé qu'à cette adresse.
const API = 'https://api.tempo.io/4';
const PAGE = 1000;
const PAGES_MAX = 20;
const WHERE = 'Réglages → Fonctions & services → Jira → Jeton Tempo Cloud';

/** Jira Cloud : adresse d'Atlassian, ou jeton Tempo renseigné (Jira Cloud sous un domaine d'entreprise). */
export function tempoCloud(settings) {
  const url = String(settings.services.jira?.baseUrl || '').trim();
  let host = '';
  try { host = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname; } catch { /* adresse vide ou illisible */ }
  return /\.atlassian\.net$/i.test(host) || !!settings.services.tempo?.token?.trim();
}
export function cloudToken(settings) {
  const token = settings.services.tempo?.token?.trim();
  if (!token) throw new Error(`Votre Jira est en Cloud : Tempo demande un jeton (${WHERE}).`);
  return token;
}

async function call(token, url, { body, need } = {}) {
  let res;
  try {
    res = await fetch(url, {
      method: body ? 'POST' : 'GET', credentials: 'omit', redirect: 'error',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (e) {
    throw new Error(`Tempo injoignable (${e.message}).`);
  }
  const data = await res.json().catch(() => null);
  if (res.ok && data) return data;
  const detail = [...(Array.isArray(data?.errors) ? data.errors.map((x) => x?.message) : []), data?.message].filter(Boolean).join(' ; ').slice(0, 500);
  const why = res.status === 401 ? ` : jeton refusé ou expiré, à renouveler (${WHERE})` : res.status === 403 ? ` : le jeton n'a pas le droit « ${need} »` : '';
  throw Object.assign(new Error(`Tempo a répondu ${res.status}${why}${detail ? ` : ${detail}` : ''}`), { status: res.status });
}
/** Toutes les pages d'une liste. La page suivante est une adresse donnée par Tempo : suivie seulement si elle reste chez lui. */
async function pages(token, path, need) {
  const out = [];
  let url = `${API}${path}`;
  for (let n = 0; url; n++) {
    // Une liste coupée ferait passer des heures saisies pour manquantes.
    if (n >= PAGES_MAX || !url.startsWith(`${API}/`)) throw new Error('Tempo : liste trop longue ou page suivante inattendue');
    const data = await call(token, url, { need });
    out.push(...(data.results || []));
    url = data.metadata?.next || '';
  }
  return out;
}
const span = (from, to) => `from=${from}&to=${to}&limit=${PAGE}`;
/** [{ date, requiredSeconds, type }] */
export const cloudSchedule = (token, accountId, from, to) => pages(token, `/user-schedule/${encodeURIComponent(accountId)}?${span(from, to)}`, 'Schemes : voir');
/** [{ issue: { id }, startDate, timeSpentSeconds, description }], de ce seul utilisateur. */
export const cloudWorklogs = (token, accountId, from, to) => pages(token, `/worklogs/user/${encodeURIComponent(accountId)}?${span(from, to)}`, 'Worklogs : voir');
export const cloudLog = (token, { accountId, issueId, date, seconds, comment }) => call(token, `${API}/worklogs`, {
  need: 'Worklogs : gérer', body: { authorAccountId: accountId, issueId: Number(issueId), startDate: date, timeSpentSeconds: seconds, ...(comment ? { description: comment } : {}) },
});
