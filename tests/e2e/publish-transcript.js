// Publier une transcription : bouton par service connecté sur la page d'enregistrement → chat de Mia
// avec le skill choisi et la transcription jointe ; rien n'est publié sans validation.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, todayAgo, withTodayAgo, verify, waitFor } = require('../lib');
const http = require('http');
const requests = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
    if (req.url === '/v1/chat/completions') {
      requests.push(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Voici le brouillon du compte rendu.' } }] })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    res.statusCode = 404; res.end('nope');
  });
});
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('publish'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1000, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await withTodayAgo(sw); // dates « il y a 1 h » gardées dans la journée (liste du jour de l'enregistreur)
  const settings = { provider: 'custom', custom: { baseUrl: base + '/v1' }, model: { custom: 'mock-1' },
    services: { confluence: { baseUrl: base + '/wiki', meetings: base + '/wiki/spaces/EQ/pages/123/CR' } }, publish: { confluence: { skill: 'cr-taff' } } };
  await sw.evaluate((s) => chrome.storage.local.set({
    settings: s,
    customSkills: [{ id: 'cr-taff', name: 'CR taff', description: 'Mon format de compte rendu', prompt: 'CONSIGNES_CR_TAFF' }],
    recMeetings: [{ id: 'm1', title: 'Rétro', startedAt: todayAgo(7200000), status: 'done', durationSec: 600, segments: [{ t: 0, speaker: 'Alice', text: 'On décide MARQUEUR_DECISION.' }] }],
  }), settings);
  const errors = [];

  const rec = await ctx.newPage(); rec.on('pageerror', (e) => errors.push(`rec: ${e.message}`));
  await rec.goto(`chrome-extension://${ID}/record/recorder.html`);
  // Le chat écoute : fenêtre compagne de la fenêtre de l'enregistreur (le panneau latéral n'est pas une page Playwright).
  // Un onglet Mia en pleine page, lui, laisse la demande au panneau.
  const wid = await rec.evaluate(async () => (await chrome.windows.getCurrent()).id);
  const full = await ctx.newPage(); await full.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`);
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(`panel: ${e.message}`));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html?for=${wid}`);
  await panel.waitForSelector('#model option', { state: 'attached' });
  await rec.bringToFront();
  await rec.click('#meetings .meeting');
  await rec.waitForSelector('#view-publish button[data-target]');
  const buttons = await rec.$$eval('#view-publish button[data-target]', (e) => e.map((b) => b.textContent));
  verify('boutons : Confluence seul', buttons.length === 1 && /Confluence/.test(buttons[0]));
  verify('avant publication : pas de lien, bouton « Lier un compte rendu »', !(await rec.$('#view-publish a.button')) && !!(await rec.$('#view-publish button:has-text("Lier un compte rendu")')));
  await rec.click('#view-publish button[data-target]');
  await panel.waitForSelector('.msg.assistant:not(.live) .actions', { timeout: 20000 });
  verify('onglet pleine page : rien reçu', !(await full.locator('#messages').innerText()).includes('compte rendu'));
  const last = requests.at(-1).messages.filter((m) => m.role === 'user').at(-1).content;
  const text = typeof last === 'string' ? last : last.map((p) => p.text || '').join('\n');
  verify('chat: skill appliqué', text.includes('CONSIGNES_CR_TAFF'), '| transcription jointe', text.includes('MARQUEUR_DECISION'),
    '| page parente', text.includes('page parente 123'), '| validation par carte', /carte de validation/.test(text));
  verify('   pièce jointe affichée', (await panel.$$eval('.msg.user .ctx span', (e) => e.map((x) => x.textContent))).some((t) => t.startsWith('Transcription – Rétro')));
  verify('   résumé et questions demandés après publication', /résumé en cinq lignes/.test(text));

  // La réunion garde le lien vers sa conversation : bouton « Conversation du compte rendu ».
  const stored = await sw.evaluate(async () => { const { recMeetings, conversations } = await chrome.storage.local.get(null).then((s) => ({ recMeetings: s.recMeetings, conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) })); return { chatId: recMeetings[0].chatId, convs: conversations.map((c) => ({ id: c.id, title: c.title })) }; });
  const conv = stored.convs.find((c) => c.id === stored.chatId);
  verify('conversation liée:', !!conv, '| titre', conv?.title === 'Réunion : Rétro');
  await rec.waitForSelector('#view-publish button:has-text("Conversation du compte rendu")');
  // On quitte la conversation, puis on y revient depuis la réunion.
  await panel.click('#btn-new');
  await rec.click('#view-publish button:has-text("Conversation du compte rendu")');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant').length === 1);
  await panel.fill('#input', 'Qui a proposé la décision ?'); await panel.press('#input', 'Enter');
  await panel.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === 2);
  const follow = requests.at(-1).messages.map((m) => (typeof m.content === 'string' ? m.content : m.content.map((p) => p.text || '').join(''))).join('\n');
  verify('question de suivi: dans la même conversation', (await panel.$$('.msg.user')).length === 2, '| transcription toujours en contexte', follow.includes('MARQUEUR_DECISION'));

  // Mia donne l'adresse de la page publiée : la réunion la garde et l'affiche.
  await sw.evaluate(async (id) => {
    const { conversations } = await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }));
    const c = conversations.find((x) => x.id === id);
    c.messages.push({ role: 'assistant', text: 'Publié : https://exemple.atlassian.net/wiki/spaces/~1/pages/456/CR+25+11+Retro' });
    await chrome.storage.local.set({ conversations });
  }, stored.chatId);
  await rec.waitForSelector('#view-publish a.button');
  const auto = await rec.getAttribute('#view-publish a.button', 'href');
  const kept = await sw.evaluate(async () => (await chrome.storage.local.get('recMeetings')).recMeetings[0].crUrl);
  verify('lien du compte rendu relevé et gardé:', auto === kept && /pages\/456/.test(auto), '| plus de bouton « Publier » ni « Garder le CR »', !(await rec.$('#view-publish button[data-target]')));
  // Corrigé à la main.
  await rec.click('#view-publish button:has-text("Modifier le lien")');
  await rec.fill('#view-publish .cr-url', 'https://exemple.atlassian.net/wiki/spaces/~1/pages/777/Bon');
  await rec.press('#view-publish .cr-url', 'Enter');
  await rec.waitForFunction(() => /777/.test(document.querySelector('#view-publish a.button')?.href || ''));
  await waitFor(rec, async () => /777/.test((await chrome.storage.local.get('recMeetings')).recMeetings[0].crUrl));
  verify('lien modifié à la main:', /777/.test(await sw.evaluate(async () => (await chrome.storage.local.get('recMeetings')).recMeetings[0].crUrl)));
  await rec.setViewportSize({ width: 470, height: 900 });
  await rec.locator('#view').screenshot({ path: shot('publish-cr-link-470.png') });
  verify('470 px : pas de débordement', !(await rec.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  await rec.setViewportSize({ width: 1000, height: 900 });

  // Aucun service connecté (mode Dia sans connecteur) : pas de bouton (réunion remise sans compte rendu publié).
  await sw.evaluate(async () => { const { recMeetings } = await chrome.storage.local.get('recMeetings'); delete recMeetings[0].crUrl; delete recMeetings[0].chatId; recMeetings[0].updatedAt = Date.now(); await chrome.storage.local.set({ recMeetings }); });
  await sw.evaluate((s) => chrome.storage.local.set({ settings: { ...s, diaMode: true } }), settings);
  await rec.reload(); await rec.click('#meetings .meeting'); await rec.waitForTimeout(500);
  verify('sans service: aucun bouton de publication', (await rec.$$('#view-publish button[data-target]')).length === 0);
  // Copilot CLI avec Notion : bouton Notion.
  await sw.evaluate((s) => chrome.storage.local.set({ settings: { ...s, diaMode: true, provider: 'copilot-cli', copilotCli: { connectors: 'notion' } } }), settings);
  await rec.reload(); await rec.click('#meetings .meeting'); await rec.waitForSelector('#view-publish button[data-target]');
  verify('connecteur Notion:', (await rec.$$eval('#view-publish button[data-target]', (e) => e.map((b) => b.textContent))).join(' / ') === 'Publier sur Confluence / Publier sur Notion');

  // Fin de transcription, réglage « Me demander » (par défaut) : repère « CR ? » dans la liste, carte dans la réunion.
  await sw.evaluate(async () => { const { recMeetings } = await chrome.storage.local.get('recMeetings'); await chrome.storage.local.set({ recMeetings: [...recMeetings, { id: 'm2', title: 'Daily', startedAt: todayAgo(3600000), status: 'done', durationSec: 600, crAsk: true, segments: [{ t: 0, speaker: 'Bob', text: 'Rien de neuf.' }] }] }); });
  await rec.reload(); await rec.waitForSelector('#meetings .meeting[data-id="m2"] .cr-ask');
  await rec.click('#meetings .meeting[data-id="m2"]'); await rec.waitForSelector('#view-publish .cr-offer');
  const ask = await rec.$$eval('#view-publish .cr-offer button', (e) => e.map((b) => b.textContent));
  verify('demande de publication : repère « CR ? » et carte', ask.join() === 'Confluence,Notion,Non');
  // La même question en notification (traitée par le service worker) : retirée quand on répond dans la page.
  await sw.evaluate(() => new Promise((r) => chrome.notifications.create('crask:confluence,notion:m2', { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), title: 't', message: 'm' }, r)));
  await rec.click('#view-publish .cr-offer button:has-text("Non")');
  await waitFor(rec, async () => !Object.keys(await chrome.notifications.getAll()).length, null, { timeout: 5000 }).catch(() => {});
  verify('notification retirée après « Non »', !Object.keys(await sw.evaluate(() => chrome.notifications.getAll())).length);
  await rec.waitForSelector('#view-publish .cr-offer', { state: 'detached' });
  await waitFor(rec, async () => !(await chrome.storage.local.get('recMeetings')).recMeetings.find((m) => m.id === 'm2').crAsk);
  verify('« Non » : plus de demande', !(await rec.$('#meetings .meeting[data-id="m2"] .cr-ask')), '| plus de série ni de suppression en lot', !(await rec.$('#cr-batch')));
  // Précisions de la réunion : ajoutée, modifiée, retirée ; celle ajoutée depuis le chat apparaît.
  const notes = () => sw.evaluate(async () => (await chrome.storage.local.get('recMeetings')).recMeetings.find((m) => m.id === 'm2').notes);
  await rec.fill('#view-notes .note-text', 'Ce n\'est pas le live stream qui est abandonné.'); await rec.press('#view-notes .note-text', 'Enter');
  await rec.waitForSelector('#view-notes .note');
  await waitFor(rec, async () => (await chrome.storage.local.get('recMeetings')).recMeetings.find((m) => m.id === 'm2').notes?.length === 1);
  const added = await notes();
  await rec.fill('#view-notes .note .note-text', 'C\'est le module Zeta qui est abandonné.'); await rec.press('#view-notes .note .note-text', 'Enter');
  await waitFor(rec, async () => /Zeta/.test((await chrome.storage.local.get('recMeetings')).recMeetings.find((m) => m.id === 'm2').notes?.[0]?.text));
  await rec.setViewportSize({ width: 470, height: 900 });
  verify('précisions : ajoutée', added?.length === 1 && /live stream/.test(added[0].text), '| modifiée', true, '| 470 px sans débordement', !(await rec.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  await rec.locator('#view').screenshot({ path: shot('recorder-notes-470.png') });
  await rec.setViewportSize({ width: 1000, height: 900 });
  await rec.click('#view-notes .note button');
  await waitFor(rec, async () => !(await chrome.storage.local.get('recMeetings')).recMeetings.find((m) => m.id === 'm2').notes);
  await sw.evaluate(async () => { const { recMeetings } = await chrome.storage.local.get('recMeetings'); const m = recMeetings.find((x) => x.id === 'm2'); m.notes = [{ text: 'VENUE_DU_CHAT', at: Date.now() }]; m.updatedAt = Date.now() + 1000; await chrome.storage.local.set({ recMeetings }); });
  await rec.waitForSelector('#view-notes .note', { timeout: 5000 }).catch(() => {});
  verify('précisions : supprimée', true, '| ajoutée depuis le chat affichée', await rec.$eval('#view-notes .note .note-text', (e) => e.value === 'VENUE_DU_CHAT').catch(() => false));
  // Bouton de la notification (service worker) : réunion liée à une nouvelle conversation, demande prête pour le panneau.
  await sw.evaluate(async () => { const { recMeetings } = await chrome.storage.local.get('recMeetings'); recMeetings.push({ id: 'm3', title: 'Point', startedAt: Date.now(), status: 'done', crAsk: true, segments: [{ t: 0, speaker: 'Ana', text: 'MARQUEUR_M3' }] }); await chrome.storage.local.set({ recMeetings }); });
  const viaNotif = await rec.evaluate(async () => {
    const { answerCrAsk } = await import('/lib/publish.js');
    const p = await answerCrAsk('m3', 'confluence');
    const m = (await chrome.storage.local.get('recMeetings')).recMeetings.find((x) => x.id === 'm3');
    return { ok: !m.crAsk && m.chatId === p?.newConv?.id && p.crMeeting === 'm3' && /MARQUEUR_M3/.test(p.attachments[0].text) && /Confluence/.test(p.text), again: await answerCrAsk('m3', 'confluence') };
  });
  verify('notification « Confluence » : demande prête et réunion liée', viaNotif.ok, '| pas deux fois', viaNotif.again === null);
  const optPage = await ctx.newPage(); await optPage.goto(`chrome-extension://${ID}/options/options.html`);
  await optPage.waitForFunction(() => document.getElementById('publish-after').value);
  verify('réglages : « Me demander » par défaut', await optPage.$eval('#publish-after', (s) => s.value === 'ask'));
  await optPage.$eval('#publish-after', (e) => { e.value = 'none'; e.dispatchEvent(new Event('change')); });
  await waitFor(optPage, async () => (await chrome.storage.local.get('settings')).settings.publish.after === 'none');
  verify('réglages : « Ne rien faire » enregistré', true); await optPage.close();
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close(); server.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
