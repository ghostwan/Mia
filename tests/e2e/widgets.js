// Widgets des réponses : choix cliquables (un seul, plusieurs), brouillon corrigé sur place puis envoyé tel quel, liste
// d'actions (case, porteur, échéance, to-do, ticket) et créneaux (liens d'agenda, création) ; réglages, rappel au modèle,
// état gardé dans la conversation, 380 et 470 px.
const http = require('node:http');
const { chromium } = require('playwright');
const { EXT, tmp, shot, verify, same, waitFor } = require('../lib');

const fence = (kind, body) => `\`\`\`${kind}\n${typeof body === 'string' ? body : JSON.stringify(body)}\n\`\`\``;
const CHOIX = { question: 'Sur quelle période dois-je chercher les mails du fournisseur ?', choix: ['Cette semaine', { texte: 'Ce mois-ci', detail: 'depuis le 1er, pièces jointes comprises' }, 'Depuis le début du projet'] };
const PLUSIEURS = { question: 'Quelles sources ?', choix: ['Jira', 'Confluence', 'Teams'], plusieurs: true };
const MAIL = 'type: mail\npour: paul.durand@exemple.com\nobjet: Relance devis serveur de recette\nenvoyer: oui\n---\nBonjour Paul,\n\nOù en est le devis du serveur de recette ?\n\nMerci,';
const ACTIONS = { titre: 'Actions', source: 'Point projet du 12/01', actions: [
  { texte: 'Relancer le fournisseur sur le devis du serveur de recette avant la fin de la semaine', qui: 'Paul', echeance: '2026-01-16' },
  { texte: 'Mettre à jour le planning', qui: 'Une personne au nom vraiment très long de la direction technique' },
  { texte: 'Prévenir le support' }] };
const CRENEAUX = { titre: 'Point budget', duree: 30, participants: ['paul.durand@exemple.com', 'Chloé'], creer: true, creneaux: [
  { debut: '2026-01-13T10:00', note: 'tous disponibles' }, { debut: '2026-01-13T16:30', note: 'Chloé en déplacement, à distance seulement, et salle à confirmer' }, { debut: '2026-01-14T09:00' }] };

let base, turns = [], system = '', asked = '';
const server = http.createServer((req, res) => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end('{"data":[{"id":"mock"}]}'); }
  let raw = ''; req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    if (req.url !== '/v1/chat/completions') { res.writeHead(404); return res.end(); }
    const body = JSON.parse(raw);
    system = body.messages[0].content; asked = body.messages.at(-1).content;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: turns.shift() ?? 'Entendu.' } }] })}\n\ndata: [DONE]\n\n`);
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext(tmp('widgets'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const id = sw.url().split('/')[2];
    // Réglages d'avant les widgets : aucun de leurs champs.
    const settings = { provider: 'custom', custom: { baseUrl: `${base}/v1` }, model: { custom: 'mock' } };
    await sw.evaluate((s) => chrome.storage.local.set({ settings: s, panelMode: 'global' }), settings);
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 380, height: 900 });
    const open = async () => { await p.goto(`chrome-extension://${id}/sidepanel/sidepanel.html`); await p.waitForSelector('#model option', { state: 'attached' }); };
    await open();
    const replies = () => p.locator('.msg.assistant:not(.live) .actions').count();
    const settle = async (n) => { await p.waitForFunction((k) => document.querySelectorAll('.msg.assistant:not(.live) .actions').length === k, n); };
    const ask = async (text, ...then) => { const n = await replies(); turns = then; await p.fill('#input', text); await p.press('#input', 'Enter'); await settle(n + 1); };
    const last = '.msg.assistant:last-of-type';
    const inside = () => p.evaluate(() => [...document.querySelectorAll('.widget, .widget *')].every((x) => x.getBoundingClientRect().right <= document.documentElement.clientWidth + 1) && document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    const stored = (find) => waitFor(p, async (f) => { const { conversations = [] } = await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) })); return conversations.some((c) => c.messages.some((m) => m.role === 'assistant' && m.text.includes(f))); }, find);

    // ---- Choix : un clic envoie la réponse ; le bloc garde ce qui a été choisi et ne se rejoue pas.
    await ask('Cherche les mails du fournisseur', `Il me faut une précision.\n\n${fence('choix', CHOIX)}`);
    verify('consignes par défaut : choix et brouillon, pas les expérimentaux :', system.includes('```choix') && system.includes('```brouillon') && !system.includes('```actions') && !system.includes('```creneaux'));
    same('trois choix cliquables', await p.locator(`${last} .w-option:enabled`).count(), 3);
    verify('380 px : rien ne déborde :', await inside());
    await p.$eval(last, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('widgets-choix-380.png') });
    let n = await replies(); turns = [`Voici.\n\n${fence('choix', PLUSIEURS)}`];
    await p.locator(`${last} .w-option`).nth(1).click();
    await settle(n + 1);
    same('le choix part comme message', asked, 'Ce mois-ci');
    same('message affiché', await p.locator('.msg.user').last().innerText().then((t) => t.trim()), 'Ce mois-ci');
    const first = p.locator('.msg.assistant').first();
    same('ancien bloc : fermé, choix marqué', [await first.locator('.w-option:enabled').count(), await first.locator('.w-option.on').innerText().then((t) => t.split('\n')[0])], [0, 'Ce mois-ci']);
    await stored('"reponse":["Ce mois-ci"]');

    // ---- Plusieurs choix : « Valider » envoie la sélection.
    verify('valider grisé sans choix :', await p.locator(`${last} .w-main`).isDisabled());
    await p.locator(`${last} .w-option`).nth(0).click(); await p.locator(`${last} .w-option`).nth(2).click();
    n = await replies(); turns = [`Voici le brouillon.\n\n${fence('brouillon', MAIL)}`];
    await p.locator(`${last} .w-main`).click();
    await settle(n + 1);
    same('plusieurs choix envoyés', asked, 'Jira ; Teams');

    // ---- Réponse libre : envoyée par Entrée, gardée dans le bloc ; en plus des choix cochés s'il peut y en avoir plusieurs.
    await ask('Encore', `Une précision.\n\n${fence('choix', CHOIX)}`);
    const free = p.locator(`${last} .w-free textarea`);
    verify('réponse libre vide : envoi grisé :', await p.locator(`${last} .w-send`).isDisabled());
    const h1 = await free.evaluate((t) => t.clientHeight);
    await free.fill('Depuis mardi dernier, seulement les mails qui ont une pièce jointe et qui parlent du devis');
    verify('le champ grandit avec le texte :', await free.evaluate((t) => t.clientHeight) > h1);
    verify('380 px, réponse libre : rien ne déborde :', await inside());
    await p.$eval(last, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('widgets-libre-380.png') });
    await free.fill('Depuis mardi'); await free.press('Shift+Enter'); await free.pressSequentially('sauf jeudi');
    n = await replies(); turns = [`Voici.\n\n${fence('choix', PLUSIEURS)}`];
    await free.press('Enter');
    await settle(n + 1);
    same('la réponse libre part comme message', asked, 'Depuis mardi\nsauf jeudi');
    const closed = p.locator('.msg.assistant').filter({ hasText: 'sauf jeudi' });
    same('ancien bloc : fermé, réponse libre marquée', [await closed.locator('.w-free').count(), await closed.locator('.w-option.on').innerText()], [0, 'Depuis mardi\nsauf jeudi']);
    await stored('"reponse_libre":"Depuis mardi\\nsauf jeudi"');
    await p.locator(`${last} .w-option`).nth(1).click(); await free.fill('Notion');
    await p.$eval(last, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('widgets-libre-plusieurs-380.png') });
    n = await replies(); turns = [`Voici le brouillon.\n\n${fence('brouillon', MAIL)}`];
    await p.locator(`${last} .w-main`).click();
    await settle(n + 1);
    same('choix coché et réponse libre envoyés', asked, 'Confluence ; Notion');

    // ---- Brouillon : corrigé sur place, gardé, puis envoyé tel quel au modèle.
    const body = p.locator(`${last} .w-body`);
    same('champs du mail', [await p.locator(`${last} .w-field input`).nth(0).inputValue(), await p.locator(`${last} .w-field input`).nth(1).inputValue()], ['paul.durand@exemple.com', 'Relance devis serveur de recette']);
    verify('texte entier visible :', await body.evaluate((t) => t.scrollHeight <= t.clientHeight + 2));
    verify('lien vers la messagerie :', (await p.locator(`${last} a.w-tool`).getAttribute('href')).startsWith('mailto:paul.durand%40exemple.com?subject=Relance'));
    await p.setViewportSize({ width: 470, height: 900 });
    verify('470 px : rien ne déborde :', await inside());
    await p.$eval(last, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('widgets-brouillon-470.png') });
    await body.fill('Bonjour Paul,\n\nAs-tu reçu le devis ?\n\n```\nMerci,'); await body.blur();
    await stored('As-tu reçu le devis ?');
    await stored('As-tu reçu le devis ?\n\n ```\nMerci,'); // une barrière tapée dans le texte ne ferme pas le bloc
    await p.locator(`${last} .w-field input`).nth(1).fill('Devis serveur'); await p.locator(`${last} .w-field input`).nth(1).blur();
    n = await replies(); turns = ['Envoyé.'];
    await p.locator(`${last} .w-main`).click();
    await settle(n + 1);
    verify('envoi : le texte corrigé, tel quel :', asked.startsWith('Envoie ce mail tel quel, sans rien y changer :\n\nPour : paul.durand@exemple.com\nObjet : Devis serveur\n\nBonjour Paul,\n\nAs-tu reçu le devis ?'), '| sans rappel en double :', !asked.includes('Blocs interactifs'), asked);
    same('plus de bouton d\'envoi sur l\'ancien brouillon', await p.locator('.widget-draft .w-main').count(), 0);

    // ---- Brouillon simple, sans destinataire ni objet : seulement le titre et le texte ; avec un seul des deux, son champ.
    const parts = () => p.locator(`${last} .widget-draft`).evaluate((f) => [...f.childNodes].map((x) => (x.nodeType === 3 ? x.data : x.className)));
    await ask('Un texte', `Voici.\n\n${fence('brouillon', 'type: texte\n---\nUn texte à copier.')}`);
    same('brouillon simple : rien entre le titre et le texte', await parts(), ['w-head', 'w-body']);
    await ask('Un message', `Voici.\n\n${fence('brouillon', 'type: message\npour: Chloé\n---\nBonjour Chloé.')}`);
    same('message sans objet : le seul champ « Pour »', await parts(), ['w-head', 'w-field', 'w-body']);

    // ---- Expérimentaux : cases des réglages, puis consignes.
    const opt = await ctx.newPage(); await opt.goto(`chrome-extension://${id}/options/options.html`);
    const box = async (sel) => { const b = opt.locator(sel); await b.evaluate((x) => { for (let e = x; e; e = e.parentElement) if (e.hidden) e.hidden = false; x.closest('.tab-panel, section')?.removeAttribute('hidden'); }); return b; };
    verify('réglages : choix et brouillons cochés, actions et créneaux décochés :', await (await box('#choices')).isChecked() && await (await box('#drafts')).isChecked() && !(await (await box('#exp-action-list')).isChecked()) && !(await (await box('#exp-slots')).isChecked()));
    same('badge Expérimental', await opt.$$eval('#exp-action-list, #exp-slots', (all) => all.map((x) => x.closest('label').querySelector('.badge')?.textContent)), ['Expérimental', 'Expérimental']);
    await opt.evaluate(async () => { const { saveSettings } = await import('/lib/storage.js'); await saveSettings({ experimental: { actionList: true, slots: true }, features: { todo: true }, dashboard: { source: 'google' } }); });
    await opt.reload();
    verify('cases cochées après enregistrement :', await (await box('#exp-action-list')).isChecked() && await (await box('#exp-slots')).isChecked());
    await opt.close();
    await p.setViewportSize({ width: 380, height: 900 });
    await open();

    // ---- Liste d'actions : case, porteur, échéance, to-do ; Mia l'apprend au message suivant.
    await ask('Quelles actions ?', `À faire :\n\n${fence('actions', ACTIONS)}`);
    verify('consignes : actions et créneaux :', system.includes('```actions') && system.includes('```creneaux'));
    const rows = p.locator(`${last} .w-actions li`);
    same('trois actions', [await rows.count(), await p.locator(`${last} .w-count`).innerText()], [3, '0 sur 3']);
    verify('380 px : rien ne déborde :', await inside());
    verify('pas de ticket sans service :', await p.locator(`${last} [title="En faire un ticket"]`).count() === 0);
    await rows.nth(2).locator('input[type=checkbox]').check();
    same('compteur', await p.locator(`${last} .w-count`).innerText(), '1 sur 3');
    await rows.nth(2).locator('.w-chip.who').click(); await p.keyboard.type('Léa'); await p.keyboard.press('Enter');
    await rows.nth(2).locator('.w-chip.due').click(); await rows.nth(2).locator('.w-chip-edit.due').fill('2026-01-20'); await p.keyboard.press('Enter');
    same('porteur et échéance posés', await rows.nth(2).locator('.w-chip').allInnerTexts(), ['Léa', new Date().getFullYear() === 2026 ? '20 janv.' : '20 janv. 2026']);
    await rows.nth(0).locator('[title="Ajouter à ma to-do"]').click();
    await rows.nth(0).locator('.w-in-todo').waitFor();
    const todos = () => sw.evaluate(async () => ((await chrome.storage.local.get('todos')).todos || []).map((t) => [t.title, t.due, t.details, t.sourceLabel, t.source]));
    same('tâche ajoutée à la to-do', await todos(), [['Relancer le fournisseur sur le devis du serveur de recette avant la fin de la semaine', '2026-01-16', 'Porteur : Paul', 'Point projet du 12/01', 'chat']]);
    await p.$eval(last, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('widgets-actions-380.png') });
    await p.locator(`${last} [title="Tout ajouter à ma to-do"]`).click();
    await waitFor(p, async () => ((await chrome.storage.local.get('todos')).todos || []).length === 2);
    await p.waitForFunction(() => document.querySelectorAll('.msg.assistant:last-of-type .w-in-todo').length === 2);
    same('le reste ajouté, sans l\'action faite ni doublon', (await todos()).map((t) => t[0]).sort(), ['Mettre à jour le planning', 'Relancer le fournisseur sur le devis du serveur de recette avant la fin de la semaine']);
    await stored('"todo": true');
    // Service Jira activé : la demande de ticket se pré-remplit, rien ne part.
    await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, services: { ...settings.services, jira: { ...settings.services?.jira, enabled: true } } } }); });
    await waitFor(p, async () => { const { getSettings } = await import('/lib/storage.js'); return (await getSettings()).services.jira.enabled; });
    await ask('Redonne la liste', fence('actions', ACTIONS));
    verify('Mia apprend l\'état de la liste :', asked.includes('Blocs interactifs') && asked.includes('- [x] Prévenir le support (Léa, pour le 20 janv.') && asked.includes('- [ ] Mettre à jour le planning'), asked);
    await p.locator(`${last} [title="En faire un ticket"]`).nth(1).click();
    same('ticket : saisie pré-remplie', await p.inputValue('#input'), 'Crée un ticket pour cette action (Point projet du 12/01) : « Mettre à jour le planning » (Une personne au nom vraiment très long de la direction technique). Projet : ');
    verify('380 px avec les deux boutons : rien ne déborde :', await inside());
    await ask('Des créneaux pour en parler ?', `Voici :\n\n${fence('creneaux', CRENEAUX)}`);
    verify('rien à rappeler quand rien n\'a changé :', !asked.includes('Blocs interactifs'));

    // ---- Créneaux : un clic choisit, puis agenda déjà rempli ou création par Mia.
    const slots = p.locator(`${last} .w-slot`);
    same('trois créneaux', [await slots.count(), await slots.nth(0).innerText().then((t) => t.replace(/\s+/g, ' '))], [3, `mar. 13 janv.${new Date().getFullYear() === 2026 ? '' : ' 2026'} 10:00 – 10:30 tous disponibles`]);
    verify('actions masquées avant le choix :', await p.locator(`${last} .w-bar`).isHidden());
    await slots.nth(1).click();
    same('agenda de l\'utilisateur seulement (Google)', await p.locator(`${last} .w-link`).allInnerTexts(), ['Google Agenda']);
    const href = new URL(await p.locator(`${last} .w-link`).getAttribute('href'));
    same('événement déjà rempli', [href.hostname, href.searchParams.get('text'), href.searchParams.get('dates'), href.searchParams.get('add')], ['calendar.google.com', 'Point budget', '20260113T163000/20260113T170000', 'paul.durand@exemple.com']);
    verify('380 px : rien ne déborde :', await inside());
    await p.$eval(last, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('widgets-creneaux-380.png') });
    await p.setViewportSize({ width: 470, height: 900 }); verify('470 px : rien ne déborde :', await inside());
    await p.$eval(last, (m) => m.scrollIntoView()); await p.screenshot({ path: shot('widgets-creneaux-470.png') });
    await p.emulateMedia({ colorScheme: 'dark' }); await p.$eval('.widget-actions:not(:has(.w-in-todo))', (m) => m.scrollIntoView()); await p.screenshot({ path: shot('widgets-sombre.png') }); await p.emulateMedia({ colorScheme: 'light' });
    n = await replies(); turns = [`Illisible :\n\n${fence('choix', '{oups')}`];
    await p.locator(`${last} .w-main`).click();
    await settle(n + 1);
    same('création demandée à Mia', asked, `Crée la réunion « Point budget » le mardi 13 janvier${new Date().getFullYear() === 2026 ? '' : ' 2026'} de 16:30 à 17:00 avec paul.durand@exemple.com, Chloé.`);
    same('bloc illisible : dit, avec son contenu', await p.locator(`${last} .visual.failed`).innerText().then((t) => t.replace(/\s+/g, ' ')), 'Visuel impossible à afficher : description illisible. {oups');

    // ---- Copie : du texte, pas du JSON.
    const texts = await sw.evaluate(async () => (await chrome.storage.local.get(null).then((s) => ({ conversations: s.conversations || s.convIndex?.map((i) => s['conv:' + i]) }))).conversations.flatMap((c) => c.messages).filter((m) => m.role === 'assistant').map((m) => m.text));
    const plain = await p.evaluate(async (t) => { const { plainVisuals } = await import('/lib/visuals.js'); return plainVisuals(t); }, texts.find((t) => t.includes('```actions')));
    verify('copie de la liste :', plain.includes('- [ ] Relancer le fournisseur') && !plain.includes('"actions"'), plain);
    same('aucune erreur dans la page', errors, []);
  } finally { await ctx.close(); server.close(); }
})();
