// Extraction du contexte : contenu des onglets, transcriptions YouTube, historique.

import { ensureWorkTab, showTab } from './worktabs.js';

const PAGE_MAX = 40000;
const TOTAL_MAX = 150000;

// Exécutée dans la page (monde isolé) : doit rester autonome.
function extractPage(maxChars) {
  const pick = () => {
    const candidates = [...document.querySelectorAll('article, main, [role="main"]')];
    let best = null;
    for (const el of candidates) {
      const len = (el.innerText || '').length;
      if (!best || len > best.len) best = { el, len };
    }
    const bodyText = document.body?.innerText || '';
    // Application web (messagerie, Teams…) : la liste des mails ou des conversations est hors de la zone
    // « principale ». Tant que la page tient dans le budget, on la lit en entier.
    if (bodyText.length <= maxChars && !(best && best.len > bodyText.length * 0.6)) return bodyText;
    // On ne garde la zone « principale » que si elle représente une part réelle de la page.
    if (best && best.len > 800 && best.len > bodyText.length * 0.3) return best.el.innerText;
    return bodyText;
  };
  const text = pick().replace(/\n{3,}/g, '\n\n').trim();
  // Liens de la page, pour que chaque élément repéré puisse être cité avec son adresse.
  const links = []; const known = new Set();
  for (const a of document.querySelectorAll('a[href]')) {
    const label = (a.innerText || a.getAttribute('aria-label') || a.title || '').replace(/\s+/g, ' ').trim().slice(0, 90);
    if (!label || !/^https?:/.test(a.href) || a.href.split('#')[0] === location.href.split('#')[0] || known.has(a.href)) continue;
    known.add(a.href); links.push(`${label} → ${a.href.slice(0, 300)}`);
    if (links.length >= 60) break;
  }
  // Teams : lien direct vers chaque message affiché, quand la page expose l'identifiant de la conversation.
  if (/teams\.(microsoft|cloud|live)/.test(location.hostname)) {
    const scope = document.querySelector('[aria-selected="true"], [aria-current="true"]')?.outerHTML || '';
    const thread = (location.href.match(/19:[\w.-]+@[\w.]+/) || scope.match(/19:[\w.-]+@[\w.]+/) || [])[0];
    if (thread) {
      for (const m of [...document.querySelectorAll('[data-mid]')].slice(-40)) {
        const id = m.getAttribute('data-mid'); const label = (m.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 90);
        if (/^\d{10,}$/.test(id) && label) links.push(`Message « ${label} » → ${location.origin}/l/message/${thread}/${id}?context=${encodeURIComponent('{"contextType":"chat"}')}`);
      }
    }
  }
  return {
    title: document.title,
    url: location.href,
    links,
    description: document.querySelector('meta[name="description"]')?.content || '',
    text: text.slice(0, maxChars),
    truncated: text.length > maxChars,
  };
}

/**
 * Exécutée dans la page : lance la recherche intégrée de l'application web (Outlook, Teams, SharePoint, intranet…)
 * comme le ferait l'utilisateur, puis renvoie ce qui s'affiche. Doit rester autonome.
 */
async function searchInPage(query, maxChars) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const seen = (el) => el.getClientRects().length > 0 && !el.disabled && !el.readOnly;
  const fields = [...document.querySelectorAll([
    '#topSearchInput', '#ms-searchux-input', // Outlook, Teams
    'input[type="search"]', '[role="search"] input', 'input[role="searchbox"]', 'input[role="combobox"][aria-label*="cherch" i]', 'input[role="combobox"][aria-label*="search" i]',
    'input[aria-label*="cherch" i]', 'input[placeholder*="cherch" i]', 'input[aria-label*="search" i]', 'input[placeholder*="search" i]', 'input[name="q"]',
  ].join(','))].filter((el) => el instanceof HTMLInputElement && seen(el));
  if (!fields.length) return { error: "Champ de recherche introuvable dans cette page." };
  const input = fields[0];
  const before = document.body.innerText;
  input.focus();
  // Les applications React ignorent une valeur posée directement : on passe par le mutateur natif et un événement de saisie.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, query);
  input.dispatchEvent(new InputEvent('input', { bubbles: true, data: query, inputType: 'insertText' }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(250);
  let handled = false;
  for (const type of ['keydown', 'keypress', 'keyup']) {
    const ev = new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true });
    if (!input.dispatchEvent(ev)) handled = true;
  }
  if (!handled && input.form) { try { input.form.requestSubmit(); } catch { /* formulaire sans envoi */ } }
  // On attend que l'affichage change, puis qu'il se stabilise.
  let last = before; let stable = 0; let changed = false;
  for (let i = 0; i < 24 && stable < 2; i++) {
    await sleep(500);
    const now = document.body.innerText;
    if (now !== before) changed = true;
    stable = changed && now === last ? stable + 1 : 0;
    last = now;
  }
  if (!changed) return { error: "La recherche n'a rien changé à l'affichage : l'application n'a pas réagi." };
  const text = last.replace(/\n{3,}/g, '\n\n').trim();
  return { title: document.title, url: location.href, text: text.slice(0, maxChars), truncated: text.length > maxChars };
}

/**
 * Exécutée dans l'onglet Teams : ouvre le fil « Activité », y active le filtre « @Mentions » (et « Non lu »
 * si demandé), puis renvoie les éléments affichés. Aucun élément n'est ouvert : rien n'est marqué comme lu.
 */
async function teamsActivity(unreadOnly, maxChars) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const seen = (el) => el.getClientRects().length > 0;
  const label = (el) => `${el.getAttribute('aria-label') || ''} ${el.innerText || ''}`.replace(/\s+/g, ' ').trim();
  const clickables = () => [...document.querySelectorAll('button, [role="button"], [role="tab"], [role="menuitemcheckbox"], [role="checkbox"], [role="option"]')].filter(seen);
  const until = async (test, tries = 16) => { for (let i = 0; i < tries; i++) { const v = test(); if (v) return v; await sleep(400); } return null; };
  // 1. Le fil Activité (bouton de la barre d'applications ; son identifiant est celui de l'application Activité).
  const findNav = () => document.querySelector('[id*="14d6962d-6eeb-4f48-8890-de55454bb136"]')
    || clickables().find((b) => /^(activité|activity)\b/i.test(label(b)) && b.getBoundingClientRect().left < 120);
  const nav = await until(findNav, 5);
  if (!nav) return { error: "Bouton « Activité » introuvable dans cet onglet Teams." };
  (nav.closest('button, [role="button"], [role="tab"]') || nav).click();
  // 2. Les filtres.
  const chip = (re) => clickables().find((b) => re.test((b.innerText || b.getAttribute('aria-label') || '').trim()));
  const state = (el) => { for (const a of ['aria-pressed', 'aria-checked', 'aria-selected']) { const v = el.getAttribute(a); if (v === 'true') return true; if (v === 'false') return false; } return null; };
  const set = async (re, wanted) => {
    const el = await until(() => chip(re), 12);
    if (!el) return 'introuvable';
    const now = state(el);
    // État illisible : on ne clique pas, pour ne pas désactiver un filtre déjà actif.
    if (now === null) return 'état inconnu, laissé tel quel';
    if (now !== wanted) { el.click(); await sleep(500); }
    return wanted ? 'actif' : 'inactif';
  };
  const mentions = await set(/^@\s?mentions?$/i, true);
  const unread = await set(/^(non lu|unread)/i, !!unreadOnly);
  // 3. Lecture, une fois l'affichage stabilisé.
  const pane = () => {
    const head = [...document.querySelectorAll('h1, h2, [role="heading"]')].find((h) => seen(h) && /^(activité|activity)$/i.test((h.innerText || '').trim()));
    let el = head;
    // On remonte jusqu'au panneau qui contient le titre et la liste, sans prendre toute l'application.
    while (el?.parentElement && el.parentElement !== document.body && el.parentElement.getBoundingClientRect().width < window.innerWidth * 0.6) el = el.parentElement;
    return el && el !== head ? el : null;
  };
  let last = ''; let stable = 0; let box = null;
  for (let i = 0; i < 16 && stable < 2; i++) {
    await sleep(500);
    box = pane();
    const now = (box || document.body).innerText;
    stable = now === last ? stable + 1 : 0;
    last = now;
  }
  const items = box ? [...box.querySelectorAll('[role="listitem"], [role="treeitem"], [role="option"], [role="row"], li')].filter(seen)
    .map((el) => { const full = el.getAttribute('aria-label') || ''; const shown = (el.innerText || '').replace(/\s*\n\s*/g, ' | ').trim(); return full.length > shown.length ? full : shown; })
    .filter((t, i, all) => t.length > 8 && all.indexOf(t) === i) : [];
  const text = (items.length ? items.map((t) => `- ${t}`).join('\n') : last.replace(/\n{3,}/g, '\n\n').trim()).slice(0, maxChars);
  return { title: document.title, url: location.href, mentions, unread, count: items.length, scoped: !!box, text };
}

/** Fil « Activité » de l'onglet Teams ouvert, filtré sur les mentions. */
export async function readTeamsActivity({ unreadOnly = false, maxChars = 12000, tabId } = {}) {
  const tabs = tabId != null ? [await chrome.tabs.get(tabId)] : (await chrome.tabs.query({})).filter((t) => /^https:\/\/(teams\.(microsoft|live)\.com|teams\.cloud\.microsoft)\//.test(t.url || ''));
  if (!tabs.length) return { error: "Aucun onglet Teams ouvert : demande à l'utilisateur d'ouvrir Teams dans un onglet." };
  const tab = tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: teamsActivity, args: [unreadOnly, maxChars] });
    return result || { error: 'Aucune réponse de la page Teams.' };
  } catch (e) {
    return { error: `Lecture de Teams impossible (${e.message}).` };
  }
}

/**
 * Exécutée dans l'onglet Teams : ouvre l'application « Conversation », liste les conversations récentes, puis ouvre
 * celles dont le nom contient l'un de `open` et renvoie leurs derniers messages. Ouvrir une conversation la
 * marque comme lue, comme pour l'utilisateur.
 */
async function teamsChats(open, perChat, maxChars) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const seen = (el) => el.getClientRects().length > 0;
  const label = (el) => `${el.getAttribute('aria-label') || ''} ${el.innerText || ''}`.replace(/\s+/g, ' ').trim();
  const until = async (test, tries = 16) => { for (let i = 0; i < tries; i++) { const v = test(); if (v) return v; await sleep(400); } return null; };
  const settle = async (read) => { let last = ''; let stable = 0; for (let i = 0; i < 16 && stable < 2; i++) { await sleep(500); const now = read(); stable = now === last ? stable + 1 : 0; last = now; } return last; };
  const clickables = () => [...document.querySelectorAll('button, [role="button"], [role="tab"]')].filter(seen);
  // 1. L'application Conversation (barre d'applications, identifiant de l'application Chat).
  const findNav = () => document.querySelector('[id*="86fcd49b-61a2-4701-b771-54728cd291fb"]')
    || clickables().find((b) => /^(conversation|chat)s?\b/i.test(label(b)) && b.getBoundingClientRect().left < 120);
  const nav = await until(findNav, 5);
  if (!nav) return { error: "Bouton « Conversation » introuvable dans cet onglet Teams." };
  (nav.closest('button, [role="button"], [role="tab"]') || nav).click();
  // 2. La liste des conversations : éléments de liste du panneau de gauche (hors barre d'applications).
  const items = () => [...document.querySelectorAll('[role="treeitem"], [role="listitem"], [role="option"], li')].filter((el) => {
    if (!seen(el) || el.querySelector('[role="treeitem"], [role="listitem"], [role="option"], li')) return false;
    const r = el.getBoundingClientRect();
    return r.left >= 40 && r.right <= window.innerWidth * 0.5 && (el.innerText || '').trim().length > 2;
  });
  await until(() => items().length, 12);
  await settle(() => items().map((el) => el.innerText).join('|'));
  const text = (el) => { const full = el.getAttribute('aria-label') || ''; const shown = (el.innerText || '').replace(/\s*\n\s*/g, ' | ').trim(); return full.length > shown.length ? full : shown; };
  const list = items().map(text).filter((t, i, all) => all.indexOf(t) === i);
  // 3. Conversations demandées : clic, puis lecture du panneau des messages (à droite de la liste).
  const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const chats = [];
  for (const name of open) {
    // Le nom en tête de ligne d'abord : ailleurs, ce peut être l'auteur du dernier message d'un groupe.
    const el = items().find((x) => fold((x.innerText || '').trim()).startsWith(fold(name))) || items().find((x) => fold(text(x)).includes(fold(name)));
    if (!el) { chats.push({ name, error: 'conversation introuvable dans la liste' }); continue; }
    const edge = el.getBoundingClientRect().right;
    const pane = () => document.querySelector('[data-tid="message-pane-list-viewport"], [role="log"]')
      || [...document.querySelectorAll('[role="main"], main')].find((m) => seen(m) && m.getBoundingClientRect().left >= edge - 4)
      || [...document.querySelectorAll('div')].filter((d) => seen(d) && d.getBoundingClientRect().left >= edge - 4 && d.getBoundingClientRect().width > window.innerWidth * 0.3)
        .sort((a, b) => (b.innerText || '').length - (a.innerText || '').length)[0];
    const paneText = () => (pane()?.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
    const before = paneText();
    // Cible du clic : le lien ou le bouton « titre » de la ligne, jamais un bouton d'options (« ... », « Plus »,
    // épingler, masquer) qui ouvrirait un menu au lieu de la conversation.
    const menuLike = /option|plus|more|menu|épingl|pin|mask|hide|fermer|close|muet|mute/i;
    const target = [...el.querySelectorAll('a, button, [role="button"], [role="link"]')].find((b) => !menuLike.test(b.getAttribute('aria-label') || b.title || b.innerText || '')) || el;
    const press = (node) => {
      const r = node.getBoundingClientRect(); const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
      for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) node.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, o));
    };
    const opened = () => { const now = paneText(); return el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current') === 'true' || (now && now !== before) ? now : ''; };
    el.scrollIntoView?.({ block: 'nearest' });
    let body = '';
    // Plusieurs tentatives : clic simple, séquence complète d'événements sur la cible, puis sur la ligne, enfin Entrée.
    for (const attempt of [() => target.click(), () => press(target), () => press(el), () => { el.focus?.(); for (const t of ['keydown', 'keyup']) el.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true })); }]) {
      attempt();
      if (await until(opened, 6)) { body = await settle(paneText); break; }
    }
    if (!body) { chats.push({ name, error: "la conversation ne s'est pas ouverte (liste visible, panneau des messages absent) : relis l'onglet avec read_tab ou cherche par nom avec search_tab" }); continue; }
    chats.push({ name: text(el).split(' | ')[0], text: body.slice(-perChat) });
  }
  return { title: document.title, url: location.href, count: list.length, list: list.join('\n').slice(0, maxChars), chats };
}

/** Conversations Teams de l'onglet ouvert : liste, et messages de celles à ouvrir (noms, ou parties de noms). */
export async function readTeamsChats({ open = [], perChat = 4000, maxChars = 8000, tabId } = {}) {
  return runInWorkTab(TEAMS_URL, 'Teams', teamsChats, [open.slice(0, 8), perChat, maxChars], tabId);
}

/**
 * Exécutée dans l'onglet Outlook : affiche la boîte de réception et renvoie les mails listés (expéditeur, objet,
 * date, aperçu, non lu, drapeau), onglets Prioritaire et Autres compris. Aucun mail n'est ouvert : rien n'est
 * marqué comme lu. L'onglet Prioritaire / Autres affiché au départ est rétabli.
 */
async function outlookInbox(max, maxChars) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const seen = (el) => el.getClientRects().length > 0;
  const name = (el) => `${el.getAttribute('title') || ''} ${el.getAttribute('aria-label') || ''} ${el.innerText || ''}`.replace(/\s+/g, ' ').trim();
  const until = async (test, tries = 16) => { for (let i = 0; i < tries; i++) { const v = test(); if (v) return v; await sleep(400); } return null; };
  const settle = async (read) => { let last = ''; let stable = 0; for (let i = 0; i < 16 && stable < 2; i++) { await sleep(500); const now = read(); stable = now === last ? stable + 1 : 0; last = now; } return last; };
  // 1. Le dossier Boîte de réception (volet des dossiers).
  const folder = await until(() => [...document.querySelectorAll('[role="treeitem"], [role="link"], a, button')].filter(seen)
    .find((el) => /^(boîte de réception|boite de reception|inbox)\b/i.test(name(el)) || /^(boîte de réception|inbox)\b/i.test((el.innerText || '').trim())), 8);
  if (folder) folder.click();
  else if (!/\/mail\/(0\/)?(inbox)?/i.test(location.pathname)) return { error: "Dossier « Boîte de réception » introuvable dans cet onglet Outlook." };
  // 2. Les mails de la liste, en la faisant défiler (liste virtualisée).
  const options = () => [...document.querySelectorAll('[role="listbox"] [role="option"], [role="grid"] [role="row"]')].filter(seen);
  const read = async () => {
    await until(() => options().length, 12);
    await settle(() => options().map((o) => o.innerText).join('|'));
    const got = new Map();
    const list = document.querySelector('[role="listbox"], [role="grid"]');
    const scroller = list && (() => { for (let el = list; el; el = el.parentElement) if (el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el; return null; })();
    for (let i = 0; i < 10 && got.size < max; i++) {
      for (const o of options()) {
        const shown = (o.innerText || '').replace(/\s*\n\s*/g, ' | ').trim();
        const full = o.getAttribute('aria-label') || '';
        const t = full.length > shown.length ? full : shown;
        if (t.length > 8) got.set(t, true);
      }
      if (!scroller || scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) break;
      scroller.scrollTop += scroller.clientHeight * 0.9;
      await sleep(600);
    }
    if (scroller) scroller.scrollTop = 0;
    return [...got.keys()].slice(0, max);
  };
  // 3. Prioritaire et Autres, s'ils existent.
  const pivots = () => [...document.querySelectorAll('[role="tab"], button[role="radio"], [role="radio"]')].filter(seen);
  const pivot = (re) => pivots().find((p) => re.test((p.innerText || p.getAttribute('aria-label') || '').trim()));
  const selected = (p) => p.getAttribute('aria-selected') === 'true' || p.getAttribute('aria-checked') === 'true';
  const focused = pivot(/^(prioritaire|focused)$/i); const other = pivot(/^(autres?|other)$/i);
  const sections = [];
  if (focused && other) {
    const back = selected(other) ? other : focused;
    for (const [label, p] of [['Prioritaire', focused], ['Autres', other]]) {
      if (!selected(p)) { p.click(); await sleep(600); }
      sections.push([label, await read()]);
    }
    if (!selected(back)) back.click();
  } else sections.push(['', await read()]);
  const count = sections.reduce((n, [, l]) => n + l.length, 0);
  const text = sections.map(([label, l]) => `${label ? `${label} :\n` : ''}${l.length ? l.map((t) => `- ${t}`).join('\n') : '(aucun mail listé)'}`).join('\n\n');
  return { title: document.title, url: location.href, count, text: text.slice(0, maxChars) };
}

/** Boîte de réception de l'onglet Outlook ouvert. */
export async function readOutlookInbox({ max = 60, maxChars = 15000, tabId } = {}) {
  return runInWorkTab(OUTLOOK_URL, 'Outlook', outlookInbox, [max, maxChars], tabId);
}

const TEAMS_URL = /^https:\/\/(teams\.(microsoft|live)\.com|teams\.cloud\.microsoft)\//;
const OUTLOOK_URL = /^https:\/\/(outlook\.(office|office365|live)\.com|outlook\.cloud\.microsoft)\//;
async function runInWorkTab(match, app, func, args, tabId) {
  const tabs = tabId != null ? [await chrome.tabs.get(tabId)] : (await chrome.tabs.query({})).filter((t) => match.test(t.url || ''));
  let tab = tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
  if (!tab) {
    // Pas d'onglet : Mia en ouvre un (refermé en fin de tâche), sauf si l'utilisateur l'a désactivé (réglage todoTabs).
    const { getSettings } = await import('./storage.js');
    if ((await getSettings().catch(() => ({}))).todoTabs === false) return { error: `Aucun onglet ${app} ouvert : demande à l'utilisateur d'ouvrir ${app} dans un onglet.` };
    const r = await ensureWorkTab(app === 'Teams' ? 'teams' : 'outlook').catch(() => null);
    if (r?.login) {
      await showTab(r.tabId);
      return { error: `${app} demande une connexion : j'ai affiché son onglet. Dis à l'utilisateur de s'y connecter, puis rappelle l'outil quand il confirme. Ne retente pas avant.` };
    }
    if (!r?.tab) return { error: `${app} n'a pas pu être ouvert dans un onglet.` };
    tab = r.tab;
  }
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args });
    return result || { error: `Aucune réponse de la page ${app}.` };
  } catch (e) {
    return { error: `Lecture de ${app} impossible (${e.message}).` };
  }
}

/** Lance la recherche de l'application affichée dans un onglet et renvoie les résultats visibles. */
export async function searchInTab(tab, query, maxChars = 15000) {
  if (!/^https?:/.test(tab.url || '')) return { error: 'Page non lisible par une extension (page interne du navigateur).' };
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: searchInPage, args: [query, maxChars] });
    return result || { error: 'Aucune réponse de la page.' };
  } catch (e) {
    return { error: `Recherche impossible dans cet onglet (${e.message}).` };
  }
}

// Exécutée dans le monde principal de YouTube pour lire la réponse du lecteur.
async function extractYouTubeTranscript() {
  try {
    const player = document.getElementById('movie_player');
    const pr = player?.getPlayerResponse?.() || window.ytInitialPlayerResponse;
    const tracks = pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!tracks?.length) return null;
    const lang = navigator.language.slice(0, 2);
    const track = tracks.find((t) => t.languageCode === lang && t.kind !== 'asr')
      || tracks.find((t) => t.languageCode === lang)
      || tracks.find((t) => t.kind !== 'asr')
      || tracks[0];
    const res = await fetch(`${track.baseUrl}&fmt=json3`);
    if (!res.ok) return null;
    const json = await res.json();
    const out = [];
    let bucket = -1;
    for (const ev of json.events || []) {
      if (!ev.segs) continue;
      const line = ev.segs.map((s) => s.utf8).join('').replace(/\s+/g, ' ').trim();
      if (!line) continue;
      const b = Math.floor((ev.tStartMs || 0) / 30000);
      if (b !== bucket) {
        bucket = b;
        const sec = b * 30;
        out.push(`\n[${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}]`);
      }
      out.push(line);
    }
    const text = out.join(' ').trim();
    return text ? { text, lang: track.languageCode } : null;
  } catch {
    return null;
  }
}

export async function getTabContext(tab, maxChars = PAGE_MAX) {
  const base = { tabId: tab.id, title: tab.title || '', url: tab.url || '' };
  if (!/^https?:|^file:/.test(tab.url || '')) {
    return { ...base, error: 'Page non lisible par une extension (page interne du navigateur).' };
  }
  try {
    // Teams, SharePoint et certains webmails affichent leur contenu dans des cadres : on les lit aussi.
    const frames = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true }, func: extractPage, args: [maxChars],
    });
    const result = frames.find((f) => f.frameId === 0)?.result || frames[0]?.result;
    if (!result) throw new Error('page vide');
    const inner = frames.filter((f) => f.frameId !== 0 && (f.result?.text || '').length > 200 && !result.text.includes(f.result.text.slice(0, 120)))
      .map((f) => f.result.text);
    if (inner.length) {
      const text = [result.text, ...inner].filter(Boolean).join('\n\n');
      result.truncated ||= text.length > maxChars;
      result.text = text.slice(0, maxChars);
    }
    const ctx = { ...base, ...result };
    if (/(^|\.)youtube\.com$/.test(new URL(tab.url).hostname) && /[?&]v=/.test(tab.url)) {
      const [{ result: tr }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id }, world: 'MAIN', func: extractYouTubeTranscript,
      }).catch(() => [{ result: null }]);
      if (tr) ctx.transcript = tr.text.slice(0, maxChars);
    }
    return ctx;
  } catch (e) {
    return { ...base, error: `Contenu inaccessible (${e.message}).` };
  }
}

export async function getHistoryContext({ days = 7, max = 300 } = {}) {
  const items = await chrome.history.search({
    text: '', startTime: Date.now() - days * 86400000, maxResults: max,
  });
  const fmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' });
  return items
    .sort((a, b) => b.lastVisitTime - a.lastVisitTime)
    .map((i) => `${fmt.format(i.lastVisitTime)} | ${(i.title || '').slice(0, 120)} | ${i.url.slice(0, 200)}`)
    .join('\n');
}

const attr = (s) => String(s || '').replace(/"/g, "'").replace(/\s+/g, ' ').slice(0, 300);

// Balises de Mia écrites dans une page ou un fichier : rendues inertes, pour qu'un texte lu ne puisse pas se faire passer pour la suite du message.
const inert = (text) => String(text ?? '').replace(/<(?=\/?(?:onglet|fichier|selection|historique|consignes|conversation_precedente)\b)/gi, '‹');

/** Sérialise les contextes en blocs balisés, placés avant la demande de l'utilisateur. */
export function renderContextBlocks({ tabs = [], selection = '', history = '', files = [] }) {
  const parts = [];
  for (const t of tabs) {
    const head = `<onglet${t.tabId != null ? ` id="${t.tabId}"` : ''} titre="${attr(t.title)}" url="${attr(t.url)}"${t.active ? ' actif="oui"' : ''}${t.side ? ` vue-scindee="${t.side}"` : ''}>`;
    if (t.error) { parts.push(`${head}\n[${t.error}]\n</onglet>`); continue; }
    let body = t.text || '';
    if (t.transcript) body = `Transcription de la vidéo :\n${t.transcript}\n\nTexte de la page :\n${body.slice(0, 4000)}`;
    if (t.truncated) body += '\n[… contenu tronqué]';
    if (t.links?.length) body += `\n\nLiens de la page (texte → adresse) :\n${t.links.slice(0, 25).join('\n')}`;
    parts.push(`${head}\n${inert(body)}\n</onglet>`);
  }
  if (selection) parts.push(`<selection>\n${inert(selection)}\n</selection>`);
  if (history) parts.push(`<historique format="date | titre | url">\n${inert(history)}\n</historique>`);
  for (const f of files) parts.push(`<fichier nom="${attr(f.name)}">\n${inert(f.text)}\n</fichier>`);
  return parts.join('\n\n');
}

export function perPageBudget(count) {
  return Math.max(4000, Math.min(PAGE_MAX, Math.floor(TOTAL_MAX / Math.max(1, count))));
}
