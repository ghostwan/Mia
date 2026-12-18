// Chiffres d'usage et de production : BigQuery (export Firebase Analytics) et Datadog.
//
// BigQuery passe par l'onglet de la console, sans appel d'API : Mia y dépose la requête,
// l'utilisateur l'exécute lui-même (il voit le volume facturé avant), puis Mia lit le résultat
// affiché. Datadog s'interroge par son API avec des clés en lecture, ou à défaut par l'onglet.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clip = (s, n) => { const t = String(s || ''); return t.length > n ? `${t.slice(0, n)}…` : t; };

// ---------- BigQuery ----------

const WRITES = /\b(insert|update|delete|merge|create|drop|alter|truncate|export|call|grant|revoke|load|declare|set|begin|execute|assert)\b/i;

/** Vérifie qu'une requête ne fait que lire, et la débarrasse de son point-virgule final. */
export function checkSelect(sql) {
  const text = String(sql || '').trim().replace(/;\s*$/, '');
  // Les chaînes et commentaires sont retirés avant de chercher un mot-clé d'écriture.
  const bare = text.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`/g, ' ');
  if (!/^\s*(select|with)\b/i.test(bare)) throw new Error('Seules les requêtes de lecture (SELECT ou WITH) sont acceptées.');
  if (bare.includes(';')) throw new Error('Une seule instruction par requête.');
  const write = WRITES.exec(bare);
  if (write) throw new Error(`Requête refusée : « ${write[1].toUpperCase()} » n'est pas une lecture.`);
  return text;
}

/**
 * Enveloppe la requête pour que son résultat porte un repère reconnaissable. Le repère n'apparaît
 * pas tel quel dans le texte de la requête (il est assemblé par CONCAT) : le voir dans la page
 * signifie donc que le résultat est affiché.
 */
export function withMarker(sql, id) {
  return { marker: `MIA_${id}`, sql: `SELECT CONCAT('MIA', '_', '${id}') AS mia, r.*\nFROM (\n${sql}\n) AS r\nLIMIT 200` };
}

/** Dépose la requête dans l'éditeur de la console (monde de la page). Renvoie vrai si l'éditeur a été rempli. */
function fillEditor(sql) {
  const visible = (node) => !!node && node.getClientRects().length > 0;
  try {
    const editors = (window.monaco?.editor?.getEditors?.() || []).filter((e) => visible(e.getDomNode?.()));
    const editor = editors.find((e) => e.hasTextFocus?.()) || editors[0];
    if (editor) { editor.setValue(sql); editor.focus(); return true; }
    const cm = [...document.querySelectorAll('.CodeMirror')].find(visible)?.CodeMirror;
    if (cm) { cm.setValue(sql); cm.focus(); return true; }
  } catch { /* éditeur inaccessible : on passera par le presse-papiers */ }
  return false;
}

/** Copie la requête et affiche la marche à suivre en haut de la page (monde isolé). */
function showBanner(sql, filled) {
  const mac = /Mac/i.test(navigator.platform);
  const key = (k) => `${mac ? '⌘' : 'Ctrl+'}${k}`;
  let copied = false;
  if (!filled) {
    const area = Object.assign(document.createElement('textarea'), { value: sql });
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.append(area);
    area.select();
    try { copied = document.execCommand('copy'); } catch { /* copie refusée */ }
    area.remove();
  }
  document.getElementById('mia-banner')?.remove();
  const banner = document.createElement('div');
  banner.id = 'mia-banner';
  banner.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#5b3df5;color:#fff;font:600 14px system-ui;padding:10px 16px;border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.3);max-width:80vw';
  banner.textContent = filled
    ? `✦ Mia a préparé la requête : exécutez-la (${key('Entrée')}). Je lis le résultat dès qu'il s'affiche.`
    : copied
      ? `✦ Requête de Mia copiée : cliquez dans l'éditeur, ${key('A')}, ${key('V')}, puis ${key('Entrée')}. Je lis le résultat dès qu'il s'affiche.`
      : "✦ Mia n'a pas pu déposer la requête : copiez-la depuis le panneau de Mia, exécutez-la, je lis le résultat.";
  document.body.append(banner);
  return copied;
}

/** Cherche le repère dans la page et renvoie le tableau de résultats qui le contient (monde isolé). */
function readResult(marker) {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.nodeValue.includes(marker)) continue;
    const grid = node.parentElement.closest('table, [role="grid"], [role="table"], [role="treegrid"]');
    // Une cellule par colonne : les grilles de la console ne sont pas toujours de vrais tableaux.
    const rows = grid ? [...grid.querySelectorAll('tr, [role="row"]')].map((row) => [...row.querySelectorAll('th, td, [role="columnheader"], [role="gridcell"], [role="cell"]')].map((c) => c.innerText.trim().replace(/\s+/g, ' ')).join(' | ')).filter(Boolean) : [];
    if (rows.length) return rows.join('\n').slice(0, 9000);
    const text = document.body.innerText;
    const at = text.indexOf(marker);
    return text.slice(Math.max(0, at - 1500), at + 6000);
  }
  return null;
}

const removeBanner = () => document.getElementById('mia-banner')?.remove();

async function waitLoaded(tabId, timeout = 30000) {
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(300)) {
    if ((await chrome.tabs.get(tabId)).status === 'complete') return;
  }
}

/**
 * Fait exécuter une requête par l'utilisateur dans l'onglet BigQuery et renvoie le résultat lu à l'écran.
 * @returns {Promise<{rows: string, sql: string, filled: boolean}>}
 */
export async function runInBigQueryTab(settings, query, { timeout = 150000, signal } = {}) {
  const { project, console: consoleUrl } = settings.services.bigquery;
  const { marker, sql } = withMarker(checkSelect(query), crypto.randomUUID().slice(0, 8));
  const [previous] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  let [tab] = await chrome.tabs.query({ url: `${consoleUrl}*` });
  if (tab) await chrome.tabs.update(tab.id, { active: true });
  else tab = await chrome.tabs.create({ url: `${consoleUrl}${project ? `?project=${encodeURIComponent(project)}` : ''}`, active: true });
  await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  await waitLoaded(tab.id);

  const target = { tabId: tab.id };
  // L'éditeur met quelques secondes à apparaître sur une console fraîchement ouverte.
  let filled = false;
  for (let i = 0; i < 12 && !filled; i++) {
    [{ result: filled }] = await chrome.scripting.executeScript({ target, world: 'MAIN', func: fillEditor, args: [sql] }).catch(() => [{ result: false }]);
    if (!filled) await sleep(500);
  }
  await chrome.scripting.executeScript({ target, func: showBanner, args: [sql, filled] });

  let rows = null;
  try {
    for (const end = Date.now() + timeout; Date.now() < end && !rows; await sleep(1000)) {
      if (signal?.aborted) throw new DOMException('Interrompu', 'AbortError');
      const frames = await chrome.scripting.executeScript({ target: { ...target, allFrames: true }, func: readResult, args: [marker] }).catch(() => []);
      rows = frames.map((f) => f.result).find(Boolean) || null;
    }
  } finally {
    await chrome.scripting.executeScript({ target, func: removeBanner }).catch(() => {});
    // On rend à l'utilisateur l'onglet qu'il regardait (sa réunion, le plus souvent).
    if (previous && previous.id !== tab.id) await chrome.tabs.update(previous.id, { active: true }).catch(() => {});
  }
  if (!rows) throw new Error(`Aucun résultat n'est apparu dans l'onglet BigQuery en ${Math.round(timeout / 1000)} s : la requête n'a pas été exécutée, ou elle a échoué (l'erreur est affichée dans la console). Requête préparée :\n${sql}`);
  return { rows, sql, filled };
}

// ---------- Datadog ----------

/** « app.datadoghq.eu » -> « https://api.datadoghq.eu » */
export const datadogApi = (site) => `https://${String(site || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^app\./, '').replace(/^(?!api\.)/, 'api.')}`;
export const datadogApp = (site) => `https://${String(site || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')}`;
export const datadogKeys = (settings) => !!(settings.services.datadog.apiKey && settings.services.datadog.appKey);

async function datadog(settings, path, body) {
  const { site, apiKey, appKey } = settings.services.datadog;
  let res;
  try {
    res = await fetch(`${datadogApi(site)}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Accept: 'application/json', 'DD-API-KEY': apiKey, 'DD-APPLICATION-KEY': appKey, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new Error(`Datadog injoignable (${e.message}). Vérifiez le site dans les réglages.`);
  }
  if (!res.ok) {
    const detail = await res.json().then((j) => (j.errors || []).map((x) => (typeof x === 'string' ? x : x.detail || x.title)).join(' ; ')).catch(() => '');
    throw new Error(`Datadog a répondu ${res.status}${res.status === 403 ? ' (clé refusée, ou droit de lecture manquant sur ces données)' : ''}${detail ? ` : ${clip(detail, 400)}` : ''}`);
  }
  return res.json();
}

/** Compte ou agrège des logs ou des événements RUM (sessions, vues, actions, erreurs). */
export async function datadogAggregate(settings, { source = 'logs', query = '', hours = 24, measure = 'count', group_by: groupBy = '' }) {
  // « count », ou « uniques:@usr.id », « avg:@duration », « pc95:@duration »…
  const [aggregation, metric] = measure === 'count' ? ['count'] : measure.split(':').map((s, i) => (i === 0 && s === 'uniques' ? 'cardinality' : s));
  const body = {
    compute: [{ aggregation, ...(metric ? { metric } : {}) }],
    filter: { query, from: `now-${Math.max(1, Math.round(hours))}h`, to: 'now' },
    ...(groupBy ? { group_by: [{ facet: groupBy, limit: 15, sort: { type: 'measure', order: 'desc', aggregation, ...(metric ? { metric } : {}) } }] } : {}),
  };
  const data = await datadog(settings, `/api/v2/${source === 'rum' ? 'rum' : 'logs'}/analytics/aggregate`, body);
  const buckets = data.data?.buckets || [];
  if (!buckets.length) return 'Aucun résultat sur cette période.';
  return buckets.map((b) => `${Object.entries(b.by || {}).map(([k, v]) => `${k}=${v}`).join(', ') || 'total'} : ${Object.values(b.computes || {}).map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : JSON.stringify(v))).join(', ')}`).join('\n');
}

/** Série d'une métrique, résumée par sa moyenne, son maximum et sa dernière valeur. */
export async function datadogMetric(settings, { query, hours = 4 }) {
  const to = Math.floor(Date.now() / 1000);
  const data = await datadog(settings, `/api/v1/query?from=${to - Math.round(hours * 3600)}&to=${to}&query=${encodeURIComponent(query)}`);
  const series = data.series || [];
  if (!series.length) return 'Aucune série pour cette requête sur la période.';
  const r = (n) => Math.round(n * 100) / 100;
  return series.slice(0, 15).map((s) => {
    const values = (s.pointlist || []).map((p) => p[1]).filter((v) => v != null);
    if (!values.length) return `${s.scope || s.metric} : aucune valeur`;
    const half = Math.max(1, Math.floor(values.length / 2));
    const avg = (list) => list.reduce((a, b) => a + b, 0) / list.length;
    return `${s.scope || s.metric}${s.unit?.[0]?.short_name ? ` (${s.unit[0].short_name})` : ''} : moyenne ${r(avg(values))}, max ${r(Math.max(...values))}, dernière ${r(values.at(-1))} ; première moitié de la période ${r(avg(values.slice(0, half)))}, seconde ${r(avg(values.slice(half)))}`;
  }).join('\n');
}

/** Moniteurs qui ne sont pas au vert. */
export async function datadogMonitors(settings, { query = '' }) {
  const data = await datadog(settings, `/api/v1/monitor/search?per_page=30&query=${encodeURIComponent(`${query} status:(alert OR warn OR "no data")`.trim())}`);
  const monitors = data.monitors || [];
  if (!monitors.length) return "Aucun moniteur en alerte, en avertissement ou sans données.";
  return monitors.map((m) => `${m.status} | ${m.name}${m.tags?.length ? ` | ${m.tags.slice(0, 6).join(', ')}` : ''} | ${datadogApp(settings.services.datadog.site)}/monitors/${m.id}`).join('\n');
}

/** Lit le texte principal d'une page (monde isolé). */
function pageText(max) {
  return (document.querySelector('main') || document.body).innerText.replace(/\n{3,}/g, '\n\n').slice(0, max);
}

/**
 * Sans clés : ouvre l'explorateur Datadog sur la recherche demandée et lit ce qui s'affiche.
 * L'onglet reste en arrière-plan ; l'utilisateur doit être connecté à Datadog dans le navigateur.
 */
export async function datadogInTab(settings, { source = 'logs', query = '', hours = 24 }) {
  const to = Date.now();
  const url = `${datadogApp(settings.services.datadog.site)}/${source === 'rum' ? 'rum/sessions' : 'logs'}?query=${encodeURIComponent(query)}&from_ts=${to - Math.round(hours * 3600000)}&to_ts=${to}&live=false`;
  const tab = await chrome.tabs.create({ url, active: false });
  await waitLoaded(tab.id);
  // L'explorateur charge ses résultats après la page : on attend que le texte se stabilise.
  let text = '';
  for (let i = 0, same = 0; i < 20 && same < 2; i++) {
    await sleep(1500);
    const [{ result = '' } = {}] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pageText, args: [9000] }).catch(() => [{}]);
    same = result && result === text ? same + 1 : 0;
    text = result;
  }
  await chrome.tabs.remove(tab.id).catch(() => {});
  if (!text) throw new Error(`La page Datadog n'a rien affiché de lisible. Ouvrez-la pour vérifier que vous êtes connecté : ${url}`);
  return `Page Datadog lue (${url}) :\n${text}`;
}
