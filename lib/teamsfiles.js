// Fichiers (PDF, Word) partagés dans la conversation ou le canal ouvert dans l'onglet Teams : repérés dans la page,
// téléchargés avec la session SharePoint / OneDrive du navigateur, texte extrait dans Mia (lib/pdf.js, lib/docx.js).
// Lecture seule : rien n'est ouvert ni modifié dans Teams.
import { pdfToText } from './pdf.js';
import { docxToText } from './docx.js';
import { inHiddenTab } from './websearch.js';

const TEAMS_URL = /^https:\/\/(teams\.(microsoft|live)\.com|teams\.cloud\.microsoft)\//;
const SIZE_MAX = 25 * 1024 * 1024;

/**
 * Exécutée dans chaque cadre de l'onglet Teams (autonome) : fichiers .pdf / .docx du panneau des messages
 * (à défaut, de la page), avec leur adresse quand la page l'expose (lien, ou attribut de la carte du fichier).
 */
function scanFiles() {
  const NAME = /[^\\/:*?"<>|\n]{1,180}?\.(pdf|docx)(?![a-z0-9])/i;
  const TEAMS = /(^|\.)teams\.(microsoft|live)\.com$|(^|\.)teams\.cloud\.microsoft$/;
  const root = document.querySelector('[data-tid="message-pane-list-viewport"], [role="log"]') || document.body;
  if (!root) return [];
  const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const fileUrl = (href) => {
    let u; try { u = new URL(href); } catch { return false; }
    return /^https?:$/.test(u.protocol) && !TEAMS.test(u.hostname)
      && (/sharepoint(-df)?\.com$|onedrive\.live\.com$|1drv\.ms$/.test(u.hostname) || /\.(pdf|docx)$/i.test(dec(u.pathname)));
  };
  const urlsIn = (el) => {
    const out = [];
    for (const at of el.attributes || []) for (const m of String(at.value).matchAll(/https?:\/\/[^\s"'<>]+/g)) out.push(m[0]);
    if (el.href) out.push(el.href);
    return out.filter(fileUrl);
  };
  const files = new Map();
  const add = (name, url) => {
    const key = name.trim().toLowerCase();
    const prev = files.get(key);
    if (!prev) files.set(key, { name: name.trim(), url: url || '' });
    else if (!prev.url && url) prev.url = url;
  };
  // 1. Liens directs vers un fichier.
  for (const a of root.querySelectorAll('a[href]')) {
    if (!fileUrl(a.href)) continue;
    const label = `${a.getAttribute('title') || ''} ${a.getAttribute('aria-label') || ''} ${a.innerText || ''}`;
    const name = (label.match(NAME) || dec(new URL(a.href).pathname).match(NAME) || dec(a.href).match(NAME) || [])[0];
    if (name) add(name.replace(/^.*[/\\]/, ''), a.href);
  }
  // 2. Cartes de fichier : élément qui nomme le fichier ; adresse cherchée dans ses attributs, ceux de ses ancêtres
  // proches, puis leurs liens (en préférant une adresse qui contient le nom du fichier).
  for (const el of root.querySelectorAll('[title], [aria-label], [data-tid]')) {
    const label = `${el.getAttribute('title') || ''} ${el.getAttribute('aria-label') || ''}`;
    let name = (label.match(NAME) || [])[0];
    if (!name) continue;
    name = name.replace(/^.*(?:\s{2,}|[,;:|]\s*)/, '').trim();
    const urls = [];
    // Remonte jusqu'aux limites de la carte : un ancêtre qui nomme un autre fichier est le message ou la liste.
    const others = (n) => [...`${n.innerText || ''} ${n.getAttribute?.('title') || ''}`.matchAll(new RegExp(NAME.source, 'gi'))]
      .some((m) => !m[0].toLowerCase().endsWith(name.toLowerCase()) && !name.toLowerCase().endsWith(m[0].trim().toLowerCase()));
    for (let n = el, d = 0; n && n !== root && d < 5 && !(d && others(n)); n = n.parentElement, d++) {
      urls.push(...urlsIn(n));
      for (const a of n.querySelectorAll('a[href]')) urls.push(...urlsIn(a));
    }
    const base = name.toLowerCase().replace(/\.(pdf|docx)$/i, '');
    const url = urls.find((u) => dec(u).toLowerCase().includes(base)) || urls[0] || '';
    add(name, url);
  }
  return [...files.values()];
}

/** Onglet Teams à lire : celui donné, sinon celui affiché (à côté de Mia), sinon le dernier consulté. */
async function teamsTab(tabId) {
  if (tabId != null) return chrome.tabs.get(Number(tabId));
  const tabs = (await chrome.tabs.query({})).filter((t) => TEAMS_URL.test(t.url || ''));
  return tabs.sort((a, b) => (b.active - a.active) || ((b.lastAccessed || 0) - (a.lastAccessed || 0)))[0] || null;
}

/** Fichiers PDF / Word de la conversation ouverte dans l'onglet Teams. */
export async function listTeamsFiles({ tabId } = {}) {
  const tab = await teamsTab(tabId).catch(() => null);
  if (!tab) return { error: "Aucun onglet Teams ouvert : demande à l'utilisateur d'ouvrir la conversation dans Teams, dans un onglet." };
  let frames;
  try {
    frames = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: scanFiles });
  } catch (e) {
    return { error: `Lecture de Teams impossible (${e.message}).` };
  }
  const files = new Map();
  for (const f of frames || []) {
    for (const x of Array.isArray(f.result) ? f.result : []) {
      const key = x.name.toLowerCase();
      if (!files.has(key) || (!files.get(key).url && x.url)) files.set(key, x);
    }
  }
  return { tab, title: tab.title, url: tab.url, files: [...files.values()] };
}

/** Adresses de téléchargement à essayer pour un lien SharePoint / OneDrive, la plus directe d'abord. */
export function downloadUrls(url) {
  let u; try { u = new URL(url); } catch { return []; }
  const out = [];
  if (/sharepoint(-df)?\.com$/.test(u.hostname)) {
    let path = u.pathname; try { path = decodeURIComponent(path); } catch { /* adresse déjà décodée */ }
    if (/\/:[a-z]:\//i.test(u.pathname)) { const d = new URL(u); d.searchParams.set('download', '1'); out.push(d.href); }
    const id = (u.searchParams.get('sourcedoc') || u.searchParams.get('UniqueId') || '').replace(/[{}]/g, '');
    const site = u.pathname.split('/_layouts/')[0];
    if (id && u.pathname.includes('/_layouts/')) out.push(`${u.origin}${site}/_layouts/15/download.aspx?UniqueId=${encodeURIComponent(id)}`);
    if (/\.(pdf|docx)$/i.test(path) && !u.pathname.includes('/_layouts/')) out.push(`${u.origin}/_layouts/15/download.aspx?SourceUrl=${encodeURIComponent(path)}`);
  } else if (/onedrive\.live\.com$|1drv\.ms$/.test(u.hostname)) {
    const d = new URL(u); d.searchParams.set('download', '1'); out.push(d.href);
  }
  out.push(u.href);
  return [...new Set(out)];
}

const kindOf = (bytes) => (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 ? 'pdf'
  : bytes[0] === 0x50 && bytes[1] === 0x4b ? 'zip' : '');

/** Exécutée dans l'onglet SharePoint (session et SSO de la page) : télécharge et renvoie le fichier en base64. */
async function fetchInPage(urls, max) {
  for (const url of urls) {
    try {
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) continue;
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length > max) return { error: 'fichier trop lourd' };
      const head = String.fromCharCode(...buf.subarray(0, 4));
      if (head !== '%PDF' && !head.startsWith('PK')) continue;
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return { data: btoa(s) };
    } catch { /* adresse suivante */ }
  }
  return { error: 'téléchargement refusé' };
}

/** Octets du fichier : d'abord avec les cookies du navigateur, sinon depuis un onglet SharePoint en arrière-plan (SSO). */
export async function downloadFile(url) {
  const urls = downloadUrls(url);
  if (!urls.length) throw new Error('adresse invalide');
  for (const u of urls) {
    try {
      const res = await fetch(u, { credentials: 'include' });
      if (!res.ok) continue;
      if (Number(res.headers.get('content-length')) > SIZE_MAX) throw new Error('fichier trop lourd (plus de 25 Mo)');
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (kindOf(bytes)) return bytes;
    } catch (e) {
      if (/trop lourd/.test(e.message)) throw e;
    }
  }
  // Session SharePoint absente des cookies (connexion unique à rejouer) : une page du site s'en charge. Sur SharePoint,
  // la racine du site plutôt que le fichier, qu'un PDF ne s'ouvre pas dans la visionneuse de Chrome (non scriptable).
  const u = new URL(url);
  const entry = /sharepoint(-df)?\.com$/.test(u.hostname) ? `${u.origin}/` : url;
  const r = await inHiddenTab({ url: entry }, async (tab) => {
    if (!/^https?:/.test(tab.url || '')) return { error: 'page inaccessible' };
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: fetchInPage, args: [urls, SIZE_MAX] });
    return result || { error: 'aucune réponse' };
  }).catch((e) => ({ error: e.message }));
  if (r.error) throw new Error(`${r.error} : ouvre le fichier une fois dans Teams ou SharePoint (session connectée), puis réessaie`);
  return Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
}

/** Texte d'un fichier PDF ou Word téléchargé. */
export async function fileText(name, bytes) {
  const kind = kindOf(bytes);
  if (kind === 'pdf') return pdfToText(bytes);
  if (kind === 'zip' && /\.docx$/i.test(name)) return docxToText(new Blob([bytes]));
  throw new Error('format non pris en charge (PDF ou Word .docx seulement)');
}
