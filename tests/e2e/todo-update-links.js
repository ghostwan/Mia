const { chromium } = require('playwright'); const http = require('http'); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs, verify, same } = require('../lib');

const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(`<title>Boîte</title><main><a href="/mail/id/AAA1">CIR : dossier à compléter avant vendredi</a><p>texte</p><a href="https://jira.test/browse/SEC-30674">SEC-30674</a><a href="#x">ancre</a></main>`); });
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('lk'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const app = await ctx.newPage(); await app.goto(`${base}/mail/`);
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  const out = await ext.evaluate(async (url) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); const kit = await getToolkit({ ...(await getSettings()), features: { todo: true, services: true, sprint: true } }, {}); const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
    const read = await kit.run('read_tab', { tab_id: tab.id });
    const add = await kit.run('todo_add', { items: [{ title: 'Compléter le dossier CIR', source: 'mail', key: 'mail:cir' }] });
    const id = (await chrome.storage.local.get('todos')).todos[0].id;
    const upd = await kit.run('todo_update', { id, url: url + 'id/AAA1', due: '2026-11-20' });
    const bad = await kit.run('todo_update', { id, url: 'javascript:alert(1)' });
    const t = (await chrome.storage.local.get('todos')).todos[0];
    return { read: read.split('Liens de la page')[1], names: kit.names.filter((n) => n.startsWith('todo_')), upd, t: [t.title, t.url, t.due, t.done].join(' | ') , bad}; }, `${base}/mail/`);
  verify('liens lus avec leur adresse', out.read.includes(`CIR : dossier à compléter avant vendredi → ${base}/mail/id/AAA1`) && out.read.includes('SEC-30674 → https://jira.test/browse/SEC-30674'));
  same('outils', out.names, ['todo_list', 'todo_add', 'todo_update', 'todo_done', 'todo_notes']); same('tâche complétée', [out.upd, out.t.replace(base, '')], ['Tâche « Compléter le dossier CIR » mise à jour.', 'Compléter le dossier CIR | /mail/id/AAA1 | 2026-11-20 | false']);
  same('lien dangereux refusé', out.bad, 'Tâche introuvable, ou rien à modifier.');
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
