// Jauge d'usage : rond d'occupation du contexte (tokens rapportés ou estimation), fenêtre de détail avec le
// forfait Copilot lu dans l'API de facturation GitHub (simulée), jeton jamais synchronisé.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, tmp, shot } = require('../lib');
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url.startsWith('/portail')) { // portail d'entreprise factice : le bouton arrive après coup, comme dans une application web
      res.setHeader('content-type', 'text/html; charset=utf-8');
      return res.end(`<body><button aria-haspopup="dialog">Details</button><dialog><button id="ok">Confirm extension</button></dialog><script>window.sent = 0; ok.onclick = () => { window.sent++; };
        setTimeout(() => { const b = document.createElement('button'); b.setAttribute('aria-haspopup', 'dialog'); b.textContent = 'Request extension'; b.onclick = () => document.querySelector('dialog').showModal(); document.body.append(b); }, 900);</script>`);
    }
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Réponse.' } }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 96000, completion_tokens: 2000 } })}\n\ndata: [DONE]\n\n`);
    res.end();
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('usage'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  const gh = [];
  let left = 54000; // crédits restants
  let business = false; // licence payée par l'organisation : seule l'API interne de Copilot connaît la consommation
  await ctx.route('https://api.github.com/**', (route) => {
    const u = new URL(route.request().url()); gh.push(`${u.pathname}${u.search} ${route.request().headers().authorization}`);
    if (u.pathname === '/copilot_internal/user') return business ? route.fulfill({ json: { copilot_plan: 'business', quota_reset_date_utc: '2027-01-01T00:00:00.000Z', quota_snapshots: { chat: { unlimited: true }, premium_interactions: { entitlement: 72000, remaining: left, percent_remaining: left / 720, unlimited: false } } } }) : route.fulfill({ status: 404, json: {} });
    if (u.pathname === '/user') return route.fulfill({ json: { login: 'moi' } });
    if (/\/users\/moi\/settings\/billing\/premium_request\/usage/.test(u.pathname)) return route.fulfill({ json: { usageItems: [{ product: 'Copilot', sku: 'Copilot Premium Request', model: 'Claude', grossQuantity: 180 }, { product: 'Copilot', grossQuantity: 30 }, { product: 'Actions', grossQuantity: 999 }] } });
    return route.fulfill({ status: 404, json: {} });
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' }, usage: { meter: false } }, panelMode: 'global' }), base);
  const panel = await ctx.newPage(); const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
  await panel.setViewportSize({ width: 380, height: 760 });
  await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  check('réglage décoché : pas de rond :', !(await panel.isVisible('#ctx-meter')));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, usage: { meter: true, githubToken: 'github_pat_SECRET', copilotAllowance: 300 } } }); });
  await panel.waitForSelector('#ctx-meter', { state: 'visible' });
  check('conversation vide : estimation affichée :', /Contexte : ≈ /.test(await panel.getAttribute('#ctx-meter', 'title')));
  await panel.fill('#input', 'Bonjour'); await panel.press('#input', 'Enter');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 1);
  const title = (await panel.getAttribute('#ctx-meter', 'title')).replace(/ | /g, ' ');
  check(`tokens rapportés (${title}) :`, /Contexte : 98 000 \/ 128 000 tokens \(77 %\)/.test(title));
  check('rond orange au-delà de 70 % :', await panel.$eval('#ctx-meter', (b) => b.classList.contains('warn')));
  // Forfait Copilot : seulement quand le fournisseur est Copilot (ici la CLI Copilot, sans nouvel échange).
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, provider: 'copilot-cli', copilotCli: { engine: 'copilot' } } }); });
  await panel.waitForTimeout(400);
  await panel.click('#ctx-meter');
  await panel.waitForFunction(() => /requêtes premium/.test(document.getElementById('ctx-pop').textContent));
  const pop = (await panel.textContent('#ctx-pop')).replace(/ | /g, ' ');
  check('forfait : 210 / 300 (Copilot seulement) :', /Forfait GitHub Copilot : 70 %/.test(pop) && /210 requêtes premium sur 300/.test(pop));
  check('jeton envoyé à GitHub seulement :', gh.length > 0 && gh.every((g) => g.endsWith('Bearer github_pat_SECRET')) && gh.some((g) => /year=\d{4}&month=\d+/.test(g)));
  // Licence Business (organisation) : crédits du forfait lus dans l'API interne de Copilot (« Actualiser »).
  business = true;
  await panel.click('#ctx-pop button:text("Actualiser")');
  await panel.waitForFunction(() => /crédits premium/.test(document.getElementById('ctx-pop').textContent));
  const popB = (await panel.textContent('#ctx-pop')).replace(/ | /g, ' ');
  check('licence Business : 25 %, crédits et remise à zéro :', /Forfait GitHub Copilot : 25\s%/.test(popB) && /18\s000 crédits premium sur 72\s000 \(Copilot Business\), remis à zéro le 01\/01\/2027/.test(popB));
  check('fenêtre sans débordement à 380 px :', await panel.$eval('#ctx-pop', (p) => p.getBoundingClientRect().left >= 0 && p.scrollWidth <= p.clientWidth + 1));
  await panel.screenshot({ path: shot('usage-meter-380.png') });
  check('bouton « Compacter la conversation » proposé :', await panel.isVisible('#ctx-pop button:text("Compacter la conversation")'));
  // Extension du budget : portail saisi dans les réglages avancés, proposée sous 1 000 crédits, jamais confirmée par Mia.
  const asks = '#ctx-pop button:text("Demander une extension")';
  const refresh = async (n, credits) => { left = n; await panel.click('#ctx-pop button:text("Actualiser")'); await panel.waitForFunction((t) => document.getElementById('ctx-pop').textContent.replace(/\s/g, ' ').includes(t), credits); };
  await refresh(400, '71 600 crédits');
  check('sans portail : pas d’extension proposée :', !(await panel.$(asks)));
  const o = await ctx.newPage(); await o.goto(`chrome-extension://${id}/options/options.html`);
  await o.waitForSelector('#usage-extension', { state: 'attached' });
  await o.evaluate((v) => { const i = document.getElementById('usage-extension'); i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); }, `${base}/portail`);
  await o.waitForFunction(async () => /portail/.test((await chrome.storage.local.get('settings')).settings.usage?.extensionUrl || ''));
  await o.close(); await panel.bringToFront();
  await panel.waitForTimeout(400);
  await refresh(1000, '71 000 crédits');
  check('1 000 crédits restants : rien :', !(await panel.$(asks)));
  await refresh(999, '71 001 crédits');
  check('999 crédits restants : extension proposée :', await panel.isVisible(asks));
  check('extension : sans débordement à 380 px :', await panel.$eval('#ctx-pop', (p) => p.scrollWidth <= p.clientWidth + 1));
  await panel.screenshot({ path: shot('usage-extension-380.png') });
  const [portal] = await Promise.all([ctx.waitForEvent('page'), panel.click(asks)]);
  await portal.waitForSelector('dialog[open]');
  await portal.waitForTimeout(1200);
  check('demande ouverte, confirmation laissée à l’utilisateur :', await portal.evaluate(() => window.sent === 0));
  await portal.close(); await panel.bringToFront();
  // Claude Code : pas de forfait Copilot affiché ni demandé à GitHub.
  const calls = gh.length;
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, provider: 'copilot-cli', copilotCli: { engine: 'claude' } } }); });
  await panel.waitForTimeout(400);
  await panel.evaluate(() => { document.getElementById('ctx-pop').hidden = true; });
  await panel.click('#ctx-meter'); await panel.waitForSelector('#ctx-pop:not([hidden])');
  const popClaude = await panel.textContent('#ctx-pop');
  check('Claude Code : pas de forfait Copilot :', !/GitHub Copilot/.test(popClaude) && /Forfait Claude/.test(popClaude) && gh.length === calls);
  check('Claude Code : fenêtre de 200 000 tokens :', /200\s000/.test((await panel.getAttribute('#ctx-meter', 'title')).replace(/\u202f|\u00a0/g, ' ')));
  const synced = await panel.evaluate(async () => {
    const m = await import(chrome.runtime.getURL('lib/sync.js'));
    const local = await m.readLocal();
    return JSON.stringify(m.mergeState(local, {}, Date.now(), { first: true }).remote);
  });
  check('jeton absent du fichier de synchronisation :', !synced.includes('github_pat_SECRET'));
  check('erreurs de page :', errors.length === 0 || errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
