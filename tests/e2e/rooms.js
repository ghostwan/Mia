// Salles de réunion dans Outlook (expérimental) : agenda lu semaine par semaine, réunions récurrentes sans salle, salles libres
// de deux sites, avancement affiché, réservation validée puis envoyée par l'utilisateur, début de nom inconnu. Faux Outlook, faux modèle.
const { chromium } = require('playwright');
const https = require('https'); const http = require('http');
const { EXT, tmp, certs, shot, verify, same } = require('../lib');

const DAY = 86400000;
const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
const at = (week, day, h, m = 0) => { const d = new Date(monday); d.setDate(d.getDate() + week * 7 + day); d.setHours(h, m); return d.getTime(); };
// Semaines 1 et 2 (à venir) : daily du mardi et du jeudi, rétro du vendredi ; un déjeuner isolé.
const EVENTS = [
  { s: 'Daily Orion', t: at(1, 1, 9, 30), d: 15, p: 'Réunion Microsoft Teams' }, { s: 'Daily Orion', t: at(1, 3, 9, 30), d: 15, p: 'Réunion Microsoft Teams; PAR-Room-3.10' },
  { s: 'Daily Orion', t: at(2, 1, 9, 30), d: 15, p: '' }, { s: 'Rétro', t: at(2, 4, 14), d: 60, p: '', r: true }, { s: 'Déjeuner Zoé', t: at(1, 2, 12), d: 60, p: '' },
  { s: 'Daily Orion', t: at(3, 1, 9, 30), d: 15, p: '' }, // après la date limite
];
const until = new Date(at(2, 6, 12)); const iso = `${until.getFullYear()}-${String(until.getMonth() + 1).padStart(2, '0')}-${String(until.getDate()).padStart(2, '0')}`;

const OUTLOOK = `<!doctype html><meta charset="utf-8"><title>Calendrier</title><body><script>
const two = (n) => String(n).padStart(2, '0'); const hm = (t) => { const d = new Date(t); return two(d.getHours()) + ':' + two(d.getMinutes()); };
const long = (t) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(t);
const EVENTS = JSON.parse(localStorage.events || '${JSON.stringify(EVENTS)}'); const save = () => { localStorage.events = JSON.stringify(EVENTS); };
const log = (x) => { localStorage.log = (localStorage.log || '') + x + ';'; };
// Salles : 3.10 prise partout, 3.12 libre la semaine 1 seulement, 3.14 toujours libre ; à Lille, une seule libre.
const ROOMS = (t) => ({ 'PAR-Room-3.10': 'Indisponible', 'PAR-Room-3.12': t < ${at(2, 0, 0)} ? 'Disponible' : 'Indisponible', 'PAR-Room-3.14': 'Disponible', 'LIL-Room-Bleue': 'Disponible', 'LIL-Room-Verte': 'Indisponible' });
let week = 0; const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); for (const [k, v] of Object.entries(props.aria || {})) e.setAttribute(k, v); e.append(...kids); return e; };
function form(ev, blank) {
  document.body.replaceChildren(); let picked = [];
  const chips = el('div', {}); const list = el('div', { aria: { role: 'listbox' } });
  const input = el('input', { aria: { role: 'combobox', 'aria-label': 'Ajouter une salle ou un emplacement' } });
  let n = 0;
  input.oninput = () => { const k = ++n; list.replaceChildren(); if (!input.value) return;
    const all = Object.entries(ROOMS(ev.t)).filter(([r]) => r.toLowerCase().startsWith(input.value.toLowerCase()));
    const show = (state) => { if (k !== n) return; list.replaceChildren(...(all.length ? all : [['NOR-Room-1', '']]).map(([r, s]) => { const o = el('div', { innerText: r + (state && s ? '\\n' + s : ''), aria: { role: 'option' } }); o.onclick = () => { picked.push(r); chips.textContent = picked.join('; '); input.value = ''; list.replaceChildren(); }; return o; })); };
    setTimeout(() => show(false), 150); setTimeout(() => show(true), 900); };
  const d = new Date(ev.t);
  document.body.append(el('h1', { textContent: ev.s || 'Nouvel événement' }), el('input', { value: two(d.getDate()) + '/' + two(d.getMonth() + 1) + '/' + d.getFullYear() }), el('input', { value: hm(ev.t) }), chips, input, list,
    el('button', { textContent: 'Envoyer', onclick: () => { log((blank ? 'envoi-vierge:' : 'envoi:') + ev.s); if (!blank) { ev.p = [ev.p, ...picked].filter(Boolean).join('; '); save(); } grid(); } }));
}
function grid() {
  const from = ${monday.getTime()} + week * 7 * ${DAY}; const d = new Date(${monday.getTime()}); d.setDate(d.getDate() + week * 7);
  document.body.replaceChildren(el('button', { textContent: '>', aria: { 'aria-label': 'Accéder à la semaine suivante' }, onclick: () => { week++; document.body.querySelectorAll('.ev').forEach((e) => e.remove()); setTimeout(grid, 400); } }), el('button', { textContent: 'Semaine du ' + long(+d) }));
  const end = new Date(d); end.setDate(end.getDate() + 7);
  for (const ev of EVENTS.filter((e) => e.t >= +d && e.t < +end)) {
    const label = [ev.s, hm(ev.t) + ' à ' + hm(ev.t + ev.d * 60000), long(ev.t), ev.p, 'Par Camille Martin', 'Occupé', ev.r ? 'Événement récurrent' : ''].filter(Boolean).join(', ');
    document.body.append(el('div', { className: 'ev', textContent: ev.s, aria: { role: 'button', 'aria-label': label }, onclick: () => {
      const edit = el('button', { textContent: 'Modifier', onclick: () => { edit.replaceWith(el('div', { textContent: 'Modifier la série', aria: { role: 'menuitem' }, onclick: () => log('SERIE') }), el('div', { textContent: 'Modifier cet événement', aria: { role: 'menuitem' }, onclick: () => setTimeout(() => form(ev), 500) })); } });
      document.body.append(el('div', {}, edit)); } }));
  }
}
const q = new URLSearchParams(location.search);
if (/compose/.test(location.pathname)) { log('compose'); setTimeout(() => form({ s: '', t: Date.parse(q.get('startdt')) }, true), 500); } else setTimeout(grid, 500);
</script>`;

const results = [];
let args = { rooms: ['PAR-Room-3.XX', 'LIL-Room-XXX'], until: iso };
const model = http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; });
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    const { messages, tools } = JSON.parse(body); const last = messages.at(-1);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (delta) => res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    const call = (name, a) => send({ tool_calls: [{ index: 0, id: `c${messages.length}`, function: { name, arguments: JSON.stringify(a) } }] });
    if (last.role === 'tool') { if (/^En cours/.test(last.content)) return call('rooms_wait', {}); results.push(last.content); return send({ content: 'Voilà.' }); }
    if (!tools?.some((t) => t.function.name === 'rooms_find')) return send({ content: 'Pas d’outil.' });
    if (/réserve/.test(last.content)) return call('rooms_book', { bookings: [{ id: 'r1', rooms: ['PAR-Room-3.14', 'LIL-Room-Bleue'] }, { id: 'r2', rooms: ['LIL-Room-Bleue'] }] });
    return call('rooms_find', args);
  });
});
const srv = https.createServer(certs(), (q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(OUTLOOK); });

(async () => {
  await new Promise((r) => model.listen(0, '127.0.0.1', r)); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('rooms'), { channel: 'chromium', headless: true, viewport: { width: 380, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', `--host-resolver-rules=MAP outlook.office.com 127.0.0.1:${srv.address().port}`, '--ignore-certificate-errors'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s }), { provider: 'custom', custom: { baseUrl: `http://127.0.0.1:${model.address().port}/v1` }, model: { custom: 'mock' } });
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' });
  const ask = async (text) => { await p.fill('#input', text); await p.press('#input', 'Enter'); };
  const answered = (n) => p.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n, { timeout: 120000 });
  await ask('trouve des salles'); await answered(1);
  verify('case décochée : pas d’outil', /Pas d’outil/.test(await p.textContent('.msg.assistant .body')));

  // Case cochée dans les réglages : les salles habituelles apparaissent.
  const o = await ctx.newPage(); await o.goto(`chrome-extension://${id}/options/options.html#services`); await o.waitForSelector('#exp-rooms', { state: 'attached' });
  verify('réglage : détail masqué au départ', await o.waitForSelector('#rooms-detail', { state: 'hidden', timeout: 5000 }).then(() => true, () => false));
  await o.evaluate(() => document.getElementById('exp-rooms').click()); await o.waitForSelector('#rooms-sites', { state: 'visible' });
  await o.locator('#rooms-sites').scrollIntoViewIfNeeded(); await o.setViewportSize({ width: 900, height: 700 }); await o.screenshot({ path: shot('rooms-settings.png') });
  await o.close(); await p.waitForTimeout(400);

  const opened = ctx.waitForEvent('page');
  await ask('trouve des salles pour mes réunions'); const win = await opened;
  await p.waitForFunction(() => /semaine \d sur 3/.test(document.querySelector('.live-status')?.textContent || ''), null, { timeout: 30000 });
  await p.waitForFunction(() => /créneau \d sur 4/.test(document.querySelector('.live-status')?.textContent || ''), null, { timeout: 60000 });
  verify('avancement affiché, rien ne déborde', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.screenshot({ path: shot('rooms-progress-380.png') });
  await answered(2);
  const found = results[0]; const line = (n) => found.split('\n').find((l) => l.startsWith(`- r${n} `)) || '';
  verify('quatre réunions sans salle', /4 réunion\(s\) retenue\(s\), dont 4 sans salle/.test(found), '| déjeuner isolé et après la date écartés', !/Déjeuner|r5/.test(found));
  verify('même salle toute la série', [1, 3].every((n) => /« PAR-Room-3\. » : PAR-Room-3\.14/.test(line(n))), '| une seule salle libre à Lille', /« LIL-Room- » : LIL-Room-Bleue/.test(line(1)) && !/Verte/.test(found));
  verify('réunion déjà en salle à Paris : Lille seulement', !/« PAR/.test(line(2)) && /« LIL-Room- » : LIL-Room-Bleue/.test(line(2)));
  verify('fenêtre de Mia refermée', win.isClosed());

  // Réservation : carte, puis chaque réunion préparée ; l'utilisateur envoie la première et ferme la seconde sans envoyer.
  await ask('réserve'); await p.waitForSelector('.confirm');
  verify('carte : dates et salles', /Daily Orion\n {3}PAR-Room-3\.14 \+ LIL-Room-Bleue/.test(await p.inputValue('.confirm textarea')));
  await p.screenshot({ path: shot('rooms-confirm-380.png') });
  const again = ctx.waitForEvent('page'); await p.click('.confirm .primary'); const w2 = await again;
  const ready = (n) => p.waitForFunction((k) => new RegExp(`Réunion ${k} sur 2 : à vous`).test(document.querySelector('.live-status')?.textContent || ''), n, { timeout: 60000 });
  await ready(1);
  verify('les deux salles posées, rien d’envoyé', /PAR-Room-3\.14; LIL-Room-Bleue/.test(await w2.textContent('body')) && !/envoi/.test(await w2.evaluate(() => localStorage.log)));
  await w2.click('text=Envoyer'); await ready(2);
  await w2.evaluate(() => grid());
  await answered(3);
  same('bilan', results[1].split('\n').slice(1).map((l) => (/ajoutée, vue dans l'agenda/.test(l) ? 'ok' : /non confirmé/.test(l) ? 'non confirmé' : l)), ['ok', 'non confirmé']);
  const check = await ctx.newPage(); await check.goto('https://outlook.office.com/calendar/view/week');
  const log = await check.evaluate(() => localStorage.log); await check.close();
  same('un seul envoi, jamais la série ni un formulaire vierge', log.replaceAll('compose;', ''), 'envoi:Daily Orion;');

  // Début de nom inconnu : dit, avec ce qu'Outlook propose.
  args = { rooms: ['ZZZ-Room-'], until: iso, meetings: ['daily'] };
  await ask('et à Nice ?'); await answered(4);
  verify('site inconnu', /Aucune salle ne commence par « ZZZ-Room- »\. Outlook propose : NOR-Room-1/.test(results[2]), '| titres demandés seulement', !/Rétro/.test(results[2]));

  // Fenêtre fermée en route : erreur claire, la réponse se termine.
  args = { rooms: ['PAR-Room-3.'], until: iso };
  const third = ctx.waitForEvent('page'); await ask('encore'); const w3 = await third; await p.waitForTimeout(1500); await w3.close(); await answered(5);
  verify('fenêtre fermée : dit', /fenêtre Outlook de Mia a été fermée/.test(results[3]));
  verify('aucune erreur de page', !errors.length, errors.join());
  await ctx.close(); model.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
