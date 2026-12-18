// Traduction de la page en place (expérimental) : bouton du panneau, texte remplacé avec ses liens et sa mise en
// forme, code laissé tel quel, contexte de la page envoyé au modèle, bandeau d'avancement, retour à l'original
// (mêmes éléments, écouteurs conservés), lot illisible signalé sans casser le reste.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');

const PARAS = Array.from({ length: 30 }, (_, i) => `<p>Paragraphe numéro ${i + 1} du guide, assez long pour remplir les lots de traduction de la page de test.</p>`).join('');
const PAGE = `<title>Guide du déploiement</title><h1>Déployer le service</h1>
<p id="p1">Pour <b>déployer</b>, lancez <code>make deploy</code> puis ouvrez <a id="lnk" href="/doc">la documentation</a>.</p>
<ul><li id="li1">Vérifier les journaux</li></ul><pre>ne pas traduire</pre>${PARAS}`;

const reqs = [];
let breakNext = false;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      const r = JSON.parse(body); reqs.push(r);
      const user = r.messages.find((m) => m.role === 'user').content;
      const items = JSON.parse(user.slice(user.indexOf('{')));
      // Traduction factice : « EN » devant chaque segment, balises gardées ; le lot du dernier paragraphe est illisible.
      const out = breakNext && user.includes('numéro 30 ') ? 'désolé' : JSON.stringify(Object.fromEntries(Object.entries(items).map(([k, v]) => [k, `EN ${v}`])));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `Voici :\n${out}` } }] })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(PAGE);
  });
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('page-translate'), { channel: 'chromium', headless: true, viewport: { width: 1000, height: 700 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: b + '/v1' }, model: { custom: 'mock-1' }, translate: { lang: 'anglais' } } }), base);
    const page = await ctx.newPage(); await page.goto(`${base}/guide`);
    const wid = await sw.evaluate(async () => (await chrome.windows.getLastFocused()).id);
    const panel = await ctx.newPage(); await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=${wid}`);
    await panel.waitForSelector('#model option', { state: 'attached' });
    check('bouton masqué par défaut :', await panel.isHidden('#btn-translate'));
    await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { pageTranslate: true } } }); });
    await panel.waitForSelector('#btn-translate:not([hidden])');
    check('bouton affiché une fois activé, langue dans l’infobulle :', /en anglais/.test(await panel.getAttribute('#btn-translate', 'title')));
    for (const w of [380, 470]) {
      await panel.setViewportSize({ width: w, height: 700 });
      await panel.waitForFunction((w) => innerWidth === w, w);
      await panel.locator('.toolbar').screenshot({ path: shot(`page-translate-panel-${w}.png`) });
      check(`${w} px : barre de saisie sans débordement :`, await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.toolbar button')].every((b) => b.hidden || b.getBoundingClientRect().right <= innerWidth)));
    }

    // Écouteur posé avant la traduction : il doit survivre aux allers-retours.
    await page.evaluate(() => { window.clicks = 0; document.getElementById('lnk').addEventListener('click', (e) => { e.preventDefault(); window.clicks++; }); });
    await page.bringToFront();
    // Lot du dernier paragraphe illisible : ses passages restent d'origine, le reste est traduit et l'échec est signalé.
    breakNext = true;
    await panel.evaluate(() => document.getElementById('btn-translate').click());
    await page.waitForFunction(() => /Traduite en anglais/.test(document.getElementById('mia-translate-banner')?.shadowRoot?.textContent || ''), null, { timeout: 20000 });
    const st = await page.evaluate(() => {
      const p = document.getElementById('p1'); const a = p.querySelector('a');
      return { p: p.textContent, a: a && a.id === 'lnk' && a.getAttribute('href') === '/doc', b: !!p.querySelector('b'), code: p.querySelector('code')?.textContent,
        title: p.title, h1: document.querySelector('h1').textContent, pre: document.querySelector('pre').textContent,
        banner: document.getElementById('mia-translate-banner').shadowRoot.querySelector('.b').textContent,
        translated: [...document.querySelectorAll('p')].filter((x) => x.textContent.startsWith('EN ')).length, total: document.querySelectorAll('p').length };
    });
    check(`paragraphe traduit (« ${st.p} ») :`, st.p.startsWith('EN ') && st.p.includes('make deploy'));
    check('lien et gras gardés (même élément, même adresse) :', st.a && st.b);
    check('code et bloc pre non traduits :', st.code === 'make deploy' && st.pre === 'ne pas traduire');
    check('titre traduit :', st.h1.startsWith('EN '));
    check('original au survol :', st.title.startsWith('Pour déployer'));
    check(`lot illisible : passages d'origine gardés et signalés (${st.translated}/${st.total}, « ${st.banner} ») :`, st.translated > 0 && st.translated < st.total && /non traduit/.test(st.banner));
    const first = reqs[0];
    const sys = first.messages[0].content, user = first.messages.at(-1).content;
    check('consigne contextuelle (pas mot à mot, ton, domaine) :', /pas mot à mot/.test(sys) && /ton/.test(sys) && /domaine/.test(sys) && /anglais/.test(sys));
    check('contexte de la page envoyé (titre, plan) :', user.includes('Guide du déploiement') && user.includes('Déployer le service'));
    check('balises numérotées envoyées au modèle :', /<t\d+>déployer<\/t\d+>/.test(user) && /<k\d+\/>/.test(user) && !user.includes('ne pas traduire'));
    await page.screenshot({ path: shot('page-translate-page.png') });

    const sent = reqs.length;
    // Bandeau : retour à l'original puis à la traduction ; l'écouteur du lien répond toujours.
    await page.click('#mia-translate-banner >> button.tg');
    await page.waitForFunction(() => document.getElementById('p1').textContent.startsWith('Pour'));
    const back = await page.evaluate(() => ({ title: document.getElementById('p1').getAttribute('title'), banner: document.getElementById('mia-translate-banner').shadowRoot.querySelector('.b').textContent }));
    check('original rétabli, sans infobulle ajoutée :', back.title === null && /Page d’origine/.test(back.banner));
    await page.click('#lnk');
    // Nouveau clic du bouton du panneau : retour à la traduction.
    await panel.evaluate(() => document.getElementById('btn-translate').click());
    await page.waitForFunction(() => document.getElementById('p1').textContent.startsWith('EN '));
    await page.click('#lnk');
    check('écouteur du lien conservé :', (await page.evaluate(() => window.clicks)) === 2);
    check('bascule sans nouvelle requête au modèle :', reqs.length === sent);
  } finally {
    await ctx.close(); server.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
