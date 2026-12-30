// Développer avec Mia : commit relu et corrigé, envoi, merge request selon le modèle ; faux dépôt distant par ssh, page de GitLab simulée.
const { chromium } = require('playwright');
const { EXT, ID, FIX, tmp, shot, verify, same } = require('../lib');
const { pathToFileURL } = require('url');
const fs = require('fs'); const http = require('http'); const path = require('path');

const requests = []; const sse = (res, delta) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`); };
const DESCRIPTION = '## Pourquoi\nLe total ignorait la quantité.\n\n## Tests\n- [ ] Testé sur un appareil\n\n/label ~mobile';
const CALLS = { Outil: ['code_ask_tool', { title: 'Voir l’écran de l’appareil', need: 'Voir ce que montre l’application après un geste.', situation: 'Un bug d’affichage que les journaux ne disent pas.', proposal: 'Une capture de l’écran, rendue dans le chat.' }], Ouvre: ['code_open', { repo: 'app' }], Branche: ['code_branch', { name: 'PROJ-12/total-panier' }], Commit: ['code_commit', { files: ['a.kt', 'neuf.kt'], message: 'PROJ-12 : Total avec quantité' }], Envoie: ['code_push', {}], Bancale: ['code_merge_request', { title: 'PROJ-12', description: 'fait' }], Demande: ['code_merge_request', { title: 'PROJ-12 : Total avec quantité', description: DESCRIPTION }] };
const server = http.createServer((req, res) => { let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock' }] })); }
  const j = JSON.parse(body); requests.push(j); const last = j.messages.at(-1); if (last.role === 'tool') return sse(res, { content: `Résultat : ${last.content.split('\n')[0]}` });
  const txt = typeof last.content === 'string' ? last.content : last.content[0].text; const [name, args] = Object.entries(CALLS).find(([k]) => txt.includes(k))[1];
  return sse(res, { tool_calls: [{ index: 0, id: `c${requests.length}`, function: { name, arguments: JSON.stringify(args) } }] });
}); });

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const { fakeRemote, git } = await import(pathToFileURL(path.join(FIX, 'fake-remote.mjs')).href);
  const root = tmp('codegit'); const app = path.join(root, 'projets/app'); fs.mkdirSync(app, { recursive: true }); const { bare } = fakeRemote({ root, app });
  fs.writeFileSync(path.join(app, 'a.kt'), 'val a = 2 // quantité comprise\n'); fs.writeFileSync(path.join(app, 'neuf.kt'), 'val n = 1\n');
  const profile = tmp('codegit-profile'); const launcher = path.join(root, 'launcher.sh'); fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${tmp('codegit-home')}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs"\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true }); fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server'], viewport: { width: 1000, height: 900 } });
  await ctx.route('https://gitlab.exemple.test/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Nouvelle merge request</title>' }));
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(([b, dir]) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' }, experimental: { code: true }, code: { dir } } }), [`http://127.0.0.1:${server.address().port}`, path.join(root, 'projets')]);
  const errors = []; const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.setViewportSize({ width: 380, height: 900 }); await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' });
  let n = 0; const ask = async (text) => { n++; await p.fill('#input', text); await p.press('#input', 'Enter'); }; const answered = () => p.waitForFunction((k) => !document.querySelector('.msg.live') && document.querySelectorAll('.msg.assistant .actions').length === k, n);
  const ok = async () => { await p.click('.confirm .primary'); await answered(); }; const card = () => p.waitForSelector('.confirm'); const said = () => requests.at(-1).messages.at(-1).content;

  await ask('Ouvre'); await card(); await ok(); await ask('Commit'); await card();
  verify('sur la branche principale : prévenu', /branche principale/.test(await p.textContent('.p-warn')), '| auteur', /Alice Martin/.test(await p.textContent('.commit'))); await p.getByRole('button', { name: 'Refuser' }).click(); await answered();
  await ask('Branche'); await card(); await ok(); same('branche ouverte', git(app, 'branch', '--show-current'), 'PROJ-12/total-panier');
  await ask('Commit'); await card(); same('fichiers montrés', await p.locator('.commit .p-name').allTextContents(), ['a.kt', 'neuf.kt']);
  await p.locator('.commit summary').first().click();
  const fits = () => p.evaluate(() => { const c = document.querySelector('.confirm').getBoundingClientRect(); return { over: [...document.querySelectorAll('.confirm *')].filter((x) => x.offsetParent && x.getBoundingClientRect().right > c.right + 1 && !x.closest('.p-name, .p-fact')).length, scroll: document.documentElement.scrollWidth > innerWidth, lines: new Set([...document.querySelectorAll('.confirm-bar button')].filter((b) => b.offsetParent).map((b) => Math.round(b.getBoundingClientRect().top))).size }; });
  same('380 px : rien ne dépasse', await fits(), { over: 0, scroll: false, lines: 1 }); await p.screenshot({ path: shot('code-commit.png') });
  await p.fill('.commit textarea', 'PROJ-12 : Total du panier avec quantité'); await ok();
  same('message corrigé, auteur de git', git(app, 'log', '-1', '--format=%s|%an|%b'), 'PROJ-12 : Total du panier avec quantité|Alice Martin|'); verify('le modèle le sait', /corrigé le message/.test(said()), '| rien d’envoyé', !git(bare, 'branch').includes('PROJ-12'));
  await ask('Envoie'); await card(); verify('envoi : adresse et commits montrés', /gitlab\.exemple\.test:mobile\/app/.test(await p.locator('.confirm input').first().inputValue()) && /Total du panier/.test(await p.locator('.confirm textarea').inputValue()), '| pas d’accord durable', !(await p.locator('.confirm .trust').count()));
  await ok(); same('envoyé', git(bare, 'log', '-1', '--format=%s', 'PROJ-12/total-panier'), 'PROJ-12 : Total du panier avec quantité');
  await ask('Bancale'); await answered(); verify('modèle non suivi : renvoyé au modèle, sans carte', /ne suit pas le modèle[\s\S]*Pourquoi/.test(said()));
  await ask('Demande'); await card(); same('cible proposée', await p.locator('.confirm input').nth(1).inputValue(), 'main'); await p.screenshot({ path: shot('code-mr.png') });
  await p.locator('.confirm input').first().fill('Draft: PROJ-12'); const opened = ctx.waitForEvent('page'); await ok(); const page = await opened; await page.waitForURL(/merge_requests\/new/); const q = new URL(page.url()).searchParams;
  same('page de GitLab remplie', ['source_branch', 'target_branch', 'title', 'description'].map((k) => q.get(`merge_request[${k}]`)), ['PROJ-12/total-panier', 'main', 'Draft: PROJ-12', DESCRIPTION]);
  // Commit de Mia sur elle-même : l'auteur est demandé, jamais un modèle.
  const own = await ctx.newPage(); await own.setViewportSize({ width: 380, height: 700 }); await own.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`); await own.waitForSelector('#model option', { state: 'attached' }); await own.waitForSelector('.empty'); await own.evaluate(async () => {
    const { commitCard } = await import('/sidepanel/codeview.js'); document.querySelector('main').append(commitCard({ repo: 'Mia', branch: 'mia/sujet', self: true, author: '', authors: ['Alice Martin <alice@exemple.fr>'], message: 'Une chose', files: [{ path: 'lib/a.js', state: 'M', patch: '@@ -1 +1 @@\n-a\n+b' }], decide: (d, more) => { window.decided = { d, ...more }; } }, () => {})); });
  const go = own.locator('.commit .primary').first(); const who = own.locator('.commit input'); verify('auteur demandé : rien de possible sans lui', await go.isDisabled()); await who.fill('Copilot <a@b.fr>'); verify('   un modèle : refusé', await go.isDisabled());
  await own.screenshot({ path: shot('code-author.png') }); await who.fill('Alice Martin <alice@exemple.fr>'); await go.click(); same('   transmis avec le message', await own.evaluate(() => window.decided), { d: 'apply', message: 'Une chose', author: 'Alice Martin <alice@exemple.fr>' }); await own.close();
  // Demande d'outil : sans carte bloquante, prompt à copier, suite gardée.
  await p.bringToFront(); await ctx.grantPermissions(['clipboard-read', 'clipboard-write']); await ask('Outil'); await answered(); const box = p.locator('.proposal-kept.ask');
  await box.locator('.p-prompt summary').click(); await box.scrollIntoViewIfNeeded(); await p.screenshot({ path: shot('code-ask.png') });
  verify('380 px : la demande tient dans le panneau', await p.evaluate(() => { const c = document.querySelector('.ask').getBoundingClientRect(); return [...document.querySelectorAll('.ask button')].every((b) => b.getBoundingClientRect().right <= c.right) && document.documentElement.scrollWidth <= innerWidth; }));
  verify('sans auto-amélioration : pas de « Développer ici »', !(await box.getByRole('button', { name: 'Développer ici' }).count()));
  await box.getByRole('button', { name: 'Copier le prompt' }).click(); await p.waitForFunction(() => /prompt copié/.test(document.querySelector('.ask').textContent)); verify('prompt copié', /^# Demande d'outil pour Mia : Voir l’écran/.test(await p.evaluate(() => navigator.clipboard.readText())));
  await box.getByRole('button', { name: 'Écarter' }).click(); const kept = () => sw.evaluate(async () => { const s = await chrome.storage.local.get(null); return s.convIndex.flatMap((i) => s[`conv:${i}`].messages).flatMap((m) => m.code || []).find((x) => x.kind === 'ask')?.status; });
  for (let i = 0; i < 100 && await kept() !== 'dropped'; i++) await p.waitForTimeout(40); same('écartée, enregistrée', await kept(), 'dropped');
  verify('aucune erreur de page', !errors.length, errors.join()); await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
