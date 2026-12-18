// Recherche web façon Dia : web_search (moteur des réglages, onglet en arrière-plan refermé), web_read, consigne
// au modèle, réglage pour couper. Faux DuckDuckGo et faux site d'actualité.
const { chromium } = require('playwright'); const https = require('https');
const { EXT, ID, tmp, certs } = require('../lib');
const srv = https.createServer(certs(), (q, r) => {
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  if (q.headers.host.startsWith('duckduckgo')) return r.end(`<title>procès - DuckDuckGo</title><a href="https://duckduckgo.com/settings">Réglages</a>
    <article><h2><a href="https://duckduckgo.com/l/?uddg=${encodeURIComponent('https://news.exemple.test/proces')}">Le procès en appel : la décision</a></h2><p>La cour a rendu son arrêt le 30 novembre.</p></article>
    <article><h2><a href="https://autre.exemple.test/article">Autre article sur le procès</a></h2></article>`);
  r.end('<title>Le procès en appel</title><main>MARQUEUR_ARTICLE : la cour d\'appel a confirmé la peine.</main>');
});
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
  const ctx = await chromium.launchPersistentContext(tmp('websearch'), { channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, `--host-resolver-rules=MAP duckduckgo.com 127.0.0.1:${port}, MAP news.exemple.test 127.0.0.1:${port}`, '--ignore-certificate-errors', '--no-proxy-server'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ settings: { favorites: { engine: 'duckduckgo' } } }));
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${ID}/options/options.html`);
  const run = (name, args, patch = {}) => ext.evaluate(async ([name, args, patch]) => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); const kit = await getToolkit({ ...(await getSettings()), ...patch }, {}); return kit.names.includes(name) ? kit.run(name, args) : 'ABSENT'; }, [name, args, patch]);
  const tabs = () => sw.evaluate(() => chrome.tabs.query({}).then((t) => t.length));
  const before = await tabs();
  const out = await run('web_search', { query: 'procès appel' });
  console.log('web_search: lien réel (redirection du moteur suivie)', out.includes('https://news.exemple.test/proces'), '| autre résultat', out.includes('autre.exemple.test'),
    '| liens du moteur écartés', !out.includes('duckduckgo.com/settings'), '| extrait', out.includes('30 novembre'), '| onglet refermé', (await tabs()) === before);
  const page = await run('web_read', { url: 'https://news.exemple.test/proces' });
  console.log('web_read:', page.includes('MARQUEUR_ARTICLE'), '| onglet refermé', (await tabs()) === before);
  const sys = await ext.evaluate(async () => { const { buildSystemPrompt } = await import('/lib/prompt.js'); const { getSettings } = await import('/lib/storage.js'); const { getToolkit } = await import('/lib/tools.js'); const out = []; for (const features of [{ todo: false, services: false }, { todo: true, services: true }]) { const s = { ...(await getSettings()), features }; out.push(await buildSystemPrompt(s, { tools: (await getToolkit(s, {})).names })); } return out; });
  console.log('consigne: socle', /web_search/.test(sys[0]), '| avec modules', /outils et connecteurs[^\n]*web_search/.test(sys[1]));
  console.log('réglage coupé: outils absents', (await run('web_search', { query: 'x' }, { webSearch: false })) === 'ABSENT');
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
