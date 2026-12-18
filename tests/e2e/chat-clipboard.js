// Copier dans le presse-papiers à la demande (outil copy_to_clipboard) : par défaut mis en forme pour Teams
// (HTML + Markdown en texte brut), en Markdown seul si demandé ; aucune validation, rien d'envoyé ailleurs.
const { chromium } = require('playwright');
const { EXT, tmp } = require('../lib');
const http = require('http');

const CR = '## CR 30/11 – Begin of Sprint\n\n**Décidé** : derisking nettoyage du profil.\n\n- Nadia : onboarding\n- Tom : WebRTC';
let format = 'teams';
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
    const { messages, tools } = JSON.parse(body);
    const offered = (tools || []).some((t) => t.function?.name === 'copy_to_clipboard');
    const done = messages.at(-1).role === 'tool';
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const delta = !done && offered
      ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'copy_to_clipboard', arguments: JSON.stringify({ text: CR, ...(format === 'markdown' ? { format } : {}) }) } }] }
      : { content: done ? `Copié. ${messages.at(-1).content}` : 'Outil absent.' };
    res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    res.end();
  });
});
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('chat-clipboard'), {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 420, height: 700 },
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  // Profil neuf (aucun module) : l'outil fait partie du socle.
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s }), { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' } });
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    window.__clip = [];
    navigator.clipboard.write = async (items) => { for (const it of items) for (const t of it.types) window.__clip.push([t, await (await it.getType(t)).text()]); };
    navigator.clipboard.writeText = async (t) => { window.__clip.push(['text/plain', t]); };
  });
  await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`);
  await p.waitForSelector('#model option', { state: 'attached' });
  const ask = async (text, n) => {
    await p.fill('#input', text); await p.press('#input', 'Enter');
    await p.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n);
    return p.evaluate(() => { const c = window.__clip; window.__clip = []; return c; });
  };
  let clip = await ask('Copie-moi le compte rendu pour Teams', 1);
  const html = clip.find(([t]) => t === 'text/html')?.[1] || '';
  const plain = clip.find(([t]) => t === 'text/plain')?.[1] || '';
  check('Teams par défaut : HTML mis en forme :', /<h2[^>]*>CR 30\/11/.test(html) && /<strong[^>]*>Décidé<\/strong>/.test(html) && /<li[^>]*>Nadia/.test(html));
  check('   texte brut en Markdown :', plain === CR);
  check('   confirmé dans le chat, sans validation :', /mis en forme pour Teams/.test(await p.textContent('.msg.assistant:last-of-type .body')) && !(await p.$('.confirm')));
  format = 'markdown';
  clip = await ask('Copie-le en Markdown', 2);
  check('format markdown : texte seul :', clip.length === 1 && clip[0][0] === 'text/plain' && clip[0][1] === CR);
  // Panneau sans focus : navigator.clipboard refuse ; la copie passe par execCommand (permission clipboardWrite).
  await p.evaluate(() => {
    navigator.clipboard.write = navigator.clipboard.writeText = async () => { throw new DOMException('Document is not focused.', 'NotAllowedError'); };
    window.__copied = 0; document.addEventListener('copy', () => { window.__copied++; });
  });
  format = 'teams';
  await ask('Recopie-le', 3);
  check('sans focus : repli par execCommand :', (await p.evaluate(() => window.__copied)) === 1 && /mis en forme pour Teams/.test(await p.textContent('.msg.assistant:last-of-type .body')));
  check(`aucune erreur de page (${errors.join(' | ')}) :`, !errors.length);
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
