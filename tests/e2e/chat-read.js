// Lecture à voix haute d'une réponse : bouton sous chaque réponse, voix locale (simulée) choisie automatiquement,
// texte sans Markdown, second clic = arrêt ; jamais de voix en ligne.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, tmp, shot } = require('../lib');

const server = http.createServer((req, res) => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
  req.resume();
  req.on('end', () => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '## Résumé\n\nLa démo est **jeudi** à 14 h.\n\n- Salle [Ada](https://ex.com)' } }] })}\n\ndata: [DONE]\n\n`);
  });
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('chat-read'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' } }, panelMode: 'global' }), base);
    await ctx.addInitScript(() => {
      if (!location.pathname.endsWith('sidepanel.html')) return;
      window.spoken = []; window.cancels = 0;
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      const voices = [{ name: 'Google français', lang: 'fr-FR', localService: false }, { name: 'Thomas', lang: 'fr-FR', localService: true, default: true }, { name: 'Audrey (Premium)', lang: 'fr-FR', localService: true }];
      const queue = [];
      Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => voices, addEventListener() {},
        cancel() { window.cancels++; queue.length = 0; },
        speak(u) { window.spoken.push(`${u.voice?.name}|${u.rate}|${u.text}`); queue.push(u); } } });
      window.finishSpeech = () => { while (queue.length) queue.shift().onend?.(); };
    });
    const panel = await ctx.newPage(); const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
    await panel.setViewportSize({ width: 380, height: 700 });
    await panel.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
    await panel.waitForSelector('#model option', { state: 'attached' });
    await panel.fill('#input', 'Quand est la démo ?'); await panel.press('#input', 'Enter');
    await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 1);
    const btn = '.msg.assistant .actions button[aria-label="Lire à voix haute"]';
    check('bouton « Lire à voix haute » sous la réponse', await panel.isVisible(btn));
    await panel.click(btn);
    const spoken = await panel.evaluate(() => window.spoken);
    check(`lu avec la voix locale la plus naturelle, sans Markdown (${JSON.stringify(spoken)})`, spoken.length === 1 && spoken[0] === 'Audrey (Premium)|0.95|Résumé. La démo est jeudi à 14 h. Salle Ada');
    check('bouton en mode « Arrêter »', await panel.$eval('.msg.assistant .actions button.on', (b) => b.title === 'Arrêter la lecture'));
    await panel.screenshot({ path: shot('chat-read-380.png') });
    await panel.click('.msg.assistant .actions button.on');
    check('second clic : arrêt', (await panel.evaluate(() => window.cancels)) >= 2 && !(await panel.$('.msg.assistant .actions button.on')));
    await panel.click(btn); await panel.evaluate(() => window.finishSpeech());
    check('fin de lecture : bouton revenu', !(await panel.$('.msg.assistant .actions button.on')));
    check('erreurs de page', errors.length === 0 || errors);
  } finally {
    await ctx.close(); server.close();
  }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
