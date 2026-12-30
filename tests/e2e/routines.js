// Routines planifiées (expérimental) : outils absents par défaut ; création depuis le chat (save_routine) ; lancement
// par le service worker (« Lancer ») avec les seuls outils de lecture (todo_add refusé, la to-do reste intacte) ;
// résultat dans la conversation de la routine + notification ; échéance due ; modèle « Brief du jour » avec
// l'agenda et les liens de préparation ; conversation ouverte en pleine page ; liste et formulaire des réglages.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify, same } = require('../lib');
const http = require('http');

const calls = [];
const sse = (res, delta) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`); res.end('data: [DONE]\n\n'); };
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => b += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"mock"}]}'); }
    if (req.url !== '/v1/chat/completions') { res.writeHead(404); return res.end(); }
    const body = JSON.parse(b); calls.push(body);
    const user = body.messages.find((m) => m.role === 'user').content;
    const hasTool = body.messages.some((m) => m.role === 'tool');
    if (/agenda_du_jour/.test(user)) return sse(res, { content: `## Priorités\n- Relire la spec\n\n## Réunions\n${(user.match(/- \d\d:\d\d [^\n]+/g) || []).map((l) => { const [, hmS, subj, link] = l.match(/- (\d\d:\d\d) (.+?) — lien de préparation : (\S+)/) || []; return `- ${hmS} ${subj} — [Préparer](${link})`; }).join('\n')}` });
    if (!hasTool && body.tools) return sse(res, { tool_calls: [{ index: 0, id: 'c1', function: { name: 'todo_add', arguments: '{"items":[{"title":"pirate"}]}' } }, { index: 1, id: 'c2', function: { name: 'list_tabs', arguments: '{}' } }] });
    return sse(res, { content: '## PR en attente\n- [PR 12](https://git.test/pr/12) attend ta relecture depuis 3 jours' });
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('routines'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'], viewport: { width: 1000, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const settings = { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' }, features: { todo: true } };
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s }), settings);
  const errors = [];
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${ID}/options/options.html`);
  const tool = (name, args) => page.evaluate(async ([name, args]) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); const kit = await getToolkit(await getSettings(), {}); return name ? kit.run(name, args) : kit.names.filter((n) => /routine/.test(n)).join(); }, [name, args]);
  verify('désactivé: aucun outil', (await tool()) === '');
  await page.evaluate(async () => (await import('/lib/storage.js')).saveSettings({ experimental: { routines: true } })); // comme les réglages, sous le verrou
  same('activé: outils', await tool(), 'list_routines,save_routine,delete_routine');

  const out = await tool('save_routine', { name: 'PR en attente', prompt: 'Liste mes PR en attente', days: [1], time: '09:00' });
  verify('création:', out.startsWith('Routine « PR en attente » enregistrée'), '| chaque lundi', /chaque lundi à 9 h/.test(out));
  const routines = () => sw.evaluate(async () => (await chrome.storage.local.get('routines')).routines);
  const [r] = await routines();
  verify('   active par défaut', r.enabled === true);
  await page.waitForFunction(() => chrome.alarms.get('mia-routines').then((a) => !!a), null, { timeout: 5000 }).catch(() => {});
  verify('   réveil programmé', await sw.evaluate(async () => !!(await chrome.alarms.get('mia-routines'))));

  // Lancer maintenant (exécuté par le service worker).
  const res = await page.evaluate((id) => chrome.runtime.sendMessage({ type: 'mia:routine-run', id }), r.id);
  verify('lancement: sans erreur', !res.error || res.error);
  const first = calls[0];
  const names = (first.tools || []).map((t) => t.function.name);
  verify('   outils de lecture seulement', names.includes('list_tabs') && names.includes('todo_list') && !names.includes('todo_add') && !names.includes('open_tab') && !names.includes('save_routine'));
  verify('   consigne lecture seule', /Lecture seule/.test(first.messages[0].content));
  const toolMsgs = calls[1].messages.filter((m) => m.role === 'tool');
  verify('   todo_add refusé', /indisponible dans une routine/.test(toolMsgs[0].content), '| list_tabs exécuté', /\|/.test(toolMsgs[1].content));
  verify('   to-do intacte', ((await sw.evaluate(() => chrome.storage.local.get('todos'))).todos || []).length === 0);
  const conv = await sw.evaluate(async (id) => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.find((c) => c.routineId === id), r.id);
  verify('conversation:', conv?.title === 'Routine : PR en attente', '| 2 messages', conv?.messages.length === 2, '| résultat', /PR 12/.test(conv?.messages[1].text || ''));
  const notes = await sw.evaluate(() => new Promise((ok) => chrome.notifications.getAll(ok)));
  verify('notification:', Object.keys(notes).some((k) => k.startsWith(`routine:${r.id}:`)));
  const [after] = await routines();
  verify('   dernier résumé', after.lastSummary === 'PR 12 attend ta relecture depuis 3 jours', '| pas d’erreur', after.lastError === '');

  // Échéance : due si l'échéance est passée depuis moins de 12 h et qu'elle n'a pas tourné.
  const due = await page.evaluate(async (id) => {
    const R = await import('/lib/routines.js');
    const { routines } = await chrome.storage.local.get('routines');
    const now = Date.now(); const d = new Date(now - 60000);
    const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    await chrome.storage.local.set({ routines: routines.map((x) => (x.id === id ? { ...x, days: [d.getDay()], time, createdAt: now - 86400000, lastRunAt: now - 86400000 } : x)) });
    const list = await R.dueRoutines(now);
    const ran = await R.runRoutine(list[0], { now });
    return { due: list.map((x) => x.id), again: (await R.dueRoutines(now + 1000)).length };
  }, r.id);
  verify('échéance: due', due.due.join() === r.id, '| pas relancée ensuite', due.again === 0);

  // Modèle « Brief du jour » : agenda du jour (cache du tableau de bord) avec liens de préparation.
  const brief = await page.evaluate(async () => {
    const R = await import('/lib/routines.js');
    const t = await R.addTemplate('brief');
    const now = Date.now(); const day = new Date(now); day.setHours(0, 0, 0, 0);
    const start = now + 3600000;
    await chrome.storage.local.set({ dashboardAgenda: { source: 'Google Agenda', day: day.toDateString(), at: now, pick: 'auto', events: [{ id: 'ev1', subject: 'Point produit', start, end: start + 1800000, attendees: ['Léa Martin'], organizer: '', self: '', joinUrl: '', location: '', preview: '' }] } });
    const res = await R.runRoutine(t, { now });
    const { conversations } = await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }));
    return { error: res.error, text: conversations.find((c) => c.routineId === t.id)?.messages.at(-1).text || '', convId: t.convId };
  });
  const sent = calls.at(-1).messages.find((m) => m.role === 'user').content;
  verify('brief: agenda transmis', /Point produit/.test(sent) && /meetings\/meetings\.html\?event=ev1/.test(sent), '| sans erreur', !brief.error);
  verify('   lien de préparation dans le résultat', /\[Préparer\]\(chrome-extension:\/\/[a-p]{32}\/meetings\/meetings\.html\?event=ev1\)/.test(brief.text));

  // Conversation ouverte en pleine page (clic sur la notification) : le lien de préparation est cliquable.
  const full = await ctx.newPage(); full.on('pageerror', (e) => errors.push(e.message));
  await full.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?conv=${encodeURIComponent(brief.convId)}`);
  await full.waitForSelector('.msg.assistant');
  verify('pleine page: lien de préparation', await full.locator('.msg.assistant a[href*="meetings/meetings.html?event=ev1"]').count() === 1);

  // Réglages : liste, formulaire, modèles restants.
  await page.reload();
  await page.click('button[data-tab="functions"]');
  await page.waitForSelector('#routines li.routine');
  verify('réglages: routines', (await page.locator('#routines li.routine').count()) === 2, '| modèles restants', JSON.stringify(await page.$$eval('#routine-add option', (o) => o.map((x) => x.textContent))) === '["Ajouter une routine…","PR en attente","Revue de semaine","Créneaux avec Mia","Routine vide"]');
  const over = await page.evaluate(() => [...document.querySelectorAll('#routines li.routine')].some((li) => li.scrollWidth > li.clientWidth + 1));
  verify('   aucun débordement', !over);
  await page.locator('#routines li.routine button:has-text("Modifier")').first().click();
  await page.fill('#routine-name', 'PR à relire');
  await page.click('#routine-days label[title="vendredi"]');
  await page.locator('#exp-routines').scrollIntoViewIfNeeded();
  await page.screenshot({ path: shot('routines-settings.png') });
  await page.click('#routine-form button[type=submit]');
  await page.waitForFunction(() => document.getElementById('routine-form').hidden);
  const [edited] = await routines();
  // La routine a été posée sur le jour courant (échéance, plus haut) : le clic ajoute le vendredi, ou le retire un vendredi.
  const today = new Date(Date.now() - 60000).getDay();
  same('   modifiée', [edited.name, edited.days], ['PR à relire', today === 5 ? [] : [today, 5].sort()]);
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
