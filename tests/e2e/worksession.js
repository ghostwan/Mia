// Séances de travail avec Mia (à l'essai) : créneau choisi dans le bloc, préparation relue, conversation créée, agenda rempli, notification.
const { chromium } = require('playwright'); const http = require('http');
const { EXT, ID, tmp, shot, verify, same } = require('../lib');
const requests = []; const p2 = (n) => String(n).padStart(2, '0'); const soon = new Date(Date.now() + 86400000 * 2); const DAY = `${soon.getFullYear()}-${p2(soon.getMonth() + 1)}-${p2(soon.getDate())}`;
const BLOCK = `Cette tâche arrive à échéance.\n\n\`\`\`creneaux\n${JSON.stringify({ seance: true, titre: 'Corriger le total du panier', tache: 't1', duree: 60, creneaux: [{ debut: `${DAY}T14:00`, note: 'avant l’échéance' }, { debut: `${DAY}T16:00` }] })}\n\`\`\``;
const server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end('{"data":[{"id":"mock"}]}'); }
  const j = JSON.parse(b); requests.push(j); const last = j.messages.at(-1); const txt = typeof last.content === 'string' ? last.content : last.content[0].text;
  const delta = last.role === 'tool' ? { content: 'Réservé, enregistrez l’événement.' } : /Réserve une séance/.test(txt) ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'work_session', arguments: JSON.stringify({ title: 'Corriger le total du panier', start: `${DAY}T14:00`, minutes: 60, todo_id: 't1', prep: '**But** : un total juste.\n\nPremière question : la quantité peut-elle manquer ?' }) } }] } : { content: BLOCK };
  res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
}); });
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('seance'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'] }); await ctx.route('https://calendar.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Agenda</title>' }));
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' }, features: { todo: true, services: false }, dashboard: { source: 'google' }, experimental: { trial: true } }, todos: [{ id: 't1', title: 'Corriger le total', createdAt: 1, updatedAt: 1 }] }), `http://127.0.0.1:${server.address().port}`);
  const errors = []; const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.setViewportSize({ width: 380, height: 800 }); await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' });
  await p.fill('#input', 'Trouve-moi du temps'); await p.press('#input', 'Enter'); await p.waitForSelector('.w-slot'); await p.waitForFunction(() => !document.querySelector('.msg.live'));
  verify('outils présents', requests[0].tools.some((t) => t.function.name === 'work_slots')); await p.locator('.w-slot').first().click(); verify('réserver, sans lien d’agenda direct', await p.getByRole('button', { name: 'Réserver avec Mia' }).isVisible() && !(await p.locator('.w-bar a').count())); await p.screenshot({ path: shot('seance.png') });
  await p.getByRole('button', { name: 'Réserver avec Mia' }).click(); await p.waitForSelector('.confirm'); verify('préparation à relire', /total juste/.test(await p.locator('.confirm textarea').inputValue())); same('380 px : rien ne dépasse', await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await p.screenshot({ path: shot('seance-carte.png') });
  const opened = ctx.waitForEvent('page'); await p.click('.confirm .primary'); const cal = await opened; await cal.waitForURL(/calendar\.google/); same('agenda rempli', new URL(cal.url()).searchParams.get('text'), 'Corriger le total du panier');
  await p.waitForFunction(() => document.querySelectorAll('.msg.assistant .actions').length === 2);
  const [alarm] = await sw.evaluate(async () => (await chrome.alarms.getAll()).filter((a) => a.name.startsWith('mia-seance:'))); const id = alarm.name.slice(11); same('rappel à l’heure', new Date(alarm.scheduledTime).getHours(), 14);
  const conv = await ctx.newPage(); conv.on('pageerror', (e) => errors.push(e.message)); await conv.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?conv=${id}`); await conv.waitForSelector('.msg.assistant'); verify('conversation prête', /Première question/.test(await conv.textContent('.msg.assistant'))); await conv.screenshot({ path: shot('seance-conv.png') });
  // L'heure arrive : notification, puis clic.
  await sw.evaluate((name) => chrome.alarms.create(name, { when: Date.now() + 200 }), alarm.name); let note; for (let i = 0; i < 150 && !note; i++) { note = await sw.evaluate(async () => Object.keys(await chrome.notifications.getAll()).find((k) => k.startsWith('seance:'))); await p.waitForTimeout(100); } same('notification à l’heure dite', note, `seance:${id}`);
  verify('aucune erreur de page', !errors.length, errors.join()); await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
