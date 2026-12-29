// Page « Consommation » : un échange du chat (outil compris) y est compté, vues par jour, mois et trimestre, période
// choisie d'un clic, pistes d'économie, case des réglages qui arrête le comptage. Captures à 380, 470 et 1180 px.
const { chromium } = require('playwright');
const http = require('http');
const { EXT, tmp, shot } = require('../lib');
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); res.end('data: [DONE]\n\n'); };
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    if (JSON.parse(body).messages.at(-1).role !== 'tool') {
      return sse(res, [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'search_conversations', arguments: '{"query":"tramway"}' } }] } }] }, { choices: [], usage: { prompt_tokens: 40000, completion_tokens: 40 } }]);
    }
    return sse(res, [{ choices: [{ delta: { content: 'En 2027.' } }] }, { choices: [], usage: { prompt_tokens: 41000, completion_tokens: 60, prompt_tokens_details: { cached_tokens: 30000 } } }]);
  });
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
const text = async (page, sel) => (await page.textContent(sel)).replace(/\s+/g, ' ');

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('usage-page'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    const url = (p) => `chrome-extension://${id}/${p}`;
    const errors = [];
    const open = async (p, width) => { const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message)); await page.setViewportSize({ width, height: 860 }); await page.goto(url(p)); return page; };
    // Réglages enregistrés avant l'arrivée de l'historique : pas de champ usage.history.
    await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' }, usage: { meter: true } }, panelMode: 'global' }), base);

    const page = await open('usage/usage.html', 470);
    await page.waitForSelector('#empty:not([hidden])');
    check('rien de compté : la page le dit :', !(await page.isVisible('#content')));

    const panel = await open('sidepanel/sidepanel.html', 380);
    await panel.waitForSelector('#model option', { state: 'attached' });
    const ask = async (q, n) => { await panel.fill('#input', q); await panel.press('#input', 'Enter'); await panel.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n); };
    await ask('Quand arrive le tramway ?', 1);
    await page.waitForSelector('#by-use li b');
    check('échange compté, tours d’outils compris (page ouverte mise à jour) :', /Tokens81,1 k/.test(await text(page, '#tiles')) && /Appels au modèle2/.test(await text(page, '#tiles')) && /Relus en cache37 %/.test(await text(page, '#tiles')));
    check('imputé au chat, au modèle et à la conversation :', /Chat81,1 k · 100 %/.test(await text(page, '#by-use')) && /mock — Compatible OpenAI/.test(await text(page, '#by-model')) && /Quand arrive le tramway/.test(await text(page, '#by-conv')));
    const today = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
    check('ce qui est compté, et depuis quand :', (await text(page, '#counted')).includes('entrée + sortie, cache compris') && (await text(page, '#counted')).includes(`depuis le ${today}`));
    check('composition : consignes, outils de Mia, résultats :', /Consignes et mémoire/.test(await text(page, '#by-part')) && /Outils de Mia proposés/.test(await text(page, '#by-part')) && /Résultats d'outils/.test(await text(page, '#by-part')));
    await panel.click('#ctx-meter');
    await panel.waitForSelector('#ctx-pop button:text("Historique")');
    await panel.screenshot({ path: shot('usage-meter-history-380.png') });
    await panel.click('#ctx-pop button:text("Historique")');
    await page.waitForFunction(() => document.visibilityState === 'visible');
    check('jauge : « Historique » revient à la page déjà ouverte :', ctx.pages().filter((p) => p.url().includes('usage/usage.html')).length === 1);

    // Historique de démonstration : 20 mois sur cet ordinateur, et un mois d'un autre.
    await sw.evaluate(async () => {
      const { conversations } = await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }));
      const device = (await chrome.storage.local.get('usageDevice')).usageDevice;
      const now = new Date(); const items = {};
      const pad = (n) => String(n).padStart(2, '0');
      const uses = [['chat', 5], ['skill:resume', 2], ['cr', 3], ['todo', 1.2], ['watch', 1.6], ['translate', 0.6]];
      for (let i = 0; i < 600; i++) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        if ([0, 6].includes(d.getDay())) continue;
        const month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; const day = pad(d.getDate());
        const it = items[month] ||= { id: `${month}-${device}`, month, device, updatedAt: 1, rows: {}, convs: {} };
        for (const [u, w] of uses) {
          const t = Math.round(w * 30000 * (1 + Math.sin(i * w)) * (1 - i / 900));
          it.rows[`${day}|${u}|copilot|${u === 'cr' ? 'gros-modele' : 'modele-courant'}`] = { n: Math.ceil(w * 3), in: t, out: Math.round(t / 30), hit: Math.round(t * 0.4), prem: u === 'cr' ? 27 : Math.ceil(w * 3), sys: Math.round(t * 0.1), tools: Math.round(t * 0.3), chat: Math.round(t * 0.1), agent: Math.round(t * 0.5) };
        }
        it.convs[`${day}|${conversations[0].id}`] = { n: 1, in: 90000, out: 900 };
      }
      await chrome.storage.local.set(Object.fromEntries(Object.values(items).map((x) => [`tokenUsage-${x.month}`, x])));
      const [m] = Object.keys(items);
      await chrome.storage.local.set({ tokenUsageOthers: [{ id: `${m}-autre`, month: m, device: 'autre', updatedAt: 1, rows: { '01|routine|claude|sonnet': { n: 4, in: 90000, out: 2000, agent: 90000 }, '01|translate|anthropic|sonnet': { n: 2, in: 3000, out: 300 } }, convs: {} }] });
    });
    await page.waitForFunction(() => document.querySelectorAll('#legend span').length === 6);
    check('jour : 30 colonnes :', (await page.$$('.plot button')).length === 30 && /30 derniers jours/.test(await text(page, '#period')));
    check('pistes d’économie, 3 au plus, avec bouton :', (await page.$$('#tips li')).length === 3 && (await page.$$('#tips button')).length >= 1);
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.bars .val, .tile b, .seg-ctl button, .tips button')].every((n) => n.scrollWidth <= n.clientWidth + 1 || getComputedStyle(n).display === 'inline'));
    for (const width of [380, 470, 1180]) {
      await page.setViewportSize({ width, height: 860 });
      await page.waitForTimeout(150);
      check(`rien ne déborde à ${width} px :`, await fits());
      await page.screenshot({ path: shot(`usage-page-${width}.png`), fullPage: true });
    }
    await page.click('#units button:text("Mois")');
    check('mois : 12 colonnes :', (await page.$$('.plot button')).length === 12 && /12 derniers mois/.test(await text(page, '#period')));
    check('API et agent local mêlés : « Demandes et appels » :', /Demandes et appels/.test(await text(page, '#tiles')) && /Tokens en moyenne/.test(await text(page, '#tiles')));
    const before = await text(page, '#tiles');
    await page.click('.plot button:nth-last-of-type(2)');
    check('clic sur une colonne : le détail porte sur ce mois :', (await text(page, '#tiles')) !== before && /\d{4}/.test(await text(page, '#period')) && (await page.isVisible('#whole')));
    await page.hover('.plot button:nth-last-of-type(3)');
    check('survol : détail par famille :', await page.isVisible('#tip') && /Comptes rendus/.test(await text(page, '#tip')) && /au total/.test(await text(page, '#tip')));
    await page.screenshot({ path: shot('usage-page-mois.png') });
    check('agent local seul : des demandes :', /Demandes\d/.test(await text(page, '#tiles')) && /Tokens par demande/.test(await text(page, '#tiles')));
    await page.click('#whole');
    check('retour à toute la période :', (await text(page, '#tiles')) === before);
    await page.click('#units button:text("Trimestre")');
    check('trimestre : 8 colonnes :', (await page.$$('.plot button')).length === 8 && /8 derniers trimestres/.test(await text(page, '#period')));
    await page.mouse.move(5, 5);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.screenshot({ path: shot('usage-page-trimestre-sombre.png'), fullPage: true });
    await page.emulateMedia({ colorScheme: 'light' });
    const both = await text(page, '#tiles');
    await page.selectOption('#scope', 'own');
    check('cet ordinateur seulement :', (await text(page, '#tiles')) !== both);
    await page.reload(); await page.waitForSelector('.plot button');
    check('vue gardée au rechargement :', (await page.$$('.plot button')).length === 8);

    // Case décochée : plus rien n'est compté, l'historique reste.
    const opt = await open('options/options.html#perso', 1000);
    check('case cochée par défaut :', await opt.waitForFunction(() => document.getElementById('usage-history').checked, null, { timeout: 5000 }).then(() => true, () => false));
    await opt.uncheck('#usage-history');
    await page.waitForSelector('#off:not([hidden])');
    const dump = () => sw.evaluate(async () => JSON.stringify(Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith('tokenUsage'))));
    const saved = await dump();
    await panel.bringToFront();
    await ask('Et le bus ?', 2);
    check('décochée : rien de plus compté, historique gardé :', (await dump()) === saved && await page.isVisible('#content'));
    check('jamais de texte d’échange dans l’historique :', !/tramway/i.test(saved));
    check('erreurs de page :', errors.length === 0 || errors);
  } finally { await ctx.close(); server.close(); }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
