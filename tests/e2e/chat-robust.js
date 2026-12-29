// Le chat ne perd rien et ne reste jamais bloqué : panneau fermé, agent qui plante ou muet, conversations en parallèle, cartes
// simultanées, double Entrée, précisions, message trop gros de l'agent. Un scénario par argument, tous sinon (deux à la fois).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { EXT, ID, FIX, tmp, verify, same, waitFor } = require('../lib');

async function boot(env = '') {
  const prof = tmp('chatrobust');
  const launcher = path.join(tmp('robust-l'), 'l.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${tmp('robust-h')}"\n${env}\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs" --copilot "${FIX}/rough-agent.mjs"\n`, { mode: 0o755 });
  const dir = path.join(prof, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 't', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(prof, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ cliModels: { copilot: [{ id: 'm', name: 'm' }] }, settings: { provider: 'copilot-cli', features: { services: true, todo: false }, services: { jira: { enabled: true, baseUrl: 'http://127.0.0.1:9' } } } }));
  const open = async () => { const p = await ctx.newPage(); await p.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' }); await p.waitForFunction(() => !document.querySelector('#messages .msg')); return p; };
  const p = await open();
  const send = async (text, q = p) => { await q.fill('#input', text); await q.press('#input', 'Enter'); };
  const idle = (q = p) => q.waitForFunction(() => !document.querySelector('#btn-send.stop'), null, { timeout: 20000 });
  const text = (q = p) => q.evaluate(() => document.querySelector('#messages').innerText.replace(/\s+/g, ' '));
  const has = (re, q = p) => q.waitForFunction((r) => new RegExp(r).test(document.querySelector('#messages').innerText), re.source, { timeout: 20000 });
  const conv = (start) => sw.evaluate(async (s) => ((await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations || []).find((c) => c.messages[0]?.text.startsWith(s))?.messages.map((m) => `${m.role[0]}:${m.text}`) || null, start);
  return { ctx, sw, p, open, send, idle, text, has, conv };
}

const T = {
  async parallele() {
    const x = await boot();
    await x.send('QA'); await x.has(/A commence/);
    await x.p.click('#btn-new'); await x.send('QB LONG'); await x.has(/B commence/);
    await x.p.waitForTimeout(3000);
    verify('deux conversations à la fois : la carte de A ne s’affiche pas dans B', !(await x.p.$('.confirm')), '| B répond', /B commence/.test(await x.text()));
    await x.has(/B fini/); await x.idle();
    same('   B n’a que sa réponse', await x.conv('QB'), ['u:QB LONG', 'a:B commence. B fini.']);
    await x.p.click('#btn-history'); await x.p.click('#history-list .conv:has-text("QA")');
    await x.p.waitForSelector('.confirm');
    verify('   A rouverte pendant sa réponse : sa carte l’attend', true);
    await x.p.click('.confirm button:has-text("Annuler")'); await x.idle();
    verify('   A finit chez elle', /A commence.*A:/.test((await x.conv('QA')).join(' ')));
    return x;
  },
  async cartes() {
    const x = await boot();
    await x.send('PARA'); await x.p.waitForSelector('.confirm');
    const first = await x.p.$$eval('.confirm input', (l) => l.map((i) => i.value).join());
    await x.p.click('.confirm button:has-text("Annuler")');
    await x.p.waitForFunction((v) => { const l = [...document.querySelectorAll('.confirm input')]; return l.length && l.map((i) => i.value).join() !== v; }, first);
    verify('deux cartes demandées à la fois : l’une après l’autre', true);
    await x.p.click('.confirm button:has-text("Annuler")'); await x.has(/PARA fini/);
    return x;
  },
  async muet() {
    const x = await boot();
    await x.send('SOURD'); await x.has(/je travaille/); await x.p.click('#btn-send');
    await x.p.waitForFunction(() => !document.querySelector('#btn-send.stop'), null, { timeout: 9000 });
    verify('agent muet : « Arrêter » rend la main', /je travaille.*interrompue/.test(await x.text()));
    await x.send('ensuite'); await x.has(/Rep normale/); await x.idle();
    verify('   la question suivante repart', true);
    return x;
  },
  async muetDepart() {
    const x = await boot('export HANG_NEW=1');
    await x.send('bonjour'); await x.p.waitForFunction(() => /session/.test(document.querySelector('.live-status')?.textContent || ''), null, { timeout: 15000 });
    await x.p.click('#btn-send');
    await x.p.waitForFunction(() => !document.querySelector('#btn-send.stop'), null, { timeout: 3000 });
    verify('session qui ne s’ouvre pas : « Arrêter » rend la main tout de suite', true);
    return x;
  },
  async ferme() {
    const x = await boot();
    await x.send('question importante'); await waitFor(x.sw, async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations?.length === 1);
    await x.p.close();
    const q = await x.open(); await q.click('#btn-history'); await q.click('#history-list .conv');
    await q.waitForSelector('.unanswered button');
    await q.setViewportSize({ width: 380, height: 700 });
    if (process.env.MIA_SHOTS) await q.screenshot({ path: path.join(process.env.MIA_SHOTS, 'unanswered-380.png') });
    await q.click('.unanswered button'); await x.has(/Rep normale/, q); await x.idle(q);
    same('panneau fermé pendant la réponse : question gardée, « Relancer » y répond', (await x.conv('question importante')).map((m) => m[0]), ['u', 'a']);
    return x;
  },
  async plante() {
    const x = await boot();
    await x.send('CRASH'); await x.has(/interrompue/); await x.idle();
    verify('agent qui plante : le début de la réponse reste, avec la raison', /Voici un long début.*arrêté/.test(await x.text()), '| enregistré', /Voici un long début/.test((await x.conv('CRASH')).join()));
    const api = await x.sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations[0].messages[1].api);
    verify('   le modèle saura que la réponse est incomplète', /incomplète/.test(api));
    return x;
  },
  async regenere() {
    const x = await boot();
    await x.send('REFAIS'); await x.has(/première réponse/); await x.idle();
    await x.p.hover('.msg.assistant'); await x.p.click('.msg.assistant button[title="Régénérer"]');
    await x.has(/arrêté/); await x.idle();
    verify('régénération en échec : l’ancienne réponse reste, à l’écran', /première réponse/.test(await x.text()), '| et enregistrée', (await x.conv('REFAIS')).includes('a:première réponse'));
    return x;
  },
  async gros() {
    const x = await boot();
    await x.send('GROS'); await x.has(/GROS fini/); await x.idle();
    verify('résultat de plus de 1 Mo : la liaison tient', true);
    return x;
  },
  async precision() {
    const x = await boot();
    await x.p.fill('#input', 'question une');
    await x.p.evaluate(() => { const i = document.querySelector('#input'); for (let k = 0; k < 2; k++) i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await x.send('précision précieuse');
    await x.p.click('#btn-new');
    await waitFor(x.sw, async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations?.find((c) => c.messages[0].text === 'question une')?.messages.length === 4);
    const m = await x.conv('question une');
    same('double Entrée : une seule question ; précision envoyée même si une autre conversation est affichée', m.filter((t) => t[0] === 'u'), ['u:question une', 'u:précision précieuse']);
    return x;
  },
};

(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(T);
  const run = async () => { while (names.length) { const k = names.shift(); const x = await T[k](); await x.ctx.close(); } };
  await Promise.all([run(), run()]);
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
