// Connecteur MCP du site visité (expérimental) : rien par défaut ; case cochée, puce sur un site Atlassian dont
// le connecteur n'est pas dans la CLI ; absente si le connecteur y est ; « Ne plus proposer » l'écarte.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, waitFor } = require('../lib');

(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('mcp-suggest'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 380, height: 700 } });
  // Sites simulés (domaines en HTTPS obligatoire) : aucune requête ne sort.
  await ctx.route(/^https:\/\/(acme\.atlassian\.net|www\.notion\.so)\//, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<title>${new URL(route.request().url()).hostname}</title><h1>x</h1>` }));
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  // Liste des serveurs de la CLI déjà lue (Notion installé), pour ne pas lancer l'hôte natif.
  await sw.evaluate(() => chrome.storage.local.set({ settings: { provider: 'copilot-cli' }, cliMcp: { copilot: { at: Date.now(), servers: [{ name: 'notion', label: 'notion', status: 'connected' }] } } }));
  const errors = [];
  const site = await ctx.newPage(); await site.goto('https://acme.atlassian.net/browse/MIA-1');
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  const wid = await panel.evaluate(async () => (await chrome.windows.getCurrent()).id);
  await site.bringToFront();
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=${wid}`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  await panel.waitForTimeout(300);
  await sw.evaluate(() => chrome.storage.local.set({ settings: { ...{}, experimental: { mcpSuggest: false } } }));
  await panel.waitForFunction(() => !document.querySelector('#mcp-suggest .mcp-chip'));
  check('coupé : pas de puce :', true);

  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { mcpSuggest: true } } }); });
  await panel.waitForSelector('#mcp-suggest .mcp-chip');
  const chip = await panel.$eval('#mcp-suggest .mcp-chip', (e) => ({ text: e.textContent, href: e.querySelector('a').href, svg: !!e.querySelector('svg') }));
  check(`puce Atlassian (${chip.text}) :`, /Atlassian/.test(chip.text) && /Ne plus proposer/.test(chip.text) && chip.href.startsWith('https://github.com/mcp') && chip.svg);
  const fits = async () => panel.$eval('#mcp-suggest .mcp-chip', (e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().height < 30);
  check('tient sur une ligne à 380 px :', await fits());
  await panel.locator('footer').screenshot({ path: shot('mcp-suggest-380.png') });
  await panel.setViewportSize({ width: 470, height: 700 });
  check('tient sur une ligne à 470 px :', await fits());
  await panel.locator('footer').screenshot({ path: shot('mcp-suggest-470.png') });

  // Notion déjà dans la CLI : rien.
  await site.goto('https://www.notion.so/Page');
  await panel.waitForFunction(() => !document.querySelector('#mcp-suggest .chip'));
  check('connecteur déjà installé : pas de puce :', true);
  await site.goto('https://acme.atlassian.net/');
  await panel.waitForSelector('#mcp-suggest .mcp-chip');
  await panel.click('#mcp-suggest .mcp-hide');
  await waitFor(panel, async () => (await chrome.storage.local.get('settings')).settings.mcpSuggestHidden?.includes('atlassian'));
  await site.reload();
  await panel.waitForTimeout(400);
  check('ne plus proposer : écarté :', !(await panel.$('#mcp-suggest .chip')));
  check(`aucune erreur de page (${errors.join(' | ')}) :`, !errors.length);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
