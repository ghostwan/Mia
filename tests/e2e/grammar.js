// Correcteur d'orthographe et de grammaire pendant la saisie (expérimental), avec un faux serveur LanguageTool.
const { chromium } = require('playwright'); const http = require('http');
const { EXT, tmp, shot, verify, same, waitFor } = require('../lib');

// Faux LanguageTool : « fautte » (orthographe → faute), « ils est » (grammaire → il est), « Mialand » (orthographe).
const calls = [];
const RULES = [
  { re: /fautte/g, rule: { id: 'MORFOLOGIK_RULE_FR', issueType: 'misspelling', category: { id: 'TYPOS', name: 'Faute de frappe' } }, message: 'Faute d’orthographe possible.', replacements: ['faute', 'fautes'] },
  { re: /ils est/g, rule: { id: 'AGREEMENT', issueType: 'grammar', category: { id: 'GRAMMAR', name: 'Grammaire' } }, message: 'Le sujet et le verbe ne s’accordent pas.', replacements: ['il est'] },
  { re: /Mialand/g, rule: { id: 'MORFOLOGIK_RULE_FR', issueType: 'misspelling', category: { id: 'TYPOS', name: 'Faute de frappe' } }, message: 'Mot inconnu.', replacements: ['Mi-land'] },
];
const page = `<title>Formulaire</title><body style="font:15px sans-serif;padding:20px">
  <textarea id="ta" style="width:420px;height:90px;font:15px/1.4 sans-serif;padding:6px"></textarea>
  <div id="ce" contenteditable="true" style="width:420px;min-height:60px;border:1px solid #999;margin-top:16px;padding:6px"><p>Bonjour,</p><p>ils est <b>parti</b> hier.</p></div>
  <textarea id="code" spellcheck="false" style="width:420px;height:40px;margin-top:16px"></textarea></body>`;
const srv = http.createServer((q, r) => {
  if (q.url === '/v2/check' && q.method === 'POST') {
    let body = ''; q.on('data', (c) => { body += c; }); q.on('end', () => {
      const p = new URLSearchParams(body); const text = p.get('text'); calls.push({ text, language: p.get('language') });
      const matches = [];
      for (const R of RULES) for (const m of text.matchAll(R.re)) matches.push({ offset: m.index, length: m[0].length, message: R.message, rule: R.rule, replacements: R.replacements.map((value) => ({ value })) });
      r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ language: { code: 'fr', detectedLanguage: { code: 'fr' } }, matches }));
    });
    return;
  }
  r.writeHead(200, { 'content-type': 'text/html' }); r.end(page);
});

(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('grammar'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 900, height: 600 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const errors = [];
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(base);
  const marks = () => p.evaluate(() => document.querySelector('mia-grammar')?.shadowRoot?.querySelectorAll('.mark').length ?? 0);
  const pill = () => p.evaluate(() => { const b = document.querySelector('mia-grammar')?.shadowRoot?.querySelector('.pill'); return b && !b.hidden ? b.textContent : ''; });
  const clickMark = async (i = 0) => {
    const r = await p.evaluate((n) => { const m = document.querySelector('mia-grammar').shadowRoot.querySelectorAll('.mark')[n].getBoundingClientRect(); return { x: m.left + m.width / 2, y: m.top - 6 }; }, i);
    await p.mouse.click(r.x, r.y);
    await p.waitForSelector('mia-grammar >> .pop');
  };

  // 0. Désactivé par défaut : rien n'est envoyé.
  await p.click('#ta'); await p.keyboard.type('Une fautte ici.'); await p.waitForTimeout(1500);
  verify('0. désactivé par défaut → requêtes:', calls.length === 0, '| pas de calque:', await p.evaluate(() => !document.querySelector('mia-grammar')));

  // 1. Activé (sans recharger la page) : le champ en cours est vérifié.
  await sw.evaluate((server) => chrome.storage.local.set({ settings: { experimental: { grammar: true }, grammar: { server: `${server}/v2/check/`, language: 'auto', exclude: '', dictionary: [] } } }), base);
  await p.click('body', { position: { x: 600, y: 500 } }); await p.click('#ta');
  await p.waitForFunction(() => document.querySelector('mia-grammar')?.shadowRoot?.querySelectorAll('.mark').length > 0, null, { timeout: 8000 });
  verify('1. activé → soulignements:', (await marks()) === 1, '| pastille:', (await pill()) === '1', '| langue envoyée:', calls.at(-1)?.language === 'auto', '| correcteur de Chrome coupé:', (await p.$eval('#ta', (t) => t.getAttribute('spellcheck'))) === 'false');

  // 2. Clic sur le mot souligné → bulle → correction.
  await clickMark(0);
  same('2. bulle', await p.textContent('mia-grammar >> .pop .msg'), 'Faute d’orthographe possible.'); same('   suggestions', await p.$$eval('mia-grammar >> .pop .sub', (l) => l.map((b) => b.textContent)), ['faute', 'fautes']);
  await p.screenshot({ path: shot('shot-grammar-pop.png') });
  await p.click('mia-grammar >> .pop .sub:text-is("faute")');
  await p.waitForFunction(() => document.querySelector('#ta').value === 'Une faute ici.');
  verify('   remplacé → texte:', (await p.inputValue('#ta')) === 'Une faute ici.', '| focus gardé:', (await p.evaluate(() => document.activeElement.id)) === 'ta');
  await p.waitForFunction(() => !document.querySelector('mia-grammar').shadowRoot.querySelectorAll('.mark').length, null, { timeout: 5000 });
  verify('   plus de faute → aucun soulignement:', (await marks()) === 0, '| pastille cachée:', (await pill()) === '');

  // 3. Frappe rapide : une seule vérification après la pause.
  const before = calls.length;
  await p.keyboard.type(' Mialand est mon village.', { delay: 30 });
  await p.waitForFunction(() => document.querySelector('mia-grammar').shadowRoot.querySelectorAll('.mark').length > 0, null, { timeout: 8000 });
  verify('3. frappe continue → vérifications:', calls.length - before === 1);

  // 4. Ajouter au dictionnaire : le mot n'est plus signalé, ici et dans les réglages.
  await clickMark(0);
  await p.click('mia-grammar >> .pop button:text-is("Ajouter au dictionnaire")');
  await p.waitForFunction(() => !document.querySelector('mia-grammar').shadowRoot.querySelectorAll('.mark').length);
  const dict = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.grammar.dictionary);
  verify('4. dictionnaire:', JSON.stringify(dict) === '["Mialand"]', '| plus souligné:', (await marks()) === 0);

  // 5. Zone éditable (paragraphes, gras) : grammaire en orange, correction dans le DOM.
  await p.click('#ce');
  await p.waitForFunction(() => document.querySelector('mia-grammar').shadowRoot.querySelector('.mark.grammar'), null, { timeout: 8000 });
  verify('5. zone éditable → texte envoyé:', calls.at(-1).text.trim() === 'Bonjour,\nils est parti hier.', '| soulignement grammaire:', (await marks()) === 1);
  await clickMark(0);
  await p.click('mia-grammar >> .pop .sub:text-is("il est")');
  await p.waitForFunction(() => document.querySelector('#ce').innerText.includes('il est'));
  verify('   corrigé →', (await p.$eval('#ce', (e) => e.innerText.replace(/\n+/g, ' | ').trim())) === 'Bonjour, | il est parti hier.', '| gras gardé:', (await p.$eval('#ce b', (b) => b.textContent)) === 'parti');

  // 6. Champ marqué spellcheck="false" (éditeur de code) : ignoré.
  await p.waitForTimeout(1200); // laisse passer la revérification de la zone éditable
  const n6 = calls.length;
  await p.click('#code'); await p.keyboard.type('une fautte'); await p.waitForTimeout(1600);
  verify('6. spellcheck=false → requêtes:', calls.length - n6 === 0, '| aucun soulignement:', (await marks()) === 0);

  // 7. Site exclu : plus rien.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.grammar.exclude = '127.0.0.1'; await chrome.storage.local.set({ settings }); });
  const n7 = calls.length;
  await p.click('#ta'); await p.keyboard.type(' Encore une fautte.'); await p.waitForTimeout(1600);
  verify('7. site exclu → requêtes:', calls.length - n7 === 0, '| aucun soulignement:', (await marks()) === 0, '| correcteur de Chrome rendu:', (await p.$eval('#ta', (t) => t.getAttribute('spellcheck'))) === null);

  // 8. Serveur injoignable : pastille d'erreur, pas de plantage.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.grammar.exclude = ''; settings.grammar.server = 'http://127.0.0.1:9'; await chrome.storage.local.set({ settings }); });
  await p.click('body', { position: { x: 600, y: 500 } }); await p.click('#ta'); await p.keyboard.type(' x');
  await p.waitForFunction(() => document.querySelector('mia-grammar').shadowRoot.querySelector('.pill.err:not([hidden])'), null, { timeout: 8000 });
  verify('8. serveur injoignable → pastille:', (await pill()) === '!', '| raison:', (await p.evaluate(() => document.querySelector('mia-grammar').shadowRoot.querySelector('.pill').title)) === 'Serveur LanguageTool injoignable (http://127.0.0.1:9).');

  // 9. Réglages : section visible une fois la case cochée.
  const o = await ctx.newPage(); await o.goto(`chrome-extension://${new URL(sw.url()).host}/options/options.html`);
  await o.click('button[data-tab="functions"]');
  verify('9. réglages → case cochée:', await o.isChecked('#exp-grammar'), '| serveur:', (await o.inputValue('#grammar-server')) === 'http://127.0.0.1:9', '| langues:', (await o.$$eval('#grammar-language option', (l) => l.length)) === 6, '| dictionnaire:', (await o.inputValue('#grammar-dictionary')) === 'Mialand');
  await o.uncheck('#exp-grammar');
  await o.waitForFunction(() => document.querySelector('#grammar-detail').hidden);
  await p.waitForFunction(() => { const r = document.querySelector('mia-grammar')?.shadowRoot; return !r || !r.querySelector('.pill:not([hidden])'); });
  verify('   décochée → détail caché:', await o.$eval('#grammar-detail', (d) => d.hidden), '| calque vidé:', (await marks()) === 0 && (await pill()) === '');
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); srv.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
