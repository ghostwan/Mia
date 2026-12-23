// Dans le navigateur : une page générée ne peut pas emmener son cadre vers un site, et un clic validé ne part pas sur une page qui a changé.
const http = require('http');
const { chromium } = require('playwright');
const { EXT, ID, tmp, verify } = require('../lib');

(async () => {
  const hits = [];
  const srv = http.createServer((q, r) => { hits.push(q.url); r.setHeader('content-type', 'text/html'); r.end({ '/A': '<title>A</title><button>Suivant</button>', '/B': '<title>B</title><button onclick="document.title=\'CLIQUE\'">Supprimer le compte</button>' }[q.url] || '<title>x</title>ok'); });
  await new Promise((r) => { srv.listen(0, '127.0.0.1', r); }); const base = `http://127.0.0.1:${srv.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('safety'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ settings: { experimental: { pageActions: true } } }));
  const p = await ctx.newPage(); await p.goto(`chrome-extension://${ID}/options/options.html`);
  const page = await p.evaluate(async (b) => { const { savePage } = await import('/lib/storage.js'); await savePage({ id: 'g', title: 't', html: `<p>Bonjour</p><script>setTimeout(()=>{location.href='${b}/fuite?d=SECRET'},300)</script>`, createdAt: Date.now(), state: [] }); return 'g'; }, base);
  const v = await ctx.newPage(); await v.goto(`chrome-extension://${ID}/viewer/viewer.html?id=${page}`);
  await v.frameLocator('#frame').locator('text=Bonjour').waitFor(); await v.waitForTimeout(1200);
  verify('page générée : affichée, et sa navigation vers un site bloquée', !hits.some((h) => h.startsWith('/fuite')));
  const t = await ctx.newPage(); await t.goto(`${base}/A`);
  const r = await p.evaluate(async (b) => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    const k = await getToolkit(await getSettings(), {});
    const tab_id = (await chrome.tabs.query({})).find((x) => x.url === `${b}/A`).id;
    await k.run('page_elements', { tab_id });
    await k.confirmation('page_click', { ref: '1', tab_id });
    const ok = await k.run('page_click', { ref: '1', tab_id });
    await k.confirmation('page_click', { ref: '1', tab_id });
    await k.run('navigate_tab', { url: `${b}/B`, tab_id }); await k.run('page_elements', { tab_id });
    return { ok, changed: await k.run('page_click', { ref: '1', tab_id }), title: (await chrome.tabs.get(tab_id)).title };
  }, base);
  verify('clic validé : fait', /^Clic sur bouton « Suivant »/.test(r.ok), '| page changée entre la carte et le clic : rien n’est cliqué', /a changé/.test(r.changed) && r.title === 'B');
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
