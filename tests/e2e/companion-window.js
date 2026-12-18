// Navigateur sans panneau latéral : fenêtre compagne.
const { chromium } = require('playwright'); const http = require('http'); const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(`<title>Page ${q.url.slice(1)}</title><h1>${q.url}</h1>`); }).listen(8765); const path = require('path');
const { EXT, ID, FIX, PYTHON, hasPython, tmp, shot, certs } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('arc'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = [];
  const web = await ctx.newPage(); await web.goto('http://127.0.0.1:8765/A');
  await web.waitForTimeout(1500); await web.bringToFront();
  // Sans geste utilisateur, sidePanel.open échoue : c'est le cas d'un navigateur sans panneau.
  const click = () => sw.evaluate(async () => { const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' }); chrome.action.onClicked.dispatch(tab); return tab.windowId; });
  const [comp, winId] = await Promise.all([ctx.waitForEvent('page'), click()]);
  comp.on('pageerror', (e) => errors.push(e.message));
  await comp.waitForSelector('#input'); await comp.waitForTimeout(3000);
  console.log('1. fenêtre compagne:', comp.url().replace(/.*\//, ''), '| vise la fenêtre:', comp.url().endsWith(`for=${winId}`));
  console.log('   type:', await sw.evaluate(async () => (await chrome.windows.getAll()).map((w) => `${w.type}:${w.width}`).join()), '| pleine page:', await comp.evaluate(() => document.body.classList.contains('full')));
  console.log('   onglet suivi:', await comp.evaluate(() => document.getElementById('chips').textContent));
  const web2 = await ctx.newPage(); await web2.goto('http://127.0.0.1:8765/B'); await comp.waitForTimeout(800);
  console.log('   après changement d\'onglet:', await comp.evaluate(() => document.getElementById('chips').textContent));
  // Second clic : pas de deuxième fenêtre
  const before = ctx.pages().length; await click(); await comp.waitForTimeout(2500);
  console.log('2. second clic → nouvelles fenêtres:', ctx.pages().length - before, '| compagne toujours là:', !comp.isClosed());
  // Menu contextuel / autre page : demande transmise
  await sw.evaluate(async () => { const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' }); await chrome.storage.session.set({ pending: { id: 'p1', mode: 'page', text: 'bonjour', autoSend: false } }); });
  await comp.waitForTimeout(500); console.log('3. demande reçue:', await comp.inputValue('#input'));
  // Fermée puis rouverte
  await comp.close(); const [again] = await Promise.all([ctx.waitForEvent('page'), click()]);
  console.log('4. rouverte après fermeture:', /for=/.test(again.url()), '| sans délai (retenu):', await sw.evaluate(async () => (await chrome.storage.session.get('noPanel')).noPanel), '| erreurs:', errors.length ? errors : 'aucune');
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
