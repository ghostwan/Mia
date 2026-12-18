// Copie d'une réponse (HTML mis en forme + Markdown, ou choix du format) ; temps de réponse et tokens affichés en option.
const { chromium } = require('playwright');
const { EXT, tmp, shot } = require('../lib');
const http = require('http');

const REPLY = '## Bilan\n\nVoici **gras** et un [lien](https://example.com).\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- [x] fait\n- [ ] à faire\n\n```js\nconst x = 1;\n```';
// Serveur qui refuse « stream_options » (certains serveurs compatibles OpenAI) : Mia doit réessayer sans.
let rejectUsage = false;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    const usage = /"include_usage":true/.test(body);
    if (usage && rejectUsage) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'Unrecognized request argument supplied: stream_options' } })); }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    // Réponse un peu lente pour que le temps mesuré ne soit pas nul.
    setTimeout(() => { res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: REPLY } }] })}\n\n`);
      if (usage) res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1200, completion_tokens: 345 } })}\n\n`);
      res.write('data: [DONE]\n\n'); res.end(); }, 300);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('profile-copy'), {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    viewport: { width: 380, height: 700 },
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const set = (s) => sw.evaluate((x) => chrome.storage.local.set({ settings: x }), s);
  const settings = { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' } };
  await set(settings);

  const errors = [];
  const panel = await ctx.newPage();
  panel.on('pageerror', (e) => errors.push(e.message));
  // Presse-papiers espionné : on relève ce que Mia y dépose, format par format.
  await panel.addInitScript(() => {
    window.__clip = [];
    navigator.clipboard.write = async (items) => {
      for (const it of items) for (const t of it.types) window.__clip.push([t, await (await it.getType(t)).text()]);
    };
    navigator.clipboard.writeText = async (t) => { window.__clip.push(['writeText', t]); };
  });
  const open = async () => {
    await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
    await panel.waitForSelector('#model option', { state: 'attached' });
  };
  const ask = async (n) => {
    await panel.fill('#input', 'Fais le bilan');
    await panel.press('#input', 'Enter');
    await panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);
  };
  const clip = () => panel.evaluate(() => { const c = window.__clip; window.__clip = []; return c; });

  // 1. Par défaut : pas de temps affiché, copie mise en forme directe (HTML + Markdown).
  await open();
  await ask(1);
  console.log('temps et tokens masqués par défaut:', !(await panel.$('.msg.assistant .took')));
  await panel.click('.msg.assistant .actions .copy');
  await panel.waitForFunction(() => window.__clip.length);
  const c1 = await clip();
  const html = (c1.find(([t]) => t === 'text/html') || [])[1] || '';
  const text = (c1.find(([t]) => t === 'text/plain') || [])[1] || '';
  console.log('formats copiés:', c1.map(([t]) => t).join(','));
  console.log('html titre+gras+lien:', /<h2>Bilan<\/h2>/.test(html) && /<strong>gras<\/strong>/.test(html) && /<a href="https:\/\/example.com">lien<\/a>/.test(html));
  console.log('html tableau bordé:', /<table style="border-collapse:collapse">/.test(html) && /<td style="border:1px solid/.test(html));
  console.log('html sans bouton ni classe du panneau:', !/<button|class="code|table-wrap|<input/.test(html));
  console.log('html cases ☑ ☐:', /☑ fait/.test(html) && /☐ à faire/.test(html));
  console.log('html code en pre:', /<pre style="[^"]*"><code>const x = 1;<\/code><\/pre>/.test(html));
  console.log('texte brut = markdown:', text === REPLY);
  console.log('pas de menu par défaut:', !(await panel.$('.copy-menu')));

  // 2. Options cochées : temps sous la réponse, menu de choix du format.
  await set({ ...settings, replyTime: true, replyTokens: true, copyChoice: true });
  await open();
  await ask(1);
  const took = await panel.$eval('.msg.assistant:not(.live) .took', (e) => e.textContent).catch(() => '');
  console.log('temps affiché:', JSON.stringify(took), /^\d+,\d s$|^\d+ s$/.test(took));
  const tokens = await panel.$$eval('.msg.assistant:not(.live) .took', (e) => e.map((x) => [x.textContent, x.title]).pop());
  console.log('tokens affichés:', JSON.stringify(tokens), tokens[0] === '1,5 k tokens' && /entrée : 1\s200 · sortie : 345/.test(tokens[1]));
  const saved = (await sw.evaluate(() => chrome.storage.local.get('conversations'))).conversations;
  const last = saved.flatMap((c) => c.messages).filter((m) => m.role === 'assistant').pop();
  console.log('tokens enregistrés:', last.tokens?.input === 1200 && last.tokens?.output === 345);
  console.log('temps enregistré (ms ≥ 300):', last.took >= 300, '| pas de champ waited:', !('waited' in last));
  await panel.click('.msg.assistant .actions .copy');
  await panel.waitForSelector('.copy-menu');
  console.log('menu:', await panel.$$eval('.copy-menu .item', (e) => e.map((x) => x.dataset.format).join(',')));
  await panel.screenshot({ path: shot('copy-menu-380.png') });
  const fits = await panel.$eval('.copy-menu', (m) => { const r = m.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && [...m.querySelectorAll('.item, .item small')].every((i) => i.scrollWidth <= i.clientWidth + 1) && [...m.querySelectorAll('.item')].every((i) => i.getBoundingClientRect().height < 40); });
  console.log('menu tient à 380 px:', fits);
  await panel.click('.copy-menu .item[data-format=markdown]');
  await panel.waitForFunction(() => window.__clip.length);
  const c2 = await clip();
  console.log('markdown seul:', c2.length === 1 && c2[0][0] === 'writeText' && c2[0][1] === REPLY, '| menu fermé:', !(await panel.$('.copy-menu')));
  await panel.click('.msg.assistant .actions .copy');
  await panel.click('.copy-menu .item[data-format=rich]');
  await panel.waitForFunction(() => window.__clip.length);
  console.log('mis en forme depuis le menu:', (await clip()).map(([t]) => t).join(','));
  await panel.click('.msg.assistant .actions .copy');
  await panel.keyboard.press('Escape');
  console.log('Échap ferme le menu:', !(await panel.$('.copy-menu')));

  await panel.setViewportSize({ width: 470, height: 700 });
  await panel.screenshot({ path: shot('copy-took-470.png') });
  const oneLine = await panel.$eval('.msg.assistant:not(.live) .actions', (a) => a.getBoundingClientRect().height < 40);
  console.log('actions sur une ligne à 470 px:', oneLine);

  // 3. Serveur qui refuse stream_options : la réponse arrive quand même, sans tokens.
  rejectUsage = true;
  await ask(2);
  const third = await panel.$$eval('.msg.assistant:not(.live)', (m) => { const x = m.pop(); return [x.classList.contains('error'), x.querySelectorAll('.took').length]; });
  console.log('refus de stream_options → réponse sans tokens:', !third[0] && third[1] === 1);
  console.log('ERRORS:', errors);
  if (errors.length) console.log('ECHEC');
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
