// Recherche web façon Dia : la recherche est lancée avec le moteur choisi dans les réglages (« Recherche web » de la
// barre de recherche), dans un onglet en arrière-plan ; Mia en lit les résultats (ou une page), puis le referme.
// Aucune clé d'API : c'est le navigateur de l'utilisateur qui cherche, comme s'il tapait la requête.
import { getTabContext } from './context.js';
import { searchUrl } from './favorites.js';

const LOAD_MAX = 15000;

/** Liens de la page de résultats (injecté) : titre et adresse, hors moteur lui-même et liens de navigation. */
function resultLinks(max) {
  const ENGINE_HOST = /(^|\.)(google|gstatic|bing|duckduckgo|qwant|ecosia|brave)\.[a-z.]+$/;
  const host = location.hostname.replace(/^www\./, '');
  const seen = new Set();
  const out = [];
  // Attribut relatif compris (Google servi à Firefox : href="/goto?url=…") : a.href en donne l'adresse complète.
  for (const a of document.querySelectorAll('a[href]')) {
    let u;
    try { u = new URL(a.href); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    // Lien de redirection du moteur (Google /url?q=, DuckDuckGo uddg=) : l'adresse réelle.
    const real = u.searchParams.get('q') || u.searchParams.get('uddg') || u.searchParams.get('url');
    if (real && /^https?:/.test(real)) { try { u = new URL(real); } catch { continue; } }
    // Google servi à Firefox : liens opaques /goto?url=<code>, sans l'adresse réelle. Gardés tels quels (web_read
    // suit la redirection), avec le domaine affiché sous le titre.
    const opaque = /(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/goto' && u.searchParams.has('url');
    const h = u.hostname.replace(/^www\./, '');
    if (!opaque && (!h || h === host || h.endsWith(`.${host}`) || ENGINE_HOST.test(h))) continue;
    let title = (a.querySelector('h3, h2')?.innerText || a.innerText || '').replace(/\s+/g, ' ').trim();
    if (opaque) {
      if (!a.querySelector('h3')) continue; // liens secondaires (« Plus de résultats »…) : seul le titre du résultat
      const site = a.closest('[data-hveid], [data-ved]')?.querySelector('cite')?.innerText.split(/\s›/)[0].trim();
      if (/^https?:\/\//.test(site || '')) title += ` (${site})`;
    }
    const key = opaque ? u.href : u.origin + u.pathname;
    if (title.length < 4 || seen.has(key)) continue;
    seen.add(key);
    out.push({ title: title.slice(0, 160), url: u.href.slice(0, 500) });
    if (out.length >= max) break;
  }
  return out;
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Attend le chargement de l'onglet (au plus 15 s), puis un court délai pour les pages qui s'affichent en script. */
async function loaded(tabId, from = '') {
  const t0 = Date.now();
  while (Date.now() - t0 < LOAD_MAX) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return null;
    if (tab.status === 'complete' && /^https?:/.test(tab.url || '') && tab.url !== from) { await pause(800); return chrome.tabs.get(tabId).catch(() => null); }
    await pause(300);
  }
  return chrome.tabs.get(tabId).catch(() => null);
}

/** Ouvre `url` (ou lance `query` avec le moteur de Chrome) dans un onglet en arrière-plan, appelle `read`, referme. */
export async function inHiddenTab({ url, query }, read) {
  const tab = await chrome.tabs.create({ url: url || 'about:blank', active: false });
  try {
    if (!url) await chrome.search.query({ text: query, tabId: tab.id });
    const ready = await loaded(tab.id, url ? '' : 'about:blank');
    if (!ready) throw new Error('onglet fermé pendant le chargement');
    return await read(ready);
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

/** Page anti-robot ou de consentement : le moteur n'a pas montré ses résultats. */
const blocked = (ctx) => /consent\.|\/sorry\/|captcha/i.test(ctx.url) || /unusual traffic|trafic inhabituel|not a robot|pas un robot|avant d.accéder à google|before you continue/i.test((ctx.text || '').slice(0, 1500));

/** Résultats d'une recherche web : liste de liens et texte de la page de résultats (extraits). */
export async function webSearch(query, settings, { maxChars = 6000 } = {}) {
  const q = String(query || '').trim();
  if (!q) return 'Requête vide.';
  return inHiddenTab({ url: searchUrl(q, settings), query: q }, async (tab) => {
    const ctx = await getTabContext(tab, maxChars).catch((e) => ({ error: e.message }));
    if (ctx.error) return `Recherche impossible : ${ctx.error}`;
    if (blocked(ctx)) return `Le moteur de recherche (${new URL(tab.url).hostname}) demande une vérification ou un consentement : résultats indisponibles. L'utilisateur peut ouvrir ${tab.url} une fois pour l'accepter, ou choisir un autre moteur dans les réglages (Personnalisation → Recherche web).`;
    const [{ result: links = [] } = {}] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: resultLinks, args: [12] }).catch(() => []);
    return [`Recherche web « ${q} » (${tab.url}) :`,
      links.length ? links.map((l, i) => `${i + 1}. ${l.title} — ${l.url}`).join('\n') : 'Aucun lien de résultat reconnu.',
      `\nTexte de la page de résultats (extraits) :\n${ctx.text || ''}`,
      '\nLis les pages utiles avec web_read avant de répondre ; cite-les en liens.'].join('\n');
  });
}

/** Texte d'une page web (https), lue dans un onglet en arrière-plan. `onRead` reçoit la page lue { title, url, text }. */
export async function webRead(url, { maxChars = 15000, onRead } = {}) {
  const u = /^https?:\/\//i.test(url || '') ? url : `https://${url || ''}`;
  try { new URL(u); } catch { return 'Adresse invalide.'; }
  return inHiddenTab({ url: u }, async (tab) => {
    const ctx = await getTabContext(tab, maxChars).catch((e) => ({ error: e.message }));
    if (ctx.error) return `Page illisible : ${ctx.error}`;
    onRead?.({ title: ctx.title || ctx.url, url: ctx.url, text: ctx.text });
    return `Page « ${ctx.title} » (${ctx.url})${ctx.truncated ? ' — tronquée' : ''} :\n${ctx.text || '(vide)'}`;
  });
}
